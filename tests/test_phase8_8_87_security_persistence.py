"""
Phase 8.8.87 — Pre-APK Data Security & Production Persistence Verification Tests
Covers:
1. Production test-harness bypass blocked across /api/yatra/{confirm,rpa,workflow/resume,booking/{id}/pdf}
2. Valid authenticated simulated booking & PDF generation in production mode
3. Development test-harness behavior preserved when APP_ENV != production
4. MongoDB persistence mode activation & fail-closed refusal of SQLite fallback
"""

import gc
import os
import tempfile
import unittest
import uuid
from unittest.mock import patch

from fastapi import HTTPException
from starlette.requests import Request

import mongo_db
from agents import mongo_store, session_store
from agents.auth_service import AuthService, MockEmailProvider, set_email_provider
from backend.routes import auth as auth_routes
from backend.routes import yatra as yatra_routes


def _make_request(method="POST", path="/api/yatra/confirm", headers=None, host="yatra-ai-smap.onrender.com"):
    raw_headers = [(b"host", host.encode("utf-8"))]
    for k, v in (headers or {}).items():
        raw_headers.append((k.lower().encode("utf-8"), str(v).encode("utf-8")))
    scope = {
        "type": "http",
        "method": method.upper(),
        "path": path,
        "scheme": "https",
        "server": (host, 443),
        "headers": raw_headers,
    }
    return Request(scope)


class TestPhase8887SecurityPersistence(unittest.TestCase):
    def setUp(self):
        self._tmpdir = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        self.db_path = os.path.join(self._tmpdir.name, "phase8887_sec.db")
        self.sessions_db_path = os.path.join(self._tmpdir.name, "phase8887_sessions.db")
        self._orig_yatra_auth = yatra_routes.auth_service
        self._orig_auth_svc = auth_routes.auth_service
        self._orig_sessions_db = session_store.DEFAULT_DB_PATH
        session_store.DEFAULT_DB_PATH = self.sessions_db_path

        self.iso_auth = AuthService(db_path=self.db_path)
        self.iso_auth._is_mongo = lambda: False
        yatra_routes.auth_service = self.iso_auth
        auth_routes.auth_service = self.iso_auth

        self.mock_email = MockEmailProvider()
        set_email_provider(self.mock_email)

    def tearDown(self):
        self.mock_email.clear()
        yatra_routes.auth_service = self._orig_yatra_auth
        auth_routes.auth_service = self._orig_auth_svc
        session_store.DEFAULT_DB_PATH = self._orig_sessions_db
        gc.collect()
        self._tmpdir.cleanup()

    def _prepare_authorized_session(self, sid: str):
        session_store.create_session(session_id=sid, db_path=self.sessions_db_path)
        session_store.update_session(
            session_id=sid,
            updates={
                "plan_version": 1,
                "authorized_plan_version": 1,
                "authorization": {"granted": True, "pending": False, "authorized_for_version": 1},
            },
            db_path=self.sessions_db_path,
        )

    def _confirm_payload(self, sid: str, user_name: str = "Pilgrim"):
        return yatra_routes.ConfirmBookingRequest(
            option={
                "transport": {"mode": "Train", "name": "Vande Bharat Express"},
                "slot": {"category": "Normal Darshan", "slot_date": "2026-12-15", "slot_time": "06:00 AM"},
                "total_price": 2500.0,
            },
            pax=1,
            user_name=user_name,
            pilgrims=[{"full_name": user_name, "age": 30}],
            session_id=sid,
            plan_version=1,
            human_authorized=True,
        )

    def test_production_blocks_test_prefixed_session_id(self):
        sid = f"test-bypass-{uuid.uuid4().hex[:8]}"
        self._prepare_authorized_session(sid)
        with patch.dict(os.environ, {"APP_ENV": "production", "PERSISTENCE_BACKEND": "sqlite"}):
            req = _make_request()
            with self.assertRaises(HTTPException) as ctx:
                yatra_routes.confirm_booking(self._confirm_payload(sid, "Guest"), http_request=req)
            self.assertEqual(ctx.exception.status_code, 401)

    def test_production_blocks_test_prefixed_username(self):
        sid = f"prod-guest-{uuid.uuid4().hex[:8]}"
        self._prepare_authorized_session(sid)
        with patch.dict(os.environ, {"APP_ENV": "production", "PERSISTENCE_BACKEND": "sqlite"}):
            req = _make_request()
            with self.assertRaises(HTTPException) as ctx:
                yatra_routes.confirm_booking(self._confirm_payload(sid, "test-attacker"), http_request=req)
            self.assertEqual(ctx.exception.status_code, 401)

    def test_production_blocks_x_test_harness_and_testserver_host_and_pdf_bypass(self):
        sid = f"prod-guest-{uuid.uuid4().hex[:8]}"
        self._prepare_authorized_session(sid)
        rpa_sid = f"test-rpa-{uuid.uuid4().hex[:8]}"
        self._prepare_authorized_session(rpa_sid)
        with patch.dict(os.environ, {"APP_ENV": "production", "PERSISTENCE_BACKEND": "sqlite"}):
            req = _make_request(
                headers={"X-Test-Harness": "true"},
                host="testserver",
            )
            with self.assertRaises(HTTPException) as ctx_confirm:
                yatra_routes.confirm_booking(self._confirm_payload(sid, "Guest"), http_request=req)
            self.assertEqual(ctx_confirm.exception.status_code, 401)

            with self.assertRaises(HTTPException) as ctx_pdf:
                yatra_routes.download_booking_pdf_endpoint("VD-TEST-BYPASS", req)
            self.assertEqual(ctx_pdf.exception.status_code, 401)

            rpa_payload = yatra_routes.StartWorkflowRequest(
                user_name="test-bypass",
                pax_count=1,
                session_id=rpa_sid,
                plan_version=1,
                human_authorized=True,
            )
            with self.assertRaises(HTTPException) as ctx_rpa:
                yatra_routes.start_user_controlled_workflow_route(rpa_payload, http_request=req)
            self.assertEqual(ctx_rpa.exception.status_code, 401)

    def test_authenticated_booking_and_pdf_succeed_in_production(self):
        email = "pilgrim8887@example.com"
        with patch.dict(os.environ, {"PERSISTENCE_BACKEND": "sqlite"}):
            self.iso_auth.request_otp(email)
            otp = self.mock_email.get_latest_otp_for(email)
            self.assertIsNotNone(otp)
            verify_out = self.iso_auth.verify_otp(email, otp)
            token = verify_out["session_token"]

        sid = f"prod-auth-{uuid.uuid4().hex[:8]}"
        self._prepare_authorized_session(sid)

        with patch.dict(os.environ, {"APP_ENV": "production", "PERSISTENCE_BACKEND": "sqlite"}):
            req = _make_request(headers={"Authorization": f"Bearer {token}"})
            res = yatra_routes.confirm_booking(self._confirm_payload(sid, "Aarav Sharma"), http_request=req)
            self.assertEqual(res.get("status"), "success")
            bid = res.get("booking_id")
            self.assertTrue(bid)

            pdf_resp = yatra_routes.download_booking_pdf_endpoint(
                bid,
                _make_request(method="GET", path=f"/api/yatra/booking/{bid}/pdf", headers={"Authorization": f"Bearer {token}"}),
            )
            self.assertEqual(pdf_resp.media_type, "application/pdf")
            self.assertIn(b"SIMULATED BOOKING REFERENCE:", pdf_resp.body)

    def test_development_preserves_test_harness_shortcuts(self):
        sid = f"test-dev-{uuid.uuid4().hex[:8]}"
        self._prepare_authorized_session(sid)
        with patch.dict(os.environ, {"APP_ENV": "development", "ENABLE_DEV_TEST_ENDPOINTS": "true", "PERSISTENCE_BACKEND": "sqlite"}):
            req = _make_request(headers={"X-Test-Harness": "true"})
            res = yatra_routes.confirm_booking(self._confirm_payload(sid, "DevTest"), http_request=req)
            self.assertEqual(res.get("status"), "success")

    def test_production_mongodb_mode_selection_and_fail_closed_guard(self):
        with patch.dict(os.environ, {"APP_ENV": "production", "MONGO_URI": "mongodb+srv://placeholder.invalid/db"}, clear=False):
            os.environ.pop("PERSISTENCE_BACKEND", None)
            self.assertTrue(mongo_store.is_mongodb_mode())
            with patch.object(mongo_db, "is_available", return_value=False):
                with self.assertRaises(RuntimeError) as ctx:
                    mongo_store._get_coll("auth_users")
                self.assertIn("CRITICAL PERSISTENCE FAILURE", str(ctx.exception))


if __name__ == "__main__":
    unittest.main()

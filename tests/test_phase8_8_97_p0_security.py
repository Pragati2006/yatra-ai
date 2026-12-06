"""
Phase 8.8.97 — P0 Security Hotfix Regression Suite
Covers:
  AUD-001: Production authentication secret fail-closed validation
  AUD-002: Workflow status, resume, and cancel auth/ownership & guest capability checks
  AUD-003: Removal of client human_authorized bypass & stale plan rejection
  AUD-004: Cryptographic hashing of database session tokens & safe legacy migration
  AUD-005: Fail-closed CSRF verification & /api/auth/logout CSRF guard
  AUD-008: Server-issued guest capability token for chat history & continuation
"""

import gc
import os
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch

from fastapi import HTTPException, Response
from starlette.requests import Request

REPO_ROOT = Path(__file__).resolve().parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

import agents.coordinator as coordinator
import agents.mongo_store as mongo_store
import agents.session_store as session_store
import backend.main as main_mod
from agents.auth_service import (
    AUTH_HMAC_SECRET,
    DEV_DEFAULT_AUTH_SECRET,
    AuthService,
    MockEmailProvider,
    hash_session_token,
    init_auth_db,
    set_email_provider,
    validate_and_get_auth_secret,
)
from backend.routes import auth as auth_routes
from backend.routes import yatra as yatra_routes


def _make_request(
    method="POST",
    path="/",
    headers=None,
    cookies=None,
    host="yatra-ai-smap.onrender.com",
):
    raw_headers = [(b"host", host.encode("utf-8"))]
    for k, v in (headers or {}).items():
        raw_headers.append((k.lower().encode("utf-8"), str(v).encode("utf-8")))
    if cookies:
        cookie_str = "; ".join(f"{k}={v}" for k, v in cookies.items())
        raw_headers.append((b"cookie", cookie_str.encode("utf-8")))
    scope = {
        "type": "http",
        "method": method.upper(),
        "path": path,
        "scheme": "https",
        "server": (host, 443),
        "headers": raw_headers,
    }
    return Request(scope)


class TestPhase8897P0Security(unittest.TestCase):
    def setUp(self):
        self._tmpdir = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        self.auth_db = os.path.join(self._tmpdir.name, "p8897_auth.db")
        self.sess_db = os.path.join(self._tmpdir.name, "p8897_sessions.db")

        import agents.auth_service as auth_svc_mod
        self._orig_mod_auth = auth_svc_mod.auth_service
        self._orig_auth_svc = auth_routes.auth_service
        self._orig_yatra_auth = yatra_routes.auth_service
        self._orig_main_auth = getattr(main_mod, "auth_service", None)
        self._orig_sess_db = session_store.DEFAULT_DB_PATH
        self._orig_is_mongo = mongo_store.is_mongodb_mode

        session_store.DEFAULT_DB_PATH = self.sess_db
        mongo_store.is_mongodb_mode = lambda: False

        self.iso_auth = AuthService(db_path=self.auth_db)
        self.iso_auth.is_mongodb = lambda: False
        auth_svc_mod.auth_service = self.iso_auth
        auth_routes.auth_service = self.iso_auth
        yatra_routes.auth_service = self.iso_auth
        if self._orig_main_auth is not None:
            main_mod.auth_service = self.iso_auth

        self.mock_email = MockEmailProvider()
        set_email_provider(self.mock_email)

    def tearDown(self):
        import agents.auth_service as auth_svc_mod
        self.mock_email.clear()
        auth_svc_mod.auth_service = self._orig_mod_auth
        auth_routes.auth_service = self._orig_auth_svc
        yatra_routes.auth_service = self._orig_yatra_auth
        if self._orig_main_auth is not None:
            main_mod.auth_service = self._orig_main_auth
        session_store.DEFAULT_DB_PATH = self._orig_sess_db
        mongo_store.is_mongodb_mode = self._orig_is_mongo
        gc.collect()
        self._tmpdir.cleanup()

    def _login(self, email: str):
        self.iso_auth.request_otp(email)
        otp = self.mock_email.get_latest_otp_for(email)
        res = self.iso_auth.verify_otp(email, otp)
        return res["user"], res["session_token"]

    # -------------------------------------------------------------------------
    # AUD-001: Production authentication secret fail-closed
    # -------------------------------------------------------------------------
    def test_01_aud001_production_missing_or_weak_secret_fails_closed(self):
        from agents.auth_service import _get_active_auth_secret

        for bad_secret in ("", "short", DEV_DEFAULT_AUTH_SECRET):
            with patch.dict(
                os.environ,
                {"APP_ENV": "production", "AUTH_HMAC_SECRET": bad_secret, "AUTH_SALT": ""},
                clear=False,
            ):
                with self.assertRaises(RuntimeError) as ctx:
                    _get_active_auth_secret()
                self.assertNotIn(DEV_DEFAULT_AUTH_SECRET, str(ctx.exception))
                with self.assertRaises(RuntimeError):
                    main_mod.validate_production_startup_config()

        # Import-time check in an isolated child process with APP_ENV=production and no secret
        env = os.environ.copy()
        env["APP_ENV"] = "production"
        env["AUTH_HMAC_SECRET"] = ""
        env["AUTH_SALT"] = ""
        proc = subprocess.run(
            [sys.executable, "-c", "import agents.auth_service"],
            cwd=str(REPO_ROOT),
            env=env,
            capture_output=True,
            text=True,
        )
        self.assertNotEqual(proc.returncode, 0)
        self.assertIn("CRITICAL DEPLOYMENT ERROR", proc.stderr)

        # Development fallback remains functional without production secret
        with patch.dict(
            os.environ,
            {"APP_ENV": "development", "AUTH_HMAC_SECRET": "", "AUTH_SALT": ""},
            clear=False,
        ):
            self.assertEqual(validate_and_get_auth_secret(), DEV_DEFAULT_AUTH_SECRET)
            self.assertEqual(AUTH_HMAC_SECRET, DEV_DEFAULT_AUTH_SECRET)

    # -------------------------------------------------------------------------
    # AUD-004: Session token hashing in DB & safe legacy migration
    # -------------------------------------------------------------------------
    def test_02_aud004_session_tokens_hashed_and_legacy_migrated(self):
        user_a, raw_token = self._login("tokenhash@example.com")

        # Raw token must NOT appear anywhere in SQLite auth_sessions
        with sqlite3.connect(self.auth_db) as conn:
            rows = conn.execute("SELECT session_token, token_hash, user_id FROM auth_sessions").fetchall()
        self.assertEqual(len(rows), 1)
        stored_pk, stored_hash, stored_uid = rows[0]
        self.assertNotEqual(stored_pk, raw_token)
        self.assertNotEqual(stored_hash, raw_token)
        self.assertEqual(stored_hash, hash_session_token(raw_token))
        self.assertEqual(stored_uid, user_a["user_id"])

        # Authenticated /api/auth/me works with raw Bearer token
        me_res = auth_routes.get_current_user_endpoint(
            _make_request("GET", "/api/auth/me", headers={"Authorization": f"Bearer {raw_token}"})
        )
        self.assertTrue(me_res["authenticated"])
        self.assertEqual(me_res["user"]["user_id"], user_a["user_id"])

        # Legacy plaintext row migration (valid unexpired row + expired row)
        legacy_valid = "legacy_plain_tok_valid_123456"
        legacy_expired = "legacy_plain_tok_expired_123456"
        future_iso = (datetime.now(timezone.utc) + timedelta(days=2)).isoformat()
        past_iso = (datetime.now(timezone.utc) - timedelta(days=1)).isoformat()
        with sqlite3.connect(self.auth_db) as conn:
            conn.execute(
                "INSERT INTO auth_sessions (session_token, token_hash, user_id, email, created_at, expires_at) VALUES (?, NULL, ?, ?, ?, ?)",
                (legacy_valid, user_a["user_id"], user_a["email"], datetime.now(timezone.utc).isoformat(), future_iso),
            )
            conn.execute(
                "INSERT INTO auth_sessions (session_token, token_hash, user_id, email, created_at, expires_at) VALUES (?, NULL, ?, ?, ?, ?)",
                (legacy_expired, user_a["user_id"], user_a["email"], datetime.now(timezone.utc).isoformat(), past_iso),
            )
            conn.commit()

        # Startup migration hashes valid legacy row and deletes expired one
        init_auth_db(self.auth_db)
        with sqlite3.connect(self.auth_db) as conn:
            all_rows = conn.execute("SELECT session_token, token_hash FROM auth_sessions").fetchall()
        stored_values = {r[0] for r in all_rows}
        self.assertNotIn(legacy_valid, stored_values)
        self.assertNotIn(legacy_expired, stored_values)
        self.assertIn(hash_session_token(legacy_valid), stored_values)

        # Migrated legacy session still validates seamlessly
        migrated_user = self.iso_auth.get_user_by_session_token(legacy_valid)
        self.assertIsNotNone(migrated_user)
        self.assertEqual(migrated_user["user_id"], user_a["user_id"])

        # Logout revokes hashed session
        self.assertTrue(self.iso_auth.logout_session(raw_token))
        self.assertIsNone(self.iso_auth.get_user_by_session_token(raw_token))

    # -------------------------------------------------------------------------
    # AUD-002 & AUD-003: Workflow authorization, ownership & HITL enforcement
    # -------------------------------------------------------------------------
    def test_03_aud002_aud003_workflow_auth_ownership_and_hitl(self):
        prod_secret = "synthetic_prod_hmac_secret_phase_8897_ok_32chars"
        with patch.dict(os.environ, {"AUTH_HMAC_SECRET": prod_secret}, clear=False):
            user_a, tok_a = self._login("wf_owner@example.com")
            _, tok_b = self._login("wf_attacker@example.com")
        with patch.dict(os.environ, {"APP_ENV": "production", "AUTH_HMAC_SECRET": prod_secret}, clear=False):
            hdr_a = {"Authorization": f"Bearer {tok_a}"}
            hdr_b = {"Authorization": f"Bearer {tok_b}"}

            sid_a = "auth-wf-sess-a"
            session_store.create_session(
                session_id=sid_a,
                user_id=user_a["user_id"],
                initial_state={"plan_version": 2, "authorization": {"granted": False}, "authorized_plan_version": 1},
                db_path=self.sess_db,
            )

            with patch.object(coordinator, "start_user_controlled_workflow", return_value={"status": "PAUSED", "workflow_id": "wf-a-01"}) as mock_start, \
                 patch.object(coordinator, "get_user_controlled_workflow_status", return_value={"workflow_id": "wf-a-01", "state": "OTP_REQUIRED"}), \
                 patch.object(coordinator, "resume_user_controlled_workflow", return_value={"status": "SUCCESS", "booking_id": "VD-WF-1"}), \
                 patch.object(coordinator, "cancel_user_controlled_workflow", return_value={"status": "CANCELLED", "workflow_id": "wf-a-01"}):

                # AUD-003: Client human_authorized=True without server approval for rev 2 is BLOCKED
                res_client_bypass = yatra_routes.start_user_controlled_workflow_route(
                    yatra_routes.StartWorkflowRequest(session_id=sid_a, plan_version=2, human_authorized=True, user_name="Alice"),
                    _make_request("POST", "/api/yatra/rpa/workflow/start", headers=hdr_a),
                )
                self.assertEqual(res_client_bypass["status"], "authorization_required")
                mock_start.assert_not_called()

                # AUD-003: Stale plan authorization (rev 1 when current is 2) is BLOCKED
                res_stale = yatra_routes.start_user_controlled_workflow_route(
                    yatra_routes.StartWorkflowRequest(session_id=sid_a, plan_version=1, human_authorized=True, user_name="Alice"),
                    _make_request("POST", "/api/yatra/rpa/workflow/start", headers=hdr_a),
                )
                self.assertEqual(res_stale["status"], "authorization_required")
                mock_start.assert_not_called()

                # Grant server authorization for rev 2 as Owner A -> succeeds
                authz = yatra_routes.authorize_plan(
                    yatra_routes.AuthorizePlanRequest(session_id=sid_a, plan_version=2),
                    _make_request("POST", "/api/yatra/authorize", headers=hdr_a),
                )
                self.assertEqual(authz["status"], "success")

                started = yatra_routes.start_user_controlled_workflow_route(
                    yatra_routes.StartWorkflowRequest(session_id=sid_a, plan_version=2, human_authorized=False, user_name="Alice"),
                    _make_request("POST", "/api/yatra/rpa/workflow/start", headers=hdr_a),
                )
                self.assertEqual(started["status"], "PAUSED")
                mock_start.assert_called_once()

                # AUD-002: Anonymous requests to status/resume/cancel on User A's workflow MUST fail 401
                with self.assertRaises(HTTPException) as ctx_anon_get:
                    yatra_routes.get_workflow_status_route("wf-a-01", sid_a, _make_request("GET", "/api/yatra/rpa/workflow/wf-a-01"))
                self.assertEqual(ctx_anon_get.exception.status_code, 401)

                with self.assertRaises(HTTPException) as ctx_anon_res:
                    yatra_routes.resume_workflow_route(
                        yatra_routes.ResumeWorkflowRequest(session_id=sid_a, workflow_id="wf-a-01", user_confirmed_action=True),
                        _make_request("POST", "/api/yatra/rpa/workflow/resume"),
                    )
                self.assertEqual(ctx_anon_res.exception.status_code, 401)

                with self.assertRaises(HTTPException) as ctx_anon_can:
                    yatra_routes.cancel_workflow_route(
                        yatra_routes.CancelWorkflowRequest(session_id=sid_a, workflow_id="wf-a-01"),
                        _make_request("POST", "/api/yatra/rpa/workflow/cancel"),
                    )
                self.assertEqual(ctx_anon_can.exception.status_code, 401)

                # AUD-002: User B attempting to start/status/resume/cancel User A's workflow MUST fail 403
                with self.assertRaises(HTTPException) as ctx_b_start:
                    yatra_routes.start_user_controlled_workflow_route(
                        yatra_routes.StartWorkflowRequest(session_id=sid_a, plan_version=2, user_name="Bob"),
                        _make_request("POST", "/api/yatra/rpa/workflow/start", headers=hdr_b),
                    )
                self.assertEqual(ctx_b_start.exception.status_code, 403)

                with self.assertRaises(HTTPException) as ctx_b_get:
                    yatra_routes.get_workflow_status_route("wf-a-01", sid_a, _make_request("GET", "/api/yatra/rpa/workflow/wf-a-01", headers=hdr_b))
                self.assertEqual(ctx_b_get.exception.status_code, 403)

                with self.assertRaises(HTTPException) as ctx_b_res:
                    yatra_routes.resume_workflow_route(
                        yatra_routes.ResumeWorkflowRequest(session_id=sid_a, workflow_id="wf-a-01", user_confirmed_action=True),
                        _make_request("POST", "/api/yatra/rpa/workflow/resume", headers=hdr_b),
                    )
                self.assertEqual(ctx_b_res.exception.status_code, 403)

                with self.assertRaises(HTTPException) as ctx_b_can:
                    yatra_routes.cancel_workflow_route(
                        yatra_routes.CancelWorkflowRequest(session_id=sid_a, workflow_id="wf-a-01"),
                        _make_request("POST", "/api/yatra/rpa/workflow/cancel", headers=hdr_b),
                    )
                self.assertEqual(ctx_b_can.exception.status_code, 403)

                # AUD-002: Legitimate guest workflow works ONLY with valid guest capability token
                guest_sess = session_store.create_session(session_id="guest-wf-01", user_id=None, db_path=self.sess_db)
                guest_tok = guest_sess["guest_session_token"]
                guest_hdr = {"X-Guest-Session-Token": guest_tok}

                g_authz = yatra_routes.authorize_plan(
                    yatra_routes.AuthorizePlanRequest(session_id="guest-wf-01", plan_version=1),
                    _make_request("POST", "/api/yatra/authorize", headers=guest_hdr),
                )
                self.assertEqual(g_authz["status"], "success")
                g_start = yatra_routes.start_user_controlled_workflow_route(
                    yatra_routes.StartWorkflowRequest(session_id="guest-wf-01", plan_version=1, user_name="Guest"),
                    _make_request("POST", "/api/yatra/rpa/workflow/start", headers=guest_hdr),
                )
                self.assertEqual(g_start["status"], "PAUSED")
                g_status = yatra_routes.get_workflow_status_route("wf-a-01", "guest-wf-01", _make_request("GET", "/api/yatra/rpa/workflow/wf-a-01", headers=guest_hdr))
                self.assertEqual(g_status["status"], "success")

                # Missing guest capability on guest workflow fails closed (401)
                with self.assertRaises(HTTPException) as ctx_g_no_tok:
                    yatra_routes.get_workflow_status_route("wf-a-01", "guest-wf-01", _make_request("GET", "/api/yatra/rpa/workflow/wf-a-01"))
                self.assertEqual(ctx_g_no_tok.exception.status_code, 401)

    # -------------------------------------------------------------------------
    # AUD-005: Fail-closed CSRF & /logout CSRF protection
    # -------------------------------------------------------------------------
    def test_04_aud005_csrf_fail_closed_and_logout_protected(self):
        _, tok = self._login("csrf_user@example.com")

        # 1. Cookie POST without Origin/Referer/X-Requested-With -> MUST fail 403
        with self.assertRaises(HTTPException) as ctx_no_hdr:
            auth_routes.save_itinerary_endpoint(
                auth_routes.SaveItineraryRequest(title="No Origin", itinerary={"days": []}),
                _make_request("POST", "/api/auth/save-itinerary", cookies={"yatra_auth_session": tok}),
            )
        self.assertEqual(ctx_no_hdr.exception.status_code, 403)

        # 2. Cookie POST /logout without CSRF proof -> MUST fail 403
        with self.assertRaises(HTTPException) as ctx_logout_csrf:
            auth_routes.logout_endpoint(
                _make_request("POST", "/api/auth/logout", cookies={"yatra_auth_session": tok}),
                Response(),
                authorization=None,
                yatra_auth_session=tok,
            )
        self.assertEqual(ctx_logout_csrf.exception.status_code, 403)

        # 3. Untrusted Origin EVEN WITH X-Requested-With -> MUST fail 403
        with self.assertRaises(HTTPException) as ctx_evil:
            auth_routes.save_itinerary_endpoint(
                auth_routes.SaveItineraryRequest(title="Evil Origin", itinerary={"days": []}),
                _make_request(
                    "POST",
                    "/api/auth/save-itinerary",
                    headers={"Origin": "https://evil.attacker.example", "X-Requested-With": "XMLHttpRequest"},
                    cookies={"yatra_auth_session": tok},
                ),
            )
        self.assertEqual(ctx_evil.exception.status_code, 403)

        # 4. Valid Origin (same/approved Cloudflare Pages) succeeds
        ok_save = auth_routes.save_itinerary_endpoint(
            auth_routes.SaveItineraryRequest(title="Valid Origin Trip", itinerary={"days": []}),
            _make_request(
                "POST",
                "/api/auth/save-itinerary",
                headers={"Origin": "https://yatra-ai.pages.dev"},
                cookies={"yatra_auth_session": tok},
            ),
        )
        self.assertEqual(ok_save["status"], "success")

        # 5. Valid X-Requested-With on cookie logout succeeds & revokes session
        ok_logout = auth_routes.logout_endpoint(
            _make_request(
                "POST",
                "/api/auth/logout",
                headers={"Origin": "https://yatra-ai.pages.dev", "X-Requested-With": "XMLHttpRequest"},
                cookies={"yatra_auth_session": tok},
            ),
            Response(),
            authorization=None,
            yatra_auth_session=tok,
        )
        self.assertEqual(ok_logout["status"], "success")
        self.assertIsNone(self.iso_auth.get_user_by_session_token(tok))

    # -------------------------------------------------------------------------
    # AUD-008: Guest chat history & continuation capability token
    # -------------------------------------------------------------------------
    def test_05_aud008_guest_chat_capability_isolation_and_invalidation(self):
        # Guest A creates chat session via /api/chat
        with patch.object(coordinator, "route_message", side_effect=lambda **kw: (
            session_store.create_session(session_id="guest-a-sid", db_path=self.sess_db),
            session_store.add_message("guest-a-sid", "user", "My phone is 9998887776", db_path=self.sess_db),
            session_store.add_message("guest-a-sid", "assistant", "Jai Mata Di! Help is here.", db_path=self.sess_db),
            {"session_id": "guest-a-sid", "reply": "Jai Mata Di! Help is here.", "status": "SUCCESS"},
        )[-1]):
            res_a = main_mod.chat(
                main_mod.ChatRequest(message="My phone is 9998887776", session_id="guest-a-sid"),
                Response(),
                _make_request("POST", "/api/chat"),
            )

        tok_a = res_a.get("guest_session_token")
        self.assertTrue(tok_a and len(tok_a) >= 24)

        # Stored DB row must contain hashed capability, NOT raw token
        with sqlite3.connect(self.sess_db) as conn:
            row = conn.execute(
                "SELECT guest_token_hash, guest_token_expires_at FROM sessions WHERE session_id = ?",
                ("guest-a-sid",),
            ).fetchone()
        self.assertIsNotNone(row[0])
        self.assertNotEqual(row[0], tok_a)
        self.assertTrue(row[1])

        # Guest A reads own history with X-Guest-Session-Token -> succeeds
        hist_ok = main_mod.get_chat_history(
            "guest-a-sid",
            _make_request("GET", "/api/chat/history/guest-a-sid", headers={"X-Guest-Session-Token": tok_a}),
        )
        self.assertEqual(len(hist_ok["messages"]), 2)

        # Anonymous caller without capability token -> 403
        with self.assertRaises(HTTPException) as ctx_missing:
            main_mod.get_chat_history("guest-a-sid", _make_request("GET", "/api/chat/history/guest-a-sid"))
        self.assertEqual(ctx_missing.exception.status_code, 403)

        # Guest B (different session & capability token) cannot read or continue Guest A's chat
        guest_b = session_store.create_session(session_id="guest-b-sid", db_path=self.sess_db)
        tok_b = guest_b["guest_session_token"]
        with self.assertRaises(HTTPException) as ctx_cross_read:
            main_mod.get_chat_history(
                "guest-a-sid",
                _make_request("GET", "/api/chat/history/guest-a-sid", headers={"X-Guest-Session-Token": tok_b}),
            )
        self.assertEqual(ctx_cross_read.exception.status_code, 403)

        with self.assertRaises(HTTPException) as ctx_cross_chat:
            main_mod.chat(
                main_mod.ChatRequest(message="Hijack", session_id="guest-a-sid"),
                Response(),
                _make_request("POST", "/api/chat", headers={"X-Guest-Session-Token": tok_b}),
            )
        self.assertEqual(ctx_cross_chat.exception.status_code, 403)

        # Expired guest capability is rejected & cleared
        expired_iso = (datetime.now(timezone.utc) - timedelta(minutes=5)).isoformat()
        with sqlite3.connect(self.sess_db) as conn:
            conn.execute("UPDATE sessions SET guest_token_expires_at = ? WHERE session_id = ?", (expired_iso, "guest-b-sid"))
            conn.commit()
        with self.assertRaises(HTTPException) as ctx_exp:
            main_mod.get_chat_history(
                "guest-b-sid",
                _make_request("GET", "/api/chat/history/guest-b-sid", headers={"X-Guest-Session-Token": tok_b}),
            )
        self.assertEqual(ctx_exp.exception.status_code, 403)

        # Binding Guest A's session to authenticated user invalidates guest capability token
        user_a, user_tok = self._login("adopt_owner@example.com")
        session_store.update_session_user("guest-a-sid", user_a["user_id"], db_path=self.sess_db)
        with self.assertRaises(HTTPException) as ctx_old_guest:
            main_mod.get_chat_history(
                "guest-a-sid",
                _make_request("GET", "/api/chat/history/guest-a-sid", headers={"X-Guest-Session-Token": tok_a}),
            )
        self.assertEqual(ctx_old_guest.exception.status_code, 403)

        hist_user = main_mod.get_chat_history(
            "guest-a-sid",
            _make_request("GET", "/api/chat/history/guest-a-sid", headers={"Authorization": f"Bearer {user_tok}"}),
        )
        self.assertEqual(len(hist_user["messages"]), 2)


if __name__ == "__main__":
    unittest.main()

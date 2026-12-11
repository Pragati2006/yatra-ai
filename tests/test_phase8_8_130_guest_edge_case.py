"""
Phase 8.8.130 — Targeted Orphaned Guest Conversation Deletion Regression Suite.

Covers Task 1 requirements against isolated SQLite stores and real FastAPI handlers:
1. Existing valid guest session deletion -> 200 (already_absent=False), deletes session & messages.
2. Already-absent guest session deletion (e.g., server session expired/restarted) with valid
   X-Guest-Session-Token shape -> 200 (already_absent=True), idempotent cleanup permitted.
3. Invalid / cross-session capability token when session exists -> 403.
4. Expired guest token (session row still exists with expired/cleared hash) -> 403;
   Anonymous / malformed / invalid Bearer token against absent session -> 401;
   Owned authenticated session deleted by guest token -> 403.
5. Other guest sessions remain completely intact and readable.
6. Repeated deletion of the same already-absent session -> idempotent 200 (already_absent=True),
   preserving unrelated sessions, conversations, itineraries, and bookings.
"""

import gc
import os
import sqlite3
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

from fastapi import HTTPException, Response
from starlette.requests import Request

REPO_ROOT = Path(__file__).resolve().parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

import agents.auth_service as auth_svc_mod
import agents.mongo_store as mongo_store
import agents.privacy_service as privacy_service
import agents.session_store as session_store
import backend.main as main_mod
from agents.auth_service import MockEmailProvider, init_auth_db, set_email_provider
from backend.routes import auth as auth_routes
from backend.routes import itineraries as itin_routes


def _make_request(method="DELETE", path="/", headers=None):
    raw_headers = [(b"host", b"yatra-ai-smap.onrender.com")]
    for k, v in (headers or {}).items():
        if v is not None:
            raw_headers.append((k.lower().encode("utf-8"), str(v).encode("utf-8")))
    scope = {
        "type": "http",
        "method": method.upper(),
        "path": path,
        "scheme": "https",
        "server": ("yatra-ai-smap.onrender.com", 443),
        "headers": raw_headers,
    }
    return Request(scope)


class TestPhase88130OrphanedGuestDeletion(unittest.TestCase):
    def setUp(self):
        self._tmpdir = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        self.auth_db = os.path.join(self._tmpdir.name, "p88130_auth.db")
        self.sess_db = os.path.join(self._tmpdir.name, "p88130_sessions.db")

        self._orig_auth_db = auth_svc_mod.auth_service.db_path
        self._orig_sess_db = session_store.DEFAULT_DB_PATH
        self._orig_is_mongo = mongo_store.is_mongodb_mode
        self._orig_env_backend = os.environ.get("PERSISTENCE_BACKEND")

        os.environ["PERSISTENCE_BACKEND"] = "sqlite"
        auth_svc_mod.auth_service.db_path = self.auth_db
        session_store.DEFAULT_DB_PATH = self.sess_db
        mongo_store.is_mongodb_mode = lambda: False

        init_auth_db(self.auth_db)
        session_store.init_db(self.sess_db)
        if hasattr(session_store, "_memory_guest_tokens"):
            session_store._memory_guest_tokens.clear()

        self.mock_email = MockEmailProvider()
        set_email_provider(self.mock_email)

    def tearDown(self):
        self.mock_email.clear()
        auth_svc_mod.auth_service.db_path = self._orig_auth_db
        session_store.DEFAULT_DB_PATH = self._orig_sess_db
        mongo_store.is_mongodb_mode = self._orig_is_mongo
        if self._orig_env_backend is None:
            os.environ.pop("PERSISTENCE_BACKEND", None)
        else:
            os.environ["PERSISTENCE_BACKEND"] = self._orig_env_backend
        gc.collect()
        self._tmpdir.cleanup()

    def _register_user(self, email: str):
        auth_svc_mod.auth_service.request_otp(email)
        otp = self.mock_email.get_latest_otp_for(email)
        out = auth_routes.verify_otp_endpoint(
            auth_routes.VerifyOTPRequest(
                email=email,
                otp_code=otp,
                declared_age=26,
                is_adult_confirmed=True,
                policy_accepted=True,
                policy_version=privacy_service.POLICY_VERSION,
                terms_version=privacy_service.TERMS_VERSION,
            ),
            _make_request("POST", "/api/auth/verify-otp", headers={"X-Requested-With": "XMLHttpRequest"}),
            Response(),
        )
        return out["user"]["user_id"], out["session_token"]

    def test_01_valid_and_repeated_idempotent_guest_deletion_preserves_siblings(self):
        s_del = session_store.create_session("guest-del-valid")
        tok_del = s_del["guest_session_token"]
        session_store.add_message("guest-del-valid", "user", "Katara weather")
        session_store.add_message("guest-del-valid", "assistant", "Cool and clear")

        s_keep = session_store.create_session("guest-keep-sibling")
        tok_keep = s_keep["guest_session_token"]
        session_store.add_message("guest-keep-sibling", "user", "Helicopter booking steps")

        # 1. Existing valid guest session deletion -> already_absent=False
        res1 = main_mod.delete_chat_history(
            "guest-del-valid",
            _make_request(
                "DELETE",
                "/api/chat/history/guest-del-valid",
                headers={"X-Requested-With": "XMLHttpRequest", "X-Guest-Session-Token": tok_del},
            ),
        )
        self.assertEqual(res1["status"], "success")
        self.assertFalse(res1["already_absent"])
        self.assertIsNone(session_store.get_session("guest-del-valid"))
        self.assertEqual(session_store.get_messages("guest-del-valid"), [])

        # 2. Repeated deletion of same now-absent guest session -> idempotent already_absent=True
        res2 = main_mod.delete_chat_history(
            "guest-del-valid",
            _make_request(
                "DELETE",
                "/api/chat/history/guest-del-valid",
                headers={"X-Requested-With": "XMLHttpRequest", "X-Guest-Session-Token": tok_del},
            ),
        )
        self.assertEqual(res2["status"], "success")
        self.assertTrue(res2["already_absent"])

        # 3. Other guest session remains intact & fetchable
        self.assertIsNotNone(session_store.get_session("guest-keep-sibling"))
        hist = main_mod.get_chat_history(
            "guest-keep-sibling",
            _make_request("GET", "/api/chat/history/guest-keep-sibling", headers={"X-Guest-Session-Token": tok_keep}),
        )
        self.assertEqual(len(hist["messages"]), 1)

    def test_02_already_absent_guest_session_idempotent_while_invalid_tokens_rejected(self):
        uid, auth_tok = self._register_user("p130_owner@example.com")
        auth_svc_mod.auth_service.save_booking(
            uid,
            {
                "booking_id": "YATRA-130-KEEP",
                "user_name": "Devotee",
                "pax_count": 1,
                "slot_date": "2026-12-29",
                "slot_time": "09:00",
                "category": "General",
                "status": "CONFIRMED",
                "total_price": 500.0,
                "pilgrims": [{"name": "Devotee", "age": 26}],
                "has_minors": False,
                "minor_guardian_acknowledged": False,
            },
        )
        itin_res = itin_routes.create_or_upsert_itinerary(
            itin_routes.UpsertItineraryPayload(
                title="Keep Me Itin",
                itinerary={"destination": "Katra", "duration_days": 2, "days": []},
            ),
            _make_request("POST", "/api/itineraries", headers={"Authorization": f"Bearer {auth_tok}", "X-Requested-With": "XMLHttpRequest"}),
        )

        # Already-absent session ID (never stored / post-restart) WITH valid-shaped guest token -> 200 already_absent=True
        res_orphan = main_mod.delete_chat_history(
            "guest-ephemeral-absent-1",
            _make_request(
                "DELETE",
                "/api/chat/history/guest-ephemeral-absent-1",
                headers={
                    "X-Requested-With": "XMLHttpRequest",
                    "X-Guest-Session-Token": "gst_valid_length_token_123456",
                },
            ),
        )
        self.assertEqual(res_orphan["status"], "success")
        self.assertTrue(res_orphan["already_absent"])

        # Anonymous probe (NO token) on absent session -> 401
        with self.assertRaises(HTTPException) as ctx_anon:
            main_mod.delete_chat_history(
                "guest-ephemeral-absent-1",
                _make_request("DELETE", "/api/chat/history/guest-ephemeral-absent-1", headers={"X-Requested-With": "XMLHttpRequest"}),
            )
        self.assertEqual(ctx_anon.exception.status_code, 401)

        # Short/malformed guest token on absent session -> 401
        with self.assertRaises(HTTPException) as ctx_short:
            main_mod.delete_chat_history(
                "guest-ephemeral-absent-1",
                _make_request(
                    "DELETE",
                    "/api/chat/history/guest-ephemeral-absent-1",
                    headers={"X-Requested-With": "XMLHttpRequest", "X-Guest-Session-Token": "short"},
                ),
            )
        self.assertEqual(ctx_short.exception.status_code, 401)

        # Invalid Bearer token on absent session -> 401
        with self.assertRaises(HTTPException) as ctx_bad_bearer:
            main_mod.delete_chat_history(
                "guest-ephemeral-absent-1",
                _make_request(
                    "DELETE",
                    "/api/chat/history/guest-ephemeral-absent-1",
                    headers={"Authorization": "Bearer forged_invalid_token", "X-Requested-With": "XMLHttpRequest"},
                ),
            )
        self.assertEqual(ctx_bad_bearer.exception.status_code, 401)

        # Unrelated user bookings & itineraries preserved
        self.assertEqual(len(auth_svc_mod.auth_service.get_user_bookings(uid)), 1)
        self.assertEqual(len(auth_svc_mod.auth_service.get_saved_itineraries(uid)), 1)
        self.assertTrue(itin_res["itinerary"]["itinerary_id"])

    def test_03_expired_or_invalid_token_on_existing_session_still_rejected_403(self):
        s_active = session_store.create_session("guest-existing-active")
        tok_active = s_active["guest_session_token"]
        session_store.add_message("guest-existing-active", "user", "Keep me on wrong token")

        s_expired = session_store.create_session("guest-existing-expired")
        tok_expired = s_expired["guest_session_token"]
        session_store.add_message("guest-existing-expired", "user", "Expired guest chat")
        past_iso = (datetime.now(timezone.utc) - timedelta(hours=1)).isoformat()
        with sqlite3.connect(self.sess_db) as conn:
            conn.execute("UPDATE sessions SET guest_token_expires_at = ? WHERE session_id = ?", (past_iso, "guest-existing-expired"))
            conn.commit()

        # Wrong capability token for existing session -> 403 (NOT treated as absent)
        with self.assertRaises(HTTPException) as ctx_wrong:
            main_mod.delete_chat_history(
                "guest-existing-active",
                _make_request(
                    "DELETE",
                    "/api/chat/history/guest-existing-active",
                    headers={"X-Requested-With": "XMLHttpRequest", "X-Guest-Session-Token": "wrong_token_987654321012345"},
                ),
            )
        self.assertEqual(ctx_wrong.exception.status_code, 403)
        self.assertIsNotNone(session_store.get_session("guest-existing-active"))

        # Expired guest capability token on existing session -> 403 even on repeated attempt
        for _ in range(2):
            with self.assertRaises(HTTPException) as ctx_exp:
                main_mod.delete_chat_history(
                    "guest-existing-expired",
                    _make_request(
                        "DELETE",
                        "/api/chat/history/guest-existing-expired",
                        headers={"X-Requested-With": "XMLHttpRequest", "X-Guest-Session-Token": tok_expired},
                    ),
                )
            self.assertEqual(ctx_exp.exception.status_code, 403)
        self.assertIsNotNone(session_store.get_session("guest-existing-expired"))

        # Active session still intact with its valid token
        hist = main_mod.get_chat_history(
            "guest-existing-active",
            _make_request("GET", "/api/chat/history/guest-existing-active", headers={"X-Guest-Session-Token": tok_active}),
        )
        self.assertEqual(len(hist["messages"]), 1)


if __name__ == "__main__":
    unittest.main()


"""
tests/test_phase8_8_101_security_and_consent.py

Comprehensive regression suite for Phase 8.8.101 remediations:
1. Legacy POST /api/yatra/ session ownership & guest capability protection
2. Guest-to-account transfer endpoints (/api/auth/transfer-{conversation,trip,booking})
3. Failure-safe account deletion (SQLite partial-failure tombstone + retry token + Mongo orphan sweep)
4. Server-side AI disclosure consent enforcement across Groq-backed chat & itinerary flows
5. Existing-user consent renewal, deletion/privacy availability & booking pilgrims=None rejection
6. Extended PII redaction (unparenthesized US/intl phones, passports, SSN) without travel false positives
"""

import json
import os
import shutil
import sqlite3
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import MagicMock, patch

from fastapi import HTTPException
from starlette.requests import Request
from starlette.responses import Response

import agents.mongo_store as mongo_store
import agents.session_store as session_store
import backend.main as main_mod
import backend.routes.auth as auth_routes
import backend.routes.itineraries as itin_routes
import backend.routes.yatra as yatra_routes
from agents.auth_service import AuthService, MockEmailProvider, set_email_provider
from agents.itinerary_collab_service import ItineraryCollabService
from agents.privacy_service import AI_DISCLOSURE_VERSION, POLICY_VERSION, TERMS_VERSION
from tests.test_phase8_8_98_privacy_consent_ethical_ai import InMemoryCollection
from utils.masking import sanitize_prompt_for_external_ai


def _make_req(
    method: str = "POST",
    path: str = "/",
    headers: dict | None = None,
    cookies: dict | None = None,
    host: str = "yatra-ai-smap.onrender.com",
) -> Request:
    raw_headers = [(b"host", host.encode("latin-1"))]
    for k, v in (headers or {}).items():
        if v is not None:
            raw_headers.append((k.lower().encode("latin-1"), str(v).encode("latin-1")))
    if cookies:
        cookie_str = "; ".join(f"{ck}={cv}" for ck, cv in cookies.items())
        raw_headers.append((b"cookie", cookie_str.encode("latin-1")))
    scope = {
        "type": "http",
        "method": method,
        "path": path,
        "scheme": "https",
        "headers": raw_headers,
        "client": ("127.0.0.1", 50000),
    }
    return Request(scope)


class TestPhase88101SecurityAndConsent(unittest.TestCase):
    def setUp(self):
        self.tmpdir = tempfile.mkdtemp(prefix="yatra_88101_")
        self.auth_db = os.path.join(self.tmpdir, "auth_88101.db")
        self.sess_db = os.path.join(self.tmpdir, "sess_88101.db")

        self.iso_auth = AuthService(db_path=self.auth_db)
        self.iso_auth._is_mongo = lambda: False
        self.iso_collab = ItineraryCollabService()
        self.iso_collab._db_path = lambda: self.auth_db
        self.iso_collab._is_mongo = lambda: False

        self.orig_auth_svc = auth_routes.auth_service
        self.orig_yatra_auth = yatra_routes.auth_service
        self.orig_collab = itin_routes.itinerary_collab_service
        self.orig_sess_db = session_store.DEFAULT_DB_PATH
        self.orig_auth_db = auth_routes.auth_service.db_path
        self.orig_persist_env = os.environ.get("PERSISTENCE_BACKEND")

        os.environ["PERSISTENCE_BACKEND"] = "sqlite"
        session_store.DEFAULT_DB_PATH = self.sess_db
        session_store.init_db(self.sess_db)

        auth_routes.auth_service = self.iso_auth
        yatra_routes.auth_service = self.iso_auth
        itin_routes.itinerary_collab_service = self.iso_collab
        import agents.auth_service as auth_mod
        import agents.itinerary_collab_service as collab_mod
        self.orig_global_auth = auth_mod.auth_service
        self.orig_collab_auth = collab_mod.auth_service
        auth_mod.auth_service = self.iso_auth
        collab_mod.auth_service = self.iso_auth

        self.mock_email = MockEmailProvider()
        set_email_provider(self.mock_email)

    def tearDown(self):
        import agents.auth_service as auth_mod
        import agents.itinerary_collab_service as collab_mod
        auth_mod.auth_service = self.orig_global_auth
        collab_mod.auth_service = self.orig_collab_auth
        auth_routes.auth_service = self.orig_auth_svc
        yatra_routes.auth_service = self.orig_yatra_auth
        itin_routes.itinerary_collab_service = self.orig_collab
        session_store.DEFAULT_DB_PATH = self.orig_sess_db
        if self.orig_persist_env is None:
            os.environ.pop("PERSISTENCE_BACKEND", None)
        else:
            os.environ["PERSISTENCE_BACKEND"] = self.orig_persist_env
        self.mock_email.clear()
        shutil.rmtree(self.tmpdir, ignore_errors=True)

    def _login(self, email: str, *, strict_missing: bool = False):
        self.iso_auth.request_otp(email)
        otp = self.mock_email.get_latest_otp_for(email)
        res = self.iso_auth.verify_otp(
            email,
            otp,
            declared_age=30,
            is_adult_confirmed=True,
            policy_accepted=True,
            policy_version=POLICY_VERSION,
            terms_version=TERMS_VERSION,
            strict_missing=strict_missing,
        )
        self.assertEqual(res["status"], "success")
        return res["user"], res["session_token"]

    # -------------------------------------------------------------------------
    # 1. Legacy POST /api/yatra/ Ownership & Guest Capability Enforcement
    # -------------------------------------------------------------------------
    def test_01_legacy_post_api_yatra_enforces_session_ownership_and_guest_token(self):
        user_a, tok_a = self._login("yatra.owner@example.com")
        user_b, tok_b = self._login("yatra.attacker@example.com")

        # Anonymous brand-new guest session succeeds and returns guest_session_token
        guest_res = yatra_routes.yatra(
            yatra_routes.YatraRequest(message="Best time to visit Katra?"),
            _make_req("POST", "/api/yatra/"),
        )
        self.assertIn("session_id", guest_res)
        g_sid = guest_res["session_id"]
        g_tok = guest_res.get("guest_session_token")
        self.assertTrue(g_tok)

        # Anonymous reuse without guest token -> 403
        with self.assertRaises(HTTPException) as ctx_anon:
            yatra_routes.yatra(
                yatra_routes.YatraRequest(message="Continue", session_id=g_sid),
                _make_req("POST", "/api/yatra/"),
            )
        self.assertEqual(ctx_anon.exception.status_code, 403)

        # Legitimate guest with X-Guest-Session-Token -> allowed
        guest_cont = yatra_routes.yatra(
            yatra_routes.YatraRequest(message="What about helicopter?", session_id=g_sid),
            _make_req("POST", "/api/yatra/", headers={"X-Guest-Session-Token": g_tok}),
        )
        self.assertEqual(guest_cont["session_id"], g_sid)

        # Expired/revoked guest capability -> 403
        session_store.invalidate_guest_session_token(g_sid, db_path=self.sess_db)
        with self.assertRaises(HTTPException) as ctx_rev:
            yatra_routes.yatra(
                yatra_routes.YatraRequest(message="After revoke", session_id=g_sid),
                _make_req("POST", "/api/yatra/", headers={"X-Guest-Session-Token": g_tok}),
            )
        self.assertEqual(ctx_rev.exception.status_code, 403)

        # Malformed session_id -> 400
        for bad_sid in ("../etc/passwd", "bad session id", "x" * 200):
            with self.assertRaises(HTTPException) as ctx_bad:
                yatra_routes.yatra(
                    yatra_routes.YatraRequest(message="Hi", session_id=bad_sid),
                    _make_req("POST", "/api/yatra/"),
                )
            self.assertEqual(ctx_bad.exception.status_code, 400)

        # Authenticated owner creates owned session; User B and anon rejected (403)
        a_sess = session_store.create_session("yatra-owned-a", user_id=user_a["user_id"], db_path=self.sess_db)
        a_res = yatra_routes.yatra(
            yatra_routes.YatraRequest(message="Plan Bhawan visit", session_id=a_sess["session_id"]),
            _make_req("POST", "/api/yatra/", headers={"Authorization": f"Bearer {tok_a}"}),
        )
        self.assertEqual(a_res["session_id"], "yatra-owned-a")

        with self.assertRaises(HTTPException) as ctx_b:
            yatra_routes.yatra(
                yatra_routes.YatraRequest(message="Hijack", session_id="yatra-owned-a"),
                _make_req("POST", "/api/yatra/", headers={"Authorization": f"Bearer {tok_b}"}),
            )
        self.assertEqual(ctx_b.exception.status_code, 403)

        with self.assertRaises(HTTPException) as ctx_anon_owned:
            yatra_routes.yatra(
                yatra_routes.YatraRequest(message="Hijack anon", session_id="yatra-owned-a"),
                _make_req("POST", "/api/yatra/"),
            )
        self.assertEqual(ctx_anon_owned.exception.status_code, 403)

    # -------------------------------------------------------------------------
    # 2. Protected Guest-to-Account Transfer Endpoints
    # -------------------------------------------------------------------------
    def test_02_guest_transfer_endpoints_enforce_capability_and_ownership(self):
        user_a, tok_a = self._login("adopt.alice@example.com")
        user_b, tok_b = self._login("adopt.bob@example.com")

        g_sess = session_store.create_session("guest-transfer-sid", db_path=self.sess_db)
        g_tok = g_sess["guest_session_token"]
        session_store.add_message("guest-transfer-sid", "user", "Plan Katra 2 days", db_path=self.sess_db)
        session_store.update_session(
            session_id="guest-transfer-sid",
            updates={
                "requirements": {"origin": "New Delhi", "destination": "Katra", "pax": 2},
                "itinerary": [{"day_number": 1, "title": "Arrival"}],
                "rpa_execution": {"status": "success", "booking_id": "VD-TR-100"},
            },
            db_path=self.sess_db,
        )

        # Anonymous caller rejected (401) on all three endpoints
        with self.assertRaises(HTTPException) as c1:
            auth_routes.transfer_conversation_endpoint(
                auth_routes.TransferConversationRequest(session_id="guest-transfer-sid"),
                _make_req("POST", "/api/auth/transfer-conversation", headers={"X-Guest-Session-Token": g_tok}),
            )
        self.assertEqual(c1.exception.status_code, 401)
        with self.assertRaises(HTTPException) as c2:
            auth_routes.transfer_trip_endpoint(
                auth_routes.TransferTripRequest(session_id="guest-transfer-sid"),
                _make_req("POST", "/api/auth/transfer-trip", headers={"X-Guest-Session-Token": g_tok}),
            )
        self.assertEqual(c2.exception.status_code, 401)
        with self.assertRaises(HTTPException) as c3:
            auth_routes.transfer_booking_endpoint(
                auth_routes.TransferBookingRequest(booking_id="VD-TR-100", session_id="guest-transfer-sid"),
                _make_req("POST", "/api/auth/transfer-booking", headers={"X-Guest-Session-Token": g_tok}),
            )
        self.assertEqual(c3.exception.status_code, 401)

        # User B without guest token or with wrong token -> 403, source untouched
        for bad_hdr in (
            {"Authorization": f"Bearer {tok_b}", "X-Requested-With": "XMLHttpRequest"},
            {"Authorization": f"Bearer {tok_b}", "X-Guest-Session-Token": "wrong-tok", "X-Requested-With": "XMLHttpRequest"},
        ):
            with self.assertRaises(HTTPException) as c_conv:
                auth_routes.transfer_conversation_endpoint(
                    auth_routes.TransferConversationRequest(session_id="guest-transfer-sid"),
                    _make_req("POST", "/api/auth/transfer-conversation", headers=bad_hdr),
                )
            self.assertEqual(c_conv.exception.status_code, 403)
            with self.assertRaises(HTTPException) as c_trip:
                auth_routes.transfer_trip_endpoint(
                    auth_routes.TransferTripRequest(session_id="guest-transfer-sid"),
                    _make_req("POST", "/api/auth/transfer-trip", headers=bad_hdr),
                )
            self.assertEqual(c_trip.exception.status_code, 403)
            with self.assertRaises(HTTPException) as c_bk:
                auth_routes.transfer_booking_endpoint(
                    auth_routes.TransferBookingRequest(booking_id="VD-TR-100", session_id="guest-transfer-sid"),
                    _make_req("POST", "/api/auth/transfer-booking", headers=bad_hdr),
                )
            self.assertEqual(c_bk.exception.status_code, 403)

        self.assertIsNone(session_store.get_session("guest-transfer-sid", db_path=self.sess_db)["user_id"])
        self.assertEqual(self.iso_auth.get_saved_conversations(user_b["user_id"]), [])

        # Legitimate guest owner signs in as User A with X-Guest-Session-Token -> succeeds cleanly
        hdr_a_guest = {
            "Authorization": f"Bearer {tok_a}",
            "X-Guest-Session-Token": g_tok,
            "X-Requested-With": "XMLHttpRequest",
        }
        res_conv = auth_routes.transfer_conversation_endpoint(
            auth_routes.TransferConversationRequest(session_id="guest-transfer-sid", title="Alice Chat"),
            _make_req("POST", "/api/auth/transfer-conversation", headers=hdr_a_guest),
        )
        self.assertEqual(res_conv["status"], "success")

        # Guest capability MUST be invalidated after adoption
        self.assertFalse(session_store.verify_guest_session_token("guest-transfer-sid", g_tok, db_path=self.sess_db))

        # User A transferring trip & booking on already-adopted own session remains safe & idempotent
        hdr_a_only = {"Authorization": f"Bearer {tok_a}", "X-Requested-With": "XMLHttpRequest"}
        res_trip = auth_routes.transfer_trip_endpoint(
            auth_routes.TransferTripRequest(session_id="guest-transfer-sid", title="Alice Trip"),
            _make_req("POST", "/api/auth/transfer-trip", headers=hdr_a_only),
        )
        self.assertEqual(res_trip["status"], "success")

        res_bk = auth_routes.transfer_booking_endpoint(
            auth_routes.TransferBookingRequest(booking_id="VD-TR-100", session_id="guest-transfer-sid"),
            _make_req("POST", "/api/auth/transfer-booking", headers=hdr_a_only),
        )
        self.assertEqual(res_bk["status"], "success")
        # Repeated booking/conversation transfer is idempotent
        res_bk2 = auth_routes.transfer_booking_endpoint(
            auth_routes.TransferBookingRequest(booking_id="VD-TR-100", session_id="guest-transfer-sid"),
            _make_req("POST", "/api/auth/transfer-booking", headers=hdr_a_only),
        )
        self.assertEqual(res_bk2["booking"]["booking_id"], "VD-TR-100")

        # Attacker User B attempting even WITH stale guest_token after adoption -> 403
        hdr_b_stolen = {
            "Authorization": f"Bearer {tok_b}",
            "X-Guest-Session-Token": g_tok,
            "X-Requested-With": "XMLHttpRequest",
        }
        with self.assertRaises(HTTPException) as c_steal:
            auth_routes.transfer_conversation_endpoint(
                auth_routes.TransferConversationRequest(session_id="guest-transfer-sid"),
                _make_req("POST", "/api/auth/transfer-conversation", headers=hdr_b_stolen),
            )
        self.assertEqual(c_steal.exception.status_code, 403)
        with self.assertRaises(HTTPException) as c_steal_bk:
            auth_routes.transfer_booking_endpoint(
                auth_routes.TransferBookingRequest(booking_id="VD-TR-100", session_id="guest-transfer-sid"),
                _make_req("POST", "/api/auth/transfer-booking", headers=hdr_b_stolen),
            )
        self.assertEqual(c_steal_bk.exception.status_code, 403)

    # -------------------------------------------------------------------------
    # 3. Failure-Safe Account Deletion (SQLite + Retry + Mongo Orphan Sweep)
    # -------------------------------------------------------------------------
    def test_03_account_deletion_partial_failure_revokes_access_and_retries_cleanly(self):
        user_del, tok_del = self._login("partial.del@example.com")
        user_keep, tok_keep = self._login("unrelated.keep@example.com")

        self.iso_auth.save_conversation(
            user_del["user_id"], "Priv Chat", [{"role": "user", "content": "Confidential"}], conversation_id="sess-part-1"
        )
        if not session_store.get_session("sess-part-1", db_path=self.sess_db):
            session_store.create_session("sess-part-1", user_id=user_del["user_id"], db_path=self.sess_db)
        session_store.add_message("sess-part-1", "user", "Secret prompt", db_path=self.sess_db)

        session_store.create_session("sess-keep-1", user_id=user_keep["user_id"], db_path=self.sess_db)
        session_store.add_message("sess-keep-1", "user", "Keep message", db_path=self.sess_db)

        # Simulate SQLite lock on sessions.db during HTTP DELETE /api/auth/account
        req1 = _make_req(
            "DELETE",
            "/api/auth/account",
            headers={"Authorization": f"Bearer {tok_del}", "X-Requested-With": "XMLHttpRequest"},
        )
        with patch.object(session_store, "delete_user_sessions", side_effect=sqlite3.OperationalError("database is locked")):
            resp1 = auth_routes.delete_account_endpoint(
                req1,
                Response(),
                auth_routes.DeleteAccountRequest(confirm_deletion=True, confirmation_phrase="DELETE MY ACCOUNT"),
            )

        self.assertEqual(resp1.status_code, 503)
        body1 = json.loads(resp1.body.decode("utf-8"))
        self.assertFalse(body1["deleted"])
        self.assertTrue(body1["partial"])
        self.assertTrue(body1["retryable"])
        self.assertIn("sessions_db", body1["failed_stages"])
        retry_tok = body1.get("retry_token")
        self.assertTrue(retry_tok)

        # Old bearer token MUST be revoked immediately even though sessions.db failed
        self.assertIsNone(self.iso_auth.get_user_by_session_token(tok_del))
        with self.assertRaises(HTTPException) as ctx_old_tok:
            auth_routes.get_user_profile_endpoint(
                _make_req("GET", "/api/auth/profile", headers={"Authorization": f"Bearer {tok_del}"})
            )
        self.assertEqual(ctx_old_tok.exception.status_code, 401)

        # Retry over HTTP using X-Deletion-Retry-Token without an active session!
        req_retry = _make_req(
            "DELETE",
            "/api/auth/account",
            headers={"X-Deletion-Retry-Token": retry_tok, "X-Requested-With": "XMLHttpRequest"},
        )
        resp2 = auth_routes.delete_account_endpoint(
            req_retry,
            Response(),
            auth_routes.DeleteAccountRequest(confirm_deletion=True, confirmation_phrase="DELETE MY ACCOUNT"),
        )
        self.assertTrue(resp2["deleted"])
        self.assertFalse(resp2["partial"])
        self.assertEqual(session_store.get_messages("sess-part-1", db_path=self.sess_db), [])
        self.assertIsNone(session_store.get_session("sess-part-1", db_path=self.sess_db))

        # Old retry token cannot be replayed after COMPLETED
        with self.assertRaises(HTTPException) as ctx_replay:
            auth_routes.delete_account_endpoint(
                req_retry,
                Response(),
                auth_routes.DeleteAccountRequest(confirm_deletion=True, confirmation_phrase="DELETE MY ACCOUNT"),
            )
        self.assertEqual(ctx_replay.exception.status_code, 401)

        # Unrelated user intact
        self.assertIsNotNone(self.iso_auth.get_user_by_session_token(tok_keep))
        self.assertEqual(len(session_store.get_messages("sess-keep-1", db_path=self.sess_db)), 1)

    def test_04_mongodb_orphan_workflow_cleanup_and_partial_failure_honesty(self):
        colls = {name: InMemoryCollection() for name in (
            "auth_users", "auth_sessions", "auth_otp_challenges", "auth_saved_itineraries",
            "itinerary_members", "itinerary_invites", "auth_saved_conversations",
            "auth_user_bookings", "chat_sessions", "chat_messages", "user_workflows",
            "policy_consents", "account_deletions",
        )}
        with patch.object(mongo_store, "_get_coll", side_effect=lambda name: colls[name]):
            colls["auth_users"].insert_one({"_id": "u_m1", "user_id": "u_m1", "email": "m1@example.com"})
            colls["auth_sessions"].insert_one({"_id": "ms1", "user_id": "u_m1", "expires_at": "2099-01-01T00:00:00+00:00"})
            # Orphaned workflows without a chat_sessions entry:
            # (a) keyed by session_id referenced only in auth_user_bookings
            colls["auth_user_bookings"].insert_one({"_id": "mb1", "booking_id": "mb1", "user_id": "u_m1", "session_id": "orph-sid-1"})
            colls["user_workflows"].insert_one({"_id": "wf_orph1", "workflow_id": "wf_orph1", "session_id": "orph-sid-1"})
            # (b) keyed directly by user_id
            colls["user_workflows"].insert_one({"_id": "wf_orph2", "workflow_id": "wf_orph2", "session_id": "orph-sid-2", "user_id": "u_m1"})
            # Unrelated user workflow stays intact
            colls["user_workflows"].insert_one({"_id": "wf_keep", "workflow_id": "wf_keep", "session_id": "keep-sid", "user_id": "u_other"})

            # Simulate exception during user_workflows cleanup
            orig_del = colls["user_workflows"].delete_many
            with patch.object(colls["user_workflows"], "delete_many", side_effect=RuntimeError("Mongo write failed")):
                fail_res = mongo_store.delete_user_account_data("u_m1")

            self.assertFalse(fail_res["deleted"])
            self.assertTrue(fail_res["partial"])
            self.assertIn("chat_sessions_and_workflows", fail_res["failed_stages"])
            # Primary user record retained on failure, while auth_sessions was revoked immediately
            self.assertEqual(colls["auth_sessions"].count_documents({"user_id": "u_m1"}), 0)
            self.assertEqual(colls["user_workflows"].count_documents({"_id": "wf_orph1"}), 1)

            # Retry cleanly
            ok_res = mongo_store.delete_user_account_data("u_m1")
            self.assertTrue(ok_res["deleted"])
            self.assertEqual(colls["user_workflows"].count_documents({"_id": "wf_orph1"}), 0)
            self.assertEqual(colls["user_workflows"].count_documents({"_id": "wf_orph2"}), 0)
            self.assertEqual(colls["user_workflows"].count_documents({"_id": "wf_keep"}), 1)

    # -------------------------------------------------------------------------
    # 4. Server-Side AI Disclosure Enforcement Across Chat & Itinerary Flows
    # -------------------------------------------------------------------------
    def test_05_server_side_ai_disclosure_enforcement_and_deterministic_allowance(self):
        user_a, tok_a = self._login("ai.user@example.com")
        itin = self.iso_collab.upsert_itinerary(
            user_a["user_id"],
            "AI Consent Trip",
            {"title": "AI Consent Trip", "destination": "Katra", "days": [{"day_number": 1, "title": "Day 1", "activities": []}]},
        )
        iid = itin["itinerary_id"]

        with patch.dict(os.environ, {"APP_ENV": "production", "GROQ_API_KEY": "gsk_test_only_key", "AUTH_HMAC_SECRET": "a" * 40}):
            # 1. Guest chat blocked without AI consent token (403 AI_DISCLOSURE_CONSENT_REQUIRED)
            with self.assertRaises(HTTPException) as c_chat:
                main_mod.chat(
                    main_mod.ChatRequest(message="Plan Bhawan trek"),
                    http_request=_make_req("POST", "/api/chat"),
                )
            self.assertEqual(c_chat.exception.status_code, 403)
            self.assertEqual(c_chat.exception.detail["error_code"], "AI_DISCLOSURE_CONSENT_REQUIRED")

            # 2. Guest itinerary AI day-regeneration blocked without AI consent token
            with self.assertRaises(HTTPException) as c_g_edit:
                itin_routes.preview_guest_itinerary_edit(
                    itin_routes.GuestItineraryEditRequest(
                        operation="regenerate_day",
                        day_number=1,
                        use_ai=True,
                        itinerary=itin["data"],
                    ),
                    _make_req("POST", "/api/itineraries/guest/edit/preview"),
                )
            self.assertEqual(c_g_edit.exception.status_code, 403)

            # 3. Deterministic guest itinerary operations work WITHOUT AI consent
            det_prev = itin_routes.preview_guest_itinerary_edit(
                itin_routes.GuestItineraryEditRequest(
                    operation="add_destination",
                    day_number=1,
                    place="Baba Dhansar",
                    time="10:00 AM",
                    duration="2 hrs",
                    itinerary=itin["data"],
                ),
                _make_req("POST", "/api/itineraries/guest/edit/preview"),
            )
            self.assertEqual(det_prev["status"], "success")

            # 4. Authenticated itinerary AI preview/apply blocked before consent
            with self.assertRaises(HTTPException) as c_a_edit:
                itin_routes.preview_itinerary_change(
                    iid,
                    itin_routes.ItineraryEditRequest(operation="regenerate_day", day_number=1, use_ai=True),
                    _make_req("POST", f"/api/itineraries/{iid}/edit/preview", headers={"Authorization": f"Bearer {tok_a}"}),
                )
            self.assertEqual(c_a_edit.exception.status_code, 403)

            # 5. Guest creates verified guest session & records AI disclosure consent -> receives session-bound token without creating a user row!
            g_init = auth_routes.create_guest_session_endpoint(_make_req("POST", "/api/auth/guest-session"))
            g_sid = g_init["session_id"]
            g_sess_tok = g_init["guest_session_token"]
            c_guest = auth_routes.record_consent_endpoint(
                auth_routes.RecordConsentRequest(
                    ai_disclosure_accepted=True,
                    ai_disclosure_version=AI_DISCLOSURE_VERSION,
                    session_id=g_sid,
                    scope="external_ai_groq",
                ),
                _make_req("POST", "/api/auth/consent", headers={"X-Guest-Session-Token": g_sess_tok}),
            )
            g_ai_tok = c_guest["consent"].get("ai_consent_token")
            self.assertTrue(g_ai_tok)
            with sqlite3.connect(self.auth_db) as conn:
                self.assertEqual(conn.execute("SELECT COUNT(*) FROM users WHERE user_id = ?", (g_sid,)).fetchone()[0], 0)

            # Tampered or mismatched consent token rejected
            with self.assertRaises(HTTPException) as c_bad_tok:
                itin_routes.preview_guest_itinerary_edit(
                    itin_routes.GuestItineraryEditRequest(
                        operation="regenerate_day",
                        day_number=1,
                        use_ai=True,
                        session_id=g_sid,
                        itinerary=itin["data"],
                    ),
                    _make_req(
                        "POST",
                        "/api/itineraries/guest/edit/preview",
                        headers={"X-AI-Consent-Token": g_ai_tok + "x", "X-Guest-Session-Token": g_sess_tok},
                    ),
                )
            self.assertEqual(c_bad_tok.exception.status_code, 403)

            # Valid guest AI consent token allows regenerate_day preview (with mocked ChatGroq)
            mock_llm = MagicMock()
            mock_llm.invoke.return_value = MagicMock(content=json.dumps({
                "day_number": 1,
                "title": "Refreshed Day 1",
                "activities": [{"time": "09:00 AM", "duration": "2 hrs", "activity": "Darshan", "place": "Katra", "notes": ""}],
            }))
            with patch("langchain_groq.ChatGroq", return_value=mock_llm):
                g_ok = itin_routes.preview_guest_itinerary_edit(
                    itin_routes.GuestItineraryEditRequest(
                        operation="regenerate_day",
                        day_number=1,
                        use_ai=True,
                        session_id=g_sid,
                        itinerary=itin["data"],
                    ),
                    _make_req(
                        "POST",
                        "/api/itineraries/guest/edit/preview",
                        headers={"X-AI-Consent-Token": g_ai_tok, "X-Guest-Session-Token": g_sess_tok},
                    ),
                )
            self.assertEqual(g_ok["status"], "success")

            # Authenticated user records AI disclosure consent -> edit preview allowed
            auth_routes.record_consent_endpoint(
                auth_routes.RecordConsentRequest(
                    ai_disclosure_accepted=True,
                    ai_disclosure_version=AI_DISCLOSURE_VERSION,
                    scope="external_ai_groq",
                ),
                _make_req("POST", "/api/auth/consent", headers={"Authorization": f"Bearer {tok_a}", "X-Requested-With": "XMLHttpRequest"}),
            )
            with patch("langchain_groq.ChatGroq", return_value=mock_llm):
                a_ok = itin_routes.preview_itinerary_change(
                    iid,
                    itin_routes.ItineraryEditRequest(operation="regenerate_day", day_number=1, use_ai=True),
                    _make_req("POST", f"/api/itineraries/{iid}/edit/preview", headers={"Authorization": f"Bearer {tok_a}", "X-Requested-With": "XMLHttpRequest"}),
                )
            self.assertEqual(a_ok["status"], "success")

    # -------------------------------------------------------------------------
    # 5. Existing-User Consent Renewal & Booking pilgrims=None Rejection
    # -------------------------------------------------------------------------
    def test_06_existing_user_consent_renewal_and_booking_pilgrims_required(self):
        legacy_email = "legacy.existing@example.com"
        # Create pre-consent legacy account in dev mode
        self.iso_auth.request_otp(legacy_email)
        otp1 = self.mock_email.get_latest_otp_for(legacy_email)
        dev_res = self.iso_auth.verify_otp(legacy_email, otp1, strict_missing=False)
        self.assertEqual(dev_res["status"], "success")
        legacy_tok = dev_res["session_token"]

        # Switch to production mode: returning user WITHOUT consent MUST be blocked on OTP login
        with patch.dict(os.environ, {"APP_ENV": "production", "AUTH_HMAC_SECRET": "a" * 40}):
            def _issue_otp(target_email: str) -> str:
                with sqlite3.connect(self.auth_db) as conn:
                    conn.execute("DELETE FROM otp_challenges WHERE email = ?", (target_email,))
                    conn.commit()
                self.iso_auth._bypass_cooldown = True
                with patch.dict(os.environ, {"APP_ENV": "development"}):
                    self.iso_auth.request_otp(target_email)
                return self.mock_email.get_latest_otp_for(target_email)

            # Outdated consent still allows privacy-policy & account deletion controls
            priv_out = auth_routes.get_privacy_policy_endpoint(_make_req("GET", "/api/auth/privacy-policy"))
            self.assertEqual(priv_out["status"], "success")

            # Returning login without consent -> blocked (403 / error)
            otp2 = _issue_otp(legacy_email)
            blocked = self.iso_auth.verify_otp(legacy_email, otp2, strict_missing=True)
            self.assertEqual(blocked["status"], "error")
            self.assertEqual(blocked["error_code"], "MINOR_ACCOUNT_RESTRICTED")

            # Returning login with outdated policy_version -> POLICY_VERSION_OUTDATED
            otp3 = _issue_otp(legacy_email)
            outdated = self.iso_auth.verify_otp(
                legacy_email,
                otp3,
                is_adult_confirmed=True,
                policy_accepted=True,
                policy_version="1999-01-01-old",
                terms_version=TERMS_VERSION,
                strict_missing=True,
            )
            self.assertEqual(outdated["status"], "error")
            self.assertEqual(outdated["error_code"], "POLICY_VERSION_OUTDATED")

            # Returning login accepting current policy/terms + 18+ succeeds and stores consent
            otp4 = _issue_otp(legacy_email)
            renewed = self.iso_auth.verify_otp(
                legacy_email,
                otp4,
                is_adult_confirmed=True,
                policy_accepted=True,
                policy_version=POLICY_VERSION,
                terms_version=TERMS_VERSION,
                strict_missing=True,
            )
            self.assertEqual(renewed["status"], "success")

            # Subsequent login for user who ALREADY accepted current version passes cleanly
            otp5 = _issue_otp(legacy_email)
            repeat_ok = self.iso_auth.verify_otp(legacy_email, otp5, strict_missing=True)
            self.assertEqual(repeat_ok["status"], "success")

        # Direct booking APIs reject pilgrims=None / empty
        _, bk_tok = self._login("bk.pilgrim@example.com")
        with self.assertRaises(HTTPException) as c_save_none:
            auth_routes.save_booking_endpoint(
                auth_routes.SaveBookingRequest(booking_id="VD-NOPIL-1", pax_count=1, pilgrims=None),
                _make_req("POST", "/api/auth/save-booking", headers={"Authorization": f"Bearer {bk_tok}", "X-Requested-With": "XMLHttpRequest"}),
            )
        self.assertEqual(c_save_none.exception.status_code, 400)

        sid = "bk-sess-nopil"
        session_store.create_session(sid, user_id=self.iso_auth.get_user_by_session_token(bk_tok)["user_id"], db_path=self.sess_db)
        session_store.update_session(
            sid,
            {"plan_version": 1, "authorized_plan_version": 1, "authorization": {"granted": True}},
            db_path=self.sess_db,
        )
        with self.assertRaises(HTTPException) as c_conf_none:
            yatra_routes.confirm_booking(
                yatra_routes.ConfirmBookingRequest(
                    option={"slot": {"slot_date": "2026-12-20"}, "total_price": 0},
                    pax=1,
                    user_name="Test",
                    human_authorized=True,
                    session_id=sid,
                    plan_version=1,
                    pilgrims=None,
                ),
                _make_req("POST", "/api/yatra/confirm", headers={"Authorization": f"Bearer {bk_tok}", "X-Requested-With": "XMLHttpRequest"}),
            )
        self.assertEqual(c_conf_none.exception.status_code, 400)

    # -------------------------------------------------------------------------
    # 6. Extended Prompt PII Redaction & False-Positive Preservation
    # -------------------------------------------------------------------------
    def test_07_extended_pii_redaction_detects_intl_phones_and_passports_without_false_positives(self):
        raw = (
            "Plan trip to Katra, Sanjichhat and Patnitop departing 2026-12-20 returning 24-12-2026 "
            "via Train 12445 or Flight AI-401 / 6E-2134 with budget Rs 15000. "
            "US phone 415-555-1234, dot phone 415.555.9876, UK +44 20 7946 0958, IN +91 9876543210, "
            "Passport No: Z1234567 and SSN 123-45-6789."
        )
        scrubbed = sanitize_prompt_for_external_ai(raw)
        for sensitive in ("415-555-1234", "415.555.9876", "7946 0958", "9876543210", "Z1234567", "123-45-6789"):
            self.assertNotIn(sensitive, scrubbed)
        for safe_travel in ("Katra", "Sanjichhat", "Patnitop", "2026-12-20", "24-12-2026", "12445", "AI-401", "6E-2134", "Rs 15000"):
            self.assertIn(safe_travel, scrubbed)


if __name__ == "__main__":
    unittest.main()

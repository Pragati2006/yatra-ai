"""
Phase 8.8.178 Backend One-Time AI Disclosure Consent & Multi-Conversation Identity Separation Tests.
Uses isolated temporary SQLite databases and mocks — never connects to production DB or Groq.
"""

import os
import shutil
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from fastapi import HTTPException
from fastapi.testclient import TestClient
from starlette.requests import Request

os.environ.setdefault("APP_ENV", "development")

from agents import auth_service as auth_mod
from agents import coordinator
from agents import session_store
from agents.auth_service import AuthService, MockEmailProvider, issue_ai_consent_token, set_email_provider
from agents.privacy_service import AI_DISCLOSURE_VERSION
from backend import main as backend_main
from backend.routes import auth as auth_routes
from backend.routes import itineraries as itin_routes
from utils.http_security import resolve_optional_consent_caller


def _make_req(method="POST", path="/", headers=None, cookies=None):
    raw_headers = []
    for k, v in (headers or {}).items():
        if v is not None:
            raw_headers.append((k.lower().encode("latin-1"), str(v).encode("latin-1")))
    if cookies:
        cookie_str = "; ".join(f"{ck}={cv}" for ck, cv in cookies.items())
        raw_headers.append((b"cookie", cookie_str.encode("latin-1")))
    scope = {
        "type": "http",
        "method": method.upper(),
        "path": path,
        "query_string": b"",
        "scheme": "https",
        "headers": raw_headers,
        "client": ("127.0.0.1", 52001),
    }
    return Request(scope)


class TestPhase88178OneTimeConsentBackend(unittest.TestCase):
    def setUp(self):
        self.tmpdir = tempfile.mkdtemp(prefix="yatra_88178_be_")
        self.auth_db = os.path.join(self.tmpdir, "auth.db")
        self.sess_db = os.path.join(self.tmpdir, "sess.db")

        self.iso_auth = AuthService(db_path=self.auth_db)
        self.iso_auth.is_mongodb = lambda: False

        self.orig_auth_mod_svc = auth_mod.auth_service
        self.orig_auth_routes_svc = auth_routes.auth_service
        self.orig_itin_auth_svc = itin_routes.auth_service if hasattr(itin_routes, "auth_service") else None
        self.orig_sess_db = session_store.DEFAULT_DB_PATH
        self.orig_persist = os.environ.get("PERSISTENCE_BACKEND")
        self.orig_groq = os.environ.get("GROQ_API_KEY")

        os.environ["PERSISTENCE_BACKEND"] = "sqlite"
        os.environ["GROQ_API_KEY"] = "test-groq-key-178"
        session_store.DEFAULT_DB_PATH = self.sess_db
        session_store.init_db(self.sess_db)

        auth_mod.auth_service = self.iso_auth
        auth_routes.auth_service = self.iso_auth
        self.mock_email = MockEmailProvider()
        set_email_provider(self.mock_email)
        self.client = TestClient(backend_main.app)

    def tearDown(self):
        auth_mod.auth_service = self.orig_auth_mod_svc
        auth_routes.auth_service = self.orig_auth_routes_svc
        session_store.DEFAULT_DB_PATH = self.orig_sess_db
        if self.orig_persist is None:
            os.environ.pop("PERSISTENCE_BACKEND", None)
        else:
            os.environ["PERSISTENCE_BACKEND"] = self.orig_persist
        if self.orig_groq is None:
            os.environ.pop("GROQ_API_KEY", None)
        else:
            os.environ["GROQ_API_KEY"] = self.orig_groq
        shutil.rmtree(self.tmpdir, ignore_errors=True)

    def _mint_guest_session(self):
        res = self.client.post(
            "/api/auth/guest-session",
            json={},
            headers={"X-Requested-With": "XMLHttpRequest"},
        )
        self.assertEqual(res.status_code, 200)
        data = res.json()
        return data["session_id"], data["guest_session_token"]

    def test_guest_one_time_consent_works_across_multiple_conversations_and_features(self):
        guest_sid, guest_tok = self._mint_guest_session()

        # Before acceptance: privacy-policy status reports accepted=False, guest_session_valid=True
        pol_before = self.client.get(
            "/api/auth/privacy-policy",
            headers={
                "X-Guest-Session-Id": guest_sid,
                "X-Guest-Session-Token": guest_tok,
            },
        )
        self.assertEqual(pol_before.status_code, 200)
        self.assertEqual(pol_before.json()["guest_session_valid"], True)
        self.assertEqual(pol_before.json()["ai_disclosure_consent"]["accepted"], False)

        # Accept AI disclosure once bound to stable guest_sid
        consent_res = self.client.post(
            "/api/auth/consent",
            json={
                "ai_disclosure_accepted": True,
                "ai_disclosure_version": AI_DISCLOSURE_VERSION,
                "session_id": guest_sid,
                "scope": "external_ai_groq",
            },
            headers={
                "X-Requested-With": "XMLHttpRequest",
                "X-Guest-Session-Id": guest_sid,
                "X-Guest-Session-Token": guest_tok,
            },
        )
        self.assertEqual(consent_res.status_code, 200)
        consent_tok = consent_res.json()["consent"]["ai_consent_token"]
        self.assertTrue(consent_tok)

        # After acceptance: privacy-policy status reports accepted=True for guest_sid
        pol_after = self.client.get(
            "/api/auth/privacy-policy",
            headers={
                "X-Guest-Session-Id": guest_sid,
                "X-Guest-Session-Token": guest_tok,
            },
        )
        self.assertEqual(pol_after.status_code, 200)
        self.assertEqual(pol_after.json()["ai_disclosure_consent"]["accepted"], True)
        self.assertEqual(pol_after.json()["ai_disclosure_consent"]["version"], AI_DISCLOSURE_VERSION)

        # Guest uses 3 distinct conversation IDs + guest itinerary preview without re-consenting (under strict Origin enforcement)
        with patch("agents.auth_service.is_strict_deployed_mode", return_value=True):
            with patch.object(coordinator, "route_message", return_value={"response": "Jai Mata Di", "status": "SUCCESS"}):
                for conv_sid in ("session-conv-1", "session-conv-2", "session-conv-3"):
                    chat_res = self.client.post(
                        "/api/chat",
                        json={"message": f"Plan Katra trip in {conv_sid}", "session_id": conv_sid},
                        headers={
                            "Origin": "https://yatra-ai.pages.dev",
                            "X-Requested-With": "XMLHttpRequest",
                            "X-Guest-Session-Id": guest_sid,
                            "X-Guest-Session-Token": guest_tok,
                            "X-AI-Consent-Token": consent_tok,
                        },
                    )
                    self.assertEqual(chat_res.status_code, 200, f"Conversation {conv_sid} failed: {chat_res.text}")
                    self.assertEqual(chat_res.json()["response"], "Jai Mata Di")

            # Guest itinerary generation using independent itinerary session_id still validates via stable X-Guest-Session-Id
            itin_res = self.client.post(
                "/api/itineraries/guest/generate",
                json={
                    "title": "Sacred Katra Plan",
                    "origin": "New Delhi",
                    "destination": "Shri Mata Vaishno Devi Shrine",
                    "duration_days": 3,
                    "travellers_count": 2,
                    "use_ai": True,
                    "session_id": "itin-conv-independent-1",
                },
                headers={
                    "Origin": "https://yatra-ai.pages.dev",
                    "X-Requested-With": "XMLHttpRequest",
                    "X-Guest-Session-Id": guest_sid,
                    "X-Guest-Session-Token": guest_tok,
                    "X-AI-Consent-Token": consent_tok,
                },
            )
            self.assertEqual(itin_res.status_code, 200, itin_res.text)

    def test_auth_verify_otp_me_and_account_isolation(self):
        # Create User A and User B via OTP
        email_a = "pilgrim_a_178@example.com"
        email_b = "pilgrim_b_178@example.com"
        otp_a = self.iso_auth.request_otp(email_a)
        otp_b = self.iso_auth.request_otp(email_b)

        # User A verifies OTP without prior AI disclosure acceptance -> accepted=False
        otp_code_a1 = self.mock_email.get_latest_otp_for(email_a)
        ver_a1 = self.client.post(
            "/api/auth/verify-otp",
            json={"email": email_a, "otp_code": otp_code_a1, "terms_accepted": True, "privacy_accepted": True},
            headers={"X-Requested-With": "XMLHttpRequest"},
        )
        self.assertEqual(ver_a1.status_code, 200)
        tok_a1 = ver_a1.json()["session_token"]
        uid_a = ver_a1.json()["user"]["user_id"]
        self.assertEqual(ver_a1.json()["ai_disclosure_consent"]["accepted"], False)

        # User A accepts AI disclosure once
        c_res_a = self.client.post(
            "/api/auth/consent",
            json={"ai_disclosure_accepted": True, "ai_disclosure_version": AI_DISCLOSURE_VERSION},
            headers={"X-Requested-With": "XMLHttpRequest", "Authorization": f"Bearer {tok_a1}"},
        )
        self.assertEqual(c_res_a.status_code, 200)

        # Re-login User A with a fresh OTP -> verify-otp AND /api/auth/me report accepted=True
        self.iso_auth.request_otp(email_a)
        otp_code_a2 = self.mock_email.get_latest_otp_for(email_a)
        ver_a2 = self.client.post(
            "/api/auth/verify-otp",
            json={"email": email_a, "otp_code": otp_code_a2, "terms_accepted": True, "privacy_accepted": True},
            headers={"X-Requested-With": "XMLHttpRequest"},
        )
        self.assertEqual(ver_a2.status_code, 200)
        tok_a2 = ver_a2.json()["session_token"]
        self.assertEqual(ver_a2.json()["ai_disclosure_consent"]["accepted"], True)
        self.assertEqual(ver_a2.json()["ai_disclosure_consent"]["version"], AI_DISCLOSURE_VERSION)
        self.assertEqual(ver_a2.json()["ai_disclosure_consent"]["user_id"], uid_a)

        me_a = self.client.get("/api/auth/me", headers={"Authorization": f"Bearer {tok_a2}"})
        self.assertEqual(me_a.status_code, 200)
        self.assertEqual(me_a.json()["ai_disclosure_consent"]["accepted"], True)

        # Returning User A chats without needing client X-AI-Consent-Token because DB consent persists
        with patch.object(coordinator, "route_message", return_value={"response": "Auth response ok"}):
            chat_a = self.client.post(
                "/api/chat",
                json={"message": "Check Katra Darshan", "session_id": "auth-conv-a"},
                headers={"X-Requested-With": "XMLHttpRequest", "Authorization": f"Bearer {tok_a2}"},
            )
            self.assertEqual(chat_a.status_code, 200)

        # User B verifies OTP -> completely isolated, accepted=False!
        otp_code_b = self.mock_email.get_latest_otp_for(email_b)
        ver_b = self.client.post(
            "/api/auth/verify-otp",
            json={"email": email_b, "otp_code": otp_code_b, "terms_accepted": True, "privacy_accepted": True},
            headers={"X-Requested-With": "XMLHttpRequest"},
        )
        self.assertEqual(ver_b.status_code, 200)
        tok_b = ver_b.json()["session_token"]
        self.assertEqual(ver_b.json()["ai_disclosure_consent"]["accepted"], False)

        me_b = self.client.get("/api/auth/me", headers={"Authorization": f"Bearer {tok_b}"})
        self.assertEqual(me_b.json()["ai_disclosure_consent"]["accepted"], False)

        # User B still blocked on /api/chat without accepting (strict client enforcement)
        chat_b = self.client.post(
            "/api/chat",
            json={"message": "Hi B", "session_id": "auth-conv-b"},
            headers={
                "Origin": "https://yatra-ai.pages.dev",
                "X-Requested-With": "XMLHttpRequest",
                "Authorization": f"Bearer {tok_b}",
            },
        )
        self.assertEqual(chat_b.status_code, 403)
        self.assertEqual(chat_b.json()["detail"]["error_code"], "AI_DISCLOSURE_CONSENT_REQUIRED")

    def test_security_boundaries_spoofed_guest_foreign_token_expired_and_csrf(self):
        guest_a, tok_a = self._mint_guest_session()
        guest_b, tok_b = self._mint_guest_session()

        # Guest B accepts consent
        c_b = self.client.post(
            "/api/auth/consent",
            json={"ai_disclosure_accepted": True, "ai_disclosure_version": AI_DISCLOSURE_VERSION, "session_id": guest_b},
            headers={"X-Requested-With": "XMLHttpRequest", "X-Guest-Session-Id": guest_b, "X-Guest-Session-Token": tok_b},
        )
        consent_b_tok = c_b.json()["consent"]["ai_consent_token"]

        # 1. Guest A cannot reuse Guest B's X-AI-Consent-Token
        bad_foreign = self.client.post(
            "/api/chat",
            json={"message": "Spoof attempt", "session_id": "conv-a"},
            headers={
                "X-Requested-With": "XMLHttpRequest",
                "X-Guest-Session-Id": guest_a,
                "X-Guest-Session-Token": tok_a,
                "X-AI-Consent-Token": consent_b_tok,
            },
        )
        self.assertEqual(bad_foreign.status_code, 403)

        # 2. Guest A cannot spoof payload.session_id = guest_b while passing wrong/missing guest token for guest_b
        bad_spoof_body = self.client.post(
            "/api/chat",
            json={"message": "Spoof body session", "session_id": guest_b},
            headers={
                "X-Requested-With": "XMLHttpRequest",
                "X-Guest-Session-Id": guest_a,
                "X-Guest-Session-Token": tok_a,
                "X-AI-Consent-Token": consent_b_tok,
            },
        )
        self.assertEqual(bad_spoof_body.status_code, 403)

        # 3. Expired token rejected
        exp_tok = issue_ai_consent_token(
            consent_id="cns_expired_178",
            subject_key=f"guest_session:{guest_a}",
            ai_disclosure_version=AI_DISCLOSURE_VERSION,
            session_id=guest_a,
            expires_at=(datetime.now(timezone.utc) - timedelta(seconds=30)).isoformat(),
        )
        bad_exp = self.client.post(
            "/api/chat",
            json={"message": "Expired token", "session_id": "conv-a"},
            headers={
                "X-Requested-With": "XMLHttpRequest",
                "X-Guest-Session-Id": guest_a,
                "X-Guest-Session-Token": tok_a,
                "X-AI-Consent-Token": exp_tok,
            },
        )
        self.assertEqual(bad_exp.status_code, 403)

        # 4. Wrong disclosure version rejected
        old_ver_tok = issue_ai_consent_token(
            consent_id="cns_oldver_178",
            subject_key=f"guest_session:{guest_a}",
            ai_disclosure_version="2024-01-01-old",
            session_id=guest_a,
            expires_at=(datetime.now(timezone.utc) + timedelta(hours=2)).isoformat(),
        )
        bad_ver = self.client.post(
            "/api/chat",
            json={"message": "Old version", "session_id": "conv-a"},
            headers={
                "X-Requested-With": "XMLHttpRequest",
                "X-Guest-Session-Id": guest_a,
                "X-Guest-Session-Token": tok_a,
                "X-AI-Consent-Token": old_ver_tok,
            },
        )
        self.assertEqual(bad_ver.status_code, 403)

        # 5. CSRF validation blocks cookie-authenticated requests lacking X-Requested-With/trusted Origin
        self.iso_auth.request_otp("auth_csrf_178@example.com")
        csrf_otp = self.mock_email.get_latest_otp_for("auth_csrf_178@example.com")
        csrf_ver_res = self.client.post(
            "/api/auth/verify-otp",
            json={"email": "auth_csrf_178@example.com", "otp_code": csrf_otp, "terms_accepted": True, "privacy_accepted": True},
            headers={"X-Requested-With": "XMLHttpRequest"},
        )
        self.assertEqual(csrf_ver_res.status_code, 200)
        self.client.cookies.set("yatra_auth_session", csrf_ver_res.json()["session_token"])
        csrf_fail = self.client.post(
            "/api/auth/consent",
            json={"ai_disclosure_accepted": True, "ai_disclosure_version": AI_DISCLOSURE_VERSION},
        )
        self.client.cookies.clear()
        self.assertEqual(csrf_fail.status_code, 403)

        # 6. resolve_optional_consent_caller ignores spoofed guest headers for authenticated callers
        self.iso_auth.request_otp("auth_caller_178@example.com")
        caller_otp = self.mock_email.get_latest_otp_for("auth_caller_178@example.com")
        auth_ver_res = self.client.post(
            "/api/auth/verify-otp",
            json={"email": "auth_caller_178@example.com", "otp_code": caller_otp, "terms_accepted": True, "privacy_accepted": True},
            headers={"X-Requested-With": "XMLHttpRequest"},
        )
        self.assertEqual(auth_ver_res.status_code, 200)
        auth_ver = auth_ver_res.json()
        auth_req = _make_req(
            "POST",
            "/api/weather",
            headers={
                "Authorization": f"Bearer {auth_ver['session_token']}",
                "X-Guest-Session-Id": guest_b,
                "X-Guest-Session-Token": tok_b,
            },
        )
        caller_user, caller_guest = resolve_optional_consent_caller(auth_req, payload_session_id=guest_b)
        self.assertIsNotNone(caller_user)
        self.assertIsNone(caller_guest)

        # 7. Guest conversation ownership check blocks reading another user's/guest's conversation without X-Guest-Conversation-Token
        conv_owned = "conv-owned-by-b"
        conv_rec = session_store.create_session(session_id=conv_owned, user_id=None)
        conv_b_tok = conv_rec["guest_session_token"]
        req_without_conv_tok = _make_req(
            "POST",
            "/api/chat",
            headers={"X-Guest-Session-Id": guest_a, "X-Guest-Session-Token": tok_a},
        )
        with self.assertRaises(HTTPException) as exc:
            backend_main.verify_chat_session_access(conv_owned, req_without_conv_tok)
        self.assertEqual(exc.exception.status_code, 403)

        req_with_conv_tok = _make_req(
            "POST",
            "/api/chat",
            headers={
                "X-Guest-Session-Id": guest_b,
                "X-Guest-Session-Token": tok_b,
                "X-Guest-Conversation-Token": conv_b_tok,
            },
        )
        backend_main.verify_chat_session_access(conv_owned, req_with_conv_tok)

    def test_booking_workflow_authorization_separates_conversation_token_and_consent(self):
        # Mint stable guest identity (accepts AI consent) and independent booking workflow session
        guest_sid, guest_tok = self._mint_guest_session()
        consent_res = self.client.post(
            "/api/auth/consent",
            json={
                "ai_disclosure_accepted": True,
                "ai_disclosure_version": AI_DISCLOSURE_VERSION,
                "session_id": guest_sid,
            },
            headers={
                "X-Requested-With": "XMLHttpRequest",
                "X-Guest-Session-Id": guest_sid,
                "X-Guest-Session-Token": guest_tok,
            },
        )
        self.assertEqual(consent_res.status_code, 200)
        consent_tok = consent_res.json()["consent"]["ai_consent_token"]

        wf_sid = "yatra-wf-180"
        wf_rec = session_store.create_session(session_id=wf_sid, user_id=None)
        wf_tok = wf_rec["guest_session_token"]
        other_rec = session_store.create_session(session_id="yatra-wf-other", user_id=None)
        other_tok = other_rec["guest_session_token"]

        with patch("backend.routes.yatra.is_dev_test_mode_enabled", return_value=False):
            # 1. Guest authorize succeeds when X-Guest-Conversation-Token matches workflow session_id
            authz_ok = self.client.post(
                "/api/yatra/authorize",
                json={"session_id": wf_sid, "plan_version": 1, "user_confirmation": "Confirm plan"},
                headers={
                    "X-Requested-With": "XMLHttpRequest",
                    "X-Guest-Session-Id": guest_sid,
                    "X-Guest-Session-Token": guest_tok,
                    "X-Guest-Conversation-Token": wf_tok,
                },
            )
            self.assertEqual(authz_ok.status_code, 200)
            self.assertEqual(authz_ok.json()["status"], "success")
            self.assertEqual(authz_ok.json()["plan_version"], 1)

            # 2. Foreign or missing workflow token is rejected 401
            authz_bad = self.client.post(
                "/api/yatra/authorize",
                json={"session_id": wf_sid, "plan_version": 1, "user_confirmation": "Confirm plan"},
                headers={
                    "X-Requested-With": "XMLHttpRequest",
                    "X-Guest-Session-Id": guest_sid,
                    "X-Guest-Session-Token": guest_tok,
                    "X-Guest-Conversation-Token": other_tok,
                },
            )
            self.assertEqual(authz_bad.status_code, 401)

        # 3. Conversation/workflow token CANNOT substitute for guest identity AI consent token on /api/yatra/
        with patch("agents.auth_service.is_strict_deployed_mode", return_value=True):
            yatra_no_consent = self.client.post(
                "/api/yatra/",
                json={"message": "Plan Katra from Delhi", "session_id": wf_sid},
                headers={
                    "Origin": "https://yatra-ai.pages.dev",
                    "X-Requested-With": "XMLHttpRequest",
                    "X-Guest-Session-Id": wf_sid,
                    "X-Guest-Session-Token": wf_tok,
                    "X-AI-Consent-Token": consent_tok,  # consent belongs to guest_sid, NOT wf_sid
                },
            )
            self.assertEqual(yatra_no_consent.status_code, 403)
            self.assertEqual(yatra_no_consent.json()["detail"]["error_code"], "AI_DISCLOSURE_CONSENT_REQUIRED")

        # 4. Authenticated workflow rejects guest-only or cross-user callers even with wf_tok
        self.iso_auth.request_otp("wf_owner_180@example.com")
        owner_otp = self.mock_email.get_latest_otp_for("wf_owner_180@example.com")
        owner_ver = self.client.post(
            "/api/auth/verify-otp",
            json={"email": "wf_owner_180@example.com", "otp_code": owner_otp, "terms_accepted": True, "privacy_accepted": True},
            headers={"X-Requested-With": "XMLHttpRequest"},
        ).json()
        owned_wf_sid = "yatra-owned-wf-180"
        session_store.create_session(session_id=owned_wf_sid, user_id=owner_ver["user"]["user_id"])

        authz_guest_on_owned = self.client.post(
            "/api/yatra/authorize",
            json={"session_id": owned_wf_sid, "plan_version": 1, "user_confirmation": "Steal workflow"},
            headers={
                "X-Requested-With": "XMLHttpRequest",
                "X-Guest-Session-Id": guest_sid,
                "X-Guest-Session-Token": guest_tok,
                "X-Guest-Conversation-Token": wf_tok,
            },
        )
        self.assertEqual(authz_guest_on_owned.status_code, 401)


if __name__ == "__main__":
    unittest.main()

"""
Phase 8.8.172 Backend AI Disclosure Consent Verification & Tourism/Weather Endpoint Tests.
Covers Section 11.3 requirements using isolated SQLite databases without touching production DB or Groq.
"""

import os
import shutil
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from fastapi import HTTPException
from starlette.requests import Request

os.environ.setdefault("APP_ENV", "development")

from agents import auth_service as auth_mod
from agents import coordinator
from agents import session_store
from agents.auth_service import AuthService, MockEmailProvider, issue_ai_consent_token, set_email_provider
from agents.privacy_service import AI_DISCLOSURE_VERSION
from backend.routes import auth as auth_routes
from backend.routes import tourism as tourism_routes
from backend.routes import weather as weather_routes


def _make_req(
    method="POST",
    path="/",
    headers=None,
    cookies=None,
):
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
        "client": ("127.0.0.1", 52000),
    }
    return Request(scope)


class TestPhase88172ConsentBackend(unittest.TestCase):
    def setUp(self):
        self.tmpdir = tempfile.mkdtemp(prefix="yatra_88172_be_")
        self.auth_db = os.path.join(self.tmpdir, "auth.db")
        self.sess_db = os.path.join(self.tmpdir, "sess.db")

        self.iso_auth = AuthService(db_path=self.auth_db)
        self.iso_auth.is_mongodb = lambda: False

        self.orig_auth_mod_svc = auth_mod.auth_service
        self.orig_auth_routes_svc = auth_routes.auth_service
        self.orig_sess_db = session_store.DEFAULT_DB_PATH
        self.orig_persist = os.environ.get("PERSISTENCE_BACKEND")
        self.orig_groq = os.environ.get("GROQ_API_KEY")

        os.environ["PERSISTENCE_BACKEND"] = "sqlite"
        os.environ["GROQ_API_KEY"] = "test-groq-key-local"
        session_store.DEFAULT_DB_PATH = self.sess_db
        session_store.init_db(self.sess_db)

        auth_mod.auth_service = self.iso_auth
        auth_routes.auth_service = self.iso_auth
        set_email_provider(MockEmailProvider())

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

    def _make_guest_session(self, sid: str) -> str:
        rec = session_store.create_session(session_id=sid, user_id=None)
        tok = rec.get("guest_session_token") or session_store.ensure_guest_session_token(sid)
        self.assertTrue(tok)
        return tok

    def test_01_tourism_deterministic_vs_groq_consent_enforcement(self):
        headers = {
            "X-Client-Platform": "android-react-native",
            "X-Requested-With": "XMLHttpRequest",
        }
        # 1. Deterministic path (mongo_db unavailable) works without AI consent
        with patch("mongo_db.is_available", return_value=False), patch.object(
            coordinator,
            "answer_tourism_query",
            return_value={"status": "SUCCESS", "reply": "Ardhkuwari cave details"},
        ) as mock_ans:
            res = tourism_routes.tourism(
                tourism_routes.TourismRequest(query="Tell me about Ardhkuwari"),
                _make_req("POST", "/api/tourism/", headers=headers),
            )
            self.assertEqual(res["status"], "SUCCESS")
            mock_ans.assert_called_once()

        # 2. Groq-enabled path (mongo_db available + GROQ_API_KEY set) rejects guest missing consent token with 403
        sid = "guest-tourism-88172"
        g_tok = self._make_guest_session(sid)
        with patch("mongo_db.is_available", return_value=True), patch.object(
            coordinator,
            "answer_tourism_query",
            return_value={"status": "SUCCESS", "reply": "Should not run before consent"},
        ) as mock_ans:
            with self.assertRaises(HTTPException) as ctx:
                tourism_routes.tourism(
                    tourism_routes.TourismRequest(query="Explain Baba Dhansar", session_id=sid),
                    _make_req(
                        "POST",
                        "/api/tourism/",
                        headers={
                            **headers,
                            "X-Guest-Session-Id": sid,
                            "X-Guest-Session-Token": g_tok,
                        },
                    ),
                )
            self.assertEqual(ctx.exception.status_code, 403)
            self.assertEqual(ctx.exception.detail["error_code"], "AI_DISCLOSURE_CONSENT_REQUIRED")
            mock_ans.assert_not_called()

            # 3. Foreign guest session token MUST also be rejected
            other_sid = "guest-tourism-other"
            other_saved = self.iso_auth.record_policy_consent(
                subject_key=f"guest_session:{other_sid}",
                session_id=other_sid,
                ai_disclosure_version=AI_DISCLOSURE_VERSION,
            )
            with self.assertRaises(HTTPException) as ctx_foreign:
                tourism_routes.tourism(
                    tourism_routes.TourismRequest(query="Explain Baba Dhansar", session_id=sid),
                    _make_req(
                        "POST",
                        "/api/tourism/",
                        headers={
                            **headers,
                            "X-Guest-Session-Id": sid,
                            "X-Guest-Session-Token": g_tok,
                            "X-AI-Consent-Token": other_saved["ai_consent_token"],
                        },
                    ),
                )
            self.assertEqual(ctx_foreign.exception.status_code, 403)
            self.assertEqual(ctx_foreign.exception.detail["error_code"], "AI_DISCLOSURE_CONSENT_REQUIRED")
            mock_ans.assert_not_called()

            # 4. Expired consent token MUST be rejected
            expired_tok = issue_ai_consent_token(
                consent_id="cns_exp",
                subject_key=f"guest_session:{sid}",
                ai_disclosure_version=AI_DISCLOSURE_VERSION,
                session_id=sid,
                expires_at=(datetime.now(timezone.utc) - timedelta(seconds=60)).isoformat(),
            )
            with self.assertRaises(HTTPException) as ctx_exp:
                tourism_routes.tourism(
                    tourism_routes.TourismRequest(query="Explain Baba Dhansar", session_id=sid),
                    _make_req(
                        "POST",
                        "/api/tourism/",
                        headers={
                            **headers,
                            "X-Guest-Session-Id": sid,
                            "X-Guest-Session-Token": g_tok,
                            "X-AI-Consent-Token": expired_tok,
                        },
                    ),
                )
            self.assertEqual(ctx_exp.exception.status_code, 403)
            self.assertEqual(ctx_exp.exception.detail["error_code"], "AI_DISCLOSURE_CONSENT_REQUIRED")
            mock_ans.assert_not_called()

            # 5. Valid session-bound consent succeeds
            valid_saved = self.iso_auth.record_policy_consent(
                subject_key=f"guest_session:{sid}",
                session_id=sid,
                ai_disclosure_version=AI_DISCLOSURE_VERSION,
            )
            ok_res = tourism_routes.tourism(
                tourism_routes.TourismRequest(query="Explain Baba Dhansar", session_id=sid),
                _make_req(
                    "POST",
                    "/api/tourism/",
                    headers={
                        **headers,
                        "X-Guest-Session-Id": sid,
                        "X-Guest-Session-Token": g_tok,
                        "X-AI-Consent-Token": valid_saved["ai_consent_token"],
                    },
                ),
            )
            self.assertEqual(ok_res["status"], "SUCCESS")
            mock_ans.assert_called_once()

    def test_02_weather_deterministic_vs_ai_backed_consent_enforcement(self):
        headers = {
            "X-Client-Platform": "android-react-native",
            "X-Requested-With": "XMLHttpRequest",
        }
        # 1. Fixed pilgrimage weather location works without consent
        with patch.object(
            coordinator,
            "route_message",
            return_value={"status": "SUCCESS", "intent": "WEATHER", "reply": "Katra weather is 18C"},
        ) as mock_route:
            res = weather_routes.weather(
                weather_routes.WeatherRequest(location="Katra"),
                _make_req("POST", "/api/weather/", headers=headers),
            )
            self.assertEqual(res["status"], "SUCCESS")
            mock_route.assert_called_once()

        # 2. Arbitrary free-form non-weather request escaping deterministic WEATHER intent requires consent
        sid = "guest-weather-escape-1"
        g_tok = self._make_guest_session(sid)
        with patch("agents.conversation_agent.detect_intent", return_value="TRIP_PLANNING"), patch.object(
            coordinator,
            "route_message",
            return_value={"status": "SUCCESS", "reply": "Should require consent"},
        ) as mock_route:
            with self.assertRaises(HTTPException) as ctx:
                weather_routes.weather(
                    weather_routes.WeatherRequest(location="plan 5 day helicopter trip from Delhi", session_id=sid),
                    _make_req(
                        "POST",
                        "/api/weather/",
                        headers={
                            **headers,
                            "X-Guest-Session-Id": sid,
                            "X-Guest-Session-Token": g_tok,
                        },
                    ),
                )
            self.assertEqual(ctx.exception.status_code, 403)
            self.assertEqual(ctx.exception.detail["error_code"], "AI_DISCLOSURE_CONSENT_REQUIRED")
            mock_route.assert_not_called()

            # Valid guest consent allows it through
            valid_saved = self.iso_auth.record_policy_consent(
                subject_key=f"guest_session:{sid}",
                session_id=sid,
                ai_disclosure_version=AI_DISCLOSURE_VERSION,
            )
            ok_res = weather_routes.weather(
                weather_routes.WeatherRequest(location="plan 5 day helicopter trip from Delhi", session_id=sid),
                _make_req(
                    "POST",
                    "/api/weather/",
                    headers={
                        **headers,
                        "X-Guest-Session-Id": sid,
                        "X-Guest-Session-Token": g_tok,
                        "X-AI-Consent-Token": valid_saved["ai_consent_token"],
                    },
                ),
            )
            self.assertEqual(ok_res["status"], "SUCCESS")
            mock_route.assert_called_once()

    def test_03_authenticated_foreign_user_token_rejected_even_with_valid_signature(self):
        with patch("agents.auth_service.is_strict_deployed_mode", return_value=True):
            # User A has consent, User B has NO consent; presenting User A's consent token as User B fails 403
            self.iso_auth.record_policy_consent(
                subject_key="usr-A-88172",
                user_id="usr-A-88172",
                ai_disclosure_version=AI_DISCLOSURE_VERSION,
            )
            tok_a = issue_ai_consent_token(
                consent_id="cns_a_88172",
                subject_key="usr-A-88172",
                ai_disclosure_version=AI_DISCLOSURE_VERSION,
                user_id="usr-A-88172",
            )
            req = _make_req(
                "POST",
                "/api/chat",
                headers={
                    "Origin": "https://yatra-ai.pages.dev",
                    "X-AI-Consent-Token": tok_a,
                },
            )
            with self.assertRaises(HTTPException) as ctx:
                self.iso_auth.verify_http_ai_disclosure_consent(
                    req,
                    user={"user_id": "usr-B-88172"},
                    groq_will_run=True,
                )
            self.assertEqual(ctx.exception.status_code, 403)
            self.assertEqual(ctx.exception.detail["error_code"], "AI_DISCLOSURE_CONSENT_REQUIRED")


if __name__ == "__main__":
    unittest.main()

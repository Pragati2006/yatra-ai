"""
Phase 8.8.125 — Android APK CSRF Investigation & Safe Remediation Regression Suite.

Uses isolated SQLite stores and Starlette Request objects (mirroring Phase 8.8.97 / 8.8.103
so tests run deterministically offline without Windows socketpair/network stalls) across the real
FastAPI route handlers:
1. Reproduces & preserves strict CSRF failure (403) when ambient yatra_auth_session cookie is present
   without Authorization Bearer, without Origin/Referer, and without X-Requested-With.
2. Untrusted Origin remains rejected (403) even when X-Requested-With is attached.
3. Android Guest flows (with X-Requested-With: XMLHttpRequest and no cookie contamination) succeed
   across guest-session, consent, /api/chat (weather, helicopter & battery car, Delhi->Katra
   transport), /api/weather/, /api/tourism/, /api/yatra/, and /api/itineraries/guest/generate.
4. Android /api/auth/verify-otp (X-Client-Platform: android-react-native) returns session_token
   without emitting Set-Cookie: yatra_auth_session, and Bearer + X-Requested-With succeeds.
5. Existing Web browser /api/auth/verify-otp still emits HttpOnly yatra_auth_session cookie and
   Web Origin + X-Requested-With remains completely functional.
"""

import gc
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi import HTTPException, Response
from starlette.requests import Request

REPO_ROOT = Path(__file__).resolve().parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

import agents.auth_service as auth_svc_mod
import agents.coordinator as coordinator
import agents.mongo_store as mongo_store
import agents.privacy_service as privacy_service
import agents.session_store as session_store
import backend.main as main_mod
from agents.auth_service import AuthService, MockEmailProvider, set_email_provider
from backend.routes import auth as auth_routes
from backend.routes import itineraries as itineraries_routes
from backend.routes import tourism as tourism_routes
from backend.routes import weather as weather_routes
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
        if v is not None:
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


class TestPhase88125AndroidCsrfRemediation(unittest.TestCase):
    def setUp(self):
        self._tmpdir = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        self.auth_db = os.path.join(self._tmpdir.name, "p88125_auth.db")
        self.sess_db = os.path.join(self._tmpdir.name, "p88125_sessions.db")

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

    def _verify_otp(self, email: str, headers=None):
        self.iso_auth.request_otp(email)
        otp = self.mock_email.get_latest_otp_for(email)
        resp = Response()
        req = _make_request("POST", "/api/auth/verify-otp", headers=headers or {})
        payload = auth_routes.VerifyOTPRequest(
            email=email,
            otp_code=otp,
            declared_age=22,
            is_adult_confirmed=True,
            policy_accepted=True,
            policy_version=privacy_service.POLICY_VERSION,
            terms_version=privacy_service.TERMS_VERSION,
        )
        res = auth_routes.verify_otp_endpoint(payload, req, resp)
        return res, resp

    def test_01_ambient_cookie_without_csrf_header_still_fails_403(self):
        """Reproduces exact APK failure: ambient cookie + no Origin/Referer + no X-Requested-With -> 403."""
        res, _ = self._verify_otp("stale_cookie_user@example.com")
        tok = res["session_token"]

        for prompt in (
            "Current weather at Katra & Bhawan",
            "Helicopter & Battery Car guide",
            "Delhi to Katra transport",
        ):
            req = _make_request(
                "POST",
                "/api/chat",
                headers={"X-Client-Platform": "android-react-native"},
                cookies={"yatra_auth_session": tok},
            )
            with self.assertRaises(HTTPException) as ctx:
                main_mod.chat(
                    main_mod.ChatRequest(message=prompt, session_id="guest-stale-cookie-1"),
                    Response(),
                    req,
                )
            self.assertEqual(ctx.exception.status_code, 403)
            self.assertEqual(
                ctx.exception.detail,
                "CSRF validation failed: missing Origin/Referer or anti-CSRF header.",
            )

        with self.assertRaises(HTTPException) as ctx_w:
            weather_routes.weather(
                weather_routes.WeatherRequest(location="Katra"),
                _make_request("POST", "/api/weather/", cookies={"yatra_auth_session": tok}),
            )
        self.assertEqual(ctx_w.exception.status_code, 403)

        with self.assertRaises(HTTPException) as ctx_c:
            auth_routes.record_consent_endpoint(
                auth_routes.RecordConsentRequest(
                    ai_disclosure_accepted=True,
                    session_id="guest-stale-cookie-1",
                ),
                _make_request("POST", "/api/auth/consent", cookies={"yatra_auth_session": tok}),
            )
        self.assertEqual(ctx_c.exception.status_code, 403)

    def test_02_untrusted_origin_remains_rejected_even_with_anti_csrf_header(self):
        res, _ = self._verify_otp("evil_origin_user@example.com")
        tok = res["session_token"]

        req = _make_request(
            "POST",
            "/api/chat",
            headers={
                "Origin": "https://evil.attacker.example",
                "X-Requested-With": "XMLHttpRequest",
            },
            cookies={"yatra_auth_session": tok},
        )
        with self.assertRaises(HTTPException) as ctx:
            main_mod.chat(
                main_mod.ChatRequest(message="Current weather at Katra & Bhawan"),
                Response(),
                req,
            )
        self.assertEqual(ctx.exception.status_code, 403)
        self.assertEqual(
            ctx.exception.detail,
            "CSRF validation failed: cross-origin submission forbidden.",
        )

    def test_03_android_guest_flows_succeed_with_anti_csrf_header(self):
        """Android guest flows with X-Requested-With: XMLHttpRequest succeed across all endpoints."""
        android_headers = {
            "X-Client-Platform": "android-react-native",
            "X-Requested-With": "XMLHttpRequest",
        }

        gs_req = _make_request("POST", "/api/auth/guest-session", headers=android_headers)
        gs = auth_routes.create_guest_session_endpoint(
            gs_req,
            auth_routes.GuestSessionInitRequest(session_id="guest-android-125"),
        )
        sid = gs["session_id"]
        g_tok = gs["guest_session_token"]

        c_req = _make_request(
            "POST",
            "/api/auth/consent",
            headers={
                **android_headers,
                "X-Guest-Session-Id": sid,
                "X-Guest-Session-Token": g_tok,
            },
        )
        consent = auth_routes.record_consent_endpoint(
            auth_routes.RecordConsentRequest(
                session_id=sid,
                ai_disclosure_accepted=True,
                ai_disclosure_version=privacy_service.AI_DISCLOSURE_VERSION,
                scope="ai_chat",
            ),
            c_req,
        )
        ai_tok = consent["consent"]["ai_consent_token"]

        def _fake_route(**kwargs):
            txt = kwargs.get("user_text", "")
            session_store.ensure_guest_session_token(sid, db_path=self.sess_db)
            return {
                "session_id": sid,
                "response": f"Grounded reply for: {txt}",
                "status": "SUCCESS",
            }

        with patch.object(coordinator, "route_message", side_effect=_fake_route):
            for prompt in (
                "Current weather at Katra & Bhawan",
                "Helicopter & Battery Car guide",
                "Delhi to Katra transport",
            ):
                # Clean cookie-free request (credentials: omit)
                chat_res = main_mod.chat(
                    main_mod.ChatRequest(message=prompt, session_id=sid),
                    Response(),
                    _make_request(
                        "POST",
                        "/api/chat",
                        headers={
                            **android_headers,
                            "X-Guest-Session-Id": sid,
                            "X-Guest-Session-Token": g_tok,
                            "X-AI-Consent-Token": ai_tok,
                        },
                    ),
                )
                self.assertEqual(chat_res["status"], "SUCCESS")
                self.assertIn(prompt, chat_res["response"])

                # Even if an old stale cookie existed alongside X-Requested-With, Android passes CSRF cleanly
                stale_cookie_res = main_mod.chat(
                    main_mod.ChatRequest(message=prompt, session_id=sid),
                    Response(),
                    _make_request(
                        "POST",
                        "/api/chat",
                        headers={
                            **android_headers,
                            "X-Guest-Session-Id": sid,
                            "X-Guest-Session-Token": g_tok,
                            "X-AI-Consent-Token": ai_tok,
                        },
                        cookies={"yatra_auth_session": "stale_cookie_value"},
                    ),
                )
                self.assertEqual(stale_cookie_res["status"], "SUCCESS")

            # Direct weather & yatra endpoints
            w_res = weather_routes.weather(
                weather_routes.WeatherRequest(location="Katra"),
                _make_request("POST", "/api/weather/", headers=android_headers),
            )
            self.assertEqual(w_res["status"], "SUCCESS")

            t_res = yatra_routes.yatra(
                yatra_routes.YatraRequest(message="Delhi to Katra transport", session_id=sid),
                _make_request(
                    "POST",
                    "/api/yatra/",
                    headers={
                        **android_headers,
                        "X-Guest-Session-Id": sid,
                        "X-Guest-Session-Token": g_tok,
                        "X-AI-Consent-Token": ai_tok,
                    },
                ),
            )
            self.assertEqual(t_res["status"], "SUCCESS")

        # Tourism & guest itinerary endpoints
        with patch.object(
            coordinator,
            "answer_tourism_query",
            return_value={"status": "SUCCESS", "reply": "Katra sightseeing"},
        ):
            tr_res = tourism_routes.tourism(
                tourism_routes.TourismRequest(query="Vaishno Devi spots"),
                _make_request("POST", "/api/tourism/", headers=android_headers),
            )
            self.assertEqual(tr_res["status"], "SUCCESS")

        itin_res = itineraries_routes.generate_guest_itinerary(
            itineraries_routes.GuestItineraryGenerateRequest(origin="Delhi", duration_days=3, pax=2),
            _make_request("POST", "/api/itineraries/guest/generate", headers=android_headers),
        )
        self.assertEqual(itin_res["status"], "success")
        self.assertTrue(itin_res["is_guest"])

    def test_04_android_verify_otp_omits_cookie_and_authenticated_chat_succeeds(self):
        """Android verify-otp omits Set-Cookie for native Bearer client and authenticated flows work."""
        android_headers = {
            "X-Client-Platform": "android-react-native",
            "X-Requested-With": "XMLHttpRequest",
        }
        res, raw_resp = self._verify_otp("android_auth_user@example.com", headers=android_headers)
        set_cookie_hdr = raw_resp.headers.get("set-cookie", "")
        self.assertNotIn("yatra_auth_session", set_cookie_hdr)

        bearer_tok = res["session_token"]
        self.assertTrue(bearer_tok)

        auth_headers = {
            **android_headers,
            "Authorization": f"Bearer {bearer_tok}",
        }
        auth_routes.record_consent_endpoint(
            auth_routes.RecordConsentRequest(
                ai_disclosure_accepted=True,
                ai_disclosure_version=privacy_service.AI_DISCLOSURE_VERSION,
                scope="ai_chat",
            ),
            _make_request("POST", "/api/auth/consent", headers=auth_headers),
        )

        with patch.object(
            coordinator,
            "route_message",
            return_value={"session_id": "auth-mob-sid-1", "response": "Helicopter slots info", "status": "SUCCESS"},
        ):
            chat_res = main_mod.chat(
                main_mod.ChatRequest(message="Helicopter & Battery Car guide", session_id="auth-mob-sid-1"),
                Response(),
                _make_request("POST", "/api/chat", headers=auth_headers),
            )
            self.assertEqual(chat_res["status"], "SUCCESS")

        logout_res = auth_routes.logout_endpoint(
            _make_request("POST", "/api/auth/logout", headers=auth_headers),
            Response(),
            authorization=f"Bearer {bearer_tok}",
            yatra_auth_session=None,
        )
        self.assertEqual(logout_res["status"], "success")

    def test_05_web_browser_cookie_and_origin_flow_preserved(self):
        """Existing web /verify-otp continues setting HttpOnly cookie and validates Origin + X-Requested-With."""
        res, raw_resp = self._verify_otp("web_user@example.com")
        set_cookie_hdr = raw_resp.headers.get("set-cookie", "")
        self.assertIn("yatra_auth_session=", set_cookie_hdr)
        self.assertIn("httponly", set_cookie_hdr.lower())

        tok = res["session_token"]
        web_headers = {
            "Origin": "https://yatra-ai.pages.dev",
            "X-Requested-With": "XMLHttpRequest",
        }
        auth_routes.record_consent_endpoint(
            auth_routes.RecordConsentRequest(
                ai_disclosure_accepted=True,
                ai_disclosure_version=privacy_service.AI_DISCLOSURE_VERSION,
                scope="ai_chat",
            ),
            _make_request(
                "POST",
                "/api/auth/consent",
                headers=web_headers,
                cookies={"yatra_auth_session": tok},
            ),
        )

        with patch.object(
            coordinator,
            "route_message",
            return_value={"session_id": "web-sid-1", "response": "Delhi to Katra trains", "status": "SUCCESS"},
        ):
            web_chat = main_mod.chat(
                main_mod.ChatRequest(message="Delhi to Katra transport", session_id="web-sid-1"),
                Response(),
                _make_request(
                    "POST",
                    "/api/chat",
                    headers=web_headers,
                    cookies={"yatra_auth_session": tok},
                ),
            )
            self.assertEqual(web_chat["status"], "SUCCESS")


if __name__ == "__main__":
    unittest.main()

"""
Phase 8.8.99 — Final P1 Technical Security Hardening Verification Suite
Covers:
  AUD-010: Backend HTTP Security Headers across normal, error, streaming SSE, and PDF responses
  AUD-011: Rate Limiting (proxy-aware client IP, NAT fairness, OTP/chat/itinerary/booking/global)
           and Request Body Size Limits (429 and 413 responses)
  AUD-013: Content-Disposition Filename Sanitization & Booking ID Validation
"""

import json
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

import agents.mongo_store as mongo_store
import agents.session_store as session_store
import backend.main as main_mod
from agents.auth_service import AuthService, MockEmailProvider, set_email_provider
from backend.routes import auth as auth_routes
from backend.routes import yatra as yatra_routes
from utils.http_security import build_safe_content_disposition, validate_booking_id
from utils.rate_limiter import (
    RequestSecurityGuardMiddleware,
    extract_client_ip,
    global_rate_limiter,
)


def _drive_coro_sync(coro):
    """Drives a socket-free ASGI coroutine to completion without asyncio event loops."""
    try:
        while True:
            yielded = coro.send(None)
            if yielded is not None:
                raise AssertionError(f"Unexpected future/yielded object in sync ASGI driver: {yielded!r}")
    except StopIteration as stop:
        return stop.value


async def _dispatch_real_endpoint_asgi(scope, receive, send):
    """
    Minimal pure-async ASGI router invoking the real FastAPI endpoint functions
    inside RequestSecurityGuardMiddleware without requiring socketpair event loops.
    """
    method = scope["method"].upper()
    path = scope["path"]
    body_parts = []
    more = True
    while more:
        msg = await receive()
        if msg["type"] != "http.request":
            break
        body_parts.append(msg.get("body") or b"")
        more = bool(msg.get("more_body"))
    raw_body = b"".join(body_parts)
    req = Request(scope)

    async def send_resp(status_code, content, content_type="application/json", extra_headers=None):
        hdrs = {"content-type": content_type}
        for k, v in (extra_headers or {}).items():
            hdrs[k.lower()] = v
        raw_hdrs = [(k.encode("latin-1"), v.encode("latin-1")) for k, v in hdrs.items()]
        await send({"type": "http.response.start", "status": status_code, "headers": raw_hdrs})
        await send({"type": "http.response.body", "body": content})

    try:
        if method == "GET" and path == "/api/health":
            data = main_mod.health()
            await send_resp(200, json.dumps(data).encode("utf-8"))
            return

        if method == "GET" and path == "/api/auth/profile":
            data = auth_routes.get_user_profile_endpoint(req)
            await send_resp(200, json.dumps(data).encode("utf-8"))
            return

        if method == "POST" and path == "/api/auth/request-otp":
            payload_obj = auth_routes.RequestOTPRequest(**json.loads(raw_body.decode("utf-8")))
            data = auth_routes.request_otp_endpoint(payload_obj)
            await send_resp(200, json.dumps(data).encode("utf-8"))
            return

        if method == "POST" and path == "/api/chat":
            payload_obj = main_mod.ChatRequest(**json.loads(raw_body.decode("utf-8")))
            resp = Response()
            data = main_mod.chat(payload_obj, response=resp, http_request=req)
            await send_resp(200, json.dumps(data).encode("utf-8"))
            return

        if method == "POST" and path == "/api/chat/stream":
            payload_obj = main_mod.ChatRequest(**json.loads(raw_body.decode("utf-8")))
            stream_resp = main_mod.chat_stream(payload_obj, http_request=req)
            resp_hdrs = [(k.lower().encode("latin-1"), v.encode("latin-1")) for k, v in stream_resp.headers.items()]
            if not any(k == b"content-type" for k, _ in resp_hdrs):
                resp_hdrs.append((b"content-type", b"text/event-stream; charset=utf-8"))
            await send({
                "type": "http.response.start",
                "status": stream_resp.status_code,
                "headers": resp_hdrs,
            })
            # Drive the underlying coordinator stream without anyio threadpool sockets
            chunks_out = []
            for ev in main_mod.coordinator.route_message_stream(
                user_text=payload_obj.message,
                session_id=payload_obj.session_id,
            ):
                chunks_out.append(f"data: {json.dumps(ev, ensure_ascii=False)}\n\n".encode("utf-8"))
            await send({"type": "http.response.body", "body": b"".join(chunks_out), "more_body": False})
            return

        if method == "GET" and path.startswith("/api/yatra/booking/") and path.endswith("/pdf"):
            from urllib.parse import unquote
            bid = unquote(path[len("/api/yatra/booking/") : -len("/pdf")])
            pdf_resp = yatra_routes.download_booking_pdf_endpoint(bid, req)
            extra = dict(pdf_resp.headers)
            await send_resp(pdf_resp.status_code, pdf_resp.body, content_type=pdf_resp.media_type, extra_headers=extra)
            return

        await send_resp(404, json.dumps({"detail": "Not Found"}).encode("utf-8"))
    except HTTPException as exc:
        detail = exc.detail if isinstance(exc.detail, (dict, list)) else {"detail": exc.detail}
        await send_resp(exc.status_code, json.dumps(detail).encode("utf-8"))


_GUARDED_ASGI_APP = RequestSecurityGuardMiddleware(_dispatch_real_endpoint_asgi)


def run_guarded_request(
    method: str,
    path: str,
    *,
    headers=None,
    body: bytes = b"",
    body_chunks=None,
    scheme: str = "https",
    client_host: str = "198.51.100.10",
    host_header: str = "yatra-ai-smap.onrender.com",
):
    raw_headers = [(b"host", host_header.encode("latin-1"))]
    for k, v in (headers or {}).items():
        raw_headers.append((k.lower().encode("latin-1"), str(v).encode("latin-1")))

    scope = {
        "type": "http",
        "asgi": {"version": "3.0"},
        "http_version": "1.1",
        "method": method.upper(),
        "scheme": scheme,
        "path": path,
        "raw_path": path.encode("latin-1"),
        "query_string": b"",
        "headers": raw_headers,
        "client": (client_host, 54321),
        "server": (host_header, 443 if scheme == "https" else 80),
    }

    chunks = list(body_chunks) if body_chunks is not None else [body]
    idx = 0

    async def receive():
        nonlocal idx
        if idx < len(chunks):
            chunk = chunks[idx]
            idx += 1
            return {"type": "http.request", "body": chunk, "more_body": idx < len(chunks)}
        return {"type": "http.request", "body": b"", "more_body": False}

    resp_status = None
    resp_headers = {}
    resp_body_parts = []

    async def send(message):
        nonlocal resp_status
        if message["type"] == "http.response.start":
            resp_status = message["status"]
            for hk, hv in message.get("headers") or []:
                resp_headers[hk.decode("latin-1").lower()] = hv.decode("latin-1")
        elif message["type"] == "http.response.body":
            b = message.get("body") or b""
            if b:
                resp_body_parts.append(b)

    _drive_coro_sync(_GUARDED_ASGI_APP(scope, receive, send))
    return resp_status, resp_headers, b"".join(resp_body_parts)


class TestPhase8899SecurityHardening(unittest.TestCase):
    def setUp(self):
        self._tmpdir = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        self.auth_db = os.path.join(self._tmpdir.name, "p8899_auth.db")
        self.sess_db = os.path.join(self._tmpdir.name, "p8899_sessions.db")

        import agents.auth_service as auth_svc_mod
        self._orig_mod_auth = auth_svc_mod.auth_service
        self._orig_auth_svc = auth_routes.auth_service
        self._orig_yatra_auth = yatra_routes.auth_service
        self._orig_sess_db = session_store.DEFAULT_DB_PATH
        self._orig_is_mongo = mongo_store.is_mongodb_mode

        session_store.DEFAULT_DB_PATH = self.sess_db
        mongo_store.is_mongodb_mode = lambda: False

        self.iso_auth = AuthService(db_path=self.auth_db)
        self.iso_auth.is_mongodb = lambda: False
        auth_svc_mod.auth_service = self.iso_auth
        auth_routes.auth_service = self.iso_auth
        yatra_routes.auth_service = self.iso_auth

        self.mock_email = MockEmailProvider()
        set_email_provider(self.mock_email)
        global_rate_limiter.reset()

    def tearDown(self):
        import agents.auth_service as auth_svc_mod
        auth_svc_mod.auth_service = self._orig_mod_auth
        auth_routes.auth_service = self._orig_auth_svc
        yatra_routes.auth_service = self._orig_yatra_auth
        session_store.DEFAULT_DB_PATH = self._orig_sess_db
        mongo_store.is_mongodb_mode = self._orig_is_mongo
        global_rate_limiter.reset()
        self._tmpdir.cleanup()

    def _assert_base_security_headers(self, hdrs):
        self.assertEqual(hdrs.get("x-content-type-options"), "nosniff")
        self.assertEqual(hdrs.get("x-frame-options"), "DENY")
        self.assertEqual(hdrs.get("referrer-policy"), "strict-origin-when-cross-origin")
        self.assertIn("camera=()", hdrs.get("permissions-policy", ""))
        self.assertIn("frame-ancestors 'none'", hdrs.get("content-security-policy", ""))

    # -------------------------------------------------------------------------
    # AUD-010: HTTP Security Headers across Normal, Error, Stream & PDF
    # -------------------------------------------------------------------------
    def test_01_security_headers_on_normal_error_stream_and_pdf_responses(self):
        # Confirm FastAPI app mounts RequestSecurityGuardMiddleware outermost
        mw_classes = [m.cls for m in main_mod.app.user_middleware]
        self.assertIn(RequestSecurityGuardMiddleware, mw_classes)

        with patch.dict(
            os.environ,
            {"APP_ENV": "production", "AUTH_HMAC_SECRET": "prod_secret_at_least_32_characters_long_x"},
            clear=False,
        ):
            st, hdrs, _ = run_guarded_request("GET", "/api/health", scheme="https")
            self.assertEqual(st, 200)
            self._assert_base_security_headers(hdrs)
            self.assertEqual(
                hdrs.get("strict-transport-security"),
                "max-age=31536000; includeSubDomains",
            )

            # Error response (401 on protected endpoint) preserves security headers
            st_err, hdrs_err, _ = run_guarded_request("GET", "/api/auth/profile", scheme="https")
            self.assertEqual(st_err, 401)
            self._assert_base_security_headers(hdrs_err)
            self.assertIn("max-age=31536000", hdrs_err.get("strict-transport-security", ""))

        # Streaming SSE response preserves security headers
        def _fake_stream(**_kwargs):
            yield {"type": "start"}
            yield {"type": "token", "content": "Jai Mata Di"}
            yield {"type": "done", "response": {"session_id": "s-hdr-1", "reply": "Jai Mata Di"}}

        with patch.object(main_mod.coordinator, "route_message_stream", side_effect=_fake_stream):
            st_sse, hdrs_sse, body_sse = run_guarded_request(
                "POST",
                "/api/chat/stream",
                headers={"Content-Type": "application/json"},
                body=json.dumps({"message": "Hi", "session_id": "s-hdr-1"}).encode("utf-8"),
            )
            self.assertEqual(st_sse, 200)
            self._assert_base_security_headers(hdrs_sse)
            self.assertIn("text/event-stream", hdrs_sse.get("content-type", ""))
            self.assertIn(b"Jai Mata Di", body_sse)

        # Authenticated PDF response includes security headers + safe Content-Disposition
        self.iso_auth.request_otp("pdf.sec@example.com")
        otp = self.mock_email.get_latest_otp_for("pdf.sec@example.com")
        auth_res = self.iso_auth.verify_otp("pdf.sec@example.com", otp, is_adult_confirmed=True, policy_accepted=True)
        tok = auth_res["session_token"]
        uid = auth_res["user"]["user_id"]
        self.iso_auth.save_booking(uid, {"booking_id": "VD-HDR-01", "pax_count": 1, "slot_date": "2026-12-01"})

        st_pdf, hdrs_pdf, pdf_bytes = run_guarded_request(
            "GET",
            "/api/yatra/booking/VD-HDR-01/pdf",
            headers={"Authorization": f"Bearer {tok}"},
        )
        self.assertEqual(st_pdf, 200)
        self._assert_base_security_headers(hdrs_pdf)
        self.assertEqual(hdrs_pdf.get("content-type"), "application/pdf")
        self.assertIn('filename="Pilgrim_Pass_VD-HDR-01.pdf"', hdrs_pdf.get("content-disposition", ""))
        self.assertTrue(pdf_bytes.startswith(b"%PDF-1.4"))

    # -------------------------------------------------------------------------
    # AUD-011: Proxy-Safe IP Extraction, NAT Fairness, Rate Limits & Body Sizes
    # -------------------------------------------------------------------------
    def test_02_client_ip_proxy_anti_spoofing_and_rate_limiting(self):
        spoofed_headers = {"x-forwarded-for": "1.2.3.4, 203.0.113.88"}
        self.assertEqual(
            extract_client_ip(spoofed_headers, "10.0.0.2", trusted_proxy_hops=1),
            "203.0.113.88",
        )
        self.assertEqual(
            extract_client_ip(spoofed_headers, "198.51.100.7", trusted_proxy_hops=0),
            "198.51.100.7",
        )

        with patch.dict(
            os.environ,
            {
                "RATE_LIMIT_ENABLED": "true",
                "RATE_LIMIT_OTP_REQUEST_PER_MIN": "2",
                "RATE_LIMIT_CHAT_PER_MIN": "2",
                "RATE_LIMIT_TRUSTED_PROXY_HOPS": "1",
            },
            clear=False,
        ):
            global_rate_limiter.reset()

            # 1. OTP rate limit triggers 429 on (IP, email) while second email behind SAME shared IP still works (NAT fairness)
            shared_nat_xff = {"Content-Type": "application/json", "X-Forwarded-For": "8.8.8.8, 198.51.100.99"}
            for _ in range(2):
                st, _, _ = run_guarded_request(
                    "POST",
                    "/api/auth/request-otp",
                    headers=shared_nat_xff,
                    body=json.dumps({"email": "nat.a@example.com"}).encode("utf-8"),
                )
                self.assertIn(st, (200, 429))

            st_limited, hdrs_429, body_429 = run_guarded_request(
                "POST",
                "/api/auth/request-otp",
                headers=shared_nat_xff,
                body=json.dumps({"email": "nat.a@example.com"}).encode("utf-8"),
            )
            self.assertEqual(st_limited, 429)
            self._assert_base_security_headers(hdrs_429)
            self.assertIn("retry-after", hdrs_429)
            self.assertEqual(json.loads(body_429.decode("utf-8"))["error_category"], "RATE_LIMIT_EXCEEDED")

            # Unrelated pilgrim on SAME shared IP (`198.51.100.99`) is NOT locked out!
            st_other, _, _ = run_guarded_request(
                "POST",
                "/api/auth/request-otp",
                headers=shared_nat_xff,
                body=json.dumps({"email": "nat.b@example.com"}).encode("utf-8"),
            )
            self.assertEqual(st_other, 200)

            # 2. Chat endpoint rate limiting scoped by token identity behind shared NAT
            global_rate_limiter.reset()
            self.iso_auth.request_otp("chat.user1@example.com")
            u1_res = self.iso_auth.verify_otp(
                "chat.user1@example.com",
                self.mock_email.get_latest_otp_for("chat.user1@example.com"),
                is_adult_confirmed=True,
                policy_accepted=True,
            )
            self.iso_auth.request_otp("chat.user2@example.com")
            u2_res = self.iso_auth.verify_otp(
                "chat.user2@example.com",
                self.mock_email.get_latest_otp_for("chat.user2@example.com"),
                is_adult_confirmed=True,
                policy_accepted=True,
            )
            t1, t2 = u1_res["session_token"], u2_res["session_token"]

            with patch.object(
                main_mod.coordinator,
                "route_message",
                return_value={"session_id": "s-nat-chat", "reply": "Jai Mata Di", "status": "ok"},
            ):
                for _ in range(2):
                    s_ok, _, _ = run_guarded_request(
                        "POST",
                        "/api/chat",
                        headers={
                            "Content-Type": "application/json",
                            "Authorization": f"Bearer {t1}",
                            "X-Forwarded-For": "198.51.100.50",
                        },
                        body=json.dumps({"message": "Weather?"}).encode("utf-8"),
                    )
                    self.assertEqual(s_ok, 200)

                s_u1_429, _, _ = run_guarded_request(
                    "POST",
                    "/api/chat",
                    headers={
                        "Content-Type": "application/json",
                        "Authorization": f"Bearer {t1}",
                        "X-Forwarded-For": "198.51.100.50",
                    },
                    body=json.dumps({"message": "Weather again?"}).encode("utf-8"),
                )
                self.assertEqual(s_u1_429, 429)

                # User 2 behind same shared NAT IP continues unaffected
                s_u2_ok, _, _ = run_guarded_request(
                    "POST",
                    "/api/chat",
                    headers={
                        "Content-Type": "application/json",
                        "Authorization": f"Bearer {t2}",
                        "X-Forwarded-For": "198.51.100.50",
                    },
                    body=json.dumps({"message": "Train timing?"}).encode("utf-8"),
                )
                self.assertEqual(s_u2_ok, 200)

    def test_03_request_body_size_limits_return_413_with_headers(self):
        with patch.dict(os.environ, {"MAX_REQUEST_BODY_BYTES": "1024", "RATE_LIMIT_ENABLED": "false"}, clear=False):
            # 1. Early Content-Length rejection -> 413
            st1, h1, b1 = run_guarded_request(
                "POST",
                "/api/chat",
                headers={"Content-Type": "application/json", "Content-Length": "4096"},
                body=b"{}",
            )
            self.assertEqual(st1, 413)
            self._assert_base_security_headers(h1)
            self.assertEqual(json.loads(b1.decode("utf-8"))["error_category"], "PAYLOAD_TOO_LARGE")

            # 2. Chunked stream without Content-Length exceeding limit -> 413
            big_chunks = [b'{"message": "' + (b"x" * 700), (b"y" * 700) + b'"}']
            st2, h2, _ = run_guarded_request(
                "POST",
                "/api/chat",
                headers={"Content-Type": "application/json"},
                body_chunks=big_chunks,
            )
            self.assertEqual(st2, 413)
            self._assert_base_security_headers(h2)

    # -------------------------------------------------------------------------
    # AUD-013: Content-Disposition & Booking ID Injection Prevention
    # -------------------------------------------------------------------------
    def test_04_content_disposition_and_booking_id_validation_blocks_injection(self):
        self.assertEqual(validate_booking_id("VD-RPA-8899_A"), "VD-RPA-8899_A")
        cd = build_safe_content_disposition("Pilgrim_Pass", "VD-RPA-8899_A", "pdf")
        self.assertEqual(
            cd,
            'attachment; filename="Pilgrim_Pass_VD-RPA-8899_A.pdf"; filename*=UTF-8\'\'Pilgrim_Pass_VD-RPA-8899_A.pdf',
        )

        malicious_ids = [
            "VD-1\r\nSet-Cookie: evil=1",
            'VD-1"; filename="evil.exe',
            "../etc/passwd",
            "VD 123; evil=1",
            "VD\x00NULL",
        ]
        for bad in malicious_ids:
            with self.assertRaises(ValueError):
                validate_booking_id(bad)

        # HTTP endpoint check blocks injected booking ID before lookup/PDF generation
        st_bad, hdrs_bad, _ = run_guarded_request(
            "GET",
            "/api/yatra/booking/VD%20BAD%3Bevil=1/pdf",
        )
        self.assertEqual(st_bad, 400)
        self._assert_base_security_headers(hdrs_bad)


if __name__ == "__main__":
    unittest.main()

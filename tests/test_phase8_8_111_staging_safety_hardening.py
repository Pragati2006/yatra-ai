"""
Phase 8.8.111 — Staging Safety Audit & Hardening Verification Suite.

Tests (strictly isolated, synthetic config & mocked providers only):
- Audit A: Render single-worker & explicit APP_ENV/ENV isolation (no accidental production startup script)
- Audit B: Public Share URL isolation in staging (valid HTTPS staging origin accepted; missing,
           production https://yatra-ai.pages.dev, HTTP, localhost, wildcard, placeholder rejected;
           production behavior & PUBLIC_READ/COLLAB_INVITE separation preserved)
- Audit C: Email OTP provider isolation in staging (explicit provider selection required, placeholder
           credentials rejected, unsupported providers fail safely, no fallback or secret leakage)
- Audit F: MongoDB staging URI template placeholder rejection
"""

import os
import tempfile
import shutil
import sqlite3
import secrets
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch

from fastapi import HTTPException
from starlette.requests import Request

import mongo_db
from agents import auth_service as auth_mod
from agents.auth_service import (
    AuthService,
    BrevoEmailProvider,
    MockEmailProvider,
    SMTPEmailProvider,
    UnconfiguredEmailProvider,
    get_email_provider,
    init_auth_db,
    set_email_provider,
)
from backend import main as main_mod
from backend.routes import itineraries as itin_routes

REPO_ROOT = Path(__file__).resolve().parent.parent


def _make_req(headers=None, scheme="https", host="yatra-ai-staging.onrender.com"):
    raw_headers = [(b"host", host.encode("utf-8"))]
    for k, v in (headers or {}).items():
        raw_headers.append((k.lower().encode("utf-8"), str(v).encode("utf-8")))
    return Request(
        {
            "type": "http",
            "method": "POST",
            "path": "/api/itineraries/itin_test/shares",
            "scheme": scheme,
            "server": (host, 443 if scheme == "https" else 80),
            "headers": raw_headers,
        }
    )


class TestPhase88111StagingSafetyHardening(unittest.TestCase):
    def setUp(self):
        set_email_provider(None)

    def tearDown(self):
        set_email_provider(None)

    def test_audit_a_staging_startup_and_prod_helper_boundary(self):
        prod_helper = (REPO_ROOT / "scripts" / "start_backend_production.ps1").read_text(encoding="utf-8")
        self.assertIn('$env:APP_ENV = "production"', prod_helper)

        # Complete valid isolated staging config passes fail-closed startup checks without Redis (1 worker)
        with patch.dict(
            os.environ,
            {
                "APP_ENV": "staging",
                "ENV": "staging",
                "AUTH_HMAC_SECRET": "staging-synthetic-audit-secret-0123456789abcdef",
                "PERSISTENCE_BACKEND": "mongodb",
                "MONGO_URI": "mongodb+srv://stg_u:stg_p@staging-cluster.example.net/?retryWrites=true",
                "MONGO_DB_NAME": "yatra_ai_staging",
                "PUBLIC_FRONTEND_URL": "https://yatra-ai-staging.pages.dev",
            },
            clear=False,
        ):
            main_mod.validate_production_startup_config()

    def test_audit_b_staging_public_frontend_url_isolation_and_prod_preservation(self):
        # 1. Missing PUBLIC_FRONTEND_URL in staging fails closed on startup & link resolution
        with patch.dict(
            os.environ,
            {
                "APP_ENV": "staging",
                "ENV": "staging",
                "AUTH_HMAC_SECRET": "staging-synthetic-audit-secret-0123456789abcdef",
                "PERSISTENCE_BACKEND": "mongodb",
                "MONGO_URI": "mongodb+srv://stg_u:stg_p@staging-cluster.example.net/?retryWrites=true",
                "MONGO_DB_NAME": "yatra_ai_staging",
                "PUBLIC_FRONTEND_URL": "",
                "CORS_ALLOWED_ORIGINS": "https://yatra-ai-staging.pages.dev",
            },
            clear=False,
        ):
            with self.assertRaises(RuntimeError):
                main_mod.validate_production_startup_config()
            with self.assertRaises(HTTPException) as exc_ctx:
                itin_routes._resolve_public_web_origin(_make_req())
            self.assertEqual(exc_ctx.exception.status_code, 500)

        # 2. Rejects production frontend, wildcards, HTTP, localhost, private IP, non-443 port, placeholders & creds
        for bad_origin in (
            "https://yatra-ai.pages.dev",
            "https://*.pages.dev",
            "http://yatra-ai-staging.pages.dev",
            "https://localhost:5173",
            "https://127.0.0.1",
            "https://192.168.1.50",
            "https://yatra-ai-staging.pages.dev:8443",
            "https://<your-staging-pages-project>.pages.dev",
            "https://user:pass@yatra-ai-staging.pages.dev",
            "not-a-url",
        ):
            with patch.dict(os.environ, {"APP_ENV": "staging", "PUBLIC_FRONTEND_URL": bad_origin}, clear=False):
                with self.assertRaises(RuntimeError, msg=f"Expected failure for {bad_origin}"):
                    itin_routes.validate_staging_public_frontend_url()

        # 3. Valid HTTPS staging PUBLIC_FRONTEND_URL accepted & spoofing Origin header (e.g. prod) cannot override it
        with patch.dict(
            os.environ,
            {
                "APP_ENV": "staging",
                "PUBLIC_FRONTEND_URL": "https://yatra-ai-staging.pages.dev/",
                "CORS_ALLOWED_ORIGINS": "https://yatra-ai-staging.pages.dev",
            },
            clear=False,
        ):
            self.assertEqual(itin_routes.validate_staging_public_frontend_url(), "https://yatra-ai-staging.pages.dev")
            self.assertEqual(
                itin_routes._resolve_public_web_origin(_make_req(headers={})),
                "https://yatra-ai-staging.pages.dev",
            )
            self.assertEqual(
                itin_routes._resolve_public_web_origin(_make_req(headers={"Origin": "https://yatra-ai.pages.dev"})),
                "https://yatra-ai-staging.pages.dev",
            )

        # 4. Production share URL resolution remains preserved cleanly
        with patch.dict(
            os.environ,
            {"APP_ENV": "production", "PUBLIC_FRONTEND_URL": "", "CORS_ALLOWED_ORIGINS": ""},
            clear=False,
        ):
            self.assertEqual(
                itin_routes._resolve_public_web_origin(
                    _make_req(headers={}, host="yatra-ai-smap.onrender.com")
                ),
                "https://yatra-ai.pages.dev",
            )

    def test_audit_c_staging_email_provider_isolation_and_placeholder_rejection(self):
        # 1. Missing EMAIL_PROVIDER in staging returns UnconfiguredEmailProvider even when Brevo key is set
        with patch.dict(
            os.environ,
            {
                "APP_ENV": "staging",
                "EMAIL_PROVIDER": "",
                "BREVO_API_KEY": "xkeysib-synthetic-nonplaceholder-value-123456",
                "BREVO_FROM_EMAIL": "noreply@staging.example.org",
            },
            clear=False,
        ):
            set_email_provider(None)
            prov = get_email_provider()
            self.assertIsInstance(prov, UnconfiguredEmailProvider)
            self.assertFalse(prov.is_configured())
            self.assertNotIn("xkeysib-synthetic", str(prov.get_diagnostics()))

        # 2. Unsupported EMAIL_PROVIDER in staging does not silently fall back to Brevo or SMTP
        with patch.dict(
            os.environ,
            {
                "APP_ENV": "staging",
                "EMAIL_PROVIDER": "unsupported_vendor",
                "BREVO_API_KEY": "xkeysib-synthetic-nonplaceholder-value-123456",
            },
            clear=False,
        ):
            set_email_provider(None)
            prov = get_email_provider()
            self.assertIsInstance(prov, UnconfiguredEmailProvider)
            self.assertFalse(prov.is_configured())

        # 3. Placeholder Brevo & SMTP credentials from .env.staging.example are rejected cleanly
        with patch.dict(
            os.environ,
            {
                "APP_ENV": "staging",
                "EMAIL_PROVIDER": "brevo",
                "BREVO_API_KEY": "xkeysib-replace_with_staging_sandbox_key",
                "BREVO_FROM_EMAIL": "staging-noreply@<your-verified-staging-domain>",
            },
            clear=False,
        ):
            set_email_provider(None)
            brevo = get_email_provider()
            self.assertIsInstance(brevo, BrevoEmailProvider)
            self.assertFalse(brevo.is_configured())

        with patch.dict(
            os.environ,
            {
                "APP_ENV": "staging",
                "EMAIL_PROVIDER": "smtp",
                "SMTP_HOST": "sandbox.smtp.example.org",
                "SMTP_USER": "<staging_smtp_user>",
                "SMTP_PASSWORD": "<staging_smtp_password>",
                "SMTP_FROM_EMAIL": "staging-noreply@<your-verified-staging-domain>",
            },
            clear=False,
        ):
            set_email_provider(None)
            smtp_p = get_email_provider()
            self.assertIsInstance(smtp_p, SMTPEmailProvider)
            self.assertFalse(smtp_p.is_configured())

        # 3b. Valid BREVO_SENDER_EMAIL + valid key configures Brevo cleanly (without falling back to default)
        with patch.dict(
            os.environ,
            {
                "APP_ENV": "staging",
                "EMAIL_PROVIDER": "brevo",
                "BREVO_API_KEY": "xkeysib-synthetic-valid-test-key-0123456789",
                "BREVO_FROM_EMAIL": "",
                "BREVO_SENDER_EMAIL": "staging-otp@sandbox.example.net",
            },
            clear=False,
        ):
            set_email_provider(None)
            brevo_valid = get_email_provider()
            self.assertIsInstance(brevo_valid, BrevoEmailProvider)
            self.assertEqual(brevo_valid.from_email, "staging-otp@sandbox.example.net")
            self.assertTrue(brevo_valid.is_configured())

        # 4. End-to-end AuthService.request_otp in staging fails closed on mock/unconfigured/placeholder without sending real email
        tmpdir = tempfile.mkdtemp()
        try:
            db_path = os.path.join(tmpdir, "staging_email_test.db")
            init_auth_db(db_path)
            svc = AuthService(db_path=db_path)
            with patch.dict(
                os.environ,
                {
                    "APP_ENV": "staging",
                    "PERSISTENCE_BACKEND": "sqlite",
                    "AUTH_HMAC_SECRET": "staging-synthetic-otp-secret-0123456789abcdef",
                    "EMAIL_PROVIDER": "mock",
                },
                clear=False,
            ):
                set_email_provider(None)
                res = svc.request_otp("qa.tester@example.org")
                self.assertEqual(res["status"], "error")
                self.assertEqual(res["error_code"], "EMAIL_SERVICE_UNAVAILABLE")
                self.assertNotIn("mock", res["message"].lower())
        finally:
            shutil.rmtree(tmpdir, ignore_errors=True)

    def test_audit_f_mongodb_uri_template_placeholders_rejected_in_staging(self):
        with patch.dict(
            os.environ,
            {
                "APP_ENV": "staging",
                "PERSISTENCE_BACKEND": "mongodb",
                "MONGO_URI": "mongodb+srv://<staging_db_user>:<staging_db_password>@<staging-cluster>.mongodb.net/?retryWrites=true",
                "MONGO_DB_NAME": "yatra_ai_staging",
            },
            clear=False,
        ):
            with self.assertRaises(RuntimeError):
                mongo_db.validate_staging_database_config()

    def test_audit_b_public_read_and_collab_invite_separation_in_staging(self):
        tmpdir = tempfile.mkdtemp()
        orig_db = auth_mod.auth_service.db_path
        try:
            db_path = os.path.join(tmpdir, "staging_share_test.db")
            auth_mod.auth_service.db_path = db_path
            init_auth_db(db_path)
            now = datetime.now(timezone.utc)
            tok = secrets.token_urlsafe(32)
            with sqlite3.connect(db_path, timeout=10.0) as conn:
                cur = conn.cursor()
                usr, _ = auth_mod.auth_service._get_or_create_user("stg.owner@example.org", cur)
                cur.execute(
                    "INSERT INTO auth_sessions (session_token, user_id, email, created_at, expires_at) VALUES (?, ?, ?, ?, ?)",
                    (tok, usr["user_id"], "stg.owner@example.org", now.isoformat(), (now + timedelta(days=1)).isoformat()),
                )
                conn.commit()

            with patch.dict(
                os.environ,
                {
                    "APP_ENV": "staging",
                    "PERSISTENCE_BACKEND": "sqlite",
                    "AUTH_HMAC_SECRET": "staging-synthetic-share-secret-0123456789abcdef",
                    "PUBLIC_FRONTEND_URL": "https://yatra-ai-staging.pages.dev",
                    "CORS_ALLOWED_ORIGINS": "https://yatra-ai-staging.pages.dev",
                },
                clear=False,
            ):
                created = itin_routes.create_or_upsert_itinerary(
                    itin_routes.UpsertItineraryPayload(
                        title="Staging Vaishno Devi Plan",
                        source_key="stg-share-test",
                        itinerary={"destination": "Katra", "days": [{"day_number": 1, "title": "Arrival"}]},
                    ),
                    _make_req(headers={"Authorization": f"Bearer {tok}", "X-Requested-With": "XMLHttpRequest"}),
                )["itinerary"]
                itin_id = created["itinerary_id"]

                pub_share = itin_routes.create_share_invite(
                    itin_id,
                    itin_routes.CreateInviteRequest(role="VIEWER", expires_in_hours=24, access_mode="PUBLIC_READ"),
                    _make_req(headers={"Authorization": f"Bearer {tok}", "X-Requested-With": "XMLHttpRequest"}),
                )["share"]
                collab_share = itin_routes.create_share_invite(
                    itin_id,
                    itin_routes.CreateInviteRequest(role="EDITOR", expires_in_hours=24, access_mode="COLLAB_INVITE"),
                    _make_req(headers={"Authorization": f"Bearer {tok}", "X-Requested-With": "XMLHttpRequest"}),
                )["share"]

                self.assertTrue(pub_share["share_url"].startswith("https://yatra-ai-staging.pages.dev/shared/"))
                self.assertTrue(collab_share["invite_url"].startswith("https://yatra-ai-staging.pages.dev/?invite="))

                # Cross-mode separation preserved in staging
                with self.assertRaises(HTTPException) as c1:
                    itin_routes.get_public_shared_itinerary(collab_share["invite_token"])
                self.assertEqual(c1.exception.status_code, 403)
                with self.assertRaises(HTTPException) as c2:
                    itin_routes.accept_share_invite_body(
                        itin_routes.AcceptInviteBody(token=pub_share["invite_token"]),
                        _make_req(headers={"Authorization": f"Bearer {tok}", "X-Requested-With": "XMLHttpRequest"}),
                    )
                self.assertEqual(c2.exception.status_code, 403)
        finally:
            auth_mod.auth_service.db_path = orig_db
            shutil.rmtree(tmpdir, ignore_errors=True)


if __name__ == "__main__":
    unittest.main()


"""
Phase 8.8.107 Staging-to-Production Isolation & Configuration Verification Tests.
Uses synthetic environment variables and isolated temporary checks only; never touches production services.
"""

import os
import unittest
from pathlib import Path
from unittest.mock import patch

from starlette.requests import Request

import mongo_db
from agents import auth_service, mongo_store, privacy_service
from backend import main as main_mod
from backend.routes import auth as auth_routes

REPO_ROOT = Path(__file__).resolve().parent.parent


def _req(scheme="http"):
    return Request({
        "type": "http",
        "method": "GET",
        "path": "/api/auth/me",
        "query_string": b"",
        "scheme": scheme,
        "headers": [],
        "client": ("127.0.0.1", 51000),
    })


class TestPhase88107StagingIsolation(unittest.TestCase):
    def test_missing_or_default_staging_secret_fails_closed(self):
        # 1. Missing AUTH_HMAC_SECRET in staging fails closed
        with patch.dict(os.environ, {"APP_ENV": "staging", "AUTH_HMAC_SECRET": "", "AUTH_SALT": ""}, clear=False):
            with self.assertRaises(RuntimeError):
                auth_service.validate_and_get_auth_secret()

        # 2. Dev default secret rejected in staging
        with patch.dict(
            os.environ,
            {"APP_ENV": "staging", "AUTH_HMAC_SECRET": auth_service.DEV_DEFAULT_AUTH_SECRET},
            clear=False,
        ):
            with self.assertRaises(RuntimeError):
                auth_service.validate_and_get_auth_secret()

        # 3. Template placeholder secret rejected in staging
        with patch.dict(
            os.environ,
            {
                "APP_ENV": "staging",
                "AUTH_HMAC_SECRET": "replace_with_unique_staging_secret_minimum_32_characters_long",
            },
            clear=False,
        ):
            with self.assertRaises(RuntimeError):
                auth_service.validate_and_get_auth_secret()

        # 4. Short secret (< 32 chars) rejected in staging
        with patch.dict(os.environ, {"APP_ENV": "staging", "AUTH_HMAC_SECRET": "short-staging-key"}, clear=False):
            with self.assertRaises(RuntimeError):
                auth_service.validate_and_get_auth_secret()

        # 5. Valid independent synthetic secret succeeds
        synthetic_secret = "staging-synthetic-key-alpha-998877665544332211"
        with patch.dict(os.environ, {"APP_ENV": "staging", "AUTH_HMAC_SECRET": synthetic_secret}, clear=False):
            self.assertEqual(auth_service.validate_and_get_auth_secret(), synthetic_secret)

    def test_staging_database_isolation_fails_closed_on_missing_or_prod_db(self):
        # 1. Missing MONGO_URI fails closed
        with patch.dict(
            os.environ,
            {"APP_ENV": "staging", "MONGO_URI": "", "MONGO_DB_NAME": "yatra_ai_staging", "PERSISTENCE_BACKEND": "mongodb"},
            clear=False,
        ):
            with self.assertRaises(RuntimeError):
                mongo_db.validate_staging_database_config()

        # 2. Missing MONGO_DB_NAME never defaults to yatra-booking-agent and fails closed
        with patch.dict(
            os.environ,
            {
                "APP_ENV": "staging",
                "MONGO_URI": "mongodb+srv://stg_user:stg_pass@staging-cluster.example.net/?retryWrites=true",
                "MONGO_DB_NAME": "",
                "MONGODB_DB_NAME": "",
                "PERSISTENCE_BACKEND": "mongodb",
            },
            clear=False,
        ):
            self.assertEqual(mongo_db.resolve_configured_db_name(), "")
            with self.assertRaises(RuntimeError):
                mongo_db.validate_staging_database_config()

        # 3. Explicitly pointing MONGO_DB_NAME to production DB fails closed
        with patch.dict(
            os.environ,
            {
                "APP_ENV": "staging",
                "MONGO_URI": "mongodb+srv://stg_user:stg_pass@staging-cluster.example.net/?retryWrites=true",
                "MONGO_DB_NAME": "yatra-booking-agent",
                "PERSISTENCE_BACKEND": "mongodb",
            },
            clear=False,
        ):
            with self.assertRaises(RuntimeError):
                mongo_db.validate_staging_database_config()

        # 4. Production DB embedded in MONGO_URI path also fails closed
        with patch.dict(
            os.environ,
            {
                "APP_ENV": "staging",
                "MONGO_URI": "mongodb+srv://stg_user:stg_pass@staging-cluster.example.net/yatra-booking-agent?retryWrites=true",
                "MONGO_DB_NAME": "yatra_ai_staging",
                "PERSISTENCE_BACKEND": "mongodb",
            },
            clear=False,
        ):
            with self.assertRaises(RuntimeError):
                mongo_db.validate_staging_database_config()

        # 5. Ephemeral sqlite fallback rejected in staging
        with patch.dict(
            os.environ,
            {
                "APP_ENV": "staging",
                "PERSISTENCE_BACKEND": "sqlite",
                "MONGO_URI": "mongodb+srv://stg_user:stg_pass@staging-cluster.example.net/?retryWrites=true",
                "MONGO_DB_NAME": "yatra_ai_staging",
            },
            clear=False,
        ):
            with self.assertRaises(RuntimeError):
                mongo_db.validate_staging_database_config()
            with self.assertRaises(RuntimeError):
                mongo_store.is_mongodb_mode()

        # 6. Isolated staging DB + URI + secret pass startup validation cleanly
        with patch.dict(
            os.environ,
            {
                "APP_ENV": "staging",
                "AUTH_HMAC_SECRET": "staging-synthetic-key-beta-112233445566778899",
                "PERSISTENCE_BACKEND": "mongodb",
                "MONGO_URI": "mongodb+srv://stg_user:stg_pass@staging-cluster.example.net/?retryWrites=true",
                "MONGO_DB_NAME": "yatra_ai_staging",
                "PUBLIC_FRONTEND_URL": "https://yatra-ai-staging.pages.dev",
            },
            clear=False,
        ):
            uri, db_name = mongo_db.validate_staging_database_config()
            self.assertEqual(db_name, "yatra_ai_staging")
            self.assertIn("staging-cluster.example.net", uri)
            main_mod.validate_production_startup_config()

    def test_production_startup_validation_remains_intact(self):
        with patch.dict(os.environ, {"APP_ENV": "production", "AUTH_HMAC_SECRET": ""}, clear=False):
            with self.assertRaises(RuntimeError):
                main_mod.validate_production_startup_config()

        with patch.dict(
            os.environ,
            {"APP_ENV": "production", "AUTH_HMAC_SECRET": "prod-synthetic-test-secret-0123456789abcdef"},
            clear=False,
        ):
            main_mod.validate_production_startup_config()

    def test_staging_cors_cookies_dev_endpoints_and_privacy_isolation(self):
        with patch.dict(
            os.environ,
            {
                "APP_ENV": "staging",
                "CORS_ALLOWED_ORIGINS": "*,http://localhost:5173,http://insecure-staging.pages.dev,https://yatra-ai-staging.pages.dev",
            },
            clear=False,
        ):
            origins = main_mod.resolve_cors_origins()
            self.assertEqual(origins, ["https://yatra-ai-staging.pages.dev"])
            self.assertNotIn("https://yatra-ai.pages.dev", origins)
            self.assertNotIn("*", origins)
            self.assertFalse(auth_routes.is_dev_test_mode_enabled())
            self.assertTrue(auth_routes.is_cookie_secure(_req("http")))
            self.assertTrue(privacy_service.is_production_env())

    def test_staging_templates_contain_no_wildcards_or_real_credentials(self):
        for rel in (
            ".env.staging.example",
            "frontend/.env.staging.example",
            "android/.env.staging.example",
            "frontend/public/_headers.staging.example",
        ):
            txt = (REPO_ROOT / rel).read_text(encoding="utf-8")
            self.assertNotIn("yatra-ai-smap.onrender.com", txt, f"{rel} must not hardcode prod backend")
            self.assertNotIn("*.onrender.com", txt, f"{rel} must not contain wildcard Render origin")
            self.assertNotIn("*.trycloudflare.com", txt, f"{rel} must not contain wildcard tunnel origin")


if __name__ == "__main__":
    unittest.main()


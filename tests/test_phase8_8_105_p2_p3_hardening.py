"""
Phase 8.8.105 Security & Hygiene Regression Suite:
  - AUD-011: Rate-limiter deployment scope & shared-store fallback
  - AUD-016 / AUD-018: CORS explicit methods/headers, preflight & forbidden origin handling, _headers CSP
  - AUD-017: MongoDB TTL indexes strictly on ephemeral collections + idempotent RetentionPurgeScheduler
  - AUD-020: Pydantic input length/collection bounds preserving large valid payloads
  - Low Findings: Privacy-policy enumeration fix + MongoDB legacy missing-user_id claim parity
"""

import os
import shutil
import sqlite3
import tempfile
import threading
import time
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import MagicMock, patch

from fastapi import HTTPException
from pydantic import ValidationError
from starlette.requests import Request

os.environ.setdefault("APP_ENV", "development")

from agents import mongo_store, privacy_service, session_store
from agents.auth_service import AuthService, MockEmailProvider, set_email_provider
from backend import main as main_mod
from backend.routes import auth as auth_routes
from backend.routes import itineraries as itin_routes
from backend.routes import tourism as tourism_routes
from backend.routes import weather as weather_routes
from backend.routes import yatra as yatra_routes
from tests.test_phase8_8_98_privacy_consent_ethical_ai import InMemoryCollection
from utils.rate_limiter import (
    SlidingWindowRateLimiter,
    build_rate_limit_backend,
    get_rate_limit_deployment_status,
)

REPO_ROOT = Path(__file__).resolve().parent.parent


def _req(method="GET", path="/", headers=None):
    raw_hdrs = [(k.lower().encode("latin-1"), str(v).encode("latin-1")) for k, v in (headers or {}).items()]
    return Request({
        "type": "http",
        "method": method.upper(),
        "path": path,
        "query_string": b"",
        "scheme": "https",
        "headers": raw_hdrs,
        "client": ("127.0.0.1", 53000),
    })


def _drive_asgi(app_obj, method="OPTIONS", path="/api/auth/me", headers=None):
    raw_hdrs = [(k.lower().encode("latin-1"), str(v).encode("latin-1")) for k, v in (headers or {}).items()]
    scope = {
        "type": "http",
        "asgi": {"version": "3.0"},
        "http_version": "1.1",
        "method": method.upper(),
        "path": path,
        "raw_path": path.encode("latin-1"),
        "query_string": b"",
        "scheme": "https",
        "headers": raw_hdrs,
        "client": ("127.0.0.1", 53001),
        "server": ("yatra-ai-smap.onrender.com", 443),
    }
    sent = []
    consumed = False

    async def receive():
        nonlocal consumed
        if not consumed:
            consumed = True
            return {"type": "http.request", "body": b"", "more_body": False}
        return {"type": "http.disconnect"}

    async def send(msg):
        sent.append(msg)

    coro = app_obj(scope, receive, send)
    try:
        while True:
            nxt = coro.send(None)
            if nxt is not None:
                raise AssertionError(f"Unexpected async yield: {nxt!r}")
    except StopIteration:
        pass
    start = next(m for m in sent if m["type"] == "http.response.start")
    out_hdrs = {k.decode("latin-1").lower(): v.decode("latin-1") for k, v in start.get("headers", [])}
    return start["status"], out_hdrs


class TestPhase88105Hardening(unittest.TestCase):
    def setUp(self):
        self.tmpdir = tempfile.mkdtemp(prefix="yatra_88105_")
        self.auth_db = os.path.join(self.tmpdir, "auth.db")
        self.sess_db = os.path.join(self.tmpdir, "sess.db")
        self.iso_auth = AuthService(db_path=self.auth_db)
        self.iso_auth._is_mongo = lambda: False

        import agents.auth_service as auth_mod
        self._orig = (
            auth_mod.auth_service,
            auth_routes.auth_service,
            yatra_routes.auth_service,
            session_store.DEFAULT_DB_PATH,
            os.environ.get("PERSISTENCE_BACKEND"),
        )
        os.environ["PERSISTENCE_BACKEND"] = "sqlite"
        session_store.DEFAULT_DB_PATH = self.sess_db
        session_store.init_db(self.sess_db)
        auth_mod.auth_service = self.iso_auth
        auth_routes.auth_service = self.iso_auth
        yatra_routes.auth_service = self.iso_auth

        self.mock_email = MockEmailProvider()
        set_email_provider(self.mock_email)

    def tearDown(self):
        import agents.auth_service as auth_mod
        auth_mod.auth_service, auth_routes.auth_service, yatra_routes.auth_service, session_store.DEFAULT_DB_PATH, orig_pb = self._orig
        if orig_pb is None:
            os.environ.pop("PERSISTENCE_BACKEND", None)
        else:
            os.environ["PERSISTENCE_BACKEND"] = orig_pb
        self.mock_email.clear()
        shutil.rmtree(self.tmpdir, ignore_errors=True)

    def _login(self, email):
        self.iso_auth._bypass_cooldown = True
        self.iso_auth.request_otp(email)
        otp = self.mock_email.get_latest_otp_for(email)
        res = self.iso_auth.verify_otp(
            email,
            otp,
            declared_age=29,
            is_adult_confirmed=True,
            policy_accepted=True,
            policy_version=privacy_service.POLICY_VERSION,
            terms_version=privacy_service.TERMS_VERSION,
            strict_missing=True,
        )
        return self.iso_auth.get_user_by_session_token(res["session_token"]), res["session_token"]

    # 1. AUD-018 CORS & AUD-016 _headers CSP
    def test_01_aud018_cors_explicit_methods_headers_and_preflight(self):
        self.assertNotIn("*", main_mod.CORS_ALLOWED_METHODS)
        self.assertNotIn("*", main_mod.CORS_ALLOWED_HEADERS)
        for req_hdr in ("Authorization", "X-Requested-With", "X-Guest-Session-Token", "X-AI-Consent-Token", "X-Deletion-Retry-Token"):
            self.assertIn(req_hdr, main_mod.CORS_ALLOWED_HEADERS)

        # Legitimate preflight from https://yatra-ai.pages.dev succeeds cleanly with explicit headers & credentials
        st_ok, h_ok = _drive_asgi(
            main_mod.app,
            "OPTIONS",
            "/api/auth/consent",
            headers={
                "Origin": "https://yatra-ai.pages.dev",
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "Authorization, X-Requested-With, X-Guest-Session-Token, X-AI-Consent-Token",
            },
        )
        self.assertEqual(st_ok, 200)
        self.assertEqual(h_ok.get("access-control-allow-origin"), "https://yatra-ai.pages.dev")
        self.assertEqual(h_ok.get("access-control-allow-credentials"), "true")

        # Forbidden evil origin fails preflight cleanly
        st_bad, h_bad = _drive_asgi(
            main_mod.app,
            "OPTIONS",
            "/api/auth/consent",
            headers={
                "Origin": "https://evil-sibling.onrender.com",
                "Access-Control-Request-Method": "POST",
            },
        )
        self.assertEqual(st_bad, 400)
        self.assertNotIn("access-control-allow-origin", h_bad)

        # Rejected arbitrary custom header in preflight
        st_hdr, _ = _drive_asgi(
            main_mod.app,
            "OPTIONS",
            "/api/auth/consent",
            headers={
                "Origin": "https://yatra-ai.pages.dev",
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "X-Unexpected-Wildcard-Header",
            },
        )
        self.assertEqual(st_hdr, 400)

        # Web Cloudflare _headers contains ZERO wildcard PaaS patterns
        headers_txt = (REPO_ROOT / "frontend" / "public" / "_headers").read_text(encoding="utf-8")
        for banned in ("*.onrender.com", "*.trycloudflare.com", "*.hf.space"):
            self.assertNotIn(banned, headers_txt)
        self.assertIn("https://yatra-ai-smap.onrender.com", headers_txt)
        self.assertIn("https://upload.wikimedia.org", headers_txt)
        self.assertIn("microphone=(self)", headers_txt)

    # 2. AUD-017 MongoDB TTL Indexes & Periodic Retention Scheduler
    def test_02_aud017_ttl_indexes_and_periodic_scheduler(self):
        created_indexes = {}

        class IndexCaptureColl(InMemoryCollection):
            def __init__(self, name):
                super().__init__()
                self._name = name
                created_indexes[name] = []

            def create_index(self, keys, **kwargs):
                created_indexes[self._name].append((keys, kwargs))
                return "idx"

        colls = {
            n: IndexCaptureColl(n)
            for n in (
                "auth_users", "auth_sessions", "auth_otp_challenges",
                "auth_saved_itineraries", "itinerary_members", "itinerary_invites",
                "auth_saved_conversations", "auth_user_bookings",
                "chat_sessions", "chat_messages", "user_workflows", "policy_consents",
            )
        }
        with patch.object(mongo_store, "_get_coll", side_effect=lambda name: colls[name]):
            with patch.object(mongo_store, "is_mongodb_mode", return_value=True):
                mongo_store.ensure_indexes()

                # TTL indexes ONLY on ephemeral collections (never users/bookings/conversations/itineraries)
                for eph in ("auth_otp_challenges", "auth_sessions", "user_workflows"):
                    ttls = [(k, kw) for k, kw in created_indexes[eph] if "expireAfterSeconds" in kw]
                    self.assertEqual(len(ttls), 1, f"{eph} must have exactly 1 TTL index")
                    self.assertEqual(ttls[0][0], "ttl_expire_at")
                    self.assertEqual(ttls[0][1]["expireAfterSeconds"], 0)

                for durable in ("auth_users", "auth_user_bookings", "auth_saved_conversations", "auth_saved_itineraries", "itinerary_members", "policy_consents", "chat_sessions"):
                    ttls = [kw for _, kw in created_indexes[durable] if "expireAfterSeconds" in kw]
                    self.assertEqual(ttls, [], f"{durable} must NEVER have automatic TTL deletion")

                # Saved records set BSON datetime `ttl_expire_at` matching retention config
                now = datetime.now(timezone.utc)
                exp_otp = (now + timedelta(minutes=10)).isoformat()
                mongo_store.save_otp_challenge("ttl@example.com", "h1", now.isoformat(), exp_otp)
                otp_doc = colls["auth_otp_challenges"].find_one({"email": "ttl@example.com"})
                self.assertIsInstance(otp_doc["ttl_expire_at"], datetime)

                exp_sess = (now + timedelta(days=30)).isoformat()
                mongo_store.create_auth_session("tok1", "u1", "ttl@example.com", now.isoformat(), exp_sess)
                sess_doc = colls["auth_sessions"].find_one({"token_hash": "tok1"})
                self.assertIsInstance(sess_doc["ttl_expire_at"], datetime)

        # SQLite periodic scheduler + multi-worker lease + retry after transient error
        alice, tok_a = self._login("ret.alice@example.com")
        self.iso_auth.save_booking(alice["user_id"], {"booking_id": "VD-RET-KEEP", "pax_count": 1, "pilgrims": [{"full_name": "Alice", "age": 29}]})
        with sqlite3.connect(self.auth_db) as conn:
            old_iso = (datetime.now(timezone.utc) - timedelta(hours=2)).isoformat()
            conn.execute("INSERT INTO otp_challenges (email, otp_hash, attempts, created_at, expires_at, last_requested_at) VALUES (?, 'h', 0, ?, ?, ?)", ("old@example.com", old_iso, old_iso, old_iso))
            conn.commit()

        # Worker 1 acquires lease; Worker 2 skips cleanly inside same interval
        self.assertTrue(self.iso_auth.try_acquire_retention_purge_lease(worker_id="w1", min_interval_seconds=600))
        self.assertFalse(self.iso_auth.try_acquire_retention_purge_lease(worker_id="w2", min_interval_seconds=600))

        sched = privacy_service.RetentionPurgeScheduler(interval_seconds=60)
        self.assertTrue(sched.start())
        self.assertFalse(sched.start(), "Duplicate start() must not spawn second scheduler thread")
        self.assertTrue(sched.is_running())

        # Transient error is captured safely, then next forced cycle succeeds
        with patch.object(self.iso_auth, "purge_expired_ephemeral_records", side_effect=RuntimeError("transient db lock")):
            res_err = sched.run_once(force=True)
            self.assertEqual(res_err["status"], "error")
            self.assertIn("RuntimeError", sched.last_error)

        res_ok = sched.run_once(force=True)
        self.assertEqual(res_ok["status"], "purged")
        self.assertGreaterEqual(res_ok["counts"]["otp_challenges_purged"], 1)
        # Active user session & booking preserved
        self.assertIsNotNone(self.iso_auth.get_user_by_session_token(tok_a))
        self.assertIsNotNone(self.iso_auth.get_user_booking(alice["user_id"], "VD-RET-KEEP"))

        sched.stop(timeout=2.0)
        self.assertFalse(sched.is_running())

    # 3. AUD-011 Shared-Store Rate-Limiter & Honest Scope Reporting
    def test_03_aud011_rate_limiter_scope_and_shared_fallback(self):
        with patch.dict(os.environ, {"RATE_LIMIT_BACKEND": "auto", "WEB_CONCURRENCY": "4"}, clear=False):
            os.environ.pop("REDIS_URL", None)
            os.environ.pop("RATE_LIMIT_REDIS_URL", None)
            limiter = SlidingWindowRateLimiter()
            st = limiter.get_deployment_status()
            self.assertEqual(st["effective_scope"], "process_local")
            self.assertFalse(st["distributed_shared"])
            self.assertEqual(st["workers_configured"], 4)
            self.assertIn("not globally shared", st["multi_worker_warning"].lower())

            ok, hdrs = limiter.check_request(
                bucket="chat",
                caller_scope="ip:1.2.3.4",
                has_distinct_identity=False,
                client_ip="1.2.3.4",
            )
            self.assertTrue(ok)
            self.assertEqual(hdrs["X-RateLimit-Scope"], "process_local")

        # Unavailable Redis fails safely to process_local without crashing
        backend, meta = build_rate_limit_backend(backend_mode="redis", redis_url="redis://127.0.0.1:6399/0")
        self.assertFalse(backend.is_distributed)
        self.assertEqual(meta["effective_scope"], "process_local")

        # Failing shared client falls back seamlessly inside _consume
        bad_redis = MagicMock()
        bad_redis.pipeline.side_effect = RuntimeError("redis socket drop")
        fb_backend, fb_meta = build_rate_limit_backend(redis_client=bad_redis)
        self.assertTrue(fb_backend.is_distributed)
        rl_fb = SlidingWindowRateLimiter(backend=fb_backend, meta=fb_meta)
        allowed, hdrs_fb = rl_fb.check_request(bucket="global", caller_scope="ip:9.9.9.9", has_distinct_identity=False, client_ip="9.9.9.9")
        self.assertTrue(allowed)
        self.assertEqual(rl_fb.get_deployment_status()["effective_scope"], "process_local")
        self.assertEqual(get_rate_limit_deployment_status()["effective_scope"], "process_local")

    # 4. AUD-020 Pydantic Input Bounds
    def test_04_aud020_pydantic_input_bounds_allow_valid_reject_oversized(self):
        # Generous legitimate payloads succeed cleanly
        long_msg = "Plan " + ("x" * 15000)
        c_ok = main_mod.ChatRequest(message=long_msg, session_id="s-ok-1", current_itinerary=[{"day": 1}] * 15)
        self.assertEqual(len(c_ok.message), len(long_msg))
        b_ok = auth_routes.SaveBookingRequest(
            booking_id="VD-OK-1",
            pax_count=20,
            pilgrims=[{"full_name": f"P{i}", "age": 30} for i in range(20)],
            total_price=15000.0,
        )
        self.assertEqual(len(b_ok.pilgrims), 20)
        g_ok = itin_routes.GuestItineraryGenerateRequest(duration_days=30, travellers_count=25, instruction="y" * 3500)
        self.assertEqual(g_ok.duration_days, 30)

        # Oversized / malformed inputs fail closed with ValidationError
        with self.assertRaises(ValidationError):
            main_mod.ChatRequest(message="m" * 16001)
        with self.assertRaises(ValidationError):
            main_mod.ChatRequest(message="hi", session_id="s" * 257)
        with self.assertRaises(ValidationError):
            main_mod.ChatRequest(message="")
        with self.assertRaises(ValidationError):
            auth_routes.RequestOTPRequest(email="a" * 260)
        with self.assertRaises(ValidationError):
            auth_routes.SaveConversationRequest(messages=[{"role": "user", "content": "hi"}] * 501)
        with self.assertRaises(ValidationError):
            auth_routes.SaveBookingRequest(booking_id="VD-BIG", pax_count=51, total_price=10.0)
        with self.assertRaises(ValidationError):
            auth_routes.SaveBookingRequest(booking_id="VD-NEG", pax_count=1, total_price=-5.0)
        with self.assertRaises(ValidationError):
            itin_routes.CreateInviteRequest(role="VIEWER", expires_in_hours=900)
        with self.assertRaises(ValidationError):
            yatra_routes.RPAAvailabilityRequest(max_attempts=99)
        with self.assertRaises(ValidationError):
            tourism_routes.TourismRequest(query="q" * 2500)
        with self.assertRaises(ValidationError):
            weather_routes.WeatherRequest(location="")

    # 5. Low Findings: Privacy-Policy Enumeration + MongoDB Legacy Guest Claim Parity
    def test_05_privacy_policy_enumeration_and_mongo_legacy_claim(self):
        alice, tok_a = self._login("priv.alice@example.com")
        bob, tok_b = self._login("priv.bob@example.com")

        # Unauthenticated lookup NEVER leaks Alice's consent via ?subject_key=usr_alice
        anon_probe = auth_routes.get_privacy_policy_endpoint(
            _req("GET", "/api/auth/privacy-policy"),
            subject_key=alice["user_id"],
        )
        self.assertIsNotNone(anon_probe["privacy"])
        self.assertIsNone(anon_probe["latest_consent"])
        self.assertIsNone(
            self.iso_auth.get_latest_policy_consent(user_id=None, subject_key=alice["user_id"]),
            "Direct service layer must also refuse user-owned records when user_id=None",
        )

        # Authenticated Bob passing subject_key=usr_alice gets ONLY Bob's consent
        bob_res = auth_routes.get_privacy_policy_endpoint(
            _req("GET", "/api/auth/privacy-policy", headers={"Authorization": f"Bearer {tok_b}"}),
            subject_key=alice["user_id"],
            authorization=f"Bearer {tok_b}",
        )
        self.assertEqual(bob_res["latest_consent"]["user_id"], bob["user_id"])

        # Guest with valid session + X-Guest-Session-Token sees ONLY its own guest consent; bad token sees None
        g1 = auth_routes.create_guest_session_endpoint(_req("POST", "/api/auth/guest-session"))
        auth_routes.record_consent_endpoint(
            auth_routes.RecordConsentRequest(
                session_id=g1["session_id"],
                ai_disclosure_accepted=True,
                ai_disclosure_version=privacy_service.AI_DISCLOSURE_VERSION,
            ),
            _req("POST", "/api/auth/consent", headers={"X-Guest-Session-Id": g1["session_id"], "X-Guest-Session-Token": g1["guest_session_token"]}),
        )
        g1_self = auth_routes.get_privacy_policy_endpoint(
            _req("GET", "/api/auth/privacy-policy", headers={"X-Guest-Session-Id": g1["session_id"], "X-Guest-Session-Token": g1["guest_session_token"]}),
            session_id=g1["session_id"],
        )
        self.assertEqual(g1_self["latest_consent"]["ai_disclosure_version"], privacy_service.AI_DISCLOSURE_VERSION)

        g1_forged = auth_routes.get_privacy_policy_endpoint(
            _req("GET", "/api/auth/privacy-policy", headers={"X-Guest-Session-Id": g1["session_id"], "X-Guest-Session-Token": "wrong-tok"}),
            session_id=g1["session_id"],
        )
        self.assertIsNone(g1_forged["latest_consent"])

        # MongoDB legacy claim (missing user_id field entirely) + concurrent contention
        colls = {"chat_sessions": InMemoryCollection()}
        # Insert legacy doc WITHOUT `user_id` field (only `_id` and `session_id`)
        colls["chat_sessions"].insert_one({
            "_id": "legacy-no-uid-1",
            "session_id": "legacy-no-uid-1",
            "guest_token_hash": "legacy-hash",
            "guest_token_expires_at": "2030-01-01T00:00:00+00:00",
            "state": {"messages": [{"role": "user", "content": "hi"}]},
        })
        with patch.object(mongo_store, "_get_coll", side_effect=lambda name: colls[name]):
            with patch.object(mongo_store, "is_mongodb_mode", return_value=True):
                barrier = threading.Barrier(2)
                outcomes = {}

                def race(tag, uid):
                    barrier.wait(timeout=3)
                    ok, owner = session_store.claim_guest_session_for_transfer("legacy-no-uid-1", uid)
                    outcomes[tag] = (ok, owner)

                t1 = threading.Thread(target=race, args=("alice", alice["user_id"]))
                t2 = threading.Thread(target=race, args=("bob", bob["user_id"]))
                t1.start(); t2.start(); t1.join(); t2.join()

                wins = [k for k, (ok, _) in outcomes.items() if ok]
                losses = [k for k, (ok, _) in outcomes.items() if not ok]
                self.assertEqual(len(wins), 1)
                self.assertEqual(len(losses), 1)
                final_doc = colls["chat_sessions"].find_one({"session_id": "legacy-no-uid-1"})
                self.assertIsNone(final_doc.get("guest_token_hash"))
                self.assertIsNone(final_doc.get("guest_token_expires_at"))


if __name__ == "__main__":
    unittest.main()

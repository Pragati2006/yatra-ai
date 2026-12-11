"""
Phase 8.8.103 Security Regression Tests — Consent Isolation, Partial-Deletion Revocation,
Atomic Transfers, Passport/Phone Sanitization, CSRF Parity & Cache-Control: no-store.
"""

import asyncio
import json
import os
import shutil
import sqlite3
import tempfile
import threading
import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import MagicMock, patch

from fastapi import HTTPException, Response
from starlette.requests import Request

os.environ.setdefault("APP_ENV", "development")

from agents import mongo_store, session_store
from agents.auth_service import (
    AuthService,
    MockEmailProvider,
    hash_session_token,
    issue_ai_consent_token,
    set_email_provider,
)
from agents.itinerary_collab_service import ItineraryCollabService
from agents.privacy_service import AI_DISCLOSURE_VERSION, POLICY_VERSION, TERMS_VERSION
from backend import main as main_mod
from backend.routes import auth as auth_routes
from backend.routes import itineraries as itin_routes
from backend.routes import yatra as yatra_routes
from tests.test_phase8_8_98_privacy_consent_ethical_ai import InMemoryCollection
from utils.masking import sanitize_log_message, sanitize_prompt_for_external_ai


def _make_req(
    method="POST",
    path="/",
    headers=None,
    cookies=None,
    query_string="",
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
        "query_string": query_string.encode("latin-1") if isinstance(query_string, str) else query_string,
        "scheme": "https",
        "headers": raw_headers,
        "client": ("127.0.0.1", 52000),
    }
    return Request(scope)


def _drive_coro_sync(coro):
    """Drives a socket-free ASGI coroutine without asyncio/anyio socketpair loops."""
    try:
        while True:
            yielded = coro.send(None)
            if yielded is not None:
                raise AssertionError(f"Unexpected future in sync ASGI driver: {yielded!r}")
    except StopIteration as stop:
        return stop.value


async def _dispatch_guarded_endpoint(scope, receive, send):
    method = scope["method"].upper()
    path = scope["path"]
    more = True
    while more:
        msg = await receive()
        if msg["type"] != "http.request":
            break
        more = bool(msg.get("more_body"))
    req = Request(scope)

    async def send_json(status_code, payload):
        raw = json.dumps(payload, default=str).encode("utf-8")
        await send({
            "type": "http.response.start",
            "status": status_code,
            "headers": [(b"content-type", b"application/json")],
        })
        await send({"type": "http.response.body", "body": raw, "more_body": False})

    try:
        if method == "GET" and path == "/api/auth/me":
            hdrs = {k.decode("latin-1").lower(): v.decode("latin-1") for k, v in scope.get("headers", [])}
            data = auth_routes.get_current_user_endpoint(
                req,
                authorization=hdrs.get("authorization"),
                yatra_auth_session=None,
            )
            await send_json(200, data)
            return
        if method == "GET" and path == "/api/auth/profile":
            await send_json(200, auth_routes.get_user_profile_endpoint(req))
            return
        if method == "GET" and path == "/api/auth/saved-bookings":
            await send_json(200, auth_routes.get_saved_bookings_endpoint(req))
            return
        if method == "GET" and path == "/api/itineraries":
            await send_json(200, itin_routes.list_itineraries(req))
            return
        if method == "GET" and path.startswith("/api/chat/history/"):
            sid = path[len("/api/chat/history/"):]
            await send_json(200, main_mod.get_chat_history(sid, http_request=req))
            return
        if method == "GET" and path == "/api/health":
            await send_json(200, main_mod.health())
            return
        await send_json(404, {"detail": "Not Found"})
    except HTTPException as exc:
        detail = exc.detail if isinstance(exc.detail, (dict, list)) else {"detail": exc.detail}
        await send_json(exc.status_code, detail)


def _call_asgi(method: str, path: str, *, headers=None, body: bytes = b""):
    from utils.rate_limiter import RequestSecurityGuardMiddleware
    guarded = RequestSecurityGuardMiddleware(_dispatch_guarded_endpoint)
    raw_headers = [(k.lower().encode("latin-1"), str(v).encode("latin-1")) for k, v in (headers or {}).items()]
    if body and not any(k == b"content-length" for k, _ in raw_headers):
        raw_headers.append((b"content-length", str(len(body)).encode("latin-1")))
    scope = {
        "type": "http",
        "asgi": {"version": "3.0"},
        "http_version": "1.1",
        "method": method.upper(),
        "path": path,
        "raw_path": path.encode("latin-1"),
        "query_string": b"",
        "scheme": "https",
        "headers": raw_headers,
        "client": ("127.0.0.1", 52001),
        "server": ("testserver", 443),
    }
    sent = []
    consumed = False

    async def receive():
        nonlocal consumed
        if not consumed:
            consumed = True
            return {"type": "http.request", "body": body, "more_body": False}
        return {"type": "http.disconnect"}

    async def send(message):
        sent.append(message)

    _drive_coro_sync(guarded(scope, receive, send))
    start = next(m for m in sent if m["type"] == "http.response.start")
    resp_headers = {k.decode("latin-1").lower(): v.decode("latin-1") for k, v in start.get("headers", [])}
    resp_body = b"".join(m.get("body", b"") for m in sent if m["type"] == "http.response.body")
    return start["status"], resp_headers, resp_body


class TestPhase88103Remediation(unittest.TestCase):
    def setUp(self):
        self.tmpdir = tempfile.mkdtemp(prefix="yatra_88103_")
        self.auth_db = os.path.join(self.tmpdir, "auth_88103.db")
        self.sess_db = os.path.join(self.tmpdir, "sess_88103.db")

        self.iso_auth = AuthService(db_path=self.auth_db)
        self.iso_auth._is_mongo = lambda: False
        self.iso_collab = ItineraryCollabService()
        self.iso_collab._db_path = lambda: self.auth_db
        self.iso_collab._is_mongo = lambda: False

        self.orig_auth_svc = auth_routes.auth_service
        self.orig_yatra_auth = yatra_routes.auth_service
        self.orig_collab = itin_routes.itinerary_collab_service
        self.orig_sess_db = session_store.DEFAULT_DB_PATH
        self.orig_persist = os.environ.get("PERSISTENCE_BACKEND")

        os.environ["PERSISTENCE_BACKEND"] = "sqlite"
        session_store.DEFAULT_DB_PATH = self.sess_db
        session_store.init_db(self.sess_db)

        import agents.auth_service as auth_mod
        import agents.itinerary_collab_service as collab_mod
        self.orig_global_auth = auth_mod.auth_service
        self.orig_collab_auth = collab_mod.auth_service
        auth_mod.auth_service = self.iso_auth
        collab_mod.auth_service = self.iso_auth
        auth_routes.auth_service = self.iso_auth
        yatra_routes.auth_service = self.iso_auth
        itin_routes.itinerary_collab_service = self.iso_collab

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
        if self.orig_persist is None:
            os.environ.pop("PERSISTENCE_BACKEND", None)
        else:
            os.environ["PERSISTENCE_BACKEND"] = self.orig_persist
        self.mock_email.clear()
        shutil.rmtree(self.tmpdir, ignore_errors=True)

    def _login(self, email: str):
        self.iso_auth._bypass_cooldown = True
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
            strict_missing=True,
        )
        return self.iso_auth.get_user_by_session_token(res["session_token"]), res["session_token"]

    # -------------------------------------------------------------------------
    # 1. AI Consent Isolation & Guest Session Binding
    # -------------------------------------------------------------------------
    def test_01_ai_consent_cross_subject_and_session_binding(self):
        user_a, tok_a = self._login("c_alice@example.com")
        user_b, tok_b = self._login("c_bob@example.com")
        sample_itin = {"title": "Vaishno Devi", "destination": "Katra", "days": [{"day_number": 1, "title": "D1", "activities": []}]}
        itin_a = self.iso_collab.upsert_itinerary(user_a["user_id"], "Trip A", sample_itin)

        with patch.dict(os.environ, {
            "APP_ENV": "production",
            "PERSISTENCE_BACKEND": "sqlite",
            "AUTH_HMAC_SECRET": "x" * 48,
            "GROQ_API_KEY": "gsk_test_103_key",
        }):
            # Creating guest AI consent without valid existing guest session + X-Guest-Session-Token MUST fail 403
            with self.assertRaises(HTTPException) as c_no_gsess:
                auth_routes.record_consent_endpoint(
                    auth_routes.RecordConsentRequest(
                        ai_disclosure_accepted=True,
                        ai_disclosure_version=AI_DISCLOSURE_VERSION,
                        subject_key="guest",
                        scope="external_ai_groq",
                    ),
                    _make_req("POST", "/api/auth/consent"),
                )
            self.assertEqual(c_no_gsess.exception.status_code, 403)

            # Create Guest A and Guest B server sessions
            ga = auth_routes.create_guest_session_endpoint(_make_req("POST", "/api/auth/guest-session"))
            gb = auth_routes.create_guest_session_endpoint(_make_req("POST", "/api/auth/guest-session"))
            ga2 = auth_routes.create_guest_session_endpoint(_make_req("POST", "/api/auth/guest-session"))

            ga_sid, ga_tok = ga["session_id"], ga["guest_session_token"]
            gb_sid, gb_tok = gb["session_id"], gb["guest_session_token"]
            ga2_sid, ga2_tok = ga2["session_id"], ga2["guest_session_token"]

            # Guest A grants AI consent for ga_sid
            ga_cns = auth_routes.record_consent_endpoint(
                auth_routes.RecordConsentRequest(
                    ai_disclosure_accepted=True,
                    ai_disclosure_version=AI_DISCLOSURE_VERSION,
                    session_id=ga_sid,
                    scope="external_ai_groq",
                ),
                _make_req("POST", "/api/auth/consent", headers={"X-Guest-Session-Token": ga_tok}),
            )
            ga_ai_tok = ga_cns["consent"]["ai_consent_token"]

            # Attack 1: Authenticated non-consented User B presents Guest A's AI consent token -> BLOCKED 403
            with self.assertRaises(HTTPException) as c_b_uses_guest:
                main_mod.chat(
                    main_mod.ChatRequest(message="Plan darshan"),
                    http_request=_make_req(
                        "POST",
                        "/api/chat",
                        headers={"Authorization": f"Bearer {tok_b}", "X-AI-Consent-Token": ga_ai_tok},
                    ),
                )
            self.assertEqual(c_b_uses_guest.exception.status_code, 403)

            # Attack 2: Guest B presents Guest A's AI consent token on Guest B session -> BLOCKED 403
            with self.assertRaises(HTTPException) as c_gb_uses_ga:
                main_mod.chat(
                    main_mod.ChatRequest(message="Plan darshan", session_id=gb_sid),
                    http_request=_make_req(
                        "POST",
                        "/api/chat",
                        headers={"X-Guest-Session-Token": gb_tok, "X-AI-Consent-Token": ga_ai_tok},
                    ),
                )
            self.assertEqual(c_gb_uses_ga.exception.status_code, 403)

            # Attack 3: Same client opens another guest session ga2_sid and reuses ga_sid AI token -> BLOCKED 403
            with self.assertRaises(HTTPException) as c_other_sess:
                main_mod.chat(
                    main_mod.ChatRequest(message="Plan darshan", session_id=ga2_sid),
                    http_request=_make_req(
                        "POST",
                        "/api/chat",
                        headers={"X-Guest-Session-Token": ga2_tok, "X-AI-Consent-Token": ga_ai_tok},
                    ),
                )
            self.assertEqual(c_other_sess.exception.status_code, 403)

            # Attack 4: Guest A token sent WITHOUT valid matching X-Guest-Session-Token -> BLOCKED 403
            with self.assertRaises(HTTPException) as c_no_gtok:
                main_mod.chat(
                    main_mod.ChatRequest(message="Plan darshan", session_id=ga_sid),
                    http_request=_make_req("POST", "/api/chat", headers={"X-AI-Consent-Token": ga_ai_tok}),
                )
            self.assertEqual(c_no_gtok.exception.status_code, 403)

            # Attack 5: Expired AI consent token rejected -> BLOCKED 403
            expired_tok = issue_ai_consent_token(
                ga_cns["consent"]["consent_id"],
                f"guest_session:{ga_sid}",
                AI_DISCLOSURE_VERSION,
                session_id=ga_sid,
                expires_at=(datetime.now(timezone.utc) - timedelta(minutes=5)).isoformat(),
            )
            with self.assertRaises(HTTPException) as c_exp:
                main_mod.chat(
                    main_mod.ChatRequest(message="Plan darshan", session_id=ga_sid),
                    http_request=_make_req(
                        "POST",
                        "/api/chat",
                        headers={"X-Guest-Session-Token": ga_tok, "X-AI-Consent-Token": expired_tok},
                    ),
                )
            self.assertEqual(c_exp.exception.status_code, 403)

            # Attack 6: Outdated disclosure version rejected -> BLOCKED 403
            old_ver_tok = issue_ai_consent_token(
                ga_cns["consent"]["consent_id"],
                f"guest_session:{ga_sid}",
                "1999-01-01-old",
                session_id=ga_sid,
            )
            with self.assertRaises(HTTPException) as c_old_ver:
                main_mod.chat(
                    main_mod.ChatRequest(message="Plan darshan", session_id=ga_sid),
                    http_request=_make_req(
                        "POST",
                        "/api/chat",
                        headers={"X-Guest-Session-Token": ga_tok, "X-AI-Consent-Token": old_ver_tok},
                    ),
                )
            self.assertEqual(c_old_ver.exception.status_code, 403)

            # Attack 7: Adopting Guest A session into User B does NOT silently convert guest consent into User B consent
            session_store.add_message(ga_sid, "user", "Darshan slots?", db_path=self.sess_db)
            self.iso_auth.transfer_guest_conversation_to_user(
                user_b["user_id"], ga_sid, guest_token=ga_tok, sessions_db_path=self.sess_db
            )
            with self.assertRaises(HTTPException) as c_adopted_no_cons:
                main_mod.chat(
                    main_mod.ChatRequest(message="Continue chat", session_id=ga_sid),
                    http_request=_make_req(
                        "POST",
                        "/api/chat",
                        headers={"Authorization": f"Bearer {tok_b}", "X-AI-Consent-Token": ga_ai_tok},
                    ),
                )
            self.assertEqual(c_adopted_no_cons.exception.status_code, 403)

            # Attack 8: After adoption/revocation, ga_ai_tok can no longer pass guest verification either
            with self.assertRaises(HTTPException) as c_after_adopt:
                itin_routes.preview_guest_itinerary_edit(
                    itin_routes.GuestItineraryEditRequest(
                        operation="regenerate_day", day_number=1, use_ai=True, session_id=ga_sid, itinerary=sample_itin
                    ),
                    _make_req(
                        "POST",
                        "/api/itineraries/guest/edit/preview",
                        headers={"X-Guest-Session-Token": ga_tok, "X-AI-Consent-Token": ga_ai_tok},
                    ),
                )
            self.assertEqual(c_after_adopt.exception.status_code, 403)

            # Attack 9: Authenticated User A token cannot authorize User B
            ua_cns = auth_routes.record_consent_endpoint(
                auth_routes.RecordConsentRequest(
                    ai_disclosure_accepted=True,
                    ai_disclosure_version=AI_DISCLOSURE_VERSION,
                    subject_key="spoofed-by-client",
                    scope="external_ai_groq",
                ),
                _make_req("POST", "/api/auth/consent", headers={"Authorization": f"Bearer {tok_a}"}),
            )
            self.assertEqual(ua_cns["consent"]["subject_key"], user_a["user_id"])
            with self.assertRaises(HTTPException) as c_b_uses_a:
                main_mod.chat(
                    main_mod.ChatRequest(message="Hello"),
                    http_request=_make_req(
                        "POST",
                        "/api/chat",
                        headers={"Authorization": f"Bearer {tok_b}", "X-AI-Consent-Token": ua_cns["consent"]["ai_consent_token"]},
                    ),
                )
            self.assertEqual(c_b_uses_a.exception.status_code, 403)

            # Attack 10: Omitting/spoofing headers fails closed across all Groq entry points
            for label, fn in [
                ("chat", lambda: main_mod.chat(main_mod.ChatRequest(message="hi"), http_request=_make_req("POST", "/api/chat", headers={"Origin": "", "X-Client-Platform": ""}))),
                ("chat_stream", lambda: main_mod.chat_stream(main_mod.ChatRequest(message="hi"), http_request=_make_req("POST", "/api/chat/stream"))),
                ("yatra_legacy", lambda: yatra_routes.yatra(yatra_routes.YatraRequest(message="hi"), http_request=_make_req("POST", "/api/yatra/"))),
                ("guest_gen_ai", lambda: itin_routes.generate_guest_itinerary(itin_routes.GuestItineraryGenerateRequest(use_ai=True), _make_req("POST", "/api/itineraries/guest/generate"))),
                ("auth_gen_ai", lambda: itin_routes.generate_authenticated_itinerary(itin_routes.AuthenticatedItineraryGenerateRequest(use_ai=True), _make_req("POST", "/api/itineraries/generate", headers={"Authorization": f"Bearer {tok_b}"}))),
                ("edit_apply_ai", lambda: itin_routes.apply_itinerary_change(itin_a["itinerary_id"], itin_routes.ItineraryEditRequest(operation="regenerate_day", day_number=1, use_ai=True), _make_req("POST", f"/api/itineraries/{itin_a['itinerary_id']}/edit/apply", headers={"Authorization": f"Bearer {tok_b}"}))),
            ]:
                with self.subTest(endpoint=label):
                    with self.assertRaises(HTTPException) as ctx:
                        fn()
                    self.assertIn(ctx.exception.status_code, (403,))

            # Deterministic non-AI guest itinerary & edit work WITHOUT consent
            det_gen = itin_routes.generate_guest_itinerary(
                itin_routes.GuestItineraryGenerateRequest(use_ai=False),
                _make_req("POST", "/api/itineraries/guest/generate"),
            )
            self.assertEqual(det_gen["status"], "success")

    # -------------------------------------------------------------------------
    # 2. Partial Account Deletion Revocation & Retry-Token Hardening
    # -------------------------------------------------------------------------
    def test_02_deletion_revocation_mongo_and_sqlite_and_retry_hardening(self):
        # A. MongoDB Stage 1 failure MUST still block old bearer tokens immediately
        colls = {name: InMemoryCollection() for name in (
            "auth_users", "auth_sessions", "auth_otp_challenges", "auth_saved_itineraries",
            "itinerary_members", "itinerary_invites", "auth_saved_conversations",
            "auth_user_bookings", "chat_sessions", "chat_messages", "user_workflows",
            "policy_consents", "account_deletions",
        )}
        m_uid = "usr_m_stage1_103"
        m_tok = "bearer-secret-stage1-103"
        colls["auth_users"].insert_one({"_id": m_uid, "user_id": m_uid, "email": "ms1@example.com"})
        colls["auth_sessions"].insert_one({
            "_id": "ms1",
            "user_id": m_uid,
            "token_hash": hash_session_token(m_tok),
            "expires_at": (datetime.now(timezone.utc) + timedelta(days=5)).isoformat(),
        })
        colls["auth_user_bookings"].insert_one({"_id": "bk_m1", "booking_id": "bk_m1", "user_id": m_uid})

        m_auth = AuthService(db_path=self.auth_db)
        m_auth._is_mongo = lambda: True

        orig_del = colls["auth_sessions"].delete_many
        def boom_sessions(q):
            raise RuntimeError("transient mongo session failure")
        colls["auth_sessions"].delete_many = boom_sessions

        with patch.object(mongo_store, "_get_coll", side_effect=lambda name: colls[name]):
            with patch.object(mongo_store, "is_mongodb_mode", return_value=True):
                fail_out = m_auth.delete_user_account(m_uid, confirmation=True, confirmation_phrase="DELETE MY ACCOUNT")
                self.assertFalse(fail_out["deleted"])
                self.assertTrue(fail_out["partial"])
                # Even though auth_sessions survived transiently, pending tombstone MUST block bearer auth!
                self.assertIsNone(m_auth.get_user_by_session_token(m_tok))
                # Bookings should NOT have been destructed downstream of earlier stage failure
                self.assertEqual(colls["auth_user_bookings"].count_documents({"user_id": m_uid}), 1)

                # Retry after restoring sessions delete works cleanly
                colls["auth_sessions"].delete_many = orig_del
                ok_uid = m_auth.resolve_user_id_from_deletion_retry_token(fail_out["retry_token"])
                self.assertEqual(ok_uid, m_uid)
                ok_out = m_auth.delete_user_account(ok_uid, confirmation=True, confirmation_phrase="DELETE MY ACCOUNT")
                self.assertTrue(ok_out["deleted"])
                self.assertIsNone(m_auth.resolve_user_id_from_deletion_retry_token(fail_out["retry_token"]))

        # B. SQLite: Stage 2 lock preserves Stage 3 until Stage 2 passes; query retry rejected; expiry & rotation enforced
        u_del, tok_del = self._login("del.103@example.com")
        u_keep, tok_keep = self._login("keep.103@example.com")
        self.iso_auth.save_booking(
            u_del["user_id"],
            {"booking_id": "VD-103-KEEP-UNTIL-RETRY", "pax_count": 1, "pilgrims": [{"full_name": "Dev", "age": 30}]},
        )
        session_store.create_session("sess-del-103", user_id=u_del["user_id"], db_path=self.sess_db)
        session_store.add_message("sess-del-103", "user", "Secret", db_path=self.sess_db)

        with patch.object(session_store, "delete_user_sessions", side_effect=sqlite3.OperationalError("database is locked")):
            r_lock = auth_routes.delete_account_endpoint(
                _make_req("DELETE", "/api/auth/account", headers={"Authorization": f"Bearer {tok_del}", "X-Requested-With": "XMLHttpRequest"}),
                Response(),
                auth_routes.DeleteAccountRequest(confirm_deletion=True, confirmation_phrase="DELETE MY ACCOUNT"),
            )
        self.assertEqual(r_lock.status_code, 503)
        b_lock = json.loads(r_lock.body.decode("utf-8"))
        rtok1 = b_lock["retry_token"]
        # Prerequisite sessions_db failed -> Stage 3 did NOT prematurely delete user_bookings
        self.assertIsNotNone(self.iso_auth.get_user_booking(u_del["user_id"], "VD-103-KEEP-UNTIL-RETRY"))
        # Old bearer rejected even if DB row check fails in production
        self.assertIsNone(self.iso_auth.get_user_by_session_token(tok_del))

        # URL query param ?retry_token=... MUST be rejected 400
        with self.assertRaises(HTTPException) as c_qparam:
            auth_routes.delete_account_endpoint(
                _make_req(
                    "DELETE",
                    "/api/auth/account",
                    headers={"X-Requested-With": "XMLHttpRequest"},
                    query_string=f"retry_token={rtok1}",
                ),
                Response(),
                auth_routes.DeleteAccountRequest(confirm_deletion=True, confirmation_phrase="DELETE MY ACCOUNT"),
            )
        self.assertEqual(c_qparam.exception.status_code, 400)

        # Second failed deletion attempt rotates retry token, invalidating rtok1
        with patch.object(session_store, "delete_user_sessions", side_effect=sqlite3.OperationalError("still locked")):
            r_lock2 = auth_routes.delete_account_endpoint(
                _make_req("DELETE", "/api/auth/account", headers={"X-Deletion-Retry-Token": rtok1, "X-Requested-With": "XMLHttpRequest"}),
                Response(),
                auth_routes.DeleteAccountRequest(confirm_deletion=True, confirmation_phrase="DELETE MY ACCOUNT"),
            )
        rtok2 = json.loads(r_lock2.body.decode("utf-8"))["retry_token"]
        self.assertNotEqual(rtok1, rtok2)
        self.assertIsNone(self.iso_auth.resolve_user_id_from_deletion_retry_token(rtok1))

        # Expired rtok2 rejected
        with sqlite3.connect(self.auth_db) as conn:
            conn.execute(
                "UPDATE account_deletions SET retry_token_expires_at = ? WHERE user_id = ?",
                ((datetime.now(timezone.utc) - timedelta(seconds=10)).isoformat(), u_del["user_id"]),
            )
            conn.commit()
        self.assertIsNone(self.iso_auth.resolve_user_id_from_deletion_retry_token(rtok2))

        # Refresh expiry and complete via JSON body retry_token
        with sqlite3.connect(self.auth_db) as conn:
            conn.execute(
                "UPDATE account_deletions SET retry_token_expires_at = ? WHERE user_id = ?",
                ((datetime.now(timezone.utc) + timedelta(minutes=10)).isoformat(), u_del["user_id"]),
            )
            conn.commit()
        r_done = auth_routes.delete_account_endpoint(
            _make_req("DELETE", "/api/auth/account", headers={"X-Requested-With": "XMLHttpRequest"}),
            Response(),
            auth_routes.DeleteAccountRequest(confirm_deletion=True, confirmation_phrase="DELETE MY ACCOUNT", retry_token=rtok2),
        )
        self.assertTrue(r_done["deleted"])
        self.assertIsNone(self.iso_auth.get_user_booking(u_del["user_id"], "VD-103-KEEP-UNTIL-RETRY"))
        # Unrelated keep user untouched
        self.assertIsNotNone(self.iso_auth.get_user_by_session_token(tok_keep))

    # -------------------------------------------------------------------------
    # 3. Race-Safe & Failure-Safe Guest-to-Account Transfers
    # -------------------------------------------------------------------------
    def test_03_atomic_failure_safe_and_concurrent_transfers(self):
        alice, _ = self._login("tx.alice@example.com")
        bob, _ = self._login("tx.bob@example.com")

        # Failure injected during update_session_user after save_conversation/trip/booking -> compensation leaves NO partial copy & NO reusable guest token
        for kind in ("conv", "trip", "booking"):
            g_sid = f"g-fail-{kind}"
            g_rec = session_store.create_session(g_sid, db_path=self.sess_db)
            g_tok = g_rec["guest_session_token"]
            session_store.add_message(g_sid, "user", "Darshan help", db_path=self.sess_db)
            session_store.update_session(
                g_sid,
                updates={
                    "requirements": {"origin": "Delhi", "destination": "Katra", "pax": 2},
                    "itinerary": [{"day": 1, "activities": ["Darshan"]}],
                    "rpa_execution": {"booking_id": "VD-FAIL-BK", "status": "CONFIRMED"},
                    "booking_history": [{"booking_id": "VD-FAIL-BK"}],
                },
                db_path=self.sess_db,
            )

            with patch.object(session_store, "update_session_user", side_effect=RuntimeError("db fail during bind")):
                with self.assertRaises(RuntimeError):
                    if kind == "conv":
                        self.iso_auth.transfer_guest_conversation_to_user(alice["user_id"], g_sid, guest_token=g_tok, sessions_db_path=self.sess_db)
                    elif kind == "trip":
                        self.iso_auth.transfer_guest_trip_to_user(alice["user_id"], g_sid, guest_token=g_tok, sessions_db_path=self.sess_db)
                    else:
                        self.iso_auth.transfer_guest_booking_to_user(alice["user_id"], "VD-FAIL-BK", session_id=g_sid, guest_token=g_tok, sessions_db_path=self.sess_db)

            # Compensated cleanly: no saved copy in auth_store, and guest_token can NO LONGER replay
            self.assertFalse(session_store.verify_guest_session_token(g_sid, g_tok, db_path=self.sess_db))
            if kind == "conv":
                self.assertIsNone(self.iso_auth.get_saved_conversation(alice["user_id"], g_sid))
            elif kind == "trip":
                self.assertIsNone(self.iso_auth._find_user_itinerary_id_by_source_key(alice["user_id"], f"guest_transfer:{g_sid}"))
            else:
                self.assertIsNone(self.iso_auth.get_user_booking(alice["user_id"], "VD-FAIL-BK"))

            # Bob cannot adopt Alice's interrupted transfer either
            with self.assertRaises(PermissionError):
                self.iso_auth.transfer_guest_conversation_to_user(bob["user_id"], g_sid, guest_token=g_tok, sessions_db_path=self.sess_db)

            # Legitimate owner Alice CAN retry cleanly and idempotently!
            if kind == "conv":
                ok1 = self.iso_auth.transfer_guest_conversation_to_user(alice["user_id"], g_sid, guest_token=g_tok, sessions_db_path=self.sess_db)
                ok2 = self.iso_auth.transfer_guest_conversation_to_user(alice["user_id"], g_sid, guest_token=g_tok, sessions_db_path=self.sess_db)
                self.assertEqual(ok1["conversation_id"], ok2["conversation_id"])
            elif kind == "trip":
                t1 = self.iso_auth.transfer_guest_trip_to_user(alice["user_id"], g_sid, guest_token=g_tok, sessions_db_path=self.sess_db)
                t2 = self.iso_auth.transfer_guest_trip_to_user(alice["user_id"], g_sid, guest_token=g_tok, sessions_db_path=self.sess_db)
                self.assertEqual(t1["itinerary_id"], t2["itinerary_id"])
            else:
                b1 = self.iso_auth.transfer_guest_booking_to_user(alice["user_id"], "VD-FAIL-BK", session_id=g_sid, guest_token=g_tok, sessions_db_path=self.sess_db)
                b2 = self.iso_auth.transfer_guest_booking_to_user(alice["user_id"], "VD-FAIL-BK", session_id=g_sid, guest_token=g_tok, sessions_db_path=self.sess_db)
                self.assertEqual(b1["booking_id"], b2["booking_id"])

        # Concurrent 2-thread Alice vs Bob adoption race -> at most one succeeds, loser gets PermissionError cleanly (never IntegrityError!)
        for rkind in ("conv", "trip"):
            r_sid = f"g-race-{rkind}"
            r_rec = session_store.create_session(r_sid, db_path=self.sess_db)
            r_tok = r_rec["guest_session_token"]
            session_store.add_message(r_sid, "user", "Race test", db_path=self.sess_db)
            session_store.update_session(r_sid, updates={"requirements": {"destination": "Katra", "pax": 1}}, db_path=self.sess_db)

            outcomes = {}
            barrier = threading.Barrier(2)

            def _race(name, uid):
                barrier.wait(timeout=3)
                try:
                    if rkind == "conv":
                        self.iso_auth.transfer_guest_conversation_to_user(uid, r_sid, guest_token=r_tok, sessions_db_path=self.sess_db)
                    else:
                        self.iso_auth.transfer_guest_trip_to_user(uid, r_sid, guest_token=r_tok, sessions_db_path=self.sess_db)
                    outcomes[name] = "WIN"
                except PermissionError:
                    outcomes[name] = "DENIED_403"

            t1 = threading.Thread(target=_race, args=("alice", alice["user_id"]))
            t2 = threading.Thread(target=_race, args=("bob", bob["user_id"]))
            t1.start(); t2.start(); t1.join(); t2.join()
            self.assertEqual(sorted(outcomes.values()), ["DENIED_403", "WIN"])

    # -------------------------------------------------------------------------
    # 4. Passport/Phone PII Redaction, CSRF Parity & Cache-Control: no-store
    # -------------------------------------------------------------------------
    def test_04_pii_passport_phone_csrf_and_cache_control(self):
        # Required passport redactions (prompt + log)
        for sample in [
            "Passport No: Z1234567",
            "Passport number is: Z1234567",
            "Passport number: Z1234567",
            "Passport # Z1234567",
            "PP No. Z1234567",
        ]:
            out_p = sanitize_prompt_for_external_ai(sample)
            out_l = sanitize_log_message(sample)
            self.assertNotIn("Z1234567", out_p, f"Prompt failed to redact {sample}")
            self.assertNotIn("Z1234567", out_l, f"Log failed to redact {sample}")

        # Required preserved prose & travel identifiers
        for benign in [
            "Keep your passport safely with you",
            "Bring passport before boarding train",
            "Passport control is near the exit",
            "2026-12-25 trip",
            "flight 6E2134",
            "train 22439",
            "Shri Mata Vaishno Devi",
        ]:
            self.assertEqual(sanitize_prompt_for_external_ai(benign), benign)
            self.assertEqual(sanitize_log_message(benign), benign)

        # International / UK mobile / Space-SSN redactions
        self.assertIn("[REDACTED_PHONE]", sanitize_prompt_for_external_ai("Dial 0044 20 7946 0958 now"))
        self.assertIn("[REDACTED_PHONE]", sanitize_prompt_for_external_ai("Call 07911 123456 for pickup"))
        self.assertIn("[REDACTED_SSN]", sanitize_prompt_for_external_ai("Ref 123 45 6789"))

        # CSRF checks on cookie-authenticated chat/yatra/guest-itinerary routes
        user_a, tok_a = self._login("csrf.alice@example.com")
        cookie_only_bad = _make_req("POST", "/api/chat", cookies={auth_routes.AUTH_COOKIE_NAME: tok_a})
        with self.assertRaises(HTTPException) as c_chat_csrf:
            main_mod.chat(main_mod.ChatRequest(message="hi"), http_request=cookie_only_bad)
        self.assertEqual(c_chat_csrf.exception.status_code, 403)

        with self.assertRaises(HTTPException) as c_stream_csrf:
            main_mod.chat_stream(main_mod.ChatRequest(message="hi"), http_request=cookie_only_bad)
        self.assertEqual(c_stream_csrf.exception.status_code, 403)

        with self.assertRaises(HTTPException) as c_yatra_csrf:
            yatra_routes.yatra(yatra_routes.YatraRequest(message="hi"), http_request=cookie_only_bad)
        self.assertEqual(c_yatra_csrf.exception.status_code, 403)

        with self.assertRaises(HTTPException) as c_gin_csrf:
            itin_routes.generate_guest_itinerary(itin_routes.GuestItineraryGenerateRequest(), _make_req("POST", "/api/itineraries/guest/generate", cookies={auth_routes.AUTH_COOKIE_NAME: tok_a}, headers={"Origin": "https://evil.example"}))
        self.assertEqual(c_gin_csrf.exception.status_code, 403)

        # Cookie-plus-forged-Bearer ambiguity: invalid Bearer MUST NOT fall back to valid cookie
        with self.assertRaises(HTTPException) as c_ambig:
            auth_routes.get_user_profile_endpoint(
                _make_req("GET", "/api/auth/profile", headers={"Authorization": "Bearer forged.invalid"}, cookies={auth_routes.AUTH_COOKIE_NAME: tok_a})
            )
        self.assertEqual(c_ambig.exception.status_code, 401)

        # ASGI Cache-Control: no-store verification on private endpoints vs public catalog/health
        st_me, hdr_me, _ = _call_asgi("GET", "/api/auth/me", headers={"Authorization": f"Bearer {tok_a}"})
        self.assertEqual(st_me, 200)
        self.assertEqual(hdr_me.get("cache-control"), "no-store")

        st_prof, hdr_prof, _ = _call_asgi("GET", "/api/auth/profile", headers={"Authorization": f"Bearer {tok_a}"})
        self.assertEqual(st_prof, 200)
        self.assertEqual(hdr_prof.get("cache-control"), "no-store")

        st_bk, hdr_bk, _ = _call_asgi("GET", "/api/auth/saved-bookings", headers={"Authorization": f"Bearer {tok_a}"})
        self.assertEqual(st_bk, 200)
        self.assertEqual(hdr_bk.get("cache-control"), "no-store")

        st_it, hdr_it, _ = _call_asgi("GET", "/api/itineraries", headers={"Authorization": f"Bearer {tok_a}"})
        self.assertEqual(st_it, 200)
        self.assertEqual(hdr_it.get("cache-control"), "no-store")

        session_store.create_session("hist-ns-1", user_id=user_a["user_id"], db_path=self.sess_db)
        st_hist, hdr_hist, _ = _call_asgi("GET", "/api/chat/history/hist-ns-1", headers={"Authorization": f"Bearer {tok_a}"})
        self.assertEqual(st_hist, 200)
        self.assertEqual(hdr_hist.get("cache-control"), "no-store")

        st_pub, hdr_pub, _ = _call_asgi("GET", "/api/health")
        self.assertEqual(st_pub, 200)
        self.assertNotIn("no-store", (hdr_pub.get("cache-control") or ""))

    def test_05_transfer_rollback_preserves_source_session_and_ordinary_delete_parity(self):
        alice, _ = self._login("rollback.alice@example.com")

        # Seed unrelated saved conversation, itinerary, and booking that must remain untouched
        keep_sess = session_store.create_session("conv-unrelated-keep", user_id=alice["user_id"], db_path=self.sess_db)
        session_store.add_message("conv-unrelated-keep", "user", "Unrelated question", db_path=self.sess_db)
        self.iso_auth.save_conversation(
            user_id=alice["user_id"],
            conversation_id="conv-unrelated-keep",
            title="Unrelated Saved Chat",
            messages=[{"role": "user", "content": "Unrelated question"}],
        )
        self.iso_auth.save_itinerary(
            user_id=alice["user_id"],
            title="Unrelated Trip",
            itinerary_data={"destination": "Katra", "duration_days": 2, "days": []},
        )
        self.iso_auth.save_booking(
            user_id=alice["user_id"],
            booking_data={
                "booking_id": "BK-KEEP-103",
                "user_name": "Alice",
                "pax_count": 1,
                "slot_date": "2026-12-28",
                "slot_time": "08:00 AM",
                "category": "General",
                "status": "CONFIRMED",
                "total_price": 500.0,
                "pilgrims": [{"name": "Alice", "age": 29}],
                "has_minors": False,
                "minor_guardian_acknowledged": False,
            },
        )
        self.assertIsNotNone(keep_sess)

        # Exercise BOTH rollback compensation handlers:
        #   (a) Generic Exception handler (update_session_user -> RuntimeError)
        #   (b) sqlite3.IntegrityError handler (update_session_user -> sqlite3.IntegrityError)
        for idx, exc_obj in enumerate(
            [RuntimeError("db fail"), sqlite3.IntegrityError("constraint fail")], start=1
        ):
            g_sid = f"g-rollback-case-{idx}"
            g_rec = session_store.create_session(g_sid, db_path=self.sess_db)
            g_tok = g_rec["guest_session_token"]
            session_store.add_message(g_sid, "user", f"Preserve message {idx}", db_path=self.sess_db)
            session_store.add_message(g_sid, "assistant", f"Preserve reply {idx}", db_path=self.sess_db)

            with patch.object(session_store, "update_session_user", side_effect=exc_obj):
                with self.assertRaises((RuntimeError, PermissionError)):
                    self.iso_auth.transfer_guest_conversation_to_user(
                        alice["user_id"],
                        g_sid,
                        guest_token=g_tok,
                        sessions_db_path=self.sess_db,
                    )

            # Temporary saved_conversations entry rolled back, while original source session & messages stay intact!
            self.assertIsNone(self.iso_auth.get_saved_conversation(alice["user_id"], g_sid))
            preserved_sess = session_store.get_session(g_sid, db_path=self.sess_db)
            self.assertIsNotNone(preserved_sess)
            self.assertEqual(preserved_sess.get("user_id"), alice["user_id"])
            preserved_msgs = session_store.get_messages(g_sid, db_path=self.sess_db)
            self.assertEqual(len(preserved_msgs), 2)
            self.assertEqual(preserved_msgs[0]["content"], f"Preserve message {idx}")

            # Retry after clearing failure succeeds cleanly with zero duplicate rows
            retried = self.iso_auth.transfer_guest_conversation_to_user(
                alice["user_id"],
                g_sid,
                guest_token=g_tok,
                sessions_db_path=self.sess_db,
            )
            self.assertIsNotNone(retried)
            self.assertEqual(retried["conversation_id"], g_sid)
            with sqlite3.connect(self.auth_db) as conn:
                cnt = conn.execute(
                    "SELECT COUNT(*) FROM saved_conversations WHERE conversation_id = ? AND user_id = ?",
                    (g_sid, alice["user_id"]),
                ).fetchone()[0]
                self.assertEqual(cnt, 1)

        # Ordinary deletion (default delete_session_history=True) deletes saved conversation + session/messages
        self.assertTrue(self.iso_auth.delete_saved_conversation(alice["user_id"], "g-rollback-case-1"))
        self.assertIsNone(self.iso_auth.get_saved_conversation(alice["user_id"], "g-rollback-case-1"))
        self.assertIsNone(session_store.get_session("g-rollback-case-1", db_path=self.sess_db))
        self.assertEqual(session_store.get_messages("g-rollback-case-1", db_path=self.sess_db), [])

        # Sibling/unrelated conversation, session, messages, itinerary, and booking remain intact
        self.assertIsNotNone(self.iso_auth.get_saved_conversation(alice["user_id"], "conv-unrelated-keep"))
        self.assertIsNotNone(session_store.get_session("conv-unrelated-keep", db_path=self.sess_db))
        self.assertEqual(len(session_store.get_messages("conv-unrelated-keep", db_path=self.sess_db)), 1)
        self.assertEqual(len(self.iso_auth.get_saved_itineraries(alice["user_id"])), 1)
        self.assertEqual(len(self.iso_auth.get_user_bookings(alice["user_id"])), 1)

        # MongoDB parity check (mocked): delete_session_history=False skips session_store.delete_session
        mongo_svc = AuthService(db_path=self.auth_db)
        mongo_svc.is_mongodb = lambda: True
        with patch.object(mongo_store, "delete_saved_conversation", return_value=True) as mock_m_del, \
             patch.object(session_store, "get_session", return_value={"session_id": "m-sid", "user_id": "u1"}), \
             patch.object(session_store, "delete_session") as mock_s_del:
            self.assertTrue(mongo_svc.delete_saved_conversation("u1", "m-sid", delete_session_history=False))
            mock_m_del.assert_called_once_with("u1", "m-sid")
            mock_s_del.assert_not_called()

        with patch.object(mongo_store, "delete_saved_conversation", return_value=True) as mock_m_del2, \
             patch.object(session_store, "get_session", return_value={"session_id": "m-sid", "user_id": "u1"}), \
             patch.object(session_store, "delete_session", return_value=True) as mock_s_del2:
            self.assertTrue(mongo_svc.delete_saved_conversation("u1", "m-sid"))
            mock_m_del2.assert_called_once_with("u1", "m-sid")
            mock_s_del2.assert_called_once_with("m-sid")


if __name__ == "__main__":
    unittest.main()

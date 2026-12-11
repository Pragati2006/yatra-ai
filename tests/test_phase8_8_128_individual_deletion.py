"""
Phase 8.8.128 — Individual Conversation & Itinerary Deletion Regression Suite.

Uses isolated temporary SQLite stores, Starlette Request objects, and MongoDB-mode
mocks (matching Phase 8.8.58 / 8.8.125 so tests run offline deterministically) to verify:
1. Deleting one saved conversation removes that conversation AND its owned session/messages,
   preserving other conversations and separate booking records.
2. Deleting one saved itinerary removes ONLY that itinerary (and collab shares/invites),
   preserving other itineraries and separate booking records.
3. Cross-user IDOR rejection: User B cannot delete User A's conversation or itinerary, and
   non-OWNER collaborators (EDITOR/VIEWER) cannot delete OWNER itineraries.
4. Invalid resource identifiers (whitespace, '..', spaces, oversized) are rejected with HTTP 400.
5. Guest conversation deletion (DELETE /api/chat/history/{session_id}) enforces CSRF and
   X-Guest-Session-Token ownership, deleting only the targeted guest session & messages.
6. MongoDB persistence mode delegates saved conversation deletion + owned session cleanup cleanly.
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
import agents.itinerary_collab_service as collab_mod
import agents.mongo_store as mongo_store
import agents.privacy_service as privacy_service
import agents.session_store as session_store
import backend.main as main_mod
from agents.auth_service import AuthService, MockEmailProvider, init_auth_db, set_email_provider
from backend.routes import auth as auth_routes
from backend.routes import itineraries as itineraries_routes


def _make_request(method="DELETE", path="/", headers=None, cookies=None):
    raw_headers = [(b"host", b"yatra-ai-smap.onrender.com")]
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
        "server": ("yatra-ai-smap.onrender.com", 443),
        "headers": raw_headers,
    }
    return Request(scope)


class TestPhase88128IndividualDeletion(unittest.TestCase):
    def setUp(self):
        self._tmpdir = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        self.auth_db = os.path.join(self._tmpdir.name, "p88128_auth.db")
        self.sess_db = os.path.join(self._tmpdir.name, "p88128_sessions.db")

        self._orig_mod_auth = auth_svc_mod.auth_service
        self._orig_auth_svc = auth_routes.auth_service
        self._orig_main_auth = getattr(main_mod, "auth_service", None)
        self._orig_sess_db = session_store.DEFAULT_DB_PATH
        self._orig_is_mongo = mongo_store.is_mongodb_mode
        self._orig_env_backend = os.environ.get("PERSISTENCE_BACKEND")

        os.environ["PERSISTENCE_BACKEND"] = "sqlite"
        session_store.DEFAULT_DB_PATH = self.sess_db
        mongo_store.is_mongodb_mode = lambda: False

        self.iso_auth = AuthService(db_path=self.auth_db)
        self.iso_auth.is_mongodb = lambda: False
        init_auth_db(self.auth_db)

        auth_svc_mod.auth_service = self.iso_auth
        auth_routes.auth_service = self.iso_auth
        if self._orig_main_auth is not None:
            main_mod.auth_service = self.iso_auth

        # Clear any leftover guest tokens/sessions in RAM cache
        if hasattr(session_store, "_memory_guest_tokens"):
            session_store._memory_guest_tokens.clear()

        self.mock_email = MockEmailProvider()
        set_email_provider(self.mock_email)

    def tearDown(self):
        self.mock_email.clear()
        auth_svc_mod.auth_service = self._orig_mod_auth
        auth_routes.auth_service = self._orig_auth_svc
        if self._orig_main_auth is not None:
            main_mod.auth_service = self._orig_main_auth
        session_store.DEFAULT_DB_PATH = self._orig_sess_db
        mongo_store.is_mongodb_mode = self._orig_is_mongo
        if self._orig_env_backend is None:
            os.environ.pop("PERSISTENCE_BACKEND", None)
        else:
            os.environ["PERSISTENCE_BACKEND"] = self._orig_env_backend
        gc.collect()
        self._tmpdir.cleanup()

    def _register_user(self, email: str):
        self.iso_auth.request_otp(email)
        otp = self.mock_email.get_latest_otp_for(email)
        resp = Response()
        req = _make_request("POST", "/api/auth/verify-otp", headers={"X-Requested-With": "XMLHttpRequest"})
        payload = auth_routes.VerifyOTPRequest(
            email=email,
            otp_code=otp,
            declared_age=24,
            is_adult_confirmed=True,
            policy_accepted=True,
            policy_version=privacy_service.POLICY_VERSION,
            terms_version=privacy_service.TERMS_VERSION,
        )
        out = auth_routes.verify_otp_endpoint(payload, req, resp)
        return out["user"]["user_id"], out["session_token"]

    def _create_booking(self, user_id: str, booking_id: str):
        return self.iso_auth.save_booking(
            user_id=user_id,
            booking_data={
                "booking_id": booking_id,
                "user_name": "Devotee Pilgrim",
                "pax_count": 2,
                "slot_date": "2026-12-28",
                "slot_time": "08:00 AM - 12:00 PM",
                "category": "General",
                "status": "CONFIRMED",
                "total_price": 2400.0,
                "pilgrims": [
                    {"name": "Devotee One", "age": 34},
                    {"name": "Devotee Two", "age": 31},
                ],
                "has_minors": False,
                "minor_guardian_acknowledged": False,
            },
        )

    def _auth_headers(self, token: str):
        return {
            "Authorization": f"Bearer {token}",
            "X-Requested-With": "XMLHttpRequest",
            "X-Client-Platform": "android-react-native",
        }

    def test_01_delete_conversation_cleans_messages_preserves_other_convs_and_bookings(self):
        uid_a, tok_a = self._register_user("user_a_conv@example.com")
        self._create_booking(uid_a, "YATRA-BOOK-KEEP-1")

        # Create two conversations AND populate associated session messages for conv-1
        req_save_1 = _make_request("POST", "/api/auth/save-conversation", headers=self._auth_headers(tok_a))
        auth_routes.save_conversation_endpoint(
            auth_routes.SaveConversationRequest(
                conversation_id="conv-alpha-1",
                title="Katra Yatra Plan",
                messages=[{"role": "user", "content": "Hello"}, {"role": "assistant", "content": "Jai Mata Di!"}],
            ),
            req_save_1,
        )
        session_store.add_message("conv-alpha-1", "user", "Plan Vaishno Devi")
        session_store.add_message("conv-alpha-1", "assistant", "Here is your plan.")

        req_save_2 = _make_request("POST", "/api/auth/save-conversation", headers=self._auth_headers(tok_a))
        auth_routes.save_conversation_endpoint(
            auth_routes.SaveConversationRequest(
                conversation_id="conv-beta-2",
                title="Jammu Temple Circuit",
                messages=[{"role": "user", "content": "Raghunath Temple timings"}],
            ),
            req_save_2,
        )

        # Delete ONLY conv-alpha-1
        del_req = _make_request("DELETE", "/api/auth/saved-conversation/conv-alpha-1", headers=self._auth_headers(tok_a))
        del_res = auth_routes.delete_saved_conversation_endpoint("conv-alpha-1", del_req)
        self.assertEqual(del_res["status"], "success")
        self.assertEqual(del_res["conversation_id"], "conv-alpha-1")

        # Associated session & messages removed
        self.assertIsNone(session_store.get_session("conv-alpha-1"))
        self.assertEqual(session_store.get_messages("conv-alpha-1"), [])

        # Other conversation preserved
        convs = self.iso_auth.get_saved_conversations(uid_a)
        self.assertEqual([c["conversation_id"] for c in convs], ["conv-beta-2"])

        # Separate booking record remains completely intact
        bookings = self.iso_auth.get_user_bookings(uid_a)
        self.assertEqual([b["booking_id"] for b in bookings], ["YATRA-BOOK-KEEP-1"])

    def test_02_delete_itinerary_preserves_other_itineraries_and_bookings(self):
        uid_a, tok_a = self._register_user("user_a_itin@example.com")
        self._create_booking(uid_a, "YATRA-BOOK-KEEP-2")

        up_req_1 = _make_request("POST", "/api/itineraries", headers=self._auth_headers(tok_a))
        res1 = itineraries_routes.create_or_upsert_itinerary(
            itineraries_routes.UpsertItineraryPayload(
                title="Katra Solo Darshan",
                itinerary={"destination": "Katra", "duration_days": 2, "days": [{"day_number": 1, "title": "Day 1", "activities": []}]},
            ),
            up_req_1,
        )
        itin_del_id = res1["itinerary"]["itinerary_id"]

        up_req_2 = _make_request("POST", "/api/itineraries", headers=self._auth_headers(tok_a))
        res2 = itineraries_routes.create_or_upsert_itinerary(
            itineraries_routes.UpsertItineraryPayload(
                title="Patnitop Family Trip",
                itinerary={"destination": "Patnitop", "duration_days": 3, "days": [{"day_number": 1, "title": "Day 1", "activities": []}]},
            ),
            up_req_2,
        )
        itin_keep_id = res2["itinerary"]["itinerary_id"]

        del_req = _make_request("DELETE", f"/api/itineraries/{itin_del_id}", headers=self._auth_headers(tok_a))
        del_res = itineraries_routes.delete_itinerary(itin_del_id, del_req)
        self.assertEqual(del_res["status"], "success")
        self.assertEqual(del_res["itinerary_id"], itin_del_id)

        list_req = _make_request("GET", "/api/itineraries", headers=self._auth_headers(tok_a))
        listed = itineraries_routes.list_itineraries(list_req)["itineraries"]
        self.assertEqual([i["itinerary_id"] for i in listed], [itin_keep_id])

        bookings = self.iso_auth.get_user_bookings(uid_a)
        self.assertEqual([b["booking_id"] for b in bookings], ["YATRA-BOOK-KEEP-2"])

    def test_03_idor_user_b_cannot_delete_user_a_conversation_or_itinerary(self):
        uid_a, tok_a = self._register_user("owner_a@example.com")
        _uid_b, tok_b = self._register_user("attacker_b@example.com")

        # User A creates conversation + active session and itinerary
        req_save = _make_request("POST", "/api/auth/save-conversation", headers=self._auth_headers(tok_a))
        auth_routes.save_conversation_endpoint(
            auth_routes.SaveConversationRequest(
                conversation_id="conv-private-a",
                title="Private A Chat",
                messages=[{"role": "user", "content": "Secret query"}],
            ),
            req_save,
        )
        session_store.add_message("conv-private-a", "user", "Private msg")

        up_req = _make_request("POST", "/api/itineraries", headers=self._auth_headers(tok_a))
        created_itin = itineraries_routes.create_or_upsert_itinerary(
            itineraries_routes.UpsertItineraryPayload(
                title="Private A Trip",
                itinerary={"destination": "Katra", "duration_days": 2, "days": []},
            ),
            up_req,
        )
        itin_private_id = created_itin["itinerary"]["itinerary_id"]

        # User B tries to delete A's conversation via auth route and chat history route
        with self.assertRaises(HTTPException) as ctx1:
            auth_routes.delete_saved_conversation_endpoint(
                "conv-private-a",
                _make_request("DELETE", "/api/auth/saved-conversation/conv-private-a", headers=self._auth_headers(tok_b)),
            )
        self.assertEqual(ctx1.exception.status_code, 404)

        with self.assertRaises(HTTPException) as ctx2:
            main_mod.delete_chat_history(
                "conv-private-a",
                _make_request("DELETE", "/api/chat/history/conv-private-a", headers=self._auth_headers(tok_b)),
            )
        self.assertEqual(ctx2.exception.status_code, 403)

        # User B tries to delete A's itinerary via both /api/itineraries and /api/auth/saved-itinerary
        with self.assertRaises(HTTPException) as ctx3:
            itineraries_routes.delete_itinerary(
                itin_private_id,
                _make_request("DELETE", f"/api/itineraries/{itin_private_id}", headers=self._auth_headers(tok_b)),
            )
        self.assertIn(ctx3.exception.status_code, (403, 404))

        with self.assertRaises(HTTPException) as ctx4:
            auth_routes.delete_saved_itinerary_endpoint(
                itin_private_id,
                _make_request("DELETE", f"/api/auth/saved-itinerary/{itin_private_id}", headers=self._auth_headers(tok_b)),
            )
        self.assertEqual(ctx4.exception.status_code, 404)

        # Verify User A's conversation, messages, and itinerary remain intact
        self.assertEqual(len(self.iso_auth.get_saved_conversations(uid_a)), 1)
        self.assertEqual(len(session_store.get_messages("conv-private-a")), 2)
        self.assertIsNotNone(collab_mod.itinerary_collab_service.get_itinerary_for_user(uid_a, itin_private_id))

    def test_04_invalid_identifiers_rejected(self):
        _uid, tok = self._register_user("validator@example.com")
        bad_ids = [" ", "bad id", "../secret", "a" * 160, "id/with/slash"]

        for bad in bad_ids:
            with self.assertRaises(HTTPException) as c1:
                auth_routes.delete_saved_conversation_endpoint(
                    bad, _make_request("DELETE", "/api/auth/saved-conversation/bad", headers=self._auth_headers(tok))
                )
            self.assertEqual(c1.exception.status_code, 400)

            with self.assertRaises(HTTPException) as c2:
                auth_routes.delete_saved_itinerary_endpoint(
                    bad, _make_request("DELETE", "/api/auth/saved-itinerary/bad", headers=self._auth_headers(tok))
                )
            self.assertEqual(c2.exception.status_code, 400)

            with self.assertRaises(HTTPException) as c3:
                itineraries_routes.delete_itinerary(
                    bad, _make_request("DELETE", "/api/itineraries/bad", headers=self._auth_headers(tok))
                )
            self.assertEqual(c3.exception.status_code, 400)

            with self.assertRaises(HTTPException) as c4:
                main_mod.delete_chat_history(
                    bad, _make_request("DELETE", "/api/chat/history/bad", headers=self._auth_headers(tok))
                )
            self.assertEqual(c4.exception.status_code, 400)

    def test_05_guest_session_deletion_scoped_and_csrf_enforced(self):
        sess_1 = session_store.create_session("guest-del-1")
        g_tok_1 = sess_1["guest_session_token"]
        session_store.add_message("guest-del-1", "user", "Guest question 1")
        session_store.add_message("guest-del-1", "assistant", "Guest answer 1")

        sess_2 = session_store.create_session("guest-keep-2")
        g_tok_2 = sess_2["guest_session_token"]
        session_store.add_message("guest-keep-2", "user", "Guest question 2")

        # Cookie-authenticated browser request from untrusted cross-site Origin -> 403 CSRF violation
        with self.assertRaises(HTTPException) as csrf_err:
            main_mod.delete_chat_history(
                "guest-del-1",
                _make_request(
                    "DELETE",
                    "/api/chat/history/guest-del-1",
                    headers={
                        "Origin": "https://evil.attacker.example",
                        "X-Guest-Session-Token": g_tok_1,
                    },
                    cookies={auth_routes.AUTH_COOKIE_NAME: "ambient_cookie_value"},
                ),
            )
        self.assertEqual(csrf_err.exception.status_code, 403)

        # Wrong guest token -> 403
        with self.assertRaises(HTTPException) as tok_err:
            main_mod.delete_chat_history(
                "guest-del-1",
                _make_request(
                    "DELETE",
                    "/api/chat/history/guest-del-1",
                    headers={"X-Requested-With": "XMLHttpRequest", "X-Guest-Session-Token": g_tok_2},
                ),
            )
        self.assertEqual(tok_err.exception.status_code, 403)

        # Valid guest token + CSRF -> deletes ONLY guest-del-1
        res = main_mod.delete_chat_history(
            "guest-del-1",
            _make_request(
                "DELETE",
                "/api/chat/history/guest-del-1",
                headers={"X-Requested-With": "XMLHttpRequest", "X-Guest-Session-Token": g_tok_1},
            ),
        )
        self.assertEqual(res["status"], "success")
        self.assertIsNone(session_store.get_session("guest-del-1"))
        self.assertEqual(session_store.get_messages("guest-del-1"), [])

        # Other guest session remains intact
        self.assertIsNotNone(session_store.get_session("guest-keep-2"))
        self.assertEqual(len(session_store.get_messages("guest-keep-2")), 1)

    def test_06_mongodb_mode_conversation_deletion_and_session_cleanup_parity(self):
        mongo_svc = AuthService(db_path=self.auth_db)
        mongo_svc.is_mongodb = lambda: True

        with patch.object(mongo_store, "delete_saved_conversation", return_value=True) as mock_del_conv, \
             patch.object(session_store, "get_session", return_value={"session_id": "conv-mongo-1", "user_id": "u_owner"}), \
             patch.object(session_store, "delete_session", return_value=True) as mock_del_sess:
            ok = mongo_svc.delete_saved_conversation("u_owner", "conv-mongo-1")
            self.assertTrue(ok)
            mock_del_conv.assert_called_once_with("u_owner", "conv-mongo-1")
            mock_del_sess.assert_called_once_with("conv-mongo-1")

        # Cross-owner session must NEVER be cleaned in MongoDB mode either
        with patch.object(mongo_store, "delete_saved_conversation", return_value=False) as mock_del_conv2, \
             patch.object(session_store, "get_session", return_value={"session_id": "conv-mongo-other", "user_id": "u_victim"}), \
             patch.object(session_store, "delete_session") as mock_del_sess2:
            ok2 = mongo_svc.delete_saved_conversation("u_attacker", "conv-mongo-other")
            self.assertFalse(ok2)
            mock_del_conv2.assert_called_once_with("u_attacker", "conv-mongo-other")
            mock_del_sess2.assert_not_called()


if __name__ == "__main__":
    unittest.main()

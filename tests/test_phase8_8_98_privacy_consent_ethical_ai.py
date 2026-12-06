"""
Phase 8.8.98 — P1 Privacy, Consent, Retention & Ethical AI Remediation Suite
Covers:
  AUD-006: Privacy Policy, Terms, Configurable Grievance Desk, Consent Persistence,
           and Full Account Deletion (preserving shared collaborator itineraries)
  AUD-007: Under-18 Independent Account Restriction & Family Minor Pilgrim Validation
  AUD-012: Removal of Misleading Official/Verified Claims in Booking Copy & PDFs
  AUD-015: Groq External AI Disclosure, Prompt PII Minimization (keeping UI history intact),
           and Log Sanitization
  Retention: Safe Expiry & Purge across SQLite and MongoDB adapters
"""

import json
import os
import sqlite3
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import MagicMock, patch

from fastapi import HTTPException, Response
from starlette.requests import Request

REPO_ROOT = Path(__file__).resolve().parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

import agents.mongo_store as mongo_store
import agents.privacy_service as privacy_service
import agents.session_store as session_store
import backend.main as main_mod
from agents.auth_service import (
    AuthService,
    MockEmailProvider,
    set_email_provider,
)
from agents.itinerary_collab_service import ItineraryCollabService
from backend.routes import auth as auth_routes
from backend.routes import itineraries as itinerary_routes
from backend.routes import yatra as yatra_routes
from utils.masking import sanitize_log_message, sanitize_prompt_for_external_ai
from utils.pdf_generator import generate_pdf_pass_bytes


def _make_request(method="POST", path="/", headers=None, cookies=None, host="localhost"):
    raw_headers = [(b"host", host.encode("utf-8"))]
    for k, v in (headers or {}).items():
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


class InMemoryCursor:
    def __init__(self, docs):
        self._docs = docs

    def sort(self, field, direction=1):
        reverse = direction == -1
        self._docs = sorted(self._docs, key=lambda d: d.get(field) or "", reverse=reverse)
        return self

    def limit(self, n):
        self._docs = self._docs[:n]
        return self

    def __iter__(self):
        return iter(self._docs)


class InMemoryCollection:
    def __init__(self):
        self.docs = []

    @staticmethod
    def _matches(doc, query):
        if not query:
            return True
        for k, v in query.items():
            if k == "$or":
                if not any(InMemoryCollection._matches(doc, sub) for sub in v):
                    return False
            elif k == "$and":
                if not all(InMemoryCollection._matches(doc, sub) for sub in v):
                    return False
            elif isinstance(v, dict):
                val = doc.get(k)
                if "$exists" in v:
                    has_key = k in doc
                    if bool(v["$exists"]) != has_key:
                        return False
                if "$lte" in v:
                    if val is None or str(val) > str(v["$lte"]):
                        return False
                if "$ne" in v:
                    if val == v["$ne"]:
                        return False
            else:
                if doc.get(k) != v:
                    return False
        return True

    def create_index(self, *args, **kwargs):
        return "idx"

    def find_one(self, query):
        for d in self.docs:
            if self._matches(d, query):
                return dict(d)
        return None

    def find(self, query=None):
        matched = [dict(d) for d in self.docs if self._matches(d, query or {})]
        return InMemoryCursor(matched)

    def insert_one(self, doc):
        self.docs.append(dict(doc))
        return MagicMock(inserted_id=doc.get("_id"))

    def update_one(self, query, update, upsert=False):
        for idx, d in enumerate(self.docs):
            if self._matches(d, query):
                new_d = dict(d)
                for k, v in update.get("$set", {}).items():
                    new_d[k] = v
                for k, v in update.get("$inc", {}).items():
                    new_d[k] = (new_d.get(k) or 0) + v
                self.docs[idx] = new_d
                return MagicMock(matched_count=1, modified_count=1)
        if upsert:
            base = {}
            for k, v in query.items():
                if not k.startswith("$"):
                    base[k] = v
            for k, v in update.get("$set", {}).items():
                base[k] = v
            self.docs.append(base)
            return MagicMock(matched_count=0, modified_count=1)
        return MagicMock(matched_count=0, modified_count=0)

    def update_many(self, query, update):
        count = 0
        for idx, d in enumerate(self.docs):
            if self._matches(d, query):
                new_d = dict(d)
                for k, v in update.get("$set", {}).items():
                    new_d[k] = v
                self.docs[idx] = new_d
                count += 1
        return MagicMock(matched_count=count, modified_count=count)

    def delete_one(self, query):
        for idx, d in enumerate(self.docs):
            if self._matches(d, query):
                self.docs.pop(idx)
                return MagicMock(deleted_count=1)
        return MagicMock(deleted_count=0)

    def delete_many(self, query):
        before = len(self.docs)
        self.docs = [d for d in self.docs if not self._matches(d, query)]
        return MagicMock(deleted_count=before - len(self.docs))

    def count_documents(self, query):
        return sum(1 for d in self.docs if self._matches(d, query))


class TestPhase8898PrivacyConsentEthicalAI(unittest.TestCase):
    def setUp(self):
        self._tmpdir = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        self.auth_db = os.path.join(self._tmpdir.name, "p8898_auth.db")
        self.sess_db = os.path.join(self._tmpdir.name, "p8898_sessions.db")

        import agents.auth_service as auth_svc_mod
        import agents.itinerary_collab_service as collab_mod

        self._orig_mod_auth = auth_svc_mod.auth_service
        self._orig_auth_svc = auth_routes.auth_service
        self._orig_yatra_auth = yatra_routes.auth_service
        self._orig_collab_auth = collab_mod.auth_service
        self._orig_collab_svc = itinerary_routes.itinerary_collab_service
        self._orig_mod_collab = collab_mod.itinerary_collab_service
        self._orig_sess_db = session_store.DEFAULT_DB_PATH
        self._orig_is_mongo = mongo_store.is_mongodb_mode

        session_store.DEFAULT_DB_PATH = self.sess_db
        mongo_store.is_mongodb_mode = lambda: False

        self.iso_auth = AuthService(db_path=self.auth_db)
        self.iso_auth.is_mongodb = lambda: False
        auth_svc_mod.auth_service = self.iso_auth
        auth_routes.auth_service = self.iso_auth
        yatra_routes.auth_service = self.iso_auth
        collab_mod.auth_service = self.iso_auth

        self.iso_collab = ItineraryCollabService()
        collab_mod.itinerary_collab_service = self.iso_collab
        itinerary_routes.itinerary_collab_service = self.iso_collab

        self.mock_email = MockEmailProvider()
        set_email_provider(self.mock_email)

    def tearDown(self):
        import agents.auth_service as auth_svc_mod
        import agents.itinerary_collab_service as collab_mod

        auth_svc_mod.auth_service = self._orig_mod_auth
        auth_routes.auth_service = self._orig_auth_svc
        yatra_routes.auth_service = self._orig_yatra_auth
        collab_mod.auth_service = self._orig_collab_auth
        itinerary_routes.itinerary_collab_service = self._orig_collab_svc
        collab_mod.itinerary_collab_service = self._orig_mod_collab
        session_store.DEFAULT_DB_PATH = self._orig_sess_db
        mongo_store.is_mongodb_mode = self._orig_is_mongo
        self._tmpdir.cleanup()

    def _login_user(self, email: str):
        self.iso_auth.request_otp(email)
        otp = self.mock_email.get_latest_otp_for(email)
        res = self.iso_auth.verify_otp(
            email,
            otp,
            is_adult_confirmed=True,
            policy_accepted=True,
        )
        self.assertEqual(res["status"], "success")
        return res["user"], res["session_token"]

    # -------------------------------------------------------------------------
    # AUD-006: Privacy Policy, Grievance Config, Consent & Account Deletion
    # -------------------------------------------------------------------------
    def test_01_privacy_policy_and_configurable_grievance_contact(self):
        with patch.dict(os.environ, {"PRIVACY_GRIEVANCE_CONTACT_EMAIL": ""}, clear=False):
            req = _make_request("GET", "/api/auth/privacy-policy")
            out = auth_routes.get_privacy_policy_endpoint(req)
            self.assertEqual(out["status"], "success")
            bundle = out["privacy"]
            self.assertEqual(bundle["legal_review_status"], "DRAFT_REQUIRING_FORMAL_LEGAL_REVIEW")
            self.assertFalse(bundle["grievance_contact"]["configured"])
            self.assertIsNone(bundle["grievance_contact"]["contact_email"])
            self.assertGreaterEqual(len(bundle["privacy_sections"]), 5)
            self.assertEqual(bundle["ai_disclosure"]["provider_domain"], "api.groq.com")

        with patch.dict(
            os.environ,
            {
                "PRIVACY_GRIEVANCE_CONTACT_EMAIL": "privacy-desk@example.org",
                "PRIVACY_GRIEVANCE_OFFICER_TITLE": "Designated Grievance Officer",
            },
            clear=False,
        ):
            alias = main_mod.public_privacy_policy_alias()
            griev = alias["privacy"]["grievance_contact"]
            self.assertTrue(griev["configured"])
            self.assertEqual(griev["contact_email"], "privacy-desk@example.org")
            self.assertEqual(griev["officer_title"], "Designated Grievance Officer")

    def test_02_consent_persistence_and_account_deletion_sqlite_preserves_shared_records(self):
        user_a, tok_a = self._login_user("owner.delete@example.com")
        user_b, tok_b = self._login_user("collab.keep@example.com")

        # Record AI disclosure consent
        req_c = _make_request(
            "POST",
            "/api/auth/consent",
            headers={"Authorization": f"Bearer {tok_a}", "X-Requested-With": "XMLHttpRequest"},
        )
        c_res = auth_routes.record_consent_endpoint(
            auth_routes.RecordConsentRequest(
                policy_accepted=True,
                terms_accepted=True,
                ai_disclosure_accepted=True,
                is_adult_confirmed=True,
                scope="external_ai_groq",
            ),
            req_c,
        )
        self.assertEqual(c_res["status"], "success")

        # User A creates: (1) private itinerary, (2) shared itinerary with User B (EDITOR),
        # (3) saved conversation, (4) chat session + message, (5) simulated booking
        priv_itin = self.iso_auth.save_itinerary(
            user_a["user_id"], "A Private Yatra", {"days": [{"day_number": 1, "activities": []}]}
        )
        shared_itin = self.iso_auth.save_itinerary(
            user_a["user_id"], "A+B Shared Yatra", {"days": [{"day_number": 1, "activities": [{"place": "Katra", "activity": "Arrival"}]}]}
        )
        invite = self.iso_collab.create_invite(user_a["user_id"], shared_itin["itinerary_id"], role="EDITOR")
        self.iso_collab.accept_invite(user_b["user_id"], invite["invite_token"])
        # Record an edit attribution by User A so we verify anonymization upon deletion
        with sqlite3.connect(self.auth_db) as conn:
            conn.execute(
                "UPDATE saved_itineraries SET edit_history_json = ? WHERE itinerary_id = ?",
                (json.dumps([{"revision": 1, "edited_by": user_a["user_id"], "summary": "Initial"}]), shared_itin["itinerary_id"]),
            )
            conn.commit()

        self.iso_auth.save_conversation(
            user_a["user_id"], "A Saved Chat", [{"role": "user", "content": "Katra weather"}], conversation_id="conv-a1"
        )
        sess = session_store.create_session(session_id="sess-del-a", user_id=user_a["user_id"], db_path=self.sess_db)
        session_store.add_message("sess-del-a", "user", "Private prompt", db_path=self.sess_db)
        self.iso_auth.save_booking(
            user_a["user_id"],
            {"booking_id": "VD-DEL-001", "pax_count": 1, "slot_date": "2026-11-10", "total_price": 0},
        )

        # Deletion requires CSRF (on cookie-auth requests), confirmation boolean, and phrase
        req_no_csrf = _make_request(
            "DELETE",
            "/api/auth/account",
            cookies={"yatra_auth_session": tok_a},
        )
        with self.assertRaises(HTTPException) as ctx_csrf:
            auth_routes.delete_account_endpoint(
                req_no_csrf,
                Response(),
                auth_routes.DeleteAccountRequest(confirm_deletion=True, confirmation_phrase="DELETE MY ACCOUNT"),
            )
        self.assertEqual(ctx_csrf.exception.status_code, 403)

        req_del = _make_request(
            "DELETE",
            "/api/auth/account",
            headers={"Authorization": f"Bearer {tok_a}", "X-Requested-With": "XMLHttpRequest"},
        )
        with self.assertRaises(HTTPException):
            auth_routes.delete_account_endpoint(
                req_del,
                Response(),
                auth_routes.DeleteAccountRequest(confirm_deletion=True, confirmation_phrase="WRONG"),
            )

        resp = Response()
        del_out = auth_routes.delete_account_endpoint(
            req_del,
            resp,
            auth_routes.DeleteAccountRequest(confirm_deletion=True, confirmation_phrase="DELETE MY ACCOUNT"),
        )
        self.assertTrue(del_out["deleted"])

        # Token revoked immediately
        self.assertIsNone(self.iso_auth.get_user_by_session_token(tok_a))
        me_after = auth_routes.get_current_user_endpoint(_make_request("GET", "/api/auth/me", headers={"Authorization": f"Bearer {tok_a}"}))
        self.assertFalse(me_after["authenticated"])

        # User A's private records & chat session gone
        self.assertIsNone(self.iso_auth.get_user_profile_summary(user_a["user_id"]))
        self.assertIsNone(self.iso_auth.get_user_booking(user_a["user_id"], "VD-DEL-001"))
        self.assertEqual(self.iso_auth.get_saved_conversations(user_a["user_id"]), [])
        self.assertIsNone(session_store.get_session("sess-del-a", db_path=self.sess_db))
        self.assertEqual(session_store.get_messages("sess-del-a", db_path=self.sess_db), [])
        with sqlite3.connect(self.auth_db) as conn:
            row_priv = conn.execute("SELECT 1 FROM saved_itineraries WHERE itinerary_id = ?", (priv_itin["itinerary_id"],)).fetchone()
            self.assertIsNone(row_priv)

        # User B's shared itinerary preserved & ownership promoted cleanly
        b_list = self.iso_collab.list_itineraries_for_user(user_b["user_id"])
        shared_ids = [i["itinerary_id"] for i in b_list]
        self.assertIn(shared_itin["itinerary_id"], shared_ids)
        detail_b = self.iso_collab.get_itinerary_for_user(user_b["user_id"], shared_itin["itinerary_id"])
        self.assertEqual(detail_b["my_role"], "OWNER")
        self.assertTrue(detail_b["is_owner"])
        self.assertEqual(detail_b["owner_user_id"], user_b["user_id"])
        with sqlite3.connect(self.auth_db) as conn:
            owner_row = conn.execute(
                "SELECT user_id, edit_history_json FROM saved_itineraries WHERE itinerary_id = ?",
                (shared_itin["itinerary_id"],),
            ).fetchone()
            self.assertEqual(owner_row[0], user_b["user_id"])
            hist_entries = json.loads(owner_row[1])
            self.assertEqual(hist_entries[0]["edited_by"], "deleted_account")

        # Direct deletion call is idempotent
        idem = self.iso_auth.delete_user_account(user_a["user_id"], confirmation=True, confirmation_phrase="DELETE MY ACCOUNT")
        self.assertTrue(idem["deleted"])

    def test_03_account_deletion_mongodb_adapter_parity(self):
        colls = {name: InMemoryCollection() for name in (
            "auth_users", "auth_sessions", "auth_otp_challenges", "auth_saved_itineraries",
            "itinerary_members", "itinerary_invites", "auth_saved_conversations",
            "auth_user_bookings", "chat_sessions", "chat_messages", "user_workflows", "policy_consents",
        )}
        with patch.object(mongo_store, "_get_coll", side_effect=lambda name: colls[name]):
            colls["auth_users"].insert_one({"_id": "u1", "user_id": "u1", "email": "u1@example.com"})
            colls["auth_sessions"].insert_one({"_id": "s1", "user_id": "u1", "expires_at": "2099-01-01T00:00:00+00:00"})
            colls["auth_user_bookings"].insert_one({"_id": "b1", "booking_id": "b1", "user_id": "u1"})
            colls["auth_saved_itineraries"].insert_one({"_id": "i_priv", "itinerary_id": "i_priv", "user_id": "u1"})
            colls["auth_saved_itineraries"].insert_one({
                "_id": "i_shared", "itinerary_id": "i_shared", "user_id": "u1",
                "edit_history": [{"revision": 1, "edited_by": "u1"}],
            })
            colls["itinerary_members"].insert_one({"itinerary_id": "i_shared", "user_id": "u2", "role": "EDITOR", "revoked_at": None})

            out = mongo_store.delete_user_account_data("u1")
            self.assertTrue(out["deleted"])
            self.assertEqual(colls["auth_users"].count_documents({"user_id": "u1"}), 0)
            self.assertEqual(colls["auth_user_bookings"].count_documents({"user_id": "u1"}), 0)
            self.assertIsNone(colls["auth_saved_itineraries"].find_one({"itinerary_id": "i_priv"}))
            shared = colls["auth_saved_itineraries"].find_one({"itinerary_id": "i_shared"})
            self.assertEqual(shared["user_id"], "u2")
            self.assertEqual(shared["edit_history"][0]["edited_by"], "deleted_account")

    # -------------------------------------------------------------------------
    # AUD-007: Under-18 Account Restrictions & Family Booking with Minors
    # -------------------------------------------------------------------------
    def test_04_under_18_independent_account_blocked_and_family_minor_booking_allowed(self):
        minor_email = "young.pilgrim@example.com"
        self.iso_auth.request_otp(minor_email)
        otp1 = self.mock_email.get_latest_otp_for(minor_email)

        req_minor = _make_request("POST", "/api/auth/verify-otp")
        with self.assertRaises(HTTPException) as ctx1:
            auth_routes.verify_otp_endpoint(
                auth_routes.VerifyOTPRequest(
                    email=minor_email,
                    otp_code=otp1,
                    declared_age=16,
                    is_adult_confirmed=False,
                    policy_accepted=True,
                ),
                req_minor,
                Response(),
            )
        self.assertEqual(ctx1.exception.status_code, 403)
        self.assertEqual(ctx1.exception.detail["error_code"], "MINOR_ACCOUNT_RESTRICTED")
        # Account MUST NOT exist
        with sqlite3.connect(self.auth_db) as conn:
            self.assertIsNone(conn.execute("SELECT 1 FROM users WHERE email = ?", (minor_email,)).fetchone())

        # Production strict mode rejects omitted age/policy consent for new accounts
        prod_email = "prod.unconfirmed@example.com"
        self.iso_auth.request_otp(prod_email)
        otp2 = self.mock_email.get_latest_otp_for(prod_email)
        strict_res = self.iso_auth.verify_otp(prod_email, otp2, strict_missing=True)
        self.assertEqual(strict_res["status"], "error")
        self.assertEqual(strict_res["error_code"], "MINOR_ACCOUNT_RESTRICTED")

        # Adult account succeeds and can book a family party containing minor pilgrims
        adult_user, adult_tok = self._login_user("parent.adult@example.com")

        # Unaccompanied minor-only party fails cleanly on /api/auth/save-booking
        req_save_minor_only = _make_request(
            "POST",
            "/api/auth/save-booking",
            headers={"Authorization": f"Bearer {adult_tok}", "X-Requested-With": "XMLHttpRequest"},
        )
        with self.assertRaises(HTTPException) as ctx3:
            auth_routes.save_booking_endpoint(
                auth_routes.SaveBookingRequest(
                    booking_id="VD-SOLO-CHILD",
                    pax_count=1,
                    pilgrims=[{"full_name": "Child Only", "age": 11, "gender": "Female"}],
                ),
                req_save_minor_only,
            )
        self.assertEqual(ctx3.exception.status_code, 403)

        # Family party with Adult (39) + Minor (11) succeeds & strips extra child fields
        req_save_family = _make_request(
            "POST",
            "/api/auth/save-booking",
            headers={"Authorization": f"Bearer {adult_tok}", "X-Requested-With": "XMLHttpRequest"},
        )
        saved_fam = auth_routes.save_booking_endpoint(
            auth_routes.SaveBookingRequest(
                booking_id="VD-FAM-01",
                pax_count=2,
                minor_guardian_acknowledged=True,
                pilgrims=[
                    {"full_name": "Parent Sharma", "age": 39, "gender": "Male"},
                    {"full_name": "Minor Sharma", "age": 11, "gender": "Female", "email": "child@example.com", "school": "ABC"},
                ],
            ),
            req_save_family,
        )
        self.assertEqual(saved_fam["status"], "success")
        minor_stored = saved_fam["booking"]["receipt"]["pilgrims"][1]
        self.assertEqual(minor_stored["age"], 11)
        self.assertNotIn("email", minor_stored)
        self.assertNotIn("school", minor_stored)

    # -------------------------------------------------------------------------
    # AUD-012: Simulation & PDF Wording Consistency
    # -------------------------------------------------------------------------
    def test_05_pdf_and_booking_copy_remove_misleading_official_claims(self):
        pdf_bytes = generate_pdf_pass_bytes(
            {
                "booking_id": "VD-PDF-98",
                "user_name": "Devotee Kumar",
                "pax_count": 2,
                "slot_date": "2026-11-15",
                "category": "Normal Darshan",
                "slot_time": "Morning (06:00)",
                "transport_info": "Vande Bharat",
                "hotel_name": "Niharika Bhawan",
                "total_price": 4500,
                "status": "SIMULATED_ISSUED",
            }
        )
        self.assertIn(b"SIMULATED BOOKING REFERENCE: VD-PDF-98", pdf_bytes)
        self.assertIn(b"NOT AN OFFICIAL SHRINE BOARD", pdf_bytes)
        self.assertIn(b"NOT VALID FOR ENTRY", pdf_bytes)
        self.assertIn(b"Does not guarantee darshan", pdf_bytes)
        self.assertNotIn(b"OFFICIAL BOOKING REFERENCE:", pdf_bytes)

    # -------------------------------------------------------------------------
    # AUD-015: Prompt PII Minimization & Local History Preservation
    # -------------------------------------------------------------------------
    def test_06_external_ai_prompt_minimization_preserves_local_history(self):
        raw_prompt = (
            "Plan a 3-day Katra Vaishno Devi trip from New Delhi for 2 adults with budget 18000 on 2026-11-20. "
            "My email is devotee.secret@example.com, phone +91 9876543210, Aadhaar 1234 5678 9012, PAN ABCDE1234F."
        )
        minimized = sanitize_prompt_for_external_ai(raw_prompt)
        self.assertNotIn("devotee.secret@example.com", minimized)
        self.assertNotIn("9876543210", minimized)
        self.assertNotIn("1234 5678 9012", minimized)
        self.assertNotIn("ABCDE1234F", minimized)
        # Operational trip parameters remain intact
        self.assertIn("Katra Vaishno Devi", minimized)
        self.assertIn("18000", minimized)
        self.assertIn("2026-11-20", minimized)

        # Log sanitizer also scrubs Aadhaar & PAN
        log_line = sanitize_log_message("err for 1234 5678 9012 PAN ABCDE1234F email devotee.secret@example.com")
        self.assertNotIn("1234 5678 9012", log_line)
        self.assertNotIn("ABCDE1234F", log_line)
        self.assertNotIn("devotee.secret@example.com", log_line)

        # Verify itinerary_editor._call_groq_single_day transmits minimized prompt to ChatGroq
        import agents.itinerary_editor as editor_mod
        captured = {}

        class FakeGroq:
            def __init__(self, *args, **kwargs):
                pass

            def invoke(self, prompt):
                captured["prompt"] = prompt
                return MagicMock(
                    content=json.dumps({
                        "day_number": 1,
                        "title": "Day 1",
                        "activities": [{"time": "08:00 AM", "duration": "2h", "activity": "Darshan", "place": "Katra", "notes": "Note"}],
                    })
                )

        with patch.dict(os.environ, {"GROQ_API_KEY": "gsk_test_dummy_key"}, clear=False):
            import langchain_groq
            with patch.object(langchain_groq, "ChatGroq", FakeGroq):
                editor_mod._call_groq_day_regeneration(
                    {"day_number": 1, "activities": []},
                    {"destination": "Katra"},
                    "My email secret.user@example.com mobile 9876543210 wants relaxed pacing",
                )
        self.assertNotIn("secret.user@example.com", captured["prompt"])
        self.assertNotIn("9876543210", captured["prompt"])
        self.assertIn("relaxed pacing", captured["prompt"])

        # Verify availability_agent masks prompt sent to LLM while preserving query context
        import agents.availability_agent as avail_mod
        avail_captured = {}

        class FakeAvailLLM:
            def bind_tools(self, _tools):
                return self

            def invoke(self, msgs):
                avail_captured["msgs"] = msgs
                return MagicMock(tool_calls=[], content="Slots available")

        avail_mod.run_availability_agent(
            "Check VIP darshan 2026-11-20; send copy to private@example.com phone 9876543210",
            llm=FakeAvailLLM(),
        )
        sent_human = avail_captured["msgs"][-1].content
        self.assertNotIn("private@example.com", sent_human)
        self.assertNotIn("9876543210", sent_human)
        self.assertIn("2026-11-20", sent_human)

        # Verify local session_store history stays unredacted even if PII minimization is used before Groq
        sess = session_store.create_session(session_id="hist-unmasked-1", db_path=self.sess_db)
        session_store.add_message("hist-unmasked-1", "user", raw_prompt, db_path=self.sess_db)
        stored_msgs = session_store.get_messages("hist-unmasked-1", db_path=self.sess_db)
        self.assertIn("devotee.secret@example.com", stored_msgs[0]["content"])

    # -------------------------------------------------------------------------
    # Data Retention Expiry & Purge (Section 6)
    # -------------------------------------------------------------------------
    def test_07_retention_purge_expires_ephemeral_records_and_preserves_bookings(self):
        user_a, active_tok = self._login_user("retain.active@example.com")
        self.iso_auth.save_booking(
            user_a["user_id"],
            {"booking_id": "VD-KEEP-01", "pax_count": 1, "slot_date": "2026-12-01", "total_price": 0},
        )

        # Seed expired OTP, expired auth session, expired workflow, and expired guest capability token
        past_iso = (datetime.now(timezone.utc) - timedelta(days=2)).isoformat()
        with sqlite3.connect(self.auth_db) as conn:
            conn.execute(
                "INSERT OR REPLACE INTO otp_challenges (email, otp_hash, attempts, created_at, expires_at, last_requested_at) VALUES (?, ?, 0, ?, ?, ?)",
                ("old.otp@example.com", "hash", past_iso, past_iso, past_iso),
            )
            conn.execute(
                "INSERT INTO auth_sessions (session_token, token_hash, user_id, email, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)",
                ("exp_tok_hash", "exp_tok_hash", user_a["user_id"], user_a["email"], past_iso, past_iso),
            )
            conn.commit()

        session_store.create_session(session_id="guest-exp-1", user_id=None, db_path=self.sess_db)
        session_store.create_session(session_id="guest-fresh-1", user_id=None, db_path=self.sess_db)
        with sqlite3.connect(self.sess_db) as sconn:
            sconn.execute(
                "UPDATE sessions SET guest_token_expires_at = ? WHERE session_id = ?",
                (past_iso, "guest-exp-1"),
            )
            sconn.execute(
                "INSERT INTO user_workflows (workflow_id, session_id, state, step, operation, pending_action, created_at, updated_at, expires_at) VALUES (?, ?, 'EXPIRED', 'START', 'BOOK', 'NONE', ?, ?, ?)",
                ("wf-exp-1", "guest-exp-1", past_iso, past_iso, past_iso),
            )
            sconn.commit()

        purged = self.iso_auth.purge_expired_ephemeral_records(sessions_db_path=self.sess_db)
        self.assertGreaterEqual(purged["otp_challenges_purged"], 1)
        self.assertGreaterEqual(purged["auth_sessions_purged"], 1)
        self.assertGreaterEqual(purged["guest_tokens_expired"], 1)
        self.assertGreaterEqual(purged["workflows_purged"], 1)

        # Active user token, active booking, and fresh guest session capability remain untouched
        self.assertIsNotNone(self.iso_auth.get_user_by_session_token(active_tok))
        self.assertIsNotNone(self.iso_auth.get_user_booking(user_a["user_id"], "VD-KEEP-01"))
        with sqlite3.connect(self.sess_db) as sconn:
            exp_row = sconn.execute("SELECT guest_token_hash FROM sessions WHERE session_id = 'guest-exp-1'").fetchone()
            fresh_row = sconn.execute("SELECT guest_token_hash FROM sessions WHERE session_id = 'guest-fresh-1'").fetchone()
            self.assertIsNone(exp_row[0])
            self.assertIsNotNone(fresh_row[0])

        # Verify MongoDB purge parity with InMemoryCollection
        colls = {name: InMemoryCollection() for name in ("auth_otp_challenges", "auth_sessions", "user_workflows", "chat_sessions")}
        with patch.object(mongo_store, "_get_coll", side_effect=lambda name: colls[name]):
            colls["auth_otp_challenges"].insert_one({"email": "e1@example.com", "expires_at": past_iso})
            colls["auth_sessions"].insert_one({"token_hash": "t1", "expires_at": past_iso})
            colls["user_workflows"].insert_one({"workflow_id": "w1", "expires_at": past_iso})
            colls["chat_sessions"].insert_one({
                "session_id": "gs1", "user_id": None, "guest_token_hash": "gh1", "guest_token_expires_at": past_iso
            })
            m_purged = mongo_store.purge_expired_ephemeral_records()
            self.assertEqual(m_purged["otp_challenges_purged"], 1)
            self.assertEqual(m_purged["auth_sessions_purged"], 1)
            self.assertEqual(m_purged["workflows_purged"], 1)
            self.assertEqual(m_purged["guest_tokens_expired"], 1)


if __name__ == "__main__":
    unittest.main()

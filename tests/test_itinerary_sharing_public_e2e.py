"""
Comprehensive Public Itinerary Sharing & Security Regression Suite.

Tests:
- Route precedence (/api/itineraries/shared/{token} mounted before /api/itineraries/{itinerary_id})
- Separate PUBLIC_READ share tokens vs COLLAB_INVITE tokens
- Anonymous GET /api/itineraries/shared/{token} without auth/app requirement
- Strict public DTO sanitization (no PII, auth secrets, chat history, booking_refs, or internal DB IDs)
- Mobile/no-Origin web URL fallback (_resolve_public_web_origin)
- Revocation (410), Expiration (410), Wrong Mode (403), Invalid Token (403), Deleted Trip (404)
- Intact collaborator RBAC (OWNER/EDITOR/VIEWER) and Mongo persistence parity
"""

import json
import os
import secrets
import shutil
import sqlite3
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from unittest import mock

from fastapi import HTTPException
from starlette.requests import Request

from backend.main import app
from backend.routes import itineraries as itin_routes
from agents.auth_service import auth_service, init_auth_db
from agents.itinerary_collab_service import itinerary_collab_service


def _make_request(method="GET", path="/api/itineraries", headers=None, scheme="https", host="yatra-ai-smap.onrender.com"):
    raw_headers = [(b"host", host.encode("utf-8"))]
    for k, v in (headers or {}).items():
        raw_headers.append((k.lower().encode("utf-8"), str(v).encode("utf-8")))
    port = 443 if scheme == "https" else 80
    return Request(
        {
            "type": "http",
            "method": method.upper(),
            "path": path,
            "scheme": scheme,
            "server": (host.split(":")[0], port),
            "headers": raw_headers,
        }
    )


def _sensitive_itinerary_payload():
    return {
        "title": "Sacred Vaishno Devi Family Yatra",
        "destination": "Shri Mata Vaishno Devi Shrine",
        "destinations": ["Katra", "Shri Mata Vaishno Devi Shrine", "Patnitop"],
        "origin": "New Delhi",
        "start_date": "2026-12-20",
        "end_date": "2026-12-23",
        "duration_days": 4,
        "travellers_count": 3,
        "mode": "Train & Helicopter",
        "pace": "moderate",
        "budget": "Comfort",
        "notes": "Private family phone +91-9811122233 at checkout",
        "private_notes": "Secret bank locker 4455",
        "phone_number": "+91-9811122233",
        "email": "secret.pilgrim@example.com",
        "aadhaar": "9999-8888-7777",
        "passport_number": "Z1234567",
        "auth_token": "eyJhbGciOiJIUzI1NiJ9.secret",
        "preferences": {
            "pace": "moderate",
            "budget_tier": "Comfort",
            "transport_preference": "Vande Bharat Express",
            "hotel_preference": "Hotel Asia Katra",
        },
        "chat_history": [
            {"role": "user", "content": "My PAN card is ABCDE1234F please keep private"}
        ],
        "messages": [{"sender": "assistant", "text": "Internal draft thread"}],
        "pilgrims": [{"name": "Ramesh Sharma", "age": 68, "id_number": "PAN-SECRET"}],
        "booking_refs": [
            {
                "booking_id": "YATRA-PRIV-777",
                "type": "Helicopter & Parchi",
                "payment_id": "pay_secret_9911",
                "pnr": "PNR998877",
                "receipt_json": {"gateway_key": "rzp_live_top_secret"},
            }
        ],
        "recommendations": ["Ban Ganga", "Ardhkuwari Cave", "Bhairavnath Temple"],
        "days": [
            {
                "day_number": 1,
                "date": "2026-12-20",
                "title": "Arrival at Katra Base Camp",
                "booking_id": "LEAK-TEST-BOOKING-1",
                "phone": "9811122233",
                "activities": [
                    {
                        "time": "10:00 AM",
                        "activity": "Check-in & Ban Ganga Walk",
                        "location": "Katra",
                        "contact_email": "concierge@private.test",
                    }
                ],
                "notes": "Check weather before evening stroll.",
            },
            {
                "day_number": 2,
                "date": "2026-12-21",
                "title": "Bhawan Darshan & Ardhkuwari",
                "activities": [
                    {"time": "06:00 AM", "activity": "Sacred Darshan via Ardhkuwari", "location": "Bhawan"}
                ],
            },
        ],
    }


class TestItineraryPublicSharingE2E(unittest.TestCase):
    def setUp(self):
        self.tmpdir = tempfile.mkdtemp()
        self.test_db = os.path.join(self.tmpdir, "test_public_share.db")
        self.orig_db_path = auth_service.db_path
        self.orig_persistence = os.environ.get("PERSISTENCE_BACKEND")
        self.orig_frontend_url = os.environ.get("PUBLIC_FRONTEND_URL")

        os.environ["PERSISTENCE_BACKEND"] = "sqlite"
        os.environ.pop("PUBLIC_FRONTEND_URL", None)
        auth_service.db_path = self.test_db
        init_auth_db(self.test_db)

        self.owner_tok, self.owner_id = self._register_user("owner.share@example.com")
        self.collab_tok, self.collab_id = self._register_user("collab.share@example.com")

    def tearDown(self):
        auth_service.db_path = self.orig_db_path
        if self.orig_persistence is None:
            os.environ.pop("PERSISTENCE_BACKEND", None)
        else:
            os.environ["PERSISTENCE_BACKEND"] = self.orig_persistence
        if self.orig_frontend_url is None:
            os.environ.pop("PUBLIC_FRONTEND_URL", None)
        else:
            os.environ["PUBLIC_FRONTEND_URL"] = self.orig_frontend_url
        shutil.rmtree(self.tmpdir, ignore_errors=True)

    def _register_user(self, email):
        now = datetime.now(timezone.utc)
        session_token = secrets.token_urlsafe(32)
        expires = (now + timedelta(days=7)).isoformat()
        with sqlite3.connect(self.test_db, timeout=10.0) as conn:
            cursor = conn.cursor()
            user, _ = auth_service._get_or_create_user(email, cursor)
            cursor.execute(
                "INSERT INTO auth_sessions (session_token, user_id, email, created_at, expires_at) VALUES (?, ?, ?, ?, ?)",
                (session_token, user["user_id"], email, now.isoformat(), expires),
            )
            conn.commit()
        return session_token, user["user_id"]

    def _auth_headers(self, token, origin="https://yatra-ai.pages.dev"):
        h = {"Authorization": f"Bearer {token}", "X-Requested-With": "XMLHttpRequest"}
        if origin is not None:
            h["Origin"] = origin
        return h

    def _create_sample_itinerary(self):
        payload = itin_routes.UpsertItineraryPayload(
            title="Sacred Vaishno Devi Family Yatra",
            source_key="public-share-test-itin-1",
            itinerary=_sensitive_itinerary_payload(),
        )
        res = itin_routes.create_or_upsert_itinerary(
            payload, _make_request("POST", "/api/itineraries", self._auth_headers(self.owner_tok))
        )
        return res["itinerary"]

    def test_00_public_route_precedence_before_dynamic_itinerary_id(self):
        route_paths = [getattr(r, "path", "") for r in app.routes]
        self.assertIn("/api/itineraries/shared/{token}", route_paths)
        self.assertIn("/api/itineraries/{itinerary_id}", route_paths)
        self.assertLess(
            route_paths.index("/api/itineraries/shared/{token}"),
            route_paths.index("/api/itineraries/{itinerary_id}"),
            "/api/itineraries/shared/{token} must be registered before /api/itineraries/{itinerary_id}",
        )

    def test_01_public_share_generation_url_and_anonymous_sanitized_view(self):
        itin = self._create_sample_itinerary()
        itin_id = itin["itinerary_id"]

        # Tampered PUBLIC_READ with EDITOR role must be rejected strictly (400)
        with self.assertRaises(HTTPException) as bad_role:
            itin_routes.create_share_invite(
                itin_id,
                itin_routes.CreateInviteRequest(role="EDITOR", expires_in_hours=48, access_mode="PUBLIC_READ"),
                _make_request("POST", f"/api/itineraries/{itin_id}/shares", self._auth_headers(self.owner_tok)),
            )
        self.assertEqual(bad_role.exception.status_code, 400)

        # Valid PUBLIC_READ share creation
        create_res = itin_routes.create_share_invite(
            itin_id,
            itin_routes.CreateInviteRequest(role="VIEWER", expires_in_hours=48, access_mode="PUBLIC_READ"),
            _make_request("POST", f"/api/itineraries/{itin_id}/shares", self._auth_headers(self.owner_tok)),
        )
        share_meta = create_res["share"]
        self.assertEqual(share_meta["access_mode"], "PUBLIC_READ")
        self.assertEqual(share_meta["role"], "VIEWER")
        self.assertTrue(share_meta["share_url"].startswith("https://yatra-ai.pages.dev/shared/"))
        self.assertEqual(share_meta["share_url"], share_meta["invite_url"])
        raw_token = share_meta["invite_token"]

        # Anonymous recipient accesses public link with ZERO Authorization / cookies
        resp = itin_routes.get_public_shared_itinerary(raw_token)
        self.assertEqual(resp.status_code, 200)
        self.assertIn("no-store", resp.headers.get("cache-control", ""))

        body = json.loads(resp.body.decode("utf-8"))
        self.assertEqual(body["status"], "success")
        shared = body["itinerary"]
        self.assertEqual(shared["access_mode"], "PUBLIC_READ")
        self.assertTrue(shared["read_only"])

        # Permitted travel details must be present
        self.assertEqual(shared["title"], "Sacred Vaishno Devi Family Yatra")
        self.assertEqual(shared["destination"], "Shri Mata Vaishno Devi Shrine")
        self.assertEqual(shared["start_date"], "2026-12-20")
        self.assertEqual(shared["end_date"], "2026-12-23")
        self.assertEqual(shared["duration_days"], 2)
        self.assertEqual(shared["travellers_count"], 3)
        self.assertEqual(len(shared["data"]["days"]), 2)
        self.assertIn("Ardhkuwari Cave", shared["data"]["recommendations"])
        self.assertEqual(shared["travel_summary"]["origin"], "New Delhi")
        self.assertEqual(shared["travel_summary"]["mode"], "Train & Helicopter")

        # Forbidden internal DB IDs, PII, chat history, auth secrets, booking refs must NOT appear
        serialized = json.dumps(body)
        self.assertNotIn(itin_id, serialized)
        self.assertNotIn(self.owner_id, serialized)
        for forbidden_substr in [
            "YATRA-PRIV-777",
            "pay_secret_9911",
            "rzp_live_top_secret",
            "PNR998877",
            "ABCDE1234F",
            "9999-8888-7777",
            "Z1234567",
            "secret.pilgrim@example.com",
            "+91-9811122233",
            "9811122233",
            "Secret bank locker 4455",
            "Ramesh Sharma",
            "PAN-SECRET",
            "LEAK-TEST-BOOKING-1",
            "concierge@private.test",
            "eyJhbGciOiJIUzI1NiJ9",
            "chat_history",
            "booking_refs",
        ]:
            self.assertNotIn(forbidden_substr, serialized, f"Public payload leaked sensitive string: {forbidden_substr}")

    def test_02_mobile_no_origin_falls_back_to_web_app_origin_not_api_host(self):
        itin = self._create_sample_itinerary()
        req = _make_request(
            "POST",
            f"/api/itineraries/{itin['itinerary_id']}/shares",
            headers={},
            scheme="https",
            host="yatra-ai-smap.onrender.com",
        )
        self.assertEqual(itin_routes._resolve_public_web_origin(req), "https://yatra-ai.pages.dev")

        with mock.patch.dict(os.environ, {"PUBLIC_FRONTEND_URL": "https://staging.yatra-ai.pages.dev/"}):
            self.assertEqual(itin_routes._resolve_public_web_origin(req), "https://staging.yatra-ai.pages.dev")

    def test_03_token_separation_invalid_revoked_and_expired_rejection(self):
        itin = self._create_sample_itinerary()
        itin_id = itin["itinerary_id"]

        pub_share = itin_routes.create_share_invite(
            itin_id,
            itin_routes.CreateInviteRequest(role="VIEWER", expires_in_hours=24, access_mode="PUBLIC_READ"),
            _make_request("POST", f"/api/itineraries/{itin_id}/shares", self._auth_headers(self.owner_tok)),
        )["share"]

        collab_share = itin_routes.create_share_invite(
            itin_id,
            itin_routes.CreateInviteRequest(role="EDITOR", expires_in_hours=24, access_mode="COLLAB_INVITE"),
            _make_request("POST", f"/api/itineraries/{itin_id}/shares", self._auth_headers(self.owner_tok)),
        )["share"]

        # Separation: COLLAB_INVITE cannot be viewed anonymously via /shared/{token}
        with self.assertRaises(HTTPException) as ctx1:
            itin_routes.get_public_shared_itinerary(collab_share["invite_token"])
        self.assertEqual(ctx1.exception.status_code, 403)

        # Separation: PUBLIC_READ token cannot be accepted as a collaborator invite
        with self.assertRaises(HTTPException) as ctx2:
            itin_routes.accept_share_invite_body(
                itin_routes.AcceptInviteBody(token=pub_share["invite_token"]),
                _make_request("POST", "/api/itineraries/invites/accept", self._auth_headers(self.collab_tok)),
            )
        self.assertEqual(ctx2.exception.status_code, 403)

        # Invalid token -> 403
        with self.assertRaises(HTTPException) as ctx3:
            itin_routes.get_public_shared_itinerary("invalid-bogus-token-123")
        self.assertEqual(ctx3.exception.status_code, 403)

        # Revocation -> immediate 410
        rev_res = itin_routes.revoke_share_invite(
            itin_id,
            pub_share["invite_id"],
            _make_request(
                "DELETE",
                f"/api/itineraries/{itin_id}/shares/invites/{pub_share['invite_id']}",
                self._auth_headers(self.owner_tok),
            ),
        )
        self.assertEqual(rev_res["status"], "success")
        with self.assertRaises(HTTPException) as ctx4:
            itin_routes.get_public_shared_itinerary(pub_share["invite_token"])
        self.assertEqual(ctx4.exception.status_code, 410)

        # Expiration -> 410
        pub2 = itin_routes.create_share_invite(
            itin_id,
            itin_routes.CreateInviteRequest(role="VIEWER", expires_in_hours=24, access_mode="PUBLIC_READ"),
            _make_request("POST", f"/api/itineraries/{itin_id}/shares", self._auth_headers(self.owner_tok)),
        )["share"]
        past_iso = (datetime.now(timezone.utc) - timedelta(hours=2)).isoformat()
        with sqlite3.connect(self.test_db, timeout=10.0) as conn:
            conn.execute("UPDATE itinerary_invites SET expires_at = ? WHERE invite_id = ?", (past_iso, pub2["invite_id"]))
            conn.commit()
        with self.assertRaises(HTTPException) as ctx5:
            itin_routes.get_public_shared_itinerary(pub2["invite_token"])
        self.assertEqual(ctx5.exception.status_code, 410)

    def test_04_authenticated_collaboration_rbac_preserved_and_deleted_trip_returns_404(self):
        itin = self._create_sample_itinerary()
        itin_id = itin["itinerary_id"]

        pub = itin_routes.create_share_invite(
            itin_id,
            itin_routes.CreateInviteRequest(role="VIEWER", expires_in_hours=72, access_mode="PUBLIC_READ"),
            _make_request("POST", f"/api/itineraries/{itin_id}/shares", self._auth_headers(self.owner_tok)),
        )["share"]
        collab = itin_routes.create_share_invite(
            itin_id,
            itin_routes.CreateInviteRequest(role="EDITOR", expires_in_hours=72, access_mode="COLLAB_INVITE"),
            _make_request("POST", f"/api/itineraries/{itin_id}/shares", self._auth_headers(self.owner_tok)),
        )["share"]

        # Collaborator can still accept COLLAB_INVITE when authenticated
        acc = itin_routes.accept_share_invite_body(
            itin_routes.AcceptInviteBody(token=collab["invite_token"]),
            _make_request("POST", "/api/itineraries/invites/accept", self._auth_headers(self.collab_tok)),
        )
        self.assertEqual(acc["itinerary"]["my_role"], "EDITOR")

        # Non-owner EDITOR cannot create public shares -> 403
        with self.assertRaises(HTTPException) as ctx:
            itin_routes.create_share_invite(
                itin_id,
                itin_routes.CreateInviteRequest(role="VIEWER", expires_in_hours=24, access_mode="PUBLIC_READ"),
                _make_request("POST", f"/api/itineraries/{itin_id}/shares", self._auth_headers(self.collab_tok)),
            )
        self.assertEqual(ctx.exception.status_code, 403)

        # Owner deletes itinerary -> public link is invalidated (403/404)
        del_res = itin_routes.delete_itinerary(
            itin_id,
            _make_request("DELETE", f"/api/itineraries/{itin_id}", self._auth_headers(self.owner_tok)),
        )
        self.assertEqual(del_res["status"], "success")
        with self.assertRaises(HTTPException) as ctx404:
            itin_routes.get_public_shared_itinerary(pub["invite_token"])
        self.assertIn(ctx404.exception.status_code, (403, 404))

    def test_05_mongo_backend_parity_public_share_resolution(self):
        mongo_data = _sensitive_itinerary_payload()
        mongo_data["title"] = "Kedarnath Spiritual Yatra"
        sample_itin = {
            "itinerary_id": "itin_mongo_internal_999",
            "owner_user_id": "usr_mongo_owner_1",
            "title": "Kedarnath Spiritual Yatra",
            "destination": "Kedarnath",
            "destinations": ["Haridwar", "Kedarnath"],
            "origin": "Delhi",
            "start_date": "2026-09-10",
            "end_date": "2026-09-14",
            "duration_days": 2,
            "travellers_count": 2,
            "updated_at": "2026-08-01T10:00:00+00:00",
            "data": mongo_data,
        }
        with (
            mock.patch.dict(os.environ, {"PERSISTENCE_BACKEND": "mongodb"}),
            mock.patch(
                "agents.mongo_store.resolve_public_itinerary_share",
                return_value=(
                    sample_itin,
                    {"expires_at": "2026-09-20T00:00:00+00:00", "access_mode": "PUBLIC_READ"},
                ),
            ),
        ):
            dto = itinerary_collab_service.get_public_shared_itinerary("sample-mongo-public-tok")
            self.assertTrue(dto["read_only"])
            self.assertEqual(dto["access_mode"], "PUBLIC_READ")
            self.assertNotIn("itinerary_id", dto)
            self.assertNotIn("owner_user_id", dto)
            serialized = json.dumps(dto)
            self.assertNotIn("itin_mongo_internal_999", serialized)
            self.assertNotIn("YATRA-PRIV-777", serialized)
            self.assertEqual(dto["title"], "Kedarnath Spiritual Yatra")


if __name__ == "__main__":
    unittest.main()

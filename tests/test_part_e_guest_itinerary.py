"""
Part E — Guest Itinerary Generation, Stateless Editing/Regeneration,
Login Gate & Post-Auth Save/Share Handoff Tests
"""

import gc
import os
import sqlite3
import tempfile
import unittest
from unittest.mock import patch

from fastapi import HTTPException
from starlette.requests import Request

from agents import itinerary_collab_service as collab_mod
from agents.auth_service import AuthService
from backend.routes import itineraries as itin_routes


def _make_request(method="GET", path="/api/itineraries", headers=None):
    raw_headers = [
        (k.lower().encode("utf-8"), str(v).encode("utf-8"))
        for k, v in (headers or {}).items()
    ]
    scope = {
        "type": "http",
        "method": method.upper(),
        "path": path,
        "scheme": "http",
        "server": ("testserver", 80),
        "headers": raw_headers,
    }
    return Request(scope)


class TestPartEGuestItinerary(unittest.TestCase):
    def setUp(self):
        self._tmpdir = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        self.db_path = os.path.join(self._tmpdir.name, "guest_itin.db")
        self._orig_auth_db = collab_mod.auth_service.db_path
        collab_mod.auth_service.db_path = self.db_path
        self.auth = AuthService(db_path=self.db_path)

    def tearDown(self):
        collab_mod.auth_service.db_path = self._orig_auth_db
        gc.collect()
        self._tmpdir.cleanup()

    def _count_saved_rows(self) -> int:
        collab_mod.ensure_collab_sqlite_schema(self.db_path)
        with sqlite3.connect(self.db_path) as conn:
            row = conn.execute("SELECT COUNT(*) FROM saved_itineraries").fetchone()
            return int(row[0] if row else 0)

    def test_guest_can_generate_edit_and_regenerate_without_login_or_db_writes(self):
        with patch.object(collab_mod.auth_service, "is_mongodb", return_value=False):
            self.assertEqual(self._count_saved_rows(), 0)

            # 1. Guest generates complete itinerary (no authentication required)
            gen_body = itin_routes.generate_guest_itinerary(
                itin_routes.GuestItineraryGenerateRequest(
                    destination="Patnitop & Vaishno Devi",
                    origin="Chandigarh",
                    start_date="2026-12-10",
                    duration_days=4,
                    travellers_count=3,
                    budget=24000,
                    pace="relaxed",
                )
            )
            self.assertTrue(gen_body["is_guest"])
            itin = gen_body["itinerary"]
            self.assertEqual(itin["duration_days"], 4)
            self.assertEqual(itin["travellers_count"], 3)
            self.assertEqual(len(itin["days"]), 4)
            self.assertTrue(len(itin.get("recommendations", [])) > 0)
            self.assertIsNotNone(itin.get("budget_evaluation"))
            self.assertEqual(self._count_saved_rows(), 0)

            # 2. Guest adds a distinct destination (partial edit preview) without login
            add_body = itin_routes.preview_guest_itinerary_edit(
                itin_routes.GuestItineraryEditRequest(
                    itinerary=itin,
                    operation="add_destination",
                    day_number=3,
                    place="Nau Devi Cave Temple",
                    time="03:00 PM",
                    duration="2 hrs",
                )
            )
            edited = add_body["preview"]["after"]
            day3 = next(d for d in edited["days"] if d["day_number"] == 3)
            self.assertTrue(any("Nau Devi" in str(a) for a in day3["activities"]))

            # 3. Guest regenerates entire itinerary with updated preferences without login
            regen_body = itin_routes.preview_guest_itinerary_edit(
                itin_routes.GuestItineraryEditRequest(
                    itinerary=edited,
                    operation="regenerate_itinerary",
                    duration_days=5,
                    preferences={"pace": "devotional"},
                    instruction="Include evening Atka Aarti",
                )
            )
            regen_after = regen_body["preview"]["after"]
            self.assertEqual(regen_after["duration_days"], 5)
            self.assertEqual(regen_after["preferences"].get("pace"), "devotional")

            # Zero DB writes during anonymous guest lifecycle
            self.assertEqual(self._count_saved_rows(), 0)

    def test_save_and_share_and_collab_routes_still_require_authentication(self):
        with patch.object(collab_mod.auth_service, "is_mongodb", return_value=False):
            req = _make_request()
            with self.assertRaises(HTTPException) as e_list:
                itin_routes.list_itineraries(req)
            self.assertEqual(e_list.exception.status_code, 401)

            with self.assertRaises(HTTPException) as e_save:
                itin_routes.create_or_upsert_itinerary(
                    itin_routes.UpsertItineraryPayload(
                        title="Guest Try",
                        itinerary={"days": [{"day_number": 1, "activities": []}]},
                    ),
                    req,
                )
            self.assertEqual(e_save.exception.status_code, 401)

            with self.assertRaises(HTTPException) as e_share:
                itin_routes.create_share_invite(
                    "fake-id",
                    itin_routes.CreateInviteRequest(role="VIEWER", expires_in_hours=24),
                    req,
                )
            self.assertEqual(e_share.exception.status_code, 401)

            with self.assertRaises(HTTPException) as e_acc:
                itin_routes.accept_share_invite_body(itin_routes.AcceptInviteBody(token="abc"), req)
            self.assertEqual(e_acc.exception.status_code, 401)

    def test_authenticated_save_and_share_preserves_edited_guest_itinerary(self):
        with patch.object(collab_mod.auth_service, "is_mongodb", return_value=False), patch(
            "backend.routes.itineraries.require_authenticated_user",
            return_value={"user_id": "owner_u1", "email": "devotee@example.com"},
        ):
            req = _make_request()
            gen = itin_routes.generate_guest_itinerary(
                itin_routes.GuestItineraryGenerateRequest(
                    destination="Vaishno Devi",
                    duration_days=3,
                    travellers_count=2,
                )
            )["itinerary"]
            edited = itin_routes.preview_guest_itinerary_edit(
                itin_routes.GuestItineraryEditRequest(
                    itinerary=gen,
                    operation="add_destination",
                    day_number=2,
                    place="Nau Devi Cave Temple",
                    time="04:30 PM",
                )
            )["preview"]["after"]

            # Post-login Save persists edited itinerary with OWNER role
            save_resp = itin_routes.create_or_upsert_itinerary(
                itin_routes.UpsertItineraryPayload(title=edited["title"], itinerary=edited),
                req,
            )
            saved = save_resp["itinerary"]
            self.assertEqual(saved["my_role"], "OWNER")
            self.assertEqual(saved["duration_days"], 3)
            self.assertEqual(self._count_saved_rows(), 1)

            # Post-login Share creates valid invite
            share_resp = itin_routes.create_share_invite(
                saved["itinerary_id"],
                itin_routes.CreateInviteRequest(role="EDITOR", expires_in_hours=48),
                req,
            )
            self.assertEqual(share_resp["share"]["role"], "EDITOR")


if __name__ == "__main__":
    unittest.main()

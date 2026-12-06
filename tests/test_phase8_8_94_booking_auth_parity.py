"""
Phase 8.8.94 — Backend Regression Tests for Booking Flow, Auth Profile,
Guest vs Authenticated vs AI Chat Itinerary Parity, and PDF Pass Generation.
"""

import gc
import os
import tempfile
import unittest
from unittest.mock import patch

from fastapi import HTTPException, Response
from starlette.requests import Request

from agents import central_agent
from agents.auth_service import AuthService, MockEmailProvider, set_email_provider
from agents.itinerary_editor import generate_structured_itinerary_payload
from backend.routes import auth as auth_routes
from backend.routes import itineraries as itinerary_routes
from backend.routes import yatra as yatra_routes


def _make_request(method="POST", path="/api/itineraries/generate", headers=None, host="127.0.0.1:8000"):
    raw_headers = [(b"host", host.encode("utf-8"))]
    for k, v in (headers or {}).items():
        raw_headers.append((k.lower().encode("utf-8"), str(v).encode("utf-8")))
    scope = {
        "type": "http",
        "method": method.upper(),
        "path": path,
        "scheme": "http",
        "server": ("127.0.0.1", 8000),
        "headers": raw_headers,
    }
    return Request(scope)


class TestPhase8894BookingAuthParity(unittest.TestCase):
    def setUp(self):
        self._tmpdir = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        self.db_path = os.path.join(self._tmpdir.name, "phase8894_auth.db")
        self._orig_yatra_auth = yatra_routes.auth_service
        self._orig_auth_svc = auth_routes.auth_service

        self.iso_auth = AuthService(db_path=self.db_path)
        self.iso_auth._is_mongo = lambda: False
        yatra_routes.auth_service = self.iso_auth
        auth_routes.auth_service = self.iso_auth

        self.mock_email = MockEmailProvider()
        set_email_provider(self.mock_email)

    def tearDown(self):
        yatra_routes.auth_service = self._orig_yatra_auth
        auth_routes.auth_service = self._orig_auth_svc
        gc.collect()
        self._tmpdir.cleanup()

    def _authenticate_user(self, email="devotee.one@example.com"):
        req = _make_request("POST", "/api/auth/request-otp")
        auth_routes.request_otp_endpoint(auth_routes.RequestOTPRequest(email=email))
        otp = self.mock_email.get_latest_otp_for(email)
        res = auth_routes.verify_otp_endpoint(
            auth_routes.VerifyOTPRequest(email=email, otp_code=otp),
            req,
            Response(),
        )
        token = res["session_token"]
        return token, res["user"]

    def test_auth_me_returns_display_name_and_email(self):
        token, user = self._authenticate_user("aarav.sharma@example.com")
        self.assertEqual(user["email"], "aarav.sharma@example.com")
        self.assertTrue(user.get("name"))

        me_res = auth_routes.get_current_user_endpoint(
            _make_request("GET", "/api/auth/me", headers={"Authorization": f"Bearer {token}"}),
            authorization=f"Bearer {token}",
        )
        self.assertTrue(me_res["authenticated"])
        self.assertEqual(me_res["user"]["email"], "aarav.sharma@example.com")
        self.assertEqual(me_res["user"]["name"], user["name"])

    def test_guest_authenticated_and_chat_itinerary_generation_parity(self):
        token, _user = self._authenticate_user("planner.user@example.com")

        # 1. Guest itinerary generation
        guest_req = itinerary_routes.GuestItineraryGenerateRequest(
            destination="Vaishno Devi",
            origin="New Delhi",
            duration_days=4,
            pax=2,
            budget=18000,
            sightseeing_places=["Ardhkuwari Cave", "Bhairon Temple"],
            language="en",
        )
        guest_res = itinerary_routes.generate_guest_itinerary(guest_req)
        guest_itin = guest_res["itinerary"]

        # 2. Authenticated itinerary generation
        saved_records = {}

        def _fake_upsert(user_id, title, itinerary_data, itinerary_id=None, source_key=None):
            rec = {
                "itinerary_id": itinerary_id or "itin-test-001",
                "user_id": user_id,
                "title": title,
                "itinerary": itinerary_data,
                "days": itinerary_data.get("days", []),
                "duration_days": itinerary_data.get("duration_days", 4),
            }
            saved_records[rec["itinerary_id"]] = rec
            return rec

        # Unauthenticated call must fail with 401
        auth_payload = itinerary_routes.AuthenticatedItineraryGenerateRequest(
            destination="Vaishno Devi",
            origin="New Delhi",
            duration_days=4,
            pax=2,
            budget=18000,
            sightseeing_places=["Ardhkuwari Cave", "Bhairon Temple"],
            language="en",
        )
        with self.assertRaises(HTTPException) as ctx:
            itinerary_routes.generate_authenticated_itinerary(
                auth_payload,
                _make_request("POST", "/api/itineraries/generate"),
            )
        self.assertEqual(ctx.exception.status_code, 401)

        with patch.object(itinerary_routes.itinerary_collab_service, "upsert_itinerary", side_effect=_fake_upsert):
            auth_res = itinerary_routes.generate_authenticated_itinerary(
                auth_payload,
                _make_request("POST", "/api/itineraries/generate", headers={"Authorization": f"Bearer {token}"}),
            )

        auth_itin = auth_res.get("generated_data") or auth_res["itinerary"]

        # 3. AI chat tool itinerary generation
        chat_res = central_agent.generate_itinerary_plan.invoke({
            "origin": "New Delhi",
            "duration_days": 4,
            "destinations": ["Ardhkuwari Cave", "Bhairon Temple"],
            "pace": "balanced",
            "mode": "train",
        })

        for label, payload in [("guest", guest_itin), ("authenticated", auth_itin), ("chat", chat_res)]:
            self.assertEqual(len(payload["days"]), 4, f"{label} should generate 4 days")
            for day in payload["days"]:
                self.assertGreaterEqual(len(day.get("activities", [])), 2, f"{label} day {day.get('day')} should contain rich multi-step activities")
            self.assertTrue(payload.get("transport_summary"), f"{label} missing transport_summary")
            self.assertTrue(payload.get("accommodation_summary"), f"{label} missing accommodation_summary")
            self.assertIsInstance(payload.get("budget_evaluation"), dict, f"{label} missing budget_evaluation")
            self.assertTrue(payload.get("sightseeing_places"), f"{label} missing sightseeing_places")
            self.assertTrue(payload.get("recommendations"), f"{label} missing recommendations")

    def test_booking_persistence_and_pdf_rbac_and_details(self):
        token_a, _user_a = self._authenticate_user("owner.a@example.com")
        token_b, _user_b = self._authenticate_user("other.b@example.com")

        save_req = auth_routes.SaveBookingRequest(
            booking_id="VD-RPA-889401",
            pax_count=2,
            slot_date="2026-12-20",
            category="Normal Darshan",
            slot_time="Morning (06:00 - 12:00)",
            transport_mode="Train",
            transport_info="Vande Bharat Express (New Delhi -> Katra)",
            hotel_name="Hotel Katra Grand",
            total_price=18500.0,
            origin="New Delhi",
            destination="Katra (Shri Mata Vaishno Devi)",
            start_date="2026-12-20",
            return_date="2026-12-23",
            duration=4,
            hotel_selected=True,
            transport_selected=True,
            own_vehicle=False,
            primary_contact={"name": "Meera Kapoor", "phone": "9876543210", "email": "owner.a@example.com"},
            pilgrims=[
                {"id": "p1", "full_name": "Meera Kapoor", "age": 34, "gender": "Female"},
                {"id": "p2", "full_name": "Rohan Kapoor", "age": 36, "gender": "Male"},
            ],
            receipt={
                "origin": "New Delhi",
                "destination": "Katra (Shri Mata Vaishno Devi)",
                "startDate": "2026-12-20",
                "returnDate": "2026-12-23",
                "durationDays": 4,
                "ascentMode": {"name": "New Tarakote Track"},
                "itemized": {
                    "transportTotal": 6400,
                    "hotelTotal": 7200,
                    "ascentTotal": 0,
                    "darshanTotal": 0,
                    "mealsEstimate": 2800,
                    "grandTotal": 18500,
                },
                "itinerary": {
                    "days": [
                        {"day": 1, "title": "Arrival in Katra", "activities": ["Board Vande Bharat Express"]},
                    ]
                },
            },
        )
        save_res = auth_routes.save_booking_endpoint(
            save_req,
            _make_request("POST", "/api/auth/save-booking", headers={"Authorization": f"Bearer {token_a}"}),
        )
        self.assertEqual(save_res["status"], "success")

        # User A fetches saved bookings and gets full metadata
        list_res = auth_routes.get_saved_bookings_endpoint(
            _make_request("GET", "/api/auth/saved-bookings", headers={"Authorization": f"Bearer {token_a}"})
        )
        self.assertEqual(len(list_res["bookings"]), 1)
        stored = list_res["bookings"][0]
        self.assertEqual(stored["booking_id"], "VD-RPA-889401")
        self.assertEqual(stored["origin"], "New Delhi")
        self.assertEqual(stored["return_date"], "2026-12-23")
        self.assertEqual(len(stored["pilgrims"]), 2)
        self.assertEqual(stored["pilgrims"][0]["full_name"], "Meera Kapoor")
        self.assertEqual(stored["receipt"]["itemized"]["grandTotal"], 18500)

        # Unauthenticated PDF request -> 401
        with self.assertRaises(HTTPException) as unauth_ctx:
            yatra_routes.download_booking_pdf_endpoint(
                "VD-RPA-889401",
                _make_request("GET", "/api/yatra/booking/VD-RPA-889401/pdf"),
            )
        self.assertEqual(unauth_ctx.exception.status_code, 401)

        # Wrong owner PDF request -> 404
        with self.assertRaises(HTTPException) as wrong_ctx:
            yatra_routes.download_booking_pdf_endpoint(
                "VD-RPA-889401",
                _make_request("GET", "/api/yatra/booking/VD-RPA-889401/pdf", headers={"Authorization": f"Bearer {token_b}"}),
            )
        self.assertEqual(wrong_ctx.exception.status_code, 404)

        # Authorized owner PDF request -> valid %PDF- with full details and academic notice
        pdf_resp = yatra_routes.download_booking_pdf_endpoint(
            "VD-RPA-889401",
            _make_request("GET", "/api/yatra/booking/VD-RPA-889401/pdf", headers={"Authorization": f"Bearer {token_a}"}),
        )
        self.assertEqual(pdf_resp.media_type, "application/pdf")
        pdf_bytes = pdf_resp.body
        self.assertTrue(pdf_bytes.startswith(b"%PDF-"))
        pdf_text = pdf_bytes.decode("latin-1", errors="ignore")
        self.assertIn("VD-RPA-889401", pdf_text)
        self.assertIn("Meera Kapoor", pdf_text)
        self.assertIn("Rohan Kapoor", pdf_text)
        self.assertIn("New Delhi", pdf_text)
        self.assertIn("NOT AN OFFICIAL SHRINE BOARD BOOKING", pdf_text)


if __name__ == "__main__":
    unittest.main()

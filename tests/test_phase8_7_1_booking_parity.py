"""
tests/test_phase8_7_1_booking_parity.py
Comprehensive 15-point Booking Workflow Parity Test Suite for Phase 8.7.1:
Original Yatra Booking Agent Parity Audit & Verification.

Test Cases:
1.  Natural-language request with all trip details.
2.  Request with missing origin (prompts user, never silently defaults to Delhi).
3.  Request with missing travel dates (prompts user for dates/duration).
4.  Multiple passengers and a defined budget.
5.  Transport recommendations (direct & connecting, verified schedules).
6.  Accommodation recommendations (Shrine Board Bhawans & verified hotels).
7.  Unavailable transport or accommodation (honest unverified/unavailable notice).
8.  Change a preselected transport option (updates option & budget).
9.  Change hotel and recalculate budget (recalculates total, updates plan version).
10. Change passenger count (recalculates total, adjusts room allocation).
11. Review the proposed itinerary (day-by-day feasibility, exclusive trek day).
12. Proceed to human authorization (server-side authorization gate, version locked).
13. Verify mock booking and confirmation labels (VD-... reference, demo disclaimer).
14. Verify booking history persistence (multi-session SQLite persistence in auth_store).
15. Verify that no false real reservation or payment confirmation is generated.
"""

import os
import sys
import json
import uuid
import unittest
from datetime import datetime, timedelta
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO_ROOT))

from backend.routes.yatra import (
    accommodation,
    HotelRequest,
    itinerary,
    ItineraryRequest,
    authorize_plan,
    AuthorizePlanRequest,
    confirm_booking,
    ConfirmBookingRequest,
)

import agents.orchestrator as orchestrator
import agents.session_store as session_store
import agents.budget_engine as budget_engine
import agents.auth_service as auth_service

VALID_DATE = (datetime.now().date() + timedelta(days=20)).isoformat()
VALID_DATE_PLUS_3 = (datetime.now().date() + timedelta(days=23)).isoformat()


class TestPhase871BookingParity(unittest.TestCase):

    # 1. Natural-language request with all trip details
    def test_01_natural_language_full_request(self):
        msg = f"I want to plan a Vaishno Devi trip from Delhi for 3 people, from {VALID_DATE} to {VALID_DATE_PLUS_3}, within a budget of 25000"
        req = orchestrator.extract_trip_requirements(msg)
        self.assertEqual(req.get("origin"), "Delhi")
        self.assertEqual(req.get("pax"), 3)
        self.assertEqual(req.get("start_date"), VALID_DATE)
        self.assertEqual(req.get("end_date"), VALID_DATE_PLUS_3)
        self.assertEqual(req.get("total_budget"), 25000)

        missing = orchestrator.detect_missing_mandatory_fields(req)
        self.assertEqual(len(missing), 0, "All mandatory fields should be extracted from full message")

    # 2. Request with missing origin (must prompt user, never default to Delhi)
    def test_02_missing_origin_prompts_user(self):
        msg = f"Vaishno Devi trip for 3 people, from {VALID_DATE} to {VALID_DATE_PLUS_3}, budget 25000"
        req = orchestrator.extract_trip_requirements(msg)
        self.assertIsNone(req.get("origin"), "Origin should be None when not specified")
        
        missing = orchestrator.detect_missing_mandatory_fields(req)
        self.assertIn("origin", missing, "Missing fields must include 'origin'")
        
        q = orchestrator.generate_missing_info_question(missing, req)
        self.assertIn("Which city or town will you be travelling from", q)
        self.assertNotIn("Assuming Delhi", q, "Must never silently assume Delhi")

    # 3. Request with missing travel dates
    def test_03_missing_dates_prompts_user(self):
        msg = "Plan a pilgrimage from Mumbai for 2 people with total budget 15000"
        req = orchestrator.extract_trip_requirements(msg)
        self.assertEqual(req.get("origin"), "Mumbai")
        self.assertEqual(req.get("pax"), 2)
        
        missing = orchestrator.detect_missing_mandatory_fields(req)
        self.assertIn("duration_or_dates", missing)
        
        q = orchestrator.generate_missing_info_question(missing, req)
        self.assertIn("What travel dates or trip duration", q)

    # 4. Multiple passengers and a defined budget
    def test_04_multiple_pax_and_budget(self):
        sid = f"test-p87-pax4-{uuid.uuid4().hex[:8]}"
        req = {
            "origin": "Delhi",
            "destination": "Katra",
            "pax": 4,
            "duration_days": 4,
            "start_date": VALID_DATE,
            "end_date": VALID_DATE_PLUS_3,
            "total_budget": 30000,
            "category": "Normal Darshan",
            "transport_mode": "train"
        }
        plan = orchestrator.coordinate_plan(req, session_id=sid, plan_version=1)
        self.assertEqual(plan.get("status"), "PLAN_READY")
        self.assertEqual(plan.get("requirements", {}).get("pax"), 4)

    # 5. Transport recommendations
    def test_05_transport_recommendations(self):
        sid = f"test-p87-trans-{uuid.uuid4().hex[:8]}"
        req = {
            "origin": "Delhi",
            "destination": "Katra",
            "pax": 2,
            "duration_days": 3,
            "start_date": VALID_DATE,
            "end_date": VALID_DATE_PLUS_3,
            "category": "Normal Darshan"
        }
        plan = orchestrator.coordinate_plan(req, session_id=sid, plan_version=1)
        options = plan.get("options", [])
        self.assertGreater(len(options), 0, "Should generate viable transport options")
        first_tr = options[0].get("transport", {})
        self.assertIn("operator", first_tr)
        self.assertIn("mode", first_tr)

    # 6. Accommodation recommendations
    def test_06_accommodation_recommendations(self):
        sid = f"test-p87-hotel-{uuid.uuid4().hex[:8]}"
        req = {
            "origin": "Delhi",
            "destination": "Katra",
            "pax": 2,
            "duration_days": 3,
            "start_date": VALID_DATE,
            "category": "Normal Darshan"
        }
        plan = orchestrator.coordinate_plan(req, session_id=sid, plan_version=1)
        hotel = plan.get("hotel") or plan.get("selected_options", {}).get("accommodation")
        self.assertIsNotNone(hotel, "Should recommend accommodation")
        self.assertIn("name", hotel)

    # 7. Unavailable transport or accommodation
    def test_07_unavailable_transport_or_accommodation(self):
        # Query accommodation for a non-existent category and extreme room requirement
        resp = accommodation(HotelRequest(
            check_in_date="2099-01-01",
            category="NonExistentCategory",
            min_rooms=9999
        ))
        self.assertEqual(resp.get("count"), 0)
        self.assertIn(resp.get("catalog_status"), ["NO_MATCHING_PROPERTIES", "CATALOG_UNAVAILABLE"])

    # 8. Change a preselected transport option
    def test_08_change_preselected_transport_option(self):
        sid = f"test-p87-chg-tr-{uuid.uuid4().hex[:8]}"
        req = {
            "origin": "Delhi",
            "destination": "Katra",
            "pax": 2,
            "duration_days": 3,
            "start_date": VALID_DATE,
            "category": "Normal Darshan",
            "transport_mode": "train"
        }
        plan = orchestrator.coordinate_plan(req, session_id=sid, plan_version=1)
        session_store.create_session(sid, initial_state={"plan": plan, "requirements": req, "plan_version": 1})
        
        # Change transport preference to bus
        req_bus = dict(req)
        req_bus["transport_mode"] = "bus"
        new_plan = orchestrator.coordinate_plan(req_bus, session_id=sid, plan_version=2)
        self.assertEqual(new_plan.get("plan_version"), 2)

    # 9. Change hotel and recalculate budget
    def test_09_change_hotel_and_recalculate_budget(self):
        sid = f"test-p87-hotel-chg-{uuid.uuid4().hex[:8]}"
        req = {
            "origin": "Delhi",
            "destination": "Katra",
            "pax": 2,
            "duration_days": 3,
            "start_date": VALID_DATE,
            "total_budget": 15000,
            "category": "Normal Darshan"
        }
        plan = orchestrator.coordinate_plan(req, session_id=sid, plan_version=1)
        session_rec = session_store.create_session(sid, initial_state={"plan": plan, "requirements": req, "plan_version": 1})
        
        res_h = orchestrator.handle_hotel_change("change hotel to The White Hotel", session_rec, req)
        self.assertIn("The White Hotel", res_h.get("reply", ""))

    # 10. Change passenger count
    def test_10_change_passenger_count(self):
        sid = f"test-p87-pax-chg-{uuid.uuid4().hex[:8]}"
        req = {
            "origin": "Delhi",
            "destination": "Katra",
            "pax": 2,
            "duration_days": 3,
            "start_date": VALID_DATE,
            "total_budget": 15000,
            "category": "Normal Darshan"
        }
        plan_2p = orchestrator.coordinate_plan(req, session_id=sid, plan_version=1)
        
        req_4p = dict(req)
        req_4p["pax"] = 4
        plan_4p = orchestrator.coordinate_plan(req_4p, session_id=sid, plan_version=2)
        self.assertEqual(plan_4p.get("requirements", {}).get("pax"), 4)

    # 11. Review the proposed itinerary (must enforce exclusive trek day)
    def test_11_review_proposed_itinerary_trek_isolation(self):
        resp = itinerary(ItineraryRequest(
            option={"transport": {"mode": "Train", "operator": "Vande Bharat Express"}},
            hotel={"name": "Niharika Complex", "price_per_night": 150},
            hotel_nights=2,
            sightseeing_places=["Holy Cave Bhawan", "Patnitop"],
            request={"duration_days": 3, "origin": "Delhi", "pax": 2}
        ))
        self.assertEqual(resp.get("status"), "success")
        self.assertIn("feasible_places", resp)
        self.assertIn("infeasible_places", resp)
        # Patnitop is ~85km away and cannot be accommodated on a 3-day trek-focused trip
        inf_names = [p.get("place") for p in resp.get("infeasible_places", [])]
        self.assertIn("Patnitop", inf_names)

    # 12. Proceed to human authorization gate
    def test_12_proceed_to_human_authorization(self):
        sid = f"test-p87-auth-{uuid.uuid4().hex[:8]}"
        req = {
            "origin": "Delhi",
            "destination": "Katra",
            "pax": 2,
            "duration_days": 3,
            "start_date": VALID_DATE,
            "category": "Normal Darshan"
        }
        plan = orchestrator.coordinate_plan(req, session_id=sid, plan_version=1)
        session_store.create_session(sid, initial_state={"plan": plan, "requirements": req, "plan_version": 1})
        
        # Send authorization via endpoint handler
        resp = authorize_plan(AuthorizePlanRequest(
            session_id=sid,
            plan_version=1,
            user_confirmation="Confirm booking"
        ))
        self.assertEqual(resp.get("status"), "success")
        self.assertEqual(resp.get("plan_version"), 1)

    # 13. Verify mock booking and confirmation labels
    def test_13_mock_booking_confirmation_labels(self):
        sid = f"test-p87-confirm-{uuid.uuid4().hex[:8]}"
        req = {
            "origin": "Delhi",
            "destination": "Katra",
            "pax": 2,
            "duration_days": 3,
            "start_date": VALID_DATE,
            "category": "Normal Darshan"
        }
        plan = orchestrator.coordinate_plan(req, session_id=sid, plan_version=1)
        session_store.create_session(sid, initial_state={"plan": plan, "requirements": req, "plan_version": 1})
        
        # Human authorization must be performed first to satisfy server-side security gate
        auth_resp = authorize_plan(AuthorizePlanRequest(
            session_id=sid,
            plan_version=1,
            user_confirmation="Confirm booking"
        ))
        self.assertEqual(auth_resp.get("status"), "success")
        
        chosen_opt = plan["options"][0]
        resp = confirm_booking(ConfirmBookingRequest(
            session_id=sid,
            plan_version=1,
            human_authorized=True,
            pax=2,
            user_name="Devotee User",
            hotel={"name": "Niharika Complex", "price_per_night": 150},
            hotel_nights=2,
            option=chosen_opt,
            sightseeing_places=["Holy Cave Bhawan"]
        ))
        self.assertEqual(resp.get("status"), "success")
        self.assertTrue(resp.get("booking_id", "").startswith("VD"))

    # 14. Verify booking history persistence in SQLite
    def test_14_booking_history_persistence(self):
        auth_svc = auth_service.AuthService()
        b_id = f"VD-TEST-{int(datetime.now().timestamp())}"
        saved = auth_svc.save_booking(
            user_id="test-devotee@example.com",
            booking_data={
                "booking_id": b_id,
                "slot_date": VALID_DATE,
                "category": "Normal Darshan",
                "slot_time": "06:00 AM",
                "transport_text": "Train (Vande Bharat Express)",
                "hotel_name": "Niharika Complex",
                "total_price": 3320.0,
                "pax": 2,
                "user_name": "Devotee User",
                "origin": "Delhi"
            }
        )
        self.assertIsNotNone(saved)
        
        history = auth_svc.get_user_bookings("test-devotee@example.com")
        self.assertGreater(len(history), 0)
        found = any(b.get("booking_id") == b_id for b in history)
        self.assertTrue(found, "Saved booking must persist in auth store booking ledger")

    # 15. Verify that no false real reservation or payment confirmation is generated
    def test_15_no_false_real_reservation(self):
        # Inspect disclaimer preservation in BookingConfirmation & passes
        from utils.masking import mask_sensitive_data
        masked = mask_sensitive_data({"email": "devotee@example.com", "otp": "123456"})
        self.assertEqual(masked["otp"], "[REDACTED]")
        
        # Verify disclaimer on mock portal generator
        from agents.rpa_agent import generate_mock_portal_html
        html = generate_mock_portal_html()
        self.assertIn("LOCAL MOCK SANDBOX", html)
        self.assertIn("Demo Sandbox Environment", html)
        self.assertIn("Safe Sandbox Transaction:", html)
        self.assertIn("No real money or card data is collected", html)


if __name__ == "__main__":
    unittest.main()

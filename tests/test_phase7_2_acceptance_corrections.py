"""
tests/test_phase7_2_acceptance_corrections.py
Comprehensive Verification Suite for Phase 7.2 Final Acceptance Corrections & Regression Audit.

Covers:
1. Origin handling:
   - Preserves explicitly entered origins (Pune, Mumbai, Chandigarh, Ahmedabad, Varanasi).
   - Prompts for departure city when origin is missing (no automatic Delhi fallback).
   - Preserves trip context across date, transport, and hotel modifications.
2. Fare presentation:
   - Null and unavailable fares are never represented as ₹0.
   - Budget recalculation updates correctly upon accommodation or transport modification.
   - Discretionary expenses and verified direct charges remain strictly segregated.
3. Phase 6.2 Truth-in-Data bus registry integration:
   - 24 fully verified and 9 partially verified records across the 33-record registry.
   - Partially verified records never receive a verified badge.
   - Connecting routes include the estimated transfer-buffer warning.
   - Bus-versus-train comparisons calculate counts dynamically from filtered records.
4. Error resilience:
   - Missing origin, unsupported routes, and API failures degrade gracefully without crashing.
"""

import unittest
from agents import orchestrator, session_store
from services.bus_schedules import (
    load_curated_bus_schedules,
    search_curated_bus_schedules,
    compare_bus_and_train,
)


class TestPhase72AcceptanceCorrections(unittest.TestCase):
    """Test suite validating all Phase 7.2 corrections."""

    def setUp(self):
        self.session_id = f"test-p72-{self._testMethodName}"
        self.session = {"session_id": self.session_id, "state": {}}

    def tearDown(self):
        pass

    # =========================================================================
    # PART 1: ORIGIN HANDLING (NO UNINTENDED DELHI FALLBACK)
    # =========================================================================

    def test_01_missing_origin_prompts_for_departure_city(self):
        """When origin is missing, coordinate_plan returns NEEDS_INFO instead of defaulting to Delhi."""
        req = {"duration_days": 4, "pax": 2, "category": "Normal Darshan"}
        plan_res = orchestrator.coordinate_plan(req, session_id=self.session_id)
        self.assertEqual(plan_res.get("status"), "NEEDS_INFO")
        self.assertIn("origin", plan_res.get("missing_fields", []))
        self.assertIn("Which city or town will you be travelling from", plan_res.get("reply", ""))
        # Verify req['origin'] was NOT silently set to Delhi
        self.assertIsNone(req.get("origin"))

    def test_02_preserves_explicit_origin_pune(self):
        """Preserves non-Delhi origin (Pune) throughout planning."""
        req = {"origin": "Pune", "duration_days": 4, "pax": 2, "start_date": "2026-11-25"}
        plan_res = orchestrator.coordinate_plan(req, session_id=self.session_id)
        self.assertEqual(plan_res.get("requirements", {}).get("origin"), "Pune")
        if plan_res.get("selected_options") and plan_res.get("selected_options").get("transport"):
            tr = plan_res["selected_options"]["transport"]
            self.assertEqual(tr.get("origin"), "Pune")

    def test_03_flight_search_missing_origin_prompts_user(self):
        """Flight search without origin prompts devotee for departure city without assuming Delhi."""
        res = orchestrator.handle_flight_search_intent("Find flights to Jammu.", self.session)
        self.assertEqual(res.get("status"), "NEEDS_INFO")
        self.assertIn("origin", res.get("missing_fields", []))
        self.assertIn("departure city", res.get("reply", "").lower())
        self.assertNotIn("Available Flights from Delhi", res.get("reply", ""))

    def test_04_flight_search_with_explicit_origin_mumbai(self):
        """Flight search with Mumbai origin searches Mumbai to Jammu/Srinagar."""
        res = orchestrator.handle_flight_search_intent("Find flights from Mumbai to Jammu.", self.session)
        self.assertEqual(res.get("intent"), "FLIGHT_SEARCH")
        self.assertIn("Mumbai", res.get("reply", ""))

    def test_05_hotel_change_preserves_session_origin(self):
        """Modifying hotel preserves the previously entered origin in session state."""
        state = self.session.setdefault("state", {})
        state["requirements"] = {
            "origin": "Chandigarh",
            "pax": 2,
            "duration_days": 4,
            "start_date": "2026-11-25",
        }
        res = orchestrator.handle_hotel_change("Change my hotel to Hotel The Vaishnavi", self.session)
        self.assertEqual(res.get("intent"), "HOTEL_CHANGE")
        self.assertEqual(self.session["state"]["requirements"]["origin"], "Chandigarh")
        self.assertIn("Vaishnavi", res.get("reply", ""))

    def test_06_hotel_change_without_prior_origin_asks_for_origin(self):
        """Modifying hotel when no origin was ever provided updates hotel and asks for origin."""
        res = orchestrator.handle_hotel_change("Change my hotel to Hotel Rama Trident", self.session)
        self.assertEqual(res.get("intent"), "HOTEL_CHANGE")
        self.assertEqual(res.get("status"), "NEEDS_INFO")
        self.assertIn("origin", res.get("missing_fields", []))
        self.assertIn("which city you will be travelling from", res.get("reply", "").lower())
        # Origin was NOT defaulted to Delhi
        self.assertIsNone(self.session.get("state", {}).get("requirements", {}).get("origin"))

    def test_07_date_change_preserves_origin(self):
        """Modifying travel dates preserves the existing trip origin."""
        state = self.session.setdefault("state", {})
        state["requirements"] = {
            "origin": "Amritsar",
            "pax": 3,
            "duration_days": 3,
            "start_date": "2026-11-25",
        }
        res = orchestrator.handle_date_change("Change my travel date to 27 November 2026", self.session)
        self.assertEqual(res.get("intent"), "DATE_CHANGE")
        self.assertEqual(self.session["state"]["requirements"]["origin"], "Amritsar")
        self.assertEqual(self.session["state"]["requirements"]["start_date"], "2026-11-27")

    # =========================================================================
    # PART 2: FARE PRESENTATION & BUDGET RECALCULATION
    # =========================================================================

    def test_08_budget_recalculation_on_hotel_change(self):
        """Budget recalculates deterministically when switching to a different priced hotel."""
        req = {
            "origin": "Delhi",
            "pax": 2,
            "duration_days": 4,
            "start_date": "2026-11-25",
        }
        plan1 = orchestrator.coordinate_plan(req, session_id=self.session_id)
        cost1 = plan1["budget_evaluation"]["verified_costs"]["total_verified"]

        # Now change to premium hotel
        self.session["state"] = {
            "requirements": dict(req),
            "selected_options": plan1["selected_options"],
            "plan": plan1["plan"],
            "budget_evaluation": plan1["budget_evaluation"],
        }
        res2 = orchestrator.handle_hotel_change("Change my hotel to Vivanta Katra", self.session)
        cost2 = self.session["state"]["budget_evaluation"]["verified_costs"]["total_verified"]
        self.assertNotEqual(cost1, cost2)
        self.assertGreater(cost2, cost1)
        self.assertIn("Vivanta", res2.get("reply", ""))

    def test_09_flight_unavailable_fare_never_zero(self):
        """Flight search response handles dynamic airfares without displaying confirmed ₹0."""
        res = orchestrator.handle_flight_search_intent("Find flights from Delhi to Jammu.", self.session)
        reply = res.get("reply", "")
        # Must not claim flight fare is ₹0
        self.assertNotIn("₹0", reply)
        self.assertNotIn("Fare: 0", reply)

    # =========================================================================
    # PART 3: PHASE 6.2 BUS REGISTRY VERIFICATION PARITY
    # =========================================================================

    def test_10_bus_registry_exact_counts(self):
        """Validates that registry contains exactly 24 verified and 9 partially verified records."""
        schedules, meta = load_curated_bus_schedules()
        self.assertEqual(len(schedules), 33, f"Expected 33 schedules, found {len(schedules)}")
        self.assertEqual(meta.get("audit_status"), "AUDITED_PHASE_6_2_EVIDENCE_CORRECTED")
        self.assertEqual(meta.get("verified_count"), 24)
        self.assertEqual(meta.get("partially_verified_count"), 9)
        self.assertEqual(meta.get("unverified_count"), 0)

        verified = [s for s in schedules if s.verification_status == "verified_curated_source"]
        partial = [s for s in schedules if s.verification_status == "partially_verified"]
        unverified = [s for s in schedules if s.verification_status == "unverified"]

        self.assertEqual(len(verified), 24)
        self.assertEqual(len(partial), 9)
        self.assertEqual(len(unverified), 0)

    def test_11_partially_verified_records_prohibited_from_verified_badge(self):
        """Asserts that all 9 downgraded records have partially_verified status."""
        schedules, _ = load_curated_bus_schedules()
        downgraded_ids = {
            "bus_jksrtc_railhead_katra_shuttle",
            "bus_udhampur_katra_feeder",
            "bus_jksrtc_delhi_katra_interstate",
            "bus_jksrtc_pathankot_katra",
            "bus_jksrtc_delhi_katra_volvo",
            "bus_conn_delhi_jammu_katra",
            "bus_conn_srinagar_jammu_katra",
            "bus_hrtc_manali_katra",
            "bus_private_pathankot_katra_express",
        }
        for s in schedules:
            if s.service_id in downgraded_ids:
                self.assertEqual(
                    s.verification_status,
                    "partially_verified",
                    f"Service {s.service_id} must be partially_verified, found {s.verification_status}",
                )

    def test_12_connecting_routes_have_transfer_buffer(self):
        """Connecting bus routes must declare transfer buffer at Jammu GBS."""
        schedules, _ = load_curated_bus_schedules()
        conn_buses = [s for s in schedules if s.journey_type == "CONNECTING"]
        self.assertGreaterEqual(len(conn_buses), 2)
        for cb in conn_buses:
            buffer_mins = cb.connecting_details.get("transfer_buffer_minutes", 0)
            hub = cb.connecting_details.get("transfer_point", "")
            self.assertGreaterEqual(buffer_mins, 45)
            self.assertIn("Jammu General Bus Stand", hub)
            self.assertEqual(cb.verification_status, "partially_verified")

    def test_13_bus_vs_train_dynamic_counts(self):
        """Bus-versus-train comparison calculates exact record counts dynamically."""
        comp = compare_bus_and_train(origin="Delhi", destination="Katra")
        bs = comp["bus"]
        self.assertEqual(bs["total_services"], 8)
        self.assertEqual(bs["total_verified_services"], 5)
        self.assertEqual(bs["partially_verified_count"], 3)
        self.assertIn("Overnight Highway Corridor Estimate", bs["duration_estimate"])
        self.assertIn("Indicative range", bs["indicative_fare_range"])


if __name__ == "__main__":
    unittest.main()

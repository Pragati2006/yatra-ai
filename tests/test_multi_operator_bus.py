"""
tests/test_multi_operator_bus.py
Verification suite for Multi-Operator Bus Discovery for Katra (Phase 6).

Covers:
1. Source verification & multi-operator dataset integrity (JKRTC, HRTC, PRTC, Laxmi Holidays, Zingbus, FlixBus, IntrCity, Ram Dalal).
2. Government vs. private operator classification.
3. Multi-corridor coverage (Delhi, Chandigarh, Amritsar, Pathankot, Jammu, Srinagar to Katra).
4. Direct vs. connecting route separation and transfer buffer validation.
5. Bus filtering (operator_type, bus_type, direct_only, cheapest).
6. Train vs. bus comparative analysis.
7. Conversational intent detection and response generation across all required queries.
8. Trip planner integration and session budget update upon bus selection change.
"""

import unittest
from services.bus_schedules import (
    load_curated_bus_schedules,
    search_curated_bus_schedules,
    get_cheapest_bus,
    get_direct_buses,
    get_connecting_buses,
    compare_bus_and_train,
)
from agents.conversation_agent import detect_intent
from agents.orchestrator import (
    handle_bus_search_intent,
    handle_transport_change,
    coordinate_plan,
)


class TestMultiOperatorBusDiscovery(unittest.TestCase):
    """Test suite for Phase 6 Multi-Operator Bus Discovery System."""

    def test_01_dataset_integrity_and_operator_classification(self):
        """Verifies multi-operator dataset loads with both government and private operators and exact Phase 6.1 verification status."""
        schedules, meta = load_curated_bus_schedules()
        self.assertEqual(len(schedules), 33, f"Expected exactly 33 schedules, got {len(schedules)}")

        gov_buses = [s for s in schedules if s.operator_type == "government"]
        pvt_buses = [s for s in schedules if s.operator_type == "private"]

        self.assertEqual(len(gov_buses), 22, f"Expected 22 government schedules, got {len(gov_buses)}")
        self.assertEqual(len(pvt_buses), 11, f"Expected 11 private schedules, got {len(pvt_buses)}")

        # Verify exact Phase 6.2 verification counts (24 fully verified, 9 partially verified)
        verified_buses = [s for s in schedules if s.verification_status == "verified_curated_source"]
        partial_buses = [s for s in schedules if s.verification_status == "partially_verified"]
        unverified_buses = [s for s in schedules if s.verification_status == "unverified"]

        self.assertEqual(len(verified_buses), 24, f"Expected 24 fully verified, got {len(verified_buses)}")
        self.assertEqual(len(partial_buses), 9, f"Expected 9 partially verified, got {len(partial_buses)}")
        self.assertEqual(len(unverified_buses), 0, f"Expected 0 unverified, got {len(unverified_buses)}")

        # Verify specific partially verified services
        partial_ids = {s.service_id for s in partial_buses}
        expected_partials = {
            "bus_hrtc_manali_katra",
            "bus_private_pathankot_katra_express",
            "bus_jksrtc_delhi_katra_interstate",
            "bus_jksrtc_delhi_katra_volvo",
            "bus_jksrtc_pathankot_katra",
            "bus_jksrtc_railhead_katra_shuttle",
            "bus_udhampur_katra_feeder",
            "bus_conn_delhi_jammu_katra",
            "bus_conn_srinagar_jammu_katra",
        }
        for pid in expected_partials:
            self.assertIn(pid, partial_ids, f"Expected {pid} to be classified as partially verified in Phase 6.2")

        # Verify key operators present
        operators = set(s.operator_name for s in schedules)
        expected_operators = [
            "JKRTC", "HRTC", "PRTC", "Laxmi Holidays", "Zingbus", "FlixBus", "IntrCity", "Ram Dalal"
        ]
        for exp in expected_operators:
            matched = any(exp.lower() in op.lower() for op in operators)
            self.assertTrue(matched, f"Expected operator containing '{exp}' in dataset")

        # Verify mandatory multi-operator schema fields & deep URL provenance
        for s in schedules:
            self.assertIsNotNone(s.service_id)
            self.assertIn(s.operator_type, ("government", "private"))
            self.assertIsInstance(s.boarding_points, list)
            self.assertGreater(len(s.boarding_points), 0, f"Empty boarding_points for {s.service_id}")
            self.assertIsInstance(s.dropping_points, list)
            self.assertGreater(len(s.dropping_points), 0, f"Empty dropping_points for {s.service_id}")
            self.assertIn(s.journey_type, ("DIRECT", "CONNECTING", "LOCAL_REGIONAL"))

            # Provenance fail-closed fields
            self.assertTrue(s.source_circular_reference, f"Missing circular reference for {s.service_id}")
            self.assertTrue(s.source_url, f"Missing source_url for {s.service_id}")
            self.assertTrue(s.source_name, f"Missing source_name for {s.service_id}")
            self.assertTrue(s.verified_by, f"Missing verified_by for {s.service_id}")
            self.assertTrue(s.verified_at, f"Missing verified_at for {s.service_id}")

            if s.journey_type == "CONNECTING":
                self.assertIsNotNone(s.connecting_details, f"Missing connecting_details for {s.service_id}")
                self.assertIn("transfer_point", s.connecting_details)
                self.assertIn("transfer_buffer_minutes", s.connecting_details)
                self.assertIn("leg1", s.connecting_details)
                self.assertIn("leg2", s.connecting_details)

    def test_02_origin_corridor_coverage(self):
        """Verifies direct and connecting corridors to Katra from all key pilgrim hubs."""
        corridors = ["Delhi", "Chandigarh", "Amritsar", "Pathankot", "Jammu"]
        for origin in corridors:
            schedules, meta = search_curated_bus_schedules(origin=origin, destination="Katra")
            self.assertGreater(len(schedules), 0, f"No bus schedules found for {origin} -> Katra")
            # Verify both private and government buses exist on major interstate corridors
            if origin in ("Delhi", "Chandigarh", "Amritsar"):
                types = set(s.operator_type for s in schedules)
                self.assertIn("government", types, f"Missing government buses for {origin}")
                self.assertIn("private", types, f"Missing private buses for {origin}")

    def test_03_direct_vs_connecting_separation(self):
        """Verifies connecting services are never presented as direct buses."""
        # Connecting from Delhi
        conn_buses = get_connecting_buses(origin="Delhi", destination="Katra")
        self.assertGreaterEqual(len(conn_buses), 1)
        for cb in conn_buses:
            self.assertEqual(cb.journey_type, "CONNECTING")
            self.assertIn("transfer_point", cb.connecting_details)
            self.assertEqual(cb.connecting_details["transfer_buffer_minutes"], 60)
            self.assertIn("leg1", cb.connecting_details)
            self.assertIn("leg2", cb.connecting_details)

        # Direct only filter must exclude connecting routes
        direct_buses = get_direct_buses(origin="Delhi", destination="Katra")
        for db in direct_buses:
            self.assertEqual(db.journey_type, "DIRECT")
            self.assertNotEqual(db.service_id, "bus_conn_delhi_jammu_katra")

    def test_04_filtering_by_operator_type_and_bus_type(self):
        """Verifies filtering by government vs private and sleeper vs seater."""
        # Private only from Delhi
        pvt_buses, _ = search_curated_bus_schedules(origin="Delhi", destination="Katra", operator_type="private")
        self.assertGreater(len(pvt_buses), 0)
        self.assertTrue(all(s.operator_type == "private" for s in pvt_buses))

        # Government only from Delhi
        gov_buses, _ = search_curated_bus_schedules(origin="Delhi", destination="Katra", operator_type="government")
        self.assertGreater(len(gov_buses), 0)
        self.assertTrue(all(s.operator_type == "government" for s in gov_buses))

        # AC Sleeper filter
        sleeper_buses, _ = search_curated_bus_schedules(origin="Delhi", destination="Katra", bus_type="sleeper")
        self.assertGreater(len(sleeper_buses), 0)
        for sb in sleeper_buses:
            combined = f"{sb.bus_type} {sb.service_type}".lower()
            self.assertIn("sleeper", combined)

    def test_05_cheapest_bus_discovery(self):
        """Verifies cheapest bus query returns lowest fare service."""
        ch_bus = get_cheapest_bus(origin="Delhi", destination="Katra")
        self.assertIsNotNone(ch_bus)
        self.assertLessEqual(ch_bus.indicative_fare_min, 500, "Cheapest bus from Delhi should be an ordinary/semi-deluxe under ₹500")

    def test_06_bus_and_train_comparative_analysis(self):
        """Verifies train vs bus comparative analysis structure and data."""
        comp = compare_bus_and_train(origin="Delhi", destination="Katra")
        self.assertIn("train", comp)
        self.assertIn("bus", comp)
        self.assertIn("recommendation", comp)

        train_info = comp["train"]
        self.assertIn("Vande Bharat", train_info["flagship"])
        self.assertIn("irctc", train_info["booking_portal"])

        bus_info = comp["bus"]
        self.assertGreaterEqual(bus_info["total_verified_services"], 5)
        self.assertEqual(bus_info["total_services"], 8)
        self.assertGreater(bus_info["government_count"], 0)
        self.assertGreater(bus_info["private_count"], 0)
        self.assertIn("Laxmi Holidays", bus_info["private_operators"])
        self.assertIn("JKRTC", bus_info["government_operators"])
        self.assertIn("duration_estimate", bus_info)
        self.assertIn("indicative_fare_range", bus_info)

    def test_07_conversational_queries_intent_and_reply(self):
        """Tests natural chat queries for intent classification and rich response generation across all required Phase 6.1 corridors."""
        test_cases = [
            ("Show all buses from Delhi to Katra", "BUS_SEARCH", ["Multi-Operator Bus Transport", "Delhi", "Katra", "Fleet Composition"]),
            ("Show private buses from Delhi to Katra", "BUS_SEARCH", ["verified private bus fleet operators only", "Laxmi Holidays", "Zingbus"]),
            ("Show government buses from Delhi to Katra", "BUS_SEARCH", ["verified government & state transport undertakings only", "JKRTC"]),
            ("Show AC sleeper buses", "BUS_SEARCH", ["Filtered by category: SLEEPER buses", "Laxmi Holidays"]),
            ("Show direct buses only", "BUS_SEARCH", ["Displaying direct non-stop through buses only"]),
            ("Show connecting buses via Jammu", "BUS_SEARCH", ["Displaying verified connecting routes via Jammu General Bus Stand", "Official Transfer Buffer"]),
            ("Show buses from Chandigarh to Katra", "BUS_SEARCH", ["Chandigarh → Katra", "HRTC", "Zingbus"]),
            ("Show buses from Amritsar to Katra", "BUS_SEARCH", ["Amritsar → Katra", "PRTC / Punbus", "Laxmi Holidays"]),
            ("Which is the cheapest verified option?", "BUS_SEARCH", ["Cheapest Bus Found", "Lowest Indicative Tariff"]),
            ("Compare bus and train travel", "BUS_SEARCH", ["Comparative Analysis", "Vande Bharat", "Laxmi Holidays", "Northern Railway", "IRCTC"]),
        ]

        session = {"session_id": "test-session-multi-bus", "state": {"requirements": {"origin": "Delhi", "pax": 2}}}

        for query, exp_intent, exp_keywords in test_cases:
            detected = detect_intent(query)
            self.assertEqual(detected, exp_intent, f"Query '{query}' expected intent '{exp_intent}', got '{detected}'")

            res = handle_bus_search_intent(query, session)
            self.assertEqual(res["status"], "SUCCESS")
            reply = res["reply"]
            for kw in exp_keywords:
                self.assertIn(kw.lower(), reply.lower(), f"Expected keyword '{kw}' in reply for query '{query}'")

    def test_08_trip_planner_bus_selection_and_budget_update(self):
        """Verifies user can change selected bus to private operator without losing state."""
        session = {
            "session_id": "test-session-bus-select",
            "state": {
                "requirements": {
                    "origin": "Delhi",
                    "pax": 2,
                    "duration_days": 4,
                    "mode": "train",
                }
            }
        }

        # 1. Switch to Laxmi Holidays
        res = handle_transport_change("Change my selected bus to Laxmi Holidays", session)
        self.assertEqual(res["intent"], "TRANSPORT_CHANGE")
        sel_tr = res.get("selected_options", {}).get("transport") or {}
        self.assertEqual(sel_tr.get("mode"), "bus")
        self.assertIn("Laxmi Holidays", sel_tr.get("operator"))
        self.assertIn("Volvo 9600", sel_tr.get("name"))
        self.assertIn("https://www.laxmiholidays.com/", res["reply"])
        self.assertIn("ISBT Kashmiri Gate", res["reply"])

        # 2. Switch to Zingbus
        res2 = handle_transport_change("Choose the Zingbus option", session)
        self.assertEqual(res2["intent"], "TRANSPORT_CHANGE")
        sel_tr2 = res2.get("selected_options", {}).get("transport") or {}
        self.assertEqual(sel_tr2.get("mode"), "bus")
        self.assertIn("Zingbus", sel_tr2.get("operator"))
        self.assertIn("BharatBenz", sel_tr2.get("name"))
        self.assertIn("https://www.zingbus.com/", res2["reply"])
        self.assertIn("Majnu Ka Tila", res2["reply"])

    def test_09_unsupported_records_cannot_be_promoted_by_string_injection(self):
        """Verifies Phase 6.2 anti-promotion guardrails:
        1. A record cannot be promoted to verified merely by adding a URL or circular-reference string.
        2. Domain-only URLs without route-specific paths are capped at partially_verified.
        3. JKRTC timetables showing Jammu-Delhi cannot be used as direct Delhi-Katra evidence.
        4. Connecting multi-leg journeys with transfer buffers are capped at partially_verified.
        5. Records with unverified timetables cannot claim verified_curated_source.
        """
        import tempfile
        import json
        from services.bus_schedules import load_curated_bus_schedules

        # Test case A: Domain-only URL injection on a fake verified claim
        fake_payload_a = {
            "metadata": {"version": "test"},
            "schedules": [
                {
                    "service_id": "bus_fake_domain_injection",
                    "operator_name": "Test Operator",
                    "service_type": "STAGE_CARRIAGE",
                    "origin_city": "Jammu",
                    "destination_city": "Katra",
                    "origin_bus_stand": "Jammu Stand",
                    "destination_bus_stand": "Katra Stand",
                    "verification_status": "verified_curated_source",
                    "source_name": "Fake Source",
                    "source_url": "https://example.gov.in/",
                    "source_circular_reference": "Arbitrary Order No. 999",
                    "verified_by": "Curator",
                    "verified_at": "2026-11-19T00:00:00Z",
                    "boarding_points": ["Jammu Stand"],
                    "dropping_points": ["Katra Stand"],
                }
            ]
        }
        with tempfile.NamedTemporaryFile(mode="w+", delete=False, suffix=".json", encoding="utf-8") as tf:
            json.dump(fake_payload_a, tf)
            tf.flush()
            loaded, _ = load_curated_bus_schedules(file_path=tf.name, force_reload=True)
            self.assertEqual(len(loaded), 1)
            self.assertEqual(
                loaded[0].verification_status,
                "partially_verified",
                "Domain-only URL without route-specific path must NOT be promoted to verified_curated_source",
            )

        # Test case B: JKRTC direct Delhi-Katra claim injection
        fake_payload_b = {
            "metadata": {"version": "test"},
            "schedules": [
                {
                    "service_id": "bus_fake_jkrtc_delhi_katra",
                    "operator_name": "JKRTC Interstate Division",
                    "service_type": "INTERSTATE_SCHEDULED_WINDOW",
                    "journey_type": "DIRECT",
                    "origin_city": "Delhi",
                    "destination_city": "Katra",
                    "origin_bus_stand": "Delhi ISBT",
                    "destination_bus_stand": "Katra Stand",
                    "verification_status": "verified_curated_source",
                    "source_name": "JKRTC Interstate Timetable",
                    "source_url": "https://jksrtc.co.in/interstate-routes.html",
                    "source_circular_reference": "Delhi-Jammu Timetable Order",
                    "verified_by": "Curator",
                    "verified_at": "2026-11-19T00:00:00Z",
                    "boarding_points": ["Delhi ISBT"],
                    "dropping_points": ["Katra Stand"],
                }
            ]
        }
        with tempfile.NamedTemporaryFile(mode="w+", delete=False, suffix=".json", encoding="utf-8") as tf:
            json.dump(fake_payload_b, tf)
            tf.flush()
            loaded, _ = load_curated_bus_schedules(file_path=tf.name, force_reload=True)
            self.assertEqual(len(loaded), 1)
            self.assertEqual(
                loaded[0].verification_status,
                "partially_verified",
                "JKRTC timetable covering Jammu-Delhi must NOT be promoted to verified direct Delhi-Katra",
            )

        # Test case C: Unverified timetable sub-verification
        fake_payload_c = {
            "metadata": {"version": "test"},
            "schedules": [
                {
                    "service_id": "bus_fake_unverified_timetable",
                    "operator_name": "Regional Operator",
                    "service_type": "STAGE_CARRIAGE",
                    "origin_city": "Jammu",
                    "destination_city": "Katra",
                    "origin_bus_stand": "Jammu Stand",
                    "destination_bus_stand": "Katra Stand",
                    "verification_status": "verified_curated_source",
                    "source_name": "Local Notice",
                    "source_url": "https://jaktrans.jk.gov.in/notifications.html",
                    "source_circular_reference": "Circular Ref 123",
                    "verified_by": "Curator",
                    "verified_at": "2026-11-19T00:00:00Z",
                    "boarding_points": ["Jammu Stand"],
                    "dropping_points": ["Katra Stand"],
                    "timetable_verification": {"status": "unverified", "document_reference": "Unpublished Window"},
                }
            ]
        }
        with tempfile.NamedTemporaryFile(mode="w+", delete=False, suffix=".json", encoding="utf-8") as tf:
            json.dump(fake_payload_c, tf)
            tf.flush()
            loaded, _ = load_curated_bus_schedules(file_path=tf.name, force_reload=True)
            self.assertEqual(len(loaded), 1)
            self.assertEqual(
                loaded[0].verification_status,
                "partially_verified",
                "Records with unverified timetables must NOT be promoted to verified_curated_source",
            )


if __name__ == "__main__":
    unittest.main()

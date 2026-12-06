"""
tests/test_bus_transport.py
Comprehensive Verification Suite for Bus Transport in Jammu & Kashmir.

Verifies:
1. BusDataAdapter lifecycle, properties, and contract conformity.
2. Official JKRTC/STA bus queries for:
   - Jammu to Katra
   - Katra to Jammu
   - Jammu to Udhampur
   - Jammu to Srinagar
   - Udhampur to Katra
3. Truth-in-data labeling (Published schedule, Live tracking NOT connected, Statutory fares, Counter ticketing).
4. Intent recognition in conversation_agent (BUS_SEARCH).
5. Orchestrator integration and response formatting.
6. UnifiedLiveDataManager multi-provider discovery and routing.
"""

import unittest
from services.bus_schedules import search_curated_bus_schedules, load_curated_bus_schedules
from services.live_data.adapters.bus_data_adapter import BusDataAdapter
from services.live_data.contracts import DataDomain, ProviderRequest
from services.live_data.manager import get_live_data_manager, reset_live_data_manager
from agents.conversation_agent import detect_intent
from agents.central_agent import process_conversational_turn


class TestBusTransport(unittest.TestCase):

    def setUp(self):
        reset_live_data_manager()
        self.mgr = get_live_data_manager()
        self.adapter = BusDataAdapter()

    def test_01_adapter_properties(self):
        """Adapter must conform to BaseLiveDataProvider contracts."""
        self.assertEqual(self.adapter.provider_id, "bus_data_adapter")
        self.assertEqual(self.adapter.domain, DataDomain.TRANSPORT.value)
        self.assertEqual(self.adapter.priority, 2)
        self.assertTrue(self.adapter.is_configured())
        self.assertFalse(self.adapter.is_simulated)
        self.assertTrue(self.adapter.is_source_verified)

    def test_02_five_mandatory_routes_in_dataset(self):
        """All 5 mandatory routes must exist in curated dataset with official status."""
        routes = [
            ("Jammu", "Katra", 3),
            ("Katra", "Jammu", 1),
            ("Jammu", "Udhampur", 1),
            ("Jammu", "Srinagar", 1),
            ("Udhampur", "Katra", 2),
        ]
        for orig, dest, min_count in routes:
            results, meta = search_curated_bus_schedules(origin=orig, destination=dest)
            self.assertGreaterEqual(len(results), min_count, f"Missing routes for {orig} -> {dest}")
            verified_results = [r for r in results if r.verification_status == "verified_curated_source"]
            self.assertGreaterEqual(len(verified_results), 1, f"Expected at least 1 verified route for {orig} -> {dest}")
            for r in results:
                self.assertFalse(r.is_live_status, "Bus must never claim live status")
                self.assertIsNotNone(r.indicative_fare_min)
                self.assertIsNotNone(r.indicative_fare_max)

    def test_03_adapter_fetch_live_data(self):
        """BusDataAdapter fetch_live_data returns SUCCESS and truthful provenance."""
        req = ProviderRequest(
            domain=DataDomain.TRANSPORT.value,
            location="Jammu",
            params={"mode": "bus", "origin": "Jammu", "destination": "Katra"},
        )
        res = self.adapter.fetch_live_data(req)
        self.assertEqual(res.status, "SUCCESS")
        self.assertEqual(res.provider_id, "bus_data_adapter")
        self.assertFalse(res.availability_verified)
        self.assertEqual(res.claims_breakdown.get("live_tracking"), "NOT_CONNECTED")
        self.assertEqual(res.claims_breakdown.get("published_schedule"), "OFFICIAL_JKRTC_STA_TIMETABLE")
        self.assertEqual(res.claims_breakdown.get("statutory_fare"), "VERIFIED_STA_NOTIFICATION_01_P_MVD_2026")
        self.assertEqual(res.claims_breakdown.get("seat_availability"), "COUNTER_TICKETING_UNRESERVED")

    def test_04_manager_provider_routing_by_mode(self):
        """UnifiedLiveDataManager routes mode='bus' to bus_data_adapter without explicit provider_id."""
        req = ProviderRequest(
            domain=DataDomain.TRANSPORT.value,
            params={"mode": "bus", "origin": "Katra", "destination": "Jammu"},
        )
        res = self.mgr.execute_request(req)
        self.assertEqual(res.status, "SUCCESS")
        self.assertEqual(res.provider_id, "bus_data_adapter")
        self.assertEqual(res.data.get("count"), 1)

    def test_05_intent_detection_bus_queries(self):
        """Conversation agent correctly classifies natural language bus queries."""
        test_cases = [
            ("Bus from Jammu to Katra", "BUS_SEARCH"),
            ("Bus from Katra to Jammu", "BUS_SEARCH"),
            ("Bus from Jammu to Udhampur", "BUS_SEARCH"),
            ("Bus from Jammu to Srinagar", "BUS_SEARCH"),
            ("Bus from Udhampur to Katra", "BUS_SEARCH"),
            ("Are there buses from Katra to Jammu today?", "BUS_SEARCH"),
            ("JKSRTC bus schedule from Jammu to Srinagar", "BUS_SEARCH"),
            ("buses to Katra", "BUS_SEARCH"),
        ]
        for query, expected_intent in test_cases:
            detected = detect_intent(query)
            self.assertEqual(detected, expected_intent, f"Failed for query: {query}")

    def test_06_conversational_turn_all_five_routes(self):
        """End-to-end conversational turn produces structured replies for all 5 queries."""
        queries = [
            "Bus from Jammu to Katra",
            "Bus from Katra to Jammu",
            "Bus from Jammu to Udhampur",
            "Bus from Jammu to Srinagar",
            "Bus from Udhampur to Katra",
        ]
        for q in queries:
            res = process_conversational_turn(q, session_id="test_bus_suite")
            self.assertEqual(res.get("intent"), "BUS_SEARCH")
            self.assertEqual(res.get("status"), "SUCCESS")
            reply = res.get("reply", "")
            self.assertIn("Official Public Bus Transport", reply)
            self.assertIn("Live GPS Tracking", reply)
            self.assertIn("Not Connected", reply)
            self.assertIn("Statutory Govt-Notified Tariff", reply)
            self.assertIn("Counter Ticketing / Unreserved", reply)
            self.assertIn("https://jksrtc.co.in/", reply)


if __name__ == "__main__":
    unittest.main()

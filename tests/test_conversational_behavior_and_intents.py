"""
tests/test_conversational_behavior_and_intents.py
Automated Verification Suite for Yatra AI Conversational Behavior, Intent Recognition,
and Sightseeing Data Categorization.
"""

import os
import sys
import unittest

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

import explore_data
from agents import conversation_agent, coordinator, knowledge_agent, orchestrator


class TestConversationalBehaviorAndIntents(unittest.TestCase):
    """Verifies that the chat accurately handles the 10 core queries and preserves context."""

    def test_query_1_train_search_delhi_to_katra(self):
        res = orchestrator.orchestrate_conversational_turn("Train from Delhi to Katra.")
        self.assertEqual(res.get("intent"), "TRAIN_SEARCH")
        self.assertEqual(res.get("status"), "SUCCESS")
        reply = res.get("reply", "")
        self.assertIn("Available Trains from Delhi", reply)
        self.assertIn("22439", reply)
        self.assertIn("Vande Bharat", reply)
        self.assertIn("IRCTC", reply)
        self.assertNotIn("Planning a pilgrimage to **Maa Vaishno Devi** is a sacred", reply)

    def test_query_2_vande_bharat_schedule(self):
        res = orchestrator.orchestrate_conversational_turn("Vande Bharat Express train schedule.")
        self.assertEqual(res.get("intent"), "TRAIN_SCHEDULE")
        self.assertEqual(res.get("status"), "SUCCESS")
        reply = res.get("reply", "")
        self.assertIn("22439", reply)
        self.assertIn("06:00", reply)
        self.assertIn("14:20", reply)
        self.assertIn("Wednesday", reply)
        self.assertIn("NTES", reply)

    def test_query_3_altitude_bhairon_ghati(self):
        res = orchestrator.orchestrate_conversational_turn("What is the altitude of Bhairon Ghati?")
        self.assertEqual(res.get("intent"), "ALTITUDE_GUIDANCE")
        self.assertEqual(res.get("status"), "SUCCESS")
        reply = res.get("reply", "")
        self.assertIn("2,011 metres", reply)
        self.assertIn("6,598 feet", reply)

    def test_query_4_trekking_tips_bhairon_ghati(self):
        res = orchestrator.orchestrate_conversational_turn("Give me trekking tips for Bhairon Ghati.")
        self.assertEqual(res.get("intent"), "TREKKING_GUIDANCE")
        self.assertEqual(res.get("status"), "SUCCESS")
        reply = res.get("reply", "")
        self.assertIn("Steep Gradient", reply)
        self.assertIn("Footwear", reply)
        self.assertIn("Ropeway Option", reply)

    def test_query_5_visiting_hours_sinthan_top(self):
        res = orchestrator.orchestrate_conversational_turn("What are the visiting hours of Sinthan Top?")
        self.assertEqual(res.get("status"), "SUCCESS")
        reply = res.get("reply", "")
        self.assertIn("Visiting Hours", reply)
        self.assertIn("Sinthan Top", reply)
        self.assertNotIn("Darshan Timings", reply)

    def test_query_6_tell_me_about_patnitop(self):
        res = orchestrator.orchestrate_conversational_turn("Tell me about Patnitop.")
        self.assertEqual(res.get("intent"), "TOURISM")
        self.assertEqual(res.get("status"), "SUCCESS")
        reply = res.get("reply", "")
        self.assertIn("Patnitop", reply)
        self.assertIn("2,024 m", reply)
        self.assertNotIn("Darshan Timings", reply)

    def test_query_7_weather_in_katra(self):
        res = orchestrator.orchestrate_conversational_turn("Weather in Katra.")
        self.assertEqual(res.get("intent"), "WEATHER")
        self.assertEqual(res.get("status"), "SUCCESS")
        reply = res.get("reply", "")
        self.assertIn("Katra Weather Guidance", reply)
        self.assertIn("Seasonal Climate Estimate", reply)

    def test_query_8_hotels_in_katra(self):
        res = orchestrator.orchestrate_conversational_turn("Hotels in Katra.")
        self.assertIn(res.get("intent"), ("HOTEL_SEARCH", "ACCOMMODATION"))
        self.assertEqual(res.get("status"), "SUCCESS")
        reply = res.get("reply", "")
        self.assertIn("Verified Accommodations", reply)
        self.assertIn("Niharika", reply)
        self.assertNotIn("How many pilgrims will be joining", reply)

    def test_query_9_plan_2day_trip_from_jammu(self):
        res = orchestrator.orchestrate_conversational_turn("Plan a 2-day Vaishno Devi trip from Jammu.")
        self.assertEqual(res.get("intent"), "TRIP_PLANNING")
        self.assertEqual(res.get("status"), "PLAN_READY")
        self.assertIsNotNone(res.get("itinerary"))
        self.assertTrue(len(res.get("itinerary")) >= 2)
        reply = res.get("reply", "")
        self.assertIn("2-day", reply)
        self.assertIn("Jammu", reply)

    def test_query_10_transport_options_to_bhawan(self):
        res = orchestrator.orchestrate_conversational_turn("What are the transport options to Bhawan?")
        self.assertEqual(res.get("intent"), "BHAVAN_TRANSPORT")
        self.assertEqual(res.get("status"), "SUCCESS")
        reply = res.get("reply", "")
        self.assertIn("Walking / Foot Trek", reply)
        self.assertIn("Tarakote Marg", reply)
        self.assertIn("Battery-Operated Auto", reply)
        self.assertIn("Helicopter Service", reply)
        self.assertIn("Palki", reply)
        self.assertIn("Ponies", reply)

    def test_multi_turn_sequence_isolation(self):
        sid = "test-seq-isolation-unit"
        # Turn 1: Planning
        t1 = orchestrator.orchestrate_conversational_turn("Plan a 2-day Vaishno Devi trip from Jammu.", session_id=sid)
        self.assertEqual(t1.get("status"), "PLAN_READY")

        # Turn 2: Informational Altitude query should NOT overwrite or complain about trip fields
        t2 = orchestrator.orchestrate_conversational_turn("What is the altitude of Bhairon Ghati?", session_id=sid)
        self.assertEqual(t2.get("intent"), "ALTITUDE_GUIDANCE")
        self.assertIn("2,011 metres", t2.get("reply", ""))

        # Turn 3: Hotel query should NOT complain about trip fields
        t3 = orchestrator.orchestrate_conversational_turn("Hotels in Katra.", session_id=sid)
        self.assertEqual(t3.get("intent"), "HOTEL_SEARCH")
        self.assertIn("Niharika", t3.get("reply", ""))

    def test_category_separation_and_darshan_timings(self):
        # Religious sites MUST have darshan_timings populated
        religious = explore_data.get_places_by_category_type("religious_site")
        self.assertEqual(len(religious), 10)
        for p in religious:
            self.assertIsNotNone(p.get("darshan_timings"), f"Religious site {p['name']} missing darshan_timings")

        # Non-religious destinations MUST have darshan_timings strictly None
        non_religious_categories = ["nature_destination", "historical_site", "tourist_attraction", "trekking_destination"]
        for cat in non_religious_categories:
            places = explore_data.get_places_by_category_type(cat)
            for p in places:
                self.assertIsNone(p.get("darshan_timings"), f"Non-religious destination {p['name']} has darshan_timings")
                self.assertIsNotNone(p.get("altitude_m"), f"Destination {p['name']} missing altitude_m")


if __name__ == "__main__":
    unittest.main()

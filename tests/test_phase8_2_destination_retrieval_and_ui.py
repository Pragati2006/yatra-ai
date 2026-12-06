"""
tests/test_phase8_2_destination_retrieval_and_ui.py
Regression and Integration Test Suite for Phase 8.2: Live MongoDB Destination Retrieval & Web UI.
"""

import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import unittest
from unittest.mock import patch, MagicMock

import explore_data
import agents.coordinator as coordinator
import agents.knowledge_agent as knowledge_agent
import agents.itinerary_agent as itinerary_agent
import mongodb_tools
from services.destination_ingestion.manager import get_destination_manager


class TestPhase82DestinationRetrievalAndUI(unittest.TestCase):
    def setUp(self):
        mongodb_tools.clear_caches()
        self.dest_manager = get_destination_manager()

    def test_01_unified_places_catalog_count_and_compliance(self):
        """Verifies all 43 destinations are returned with correct schema and null fees/timings."""
        places = self.dest_manager.get_unified_places_catalog()
        self.assertEqual(len(places), 43, f"Expected 43 destinations, got {len(places)}")

        names = [p["name"] for p in places]
        self.assertEqual(len(set(names)), 43, "Duplicate destinations detected in unified catalog")

        curated_names = {p["name"] for p in explore_data.PLACES}
        curated_found = [p for p in places if p["name"] in curated_names]
        self.assertEqual(len(curated_found), 29, "Missing curated destinations in unified catalog")

        new_places = [p for p in places if p["name"] not in curated_names]
        self.assertEqual(len(new_places), 14, "Expected exactly 14 new destination records")

        for p in new_places:
            self.assertIsNotNone(p.get("district"), f"Missing district for {p['name']}")
            self.assertIsNotNone(p.get("category"), f"Missing category for {p['name']}")
            # Fees and timings must be null for new places without official published pricing
            self.assertIsNone(p.get("entry_fee"), f"Entry fee must be null for {p['name']}")
            self.assertIsNone(p.get("timings"), f"Timings must be null for {p['name']}")
            self.assertFalse(p.get("entry_fee_verified", True))
            self.assertFalse(p.get("timings_verified", True))
            # Coordinates must be retained
            self.assertIsNotNone(p.get("latitude"), f"Missing latitude for {p['name']}")
            self.assertIsNotNone(p.get("longitude"), f"Missing longitude for {p['name']}")

    def test_02_conversational_search_grounding(self):
        """Tests that conversational queries match destination records and do not hallucinate fees."""
        # 1. Akhnoor Fort
        k1 = knowledge_agent.get_jk_tourism_knowledge("Tell me about Akhnoor Fort.")
        self.assertEqual(k1.get("query_kind"), "place")
        self.assertEqual(k1.get("primary_place", {}).get("name"), "Akhnoor Fort")

        # 2. Kishtwar regional exploration
        k2 = knowledge_agent.get_jk_tourism_knowledge("What can I visit in Kishtwar?")
        self.assertEqual(k2.get("query_kind"), "nearby_places")
        k2_names = [p["name"] for p in k2.get("matched_places", [])]
        self.assertIn("Chowgan", k2_names)
        self.assertIn("Kishtwar National Park", k2_names)
        self.assertIn("Machail Mata", k2_names)

        # 3. Machail Mata
        k3 = knowledge_agent.get_jk_tourism_knowledge("Tell me about Machail Mata.")
        self.assertEqual(k3.get("query_kind"), "place")
        self.assertEqual(k3.get("primary_place", {}).get("name"), "Machail Mata")

        # 4. Srinagar regional exploration
        k4 = knowledge_agent.get_jk_tourism_knowledge("Suggest places to visit in Srinagar.")
        self.assertEqual(k4.get("query_kind"), "nearby_places")
        k4_names = [p["name"] for p in k4.get("matched_places", [])]
        self.assertTrue(len(k4_names) >= 9)

        # 5. Dachigam National Park
        k5 = knowledge_agent.get_jk_tourism_knowledge("Is Dachigam National Park suitable for nature lovers?")
        self.assertEqual(k5.get("query_kind"), "place")
        self.assertEqual(k5.get("primary_place", {}).get("name"), "Dachigam National Park")

        # 6. Pari Mahal
        k6 = knowledge_agent.get_jk_tourism_knowledge("Tell me about Pari Mahal.")
        self.assertEqual(k6.get("query_kind"), "place")
        self.assertEqual(k6.get("primary_place", {}).get("name"), "Pari Mahal")

        # 7. Historical places near Jammu
        k7 = knowledge_agent.get_jk_tourism_knowledge("Suggest historical places near Jammu.")
        self.assertEqual(k7.get("query_kind"), "nearby_places")
        k7_names = [p["name"] for p in k7.get("matched_places", [])]
        self.assertIn("Akhnoor Fort", k7_names)
        self.assertIn("Mubarak Mandi Palace", k7_names)
        self.assertIn("Bahu Fort & Bagh-e-Bahu", k7_names)

    def test_03_personalized_recommendations_ranking(self):
        """Verifies that new destinations participate in recommendation ranking without hardcoding."""
        # Nature focused
        nature_recs = coordinator.get_personalized_places({"nature_focused": True})
        self.assertEqual(len(nature_recs), 43)
        nature_top8_names = [p["name"] for p in nature_recs[:8]]
        self.assertTrue(any(p in nature_top8_names for p in ["Botanical Garden", "Chashma Shahi", "Badamwari", "Patnitop", "Baba Dhansar"]))

        # Historical / cultural focused
        hist_recs = coordinator.get_personalized_places({"historical_focused": True})
        self.assertEqual(len(hist_recs), 43)
        hist_top8_names = [p["name"] for p in hist_recs[:8]]
        self.assertTrue(any(p in hist_top8_names for p in ["Akhnoor Fort", "Mubarak Mandi Palace", "Hari Parbat Fort", "Amar Mahal Palace", "Bahu Fort & Bagh-e-Bahu"]))

    def test_04_itinerary_feasibility_and_hubs(self):
        """Tests multi-region itinerary feasibility checks and regional travel hub respect."""
        # 4-day trip: 1 sightseeing day
        feas_jammu = itinerary_agent.evaluate_sightseeing_feasibility(["Akhnoor Fort", "Mubarak Mandi Palace"], duration_days=4)
        self.assertEqual(len(feas_jammu["feasible"]), 1)
        self.assertEqual(len(feas_jammu["infeasible"]), 1)

        # 6-day trip: Srinagar excursion
        feas_srinagar = itinerary_agent.evaluate_sightseeing_feasibility(["Pari Mahal", "Chashma Shahi"], duration_days=6)
        self.assertEqual(len(feas_srinagar["feasible"]), 2)
        self.assertEqual(len(feas_srinagar["infeasible"]), 0)

        # 6-day trip: Kishtwar excursion
        feas_kishtwar = itinerary_agent.evaluate_sightseeing_feasibility(["Chowgan", "Machail Mata"], duration_days=6)
        self.assertEqual(len(feas_kishtwar["feasible"]), 2)
        self.assertEqual(len(feas_kishtwar["infeasible"]), 0)

    def test_05_database_unavailable_offline_fallback(self):
        """Simulates MongoDB unavailability and verifies clean fallback without errors or writes."""
        with patch("mongo_db.is_available", return_value=False):
            mongodb_tools.clear_caches()
            places = self.dest_manager.get_unified_places_catalog()
            self.assertEqual(len(places), 43)

            # Test offline search tracking
            token = mongodb_tools.start_retrieval_tracking()
            results = mongodb_tools.search_tourist_attraction("Akhnoor Fort")
            sources = mongodb_tools.get_tracked_sources()
            mongodb_tools.clear_retrieval_tracking(token)

            self.assertEqual(len(results), 1)
            self.assertEqual(sources, ["local_fallback"])


if __name__ == "__main__":
    unittest.main()


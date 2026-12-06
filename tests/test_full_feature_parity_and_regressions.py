import unittest
import os
import sys
import json
from datetime import datetime, timezone
# Insert yatra-ai path
sys.path.insert(0, r"C:\Users\praga\OneDrive\Documents\Minor Project\yatra-ai")

from agents.auth_service import auth_service
from agents import session_store, itinerary_agent, coordinator, central_agent

class TestFullFeatureParityAndRegressions(unittest.TestCase):


    # -------------------------------------------------------------------------
    # PART 1: ITINERARY GENERATION TESTS (ISSUE 2 REGRESSION & PARITY)
    # -------------------------------------------------------------------------

    def test_01_itinerary_1_day_vaishno_devi(self):
        """Verify 1-day Vaishno Devi itinerary generates exactly 1 day with express activities."""
        res = central_agent.generate_itinerary_plan.invoke({"duration_days": 1, "destinations": ["Bhairavnath"]})
        self.assertEqual(res["status"], "ITINERARY_GENERATED")
        self.assertEqual(res["duration_days"], 1)
        self.assertEqual(len(res["itinerary"]), 1)
        day1 = res["itinerary"][0]
        self.assertIn("Express", day1["title"])
        self.assertTrue(any("Bhairavnath" in act for act in day1["activities"]))

    def test_02_itinerary_2_day_vaishno_devi(self):
        """Verify 2-day Vaishno Devi itinerary generates exactly 2 days."""
        res = central_agent.generate_itinerary_plan.invoke({"duration_days": 2, "destinations": ["Ardhkuwari Cave"]})
        self.assertEqual(res["status"], "ITINERARY_GENERATED")
        self.assertEqual(res["duration_days"], 2)
        self.assertEqual(len(res["itinerary"]), 2)
        self.assertEqual(res["itinerary"][0]["day_number"], 1)
        self.assertEqual(res["itinerary"][1]["day_number"], 2)

    def test_03_itinerary_3_day_jk_sightseeing(self):
        """Verify 3-day J&K sightseeing itinerary generates exactly 3 days with destinations."""
        res = central_agent.generate_itinerary_plan.invoke({
            "duration_days": 3,
            "destinations": ["Baba Dhansar", "Jhajjar Kotli"],
            "pace": "balanced",
        })
        self.assertEqual(res["status"], "ITINERARY_GENERATED")
        self.assertEqual(res["duration_days"], 3)
        self.assertEqual(len(res["itinerary"]), 3)

    def test_04_itinerary_with_specified_budget(self):
        """Verify itinerary generation with budget evaluation works without crashing on None total_cost."""
        plan = central_agent.evaluate_yatra_plan.invoke({
            "origin": "Delhi",
            "duration_days": 4,
            "budget": 12000.0,
            "pax": 2,
        })
        self.assertIn("status", plan)
        self.assertIn(plan["status"], ("PLAN_READY", "NEEDS_INFO", "NO_AVAILABILITY"))

    def test_05_itinerary_missing_origin_does_not_crash(self):
        """Verify evaluate_yatra_plan handles missing/None origin gracefully (no Pydantic crash)."""
        res = central_agent.evaluate_yatra_plan.invoke({"origin": None, "duration_days": 3})
        self.assertEqual(res["status"], "NEEDS_INFO")

    def test_06_itinerary_modification_followup(self):
        """Verify modifying an existing itinerary via modify_itinerary tool."""
        itin = itinerary_agent.generate_default_itinerary({"duration_days": 4})
        mod_res = central_agent.modify_itinerary.invoke({
            "command": "add Patnitop on day 4",
            "current_itinerary": list(itin),
        })
        self.assertTrue("updated_itinerary" in mod_res or "status" in mod_res)

    def test_07_yatra_itinerary_endpoint_post(self):
        """Verify POST /api/yatra/itinerary works with option=None."""
        from backend.routes.yatra import itinerary, ItineraryRequest
        req = ItineraryRequest(option=None, request={"duration_days": 3})
        res = itinerary(req)
        self.assertEqual(res["status"], "success")
        self.assertEqual(res["days"], 3)
        self.assertEqual(len(res["itinerary"]), 3)

    def test_08_chat_endpoint_no_http_500_on_itinerary(self):
        """Verify central agent handles itinerary prompts without crashing / HTTP 500."""
        queries = [
            "Create a 1-day Vaishno Devi itinerary",
            "Create a 2-day Vaishno Devi itinerary",
            "Create a 3-day Jammu and Kashmir itinerary with sightseeing",
            "Generate an itinerary with a budget of 8000 rupees",
        ]
        for q in queries:
            sess_id = f"test-itin-sess-{abs(hash(q)) % 10000}"
            res = central_agent.process_conversational_turn(user_text=q, session_id=sess_id)
            self.assertIn("reply", res)
            self.assertTrue(len(res["reply"]) > 0, f"Empty reply on query: {q}")
            # Ensure it is not an error response
            self.assertNotIn("HTTP 500", res["reply"])
            self.assertNotEqual(res.get("status"), "error")

    # -------------------------------------------------------------------------
    # PART 2: CONVERSATION PERSISTENCE & HISTORY (ISSUE 1 REGRESSION & PARITY)
    # -------------------------------------------------------------------------

    def test_09_conversation_auth_and_persistence_lifecycle(self):
        """Verify complete save, retrieve, resume, and user isolation lifecycle."""
        from agents.auth_service import MockEmailProvider, set_email_provider
        mock_provider = MockEmailProvider()
        set_email_provider(mock_provider)

        # Create test user 1
        email1 = f"devotee1_{int(datetime.now().timestamp())}@yatra.ai"
        auth_service.request_otp(email1)
        otp1 = mock_provider.get_latest_otp_for(email1)
        ver1 = auth_service.verify_otp(email1, otp1)
        uid1 = ver1["user"]["user_id"]

        conv_id = f"test-conv-{datetime.now().timestamp()}"
        test_msgs = [
            {"role": "user", "content": "How do I reach Bhawan from Katra?", "timestamp": "10:00 AM"},
            {"role": "assistant", "content": "The holy trek from Katra to Bhawan is 13 km via Ban Ganga.", "timestamp": "10:01 AM"},
        ]

        # 1. Save conversation
        saved = auth_service.save_conversation(
            user_id=uid1,
            title="Bhawan Trek Guide",
            messages=test_msgs,
            conversation_id=conv_id,
            trip_request={"origin": "Delhi", "duration_days": 2},
            itinerary=[{"day": 1, "title": "Arrival"}],
        )
        self.assertIsNotNone(saved)
        self.assertEqual(saved.get("conversation_id"), conv_id)

        # 2. Retrieve history for user 1
        convs = auth_service.get_saved_conversations(user_id=uid1)
        self.assertTrue(any(c["conversation_id"] == conv_id for c in convs))

        # 3. Retrieve single conversation for user 1
        conv = auth_service.get_saved_conversation(user_id=uid1, conversation_id=conv_id)
        self.assertIsNotNone(conv)
        self.assertEqual(conv["conversation_id"], conv_id)
        self.assertEqual(conv["title"], "Bhawan Trek Guide")
        self.assertEqual(len(conv["messages"]), 2)

        # 4. Verify User Isolation: User 2 cannot access conv_id
        email2 = f"devotee2_{int(datetime.now().timestamp())}@yatra.ai"
        auth_service.request_otp(email2)
        otp2 = mock_provider.get_latest_otp_for(email2)
        ver2 = auth_service.verify_otp(email2, otp2)
        uid2 = ver2["user"]["user_id"]

        conv_user2 = auth_service.get_saved_conversation(user_id=uid2, conversation_id=conv_id)
        self.assertIsNone(conv_user2)  # Strictly isolated: None for other user

        # 5. Resuming conversation: Verify central agent session resurrection for authenticated owner
        # Delete from active session_store to prove database resurrection works
        session_store.delete_session(conv_id)
        turn_res = central_agent.process_conversational_turn(
            user_text="What about Ardhkuwari wait time?",
            session_id=conv_id,
            user_id=uid1,
        )
        self.assertIn("reply", turn_res)
        self.assertTrue(len(turn_res["reply"]) > 0)
        # Verify history was restored in session_store (original 2 msgs + 1 new turn msg)
        restored_messages = session_store.get_messages(conv_id)
        self.assertTrue(len(restored_messages) >= 3, f"Expected at least 3 messages after resurrection, got {len(restored_messages)}")

        # 6. Delete conversation
        deleted = auth_service.delete_saved_conversation(user_id=uid1, conversation_id=conv_id)
        self.assertTrue(deleted)
        conv_deleted = auth_service.get_saved_conversation(user_id=uid1, conversation_id=conv_id)
        self.assertIsNone(conv_deleted)

if __name__ == "__main__":
    unittest.main()

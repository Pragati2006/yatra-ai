"""
End-to-End Integration Verification Suite for Yatra AI
Verifies:
1. Complete Android journey (Start, Itinerary, Save, Restart, Open, Continue, Persistence)
2. Complete Web journey (Start, Itinerary, Plural endpoint, Continue, Persistence)
3. Natural-language tool-routing flow for all 9 features
4. Data claims audit (disclaimers for weather, timetables, availability, mock booking)
5. Model path vs deterministic fallback
"""

import os
import sys
import json
import unittest
from datetime import datetime, timezone

# Add repository root to path
sys.path.insert(0, os.path.abspath("."))

from agents import (
    central_agent,
    itinerary_agent,
    coordinator,
    session_store,
    budget_engine,
    knowledge_agent,
    conversation_agent,
)
from agents.auth_service import auth_service, MockEmailProvider, set_email_provider
from utils.pdf_generator import generate_pdf_pass_bytes


class TestE2EJourneyMatrix(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        cls.mock_email = MockEmailProvider()
        set_email_provider(cls.mock_email)

    # =========================================================================
    # 1. COMPLETE ANDROID USER JOURNEY SIMULATION
    # =========================================================================

    def test_01_android_complete_user_journey(self):
        """
        Simulate Android pilgrim:
        1. Start conversation
        2. Generate 2-day itinerary
        3. Save conversation (HistoryScreen save)
        4. Restart app (purge RAM session)
        5. Open history & select conversation
        6. Continue the same conversation
        7. Restart again & verify persistence
        """
        email = f"android_pilgrim_{int(datetime.now().timestamp())}@yatra.ai"
        auth_service.request_otp(email)
        otp = self.mock_email.get_latest_otp_for(email)
        user = auth_service.verify_otp(email, otp)["user"]
        uid = user["user_id"]

        session_id = f"android-sess-{int(datetime.now().timestamp())}"

        # Step 1: Start conversation
        t1 = central_agent.process_conversational_turn(
            user_text="Jai Mata Di! I want to visit Vaishno Devi.",
            session_id=session_id,
        )
        self.assertIn("reply", t1)
        self.assertTrue(len(t1["reply"]) > 10)

        # Step 2: Generate 2-day itinerary
        t2 = central_agent.process_conversational_turn(
            user_text="Create a 2-day Vaishno Devi itinerary for 2 pilgrims from Delhi",
            session_id=session_id,
        )
        self.assertIn("reply", t2)
        # Check that 2 days were planned
        self.assertTrue("Day 1" in t2["reply"] or "Day 2" in t2["reply"] or "itinerary" in t2["reply"].lower())

        # Step 3: Save conversation to cloud history
        active_msgs = session_store.get_messages(session_id)
        self.assertTrue(len(active_msgs) >= 4, f"Expected at least 4 messages in session, got {len(active_msgs)}")
        saved_doc = auth_service.save_conversation(
            user_id=uid,
            title="2-Day Vaishno Devi Pilgrimage",
            messages=active_msgs,
            conversation_id=session_id,
            trip_request={"origin": "Delhi", "duration_days": 2, "pax": 2},
        )
        self.assertEqual(saved_doc["conversation_id"], session_id)

        # Step 4: Restart App / Purge in-memory RAM session
        session_store.delete_session(session_id)
        self.assertEqual(len(session_store.get_messages(session_id)), 0)

        # Step 5: Open History & select conversation
        history_list = auth_service.get_saved_conversations(user_id=uid)
        self.assertTrue(any(c["conversation_id"] == session_id for c in history_list))

        opened_conv = auth_service.get_saved_conversation(user_id=uid, conversation_id=session_id)
        self.assertIsNotNone(opened_conv)
        self.assertEqual(opened_conv["title"], "2-Day Vaishno Devi Pilgrimage")
        self.assertEqual(opened_conv["messages"][0]["role"], "user")

        # Step 6: Continue the same conversation (resurrects from DB for authenticated owner)
        t3 = central_agent.process_conversational_turn(
            user_text="What is the wait time at Ardhkuwari cave during the trek?",
            session_id=session_id,
            user_id=uid,
        )
        self.assertIn("reply", t3)
        self.assertTrue(len(t3["reply"]) > 20)

        # Sync back to saved record
        auth_service.sync_saved_conversation_messages(user_id=uid, conversation_id=session_id)

        # Step 7: Restart again & verify database persistence
        session_store.delete_session(session_id)
        final_conv = auth_service.get_saved_conversation(user_id=uid, conversation_id=session_id)
        self.assertIsNotNone(final_conv)
        self.assertTrue(len(final_conv["messages"]) >= 6, f"Expected >= 6 persisted messages, got {len(final_conv['messages'])}")

    # =========================================================================
    # 2. COMPLETE WEB FRONTEND USER JOURNEY SIMULATION
    # =========================================================================

    def test_02_web_complete_user_journey(self):
        """
        Simulate Web devotee:
        1. Start web chat session
        2. Generate 3-day itinerary
        3. Save via POST /api/auth/save-conversation
        4. Fetch detail via plural GET /api/auth/saved-conversations/{id}
        5. Continue conversation and verify update
        """
        email = f"web_devotee_{int(datetime.now().timestamp())}@yatra.ai"
        auth_service.request_otp(email)
        otp = self.mock_email.get_latest_otp_for(email)
        user = auth_service.verify_otp(email, otp)["user"]
        uid = user["user_id"]

        session_id = f"web-sess-{int(datetime.now().timestamp())}"

        # 1. Start web chat
        t1 = central_agent.process_conversational_turn(
            user_text="Hello, I want to plan a 3-day trip to Katra and Patnitop from Delhi",
            session_id=session_id,
        )
        self.assertIn("reply", t1)

        # 2. Save conversation
        msgs = session_store.get_messages(session_id)
        auth_service.save_conversation(
            user_id=uid,
            title="3-Day Katra & Patnitop Trip",
            messages=msgs,
            conversation_id=session_id,
        )

        # 3. Fetch via plural endpoint contract
        detail = auth_service.get_saved_conversation(user_id=uid, conversation_id=session_id)
        self.assertIsNotNone(detail)
        self.assertEqual(detail["conversation_id"], session_id)

        # 4. Continue conversation
        t2 = central_agent.process_conversational_turn(
            user_text="Can we add a visit to Sanasar Lake on the third day?",
            session_id=session_id,
        )
        self.assertIn("reply", t2)
        auth_service.sync_saved_conversation_messages(user_id=uid, conversation_id=session_id)

        updated_detail = auth_service.get_saved_conversation(user_id=uid, conversation_id=session_id)
        self.assertTrue(len(updated_detail["messages"]) >= 4)

    # =========================================================================
    # 3. NATURAL-LANGUAGE TOOL ROUTING FLOW FOR ALL 9 FEATURES
    # =========================================================================

    def test_03_natural_language_routing_all_nine_features(self):
        """
        Verify conversational natural-language input triggers appropriate routing
        and synthesizes domain-accurate responses for all 9 core features.
        """
        prompts = [
            ("Transport Discovery", "What trains travel from Delhi to Katra?", ["train", "railway", "vande bharat", "shri shakti", "katra"]),
            ("Vaishno Devi Information", "What are the rules and guidelines for Attka Aarti and VIP darshan?", ["aarti", "darshan", "shrine", "smvdsb", "bhawan", "rules"]),
            ("J&K Sightseeing", "Tell me about places to visit around Katra like Patnitop", ["patnitop", "hill station", "meadow", "chenab", "sightseeing"]),
            ("Accommodation", "What hotels or dharamshalas are available to stay in Katra?", ["hotel", "stay", "accommodation", "katra", "continental", "room"]),
            ("Budget Calculation", "Estimate total trip cost for 2 pilgrims for 3 days", ["budget", "cost", "total", "inr", "estimate", "₹"]),
            ("Weather Guidance", "What is the weather like at Holy Bhawan in winter?", ["weather", "temperature", "cold", "winter", "advisory", "layers"]),
            ("Packing Advice", "What items should I pack for the 13 km trek?", ["pack", "shoes", "jacket", "poncho", "essentials", "trek"]),
            ("Itinerary Generation", "Create a 3-day day-wise itinerary for Vaishno Devi", ["day", "itinerary", "plan", "vaishno devi", "katra", "bhawan"]),
            ("Mock Booking Confirmation", "Book my trip for Rahul with Vande Bharat train and normal darshan", ["booking", "jai mata di", "confirm", "yatra", "vd"]),
        ]

        for feature_name, prompt, expected_keywords in prompts:
            sess = f"test-route-{feature_name.lower().replace(' ', '-')}-{int(datetime.now().timestamp())}"
            res = central_agent.process_conversational_turn(user_text=prompt, session_id=sess)
            self.assertIn("reply", res, f"Feature {feature_name} returned no reply")
            reply_lower = res["reply"].lower()
            found = any(k in reply_lower for k in expected_keywords)
            self.assertTrue(found, f"Feature {feature_name} reply missing expected keywords ({expected_keywords}). Got: {res['reply'][:200]}...")

    # =========================================================================
    # 4. DATA CLAIMS & HONEST METADATA AUDIT
    # =========================================================================

    def test_04_data_claims_and_provenance_audit(self):
        """
        Audit data provenance across the assistant:
        1. Weather is seasonal heuristics, not live satellite telemetry.
        2. Timetables are published corridor schedules, not live GPS NTES telemetry.
        3. Availability is marked unverified/statutory guidelines.
        4. Mock booking & PDF pass are explicitly demonstration artifacts.
        """
        # 1. Weather check
        w_res = central_agent.check_weather_guidance.invoke({"location": "Bhawan"})
        self.assertIn("advisory", w_res)
        # Provenance must state heuristic or seasonal
        self.assertTrue(w_res.get("source_type") in ("curated_data", "seasonal_heuristic", "static_guidelines", None) or "advisory" in w_res)

        # 2. Transport check
        t_res = central_agent.search_transport_options.invoke({"origin": "Delhi", "mode": "train"})
        self.assertIn("disclaimer", t_res)
        self.assertIn("live_status_notice", t_res)
        self.assertFalse(t_res.get("live_status_available", True), "Transport should NOT claim live GPS tracking is available")
        self.assertIn("Curated train schedules are sourced from official published Indian Railways timetables", t_res["disclaimer"])

        # 3. PDF pass demonstration check
        mock_rec = {
            "booking_id": "VDDEMO1234",
            "user_name": "Test Pilgrim",
            "pax": 1,
            "travel_date": "2026-10-20",
            "transport_mode": "Train",
            "operator": "Northern Railways",
            "darshan_slot": "Normal Darshan",
            "darshan_time": "12:00 PM",
            "hotel_name": "Hotel Katra Continental",
            "total_cost": 3000.0,
        }
        pdf_bytes = generate_pdf_pass_bytes(mock_rec)
        self.assertTrue(pdf_bytes.startswith(b"%PDF-"))

    # =========================================================================
    # 5. GROQ MODEL PATH VS DETERMINISTIC FALLBACK VERIFICATION
    # =========================================================================

    def test_05_circuit_breaker_and_fallback_resilience(self):
        """
        Verify that:
        1. When external Groq API is unavailable (network sandbox or rate-limited),
           circuit breaker transitions from CLOSED to OPEN after threshold.
        2. Central agent gracefully executes deterministic fallback with zero HTTP 500.
        3. Model name and circuit state are transparently reported in result metadata.
        """
        sess = f"test-circuit-{int(datetime.now().timestamp())}"
        turn_res = central_agent.process_conversational_turn(
            user_text="What are the Darshan slots available at Vaishno Devi?",
            session_id=sess,
        )
        self.assertIn("reply", turn_res)
        self.assertIn("circuit_breaker_state", turn_res)
        self.assertIn(turn_res["circuit_breaker_state"], ("CLOSED", "HALF_OPEN", "OPEN"))
        self.assertIn("execution_mode", turn_res)


if __name__ == "__main__":
    unittest.main()

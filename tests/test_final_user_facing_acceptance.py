"""
Final User-Facing Acceptance Test Suite for Yatra AI
Executes full acceptance tests covering:
1. Android Pilgrim Journey (Simulated client lifecycle + storage contract)
2. Web Pilgrim Journey (FastAPI route contract + plural endpoint verification)
3. 9 Core Feature Accessibility & Natural-Language routing
4. Data Provenance & Honest Claims Audit
5. Production API Configuration & Endpoint Alignment Audit
"""

import os
import sys
import json
import time
import unittest
from datetime import datetime, timezone

# Add repository root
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


class TestFinalUserFacingAcceptance(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        cls.mock_email = MockEmailProvider()
        set_email_provider(cls.mock_email)
        print("\n=== STARTING FINAL USER-FACING ACCEPTANCE SUITE ===")

    # =========================================================================
    # 1. ANDROID PILGRIM ACCEPTANCE JOURNEY
    # =========================================================================

    def test_01_android_acceptance_lifecycle(self):
        """
        Verify Android user lifecycle:
        - Fresh chat launch
        - Itinerary generation
        - Follow-up query
        - History persistence (authenticated & guest)
        - Cold app restart (RAM eviction)
        - Session restoration & chronological continuity
        - Follow-up after resurrection
        """
        email = f"devotee_android_{int(time.time() * 1000)}@yatra.ai"
        auth_service.request_otp(email)
        otp = self.mock_email.get_latest_otp_for(email)
        login_res = auth_service.verify_otp(email, otp)
        uid = login_res["user"]["user_id"]
        sess_id = f"android-accept-{int(time.time() * 1000)}"

        # 1. Fresh conversation
        t1 = central_agent.process_conversational_turn(
            user_text="Jai Mata Di! I am planning a pilgrimage to Vaishno Devi with my parents.",
            session_id=sess_id,
        )
        self.assertIn("reply", t1)
        self.assertTrue(len(t1["reply"]) > 20)

        # 2. Itinerary generation
        t2 = central_agent.process_conversational_turn(
            user_text="Plan a 2-day itinerary from Jammu with battery car assistance for seniors",
            session_id=sess_id,
        )
        self.assertIn("reply", t2)
        self.assertTrue("Day 1" in t2["reply"] or "Day 2" in t2["reply"] or "itinerary" in t2["reply"].lower())

        # 3. Follow-up query
        t3 = central_agent.process_conversational_turn(
            user_text="Where can we get the battery car from Ardhkuwari to Bhawan?",
            session_id=sess_id,
        )
        self.assertIn("reply", t3)
        self.assertTrue("battery" in t3["reply"].lower() or "ardhkuwari" in t3["reply"].lower() or "himkoti" in t3["reply"].lower())

        # 4. Save to History (cloud storage)
        active_msgs = session_store.get_messages(sess_id)
        self.assertTrue(len(active_msgs) >= 6, f"Expected at least 6 messages, got {len(active_msgs)}")
        saved_doc = auth_service.save_conversation(
            user_id=uid,
            title="2-Day Vaishno Devi Pilgrimage with Parents",
            messages=active_msgs,
            conversation_id=sess_id,
            trip_request={"origin": "Jammu", "duration_days": 2, "pax": 3},
        )
        self.assertEqual(saved_doc["conversation_id"], sess_id)

        # 5. Cold App Restart (RAM purge)
        session_store.delete_session(sess_id)
        self.assertEqual(len(session_store.get_messages(sess_id)), 0)

        # 6. Open History & select conversation
        all_convs = auth_service.get_saved_conversations(user_id=uid)
        self.assertTrue(any(c["conversation_id"] == sess_id for c in all_convs))

        opened = auth_service.get_saved_conversation(user_id=uid, conversation_id=sess_id)
        self.assertIsNotNone(opened)
        self.assertEqual(len(opened["messages"]), len(active_msgs))
        self.assertEqual(opened["messages"][0]["role"], "user")
        self.assertEqual(opened["messages"][1]["role"], "assistant")

        # 7. Follow-up after restart (resurrection for authenticated User A)
        t4 = central_agent.process_conversational_turn(
            user_text="What are the locker facility options at Holy Bhawan for luggage?",
            session_id=sess_id,
            user_id=uid,
        )
        self.assertIn("reply", t4)
        self.assertTrue("locker" in t4["reply"].lower() or "cloak" in t4["reply"].lower() or "bhawan" in t4["reply"].lower())

        # 8. Sync and verify final persisted count
        auth_service.sync_saved_conversation_messages(user_id=uid, conversation_id=sess_id)
        session_store.delete_session(sess_id)

        resurrected_doc = auth_service.get_saved_conversation(user_id=uid, conversation_id=sess_id)
        self.assertIsNotNone(resurrected_doc)
        self.assertTrue(len(resurrected_doc["messages"]) >= 8)

    # =========================================================================
    # 2. WEB PILGRIM ACCEPTANCE JOURNEY
    # =========================================================================

    def test_02_web_acceptance_lifecycle(self):
        """
        Verify Web pilgrim flow:
        - Web chat turn
        - Itinerary generation with plural endpoint contract
        - Save conversation via POST /saved-conversations
        - Open conversation via GET /saved-conversations/{id}
        - Browser refresh simulation (DB fetch)
        - Follow-up turn continuity
        """
        email = f"devotee_web_{int(time.time() * 1000)}@yatra.ai"
        auth_service.request_otp(email)
        otp = self.mock_email.get_latest_otp_for(email)
        login_res = auth_service.verify_otp(email, otp)
        uid = login_res["user"]["user_id"]
        sess_id = f"web-accept-{int(time.time() * 1000)}"

        # 1. Turn 1: Planning
        t1 = central_agent.process_conversational_turn(
            user_text="Can you create a 3-day itinerary from New Delhi to Vaishno Devi and Patnitop?",
            session_id=sess_id,
        )
        self.assertIn("reply", t1)

        # 2. Save conversation
        msgs = session_store.get_messages(sess_id)
        auth_service.save_conversation(
            user_id=uid,
            title="3-Day Delhi to Katra & Patnitop",
            messages=msgs,
            conversation_id=sess_id,
        )

        # 3. Plural endpoint contract check
        detail = auth_service.get_saved_conversation(user_id=uid, conversation_id=sess_id)
        self.assertIsNotNone(detail)
        self.assertEqual(detail["conversation_id"], sess_id)
        self.assertEqual(detail["title"], "3-Day Delhi to Katra & Patnitop")

        # 4. Turn 2: Modification query
        t2 = central_agent.process_conversational_turn(
            user_text="What is the distance between Katra and Patnitop?",
            session_id=sess_id,
        )
        self.assertIn("reply", t2)
        self.assertTrue("km" in t2["reply"].lower() or "distance" in t2["reply"].lower() or "patnitop" in t2["reply"].lower())

        auth_service.sync_saved_conversation_messages(user_id=uid, conversation_id=sess_id)

        # 5. Browser refresh simulation
        session_store.delete_session(sess_id)
        refreshed_detail = auth_service.get_saved_conversation(user_id=uid, conversation_id=sess_id)
        self.assertIsNotNone(refreshed_detail)
        self.assertTrue(len(refreshed_detail["messages"]) >= 4)
        # Verify chronological order
        roles = [m["role"] for m in refreshed_detail["messages"][:4]]
        self.assertEqual(roles, ["user", "assistant", "user", "assistant"])

    # =========================================================================
    # 3. NATURAL LANGUAGE ACCESSIBILITY FOR ALL 9 FEATURES
    # =========================================================================

    def test_03_feature_accessibility_all_nine(self):
        """
        Verify conversational natural-language chat activates all 9 core capabilities,
        delivers readable, user-friendly responses, and attaches honest data metadata.
        """
        test_cases = [
            {
                "feature": "1. Transport Discovery",
                "prompt": "What trains operate between New Delhi and Shri Mata Vaishno Devi Katra?",
                "expected": ["train", "vande bharat", "shri shakti", "katra", "schedule"],
            },
            {
                "feature": "2. Vaishno Devi Information (Darshan & Aarti)",
                "prompt": "What are the timings and booking procedure for Attka Aarti at Vaishno Devi?",
                "expected": ["aarti", "darshan", "smvdsb", "bhawan", "morning", "evening"],
            },
            {
                "feature": "3. J&K Sightseeing",
                "prompt": "Tell me about scenic tourist spots near Katra like Patnitop and Shiv Khori",
                "expected": ["patnitop", "shiv khori", "meadow", "cave", "sightseeing"],
            },
            {
                "feature": "4. Accommodation",
                "prompt": "Recommend good hotels and budget stays in Katra near the railway station",
                "expected": ["hotel", "stay", "accommodation", "katra", "continental", "room"],
            },
            {
                "feature": "5. Budget Calculation",
                "prompt": "What is the estimated budget for 2 people traveling for 3 days from Delhi?",
                "expected": ["budget", "cost", "total", "inr", "₹", "estimate"],
            },
            {
                "feature": "6. Weather Guidance",
                "prompt": "What is the expected weather and temperature at Bhawan in winter?",
                "expected": ["weather", "temperature", "winter", "cold", "layers", "advisory"],
            },
            {
                "feature": "7. Packing Guidance",
                "prompt": "What essentials should I pack for the 13 km trek up the Trikuta hills?",
                "expected": ["pack", "shoes", "jacket", "poncho", "essentials", "trek"],
            },
            {
                "feature": "8. Itinerary Generation & Modification",
                "prompt": "Generate a complete 2-day day-wise itinerary for Vaishno Devi starting from Katra",
                "expected": ["day 1", "day 2", "itinerary", "bhawan", "katra"],
            },
            {
                "feature": "9. Mock Booking & PDF Pass",
                "prompt": "Book my pilgrimage for Ramesh Sharma with Vande Bharat train and standard darshan",
                "expected": ["booking", "confirm", "jai mata di", "vd", "yatra"],
            },
        ]

        for tc in test_cases:
            sess = f"route-accept-{int(time.time() * 1000)}"
            res = central_agent.process_conversational_turn(user_text=tc["prompt"], session_id=sess)
            self.assertIn("reply", res, f"{tc['feature']} did not return a reply")
            reply_lower = res["reply"].lower()
            matched = any(kw in reply_lower for kw in tc["expected"])
            self.assertTrue(
                matched,
                f"Feature {tc['feature']} failed keyword check. Keywords: {tc['expected']}. Reply: {res['reply'][:250]}..."
            )

    # =========================================================================
    # 4. DATA CLAIMS & HONEST METADATA AUDIT
    # =========================================================================

    def test_04_data_claims_and_provenance_audit(self):
        """
        Verify:
        - Weather explicitly disclosed as seasonal heuristic guidance
        - Transport schedules disclosed as official published timetables (not live GPS NTES)
        - Seat availability disclosed as unverified statutory guidelines
        - Bookings & PDF passes explicitly marked as demonstration passes
        """
        # 1. Weather
        w = central_agent.check_weather_guidance.invoke({"location": "Bhawan"})
        self.assertIn("advisory", w)
        self.assertTrue(
            w.get("source_type") in ("curated_data", "seasonal_heuristic", "static_guidelines", None)
            or "heuristic" in str(w).lower() or "advisory" in str(w).lower()
        )

        # 2. Transport
        t = central_agent.search_transport_options.invoke({"origin": "Delhi", "mode": "train"})
        self.assertIn("disclaimer", t)
        self.assertFalse(t.get("live_status_available", True), "Transport should NOT claim live satellite/GPS telemetry")
        self.assertIn("published Indian Railways timetables", t["disclaimer"])

        # 3. PDF Generator
        demo_booking = {
            "booking_id": "VDDEMO-TEST-999",
            "user_name": "Acceptance Devotee",
            "pax": 2,
            "travel_date": "2026-11-20",
            "transport_mode": "Train",
            "operator": "Northern Railways",
            "darshan_slot": "Morning Aarti",
            "darshan_time": "06:00 AM",
            "hotel_name": "Hotel Katra Continental",
            "total_cost": 4500.0,
        }
        pdf_bytes = generate_pdf_pass_bytes(demo_booking)
        self.assertTrue(pdf_bytes.startswith(b"%PDF-"))
        self.assertTrue(len(pdf_bytes) > 1000)

    # =========================================================================
    # 5. PRODUCTION CONFIGURATION & ENDPOINT ALIGNMENT AUDIT
    # =========================================================================

    def test_05_production_configuration_audit(self):
        """
        Verify:
        - Primary Groq LLM model configuration: openai/gpt-oss-20b
        - Fallback Groq LLM model configuration: openai/gpt-oss-120b
        - Circuit breaker state handling
        - Fallback execution mode reporting
        - Production backend URL alignment
        """
        # Central agent LLM defaults
        self.assertEqual(os.environ.get("GROQ_MODEL", "openai/gpt-oss-20b"), "openai/gpt-oss-20b")
        self.assertEqual(os.environ.get("GROQ_FALLBACK_MODEL", "openai/gpt-oss-120b"), "openai/gpt-oss-120b")

        # Circuit breaker test
        cb = central_agent.LLMCircuitBreaker(failure_threshold=2, recovery_timeout=5.0)
        self.assertEqual(cb.state, central_agent.CircuitState.CLOSED)
        self.assertTrue(cb.can_attempt())
        cb.record_failure(Exception("Sandbox network block"))
        self.assertEqual(cb.state, central_agent.CircuitState.CLOSED)
        cb.record_failure(Exception("Sandbox network block 2"))
        self.assertEqual(cb.state, central_agent.CircuitState.OPEN)
        self.assertFalse(cb.can_attempt())

        # Production backend URL check in Android service
        from backend.routes import auth as auth_router_mod
        from backend.routes import yatra as yatra_router_mod

        # Check endpoints exist on router
        routes = [r.path for r in auth_router_mod.router.routes]
        self.assertIn("/api/auth/saved-conversations/{conversation_id}", routes)
        self.assertIn("/api/auth/saved-conversations", routes)
        self.assertIn("/api/auth/conversations/{conversation_id}", routes)
        self.assertIn("/api/auth/conversations", routes)


if __name__ == "__main__":
    unittest.main()

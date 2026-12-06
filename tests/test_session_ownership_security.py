"""
Security & Session Ownership Isolation Test Suite for Yatra AI
Verifies:
1. User A creates and saves a conversation with confidential pilgrimage details.
2. User B (authenticated attacker) attempts to resume User A's conversation using its ID.
3. User B receives HTTP 403 Forbidden on /api/chat and /api/chat/stream.
4. User B cannot resurrect or read User A's messages.
5. User B cannot append messages to User A's persisted conversation.
6. User A can legitimately resume, continue, and sync their own conversation.
7. Guest conversations remain isolated; unauthenticated requests cannot access User A's conversation.
"""

import os
import sys
import json
import time
import unittest
from datetime import datetime, timezone
from starlette.requests import Request
from fastapi import HTTPException

# Add repository root to path
sys.path.insert(0, os.path.abspath("."))

from agents import central_agent, coordinator, session_store
from agents.auth_service import auth_service, MockEmailProvider, set_email_provider
from backend.main import chat, chat_stream, ChatRequest, get_chat_history


def make_mock_request(token=None):
    """Helper creating a mock Starlette Request with Bearer token."""
    headers = []
    if token:
        headers.append((b"authorization", f"Bearer {token}".encode("utf-8")))
    scope = {
        "type": "http",
        "method": "POST",
        "headers": headers,
    }
    return Request(scope)


class TestSessionOwnershipSecurity(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        cls.mock_email = MockEmailProvider()
        set_email_provider(cls.mock_email)

    def setUp(self):
        # Setup User A
        self.email_a = f"alice_{int(time.time() * 1000)}@yatra.ai"
        auth_service.request_otp(self.email_a)
        otp_a = self.mock_email.get_latest_otp_for(self.email_a)
        ver_a = auth_service.verify_otp(self.email_a, otp_a)
        self.user_a = ver_a["user"]
        self.uid_a = self.user_a["user_id"]
        self.token_a = ver_a["session_token"]

        # Setup User B
        self.email_b = f"bob_{int(time.time() * 1000)}@yatra.ai"
        auth_service.request_otp(self.email_b)
        otp_b = self.mock_email.get_latest_otp_for(self.email_b)
        ver_b = auth_service.verify_otp(self.email_b, otp_b)
        self.user_b = ver_b["user"]
        self.uid_b = self.user_b["user_id"]
        self.token_b = ver_b["session_token"]

        # Setup User A's private conversation
        self.alice_session_id = f"alice-private-session-{int(time.time() * 1000)}"
        self.initial_messages = [
            {"role": "user", "content": "I am traveling with senior citizens and need helicopter bookings from Katra."},
            {"role": "assistant", "content": "Helicopter operations depart from Katra to Sanjichhat helipad."},
        ]
        auth_service.save_conversation(
            user_id=self.uid_a,
            title="Alice Confidential Yatra",
            messages=self.initial_messages,
            conversation_id=self.alice_session_id,
            trip_request={"origin": "Chandigarh", "duration_days": 2, "pax": 2},
        )

    # =========================================================================
    # TEST 1: User B cannot access User A's session via POST /api/chat
    # =========================================================================

    def test_01_user_b_rejected_on_api_chat(self):
        """User B attempts to resume User A's session via POST /api/chat. Must return HTTP 403."""
        # Evict from RAM to simulate cold server
        session_store.delete_session(self.alice_session_id)

        req_payload = ChatRequest(
            message="Show me our helicopter booking details",
            session_id=self.alice_session_id,
        )
        mock_req_b = make_mock_request(token=self.token_b)

        with self.assertRaises(HTTPException) as ctx:
            chat(request=req_payload, http_request=mock_req_b)

        self.assertEqual(ctx.exception.status_code, 403)
        self.assertIn("Access denied", ctx.exception.detail)

    # =========================================================================
    # TEST 2: User B cannot access User A's session via POST /api/chat/stream
    # =========================================================================

    def test_02_user_b_rejected_on_api_chat_stream(self):
        """User B attempts to resume User A's session via POST /api/chat/stream. Must return HTTP 403."""
        session_store.delete_session(self.alice_session_id)

        req_payload = ChatRequest(
            message="Stream my helicopter reservation details",
            session_id=self.alice_session_id,
        )
        mock_req_b = make_mock_request(token=self.token_b)

        with self.assertRaises(HTTPException) as ctx:
            chat_stream(request=req_payload, http_request=mock_req_b)

        self.assertEqual(ctx.exception.status_code, 403)
        self.assertIn("Access denied", ctx.exception.detail)

    # =========================================================================
    # TEST 3: Unauthenticated guest cannot access User A's session
    # =========================================================================

    def test_03_guest_rejected_on_authenticated_session(self):
        """Anonymous guest attempts to access User A's session. Must return HTTP 403."""
        session_store.delete_session(self.alice_session_id)

        req_payload = ChatRequest(
            message="What was previously planned?",
            session_id=self.alice_session_id,
        )
        mock_req_guest = make_mock_request(token=None)

        with self.assertRaises(HTTPException) as ctx:
            chat(request=req_payload, http_request=mock_req_guest)

        self.assertEqual(ctx.exception.status_code, 403)

    # =========================================================================
    # TEST 4: Direct central_agent call rejects resurrection for wrong user
    # =========================================================================

    def test_04_central_agent_refuses_resurrection_for_unauthorized_caller(self):
        """
        Direct invocation of central_agent.process_conversational_turn with User B's user_id
        or None must refuse to resurrect User A's messages.
        """
        session_store.delete_session(self.alice_session_id)

        # Call with User B's identity
        res_b = central_agent.process_conversational_turn(
            user_text="What helicopter details do we have?",
            session_id=self.alice_session_id,
            user_id=self.uid_b,
        )
        self.assertIn("reply", res_b)

        # Confirm User A's messages were NOT resurrected into RAM
        active_msgs = session_store.get_messages(self.alice_session_id)
        for m in active_msgs:
            self.assertNotIn("helicopter bookings from Katra", m.get("content", ""))

        # Confirm User A's saved record in DB was NOT polluted
        saved_doc = auth_service.get_saved_conversation(user_id=self.uid_a, conversation_id=self.alice_session_id)
        self.assertIsNotNone(saved_doc)
        self.assertEqual(len(saved_doc["messages"]), 2)
        self.assertEqual(saved_doc["messages"][0]["content"], self.initial_messages[0]["content"])

    # =========================================================================
    # TEST 5: Legitimate User A can resume and continue their conversation
    # =========================================================================

    def test_05_user_a_can_resume_and_continue_own_conversation(self):
        """User A resumes and continues their own conversation. Must succeed and preserve continuity."""
        session_store.delete_session(self.alice_session_id)

        req_payload = ChatRequest(
            message="What is the ticket price for the helicopter from Katra to Sanjichhat?",
            session_id=self.alice_session_id,
        )
        mock_req_a = make_mock_request(token=self.token_a)

        res = chat(request=req_payload, http_request=mock_req_a)
        self.assertIn("reply", res)

        # Check that session was rehydrated and contains User A's prior messages + new turn
        active_msgs = session_store.get_messages(self.alice_session_id)
        self.assertTrue(len(active_msgs) >= 4)
        self.assertIn("helicopter bookings from Katra", active_msgs[0]["content"])

        # Check DB sync updated User A's saved record
        updated_doc = auth_service.get_saved_conversation(user_id=self.uid_a, conversation_id=self.alice_session_id)
        self.assertTrue(len(updated_doc["messages"]) >= 4)

    # =========================================================================
    # TEST 6: Legitimate guest session proceeds without interference
    # =========================================================================

    def test_06_legitimate_guest_session_works_cleanly(self):
        """Unowned guest sessions work without false 403 blocks."""
        guest_sid = f"guest-session-{int(time.time() * 1000)}"
        req_payload = ChatRequest(
            message="Jai Mata Di! How far is Katra from Jammu by road?",
            session_id=guest_sid,
        )
        mock_req_guest = make_mock_request(token=None)

        res = chat(request=req_payload, http_request=mock_req_guest)
        self.assertIn("reply", res)
        self.assertTrue(len(res["reply"]) > 10)


if __name__ == "__main__":
    unittest.main()


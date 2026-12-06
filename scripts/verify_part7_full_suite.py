import json
import os
import sys

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if REPO_ROOT not in sys.path:
    sys.path.insert(0, REPO_ROOT)

import backend.main as bmain
import agents.coordinator as coordinator

queries_part7 = [
    "Jai Mata Di! I want to plan a 3-day trip to Vaishno Devi from Delhi for 2 adults",
    "We want to travel on 25 November and return on 28 November",
    "Show me train options from Delhi to Katra",
    "Select train 22439 Vande Bharat Express",
    "I don't want Niharika Complex. Show me other hotels",
    "Change my hotel to the second option",
    "What is the day-by-day itinerary?",
    "Review my booking details",
    "Proceed with booking",
    "Change my travel date to 27 November",
    "Show my previous bookings",
]

expected_intents = [
    "TRIP_PLANNING",
    "DATE_CHANGE",
    "TRAIN_SEARCH",
    "TRANSPORT_CHANGE",
    "HOTEL_CHANGE",
    "HOTEL_CHANGE",
    "ITINERARY",
    "BOOKING_REVIEW",
    "BOOKING_INTENT",
    "DATE_CHANGE",
    "MY_BOOKINGS",
]

def test_chat_queries():
    session_id = "part7_chat_test_session"
    print("=" * 65, flush=True)
    print("PART 7 ACCEPTANCE: TESTING 11 QUERIES ON POST /api/chat", flush=True)
    print("=" * 65, flush=True)

    for i, (q, exp_intent) in enumerate(zip(queries_part7, expected_intents), 1):
        req = bmain.ChatRequest(message=q, session_id=session_id)
        res = bmain.chat(req)
        intent = res.get("intent")
        status = res.get("status")
        reply = res.get("reply", "").replace("\n", " ")[:90]

        assert intent == exp_intent, f"Query {i} intent mismatch: expected {exp_intent}, got {intent}"
        print(f"[{i}/11] PASS | Intent: {intent:16} | Status: {status:18} | Query: '{q[:40]}...'", flush=True)
        print(f"       Reply Preview: {reply}...", flush=True)

def test_stream_queries():
    stream_session_id = "part7_stream_test_session"
    print("\n" + "=" * 65, flush=True)
    print("PART 7 ACCEPTANCE: TESTING 11 QUERIES ON POST /api/chat/stream", flush=True)
    print("=" * 65, flush=True)

    for i, (q, exp_intent) in enumerate(zip(queries_part7, expected_intents), 1):
        gen = coordinator.route_message_stream(
            user_text=q,
            session_id=stream_session_id,
        )
        done_ev = None
        for ev in gen:
            if ev.get("type") == "done":
                done_ev = ev

        assert done_ev is not None, f"Stream query {i} missing done event!"
        inner_res = done_ev.get("response", {})
        intent = inner_res.get("intent")
        status = inner_res.get("status")
        reply = inner_res.get("reply", "").replace("\n", " ")[:90]

        assert intent == exp_intent, f"Stream query {i} intent mismatch: expected {exp_intent}, got {intent}"
        print(f"[STREAM {i}/11] PASS | Intent: {intent:16} | Status: {status:18} | Query: '{q[:40]}...'", flush=True)
        print(f"              Reply Preview: {reply}...", flush=True)

def main():
    test_chat_queries()
    test_stream_queries()
    print("\n" + "=" * 65, flush=True)
    print("ALL 11 CONVERSATIONAL QUERIES PASSED WITH 100% ACCURACY ON BOTH CHAT AND STREAM!", flush=True)
    print("=" * 65, flush=True)

if __name__ == "__main__":
    main()

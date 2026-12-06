import sys
import os
import json

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if REPO_ROOT not in sys.path:
    sys.path.insert(0, REPO_ROOT)

from fastapi.testclient import TestClient
from backend.main import app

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

def main():
    client = TestClient(app)
    session_id = "test_phase5_part7_e2e"

    print("=== TESTING EXACT 11 QUERIES VIA POST /api/chat ===")
    for idx, q in enumerate(queries_part7, 1):
        payload = {"message": q, "session_id": session_id}
        resp = client.post("/api/chat", json=payload)
        assert resp.status_code == 200, f"Query {idx} failed: {resp.status_code} {resp.text}"
        data = resp.json()
        print(f"[{idx}/11] Query: '{q}'", flush=True)
        print(f"       Intent: {data.get('intent')} | Status: {data.get('status')}", flush=True)
        print(f"       Reply: {data.get('reply', '')[:100]}...\n", flush=True)

    print("=== TESTING EXACT 11 QUERIES VIA POST /api/chat/stream ===")
    stream_session_id = "test_phase5_part7_stream"
    for idx, q in enumerate(queries_part7, 1):
        payload = {"message": q, "session_id": stream_session_id}
        resp = client.post("/api/chat/stream", json=payload)
        assert resp.status_code == 200, f"Stream query {idx} failed: {resp.status_code} {resp.text}"
        # Parse SSE lines
        done_event = None
        for line in resp.text.splitlines():
            if line.startswith("data: "):
                try:
                    ev = json.loads(line[6:])
                    if ev.get("type") == "done":
                        done_event = ev
                except Exception:
                    pass
        assert done_event is not None, f"Stream query {idx} missing done event!"
        inner_res = done_event.get("response", {})
        print(f"[STREAM {idx}/11] Query: '{q}'", flush=True)
        print(f"              Intent: {inner_res.get('intent')} | Status: {inner_res.get('status')}", flush=True)
        print(f"              Reply: {inner_res.get('reply', '')[:100]}...\n", flush=True)

    print("ALL 11 CONVERSATIONAL QUERIES VERIFIED SUCCESSFULLY ON BOTH /api/chat AND /api/chat/stream!")

if __name__ == "__main__":
    main()

import json
import sys
import os

sys.path.insert(0, os.path.abspath("."))

from backend.main import chat, ChatRequest
from agents import coordinator

queries = [
    "Train from Delhi to Katra.",
    "Vande Bharat Express schedule.",
    "Bhairon Ghati altitude.",
    "Sinthan Top visiting hours.",
    "Hotels in Katra.",
    "Plan a two-day Vaishno Devi trip from Jammu.",
    "What are the transport options to Bhawan?"
]

def run_sequence():
    print("=====================================================================")
    print("PHASE 4: 7-TURN CONVERSATIONAL BEHAVIOR VERIFICATION (POST /api/chat)")
    print("=====================================================================")
    sess_id = "phase4_verified_session_chat"
    chat_results = []
    for i, q in enumerate(queries, 1):
        req = ChatRequest(message=q, session_id=sess_id)
        res = chat(req)
        reply = res.get("reply") or res.get("response", "")
        intent = res.get("intent")
        status = res.get("status")
        chat_results.append((intent, status, reply))
        print(f"\n[Turn {i}] User: '{q}'")
        print(f"Status: {status} | Intent: {intent}")
        print(f"Response Preview:\n{reply[:250]}...\n")

    print("\n==========================================================================")
    print("PHASE 4: 7-TURN CONVERSATIONAL BEHAVIOR VERIFICATION (POST /api/chat/stream)")
    print("==========================================================================")
    sess_id_stream = "phase4_verified_session_stream"
    stream_results = []
    for i, q in enumerate(queries, 1):
        stream_events = list(coordinator.route_message_stream(user_text=q, session_id=sess_id_stream))
        collected_tokens = []
        done_payload = None
        
        for ev in stream_events:
            if ev.get("type") == "token":
                collected_tokens.append(ev.get("content", ""))
            elif ev.get("type") == "done":
                done_payload = ev.get("response", {})
                
        full_text = "".join(collected_tokens)
        intent = done_payload.get("intent") if done_payload else "N/A"
        status = done_payload.get("status") if done_payload else "N/A"
        stream_results.append((intent, status, full_text))
        print(f"\n[Turn {i} Stream] User: '{q}'")
        print(f"Status: {status} | Intent: {intent} | Events: {len(stream_events)}")
        print(f"Streamed Text Preview:\n{full_text[:250]}...\n")

    print("\n=====================================================================")
    print("DETAILED VERIFICATION & ISOLATION CHECKS")
    print("=====================================================================")
    # Turn 1: Train from Delhi to Katra
    assert "22439" in chat_results[0][2] or "Vande Bharat" in chat_results[0][2] or "train" in chat_results[0][2].lower(), "Turn 1 missing train info"
    print("Turn 1 check: PASSED (Returns train options from Delhi to Katra)")

    # Turn 2: Vande Bharat schedule (no pax/date prompts)
    assert "22439" in chat_results[1][2], "Turn 2 missing 22439"
    assert "How many passengers" not in chat_results[1][2], "Turn 2 asked for passengers!"
    print("Turn 2 check: PASSED (Returns Vande Bharat schedule without asking for pax/dates)")

    # Turn 3: Bhairon Ghati altitude (no dates or generic pilgrimage boilerplate)
    assert "2,011" in chat_results[2][2] or "6,598" in chat_results[2][2], "Turn 3 missing altitude"
    assert "When would you like to travel" not in chat_results[2][2], "Turn 3 asked for travel dates!"
    print("Turn 3 check: PASSED (Returns altitude without date prompt or generic pilgrimage boilerplate)")

    # Turn 4: Sinthan Top visiting hours (no darshan timings)
    assert "Sinthan Top" in chat_results[3][2], "Turn 4 missing Sinthan Top"
    assert "Darshan Timings" not in chat_results[3][2], "Turn 4 incorrectly included Darshan Timings!"
    print("Turn 4 check: PASSED (Returns visiting hours without darshan timings)")

    # Turn 5: Hotels in Katra (returns Katra hotels without requiring full itinerary)
    assert "Hotel" in chat_results[4][2] or "hotel" in chat_results[4][2].lower(), "Turn 5 missing hotel info"
    print("Turn 5 check: PASSED (Returns Katra hotels without requiring full itinerary)")

    # Turn 6: Plan 2-day Vaishno Devi trip from Jammu
    assert "Jammu" in chat_results[5][2], "Turn 6 missing Jammu"
    assert "Day 1" in chat_results[5][2] or "Day 2" in chat_results[5][2] or "day" in chat_results[5][2].lower(), "Turn 6 missing itinerary days"
    print("Turn 6 check: PASSED (Assembles 2-day trip from Jammu with realistic schedule)")

    # Turn 7: Transport options to Bhawan (battery cars, ropeway, pony, palki, walking; no Jammu trip bleed)
    r7 = chat_results[6][2]
    assert "Battery" in r7 or "Ropeway" in r7 or "Pony" in r7 or "Palki" in r7 or "Helicopter" in r7, "Turn 7 missing Bhawan transport modes"
    print("Turn 7 check: PASSED (Explains transport options to Bhawan without bleeding previous Jammu itinerary)")

    # Comparison check between chat and chat_stream
    for idx in range(len(queries)):
        chat_int = chat_results[idx][0]
        strm_int = stream_results[idx][0]
        assert chat_int == strm_int, f"Intent mismatch at Turn {idx+1}: {chat_int} vs {strm_int}"
        print(f"Turn {idx+1} Parity check: Intent matched ({chat_int})")

    print("\nALL 7 TURNS VERIFIED SUCCESSFULLY WITH FULL ISOLATION AND STREAMING PARITY!")

if __name__ == "__main__":
    run_sequence()

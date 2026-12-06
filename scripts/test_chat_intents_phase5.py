import sys
import os

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if REPO_ROOT not in sys.path:
    sys.path.insert(0, REPO_ROOT)

from agents.conversation_agent import detect_intent
from agents.central_agent import process_conversational_turn

queries = [
    "Plan a Vaishno Devi trip from Delhi.",
    "I want to travel on 25 November.",
    "Change my travel date to 27 November.",
    "Show me hotels in Katra.",
    "I don't want Niharika Complex. Show me other hotels.",
    "Select another hotel.",
    "Change my hotel to the second option.",
    "Show me the complete booking.",
    "Change my train.",
    "Continue with booking.",
    "Show my previous bookings.",
]

def main():
    session_id = "test_phase5_trace_session"
    print("Testing Intent Recognition and Conversational Execution for Phase 5 Queries:")
    for q in queries:
        intent = detect_intent(q)
        res = process_conversational_turn(q, session_id=session_id)
        res_intent = res.get("intent")
        status = res.get("status")
        reply = res.get("reply", "")
        print("=" * 60)
        print(f"QUERY: {q}")
        print(f"DETECT_INTENT: {intent} | RES_INTENT: {res_intent} | STATUS: {status}")
        print(f"REPLY PREVIEW: {reply[:180]}...")

if __name__ == "__main__":
    main()


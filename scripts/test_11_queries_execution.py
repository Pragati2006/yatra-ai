import os
import sys

from agents.orchestrator import handle_bus_search_intent, handle_transport_change

session = {
    "session_id": "test-session-11",
    "state": {
        "requirements": {
            "origin": "Delhi",
            "destination": "Katra",
            "pax": 2,
            "duration_days": 4,
            "mode": "train"
        }
    }
}

queries = [
    "Show all buses from Delhi to Katra",
    "Show private buses from Delhi to Katra",
    "Show government buses from Delhi to Katra",
    "Show AC sleeper buses",
    "Show direct buses only",
    "Show connecting buses via Jammu",
    "Show buses from Chandigarh to Katra",
    "Show buses from Amritsar to Katra",
    "Which is the cheapest verified option?",
    "Compare bus and train travel",
    "Change my selected bus to Laxmi Holidays",
]

for idx, q in enumerate(queries, 1):
    print(f"\n==================== QUERY #{idx}: {q} ====================")
    if "Change my selected bus" in q:
        res = handle_transport_change(q, session)
    else:
        res = handle_bus_search_intent(q, session)
    print(f"Status: {res.get('status')}")
    print(f"Intent: {res.get('intent')}")
    reply = res.get('reply', '')
    print(f"Reply Preview (first 300 chars):\n{reply[:300]}...")
    if 'buses' in res:
        print(f"Total Buses returned: {len(res['buses'])}")


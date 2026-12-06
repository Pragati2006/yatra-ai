import sys
import os

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if REPO_ROOT not in sys.path:
    sys.path.insert(0, REPO_ROOT)

from agents.central_agent import process_conversational_turn

queries = [
    "Bus from Jammu to Katra",
    "Bus from Katra to Jammu",
    "Bus from Jammu to Udhampur",
    "Bus from Jammu to Srinagar",
    "Bus from Udhampur to Katra",
]

def main():
    all_passed = True
    for q in queries:
        print("=" * 60)
        print(f"QUERY: {q}")
        res = process_conversational_turn(q, session_id="test_bus_session")
        intent = res.get("intent")
        status = res.get("status")
        reply = res.get("reply", "")
        buses = res.get("buses", [])

        print(f"INTENT: {intent}")
        print(f"STATUS: {status}")
        print(f"BUSES FOUND: {len(buses)}")
        print("REPLY PREVIEW:")
        print(reply[:400])
        print("...")

        # Assertions
        assert intent == "BUS_SEARCH", f"Expected BUS_SEARCH, got {intent}"
        assert status == "SUCCESS", f"Expected SUCCESS, got {status}"
        assert len(buses) > 0, f"Expected at least 1 bus for query {q}"
        assert "Official Public Bus Transport" in reply, "Missing title in reply"
        assert "Schedule Classification" in reply, "Missing schedule classification"
        assert "Live GPS Tracking" in reply, "Missing live tracking label"
        assert "Fare Classification" in reply, "Missing fare classification"
        assert "Seat Availability" in reply, "Missing seat availability label"

    print("=" * 60)
    print("ALL 5 BUS CHAT QUERIES PASSED VERIFICATION!")

if __name__ == "__main__":
    main()


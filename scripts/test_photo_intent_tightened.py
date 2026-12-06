import sys
from pathlib import Path
repo_dir = Path("yatra-ai").resolve()
sys.path.insert(0, str(repo_dir))

from agents.coordinator import _resolve_destination_images

test_cases = [
    # Negative cases (procedural, transport, booking, timings, generic Katra)
    ("Show me train timings", 0, "Transport/timing inquiry must return 0 destination photos"),
    ("Show me helicopter booking procedure", 0, "Booking procedure inquiry must return 0 destination photos"),
    ("Which train should I take from Delhi?", 0, "Train route inquiry must return 0 destination photos"),
    ("How do I register for Yatra Parchi?", 0, "RFID/Parchi inquiry must return 0 destination photos"),
    ("Tell me about Katra", 0, "Generic Katra inquiry must return 0 photos (no generic town photos)"),
    ("What is the weather in Katra?", 0, "Weather inquiry must return 0 destination photos"),
    ("Where is the cloakroom locker at Katra?", 0, "Locker inquiry must return 0 destination photos"),
    ("Show me flight options from Delhi to Jammu", 0, "Flight search inquiry must return 0 destination photos"),
    
    # Positive cases (genuine destination queries & explicit photo requests)
    ("Show me Patnitop", 1, "Direct destination request 'Show me Patnitop' must return Patnitop photos"),
    ("Show me pictures of Patnitop.", 1, "Explicit photo request for Patnitop must return Patnitop photos"),
    ("Tell me about Baisaran Valley", 1, "Destination inquiry for Baisaran Valley must return destination photos"),
    ("Tell me about Baisaran Valley and show photographs.", 1, "Destination query with photo request must return photos"),
    ("Show pictures of Vaishno Devi Bhawan.", 1, "Explicit Bhawan photo request must return Bhawan photos"),
    ("What are the best places to visit in Pahalgam?", 1, "Sightseeing inquiry for Pahalgam must return Pahalgam photos"),
    ("Tell me about Bhairavnath Temple", 1, "Destination inquiry for Bhairavnath Temple must return photos"),
    ("Tell me about Nau Devi Cave Temple", 1, "Destination inquiry for Nau Devi Cave Temple must return photos"),
    ("Tell me about Akhnoor Fort", 1, "Destination inquiry for Akhnoor Fort must return photos"),
]

all_passed = True
print("Testing tightened photo intent in coordinator._resolve_destination_images...\n")

for query, expected_min_photos, reason in test_cases:
    imgs, meta = _resolve_destination_images(query)
    count = len(imgs)
    passed = (count >= expected_min_photos) if expected_min_photos > 0 else (count == 0)
    status_str = "PASS" if passed else "FAIL"
    if not passed:
        all_passed = False
    print(f"[{status_str}] \"{query}\" -> count={count}, meta={meta} | ({reason})")

if all_passed:
    print(f"\nALL {len(test_cases)} TEST CASES PASSED PERFECTLY!")
else:
    print("\nSOME TEST CASES FAILED!")
    sys.exit(1)


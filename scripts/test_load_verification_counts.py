from collections import Counter
from services.bus_schedules import load_curated_bus_schedules

schedules, meta = load_curated_bus_schedules()
print("Total loaded:", len(schedules))
counts = Counter([s.verification_status for s in schedules])
print("Verification counts:", counts)
for s in schedules:
    if s.verification_status != "verified_curated_source":
        print(f"Non-verified service: {s.service_id} -> {s.verification_status} ({s.notes})")


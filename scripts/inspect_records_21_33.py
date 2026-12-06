import json

with open("data/curated_bus_schedules.json", "r", encoding="utf-8") as f:
    data = json.load(f)

for i in range(20, len(data["schedules"])):
    s = data["schedules"][i]
    print(f"{i+1}. {s['service_id']}:")
    print(f"   op: {s.get('operator_name')}")
    print(f"   route: {s.get('origin_city')} -> {s.get('destination_city')}")
    print(f"   src_ref: {s.get('source_circular_reference')}")
    print(f"   src_url: {s.get('source_url')}")
    print(f"   bk_url: {s.get('booking_url')}")
    print(f"   status: {s.get('verification_status')}")
    print(f"   sub-verifs: route={bool(s.get('route_verification'))}, op={bool(s.get('operator_verification'))}, tt={bool(s.get('timetable_verification'))}, fare={bool(s.get('fare_verification'))}")


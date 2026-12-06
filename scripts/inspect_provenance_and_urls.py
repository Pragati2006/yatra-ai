import json

with open("data/curated_bus_schedules.json", "r", encoding="utf-8") as f:
    data = json.load(f)

schedules = data.get("schedules", [])

print(f"{'#':<3} | {'Service ID':<35} | {'Operator':<25} | {'Route':<22} | {'Status':<22} | {'Src URL':<35} | {'Booking URL'}")
print("-" * 150)
for idx, s in enumerate(schedules):
    sid = s.get("service_id", "")
    op = s.get("operator_name", "")[:24]
    route = f"{s.get('origin_city')}->{s.get('destination_city')}"[:21]
    stat = s.get("verification_status", "")[:21]
    src = s.get("source_url", "")
    bk = s.get("booking_url", "")
    print(f"{idx+1:<3} | {sid:<35} | {op:<25} | {route:<22} | {stat:<22} | {src:<35} | {bk}")


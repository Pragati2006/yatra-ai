import json

with open("data/curated_bus_schedules.json", "r", encoding="utf-8") as f:
    data = json.load(f)

schedules = data.get("schedules", [])

print(f"Total schedules to audit: {len(schedules)}")

audit_results = []

for idx, s in enumerate(schedules):
    sid = s.get("service_id")
    op = s.get("operator_name")
    op_type = s.get("operator_type")
    orig = s.get("origin_city")
    dest = s.get("destination_city")
    jt = s.get("journey_type")
    dep = s.get("departure_time")
    arr = s.get("arrival_time")
    dur = s.get("duration_hours")
    fmin = s.get("indicative_fare_min")
    fmax = s.get("indicative_fare_max")
    fclass = s.get("fare_classification")
    src_url = s.get("source_url")
    src_name = s.get("source_name")
    bk_url = s.get("booking_url")
    vstat = s.get("verification_status")
    b_pts = s.get("boarding_points", [])
    d_pts = s.get("dropping_points", [])

    # Check if homepage only
    is_homepage_src = src_url in ("https://jaktrans.jk.gov.in/", "https://jksrtc.co.in/", "https://www.hrtchp.com/", "https://punbusonline.com/", "https://www.laxmiholidays.com/", "https://www.zingbus.com/", "https://www.intrcity.com/", "https://www.ramdalaltravels.com/")
    is_homepage_bk = bk_url in ("https://jksrtc.co.in/", "https://www.hrtchp.com/", "https://punbusonline.com/", "https://www.laxmiholidays.com/", "https://www.zingbus.com/", "https://www.intrcity.com/", "https://www.ramdalaltravels.com/")

    audit_results.append({
        "index": idx + 1,
        "service_id": sid,
        "operator": op,
        "operator_type": op_type,
        "route": f"{orig} -> {dest}",
        "journey_type": jt,
        "timings": f"{dep} -> {arr} ({dur}h)",
        "fare": f"₹{fmin} - ₹{fmax} ({fclass})",
        "src_url": src_url,
        "is_homepage_src": is_homepage_src,
        "bk_url": bk_url,
        "is_homepage_bk": is_homepage_bk,
        "vstat": vstat,
    })

print(f"Audited {len(audit_results)} records successfully.")
for r in audit_results:
    print(f"#{r['index']} {r['service_id']}: {r['operator']} ({r['operator_type']}) | {r['route']} | {r['vstat']} | Src: {r['src_url']} | Bk: {r['bk_url']}")


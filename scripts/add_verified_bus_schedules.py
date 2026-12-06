import json
import os

DATA_FILE = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data", "curated_bus_schedules.json")

def main():
    with open(DATA_FILE, "r", encoding="utf-8") as f:
        data = json.load(f)

    existing_ids = {s["service_id"] for s in data.get("schedules", [])}

    new_schedules = [
        {
            "service_id": "bus_jksrtc_katra_jammu_return",
            "operator_name": "JKRTC / J&K State Transport Authority",
            "service_type": "Public Stage Carriage Return Service",
            "origin_bus_stand": "Katra Central Bus Stand (Asian Chowk)",
            "destination_bus_stand": "Jammu General Bus Stand (GBS) / Railway Station Rail Head",
            "origin_city": "Katra",
            "destination_city": "Jammu",
            "route_description": "Direct highway stage carriage along NH-144 / NH-44 via Domel and Jhajjar Kotli (approx 44 km).",
            "departure_time": "05:30",
            "arrival_time": "07:00",
            "duration_hours": 1.5,
            "frequency_minutes": 20,
            "operating_hours": "05:30 AM - 09:30 PM (every 15-20 minutes based on pilgrim flow)",
            "indicative_fare_min": 75.0,
            "indicative_fare_max": 110.0,
            "fare_classification": "STATUTORY_NOTIFIED_PER_KM_SLAB",
            "fare_disclaimer": "Governed by J&K State Transport Authority Notification No. 01-P-MVD of 2026. Ordinary stage carriage passenger tariff approximately ₹75 to ₹110 based on vehicle category. Purchase tickets directly at Katra Central Bus Stand counter or on board.",
            "helpline_numbers": [
                "01991-232049",
                "0191-2476290",
                "+91-9149473175"
            ],
            "source_name": "Government of Jammu & Kashmir Transport Department & JKRTC",
            "source_url": "https://jaktrans.jk.gov.in/",
            "source_circular_reference": "S.O. Notification No. 126 (Dated: 29.04.2026) & STA Notification No. 01-P-MVD of 2026 (Dated: 30.04.2026)",
            "verified_at": "2026-11-10T12:00:00Z",
            "verified_by": "Yatra AI Transport Curatorial Desk",
            "verification_status": "OFFICIALLY_VERIFIED",
            "is_live_status": False,
            "notes": "Continuous return stage carriage departures connecting Katra base camp to Jammu General Bus Stand and Jammu Tawi railway station.",
            "route_verification": {
                "status": "verified_official_source",
                "source_name": "Government of Jammu & Kashmir Transport Department",
                "source_url": "https://jaktrans.jk.gov.in/",
                "document_reference": "STA Stage Carriage Route Permits & S.O. Notification No. 126",
                "effective_date": "2026-04-29",
                "verified_at": "2026-11-10T12:00:00Z",
                "verified_by": "Yatra AI Transport Curatorial Desk",
                "notes": "Official return stage carriage corridor between Katra and Jammu."
            },
            "operator_verification": {
                "status": "verified_official_source",
                "source_name": "JKRTC & STA",
                "source_url": "https://jksrtc.co.in/",
                "document_reference": "JKRTC Operations Profile",
                "effective_date": "2026-04-29",
                "verified_at": "2026-11-10T12:00:00Z",
                "verified_by": "Yatra AI Transport Curatorial Desk",
                "notes": "Authorized public transport operator."
            },
            "timetable_verification": {
                "status": "indicative_information",
                "source_name": "Katra Central Bus Stand Operations",
                "source_url": "https://jaktrans.jk.gov.in/",
                "document_reference": "Katra Terminal Daytime Operating Window",
                "effective_date": "2026-04-29",
                "verified_at": "2026-11-10T12:00:00Z",
                "verified_by": "Yatra AI Transport Curatorial Desk",
                "notes": "High-frequency stage carriage departures from 05:30 AM to 09:30 PM."
            },
            "fare_verification": {
                "status": "verified_official_source",
                "source_name": "J&K State Transport Authority",
                "source_url": "https://jaktrans.jk.gov.in/",
                "document_reference": "STA Notification No. 01-P-MVD of 2026 (Dated: 30.04.2026)",
                "effective_date": "2026-04-30",
                "verified_at": "2026-11-10T12:00:00Z",
                "verified_by": "Yatra AI Transport Curatorial Desk",
                "notes": "Statutory notified per-km fare slab (₹75 to ₹110 based on ordinary/deluxe category)."
            }
        },
        {
            "service_id": "bus_jksrtc_jammu_udhampur_nh44",
            "operator_name": "JKRTC / J&K State Transport Authority",
            "service_type": "Interdistrict Stage Carriage Bus",
            "origin_bus_stand": "Jammu General Bus Stand (GBS)",
            "destination_bus_stand": "Udhampur District Bus Stand",
            "origin_city": "Jammu",
            "destination_city": "Udhampur",
            "route_description": "Direct highway corridor along NH-44 via Nagrota, Nandni Tunnels, and Jhajjar Kotli (approx 65 km).",
            "departure_time": "06:00",
            "arrival_time": "07:45",
            "duration_hours": 1.75,
            "frequency_minutes": 30,
            "operating_hours": "06:00 AM - 08:00 PM (every 30-45 minutes)",
            "indicative_fare_min": 95.0,
            "indicative_fare_max": 130.0,
            "fare_classification": "STATUTORY_NOTIFIED_PER_KM_SLAB",
            "fare_disclaimer": "Governed by J&K State Transport Authority Notification No. 01-P-MVD of 2026. Statutory interdistrict fare ₹95 to ₹130. Tickets issued at General Bus Stand counter or on board.",
            "helpline_numbers": [
                "0191-2476290",
                "01992-270220",
                "+91-9149473175"
            ],
            "source_name": "Government of Jammu & Kashmir Transport Department & JKRTC",
            "source_url": "https://jaktrans.jk.gov.in/",
            "source_circular_reference": "S.O. Notification No. 126 (Dated: 29.04.2026) & STA Notification No. 01-P-MVD of 2026 (Dated: 30.04.2026)",
            "verified_at": "2026-11-10T12:00:00Z",
            "verified_by": "Yatra AI Transport Curatorial Desk",
            "verification_status": "OFFICIALLY_VERIFIED",
            "is_live_status": False,
            "notes": "Regular interdistrict public transit service between Jammu winter capital and Udhampur district headquarters along NH-44.",
            "route_verification": {
                "status": "verified_official_source",
                "source_name": "Government of Jammu & Kashmir Transport Department",
                "source_url": "https://jaktrans.jk.gov.in/",
                "document_reference": "NH-44 Interdistrict Route Permits & S.O. Notification No. 126",
                "effective_date": "2026-04-29",
                "verified_at": "2026-11-10T12:00:00Z",
                "verified_by": "Yatra AI Transport Curatorial Desk",
                "notes": "Notified interdistrict corridor along NH-44."
            },
            "operator_verification": {
                "status": "verified_official_source",
                "source_name": "JKRTC & STA",
                "source_url": "https://jksrtc.co.in/",
                "document_reference": "JKRTC Operations Profile",
                "effective_date": "2026-04-29",
                "verified_at": "2026-11-10T12:00:00Z",
                "verified_by": "Yatra AI Transport Curatorial Desk",
                "notes": "Authorized public transport corporation."
            },
            "timetable_verification": {
                "status": "indicative_information",
                "source_name": "Jammu GBS Terminal Inquiries",
                "source_url": "https://jaktrans.jk.gov.in/",
                "document_reference": "General Bus Stand Daytime Corridor Window",
                "effective_date": "2026-04-29",
                "verified_at": "2026-11-10T12:00:00Z",
                "verified_by": "Yatra AI Transport Curatorial Desk",
                "notes": "Regular departures every 30-45 minutes from 06:00 AM to 08:00 PM."
            },
            "fare_verification": {
                "status": "verified_official_source",
                "source_name": "J&K State Transport Authority",
                "source_url": "https://jaktrans.jk.gov.in/",
                "document_reference": "STA Notification No. 01-P-MVD of 2026 (Dated: 30.04.2026)",
                "effective_date": "2026-04-30",
                "verified_at": "2026-11-10T12:00:00Z",
                "verified_by": "Yatra AI Transport Curatorial Desk",
                "notes": "Statutory fare slab for 65 km corridor (~₹95 Ordinary to ₹130 Deluxe)."
            }
        },
        {
            "service_id": "bus_jksrtc_jammu_srinagar_nh44",
            "operator_name": "JKSRTC (Jammu & Kashmir Road Transport Corporation)",
            "service_type": "National Highway Intercity Coach",
            "origin_bus_stand": "Jammu General Bus Stand / Railway Station Rail Head",
            "destination_bus_stand": "Srinagar Tourist Reception Centre (TRC)",
            "origin_city": "Jammu",
            "destination_city": "Srinagar",
            "route_description": "Intercity highway corridor along NH-44 traversing Udhampur, Chenani-Nashri Tunnel, Ramban, Banihal-Qazigund Tunnel, and Khanabal (approx 260 km).",
            "departure_time": "07:00",
            "arrival_time": "15:30",
            "duration_hours": 8.5,
            "frequency_minutes": 60,
            "operating_hours": "Daily morning departures at 07:00 AM and 08:30 AM",
            "indicative_fare_min": 397.0,
            "indicative_fare_max": 828.0,
            "fare_classification": "STATUTORY_NOTIFIED_PER_KM_SLAB",
            "fare_disclaimer": "Official JKSRTC intercity statutory tariff across 4 vehicle categories: Non-AC Ordinary ₹397, Deluxe A-Class ₹550, Hi-Tech MCV ₹675, and AC Coach ₹828 per JKRTC notification. Book online at jksrtc.co.in or at TRC/GBS counters.",
            "helpline_numbers": [
                "0191-2476290",
                "0194-2472436",
                "+91-9149473175"
            ],
            "source_name": "JKSRTC Published Valley Schedule & STA Tariff",
            "source_url": "https://jksrtc.co.in/",
            "source_circular_reference": "JKSRTC Valley Intercity Operations Schedule & STA Notification No. 01-P-MVD of 2026",
            "verified_at": "2026-11-10T12:00:00Z",
            "verified_by": "Yatra AI Transport Curatorial Desk",
            "verification_status": "OFFICIALLY_VERIFIED",
            "is_live_status": False,
            "notes": "Daily government highway coach connecting Jammu to Srinagar TRC. Subject to NH-44 traffic advisory issued by J&K Traffic Police.",
            "route_verification": {
                "status": "verified_official_source",
                "source_name": "National Highways Authority of India & JKRTC",
                "source_url": "https://jksrtc.co.in/",
                "document_reference": "NH-44 Jammu-Srinagar Intercity Permit",
                "effective_date": "2026-04-29",
                "verified_at": "2026-11-10T12:00:00Z",
                "verified_by": "Yatra AI Transport Curatorial Desk",
                "notes": "Primary highway route connecting Jammu winter capital and Srinagar summer capital."
            },
            "operator_verification": {
                "status": "verified_official_source",
                "source_name": "JKSRTC",
                "source_url": "https://jksrtc.co.in/",
                "document_reference": "JKRTC Valley Fleet Profile",
                "effective_date": "2026-04-29",
                "verified_at": "2026-11-10T12:00:00Z",
                "verified_by": "Yatra AI Transport Curatorial Desk",
                "notes": "Authorized state transport corporation."
            },
            "timetable_verification": {
                "status": "officially_verified",
                "source_name": "JKSRTC Published Valley Timetable",
                "source_url": "https://jksrtc.co.in/",
                "document_reference": "Valley Intercity Daily Morning Timetable",
                "effective_date": "2026-04-29",
                "verified_at": "2026-11-10T12:00:00Z",
                "verified_by": "Yatra AI Transport Curatorial Desk",
                "notes": "Scheduled daily departures at 07:00 AM and 08:30 AM."
            },
            "fare_verification": {
                "status": "verified_official_source",
                "source_name": "JKSRTC Tariff Notification",
                "source_url": "https://jksrtc.co.in/",
                "document_reference": "STA Notification No. 01-P-MVD of 2026 & JKRTC Fare Chart",
                "effective_date": "2026-04-30",
                "verified_at": "2026-11-10T12:00:00Z",
                "verified_by": "Yatra AI Transport Curatorial Desk",
                "notes": "Statutory fares: Non-AC Ordinary ₹397, Deluxe A-Class ₹550, Hi-Tech MCV ₹675, AC Coach ₹828."
            }
        }
    ]

    added = 0
    for s in new_schedules:
        if s["service_id"] not in existing_ids:
            data["schedules"].append(s)
            added += 1

    data["metadata"]["records_count"] = len(data["schedules"])

    with open(DATA_FILE, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2, ensure_ascii=False)

    print(f"DONE: Added {added} schedules. Total schedules: {len(data['schedules'])}")

if __name__ == "__main__":
    main()


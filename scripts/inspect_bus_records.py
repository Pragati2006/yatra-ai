import json

data = json.load(open('data/curated_bus_schedules.json', encoding='utf-8'))
schedules = data.get('schedules', [])

print(f"Total schedules in database: {len(schedules)}\n")

for i, s in enumerate(schedules):
    print(f"--- Record #{i+1}: {s.get('service_id')} ---")
    print(f"Operator: {s.get('operator_name')} | Type: {s.get('operator_type')}")
    print(f"Service Type / Bus Type: {s.get('service_type')} / {s.get('bus_type')}")
    print(f"Route: {s.get('origin_city')} ({s.get('origin_bus_stand')}) -> {s.get('destination_city')} ({s.get('destination_bus_stand')})")
    print(f"Boarding Points: {s.get('boarding_points')}")
    print(f"Dropping Points: {s.get('dropping_points')}")
    print(f"Journey Type: {s.get('journey_type')}")
    print(f"Timings: Dep {s.get('departure_time')}, Arr {s.get('arrival_time')}, Operating Hours: {s.get('operating_hours')}")
    print(f"Duration: {s.get('duration_hours')} hrs | Frequency: {s.get('frequency_minutes')} mins")
    print(f"Fare: Min ₹{s.get('indicative_fare_min')} - Max ₹{s.get('indicative_fare_max')} | Classification: {s.get('fare_classification')}")
    print(f"Fare Disclaimer: {s.get('fare_disclaimer')}")
    print(f"Source Name: {s.get('source_name')}")
    print(f"Source URL: {s.get('source_url')}")
    print(f"Booking URL: {s.get('booking_url')}")
    print(f"Verification Status: {s.get('verification_status')}")
    print(f"Verified At / By: {s.get('verified_at')} / {s.get('verified_by')}")
    print(f"Route Verif: {s.get('route_verification')}")
    print(f"Operator Verif: {s.get('operator_verification')}")
    print(f"Timetable Verif: {s.get('timetable_verification')}")
    print(f"Fare Verif: {s.get('fare_verification')}")
    print(f"Notes: {s.get('notes')}")
    print()


import unittest
from datetime import date, datetime, timezone
from unittest.mock import MagicMock, patch

import requests

import weather
from agents import central_agent, coordinator, language_service, orchestrator
from services.accommodation_catalog import search_hotels_for_orchestrator


class TestPhase88143WeatherAndAccommodation(unittest.TestCase):
    def setUp(self):
        weather.clear_weather_cache()

    def test_01_seasonal_fallback_does_not_fabricate_wind_or_precip(self):
        fb = weather._seasonal_fallback(date(2026, 12, 12), location_key="bhawan")
        self.assertEqual(fb["location_key"], "bhawan")
        self.assertEqual(fb["elevation_m"], 1585)
        self.assertIsNone(fb["temperature_c"])
        self.assertIsNone(fb["humidity_pct"])
        self.assertIsNone(fb["wind_speed_kmh"], "Fallback must return None wind_speed_kmh, never 0.0")
        self.assertIsNone(fb["wind_speed_max_kmh"])
        self.assertIsNone(fb["precipitation_mm"])
        self.assertIsNone(fb["precipitation_probability_pct"])
        self.assertEqual(fb["daily_forecast"], [])
        self.assertEqual(fb["freshness_status"], "fallback")

    @patch("requests.get")
    def test_02_open_meteo_extracts_current_wind_humidity_and_preserves_genuine_zero(self, mock_get):
        mock_resp = MagicMock(spec=requests.Response)
        mock_resp.status_code = 200
        mock_resp.raise_for_status = MagicMock()
        mock_resp.json.return_value = {
            "elevation": 1400.0,
            "timezone": "Asia/Kolkata",
            "utc_offset_seconds": 19800,
            "current": {
                "time": "2026-12-12T10:00",
                "temperature_2m": 0.0,
                "relative_humidity_2m": 64,
                "apparent_temperature": -1.5,
                "precipitation": 0.0,
                "weather_code": 1,
                "wind_speed_10m": 0.0,
            },
            "daily": {
                "time": ["2026-12-12", "2026-12-13"],
                "weather_code": [1, 2],
                "temperature_2m_max": [12.0, 13.0],
                "temperature_2m_min": [2.0, 3.0],
                "apparent_temperature_max": [11.0, 12.0],
                "apparent_temperature_min": [1.0, 2.0],
                "precipitation_sum": [0.0, 1.2],
                "precipitation_probability_max": [0, 35],
                "wind_speed_10m_max": [14.2, 16.0],
            },
        }
        mock_get.return_value = mock_resp

        res = weather.fetch_location_weather("ardhkuwari", target_date=weather.get_ist_today())
        self.assertEqual(res["temperature_c"], 0.0)
        self.assertEqual(res["wind_speed_kmh"], 0.0, "Genuine live 0.0 km/h wind must be preserved")
        self.assertEqual(res["wind_speed_max_kmh"], 14.2)
        self.assertEqual(res["humidity_pct"], 64)
        self.assertEqual(res["precipitation_probability_pct"], 0)
        self.assertEqual(len(res["daily_forecast"]), 2)

    @patch("requests.get")
    def test_03_open_meteo_bounded_retry_on_timeout(self, mock_get):
        ok_resp = MagicMock(spec=requests.Response)
        ok_resp.status_code = 200
        ok_resp.raise_for_status = MagicMock()
        ok_resp.json.return_value = {
            "elevation": 750.0,
            "timezone": "Asia/Kolkata",
            "utc_offset_seconds": 19800,
            "current": {"time": "2026-12-12T10:00", "temperature_2m": 18.0, "relative_humidity_2m": 50, "wind_speed_10m": 9.4},
            "daily": {
                "time": ["2026-12-12"],
                "weather_code": [0],
                "temperature_2m_max": [20.0],
                "temperature_2m_min": [8.0],
                "precipitation_sum": [0.0],
                "precipitation_probability_max": [5],
                "wind_speed_10m_max": [12.0],
            },
        }
        mock_get.side_effect = [requests.exceptions.Timeout("Transient connect timeout"), ok_resp]

        res = weather.fetch_location_weather("katra", target_date=weather.get_ist_today(), use_cache=False)
        self.assertEqual(res["freshness_status"], "live")
        self.assertEqual(res["wind_speed_kmh"], 9.4)
        self.assertEqual(mock_get.call_count, 2)

    def test_04_ist_date_rollover_19_utc_equals_next_calendar_day(self):
        # 19:00 UTC on 2026-12-12 is 00:30 IST on 2026-12-13
        utc_evening = datetime(2026, 12, 12, 19, 0, tzinfo=timezone.utc)
        with patch("weather.get_ist_now", return_value=utc_evening.astimezone(weather.IST_TZ)):
            self.assertEqual(weather.get_ist_today(), date(2026, 12, 13))

    def test_05_chat_and_localized_weather_report_missing_fallback_wind_honestly(self):
        with patch("weather.fetch_location_weather") as mock_fetch:
            mock_fetch.return_value = weather._seasonal_fallback(weather.get_ist_today(), "bhawan")
            res = coordinator.process_weather_message("What is the weather at Bhawan?")
            self.assertIn("Not available (seasonal estimate)", res["reply"])
            self.assertNotIn("0.0 km/h", res["reply"])

            for lang, expected_phrase in [
                ("hi", "उपलब्ध नहीं (मौसमी अनुमान)"),
                ("ur", "دستیاب نہیں (موسمی اندازہ)"),
                ("pa", "ਉਪਲਬਧ ਨਹੀਂ (ਮੌਸਮੀ ਅਨੁਮਾਨ)"),
            ]:
                loc_reply = language_service.render_localized_weather_reply(res["weather"], lang)
                self.assertIn(expected_phrase, loc_reply)
                self.assertNotIn("0.0 km/h", loc_reply)

    def test_06_weather_location_isolation_and_elevations(self):
        self.assertEqual(weather.PILGRIMAGE_LOCATIONS["katra"]["elevation_m"], 750)
        self.assertEqual(weather.PILGRIMAGE_LOCATIONS["ardhkuwari"]["elevation_m"], 1400)
        self.assertEqual(weather.PILGRIMAGE_LOCATIONS["bhawan"]["elevation_m"], 1585)
        self.assertEqual(weather.PILGRIMAGE_LOCATIONS["bhairon"]["elevation_m"], 2011)

        with patch("requests.get", side_effect=requests.exceptions.ConnectionError("Offline")):
            res = weather.get_multi_location_weather("all")
            self.assertEqual(len(res["locations"]), 4)
            keys = [loc["location_key"] for loc in res["locations"]]
            self.assertEqual(keys, ["katra", "ardhkuwari", "bhawan", "bhairon"])

    def test_07_accommodation_catalog_count_uniqueness_and_empty_orchestrator_safety(self):
        hotels = search_hotels_for_orchestrator("2026-12-20")
        self.assertGreaterEqual(len(hotels), 10)
        ids = [h["property_id"] for h in hotels]
        names = [h["name"] for h in hotels]
        self.assertEqual(len(ids), len(set(ids)), "Accommodation property IDs must be unique")
        self.assertEqual(len(names), len(set(names)), "Accommodation names must be unique")
        # Enriched legacy record preserves tariffs and NOT_CHECKED
        self.assertGreaterEqual(len(hotels[0].get("tariffs", [])), 1)
        self.assertIsNone(hotels[0]["rooms_available"])

        with patch("services.accommodation_catalog.search_hotels_with_status", return_value=([], "NO_MATCHING_PROPERTIES")):
            plan = orchestrator.coordinate_plan({
                "origin": "Delhi",
                "start_date": "2026-12-20",
                "duration_days": 3,
                "pax": 2,
            })
            self.assertIsNone(plan["selected_options"]["accommodation"])

    def test_08_weather_chat_omits_redundant_open_meteo_disclaimer_preserves_attribution_and_fallback(self):
        live_multi = {
            "is_multi_location": True,
            "source": "forecast",
            "freshness_status": "live",
            "source_name": "Open-Meteo Weather API",
            "disclaimer": weather.MOUNTAIN_WEATHER_DISCLAIMER,
            "advisory": "Carry warm layers for evening darshan.",
            "locations": [
                {
                    "location": "Katra Town",
                    "location_key": "katra",
                    "elevation_m": 750,
                    "condition": "Clear",
                    "low_c": 9,
                    "high_c": 21,
                    "temperature_c": 16,
                    "precipitation_probability_pct": 10,
                    "wind_speed_kmh": 8.0,
                },
                {
                    "location": "Vaishno Devi Bhawan",
                    "location_key": "bhawan",
                    "elevation_m": 1585,
                    "condition": "Cool & breezy",
                    "low_c": 4,
                    "high_c": 14,
                    "temperature_c": 10,
                    "precipitation_probability_pct": 15,
                    "wind_speed_kmh": 14.0,
                },
            ],
            "comparison": {
                "summary_text": "Bhawan is ~6°C cooler than Katra Town.",
            },
        }

        with patch("weather.get_multi_location_weather", return_value=live_multi):
            direct = coordinator.process_weather_message("Current weather at Katra & Bhawan")
            routed = coordinator.route_message(
                user_text="Current weather at Katra & Bhawan",
                conversation_language="en-IN",
            )
            stream_events = list(
                coordinator.route_message_stream(
                    user_text="Current weather at Katra & Bhawan",
                    conversation_language="en-IN",
                )
            )

        done_events = [evt for evt in stream_events if evt.get("type") == "done"]
        self.assertEqual(len(done_events), 1)
        stream_reply = (done_events[0].get("response") or {}).get("reply", "")
        streamed_chunks = "".join(evt.get("content", "") for evt in stream_events if evt.get("type") == "token")
        self.assertEqual(streamed_chunks, stream_reply)

        for reply in (direct["reply"], routed["reply"], stream_reply):
            self.assertNotIn("Model-based numerical forecast from Open-Meteo", reply)
            self.assertNotIn("on-site shrine sensor", reply)
            self.assertIn("Live Forecast (Open-Meteo)", reply)
            self.assertIn("Pilgrim Advisory:", reply)
            self.assertIn("750 m", reply)
            self.assertIn("1585 m", reply)
            self.assertIn("9°C to 21°C", reply)
            self.assertIn("4°C to 14°C", reply)
            self.assertIn("Elevation & Climate Comparison", reply)

        # Structured weather provenance remains intact for Weather tab detail views & tests
        with patch("weather.get_multi_location_weather", return_value=live_multi):
            self.assertIn("Open-Meteo", live_multi["disclaimer"])

        # Offline fallback path preserves Seasonal Climate Estimate + SEASONAL_FALLBACK_DISCLAIMER
        weather.clear_weather_cache()
        with patch("requests.get", side_effect=requests.ConnectionError("offline")):
            fallback_res = coordinator.process_weather_message("Current weather at Katra & Bhawan")

        fallback_reply = fallback_res["reply"]
        self.assertIn("Seasonal Climate Estimate", fallback_reply)
        self.assertIn(weather.SEASONAL_FALLBACK_DISCLAIMER, fallback_reply)
        self.assertNotIn("Model-based numerical forecast from Open-Meteo", fallback_reply)

        # Non-weather chat path stays unaffected
        non_weather = coordinator.route_message(
            user_text="What is the history of Katra?",
            conversation_language="en-IN",
        )
        self.assertNotEqual(non_weather.get("intent"), "WEATHER")
        self.assertTrue(bool((non_weather.get("reply") or "").strip()))


if __name__ == "__main__":
    unittest.main()


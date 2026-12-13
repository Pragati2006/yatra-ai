"""
Phase 8.8.144 — Multilingual Response Purity & Zero English Leakage Tests.

Covers:
1. Ordinary Q&A (registration, helicopter, battery car, help, greeting) in hi/ur/pa.
2. Live weather responses (including condition & advisory translation) in hi/ur/pa.
3. Seasonal fallback weather responses across cold/monsoon/pleasant scenarios in hi/ur/pa.
4. Accommodation & hotel responses in hi/ur/pa (preserving official names, zero English prose).
5. Sightseeing & tourism responses in hi/ur/pa.
6. Train, flight & bus schedule responses in hi/ur/pa (official names/codes preserved, zero English labels).
7. Itinerary generation & structured rendering in hi/ur/pa (zero leaked English day titles).
8. Booking handoff & confirmation disclosures in hi/ur/pa.
9. Mocked tool-calling / LLM drift catching: single leaked English sentence or inline English words caught by purity guard and rewritten/localized.
10. Backend /api/chat & /api/chat/stream localized error envelopes in hi/ur/pa.
11. Streaming responses (process_conversational_turn_stream & SSE) in hi/ur/pa.
12. English mode & Auto language mode preservation + mongodb_agent language-scoped caching.
"""

import json
import os
import unittest
import uuid
from unittest.mock import MagicMock, patch

from agents import central_agent, language_service, orchestrator
from backend import main as backend_main
import mongodb_agent


class TestPhase88144MultilingualPurity(unittest.TestCase):
    def assertPureTargetLanguage(self, text: str, lang: str, context: str = ""):
        purity = language_service.validate_reply_script_purity(text, lang)
        self.assertTrue(
            purity.get("is_pure"),
            f"Purity check failed ({context}) for lang={lang}: {purity}\nReply:\n{text}",
        )

    def test_01_purity_validator_catches_subtle_english_sentence_and_word_leaks(self):
        # 1. Mixed Hindi + inline English words ("weather", "pleasant", "booking") inside long Hindi prose
        mixed_inline = (
            "🙏 **जय माता दी!** श्री माता वैष्णो देवी यात्रा पर जाने वाले सभी श्रद्धालुओं के लिए आज का weather "
            "काफी pleasant रहने वाला है और कटरा में आपकी hotel booking और दर्शन की व्यवस्था बिल्कुल सुचारु है।"
        )
        res_inline = language_service.validate_reply_script_purity(mixed_inline, "hi")
        self.assertFalse(res_inline["is_pure"], f"Expected mixed Hindi+English inline words to fail purity: {res_inline}")

        # 2. Hindi reply + single trailing English sentence (used to slip under old 20% Latin threshold)
        mixed_sentence = (
            "🙏 **जय माता दी!** कटरा से सांझीछत हेलीकॉप्टर सेवा लगभग 8 मिनट में पहुँचती है और इसका एकतरफा किराया ₹2,100 है। "
            "श्रद्धालु आधिकारिक वेबसाइट maavaishnodevi.org से ऑनलाइन बुकिंग कर सकते हैं और पहचान पत्र साथ रखें। "
            "Please check the official portal for any last minute schedule changes before departure."
        )
        res_sent = language_service.validate_reply_script_purity(mixed_sentence, "hi")
        self.assertFalse(res_sent["is_pure"], f"Expected trailing English sentence to fail purity: {res_sent}")

        # 3. Pure Hindi reply WITH legitimate official proper nouns/codes MUST PASS
        pure_with_entities = (
            "🙏 **जय माता दी!** नई दिल्ली से कटरा (SVDK) के लिए **22439 - Vande Bharat Express** सुबह 06:00 AM पर रवाना होती है "
            "और **irctc.co.in** पर टिकट बुकिंग उपलब्ध है। यात्रा के लिए RFID कार्ड अनिवार्य है।"
        )
        res_pure = language_service.validate_reply_script_purity(pure_with_entities, "hi")
        self.assertTrue(res_pure["is_pure"], f"Expected pure Hindi with official names/codes to pass: {res_pure}")

    def test_02_ordinary_qa_across_hi_ur_pa(self):
        queries = [
            "Hello",
            "How can I get RFID Yatra Parchi?",
            "Tell me about helicopter from Katra to Sanjichhat",
            "What is battery car fare for senior citizens?",
        ]
        with patch.dict(os.environ, {"GROQ_API_KEY": ""}):
            for q in queries:
                for lang in ("hi", "ur", "pa"):
                    res = central_agent.process_conversational_turn(
                        q,
                        session_id=f"p88144-qa-{abs(hash(q))}-{lang}",
                        conversation_language=lang,
                    )
                    self.assertEqual(res["response_language"], lang)
                    self.assertPureTargetLanguage(res["reply"], lang, f"QA: {q}")

    def test_03_live_weather_localized_with_zero_english_advisory_leak(self):
        live_weather = {
            "status": "OK",
            "location": "Vaishno Devi Bhawan",
            "location_key": "bhawan",
            "elevation_m": 1585,
            "date": "2026-12-13",
            "summary": "Partly cloudy",
            "condition": "Partly cloudy",
            "low_c": 3,
            "high_c": 13,
            "temperature_c": 8.4,
            "humidity_pct": 62,
            "precipitation_probability_pct": 30,
            "wind_speed_kmh": 14.0,
            "freshness_status": "live",
            "advisory": (
                "Chance of scattered rain showers; keep an umbrella or light rain protection handy. "
                "Cold night temperatures at Bhawan (~5,200 ft); warm woollens and thermal layers strongly advised for evening/night Darshan and Aarti."
            ),
            "locations": [
                {
                    "location": "Vaishno Devi Bhawan",
                    "location_key": "bhawan",
                    "elevation_m": 1585,
                    "date": "2026-12-13",
                    "condition": "Partly cloudy",
                    "low_c": 3,
                    "high_c": 13,
                    "temperature_c": 8.4,
                    "humidity_pct": 62,
                    "precipitation_probability_pct": 30,
                    "wind_speed_kmh": 14.0,
                    "freshness_status": "live",
                    "advisory": (
                        "Chance of scattered rain showers; keep an umbrella or light rain protection handy. "
                        "Cold night temperatures at Bhawan (~5,200 ft); warm woollens and thermal layers strongly advised for evening/night Darshan and Aarti."
                    ),
                }
            ],
        }
        with patch.dict(os.environ, {"GROQ_API_KEY": ""}), patch(
            "weather.get_multi_location_weather", return_value=live_weather
        ), patch("agents.tools.check_weather_tool") as mock_tool:
            mock_tool.invoke.return_value = live_weather
            for lang in ("hi", "ur", "pa"):
                res = central_agent.process_conversational_turn(
                    "Bhawan weather today",
                    session_id=f"p88144-live-w-{lang}",
                    conversation_language=lang,
                )
                self.assertEqual(res["response_language"], lang)
                reply = res["reply"]
                self.assertNotIn("Partly cloudy", reply)
                self.assertNotIn("Chance of scattered", reply)
                self.assertNotIn("Cold night temperatures", reply)
                for num in ("8.4", "3°C", "13°C", "30%", "14.0", "62%", "1585"):
                    self.assertIn(num, reply)
                self.assertPureTargetLanguage(reply, lang, "live weather")

    def test_04_weather_seasonal_fallback_localized_purely(self):
        seasonal_weather = {
            "status": "OK",
            "location": "Bhairon Temple",
            "location_key": "bhairon",
            "elevation_m": 2011,
            "date": "2026-12-20",
            "condition": "Sub-zero freeze, icy winds and snow",
            "summary": "Sub-zero freeze, icy winds and snow",
            "low_c": -2,
            "high_c": 7,
            "temperature_c": None,
            "precipitation_probability_pct": None,
            "wind_speed_kmh": None,
            "freshness_status": "fallback",
            "weather_type": "seasonal_estimate",
            "advisory": "Sub-zero conditions; heavy winter gear and gloves required.",
            "locations": [
                {
                    "location": "Bhairon Temple",
                    "location_key": "bhairon",
                    "elevation_m": 2011,
                    "date": "2026-12-20",
                    "condition": "Sub-zero freeze, icy winds and snow",
                    "low_c": -2,
                    "high_c": 7,
                    "freshness_status": "fallback",
                    "weather_type": "seasonal_estimate",
                    "advisory": "Sub-zero conditions; heavy winter gear and gloves required.",
                }
            ],
        }
        with patch.dict(os.environ, {"GROQ_API_KEY": ""}), patch(
            "weather.get_multi_location_weather", return_value=seasonal_weather
        ), patch("agents.tools.check_weather_tool") as mock_tool:
            mock_tool.invoke.return_value = seasonal_weather
            for lang in ("hi", "ur", "pa"):
                res = central_agent.process_conversational_turn(
                    "Bhairon weather",
                    session_id=f"p88144-fb-w-{lang}",
                    conversation_language=lang,
                )
                reply = res["reply"]
                self.assertNotIn("Sub-zero", reply)
                self.assertNotIn("heavy winter gear", reply)
                self.assertIn("-2°C", reply)
                self.assertIn("7°C", reply)
                self.assertPureTargetLanguage(reply, lang, "seasonal fallback weather")

    def test_05_transport_schedules_trains_flights_buses_localized_purely(self):
        train_res = {
            "intent": "TRAIN_SEARCH",
            "status": "SUCCESS",
            "reply": "Available Trains from New Delhi to SVDK: Vande Bharat Express...",
            "trains": [
                {
                    "train_number": "22439",
                    "train_name": "Vande Bharat Express",
                    "origin_station_name": "New Delhi",
                    "destination_station_name": "SVDK",
                    "departure_time": "06:00 AM",
                    "arrival_time": "02:05 PM",
                    "duration_hours": 8,
                    "days_of_operation": ["Daily"],
                    "travel_classes": ["CC", "EC"],
                }
            ],
        }
        flight_res = {
            "intent": "FLIGHT_SEARCH",
            "status": "SUCCESS",
            "reply": "Flights to Jammu (IXJ)",
            "flights": [
                {
                    "flight_no": "IndiGo 6E-2121",
                    "price_inr": "₹4,850",
                    "departure_time": "08:15 AM",
                    "arrival_time": "09:40 AM",
                    "duration_desc": "1h 25m",
                }
            ],
        }
        bus_res = {
            "intent": "BUS_SEARCH",
            "status": "SUCCESS",
            "reply": "Buses to Katra",
            "buses": [
                {
                    "operator": "JKRTC",
                    "route": "Jammu to Katra",
                    "fare_inr": "₹250",
                    "departure_time": "07:00 AM",
                    "arrival_time": "09:00 AM",
                }
            ],
        }
        for payload, label in ((train_res, "trains"), (flight_res, "flights"), (bus_res, "buses")):
            for lang in ("hi", "ur", "pa"):
                with patch.object(central_agent, "_process_conversational_turn_impl", return_value=dict(payload)):
                    out = central_agent.process_conversational_turn(
                        "Show options",
                        session_id=f"p88144-{label}-{lang}",
                        conversation_language=lang,
                    )
                    self.assertEqual(out["response_language"], lang)
                    self.assertNotIn("Available Trains", out["reply"])
                    self.assertNotIn("Departure:", out["reply"])
                    self.assertNotIn("Arrival:", out["reply"])
                    self.assertPureTargetLanguage(out["reply"], lang, label)
                    if label == "trains":
                        self.assertIn("22439", out["reply"])
                        self.assertIn("Vande Bharat Express", out["reply"])
                        self.assertIn("SVDK", out["reply"])
                    elif label == "flights":
                        self.assertIn("6E-2121", out["reply"])
                        self.assertIn("₹4,850", out["reply"])
                    else:
                        self.assertIn("JKRTC", out["reply"])
                        self.assertIn("₹250", out["reply"])

    def test_06_hotels_and_itinerary_and_booking_handoff_localized_purely(self):
        hotel_payload = {
            "intent": "HOTEL_SEARCH",
            "status": "SUCCESS",
            "reply": "Available hotels in Katra: Hotel Asia Vaishno Devi...",
            "available_hotels": [
                {"name": "Hotel Asia Vaishno Devi", "location": "Katra", "price_per_night": 3200},
                {"name": "Niharika Complex", "location": "Katra", "price_per_night": 1100},
            ],
        }
        itin_payload = {
            "intent": "ITINERARY",
            "status": "SUCCESS",
            "reply": "Day 1: Arrival at Katra & Rest\nDay 2: Trek to Bhawan & Evening Aarti",
            "itinerary": [
                {"day": 1, "title": "Arrival at Katra & Rest"},
                {"day": 2, "title": "Trek to Bhawan & Evening Aarti"},
                {"day": 3, "title": "Bhairon Temple & Return Journey"},
            ],
            "budget_evaluation": {"grand_total": 14500},
        }
        booking_payload = {
            "intent": "BOOKING_INTENT",
            "action": "NAVIGATE_TO_BOOKING",
            "status": "NAVIGATE_TO_BOOKING",
            "reply": "Proceed to booking confirmation wizard.",
            "request": {"origin": "New Delhi", "destination": "Katra", "pax": 2, "start_date": "2026-12-25"},
            "budget_evaluation": {"grand_total": 18200},
        }
        for payload, label in ((hotel_payload, "hotels"), (itin_payload, "itinerary"), (booking_payload, "booking")):
            for lang in ("hi", "ur", "pa"):
                with patch.dict(os.environ, {"GROQ_API_KEY": ""}), patch.object(
                    central_agent, "_process_conversational_turn_impl", return_value=dict(payload)
                ):
                    out = central_agent.process_conversational_turn(
                        "Show details",
                        session_id=f"p88144-{label}-{lang}",
                        conversation_language=lang,
                    )
                    self.assertPureTargetLanguage(out["reply"], lang, label)
                    if label == "hotels":
                        self.assertIn("Hotel Asia Vaishno Devi", out["reply"])
                        self.assertIn("₹3200", out["reply"])
                    elif label == "itinerary":
                        self.assertIn("₹14500", out["reply"])
                        self.assertNotIn("Arrival at Katra", out["reply"])
                    elif label == "booking":
                        self.assertIn("₹18,200", out["reply"])
                        self.assertNotIn("Proceed to booking confirmation wizard", out["reply"])

    def test_07_sightseeing_and_tool_calling_leak_rewritten_by_purity_guard(self):
        # First LLM response mixes Hindi and English prose; rewrite pass returns pure Hindi
        leaked_reply = (
            "🙏 **जय माता दी!** भैरोंनाथ मंदिर भवन से 2.5 किमी ऊपर स्थित है। "
            "Important Notes: Visitors can take the passenger ropeway and must check timings carefully."
        )
        pure_hindi = (
            "🙏 **जय माता दी!** भैरोंनाथ मंदिर वैष्णो देवी भवन से लगभग 2.5 किमी ऊँचाई पर स्थित है। "
            "यात्री पैदल मार्ग या यात्री रोपवे द्वारा यहाँ दर्शन के लिए जा सकते हैं और समय की जांच कटरा/भवन केंद्र पर कर सकते हैं।"
        )
        mock_llm = MagicMock()
        msg_leak = MagicMock()
        msg_leak.content = leaked_reply
        msg_leak.tool_calls = []
        msg_pure = MagicMock()
        msg_pure.content = pure_hindi
        mock_llm.invoke.side_effect = [msg_leak, msg_pure]

        with patch.object(central_agent, "get_groq_llm", return_value=mock_llm), patch.object(
            central_agent,
            "_process_conversational_turn_impl",
            return_value={"reply": leaked_reply, "intent": "TOURISM"},
        ):
            out = central_agent.process_conversational_turn(
                "भैरोंनाथ मंदिर के बारे में बताएं",
                session_id="p88144-tourism-rewrite",
                conversation_language="hi",
                llm=mock_llm,
            )
            self.assertEqual(out["reply"], pure_hindi)
            self.assertPureTargetLanguage(out["reply"], "hi", "rewritten tourism")

    def test_08_error_and_streaming_and_english_auto_mode(self):
        from agents.auth_service import auth_service as real_auth_service

        # 1. Localized error envelopes via backend /api/chat and /api/chat/stream
        for lang in ("hi", "ur", "pa"):
            err_msg = language_service.get_localized_error_reply(lang, kind="stream")
            self.assertPureTargetLanguage(err_msg, lang, "stream error")

            with patch.object(backend_main, "verify_chat_session_access", return_value=None), patch.object(
                real_auth_service, "verify_http_ai_disclosure_consent", return_value=None
            ), patch.object(backend_main.coordinator, "route_message", side_effect=RuntimeError("boom")):
                with self.assertRaises(backend_main.HTTPException) as ctx:
                    backend_main.chat(
                        backend_main.ChatRequest(
                            message="नमस्ते",
                            session_id=f"p88144-err-{lang}",
                            conversation_language=lang,
                        )
                    )
                self.assertEqual(ctx.exception.status_code, 500)
                self.assertEqual(ctx.exception.detail["response_language"], lang)
                self.assertPureTargetLanguage(ctx.exception.detail["message"], lang, "HTTP 500 error")

            captured_gens = []
            import fastapi.responses as _fr
            _orig_sr = _fr.StreamingResponse

            def _capture_sr(gen, *args, **kwargs):
                captured_gens.append(gen)
                return _orig_sr(gen, *args, **kwargs)

            with patch.object(backend_main, "verify_chat_session_access", return_value=None), patch.object(
                real_auth_service, "verify_http_ai_disclosure_consent", return_value=None
            ), patch.object(backend_main.coordinator, "route_message_stream", side_effect=RuntimeError("stream boom")), patch.object(
                _fr, "StreamingResponse", side_effect=_capture_sr
            ):
                backend_main.chat_stream(
                    backend_main.ChatRequest(
                        message="Hello",
                        session_id=f"p88144-serr-{lang}",
                        conversation_language=lang,
                    )
                )
                chunks = list(captured_gens[0])
                joined = "".join(chunks)
                payload_line = [ln for ln in joined.splitlines() if ln.startswith("data:")][0]
                parsed = json.loads(payload_line[5:].strip())
                self.assertEqual(parsed["type"], "error")
                self.assertEqual(parsed["response_language"], lang)
                self.assertPureTargetLanguage(parsed["error"], lang, "SSE error")

        # 2. Normal streaming yields pure target language tokens
        with patch.dict(os.environ, {"GROQ_API_KEY": ""}):
            events = list(
                central_agent.process_conversational_turn_stream(
                    "RFID पर्ची कैसे मिलेगी?",
                    session_id="p88144-stream-hi",
                    conversation_language="hi",
                )
            )
            done_ev = [e for e in events if e.get("type") == "done"][0]
            token_text = "".join(e.get("content", "") for e in events if e.get("type") == "token")
            self.assertEqual(done_ev["response"]["response_language"], "hi")
            self.assertEqual(token_text, done_ev["response"]["reply"])
            self.assertPureTargetLanguage(token_text, "hi", "streaming reply")

        # 3. English preservation & Auto language mode behavior
        auto_sid = f"p88144-auto-{uuid.uuid4().hex[:8]}"
        with patch.dict(os.environ, {"GROQ_API_KEY": ""}):
            en_res = central_agent.process_conversational_turn(
                "Hello",
                session_id=auto_sid,
                conversation_language="auto",
            )
            self.assertEqual(en_res["response_language"], "en")
            self.assertPureTargetLanguage(en_res["reply"], "en", "English auto")

            pa_res = central_agent.process_conversational_turn(
                "ਹੈਲੀਕਾਪਟਰ ਬੁਕਿੰਗ ਬਾਰੇ ਦੱਸੋ",
                session_id=auto_sid,
                conversation_language="auto",
            )
            self.assertEqual(pa_res["response_language"], "pa")
            self.assertPureTargetLanguage(pa_res["reply"], "pa", "Punjabi auto switch")

    def test_09_mongodb_agent_scopes_cache_and_prompt_by_language(self):
        mongodb_agent._MONGODB_AGENT_CACHE.clear()
        mock_llm = MagicMock()
        mock_bound = MagicMock()
        mock_resp_en = MagicMock()
        mock_resp_en.tool_calls = []
        mock_resp_en.content = "Gulmarg is a famous hill station."
        mock_resp_hi = MagicMock()
        mock_resp_hi.tool_calls = []
        mock_resp_hi.content = "गुलमर्ग कश्मीर का एक प्रसिद्ध पर्यटन स्थल है।"
        mock_bound.invoke.side_effect = [mock_resp_en, mock_resp_hi]
        mock_llm.bind_tools.return_value = mock_bound

        with patch.object(mongodb_agent, "_get_llm", return_value=mock_llm):
            out_en = mongodb_agent.answer_mongodb_query("Tell me about Gulmarg", target_language="en")
            out_hi = mongodb_agent.answer_mongodb_query("Tell me about Gulmarg", target_language="hi")
            self.assertEqual(out_en["answer"], "Gulmarg is a famous hill station.")
            self.assertEqual(out_hi["answer"], "गुलमर्ग कश्मीर का एक प्रसिद्ध पर्यटन स्थल है।")
            self.assertEqual(mock_bound.invoke.call_count, 2)


if __name__ == "__main__":
    unittest.main()

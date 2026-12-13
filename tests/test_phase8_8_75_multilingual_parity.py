"""
Phase 8.8.75 — Multilingual Response Consistency, Explicit Language Control & Unsupported Language Tests
"""

import os
import unittest
from unittest.mock import patch

import weather
from agents import central_agent, conversation_agent, language_service
from rag.retriever import YatraKnowledgeRetriever


class TestPhase8875MultilingualParity(unittest.TestCase):
    def test_tool_selection_parity_across_all_4_languages(self):
        weather_prompts = [
            "What is the weather in Katra today?",
            "आज कटरा का मौसम कैसा है?",
            "آج کٹرا کا موسم کیسا ہے؟",
            "ਅੱਜ ਕਟਰਾ ਦਾ ਮੌਸਮ ਕਿਵੇਂ ਹੈ?",
        ]
        tool_sets = [
            [t.name for t in central_agent.select_tools_for_turn(p)]
            for p in weather_prompts
        ]
        for ts in tool_sets:
            self.assertEqual(ts, tool_sets[0], f"Weather tool selection diverged: {tool_sets}")
            self.assertIn("check_weather_guidance", ts)

        transport_prompts = [
            "Find trains from Delhi to Katra",
            "दिल्ली से कटरा की ट्रेन बताएं",
            "دہلی سے کٹرا کے لیے ٹرین بتائیں",
            "ਦਿੱਲੀ ਤੋਂ ਕਟਰਾ ਲਈ ਟ੍ਰੇਨ ਦੱਸੋ",
        ]
        tr_sets = [[t.name for t in central_agent.select_tools_for_turn(p)] for p in transport_prompts]
        for ts in tr_sets:
            self.assertEqual(ts, tr_sets[0])
            self.assertIn("search_transport_options", ts)

        hotel_prompts = [
            "Hotels to stay in Katra",
            "कटरा में ठहरने के लिए होटल दिखाएं",
            "کٹرا میں رہائش کے لیے ہوٹل دکھائیں",
            "ਕਟਰਾ ਵਿੱਚ ਠਹਿਰਨ ਲਈ ਹੋਟਲ ਦਿਖਾਓ",
        ]
        ht_sets = [[t.name for t in central_agent.select_tools_for_turn(p)] for p in hotel_prompts]
        for ts in ht_sets:
            self.assertEqual(ts, ht_sets[0])
            self.assertIn("search_accommodation_options", ts)

    def test_intent_and_weather_location_resolution_parity(self):
        cases = [
            ("Katra weather today", "आज कटरा का मौसम कैसा है?", "آج کٹرا کا موسم کیسا ہے؟", "ਅੱਜ ਕਟਰਾ ਦਾ ਮੌਸਮ ਕਿਵੇਂ ਹੈ?", ["katra"]),
            ("Bhawan weather", "भवन का मौसम बताएं", "بھون کا موسم بتائیں", "ਭਵਨ ਦਾ ਮੌਸਮ ਦੱਸੋ", ["bhawan"]),
            ("Ardhkuwari weather", "अर्धकुवारी में मौसम", "اردھ کنواری کا موسم", "ਅਰਧਕੁਵਾਰੀ ਦਾ ਮੌਸਮ", ["ardhkuwari"]),
            ("Bhairon weather", "भैरों मंदिर का मौसम", "بھیروں مندر کا موسم", "ਭੈਰੋਂ ਮੰਦਰ ਦਾ ਮੌਸਮ", ["bhairon"]),
            ("All locations weather", "सभी स्थानों का मौसम", "تمام مقامات کا موسم", "ਸਾਰੀਆਂ ਥਾਵਾਂ ਦਾ ਮੌਸਮ", ["katra", "ardhkuwari", "bhawan", "bhairon"]),
        ]
        for en_q, hi_q, ur_q, pa_q, expected_keys in cases:
            for q in (en_q, hi_q, ur_q, pa_q):
                self.assertEqual(conversation_agent.detect_intent(q), "WEATHER", f"Intent mismatch for {q}")
                status, keys, _ = weather.resolve_location_intent(q)
                self.assertIn(status, ("MATCHED", "DEFAULT_KATRA"), f"Location unrecognized for {q}")
                self.assertEqual(keys, expected_keys, f"Resolved keys mismatch for {q}")

    def test_weather_end_to_end_semantic_and_numeric_parity_offline(self):
        canonical_weather = {
            "status": "OK",
            "location": "Vaishno Devi Bhawan",
            "location_key": "bhawan",
            "location_keys": ["bhawan"],
            "elevation_m": 1585,
            "date": "2026-12-03",
            "summary": "Partly cloudy",
            "condition": "Partly cloudy",
            "low_c": 4,
            "high_c": 14,
            "temperature_c": 9.5,
            "apparent_temperature_c": 7.0,
            "precipitation_mm": 0.2,
            "precipitation_probability_pct": 25,
            "wind_speed_kmh": 11.4,
            "advisory": "Carry warm thermal layers for evening Aarti.",
            "source": "open_meteo_live",
            "source_name": "Open-Meteo",
            "is_multi_location": False,
            "locations": [
                {
                    "location": "Vaishno Devi Bhawan",
                    "location_key": "bhawan",
                    "elevation_m": 1585,
                    "date": "2026-12-03",
                    "summary": "Partly cloudy",
                    "condition": "Partly cloudy",
                    "low_c": 4,
                    "high_c": 14,
                    "temperature_c": 9.5,
                    "precipitation_probability_pct": 25,
                    "wind_speed_kmh": 11.4,
                    "advisory": "Carry warm thermal layers for evening Aarti.",
                    "source": "open_meteo_live",
                }
            ],
        }
        prompts = [
            ("en", "Weather at Bhawan"),
            ("hi", "भवन का मौसम बताएं"),
            ("ur", "بھون کا موسم بتائیں"),
            ("pa", "ਭਵਨ ਦਾ ਮੌਸਮ ਦੱਸੋ"),
        ]
        with patch.dict(os.environ, {"GROQ_API_KEY": ""}), patch(
            "weather.get_multi_location_weather", return_value=canonical_weather
        ), patch("agents.tools.check_weather_tool") as mock_tool:
            mock_tool.invoke.return_value = canonical_weather
            results = {}
            for lang, prompt in prompts:
                res = central_agent.process_conversational_turn(prompt, session_id=f"w-parity-{lang}")
                results[lang] = res
                self.assertEqual(res["response_language"], lang)
                self.assertEqual(res["weather"]["temperature_c"], 9.5)
                self.assertEqual(res["weather"]["low_c"], 4)
                self.assertEqual(res["weather"]["high_c"], 14)
                # Every canonical figure must appear in the localized text reply
                for token in ("9.5", "4°C", "14°C", "25%", "11.4", "2026-12-03"):
                    self.assertIn(token, res["reply"], f"Missing canonical figure {token} in {lang} reply")
                self.assertTrue("1,585" in res["reply"] or "1585" in res["reply"])

    def test_rag_multilingual_retrieval_parity(self):
        retriever = YatraKnowledgeRetriever()
        queries = [
            "What is the significance of Ardhkuwari Cave?",
            "अर्धकुवारी गुफा का महत्व क्या है?",
            "اردھ کنواری غار کی اہمیت کیا ہے؟",
            "ਅਰਧਕੁਵਾਰੀ ਗੁਫਾ ਦਾ ਮਹੱਤਵ ਕੀ ਹੈ?",
        ]
        for q in queries:
            out = retriever.retrieve(q)
            self.assertNotEqual(out["classification"]["status"], "unsupported", f"RAG rejected query: {q}")
            self.assertTrue(out["relevant_found"], f"RAG yielded no chunks for: {q}")
            self.assertGreater(out["results_count"], 0)

    def test_explicit_language_priority_and_persistence_across_turns(self):
        sid = "explicit-persist-session"
        with patch.dict(os.environ, {"GROQ_API_KEY": ""}):
            # 1. Explicit instruction in Hindi persists across English follow-up turn
            t1 = central_agent.process_conversational_turn("Reply in Hindi: What is RFID parchi?", session_id=sid)
            self.assertEqual(t1["response_language"], "hi")
            t2 = central_agent.process_conversational_turn("What about helicopter timings?", session_id=sid)
            self.assertEqual(t2["response_language"], "hi", "Persisted explicit instruction should hold on follow-ups")

            # 2. Explicit mid-chat switch overrides conversation_language='hi'
            t3 = central_agent.process_conversational_turn(
                "Please answer in Urdu now", session_id=sid, conversation_language="hi"
            )
            self.assertEqual(t3["response_language"], "ur")
            self.assertEqual(t3["tts_locale"], "ur-IN")

            # 3. Changing client selector to Punjabi later overrides prior in-chat switch
            t4 = central_agent.process_conversational_turn(
                "Tell me Katra hotel info", session_id=sid, conversation_language="pa"
            )
            self.assertEqual(t4["response_language"], "pa")

    def test_romanized_language_detection(self):
        self.assertEqual(language_service.detect_text_script_language("Katra ka mausam kaisa hai?"), "hi")
        self.assertEqual(language_service.detect_text_script_language("Assalam o alaikum shukriya janab"), "ur")
        self.assertEqual(language_service.detect_text_script_language("Sat sri akal tussi dasso katra kiven jana"), "pa")

    def test_unsupported_and_ambiguous_language_requests(self):
        with patch.dict(os.environ, {"GROQ_API_KEY": ""}):
            # 1. English session asks for French -> stays English, lists supported languages, preserves question
            r_fr = central_agent.process_conversational_turn(
                "Reply in French: What is the weather in Katra?",
                session_id="unsupp-en",
            )
            self.assertEqual(r_fr["intent"], "UNSUPPORTED_LANGUAGE")
            self.assertEqual(r_fr["response_language"], "en")
            self.assertEqual(r_fr["unsupported_language_requested"], "French")
            self.assertEqual(r_fr["supported_languages"], ["en", "hi", "ur", "pa", "as", "ta", "te"])
            self.assertIn("French", r_fr["reply"])
            self.assertIn("Punjabi", r_fr["reply"])

            # 2. Hindi session asks for Marathi -> refuses politely in Hindi without resetting language
            sid_hi = "unsupp-hi-session"
            central_agent.process_conversational_turn("Reply in Hindi: नमस्ते", session_id=sid_hi)
            r_mr = central_agent.process_conversational_turn("मराठी में मौसम बताओ", session_id=sid_hi)
            self.assertEqual(r_mr["intent"], "UNSUPPORTED_LANGUAGE")
            self.assertEqual(r_mr["response_language"], "hi")
            self.assertEqual(r_mr["unsupported_language_requested"], "Marathi")
            self.assertIn("Marathi", r_mr["reply"])

            # 3. Urdu prompt asks for Spanish -> polite refusal in Urdu
            r_es = central_agent.process_conversational_turn("ہسپانوی میں جواب دیں", session_id="unsupp-ur")
            self.assertEqual(r_es["intent"], "UNSUPPORTED_LANGUAGE")
            self.assertEqual(r_es["response_language"], "ur")
            self.assertEqual(r_es["unsupported_language_requested"], "Spanish")

            # 4. Punjabi prompt asks for Bengali -> polite refusal in Punjabi
            r_bn = central_agent.process_conversational_turn("ਬੰਗਾਲੀ ਵਿੱਚ ਦੱਸੋ", session_id="unsupp-pa")
            self.assertEqual(r_bn["intent"], "UNSUPPORTED_LANGUAGE")
            self.assertEqual(r_bn["response_language"], "pa")
            self.assertEqual(r_bn["unsupported_language_requested"], "Bengali")

            # 5. Ambiguous language request -> asks for clarification among the 4 languages
            r_amb = central_agent.process_conversational_turn("Reply in my local language", session_id="amb-lang")
            self.assertEqual(r_amb["intent"], "LANGUAGE_CLARIFICATION")
            self.assertEqual(r_amb["response_language"], "en")

            # 6. Non-language tourism query mentioning a nationality does NOT false-trigger refusal
            self.assertIsNone(
                language_service.detect_unsupported_language_request("Do French tourists need passport for Yatra?")
            )


if __name__ == "__main__":
    unittest.main()

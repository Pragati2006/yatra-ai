"""
Phase 8.8.148 — Assamese (as-IN), Tamil (ta-IN) & Telugu (te-IN) Multilingual Expansion Tests.

Covers:
1. Locale/label normalization (`as`/`as-IN`, `ta`/`ta-IN`, `te`/`te-IN`, false-positive safety).
2. Auto script detection + Romanized cues + Assamese-vs-Bengali Eastern Nagari distinction.
3. Explicit language switch + unsupported refusal listing all 7 languages.
4. LLM instruction construction & script purity validator (`as`, `ta`, `te` + technical entity allowlist + leak catching).
5. End-to-end deterministic/canonicalized greetings, acks, help, guardrail, weather, transport, hotels, booking, itineraries, and API/SSE error envelopes.
6. MongoDB agent cache isolation across languages (zero cross-language cache contamination, including fallback path).
"""

import json
import os
import sys
import types
import unittest
import uuid
from unittest.mock import MagicMock, patch

from agents import central_agent, language_service, multilingual_canonicalizer
from backend import main as backend_main
import mongodb_agent


class TestPhase88148AssameseTamilTelugu(unittest.TestCase):
    def assertPureTargetLanguage(self, text: str, lang: str, context: str = ""):
        purity = language_service.validate_reply_script_purity(text, lang)
        self.assertTrue(
            purity.get("is_pure"),
            f"Purity check failed ({context}) for lang={lang}: {purity}\nReply:\n{text}",
        )

    def test_01_locale_normalization_and_false_positive_safety(self):
        self.assertEqual(language_service.SUPPORTED_LANGS, ("en", "hi", "ur", "pa", "as", "ta", "te"))
        self.assertEqual(language_service.TTS_LOCALE_BY_LANG["as"], "as-IN")
        self.assertEqual(language_service.TTS_LOCALE_BY_LANG["ta"], "ta-IN")
        self.assertEqual(language_service.TTS_LOCALE_BY_LANG["te"], "te-IN")

        for raw, expected in [
            ("as", "as"),
            ("as-IN", "as"),
            ("as_in", "as"),
            ("Assamese", "as"),
            ("অসমীয়া", "as"),
            ("ta", "ta"),
            ("ta-IN", "ta"),
            ("Tamil", "ta"),
            ("தமிழ்", "ta"),
            ("te", "te"),
            ("te-IN", "te"),
            ("Telugu", "te"),
            ("తెలుగు", "te"),
        ]:
            self.assertEqual(language_service.normalize_lang_code(raw), expected, raw)

        # Ensure substring 'as' in unrelated words never triggers Assamese
        for unrelated in ("auto", "default", "fast", "pashto", "cassette", "invalid"):
            self.assertIsNone(language_service.normalize_lang_code(unrelated), unrelated)

    def test_02_script_detection_and_assamese_vs_bengali_distinction(self):
        # Assamese with distinctive letters ৰ / ৱ and Assamese vocabulary -> 'as', NOT Bengali
        as_q1 = "নমস্কাৰ, কাটৰা আৰু ভৱনৰ বতৰ কেনেকুৱা আছে?"
        as_q2 = "মই দিল্লীৰ পৰা কাটৰালৈ ট্ৰেইনৰ সময় জানিব বিচাৰোঁ।"
        self.assertEqual(language_service.detect_text_script_language(as_q1), "as")
        self.assertEqual(language_service.detect_text_script_language(as_q2), "as")
        self.assertIsNone(language_service.detect_unsupported_language_request(as_q1))
        self.assertIsNone(language_service.detect_unsupported_language_request(as_q2))

        # Pure Bengali query without Assamese markers -> still cleanly classified as Bengali (unsupported)
        bn_q1 = "আমি ভালো আছি, কলকাতা থেকে কাটরা যাওয়ার ট্রেন বলুন"
        bn_q2 = "দয়া করে বাংলায় আবহাওয়া বলুন"
        self.assertEqual(language_service.detect_unsupported_language_request(bn_q1), "Bengali")
        self.assertEqual(language_service.detect_unsupported_language_request(bn_q2), "Bengali")

        # Tamil & Telugu native script + Romanized detection
        ta_q = "வணக்கம், கட்ரா மற்றும் பவன் வானிலை எப்படி உள்ளது?"
        te_q = "నమస్కారం, కట్రా మరియు భవన్ వాతావరణం ఎలా ఉంది?"
        self.assertEqual(language_service.detect_text_script_language(ta_q), "ta")
        self.assertEqual(language_service.detect_text_script_language(te_q), "te")
        self.assertIsNone(language_service.detect_unsupported_language_request(ta_q))
        self.assertIsNone(language_service.detect_unsupported_language_request(te_q))

        self.assertEqual(language_service.detect_text_script_language("Vanakkam, sollunga"), "ta")
        self.assertEqual(language_service.detect_text_script_language("Namaskaram bagunnara"), "te")
        self.assertEqual(language_service.detect_text_script_language("Nomoskar kenekua ase"), "as")

    def test_03_explicit_switch_and_seven_language_unsupported_guard(self):
        self.assertEqual(language_service.detect_explicit_language_switch("Reply in Assamese"), "as")
        self.assertEqual(language_service.detect_explicit_language_switch("Switch to Tamil"), "ta")
        self.assertEqual(language_service.detect_explicit_language_switch("Please answer in Telugu"), "te")
        self.assertEqual(language_service.detect_explicit_language_switch("অসমীয়াত উত্তৰ দিয়ক"), "as")
        self.assertEqual(language_service.detect_explicit_language_switch("தமிழில் பதில் சொல்லுங்கள்"), "ta")
        self.assertEqual(language_service.detect_explicit_language_switch("తెలుగులో సమాధానం ఇవ్వండి"), "te")

        with patch.dict(os.environ, {"GROQ_API_KEY": ""}):
            # Bengali request in active Tamil session refuses politely in Tamil and keeps 7 supported languages
            sid = f"p148-switch-{uuid.uuid4().hex[:6]}"
            r_ta = central_agent.process_conversational_turn("வணக்கம்", session_id=sid)
            self.assertEqual(r_ta["response_language"], "ta")

            r_bn = central_agent.process_conversational_turn("বাংলায় বলুন", session_id=sid)
            self.assertEqual(r_bn["intent"], "UNSUPPORTED_LANGUAGE")
            self.assertEqual(r_bn["unsupported_language_requested"], "Bengali")
            self.assertEqual(r_bn["response_language"], "ta")
            self.assertEqual(r_bn["supported_languages"], ["en", "hi", "ur", "pa", "as", "ta", "te"])

            # Mid-session switch to Telugu and Assamese without stale state
            r_te = central_agent.process_conversational_turn(
                "నమస్కారం",
                session_id=sid,
                conversation_language="te",
            )
            self.assertEqual(r_te["response_language"], "te")
            self.assertEqual(r_te["tts_locale"], "te-IN")

            r_as = central_agent.process_conversational_turn(
                "নমস্কাৰ",
                session_id=sid,
                conversation_language="auto",
            )
            self.assertEqual(r_as["response_language"], "as")
            self.assertEqual(r_as["tts_locale"], "as-IN")

    def test_04_llm_instructions_and_purity_validator_for_as_ta_te(self):
        for lang, script_tok, pure_sample, leak_sample, cross_script in [
            (
                "as",
                "Assamese script",
                "🙏 **জয় মাতা দি!** নতুন দিল্লীৰ পৰা কাটৰা (SVDK) লৈ **22439 - Vande Bharat Express** পুৱা 06:00 AM ত যায়। RFID কাৰ্ড বাধ্যতামূলক।",
                "🙏 **জয় মাতা দি!** কাটৰাত আজিৰ weather যথেষ্ট pleasant আৰু hotel booking সাজু আছে। Please check portal.",
                "🙏 **নমস্কার** আমি ভালো আছি কিন্তু বাংলায় উত্তর দিচ্ছি।",
            ),
            (
                "ta",
                "Tamil script",
                "🙏 **ஜெய் மாதா தி!** புது டெல்லியில் இருந்து கட்ரா (SVDK) செல்ல **22439 - Vande Bharat Express** காலை 06:00 AM க்குப் புறப்படுகிறது. RFID கட்டாயம்.",
                "🙏 **ஜெய் மாதா தி!** கட்ராவில் இன்றைய weather மிகவும் pleasant ஆக உள்ளது. Please check schedule.",
                "🙏 **வணக்கம்** कटरा का मौसम சுபமாக உள்ளது.",
            ),
            (
                "te",
                "Telugu script",
                "🙏 **జై మాతా ది!** న్యూఢిల్లీ నుండి కట్రా (SVDK) కు **22439 - Vande Bharat Express** ఉదయం 06:00 AM కి బయలుదేరుతుంది. RFID తప్పనిసరి.",
                "🙏 **జై మాతా ది!** కట్రాలో ఈరోజు weather చాలా pleasant గా ఉంది. Please check portal.",
                "🙏 **నమస్కారం** कटरा का मौसम బాగుంది.",
            ),
        ]:
            instr = language_service.build_llm_language_instruction({"response_language": lang, "explicit_switch": False})
            self.assertIn(script_tok, instr)
            self.assertIn("STRICTLY FORBIDDEN", instr)
            self.assertPureTargetLanguage(pure_sample, lang, f"pure_with_entities_{lang}")
            self.assertFalse(
                language_service.validate_reply_script_purity(leak_sample, lang)["is_pure"],
                f"English leak missed for {lang}",
            )
            self.assertFalse(
                language_service.validate_reply_script_purity(cross_script, lang)["is_pure"],
                f"Cross-script leak missed for {lang}",
            )

    def test_05_canonicalizer_routes_assamese_tamil_telugu_queries(self):
        cases = [
            ("কাটৰা বতৰ", ["katra", "weather", "forecast"]),
            ("দিল্লী ট্ৰেইন", ["delhi", "train", "railway"]),
            ("கட்ரா வானிலை", ["katra", "weather", "forecast"]),
            ("டெல்லி ரயில்", ["delhi", "train", "railway"]),
            ("కట్రా వాతావరణం", ["katra", "weather", "forecast"]),
            ("ఢిల్లీ రైలు", ["delhi", "train", "railway"]),
        ]
        for query, expected_tokens in cases:
            aug = multilingual_canonicalizer.augment_query_for_routing(query).lower()
            for tok in expected_tokens:
                self.assertIn(tok, aug, f"Missing token '{tok}' in '{aug}' for '{query}'")

    def test_06_deterministic_domains_and_structured_parity_across_as_ta_te(self):
        with patch.dict(os.environ, {"GROQ_API_KEY": ""}):
            for lang, expected_locale, greeting_txt, ack_txt, help_txt in [
                ("as", "as-IN", "নমস্কাৰ", "ধন্যবাদ", "সহায় কৰক"),
                ("ta", "ta-IN", "வணக்கம்", "நன்றி", "உதவி வேண்டும்"),
                ("te", "te-IN", "నమస్కారం", "ధన్యవాదాలు", "సహాయం కావాలి"),
            ]:
                sid = f"p148-det-{lang}-{uuid.uuid4().hex[:6]}"
                g = central_agent.process_conversational_turn(greeting_txt, session_id=sid, conversation_language=lang)
                self.assertEqual(g["response_language"], lang)
                self.assertEqual(g["tts_locale"], expected_locale)
                self.assertPureTargetLanguage(g["reply"], lang, f"greeting_{lang}")

                a = central_agent.process_conversational_turn(ack_txt, session_id=sid, conversation_language=lang)
                self.assertPureTargetLanguage(a["reply"], lang, f"ack_{lang}")

                h = central_agent.process_conversational_turn(help_txt, session_id=sid, conversation_language=lang)
                self.assertPureTargetLanguage(h["reply"], lang, f"help_{lang}")

                guard = language_service.get_localized_guardrail_reply(lang)
                self.assertPureTargetLanguage(guard, lang, f"guardrail_{lang}")

                # Structured weather localization with numeric & elevation parity
                weather_payload = {
                    "locations": [
                        {
                            "location_key": "katra",
                            "location": "Katra",
                            "elevation_m": 750,
                            "date": "2026-12-13",
                            "condition": "Clear sky",
                            "temperature_c": 16.5,
                            "low_c": 8.0,
                            "high_c": 21.0,
                            "humidity_pct": 48,
                            "precipitation_probability_pct": 10,
                            "wind_speed_kmh": 11.4,
                            "advisory": "Carry warm thermal layers for evening Aarti.",
                        }
                    ]
                }
                w_reply = language_service.render_localized_weather_reply(weather_payload, lang)
                self.assertIsNotNone(w_reply)
                for num in ("750", "16.5", "8.0", "21.0", "10%", "11.4 km/h", "48%"):
                    self.assertIn(num, w_reply)
                self.assertPureTargetLanguage(w_reply, lang, f"weather_{lang}")

                # Structured trains, booking, hotels, itinerary
                trains_payload = {
                    "trains": [
                        {
                            "train_number": "22439",
                            "train_name": "Vande Bharat Express",
                            "origin_station_name": "New Delhi",
                            "destination_station_name": "SVDK",
                            "departure_time": "06:00 AM",
                            "arrival_time": "02:00 PM",
                            "duration_hours": 8,
                            "days_of_operation": ["Daily"],
                            "travel_classes": ["CC", "EC"],
                        }
                    ]
                }
                tr_out = language_service.localize_fallback_reply(dict(trains_payload, reply="Available trains:"), "train", lang)
                self.assertIn("22439", tr_out["reply"])
                self.assertPureTargetLanguage(tr_out["reply"], lang, f"trains_{lang}")

                bk_out = language_service.localize_fallback_reply(
                    {
                        "action": "NAVIGATE_TO_BOOKING",
                        "request": {"origin": "Delhi", "destination": "Katra", "pax": 2, "start_date": "2026-12-20"},
                        "budget_evaluation": {"grand_total": 12400},
                        "reply": "Proceed to booking",
                    },
                    "book",
                    lang,
                )
                self.assertIn("12,400", bk_out["reply"])
                self.assertPureTargetLanguage(bk_out["reply"], lang, f"booking_{lang}")

                itin_out = language_service.localize_fallback_reply(
                    {
                        "itinerary": [{"day": 1, "title": "Arrival at Katra & Rest"}],
                        "budget_evaluation": {"grand_total": 9500},
                        "reply": "Day 1: Arrival at Katra & Rest",
                    },
                    "plan",
                    lang,
                )
                self.assertIn("9500", itin_out["reply"])
                self.assertPureTargetLanguage(itin_out["reply"], lang, f"itinerary_{lang}")

                # Localized error envelopes
                for kind in ("generic", "stream", "unavailable"):
                    err_txt = language_service.get_localized_error_reply(lang, kind=kind)
                    self.assertPureTargetLanguage(err_txt, lang, f"error_{kind}_{lang}")

    def test_07_mongodb_agent_cache_isolated_across_all_languages(self):
        mongodb_agent._MONGODB_AGENT_CACHE.clear()
        fake_llm = MagicMock()
        fake_bound = MagicMock()
        fake_llm.bind_tools.return_value = fake_bound

        def side_effect(msgs):
            sys_txt = str(msgs[0][1])
            resp = MagicMock()
            resp.tool_calls = []
            if "Target response language: Assamese" in sys_txt:
                resp.content = "🙏 **জয় মাতা দি!** ভৈৰৱ মন্দিৰৰ উচ্চতা ২,০১১ মিটাৰ।"
            elif "Target response language: Tamil" in sys_txt:
                resp.content = "🙏 **ஜெய் மாதா தி!** பைரவர் கோவில் 2,011 மீட்டர் உயரத்தில் உள்ளது."
            elif "Target response language: Telugu" in sys_txt:
                resp.content = "🙏 **జై మాతా ది!** భైరవ మందిరం 2,011 మీటర్ల ఎత్తులో ఉంది."
            else:
                resp.content = "Bhairon Temple sits at 2,011 m elevation."
            return resp

        fake_bound.invoke.side_effect = side_effect
        q = "Bhairon Temple elevation?"

        with patch.object(mongodb_agent, "_get_llm", return_value=fake_llm):
            out_en = mongodb_agent.answer_mongodb_query(q, target_language="en")
            out_as = mongodb_agent.answer_mongodb_query(q, target_language="as")
            out_ta = mongodb_agent.answer_mongodb_query(q, target_language="ta")
            out_te = mongodb_agent.answer_mongodb_query(q, target_language="te")

        self.assertPureTargetLanguage(out_as["answer"], "as", "mongo_cache_as")
        self.assertPureTargetLanguage(out_ta["answer"], "ta", "mongo_cache_ta")
        self.assertPureTargetLanguage(out_te["answer"], "te", "mongo_cache_te")
        self.assertIn("Bhairon Temple sits", out_en["answer"])

        # Failed/error and fallback results MUST NOT poison _MONGODB_AGENT_CACHE
        mongodb_agent._MONGODB_AGENT_CACHE.clear()
        fake_tools_mod = types.SimpleNamespace(search_tourist_attraction=MagicMock(side_effect=RuntimeError("db down")))
        with patch.object(mongodb_agent, "_get_llm", side_effect=RuntimeError("llm down")):
            with patch.dict(sys.modules, {"mongodb_tools": fake_tools_mod}):
                fake_tools_mod.start_retrieval_tracking = lambda: "tok"
                fake_tools_mod.clear_retrieval_tracking = lambda _t: None
                fake_tools_mod.search_yatra_information = MagicMock(return_value=None)
                err_res = mongodb_agent.answer_mongodb_query("error test query", target_language="ta")
        self.assertEqual(err_res["status"], "error")
        self.assertNotIn(("ta", "error test query"), mongodb_agent._MONGODB_AGENT_CACHE)
        self.assertNotIn("error test query", mongodb_agent._MONGODB_AGENT_CACHE)

        # Direct tool fallback and empty fallback must also NOT be cached; a subsequent successful retry recovers
        mongodb_agent._MONGODB_AGENT_CACHE.clear()
        fake_tools_ok = types.SimpleNamespace(
            start_retrieval_tracking=lambda: "tok",
            clear_retrieval_tracking=lambda _t: None,
            get_tracked_sources=lambda: ["atlas"],
            search_tourist_attraction=MagicMock(return_value="Ardhkuwari temple details"),
            search_yatra_information=MagicMock(return_value=None),
        )
        with patch.object(mongodb_agent, "_get_llm", side_effect=RuntimeError("transient llm down")):
            with patch.dict(sys.modules, {"mongodb_tools": fake_tools_ok}):
                fallback_res = mongodb_agent.answer_mongodb_query("Ardhkuwari details?", target_language="ta")
        self.assertEqual(fallback_res["status"], "direct_tool_fallback")
        self.assertNotIn(("ta", "ardhkuwari details?"), mongodb_agent._MONGODB_AGENT_CACHE)

        # Now retry succeeding with tool call -> status == "success" and cached for Tamil cleanly
        retry_llm = MagicMock()
        retry_bound = MagicMock()
        retry_llm.bind_tools.return_value = retry_bound
        tool_call_msg = MagicMock()
        tool_call_msg.tool_calls = [{"id": "tc1", "name": "mock_tool", "args": {"q": "Ardhkuwari"}}]
        tool_call_msg.content = ""
        final_msg = MagicMock()
        final_msg.tool_calls = []
        final_msg.content = "🙏 **ஜெய் மாதா தி!** அர்த்குவாரி கட்ராவில் இருந்து 6 கி.மீ தொலைவில் உள்ளது."
        retry_bound.invoke.side_effect = [tool_call_msg, final_msg]
        mock_tool = MagicMock()
        mock_tool.invoke.return_value = "Ardhkuwari is 6 km from Katra."

        with patch.object(mongodb_agent, "_get_llm", return_value=retry_llm), \
             patch.dict(mongodb_agent.TOOL_MAP, {"mock_tool": mock_tool}, clear=False), \
             patch.dict(sys.modules, {"mongodb_tools": fake_tools_ok}):
            ok_retry = mongodb_agent.answer_mongodb_query("Ardhkuwari details?", target_language="ta")
            cached_hit = mongodb_agent.answer_mongodb_query("Ardhkuwari details?", target_language="ta")

        self.assertEqual(ok_retry["status"], "success")
        self.assertIn(("ta", "ardhkuwari details?"), mongodb_agent._MONGODB_AGENT_CACHE)
        self.assertEqual(cached_hit["answer"], ok_retry["answer"])
        self.assertEqual(retry_bound.invoke.call_count, 2)

    def test_08_strict_locale_normalization_negative_matrix(self):
        for raw, expected in [
            ("pa", "pa"),
            ("pa-IN", "pa"),
            ("pa_IN", "pa"),
            ("pa-Guru-IN", "pa"),
            ("Punjabi", "pa"),
            ("ta", "ta"),
            ("ta-IN", "ta"),
            ("Tamil", "ta"),
            ("தமிழ்", "ta"),
            ("as", "as"),
            ("as-IN", "as"),
            ("Assamese", "as"),
            ("te", "te"),
            ("te-IN", "te"),
            ("Telugu", "te"),
            ("  hi-IN  ", "hi"),
            ("ur-PK", "ur"),
            ("en-GB", "en"),
        ]:
            self.assertEqual(language_service.normalize_lang_code(raw), expected, raw)

        for negative in ("pashto", "tamilian", "fast", "caste", "indian", "xx-YY", "auto", "default", "", "   ", None):
            self.assertIsNone(language_service.normalize_lang_code(negative), f"False positive for {negative!r}")

    def test_09_generic_needs_info_fallback_and_eastern_nagari_ambiguity(self):
        # Generic NEEDS_INFO when intent is absent or outside specialized allowlist
        for lang in ("hi", "ur", "pa", "as", "ta", "te"):
            generic_reply = language_service.render_localized_structured_summary({"status": "NEEDS_INFO"}, lang)
            self.assertIsNotNone(generic_reply, f"Expected NEEDS_INFO fallback for {lang}")
            self.assertPureTargetLanguage(generic_reply, lang, f"generic_needs_info_{lang}")

            unknown_intent_reply = language_service.render_localized_structured_summary(
                {"status": "NEEDS_INFO", "intent": "HOTEL_INFO"}, lang
            )
            self.assertIsNotNone(unknown_intent_reply, f"Expected NEEDS_INFO fallback for unknown intent in {lang}")
            self.assertPureTargetLanguage(unknown_intent_reply, lang, f"unknown_intent_needs_info_{lang}")

        # Direct call in English also returns clear clarification prompt
        en_reply = language_service._render_localized_needs_info({"status": "NEEDS_INFO"}, "en")
        self.assertIsNotNone(en_reply)
        self.assertIn("Jai Mata Di", en_reply)

        # Specialized intent response remains preserved
        tr_needs = language_service.render_localized_structured_summary(
            {"status": "NEEDS_INFO", "intent": "TRAIN_SEARCH"}, "ta"
        )
        self.assertIn("நகரத்தில்", tr_needs)

        # Neutral shared Eastern Nagari without Assamese cues clarifies safely under Auto, honors explicit 'as'
        neutral_query = "কাটরা হোটেল তথ্য দিন"
        self.assertEqual(language_service._classify_eastern_nagari_text(neutral_query), "ambiguous")
        self.assertIsNone(language_service.detect_text_script_language(neutral_query))
        self.assertIsNone(language_service.detect_unsupported_language_request(neutral_query))

        auto_turn = language_service.resolve_turn_language(neutral_query, explicit_conversation_lang="auto")
        self.assertTrue(auto_turn["ambiguous_language_requested"])
        self.assertEqual(auto_turn["response_language"], "en")

        explicit_as_turn = language_service.resolve_turn_language(neutral_query, explicit_conversation_lang="as")
        self.assertFalse(explicit_as_turn["ambiguous_language_requested"])
        self.assertEqual(explicit_as_turn["response_language"], "as")

        with patch.dict(os.environ, {"GROQ_API_KEY": ""}):
            clarify_res = central_agent.process_conversational_turn(
                neutral_query,
                session_id=f"p150-ambig-{uuid.uuid4().hex[:6]}",
                conversation_language="auto",
            )
            self.assertEqual(clarify_res["intent"], "LANGUAGE_CLARIFICATION")
            self.assertIn("Assamese", clarify_res["reply"])


if __name__ == "__main__":
    unittest.main()

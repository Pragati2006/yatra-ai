"""
Phase 8.8.65 — Comprehensive Backend Multilingual Test Suite
Tests English (en), Hindi (hi), Urdu (ur), and Punjabi (pa) language detection,
mid-conversation switching, mixed-language queries, deterministic domain fallbacks
across all 10 pilgrimage categories, language independence, and /api/chat forwarding.
"""

import os
import unittest
from unittest.mock import patch

from agents import central_agent, coordinator, language_service
from backend.main import ChatRequest, chat


class TestPhase8865MultilingualBackend(unittest.TestCase):
    def test_script_and_switch_detection(self):
        self.assertEqual(language_service.detect_text_script_language("नमस्ते, कटरा का मौसम कैसा है?"), "hi")
        self.assertEqual(language_service.detect_text_script_language("السلام علیکم، کٹرا کا موسم کیسا ہے؟"), "ur")
        self.assertEqual(language_service.detect_text_script_language("ਸਤਿ ਸ੍ਰੀ ਅਕਾਲ, ਕਟਰਾ ਦਾ ਮੌਸਮ ਕਿਵੇਂ ਹੈ?"), "pa")
        self.assertEqual(language_service.detect_text_script_language("How do I book the helicopter from Katra?"), "en")

        self.assertEqual(language_service.detect_explicit_language_switch("Please reply in Urdu"), "ur")
        self.assertEqual(language_service.detect_explicit_language_switch("Hindi mein batao"), "hi")
        self.assertEqual(language_service.detect_explicit_language_switch("Answer in Punjabi please"), "pa")
        self.assertEqual(language_service.detect_explicit_language_switch("Switch back to English"), "en")

    def test_language_independence_and_priority(self):
        # 1. Auto mode detects native script regardless of what UI language might be set on frontend
        r_hi = language_service.resolve_turn_language("नमस्ते, यात्रा पर्ची कैसे मिलेगी?", session_language="en", explicit_conversation_lang="auto")
        self.assertEqual(r_hi["response_language"], "hi")
        self.assertEqual(r_hi["tts_locale"], "hi-IN")

        # 2. Explicit conversation preference overrides Latin/English prompt when explicit switch isn't asked
        r_pref = language_service.resolve_turn_language("Tell me Bhawan timings", session_language="en", explicit_conversation_lang="ur")
        self.assertEqual(r_pref["response_language"], "ur")
        self.assertEqual(r_pref["tts_locale"], "ur-IN")

        # 3. Explicit mid-chat switch overrides prior session & preference
        r_sw = language_service.resolve_turn_language("Please respond in Punjabi now", session_language="ur", explicit_conversation_lang="ur")
        self.assertEqual(r_sw["response_language"], "pa")
        self.assertEqual(r_sw["tts_locale"], "pa-IN")

        # 4. Short ambiguous follow-up preserves active session language
        r_follow = language_service.resolve_turn_language("ok yes", session_language="hi", explicit_conversation_lang="auto")
        self.assertEqual(r_follow["response_language"], "hi")

        # 5. Normal substantive English returns cleanly to English when preference is auto
        r_back_en = language_service.resolve_turn_language("What are the helicopter ticket rules and timings?", session_language="hi", explicit_conversation_lang="auto")
        self.assertEqual(r_back_en["response_language"], "en")
        self.assertEqual(r_back_en["tts_locale"], "en-IN")

    def test_all_10_categories_offline_deterministic_across_4_languages(self):
        """Exercises central_agent deterministic multilingual behavior without network or DB mutations."""
        with patch.dict(os.environ, {"GROQ_API_KEY": ""}):
            # Category 1: Greetings across all 4 languages
            greet_cases = [
                ("Hello Jai Mata Di", "en", "en-IN", "Welcome"),
                ("नमस्ते जय माता दी", "hi", "hi-IN", "जय माता दी"),
                ("السلام علیکم جے ماتا دی", "ur", "ur-IN", "جے ماتا دی"),
                ("ਸਤਿ ਸ੍ਰੀ ਅਕਾਲ ਜੈ ਮਾਤਾ ਦੀ", "pa", "pa-IN", "ਜੈ ਮਾਤਾ ਦੀ"),
            ]
            for prompt, expected_lang, expected_tts, expected_frag in greet_cases:
                res = central_agent.process_conversational_turn(prompt, session_id=f"ml-greet-{expected_lang}")
                self.assertEqual(res["response_language"], expected_lang, f"Failed greeting lang for {prompt}")
                self.assertEqual(res["tts_locale"], expected_tts)
                self.assertIn(expected_frag, res["reply"])

            # Category 2 & 3: RFID Yatra Parchi & Helicopter / Battery Car across Hindi, Urdu, Punjabi, English
            domain_cases = [
                ("How do I get RFID Yatra Parchi?", "en", "RFID"),
                ("RFID यात्रा पर्ची और हेलीकॉप्टर बुकिंग कैसे करें?", "hi", "RFID"),
                ("RFID یاترا پرچی اور ہیلی کاپٹر بکنگ کی معلومات دیں", "ur", "RFID"),
                ("RFID ਯਾਤਰਾ ਪਰਚੀ ਅਤੇ ਹੈਲੀਕਾਪਟਰ ਬਾਰੇ ਦੱਸੋ", "pa", "RFID"),
                ("बैटरी कार और अर्धकुंवारी की जानकारी दें", "hi", "बैटरी"),
                ("بیٹری کار اور رہائش کی معلومات دیں", "ur", "بیٹری"),
                ("ਬੈਟਰੀ ਕਾਰ ਅਤੇ ਠਹਿਰਨ ਦੀ ਜਾਣਕਾਰੀ ਦਿਓ", "pa", "ਬੈਟਰੀ"),
            ]
            for prompt, expected_lang, expected_keyword in domain_cases:
                res = central_agent.process_conversational_turn(prompt, session_id=f"ml-dom-{expected_lang}-{expected_keyword}")
                self.assertEqual(res["response_language"], expected_lang)
                self.assertIn(expected_keyword, res["reply"])

            # Category 4, 5, 6: Accommodation, Sightseeing, Day-wise trip planning request forwarding
            itin_res = central_agent.process_conversational_turn(
                "दिल्ली से कटरा 3 दिन की यात्रा योजना बताएं",
                session_id="ml-itin-hi",
            )
            self.assertEqual(itin_res["response_language"], "hi")
            self.assertTrue(len(itin_res["reply"].strip()) > 30)

            # Category 7 & 8: Follow-up memory + mid-conversation switch EN -> HI -> UR -> PA -> EN
            sid = "ml-switch-session"
            t1 = central_agent.process_conversational_turn("Jai Mata Di, help me plan Yatra", session_id=sid)
            self.assertEqual(t1["response_language"], "en")
            t2 = central_agent.process_conversational_turn("हिंदी में बताएं कि हेलीकॉप्टर टिकट कहाँ से मिलता है?", session_id=sid)
            self.assertEqual(t2["response_language"], "hi")
            t3 = central_agent.process_conversational_turn("اب اردو میں بتائیں کٹرا رہائش کہاں ہے؟", session_id=sid)
            self.assertEqual(t3["response_language"], "ur")
            t4 = central_agent.process_conversational_turn("ਹੁਣ ਪੰਜਾਬੀ ਵਿੱਚ ਦੱਸੋ ਭਵਨ ਦਰਸ਼ਨ ਦਾ ਸਮਾਂ ਕੀ ਹੈ?", session_id=sid)
            self.assertEqual(t4["response_language"], "pa")
            t5 = central_agent.process_conversational_turn("Now answer in English: what should I pack?", session_id=sid)
            self.assertEqual(t5["response_language"], "en")

            # Category 9: Mixed-language query
            mix_res = central_agent.process_conversational_turn("Katra helicopter timing Hindi mein batao please", session_id="ml-mix")
            self.assertEqual(mix_res["response_language"], "hi")

            # Category 10: Help / Acknowledgments
            ack_hi = central_agent.process_conversational_turn("धन्यवाद", session_id="ml-ack-hi")
            self.assertEqual(ack_hi["response_language"], "hi")
            ack_ur = central_agent.process_conversational_turn("شکریہ", session_id="ml-ack-ur")
            self.assertEqual(ack_ur["response_language"], "ur")
            ack_pa = central_agent.process_conversational_turn("ਧੰਨਵਾਦ", session_id="ml-ack-pa")
            self.assertEqual(ack_pa["response_language"], "pa")

    def test_fastapi_chat_endpoint_forwards_conversation_language(self):
        from backend import main as backend_main
        with patch.dict(os.environ, {"GROQ_API_KEY": ""}), patch.object(backend_main, "verify_chat_session_access", return_value=None):
            # Explicit override: English prompt with conversation_language='ur' -> Urdu reply
            body = chat(
                ChatRequest(
                    message="Hello, help me plan",
                    session_id="ml-api-ur-override",
                    conversation_language="ur",
                )
            )
            self.assertEqual(body.get("response_language"), "ur")
            self.assertEqual(body.get("tts_locale"), "ur-IN")

            # Independent Auto-detect: Punjabi greeting with conversation_language='auto'
            body_pa = chat(
                ChatRequest(
                    message="ਸਤਿ ਸ੍ਰੀ ਅਕਾਲ",
                    session_id="ml-api-pa-auto",
                    conversation_language="auto",
                )
            )
            self.assertEqual(body_pa.get("response_language"), "pa")
            self.assertEqual(body_pa.get("tts_locale"), "pa-IN")
            self.assertIn("ਜੈ ਮਾਤਾ ਦੀ", body_pa.get("reply", ""))


if __name__ == "__main__":
    unittest.main()


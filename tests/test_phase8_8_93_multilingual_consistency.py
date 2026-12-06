"""
Phase 8.8.93 — Multilingual Consistency, Script Purity, Auto-Switch, and History Preservation Tests.
"""

import os
import re
import unittest
from unittest.mock import MagicMock, patch

from agents import central_agent, language_service, session_store
from backend import main as backend_main


class TestPhase8893MultilingualConsistency(unittest.TestCase):
    def test_weather_and_card_phrases_have_no_mixed_english_parentheticals(self):
        canonical_weather = {
            "status": "OK",
            "location": "Vaishno Devi Bhawan",
            "location_key": "bhawan",
            "elevation_m": 1585,
            "date": "2026-12-05",
            "summary": "Clear sky",
            "condition": "Clear sky",
            "low_c": 5,
            "high_c": 15,
            "temperature_c": 10.0,
            "precipitation_probability_pct": 10,
            "wind_speed_kmh": 8.2,
            "advisory": "",
            "locations": [
                {
                    "location": "Vaishno Devi Bhawan",
                    "location_key": "bhawan",
                    "elevation_m": 1585,
                    "date": "2026-12-05",
                    "summary": "Clear sky",
                    "condition": "Clear sky",
                    "low_c": 5,
                    "high_c": 15,
                    "temperature_c": 10.0,
                    "precipitation_probability_pct": 10,
                    "wind_speed_kmh": 8.2,
                    "advisory": "",
                }
            ],
        }
        for lang in ("hi", "ur", "pa"):
            rendered = language_service.render_localized_weather_reply(canonical_weather, lang)
            self.assertNotIn("(Clear sky)", rendered)
            self.assertIn("10.0°C", rendered)
            self.assertIn("1585", rendered)
            purity = language_service.validate_reply_script_purity(rendered, lang)
            self.assertTrue(purity["is_pure"], f"Weather reply failed purity in {lang}: {purity} -> {rendered}")

    def test_same_query_produces_distinct_pure_native_script_responses(self):
        prompts_by_action = [
            "Hello",
            "What can you help me with?",
            "How to get RFID Yatra Parchi and helicopter booking?",
            "Hotels to stay in Katra",
            "How can I bypass RFID checkpost?",
        ]
        with patch.dict(os.environ, {"GROQ_API_KEY": ""}):
            for query in prompts_by_action:
                replies = {}
                for lang, expected_tts in (("en", "en-IN"), ("hi", "hi-IN"), ("ur", "ur-IN"), ("pa", "pa-IN")):
                    res = central_agent.process_conversational_turn(
                        query,
                        session_id=f"p8893-{abs(hash(query))}-{lang}",
                        conversation_language=lang,
                    )
                    self.assertEqual(res["response_language"], lang)
                    self.assertEqual(res["tts_locale"], expected_tts)
                    reply = res["reply"]
                    replies[lang] = reply
                    purity = language_service.validate_reply_script_purity(reply, lang)
                    self.assertTrue(
                        purity["is_pure"],
                        f"Query '{query}' in '{lang}' failed script purity: {purity}\nReply: {reply}",
                    )
                # Ensure all 4 language outputs are genuinely distinct
                self.assertEqual(
                    len(set(replies.values())),
                    4,
                    f"Expected 4 distinct replies for '{query}', got duplicates: {replies}",
                )

    def test_switching_to_auto_clears_previous_explicit_language_lock(self):
        sid = "p8893-auto-reset-session"
        with patch.dict(os.environ, {"GROQ_API_KEY": ""}):
            # Lock to Hindi via client preference
            t1 = central_agent.process_conversational_turn(
                "Hello",
                session_id=sid,
                conversation_language="hi",
            )
            self.assertEqual(t1["response_language"], "hi")
            self.assertTrue(language_service.validate_reply_script_purity(t1["reply"], "hi")["is_pure"])

            # Switch client selector back to 'auto' and ask in English
            t2 = central_agent.process_conversational_turn(
                "How do I book helicopter tickets from Katra?",
                session_id=sid,
                conversation_language="auto",
            )
            self.assertEqual(t2["response_language"], "en")
            self.assertEqual(t2["tts_locale"], "en-IN")
            self.assertTrue(language_service.validate_reply_script_purity(t2["reply"], "en")["is_pure"])

            # Now send Punjabi query while still in 'auto'
            t3 = central_agent.process_conversational_turn(
                "RFID ਯਾਤਰਾ ਪਰਚੀ ਕਿਵੇਂ ਮਿਲੇਗੀ?",
                session_id=sid,
                conversation_language="auto",
            )
            self.assertEqual(t3["response_language"], "pa")
            self.assertTrue(language_service.validate_reply_script_purity(t3["reply"], "pa")["is_pure"])

    def test_session_history_stores_localized_content_not_english_draft(self):
        sid = "p8893-history-loc"
        with patch.dict(os.environ, {"GROQ_API_KEY": ""}):
            res = central_agent.process_conversational_turn(
                "What can you help me with?",
                session_id=sid,
                conversation_language="ur",
            )
            self.assertEqual(res["response_language"], "ur")
            msgs = session_store.get_messages(sid)
            assistant_msgs = [m for m in msgs if m.get("role") == "assistant"]
            self.assertTrue(assistant_msgs)
            latest = assistant_msgs[-1]
            self.assertEqual(latest["content"], res["reply"])
            self.assertEqual(latest["metadata"].get("response_language"), "ur")
            self.assertTrue(language_service.validate_reply_script_purity(latest["content"], "ur")["is_pure"])

    def test_script_purity_guard_rewrites_english_llm_drift_to_target_language(self):
        mock_llm = MagicMock()
        mock_msg_english = MagicMock()
        mock_msg_english.content = "The Katra to Sanjichhat helicopter takes about 8 minutes and costs ₹2,100 one way."
        mock_msg_punjabi = MagicMock()
        mock_msg_punjabi.content = "ਕਟਰਾ ਤੋਂ ਸਾਂਝੀਛੱਤ ਹੈਲੀਕਾਪਟਰ ਸੇਵਾ ਲਗਭਗ 8 ਮਿੰਟ ਲੈਂਦੀ ਹੈ ਅਤੇ ਇੱਕ ਪਾਸੇ ਦਾ ਕਿਰਾਇਆ ₹2,100 ਹੈ।"
        # First call returns drifted English; second rewrite returns pure Gurmukhi
        mock_llm.invoke.side_effect = [mock_msg_english, mock_msg_punjabi]

        with patch.object(central_agent, "get_groq_llm", return_value=mock_llm):
            res = central_agent.process_conversational_turn(
                "Helicopter from Katra to Sanjichhat",
                session_id="p8893-drift-guard",
                conversation_language="pa",
                llm=mock_llm,
            )
            self.assertEqual(res["response_language"], "pa")
            self.assertTrue(
                language_service.validate_reply_script_purity(res["reply"], "pa")["is_pure"],
                f"Expected pure Gurmukhi output after drift guard, got: {res['reply']}",
            )
            self.assertEqual(len(re.findall(r"[\u0900-\u0963\u0966-\u097F]", res["reply"])), 0)

    def test_fastapi_chat_endpoint_consistent_across_4_languages_and_auto(self):
        with patch.dict(os.environ, {"GROQ_API_KEY": ""}), patch.object(
            backend_main, "verify_chat_session_access", return_value=None
        ):
            out = {}
            for lang in ("en", "hi", "ur", "pa"):
                body = backend_main.chat(
                    backend_main.ChatRequest(
                        message="Hello",
                        session_id=f"p8893-api-{lang}",
                        conversation_language=lang,
                    )
                )
                self.assertEqual(body.get("response_language"), lang)
                self.assertTrue(language_service.validate_reply_script_purity(body.get("reply", ""), lang)["is_pure"])
                out[lang] = body.get("reply")
            self.assertEqual(len(set(out.values())), 4)


if __name__ == "__main__":
    unittest.main()

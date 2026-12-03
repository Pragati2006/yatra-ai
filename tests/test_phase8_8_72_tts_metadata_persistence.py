"""
Phase 8.8.72 — Backend Language Metadata Persistence & History Serialization Tests
Covers H3:
  1. Saving and restoring Hindi conversation metadata
  2. Saving and restoring Urdu conversation metadata
  3. Saving and restoring Punjabi conversation metadata
  4. English response containing native-script place names
  5. Older history records with missing metadata
  6. Backend history serialization (GET /api/chat/history/{session_id})
  7. Saved conversation synchronization (sync_saved_conversation_messages)
"""

import gc
import os
import tempfile
import unittest
from unittest.mock import patch

from langchain_core.messages import AIMessage
from agents import central_agent, session_store
from agents.auth_service import AuthService
from backend.main import get_chat_history


class _FakeLLM:
    model_name = "fake-multilang-llm"

    def invoke(self, *args, **kwargs):
        return AIMessage(content="जय माता दी। कटरा में आरएफआईडी यात्रा पर्ची पंजीकरण काउंटर से निःशुल्क प्राप्त होती है।")

    def bind_tools(self, *args, **kwargs):
        return self


class TestPhase8872LanguageMetadataPersistence(unittest.TestCase):
    def setUp(self):
        self._tmpdir = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        self.sessions_db = os.path.join(self._tmpdir.name, "sessions.db")
        self.auth_db = os.path.join(self._tmpdir.name, "auth.db")
        session_store.init_db(self.sessions_db)
        self.orig_sessions_db = session_store.DEFAULT_DB_PATH
        session_store.DEFAULT_DB_PATH = self.sessions_db
        self.auth = AuthService(db_path=self.auth_db)

    def tearDown(self):
        session_store.DEFAULT_DB_PATH = self.orig_sessions_db
        gc.collect()
        self._tmpdir.cleanup()

    def test_save_and_restore_hindi_urdu_punjabi_and_mixed_english_conversations(self):
        user_id = "user_multilang_1"
        cases = [
            (
                "conv_hi_1",
                "हिन्दी बातचीत",
                "नमस्ते",
                "जय माता दी। कटरा यात्रा मार्गदर्शन तैयार है।",
                {"detected_language": "hi", "response_language": "hi", "tts_locale": "hi-IN"},
            ),
            (
                "conv_ur_1",
                "اردو گفتگو",
                "السلام علیکم",
                "جے ماتا دی۔ کٹرا سفر کی رہنمائی حاضر ہے۔",
                {"detected_language": "ur", "response_language": "ur", "tts_locale": "ur-IN"},
            ),
            (
                "conv_pa_1",
                "ਪੰਜਾਬੀ ਗੱਲਬਾਤ",
                "ਸਤਿ ਸ੍ਰੀ ਅਕਾਲ",
                "ਜੈ ਮਾਤਾ ਦੀ। ਕਟਰਾ ਯਾਤਰਾ ਜਾਣਕਾਰੀ ਤਿਆਰ ਹੈ।",
                {"detected_language": "pa", "response_language": "pa", "tts_locale": "pa-IN"},
            ),
            (
                "conv_en_native_place_1",
                "English with native term",
                "How does parchi work?",
                "Show your पर्ची (Parchi) at Banganga checkpoint before climbing.",
                {"detected_language": "en", "response_language": "en", "tts_locale": "en-IN"},
            ),
        ]

        with patch.object(self.auth, "is_mongodb", return_value=False), patch(
            "agents.mongo_store.is_mongodb_mode", return_value=False
        ):
            for conv_id, title, user_txt, bot_txt, lang_meta in cases:
                msgs = [
                    {"id": f"{conv_id}-u1", "role": "user", "content": user_txt},
                    {
                        "id": f"{conv_id}-a1",
                        "role": "assistant",
                        "content": bot_txt,
                        "detected_language": lang_meta["detected_language"],
                        "response_language": lang_meta["response_language"],
                        "tts_locale": lang_meta["tts_locale"],
                    },
                ]
                self.auth.save_conversation(
                    user_id=user_id,
                    title=title,
                    messages=msgs,
                    conversation_id=conv_id,
                )

                saved = self.auth.get_saved_conversations(user_id)
                found = next((c for c in saved if c["conversation_id"] == conv_id), None)
                self.assertIsNotNone(found)
                restored_assistant = found["messages"][1]
                self.assertEqual(restored_assistant["detected_language"], lang_meta["detected_language"])
                self.assertEqual(restored_assistant["response_language"], lang_meta["response_language"])
                self.assertEqual(restored_assistant["tts_locale"], lang_meta["tts_locale"])

                # Also verify GET /api/chat/history/{session_id} returns metadata cleanly
                hist = get_chat_history(conv_id)
                self.assertEqual(len(hist["messages"]), 2)
                hist_bot = hist["messages"][1]
                self.assertEqual(hist_bot["response_language"], lang_meta["response_language"])
                self.assertEqual(hist_bot["tts_locale"], lang_meta["tts_locale"])
                self.assertEqual(hist_bot["metadata"]["tts_locale"], lang_meta["tts_locale"])

    def test_older_messages_without_language_metadata_and_non_overwrite(self):
        sid = "legacy-session-001"
        with patch("agents.mongo_store.is_mongodb_mode", return_value=False):
            session_store.create_session(session_id=sid, db_path=self.sessions_db)
            session_store.add_message(sid, "user", "Hello Katra", metadata=None, db_path=self.sessions_db)
            session_store.add_message(sid, "assistant", "Jai Mata Di! Welcome.", metadata=None, db_path=self.sessions_db)

            hist = get_chat_history(sid)
            self.assertEqual(len(hist["messages"]), 2)
            self.assertIsNone(hist["messages"][1]["metadata"])
            self.assertNotIn("tts_locale", hist["messages"][1])

            # Ensure merge_latest_assistant_metadata does not overwrite existing non-empty values
            session_store.add_message(
                sid,
                "assistant",
                "جے ماتا دی",
                metadata={"detected_language": "ur", "response_language": "ur", "tts_locale": "ur-IN"},
                db_path=self.sessions_db,
            )
            ok = session_store.merge_latest_assistant_metadata(
                sid,
                {"detected_language": "en", "response_language": "en", "tts_locale": "en-IN", "extra_tag": "preserved"},
                db_path=self.sessions_db,
            )
            self.assertTrue(ok)
            latest = session_store.get_messages(sid, db_path=self.sessions_db)[-1]
            self.assertEqual(latest["metadata"]["response_language"], "ur")
            self.assertEqual(latest["metadata"]["tts_locale"], "ur-IN")
            self.assertEqual(latest["metadata"]["extra_tag"], "preserved")

    def test_central_agent_persistence_history_and_sync_saved_conversation(self):
        user_id = "user_sync_test"
        sid = "sess-sync-hi-01"
        with patch.object(
            self.auth, "is_mongodb", return_value=False
        ), patch("agents.mongo_store.is_mongodb_mode", return_value=False):
            res = central_agent.process_conversational_turn(
                "कटरा में RFID यात्रा पर्ची कैसे मिलेगी?",
                session_id=sid,
                llm=_FakeLLM(),
            )
            self.assertEqual(res["response_language"], "hi")
            self.assertEqual(res["tts_locale"], "hi-IN")

            hist = get_chat_history(sid)
            self.assertGreaterEqual(len(hist["messages"]), 2)
            assistant_msg = hist["messages"][-1]
            self.assertEqual(assistant_msg["metadata"]["response_language"], "hi")
            self.assertEqual(assistant_msg["metadata"]["tts_locale"], "hi-IN")
            self.assertEqual(assistant_msg["tts_locale"], "hi-IN")

            # Sync to saved_conversations and confirm metadata survives sync
            synced = self.auth.sync_saved_conversation_messages(user_id=user_id, conversation_id=sid)
            self.assertTrue(synced)
            saved_list = self.auth.get_saved_conversations(user_id)
            self.assertEqual(len(saved_list), 1)
            synced_assistant = saved_list[0]["messages"][-1]
            self.assertEqual(synced_assistant["response_language"], "hi")
            self.assertEqual(synced_assistant["tts_locale"], "hi-IN")
            self.assertEqual(synced_assistant["metadata"]["tts_locale"], "hi-IN")


if __name__ == "__main__":
    unittest.main()

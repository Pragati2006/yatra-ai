"""
Phase 8.8.160 — Unified Conversational Booking Intelligence & Usability Test Suite

Covers all verified findings (FIND-158-01 through FIND-158-10):
- Complete structured booking handoff in central_agent + orchestrator (zero fabrication).
- Intent gating preserving multi-turn state during TRANSPORT_CHANGE and multi-field turns.
- Jammu origin extraction + distinction from Katra/destinations.
- Traveller count vs trip days / hotel nights separation (word + digit numbers, conflict check).
- Multilingual conversational extraction across hi, ur, pa, as, ta, te (incl. Unicode numerals).
- Established destination preservation ('Patnitop' not overwritten by 'pilgrims').
- Transport/date ambiguity clarification and stale option invalidation on mode changes.
- None-safe duration_days & missing-origin propagation (no silent 'Delhi' fallback).
- LLMCircuitBreaker test isolation verification.
"""

import os
import sys
import json
import unittest
from datetime import date, timedelta
from unittest.mock import patch

PROJECT_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if PROJECT_ROOT not in sys.path:
    sys.path.insert(0, PROJECT_ROOT)

from agents import (
    central_agent,
    conversation_agent,
    conversation_state,
    orchestrator,
    session_store,
)
from agents.multilingual_canonicalizer import (
    canonicalize_booking_text,
    normalize_unicode_digits,
)


class _DummyToolCallMsg:
    def __init__(self, content="", tool_calls=None):
        self.content = content
        self.tool_calls = tool_calls or []


class _FakeToolBoundLLM:
    def __init__(self):
        self.calls = 0

    def bind_tools(self, _tools):
        return self

    def invoke(self, _msgs, **_kwargs):
        self.calls += 1
        if self.calls == 1:
            return _DummyToolCallMsg(
                content="",
                tool_calls=[
                    {
                        "name": "request_booking_intent",
                        "args": {"user_confirmation_text": "proceed to booking"},
                        "id": "tc_book_160",
                    }
                ],
            )
        return _DummyToolCallMsg(
            content="Opening the guided booking summary with your collected preferences.",
            tool_calls=[],
        )


class TestPhase88160BackendIntelligence(unittest.TestCase):
    def setUp(self):
        central_agent.llm_circuit_breaker.reset()
        self.sids = []

    def tearDown(self):
        central_agent.llm_circuit_breaker.reset()
        for sid in self.sids:
            try:
                session_store.delete_session(sid)
            except Exception:
                pass

    def _new_sid(self, prefix="p160"):
        sid = f"{prefix}_{os.getpid()}_{len(self.sids)}"
        self.sids.append(sid)
        return sid

    def test_01_jammu_origin_extraction_and_city_generalization(self):
        for phrase in [
            "From Jammu",
            "Starting from Jammu",
            "Leaving Jammu",
            "We will travel from Jammu to Katra",
            "Our journey starts in Jammu",
        ]:
            st = conversation_state.update_conversation_state(phrase, {})
            req = st["requirements"]
            self.assertEqual(req.get("origin"), "Jammu", f"Failed origin for: {phrase}")

        # Destination Jammu stays distinct from Katra origin vs general cities
        dest_only = conversation_state.update_conversation_state("We want to travel from Pune to Katra", {})
        self.assertEqual(dest_only["requirements"].get("origin"), "Pune")
        self.assertEqual(dest_only["requirements"].get("destination"), "Katra")

        dest_jammu = conversation_state.update_conversation_state("We will travel from Delhi to visit Jammu", {})
        self.assertEqual(dest_jammu["requirements"].get("origin"), "Delhi")
        self.assertEqual(dest_jammu["requirements"].get("destination"), "Jammu")

        # Katra/Bhawan must not be extracted as origin city
        st_katra = conversation_state.update_conversation_state("From Katra Darshan", {})
        self.assertIsNone(st_katra["requirements"].get("origin"))

    def test_02_pax_vs_hotel_nights_and_days_separation(self):
        st = conversation_state.update_conversation_state(
            "I want to visit Vaishno Devi from Jammu. We are three people, our budget is ₹20,000, and we prefer train. We need a hotel for two nights.",
            {},
        )
        req = st["requirements"]
        self.assertEqual(req.get("origin"), "Jammu")
        self.assertEqual(req.get("destination"), "Katra")
        self.assertEqual(req.get("pax"), 3)
        self.assertEqual(req.get("hotel_nights"), 2)
        self.assertEqual(req.get("duration_days"), 3)
        self.assertEqual(req.get("total_budget"), 20000.0)
        self.assertEqual(req.get("mode"), "train")
        self.assertTrue(req.get("hotel_selected"))

        # Follow-up corrections to nights must NOT alter pax
        st2 = conversation_state.update_conversation_state("Make it four nights instead", st)
        self.assertEqual(st2["requirements"].get("pax"), 3)
        self.assertEqual(st2["requirements"].get("hotel_nights"), 4)
        self.assertEqual(st2["requirements"].get("duration_days"), 5)

        st3 = conversation_state.update_conversation_state(
            "Keep everything the same, but change the stay to three nights", st2
        )
        self.assertEqual(st3["requirements"].get("pax"), 3)
        self.assertEqual(st3["requirements"].get("hotel_nights"), 3)

        # Standalone phrases with word numbers
        st4 = conversation_state.update_conversation_state("We are five travellers for four nights", {})
        self.assertEqual(st4["requirements"].get("pax"), 5)
        self.assertEqual(st4["requirements"].get("hotel_nights"), 4)

        st5 = conversation_state.update_conversation_state("Our trip is five days and four nights", {})
        self.assertEqual(st5["requirements"].get("duration_days"), 5)
        self.assertEqual(st5["requirements"].get("hotel_nights"), 4)

        # Conflict between days and nights sets clarification instead of invalid duration
        st_conflict = conversation_state.update_conversation_state("We want a 2 days trip with 5 nights hotel stay", {})
        self.assertTrue(st_conflict["requirements"].get("pending_duration_conflict"))
        self.assertIn("duration_clarification", conversation_state.evaluate_missing_slots(st_conflict))

    def test_03_destination_preservation_and_explicit_override(self):
        st1 = conversation_state.update_conversation_state("Plan a trip from Delhi to Patnitop for 3 days", {})
        self.assertEqual(st1["requirements"].get("destination"), "Patnitop")

        # Mentioning 'pilgrims' or budget must NOT silently overwrite Patnitop -> Katra
        st2 = conversation_state.update_conversation_state("We are four pilgrims with a budget of ₹18,000", st1)
        self.assertEqual(st2["requirements"].get("destination"), "Patnitop")
        self.assertEqual(st2["requirements"].get("pax"), 4)

        # Explicit change to Shiv Khori / Katra DOES update destination
        st3 = conversation_state.update_conversation_state("Actually let us go to Shiv Khori", st2)
        self.assertEqual(st3["requirements"].get("destination"), "Shiv Khori")

    def test_04_transport_and_date_ambiguity_and_mode_invalidation(self):
        # Transport ambiguity: must NOT silently pick 'train'
        st_amb = conversation_state.update_conversation_state(
            "From Pune, 2 pilgrims, train or flight, whichever is better", {}
        )
        self.assertTrue(st_amb["requirements"].get("pending_transport_ambiguity"))
        self.assertIsNone(st_amb["requirements"].get("mode"))
        self.assertIn("transport_clarification", conversation_state.evaluate_missing_slots(st_amb))

        # Date alternatives: must NOT misinterpret second date as return_date
        st_damb = conversation_state.update_conversation_state("20 December or 25 December", st_amb)
        self.assertTrue(st_damb["requirements"].get("pending_date_ambiguity"))
        self.assertIsNone(st_damb["requirements"].get("return_date"))

        # Valid date range works normally
        st_rng = conversation_state.update_conversation_state("Travel from 20 December to 24 December by train", {})
        self.assertFalse(st_rng["requirements"].get("pending_date_ambiguity"))
        self.assertIsNotNone(st_rng["requirements"].get("start_date"))
        self.assertIsNotNone(st_rng["requirements"].get("return_date"))

        # Mode switch invalidates stale cached transport option
        st_with_train = {
            "state": {
                **st_rng,
                "selected_options": {"transport": {"id": "tr-1", "mode": "train", "name": "Vande Bharat"}},
                "pending_options": [{"transport": {"id": "tr-1", "mode": "train"}}],
            }
        }
        st_switched = conversation_state.update_conversation_state("Switch to flight instead", st_with_train)
        self.assertEqual(st_switched["state"]["requirements"].get("mode"), "flight")
        self.assertIsNone((st_switched["state"].get("selected_options") or {}).get("transport"))
        self.assertTrue(st_switched["state"]["requirements"].get("_invalidated_transport"))

    def test_05_central_agent_intent_gating_keeps_state_on_transport_change_and_builds_handoff(self):
        sid = self._new_sid("central_handoff")
        sess = session_store.create_session(session_id=sid)

        # Turn 1: Initial trip plan details (offline deterministic path or LLM)
        with patch.object(central_agent, "get_groq_llm", return_value=None):
            r1 = central_agent.process_conversational_turn(
                "Plan from Jammu to Katra for 3 people, budget ₹20,000, hotel for 2 nights on 20 December 2026 by train",
                session_id=sid,
            )
        req1 = r1.get("request") or session_store.get_session(sid)["state"]["requirements"]
        self.assertEqual(req1.get("origin"), "Jammu")
        self.assertEqual(req1.get("pax"), 3)
        self.assertEqual(req1.get("hotel_nights"), 2)

        # Turn 2: TRANSPORT_CHANGE must update state and MUST NOT erase Jammu/3/20000/2 nights/date!
        self.assertEqual(conversation_agent.detect_intent("Switch to bus instead"), "TRANSPORT_CHANGE")
        with patch.object(central_agent, "get_groq_llm", return_value=None):
            r2 = central_agent.process_conversational_turn("Switch to bus instead", session_id=sid)
        sess_after_t2 = session_store.get_session(sid)["state"]["requirements"]
        self.assertEqual(sess_after_t2.get("origin"), "Jammu")
        self.assertEqual(sess_after_t2.get("pax"), 3)
        self.assertEqual(sess_after_t2.get("hotel_nights"), 2)
        self.assertEqual(sess_after_t2.get("total_budget"), 20000.0)
        self.assertEqual(sess_after_t2.get("mode"), "bus")
        self.assertIsNotNone(r2.get("reply"))

        # Turn 3: Live central_agent LLM path triggering request_booking_intent builds complete booking_handoff
        fake_llm = _FakeToolBoundLLM()
        r3 = central_agent.process_conversational_turn(
            "Proceed to booking now",
            session_id=sid,
            llm=fake_llm,
        )
        self.assertEqual(r3.get("action"), "NAVIGATE_TO_BOOKING")
        bh = r3.get("booking_handoff")
        self.assertIsInstance(bh, dict)
        self.assertEqual(bh.get("origin"), "Jammu")
        self.assertEqual(bh.get("pax"), 3)
        self.assertEqual(bh.get("hotel_nights"), 2)
        self.assertEqual(bh.get("budget"), 20000.0)
        self.assertEqual(bh.get("mode"), "bus")
        self.assertEqual(bh.get("start_date"), "2026-12-20")
        self.assertEqual(bh.get("pilgrims"), [])  # not fabricated!
        self.assertIn("origin", bh.get("prefilled_fields") or [])
        self.assertIn("pax", bh.get("prefilled_fields") or [])
        self.assertIn("pilgrims", bh.get("missing_fields") or [])
        self.assertEqual((bh.get("field_sources") or {}).get("origin"), "conversation")
        self.assertEqual((bh.get("field_sources") or {}).get("pilgrims"), "missing")

    def test_06_multilingual_native_script_booking_extraction_all_six_languages(self):
        self.assertEqual(normalize_unicode_digits("३ लोग २०००० रुपये"), "3 लोग 20000 रुपये")

        multilingual_cases = [
            (
                "hi",
                "हम जम्मू से कटरा ट्रेन से जाना चाहते हैं, ३ यात्री, बजट २०००० रुपये, २ रात के लिए होटल चाहिए, २० दिसंबर",
                "हम अपनी गाड़ी से जाना चाहते हैं और होटल नहीं चाहिए",
            ),
            (
                "ur",
                "ہم جموں سے کٹرا ٹرین سے جانا چاہتے ہیں، ۳ مسافر، بجٹ ۲۰۰۰۰ روپے، ۲ راتوں کے لیے ہوٹل چاہیے، ۲۰ دسمبر",
                "ہم اپنی گاڑی سے جائیں گے اور ہوٹل نہیں چاہیے",
            ),
            (
                "pa",
                "ਅਸੀਂ ਜੰਮੂ ਤੋਂ ਕਟਰਾ ਟ੍ਰੇਨ ਰਾਹੀਂ ਜਾਣਾ ਚਾਹੁੰਦੇ ਹਾਂ, ੩ ਲੋਕ, ਬਜਟ ੨੦੦੦੦ ਰੁਪਏ, ੨ ਰਾਤਾਂ ਲਈ ਹੋਟਲ ਚਾਹੀਦਾ, ੨੦ ਦਸੰਬਰ",
                "ਅਸੀਂ ਆਪਣੀ ਗੱਡੀ ਨਾਲ ਜਾਵਾਂਗੇ ਅਤੇ ਹੋਟਲ ਨਹੀਂ ਚਾਹੀਦਾ",
            ),
            (
                "as",
                "আমি জম্মুৰ পৰা কাটৰালৈ ট্ৰেইনেৰে যাব বিচাৰোঁ, ৩ জন লোক, বাজেট ২০০০০ টকা, ২ ৰাতিৰ বাবে হোটেল লাগে, ২০ ডিচেম্বৰ",
                "আমি নিজৰ গাড়ীৰে যাম আৰু হোটেল নালাগে",
            ),
            (
                "ta",
                "நாங்கள் ஜம்முவிலிருந்து கட்ராவுக்கு ரயிலில் செல்ல விரும்புகிறோம், ௩ பேர், பட்ஜெட் ௨௦௦௦௦ ரூபாய், ௨ இரவுகளுக்கு ஹோட்டல் வேண்டும், ௨௦ டிசம்பர்",
                "நாங்கள் சொந்த காரில் செல்வோம் மற்றும் ஹோட்டல் வேண்டாம்",
            ),
            (
                "te",
                "మేము జమ్మూ నుండి కట్రాకు రైలులో వెళ్లాలనుకుంటున్నాము, ౩ మంది, బడ్జెట్ ౨౦౦౦౦ రూపాయలు, ౨ రాత్రులకు హోటల్ కావాలి, ౨౦ డిసెంబర్",
                "మేము సొంత కారులో వెళ్తాము మరియు హోటల్ అవసరం లేదు",
            ),
        ]

        for lang_code, initial_msg, correction_msg in multilingual_cases:
            canon_preview = canonicalize_booking_text(initial_msg)
            self.assertIn("jammu", canon_preview.lower(), f"{lang_code} failed place canonicalization: {canon_preview}")

            st1 = conversation_state.update_conversation_state(initial_msg, {})
            r1 = st1["requirements"]
            self.assertEqual(r1.get("origin"), "Jammu", f"[{lang_code}] origin failed (canon: {canon_preview})")
            self.assertEqual(r1.get("destination"), "Katra", f"[{lang_code}] dest failed")
            self.assertEqual(r1.get("pax"), 3, f"[{lang_code}] pax failed (canon: {canon_preview})")
            self.assertEqual(r1.get("mode"), "train", f"[{lang_code}] mode failed (canon: {canon_preview})")
            self.assertEqual(r1.get("total_budget"), 20000.0, f"[{lang_code}] budget failed (canon: {canon_preview})")
            self.assertTrue(r1.get("hotel_selected"), f"[{lang_code}] hotel_selected failed")
            self.assertEqual(r1.get("hotel_nights"), 2, f"[{lang_code}] hotel_nights failed (canon: {canon_preview})")
            self.assertRegex(str(r1.get("start_date") or ""), r"^\d{4}-12-20$", f"[{lang_code}] date failed (canon: {canon_preview})")

            # Intent detection works on multilingual text too
            det_intent = conversation_agent.detect_intent(initial_msg)
            self.assertNotIn(det_intent, ("GREETING", "TOURISM", "HELP"), f"[{lang_code}] unexpected intent: {det_intent}")

            # Correction in the same native script preserves origin/pax/budget/date while updating own_vehicle & no-hotel!
            st2 = conversation_state.update_conversation_state(correction_msg, st1)
            r2 = st2["requirements"]
            self.assertTrue(r2.get("own_vehicle"), f"[{lang_code}] own_vehicle correction failed")
            self.assertFalse(r2.get("transport_selected"), f"[{lang_code}] transport_selected=False correction failed")
            self.assertFalse(r2.get("hotel_selected"), f"[{lang_code}] hotel_selected=False correction failed")
            self.assertEqual(r2.get("origin"), "Jammu", f"[{lang_code}] lost origin on correction")
            self.assertEqual(r2.get("pax"), 3, f"[{lang_code}] lost pax on correction")

    def test_07_orchestrator_none_safe_duration_and_no_silent_delhi_origin(self):
        handoff = orchestrator.handle_booking_navigation_intent(
            "Proceed to booking",
            session_data={
                "session_id": "test-none-safe-160",
                "state": {
                    "requirements": {
                        "origin": None,
                        "destination": "Katra",
                        "duration_days": None,
                        "pax": 2,
                    }
                },
            },
        )
        # Orchestrator gates incomplete origin cleanly with NEEDS_INFO instead of inventing Delhi
        self.assertEqual(handoff.get("status"), "NEEDS_INFO")
        self.assertIn("origin", handoff.get("missing_fields") or [])
        self.assertIsNone((handoff.get("request") or {}).get("origin"))

        # Canonical handoff builder also handles None origin/duration safely without defaulting Delhi
        bh = conversation_state.build_canonical_booking_handoff(
            session_data={
                "session_id": "test-none-safe-bh-160",
                "state": {
                    "requirements": {
                        "origin": None,
                        "destination": "Katra",
                        "duration_days": None,
                        "pax": 2,
                    }
                },
            }
        )
        self.assertIsNone(bh.get("origin"), "Missing origin must NOT silently default to Delhi")
        self.assertIn("origin", bh.get("missing_fields") or [])
        self.assertEqual((bh.get("field_sources") or {}).get("origin"), "missing")

    def test_08_missing_field_rules_respect_booking_combination(self):
        # Own vehicle + no hotel: must NOT require origin or hotel_nights if explicit own_vehicle
        bh_own = conversation_state.build_canonical_booking_handoff(
            session_data={
                "session_id": "combo-1",
                "state": {
                    "requirements": {
                        "origin": "Chandigarh",
                        "destination": "Katra",
                        "pax": 2,
                        "_pax_explicit": True,
                        "start_date": "2026-12-25",
                        "_date_explicit": True,
                        "own_vehicle": True,
                        "transport_selected": False,
                        "hotel_selected": False,
                        "pilgrims": [{"full_name": "Asha", "age": 34}, {"full_name": "Vikram", "age": 37}],
                        "_explicit_fields": ["origin", "destination", "pax", "start_date", "own_vehicle", "hotel_selected", "pilgrims"],
                    }
                },
            }
        )
        self.assertEqual(bh_own["missing_fields"], [])
        self.assertFalse(bh_own["transport_selected"])
        self.assertTrue(bh_own["own_vehicle"])
        self.assertFalse(bh_own["hotel_selected"])
        self.assertEqual((bh_own["field_sources"] or {}).get("hotel_nights"), "not_needed")


if __name__ == "__main__":
    unittest.main()

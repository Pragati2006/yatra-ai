import unittest

from agents import conversation_state, orchestrator


class TestPhase88162M1ToM5Fixes(unittest.TestCase):
    """Focused offline regression verification for Phase 8.8.161 Medium findings M2, M4, and M5."""

    def test_m2_conditional_not_needed_provenance_and_five_combinations(self):
        base = {
            "destination": "Katra",
            "pax": 2,
            "_pax_explicit": True,
            "start_date": "2026-12-20",
            "_date_explicit": True,
            "pilgrims": [
                {"full_name": "Meera Devi", "age": 42, "gender": "Female"},
                {"full_name": "Rohan Kapoor", "age": 45, "gender": "Male"},
            ],
            "_explicit_fields": ["destination", "pax", "start_date", "pilgrims"],
        }

        # 1. Hotel only (no origin required, mode & origin are not_needed)
        bh_hotel_only = conversation_state.build_canonical_booking_handoff(
            session_data={
                "session_id": "m2-hotel-only",
                "state": {"requirements": {**base, "hotel_selected": True, "transport_selected": False, "hotel_nights": 2}},
            }
        )
        self.assertEqual(bh_hotel_only["missing_fields"], [])
        self.assertEqual(bh_hotel_only["field_sources"]["origin"], "not_needed")
        self.assertEqual(bh_hotel_only["field_sources"]["mode"], "not_needed")
        self.assertEqual(conversation_state.evaluate_missing_slots({"requirements": {**base, "hotel_selected": True, "transport_selected": False}}), [])

        # 2. Transport only (origin required when missing; hotel_nights is not_needed)
        bh_trans_only = conversation_state.build_canonical_booking_handoff(
            session_data={
                "session_id": "m2-trans-only",
                "state": {"requirements": {**base, "origin": "Jammu", "hotel_selected": False, "transport_selected": True, "mode": "train"}},
            }
        )
        self.assertEqual(bh_trans_only["missing_fields"], [])
        self.assertEqual(bh_trans_only["field_sources"]["hotel_nights"], "not_needed")

        # 3. Hotel + transport
        bh_both = conversation_state.build_canonical_booking_handoff(
            session_data={
                "session_id": "m2-both",
                "state": {"requirements": {**base, "origin": "Jammu", "hotel_selected": True, "transport_selected": True, "mode": "train", "hotel_nights": 2}},
            }
        )
        self.assertEqual(bh_both["missing_fields"], [])

        # 4. Neither
        bh_neither = conversation_state.build_canonical_booking_handoff(
            session_data={
                "session_id": "m2-neither",
                "state": {"requirements": {**base, "hotel_selected": False, "transport_selected": False}},
            }
        )
        self.assertEqual(bh_neither["missing_fields"], [])
        self.assertEqual(bh_neither["field_sources"]["mode"], "not_needed")
        self.assertEqual(bh_neither["field_sources"]["hotel_nights"], "not_needed")

        # 5. Own vehicle
        bh_own = conversation_state.build_canonical_booking_handoff(
            session_data={
                "session_id": "m2-own",
                "state": {"requirements": {**base, "origin": "Chandigarh", "hotel_selected": True, "transport_selected": False, "own_vehicle": True, "hotel_nights": 2}},
            }
        )
        self.assertEqual(bh_own["missing_fields"], [])
        self.assertTrue(bh_own["own_vehicle"])
        self.assertFalse(bh_own["transport_selected"])

    def test_m4_passenger_totals_breakdowns_conflicts_and_ambiguity(self):
        # 2 adults + 1 child + 1 senior = 4
        st1 = conversation_state.update_conversation_state(
            "From Jammu to Katra for 2 adults and 1 child and 1 senior",
            {},
        )
        r1 = st1["requirements"]
        self.assertEqual(r1.get("pax"), 4)
        self.assertEqual(r1.get("adult_count"), 2)
        self.assertEqual(r1.get("child_count"), 1)
        self.assertEqual(r1.get("senior_count"), 1)
        self.assertFalse(r1.get("pending_pax_ambiguity"))

        # Consistent explicit total + breakdown -> 4 (no double counting)
        st2 = conversation_state.update_conversation_state(
            "4 people, including 2 adults and 1 child and 1 senior",
            {},
        )
        self.assertEqual(st2["requirements"].get("pax"), 4)
        self.assertFalse(st2["requirements"].get("pending_pax_ambiguity"))

        # Conflicting total vs breakdown -> flagged for clarification
        st_conflict = conversation_state.update_conversation_state(
            "5 people, including 2 adults and 1 child and 1 senior",
            {},
        )
        self.assertTrue(st_conflict["requirements"].get("pending_pax_ambiguity"))
        self.assertIn("pax_clarification", conversation_state.evaluate_missing_slots(st_conflict))

        # Ambiguous range: "3 or 4 people" -> unresolved + asks clarification
        st_amb = conversation_state.update_conversation_state("3 or 4 people from Jammu to Katra", {})
        self.assertTrue(st_amb["requirements"].get("pending_pax_ambiguity"))
        self.assertNotIn("pax", st_amb["requirements"].get("_explicit_fields", []))
        self.assertIn("pax_clarification", conversation_state.evaluate_missing_slots(st_amb))
        bh_amb = conversation_state.build_canonical_booking_handoff(st_amb)
        self.assertIn("pax", bh_amb.get("ambiguities") or [])

        # Follow-up resolves passenger ambiguity cleanly while keeping origin
        st_res = conversation_state.update_conversation_state("4 people", st_amb)
        self.assertFalse(st_res["requirements"].get("pending_pax_ambiguity"))
        self.assertEqual(st_res["requirements"].get("pax"), 4)
        self.assertEqual(st_res["requirements"].get("origin"), "Jammu")

    def test_m4_multi_clause_date_ambiguity_and_genuine_return_date(self):
        # Multi-clause with route ("Pune to Katra") AND alternative dates ("20 December or 25 December")
        st_alt = conversation_state.update_conversation_state(
            "Train or flight, whichever is better from Pune to Katra on 20 December or 25 December for 2 adults",
            {},
        )
        req = st_alt["requirements"]
        self.assertEqual(req.get("origin"), "Pune")
        self.assertEqual(req.get("pax"), 2)
        self.assertTrue(req.get("pending_transport_ambiguity"))
        self.assertTrue(req.get("pending_date_ambiguity"))
        self.assertIsNone(req.get("start_date"))
        self.assertIsNone(req.get("return_date"))

        # Genuine departure + return date must still extract both
        st_ret = conversation_state.update_conversation_state(
            "I will leave on 20 December and return on 25 December from Jammu to Katra",
            {},
        )
        r_ret = st_ret["requirements"]
        self.assertFalse(r_ret.get("pending_date_ambiguity"))
        self.assertRegex(str(r_ret.get("start_date")), r"^\d{4}-12-20$")
        self.assertRegex(str(r_ret.get("return_date")), r"^\d{4}-12-25$")

    def test_m5_granular_state_invalidation_dest_origin_date_pax(self):
        base_state = {
            "requirements": {
                "origin": "Jammu",
                "destination": "Katra",
                "pax": 3,
                "_pax_explicit": True,
                "total_budget": 20000.0,
                "start_date": "2026-12-20",
                "_date_explicit": True,
                "hotel_selected": True,
                "transport_selected": True,
                "mode": "train",
                "accessibility_requirements": ["senior_citizen"],
                "_explicit_fields": ["origin", "destination", "pax", "budget", "start_date", "mode", "hotel_selected", "transport_selected"],
            },
            "selected_options": {
                "transport": {"name": "Vande Bharat", "mode": "train"},
                "accommodation": {"name": "Hotel Asia", "price_per_night": 2200},
            },
            "pending_options": [{"name": "Cached Option"}],
            "hotel": {"name": "Hotel Asia"},
            "itinerary": [{"day": 1, "place": "Bhawan"}],
            "last_itinerary_context": {"destination": "Katra", "itinerary": [{"day": 1}]},
            "budget_evaluation": {"status": "within_budget"},
        }

        # 1. Destination change: Katra -> Patnitop clears hotel, transport, itinerary, budget_eval, pending_options
        after_dest = conversation_state.update_conversation_state("Actually let us visit Patnitop instead", base_state)
        self.assertEqual(after_dest["requirements"]["destination"], "Patnitop")
        self.assertEqual(after_dest.get("selected_options"), {})
        self.assertEqual(after_dest.get("pending_options"), [])
        self.assertIsNone(after_dest.get("hotel"))
        self.assertIsNone(after_dest.get("itinerary"))
        self.assertIsNone(after_dest.get("last_itinerary_context"))
        self.assertIsNone(after_dest.get("budget_evaluation"))
        # Unrelated slots preserved
        self.assertEqual(after_dest["requirements"]["origin"], "Jammu")
        self.assertEqual(after_dest["requirements"]["pax"], 3)
        self.assertEqual(after_dest["requirements"]["total_budget"], 20000.0)
        self.assertEqual(after_dest["requirements"]["start_date"], "2026-12-20")
        self.assertTrue(after_dest["requirements"]["hotel_selected"])
        self.assertEqual(after_dest["requirements"]["accessibility_requirements"], ["senior_citizen"])

        # 2. Origin change: invalidates transport & pending_options ONLY, preserves accommodation & itinerary
        after_orig = conversation_state.update_conversation_state("Depart from Chandigarh instead", base_state)
        self.assertEqual(after_orig["requirements"]["origin"], "Chandigarh")
        self.assertNotIn("transport", after_orig.get("selected_options") or {})
        self.assertIn("accommodation", after_orig.get("selected_options") or {})
        self.assertIsNotNone(after_orig.get("itinerary"))

        # 3. Date change: clears date-dependent selections & budget_eval while keeping route & pax
        after_date = conversation_state.update_conversation_state("We will travel on 28 December", base_state)
        self.assertRegex(str(after_date["requirements"]["start_date"]), r"^\d{4}-12-28$")
        self.assertTrue(after_date["requirements"].get("_invalidated_dates"))
        self.assertEqual(after_date["requirements"]["origin"], "Jammu")
        self.assertEqual(after_date["requirements"]["pax"], 3)

        # 4. Pax change: marks pricing invalidated & clears budget_eval while keeping route & date
        after_pax = conversation_state.update_conversation_state("Make it 5 people", base_state)
        self.assertEqual(after_pax["requirements"]["pax"], 5)
        self.assertTrue(after_pax["requirements"].get("_invalidated_pax_pricing"))
        self.assertIsNone(after_pax.get("budget_evaluation"))
        self.assertEqual(after_pax["requirements"]["origin"], "Jammu")

    def test_m4_multilingual_native_script_pax_and_date_corrections_regression(self):
        cases = [
            ("hi", "हम जम्मू से कटरा २ रातों के लिए जाना चाहते हैं, ३ लोग, २० दिसंबर", "५ लोग कर दें"),
            ("ur", "ہم جموں سے کٹرا ۲ راتوں کے لیے جانا چاہتے ہیں، ۳ مسافر، ۲۰ دسمبر", "۵ مسافر کر دیں"),
            ("pa", "ਅਸੀਂ ਜੰਮੂ ਤੋਂ ਕਟਰਾ ੨ ਰਾਤਾਂ ਲਈ ਜਾਣਾ ਚਾਹੁੰਦੇ ਹਾਂ, ੩ ਲੋਕ, ੨੦ ਦਸੰਬਰ", "੫ ਲੋਕ ਕਰ ਦਿਓ"),
            ("as", "আমি জম্মুৰ পৰা কাটৰালৈ ২ ৰাতিৰ বাবে যাব বিচাৰোঁ, ৩ জন লোক, ২০ ডিচেম্বৰ", "৫ জন লোক"),
            ("ta", "நாங்கள் ஜம்முவிலிருந்து கட்ராவுக்கு ௨ இரவுகளுக்கு செல்ல விரும்புகிறோம், ௩ பேர், ௨௦ டிசம்பர்", "௫ பேர்"),
            ("te", "మేము జమ్మూ నుండి కట్రాకు ౨ రాత్రులకు వెళ్లాలనుకుంటున్నాము, ౩ మంది, ౨౦ డిసెంబర్", "౫ మంది"),
        ]
        for lang, msg1, msg2 in cases:
            st1 = conversation_state.update_conversation_state(msg1, {})
            self.assertEqual(st1["requirements"].get("pax"), 3, f"{lang} initial pax failed")
            self.assertEqual(st1["requirements"].get("origin"), "Jammu", f"{lang} origin failed")
            st2 = conversation_state.update_conversation_state(msg2, st1)
            self.assertEqual(st2["requirements"].get("pax"), 5, f"{lang} pax update failed")
            self.assertEqual(st2["requirements"].get("origin"), "Jammu", f"{lang} origin lost")


if __name__ == "__main__":
    unittest.main()


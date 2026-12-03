"""
Phase 8.8.81 — Targeted Pre-Release Bug Fixes & Regression Tests (Backend + PDF)
Covers:
- BUG-80-04: Destination specificity vs generic Katra/Jammu nearby routing across en, hi, ur, pa & romanized
- RISK-80-02: Simulated booking reference PDF wording (utils/pdf_generator.py)
"""

import unittest
from pathlib import Path

from agents import coordinator, knowledge_agent
from utils.pdf_generator import generate_pdf_pass_bytes


class TestPhase8881TargetedFixes(unittest.TestCase):
    def test_katra_like_patnitop_prioritizes_patnitop_en(self):
        q = "Tell me about places to visit around Katra like Patnitop"
        self.assertEqual(knowledge_agent.classify_tourism_topic(q), "place")
        res = coordinator.answer_tourism_query(q)
        reply_low = (res.get("reply") or "").lower()
        self.assertIn("patnitop", reply_low)
        self.assertNotIn("key places to visit around katra", reply_low)
        self.assertEqual(res.get("last_tourism_place"), "Patnitop")

    def test_genuine_katra_vaishno_devi_jammu_nearby_preserved(self):
        res_katra = coordinator.answer_tourism_query("Places to visit around Katra")
        self.assertEqual(res_katra.get("query_kind"), "nearby_places")
        self.assertIn("katra", (res_katra.get("reply") or "").lower())

        res_vd = coordinator.answer_tourism_query("Attractions near Vaishno Devi")
        self.assertEqual(res_vd.get("query_kind"), "nearby_places")
        self.assertTrue(
            any(k in (res_vd.get("reply") or "").lower() for k in ["ban ganga", "ardhkuwari", "bhairavnath"])
        )

        res_jammu = coordinator.answer_tourism_query("Places to visit near Jammu")
        self.assertEqual(res_jammu.get("query_kind"), "nearby_places")
        self.assertIn("jammu", (res_jammu.get("reply") or "").lower())

    def test_explicit_patnitop_variants_resolve_patnitop(self):
        for q in (
            "Places to visit in Patnitop",
            "Patnitop sightseeing from Katra",
        ):
            self.assertEqual(knowledge_agent.classify_tourism_topic(q), "place", msg=q)
            res = coordinator.answer_tourism_query(q)
            self.assertEqual(res.get("last_tourism_place"), "Patnitop", msg=q)
            self.assertIn("patnitop", (res.get("reply") or "").lower(), msg=q)

    def test_multi_destination_katra_like_patnitop_and_shiv_khori(self):
        q = "Tell me about scenic tourist spots near Katra like Patnitop and Shiv Khori"
        res = coordinator.answer_tourism_query(q)
        reply_low = (res.get("reply") or "").lower()
        self.assertIn("patnitop", reply_low)
        self.assertIn("shiv khori", reply_low)

    def test_multilingual_katra_like_patnitop_parity(self):
        queries = [
            "कटरा के आसपास पटनीटॉप जैसी घूमने की जगहों के बारे में बताएं",
            "کٹرا کے آس پاس پٹنی ٹاپ جیسی گھومنے کی جگہوں کے بارے میں بتائیں",
            "ਕਟਰਾ ਦੇ ਨੇੜੇ ਪਟਨੀਟੌਪ ਵਰਗੀਆਂ ਘੁੰਮਣ ਵਾਲੀਆਂ ਥਾਵਾਂ ਬਾਰੇ ਦੱਸੋ",
            "katra ke aaspaas patnitop jaisi ghoomne ki jagah batao",
        ]
        for q in queries:
            topic = knowledge_agent.classify_tourism_topic(q)
            self.assertEqual(topic, "place", msg=f"Expected place topic for {q}")
            knowledge = knowledge_agent.get_jk_tourism_knowledge(q)
            self.assertEqual((knowledge.get("primary_place") or {}).get("name"), "Patnitop", msg=q)

    def test_multilingual_generic_katra_nearby_preserved(self):
        for q in (
            "कटरा के आसपास घूमने की जगहें बताएं",
            "کٹرا کے آس پاس گھومنے کی جگہیں بتائیں",
            "ਕਟਰਾ ਦੇ ਨੇੜੇ ਘੁੰਮਣ ਵਾਲੀਆਂ ਥਾਵਾਂ ਦੱਸੋ",
        ):
            topic = knowledge_agent.classify_tourism_topic(q)
            self.assertEqual(topic, "nearby_places", msg=f"Expected nearby_places for {q}")

    def test_pdf_generator_uses_simulated_booking_reference_wording(self):
        pdf_bytes = generate_pdf_pass_bytes({
            "booking_id": "VD-TEST-8881",
            "user_name": "Devotee Pilgrim",
            "pax_count": 2,
            "slot_date": "2026-12-10",
            "category": "Normal Darshan",
            "slot_time": "06:00 AM",
            "transport_info": "Vande Bharat Express",
            "hotel_name": "Hotel Katra Continental",
            "total_price": 4500.0,
        })
        self.assertTrue(pdf_bytes.startswith(b"%PDF-"))
        self.assertIn(b"SIMULATED BOOKING REFERENCE: VD-TEST-8881", pdf_bytes)
        self.assertNotIn(b"OFFICIAL BOOKING REFERENCE:", pdf_bytes)

        src = Path(__file__).resolve().parents[1] / "utils" / "pdf_generator.py"
        text = src.read_text(encoding="utf-8")
        self.assertIn("SIMULATED BOOKING REFERENCE:", text)
        self.assertNotIn("OFFICIAL BOOKING REFERENCE:", text)


if __name__ == "__main__":
    unittest.main()


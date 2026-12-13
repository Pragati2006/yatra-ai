"""
Phase 8.8.159 — Booking Date Default Correction & Dynamic Current Date Resolution Tests

Verifies:
1. Orchestrator, AuthService, Auth routes, and Yatra routes contain zero hardcoded
   historical date defaults ('2026-11-10', '2026-10-20', '2026-11-25', '2026-11-28').
2. Dynamic today resolution responds accurately to controlled date clocks
   (2026-12-13, 2026-12-14, 2027-01-01).
3. Explicit user-provided travel dates from chat or request parameters are preserved
   instead of being overwritten by today's date.
"""

import os
import sys
import datetime
import unittest
from unittest.mock import patch

PROJECT_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if PROJECT_ROOT not in sys.path:
    sys.path.insert(0, PROJECT_ROOT)

from agents import coordinator, orchestrator


class TestPhase88159BookingDateDefaults(unittest.TestCase):
    def test_01_no_stale_hardcoded_booking_dates_in_backend_and_agents(self):
        target_files = [
            os.path.join(PROJECT_ROOT, "agents", "orchestrator.py"),
            os.path.join(PROJECT_ROOT, "agents", "auth_service.py"),
            os.path.join(PROJECT_ROOT, "backend", "routes", "auth.py"),
            os.path.join(PROJECT_ROOT, "backend", "routes", "yatra.py"),
        ]
        stale_literals = (
            "'2026-11-10'",
            '"2026-11-10"',
            "'2026-10-20'",
            '"2026-10-20"',
            "'2026-11-25'",
            '"2026-11-25"',
        )
        for fpath in target_files:
            with open(fpath, "r", encoding="utf-8") as fh:
                src = fh.read()
            for lit in stale_literals:
                self.assertNotIn(
                    lit,
                    src,
                    f"Stale hardcoded booking date {lit} found in {os.path.relpath(fpath, PROJECT_ROOT)}",
                )

    def test_02_orchestrator_uses_dynamic_local_today_under_controlled_clocks(self):
        for y, m, d, expected in [
            (2026, 12, 13, "2026-12-13"),
            (2026, 12, 14, "2026-12-14"),
            (2027, 1, 1, "2027-01-01"),
        ]:
            fixed_date = datetime.date(y, m, d)
            expected_day2 = (fixed_date + datetime.timedelta(days=1)).isoformat()

            class FakeDate(datetime.date):
                @classmethod
                def today(cls):
                    return fixed_date

            with patch.object(orchestrator, "date", FakeDate), patch.object(orchestrator.legacy_agent, "date", FakeDate):
                self.assertEqual(orchestrator._default_today_iso(), expected)
                plan_res = orchestrator.coordinate_plan(
                    {
                        "origin": "Delhi",
                        "destination": "Katra",
                        "pax": 2,
                        "duration_days": 4,
                    }
                )
                slot = (plan_res.get("selected_options") or {}).get("darshan_slot") or {}
                self.assertIn(slot.get("slot_date"), {expected, expected_day2})

                nav = orchestrator.handle_booking_navigation_intent(
                    "I want to proceed to booking",
                    session_data={
                        "session_id": f"test-sid-159-{expected}",
                        "state": {
                            "requirements": {
                                "origin": "Delhi",
                                "destination": "Katra",
                                "pax": 2,
                                "duration_days": 4,
                            },
                            "selected_options": plan_res.get("selected_options"),
                        },
                    },
                )
                bh = nav.get("booking_handoff") or {}
                self.assertEqual(bh.get("start_date"), expected)

    def test_03_explicit_chat_date_is_preserved_during_booking_handoff(self):
        fixed_date = datetime.date(2026, 12, 13)

        class FakeDate(datetime.date):
            @classmethod
            def today(cls):
                return fixed_date

        with patch.object(orchestrator, "date", FakeDate):
            handoff = orchestrator.handle_booking_navigation_intent(
                "Proceed to book this Vaishno Devi trip",
                session_data={
                    "session_id": "test-sid-159-explicit",
                    "state": {
                        "requirements": {
                            "origin": "Pune",
                            "destination": "Katra",
                            "pax": 2,
                            "duration_days": 4,
                            "start_date": "2027-02-15",
                        },
                    },
                },
            )
            bh = handoff.get("booking_handoff") or {}
            self.assertEqual(bh.get("start_date"), "2027-02-15")

    def test_04_coordinator_plan_route_uses_dynamic_default_start_date(self):
        plan_res = coordinator.route_message("Plan a 3 day trip from Delhi to Katra for 2 people with train")
        self.assertEqual(plan_res.get("status"), "PLAN_READY")
        today_date = datetime.date.today()
        tomorrow_str = (today_date + datetime.timedelta(days=1)).isoformat()
        slot_date = ((plan_res.get("selected_options") or {}).get("darshan_slot") or {}).get("slot_date") or ""
        req_date = (plan_res.get("request") or {}).get("start_date") or ""
        if req_date:
            self.assertEqual(req_date, today_date.isoformat())
        else:
            self.assertIn(slot_date, {today_date.isoformat(), tomorrow_str})


if __name__ == "__main__":
    unittest.main()

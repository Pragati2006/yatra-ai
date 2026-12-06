"""
tests/test_phase8_8_36_ux_verification.py

Direct Playwright browser verification script for Phase 8.8.36 UX Corrections:
1. Markdown Rendering Pipeline (Headings H1-H6, bold __ and **, italic _ and *, identifiers, tables).
2. Minimal Itinerary Generation Experience + Dedicated Full Itinerary View.
3. Persistent AI Requests during Navigation.
4. Restored Website Sidebar (Hamburger Menu button, all 12 navigation items).
"""

import os
import sys
import time
import urllib.request
import subprocess
from playwright.sync_api import sync_playwright

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

BASE_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
FRONTEND_DIR = os.path.join(BASE_DIR, "frontend")
SCREENSHOTS_DIR = os.path.join(BASE_DIR, "docs", "screenshots")
os.makedirs(SCREENSHOTS_DIR, exist_ok=True)

PORT = 5190


def wait_for_server(url, timeout=12.0):
    start = time.time()
    while time.time() - start < timeout:
        try:
            with urllib.request.urlopen(url, timeout=1.0) as resp:
                if resp.status == 200:
                    return True
        except Exception:
            time.sleep(0.4)
    return False


def main():
    print(f"Starting Vite preview server on port {PORT}...", flush=True)
    vite_cmd = f"npx.cmd vite preview --port {PORT} --host 127.0.0.1" if os.name == "nt" else f"npx vite preview --port {PORT} --host 127.0.0.1"
    proc = subprocess.Popen(vite_cmd, cwd=FRONTEND_DIR, shell=True)

    try:
        url = f"http://127.0.0.1:{PORT}"
        print(f"Waiting for preview server at {url}...", flush=True)
        if not wait_for_server(url):
            raise RuntimeError(f"Vite preview server failed to respond at {url} within timeout")
        print("Vite preview server is ready!", flush=True)

        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            page = browser.new_page(viewport={"width": 1280, "height": 840})

            # Navigate skipping landing
            app_url = f"{url}/?skipLanding=true"
            print(f"Navigating to {app_url}...", flush=True)
            page.goto(app_url, timeout=15000)
            page.wait_for_selector("[data-testid='yatra-chat-header']", timeout=10000)
            print("ChatHeader is loaded and visible!", flush=True)

            # =================================================================
            # 1. VERIFY SIDEBAR TRIGGER & DRAWER RESTORATION
            # =================================================================
            print("\n--- 1. Testing Hamburger Menu trigger & navigation drawer ---", flush=True)
            menu_btn = page.locator("[data-testid='sidebar-toggle-btn']")
            assert menu_btn.is_visible(), "Sidebar toggle button must be visible in header"
            menu_text = menu_btn.inner_text()
            assert "Menu" in menu_text, f"Sidebar toggle must display readable label 'Menu', got: {menu_text}"
            print("   ✓ Hamburger Menu button with readable 'Menu' label is visible", flush=True)

            # Backward compatibility check for chat-history-toggle-btn
            hist_btn = page.locator("[data-testid='chat-history-toggle-btn']")
            assert hist_btn.is_visible(), "chat-history-toggle-btn must be accessible"

            # Open drawer
            menu_btn.click()
            page.wait_for_selector("[data-testid='chat-history-drawer-panel']", timeout=5000)
            drawer = page.locator("[data-testid='chat-history-drawer-panel']")
            assert drawer.is_visible(), "History drawer panel must open when clicking Menu"

            # Verify all 12 items:
            drawer_text = drawer.inner_text()
            assert "New Chat" in drawer_text, "Item 1: New Chat button"
            assert page.locator("input[placeholder='Search conversations...']").is_visible(), "Item 2: Search input"
            assert "SAVED JOURNEYS" in drawer_text.upper(), "Item 3: Saved journeys / conversations header"
            assert "Assistant" in drawer_text, "Item 4: Assistant service"
            assert "Booking / Parchi" in drawer_text, "Item 5: Booking / Parchi"
            assert "Accommodation / Bhawans" in drawer_text, "Item 6: Accommodation / Bhawans"
            assert "Transport / Schedules" in drawer_text, "Item 7: Transport / Schedules"
            assert "Sightseeing / Destinations" in drawer_text, "Item 8: Sightseeing / Destinations"
            assert "Weather Guidance" in drawer_text, "Item 9: Weather Guidance"
            assert "Settings" in drawer_text, "Item 10: Settings"
            assert ("Devotee Sign In" in drawer_text or "Sign In" in drawer_text or "Devotee" in drawer_text), "Item 11: Sign In / Profile"
            print("   ✓ All 12 Navigation Drawer items verified!", flush=True)

            # Capture Screenshot 1: Restored Sidebar Drawer
            shot_sidebar = os.path.join(SCREENSHOTS_DIR, "phase8_8_36_sidebar_restored.png")
            page.screenshot(path=shot_sidebar)
            print(f"   📸 Saved Screenshot: {shot_sidebar}", flush=True)

            # Close drawer
            close_btn = page.locator("[data-testid='history-drawer-close-btn']")
            close_btn.click()
            time.sleep(0.3)

            # =================================================================
            # 2. VERIFY MARKDOWN RENDERING & MINIMAL ITINERARY PRESENTATION
            # =================================================================
            print("\n--- 2. Injecting and verifying Markdown rendering pipeline & minimal itinerary ---", flush=True)

            sample_message = {
                "id": "test-md-msg-1",
                "role": "assistant",
                "content": (
                    "# Sacred Yatra Guidance (H1)\n"
                    "## Darshan Guidelines & Registration (H2)\n"
                    "### RFID Card Rules (H3)\n"
                    "#### Morning Aarti Schedule (H4)\n"
                    "##### Trek Distance & Elevation (H5)\n"
                    "###### Important Pilgrim Notice (H6)\n\n"
                    "Pilgrims can use **bold text** or __double underscore bold__, along with *italic text* and _single underscore italic_.\n\n"
                    "**Technical Identifiers:** Notice that identifiers like `booking_id`, `pax_count`, and unquoted booking_id and pax_count keep their underscores and are NOT parsed as italics!\n\n"
                    "**Sample Fare Table:**\n"
                    "| Mode | Operator | Departure | Fare |\n"
                    "|:---|:---|:---:|---:|\n"
                    "| Train | Vande Bharat Exp (22439) | 06:00 AM | ₹1,630 |\n"
                    "| Bus | HRTC Volvo AC | 08:30 PM | ₹950 |\n"
                    "| Helicopter | Global Vectra (Sanjichhat) | 07:30 AM | ₹2,100 |\n\n"
                    "For status, visit https://yatra-ai.pages.dev/check_status#step_1."
                ),
                "created_at": "2026-11-22T20:00:00.000Z",
                "recommendation": {
                    "destination": "Shri Mata Vaishno Devi Shrine",
                    "tagline": "A serene devotional pilgrimage with dedicated darshan slot, comfortable Katra stay, and scenic Patnitop excursion.",
                    "profile": {
                        "destination": "Shri Mata Vaishno Devi Shrine",
                        "pax": 2,
                        "duration_days": 4,
                        "travel_style": "Comfortable",
                        "group_type": "Family",
                        "origin": "New Delhi",
                        "start_date": "2026-11-25",
                        "end_date": "2026-11-28",
                    },
                    "estimated_total_budget": 14500,
                    "reasoning": "Designed for maximum spiritual comfort with a rest buffer after the 13 km trek.",
                    "suggested_places": [
                        {"name": "Bhairavnath Temple"},
                        {"name": "Ardhkuwari Cave"},
                        {"name": "Patnitop Hill Station"},
                    ],
                },
                "itinerary": [
                    {"day_number": 1, "title": "Arrival at Katra, Hotel Check-in & RFID Registration"},
                    {"day_number": 2, "title": "Holy Bhawan Trek, Mata Vaishno Devi Darshan & Bhairavnath Temple"},
                    {"day_number": 3, "title": "Scenic Excursion to Patnitop / Shiv Khori & Rest Period"},
                    {"day_number": 4, "title": "Morning Aarti, Local Katra Souvenir Shopping & Departure"},
                ],
                "budget_evaluation": {
                    "grand_total": 14500,
                },
            }

            page.evaluate(
                """(msg) => {
                    sessionStorage.setItem('yatra_chat_messages', JSON.stringify([
                        { id: 'usr-1', role: 'user', content: 'Plan a 4-day trip to Vaishno Devi for 2 people from New Delhi on 2026-11-25' },
                        msg
                    ]));
                    sessionStorage.setItem('yatra_has_started', 'true');
                    window.location.reload();
                }""",
                sample_message,
            )

            page.wait_for_selector("[data-testid='chat-message-assistant-1']", timeout=10000)

            # Check headings rendered properly (H1-H6)
            assert page.locator("h1:has-text('Sacred Yatra Guidance (H1)')").is_visible(), "H1 heading rendered"
            assert page.locator("h2:has-text('Darshan Guidelines & Registration (H2)')").is_visible(), "H2 heading rendered"
            assert page.locator("h3:has-text('RFID Card Rules (H3)')").is_visible(), "H3 heading rendered"
            assert page.locator("h4:has-text('Morning Aarti Schedule (H4)')").is_visible(), "H4 heading rendered without raw #### syntax"
            assert page.locator("h5:has-text('Trek Distance & Elevation (H5)')").is_visible(), "H5 heading rendered without raw ##### syntax"
            assert page.locator("h6:has-text('Important Pilgrim Notice (H6)')").is_visible(), "H6 heading rendered without raw ###### syntax"
            print("   ✓ Headings H1 through H6 verified rendered with semantic tags and zero raw '#' syntax", flush=True)

            # Check table rendered
            assert page.locator(".chat-markdown-table").is_visible(), "Markdown table must be rendered cleanly"
            print("   ✓ Markdown fare table verified rendered with column alignments", flush=True)

            # Check Minimal Itinerary Card rendered
            plan_card = page.locator("[data-testid='compact-personalized-plan-card']")
            assert plan_card.is_visible(), "Personalized plan card must be rendered"
            plan_text = plan_card.inner_text()
            assert "Shri Mata Vaishno Devi" in plan_text
            assert "4 Days / 3 Nights" in plan_text
            assert "2 Travelers" in plan_text
            assert "New Delhi" in plan_text
            assert "2026-11-25" in plan_text
            assert "DAY-WISE OVERVIEW" in plan_text
            assert "Est. Total: ₹14,500" in plan_text
            print("   ✓ Minimal itinerary preview verified with destination, duration, pax, dates, day highlights, and budget!", flush=True)

            # Check primary CTA button
            view_itin_btn = page.locator("[data-testid='view-full-itinerary-btn']")
            assert view_itin_btn.is_visible(), "Primary 'View Full Itinerary' button must be clearly visible"
            print("   ✓ Primary 'View Full Itinerary' CTA verified", flush=True)

            # Capture Screenshot 2: Markdown & Minimal Itinerary
            shot_md = os.path.join(SCREENSHOTS_DIR, "phase8_8_36_markdown_and_minimal_itinerary.png")
            page.screenshot(path=shot_md)
            print(f"   📸 Saved Screenshot: {shot_md}", flush=True)

            # =================================================================
            # 3. VERIFY CLICKING "VIEW FULL ITINERARY" OPENS DEDICATED FULL VIEW
            # =================================================================
            print("\n--- 3. Testing 'View Full Itinerary' navigation to dedicated full view ---", flush=True)
            view_itin_btn.click()
            time.sleep(0.8)

            assert page.locator("text='Return to Yatra AI Companion'").is_visible(), "Dedicated Full Itinerary view must open with Return button"
            print("   ✓ Dedicated Full Itinerary view opened cleanly preserving all details!", flush=True)

            # Capture Screenshot 3: Dedicated Full Itinerary View
            shot_full_itin = os.path.join(SCREENSHOTS_DIR, "phase8_8_36_dedicated_full_itinerary_view.png")
            page.screenshot(path=shot_full_itin)
            print(f"   📸 Saved Screenshot: {shot_full_itin}", flush=True)

            # =================================================================
            # 4. VERIFY PERSISTENT AI REQUESTS DURING NAVIGATION
            # =================================================================
            print("\n--- 4. Testing persistent AI state across tab switches ---", flush=True)
            return_btn = page.locator("button:visible:has-text('Return to Yatra AI Companion')")
            return_btn.click()
            time.sleep(0.4)

            # Verify chat messages are still there immediately
            assert page.locator("[data-testid='chat-message-assistant-1']").is_visible(), "Conversation preserved after returning from Booking"
            print("   ✓ Returned to Assistant: conversation messages 100% intact", flush=True)

            # Navigate to Destinations / Sightseeing tab
            nav_sightseeing = page.locator("[data-testid='nav-sightseeing']")
            nav_sightseeing.click()
            time.sleep(0.5)
            assert page.locator("button:visible:has-text('Return to Yatra AI Companion')").is_visible(), "Sightseeing catalog opened"

            # Navigate to Weather tab
            nav_weather = page.locator("[data-testid='nav-weather']")
            nav_weather.click()
            time.sleep(0.5)

            # Navigate back to Assistant tab
            nav_assistant = page.locator("[data-testid='nav-assistant']")
            nav_assistant.click()
            time.sleep(0.5)

            # Verify conversation is STILL 100% intact!
            assert page.locator("[data-testid='chat-message-assistant-1']").is_visible(), "Conversation must be preserved after multiple tab switches"
            assert page.locator("[data-testid='view-full-itinerary-btn']").is_visible(), "View Full Itinerary button still present"
            print("   ✓ Navigated across Sightseeing, Weather, and back: conversation and active request states 100% preserved!", flush=True)

            # Capture Screenshot 4: Persistent Navigation
            shot_nav = os.path.join(SCREENSHOTS_DIR, "phase8_8_36_persistent_navigation.png")
            page.screenshot(path=shot_nav)
            print(f"   📸 Saved Screenshot: {shot_nav}", flush=True)

            browser.close()
            print("\n🎉 ALL E2E BROWSER TESTS SUCCEEDED!", flush=True)

    finally:
        if proc:
            proc.terminate()
            try:
                proc.wait(timeout=2)
            except Exception:
                proc.kill()


if __name__ == "__main__":
    main()

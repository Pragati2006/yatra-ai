"""
scripts/verify_phase16_1_1_browser_acceptance.py
Phase 16.1.1: Functional & Visual Acceptance Audit for React Web.

Boots Frontend Production Preview on port 4173, runs Playwright Chromium,
verifies all 6 visual evidence requirements, saves screenshots to docs/screenshots/,
and tests all functional interactions.
"""

import sys
import time
import subprocess
import urllib.request
from pathlib import Path

# Paths
REPO_ROOT = Path(__file__).resolve().parent.parent
FRONTEND_DIR = REPO_ROOT / "frontend"
SCREENSHOTS_DIR = REPO_ROOT / "docs" / "screenshots"
SCREENSHOTS_DIR.mkdir(parents=True, exist_ok=True)

def log(msg):
    print(f"[AUDIT] {msg}", flush=True)

def check_url(url, timeout=2):
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "Yatra-Audit/1.0"})
        with urllib.request.urlopen(req, timeout=timeout) as res:
            return res.status
    except Exception:
        return None

def run_audit():
    log("Starting Vite preview server on http://127.0.0.1:4173/...")
    
    # Start Vite preview with stdout/stderr directed to DEVNULL to prevent pipe buffer hangs
    cmd = ["npm.cmd" if sys.platform == "win32" else "npm", "run", "preview", "--", "--port", "4173", "--host", "127.0.0.1"]
    preview_proc = subprocess.Popen(
        cmd,
        cwd=str(FRONTEND_DIR),
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL
    )
    
    try:
        # Wait for preview server to be responsive
        server_ready = False
        for attempt in range(25):
            time.sleep(0.4)
            status = check_url("http://127.0.0.1:4173/")
            if status == 200:
                server_ready = True
                log("Preview server is live and responding with HTTP 200!")
                break
        
        if not server_ready:
            log("Preview server failed to start within 10s.")
            return 1
            
        from playwright.sync_api import sync_playwright
        with sync_playwright() as p:
            log("Launching Playwright Chromium...")
            browser = p.chromium.launch(headless=True)
            context = browser.new_context(viewport={"width": 1280, "height": 820})
            page = context.new_page()
            
            # 1. LANDING SCREEN VERIFICATION
            log("Step 1: Navigating to Web root http://127.0.0.1:4173/...")
            page.goto("http://127.0.0.1:4173/", wait_until="networkidle")
            time.sleep(1)
            
            # Assertions for Landing Screen
            landing = page.locator("[data-testid='landing-screen']")
            assert landing.is_visible(), "Landing screen must be visible on root"
            
            # Verify required elements
            assert page.locator("text='Yatra AI'").first.is_visible(), "Yatra AI title must be visible"
            assert page.locator("text='Unified Pilgrimage & Tourism Assistant'").first.is_visible(), "Subtitle must be visible"
            assert page.locator("text='MAA VAISHNO DEVI YATRA EDITION'").first.is_visible(), "Edition badge must be visible"
            assert page.locator("text='Your intelligent companion for a smoother pilgrimage journey.'").first.is_visible(), "Intro text must be visible"
            
            begin_btn = page.locator("[data-testid='landing-begin-journey-btn']")
            signin_btn = page.locator("[data-testid='landing-signin-btn']")
            assert begin_btn.is_visible(), "Begin Your Journey button must be visible"
            assert signin_btn.is_visible(), "Sign In / Devotee Login button must be visible"
            
            # Confirm 4-box feature description is completely absent
            assert not page.locator("text='AI Darshan Guide'").is_visible(), "AI Darshan Guide box must be absent"
            assert not page.locator("text='Elevation-Aware Weather'").is_visible(), "Elevation-Aware Weather box must be absent"
            assert not page.locator("text='Multimodal Transport'").is_visible(), "Multimodal Transport box must be absent"
            assert not page.locator("text='Sandboxed Mock Booking'").is_visible(), "Sandboxed Mock Booking box must be absent"
            
            # Capture Screenshot 1: Web Landing Screen
            shot1 = SCREENSHOTS_DIR / "phase16_1_1_01_web_landing_screen.png"
            page.screenshot(path=str(shot1))
            log(f"Saved Screenshot 1: {shot1.name}")
            
            # 2. MAIN CHAT SCREEN (Click Begin Your Journey)
            log("Step 2: Clicking 'Begin Your Journey'...")
            begin_btn.click()
            time.sleep(1)
            
            # Verify main chat workspace mounted
            chat_workspace = page.locator("[data-testid='aichat-full-workspace']")
            assert chat_workspace.is_visible(), "AIChat workspace must mount after Begin Your Journey"
            
            welcome_screen = page.locator("[data-testid='chat-welcome-screen']")
            assert welcome_screen.is_visible(), "Welcome screen with suggested prompts must be visible"
            
            # Capture Screenshot 2: Main Chat Screen
            shot2 = SCREENSHOTS_DIR / "phase16_1_1_02_web_main_chat.png"
            page.screenshot(path=str(shot2))
            log(f"Saved Screenshot 2: {shot2.name}")
            
            # 3. CHAT COMPOSER WITH TYPED TEXT
            log("Step 3: Typing into message composer...")
            chat_input = page.locator("[data-testid='chat-message-input']")
            assert chat_input.is_visible(), "Chat message input must be visible"
            
            test_message = "Jai Mata Di! How do I register for the RFID yatra parchi at Katra?"
            chat_input.fill(test_message)
            time.sleep(0.5)
            
            # Verify typed value
            val = chat_input.input_value()
            assert val == test_message, f"Typed value mismatch: {val}"
            
            # Capture Screenshot 3: Chat Composer with Typed Text
            shot3 = SCREENSHOTS_DIR / "phase16_1_1_03_web_chat_composer_typed_text.png"
            page.screenshot(path=str(shot3))
            log(f"Saved Screenshot 3: {shot3.name}")
            
            # 4. VOICE INPUT STATE
            log("Step 4: Testing voice input button and listening states...")
            mic_btn = page.locator("[data-testid='composer-mic-btn']")
            assert mic_btn.is_visible(), "Voice input mic button must be visible"
            
            # Check mic button attributes
            mic_label = mic_btn.get_attribute("aria-label")
            assert "voice" in mic_label.lower(), f"Accessible label must mention voice: {mic_label}"
            
            # Click mic button
            mic_btn.click()
            time.sleep(0.5)
            
            # Capture Screenshot 4: Voice Input State
            shot4 = SCREENSHOTS_DIR / "phase16_1_1_04_web_voice_listening_state.png"
            page.screenshot(path=str(shot4))
            log(f"Saved Screenshot 4: {shot4.name}")
            
            # Clear input
            chat_input.fill("")
            
            # 5. SETTINGS SCREEN
            log("Step 5: Navigating to Settings View...")
            settings_nav = page.locator("[data-testid='nav-settings']")
            assert settings_nav.is_visible(), "Settings tab must be visible in header"
            settings_nav.click()
            time.sleep(1)
            
            settings_view = page.locator("[data-testid='settings-view']")
            assert settings_view.is_visible(), "SettingsView must be visible"
            
            # Verify Sections A through G
            assert page.locator("text='Account & Authentication'").is_visible(), "Section A/B must be present"
            assert page.locator("text='Language & Display Preferences'").is_visible(), "Section C/D must be present"
            assert page.locator("text='Voice Input & Speech Recognition'").is_visible(), "Section E must be present"
            assert page.locator("text='Privacy, Security & Storage'").is_visible(), "Section F must be present"
            assert page.locator("text='About Yatra AI'").is_visible(), "Section G must be present"
            
            # Verify Language Selectors
            app_lang_select = page.locator("#app-lang-select")
            assert app_lang_select.is_visible(), "App language selector must be visible"
            app_lang_select.select_option("hi-IN")
            
            voice_lang_select = page.locator("#voice-lang-select")
            assert voice_lang_select.is_visible(), "Voice language selector must be visible"
            voice_lang_select.select_option("hi-IN")
            
            # Capture Screenshot 5: Settings Screen
            shot5 = SCREENSHOTS_DIR / "phase16_1_1_05_web_settings_screen.png"
            page.screenshot(path=str(shot5))
            log(f"Saved Screenshot 5: {shot5.name}")
            
            # 6. SIGNED-IN / AUTH STATE MODAL
            log("Step 6: Testing Sign In / Devotee Login Modal...")
            signin_btn_settings = page.locator("[data-testid='settings-signin-btn']")
            assert signin_btn_settings.is_visible(), "Sign in button in Settings must be visible in guest mode"
            signin_btn_settings.click()
            time.sleep(0.5)
            
            auth_modal = page.locator("text='Devotee Sign In / Register'")
            assert auth_modal.is_visible(), "Auth modal must open when clicking Sign In"
            
            # Capture Screenshot 6: Auth State Modal
            shot6 = SCREENSHOTS_DIR / "phase16_1_1_06_web_auth_state.png"
            page.screenshot(path=str(shot6))
            log(f"Saved Screenshot 6: {shot6.name}")
            
            # Close auth modal
            page.keyboard.press("Escape")
            time.sleep(0.5)
            
            # 7. CROSS-FEATURE ACCESSIBILITY AUDIT
            log("Step 7: Verifying all core features remain accessible...")
            
            # Return to Assistant
            page.locator("[data-testid='nav-assistant']").click()
            time.sleep(0.5)
            assert page.locator("[data-testid='aichat-full-workspace']").is_visible(), "Assistant must remain accessible"
            
            # Open Booking Wizard
            page.locator("[data-testid='nav-booking']").click()
            time.sleep(0.5)
            assert page.locator("text='Step 1: Choose Your Vaishno Devi Yatra Dates'").is_visible(), "Booking wizard must remain accessible"
            
            # Open Destinations
            page.locator("[data-testid='nav-sightseeing']").click()
            time.sleep(0.5)
            assert page.locator("text='Explore Jammu & Kashmir Destinations'").is_visible(), "Destinations must remain accessible"
            
            # Return to Assistant and test logo return to landing
            page.locator("[data-testid='nav-assistant']").click()
            time.sleep(0.5)
            page.locator("[data-testid='nav-brand-logo']").click()
            time.sleep(0.5)
            assert page.locator("[data-testid='landing-screen']").is_visible(), "Clicking brand logo returns cleanly to landing screen"
            
            browser.close()
            log("ALL WEB VERIFICATION AND SCREENSHOT STEPS PASSED SUCCESSFULLY!")
            return 0
            
    finally:
        preview_proc.terminate()
        try:
            preview_proc.wait(timeout=3)
        except Exception:
            preview_proc.kill()

if __name__ == "__main__":
    code = run_audit()
    sys.exit(code if code is not None else 0)

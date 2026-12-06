"""
scripts/verify_phase8_3_images_and_ui.py
Playwright Browser UI and Backend API Integration Verification Suite for Phase 8.3:
Destination Image Enrichment & Conversational Image Display.
"""

import json
import os
import shutil
import subprocess
import sys
import time
import urllib.request
from pathlib import Path
from dotenv import load_dotenv

REPO_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO_ROOT))

FRONTEND_DIR = REPO_ROOT / "frontend"
SCREENSHOTS_DIR = REPO_ROOT / "docs" / "screenshots"
SCREENSHOTS_DIR.mkdir(parents=True, exist_ok=True)
SCRATCH_DIR = REPO_ROOT / "scratch"
SCRATCH_DIR.mkdir(parents=True, exist_ok=True)

ARTIFACT_DIR = Path("C:/Users/praga/.gemini/antigravity/brain/6527268e-ecec-4f55-bfcd-c56bb15ac7fa")

load_dotenv(str(REPO_ROOT / ".env"))

def log(msg: str):
    print(f"[PHASE-8.3-VERIFIER] {msg}", flush=True)

def check_http_status(url: str, timeout: float = 2.0):
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "Phase8-3-Verifier/1.0"})
        with urllib.request.urlopen(req, timeout=timeout) as res:
            return res.status
    except Exception:
        return None

def copy_to_artifact(src_path: Path):
    if ARTIFACT_DIR.exists() and src_path.exists():
        try:
            dest = ARTIFACT_DIR / src_path.name
            shutil.copy2(src_path, dest)
            log(f"Synced screenshot to artifact dir: {dest.name}")
        except Exception as e:
            log(f"Warning syncing screenshot to artifact dir: {e}")

def main():
    log("=== Starting Phase 8.3 Image & Web UI Verification Suite ===")
    
    backend_url = "http://127.0.0.1:8000"
    frontend_url = "http://127.0.0.1:5173"

    backend_proc = None
    frontend_proc = None

    # Step 1: Ensure Backend is running
    log("Step 1: Checking backend server status...")
    if check_http_status(f"{backend_url}/api/health") != 200:
        log("Backend not detected on :8000. Launching FastAPI server...")
        backend_env = os.environ.copy()
        backend_env["PYTHONPATH"] = str(REPO_ROOT)
        backend_env["PYTHONUNBUFFERED"] = "1"
        backend_proc = subprocess.Popen(
            [sys.executable, "-m", "uvicorn", "backend.main:app", "--host", "127.0.0.1", "--port", "8000"],
            cwd=str(REPO_ROOT),
            env=backend_env,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        for _ in range(35):
            time.sleep(0.8)
            if check_http_status(f"{backend_url}/api/health") == 200:
                log("FastAPI backend started successfully.")
                break
        else:
            raise RuntimeError("Backend failed to start on port 8000")
    else:
        log("Backend server is already running on :8000.")

    # Step 2: Ensure Frontend is running
    log("Step 2: Checking frontend Vite server status...")
    if check_http_status(frontend_url) != 200:
        log("Frontend not detected on :5173. Launching Vite dev server...")
        frontend_env = os.environ.copy()
        frontend_env["VITE_API_URL"] = "http://127.0.0.1:8000"
        frontend_proc = subprocess.Popen(
            ["cmd.exe", "/c", "npx", "vite", "--host", "127.0.0.1", "--port", "5173"],
            cwd=str(FRONTEND_DIR),
            env=frontend_env,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        for _ in range(35):
            time.sleep(0.8)
            if check_http_status(frontend_url) == 200:
                log("Vite dev server started successfully.")
                break
        else:
            raise RuntimeError("Frontend failed to start on port 5173")
    else:
        log("Frontend server is already running on :5173.")

    # Step 3: Verify Backend Sightseeing API returns images
    log("Step 3: Querying POST /api/yatra/sightseeing for image metadata...")
    req = urllib.request.Request(
        f"{backend_url}/api/yatra/sightseeing",
        data=json.dumps({}).encode("utf-8"),
        headers={"Content-Type": "application/json", "User-Agent": "Phase8-3-Verifier/1.0"},
    )
    with urllib.request.urlopen(req, timeout=10.0) as resp:
        api_data = json.loads(resp.read().decode("utf-8"))

    places = api_data.get("places", [])
    log(f"Received {len(places)} destinations from API.")
    assert len(places) == 43, f"Expected 43 places, got {len(places)}"
    
    with_images = [p for p in places if p.get("image_url") or (p.get("image_gallery") and len(p["image_gallery"]) > 0)]
    log(f"API places with verified images: {len(with_images)} / 43")
    assert len(with_images) >= 36, f"Expected at least 36 places with images, got {len(with_images)}"

    pari = next((p for p in places if p["name"] == "Pari Mahal"), None)
    assert pari is not None, "Pari Mahal missing from API"
    assert pari.get("image_url", "").startswith("https://"), "Pari Mahal image_url invalid"
    assert len(pari.get("image_gallery", [])) >= 2, "Pari Mahal missing gallery photos"
    log(f"Pari Mahal verified in API with {len(pari['image_gallery'])} gallery photos.")

    # Step 4: Run Playwright Browser Automation
    log("Step 4: Launching Playwright browser...")
    from playwright.sync_api import sync_playwright

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        context = browser.new_context(viewport={"width": 1280, "height": 850})
        page = context.new_page()

        # 4.1: Visit Tourism Catalogue
        log("Navigating to Yatra AI Tourism Catalogue (skipLanding=true)...")
        page.goto(f"{frontend_url}/?skipLanding=true", wait_until="networkidle", timeout=25000)
        page.wait_for_timeout(1000)

        # Click on Sightseeing tab in header
        dest_tab = page.locator("[data-testid='nav-sightseeing']")
        if dest_tab.count() > 0:
            dest_tab.first.click()
            page.wait_for_timeout(1500)

        page.wait_for_selector("[data-testid='sightseeing-browser']", timeout=15000)
        log("SightseeingBrowser mounted successfully.")

        # Verify Pari Mahal card rendered with image
        pari_card = page.locator("[data-testid='place-card-pari-mahal']")
        pari_card.scroll_into_view_if_needed()
        page.wait_for_timeout(600)

        pari_img = pari_card.locator("img")
        assert pari_img.count() > 0, "Pari Mahal card does not have an <img> element"
        img_src = pari_img.get_attribute("src")
        log(f"Pari Mahal card image src: {img_src[:80]}...")
        assert img_src and ("wikimedia" in img_src or "http" in img_src), f"Unexpected img src: {img_src}"

        # Capture Screenshot 1: Tourism Catalogue with Photos
        ss1 = SCREENSHOTS_DIR / "ui_phase8_3_01_tourism_catalogue_with_photos.png"
        page.screenshot(path=str(ss1))
        copy_to_artifact(ss1)
        log(f"Captured Screenshot 1: {ss1.name}")

        # Click on Pari Mahal card image area to open Lightbox
        pari_img.click()
        page.wait_for_timeout(800)

        lightbox = page.locator("[data-testid='place-lightbox-pari-mahal']")
        assert lightbox.is_visible(), "Pari Mahal lightbox modal failed to open"
        log("Pari Mahal Lightbox modal opened successfully.")

        # Capture Screenshot 2: Lightbox Magnification View
        ss2 = SCREENSHOTS_DIR / "ui_phase8_3_02_lightbox_magnification.png"
        page.screenshot(path=str(ss2))
        copy_to_artifact(ss2)
        log(f"Captured Screenshot 2: {ss2.name}")

        # Close Lightbox
        page.locator("[data-testid='lightbox-close-btn']").click()
        page.wait_for_timeout(500)
        assert not lightbox.is_visible(), "Lightbox failed to close"

        # 4.2: Test Conversational Chat Image Gallery
        log("Navigating to Conversational Chat via [data-testid='nav-assistant']...")
        chat_tab = page.locator("[data-testid='nav-assistant']")
        if chat_tab.count() > 0:
            chat_tab.first.click()
            page.wait_for_timeout(1500)

        chat_composer = page.locator("[data-testid='chat-user-input']")
        send_btn = page.locator("[data-testid='chat-send-btn']")
        log("Chat screen mounted successfully.")

        # Helper to send message in chat and wait reactively for gallery card
        def send_chat_message(prompt_text: str, expected_galleries: int):
            chat_composer.fill(prompt_text)
            send_btn.click()
            for _ in range(50):
                page.wait_for_timeout(500)
                galleries = page.locator("[data-testid='destination-gallery-card']")
                if galleries.count() >= expected_galleries:
                    break
            page.wait_for_timeout(800)

        # Query 1: "Tell me about Pari Mahal."
        log("Sending Query 1: 'Tell me about Pari Mahal.'")
        send_chat_message("Tell me about Pari Mahal.", expected_galleries=1)

        gallery1 = page.locator("[data-testid='destination-gallery-card']").last
        assert gallery1.is_visible(), "Destination gallery card not displayed for Pari Mahal query"
        gallery1.scroll_into_view_if_needed()
        page.wait_for_timeout(600)
        log("DestinationGalleryCard rendered in chat for Pari Mahal.")

        ss3 = SCREENSHOTS_DIR / "ui_phase8_3_03_chat_pari_mahal_gallery.png"
        page.screenshot(path=str(ss3))
        copy_to_artifact(ss3)
        log(f"Captured Screenshot 3: {ss3.name}")

        # Query 2: "Show me pictures of Machail Mata."
        log("Sending Query 2: 'Show me pictures of Machail Mata.'")
        send_chat_message("Show me pictures of Machail Mata.", expected_galleries=2)

        gallery2 = page.locator("[data-testid='destination-gallery-card']").last
        assert gallery2.is_visible(), "Destination gallery card not displayed for Machail Mata query"
        gallery2.scroll_into_view_if_needed()
        page.wait_for_timeout(600)
        log("DestinationGalleryCard rendered in chat for Machail Mata.")

        ss4 = SCREENSHOTS_DIR / "ui_phase8_3_04_chat_machail_mata_photos.png"
        page.screenshot(path=str(ss4))
        copy_to_artifact(ss4)
        log(f"Captured Screenshot 4: {ss4.name}")

        # Query 3: "What can I visit in Kishtwar?"
        log("Sending Query 3: 'What can I visit in Kishtwar?'")
        send_chat_message("What can I visit in Kishtwar?", expected_galleries=3)

        gallery3 = page.locator("[data-testid='destination-gallery-card']").last
        assert gallery3.is_visible(), "Destination gallery card not displayed for Kishtwar query"
        gallery3.scroll_into_view_if_needed()
        page.wait_for_timeout(600)
        log("DestinationGalleryCard rendered in chat for Kishtwar regional query.")

        ss5 = SCREENSHOTS_DIR / "ui_phase8_3_05_chat_kishtwar_regional_photos.png"
        page.screenshot(path=str(ss5))
        copy_to_artifact(ss5)
        log(f"Captured Screenshot 5: {ss5.name}")

        # 4.3: Test Mobile Responsive View (375x667)
        log("Switching to Mobile Viewport (375x667)...")
        page.set_viewport_size({"width": 375, "height": 667})
        page.wait_for_timeout(800)

        # Scroll to last gallery in chat
        last_gallery = page.locator("[data-testid='destination-gallery-card']").last
        last_gallery.scroll_into_view_if_needed()
        page.wait_for_timeout(600)
        assert last_gallery.is_visible(), "Mobile gallery card not displayed"

        ss6 = SCREENSHOTS_DIR / "ui_phase8_3_06_mobile_chat_gallery.png"
        page.screenshot(path=str(ss6))
        copy_to_artifact(ss6)
        log(f"Captured Screenshot 6: {ss6.name}")

        browser.close()

    log("=== Phase 8.3 Browser UI Verification Completed Successfully! ===")


if __name__ == "__main__":
    main()

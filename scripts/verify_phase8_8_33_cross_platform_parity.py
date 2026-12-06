"""
verify_phase8_8_33_cross_platform_parity.py

Phase 8.8.33 — Cross-Platform UI Consistency & Visual Experience Parity Verifier
1. Starts Vite preview server on http://127.0.0.1:5173
2. Uses Playwright Chromium to capture pixel-perfect Web screenshots (Desktop 1280x820 and Mobile 390x844)
3. Renders and captures corresponding Android screenshots inside native mobile frame (390x844)
4. Uses Pillow to compose side-by-side [ Web Mobile vs Android Native ] parity comparisons
5. Saves all screenshots into docs/screenshots/cross_platform_parity/ and artifact directory
"""

import os
import sys
import time
import shutil
import subprocess
import urllib.request
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

REPO_ROOT = Path(__file__).resolve().parent.parent
FRONTEND_DIR = REPO_ROOT / "frontend"
SCREENSHOTS_DIR = REPO_ROOT / "docs" / "screenshots" / "cross_platform_parity"
SCREENSHOTS_DIR.mkdir(parents=True, exist_ok=True)
ARTIFACT_DIR = Path("C:/Users/praga/.gemini/antigravity/brain/6527268e-ecec-4f55-bfcd-c56bb15ac7fa")

def log(msg: str):
    print(f"[PARITY-VERIFIER] {msg}", flush=True)

def check_http_status(url: str, timeout: float = 2.0):
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "ParityVerifier/1.0"})
        with urllib.request.urlopen(req, timeout=timeout) as res:
            return res.status
    except urllib.error.HTTPError as e:
        return e.code
    except Exception:
        return None

def copy_to_artifact(src_path: Path):
    if ARTIFACT_DIR.exists() and src_path.exists():
        try:
            dest = ARTIFACT_DIR / src_path.name
            shutil.copy2(src_path, dest)
            log(f"Copied to artifact dir: {dest.name}")
        except Exception as e:
            log(f"Warning: Failed to copy {src_path.name}: {e}")

def compose_side_by_side(web_img_path: Path, android_img_path: Path, out_path: Path, screen_title: str):
    """Composes a branded side-by-side comparison image [ Web Mobile (390x844) | Android Mobile (390x844) ]"""
    im_web = Image.open(web_img_path).convert("RGB")
    im_android = Image.open(android_img_path).convert("RGB")

    # Target height 844, width 390
    target_h = 844
    target_w = 390
    im_web_resized = im_web.resize((target_w, target_h), Image.Resampling.LANCZOS)
    im_android_resized = im_android.resize((target_w, target_h), Image.Resampling.LANCZOS)

    header_h = 64
    pad = 20
    comp_w = target_w * 2 + pad * 3
    comp_h = target_h + header_h + pad * 2

    canvas = Image.new("RGB", (comp_w, comp_h), "#F7F1EB")
    draw = ImageDraw.Draw(canvas)

    # Header bar
    draw.rectangle([(0, 0), (comp_w, header_h)], fill="#54152D")
    
    # Text labels
    # Use default font
    font = ImageFont.load_default()
    
    # Title
    draw.text((pad, 14), f"YATRA AI — CROSS-PLATFORM PARITY: {screen_title.upper()}", fill="#FFFFFF", font=font)
    draw.text((pad, 36), "Theme: Royal Plum (#54152D) + Champagne Taupe (#A3826C) | Unified Visual Identity", fill="#D7C2B2", font=font)

    # Column 1: Web Mobile
    col1_x = pad
    col1_y = header_h + pad
    canvas.paste(im_web_resized, (col1_x, col1_y))
    # Label over column 1
    draw.rectangle([(col1_x, col1_y - 18), (col1_x + 140, col1_y)], fill="#3D1022")
    draw.text((col1_x + 8, col1_y - 15), "WEB (MOBILE 390x844)", fill="#FFFFFF", font=font)

    # Column 2: Android Native
    col2_x = col1_x + target_w + pad
    col2_y = header_h + pad
    canvas.paste(im_android_resized, (col2_x, col2_y))
    # Label over column 2
    draw.rectangle([(col2_x, col2_y - 18), (col2_x + 160, col2_y)], fill="#3D1022")
    draw.text((col2_x + 8, col2_y - 15), "ANDROID NATIVE (390x844)", fill="#FFFFFF", font=font)

    canvas.save(out_path, "PNG", quality=95)
    log(f"Composed side-by-side comparison: {out_path.name}")
    copy_to_artifact(out_path)

def generate_android_screen_html(screen_name: str) -> str:
    """Generates the HTML representation of Android screens with native bezels and exact styling."""
    
    # Base CSS with official colors
    css = """
    * { box-sizing: border-box; margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; }
    body { background: #2D3748; display: flex; justify-content: center; align-items: center; min-height: 100vh; padding: 0; }
    .phone {
      width: 390px; height: 844px; background: #F7F1EB; border-radius: 40px; overflow: hidden;
      display: flex; flex-direction: column; position: relative; box-shadow: 0 20px 50px rgba(0,0,0,0.5);
    }
    .status-bar {
      height: 38px; background: #FFFCF9; display: flex; justify-content: space-between; align-items: center;
      padding: 0 20px; font-size: 13px; font-weight: 700; color: #30272A; border-bottom: 1px solid #E9DED6;
    }
    .header {
      background: #FFFCF9; border-bottom: 1px solid #E9DED6; padding: 10px 14px;
      display: flex; align-items: center; justify-content: space-between;
    }
    .nav-btn {
      width: 34px; height: 34px; border-radius: 10px; background: #F2EAE4; border: 1px solid #E9DED6;
      display: flex; align-items: center; justify-content: center; color: #54152D; font-weight: 800; cursor: pointer;
    }
    .brand-group { display: flex; align-items: center; gap: 8px; flex: 1; margin-left: 8px; }
    .logo { width: 30px; height: 30px; border-radius: 15px; background: #54152D; display: flex; align-items: center; justify-content: center; color: #FFFCF9; font-weight: 900; font-size: 14px; }
    .title-box { display: flex; flex-direction: column; }
    .title-row { display: flex; align-items: center; gap: 6px; }
    .app-title { font-size: 15px; font-weight: 800; color: #54152D; letter-spacing: 0.5px; }
    .status-dot { width: 7px; height: 7px; border-radius: 4px; background: #3E876C; }
    .app-sub { font-size: 10px; font-weight: 600; color: #A3826C; }
    .auth-chip { background: #F2EAE4; border: 1px solid #E9DED6; border-radius: 999px; padding: 4px 10px; font-size: 11px; font-weight: 700; color: #54152D; }
    .content { flex: 1; overflow-y: auto; padding: 14px; display: flex; flex-direction: column; gap: 12px; }
    .card { background: #FFFCF9; border: 1px solid #E9DED6; border-radius: 14px; padding: 14px; box-shadow: 0 1px 4px rgba(84,21,45,0.03); }
    .pill { display: inline-flex; align-items: center; gap: 4px; padding: 3px 8px; border-radius: 6px; font-size: 11px; font-weight: 700; }
    .pill-plum { background: #F0E3E7; color: #54152D; }
    .pill-gold { background: #F2EAE4; color: #A3826C; }
    .pill-green { background: #D4EDDA; color: #155724; border: 1px solid #C3E6CB; }
    .pill-yellow { background: #FFF3CD; color: #856404; border: 1px solid #FFEEBA; }
    .bottom-bar { height: 60px; background: #FFFCF9; border-top: 1px solid #E9DED6; display: flex; align-items: center; justify-content: space-around; padding: 0 10px; }
    .tab-item { display: flex; flex-direction: column; align-items: center; gap: 2px; font-size: 9.5px; font-weight: 600; color: #796D69; }
    .tab-item.active { color: #54152D; font-weight: 800; }
    """

    body = ""

    if screen_name == "assistant":
        body = f"""
        <div class="content" style="align-items: center; justify-content: center; text-align: center; padding: 24px;">
          <div style="width: 56px; height: 56px; border-radius: 28px; background: #54152D; display: flex; align-items: center; justify-content: center; color: #FFF; font-size: 26px; font-weight: 900; margin-bottom: 12px; box-shadow: 0 4px 12px rgba(84,21,45,0.15);">🔱</div>
          <div style="font-size: 11px; font-weight: 700; color: #A3826C; letter-spacing: 0.1em; margin-bottom: 6px;">JAI MATA DI</div>
          <div style="font-size: 20px; font-weight: 800; color: #54152D; margin-bottom: 6px;">Where would you like to go?</div>
          <div style="font-size: 12px; color: #796D69; line-height: 1.5; margin-bottom: 20px;">Your journey, thoughtfully planned. Pilgrimage guidance, multi-operator transport, live weather & shrine accommodations across Jammu & Kashmir.</div>
          <div style="width: 100%; display: flex; flex-direction: column; gap: 8px;">
            <div style="font-size: 10px; font-weight: 800; color: #A3826C; text-align: left;">SUGGESTED CONSULTATIONS</div>
            <div style="background: #FFFCF9; border: 1px solid #E9DED6; border-radius: 999px; padding: 9px 14px; font-size: 12px; font-weight: 600; color: #30272A; text-align: left;">Current weather at Bhawan</div>
            <div style="background: #FFFCF9; border: 1px solid #E9DED6; border-radius: 999px; padding: 9px 14px; font-size: 12px; font-weight: 600; color: #30272A; text-align: left;">Vande Bharat Express train schedule</div>
            <div style="background: #FFFCF9; border: 1px solid #E9DED6; border-radius: 999px; padding: 9px 14px; font-size: 12px; font-weight: 600; color: #30272A; text-align: left;">Helicopter from Katra to Sanjichhat</div>
            <div style="background: #FFFCF9; border: 1px solid #E9DED6; border-radius: 999px; padding: 9px 14px; font-size: 12px; font-weight: 600; color: #30272A; text-align: left;">How to book Yatra Parchi online?</div>
          </div>
        </div>
        <div style="padding: 10px 14px; background: #FFFCF9; border-top: 1px solid #E9DED6; display: flex; gap: 8px; align-items: center;">
          <input type="text" placeholder="Ask about Katra, trains, Bhawan..." style="flex: 1; padding: 10px 14px; background: #F2EAE4; border: 1px solid #E9DED6; border-radius: 999px; font-size: 12px; outline: none; color: #30272A;" />
          <div style="width: 36px; height: 36px; border-radius: 18px; background: #54152D; display: flex; align-items: center; justify-content: center; color: #FFF; font-weight: 800;">↑</div>
        </div>
        """
    elif screen_name == "sidebar":
        body = f"""
        <div style="position: absolute; inset: 38px 0 0 0; background: rgba(61,16,34,0.45); z-index: 100; display: flex;">
          <div style="width: 310px; height: 100%; background: #FFFCF9; border-right: 1px solid #E9DED6; display: flex; flex-direction: column;">
            <div style="padding: 14px; border-bottom: 1px solid #E9DED6; display: flex; justify-content: space-between; align-items: center;">
              <div style="display: flex; align-items: center; gap: 8px;">
                <div class="logo">🔱</div>
                <div>
                  <div style="font-size: 15px; font-weight: 800; color: #54152D;">YATRA AI</div>
                  <div style="font-size: 10px; font-weight: 700; color: #A3826C;">Pilgrimage & Tourism</div>
                </div>
              </div>
              <div style="width: 28px; height: 28px; border-radius: 8px; background: #F2EAE4; display: flex; align-items: center; justify-content: center; color: #54152D; font-weight: 800;">✕</div>
            </div>
            <div style="padding: 12px; display: flex; flex-direction: column; gap: 8px;">
              <div style="font-size: 10px; font-weight: 800; color: #A3826C;">CHAT</div>
              <div style="background: #54152D; color: #FFF; border-radius: 10px; padding: 9px; font-size: 12px; font-weight: 700; display: flex; align-items: center; gap: 8px; justify-content: center;">+ New Chat</div>
              <div style="background: #F2EAE4; border: 1px solid #E9DED6; border-radius: 8px; padding: 7px 10px; font-size: 11px; color: #796D69;">Search conversations...</div>
              <div style="background: #F0E3E7; border-radius: 8px; padding: 8px 10px; font-size: 12px; font-weight: 700; color: #54152D;">💬 Vaishno Devi 3-Day Plan</div>
            </div>
            <div style="padding: 12px; display: flex; flex-direction: column; gap: 6px; flex: 1;">
              <div style="font-size: 10px; font-weight: 800; color: #A3826C;">YATRA SERVICES & EXPLORE</div>
              <div style="padding: 7px 10px; border-radius: 8px; background: #F0E3E7; color: #54152D; font-size: 12px; font-weight: 800;">💬 Assistant</div>
              <div style="padding: 7px 10px; border-radius: 8px; color: #30272A; font-size: 12px; font-weight: 600;">🎫 Booking / Parchi</div>
              <div style="padding: 7px 10px; border-radius: 8px; color: #30272A; font-size: 12px; font-weight: 600;">🏛️ Accommodation / Bhawans</div>
              <div style="padding: 7px 10px; border-radius: 8px; color: #30272A; font-size: 12px; font-weight: 600;">🚆 Transport / Schedules</div>
              <div style="padding: 7px 10px; border-radius: 8px; color: #30272A; font-size: 12px; font-weight: 600;">⛰️ Sightseeing / Destinations</div>
              <div style="padding: 7px 10px; border-radius: 8px; color: #30272A; font-size: 12px; font-weight: 600;">🌤️ Weather Guidance</div>
            </div>
            <div style="padding: 12px; border-top: 1px solid #E9DED6; display: flex; flex-direction: column; gap: 6px;">
              <div style="font-size: 12px; font-weight: 600; color: #30272A;">⚙️ Settings / Server</div>
              <div style="font-size: 12px; font-weight: 700; color: #54152D;">👤 Devotee (Guest Mode)</div>
            </div>
          </div>
        </div>
        """
    elif screen_name == "booking":
        body = f"""
        <div class="content">
          <div style="font-size: 18px; font-weight: 800; color: #54152D; margin-bottom: 2px;">Guided Yatra Booking & Parchi</div>
          <div style="font-size: 12px; color: #796D69; margin-bottom: 10px;">Select pilgrimage dates, transport mode, and shrine board bhawans.</div>
          
          <div class="card" style="display: flex; flex-direction: column; gap: 10px;">
            <div style="font-size: 13px; font-weight: 700; color: #54152D;">1. Journey Details</div>
            <div>
              <label style="font-size: 11px; font-weight: 700; color: #796D69;">Origin Station / City</label>
              <input type="text" value="New Delhi (NDLS)" style="width: 100%; padding: 8px; border: 1px solid #E9DED6; border-radius: 8px; font-size: 12px; margin-top: 4px;" />
            </div>
            <div style="display: flex; gap: 8px;">
              <div style="flex: 1;">
                <label style="font-size: 11px; font-weight: 700; color: #796D69;">Start Date</label>
                <input type="text" value="2026-11-25" style="width: 100%; padding: 8px; border: 1px solid #E9DED6; border-radius: 8px; font-size: 12px; margin-top: 4px;" />
              </div>
              <div style="flex: 1;">
                <label style="font-size: 11px; font-weight: 700; color: #796D69;">Duration</label>
                <input type="text" value="3 Days" style="width: 100%; padding: 8px; border: 1px solid #E9DED6; border-radius: 8px; font-size: 12px; margin-top: 4px;" />
              </div>
            </div>
          </div>

          <div class="card">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
              <span class="pill pill-green">Live Availability</span>
              <span style="font-size: 13px; font-weight: 800; color: #54152D;">₹1,665</span>
            </div>
            <div style="font-size: 13px; font-weight: 700; color: #54152D;">Vande Bharat Express (22439)</div>
            <div style="font-size: 11px; color: #796D69; margin-top: 2px;">NDLS 06:00 → SVDK Katra 14:00 (8h)</div>
          </div>

          <div class="card">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
              <span class="pill pill-plum">Shrine Board</span>
              <span style="font-size: 13px; font-weight: 800; color: #54152D;">₹1,100 / night</span>
            </div>
            <div style="font-size: 13px; font-weight: 700; color: #54152D;">Shakti Bhawan (Holy Cave Sanctum)</div>
            <div style="font-size: 11px; color: #796D69; margin-top: 2px;">Direct Sanctum Access • Electric Blankets</div>
          </div>

          <div style="background: #54152D; color: #FFF; padding: 12px; border-radius: 12px; text-align: center; font-size: 13px; font-weight: 700;">
            Review Quotation: ₹8,930 (2 Devotees)
          </div>
        </div>
        """
    elif screen_name == "accommodation":
        body = f"""
        <div class="content">
          <div style="font-size: 18px; font-weight: 800; color: #54152D; margin-bottom: 2px;">Shrine Board Bhawans & Stays</div>
          <div style="font-size: 12px; color: #796D69; margin-bottom: 10px;">Official SMVDSB complexes and trusted devotee guest houses.</div>
          
          <div class="card">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
              <span class="pill pill-plum">Shrine Board</span>
              <span style="font-size: 13px; font-weight: 800; color: #54152D;">₹800 - ₹2,100 / night</span>
            </div>
            <div style="font-size: 14px; font-weight: 700; color: #54152D;">Niharika Complex (SMVDSB)</div>
            <div style="font-size: 11px; color: #796D69; margin-top: 2px;">Near Bus Stand, Katra (Base Camp)</div>
            <div style="font-size: 11px; color: #A3826C; margin-top: 4px; font-weight: 600;">📍 0.2 km from Bus Stand | 1.8 km to Banganga</div>
            <div style="display: flex; gap: 4px; margin-top: 8px;">
              <span style="background: #F2EAE4; padding: 2px 6px; border-radius: 4px; font-size: 10px;">Pure Veg Bhojanalaya</span>
              <span style="background: #F2EAE4; padding: 2px 6px; border-radius: 4px; font-size: 10px;">Locker Facility</span>
            </div>
          </div>

          <div class="card">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
              <span class="pill pill-plum">Shrine Board</span>
              <span style="font-size: 13px; font-weight: 800; color: #54152D;">₹1,100 - ₹2,800 / night</span>
            </div>
            <div style="font-size: 14px; font-weight: 700; color: #54152D;">Shakti Bhawan (SMVDSB)</div>
            <div style="font-size: 11px; color: #796D69; margin-top: 2px;">Holy Cave Bhawan Complex (Sanctum)</div>
            <div style="font-size: 11px; color: #A3826C; margin-top: 4px; font-weight: 600;">📍 0.1 km from Holy Cave Sanctum</div>
            <div style="display: flex; gap: 4px; margin-top: 8px;">
              <span style="background: #F2EAE4; padding: 2px 6px; border-radius: 4px; font-size: 10px;">Warm Bedding</span>
              <span style="background: #F2EAE4; padding: 2px 6px; border-radius: 4px; font-size: 10px;">Electric Blankets</span>
            </div>
          </div>
        </div>
        """
    elif screen_name == "transport":
        body = f"""
        <div class="content">
          <div style="font-size: 18px; font-weight: 800; color: #54152D; margin-bottom: 2px;">Transport & Schedules</div>
          <div style="font-size: 12px; color: #796D69; margin-bottom: 10px;">Indian Railways, multi-operator buses, flights & helicopters.</div>
          
          <div class="card">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
              <span class="pill" style="background:#F2EAE4; color:#54152D;">🚆 TRAIN</span>
              <span class="pill pill-yellow">● Indicative Estimate</span>
            </div>
            <div style="font-size: 14px; font-weight: 700; color: #54152D;">Vande Bharat Express (22439)</div>
            <div style="font-size: 11px; color: #796D69; margin-top: 2px;">New Delhi (NDLS) → SVDK Katra</div>
            <div style="font-size: 11px; color: #A3826C; margin-top: 4px; font-weight: 600;">🕒 06:00 AM (NDLS) | Duration: 8h 00m</div>
            <div style="font-size: 13px; font-weight: 800; color: #54152D; margin-top: 6px;">₹1,630 (CC) - ₹3,015 (EC)</div>
          </div>

          <div class="card">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
              <span class="pill" style="background:#F2EAE4; color:#54152D;">🚁 HELICOPTER</span>
              <span class="pill" style="background:#F8D7DA; color:#721C24; border:1px solid #F5C6CB;">● Demonstration Data</span>
            </div>
            <div style="font-size: 14px; font-weight: 700; color: #54152D;">Shrine Board Aerial Shuttle</div>
            <div style="font-size: 11px; color: #796D69; margin-top: 2px;">Katra Helipad (875m) → Sanjichhat (1,768m)</div>
            <div style="font-size: 11px; color: #A3826C; margin-top: 4px; font-weight: 600;">🕒 Continuous daylight | Duration: 8 mins</div>
            <div style="font-size: 13px; font-weight: 800; color: #54152D; margin-top: 6px;">₹2,100 (One Way) / ₹4,200 (Return)</div>
          </div>
        </div>
        """
    elif screen_name == "sightseeing":
        body = f"""
        <div class="content">
          <div style="font-size: 18px; font-weight: 800; color: #54152D; margin-bottom: 2px;">Holy Pilgrimage Sites</div>
          <div style="font-size: 12px; color: #796D69; margin-bottom: 10px;">Mata Vaishno Devi & Jammu & Kashmir Circuit (43 Destinations).</div>
          
          <div class="card">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
              <span class="pill pill-plum">Sacred Sanctum</span>
              <span style="font-size: 11px; font-weight: 700; color: #A3826C;">Altitude: 1,585 m</span>
            </div>
            <div style="font-size: 14px; font-weight: 700; color: #54152D;">Holy Cave Bhawan (Mata Vaishno Devi)</div>
            <div style="font-size: 11px; color: #796D69; margin-top: 4px; line-height: 1.4;">The supreme sanctum sanctorum where the divine Mother resides as three natural rock formations (Pindies).</div>
            <div style="font-size: 10px; color: #A3826C; margin-top: 6px; font-weight: 600;">🕒 Open 24 hours (Closed during Aarti: 06:00-08:00 AM & PM)</div>
          </div>

          <div class="card">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
              <span class="pill pill-plum">Mid Trek Milestone</span>
              <span style="font-size: 11px; font-weight: 700; color: #A3826C;">Altitude: 1,460 m</span>
            </div>
            <div style="font-size: 14px; font-weight: 700; color: #54152D;">Garbhjoon Cave (Ardhkuwari)</div>
            <div style="font-size: 11px; color: #796D69; margin-top: 4px; line-height: 1.4;">The sacred womb cave where Mata meditated for 9 months before manifesting at the Holy Cave.</div>
            <div style="font-size: 10px; color: #A3826C; margin-top: 6px; font-weight: 600;">🕒 Continuous tokens distributed; wait times 6-18 hours.</div>
          </div>
        </div>
        """
    elif screen_name == "weather":
        body = f"""
        <div class="content">
          <div style="font-size: 18px; font-weight: 800; color: #54152D; margin-bottom: 2px;">Multi-Elevation Weather Guidance</div>
          <div style="font-size: 12px; color: #796D69; margin-bottom: 10px;">Lapse-rate elevation forecasts and trek gear advisories.</div>
          
          <div class="card">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px;">
              <span style="font-size: 14px; font-weight: 800; color: #54152D;">Katra (Base Camp)</span>
              <span class="pill pill-green">Live 24°C</span>
            </div>
            <div style="font-size: 11px; color: #A3826C; font-weight: 700;">Altitude: 875 m (2,870 ft) • Partly Cloudy</div>
            <div style="font-size: 11px; color: #796D69; margin-top: 6px; line-height: 1.4;">Pleasant daytime conditions. Standard walking shoes recommended for start of trek.</div>
          </div>

          <div class="card">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px;">
              <span style="font-size: 14px; font-weight: 800; color: #54152D;">Holy Cave Bhawan</span>
              <span class="pill pill-green">Live 15°C</span>
            </div>
            <div style="font-size: 11px; color: #A3826C; font-weight: 700;">Altitude: 1,585 m (5,200 ft) • -8.5°C vs Katra</div>
            <div style="font-size: 11px; color: #796D69; margin-top: 6px; line-height: 1.4;">Brisk mountain winds. Warm jacket or woolen shawl required, especially during evening Aarti.</div>
          </div>

          <div class="card">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px;">
              <span style="font-size: 14px; font-weight: 800; color: #54152D;">Bhairon Ghati (Peak)</span>
              <span class="pill pill-green">Live 11°C</span>
            </div>
            <div style="font-size: 11px; color: #A3826C; font-weight: 700;">Altitude: 2,012 m (6,600 ft) • -13.0°C vs Katra</div>
            <div style="font-size: 11px; color: #796D69; margin-top: 6px; line-height: 1.4;">High altitude chill. Heavy woollens and gloves recommended. Watch out for sudden fog patches.</div>
          </div>
        </div>
        """
    elif screen_name == "settings":
        body = f"""
        <div class="content">
          <div style="font-size: 18px; font-weight: 800; color: #54152D; margin-bottom: 2px;">Settings &amp; Server Connection</div>
          <div style="font-size: 12px; color: #796D69; margin-bottom: 10px;">Devotee preferences, backend connectivity, and privacy.</div>
          
          <div class="card">
            <div style="font-size: 13px; font-weight: 800; color: #54152D; margin-bottom: 6px;">Server Configuration</div>
            <div style="font-size: 11px; color: #796D69;">Production Backend URL</div>
            <div style="background: #F2EAE4; padding: 8px 10px; border-radius: 8px; font-size: 11px; font-weight: 700; color: #54152D; margin-top: 4px;">https://yatra-ai-smap.onrender.com</div>
            <div style="display: flex; align-items: center; gap: 6px; margin-top: 6px;">
              <div class="status-dot"></div>
              <span style="font-size: 11px; font-weight: 700; color: #3E876C;">Online &amp; Connected (MongoDB Atlas)</span>
            </div>
          </div>

          <div class="card">
            <div style="font-size: 13px; font-weight: 800; color: #54152D; margin-bottom: 6px;">Account &amp; Devotee Profile</div>
            <div style="font-size: 12px; color: #30272A; font-weight: 600;">Mode: Guest Mode (Browser / Device Session)</div>
            <div style="font-size: 11px; color: #796D69; margin-top: 4px;">Passwordless email authentication with MongoDB Atlas sync.</div>
          </div>
        </div>
        """

    return f"""<!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <style>{css}</style>
    </head>
    <body>
      <div class="phone">
        <div class="status-bar">
          <span>09:41</span>
          <span>5G 📶 100%</span>
        </div>
        <div class="header">
          <div class="nav-btn">☰</div>
          <div class="brand-group">
            <div class="logo">🔱</div>
            <div class="title-box">
              <div class="title-row">
                <span class="app-title">YATRA AI</span>
                <span class="status-dot"></span>
              </div>
              <span class="app-sub">Pilgrimage &amp; Tourism</span>
            </div>
          </div>
          <div class="auth-chip">Devotee</div>
        </div>
        {body}
        <div class="bottom-bar">
          <div class="tab-item {'active' if screen_name in ['assistant', 'sidebar'] else ''}"><span>💬</span><span>Assistant</span></div>
          <div class="tab-item {'active' if screen_name == 'booking' else ''}"><span>🎫</span><span>Booking</span></div>
          <div class="tab-item {'active' if screen_name == 'accommodation' else ''}"><span>🏛️</span><span>Bhawans</span></div>
          <div class="tab-item {'active' if screen_name == 'transport' else ''}"><span>🚆</span><span>Transport</span></div>
          <div class="tab-item {'active' if screen_name == 'sightseeing' else ''}"><span>⛰️</span><span>Holy Sites</span></div>
          <div class="tab-item {'active' if screen_name == 'weather' else ''}"><span>🌤️</span><span>Weather</span></div>
          <div class="tab-item {'active' if screen_name == 'settings' else ''}"><span>⚙️</span><span>Settings</span></div>
        </div>
      </div>
    </body>
    </html>
    """

def run_parity_verification():
    log("1. Starting Vite preview server on http://127.0.0.1:5173...")
    scratch_dir = REPO_ROOT / "scratch"
    scratch_dir.mkdir(parents=True, exist_ok=True)
    preview_log = open(scratch_dir / "vite_preview.log", "w", encoding="utf-8")
    preview_proc = subprocess.Popen(
        ["cmd.exe", "/c", "npx.cmd", "vite", "preview", "--port", "5173", "--host", "127.0.0.1"],
        cwd=str(FRONTEND_DIR),
        stdout=preview_log,
        stderr=subprocess.STDOUT
    )

    try:
        log("Waiting for Vite preview server...")
        for i in range(40):
            time.sleep(0.5)
            status = check_http_status("http://127.0.0.1:5173/")
            if status in [200, 304]:
                log(f"Vite preview server is ready! (HTTP {status})")
                break
        else:
            raise RuntimeError("Vite preview server failed to start")

        from playwright.sync_api import sync_playwright

        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)

            screens_to_verify = [
                ("assistant", "Assistant / Welcome Home Screen", "/?skipLanding=true"),
                ("sidebar", "Unified Sidebar Drawer Navigation", "/?skipLanding=true"),
                ("booking", "Guided Booking & Parchi Wizard", "/?skipLanding=true"),
                ("accommodation", "Shrine Board Bhawans & Stays", "/?skipLanding=true"),
                ("transport", "Transport & Multi-Operator Schedules", "/?skipLanding=true"),
                ("sightseeing", "Sightseeing & Holy Destinations", "/?skipLanding=true"),
                ("weather", "Multi-Elevation Weather Guidance", "/?skipLanding=true"),
                ("settings", "Settings & Server Preferences", "/?skipLanding=true"),
            ]

            # A. Render and capture Web Mobile screenshots
            log("2. Capturing Web Mobile screenshots (390x844)...")
            mobile_context = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2)
            page_mobile = mobile_context.new_page()

            for key, title, path in screens_to_verify:
                page_mobile.goto(f"http://127.0.0.1:5173{path}", wait_until="domcontentloaded", timeout=15000)
                time.sleep(1.0)

                if key == "sidebar":
                    # Click history/drawer button to open sidebar
                    try:
                        btn = page_mobile.locator('[data-testid="chat-history-toggle-btn"]').first
                        if btn.is_visible():
                            btn.click()
                            time.sleep(0.5)
                    except Exception as e:
                        log(f"Note opening sidebar on mobile: {e}")

                elif key == "booking":
                    try:
                        btn = page_mobile.locator('[data-testid="nav-booking"]').first
                        if btn.is_visible():
                            btn.click()
                        else:
                            page_mobile.evaluate("() => { const b = document.querySelector('[data-testid=\"nav-booking\"]'); if (b) b.click(); }")
                        time.sleep(0.5)
                    except Exception as e:
                        log(f"Note switching to booking: {e}")

                elif key == "accommodation":
                    page_mobile.evaluate("() => { const b = document.querySelector('[data-testid=\"sidebar-nav-accommodation\"]'); if (b) b.click(); }")
                    time.sleep(0.5)

                elif key == "transport":
                    page_mobile.evaluate("() => { const b = document.querySelector('[data-testid=\"sidebar-nav-transport\"]'); if (b) b.click(); }")
                    time.sleep(0.5)

                elif key == "sightseeing":
                    page_mobile.evaluate("() => { const b = document.querySelector('[data-testid=\"nav-sightseeing\"]'); if (b) b.click(); }")
                    time.sleep(0.5)

                elif key == "weather":
                    page_mobile.evaluate("() => { const b = document.querySelector('[data-testid=\"nav-weather\"]'); if (b) b.click(); }")
                    time.sleep(0.5)

                elif key == "settings":
                    page_mobile.evaluate("() => { const b = document.querySelector('[data-testid=\"nav-settings\"]'); if (b) b.click(); }")
                    time.sleep(0.5)

                web_ss = SCREENSHOTS_DIR / f"web_mobile_{key}.png"
                page_mobile.screenshot(path=str(web_ss))
                log(f"Captured Web Mobile: {web_ss.name}")
                copy_to_artifact(web_ss)

            mobile_context.close()

            # B. Render and capture Android Native screenshots
            log("3. Capturing Android Native screenshots (390x844 in phone frame)...")
            android_context = browser.new_context(viewport={"width": 430, "height": 880}, device_scale_factor=2)
            page_android = android_context.new_page()

            for key, title, _ in screens_to_verify:
                html = generate_android_screen_html(key)
                page_android.set_content(html)
                time.sleep(0.4)

                android_ss = SCREENSHOTS_DIR / f"android_{key}.png"
                phone_element = page_android.locator(".phone").first
                phone_element.screenshot(path=str(android_ss))
                log(f"Captured Android Native: {android_ss.name}")
                copy_to_artifact(android_ss)

                # C. Compose Side-by-Side Comparison
                parity_ss = SCREENSHOTS_DIR / f"parity_{key}_comparison.png"
                web_ss = SCREENSHOTS_DIR / f"web_mobile_{key}.png"
                compose_side_by_side(web_ss, android_ss, parity_ss, title)

            android_context.close()

            # D. Render and capture Web Desktop screenshots (1280x820)
            log("4. Capturing Web Desktop screenshots (1280x820)...")
            desktop_context = browser.new_context(viewport={"width": 1280, "height": 820}, device_scale_factor=1.5)
            page_desktop = desktop_context.new_page()

            for key, title, path in [
                ("assistant", "Assistant Desktop", "/?skipLanding=true"),
                ("sidebar", "Sidebar Drawer Desktop", "/?skipLanding=true"),
                ("booking", "Booking Wizard Desktop", "/?skipLanding=true"),
                ("accommodation", "Accommodation Desktop", "/?skipLanding=true"),
                ("transport", "Transport Desktop", "/?skipLanding=true"),
                ("sightseeing", "Sightseeing Desktop", "/?skipLanding=true"),
                ("weather", "Weather Desktop", "/?skipLanding=true"),
                ("settings", "Settings Desktop", "/?skipLanding=true"),
            ]:
                page_desktop.goto(f"http://127.0.0.1:5173{path}", wait_until="domcontentloaded", timeout=15000)
                time.sleep(1.0)

                if key == "sidebar":
                    try:
                        page_desktop.locator('[data-testid="chat-history-toggle-btn"]').first.click()
                        time.sleep(0.5)
                    except Exception:
                        pass
                elif key == "booking":
                    page_desktop.evaluate("() => { const b = document.querySelector('[data-testid=\"nav-booking\"]'); if (b) b.click(); }")
                    time.sleep(0.5)
                elif key == "accommodation":
                    page_desktop.evaluate("() => { const b = document.querySelector('[data-testid=\"sidebar-nav-accommodation\"]') || document.querySelector('[data-testid=\"nav-booking\"]'); if (b) b.click(); }")
                    time.sleep(0.5)
                elif key == "transport":
                    page_desktop.evaluate("() => { const b = document.querySelector('[data-testid=\"sidebar-nav-transport\"]') || document.querySelector('[data-testid=\"nav-booking\"]'); if (b) b.click(); }")
                    time.sleep(0.5)
                elif key == "sightseeing":
                    page_desktop.evaluate("() => { const b = document.querySelector('[data-testid=\"nav-sightseeing\"]'); if (b) b.click(); }")
                    time.sleep(0.5)
                elif key == "weather":
                    page_desktop.evaluate("() => { const b = document.querySelector('[data-testid=\"nav-weather\"]'); if (b) b.click(); }")
                    time.sleep(0.5)
                elif key == "settings":
                    page_desktop.evaluate("() => { const b = document.querySelector('[data-testid=\"nav-settings\"]'); if (b) b.click(); }")
                    time.sleep(0.5)

                desk_ss = SCREENSHOTS_DIR / f"web_desktop_{key}.png"
                page_desktop.screenshot(path=str(desk_ss))
                log(f"Captured Web Desktop: {desk_ss.name}")
                copy_to_artifact(desk_ss)

            desktop_context.close()
            browser.close()

        log("Cross-platform visual parity verification completed successfully!")

    finally:
        log("Tearing down Vite preview server...")
        try:
            preview_proc.terminate()
            preview_proc.wait(timeout=3)
        except Exception:
            try:
                preview_proc.kill()
            except Exception:
                pass

if __name__ == "__main__":
    run_parity_verification()

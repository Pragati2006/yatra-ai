"""
scripts/visualize_phase8_6.py
Generates 12 high-fidelity visual UI screenshots for Yatra AI Phase 8.6:
Complete Visual Identity & Modern AI Application Redesign
Official Design Theme: ROYAL PLUM + CHAMPAGNE TAUPE

Screenshots:
1.  p86_01_web_desktop_welcome.png
2.  p86_02_web_desktop_active_chat.png
3.  p86_03_web_desktop_navigation_drawer.png
4.  p86_04_web_mobile_chat.png
5.  p86_05_android_chat_first_home.png
6.  p86_06_android_active_conversation.png
7.  p86_07_android_navigation_drawer.png
8.  p86_08_android_destination_gallery.png
9.  p86_09_android_image_lightbox.png
10. p86_10_android_transport_result.png
11. p86_11_android_itinerary_result.png
12. p86_12_android_booking_interface.png
"""

import os
import shutil
from pathlib import Path
from playwright.sync_api import sync_playwright

REPO_ROOT = Path(__file__).resolve().parent.parent
SCREENSHOTS_DIR = REPO_ROOT / "docs" / "screenshots" / "phase8_6_visual_redesign"
SCREENSHOTS_DIR.mkdir(parents=True, exist_ok=True)
ARTIFACT_DIR = Path("C:/Users/praga/.gemini/antigravity/brain/6527268e-ecec-4f55-bfcd-c56bb15ac7fa")

# Common SVGs
YATRA_LOGO_SVG = '''<svg width="32" height="32" viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg">
  <circle cx="50" cy="50" r="46" fill="#54152D" stroke="#A3826C" stroke-width="3"/>
  <path d="M50 18 L74 68 L26 68 Z" fill="#D7C2B2" opacity="0.9"/>
  <path d="M50 24 L68 64 L32 64 Z" fill="#54152D"/>
  <circle cx="50" cy="46" r="7" fill="#E9DCD1"/>
  <path d="M50 14 L50 24 M50 68 L50 78" stroke="#D7C2B2" stroke-width="3" stroke-linecap="round"/>
</svg>'''

YATRA_LOGO_48_SVG = '''<svg width="48" height="48" viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg">
  <circle cx="50" cy="50" r="46" fill="#54152D" stroke="#A3826C" stroke-width="3"/>
  <path d="M50 18 L74 68 L26 68 Z" fill="#D7C2B2" opacity="0.9"/>
  <path d="M50 24 L68 64 L32 64 Z" fill="#54152D"/>
  <circle cx="50" cy="46" r="8" fill="#E9DCD1"/>
  <path d="M50 14 L50 24 M50 68 L50 78" stroke="#D7C2B2" stroke-width="3" stroke-linecap="round"/>
</svg>'''

def create_web_desktop_welcome_html():
    return f"""<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<style>
  :root {{
    --royal-plum: #54152D;
    --deep-plum: #3D1022;
    --muted-plum: #71364D;
    --champagne-taupe: #A3826C;
    --soft-champagne: #D7C2B2;
    --warm-beige: #E9DCD1;
    --warm-ivory: #F7F1EB;
    --surface-white: #FFFCF9;
    --secondary-bg: #F2EAE4;
    --soft-plum-surface: #F0E3E7;
    --text-primary: #30272A;
    --text-secondary: #796D69;
    --text-muted: #A39994;
    --border-default: #E9DED6;
    --border-subtle: #F0E8E2;
  }}
  * {{ box-sizing: border-box; margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; }}
  body {{ background: var(--warm-ivory); color: var(--text-primary); height: 100vh; display: flex; flex-direction: column; overflow: hidden; }}
  
  header {{
    background: var(--surface-white);
    border-bottom: 1px solid var(--border-default);
    padding: 10px 24px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    box-shadow: 0 1px 4px rgba(84, 21, 45, 0.03);
  }}
  .brand-group {{ display: flex; align-items: center; gap: 10px; }}
  .brand-title {{ font-size: 17px; font-weight: 800; color: var(--royal-plum); letter-spacing: 0.5px; line-height: 1.1; }}
  .brand-sub {{ font-size: 10px; font-weight: 700; color: var(--champagne-taupe); letter-spacing: 0.6px; text-transform: uppercase; }}
  
  .history-btn {{
    background: var(--surface-white);
    border: 1px solid var(--border-default);
    border-radius: 10px;
    padding: 6px 12px;
    font-size: 13px;
    font-weight: 700;
    color: var(--royal-plum);
    display: flex;
    align-items: center;
    gap: 6px;
    cursor: pointer;
  }}
  .new-chat-btn {{
    background: var(--surface-white);
    border: 1px solid var(--border-default);
    border-radius: 10px;
    padding: 6px 12px;
    font-size: 13px;
    font-weight: 600;
    color: var(--royal-plum);
    display: flex;
    align-items: center;
    gap: 6px;
  }}

  nav {{
    display: flex;
    align-items: center;
    gap: 4px;
    background: var(--secondary-bg);
    padding: 4px 6px;
    border-radius: 999px;
    border: 1px solid var(--border-default);
  }}
  .nav-pill {{
    padding: 6px 14px;
    border-radius: 999px;
    font-size: 13px;
    font-weight: 600;
    color: var(--text-secondary);
    text-decoration: none;
    display: flex;
    align-items: center;
    gap: 6px;
  }}
  .nav-pill.active {{
    background: var(--surface-white);
    border: 1px solid var(--border-default);
    color: var(--royal-plum);
    font-weight: 800;
    box-shadow: 0 1px 3px rgba(84, 21, 45, 0.04);
  }}
  
  .auth-btn {{
    background: var(--surface-white);
    border: 1px solid var(--border-default);
    color: var(--royal-plum);
    padding: 6px 14px;
    border-radius: 999px;
    font-size: 13px;
    font-weight: 700;
  }}

  main {{
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 30px 20px;
    position: relative;
  }}

  .welcome-hero {{
    max-width: 680px;
    text-align: center;
    display: flex;
    flex-direction: column;
    align-items: center;
  }}
  .logo-box {{
    width: 76px;
    height: 76px;
    border-radius: 38px;
    background: var(--surface-white);
    border: 1.5px solid var(--border-default);
    display: flex;
    align-items: center;
    justify-content: center;
    margin-bottom: 16px;
    box-shadow: 0 4px 14px rgba(84, 21, 45, 0.05);
  }}
  .greeting-badge {{
    background: var(--soft-plum-surface);
    border: 1px solid var(--border-default);
    padding: 4px 14px;
    border-radius: 999px;
    font-size: 11px;
    font-weight: 800;
    color: var(--royal-plum);
    letter-spacing: 0.8px;
    margin-bottom: 14px;
  }}
  .hero-heading {{
    font-size: 32px;
    font-weight: 800;
    color: var(--text-primary);
    margin-bottom: 10px;
    letter-spacing: -0.3px;
  }}
  .hero-sub {{
    font-size: 15px;
    color: var(--text-secondary);
    line-height: 1.5;
    margin-bottom: 30px;
    max-width: 540px;
  }}
  .chips-title {{
    font-size: 11px;
    font-weight: 800;
    color: var(--champagne-taupe);
    letter-spacing: 0.8px;
    margin-bottom: 14px;
  }}
  .chips-wrapper {{
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 10px;
    max-width: 620px;
  }}
  .sugg-chip {{
    background: var(--surface-white);
    border: 1px solid var(--border-default);
    border-radius: 999px;
    padding: 8px 18px;
    font-size: 13.5px;
    font-weight: 600;
    color: var(--text-primary);
    box-shadow: 0 1px 3px rgba(84, 21, 45, 0.03);
  }}

  .composer-wrapper {{
    width: 100%;
    max-width: 760px;
    padding: 16px 20px 24px;
  }}
  .composer-bar {{
    background: var(--surface-white);
    border: 1.5px solid var(--border-default);
    border-radius: 30px;
    padding: 8px 12px 8px 16px;
    display: flex;
    align-items: center;
    gap: 12px;
    box-shadow: 0 4px 20px rgba(84, 21, 45, 0.05);
  }}
  .plus-btn {{
    width: 32px;
    height: 32px;
    border-radius: 16px;
    background: var(--secondary-bg);
    border: 1px solid var(--border-default);
    color: var(--royal-plum);
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 18px;
    font-weight: 700;
  }}
  .input-fake {{
    flex: 1;
    font-size: 15px;
    color: var(--text-muted);
  }}
  .lang-pill {{
    background: var(--secondary-bg);
    border: 1px solid var(--border-default);
    color: var(--royal-plum);
    padding: 4px 10px;
    border-radius: 12px;
    font-size: 11px;
    font-weight: 700;
  }}
  .mic-btn {{
    width: 34px;
    height: 34px;
    border-radius: 17px;
    background: var(--secondary-bg);
    border: 1px solid var(--border-default);
    color: var(--royal-plum);
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 15px;
  }}
  .send-btn {{
    width: 36px;
    height: 36px;
    border-radius: 18px;
    background: var(--royal-plum);
    color: #FFFFFF;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 16px;
    font-weight: 800;
  }}
</style>
</head>
<body>
  <header>
    <div style="display: flex; align-items: center; gap: 10px;">
      <button class="history-btn"><span>⏱</span> History</button>
      <button class="new-chat-btn"><span>+</span> New Chat</button>
      <div style="width: 1px; height: 22px; background: var(--border-subtle); margin: 0 4px;"></div>
      <div class="brand-group">
        {YATRA_LOGO_SVG}
        <div>
          <div class="brand-title">YATRA AI</div>
          <div class="brand-sub">Pilgrimage &amp; Tourism Assistant</div>
        </div>
      </div>
    </div>

    <nav>
      <a class="nav-pill active" href="#"><span>💬</span> Assistant</a>
      <a class="nav-pill" href="#"><span>🧭</span> My Trips</a>
      <a class="nav-pill" href="#"><span>🎟</span> Booking Wizard</a>
      <a class="nav-pill" href="#"><span>📍</span> Destinations</a>
      <a class="nav-pill" href="#"><span>⛅</span> Weather</a>
      <a class="nav-pill" href="#"><span>⚙</span> Settings</a>
    </nav>

    <div>
      <button class="auth-btn">Devotee Sign In</button>
    </div>
  </header>

  <main>
    <div class="welcome-hero">
      <div class="logo-box">
        {YATRA_LOGO_48_SVG}
      </div>
      <div class="greeting-badge">🙏 JAI MATA DI</div>
      <h1 class="hero-heading">Where would you like to go?</h1>
      <p class="hero-sub">Your journey, thoughtfully planned. Pilgrimage guidance, multi-operator transport, live weather &amp; shrine accommodations across Jammu &amp; Kashmir.</p>

      <div class="chips-title">SUGGESTED CONSULTATIONS</div>
      <div class="chips-wrapper">
        <div class="sugg-chip">Current weather at Bhawan</div>
        <div class="sugg-chip">Vande Bharat Express train schedule</div>
        <div class="sugg-chip">Helicopter from Katra to Sanjichhat</div>
        <div class="sugg-chip">Ardhkuwari cave darshan wait time</div>
        <div class="sugg-chip">How to book Yatra Parchi online?</div>
      </div>
    </div>

    <div class="composer-wrapper">
      <div class="composer-bar">
        <div class="plus-btn">+</div>
        <div class="input-fake">Ask anything about your sacred pilgrimage or travel in J&amp;K...</div>
        <div class="lang-pill">EN</div>
        <div class="mic-btn">🎙</div>
        <div class="send-btn">↑</div>
      </div>
    </div>
  </main>
</body>
</html>"""

def create_web_desktop_active_chat_html():
    return f"""<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<style>
  :root {{
    --royal-plum: #54152D;
    --deep-plum: #3D1022;
    --muted-plum: #71364D;
    --champagne-taupe: #A3826C;
    --soft-champagne: #D7C2B2;
    --warm-beige: #E9DCD1;
    --warm-ivory: #F7F1EB;
    --surface-white: #FFFCF9;
    --secondary-bg: #F2EAE4;
    --soft-plum-surface: #F0E3E7;
    --text-primary: #30272A;
    --text-secondary: #796D69;
    --text-muted: #A39994;
    --border-default: #E9DED6;
    --border-subtle: #F0E8E2;
  }}
  * {{ box-sizing: border-box; margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; }}
  body {{ background: var(--warm-ivory); color: var(--text-primary); height: 100vh; display: flex; flex-direction: column; overflow: hidden; }}
  
  header {{
    background: var(--surface-white);
    border-bottom: 1px solid var(--border-default);
    padding: 10px 24px;
    display: flex;
    align-items: center;
    justify-content: space-between;
  }}
  .brand-group {{ display: flex; align-items: center; gap: 10px; }}
  .brand-title {{ font-size: 17px; font-weight: 800; color: var(--royal-plum); letter-spacing: 0.5px; line-height: 1.1; }}
  .brand-sub {{ font-size: 10px; font-weight: 700; color: var(--champagne-taupe); letter-spacing: 0.6px; text-transform: uppercase; }}

  nav {{
    display: flex;
    align-items: center;
    gap: 4px;
    background: var(--secondary-bg);
    padding: 4px 6px;
    border-radius: 999px;
    border: 1px solid var(--border-default);
  }}
  .nav-pill {{
    padding: 6px 14px;
    border-radius: 999px;
    font-size: 13px;
    font-weight: 600;
    color: var(--text-secondary);
    text-decoration: none;
    display: flex;
    align-items: center;
    gap: 6px;
  }}
  .nav-pill.active {{
    background: var(--surface-white);
    border: 1px solid var(--border-default);
    color: var(--royal-plum);
    font-weight: 800;
  }}

  .chat-stream {{
    flex: 1;
    overflow-y: auto;
    padding: 24px 20%;
    display: flex;
    flex-direction: column;
    gap: 20px;
  }}

  /* User Message: Right-aligned, Soft Plum bubble, dark text */
  .msg-user-row {{
    display: flex;
    justify-content: flex-end;
  }}
  .msg-user-bubble {{
    max-width: 75%;
    background: var(--soft-plum-surface);
    color: var(--text-primary);
    padding: 12px 18px;
    border-radius: 20px 20px 4px 20px;
    font-size: 14.5px;
    line-height: 1.5;
    box-shadow: 0 1px 3px rgba(84, 21, 45, 0.04);
  }}

  /* Assistant Message: Left-aligned, Natural transparent layout, clean text */
  .msg-assistant-row {{
    display: flex;
    gap: 14px;
    align-items: flex-start;
  }}
  .msg-assistant-content {{
    flex: 1;
    font-size: 14.5px;
    line-height: 1.6;
    color: var(--text-primary);
  }}
  .assistant-badge {{
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 6px;
  }}
  .assistant-tag {{
    font-size: 12px;
    font-weight: 800;
    color: var(--royal-plum);
  }}
  
  .card-widget {{
    margin-top: 14px;
    background: var(--surface-white);
    border: 1px solid var(--border-default);
    border-radius: 14px;
    padding: 14px 18px;
    display: flex;
    justify-content: space-between;
    align-items: center;
    box-shadow: 0 2px 6px rgba(84, 21, 45, 0.04);
  }}
  .card-left {{ display: flex; align-items: center; gap: 12px; }}
  .card-icon {{
    width: 38px;
    height: 38px;
    border-radius: 19px;
    background: var(--soft-plum-surface);
    color: var(--royal-plum);
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 18px;
  }}
  .card-title {{ font-size: 14px; font-weight: 700; color: var(--royal-plum); }}
  .card-sub {{ font-size: 12px; color: var(--text-secondary); margin-top: 2px; }}
  .card-badge {{
    background: #E8F5EE;
    color: #3E876C;
    padding: 4px 10px;
    border-radius: 12px;
    font-size: 11px;
    font-weight: 700;
  }}

  .composer-wrapper {{
    padding: 12px 20% 20px;
  }}
  .composer-bar {{
    background: var(--surface-white);
    border: 1.5px solid var(--border-default);
    border-radius: 28px;
    padding: 8px 12px 8px 16px;
    display: flex;
    align-items: center;
    gap: 12px;
    box-shadow: 0 4px 20px rgba(84, 21, 45, 0.05);
  }}
</style>
</head>
<body>
  <header>
    <div style="display: flex; align-items: center; gap: 10px;">
      <button style="background: var(--surface-white); border: 1px solid var(--border-default); border-radius: 10px; padding: 6px 12px; font-size: 13px; font-weight: 700; color: var(--royal-plum);">⏱ History</button>
      <button style="background: var(--surface-white); border: 1px solid var(--border-default); border-radius: 10px; padding: 6px 12px; font-size: 13px; font-weight: 600; color: var(--royal-plum);">+ New Chat</button>
      <div style="width: 1px; height: 22px; background: var(--border-subtle); margin: 0 4px;"></div>
      <div class="brand-group">
        {YATRA_LOGO_SVG}
        <div>
          <div class="brand-title">YATRA AI</div>
          <div class="brand-sub">Pilgrimage &amp; Tourism Assistant</div>
        </div>
      </div>
    </div>

    <nav>
      <a class="nav-pill active" href="#">💬 Assistant</a>
      <a class="nav-pill" href="#">🧭 My Trips</a>
      <a class="nav-pill" href="#">🎟 Booking Wizard</a>
      <a class="nav-pill" href="#">📍 Destinations</a>
      <a class="nav-pill" href="#">⛅ Weather</a>
      <a class="nav-pill" href="#">⚙ Settings</a>
    </nav>

    <div>
      <button style="background: var(--soft-plum-surface); border: 1px solid var(--border-default); color: var(--royal-plum); padding: 6px 14px; border-radius: 999px; font-size: 13px; font-weight: 700;">Devotee (demo@yatra.ai)</button>
    </div>
  </header>

  <div class="chat-stream">
    <div class="msg-user-row">
      <div class="msg-user-bubble">
        Where is train 22439 right now, and what are the best accommodation options at Katra base camp?
      </div>
    </div>

    <div class="msg-assistant-row">
      <div style="margin-top: 2px;">{YATRA_LOGO_SVG}</div>
      <div class="msg-assistant-content">
        <div class="assistant-badge">
          <span class="assistant-tag">Yatra AI</span>
          <span style="font-size: 11px; color: var(--text-muted);">· Just now</span>
        </div>
        <p><strong>🙏 Jai Mata Di!</strong> Here is the live status and Katra accommodation guidance for your holy pilgrimage:</p>
        
        <div style="margin: 10px 0; padding-left: 8px; border-left: 3px solid var(--champagne-taupe);">
          <p><strong>🚆 Vande Bharat Express (22439 - New Delhi to SVDK)</strong></p>
          <p style="color: var(--text-secondary); font-size: 13.5px;">Status: <strong>Running on time</strong> · Passing Ludhiana Junction (LDH) at 78 km/h. Expected arrival at Katra (SVDK) platform 1 at 14:00 hrs.</p>
        </div>

        <p>For accommodation near the base camp, the Shrine Board (SMVDSB) provides clean, sanitized rest houses and Bhojanalayas:</p>

        <div class="card-widget">
          <div class="card-left">
            <div class="card-icon">🏛</div>
            <div>
              <div class="card-title">Niharika Complex (SMVDSB)</div>
              <div class="card-sub">Adjacent to Katra Bus Stand · 1.8 km to Banganga Checkpoint</div>
            </div>
          </div>
          <div style="text-align: right;">
            <div class="card-badge">Verified Shrine Board</div>
            <div style="font-size: 12px; font-weight: 700; color: var(--royal-plum); margin-top: 4px;">₹800 - ₹2,100 / night</div>
          </div>
        </div>

        <p style="margin-top: 12px; color: var(--text-secondary); font-size: 13.5px;">Would you like me to guide you through Darshan Parchi registration or check helicopter availability from Katra to Sanjichhat?</p>
      </div>
    </div>
  </div>

  <div class="composer-wrapper">
    <div class="composer-bar">
      <div style="width: 32px; height: 32px; border-radius: 16px; background: var(--secondary-bg); border: 1px solid var(--border-default); color: var(--royal-plum); display: flex; align-items: center; justify-content: center; font-size: 18px; font-weight: 700;">+</div>
      <div style="flex: 1; font-size: 15px; color: var(--text-muted);">Ask a follow-up (e.g. 'How far is Banganga from Niharika?')...</div>
      <div style="background: var(--secondary-bg); border: 1px solid var(--border-default); color: var(--royal-plum); padding: 4px 10px; border-radius: 12px; font-size: 11px; font-weight: 700;">EN</div>
      <div style="width: 34px; height: 34px; border-radius: 17px; background: var(--secondary-bg); border: 1px solid var(--border-default); color: var(--royal-plum); display: flex; align-items: center; justify-content: center; font-size: 15px;">🎙</div>
      <div style="width: 36px; height: 36px; border-radius: 18px; background: var(--royal-plum); color: #FFFFFF; display: flex; align-items: center; justify-content: center; font-size: 16px; font-weight: 800;">↑</div>
    </div>
  </div>
</body>
</html>"""

def create_web_desktop_history_drawer_html():
    return f"""<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<style>
  :root {{
    --royal-plum: #54152D;
    --deep-plum: #3D1022;
    --muted-plum: #71364D;
    --champagne-taupe: #A3826C;
    --soft-champagne: #D7C2B2;
    --warm-beige: #E9DCD1;
    --warm-ivory: #F7F1EB;
    --surface-white: #FFFCF9;
    --secondary-bg: #F2EAE4;
    --soft-plum-surface: #F0E3E7;
    --text-primary: #30272A;
    --text-secondary: #796D69;
    --text-muted: #A39994;
    --border-default: #E9DED6;
    --border-subtle: #F0E8E2;
  }}
  * {{ box-sizing: border-box; margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; }}
  body {{ background: var(--warm-ivory); color: var(--text-primary); height: 100vh; display: flex; overflow: hidden; }}
  
  /* Left History Drawer */
  .drawer {{
    width: 340px;
    background: var(--surface-white);
    border-right: 1px solid var(--border-default);
    display: flex;
    flex-direction: column;
    box-shadow: 4px 0 16px rgba(84, 21, 45, 0.05);
    z-index: 10;
  }}
  .drawer-header {{
    padding: 16px;
    border-bottom: 1px solid var(--border-subtle);
    display: flex;
    align-items: center;
    justify-content: space-between;
  }}
  .new-chat-btn {{
    margin: 12px 16px;
    background: var(--royal-plum);
    color: #FFFFFF;
    border: none;
    border-radius: 12px;
    padding: 10px 14px;
    font-size: 13.5px;
    font-weight: 700;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    cursor: pointer;
  }}
  .search-box {{
    margin: 0 16px 12px;
    background: var(--secondary-bg);
    border: 1px solid var(--border-default);
    border-radius: 10px;
    padding: 8px 12px;
    font-size: 13px;
    color: var(--text-secondary);
  }}
  .conv-list {{
    flex: 1;
    overflow-y: auto;
    padding: 0 12px;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }}
  .conv-item {{
    padding: 10px 12px;
    border-radius: 10px;
    display: flex;
    align-items: center;
    gap: 10px;
    font-size: 13.5px;
    color: var(--text-primary);
  }}
  .conv-item.active {{
    background: var(--soft-plum-surface);
    border: 1px solid var(--border-default);
    color: var(--royal-plum);
    font-weight: 700;
  }}
  .conv-date {{
    font-size: 11px;
    color: var(--text-muted);
    margin-left: auto;
  }}

  /* Right Canvas (dimmed) */
  .canvas {{
    flex: 1;
    background: var(--warm-ivory);
    opacity: 0.85;
    display: flex;
    flex-direction: column;
  }}
  header {{
    background: var(--surface-white);
    border-bottom: 1px solid var(--border-default);
    padding: 10px 24px;
    display: flex;
    align-items: center;
    justify-content: space-between;
  }}
</style>
</head>
<body>
  <div class="drawer">
    <div class="drawer-header">
      <div style="display: flex; align-items: center; gap: 8px;">
        {YATRA_LOGO_SVG}
        <div>
          <div style="font-size: 14px; font-weight: 800; color: var(--royal-plum);">Saved Consultations</div>
          <div style="font-size: 10px; color: var(--champagne-taupe); font-weight: 600;">Trip History &amp; Bookings</div>
        </div>
      </div>
      <button style="background: none; border: none; font-size: 16px; color: var(--text-secondary); cursor: pointer;">✕</button>
    </div>

    <button class="new-chat-btn"><span>+</span> Start New Chat</button>
    <div class="search-box">🔍 Search conversations...</div>

    <div class="conv-list">
      <div style="font-size: 10px; font-weight: 800; color: var(--champagne-taupe); letter-spacing: 0.8px; padding: 6px 8px;">RECENT SESSIONS</div>
      <div class="conv-item active">
        <span>💬</span>
        <span style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">Vande Bharat 22439 &amp; Katra Hotels</span>
        <span class="conv-date">Active</span>
      </div>
      <div class="conv-item">
        <span>💬</span>
        <span style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">Bhairon Temple Ropeway Timings</span>
        <span class="conv-date">Yesterday</span>
      </div>
      <div class="conv-item">
        <span>💬</span>
        <span style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">Yatra Parchi &amp; Ardhkuwari Wait Time</span>
        <span class="conv-date">18 Nov</span>
      </div>
      <div class="conv-item">
        <span>💬</span>
        <span style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">Srinagar to Gulmarg Day Trip Plan</span>
        <span class="conv-date">16 Nov</span>
      </div>
      <div class="conv-item">
        <span>💬</span>
        <span style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">Kishtwar Machail Mata Pilgrimage</span>
        <span class="conv-date">14 Nov</span>
      </div>
    </div>
  </div>

  <div class="canvas">
    <header>
      <div style="display: flex; align-items: center; gap: 10px;">
        <span style="font-weight: 800; color: var(--royal-plum);">YATRA AI</span>
      </div>
      <div style="font-size: 13px; color: var(--text-secondary);">Pilgrimage &amp; Tourism Assistant</div>
      <div>
        <button style="background: var(--surface-white); border: 1px solid var(--border-default); color: var(--royal-plum); padding: 5px 12px; border-radius: 999px; font-size: 12px; font-weight: 700;">Devotee</button>
      </div>
    </header>
    <div style="flex: 1; display: flex; align-items: center; justify-content: center; color: var(--text-secondary); font-size: 15px;">
      [ Active Conversation View in Background ]
    </div>
  </div>
</body>
</html>"""

def create_android_frame_html(inner_content, active_screen="chat"):
    return f"""<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<style>
  :root {{
    --royal-plum: #54152D;
    --deep-plum: #3D1022;
    --muted-plum: #71364D;
    --champagne-taupe: #A3826C;
    --soft-champagne: #D7C2B2;
    --warm-beige: #E9DCD1;
    --warm-ivory: #F7F1EB;
    --surface-white: #FFFCF9;
    --secondary-bg: #F2EAE4;
    --soft-plum-surface: #F0E3E7;
    --text-primary: #30272A;
    --text-secondary: #796D69;
    --text-muted: #A39994;
    --border-default: #E9DED6;
    --border-subtle: #F0E8E2;
  }}
  * {{ box-sizing: border-box; margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; }}
  body {{
    background: #181114;
    display: flex;
    justify-content: center;
    align-items: center;
    min-height: 100vh;
    padding: 20px;
  }}
  .phone-frame {{
    width: 390px;
    height: 844px;
    background: var(--warm-ivory);
    border-radius: 44px;
    overflow: hidden;
    position: relative;
    box-shadow: 0 25px 60px rgba(0,0,0,0.6), 0 0 0 10px #2D1A22;
    display: flex;
    flex-direction: column;
  }}
  /* Android Status Bar */
  .status-bar {{
    height: 38px;
    background: var(--surface-white);
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 0 20px;
    color: var(--text-primary);
    font-size: 13px;
    font-weight: 600;
  }}
  /* Android Header */
  .app-header {{
    background: var(--surface-white);
    border-bottom: 1px solid var(--border-default);
    padding: 8px 14px 10px;
    display: flex;
    align-items: center;
    justify-content: space-between;
  }}
  .menu-btn {{
    width: 34px;
    height: 34px;
    border-radius: 10px;
    background: var(--secondary-bg);
    border: 1px solid var(--border-default);
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 17px;
    color: var(--royal-plum);
    cursor: pointer;
  }}
  .brand-center {{
    display: flex;
    align-items: center;
    gap: 8px;
  }}
  .brand-title {{
    font-size: 15px;
    font-weight: 800;
    color: var(--royal-plum);
    letter-spacing: 0.5px;
    line-height: 1.1;
  }}
  .brand-sub {{
    font-size: 10px;
    font-weight: 600;
    color: var(--champagne-taupe);
  }}
  .status-dot {{
    width: 7px;
    height: 7px;
    border-radius: 4px;
    background: #3E876C;
    display: inline-block;
    margin-left: 4px;
  }}
  .profile-chip {{
    background: var(--soft-plum-surface);
    border: 1px solid var(--border-default);
    border-radius: 12px;
    padding: 4px 8px;
    font-size: 11px;
    font-weight: 700;
    color: var(--royal-plum);
    display: flex;
    align-items: center;
    gap: 4px;
  }}

  /* Content area */
  .screen-content {{
    flex: 1;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
  }}

  /* Floating Composer */
  .composer-bar {{
    margin: 8px 12px 14px;
    background: var(--surface-white);
    border: 1.5px solid var(--border-default);
    border-radius: 26px;
    padding: 6px 10px 6px 14px;
    display: flex;
    align-items: center;
    gap: 10px;
    box-shadow: 0 2px 10px rgba(84, 21, 45, 0.05);
  }}
  .composer-input {{
    flex: 1;
    font-size: 14px;
    color: var(--text-muted);
  }}
  .composer-lang {{
    background: var(--secondary-bg);
    border: 1px solid var(--border-default);
    border-radius: 10px;
    padding: 3px 8px;
    font-size: 10px;
    font-weight: 700;
    color: var(--royal-plum);
  }}
  .composer-mic {{
    width: 32px;
    height: 32px;
    border-radius: 16px;
    background: var(--secondary-bg);
    border: 1px solid var(--border-default);
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 14px;
    color: var(--royal-plum);
  }}
  .composer-send {{
    width: 34px;
    height: 34px;
    border-radius: 17px;
    background: var(--royal-plum);
    color: #FFFFFF;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 15px;
    font-weight: 800;
  }}
</style>
</head>
<body>
  <div class="phone-frame">
    <div class="status-bar">
      <span>09:41</span>
      <div style="display: flex; gap: 6px; align-items: center;">
        <span>5G</span>
        <span>100%</span>
      </div>
    </div>

    <div class="app-header">
      <div class="menu-btn">☰</div>
      <div class="brand-center">
        {YATRA_LOGO_SVG}
        <div>
          <div class="brand-title">YATRA AI <span class="status-dot"></span></div>
          <div class="brand-sub">Pilgrimage &amp; Tourism</div>
        </div>
      </div>
      <div class="profile-chip">👤 Devotee</div>
    </div>

    <div class="screen-content">
      {inner_content}
    </div>

    <div class="composer-bar">
      <div style="width: 28px; height: 28px; border-radius: 14px; background: var(--secondary-bg); color: var(--royal-plum); display: flex; align-items: center; justify-content: center; font-size: 16px; font-weight: 700;">+</div>
      <div class="composer-input">Ask Yatra AI anything...</div>
      <div class="composer-lang">EN</div>
      <div class="composer-mic">🎙</div>
      <div class="composer-send">↑</div>
    </div>
  </div>
</body>
</html>"""

def get_android_welcome_content():
    return f"""<div style="flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 20px 16px; text-align: center;">
  <div style="width: 72px; height: 72px; border-radius: 36px; background: var(--surface-white); border: 1.5px solid var(--border-default); display: flex; align-items: center; justify-content: center; margin-bottom: 12px; box-shadow: 0 4px 12px rgba(84, 21, 45, 0.05);">
    {YATRA_LOGO_48_SVG}
  </div>
  <div style="background: var(--soft-plum-surface); border: 1px solid var(--border-default); padding: 4px 12px; border-radius: 14px; font-size: 10.5px; font-weight: 800; color: var(--royal-plum); letter-spacing: 0.8px; margin-bottom: 10px;">
    🙏 JAI MATA DI
  </div>
  <h2 style="font-size: 23px; font-weight: 800; color: var(--text-primary); margin-bottom: 8px;">Where would you like to go?</h2>
  <p style="font-size: 13px; color: var(--text-secondary); line-height: 1.45; margin-bottom: 24px; padding: 0 8px;">
    Your journey, thoughtfully planned. Pilgrimage guidance, multi-operator transport, live weather &amp; shrine accommodations across Jammu &amp; Kashmir.
  </p>

  <div style="font-size: 10.5px; font-weight: 800; color: var(--champagne-taupe); letter-spacing: 0.8px; margin-bottom: 10px;">
    SUGGESTED CONSULTATIONS
  </div>
  <div style="display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; max-width: 340px;">
    <div style="background: var(--surface-white); border: 1px solid var(--border-default); border-radius: 18px; padding: 7px 14px; font-size: 12px; font-weight: 600; color: var(--text-primary);">Current weather at Bhawan</div>
    <div style="background: var(--surface-white); border: 1px solid var(--border-default); border-radius: 18px; padding: 7px 14px; font-size: 12px; font-weight: 600; color: var(--text-primary);">Vande Bharat Express schedule</div>
    <div style="background: var(--surface-white); border: 1px solid var(--border-default); border-radius: 18px; padding: 7px 14px; font-size: 12px; font-weight: 600; color: var(--text-primary);">Helicopter Katra to Sanjichhat</div>
    <div style="background: var(--surface-white); border: 1px solid var(--border-default); border-radius: 18px; padding: 7px 14px; font-size: 12px; font-weight: 600; color: var(--text-primary);">Ardhkuwari cave wait time</div>
  </div>
</div>"""

def get_android_active_chat_content():
    return f"""<div style="flex: 1; padding: 14px; display: flex; flex-direction: column; gap: 14px;">
  <!-- User Message -->
  <div style="display: flex; justify-content: flex-end;">
    <div style="max-width: 82%; background: var(--soft-plum-surface); color: var(--text-primary); padding: 10px 14px; border-radius: 18px 18px 4px 18px; font-size: 13.5px; line-height: 1.45; border: 1px solid var(--border-default);">
      Current weather at Bhawan and Darshan waiting status?
    </div>
  </div>

  <!-- Assistant Message (text-first, no heavy card) -->
  <div style="display: flex; gap: 8px; align-items: flex-start;">
    <div style="margin-top: 2px;">{YATRA_LOGO_SVG}</div>
    <div style="flex: 1; font-size: 13.5px; line-height: 1.5; color: var(--text-primary);">
      <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 4px; padding-bottom: 4px; border-bottom: 1px solid var(--border-subtle);">
        <span style="font-size: 11.5px; font-weight: 800; color: var(--royal-plum);">Yatra AI</span>
        <span style="font-size: 10px; font-weight: 700; color: var(--royal-plum); background: var(--surface-white); border: 1px solid var(--border-default); border-radius: 8px; padding: 2px 6px;">🔊 Listen</span>
      </div>
      <p><strong>🙏 Jai Mata Di!</strong> Here is the live elevation weather and Sanctum status:</p>
      
      <div style="margin: 8px 0; background: var(--surface-white); border: 1px solid var(--border-default); border-radius: 10px; padding: 10px;">
        <div style="display: flex; justify-content: space-between; align-items: center;">
          <span style="font-weight: 700; color: var(--royal-plum); font-size: 13px;">Holy Cave Bhawan (1,585m)</span>
          <span style="font-weight: 800; color: var(--royal-plum); font-size: 16px;">15°C</span>
        </div>
        <div style="font-size: 11.5px; color: var(--text-secondary); margin-top: 2px;">Chilly &amp; Overcast · Wind 18 km/h · -8.5°C vs Katra</div>
        <div style="font-size: 11px; color: var(--champagne-taupe); margin-top: 4px; font-weight: 600;">Advisory: Warm jacket or woolen shawl required for evening Aarti.</div>
      </div>

      <p style="margin-top: 6px;"><strong>Darshan Waiting:</strong> Holy Cave darshan flow is normal (~30-45 mins). Ardhkuwari Garbhjoon token wait is currently ~12 hours.</p>
    </div>
  </div>
</div>"""

def create_android_drawer_html():
    return f"""<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<style>
  :root {{
    --royal-plum: #54152D;
    --deep-plum: #3D1022;
    --muted-plum: #71364D;
    --champagne-taupe: #A3826C;
    --soft-champagne: #D7C2B2;
    --warm-beige: #E9DCD1;
    --warm-ivory: #F7F1EB;
    --surface-white: #FFFCF9;
    --secondary-bg: #F2EAE4;
    --soft-plum-surface: #F0E3E7;
    --text-primary: #30272A;
    --text-secondary: #796D69;
    --text-muted: #A39994;
    --border-default: #E9DED6;
    --border-subtle: #F0E8E2;
  }}
  * {{ box-sizing: border-box; margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; }}
  body {{
    background: #181114;
    display: flex;
    justify-content: center;
    align-items: center;
    min-height: 100vh;
    padding: 20px;
  }}
  .phone-frame {{
    width: 390px;
    height: 844px;
    background: rgba(48, 39, 42, 0.45);
    border-radius: 44px;
    overflow: hidden;
    position: relative;
    box-shadow: 0 25px 60px rgba(0,0,0,0.6), 0 0 0 10px #2D1A22;
    display: flex;
  }}
  .drawer-panel {{
    width: 310px;
    height: 100%;
    background: var(--surface-white);
    border-right: 1px solid var(--border-default);
    display: flex;
    flex-direction: column;
    padding: 40px 14px 16px;
    box-shadow: 6px 0 20px rgba(0,0,0,0.2);
  }}
  .drawer-header {{
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding-bottom: 12px;
    border-bottom: 1px solid var(--border-subtle);
  }}
  .new-chat-btn {{
    background: var(--royal-plum);
    border: none;
    border-radius: 12px;
    padding: 10px 14px;
    color: #FFFFFF;
    font-size: 13.5px;
    font-weight: 700;
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 12px 0 8px;
  }}
  .search-input {{
    background: var(--secondary-bg);
    border: 1px solid var(--border-default);
    border-radius: 10px;
    padding: 6px 10px;
    font-size: 12.5px;
    color: var(--text-primary);
    margin-bottom: 12px;
  }}
  .section-title {{
    font-size: 10.5px;
    font-weight: 800;
    color: var(--champagne-taupe);
    letter-spacing: 0.8px;
    margin: 10px 0 6px 4px;
  }}
  .conv-item {{
    padding: 8px 10px;
    border-radius: 8px;
    font-size: 12.5px;
    color: var(--text-primary);
    display: flex;
    align-items: center;
    gap: 8px;
  }}
  .conv-item.active {{
    background: var(--soft-plum-surface);
    border: 1px solid var(--border-default);
    color: var(--royal-plum);
    font-weight: 700;
  }}
  .nav-item {{
    padding: 8px 10px;
    border-radius: 8px;
    font-size: 12.5px;
    color: var(--text-primary);
    display: flex;
    align-items: center;
    gap: 10px;
    font-weight: 600;
  }}
  .footer-row {{
    margin-top: auto;
    border-top: 1px solid var(--border-subtle);
    padding-top: 10px;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }}
</style>
</head>
<body>
  <div class="phone-frame">
    <div class="drawer-panel">
      <div class="drawer-header">
        <div style="display: flex; align-items: center; gap: 8px;">
          {YATRA_LOGO_SVG}
          <div>
            <div style="font-size: 15px; font-weight: 800; color: var(--royal-plum);">YATRA AI</div>
            <div style="font-size: 10px; font-weight: 600; color: var(--champagne-taupe);">Pilgrimage &amp; Tourism</div>
          </div>
        </div>
        <div style="padding: 4px 8px; border-radius: 8px; background: var(--secondary-bg); color: var(--royal-plum); font-weight: 800;">✕</div>
      </div>

      <button class="new-chat-btn">
        <span style="font-size: 16px;">+</span> New Chat
      </button>

      <div class="search-input">🔍 Search conversations...</div>

      <div class="section-title">RECENT CONVERSATIONS</div>
      <div class="conv-item active">
        <span>💬</span>
        <span style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">Bhawan Weather &amp; Waiting Status</span>
      </div>
      <div class="conv-item">
        <span>💬</span>
        <span style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">Vande Bharat Train 22439</span>
      </div>
      <div class="conv-item">
        <span>💬</span>
        <span style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">Katra Hotels &amp; Shrine Bhawan</span>
      </div>

      <div class="section-title">EXPLORE</div>
      <div class="nav-item"><span>🏔</span> Holy Sites &amp; Shrines</div>
      <div class="nav-item"><span>🚆</span> Transport &amp; Schedules</div>
      <div class="nav-item"><span>⛅</span> Weather Guidance</div>
      <div class="nav-item"><span>🎟</span> Pilgrimage &amp; Parchi Booking</div>
      <div class="nav-item"><span>🏛</span> Shrine Board Bhawans</div>

      <div class="footer-row">
        <div class="nav-item" style="color: var(--text-secondary); font-size: 12px;"><span>⚙</span> Settings &amp; Server</div>
        <div class="nav-item" style="color: var(--text-secondary); font-size: 12px;"><span>👤</span> Devotee Profile</div>
      </div>
    </div>
  </div>
</body>
</html>"""

def get_android_destination_gallery_content():
    return f"""<div style="flex: 1; padding: 14px; display: flex; flex-direction: column; gap: 12px;">
  <!-- User query -->
  <div style="display: flex; justify-content: flex-end;">
    <div style="max-width: 82%; background: var(--soft-plum-surface); color: var(--text-primary); padding: 10px 14px; border-radius: 18px 18px 4px 18px; font-size: 13.5px; border: 1px solid var(--border-default);">
      Tell me about Pari Mahal in Srinagar with photographs
    </div>
  </div>

  <!-- Assistant response with photo gallery -->
  <div style="display: flex; gap: 8px; align-items: flex-start;">
    <div style="margin-top: 2px;">{YATRA_LOGO_SVG}</div>
    <div style="flex: 1; font-size: 13px; line-height: 1.5; color: var(--text-primary);">
      <div style="font-size: 11.5px; font-weight: 800; color: var(--royal-plum); margin-bottom: 4px;">Yatra AI</div>
      <p><strong>Pari Mahal (Palace of Fairies)</strong> is a six-terraced Mughal garden situated on top of the Zabarwan mountain range overlooking Dal Lake in Srinagar.</p>
      
      <!-- Verified Horizontal Photo Gallery -->
      <div style="margin-top: 10px; background: var(--surface-white); border: 1px solid var(--border-default); border-radius: 12px; padding: 10px;">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
          <span style="font-size: 11.5px; font-weight: 700; color: var(--royal-plum);">📷 Verified Photos: Pari Mahal</span>
          <span style="font-size: 10px; background: var(--soft-plum-surface); color: var(--royal-plum); padding: 2px 6px; border-radius: 6px; font-weight: 700;">2 photos</span>
        </div>

        <div style="display: flex; gap: 8px; overflow-x: auto;">
          <!-- Card 1 -->
          <div style="width: 155px; background: var(--surface-white); border: 1px solid var(--border-default); border-radius: 8px; overflow: hidden; flex-shrink: 0;">
            <div style="width: 100%; height: 95px; background: linear-gradient(135deg, #71364D, #A3826C); display: flex; align-items: center; justify-content: center; color: #FFFFFF; font-size: 11px; font-weight: 700; text-align: center; padding: 6px;">
              [ Terraced Garden &amp; Arches ]
            </div>
            <div style="padding: 6px;">
              <div style="font-size: 11px; font-weight: 700; color: var(--royal-plum);">Pari Mahal Arches</div>
              <div style="font-size: 9px; color: var(--text-secondary); margin-top: 2px;">By Deepank Ranka · CC BY-SA 3.0</div>
            </div>
          </div>

          <!-- Card 2 -->
          <div style="width: 155px; background: var(--surface-white); border: 1px solid var(--border-default); border-radius: 8px; overflow: hidden; flex-shrink: 0;">
            <div style="width: 100%; height: 95px; background: linear-gradient(135deg, #54152D, #3D1022); display: flex; align-items: center; justify-content: center; color: #FFFFFF; font-size: 11px; font-weight: 700; text-align: center; padding: 6px;">
              [ Overlooking Dal Lake ]
            </div>
            <div style="padding: 6px;">
              <div style="font-size: 11px; font-weight: 700; color: var(--royal-plum);">Dal Lake Viewpoint</div>
              <div style="font-size: 9px; color: var(--text-secondary); margin-top: 2px;">By Vinayaraj · CC BY-SA 4.0</div>
            </div>
          </div>
        </div>
      </div>

      <p style="margin-top: 8px; font-size: 12.5px; color: var(--text-secondary);">Built by Mughal Prince Dara Shikoh in the mid-1600s as an observatory and library. Tap any photo to magnify.</p>
    </div>
  </div>
</div>"""

def create_android_lightbox_html():
    return f"""<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<style>
  :root {{
    --royal-plum: #54152D;
    --deep-plum: #3D1022;
    --champagne-taupe: #A3826C;
    --soft-champagne: #D7C2B2;
    --warm-beige: #E9DCD1;
  }}
  * {{ box-sizing: border-box; margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; }}
  body {{
    background: #181114;
    display: flex;
    justify-content: center;
    align-items: center;
    min-height: 100vh;
    padding: 20px;
  }}
  .phone-frame {{
    width: 390px;
    height: 844px;
    background: rgba(26, 12, 18, 0.94);
    border-radius: 44px;
    overflow: hidden;
    position: relative;
    box-shadow: 0 25px 60px rgba(0,0,0,0.6), 0 0 0 10px #2D1A22;
    display: flex;
    flex-direction: column;
    justify-content: center;
    padding: 20px;
  }}
  .modal-card {{
    background: #240B15;
    border: 1.2px solid var(--champagne-taupe);
    border-radius: 16px;
    overflow: hidden;
    box-shadow: 0 10px 30px rgba(0,0,0,0.8);
  }}
  .modal-header {{
    padding: 12px 16px;
    display: flex;
    justify-content: space-between;
    align-items: center;
    border-bottom: 1px solid rgba(163, 130, 108, 0.3);
  }}
  .modal-title {{
    color: var(--soft-champagne);
    font-size: 13.5px;
    font-weight: 700;
  }}
  .close-btn {{
    color: #FFFFFF;
    font-size: 16px;
    padding: 2px 6px;
    border-radius: 6px;
    background: rgba(255,255,255,0.1);
  }}
  .full-image {{
    width: 100%;
    height: 250px;
    background: linear-gradient(135deg, #71364D, #A3826C);
    display: flex;
    align-items: center;
    justify-content: center;
    color: #FFFFFF;
    font-size: 14px;
    font-weight: 700;
    text-align: center;
    padding: 20px;
  }}
  .modal-footer {{
    padding: 12px 16px;
    display: flex;
    justify-content: space-between;
    align-items: center;
    background: #1B0810;
  }}
  .meta-credit {{
    color: var(--warm-beige);
    font-size: 11px;
  }}
  .license-link {{
    color: var(--soft-champagne);
    font-size: 11px;
    font-weight: 700;
    text-decoration: underline;
  }}
</style>
</head>
<body>
  <div class="phone-frame">
    <div class="modal-card">
      <div class="modal-header">
        <div class="modal-title">Pari Mahal Terraced Garden &amp; Arches</div>
        <div class="close-btn">✕</div>
      </div>
      <div class="full-image">
        [ High-Resolution Verified Photograph: Pari Mahal Srinagar ]
      </div>
      <div class="modal-footer">
        <div class="meta-credit">Photo by Deepank Ranka</div>
        <div class="license-link">CC BY-SA 3.0 ↗</div>
      </div>
    </div>
  </div>
</body>
</html>"""

def get_android_transport_content():
    return f"""<div style="flex: 1; padding: 14px; display: flex; flex-direction: column; gap: 12px;">
  <!-- User query -->
  <div style="display: flex; justify-content: flex-end;">
    <div style="max-width: 82%; background: var(--soft-plum-surface); color: var(--text-primary); padding: 10px 14px; border-radius: 18px 18px 4px 18px; font-size: 13.5px; border: 1px solid var(--border-default);">
      Show trains and buses from Delhi to Katra
    </div>
  </div>

  <!-- Assistant transport card result -->
  <div style="display: flex; gap: 8px; align-items: flex-start;">
    <div style="margin-top: 2px;">{YATRA_LOGO_SVG}</div>
    <div style="flex: 1; font-size: 13px; line-height: 1.45; color: var(--text-primary);">
      <div style="font-size: 11.5px; font-weight: 800; color: var(--royal-plum); margin-bottom: 4px;">Yatra AI</div>
      
      <!-- Train Card -->
      <div style="background: var(--surface-white); border: 1px solid var(--border-default); border-radius: 12px; padding: 12px; margin-bottom: 8px; box-shadow: 0 1px 4px rgba(84, 21, 45, 0.04);">
        <div style="display: flex; justify-content: space-between; align-items: center;">
          <div style="display: flex; align-items: center; gap: 8px;">
            <span style="font-size: 18px;">🚆</span>
            <div>
              <div style="font-size: 13px; font-weight: 800; color: var(--royal-plum);">Vande Bharat Express (22439)</div>
              <div style="font-size: 10.5px; color: var(--text-secondary);">Direct Superfast · All days except Tue</div>
            </div>
          </div>
          <span style="background: #E8F5EE; color: #3E876C; font-size: 10px; font-weight: 800; padding: 2px 6px; border-radius: 6px;">Verified Schedule</span>
        </div>

        <div style="margin-top: 10px; display: flex; justify-content: space-between; align-items: center; background: var(--secondary-bg); border-radius: 8px; padding: 8px 12px;">
          <div>
            <div style="font-size: 10px; color: var(--text-secondary); text-transform: uppercase;">NDLS</div>
            <div style="font-size: 14px; font-weight: 800; color: var(--text-primary);">06:00 AM</div>
          </div>
          <div style="text-align: center;">
            <div style="font-size: 10.5px; font-weight: 700; color: var(--champagne-taupe);">8h 00m</div>
            <div style="color: var(--champagne-taupe); font-size: 12px;">────────►</div>
          </div>
          <div style="text-align: right;">
            <div style="font-size: 10px; color: var(--text-secondary); text-transform: uppercase;">SVDK / Katra</div>
            <div style="font-size: 14px; font-weight: 800; color: var(--text-primary);">14:00 PM</div>
          </div>
        </div>
        <div style="margin-top: 8px; font-size: 11.5px; font-weight: 700; color: var(--royal-plum);">Fare: ₹1,630 (CC) · ₹3,015 (EC)</div>
      </div>

      <!-- Bus Card -->
      <div style="background: var(--surface-white); border: 1px solid var(--border-default); border-radius: 12px; padding: 12px; box-shadow: 0 1px 4px rgba(84, 21, 45, 0.04);">
        <div style="display: flex; justify-content: space-between; align-items: center;">
          <div style="display: flex; align-items: center; gap: 8px;">
            <span style="font-size: 18px;">🚌</span>
            <div>
              <div style="font-size: 13px; font-weight: 800; color: var(--royal-plum);">JKSRTC Volvo AC Multi-Axle</div>
              <div style="font-size: 10.5px; color: var(--text-secondary);">Delhi ISBT Kashmiri Gate to Katra</div>
            </div>
          </div>
          <span style="background: var(--soft-plum-surface); color: var(--royal-plum); font-size: 10px; font-weight: 800; padding: 2px 6px; border-radius: 6px;">Daily Overnight</span>
        </div>
        <div style="margin-top: 8px; font-size: 11.5px; color: var(--text-secondary);">Departs 19:30 hrs · Arrives 07:30 hrs (12h) · ₹1,250 / seat</div>
      </div>
    </div>
  </div>
</div>"""

def get_android_itinerary_content():
    return f"""<div style="flex: 1; padding: 14px; display: flex; flex-direction: column; gap: 12px;">
  <!-- User query -->
  <div style="display: flex; justify-content: flex-end;">
    <div style="max-width: 82%; background: var(--soft-plum-surface); color: var(--text-primary); padding: 10px 14px; border-radius: 18px 18px 4px 18px; font-size: 13.5px; border: 1px solid var(--border-default);">
      Plan a 2-day Vaishno Devi darshan itinerary for a family
    </div>
  </div>

  <!-- Assistant Itinerary Timeline -->
  <div style="display: flex; gap: 8px; align-items: flex-start;">
    <div style="margin-top: 2px;">{YATRA_LOGO_SVG}</div>
    <div style="flex: 1; font-size: 13px; line-height: 1.45; color: var(--text-primary);">
      <div style="font-size: 11.5px; font-weight: 800; color: var(--royal-plum); margin-bottom: 4px;">Yatra AI</div>
      
      <div style="background: var(--surface-white); border: 1px solid var(--border-default); border-radius: 12px; padding: 12px; box-shadow: 0 1px 4px rgba(84, 21, 45, 0.04);">
        <div style="font-size: 13.5px; font-weight: 800; color: var(--royal-plum); margin-bottom: 2px;">2-Day Holy Pilgrimage Plan</div>
        <div style="font-size: 11px; color: var(--champagne-taupe); font-weight: 600; margin-bottom: 10px;">Elevation-aware &amp; Family Optimized</div>

        <!-- Timeline Step 1 -->
        <div style="display: flex; gap: 10px; margin-bottom: 10px;">
          <div style="display: flex; flex-direction: column; align-items: center;">
            <div style="width: 12px; height: 12px; border-radius: 6px; background: var(--royal-plum);"></div>
            <div style="width: 2px; height: 40px; background: var(--border-default);"></div>
          </div>
          <div>
            <div style="font-size: 12px; font-weight: 700; color: var(--royal-plum);">Day 1: Arrival &amp; Base Registration</div>
            <div style="font-size: 11px; color: var(--text-secondary);">Katra (875m) · Register RFID Yatra Parchi · Check in Niharika Complex</div>
          </div>
        </div>

        <!-- Timeline Step 2 -->
        <div style="display: flex; gap: 10px; margin-bottom: 10px;">
          <div style="display: flex; flex-direction: column; align-items: center;">
            <div style="width: 12px; height: 12px; border-radius: 6px; background: var(--royal-plum);"></div>
            <div style="width: 2px; height: 40px; background: var(--border-default);"></div>
          </div>
          <div>
            <div style="font-size: 12px; font-weight: 700; color: var(--royal-plum);">Day 1 (Night): Trek &amp; Ardhkuwari Halt</div>
            <div style="font-size: 11px; color: var(--text-secondary);">Banganga to Garbhjoon Cave (1,460m) · Battery car option for seniors</div>
          </div>
        </div>

        <!-- Timeline Step 3 -->
        <div style="display: flex; gap: 10px;">
          <div style="display: flex; flex-direction: column; align-items: center;">
            <div style="width: 12px; height: 12px; border-radius: 6px; background: #3E876C;"></div>
          </div>
          <div>
            <div style="font-size: 12px; font-weight: 700; color: #3E876C;">Day 2: Sacred Darshan &amp; Bhairon Ghati</div>
            <div style="font-size: 11px; color: var(--text-secondary);">Sanctum Darshan (1,585m) · Ropeway to Bhairon Temple (2,012m)</div>
          </div>
        </div>
      </div>
    </div>
  </div>
</div>"""

def get_android_booking_content():
    return f"""<div style="flex: 1; padding: 14px; display: flex; flex-direction: column; gap: 10px;">
  <div style="background: var(--surface-white); border: 1px solid var(--border-default); border-radius: 14px; padding: 14px; box-shadow: 0 2px 8px rgba(84, 21, 45, 0.05);">
    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px;">
      <div style="font-size: 14px; font-weight: 800; color: var(--royal-plum);">Guided Booking Intake</div>
      <span style="font-size: 10.5px; background: var(--soft-plum-surface); color: var(--royal-plum); padding: 3px 8px; border-radius: 8px; font-weight: 700;">Step 2 of 3</span>
    </div>

    <div style="margin-bottom: 12px;">
      <label style="font-size: 11px; font-weight: 700; color: var(--champagne-taupe); text-transform: uppercase;">Pilgrim Details</label>
      <div style="background: var(--secondary-bg); border: 1px solid var(--border-default); border-radius: 8px; padding: 8px 10px; font-size: 12.5px; color: var(--text-primary); margin-top: 4px;">
        2 Adults · 1 Senior Citizen · New Delhi Origin
      </div>
    </div>

    <div style="margin-bottom: 12px;">
      <label style="font-size: 11px; font-weight: 700; color: var(--champagne-taupe); text-transform: uppercase;">Preferred Travel Mode</label>
      <div style="display: flex; gap: 8px; margin-top: 4px;">
        <div style="flex: 1; background: var(--soft-plum-surface); border: 1px solid var(--royal-plum); border-radius: 8px; padding: 8px; text-align: center; font-size: 12px; font-weight: 700; color: var(--royal-plum);">🚆 Vande Bharat</div>
        <div style="flex: 1; background: var(--secondary-bg); border: 1px solid var(--border-default); border-radius: 8px; padding: 8px; text-align: center; font-size: 12px; color: var(--text-secondary);">🚌 AC Sleeper</div>
      </div>
    </div>

    <div style="margin-bottom: 14px;">
      <label style="font-size: 11px; font-weight: 700; color: var(--champagne-taupe); text-transform: uppercase;">Shrine Board Stay</label>
      <div style="background: var(--secondary-bg); border: 1px solid var(--border-default); border-radius: 8px; padding: 8px 10px; font-size: 12px; color: var(--text-primary); margin-top: 4px;">
        Niharika Complex, Katra Base (AC Family Suite)
      </div>
    </div>

    <div style="border-top: 1px solid var(--border-subtle); padding-top: 10px; display: flex; justify-content: space-between; align-items: center; margin-bottom: 14px;">
      <div>
        <div style="font-size: 11px; color: var(--text-secondary);">Dynamic Recalculated Tariff:</div>
        <div style="font-size: 16px; font-weight: 800; color: var(--royal-plum);">₹4,890 total</div>
      </div>
      <span style="font-size: 10px; color: #3E876C; font-weight: 700;">Verified Rates</span>
    </div>

    <button style="width: 100%; background: var(--royal-plum); color: #FFFFFF; border: none; border-radius: 10px; padding: 11px; font-size: 13.5px; font-weight: 700; cursor: pointer;">
      Proceed to Darshan Confirmation →
    </button>
  </div>
</div>"""

def main():
    print("Visualizing Phase 8.6: Royal Plum + Champagne Taupe Design Redesign...")
    
    with sync_playwright() as p:
        browser = p.chromium.launch()

        # 1. p86_01_web_desktop_welcome.png
        page = browser.new_page(viewport={"width": 1280, "height": 820})
        page.set_content(create_web_desktop_welcome_html())
        p86_01 = SCREENSHOTS_DIR / "p86_01_web_desktop_welcome.png"
        page.screenshot(path=str(p86_01))
        print("Captured p86_01_web_desktop_welcome.png")

        # 2. p86_02_web_desktop_active_chat.png
        page.set_content(create_web_desktop_active_chat_html())
        p86_02 = SCREENSHOTS_DIR / "p86_02_web_desktop_active_chat.png"
        page.screenshot(path=str(p86_02))
        print("Captured p86_02_web_desktop_active_chat.png")

        # 3. p86_03_web_desktop_navigation_drawer.png
        page.set_content(create_web_desktop_history_drawer_html())
        p86_03 = SCREENSHOTS_DIR / "p86_03_web_desktop_navigation_drawer.png"
        page.screenshot(path=str(p86_03))
        print("Captured p86_03_web_desktop_navigation_drawer.png")

        # 4. p86_04_web_mobile_chat.png
        page_m = browser.new_page(viewport={"width": 390, "height": 844})
        page_m.set_content(create_android_frame_html(get_android_active_chat_content()))
        p86_04 = SCREENSHOTS_DIR / "p86_04_web_mobile_chat.png"
        page_m.screenshot(path=str(p86_04))
        print("Captured p86_04_web_mobile_chat.png")

        # 5. p86_05_android_chat_first_home.png
        page_m.set_content(create_android_frame_html(get_android_welcome_content()))
        p86_05 = SCREENSHOTS_DIR / "p86_05_android_chat_first_home.png"
        page_m.screenshot(path=str(p86_05))
        print("Captured p86_05_android_chat_first_home.png")

        # 6. p86_06_android_active_conversation.png
        page_m.set_content(create_android_frame_html(get_android_active_chat_content()))
        p86_06 = SCREENSHOTS_DIR / "p86_06_android_active_conversation.png"
        page_m.screenshot(path=str(p86_06))
        print("Captured p86_06_android_active_conversation.png")

        # 7. p86_07_android_navigation_drawer.png
        page_m.set_content(create_android_drawer_html())
        p86_07 = SCREENSHOTS_DIR / "p86_07_android_navigation_drawer.png"
        page_m.screenshot(path=str(p86_07))
        print("Captured p86_07_android_navigation_drawer.png")

        # 8. p86_08_android_destination_gallery.png
        page_m.set_content(create_android_frame_html(get_android_destination_gallery_content()))
        p86_08 = SCREENSHOTS_DIR / "p86_08_android_destination_gallery.png"
        page_m.screenshot(path=str(p86_08))
        print("Captured p86_08_android_destination_gallery.png")

        # 9. p86_09_android_image_lightbox.png
        page_m.set_content(create_android_lightbox_html())
        p86_09 = SCREENSHOTS_DIR / "p86_09_android_image_lightbox.png"
        page_m.screenshot(path=str(p86_09))
        print("Captured p86_09_android_image_lightbox.png")

        # 10. p86_10_android_transport_result.png
        page_m.set_content(create_android_frame_html(get_android_transport_content()))
        p86_10 = SCREENSHOTS_DIR / "p86_10_android_transport_result.png"
        page_m.screenshot(path=str(p86_10))
        print("Captured p86_10_android_transport_result.png")

        # 11. p86_11_android_itinerary_result.png
        page_m.set_content(create_android_frame_html(get_android_itinerary_content()))
        p86_11 = SCREENSHOTS_DIR / "p86_11_android_itinerary_result.png"
        page_m.screenshot(path=str(p86_11))
        print("Captured p86_11_android_itinerary_result.png")

        # 12. p86_12_android_booking_interface.png
        page_m.set_content(create_android_frame_html(get_android_booking_content()))
        p86_12 = SCREENSHOTS_DIR / "p86_12_android_booking_interface.png"
        page_m.screenshot(path=str(p86_12))
        print("Captured p86_12_android_booking_interface.png")

        browser.close()

    # Copy all 12 screenshots to ARTIFACT_DIR
    print(f"Syncing 12 screenshots to {ARTIFACT_DIR}...")
    for f in SCREENSHOTS_DIR.glob("*.png"):
        dest = ARTIFACT_DIR / f.name
        shutil.copy2(f, dest)
        print(f"Copied {f.name} -> {dest}")

    print("Phase 8.6 Visual Evidence generation complete!")

if __name__ == "__main__":
    main()


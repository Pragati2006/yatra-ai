"""
scripts/visualize_android_redesign.py
Renders high-fidelity visual UI screenshots of the Phase 8.4 Redesigned Android Application:
1. ui_phase8_4_01_android_chat_first_home.png: Simplified Chat-First Home Screen
2. ui_phase8_4_02_android_open_drawer.png: Collapsible Navigation Drawer Opened
3. ui_phase8_4_03_android_active_conversation.png: Active Conversational State
"""

import shutil
from pathlib import Path
from playwright.sync_api import sync_playwright

REPO_ROOT = Path(__file__).resolve().parent.parent
SCREENSHOTS_DIR = REPO_ROOT / "docs" / "screenshots"
SCREENSHOTS_DIR.mkdir(parents=True, exist_ok=True)
ARTIFACT_DIR = Path("C:/Users/praga/.gemini/antigravity/brain/6527268e-ecec-4f55-bfcd-c56bb15ac7fa")

HTML_CONTENT = """<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
  <title>Yatra AI Android Redesign Preview</title>
  <style>
    * {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
      -webkit-font-smoothing: antialiased;
    }
    body {
      background-color: #2D3748;
      display: flex;
      justify-content: center;
      align-items: center;
      min-height: 100vh;
      padding: 20px;
    }
    .phone-frame {
      width: 390px;
      height: 844px;
      background-color: #FAF7F0;
      border-radius: 44px;
      overflow: hidden;
      position: relative;
      box-shadow: 0 25px 60px rgba(0,0,0,0.4), 0 0 0 10px #1A202C;
      display: flex;
      flex-direction: column;
    }
    /* Status bar */
    .status-bar {
      height: 38px;
      background-color: #71152C;
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 0 22px;
      color: #FFFFFF;
      font-size: 13px;
      font-weight: 600;
      z-index: 50;
    }
    .status-icons {
      display: flex;
      gap: 6px;
      align-items: center;
    }
    /* Minimal Header */
    .app-header {
      background-color: #71152C;
      border-bottom: 1.5px solid #D8C7A0;
      padding: 8px 14px 10px 14px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      z-index: 40;
    }
    .nav-btn {
      width: 36px;
      height: 36px;
      border-radius: 10px;
      background-color: #4E0B1B;
      border: 1px solid rgba(216, 199, 160, 0.45);
      display: flex;
      align-items: center;
      justify-content: center;
      color: #D4AF37;
      cursor: pointer;
    }
    .brand-row {
      display: flex;
      align-items: center;
      gap: 10px;
      flex: 1;
      margin-left: 10px;
    }
    .logo-badge {
      width: 32px;
      height: 32px;
      border-radius: 16px;
      background: radial-gradient(circle, #D4AF37 0%, #C18A00 100%);
      display: flex;
      align-items: center;
      justify-content: center;
      color: #4E0B1B;
      font-size: 17px;
      font-weight: 900;
      box-shadow: 0 2px 6px rgba(0,0,0,0.2);
    }
    .title-box {
      display: flex;
      flex-direction: column;
    }
    .title-line {
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .app-title {
      color: #FFFFFF;
      font-size: 15.5px;
      font-weight: 800;
      letter-spacing: 0.5px;
    }
    .status-dot {
      width: 7px;
      height: 7px;
      border-radius: 4px;
      background-color: #10B981;
    }
    .app-subtitle {
      color: #F5EFE6;
      font-size: 10px;
      font-weight: 600;
      letter-spacing: 0.2px;
    }
    .devotee-chip {
      display: flex;
      align-items: center;
      gap: 5px;
      background-color: #F5EFE6;
      border: 1px solid #D8C7A0;
      border-radius: 12px;
      padding: 4px 8px;
      color: #71152C;
      font-size: 11px;
      font-weight: 700;
      cursor: pointer;
    }

    /* Main Container */
    .main-body {
      flex: 1;
      display: flex;
      flex-direction: column;
      overflow-y: auto;
      position: relative;
    }

    /* Welcome Hero View */
    .welcome-hero {
      flex: 1;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      padding: 24px 20px;
      text-align: center;
    }
    .hero-emblem {
      width: 76px;
      height: 76px;
      border-radius: 38px;
      background: #F5EFE6;
      border: 1.5px solid #D8C7A0;
      display: flex;
      align-items: center;
      justify-content: center;
      margin-bottom: 14px;
      box-shadow: 0 4px 14px rgba(113, 21, 44, 0.12);
    }
    .hero-emblem-inner {
      width: 52px;
      height: 52px;
      border-radius: 26px;
      background: radial-gradient(circle, #D4AF37 0%, #C18A00 100%);
      display: flex;
      align-items: center;
      justify-content: center;
      color: #4E0B1B;
      font-size: 26px;
      font-weight: 900;
    }
    .greeting-badge {
      background-color: #F6EBEB;
      border: 1px solid rgba(113, 21, 44, 0.2);
      border-radius: 12px;
      padding: 4px 12px;
      color: #71152C;
      font-size: 11px;
      font-weight: 800;
      letter-spacing: 0.6px;
      margin-bottom: 10px;
    }
    .welcome-prompt {
      font-size: 24px;
      font-weight: 800;
      color: #302329;
      line-height: 1.25;
      margin-bottom: 10px;
      letter-spacing: 0.2px;
    }
    .welcome-desc {
      font-size: 13px;
      color: #65575B;
      line-height: 1.45;
      max-width: 320px;
      margin-bottom: 24px;
    }
    .suggestions-header {
      font-size: 10.5px;
      font-weight: 800;
      color: #805900;
      letter-spacing: 0.8px;
      margin-bottom: 10px;
    }
    .pills-grid {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: 8px;
      max-width: 350px;
    }
    .pill {
      background-color: #FFFFFF;
      border: 1px solid #D8C7A0;
      border-radius: 18px;
      padding: 8px 14px;
      font-size: 12.5px;
      font-weight: 600;
      color: #302329;
      box-shadow: 0 1px 3px rgba(0,0,0,0.05);
      cursor: pointer;
    }

    /* Fixed Bottom Composer */
    .composer-bar {
      padding: 10px 14px 18px 14px;
      background-color: #FAF7F0;
      border-top: 1px solid rgba(216, 199, 160, 0.3);
      display: flex;
      align-items: center;
      gap: 8px;
      z-index: 40;
    }
    .input-pill {
      flex: 1;
      height: 48px;
      background-color: #FFFFFF;
      border: 1px solid #D8C7A0;
      border-radius: 24px;
      display: flex;
      align-items: center;
      padding: 0 16px;
      box-shadow: 0 2px 8px rgba(0,0,0,0.04);
    }
    .input-placeholder {
      color: #7A6C70;
      font-size: 13.5px;
    }
    .action-circle-btn {
      width: 44px;
      height: 48px;
      border-radius: 24px;
      background-color: #71152C;
      display: flex;
      align-items: center;
      justify-content: center;
      color: #FFFFFF;
      box-shadow: 0 3px 10px rgba(113, 21, 44, 0.25);
      cursor: pointer;
    }
    .mic-circle-btn {
      width: 44px;
      height: 48px;
      border-radius: 24px;
      background-color: #F5EFE6;
      border: 1px solid #D8C7A0;
      display: flex;
      align-items: center;
      justify-content: center;
      color: #71152C;
      cursor: pointer;
    }

    /* Collapsible Drawer Styles */
    .drawer-overlay {
      position: absolute;
      top: 0;
      bottom: 0;
      left: 0;
      right: 0;
      background-color: rgba(0,0,0,0.45);
      z-index: 100;
      display: flex;
    }
    .drawer-panel {
      width: 320px;
      height: 100%;
      background-color: #FFFFFF;
      border-right: 1px solid #D8C7A0;
      display: flex;
      flex-direction: column;
      box-shadow: 6px 0 24px rgba(0,0,0,0.25);
    }
    .drawer-top {
      padding: 48px 16px 14px 16px;
      border-bottom: 1px solid #F5EFE6;
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .drawer-close {
      width: 30px;
      height: 30px;
      border-radius: 8px;
      background-color: #F3ECE0;
      display: flex;
      align-items: center;
      justify-content: center;
      color: #65575B;
      font-weight: 800;
      cursor: pointer;
    }
    .new-chat-box {
      margin: 12px 16px 8px 16px;
      background-color: #71152C;
      border: 1px solid #D4AF37;
      border-radius: 12px;
      padding: 10px 14px;
      display: flex;
      align-items: center;
      gap: 10px;
      color: #FFFFFF;
      font-weight: 700;
      font-size: 13.5px;
      cursor: pointer;
      box-shadow: 0 2px 8px rgba(113, 21, 44, 0.2);
    }
    .new-chat-icon {
      width: 22px;
      height: 22px;
      border-radius: 11px;
      background-color: rgba(255,255,255,0.2);
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 16px;
    }
    .search-box {
      margin: 4px 16px 10px 16px;
      background-color: #F3ECE0;
      border: 1px solid rgba(216, 199, 160, 0.4);
      border-radius: 10px;
      padding: 8px 12px;
      display: flex;
      align-items: center;
      gap: 8px;
      color: #7A6C70;
      font-size: 12.5px;
    }
    .drawer-scroll {
      flex: 1;
      overflow-y: auto;
      padding: 4px 16px;
    }
    .sec-label {
      font-size: 10.5px;
      font-weight: 800;
      color: #805900;
      letter-spacing: 0.8px;
      margin: 12px 0 6px 0;
      display: flex;
      align-items: center;
      gap: 5px;
    }
    .conv-item {
      padding: 8px 10px;
      border-radius: 8px;
      display: flex;
      align-items: center;
      gap: 10px;
      margin-bottom: 2px;
      color: #302329;
      font-size: 12.5px;
      cursor: pointer;
    }
    .conv-item.active {
      background-color: #F6EBEB;
      border: 1px solid rgba(113, 21, 44, 0.25);
      color: #71152C;
      font-weight: 700;
    }
    .nav-link {
      padding: 9px 10px;
      border-radius: 8px;
      display: flex;
      align-items: center;
      gap: 12px;
      font-size: 13px;
      font-weight: 600;
      color: #302329;
      margin-bottom: 2px;
      cursor: pointer;
    }
    .drawer-footer {
      border-top: 1px solid #F5EFE6;
      padding: 10px 16px 20px 16px;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .footer-link {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 7px 6px;
      font-size: 12.5px;
      font-weight: 600;
      color: #65575B;
      cursor: pointer;
    }
    .logout-link {
      color: #EF4444;
      font-weight: 700;
    }

    /* Active Chat Conversation Layout */
    .chat-list {
      flex: 1;
      padding: 14px 12px;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .bubble {
      max-width: 86%;
      padding: 11px 14px;
      border-radius: 16px;
      font-size: 13px;
      line-height: 1.45;
    }
    .user-bubble {
      align-self: flex-end;
      background-color: #71152C;
      color: #FFFFFF;
      border-bottom-right-radius: 4px;
    }
    .assistant-bubble {
      align-self: flex-start;
      background-color: #FFFFFF;
      color: #302329;
      border: 1px solid #D8C7A0;
      border-bottom-left-radius: 4px;
      box-shadow: 0 2px 8px rgba(0,0,0,0.04);
    }
    .bubble-meta {
      font-size: 10px;
      margin-top: 4px;
      opacity: 0.7;
    }
  </style>
</head>
<body>

  <!-- VIEW 1: Chat-First Home Screen -->
  <div class="phone-frame" id="view-home">
    <!-- Status Bar -->
    <div class="status-bar">
      <span>09:41</span>
      <div class="status-icons">
        <span>📶</span>
        <span>5G</span>
        <span>100% 🔋</span>
      </div>
    </div>

    <!-- Minimal Header -->
    <div class="app-header">
      <div class="nav-btn">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#D4AF37" stroke-width="2.2" stroke-linecap="round"><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="18" x2="21" y2="18"/></svg>
      </div>
      <div class="brand-row">
        <div class="logo-badge">🕉</div>
        <div class="title-box">
          <div class="title-line">
            <span class="app-title">Yatra AI</span>
            <div class="status-dot"></div>
          </div>
          <span class="app-subtitle">Pilgrimage & Tourism Assistant</span>
        </div>
      </div>
      <div class="devotee-chip">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#71152C" stroke-width="2.2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
        <span>Devotee</span>
      </div>
    </div>

    <!-- Minimal Welcome Hero -->
    <div class="main-body">
      <div class="welcome-hero">
        <div class="hero-emblem">
          <div class="hero-emblem-inner">🕉</div>
        </div>
        <div class="greeting-badge">🙏 JAI MATA DI</div>
        <h1 class="welcome-prompt">Where would you like to go?</h1>
        <p class="welcome-desc">Plan your sacred pilgrimage, check live elevation weather, find trains, buses & shrine accommodations across Jammu & Kashmir.</p>
        
        <span class="suggestions-header">SUGGESTED CONSULTATIONS</span>
        <div class="pills-grid">
          <div class="pill">🌤️ Weather at Bhawan</div>
          <div class="pill">🚆 Vande Bharat Express</div>
          <div class="pill">🚁 Helicopter to Sanjichhat</div>
          <div class="pill">🏔️ Holy Cave wait time</div>
          <div class="pill">🎫 Book Yatra Parchi online</div>
        </div>
      </div>
    </div>

    <!-- Fixed Bottom Message Input -->
    <div class="composer-bar">
      <div class="mic-circle-btn">
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="#71152C" stroke-width="2"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="22"/><line x1="8" y1="22" x2="16" y2="22"/></svg>
      </div>
      <div class="input-pill">
        <span class="input-placeholder">Ask Yatra AI anything...</span>
      </div>
      <div class="action-circle-btn">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" stroke-width="2.2"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>
      </div>
    </div>
  </div>

  <!-- VIEW 2: Collapsible Side Navigation Drawer -->
  <div class="phone-frame" id="view-drawer" style="display: none;">
    <div class="drawer-overlay">
      <div class="drawer-panel">
        <div class="drawer-top">
          <div style="display:flex; align-items:center; gap:8px;">
            <div class="logo-badge" style="width:28px; height:28px; font-size:15px;">🕉</div>
            <div>
              <div style="font-size:16px; font-weight:800; color:#71152C;">YATRA AI</div>
              <div style="font-size:10px; font-weight:600; color:#805900;">Mata Vaishno Devi Guide</div>
            </div>
          </div>
          <div class="drawer-close">✕</div>
        </div>

        <div class="new-chat-box">
          <div class="new-chat-icon">＋</div>
          <span>New Chat</span>
        </div>

        <div class="search-box">
          <span>🔍</span>
          <span>Search conversations...</span>
        </div>

        <div class="drawer-scroll">
          <div class="sec-label">⏱ RECENT CONVERSATIONS</div>
          <div class="conv-item active">
            <span>💬</span>
            <span style="flex:1; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">Weather at Bhawan & trek advice</span>
            <span style="font-size:10px; color:#7A6C70;">Today</span>
          </div>
          <div class="conv-item">
            <span>💬</span>
            <span style="flex:1; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">Delhi to Katra train schedules</span>
            <span style="font-size:10px; color:#7A6C70;">Nov 18</span>
          </div>
          <div class="conv-item">
            <span>💬</span>
            <span style="flex:1; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">Bhairon Ghati battery car tips</span>
            <span style="font-size:10px; color:#7A6C70;">Nov 16</span>
          </div>

          <div class="sec-label">🧭 EXPLORE</div>
          <div class="nav-link">
            <span>🏔</span>
            <span>Holy Sites & Shrines</span>
          </div>
          <div class="nav-link">
            <span>🚆</span>
            <span>Transport & Schedules</span>
          </div>
          <div class="nav-link">
            <span>☀️</span>
            <span>Weather Guidance</span>
          </div>
          <div class="nav-link">
            <span>🎫</span>
            <span>Pilgrimage & Parchi Booking</span>
          </div>
          <div class="nav-link">
            <span>🏨</span>
            <span>Shrine Board Bhawans</span>
          </div>
        </div>

        <div class="drawer-footer">
          <div class="footer-link">
            <span>⚙️</span>
            <span>Settings & Server Connection</span>
          </div>
          <div class="footer-link">
            <span>👤</span>
            <span>Devotee: devotee@yatra.ai</span>
          </div>
          <div class="footer-link logout-link">
            <span>🚪</span>
            <span>Sign Out</span>
          </div>
        </div>
      </div>
    </div>
  </div>

  <!-- VIEW 3: Active Conversational State -->
  <div class="phone-frame" id="view-active-chat" style="display: none;">
    <div class="status-bar">
      <span>09:42</span>
      <div class="status-icons">
        <span>📶</span>
        <span>5G</span>
        <span>100% 🔋</span>
      </div>
    </div>

    <div class="app-header">
      <div class="nav-btn">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#D4AF37" stroke-width="2.2" stroke-linecap="round"><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="18" x2="21" y2="18"/></svg>
      </div>
      <div class="brand-row">
        <div class="logo-badge">🕉</div>
        <div class="title-box">
          <div class="title-line">
            <span class="app-title">Yatra AI</span>
            <div class="status-dot"></div>
          </div>
          <span class="app-subtitle">Pilgrimage & Tourism Assistant</span>
        </div>
      </div>
      <div class="devotee-chip">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#71152C" stroke-width="2.2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
        <span>Devotee</span>
      </div>
    </div>

    <div class="main-body">
      <div class="chat-list">
        <div class="bubble user-bubble">
          Find Vande Bharat trains from New Delhi to Katra for two adults.
          <div class="bubble-meta">09:41 AM</div>
        </div>

        <div class="bubble assistant-bubble">
          <strong>🙏 Jai Mata Di!</strong> Here is the confirmed live railway timetable for direct Vande Bharat service to Shri Mata Vaishno Devi Katra (SVDK):<br><br>
          • <strong>Train 22439 New Delhi - SVDK Vande Bharat</strong><br>
          • <strong>Departure:</strong> 06:00 AM (NDLS)<br>
          • <strong>Arrival:</strong> 02:00 PM (SVDK Katra)<br>
          • <strong>Duration:</strong> 8 hrs 00 mins (Fastest direct track)<br>
          • <strong>Operating Days:</strong> Daily except Tuesday<br><br>
          <em>Advisory: Battery car booking from Ardhkuwari to Bhawan should be reserved online in advance for senior pilgrims.</em>
          <div class="bubble-meta">09:42 AM • Grounded via Live IRCTC Adapter</div>
        </div>
      </div>
    </div>

    <div class="composer-bar">
      <div class="mic-circle-btn">
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="#71152C" stroke-width="2"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="22"/><line x1="8" y1="22" x2="16" y2="22"/></svg>
      </div>
      <div class="input-pill">
        <span class="input-placeholder">Ask about hotels, weather, darshan...</span>
      </div>
      <div class="action-circle-btn">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" stroke-width="2.2"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>
      </div>
    </div>
  </div>

</body>
</html>
"""

def copy_to_artifact(src: Path):
    if ARTIFACT_DIR.exists() and src.exists():
        dest = ARTIFACT_DIR / src.name
        shutil.copy2(src, dest)
        print(f"Synced {dest.name} to artifact directory", flush=True)

def main():
    print("=== Rendering Redesigned Android Mobile UI Screenshots ===", flush=True)
    temp_html = REPO_ROOT / "scratch" / "android_redesign_preview.html"
    temp_html.parent.mkdir(parents=True, exist_ok=True)
    temp_html.write_text(HTML_CONTENT, encoding="utf-8")

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        page = browser.new_page(viewport={"width": 460, "height": 920})
        page.goto(f"file:///{temp_html.as_posix()}", wait_until="networkidle")

        # 1. Capture View 1: Chat-First Home Screen
        page.evaluate("document.getElementById('view-home').style.display = 'flex'")
        page.evaluate("document.getElementById('view-drawer').style.display = 'none'")
        page.evaluate("document.getElementById('view-active-chat').style.display = 'none'")
        page.wait_for_timeout(400)

        ss1 = SCREENSHOTS_DIR / "ui_phase8_4_01_android_chat_first_home.png"
        page.locator("#view-home").screenshot(path=str(ss1))
        copy_to_artifact(ss1)
        print(f"Captured Screenshot 1: {ss1.name}", flush=True)

        # 2. Capture View 2: Open Collapsible Side Drawer
        page.evaluate("document.getElementById('view-home').style.display = 'none'")
        page.evaluate("document.getElementById('view-drawer').style.display = 'flex'")
        page.evaluate("document.getElementById('view-active-chat').style.display = 'none'")
        page.wait_for_timeout(400)

        ss2 = SCREENSHOTS_DIR / "ui_phase8_4_02_android_open_drawer.png"
        page.locator("#view-drawer").screenshot(path=str(ss2))
        copy_to_artifact(ss2)
        print(f"Captured Screenshot 2: {ss2.name}", flush=True)

        # 3. Capture View 3: Active Conversational State
        page.evaluate("document.getElementById('view-home').style.display = 'none'")
        page.evaluate("document.getElementById('view-drawer').style.display = 'none'")
        page.evaluate("document.getElementById('view-active-chat').style.display = 'flex'")
        page.wait_for_timeout(400)

        ss3 = SCREENSHOTS_DIR / "ui_phase8_4_03_android_active_conversation.png"
        page.locator("#view-active-chat").screenshot(path=str(ss3))
        copy_to_artifact(ss3)
        print(f"Captured Screenshot 3: {ss3.name}", flush=True)

        browser.close()

    print("=== All 3 Android Redesign Visual Screenshots Generated Successfully! ===", flush=True)

if __name__ == "__main__":
    main()


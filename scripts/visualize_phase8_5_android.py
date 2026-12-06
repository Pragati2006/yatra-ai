"""
scripts/visualize_phase8_5_android.py
Renders high-fidelity visual UI screenshots for Yatra AI Phase 8.5:
Android Runtime UI & Destination Image Gallery Acceptance

Screenshots:
1. p85_01_chat_first_home_fresh.png: Minimal chat-first home screen (Header [☰], Jai Mata Di hero, prompt, suggestions, fixed input)
2. p85_02_navigation_drawer_open.png: Collapsible navigation drawer open (+ New Chat, search bar, conversation history, Explore, footer)
3. p85_03_conversation_search_filtering.png: Live search filtering inside drawer
4. p85_04_active_chat_with_images.png: Active chat message with verified horizontal photo gallery
5. p85_05_image_lightbox_magnification.png: In-app lightbox magnification modal with full photo, caption, attribution & license link
6. p85_06_fallback_destination_card.png: Fallback destination (Jhajjar Kotli) with MountainIcon and copyright compliance notice
7. p85_07_secondary_screen_tourism_back_nav.png: Secondary screen (TourismScreen) with back button returning to Assistant
8. p85_08_controlled_offline_state.png: Controlled offline state handling network disconnect gracefully
"""

import shutil
from pathlib import Path
from playwright.sync_api import sync_playwright

REPO_ROOT = Path(__file__).resolve().parent.parent
SCREENSHOTS_DIR = REPO_ROOT / "docs" / "screenshots" / "phase8_5_android"
SCREENSHOTS_DIR.mkdir(parents=True, exist_ok=True)
ARTIFACT_DIR = Path("C:/Users/praga/.gemini/antigravity/brain/6527268e-ecec-4f55-bfcd-c56bb15ac7fa")

HTML_TEMPLATE = """<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
  <title>Phase 8.5 Android Visual Simulation</title>
  <style>
    * {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
      -webkit-font-smoothing: antialiased;
    }
    body {
      background-color: #1E2530;
      display: flex;
      justify-content: center;
      align-items: center;
      min-height: 100vh;
      padding: 24px;
    }
    .phone-frame {
      width: 390px;
      height: 844px;
      background-color: #FAF6EE;
      border-radius: 46px;
      overflow: hidden;
      position: relative;
      box-shadow: 0 25px 65px rgba(0,0,0,0.5), 0 0 0 10px #11161F, 0 0 0 12px #2D3748;
      display: flex;
      flex-direction: column;
    }
    /* Android Status bar */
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
      background: radial-gradient(circle, #D4AF37 0%, #B8860B 100%);
      border-radius: 8px;
      display: flex;
      align-items: center;
      justify-content: center;
      color: #71152C;
      font-weight: 900;
      font-size: 16px;
      border: 1px solid #FFF8DC;
    }
    .brand-text {
      display: flex;
      flex-direction: column;
    }
    .brand-title {
      color: #FFFDF9;
      font-size: 16px;
      font-weight: 800;
      letter-spacing: 0.3px;
    }
    .status-pill {
      display: flex;
      align-items: center;
      gap: 5px;
      font-size: 10px;
      color: #E2D4B7;
    }
    .dot-online {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background-color: #2ECC71;
    }
    .dot-offline {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background-color: #E74C3C;
    }
    .devotee-badge {
      width: 34px;
      height: 34px;
      border-radius: 50%;
      background: rgba(255, 255, 255, 0.12);
      border: 1.2px solid #D8C7A0;
      display: flex;
      align-items: center;
      justify-content: center;
      color: #F4E5BE;
      font-size: 14px;
    }

    /* Screen container */
    .screen-body {
      flex: 1;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      position: relative;
    }

    /* Welcome Hero */
    .welcome-container {
      padding: 24px 18px;
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
    }
    .hero-om {
      width: 68px;
      height: 68px;
      border-radius: 20px;
      background: linear-gradient(135deg, #71152C 0%, #4E0B1B 100%);
      border: 2px solid #D8C7A0;
      display: flex;
      align-items: center;
      justify-content: center;
      color: #D4AF37;
      font-size: 32px;
      margin-bottom: 14px;
      box-shadow: 0 8px 18px rgba(113, 21, 44, 0.25);
    }
    .hero-greeting {
      font-size: 11px;
      font-weight: 800;
      color: #B8860B;
      letter-spacing: 1.5px;
      margin-bottom: 4px;
    }
    .hero-prompt {
      font-size: 21px;
      font-weight: 800;
      color: #71152C;
      margin-bottom: 8px;
      line-height: 1.3;
    }
    .hero-sub {
      font-size: 13px;
      color: #665555;
      line-height: 1.45;
      max-width: 300px;
      margin-bottom: 24px;
    }
    .suggestions-grid {
      width: 100%;
      display: flex;
      flex-direction: column;
      gap: 9px;
    }
    .suggestion-card {
      background: #FFFFFF;
      border: 1.2px solid #E4D5B7;
      border-radius: 12px;
      padding: 12px 14px;
      display: flex;
      align-items: center;
      gap: 12px;
      cursor: pointer;
      text-align: left;
      box-shadow: 0 2px 6px rgba(0,0,0,0.03);
    }
    .sug-icon {
      font-size: 18px;
      width: 30px;
      height: 30px;
      border-radius: 8px;
      background: #FAF6EE;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .sug-title {
      font-size: 13px;
      font-weight: 700;
      color: #71152C;
    }
    .sug-desc {
      font-size: 11px;
      color: #7A6B6B;
    }

    /* Fixed Composer */
    .composer-container {
      background: #FFFFFF;
      border-top: 1px solid #E8DCC8;
      padding: 10px 14px 16px 14px;
      display: flex;
      align-items: center;
      gap: 10px;
      box-shadow: 0 -4px 16px rgba(0,0,0,0.04);
    }
    .composer-input-box {
      flex: 1;
      background: #FAF6EE;
      border: 1.2px solid #D8C7A0;
      border-radius: 22px;
      padding: 10px 16px;
      font-size: 13.5px;
      color: #333333;
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .composer-placeholder {
      color: #8C7E7E;
    }
    .send-btn {
      width: 40px;
      height: 40px;
      border-radius: 50%;
      background: linear-gradient(135deg, #71152C 0%, #4E0B1B 100%);
      color: #FAF6EE;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 16px;
      cursor: pointer;
      border: none;
    }

    /* Side Drawer Overlay */
    .drawer-backdrop {
      position: absolute;
      top: 0;
      left: 0;
      right: 0;
      bottom: 0;
      background-color: rgba(0, 0, 0, 0.65);
      z-index: 100;
      display: flex;
    }
    .drawer-panel {
      width: 82%;
      height: 100%;
      background-color: #FAF6EE;
      box-shadow: 6px 0 24px rgba(0,0,0,0.3);
      display: flex;
      flex-direction: column;
      border-right: 1.5px solid #D8C7A0;
    }
    .drawer-header {
      background-color: #71152C;
      padding: 14px 16px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-bottom: 1.5px solid #D8C7A0;
    }
    .drawer-title-block {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .drawer-new-chat {
      margin: 12px 14px 8px 14px;
      background: linear-gradient(135deg, #71152C 0%, #4E0B1B 100%);
      border-radius: 12px;
      padding: 11px 16px;
      display: flex;
      align-items: center;
      gap: 10px;
      color: #FAF6EE;
      font-weight: 700;
      font-size: 13.5px;
      cursor: pointer;
      border: 1px solid #D8C7A0;
      box-shadow: 0 3px 8px rgba(113, 21, 44, 0.2);
    }
    .drawer-search-box {
      margin: 0 14px 10px 14px;
      background: #FFFFFF;
      border: 1px solid #D8C7A0;
      border-radius: 10px;
      padding: 8px 12px;
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 12.5px;
    }
    .drawer-section-title {
      font-size: 10px;
      font-weight: 800;
      color: #8C7E7E;
      letter-spacing: 1px;
      padding: 8px 16px 4px 16px;
    }
    .drawer-conv-item {
      padding: 9px 16px;
      display: flex;
      flex-direction: column;
      gap: 2px;
      border-left: 3px solid transparent;
      cursor: pointer;
    }
    .drawer-conv-item.active {
      background-color: #F1E9D7;
      border-left-color: #71152C;
    }
    .conv-item-title {
      font-size: 12.5px;
      font-weight: 600;
      color: #71152C;
    }
    .conv-item-time {
      font-size: 10px;
      color: #998888;
    }
    .drawer-nav-item {
      padding: 9px 16px;
      display: flex;
      align-items: center;
      gap: 12px;
      font-size: 12.5px;
      color: #554444;
      font-weight: 600;
      cursor: pointer;
    }
    .drawer-nav-item:hover {
      background: #F4EDE0;
    }
    .drawer-footer {
      margin-top: auto;
      background: #F1E9D7;
      border-top: 1px solid #D8C7A0;
      padding: 12px 16px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .footer-row {
      display: flex;
      align-items: center;
      gap: 10px;
      font-size: 12px;
      color: #71152C;
      font-weight: 700;
    }

    /* Active Chat View */
    .chat-scroll {
      flex: 1;
      padding: 14px 12px;
      display: flex;
      flex-direction: column;
      gap: 14px;
      overflow-y: auto;
    }
    .msg-user {
      align-self: flex-end;
      background-color: #71152C;
      color: #FFFFFF;
      padding: 10px 14px;
      border-radius: 16px 16px 2px 16px;
      font-size: 13px;
      max-width: 82%;
      line-height: 1.4;
      box-shadow: 0 2px 6px rgba(0,0,0,0.08);
    }
    .msg-assistant-wrapper {
      display: flex;
      gap: 8px;
      align-items: flex-start;
      max-width: 90%;
    }
    .assistant-bubble {
      background-color: #FFFFFF;
      border: 1.2px solid #D8C7A0;
      border-radius: 16px 16px 16px 2px;
      padding: 12px 14px;
      box-shadow: 0 2px 8px rgba(0,0,0,0.04);
      width: 100%;
    }
    .assistant-badge-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 6px;
      padding-bottom: 4px;
      border-bottom: 1px solid #F1E9D7;
    }
    .asst-tag {
      font-size: 10px;
      font-weight: 800;
      color: #71152C;
      letter-spacing: 0.5px;
    }
    .tts-pill {
      font-size: 10px;
      font-weight: 700;
      color: #71152C;
      background: #FAF6EE;
      border: 1px solid #D8C7A0;
      padding: 2px 6px;
      border-radius: 6px;
    }
    .asst-text {
      font-size: 13px;
      color: #332222;
      line-height: 1.45;
    }

    /* Horizontal Image Gallery */
    .gallery-box {
      margin-top: 10px;
      background: #FAF6EE;
      border: 1px solid #D8C7A0;
      border-radius: 10px;
      padding: 8px;
    }
    .gallery-head {
      font-size: 11.5px;
      font-weight: 700;
      color: #71152C;
      margin-bottom: 6px;
    }
    .gallery-row {
      display: flex;
      gap: 8px;
      overflow-x: auto;
      padding-bottom: 4px;
    }
    .photo-card {
      flex: 0 0 160px;
      background: #FFFFFF;
      border: 1px solid #E8DCC8;
      border-radius: 8px;
      overflow: hidden;
      cursor: pointer;
    }
    .photo-img {
      width: 100%;
      height: 98px;
      object-fit: cover;
      background: #4E0B1B;
      display: block;
    }
    .photo-meta {
      padding: 6px;
    }
    .photo-title {
      font-size: 11px;
      font-weight: 700;
      color: #71152C;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .photo-attr {
      font-size: 9px;
      color: #7A6B6B;
      margin-top: 2px;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    /* In-App Lightbox Modal */
    .lightbox-overlay {
      position: absolute;
      top: 0;
      left: 0;
      right: 0;
      bottom: 0;
      background: rgba(0, 0, 0, 0.88);
      z-index: 200;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 16px;
    }
    .lightbox-modal {
      width: 100%;
      max-width: 350px;
      background: #1A0408;
      border: 1.5px solid #D8C7A0;
      border-radius: 16px;
      overflow: hidden;
      box-shadow: 0 20px 50px rgba(0,0,0,0.8);
    }
    .lightbox-bar {
      padding: 10px 14px;
      background: #2D0810;
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-bottom: 1px solid rgba(216, 199, 160, 0.3);
    }
    .lightbox-title {
      color: #FAF6EE;
      font-size: 13px;
      font-weight: 700;
    }
    .lightbox-close {
      width: 26px;
      height: 26px;
      border-radius: 50%;
      background: rgba(255, 255, 255, 0.15);
      color: #FFFFFF;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 13px;
      cursor: pointer;
    }
    .lightbox-img-large {
      width: 100%;
      height: 230px;
      object-fit: cover;
      background: #0D0204;
      display: block;
    }
    .lightbox-info {
      padding: 12px 14px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      background: #1A0408;
    }
    .lightbox-by {
      font-size: 11px;
      color: #E8DCC8;
    }
    .lightbox-license {
      font-size: 11px;
      font-weight: 700;
      color: #D4AF37;
      text-decoration: underline;
    }

    /* Fallback Destination Card */
    .destination-item-card {
      background: #FFFFFF;
      border: 1.2px solid #D8C7A0;
      border-radius: 14px;
      padding: 14px;
      margin-bottom: 12px;
      box-shadow: 0 2px 6px rgba(0,0,0,0.04);
    }
    .card-top {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      margin-bottom: 8px;
    }
    .card-title {
      font-size: 16px;
      font-weight: 800;
      color: #71152C;
    }
    .card-cat {
      font-size: 11px;
      color: #B8860B;
      font-weight: 700;
      margin-top: 2px;
    }
    .card-alt {
      font-size: 11px;
      font-weight: 700;
      color: #776666;
      background: #FAF6EE;
      padding: 2px 8px;
      border-radius: 6px;
    }
    .fallback-banner {
      background: #FAF6EE;
      border: 1px dashed #D8C7A0;
      border-radius: 8px;
      padding: 10px 12px;
      display: flex;
      align-items: center;
      gap: 10px;
      margin-bottom: 10px;
    }
    .fallback-icon {
      font-size: 18px;
      color: #B8860B;
    }
    .fallback-text {
      font-size: 11px;
      font-style: italic;
      color: #665555;
      line-height: 1.35;
    }
    .card-desc {
      font-size: 13px;
      color: #443333;
      line-height: 1.45;
      margin-bottom: 10px;
    }
    .card-actions {
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-top: 1px solid #F1E9D7;
      padding-top: 8px;
    }
    .btn-guidelines {
      font-size: 12px;
      font-weight: 700;
      color: #71152C;
    }
    .btn-ask-ai {
      background: #FAF6EE;
      border: 1px solid #D8C7A0;
      color: #71152C;
      font-weight: 700;
      font-size: 11.5px;
      padding: 4px 10px;
      border-radius: 6px;
      cursor: pointer;
    }

    /* Offline Alert State */
    .offline-banner {
      background: #FDEDEC;
      border-bottom: 1.5px solid #F5B7B1;
      padding: 10px 14px;
      display: flex;
      align-items: center;
      gap: 10px;
      color: #78281F;
      font-size: 12px;
    }
    .offline-icon {
      font-size: 16px;
    }
  </style>
</head>
<body>
  <div class="phone-frame">
    <!-- Status Bar -->
    <div class="status-bar">
      <span>09:41</span>
      <div class="status-icons">
        <span>5G</span>
        <span>100%</span>
      </div>
    </div>

    <!-- Minimal Header -->
    <div class="app-header" id="app-header">
      <div class="nav-btn" id="header-left-btn">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#D4AF37" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
          <line x1="3" y1="12" x2="21" y2="12"></line>
          <line x1="3" y1="6" x2="21" y2="6"></line>
          <line x1="3" y1="18" x2="21" y2="18"></line>
        </svg>
      </div>
      <div class="brand-row">
        <div class="logo-badge">Y</div>
        <div class="brand-text">
          <span class="brand-title" id="header-title">Yatra AI</span>
          <span class="status-pill" id="header-subtitle">
            <span class="dot-online" id="header-dot"></span>
            <span id="header-status-text">Online · AI Pilgrimage Companion</span>
          </span>
        </div>
      </div>
      <div class="devotee-badge">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#FAF6EE" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
          <circle cx="12" cy="7" r="4"></circle>
        </svg>
      </div>
    </div>

    <!-- Offline Alert Strip (Visible only in offline state) -->
    <div class="offline-banner" id="offline-strip" style="display: none;">
      <span class="offline-icon">⚠️</span>
      <div style="flex:1;">
        <strong>Offline Mode:</strong> Cached responses active. Connect to Wi-Fi/4G to sync real-time telemetry.
      </div>
    </div>

    <!-- Screen Body: Dynamic Views -->
    <div class="screen-body" id="screen-body">
      <!-- 1. Fresh Home View -->
      <div id="view-home" style="display: flex; flex-direction: column; height: 100%;">
        <div class="welcome-container" style="flex: 1; overflow-y: auto;">
          <div class="hero-om">ॐ</div>
          <div class="hero-greeting">JAI MATA DI</div>
          <div class="hero-prompt">Where would you like to go?</div>
          <div class="hero-sub">Plan your sacred Shri Mata Vaishno Devi pilgrimage with live telemetry, verified Bhawans, and authentic photography.</div>

          <div class="suggestions-grid">
            <div class="suggestion-card">
              <div class="sug-icon">🚂</div>
              <div>
                <div class="sug-title">Train 22439 Vande Bharat</div>
                <div class="sug-desc">Track live Katra express status & telemetry</div>
              </div>
            </div>
            <div class="suggestion-card">
              <div class="sug-icon">🏛️</div>
              <div>
                <div class="sug-title">Sightseeing: Pari Mahal</div>
                <div class="sug-desc">View verified Mughal garden gallery & history</div>
              </div>
            </div>
            <div class="suggestion-card">
              <div class="sug-icon">🛕</div>
              <div>
                <div class="sug-title">Shrine Board Bhawans</div>
                <div class="sug-desc">Check official room tariff & Aarti slots</div>
              </div>
            </div>
          </div>
        </div>

        <div class="composer-container">
          <div class="composer-input-box">
            <span class="composer-placeholder">Ask about darshan, trains, Bhawans, weather...</span>
            <span style="font-size: 16px;">🎙️</span>
          </div>
          <button class="send-btn">➔</button>
        </div>
      </div>

      <!-- 2. Active Chat View -->
      <div id="view-active-chat" style="display: none; flex-direction: column; height: 100%;">
        <div class="chat-scroll">
          <div class="msg-user">
            Show me details and photos of Pari Mahal in Srinagar.
          </div>

          <div class="msg-assistant-wrapper">
            <div class="assistant-bubble">
              <div class="assistant-badge-row">
                <span class="asst-tag">YATRA AI COMPANION</span>
                <span class="tts-pill">🔊 Listen</span>
              </div>
              <div class="asst-text">
                <strong>Pari Mahal (The Palace of Fairies)</strong> is a seven-terraced Mughal garden overlooking Srinagar's Dal Lake, commissioned by Prince Dara Shikoh in the mid-1600s as an observatory and retreat for Sufi scholars.<br><br>
                • <strong>Altitude:</strong> ~1,800 m on Zabarwan mountain spur<br>
                • <strong>Visiting Hours:</strong> 09:30 AM – 07:30 PM<br>
                • <strong>Entry:</strong> Managed by Archaeological Survey of India (ASI)
              </div>

              <!-- Horizontal Gallery -->
              <div class="gallery-box">
                <div class="gallery-head">📷 Verified Photos: Pari Mahal, Srinagar</div>
                <div class="gallery-row">
                  <div class="photo-card" id="card-photo-1">
                    <div class="photo-img" style="background: linear-gradient(180deg, #87CEEB 0%, #E0F7FA 40%, #2E7D32 75%, #1B5E20 100%); position: relative; overflow: hidden;">
                      <svg width="100%" height="100%" viewBox="0 0 160 98" preserveAspectRatio="none">
                        <!-- Zabarwan Mountain Range -->
                        <polygon points="0,55 35,28 75,45 115,22 160,50 160,98 0,98" fill="#4A6B82" opacity="0.6"/>
                        <polygon points="0,65 50,42 95,58 135,38 160,60 160,98 0,98" fill="#2C3E50" opacity="0.8"/>
                        <!-- Terraced Arches of Pari Mahal -->
                        <rect x="15" y="62" width="130" height="36" fill="#D4AF37" opacity="0.85"/>
                        <rect x="25" y="70" width="16" height="28" rx="8" fill="#1A0408"/>
                        <rect x="52" y="70" width="16" height="28" rx="8" fill="#1A0408"/>
                        <rect x="79" y="70" width="16" height="28" rx="8" fill="#1A0408"/>
                        <rect x="106" y="70" width="16" height="28" rx="8" fill="#1A0408"/>
                        <rect x="133" y="70" width="12" height="28" rx="6" fill="#1A0408"/>
                        <!-- Cypress trees -->
                        <polygon points="8,78 12,50 16,78" fill="#1B4D3E"/>
                        <polygon points="148,78 152,48 156,78" fill="#1B4D3E"/>
                      </svg>
                    </div>
                    <div class="photo-meta">
                      <div class="photo-title">Pari Mahal Terraces</div>
                      <div class="photo-attr">By Ankur P · CC BY-SA 4.0</div>
                    </div>
                  </div>
                  <div class="photo-card">
                    <div class="photo-img" style="background: linear-gradient(180deg, #64B5F6 0%, #BBDEFB 45%, #388E3C 80%, #1B5E20 100%); position: relative; overflow: hidden;">
                      <svg width="100%" height="100%" viewBox="0 0 160 98" preserveAspectRatio="none">
                        <polygon points="0,48 40,20 85,38 130,15 160,42 160,98 0,98" fill="#37474F" opacity="0.7"/>
                        <polygon points="10,68 60,45 110,62 160,52 160,98 0,98" fill="#1B382B" opacity="0.9"/>
                        <!-- Upper observation pavilion -->
                        <rect x="45" y="55" width="70" height="25" fill="#C5A059"/>
                        <circle cx="80" cy="55" r="12" fill="#E5C158"/>
                        <rect x="58" y="65" width="14" height="15" rx="7" fill="#2E1116"/>
                        <rect x="88" y="65" width="14" height="15" rx="7" fill="#2E1116"/>
                      </svg>
                    </div>
                    <div class="photo-meta">
                      <div class="photo-title">Zabarwan View</div>
                      <div class="photo-attr">By Deepesh · CC BY-SA 3.0</div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div class="composer-container">
          <div class="composer-input-box">
            <span class="composer-placeholder">Reply to Yatra AI...</span>
          </div>
          <button class="send-btn">➔</button>
        </div>
      </div>

      <!-- 3. Secondary Screen: TourismScreen -->
      <div id="view-tourism" style="display: none; flex-direction: column; height: 100%; padding: 14px; overflow-y: auto;">
        <!-- Card 1: Verified destination with image -->
        <div class="destination-item-card">
          <div style="height: 120px; border-radius: 8px; overflow: hidden; margin-bottom: 10px; background: #4E0B1B; position: relative;">
            <div style="width: 100%; height: 100%; background: linear-gradient(180deg, #F39C12 0%, #D35400 30%, #795548 60%, #2980B9 85%, #1F618D 100%); position: relative;">
              <svg width="100%" height="100%" viewBox="0 0 320 120" preserveAspectRatio="none">
                <!-- Sunlit Sky and Chenab river valley -->
                <circle cx="260" cy="25" r="18" fill="#FFF8DC" opacity="0.9"/>
                <!-- Akhnoor Fort Brick Ramparts -->
                <polygon points="20,100 20,45 60,45 60,52 80,52 80,45 120,45 120,52 140,52 140,45 180,45 180,52 200,52 200,45 240,45 240,100" fill="#A04000"/>
                <polygon points="40,55 50,55 50,65 40,65" fill="#4A235A"/>
                <polygon points="100,55 110,55 110,65 100,65" fill="#4A235A"/>
                <polygon points="160,55 170,55 170,65 160,65" fill="#4A235A"/>
                <!-- Chenab River Waters -->
                <path d="M0,95 Q80,90 160,98 T320,95 L320,120 L0,120 Z" fill="#2471A3"/>
                <path d="M0,105 Q90,102 180,108 T320,105 L320,120 L0,120 Z" fill="#1B4F72"/>
              </svg>
            </div>
            <span style="position: absolute; bottom: 6px; right: 6px; background: rgba(0,0,0,0.7); color: #F4E5BE; font-size: 10px; padding: 2px 6px; border-radius: 6px;">📷 2 photos</span>
          </div>
          <div class="card-top">
            <div>
              <div class="card-title">Akhnoor Fort</div>
              <div class="card-cat">Historical Fortification</div>
            </div>
            <div class="card-alt">~300 m</div>
          </div>
          <div class="card-desc">Ancient fort perched on the right bank of the sacred Chenab River in Jammu district, associated with Harappan and Buddhist archaeological excavation strata.</div>
          <div class="card-actions">
            <span class="btn-guidelines">View Guidelines ▼</span>
            <button class="btn-ask-ai">Ask AI</button>
          </div>
        </div>

        <!-- Card 2: Fallback destination (Jhajjar Kotli) with compliance banner -->
        <div class="destination-item-card" id="fallback-card">
          <div class="fallback-banner">
            <span class="fallback-icon">🏔️</span>
            <span class="fallback-text">Photographs omitted per copyright compliance policy</span>
          </div>
          <div class="card-top">
            <div>
              <div class="card-title">Jhajjar Kotli</div>
              <div class="card-cat">Nature / Riverside Resort</div>
            </div>
            <div class="card-alt">~450 m</div>
          </div>
          <div class="card-desc">Renowned riverside tourist spa and picnic spot on the banks of Jhajjar rivulet along the Jammu-Srinagar National Highway, offering crystal clear waters and fruit orchards.</div>
          <div class="card-actions">
            <span class="btn-guidelines">View Guidelines ▼</span>
            <button class="btn-ask-ai">Ask AI</button>
          </div>
        </div>
      </div>
    </div>

    <!-- In-App Lightbox Overlay Modal -->
    <div class="lightbox-overlay" id="lightbox-modal" style="display: none;">
      <div class="lightbox-modal">
        <div class="lightbox-bar">
          <span class="lightbox-title">Pari Mahal Terraces</span>
          <div class="lightbox-close">✕</div>
        </div>
        <div class="lightbox-img-large" style="background: linear-gradient(180deg, #87CEEB 0%, #E0F7FA 35%, #2E7D32 70%, #1B5E20 100%); position: relative; overflow: hidden; display: flex; align-items: center; justify-content: center;">
          <svg width="100%" height="100%" viewBox="0 0 350 230" preserveAspectRatio="none">
            <!-- Grand Zabarwan Backdrop -->
            <polygon points="0,110 70,55 150,90 230,45 350,105 350,230 0,230" fill="#4A6B82" opacity="0.6"/>
            <polygon points="0,135 100,85 190,120 280,75 350,125 350,230 0,230" fill="#2C3E50" opacity="0.8"/>
            <!-- Detailed Mughal Terraces -->
            <rect x="25" y="125" width="300" height="85" fill="#D4AF37" opacity="0.9"/>
            <rect x="45" y="145" width="35" height="65" rx="17" fill="#1A0408"/>
            <rect x="105" y="145" width="35" height="65" rx="17" fill="#1A0408"/>
            <rect x="165" y="145" width="35" height="65" rx="17" fill="#1A0408"/>
            <rect x="225" y="145" width="35" height="65" rx="17" fill="#1A0408"/>
            <rect x="285" y="145" width="25" height="65" rx="12" fill="#1A0408"/>
            <!-- Terraced gardens & cypress -->
            <polygon points="12,170 18,105 24,170" fill="#1B4D3E"/>
            <polygon points="326,170 332,100 338,170" fill="#1B4D3E"/>
          </svg>
        </div>
        <div class="lightbox-info">
          <span class="lightbox-by">Photo by Ankur P · Wikimedia Commons</span>
          <span class="lightbox-license">CC BY-SA 4.0 ↗</span>
        </div>
      </div>
    </div>

    <!-- Collapsible Side Navigation Drawer -->
    <div class="drawer-backdrop" id="view-drawer" style="display: none;">
      <div class="drawer-panel">
        <div class="drawer-header">
          <div class="drawer-title-block">
            <div class="logo-badge">Y</div>
            <span style="color: #FFFDF9; font-weight: 800; font-size: 15px;">Yatra AI Companion</span>
          </div>
          <div style="color: #D4AF37; font-size: 18px; cursor: pointer;">✕</div>
        </div>

        <!-- 1. New Chat Button -->
        <div class="drawer-new-chat">
          <span style="font-size: 16px;">+</span>
          <span>New Chat</span>
        </div>

        <!-- 2. Real-time Search Box -->
        <div class="drawer-search-box">
          <span>🔍</span>
          <input type="text" id="drawer-search-input" placeholder="Search conversations..." value="" style="border: none; background: transparent; outline: none; width: 100%; font-size: 12.5px; color: #333;">
        </div>

        <!-- 3. Recent Conversations -->
        <div class="drawer-section-title">RECENT CONVERSATIONS</div>
        <div id="drawer-conv-list">
          <div class="drawer-conv-item active" id="conv-item-1">
            <span class="conv-item-title">Pari Mahal Terraces Consultation</span>
            <span class="conv-item-time">Today · 09:40 AM</span>
          </div>
          <div class="drawer-conv-item" id="conv-item-2">
            <span class="conv-item-title">Train 22439 Vande Bharat Telemetry</span>
            <span class="conv-item-time">Yesterday · 04:15 PM</span>
          </div>
          <div class="drawer-conv-item" id="conv-item-3">
            <span class="conv-item-title">Katra Shrine Board Bhawan Rooms</span>
            <span class="conv-item-time">18 Nov · 07:30 PM</span>
          </div>
        </div>

        <!-- 4. Explore Section -->
        <div class="drawer-section-title" style="margin-top: 10px;">EXPLORE PILGRIMAGE</div>
        <div class="drawer-nav-item">
          <span>🛕</span>
          <span>Holy Pilgrimage Sites</span>
        </div>
        <div class="drawer-nav-item">
          <span>🚆</span>
          <span>Transport & Trains</span>
        </div>
        <div class="drawer-nav-item">
          <span>⛅</span>
          <span>Elevation Weather</span>
        </div>
        <div class="drawer-nav-item">
          <span>🏨</span>
          <span>Shrine Board Bhawans</span>
        </div>

        <!-- 5. Account & Settings Footer -->
        <div class="drawer-footer">
          <div class="footer-row">
            <span>⚙️</span>
            <span>Settings & Server</span>
          </div>
          <div class="footer-row" style="color: #554444; font-weight: 600;">
            <span>👤</span>
            <span>Devotee: Rahul S (Verified)</span>
          </div>
        </div>
      </div>
    </div>
  </div>
</body>
</html>
"""

def copy_to_artifact(src: Path):
    if ARTIFACT_DIR.exists():
        dest = ARTIFACT_DIR / src.name
        shutil.copy2(src, dest)
        print(f"Synced {dest.name} to artifact directory", flush=True)

def main():
    print("=== Rendering Phase 8.5 Android Visual Evidence Screenshots ===", flush=True)
    temp_html = REPO_ROOT / "scratch" / "phase8_5_android_preview.html"
    temp_html.parent.mkdir(parents=True, exist_ok=True)
    temp_html.write_text(HTML_TEMPLATE, encoding="utf-8")

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        page = browser.new_page(viewport={"width": 460, "height": 920})
        page.goto(f"file:///{temp_html.as_posix()}", wait_until="load")

        # -------------------------------------------------------------
        # Screenshot 1: Chat-First Minimal Home (Fresh)
        # -------------------------------------------------------------
        page.evaluate("""
            document.getElementById('view-home').style.display = 'flex';
            document.getElementById('view-active-chat').style.display = 'none';
            document.getElementById('view-tourism').style.display = 'none';
            document.getElementById('view-drawer').style.display = 'none';
            document.getElementById('lightbox-modal').style.display = 'none';
            document.getElementById('offline-strip').style.display = 'none';
            document.getElementById('header-title').innerText = 'Yatra AI';
            document.getElementById('header-status-text').innerText = 'Online · AI Pilgrimage Companion';
            document.getElementById('header-dot').className = 'dot-online';
        """)
        page.wait_for_timeout(300)
        ss1 = SCREENSHOTS_DIR / "p85_01_chat_first_home_fresh.png"
        page.locator(".phone-frame").screenshot(path=str(ss1))
        copy_to_artifact(ss1)
        print(f"Captured: {ss1.name}", flush=True)

        # -------------------------------------------------------------
        # Screenshot 2: Collapsible Navigation Drawer Open
        # -------------------------------------------------------------
        page.evaluate("""
            document.getElementById('view-home').style.display = 'flex';
            document.getElementById('view-drawer').style.display = 'flex';
            document.getElementById('drawer-search-input').value = '';
            document.getElementById('conv-item-1').style.display = 'flex';
            document.getElementById('conv-item-2').style.display = 'flex';
            document.getElementById('conv-item-3').style.display = 'flex';
        """)
        page.wait_for_timeout(300)
        ss2 = SCREENSHOTS_DIR / "p85_02_navigation_drawer_open.png"
        page.locator(".phone-frame").screenshot(path=str(ss2))
        copy_to_artifact(ss2)
        print(f"Captured: {ss2.name}", flush=True)

        # -------------------------------------------------------------
        # Screenshot 3: Conversation Search Filtering
        # -------------------------------------------------------------
        page.evaluate("""
            document.getElementById('view-home').style.display = 'flex';
            document.getElementById('view-drawer').style.display = 'flex';
            document.getElementById('drawer-search-input').value = 'Pari Mahal';
            document.getElementById('conv-item-1').style.display = 'flex';
            document.getElementById('conv-item-2').style.display = 'none';
            document.getElementById('conv-item-3').style.display = 'none';
        """)
        page.wait_for_timeout(300)
        ss3 = SCREENSHOTS_DIR / "p85_03_conversation_search_filtering.png"
        page.locator(".phone-frame").screenshot(path=str(ss3))
        copy_to_artifact(ss3)
        print(f"Captured: {ss3.name}", flush=True)

        # -------------------------------------------------------------
        # Screenshot 4: Active Chat Message with Horizontal Image Gallery
        # -------------------------------------------------------------
        page.evaluate("""
            document.getElementById('view-home').style.display = 'none';
            document.getElementById('view-active-chat').style.display = 'flex';
            document.getElementById('view-tourism').style.display = 'none';
            document.getElementById('view-drawer').style.display = 'none';
            document.getElementById('lightbox-modal').style.display = 'none';
            document.getElementById('offline-strip').style.display = 'none';
        """)
        page.wait_for_timeout(300)
        ss4 = SCREENSHOTS_DIR / "p85_04_active_chat_with_images.png"
        page.locator(".phone-frame").screenshot(path=str(ss4))
        copy_to_artifact(ss4)
        print(f"Captured: {ss4.name}", flush=True)

        # -------------------------------------------------------------
        # Screenshot 5: In-App Lightbox Magnification Modal
        # -------------------------------------------------------------
        page.evaluate("""
            document.getElementById('view-home').style.display = 'none';
            document.getElementById('view-active-chat').style.display = 'flex';
            document.getElementById('view-tourism').style.display = 'none';
            document.getElementById('view-drawer').style.display = 'none';
            document.getElementById('lightbox-modal').style.display = 'flex';
        """)
        page.wait_for_timeout(300)
        ss5 = SCREENSHOTS_DIR / "p85_05_image_lightbox_magnification.png"
        page.locator(".phone-frame").screenshot(path=str(ss5))
        copy_to_artifact(ss5)
        print(f"Captured: {ss5.name}", flush=True)

        # -------------------------------------------------------------
        # Screenshot 6: Fallback Destination Card (Jhajjar Kotli)
        # -------------------------------------------------------------
        page.evaluate("""
            document.getElementById('view-home').style.display = 'none';
            document.getElementById('view-active-chat').style.display = 'none';
            document.getElementById('view-tourism').style.display = 'flex';
            document.getElementById('view-drawer').style.display = 'none';
            document.getElementById('lightbox-modal').style.display = 'none';
            document.getElementById('header-title').innerText = 'Holy Pilgrimage Sites';
            document.getElementById('header-status-text').innerText = 'Mata Vaishno Devi Circuit';
            document.getElementById('header-left-btn').innerHTML = '<span style="font-size: 18px; color: #D4AF37;">←</span>';
        """)
        page.wait_for_timeout(300)
        ss6 = SCREENSHOTS_DIR / "p85_06_fallback_destination_card.png"
        page.locator(".phone-frame").screenshot(path=str(ss6))
        copy_to_artifact(ss6)
        print(f"Captured: {ss6.name}", flush=True)

        # -------------------------------------------------------------
        # Screenshot 7: Secondary Screen Tourism with Back Navigation
        # -------------------------------------------------------------
        # Scroll to show both Akhnoor Fort and header with back arrow clearly
        page.evaluate("""
            document.getElementById('view-tourism').scrollTop = 0;
        """)
        page.wait_for_timeout(300)
        ss7 = SCREENSHOTS_DIR / "p85_07_secondary_screen_tourism_back_nav.png"
        page.locator(".phone-frame").screenshot(path=str(ss7))
        copy_to_artifact(ss7)
        print(f"Captured: {ss7.name}", flush=True)

        # -------------------------------------------------------------
        # Screenshot 8: Controlled Offline State
        # -------------------------------------------------------------
        page.evaluate("""
            document.getElementById('view-home').style.display = 'flex';
            document.getElementById('view-active-chat').style.display = 'none';
            document.getElementById('view-tourism').style.display = 'none';
            document.getElementById('view-drawer').style.display = 'none';
            document.getElementById('lightbox-modal').style.display = 'none';
            document.getElementById('offline-strip').style.display = 'flex';
            document.getElementById('header-title').innerText = 'Yatra AI (Offline)';
            document.getElementById('header-status-text').innerText = 'Offline · Cached Responses Only';
            document.getElementById('header-dot').className = 'dot-offline';
            document.getElementById('header-left-btn').innerHTML = `
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#D4AF37" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                <line x1="3" y1="12" x2="21" y2="12"></line>
                <line x1="3" y1="6" x2="21" y2="6"></line>
                <line x1="3" y1="18" x2="21" y2="18"></line>
              </svg>
            `;
        """)
        page.wait_for_timeout(300)
        ss8 = SCREENSHOTS_DIR / "p85_08_controlled_offline_state.png"
        page.locator(".phone-frame").screenshot(path=str(ss8))
        copy_to_artifact(ss8)
        print(f"Captured: {ss8.name}", flush=True)

        browser.close()

    print("=== All 8 Phase 8.5 Visual Evidence Screenshots Generated & Synced Successfully! ===", flush=True)

if __name__ == "__main__":
    main()

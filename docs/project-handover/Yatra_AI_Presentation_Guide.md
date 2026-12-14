# Yatra AI — Project Presentation & Live Demo Guide (12–14 Minutes)

> **Target Format:** 14 structured slides paced for a **12-minute presentation + 2–3 minute buffer** before university evaluators, highlighting architecture clarity, honest prototype boundaries, verified screenshots, and smooth three-person team handoffs.

---

## 1. Recommended 3-Member Team Presentation Split

Divide speaking roles strictly along the project's three natural technical divisions:

| Presenter | Assigned Division | Slides Covered | Core Ownership During Viva Q&A |
|---|---|---|---|
| **Team Member 1** | **Problem Context, Web & Native Android UI, Multilingual & Voice UX** | Slides 1–3, 7–8, 12 (Live Android Demo) | `frontend/src/`, `android/src/`, `LanguageContext`, `voiceInput.js` (`expo-speech-recognition`), `tts.js`, `SharedItineraryView` |
| **Team Member 2** | **System Architecture, AI Orchestration, RAG & FastAPI Backend** | Slides 4–6, 9, 13 (Live Web/API Demo) | `backend/main.py`, `routes/*`, `coordinator.py`, `central_agent.py` (14 tools), `rag/*`, `budget_engine.py`, `rpa_agent.py` |
| **Team Member 3** | **Database Engineering, Sharing RBAC, Security, Privacy, Testing & DevOps** | Slides 10–11, 14 | `mongo_store.py`, `auth_service.py`, `itinerary_collab_service.py`, `rate_limiter.py`, `privacy_service.py`, Render/Cloudflare/EAS |

---

## 2. Slide-by-Slide Outline, Screenshots & Timing (13 Minutes Total)

### Slide 1 — Title & Elevator Pitch *(0:45 — Member 1)*
- **Slide Visuals:** Yatra AI logo (`YatraLogo`), tagline: *"Unified Multilingual Pilgrimage & Tourism Assistant for Shri Mata Vaishno Devi & Jammu & Kashmir"*, Production Web URL (`https://yatra-ai.pages.dev`), Android APK identifier (`com.yatra.ai`), Team names/roll numbers & Guide name.
- **Speaker Notes:** Introduce the team and frame Yatra AI in one sentence: a cross-platform Web + native Android AI assistant uniting itinerary planning, altitude weather, transport/stay discovery, multilingual voice chat, and safe public/collaborative sharing.

### Slide 2 — Problem Statement & Real-World Motivation *(0:50 — Member 1)*
- **Slide Visuals:** 4-quadrant problem diagram: (1) Fragmented travel tools, (2) 1,260m elevation shifts (Katra `750m` -> Bhairon `2011m`), (3) Hindi/Urdu/Punjabi accessibility gap, (4) Unverified AI hallucinations on fares & bookings.
- **Speaker Notes:** Explain why generic chatbots fail pilgrims (wrong Katra/Bhawan temperatures, invented helicopter fares, English-only keyboard typing) and why Yatra AI combines deterministic data with conversational UX.

### Slide 3 — Project Scope & Honest System Boundaries *(0:45 — Member 1)*
- **Slide Visuals:** Clear two-column box: **Implemented Capabilities** vs **Intentional Academic Boundaries** (`DEMO — LOCAL MOCK PORTAL`, no live payments/IRCTC/Shrine scraping, zero audio recording storage).
- **Speaker Notes:** Proactively tell evaluators upfront: *"We do not pretend to process live payments or scrape IRCTC/Shrine Board portals — all data sources are tagged via explicit provenance badges and RPA runs in a mock HTML sandbox."* Evaluators respect technical honesty immediately.

### Slide 4 — System Architecture Overview *(1:15 — Member 2)*
- **Slide Visuals:** Render the clean architecture diagram below:

```mermaid
flowchart LR
    C["React 19 Web\n(Cloudflare Pages)"] --> API["FastAPI ASGI\nSecurity & Rate Limits\n(Render Docker)"]
    A["Expo SDK 58 Android\n(com.yatra.ai APK)"] --> API
    API --> COORD["Coordinator & Central Agent\nGroq gpt-oss-20b/120b + 14 Tools"]
    COORD --> RAG["Local RAG\n256-dim Hash Vectorizer"]
    COORD --> ENG["Deterministic Engines\nDecimal Budget | 4-Alt Weather | Schedules"]
    API --> DB[("MongoDB Atlas\n15 Collections + TTL")]
```

- **Speaker Notes:** Walk left-to-right: two thin cross-platform clients -> FastAPI security middleware (`CorrelationId`, body limit, right-boundary proxy IP rate limiting, CSRF, CORS) -> AI & deterministic engines -> MongoDB Atlas + curated JSON catalogs.

### Slide 5 — AI Agent Orchestration & Anti-Hallucination Design *(1:15 — Member 2)*
- **Slide Visuals:** Diagram showing `coordinator.py` -> `central_agent.py` (14 `@tool` bindings + `llm_circuit_breaker`) + `orchestrator.py` + `budget_engine.py` (`Decimal` math).
- **Speaker Notes:** Emphasize two points examiners love: (1) We don't ask the LLM to invent fares or weather — it executes Python tools over verified datasets and Open-Meteo; (2) If Groq times out (`4.0s`) or hits rate limits, our circuit breaker cleanly switches to deterministic fallbacks.

### Slide 6 — Local RAG & Curated J&K Knowledge Graph *(1:00 — Member 2)*
- **Slide Visuals:** 4-stage pipeline diagram: `DomainRelevanceClassifier` -> `QueryTerminologyNormalizer` -> `DomainTermEmbeddingModel` (256-dim) -> `VectorStore` (cosine `>= 0.25`) + screenshot [`ui_phase8_3_01_tourism_catalogue_with_photos.png`](file:///C:/Users/praga/OneDrive/Documents/Minor%20Project/yatra-ai/docs/screenshots/ui_phase8_3_01_tourism_catalogue_with_photos.png).
- **Speaker Notes:** Explain why a lightweight 256-dim feature-hash retriever over 6 curated KB files + 43 J&K verified destinations runs in milliseconds with zero paid vector DB or heavy PyTorch RAM overhead.

### Slide 7 — Cross-Platform UX Parity: Web & Native Android *(1:00 — Member 1)*
- **Slide Visuals:** Side-by-side comparison screenshots from `docs/screenshots/cross_platform_parity/`:
  - [`parity_assistant_comparison.png`](file:///C:/Users/praga/OneDrive/Documents/Minor%20Project/yatra-ai/docs/screenshots/cross_platform_parity/parity_assistant_comparison.png)
  - [`parity_weather_comparison.png`](file:///C:/Users/praga/OneDrive/Documents/Minor%20Project/yatra-ai/docs/screenshots/cross_platform_parity/parity_weather_comparison.png)
- **Speaker Notes:** Highlight parity across React 19 Web (`yatra-ai.pages.dev`) and Expo SDK 58 Android (`com.yatra.ai`), showcasing the 4-altitude Katra–Ardhkuwari–Bhawan–Bhairon weather view and destination photo lightbox (`p86_08` / `p86_09`).

### Slide 8 — Multilingual Support & Direct In-App Android Voice *(1:00 — Member 1)*
- **Slide Visuals:** Screenshot [`p86_06_android_active_conversation.png`](file:///C:/Users/praga/OneDrive/Documents/Minor%20Project/yatra-ai/docs/screenshots/phase8_6_visual_redesign/p86_06_android_active_conversation.png) + Independence Matrix (`UI` vs `AI` vs `Voice/TTS` across `en`, `hi`, `ur`, `pa`) + Voice State Flow (`Tap Mic -> RECORD_AUDIO -> In-App Listening -> Editable Draft -> Explicit Send`).
- **Speaker Notes:** Explain Phase 8.8.121: tapping the mic inside Android opens direct in-app recognition (`expo-speech-recognition`, `persist: false`), never pops open the keyboard, and never auto-submits voice transcripts accidentally.

### Slide 9 — Transport, Curated Discovery & Simulated Booking Flow *(0:55 — Member 2)*
- **Slide Visuals:** Screenshots:
  - [`web_test_4_delhi_jammu_flights.png`](file:///C:/Users/praga/OneDrive/Documents/Minor%20Project/yatra-ai/docs/screenshots/web_test_4_delhi_jammu_flights.png) (Multi-flight comparison)
  - [`ui_test_17_simulated_booking_pass.png`](file:///C:/Users/praga/OneDrive/Documents/Minor%20Project/yatra-ai/docs/screenshots/ui_test_17_simulated_booking_pass.png) (Mock pass + PDF export)
- **Speaker Notes:** Walk through the human-in-the-loop booking workflow (`/rpa/workflow/start` -> user confirmation modal -> `/resume`), `rpa_agent.py` mock HTML automation, and pure-Python PDF pass stamped `DEMO — LOCAL MOCK PORTAL`.

### Slide 10 — Database Design & Dual-Mode Itinerary Sharing *(1:00 — Member 3)*
- **Slide Visuals:** Table summary of **15 MongoDB collections** + TTL eviction (`auth_otp_challenges`, `auth_sessions`, `chat_sessions`, `itinerary_invites`), plus visual comparison of **`PUBLIC_READ`** (zero login, sanitized browser link) vs **`COLLAB_INVITE`** (`OWNER`/`EDITOR`/`VIEWER`, `version` optimistic concurrency, 25-step undo).
- **Speaker Notes:** Emphasize why `PUBLIC_READ` links strip PII on the server (`sanitize_itinerary_data_for_public`) so relatives need neither login nor Android installation to view plans safely.

### Slide 11 — Security, Privacy & Cloud Operations *(1:00 — Member 3)*
- **Slide Visuals:** Security checklist shield: Passwordless Email OTP (Brevo), HMAC-SHA256 hashed tokens, `X-Requested-With` CSRF, right-boundary `TRUSTED_PROXY_HOPS` rate limiting, 18+ consent audit, `DELETE MY ACCOUNT` cascade, PII log masking (`utils/masking.py`), staging fail-closed guards.
- **Speaker Notes:** Briefly explain proxy-safe rate limiting and why SQLite is strictly barred in staging/production (`validate_production_startup_config`).

### Slide 12 — Testing, Quality Assurance & Verification Honesty *(0:55 — Member 3)*
- **Slide Visuals:** Test pyramid graphic: **134 Python modules** (`315 passed, 1 expected offline Atlas skip`), **20 Web suites** (`96/96`), **42 Android suites** (`239/239`), Chrome DevTools live audit on `f3d66bf`, and EAS Demo APK `cef3519e`.
- **Speaker Notes:** State clearly what automated suites verify vs what still depends on live physical device execution (mic verification on APK `cef3519e`).

### Slide 13 — Live System Demonstration *(2:00 — Member 1 Android + Member 2 Web)*
*(Follow exact Live Demo Script in Section 3 below!)*

### Slide 14 — Limitations, Future Scope & Conclusion *(0:45 — Member 3)*
- **Slide Visuals:** Honest roadmap: Licensed OTA/IRCTC/Shrine APIs via `ProviderRegistry` -> Redis multi-worker scaling -> Dense multilingual RAG upgrade -> Formal legal/DPO review -> Physical device QA & Play Store release.
- **Speaker Notes:** Thank evaluators and open the floor for Viva questions.

---

## 3. Live Demonstration Script (Fail-Safe Steps)

> **Crucial Pre-Demo Step (2 Minutes Before Presenting):**
> Visit `https://yatra-ai-smap.onrender.com/api/health/ready` in a browser tab so Render wakes cleanly from free-tier sleep *before* evaluators watch! Keep `docs/screenshots/` open in an alternate folder tab as instant backup if conference room Wi-Fi drops.

1. **Web Guest AI & Structured Cards (`https://yatra-ai.pages.dev`) — Member 2 (~45s):**
   - Click straight into Guest Mode (zero login required).
   - Send: `"Plan a 3-day Vaishno Devi trip for 2 people under 15000"` -> point out the structured itinerary, Decimal budget breakdown, and provenance badges.
   - Switch AI language to **Hindi (`hi`)** while keeping UI English -> ask `"Bhawan ka weather kaisa hai?"` -> show 4-altitude temperatures (`WeatherCard`) + play localized TTS brief clip.
2. **Zero-Login Public Itinerary Sharing (`PUBLIC_READ`) — Member 3 (~30s):**
   - Open/generate an itinerary -> copy `PUBLIC_READ` link -> open it in a **private/incognito browser window** to prove to evaluators that zero login and zero Android installation are required and zero emails/booking refs appear.
3. **Native Android APK Demo (`com.yatra.ai`, Build `cef3519e`) — Member 1 (~45s):**
   - Mirror phone screen or hold device clearly -> open Yatra AI -> show chat-first layout & navigation drawer.
   - Tap the **In-App Microphone Button** (`Phase 8.8.121`), speak a phrase (e.g., *"Show Katra hotels"*), show live transcript appearing inside the composer **without popping up the keyboard and without auto-sending**, then tap Send -> show hotel cards / destination gallery lightbox.

---

## 4. Recommended Curated Screenshot Gallery (`docs/screenshots/`)

| Slide / Section | Exact Existing Repo Screenshot Path |
|---|---|
| Web Welcome & Active Chat | `docs/screenshots/phase8_6_visual_redesign/p86_01_web_desktop_welcome.png`, `p86_02_web_desktop_active_chat.png` |
| Web vs Android Parity | `docs/screenshots/cross_platform_parity/parity_assistant_comparison.png`, `parity_weather_comparison.png`, `parity_booking_comparison.png` |
| 4-Altitude Weather Chart | `docs/screenshots/web_reg_4_altitude.png` |
| 43 Destinations & Lightbox | `docs/screenshots/ui_phase8_3_01_tourism_catalogue_with_photos.png`, `phase8_6_visual_redesign/p86_09_android_image_lightbox.png` |
| Multi-Airline Flights & Trains | `docs/screenshots/web_test_4_delhi_jammu_flights.png`, `web_test_2_delhi_katra_trains.png` |
| Itinerary & Sightseeing | `docs/screenshots/phase8_8_36_dedicated_full_itinerary_view.png`, `web_reg_2_sightseeing.png` |
| Android Drawer & Screens | `docs/screenshots/phase8_6_visual_redesign/p86_05_android_chat_first_home.png`, `p86_07_android_navigation_drawer.png`, `p86_12_android_booking_interface.png` |
| Simulated Booking Pass | `docs/screenshots/ui_test_17_simulated_booking_pass.png` |


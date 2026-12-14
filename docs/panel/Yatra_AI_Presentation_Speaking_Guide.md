# Yatra AI — Presentation Speaking Guide (12–14 Minutes)

> **Goal:** Speak smoothly without reading dense walls of text from slides. Use concise visuals on screen while each teammate delivers crisp, natural explanations.

---

## Live Links Slide (Include Early — e.g. Slide 2 or Handout Card)
- **Yatra AI — Live Web Application:** https://yatra-ai.pages.dev *(Cloudflare Pages)*
- **Yatra AI — Backend API:** https://yatra-ai-smap.onrender.com *(FastAPI on Render — remember to open `/api/health/ready` 2 min prior so free-tier cold start sleeps are already awake!)*
- **Yatra AI — Latest Android APK (College Demo):** https://expo.dev/artifacts/eas/aSFbAAOQ4Qq8WxOPhlan5hJdLfMGvQA0X1tH4ZSVDog.apk
  - `com.yatra.ai` \| `v1.0.0` \| Build ID: `cef3519e-5359-443c-82dc-f1dd10c8df34` *(Demo build, not Play Store; requires internet & install permission from browser/file manager; physical phone QA pending)*
- **EAS Build Details:** https://expo.dev/accounts/pragatii_07/projects/yatra-ai/builds/cef3519e-5359-443c-82dc-f1dd10c8df34

---

## Presenter Assignments & Time Budget (~13 Minutes + Q&A)

| Presenter | Division | Slides Covered |
|---|---|---|
| **Presenter 1** | **Frontend (Web, Android & Multilingual/Voice)** | Slides 1–3, 6, 10 *(Android Demo)* |
| **Presenter 2** | **AI, RAG & FastAPI Backend** | Slides 4–5, 7, 10 *(Web Chat Demo)* |
| **Presenter 3** | **Database, Sharing, Security, Testing & Conclusion** | Slides 8–9, 11–13 |

---

## Slide-by-Slide Script & Visual Cues

### Slide 1 — Title & Live Project Access *(0:40 — Presenter 1)*
- **On Slide:** Project Name (*Yatra AI — Unified Multilingual Pilgrimage & Tourism Assistant*), Team & Guide details, Web & Demo APK URLs (+ optional generated QR codes pointing strictly to those exact URLs).
- **What to Say:** *"Good morning, respected faculty and panel members. Today we present **Yatra AI**, our cross-platform Web and native Android assistant designed specifically for **Shri Mata Vaishno Devi** and **Jammu & Kashmir tourism**. Evaluators can also access our live Cloudflare website or inspect our latest college-demo Android APK build linked right on this slide."*

### Slide 2 — Problem Statement & Why Yatra AI? *(0:55 — Presenter 1)*
- **On Slide:** Four pain points (1. Scattered websites, 2. `750 m` Katra to `2011 m` Bhairon elevation shifts, 3. Hindi/Urdu/Punjabi accessibility barriers, 4. Generic chatbots hallucinating fares) vs Yatra AI's unified solution + clear prototype scope badge.
- **What to Say:** *"Currently, pilgrims—especially families with senior citizens—juggle IRCTC, hotel portals, static blogs, and weather apps while facing language hurdles. Meanwhile, generic AI chatbots often guess wrong train numbers or give a single Katra town temperature when Bhairon Temple up the 13 km mountain trek is much colder. **Yatra AI** unifies planning, four-language access, and grounded travel data in one platform—while transparently keeping payments and portal booking inside an academic mock sandbox."*

### Slide 3 — Cross-Platform Frontend (Web & Native Android + Voice) *(1:10 — Presenter 1)*
- **On Slide:** Side-by-side screenshots (`parity_assistant_comparison.png`, `parity_weather_comparison.png`) + key bullet contrast (React 19 + Vite on Web vs Expo SDK 58 on Android, independent UI/AI/Voice across `en`/`hi`/`ur`/`pa`, direct in-app voice).
- **What to Say:** *"We built two coordinated clients. Our React web app runs in any browser with zero installation—critical for opening shared trip links. Our native Android APK adds encrypted `SecureStore` tokens, offline draft caching, and direct in-app speech recognition (`expo-speech-recognition`) in Indian English, Hindi, Urdu, and Punjabi—never opening the keyboard, never storing raw audio (`persist: false`), and never auto-sending spoken text without user review."*

### Slide 4 — System Architecture & FastAPI Backend *(1:15 — Presenter 2)*
- **On Slide:** Simple 3-tier flowchart (Web & Android -> FastAPI Middleware -> Coordinator/LLM/RAG/Engines -> MongoDB Atlas & Curated JSONs).
- **What to Say:** *"Let's look at how everything communicates. Both React Web and Android act as thin, untrusted clients communicating over HTTPS to a single **Python FastAPI** modular monolith hosted on Render. First, every request passes through security middleware checking request size, proxy-aware rate limits, CSRF headers, and CORS origins. Then FastAPI routes requests to our Coordinator and Domain Engines, storing persistent state cleanly in MongoDB Atlas. Keeping all keys, budget math, and permissions inside FastAPI ensures no secret ever touches user devices."*

### Slide 5 — AI Agent Orchestration & Grounded RAG *(1:20 — Presenter 2)*
- **On Slide:** Two compact boxes: (A) `Coordinator` -> `Groq (openai/gpt-oss-20b)` + `14 Tools` + `Decimal Budget Engine` + `Circuit Breaker`; (B) 4-Step RAG (`Classifier -> Normalizer -> 256-dim Hashing -> VectorStore >= 0.25`).
- **What to Say:** *"A key engineering decision was preventing AI hallucinations. Instead of asking an LLM to invent hotel prices or arithmetic from memory, our Central Agent uses Groq's fast LPU inference purely for multilingual reasoning and **tool selection across 14 grounded Python tools**. Monetary sums run strictly in fixed-point Python **`Decimal`** math, and if Groq hits a 4-second timeout or rate limit, our **circuit breaker** falls back cleanly to deterministic engines. For pilgrimage FAQs, our custom lightweight **RAG pipeline** retrieves curated chunks using **256-dimensional signed feature hashing**—requiring zero heavy transformer RAM and zero paid Pinecone hosting."*

### Slide 6 — Key Functional Modules (43 Destinations, 4-Altitude Weather & Schedules) *(0:55 — Presenter 1)*
- **On Slide:** Screenshots (`ui_phase8_3_01_tourism_catalogue_with_photos.png`, `web_reg_4_altitude.png`, `web_test_4_delhi_jammu_flights.png`).
- **What to Say:** *"Beyond chat, users explore 43 curated J&K attractions with validated Wikimedia photos, live Open-Meteo forecasts across all four trek altitudes (`Katra 750 m` through `Bhairon 2011 m`), and curated train, multi-operator bus, hotel, and multiple airline schedules—every card clearly displaying a **Provenance Badge** distinguishing live weather from curated schedule snapshots."*

### Slide 7 — Itinerary Editing, Sharing & Simulated Booking Workflow *(1:05 — Presenter 2)*
- **On Slide:** Visual comparison (`PUBLIC_READ` browser link vs `COLLAB_INVITE` team access) + Booking flow (`Draft -> Human Review -> Playwright Local Mock HTML -> Demo PDF Pass`).
- **What to Say:** *"Itineraries support partial edits with **Preview -> Apply -> 25-step Undo** and version conflict checks (`409`) so collaborators never overwrite each other. Sharing has two strictly separate modes: `COLLAB_INVITE` assigns logged-in `VIEWER`/`EDITOR` permissions, while `PUBLIC_READ` opens directly in any browser without login or APK install, with all emails and phone numbers stripped on the server. Finally, our booking flow pauses for human approval, runs Playwright against a **local temporary mock HTML portal**, and exports a pure-Python PDF stamped `DEMO — LOCAL MOCK PORTAL`."*

### Slide 8 — Database Design & Privacy/Security Controls *(1:05 — Presenter 3)*
- **On Slide:** Clean summary of 15 MongoDB collections + TTL auto-expiry + Security shield (Passwordless Email OTP via Brevo, HMAC-hashed tokens, `HttpOnly`/`SecureStore`, `X-Requested-With` CSRF, PII masking, 18+ consent, `DELETE MY ACCOUNT`).
- **What to Say:** *"We store persistent data in **MongoDB Atlas** across 15 collections covering users, hashed OTPs, HMAC-hashed sessions, itineraries, team invites, chats, workflows, bookings, and consent logs—using **TTL indexes** to automatically purge expired OTPs and temporary sessions (while SQLite is blocked in production and reserved strictly for offline tests). Instead of vulnerable passwords, users sign in via 6-digit Email OTP. Privacy controls enforce 18+ consent, scrub PII from logs, and cascade-delete all user data on typing `DELETE MY ACCOUNT`."*

### Slide 9 — Testing, Quality Assurance & Verification *(1:00 — Presenter 3)*
- **On Slide:** Clean test table (`134` Python / `20` Web / `42` Android test files; baselines `315 pass + 1 skip`, `96/96`, `239/239`; live Render/Cloudflare sync; EAS Demo APK `cef3519e`).
- **What to Say:** *"We verified functionality across **196 automated test files**: backend API, security, budget, RAG, and sharing checks (`315` core tests passed with `1` expected offline Atlas skip), frontend suites (`96/96`), and Android contract/voice state suites (`239/239`). Live Render and Cloudflare deployments were verified synchronized on Read-Only Chrome inspection, and our college demo APK compiled cleanly on EAS—while honestly noting that physical Android phone mic testing on that final APK awaits hands-on device execution."*

### Slide 10 — Live System Demonstration *(2:30 — Presenter 2 Web + Presenter 1 Android)*
*(Follow the Live Demo Flow from the Panel Guide:)*
1. **Presenter 2 (Web):** Open `https://yatra-ai.pages.dev` in Guest Mode -> ask for 3-day budget trip -> show 4-altitude weather provenance card -> switch AI response language to Hindi (`hi`) & play TTS -> share a `PUBLIC_READ` link and open it cleanly in an **Incognito tab** -> step briefly to mock booking PDF (`DEMO — LOCAL MOCK PORTAL`).
2. **Presenter 1 (Android Phone / Backup Screenshots):** Tap in-app microphone button -> show listening state without keyboard popup -> review non-auto-submitted text -> send -> inspect hotel/destination card & navigation drawer.

### Slide 11 — Honest Limitations & Future Enhancements *(0:55 — Presenter 3)*
- **On Slide:** Left: Honest Current Boundaries (simulated booking/schedules, lightweight 256-dim hash RAG, Render free-tier cold start, pending physical phone QA & formal legal/DPO policy review). Right: Modular Upgrade Path (partner OTA/Shrine APIs, Redis multi-worker rate limits, dense neural RAG, Play Store release).
- **What to Say:** *"To be transparent: Yatra AI is a complete academic prototype, not a commercial ticketing gateway. Booking and schedules use curated/mock sandboxes, Render free hosting wakes from idle sleep in ~30–50 seconds, and formal legal review plus physical QA on the new APK remain pending. Crucially, our adapter and rate-limiter interfaces are already designed so real APIs and Redis plug in later without rewriting the app."*

### Slide 12 — Conclusion & Q&A *(0:30 — Presenter 3)*
- **On Slide:** "Thank You — Ready for Questions" + Live Website & Demo APK links + 3 key takeaway bullets.
- **What to Say:** *"In summary, Yatra AI brings accessible, four-language, hallucination-mitigated pilgrimage planning to both browsers and Android phones with transparent boundaries and full-stack verification. Thank you—we welcome your questions."*


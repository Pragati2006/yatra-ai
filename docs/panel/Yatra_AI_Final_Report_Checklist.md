# Yatra AI — Final Academic Project Report Preparation Checklist

> **Purpose:** Use this practical checklist while compiling your final formatted university project report (`Word` / `LaTeX`). Every item reflects **only verified facts, real diagrams, and existing screenshots** inside `yatra-ai`—zero fabricated citations, fake benchmarks, or unverified claims.

---

## Live Project Reference Block (Include in Appendix / System Access Section)
- **Live Web Application:** https://yatra-ai.pages.dev *(Cloudflare Pages)*
- **Deployed Backend API:** https://yatra-ai-smap.onrender.com *(FastAPI on Render)*
- **College Demo Android APK (`com.yatra.ai`, v1.0.0):** https://expo.dev/artifacts/eas/aSFbAAOQ4Qq8WxOPhlan5hJdLfMGvQA0X1tH4ZSVDog.apk *(Build ID: `cef3519e-5359-443c-82dc-f1dd10c8df34` — demo build, not Play Store)*
- **EAS Build Details:** https://expo.dev/accounts/pragatii_07/projects/yatra-ai/builds/cef3519e-5359-443c-82dc-f1dd10c8df34

---

## 1. Required University Front-Matter Sections (Custom Info to Fill)
- [ ] **Title Page:** University/college logo, department, project title (*Yatra AI — Unified Multilingual Pilgrimage & Tourism Assistant*), `[Fill: Team Member Names & Roll Numbers]`, `[Fill: Guide Name & Designation]`, Academic Session.
- [ ] **Certificate Page:** Signed faculty mentor & HOD certificate template matching university formatting.
- [ ] **Declaration & Acknowledgement:** Originality statement (disclosing open-source frameworks and clearly noting simulated mock booking flows).
- [ ] **Abstract:** 150–250 words summarizing problem (fragmented SMVD/J&K planning + language + hallucinations), hybrid FastAPI/Groq/RAG/React/Expo solution, and honest mock boundaries.
- [ ] **Table of Contents, List of Figures, List of Tables, List of Abbreviations** (`APK`, `API`, `ASGI`, `CORS`, `CSRF`, `CSP`, `EAS`, `HMAC`, `LLM`, `OTP`, `PII`, `RAG`, `RBAC`, `RPA`, `SMVD`, `SSE`, `TTS`, `TTL`).

---

## 2. Core Report Chapters & Verified Content Checklist

### Chapter 1 & 2 — Introduction, Problem Definition & Objectives
- [ ] Explain Shri Mata Vaishno Devi & Jammu & Kashmir pilgrim pain points (fragmented transport/hotel tools, `750 m` Katra to `2011 m` Bhairon elevation shifts, Hindi/Urdu/Punjabi language gap, generic chatbot price hallucinations).
- [ ] State concrete objectives (cross-platform Web + Android, Guest-to-OTP continuity, 4-language independence, grounded tool-calling + RAG, dual-mode sharing, simulated mock booking).
- [ ] Define clear scope boundaries (in-scope planning/AI/sharing vs simulated payment/ticketing sandbox).

### Chapter 3 — Literature Survey & Comparative Analysis
- [ ] Add `[Fill: Verified peer-reviewed IEEE/ACM/Springer papers or official technical documentation read by team]` (**never copy unverified or AI-invented citations**).
- [ ] Include comparison table: *Generic Un-grounded Chatbots vs Static Portals vs Commercial OTAs vs Yatra AI* across altitude weather, language independence, `Decimal` budgets, guest mode, and public browser sharing.

### Chapter 4 — System Requirements Analysis
- [ ] **Functional Requirements:** Conversational AI + streaming, Guest exploration + OTP adoption, itinerary generation + preview/apply/undo, `PUBLIC_READ` vs `COLLAB_INVITE` sharing, 4-language UI/AI/Voice, 43-destination explorer + 4-altitude weather, simulated RPA booking + demo PDF, 18+ consent + account deletion.
- [ ] **Non-Functional Requirements:** Security (`HMAC` tokens, CSRF, CORS, proxy-safe rate limits), resilience (`4.0s` LLM timeout + circuit breaker + offline client drafts), cross-platform parity, resource efficiency (`256`-dim local RAG).
- [ ] **Verified Tech Stack Table:** React `19.2.8` + Vite `8.3.0`, Expo SDK `~58.1.1` + React Native `0.88.1` + `expo-speech-recognition ^58.2.0`, Python `3.12` + FastAPI `0.128.6` + Pydantic `2.11.7`, `langchain-groq` (`openai/gpt-oss-20b` & `120b`), PyMongo `4.18.3` (Atlas + SQLite local test fallback), Open-Meteo, Brevo, Playwright, Render, Cloudflare Pages, Expo EAS.

### Chapter 5 & 6 — System Architecture & Module Design
- [ ] Explain three-tier decoupling cleanly (Clients -> FastAPI Edge + Middleware -> Coordinator/AI/RAG/Deterministic Engines -> MongoDB Atlas + Curated JSONs).
- [ ] Document **AI & Multi-Agent System** accurately (explicitly state: custom coordinator + `ChatGroq` + 14 bound tools + circuit breaker + `Decimal` budget engine; **NO LangGraph/AutoGen**).
- [ ] Document **Local RAG System** honestly (Classifier -> Terminology Normalizer -> **256-dim signed feature hashing** -> Cosine `>= 0.25` against `vector_store.json`; explicitly state **NO neural transformers/Pinecone/ChromaDB**).
- [ ] Document **Frontend & Android Modules** (12 inline chat cards, provenance popovers, custom XSS-safe Markdown parser, `SecureStore` vs `AsyncStorage`, `app.config.js`, direct in-app voice `persist: false` + non-auto-submit).
- [ ] Document **Itinerary & Booking Modules** (`Preview -> Apply -> 25-step Undo`, optimistic concurrency `version` / `409 Conflict`, sanitized `PUBLIC_READ` vs `COLLAB_INVITE`, human-in-the-loop Playwright **local mock HTML sandbox** + pure-Python `DEMO` PDF).

### Chapter 7 — Database & Security Design
- [ ] List the **15 MongoDB collections** grouped clearly (identity/OTP/sessions, itineraries/members/invites, chats/workflows, bookings/consents/deletions, destination/yatra catalogs) and explain **TTL auto-purge indexes** + SQLite local-test-only fallback. *(Do not guess any masked production DB name.)*
- [ ] Document **Security & Privacy** (Passwordless Email OTP, HMAC `token_hash`, `HttpOnly` cookies / `SecureStore`, `X-Requested-With` CSRF, right-boundary proxy rate limiting, PII log masking, 18+ consent, `DELETE MY ACCOUNT`, pending formal legal/DPO review notice).

### Chapter 8 & 9 — Testing, Results, Limitations & Conclusion
- [ ] State exact test totals accurately: **196 test files** (`134` Python, `20` Web, `42` Android); historical baselines **`315` pass + `1` expected offline Atlas skip** (backend), **`96/96`** (Web), **`239/239`** (Android manifest suites).
- [ ] State live checks accurately: Render & Cloudflare Pages confirmed synced on `f3d66bf` via Chrome DevTools; EAS Demo APK `cef3519e` generated cleanly; **physical Android hardware testing & live mic check still pending unless executed before submission**.
- [ ] Do **not** insert invented latency benchmarks or fake load-test charts; record only measured times if your team runs real benchmarks before printing.
- [ ] State honest limitations (mock booking/curated schedules, feature-hash RAG trade-off, Render free-tier cold start, pending legal/license/device checks) and clear future scope.

---

## 3. Essential Diagrams to Include (Clean Vectors / Draw.io / Mermaid)
- [ ] **Figure 1:** Three-Tier System Architecture Diagram (Clients -> FastAPI Security Middleware -> AI/RAG/Deterministic Engines -> MongoDB Atlas & Curated JSONs + External APIs).
- [ ] **Figure 2:** End-to-End Request Lifecycle Sequence Diagram (`POST /api/chat` -> Coordinator -> Tool Call / Fallback -> Persistence -> Card UI).
- [ ] **Figure 3:** 4-Stage Local RAG Pipeline Flowchart (Classifier -> Normalizer -> 256-dim Hash Embedder -> Cosine Vector Store).
- [ ] **Figure 4:** Dual-Mode Itinerary Sharing Diagram (`PUBLIC_READ` zero-login sanitized browser viewer vs `COLLAB_INVITE` RBAC + `409` OCC).
- [ ] **Figure 5:** Android Direct In-App Speech Recognition State Flow (`IDLE -> PERMISSION -> LISTENING (persist: false) -> EDITABLE DRAFT -> SEND`).
- [ ] **Figure 6:** Conceptual Database Collection Relationship Diagram (Users -> Sessions/OTPs/Bookings/Consents & Itineraries -> Members/Invites).

---

## 4. Curated Screenshots Ready to Embed (`docs/screenshots/`)
Use these **already-verified** repository screenshots rather than creating mockups:
- [ ] Web Welcome & Active Chat: `docs/screenshots/phase8_6_visual_redesign/p86_01_web_desktop_welcome.png`, `p86_02_web_desktop_active_chat.png`
- [ ] Web vs Android Cross-Platform Parity: `docs/screenshots/cross_platform_parity/parity_assistant_comparison.png`, `parity_weather_comparison.png`, `parity_booking_comparison.png`
- [ ] 4-Altitude Weather Screen: `docs/screenshots/web_reg_4_altitude.png`
- [ ] 43 Destinations & Photo Lightbox: `docs/screenshots/ui_phase8_3_01_tourism_catalogue_with_photos.png`, `docs/screenshots/phase8_6_visual_redesign/p86_09_android_image_lightbox.png`
- [ ] Multi-Airline Flights & Trains: `docs/screenshots/web_test_4_delhi_jammu_flights.png`, `docs/screenshots/web_test_2_delhi_katra_trains.png`
- [ ] Dedicated Itinerary & Sightseeing Views: `docs/screenshots/phase8_8_36_dedicated_full_itinerary_view.png`, `docs/screenshots/web_reg_2_sightseeing.png`
- [ ] Android App Screens: `docs/screenshots/phase8_6_visual_redesign/p86_05_android_chat_first_home.png`, `p86_07_android_navigation_drawer.png`, `p86_12_android_booking_interface.png`
- [ ] Simulated Booking Pass: `docs/screenshots/ui_test_17_simulated_booking_pass.png`
- [ ] *(Optional before final submission)* Capture live screenshots from installed Demo APK `cef3519e` on physical Android phone showing direct mic listening UI once tested!

---

## 5. Genuine Technical References to List (Zero Fake Academic Citations)
- FastAPI Official Documentation — https://fastapi.tiangolo.com/
- React 19 Documentation — https://react.dev/
- Expo SDK 58 & `expo-speech-recognition` Documentation — https://docs.expo.dev/
- MongoDB Atlas & TTL Indexes Manual — https://www.mongodb.com/docs/
- GroqCloud API Documentation — https://console.groq.com/docs/
- Open-Meteo Forecast API Documentation — https://open-meteo.com/en/docs
- Playwright Python Documentation — https://playwright.dev/python/
- `[Fill: Verified IEEE/ACM/Springer research papers personally reviewed by your team]`


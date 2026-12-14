# Yatra AI — Team Responsibility & Shared Knowledge Guide

> **Golden Rule for Evaluation:** Even though our codebase spans three technical divisions (**Frontend**, **AI & Backend**, and **Data & Database**), **every team member must be able to explain the entire system end-to-end at a solid technical level**, while the assigned owner goes extra deep in their division.

---

## Live Project Links (Every Member Must Know These)
- **Live Web App:** https://yatra-ai.pages.dev *(Cloudflare Pages)*
- **Live Backend API:** https://yatra-ai-smap.onrender.com *(FastAPI on Render Docker)*
- **Latest College Demo APK (`com.yatra.ai`, v1.0.0):** https://expo.dev/artifacts/eas/aSFbAAOQ4Qq8WxOPhlan5hJdLfMGvQA0X1tH4ZSVDog.apk *(Build ID: `cef3519e-5359-443c-82dc-f1dd10c8df34` — demo build, needs internet, requires browser/file-manager install approval; physical phone QA pending)*
- **EAS Build Details:** https://expo.dev/accounts/pragatii_07/projects/yatra-ai/builds/cef3519e-5359-443c-82dc-f1dd10c8df34

---

## Core Baseline EVERY Team Member Must Know (All Divisions)
Regardless of your assigned part, be ready to answer:
1. **30-second pitch:** Yatra AI unifies planning for Shri Mata Vaishno Devi & Jammu & Kashmir across React Web and Expo Android, combining 4-language AI + deterministic budgets + 4-altitude weather + curated travel/43 destinations + safe sharing + mock booking sandbox.
2. **Exact Tech Stack:** React 19 + Vite (`Web`), Expo SDK 58 + RN (`Android`), FastAPI + Python 3.12 (`Backend`), Groq `openai/gpt-oss-20b`/`120b` (`LLM`), 256-dim deterministic feature-hashing (`Local RAG`), MongoDB Atlas (`Database`), Open-Meteo (`Weather`), Brevo (`OTP Email`), Playwright (`Local Mock RPA`).
3. **Critical Honesty Checks:**
   - NO LangGraph, AutoGen, Pinecone, or ChromaDB.
   - Booking, payments, and Playwright RPA run strictly inside a **simulated local mock portal (`DEMO — LOCAL MOCK PORTAL`)**.
   - Physical Android phone testing of APK `cef3519e` and formal legal/DPO policy sign-off remain pending.
   - Render free tier has ~30–50s wake-up delay after idle.

---

## Division 1: Frontend (React Web App & Expo Android App)

### Responsibilities & Key Conceptual Modules
- **Web Interface:** Single-page React 19 application (`App.jsx`), streaming/card AI Chat (`AIChat`, 12 structured card types, provenance source popovers), Itinerary builder & diff editor (`ItinerariesView`), unauthenticated public viewer (`SharedItineraryView` at `/shared/:token`), 43-destination browser, Weather/Transport/Booking/Settings/Privacy views, and Cloudflare `_headers` CSP rules.
- **Native Android App:** Chat-first React Native + Expo SDK 58 app (`com.yatra.ai`), drawer + stack navigation, encrypted Keystore auth storage (`expo-secure-store`) vs draft storage (`AsyncStorage`), offline status/connection modals, native TTS (`expo-speech`), dynamic manifest safety (`app.config.js`), and **direct in-app speech recognition (`expo-speech-recognition`)**.
- **Client Engineering:** Multilingual `LanguageContext` keeping UI/AI/Voice independent across `en`/`hi`/`ur`/`pa`, XSS-safe custom Markdown rendering, PDF/pass helpers, and Web/Android client tests (`20` Web + `42` Android `.test.mjs` suites).

### Core Workflows Owned
- Guest draft caching -> OTP modal/screen -> smooth `/transfer-*` adoption without data loss.
- Direct in-app Android microphone capture (`RECORD_AUDIO` permission -> streaming partial text into editable composer without opening keyboard, `persist: false`, never auto-submitting).
- Opening `/shared/:token` in a browser without requiring login or APK installation.

### Must Understand Deeply (Frontend Lead)
- Why Android uses **both** `SecureStore` (small encrypted auth token) and `AsyncStorage` (larger non-secret drafts/settings).
- How dynamic `app.config.js` prevents staging manifests from leaking the production Render backend URL.
- Why `MarkdownContent`/`MarkdownView` parse tokens into React components cleanly without `dangerouslySetInnerHTML`.
- Difference between browser Web Speech API and compiled native Android `expo-speech-recognition` (and why Expo Go alone cannot run native speech modules).

### Likely Panel Questions (Frontend Division)
1. *"Why do you need both a Web app and an Android app?"* (Zero-install browser sharing + desktop editing vs native Android pocket assistant, SecureStore, and direct speech input.)
2. *"How does your voice mic stay safe around background crowd noise?"* (`persist: false`, no auto-submit, editable draft box.)
3. *"What happens if the phone loses internet halfway up the Katra trek?"* (Drafts stay preserved in `AsyncStorage`, bundled catalogs prevent blank crashes, and non-blocking banners prompt clean retry.)

---

## Division 2: AI & Backend (FastAPI, Agents, RAG & Automation)

### Responsibilities & Key Conceptual Modules
- **FastAPI Server & Security Middleware:** API routing (`/api/chat`, `/chat/stream`, `/auth`, `/itineraries`, `/yatra`, `/tourism`, `/weather`), Pydantic schema validation, proxy-aware sliding-window rate limiting, body size limits, CSRF header (`X-Requested-With`) verification, CORS allowlisting, correlation IDs, PII log masking, and fail-closed startup configuration checks.
- **Multi-Agent & LLM Orchestration:** Top `Coordinator` dispatcher, `Central Agent` wrapping Groq (`openai/gpt-oss-20b` + `120b` fallback, `4.0s` timeout, `llm_circuit_breaker`) over **14 structured `@tool` functions**, multi-turn slot accumulator (`orchestrator`), `Decimal` budget math (`budget_engine`), personalized recommendations, and multilingual script canonicalization.
- **Local RAG & Live/Mock Engines:** 4-stage RAG (`Classifier` -> `Terminology Normalizer` -> `256-dim Signed Feature Hashing` -> `Cosine >= 0.25` over `vector_store.json`), 4-altitude Open-Meteo + seasonal lapse-rate weather, Playwright local mock HTML portal (`rpa_agent`), and zero-dependency pure-Python PDF pass generator.

### Core Workflows Owned
- End-to-end `/api/chat` and `/api/chat/stream` SSE streaming lifecycle.
- Tool selection & circuit-breaker degradation from Groq into deterministic fallbacks.
- Multi-step human-in-the-loop mock RPA workflow (`start -> awaiting_user pause -> resume/cancel -> demo PDF`).

### Must Understand Deeply (AI & Backend Lead)
- Why `openai/gpt-oss-20b` + tool binding + `Decimal` arithmetic beats raw ungrounded LLM answers.
- Exact mechanics and trade-offs of **256-dim deterministic feature hashing** vs pretrained dense transformer embeddings (and why we avoided Pinecone/ChromaDB/LangGraph).
- Why `TRUSTED_PROXY_HOPS` reads right-boundary proxy IPs (`-N`) and hashes caller IDs for campus Wi-Fi fairness.
- Why single-worker Uvicorn runs cleanly without Redis, and why multi-worker scaling would require Redis.

### Likely Panel Questions (AI & Backend Division)
1. *"If Groq goes down right now during viva, does the app break?"* (`4.0s` timeout + circuit breaker + deterministic Python fallbacks keep core screens alive.)
2. *"How is RAG different from fine-tuning, and why is our embedding method lightweight?"*
3. *"Explain how `rpa_agent` avoids illegal scraping or bypassing CAPTCHAs."* (Runs strictly against locally generated mock HTML inside a demo sandbox.)

---

## Division 3: Data, Database, Sharing Security & DevOps

### Responsibilities & Key Conceptual Modules
- **Cloud & Local Persistence:** MongoDB Atlas architecture across **15 collections** (`13` operational user/auth/chat/itinerary/booking/consent collections + `2` destination/yatra catalogs), unique & **TTL auto-purge indexes**, and local SQLite dev/test fallback mirror (blocked in prod/staging).
- **Curated Domain Datasets & Media Validation:** 43 curated J&K attractions (`explore_data` + verified Wikimedia photo JSON), 6 structured `knowledge_base/*.json` files, pre-indexed `vector_store.json`, curated railway/bus/flight/hotel schedules, verified Shrine contacts, and operational notices.
- **Privacy, Sharing RBAC & Deployment Operations:** Passwordless Email OTP + Brevo delivery, HMAC-hashed tokens, `OWNER`/`EDITOR`/`VIEWER` RBAC, optimistic concurrency (`version` + `409 Conflict` + 25-step undo), server-side PII stripping on `PUBLIC_READ`, 18+ consent + `"DELETE MY ACCOUNT"` cascade, 196 automated test suites, and Render / Cloudflare Pages / EAS build isolation.

### Core Workflows Owned
- OTP challenge lifecycle -> HMAC `token_hash` session -> guest-to-account transfer -> cascade account erasure.
- `PUBLIC_READ` link creation & PII sanitization vs `COLLAB_INVITE` role invitation & revocation.
- Curated-to-live provenance tagging (`ProviderRegistry`) and multi-modal transit stitching.

### Must Understand Deeply (Data & Database Lead)
- Why MongoDB Atlas is mandatory on Render (ephemeral container disks) and why SQLite exists strictly for offline testing.
- How **TTL indexes** automate data retention (`600s` OTPs, `30d` auth sessions, `7d` guest chats).
- How optimistic concurrency (`expected_version`) stops two concurrent `EDITOR` teammates from silently overwriting each other's itinerary changes.
- Honest distinction between automated logic coverage (`315` backend / `96` web / `239` Android manifest tests), live Render/Cloudflare sync, and pending physical device hardware QA + pending legal/DPO review.

### Likely Panel Questions (Data & DB Division)
1. *"Why store sessions and invite tokens hashed (`token_hash`) instead of raw strings?"*
2. *"Can someone inspect network traffic on a `PUBLIC_READ` link and find the trip owner's email?"* (Server strips PII before JSON leaves FastAPI.)
3. *"What happens if an owner clicks Delete Account?"* (`"DELETE MY ACCOUNT"` confirmation cascades erasure across every user-owned collection.)


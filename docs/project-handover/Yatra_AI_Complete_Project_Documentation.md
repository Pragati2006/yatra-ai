# Yatra AI — Complete Project Documentation & Technical Handover

> **Project Baseline Verified:** Git repository `Pragati2006/yatra-ai`, branch `main`, committed `HEAD` **`f3d66bf867ea3a378cbac9dee1b58f64a7051f59`**.  
> **Uncommitted Local State Preserved During Documentation:** `M android/eas.json` (1-line EAS CLI schema fix removing empty `"EXPO_PUBLIC_API_URL": ""` under `build.staging.env`), untracked `.wrangler/` local cache, and this `docs/project-handover/` directory.  
> **Live Production Endpoints:** Web Frontend [`https://yatra-ai.pages.dev`](https://yatra-ai.pages.dev) · FastAPI Backend [`https://yatra-ai-smap.onrender.com`](https://yatra-ai-smap.onrender.com) · Android Package `com.yatra.ai` (EAS Build `cef3519e-5359-443c-82dc-f1dd10c8df34`).

---

## 1. Project Overview & Problem Domain

### 1.1 Title & Identity
- **Full Name:** Yatra AI — Unified Pilgrimage & Tourism Assistant (Shri Mata Vaishno Devi Yatra & Jammu & Kashmir Tourism Edition)
- **Web Application:** Cloudflare Pages SPA (`yatra-ai.pages.dev`)
- **Mobile Application:** Expo SDK 58 / React Native Android APK (`com.yatra.ai`, Expo project `@pragatii_07/yatra-ai`)
- **Backend API:** Python FastAPI REST & SSE Streaming API (`yatra-ai-smap.onrender.com`)

### 1.2 Problem Statement & Motivation
Planning a pilgrimage to Shri Mata Vaishno Devi (Katra -> Banganga -> Ardhkuwari -> Sanjichhat -> Bhawan -> Bhairon Temple) alongside nearby Jammu & Kashmir destinations typically forces pilgrims—especially elderly devotees and regional families—to jump across disconnected websites for route rules, elevation weather, train/bus/flight options, katra stays, and itinerary scheduling. Information is often English-only, scattered across unverified blogs, and fragile on unstable mobile connections.

### 1.3 Objectives & Scope
- Provide a unified cross-platform assistant (Web + Android) accessible **immediately in Guest Mode** without forced sign-in.
- Deliver grounded pilgrimage guidance, elevation-aware weather forecasts across 4 shrine altitudes (`750m` to `2,011m`), multi-modal transport discovery, verified Katra accommodation discovery, and multi-day itinerary generation/editing.
- Support four regional languages—**English (`en-IN`), Hindi (`hi-IN`), Urdu (`ur-IN` with RTL layout), and Punjabi (`pa-IN`)**—with independent UI, AI reply language, voice input (STT), and spoken voice playback (TTS).
- Demonstrate safe **Human-in-the-Loop Playwright RPA** inside a strictly sandboxed local HTML mock Shrine Board portal (`SIMULATED`, zero live ticket issuance or payment processing).
- Support passwordless Email OTP authentication (`18+` adult age & policy consent gate), role-based itinerary collaboration (`OWNER`, `EDITOR`, `VIEWER`), unauthenticated browser-accessible public read-only sharing (`/shared/{token}`), and full account deletion.

### 1.4 Target Users
- **Devotee Pilgrims & Families:** Planning Shri Mata Vaishno Devi yatras from cities such as New Delhi, Jammu, Chandigarh, or Amritsar, including group/family bookings with mixed adult/minor pilgrims.
- **Regional J&K Tourists:** Exploring curated destinations (Patnitop, Shiv Khori, Dal Lake, Gulmarg, Sonamarg, Pahalgam, etc.).
- **Evaluators & Academic Reviewers:** Reviewing cross-platform AI tool-calling, fail-closed security architecture, and full-stack software engineering.

### 1.5 Functional & Non-Functional Requirements
- **Functional Requirements:** Guest conversational Q&A & streaming SSE (`POST /api/chat`, `/api/chat/stream`); OTP auth; itinerary generation/smart editing/undo; public sharing vs authenticated RBAC collaboration; mock booking workflow with human checkpoints; PDF itinerary & simulated pass export; multi-elevation weather; multilingual STT/TTS.
- **Non-Functional Requirements:** Low-latency LLM inference via Groq (`4.0s` timeout + deterministic fallback); fail-closed security (HMAC-SHA256 hashed tokens, Origin/header CSRF protection, rate limiting, PII masking before external AI calls); responsive React UI + Android keyboard/safe-area adaptation; high test coverage (`239` Android unit tests, `96` Web tests, `134` Python test modules).
- **System Boundaries:** Yatra AI does **NOT** connect to official SMVDSB reservation databases, IRCTC live PNR booking APIs, or real payment gateways. All booking confirmations, payment statuses (`COMPLETED_SANDBOX`), and PDF passes carry prominent mock-portal disclaimers.

---

## 2. Technology Stack & Architecture Decisions

| Layer | Technologies & Verified Versions | Why Selected |
| :--- | :--- | :--- |
| **Web Frontend** | React `19.2.8`, Vite `8.3.0`, React Router DOM `7.18.7`, Axios `1.20.0`, Lucide React `1.55.0`, Oxlint `1.81.0` | Fast client-side bundling with lazy-loaded views, native Web Speech API STT/TTS, static Cloudflare Pages edge hosting. |
| **Android Mobile** | Expo `~58.1.1` (`sdkVersion 58.0.0`), React `19.3.0`, React Native `0.88.1`, React Navigation (`7.x`), `expo-speech-recognition@^58.2.0`, `expo-speech`, `expo-secure-store`, `@react-native-async-storage/async-storage`, `react-native-svg` | Single JavaScript/React team skillset targeting native Android APIs (`SecureStore`, `SpeechRecognizer`, `TTS`), EAS cloud APK generation without local Android Studio setup. |
| **Backend API** | Python `3.12.4` (Container `3.11-slim`), FastAPI `0.128.6` (`requirements.txt >=0.135.2` on cloud), Uvicorn `0.40.0`, Starlette `0.52.1`, Pydantic `2.11.7` | Typed request validation, fast async SSE streaming, automatic OpenAPI disabling in deployed modes, clean modular `APIRouter` structure. |
| **AI & Retrieval** | `groq` `0.37.1`, `langchain` `1.4.7`, `langchain-core` `1.7.3`, `langchain-groq` `1.1.3` (`ChatGroq` model `openai/gpt-oss-20b`, fallback `openai/gpt-oss-120b`), custom Python `rag/` engine (256-dim deterministic hash embeddings + NumPy cosine similarity) | Ultra-fast Groq inference + LangChain `bind_tools` tool calling while keeping retrieval deterministic and free of external paid vector-DB SaaS costs. |
| **Data & Persistence** | MongoDB Atlas via `pymongo` `4.18.3` + `dnspython`; SQLite (`auth_store.db`, `sessions.db`) for offline dev/test isolation | Managed cloud document persistence (`yatra_booking` / `yatra_ai_staging`) paired with zero-setup local SQLite tests. |
| **External Providers** | Brevo HTTPS Email API (OTP), Open-Meteo REST API (elevation weather), Playwright `1.64.0` (sandboxed mock portal RPA), Wikimedia Commons curated image URLs | Zero-cost/academic-friendly external APIs with explicit fallback tiers (seasonal climate fallback, curated transport/stay catalogs). |
| **Cloud Hosting** | Render (Backend web service, `--workers 1`), Cloudflare Pages (Web SPA + `_headers` CSP), Expo EAS Build (`preview`/`production` APK) | Free-tier friendly Git-driven deployments with strict production/staging separation. |

---

## 3. System Architecture & Cross-Division Integration

Yatra AI is structured into **three engineering divisions** that communicate strictly across typed HTTP/JSON & SSE interfaces:

```mermaid
flowchart TB
    subgraph DivA["Division A: Client Layer (Frontend)"]
        Web["Web SPA (React + Vite)\nhttps://yatra-ai.pages.dev"]
        Mob["Android APK (Expo SDK 58 / RN 0.88)\ncom.yatra.ai"]
    end

    subgraph DivB["Division B: FastAPI & AI Orchestration Layer"]
        API["FastAPI + Security Middleware\nCORS, CSRF, RateLimiter, CorrelationID"]
        Coord["Coordinator -> CentralAgent\n(ChatGroq openai/gpt-oss-20b + 14 Tools)"]
        Lang["LanguageService & Masking\nEN/HI/UR/PA + PII Redaction"]
        RAG["Local YatraKnowledgeRetriever\nDomain Gate + 256d VectorStore"]
        RPA["Playwright Mock RPA Engine\n& LiveData Registry"]
    end

    subgraph DivC["Division C: Persistence & External Services"]
        Mongo["MongoDB Atlas (15 Collections)\n(SQLite offline fallback in Dev/Test)"]
        Groq["Groq Cloud API"]
        Brevo["Brevo HTTPS / SMTP OTP"]
        Meteo["Open-Meteo API"]
    end

    Web -->|HTTPS JSON / SSE + CSP| API
    Mob -->|HTTPS JSON + Bearer / Guest Token| API
    API --> Coord
    Coord --> Lang
    Coord --> RAG
    Coord --> RPA
    Coord -->|Masked Prompts| Groq
    API --> Mongo
    API --> Brevo
    RPA --> Meteo
```

### End-to-End Request Lifecycle
1. **Ingress & Security Guard:** Client calls `https://yatra-ai-smap.onrender.com/api/...` attaching either a Bearer token (Android `SecureStore`) or HttpOnly cookie + anti-CSRF header (`X-Requested-With`, Web) or `X-Guest-Session-Token`. `RequestSecurityGuardMiddleware` validates body size (`<= 2MB` / route cap), extracts client IP via trusted proxy hops (`TRUSTED_PROXY_HOPS`), enforces sliding-window rate limits, and injects security headers + `X-Correlation-ID`.
2. **Authentication, Ownership & AI Consent:** Route handler verifies session ownership (`verify_chat_session_access`) and, if external Groq inference may run, verifies valid AI disclosure consent (`verify_http_ai_disclosure_consent`).
3. **Language Normalization & Routing:** `agents/coordinator.py` delegates to `agents/central_agent.py`, which uses `agents/language_service.py` to separate UI language from chat language (`en`/`hi`/`ur`/`pa`), checks explicit switch commands, and builds system context.
4. **Tool Selection / RAG / External Providers:** `ChatGroq` (`openai/gpt-oss-20b`, circuit-breaker protected) selects among 14 `@tool` functions (`CENTRAL_TOOLS`)—covering local RAG (`data/vector_store.json`), transport/accommodation/weather adapters, itinerary generation/edits, or RPA mock availability. Before any external Groq call, `utils/masking.py` masks emails, phones, Aadhaar/PAN, card numbers, OTPs, and API keys. If Groq is unavailable or times out (`4.0s`), `central_agent` seamlessly runs deterministic curated/rule-based fallbacks.
5. **Persistence & Response:** Messages, itineraries, workflows, and mock receipts write cleanly to MongoDB Atlas (or SQLite in local dev/test). Response JSON or SSE chunks return to Web/Android, where Markdown cards, photo galleries, PDF generators, and locale-specific TTS render the final user experience.

---

## 4. External Integrations Summary (Part E)

| Integration | Purpose | Communication & Data Status | Env Vars (Names Only) | Failure Handling |
| :--- | :--- | :--- | :--- | :--- |
| **Groq Cloud** | Conversational reasoning, tool calling, single-day itinerary regeneration | HTTPS via `langchain-groq` (`openai/gpt-oss-20b`, fallback `openai/gpt-oss-120b`); masked PII prompts | `GROQ_API_KEY`, `GROQ_MODEL`, `GROQ_FALLBACK_MODEL` | Circuit breaker opens cleanly -> deterministic curated/RAG fallback |
| **MongoDB Atlas** | Primary persistent store (accounts, sessions, itineraries, bookings, consents, attractions) | `pymongo` SRV TLS connection (`agents/mongo_store.py`, `mongo_db.py`) | `PERSISTENCE_BACKEND`, `MONGO_URI`, `MONGO_DB_NAME` | Refuses silent SQLite fallback in staging/mongodb mode (`HTTP 503` readiness) |
| **Brevo / SMTP** | Transactional 6-digit passwordless Email OTP delivery | HTTPS POST `api.brevo.com/v3/smtp/email` (`BrevoEmailProvider`) or SMTP | `EMAIL_PROVIDER`, `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, `BREVO_FROM_EMAIL`, `SMTP_*` | Fails closed (`HTTP 503 EMAIL_SERVICE_UNAVAILABLE`), preserves Guest Mode; never leaks OTP |
| **Open-Meteo** | Elevation-specific forecast across 4 Yatra altitudes (`750m`–`2,011m`) | HTTPS GET public REST API (`weather.py` via `OpenMeteoWeatherAdapter`); no API key needed | `CACHE_TTL_WEATHER` (optional) | Falls back per-location to researched IMD seasonal climate estimates |
| **Flight / Rail / Hotel Adapters** | Optional live transit & hotel feeds (`services/live_data/adapters/`) | Live HTTP adapters (`SerpAPI`, `Aviationstack`, `RailCore`, `IRCTC`, `Makcorps`) + curated JSON catalogs | `SERPAPI_API_KEY`, `RAILCORE_API_KEY`, `FLIGHT_API_KEY`, `HOTEL_API_KEY`, etc. | Drops back honestly to audited static catalogs marked `Demonstration` / `Illustrative`; never invents confirmed live fares |
| **Wikimedia Images** | Verified destination photography URLs & thumbnails | Static curated JSON index (`data/verified_destination_images.json`) loaded in UI | CSP `img-src` allows `https://*.wikimedia.org` | Graceful fallback card / local placeholder without broken UI |
| **Render / Cloudflare / EAS** | Cloud runtime, edge CDN/CSP, native APK build service | Git auto-deploy (`main`) & Expo EAS cloud build CLI (`--profile preview`) | `APP_ENV`, `CORS_ALLOWED_ORIGINS`, `VITE_API_URL`, `EXPO_PUBLIC_API_URL` | Free-tier Render cold starts handled cleanly by client retry/timeout wrappers |

---

## 5. Deployment & Final College Demo APK (Part G)

- **GitHub Source of Truth:** `https://github.com/Pragati2006/yatra-ai.git` (`main` @ `f3d66bf867ea3a378cbac9dee1b58f64a7051f59`).
- **Render Production Backend (`yatra-ai-smap.onrender.com`):** Confirmed auto-deployed on `f3d66bf` (`Deploy ID: dep-dcalnfks728c7393tlog`, Python 3, `--workers 1`, `/api/health/ready` returning `ready_mongodb`, `ready_brevo`, `llm_provider: configured`, `/docs` disabled `404`).
- **Cloudflare Pages Frontend (`yatra-ai.pages.dev`):** Confirmed auto-deployed on `f3d66bf` (`Deployment ID: f23c0a88-1a31-4276-9dfc-8de134498789`) serving strict CSP headers and bundle `/assets/index-hLD9ODCe.js`.
- **Android College Demo APK (Phase 8.8.124):**
  - **Build ID:** `cef3519e-5359-443c-82dc-f1dd10c8df34` (`@pragatii_07/yatra-ai`, Project ID `0642e0c7-ec1a-4c32-851e-00ec5ef72684`)
  - **Package & Version:** `com.yatra.ai`, Version `1.0.0`, `versionCode: 1`, Expo SDK `58.0.0`, Profile `preview` (`internal` APK, `buildType: apk`)
  - **API Target:** `https://yatra-ai-smap.onrender.com`
  - **Native Voice Support:** Compiles `expo-speech-recognition@58.2.0` + `RECORD_AUDIO` + speech service `<queries>` directly inside the native binary.
  - **Install URL:** https://expo.dev/artifacts/eas/aSFbAAOQ4Qq8WxOPhlan5hJdLfMGvQA0X1tH4ZSVDog.apk
  - **Build Page:** https://expo.dev/accounts/pragatii_07/projects/yatra-ai/builds/cef3519e-5359-443c-82dc-f1dd10c8df34
  - **Data Persistence Caveat:** Because this demo APK talks to the live production backend, demo signups, itineraries, chats, and simulated bookings will persist on the live database.

### How a Teammate Installs the APK
1. On an Android phone, open `https://expo.dev/artifacts/eas/aSFbAAOQ4Qq8WxOPhlan5hJdLfMGvQA0X1tH4ZSVDog.apk` (or scan the QR code on the Expo build page).
2. Download the `.apk` file and allow *Install unknown apps* for your browser/files app when prompted by Android.
3. Open **Yatra AI**, continue in **Guest Mode** or test OTP sign-in, and grant **Microphone** permission when testing direct in-app voice input.

---

## 6. Known Limitations & Future Scope (Part H)

### A. Current Technical & Operational Limitations
1. **No Real Reservations or Payments:** Shrine Darshan slots, helicopter bookings, and payment confirmations (`VD-DEMO-...`, `COMPLETED_SANDBOX`) run strictly inside a Playwright mock HTML portal. Real SMVDSB/IRCTC reservations require official government/partner API partnerships.
2. **Curated / Indicative Transit Tariffs:** Unless live aggregator API keys (`SERPAPI_API_KEY`, `RAILCORE_API_KEY`) are supplied and active, flight, rail, and bus schedules come from curated static datasets marked as illustrative ranges—never guaranteed live fares.
3. **Lexical-Hash RAG (Not Neural Semantic Embeddings):** `rag/embeddings.py` uses deterministic 256-dim feature hashing + vocabulary weights, relying on `QueryTerminologyNormalizer` and `DomainRelevanceClassifier` rather than neural dense transformers.
4. **Live Browser Guest Edge Cases Observed in Phase 8.8.123:** Opening Transport prior to accepting AI disclosure returns `403 AI_DISCLOSURE_CONSENT_REQUIRED` before falling back cleanly to curated cards; opening Accommodation without dates sends missing `check_in_date` (`422`) before falling back cleanly to curated stays; one Google Fonts CSP warning occurs in browser console cleanly handled by system fallback fonts.
5. **Android Tooling & Hardware Verification Gaps:** `android/package.json` declares `"lint": "oxlint"` without `oxlint` in `devDependencies`; physical Android handset verification (direct in-app speech recognition UI, EN/HI/UR/PA TTS pronunciation, Urdu RTL visual layout, APK startup) on build `cef3519e` remains pending physical installation.
6. **Public-Release Governance:** Isolated cloud staging infrastructure (`yatra_ai_staging`) has documentation checklists ready (`docs/PHASE_8_8_117_*`) but is not yet provisioned; official `PRIVACY_GRIEVANCE_CONTACT_EMAIL`, formal legal/DPO review, and an open-source `LICENSE` remain pending before public release.

### B. Possible Future Enhancements *(Not Currently Implemented)*
- Official SMVDSB / IRCTC API partner integration and UPI payment gateway onboarding.
- Provisioning isolated `yatra_ai_staging` cloud environments with separate Redis if scaling beyond `--workers 1`.
- Optional multilingual neural dense embeddings / hybrid BM25 + semantic retrieval.
- Push notifications for shrine weather alerts and collaborative itinerary edits.

---

## 7. Team Knowledge Transfer Guide (Part K)

### Division Ownership Breakdown

| Division | Core Directories & Key Files | Core Classes / Functions | Viva Focus |
| :--- | :--- | :--- | :--- |
| **1. Frontend (Web + Android)** | `frontend/src/App.jsx`, `pages/{Home,YatraBooking}.jsx`, `components/*`, `services/api.js`, `i18n/`, `utils/{tts,pdfGenerator,shareLink,bookingDraftStorage}.js` <br> `android/src/navigation/AppNavigator.jsx`, `screens/*`, `components/MessageComposer.jsx`, `utils/{voiceInput,tts,pdfPass,storage,urlValidator}.js`, `app.json`, `app.config.js`, `eas.json` | Web: `AIChat`, `MessageComposer`, `ItinerariesView`, `SharedItineraryView`, `YatraBooking`, `streamChat` <br> Android: `MainTabNavigator`, `AuthContext`, `LanguageContext`, `startDirectNativeVoiceSession`, `speakAndroidText`, `getInitialDefaultBackend` | Component hierarchy, Guest draft preservation & login adoption, SSE streaming, Public `/shared/{token}` SPA vs Collab UI, Direct native STT vs TTS language independence, `SecureStore` vs `AsyncStorage`, Staging manifest isolation. |
| **2. AI & Backend** | `backend/main.py`, `backend/routes/{auth,itineraries,yatra,tourism,weather}.py`, `agents/{coordinator,central_agent,orchestrator,itinerary_agent,itinerary_editor,itinerary_collab_service,language_service,multilingual_canonicalizer,knowledge_agent,rpa_agent,privacy_service}.py`, `rag/*.py`, `services/live_data/*`, `utils/{masking,rate_limiter,pdf_generator}.py` | `coordinator.route_message`, `central_agent.process_conversational_turn`, `CENTRAL_TOOLS` (`14` `@tool`s), `YatraKnowledgeRetriever.retrieve`, `OpenMeteoWeatherAdapter`, `execute_user_controlled_booking_workflow`, `SlidingWindowRateLimiter` | Why Groq `openai/gpt-oss-20b` + `bind_tools` + circuit breaker, why NO LangGraph/Chroma, how 256-dim feature hashing RAG works, how PII masking precedes Groq calls, how Playwright RPA checkpoints pause/resume without bypassing auth. |
| **3. Data, Database & Security** | `mongo_db.py`, `agents/mongo_store.py`, `agents/auth_service.py`, `agents/session_store.py`, `config.py`, `data/*.{json,csv,db}`, `knowledge_base/*.json` | `validate_staging_database_config`, `ensure_indexes`, `AuthService`, `request_otp` / `verify_otp`, `delete_user_account_data`, `validate_and_get_auth_secret`, `verify_csrf_protection`, `resolve_cors_origins` | All 15 MongoDB collections & TTL indexes, SQLite dev/test parity, HMAC-SHA256 session/token hashing, Guest token binding (`X-Guest-Session-Token`), RBAC (`OWNER`/`EDITOR`/`VIEWER`) + `PUBLIC_READ` vs `COLLAB_INVITE`, GDPR-style cascade account deletion & retry tombstones. |

### Common Viva Mistakes All Teammates Should Avoid
- **DO NOT** say the app uses *LangGraph, AutoGen, Pinecone, Chroma, FAISS, OpenAI embeddings,* or *live IRCTC/SMVDSB booking APIs* — verify and explain the actual `ChatGroq` + `bind_tools` Python loop, custom 256-dim hash `VectorStore`, and Playwright mock HTML portal.
- **DO NOT** confuse **Public Itinerary Sharing** (`PUBLIC_READ` -> browser `/shared/{token}`, no login, no Android install needed, sanitized payload) with **Collaborator Invites** (`COLLAB_INVITE` -> authenticated `OWNER`/`EDITOR`/`VIEWER` access).
- **DO NOT** claim voice input auto-sends prompts or records WAV files: both Web and Android populate the editable input (`recordingOptions: { persist: false }`) and require an explicit user Send tap.


# Yatra AI — Final Academic Project Report Draft

> **Academic Usage Notice:** This draft covers **all 24 standard university project report sections** grounded strictly in the implemented `yatra-ai` repository (`branch: main`, commit `f3d66bf867ea3a378cbac9dee1b58f64a7051f59`).
>
> **Explicit Placeholders:** Bracketed `[PLACEHOLDER: ...]` tags mark institutional formatting, student/supervisor identities, academic submission dates, external literature citations, and formal physical-device/latency benchmarks not measured in this session. Fill those with your verified college details before final binding/submission — **never fabricate external citations or unexecuted measurements**.

---

## 1. Title Page

```text
================================================================================
              [PLACEHOLDER: NAME OF UNIVERSITY / INSTITUTE]
           [PLACEHOLDER: DEPARTMENT OF COMPUTER SCIENCE & ENGINEERING]
================================================================================

                        A MINOR / MAJOR PROJECT REPORT ON

                                    YATRA AI
             Unified Multilingual Pilgrimage & Tourism Assistant
           (Web Platform, Native Android Application & FastAPI AI Backend)

                  Submitted in partial fulfillment of the
              requirements for the degree of [PLACEHOLDER: B.Tech / BCA / MCA]

Submitted By:                                     Under the Supervision of:
[PLACEHOLDER: Student 1 — Name & Roll No.]        [PLACEHOLDER: Guide / Faculty Name]
[PLACEHOLDER: Student 2 — Name & Roll No.]        [PLACEHOLDER: Designation & Dept.]
[PLACEHOLDER: Student 3 — Name & Roll No.]

                        [PLACEHOLDER: Academic Session / Year]
================================================================================
```

---

## 2. Certificate

```text
                                 CERTIFICATE

This is to certify that the project report entitled "YATRA AI — Unified Multilingual
Pilgrimage & Tourism Assistant" submitted by [PLACEHOLDER: Team Member Names and Roll
Numbers] in partial fulfillment of the requirements for the award of the degree of
[PLACEHOLDER: Degree Name] at [PLACEHOLDER: Institution Name] is an authentic record of
their original technical work carried out under my supervision and guidance during the
academic session [PLACEHOLDER: Year].

To the best of my knowledge, the software implementation, system architecture, and
documentation presented in this report have not been submitted elsewhere for the award
of any other degree or diploma.


[PLACEHOLDER: Signature of Project Guide]       [PLACEHOLDER: Signature of HOD]
Name: [PLACEHOLDER: Faculty Guide Name]         Name: [PLACEHOLDER: Head of Department]
Date: [PLACEHOLDER: DD/MM/YYYY]                 Date: [PLACEHOLDER: DD/MM/YYYY]
```

---

## 3. Declaration

```text
                                 DECLARATION

We hereby declare that the work presented in this project report titled "Yatra AI —
Unified Multilingual Pilgrimage & Tourism Assistant" is our genuine and original work.
We confirm that all third-party libraries, datasets, open-source frameworks, and external
APIs (FastAPI, React, Expo React Native, MongoDB Atlas, Groq Inference API, Open-Meteo)
used in the development of this system have been properly acknowledged, and simulated
prototype components (local Playwright mock booking portal and simulated payment flows)
are explicitly disclosed within both the software interface and this documentation.


[PLACEHOLDER: Student 1 Signature & Name]
[PLACEHOLDER: Student 2 Signature & Name]
[PLACEHOLDER: Student 3 Signature & Name]
Date: [PLACEHOLDER: DD/MM/YYYY]
```

---

## 4. Acknowledgement

We express our sincere gratitude to **[PLACEHOLDER: Project Guide Name & Designation]** for continuous mentorship, architectural review, and constructive feedback throughout the design and verification of Yatra AI. We also extend thanks to **[PLACEHOLDER: Head of Department & Faculty Evaluators]** for providing computing infrastructure and evaluation opportunities.

We gratefully acknowledge the open-source communities behind FastAPI, React, Vite, Expo/React Native, PyMongo, LangChain, Playwright, and Wikimedia Commons for openly curated photography metadata, as well as our peers and family members who tested early multilingual pilgrimage queries.

---

## 5. Abstract

Planning a pilgrimage to **Shri Mata Vaishno Devi (Katra, Jammu & Kashmir)** and surrounding regional destinations currently forces travelers to coordinate fragmented tools: railway portals, airline schedules, hotel listings, altitude-sensitive weather forecasts, Shrine trekking advisories, and informal spreadsheets. Language barriers across regional travelers speaking Hindi, Urdu, and Punjabi—combined with unreliable mountain connectivity and misleading chatbots that hallucinate fares or live bookings—further complicate trip preparation.

**Yatra AI** addresses these challenges through a unified, full-stack, cross-platform intelligent assistant deployed across a responsive **React 19 Web Application** (Cloudflare Pages) and a native **Expo SDK 58 Android Application** (`com.yatra.ai`), backed by a **FastAPI** modular monolith backend (Render) and **MongoDB Atlas** cloud persistence (with local SQLite parity for offline automated testing). The system coordinates a fast **Groq** tool-calling LLM (`openai/gpt-oss-20b` with `openai/gpt-oss-120b` fallback and circuit-breaker protection) across **14 grounded backend tools**, a deterministic fixed-point **`Decimal` budget engine**, a **256-dimensional feature-hashing local RAG pipeline**, **4-altitude pilgrimage weather adaptation** (`750 m` Katra to `2011 m` Bhairon Temple), curated multi-modal transport and **43 Jammu & Kashmir destinations**, **4-language support (`en`, `hi`, `ur`, `pa`)** with independent UI/AI/Voice selection and direct in-app Android speech recognition (`expo-speech-recognition`), passwordless **Email OTP authentication** with HMAC-SHA256 sessions, privacy/consent controls, **role-based itinerary collaboration (`OWNER`/`EDITOR`/`VIEWER`)**, and **read-only public itinerary links (`PUBLIC_READ`)** requiring zero recipient login or app installation.

To prevent financial misrepresentation and unauthorized scraping, all booking confirmations and Playwright browser automation execute strictly inside a clearly labeled **local mock sandbox (`DEMO — LOCAL MOCK PORTAL`)** with explicit data-provenance badges across curated schedules versus live Open-Meteo forecasts. Automated verification includes **134 Python backend test modules**, **20 React frontend test suites**, and **42 Android Node test suites** alongside live production verification of Render and Cloudflare Pages and EAS APK generation (`cef3519e-5359-443c-82dc-f1dd10c8df34`).

---

## 6. List of Figures and List of Tables

### List of Figures (Recommended for Inclusion from Verified Sources)
1. **Figure 1.1:** High-Level Three-Tier Yatra AI System Architecture (Clients -> FastAPI Edge -> Agents/RAG -> Data/External).
2. **Figure 5.1:** End-to-End `/api/chat` Request, Security Middleware, Tool Calling & Provenance Flow (`Yatra_AI_Presentation_Guide` / Mermaid).
3. **Figure 6.1:** Dual-Mode Itinerary Sharing Architecture (`PUBLIC_READ` vs `COLLAB_INVITE`).
4. **Figure 6.2:** Android Direct In-App Speech Recognition State Machine (`IDLE -> REQUESTING_PERMISSION -> LISTENING -> DRAFT`, never auto-submitting).
5. **Figure 7.1:** Entity-Relationship Diagram of 13 User/Auth/Chat MongoDB Collections (`agents/mongo_store.py`).
6. **Figure 12.1 – 12.8:** Verified Application Screenshots (`docs/screenshots/phase8_6_visual_redesign/`, `cross_platform_parity/`).

### List of Tables
- **Table 4.1:** Software and Hardware Requirements Specification.
- **Table 5.1:** Verified Technology Stack Matrix with Exact Versions.
- **Table 6.1:** Summary of FastAPI API Route Groups (`backend/routes/*` & `backend/main.py`).
- **Table 6.2:** The 14 Structured Tools Bound in `agents/central_agent.py`.
- **Table 7.1:** MongoDB Collections, Primary Keys & TTL Retention Rules (`agents/mongo_store.py`).
- **Table 7.2:** Curated JSON/Knowledge Base Datasets Summary (`data/` & `knowledge_base/`).
- **Table 10.1:** Security Controls & Staging Isolation Safeguards.
- **Table 11.1:** Automated Test Suite Inventory & Live Verification Summary.

---

## 7. List of Abbreviations

| Abbreviation | Full Form |
|---|---|
| **APK** | Android Package Kit |
| **API** | Application Programming Interface |
| **ASGI** | Asynchronous Server Gateway Interface |
| **CORS** | Cross-Origin Resource Sharing |
| **CSRF** | Cross-Site Request Forgery |
| **CSP** | Content Security Policy |
| **DPO** | Data Protection Officer |
| **EAS** | Expo Application Services |
| **HMAC** | Hash-based Message Authentication Code |
| **HTTP / HTTPS** | Hypertext Transfer Protocol (Secure) |
| **IRCTC** | Indian Railway Catering and Tourism Corporation |
| **J&K** | Jammu and Kashmir |
| **JSON** | JavaScript Object Notation |
| **LLM** | Large Language Model |
| **OTP** | One-Time Password |
| **PII** | Personally Identifiable Information |
| **RAG** | Retrieval-Augmented Generation |
| **RBAC** | Role-Based Access Control |
| **REST** | Representational State Transfer |
| **RFID** | Radio-Frequency Identification |
| **RPA** | Robotic Process Automation |
| **SMVD** | Shri Mata Vaishno Devi |
| **SMTP** | Simple Mail Transfer Protocol |
| **SSE** | Server-Sent Events |
| **TTS** | Text-to-Speech |
| **TTL** | Time-To-Live |
| **UI / UX** | User Interface / User Experience |

---

## 8. Chapter 1: Introduction

Pilgrimage tourism to **Shri Mata Vaishno Devi Bhawan** (located in the Trikuta Hills above Katra, Jammu & Kashmir) attracts millions of domestic and international devotees annually, often combining sacred darshan with regional sightseeing across Patnitop, Shiv Khori, Mansar Lake, Srinagar, Pahalgam, Gulmarg, and Jammu heritage sites. Unlike leisure urban trips, pilgrimage travel involves altitude jumps (`750 m` Katra to `2011 m` Bhairon Temple), accessible trek options (pony, palki, battery car, helicopter), group coordination across multi-generational families, and frequent regional language needs in Hindi, Urdu, and Punjabi.

Traditional software solutions split this journey across incompatible channels: general-purpose chatbots hallucinate current slot rules or trek distances, static tourism brochures lack interactive planning, and booking aggregators offer zero multilingual AI guidance or group itinerary editing.

**Yatra AI** bridges this divide with an integrated **Web + Android + FastAPI AI system** designed around four engineering principles:
1. **Grounded Intelligence:** Constrained tool-calling (`14` tools), local RAG knowledge (`rag/`), and deterministic `Decimal` budgeting (`budget_engine.py`) prevent arbitrary hallucinations.
2. **Inclusive Accessibility:** Seamless **Guest Mode** trial without login walls, **4-language support (`en`, `hi`, `ur`, `pa`)** with independent UI/AI/Voice settings, direct in-app Android microphone dictation (`expo-speech-recognition`), and unauthenticated web **`PUBLIC_READ` links** so older relatives can inspect plans in any browser.
3. **Production-Minded Security & Privacy:** Passwordless OTP auth, HMAC-hashed tokens, strict CSRF/CORS/proxy-aware rate limiting, PII log masking, versioned 18+ consent, and cascade account deletion.
4. **Honest Prototype Boundaries:** Zero live payments or external ticket scraping—clearly disclosing curated data versus Open-Meteo live forecasts and simulating RPA confirmation inside an isolated mock HTML sandbox (`DEMO — LOCAL MOCK PORTAL`).

---

## 9. Chapter 2: Problem Definition and Objectives

### 2.1 Problem Statement
Pilgrims and regional tourists visiting Katra and Jammu & Kashmir lack a single accessible, multilingual, privacy-respecting planning assistant capable of generating budget-aware itineraries, reporting altitude-specific trek weather, comparing multi-modal transport and stays, supporting safe collaborative editing and browser sharing, and demonstrating end-to-end booking workflows without hallucinating unverified prices or forcing mandatory account sign-up upfront.

### 2.2 Core Objectives
1. **Unified Conversational & Visual Planning:** Deliver a chat-first assistant rendering rich structured UI cards (weather, hotels, transport, itineraries, verified helplines, photo galleries) alongside dedicated exploration screens.
2. **Hallucination Mitigation & Budget Precision:** Enforce grounded tool execution, local RAG retrieval (`0.25` similarity threshold), provenance badges, and Python `Decimal` budget tracking separating confirmed, estimated, and excluded trek costs.
3. **Multilingual & Direct Voice Accessibility:** Support English, Hindi, Urdu, and Punjabi independently across UI labels, AI replies, direct in-app Android speech recognition (`en-IN`, `hi-IN`, `ur-IN`, `pa-IN`), and script-aware TTS playback.
4. **Guest Continuity & Dual-Mode Sharing:** Support instant Guest itinerary/chat creation with zero-loss account adoption on OTP login, role-based `OWNER`/`EDITOR`/`VIEWER` collaboration with optimistic concurrency (`version` checks + 25-step undo), and zero-login sanitized `PUBLIC_READ` web sharing.
5. **Security, Privacy & Cross-Platform Deployment:** Deploy cleanly on Cloudflare Pages (Web), Render Docker (FastAPI), MongoDB Atlas, and Expo EAS (`com.yatra.ai` APK) with strict staging/production isolation.

---

## 10. Chapter 3: Literature Survey and Comparative Analysis

> `[PLACEHOLDER: Team must add verified peer-reviewed IEEE/ACM/Springer citations or official technical documentation references here prior to final binding.]`

### 3.1 Existing Systems Analysis & Feature Comparison

| Feature / Capability | Generic Chatbots (Un-grounded LLM) | Static Govt / Tourism Portals | Commercial OTAs | **Yatra AI (Proposed System)** |
|---|---|---|---|---|
| Pilgrimage & 4-Altitude Weather | Hallucinated / Single-city | Text bulletins only | Generic city forecast | **4-altitude Open-Meteo + seasonal fallback (`750m–2011m`)** |
| Multilingual UI + AI + Voice Independence | Coupled or English-biased | Mostly English/Hindi | English-centric | **Independent `en`, `hi`, `ur`, `pa` across UI, AI & Voice** |
| Direct In-App Mobile Voice (No Auto-Submit) | Varies by app | Absent | Absent | **Native `expo-speech-recognition` editable draft** |
| Deterministic `Decimal` Budget Guardrails | Frequent arithmetic errors | None | Checkout pricing only | **Exact `Decimal` math + excluded trek fee disclosure** |
| Guest Mode -> OTP Account Draft Adoption | Login often forced | Read-only static | Cart drops or phone OTP | **Seamless guest chat/itinerary/booking preservation** |
| Collaborative Editing + Public Browser Link | Copy-paste text only | None | Limited PDF share | **`OWNER/EDITOR/VIEWER` RBAC + zero-login sanitized `PUBLIC_READ`** |
| Sandbox Transparency & Data Provenance | Opaque | Official / manual updates | Live commercial inventory | **Explicit `ProvenanceList` badges & `DEMO` mock RPA** |

---

## 11. Chapter 4: System Requirements Analysis

### 11.1 Functional Requirements
- **FR1 — Conversational AI & Streaming:** Synchronous (`/api/chat`) and SSE streaming (`/api/chat/stream`) AI chat returning structured cards and provenance metadata.
- **FR2 — Guest Mode & Auth Adoption:** Full exploration, itinerary generation, and chat in Guest Mode; passwordless 6-digit Email OTP login adopting unsaved guest drafts.
- **FR3 — Itinerary Management & Editing:** Generate multi-day plans grounded in `explore_data.PLACES`; non-destructive partial preview (`edit/preview`), concurrency-safe apply (`edit/apply`), and 25-step undo (`edit/undo`).
- **FR4 — Dual-Mode Sharing:** Tokenized `PUBLIC_READ` sanitized web links (no login/APK required) and authenticated `COLLAB_INVITE` role invitations with expiry and revocation.
- **FR5 — Multilingual & Voice Interaction:** Independent switching across `en`, `hi`, `ur`, `pa`; script detection/canonicalization; editable in-app voice input and localized TTS.
- **FR6 — Tourism, Transport & Weather Discovery:** Search 43 curated J&K destinations with verified Wikimedia photography/lightbox, multi-altitude weather, Katra hotels, flights, trains, buses, verified Shrine contacts, and operational notices.
- **FR7 — Simulated Booking & PDF Export:** Pilgrim details intake, human-authorized workflow pause/resume (`/yatra/rpa/workflow/*`), local Playwright mock portal confirmation, My Bookings history, and PDF pass download.
- **FR8 — Privacy & Account Governance:** 18+ age gate, versioned consent logging, PII log masking, and phrase-verified cascade account deletion (`DELETE MY ACCOUNT`).

### 11.2 Non-Functional Requirements
- **NFR1 — Security:** HMAC-SHA256 hashed sessions/OTPs/invites, strict CORS/CSRF, right-boundary proxy IP rate limiting, request body limits, fail-closed staging checks.
- **NFR2 — Reliability & Graceful Degradation:** LLM `timeout=4.0s` + circuit breaker -> deterministic rule-based fallback; offline JSON/AsyncStorage draft durability.
- **NFR3 — Cross-Platform Parity:** Consistent REST contracts and feature set across desktop/mobile Web (`React 19`) and native Android (`Expo SDK 58`).
- **NFR4 — Resource Efficiency:** Lightweight 256-dim feature-hashed RAG (`vector_store.json`), zero-dependency pure-Python PDF 1.4 generation, single-worker ASGI execution without mandatory Redis.

### 11.3 Software & Hardware Requirements

| Component | Development / Server Specification | End-User Client Specification |
|---|---|---|
| **Backend Runtime** | Python 3.12+, FastAPI `0.128.6`, Uvicorn `0.40.0`, Docker | Any modern HTTPS browser (Chrome, Edge, Safari) |
| **Web Frontend** | Node `24.x`, React `19.2.8`, Vite `8.3.0`, Cloudflare Pages | Desktop or Mobile Browser (zero install for `/shared/:token`) |
| **Android App** | Expo `~58.1.1`, React Native `0.88.1`, EAS Cloud Build | Android Device (`com.yatra.ai` APK, Mic permission optional) |
| **Database & AI** | MongoDB Atlas (PyMongo `4.18.3`), SQLite (local test), Groq API | N/A (cloud-hosted backend) |
| **Host Dev Machine** | `[PLACEHOLDER: Team Laptop OS / RAM / CPU Specs]` | `[PLACEHOLDER: Test Android Phone Model & OS Version]` |

---

## 12. Chapter 5: System Design and Architecture

### 12.1 Overall Architecture Diagram

```mermaid
flowchart TB
    subgraph Clients["1. Presentation Tier (Web & Native Mobile)"]
        WEB["React 19 + Vite Web App\n(Cloudflare Pages: yatra-ai.pages.dev)"]
        AND["Expo SDK 58 Android App\n(com.yatra.ai + expo-speech-recognition)"]
    end

    subgraph Edge["2. API Gateway & Security Middleware (FastAPI ASGI)"]
        MW["Correlation ID -> Body Limit -> Sliding-Window Rate Limiter\n-> CSRF Check (X-Requested-With) -> CORS Policy"]
        RTS["APIRouters: /api/chat | /api/auth | /api/itineraries\n| /api/yatra | /api/tourism | /api/weather"]
    end

    subgraph Core["3. AI Orchestration, RAG & Business Logic"]
        COORD["agents/coordinator.py (Top Dispatcher)"]
        CENT["agents/central_agent.py (Groq ChatGroq + 14 Tools + Circuit Breaker)"]
        ORCH["orchestrator.py | itinerary_agent/editor/collab | budget_engine"]
        LANG["language_service.py | multilingual_canonicalizer.py"]
        RAG["rag/ (Classifier -> Normalizer -> 256-dim Hash Embed -> VectorStore)"]
        LIVE["services/live_data/ (ProviderRegistry + Open-Meteo + Curated Adapters)"]
        RPA["agents/rpa_agent.py (Playwright Mock HTML Sandbox)"]
    end

    subgraph Data["4. Persistence & External Providers"]
        MDB[("MongoDB Atlas\n(13 auth/chat + 2 catalog collections)")]
        SQL[("SQLite Dev/Test Fallback\n(auth_store.db / sessions.db)")]
        KB[("Curated JSON & Knowledge Base\n(43 destinations, schedules, vector_store.json)")]
        EXT["External Services\n(Groq LPU API | Open-Meteo | Brevo OTP Email)"]
    end

    WEB -->|HTTPS JSON / SSE + Cookies| MW
    AND -->|HTTPS JSON / SSE + Bearer| MW
    MW --> RTS --> COORD
    COORD --> CENT & ORCH & LANG & RAG & LIVE & RPA
    ORCH & RTS --> MDB
    ORCH & RTS -.->|Local Dev/Test Only| SQL
    RAG & LIVE --> KB
    CENT & LIVE & RTS --> EXT
```

### 12.2 Verified Technology Stack

| Layer | Technology / Library | Verified Version / Details | Rationale |
|---|---|---|---|
| **Backend API** | Python, FastAPI, Uvicorn, Pydantic | Python `3.12.4`, FastAPI `0.128.6`, Pydantic `2.11.7` | Async SSE chat, typed schemas, fast single-process monolith |
| **AI & Agents** | `langchain`, `langchain-groq`, Groq | `langchain 1.4.7`, `openai/gpt-oss-20b` (+ `120b` fallback) | Low-latency LPU inference with deterministic tool binding |
| **Web UI** | React, React Router DOM, Vite, Axios | React `19.2.8`, Router `7.18.7`, Vite `8.3.0`, Axios `1.20.0` | Componentized responsive SPA deployed on Cloudflare Pages |
| **Android App** | Expo, React Native, SecureStore, Speech | Expo `~58.1.1`, RN `0.88.1`, `expo-speech-recognition ^58.2.0` | Native speech recognizer, hardware keystore tokens, offline drafts |
| **Persistence** | MongoDB Atlas (`pymongo`), SQLite | `pymongo 4.18.3` (15 collections; 14 SQLite fallback tables) | Cloud durability with TTL eviction; offline zero-setup tests |
| **Live & Mock Tools** | Requests, BeautifulSoup4, Playwright | `requests 2.34.2`, `playwright 1.64.0` | Open-Meteo weather live fetches; sandboxed HTML mock booking |
| **Security & Email** | HMAC-SHA256, Brevo / SMTP | Custom `rate_limiter.py`, `masking.py`, `http_security.py` | Passwordless OTP, proxy-safe throttling, PII log protection |

---

## 13. Chapter 6: Detailed Module Design

### 13.1 Backend API Modules (`backend/`)
- **`backend/main.py` (`724` lines):** Application entrypoint, startup isolation validator (`validate_production_startup_config`), retention scheduler lifecycle, middleware stack, `/api/health`, `/api/health/ready`, `/api/privacy/policy`, `/api/chat`, `/api/chat/stream`, `/api/chat/history/{session_id}`.
- **`backend/routes/auth.py`:** Passwordless OTP (`/request-otp`, `/verify-otp`), session status (`/me`, `/logout`), saved user data CRUD (`/saved-itineraries`, `/saved-conversations`, `/saved-bookings`), guest-to-account transfer (`/transfer-*`), `/consent`, `/privacy-policy`, cascade deletion (`/account`).
- **`backend/routes/itineraries.py`:** Guest generation/preview (`/guest/generate`, `/guest/edit/preview`), authenticated CRUD, optimistic partial edits (`/edit/preview`, `/edit/apply`, `/edit/undo`), share management (`POST/GET /{id}/shares`), member RBAC (`PATCH/DELETE .../members/{id}`), public unauthenticated viewer (`GET /shared/{token}`), collaborator invite acceptance (`/invites/{token}/accept`).
- **`backend/routes/yatra.py`:** Destination/stay/sightseeing helpers, multi-step booking authorization & confirmation (`/authorize`, `/confirm`), sandboxed Playwright endpoints (`/rpa`, `/rpa/availability`, `/rpa/workflow/start|resume|cancel|{id}`), demo PDF generation (`/booking/{booking_id}/pdf`).
- **`backend/routes/tourism.py` & `weather.py`:** Structured destination discovery and 4-altitude weather queries.

### 13.2 Multi-Agent & Core Domain Modules (`agents/`)
- **`coordinator.py`:** Top-level chat turn dispatcher reconciling conversational state, explicit requests, weather/tourism shortcuts, and `central_agent` delegation.
- **`central_agent.py`:** Binds **14 curated tools** (`fetch_katra_weather`, `search_trains`, `search_buses`, `search_flights`, `search_transport_modes`, `search_katra_hotels`, `search_destinations`, `list_darshan_slot_options`, `prepare_booking_plan`, `open_booking_page_guidance`, `lookup_verified_contacts`, `lookup_operational_notices`, `query_yatra_knowledge`, `explain_booking_steps`) over `ChatGroq` protected by `llm_circuit_breaker`.
- **`orchestrator.py`:** Accumulates multi-turn parameters (`budget`, `pax`, `origin`, `dates`), requests only missing slots, and coordinates deterministic replanning.
- **`budget_engine.py`:** Fixed-point `Decimal` (`ROUND_HALF_UP`) evaluation separating verified costs (per-passenger transport, `rooms_needed * nights` hotel math) from estimated expenses and excluded pilgrimage fees, never fabricating return fares.
- **`itinerary_agent.py`, `itinerary_editor.py`, `itinerary_collab_service.py`:** Day-by-day plan creation grounded against `CANONICAL_PLACES` / `explore_data.PLACES`, non-destructive partial diffs, schema validation, public/member PII sanitization, 25-step undo stack, `OWNER`/`EDITOR`/`VIEWER` RBAC, and separated `PUBLIC_READ` vs `COLLAB_INVITE` token flows.
- **`rpa_agent.py`:** Playwright Chromium automation driving local temporary HTML mock booking forms (`DEFAULT_MOCK_SLOTS`) with human intervention pauses.

### 13.3 Client Modules (`frontend/src/` & `android/src/`)
- **Web (`frontend/src/`):** `App.jsx` shell, `AIChat.jsx` + 12 modular chat cards (`components/chat/cards/`) + provenance badges (`components/chat/provenance/`), `ItinerariesView.jsx`, `SharedItineraryView.jsx`, `TravelSearch.jsx`, `SightseeingBrowser.jsx`, `YatraBooking.jsx`, `AuthModal.jsx`, `PrivacyPolicyView.jsx`, `SettingsView.jsx`.
- **Android (`android/src/`):** `AppNavigator.jsx`, `SidebarDrawer.jsx`, chat-first `ChatScreen.jsx`, `MessageComposer.jsx` + `utils/voiceInput.js` (native `expo-speech-recognition`), `ItineraryScreen.jsx`, `ItinerariesScreen.jsx`, `BookingScreen.jsx`, `TourismScreen.jsx`, `TransportScreen.jsx`, `AccommodationScreen.jsx`, `WeatherScreen.jsx`, `AuthScreen.jsx`, `SettingsScreen.jsx`, `ApplicationSettingsScreen.jsx`, `PrivacyPolicyScreen.jsx`.

---

## 14. Chapter 7: Database and Data Flow Design

### 14.1 MongoDB Collections Architecture (`agents/mongo_store.py` & `mongo_db.py`)
Yatra AI maintains **15 MongoDB collections** across user operations (`13`) and catalog stores (`2`):

| Collection | Purpose | Key Indexes / Uniqueness | Retention / TTL Policy |
|---|---|---|---|
| `auth_users` | Registered user accounts & consent state | Unique `user_id`, unique `email` | Retained until `DELETE /api/auth/account` |
| `auth_otp_challenges` | Pending hashed 6-digit OTP challenges | Indexed `(email, challenge_id)` | TTL auto-purge (`expires_at` / grace) |
| `auth_sessions` | Active HMAC-hashed login sessions | Unique `token_hash`, `user_id` | TTL `30 days` (`RETENTION_AUTH_SESSION_DAYS`) |
| `auth_saved_itineraries` | User itineraries, `version`, 25-step `edit_history` | Unique `itinerary_id`, `owner_user_id` | Retained until owner deletes / account deletion |
| `itinerary_members` | Collaborator access (`OWNER`/`EDITOR`/`VIEWER`) | Unique `(itinerary_id, user_id)` | Cascade removed on itinerary/account delete |
| `itinerary_invites` | Hashed `PUBLIC_READ` & `COLLAB_INVITE` tokens | Unique `token_hash`, `itinerary_id` | TTL expiry grace + manual revocation |
| `auth_saved_conversations` | User-bookmarked full chat transcripts | Unique `conversation_id`, `user_id` | Retained until user delete / account deletion |
| `auth_user_bookings` | Simulated booking drafts & confirmed passes | Unique `booking_id`, `user_id` | Retained until account deletion |
| `chat_sessions` | Active guest/auth chat thread state | Unique `session_id` | Guest TTL `7 days` (`RETENTION_GUEST_SESSION_DAYS`) |
| `chat_messages` | Turn-by-turn user & assistant messages + metadata | Indexed `(session_id, timestamp)` | Cascades with session expiry / deletion |
| `user_workflows` | Multi-step RPA workflow checkpoint states | Unique `workflow_id`, `session_id` | TTL purge grace `24h` after completion |
| `policy_consents` | Versioned privacy/terms/AI consent audit records | Indexed `(user_id, created_at)` | Audit compliance retention |
| `account_deletions` | Minimal non-PII tombstone/audit proof | Indexed `deleted_at` | Minimal audit trail |
| `tourist_attractions` | 43 curated J&K attractions + verified photo URLs | Name / district / category lookups | Static curated reference catalog |
| `yatra_information` | Structured Shrine rules, darshan & trek metadata | Topic key | Static curated reference catalog |

*(Local dev/test parity mirrors the 13 user/session tables across 14 SQLite tables inside `data/auth_store.db` and `data/sessions.db`, including `retention_purge_lease`.)*

### 14.2 Local Curated Datasets & Knowledge Base
- `data/vector_store.json` (`13,484` lines): Pre-indexed 256-dim RAG vectors built from 6 files in `knowledge_base/`.
- `data/curated_railway_schedules.json` (`3,059` lines), `curated_bus_schedules.json` (`2,866` lines), `curated_flight_schedules.json` (`2,097` lines), `katra_accommodation_catalog.json` (`716` lines).
- `data/verified_destination_images.json` (`2,203` lines), `ingested_destinations.json` (`1,415` lines), `verified_contacts.json` (`146` lines), `curated_operational_notices.json` (`54` lines).

---

## 15. Chapter 8: AI, RAG, and Multilingual System Design

### 15.1 Hybrid Deterministic + Generative Execution
Instead of an unconstrained chatbot prompt, `coordinator.py` dispatches fast domain requests directly when high-confidence intents match or delegates rich multi-constraint queries to `central_agent.py`. Inside `central_agent.py`, `ChatGroq` (`openai/gpt-oss-20b`, 4.0 s timeout, circuit-breaker protected) invokes one or more of the **14 structured Python tools** to inspect schedules, stays, darshan tiers, verified contacts, operational notices, or weather before generating prose.

### 15.2 Local RAG Pipeline (`rag/`)
1. **Relevance Gate (`rag/classifier.py`):** Labels inputs `IN_DOMAIN`, `OUT_OF_DOMAIN`, or `AMBIGUOUS` to stop off-topic prompt pollution.
2. **Terminology Normalization (`rag/normalizer.py`):** Harmonizes variants (e.g., `Bhairon`/`Bhairavnath`, `Ardhkuwari`/`Garbh Joon`, `RFID`/`Yatra Parchi`).
3. **Lightweight Vectorization (`rag/embeddings.py`):** Computes a **256-dimensional L2-normalized vector** via deterministic signed feature hashing over unigrams, 3/4-grams, and weighted `PILGRIMAGE_VOCAB` keywords.
4. **Vector Search (`rag/vector_store.py`):** Scores cosine similarity against `data/vector_store.json`, retaining only chunks scoring `>= 0.25`.

### 15.3 Multilingual & Direct In-App Voice Architecture
- **Triple-Independent Context (`LanguageContext.jsx`):** Separates `uiLanguage`, `aiLanguage`, and `ttsLanguage`/`voiceLanguage` across `en`, `hi`, `ur`, `pa`.
- **Canonicalization (`agents/language_service.py` + `multilingual_canonicalizer.py`):** Script detection (`Devanagari`, `Gurmukhi`, `Arabic/Urdu`) + Romanized alias mapping ensure queries in any supported script hit identical backend search logic.
- **Direct In-App Android Speech (`android/src/utils/voiceInput.js`):** Wraps `expo-speech-recognition` (`^58.2.0`) with `recordingOptions: { persist: false }`, handles `RECORD_AUDIO` permissions, displays streaming partial/final drafts inside `MessageComposer.jsx` **without opening the soft keyboard and without ever auto-submitting**, and supports Stop/Cancel/Retry plus safe fallback if running in Expo Go.
- **Locale-Aligned TTS (`tts.js`):** Strips Markdown markup and URLs, binds Indian BCP-47 locales (`en-IN`, `hi-IN`, `ur-IN`, `pa-IN`), and prevents broken silent English fallback on Indic/Urdu scripts.

---

## 16. Chapter 9: Implementation Details

Key verified implementation patterns established in source code:
- **Zero-Crash Client Rendering:** Pure React/RN tokenizers (`markdownParser.js`) prevent HTML/XSS injection without `dangerouslySetInnerHTML`; external links validate `https://`/`http://` schemes.
- **Zero-Loss Guest-to-Auth Lifecycle:** Client storage (`bookingDraftStorage.js`, `android/src/utils/storage.js`) preserves drafts across tab navigation, login cancellation, and offline retries, transferring cleanly once OTP verification succeeds (`POST /api/auth/transfer-*`).
- **Four-Altitude Meteorological Model (`weather.py`):** Maps Katra (`750 m`), Ardhkuwari (`1400 m`), Bhawan (`1585 m`), and Bhairon Temple (`2011 m`) coordinates against Open-Meteo APIs with altitude lapse-rate seasonal estimation offline fallback.
- **Pure-Python ISO PDF Engine (`utils/pdf_generator.py`):** Synthesizes valid `%PDF-1.4` objects and XRef tables in 147 lines with prominent `DEMO — LOCAL MOCK PORTAL` framing, avoiding heavy OS C/Pango dependencies.

---

## 17. Chapter 10: Security, Privacy, and Deployment Architecture

### 17.1 Security Safeguards Implemented
- **Authentication:** Passwordless 6-digit Email OTP (10-min TTL, masked logs, composite IP+email throttling) issuing HMAC-SHA256 hashed server sessions (`HttpOnly`/`SameSite` cookies on Web; `SecureStore` Bearer tokens on Android).
- **CSRF & CORS:** Strict origin allowlist (`CORS_ALLOWED_ORIGINS`) paired with mandatory `X-Requested-With: XMLHttpRequest` verification (`verify_csrf_protection`) on web mutation routes.
- **Proxy-Safe Rate Limiting:** Right-boundary extraction (`-TRUSTED_PROXY_HOPS`) inside `utils/rate_limiter.py` defeats spoofed `X-Forwarded-For` prefixes while hashing authenticated sessions to prevent shared campus NAT lockouts.
- **Staging & Manifest Isolation:** Backend startup (`validate_production_startup_config`) rejects SQLite, weak secrets, production DB (`yatra-booking-agent`), missing `PUBLIC_FRONTEND_URL`, and unconfigured email providers in staging; Android `app.config.js` strips production API URLs from staging manifests.

### 17.2 Privacy Controls & Honest Legal Status
- Enforces **18+ age gate**, versioned privacy/terms/AI disclosure (`agents/privacy_service.py`), PII regex log scrubbing (`utils/masking.py`), `persist: false` audio handling, and phrase-verified cascade deletion (`DELETE MY ACCOUNT`).
- **Explicit Notice:** Policy texts and default operational TTLs are technical drafts; formal legal/DPO review and official operator/grievance contact configuration remain marked pending before public commercial release.

### 17.3 Production Deployment Status (Verified at Commit `f3d66bf`)
- **Backend:** Render (`https://yatra-ai-smap.onrender.com`) — synchronized on `f3d66bf`, `/api/health` & `/api/health/ready` verified live (`Phase 8.8.123`).
- **Frontend:** Cloudflare Pages (`https://yatra-ai.pages.dev`) — synchronized on `f3d66bf`, CSP & UI verified live in Chrome DevTools (`Phase 8.8.123`).
- **Android APK:** Expo EAS (`@pragatii_07/yatra-ai`, Build ID `cef3519e-5359-443c-82dc-f1dd10c8df34`) — APK generated (`Phase 8.8.124`) targeting `https://yatra-ai-smap.onrender.com` with native `expo-speech-recognition`.

---

## 18. Chapter 11: Testing and Verification

### 18.1 Automated Test Inventory
The repository holds **196 test files** across three test runners:
- **Backend (`tests/`):** **134** Python unit/integration test files covering auth, OTP, CSRF, rate limiting, MongoDB/SQLite parity, RAG evaluation, budget Decimal rules, itinerary editing/collaboration/public sharing, weather fallback, date extraction, RPA mock portal, and staging isolation.
- **Web Frontend (`frontend/src/__tests__/`):** **20** Node `.test.mjs` suites covering sharing, guest drafts, privacy consent isolation, CSRF/CORS contracts, TTS quality, multilingual independence, and security hardening.
- **Android (`android/src/__tests__/`):** **42** Node `.test.mjs` suites covering storage isolation, navigation/drawer/keyboard UX, flight catalogs, destination imagery, staging URL isolation, TTS quality, and Phase 8.8.121 direct voice input state machines.

### 18.2 Latest Verified Execution Summary
| Verification Scope | Execution Context | Observed Result | Notes / Caveats |
|---|---|---|---|
| Backend 31-Module Regression Sweep | Historical session run (Phase 8.8.116/120) | `315 passed, 1 expected skip` | Skipped test (`test_07_atlas_tourist_attractions_intact`) expects live Atlas creds unavailable in offline sandbox |
| Frontend Core Suites | Historical session run (Phase 8.8.120/122) | `96/96 passed` | Node `--test` across configured release suites |
| Android `npm test` Manifest (37 suites) | Historical session run (Phase 8.8.122/124) | `239/239 passed` | Includes `phase8_8_121_direct_voice_input.test.mjs`; tests JS logic/contracts rather than native device hardware |
| Production Render & Cloudflare Chrome Inspection | Executed live (Phase 8.8.123) | Pass (Read-Only Verified) | Both services confirmed at commit `f3d66bf`; zero console/CSP errors |
| EAS College Demo APK Build (`cef3519e`) | Executed live (Phase 8.8.124) | Finished (APK generated) | **Physical Android device installation & live mic QA still pending** |
| Latency / Load / Stress Benchmarks | Not executed | `[PLACEHOLDER: Pending benchmark measurements if required by department]` | Render cold-start latency noted qualitatively |

---

## 19. Chapter 12: Results and Discussion

The resulting system satisfies all defined minor-project objectives: users on both Desktop/Mobile Web and Android can converse seamlessly in English, Hindi, Urdu, or Punjabi; generate and edit day-by-day Vaishno Devi & J&K itineraries without forced sign-up; inspect 4-altitude weather, 43 photographed regional destinations, and multi-modal travel schedules with transparent data provenance; collaborate safely using optimistic version locks and share read-only browser schedules without requiring recipients to install an APK or create accounts; and step through an educational mock booking and PDF pass download cleanly.

> `[PLACEHOLDER: Insert curated figure captions and embedded screenshots here from docs/screenshots/phase8_6_visual_redesign/ and docs/screenshots/cross_platform_parity/, plus physical-device screenshots of APK cef3519e once captured.]`

---

## 20. Chapter 13: Limitations and Constraints

1. **Simulated Transactional Boundary:** Transport fares, hotel availability, darshan bookings, and payment confirmations rely on curated/mocked datasets and local Playwright HTML automation rather than live IRCTC, airline GDS, Razorpay, or Shrine Board APIs.
2. **Lexical-Hash RAG Constraints:** The 256-dim deterministic hash embedder achieves zero-cost instant retrieval on small RAM limits, at the cost of lower abstract paraphrase recall than heavy neural dense models (mitigated by `QueryTerminologyNormalizer`).
3. **Single-Worker Hosting & Cold Starts:** Free-tier Render containers sleep after idle periods (~30–50 s cold start) and rely on `--workers 1` in-memory rate limiting unless paired with Redis.
4. **Pending External Sign-Offs:** Formal legal/DPO review of draft policy templates, explicit selection of a project software license (no `LICENSE` file is assumed), provisioning of separate live cloud staging services, and physical Android hardware QA on APK `cef3519e` remain outside completed code scope.

---

## 21. Chapter 14: Future Enhancements

1. Integrate authorized commercial travel/hotel aggregator APIs and official Shri Mata Vaishno Devi Shrine Board booking feeds via the existing `services/live_data/registry.py` adapter contract.
2. Provision dedicated live staging infrastructure (Atlas `yatra_ai_staging`, staging Render, staging Cloudflare Pages) per `docs/PHASE_8_8_110_STAGING_SETUP_CHECKLIST.md`.
3. Enable Redis-backed distributed rate limiting (`RATE_LIMIT_BACKEND=redis`) to unlock horizontal multi-worker backend scaling.
4. Upgrade RAG embeddings optionally to compact multilingual neural embeddings (`BGE-M3` / hosted embedding APIs) with feature-hash local fallback, and add multi-script Unicode font embedding to `utils/pdf_generator.py`.
5. Complete formal legal/DPO review, owner-supplied grievance contacts, physical Android QA on APK `cef3519e`, and Play Store `.aab` release pipeline.

---

## 22. Chapter 15: Conclusion

Yatra AI demonstrates how domain-focused architectural design—combining constrained LLM tool-calling, lightweight local RAG, deterministic `Decimal` budgeting, cross-platform Web and native Expo Android clients, multilingual voice accessibility, privacy-first authentication, and safe dual-mode itinerary sharing—solves practical pilgrimage and regional tourism fragmentation responsibly. By cleanly separating verified versus curated versus simulated prototype capabilities and maintaining strong automated regression coverage across backend, web, and Android layers, the project establishes a reliable, viva-ready college engineering platform with a clear upgrade path to real-world integrations.

---

## 23. References

> `[PLACEHOLDER: Format academic references strictly per your university citation style (IEEE / APA). Only list official documentation and verified project tools below, plus verified academic papers you personally cite:]`

1. Tiangolo, *FastAPI Documentation — High performance Python Web Framework*, https://fastapi.tiangolo.com/
2. Meta Open Source & React Team, *React 19 Documentation*, https://react.dev/
3. Expo, *Expo SDK 58 & `expo-speech-recognition` Documentation*, https://docs.expo.dev/
4. MongoDB, Inc., *MongoDB Manual — TTL Indexes & PyMongo Driver*, https://www.mongodb.com/docs/
5. Groq, Inc., *GroqCloud API Documentation*, https://console.groq.com/docs/
6. Open-Meteo, *Free Weather Forecast API Documentation*, https://open-meteo.com/en/docs
7. Microsoft, *Playwright for Python Documentation*, https://playwright.dev/python/
8. `[PLACEHOLDER: Author(s), "Title of Peer-Reviewed Paper on RAG / AI Travel Assistants / Pilgrimage Crowd Systems", Journal/Conference, Year.]`

---

## 24. Appendices

- **Appendix A — Complete Repository Source Index:** See [Yatra_AI_Source_Code_Reference.md](file:///C:/Users/praga/OneDrive/Documents/Minor%20Project/yatra-ai/docs/project-handover/Yatra_AI_Source_Code_Reference.md)
- **Appendix B — Implementation Verification & Claim Evidence Matrix:** See [Yatra_AI_Implementation_Verification_Matrix.md](file:///C:/Users/praga/OneDrive/Documents/Minor%20Project/yatra-ai/docs/project-handover/Yatra_AI_Implementation_Verification_Matrix.md)
- **Appendix C — Environment Variables Blueprint (Names Only — Never Secrets):** Refer to `.env.example`, `.env.staging.example`, and `.env.production.example` in the repository root.
- **Appendix D — EAS College Demo Build Metadata:**
  - Expo Project: `@pragatii_07/yatra-ai` (ID: `0642e0c7-ec1a-4c32-851e-00ec5ef72684`)
  - Package Identifier: `com.yatra.ai` | Build ID: `cef3519e-5359-443c-82dc-f1dd10c8df34`
  - Source Baseline Commit: `f3d66bf867ea3a378cbac9dee1b58f64a7051f59`


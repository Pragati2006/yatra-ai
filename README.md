# Yatra AI

**Unified Pilgrimage & Tourism Planning Assistant for Shri Mata Vaishno Devi and Jammu & Kashmir.**

Yatra AI combines conversational trip guidance, deterministic date and logistics rules, regional destination knowledge, weather telemetry, itinerary collaboration, and simulated booking workflows across a React web application, an Expo/React Native Android app, and a FastAPI backend.

---

## Table of Contents

1. [Project Overview](#project-overview)
2. [Key Features](#key-features)
3. [How Itinerary Sharing Works](#how-itinerary-sharing-works)
4. [Technology Stack](#technology-stack)
5. [System Architecture](#system-architecture)
6. [Project Structure](#project-structure)
7. [Getting Started](#getting-started)
8. [Environment Configuration](#environment-configuration)
9. [Running Tests and Builds](#running-tests-and-builds)
10. [Deployment Overview](#deployment-overview)
11. [Security, Privacy, and Responsible Use](#security-privacy-and-responsible-use)
12. [Important Limitations](#important-limitations)
13. [Project Status and Next Steps](#project-status-and-next-steps)
14. [License and Contribution](#license-and-contribution)

---

## Project Overview

Planning a pilgrimage to **Shri Mata Vaishno Devi (Katra, Jammu & Kashmir)** or broader travel across Jammu & Kashmir typically involves coordinating fragmented portals for trains, flights, buses, Katra accommodations, shrine registration rules (such as RFID Yatra Parchi requirements), and trail weather across changing elevations (Katra base camp vs. Bhawan).

Yatra AI unifies these planning workflows in one workspace for pilgrims, families, and tourists:
- **Guest users** can ask questions, explore destinations, generate itineraries, preview itinerary edits, and stage draft bookings without creating an account.
- **Authenticated users** can persist conversations, saved itineraries, and simulated booking records across devices, invite collaborators with role-based permissions, or publish revocable read-only links for any browser.

---

## Key Features

### AI Assistance & Multilingual Conversations
- Multi-turn conversational planner powered by LangChain and Groq Cloud with streaming Server-Sent Events (SSE) responses (`/api/chat`, `/api/chat/stream`).
- Automatic fallback to a deterministic Python orchestrator and regex/calendar date extraction engine when external AI services are unavailable or unconfigured.
- Language support across **English**, **Hindi (हिन्दी)**, **Urdu (اردو)**, and **Punjabi (ਪੰਜਾਬੀ)** with script detection and client text-to-speech playback.

### Itinerary Planning, Sightseeing & Editing
- Day-wise itinerary generation tailored by origin, dates, duration, group size, pace, and preferences (`/api/itineraries/guest/generate`, `/api/itineraries/generate`).
- Structured partial edits (`regenerate_day`, `add_destination`, `adjust_duration`), Before/After change previews, optimistic concurrency checks (`expected_revision`), and Undo support.
- Regional sightseeing explorer with destination metadata and curated photo galleries.

### Guest Mode & Account Continuity
- Guest sessions use tab-scoped guest capability tokens (`X-Guest-Session-Token`) so visitors can plan and draft itineraries without signing in.
- On OTP sign-in, guest conversations, itinerary drafts, and bookings can be adopted cleanly into the authenticated account without clobbering unrelated records.

### Itinerary Sharing & Collaboration
- **Public read-only web links** viewable directly in any desktop or mobile browser without login or native app installation.
- **Authenticated collaborator invitations** with owner-managed `VIEWER` and `EDITOR` roles. (See [How Itinerary Sharing Works](#how-itinerary-sharing-works).)

### Accommodation, Transport & Weather
- Katra accommodation directory (`services/accommodation_catalog.py`) with pricing and amenities.
- Rail, flight, and bus schedule search (`services/railway_schedules.py`, `services/flight_schedules.py`, `services/bus_schedules.py`, and connecting journey synthesis) using curated internal datasets with optional live API adapters when configured.
- Open-Meteo weather telemetry for Katra, Bhawan, and regional hubs (`/api/weather/`) with offline seasonal fallback profiles.

### Booking Handoff, Drafts & PDF Export
- Transfers planned trip parameters from chat or saved itineraries into a guided booking intake flow with pilgrim details and draft persistence.
- Simulates staged booking checkpoints (OTP/CAPTCHA prompts paused for user interaction) and generates client-side/backend **PDF 1.4 itinerary reference passes** clearly marked as simulation artifacts.

### Privacy, Consent & Account Controls
- Passwordless 6-digit email OTP authentication, 18+ eligibility gating, versioned Privacy Policy & Terms endpoints, explicit AI disclosure consent tokens (`X-AI-Consent-Token`), bounded retention cleanup, and full account deletion (`DELETE /api/auth/account`).

---

## How Itinerary Sharing Works

Yatra AI implements **two strictly separated sharing modes** under the existing collaboration and sharing service ([agents/itinerary_collab_service.py](agents/itinerary_collab_service.py) and [backend/routes/itineraries.py](backend/routes/itineraries.py)):

### 1. Public Read-Only Itinerary Link (`PUBLIC_READ`)
- **Creation:** An itinerary owner generates a public link via `POST /api/itineraries/{itinerary_id}/shares` (`access_mode: "PUBLIC_READ"`). The server enforces `VIEWER` access and rejects `EDITOR` privileges for public links.
- **Recipient Experience:** Recipients open the URL (`/shared/<token>`) directly in any modern desktop or mobile web browser via [SharedItineraryView.jsx](frontend/src/components/SharedItineraryView.jsx). **No Android app installation and no Yatra AI sign-in are required.**
- **Displayed Content:** Destination(s), trip dates, duration, traveller count, sanitized travel summary, sightseeing stops, and day-by-day schedule.
- **Privacy Sanitization:** Resolved through anonymous `GET /api/itineraries/shared/{token}` with `Cache-Control: no-store, max-age=0`. Internal database IDs (`itinerary_id`, `owner_user_id`), private `booking_refs`, `chat_history`, `messages`, `pilgrims`, `edit_history`, auth tokens, emails, and phone numbers (including inline contact strings) are stripped before response.
- **Lifecycle Controls:** Owners can configure link expiration (24 hrs, 3 days, or 7 days in UI) and revoke active links immediately via `DELETE /api/itineraries/{itinerary_id}/shares/invites/{invite_id}`. Revoked or expired tokens return HTTP `410`; malformed, invalid, or wrong-mode tokens fail closed with HTTP `403`.

### 2. Collaborator Invitation (`COLLAB_INVITE`)
- **Creation & Format:** Generated separately (`access_mode: "COLLAB_INVITE"`) as an invitation URL (`/?invite=<token>`) with either `VIEWER` or `EDITOR` permissions.
- **Authentication & RBAC:** Accepting via `POST /api/itineraries/invites/accept` requires an authenticated Yatra AI account. Owners can change member roles (`PATCH`) or revoke member access (`DELETE`).
- **Strict Token Separation:** Public share tokens cannot be accepted as collaborator invites (`403`), and collaborator invite tokens cannot be viewed anonymously at `/api/itineraries/shared/{token}` (`403`).

---

## Technology Stack

| Layer | Technologies | Notes |
| :--- | :--- | :--- |
| **Web Frontend** | React `19.2`, Vite `8.3`, React Router DOM `7.18`, Axios, Lucide React | SPA built cleanly with client-side PDF 1.4 export (`pdfGenerator.js`) and Web Speech TTS; linted with `oxlint` |
| **Android App** | React Native `0.88.1`, Expo SDK `~58.1.1`, React Navigation `7.x`, `expo-secure-store`, `expo-clipboard`, `expo-file-system`, `expo-speech` | Native Android client (`com.yatra.ai`) using Hermes and EAS Build profiles (`development`, `preview`, `staging`, `production`) |
| **Backend API** | Python `3.11+`, FastAPI, Starlette, Uvicorn, Pydantic v2, Pandas, BeautifulSoup4 | Async/sync REST & SSE ASGI server with modular route controllers |
| **AI & RAG** | Groq Cloud (`langchain-groq`), LangChain (`openai/gpt-oss-20b` default, `openai/gpt-oss-120b` fallback), custom regex/orchestrator engine | Local RAG index and curated shrine/J&K knowledge JSON files under `knowledge_base/` and `rag/` |
| **Persistence** | MongoDB Atlas (`pymongo`, `dnspython`) + local SQLite (`auth_store.db`, `sessions.db`) | `PERSISTENCE_BACKEND=mongodb` required in deployed staging/production; SQLite supported for local development and tests |
| **Auth, Email & Rate Limits** | Opaque bearer/cookie sessions (`secrets`), HMAC-SHA256 OTP hashing, Brevo HTTPS API / optional SMTP / dev MockEmailProvider | Optional Redis backend for multi-worker distributed rate limiting (`utils/rate_limiter.py`) |
| **External Telemetry** | Open-Meteo API (weather); optional RailCore / SerpApi live adapters | Falls back cleanly to curated JSON/CSV schedules and seasonal weather averages when API keys or network are absent |

---

## System Architecture

```mermaid
flowchart TD
    WEB["Web App (React + Vite)\nDesktop & Mobile Browsers"] -->|HTTPS / REST / SSE| API["FastAPI Backend (backend/main.py)\nCORS, CSRF, Rate Limit, Auth"]
    APP["Android App (Expo / React Native)\ncom.yatra.ai"] -->|HTTPS / REST| API

    API --> ORCH["Orchestrator & Agents (agents/)\nGroq LLM + Deterministic Fallbacks"]
    API --> COLLAB["Itinerary Collab & Public Share\n(PUBLIC_READ & COLLAB_INVITE)"]
    API --> AUTH["Auth, Consent & Privacy\n(OTP, Sessions, Account Deletion)"]

    ORCH --> RAG["Local RAG & Knowledge Base\n(rag/, knowledge_base/, data/)"]
    ORCH --> EXT["External Services (Optional / Live)\nGroq Cloud, Open-Meteo, RailCore, SerpApi"]
    AUTH --> EMAIL["Email OTP Provider\nBrevo HTTPS / SMTP / Dev Mock"]

    API --> DB["MongoDB Atlas (Production / Staging)\nCircuit Breaker -> SQLite (Local / Dev)"]
```

- **Request flow:** Both the React web app and the Android app communicate over HTTPS with the FastAPI backend. Security middleware enforces explicit origin CORS rules, anti-CSRF checks on state-changing routes, per-route rate limiting, and session/guest-token ownership boundaries.
- **Public viewer flow:** Unauthenticated browser requests to `/shared/<token>` render `SharedItineraryView` and fetch strictly sanitized read-only JSON from `/api/itineraries/shared/{token}` without sending session cookies or credentials (`withCredentials: false`).

---

## Project Structure

Top-level folders in `yatra-ai/`:

- `agents/` — Core conversational orchestrator, Groq LLM chain, itinerary editor/sanitizer, sharing & RBAC service, auth/OTP service, privacy/consent config, session store, and mock RPA runner.
- `backend/` — FastAPI application entrypoint (`backend/main.py`) and route modules (`auth.py`, `itineraries.py`, `tourism.py`, `weather.py`, `yatra.py`).
- `frontend/` — React + Vite web application, responsive components (including `ItinerariesView.jsx` and `SharedItineraryView.jsx`), Cloudflare Pages header configs, and frontend unit tests.
- `android/` — Expo/React Native Android application (`com.yatra.ai`), screens, API client, EAS build configuration (`eas.json`), and Android unit tests.
- `services/` — Transport (rail, flight, bus, connecting journeys), hotel catalog, geo-resolution, and pluggable live/curated data adapters (`services/live_data/`).
- `knowledge_base/` & `rag/` — Curated Shri Mata Vaishno Devi and Jammu & Kashmir factual JSON documents and local retrieval/chunking modules.
- `data/` — Curated offline datasets (schedules, catalogs, destination metadata, operational notices) and local SQLite development stores when enabled.
- `utils/` — Logging sanitizer, PII masking, client/server HTTP security helpers, sliding-window rate limiter, and backend PDF pass generator.
- `tests/` — Python `unittest` suites covering sharing, RBAC, privacy/consent, auth isolation, date parsing, transport, weather, and regression workflows.
- `docs/` — Architecture notes, UI screenshots, and [STAGING_PROVISIONING_GUIDE.md](docs/STAGING_PROVISIONING_GUIDE.md).

---

## Getting Started

### Prerequisites
- **Python** `3.11+`
- **Node.js** `20.x+` (with `npm`)
- **Optional for Android:** Android Studio Emulator or **Expo Go** on an Android device

### 1. Backend Setup (FastAPI)

From the repository root (`yatra-ai/`):

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install --upgrade pip
pip install -r requirements.txt
Copy-Item .env.example .env
```

On macOS / Linux:

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install --upgrade pip
pip install -r requirements.txt
cp .env.example .env
```

Start the backend locally (defaults to local development mode and uses local SQLite `data/` fallback if MongoDB is omitted):

```bash
uvicorn backend.main:app --host 127.0.0.1 --port 8000 --reload
```

- API server: `http://127.0.0.1:8000`
- Interactive OpenAPI docs (available in development mode only): `http://127.0.0.1:8000/docs`

### 2. Web Frontend Setup (React + Vite)

```bash
cd frontend
npm install
npm run dev
```

- Vite dev server runs at `http://127.0.0.1:5173` and proxies `/api` requests to `http://127.0.0.1:8000` (configured in `frontend/vite.config.js`), or you can set `VITE_API_URL=http://127.0.0.1:8000` in a local `frontend/.env` file.
- Visiting `/shared/<token>` locally renders the public shared itinerary viewer directly in the browser.

### 3. Android App Setup (Expo / React Native)

```bash
cd android
npm install
```

Copy `android/.env.example` to `android/.env` and set `EXPO_PUBLIC_API_URL` (for Android Emulator use `http://10.0.2.2:8000`, or your LAN/tunnel HTTPS URL for a physical device), then start Metro:

```bash
npx expo start
```

---

## Environment Configuration

Do **not** commit `.env`, `.env.staging`, or `.env.production` files. Always start from the provided templates (`.env.example`, `.env.staging.example`, `.env.production.example`, `frontend/.env.staging.example`, `android/.env.example`, `android/.env.staging.example`).

| Scope | Key Variable Names | Purpose |
| :--- | :--- | :--- |
| **Backend Core** | `APP_ENV`, `PORT`, `DATA_DIR`, `PUBLIC_FRONTEND_URL`, `CORS_ALLOWED_ORIGINS`, `COOKIE_SECURE`, `TRUSTED_PROXY_HOPS` | Runtime mode (`development` \| `staging` \| `production`), frontend share-link origin, strict CORS/proxy settings |
| **Auth & Security** | `AUTH_HMAC_SECRET`, `ENABLE_DEV_TEST_ENDPOINTS`, `REDIS_URL` / `RATE_LIMIT_REDIS_URL`, `RATE_LIMIT_BACKEND` | HMAC OTP/consent signing secret (required >=32 chars in staging/prod), dev endpoint toggle, distributed rate-limit store |
| **Persistence** | `PERSISTENCE_BACKEND`, `MONGO_URI`, `MONGO_DB_NAME` / `MONGODB_DB_NAME`, `AUTH_DB_PATH`, `SESSIONS_DB_PATH` | MongoDB Atlas connection (`mongodb` required in staging) or SQLite paths in local development |
| **AI & Email** | `GROQ_API_KEY`, `GROQ_MODEL`, `GROQ_FALLBACK_MODEL`, `EMAIL_PROVIDER`, `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, `SMTP_*` | Groq inference (optional locally via deterministic fallback), Brevo HTTPS or SMTP OTP delivery (`MockEmailProvider` in dev) |
| **Telemetry (Optional)** | `RAILCORE_API_KEY` / `RAILWAY_API_KEY`, `SERPAPI_API_KEY` / `HOTEL_API_KEY` / `FLIGHT_API_KEY` | Live rail/hotel/flight adapters; omitted keys fall back safely to curated internal catalogs |
| **Privacy Metadata** | `PRIVACY_APP_OPERATOR`, `PRIVACY_GRIEVANCE_CONTACT_EMAIL`, `PRIVACY_GRIEVANCE_CONTACT_PHONE` | Operator and grievance contact fields surfaced on privacy notices |
| **Web / Android** | `VITE_APP_ENV`, `VITE_API_URL`, `EXPO_PUBLIC_APP_ENV`, `EXPO_PUBLIC_API_URL` | Frontend & mobile API endpoints (staging fails closed and blocks production host fallback) |

> **Isolation Rule:** Staging and production environments must use separate `AUTH_HMAC_SECRET` keys, separate MongoDB databases (never reuse production database `yatra-booking-agent`), separate AI/email API keys, and distinct hosting origins. See [docs/STAGING_PROVISIONING_GUIDE.md](docs/STAGING_PROVISIONING_GUIDE.md).

---

## Running Tests and Builds

### Backend Tests
Run targeted unit tests locally with SQLite isolation (no live MongoDB Atlas or external API credentials required):

```powershell
$env:PERSISTENCE_BACKEND="sqlite"
python -m unittest tests.test_itinerary_sharing_public_e2e tests.test_phase8_8_58_itinerary_collab
```

Add other suites in `tests/` (such as `tests.test_part_e_guest_itinerary`, `tests.test_phase8_8_103_consent_deletion_transfer`, `tests.test_phase8_8_105_p2_p3_hardening`, `tests.test_phase8_8_107_staging_isolation`) as needed.

### Web Frontend Tests, Lint & Build

```bash
cd frontend
node --test src/__tests__/*.test.mjs
npm run lint
npm run build
```

### Android Unit Tests & Expo Configuration Check

```bash
cd android
npm test
npx expo config --type public
```

Cloud APK builds are configured through Expo EAS (`eas build --platform android --profile <preview|staging|production>`). Note: running Metro bundlers (`npx expo export`) from a OneDrive-synced Windows folder can fail on OneDrive `readlink` reparse points; use a local non-OneDrive directory when exporting local bundles.

---

## Deployment Overview

Configured deployment architecture in the repository:
- **Web Frontend (Cloudflare Pages):** Configured for `https://yatra-ai.pages.dev` with SPA rewrite rules (`frontend/public/_redirects`) so `/shared/<token>` links resolve cleanly, plus strict security headers (`frontend/public/_headers`).
- **Backend API (Render Cloud):** Configured for `https://yatra-ai-smap.onrender.com` (also packaged via root `Dockerfile`).
- **Android Build (Expo EAS):** Configured in `android/app.json` and `android/eas.json` (`com.yatra.ai`, Expo SDK 58) with separate `preview`, `staging`, and `production` profiles.

For provisioning an isolated pre-production staging environment before promoting changes, follow [docs/STAGING_PROVISIONING_GUIDE.md](docs/STAGING_PROVISIONING_GUIDE.md).

---

## Security, Privacy, and Responsible Use

- **Session & Request Controls:** Random cryptographic session tokens, HMAC-SHA256 OTP challenge hashing, constant-time signature comparisons, CSRF validation on state-changing cookie requests, and sliding-window rate limits.
- **Public Share Sanitization & Isolation:** Public read-only itinerary links strip internal database IDs, booking references, chat transcripts, pilgrim personal details, and inline contact/email patterns, enforce separate token namespaces (`PUBLIC_READ` vs. `COLLAB_INVITE`), and support immediate revocation and expiration.
- **Consent & Retention:** Enforces 18+ age eligibility during account verification, signed external-AI disclosure acknowledgment (`X-AI-Consent-Token`) before invoking Groq for AI edits/chat, configurable retention purging, and cascading account deletion (`DELETE MY ACCOUNT`).
- **Safe Logging & Secrets:** Log sanitizers (`utils/masking.py`) redact emails, OTPs, and sensitive tokens; frontend/Android production and staging clients pin approved hosts and reject wildcard origins or credential leakage across host overrides.

---

## Important Limitations

- **Simulated Booking Workflows:** Booking stages, RPA checkpoints, payment steps, and generated PDF Yatra passes are **academic demonstrations**. Yatra AI does **not** perform real financial transactions or issue valid reservations with SMVDSB, IRCTC, airlines, bus operators, or hotels.
- **Schedule & Price Data Freshness:** Transport schedules and hotel catalogs rely primarily on curated local datasets unless optional third-party API keys (`RAILCORE_API_KEY`, `SERPAPI_API_KEY`) are supplied. Always confirm live timings, availability, and tariffs directly with official portals before traveling.
- **Regional Scope:** Curated knowledge bases, shrine guidelines, and accommodation catalogs focus specifically on **Shri Mata Vaishno Devi (Katra)** and **Jammu & Kashmir** travel circuits.
- **Staging & Device Verification:** Isolated staging infrastructure provisioning and physical Android device QA remain manual external prerequisites outside local automated test suites (see [docs/STAGING_PROVISIONING_GUIDE.md](docs/STAGING_PROVISIONING_GUIDE.md)).

---

## Project Status and Next Steps

Core web, backend, and Android implementation along with local automated tests and desktop/mobile browser E2E checks for public itinerary sharing are in place locally. Meaningful next steps are:
1. Provisioning isolated staging hosting (MongoDB Atlas staging database, Render staging service, Cloudflare Pages staging site) per [docs/STAGING_PROVISIONING_GUIDE.md](docs/STAGING_PROVISIONING_GUIDE.md).
2. Executing live staging smoke tests and physical Android device QA against the staging backend.
3. Completing formal legal/DPO review of draft Privacy Policy and Terms text before any public commercial release.

---

## License and Contribution

No open-source `LICENSE` file is currently included in this repository. Yatra AI was developed as an academic capstone engineering project. External contributors or evaluators reviewing the codebase should keep all API credentials, staging configurations, and personal test data strictly local and out of version control.

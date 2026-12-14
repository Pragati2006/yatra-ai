# Yatra AI — AI, Backend & API Technical Guide

---

## 1. FastAPI Backend Architecture (`backend/`)

### 1.1 Application Entry, Lifespan & Middleware Stack (`backend/main.py`)
- **Startup Validation (`validate_production_startup_config`):** Runs both at import time and FastAPI `lifespan` entry.
  - In strict deployed modes (`APP_ENV` / `ENV` in `production`, `prod`, `live`, `staging`, `stage`): enforces high-entropy `AUTH_HMAC_SECRET` (`>= 32` chars, non-default/non-placeholder) and disables OpenAPI UI (`docs_url=None`, `redoc_url=None`, `openapi_url=None` -> `HTTP 404`).
  - In `staging`: enforces isolated MongoDB config (`PERSISTENCE_BACKEND != sqlite`, `MONGO_URI` present, `MONGO_DB_NAME != yatra-booking-agent`) and explicit HTTPS `PUBLIC_FRONTEND_URL`.
- **Lifespan Background Hooks:** Ensures MongoDB indexes (`agents.mongo_store.ensure_indexes()`) and starts the periodic privacy retention scheduler (`agents.privacy_service.get_retention_scheduler()`), stopping it cleanly on shutdown.
- **ASGI Middleware Stack (outermost -> innermost execution):**
  1. `RequestSecurityGuardMiddleware` (`utils/rate_limiter.py`): Rejects oversized request bodies (e.g. `Content-Length`/chunked cap), resolves true client IP from right-hand `X-Forwarded-For` hops (`RATE_LIMIT_TRUSTED_PROXY_HOPS` / `TRUSTED_PROXY_HOPS`), enforces sliding-window rate limits (process-local `InMemorySlidingWindowBackend` for `--workers 1`, or optional `RedisSlidingWindowBackend`), and injects security headers (`X-Content-Type-Options`, `X-Frame-Options: DENY`, `Cache-Control: no-store` on sensitive endpoints).
  2. `CORSMiddleware`: Configured via `resolve_cors_origins()`—strictly rejects wildcards (`*` when `allow_credentials=True`), rejects insecure `http://` and localhost/LAN in deployed modes, and never auto-allows `yatra-ai.pages.dev` in staging.
  3. `CorrelationIdMiddleware`: Propagates or generates `X-Correlation-ID` for end-to-end tracing across structured logs (`utils/logger.py` with `SanitizingFormatter`).
- **Routers Mounted:** `tourism_router` (`/api/tourism`), `weather_router` (`/api/weather`), `yatra_router` (`/api/yatra`), `auth_router` (`/api/auth`), `itineraries_router` (`/api/itineraries`), plus root/health/privacy/chat endpoints directly in `backend/main.py`.

---

## 2. LLM Integration & Groq Orchestration (`agents/central_agent.py`, `agents/itinerary_editor.py`)

### 2.1 Provider, Models & Resilience Configuration
- **Provider & Client:** **Groq Cloud** via `langchain_groq.ChatGroq` (`groq` `0.37.1`, `langchain-groq` `1.1.3`).
- **Active Primary Model:** **`openai/gpt-oss-20b`** (`GROQ_MODEL`, `max_tokens=1024`, `request_timeout=4.0s`, `max_retries=1` in `central_agent.py`; `max_tokens=2048` strict `json_schema` mode in `itinerary_editor.py`). Note: `central_agent.py` (line 7807) automatically remaps legacy `"llama-3.3-70b-versatile"`, `"llama-3.1-8b-instant"`, or `"gpt-oss-20b"` values to `"openai/gpt-oss-20b"`.
- **Fallback Model:** **`openai/gpt-oss-120b`** (`GROQ_FALLBACK_MODEL`), invoked automatically on primary model failure.
- **Circuit Breaker & Zero-Key Behavior:** `llm_circuit_breaker` protects against cascading Groq outages. If `GROQ_API_KEY` is unset or the breaker opens, Yatra AI drops seamlessly into deterministic rule-based / curated / local-RAG orchestration with zero `500` errors. `/api/health/ready` transparently reports `"configured"` vs `"unconfigured_rule_based_fallback"`.
- **Pre-Transmission PII Redaction (`utils/masking.py`):** Before prompts reach Groq Cloud, regex scrubbers mask emails, Indian & international phone numbers, 12-digit Aadhaar-like strings, PAN cards, payment card numbers, labeled passport IDs, OTPs, Bearer/cookie tokens, Mongo URIs, and `gsk_*` keys—while preserving dates and user-readable local chat transcripts.

### 2.2 Accurate Clarification of AI Architecture (What IS vs IS NOT Used)

| AI Component / Pattern | Implemented in Yatra AI? | Exact Code Verification |
| :--- | :---: | :--- |
| **LangChain `ChatGroq` + `bind_tools` Tool Calling** | **YES** | `agents/central_agent.py` (`CENTRAL_TOOLS` with `14` `@tool` functions), `agents/availability_agent.py`, `mongodb_agent.py` |
| **Custom Python Multi-Agent Dispatch Loop** | **YES** | `agents/coordinator.py` -> `central_agent.process_conversational_turn` / `_stream` + specialist helpers (`orchestrator.py`, `knowledge_agent.py`, `budget_engine.py`, `itinerary_agent.py`, `itinerary_editor.py`, `rpa_agent.py`) |
| **Custom Local RAG (`rag/`)** | **YES (Deterministic Hashing)** | `rag/retriever.py` (`YatraKnowledgeRetriever`): `DomainRelevanceClassifier` -> `QueryTerminologyNormalizer` -> `DomainTermEmbeddingModel` (256-dim character 3/4-gram + weighted `PILGRIMAGE_VOCAB` hash vectors) -> NumPy cosine similarity (`threshold 0.25`) over `data/vector_store.json` + 6 files in `knowledge_base/*.json` |
| **LangGraph (`StateGraph`) / AutoGen** | **NO** | Zero imports or usage across repo; workflow checkpoints use custom SQLite/MongoDB state in `agents/rpa_agent.py` & `agents/session_store.py` |
| **ChromaDB / Pinecone / FAISS / Qdrant** | **NO** | Zero vector-DB SaaS dependencies; custom JSON/in-memory `rag/vector_store.py` |
| **OpenAI / HuggingFace Dense Semantic Embeddings** | **NO** | `rag/embeddings.py` explicitly notes it is deterministic feature hashing, not pretrained neural embeddings (`agent.py` retains legacy optional OpenAI fallback unused by primary coordinator) |

### 2.3 All 14 `CENTRAL_TOOLS` (`agents/central_agent.py` line 7475)
1. `search_yatra_knowledge` — Queries `YatraKnowledgeRetriever` (256-dim RAG over Shrine Board / J&K knowledge JSONs).
2. `get_tourism_knowledge` — Queries `knowledge_agent` for Katra/J&K destinations & curated photography.
3. `check_weather_guidance` — Invokes `OpenMeteoWeatherAdapter` / `weather.py` across Katra (`750m`), Ardhkuwari (`1400m`), Bhawan (`1585m`), Bhairon (`2011m`).
4. `search_transport_options` — Searches trains, buses, flights & connecting legs (`railway_schedules`, `bus_schedules`, `flight_schedules`).
5. `search_accommodation_options` — Queries verified Katra stays & Shrine Board Bhawans (`accommodation_catalog.py`).
6. `query_operational_notices` — Retrieves curfew/ropeway/weather advisories (`operational_notices.py`).
7. `lookup_verified_contacts` — Retrieves curated official Shrine Board helplines (`verified_contacts.py`).
8. `query_train_live_status` — Checks optional live railway status or curated route metadata.
9. `evaluate_yatra_plan` — Deterministic feasibility, date, budget & timing verification (`budget_engine.py`, `orchestrator.py`).
10. `modify_itinerary` — Structured partial itinerary edits (`itinerary_editor.py`, `itinerary_agent.py`).
11. `generate_itinerary_plan` — Multi-day itinerary generation with sightseeing & travel timing rules.
12. `check_slot_availability` — Checks mock Shrine slot availability (`rpa_agent` / `DEFAULT_MOCK_SLOTS`).
13. `request_booking_intent` — Enforces Human-in-the-Loop confirmation before booking simulation.
14. `execute_authorized_booking` — Runs sandboxed mock booking checkpoint workflow (`rpa_agent.py`).

### 2.4 What is AI-Generated vs Curated / Rule-Based / Live API / Simulated
- **AI-Generated (Groq):** Natural-language synthesis, multi-turn intent resolution/tool selection (`CentralAgent`), and single-day JSON-schema regeneration (`itinerary_editor._call_groq_day_regeneration`)—always subject to schema/date/factual validators.
- **Curated / Rule-Based:** Budget math (`budget_engine.py`), date checks against `orchestrator.get_india_today()`, Katra stays (`katra_accommodation_catalog.json`), verified contacts, 43 destination facts & Wikimedia photo lists, and `rag/` knowledge base chunks (`knowledge_base/*.json`).
- **Live External API:** Open-Meteo 4-elevation forecasts (`weather.py`—falls back to IMD seasonal lapse-rate climate estimates offline); optional Rail/Flight/Hotel feeds only when keys are set.
- **Simulated:** All Darshan slot availability, mock OTP/CAPTCHA booking checkpoints, and payment receipts (`rpa_agent.py`, `DEFAULT_MOCK_SLOTS`).

---

## 3. Multilingual AI (`agents/language_service.py` & `multilingual_canonicalizer.py`)
- **Supported Chat & Voice Languages:** English (`en` / `en-IN`), Hindi (`hi` / `hi-IN`, Devanagari), Urdu (`ur` / `ur-IN`, Perso-Arabic RTL), Punjabi (`pa` / `pa-IN`, Gurmukhi).
- **Language Independence Invariant:** `uiLanguage` never overrides `conversation_language` or TTS language. `language_service.py` resolves turn language from: (1) explicit switch commands (`"Hindi mein"`, `"reply in Urdu"`, etc.), (2) Unicode script detection (`_DEVANAGARI_RE`, `_GURMUKHI_RE`, `_ARABIC_URDU_RE`), avoiding false triggers on short Romanized English words, and (3) explicit `conversation_language` preference (`auto|en|hi|ur|pa`).
- **Unsupported Languages (`UNSUPPORTED_LANGUAGE_ALIASES`):** Requests in Tamil, Marathi, French, Spanish, Arabic, Kashmiri, Dogri, etc., are detected cleanly and answered with a polite notice listing the 4 supported languages instead of hallucinating broken translations.
- **Multilingual Concept Canonicalization:** `agents/multilingual_canonicalizer.py` maps Hindi/Urdu/Punjabi terms (e.g., Bhawan, Ardhkuwari, Darshan, Katra, Parchi, Weather) deterministically back to canonical routing concepts while keeping official shrine codes, numbers, and amounts (`₹`) intact.

---

## 4. Voice Recognition & RPA Booking Details

### 4.1 Voice Pipeline (STT & TTS Privacy Design)
- **Speech-to-Text:**
  - **Android Native:** `expo-speech-recognition@58.2.0` binds OS `SpeechRecognizer` directly inside `MessageComposer.jsx` without opening the soft keyboard, requests runtime `RECORD_AUDIO` consent, sets **`recordingOptions: { persist: false }`** (zero local raw WAV storage), and places partial/final transcripts into the editable box for user Stop/Cancel/Edit before manual submission.
  - **Web Browser:** Web Speech API (`SpeechRecognition`) with `interimResults = true`.
- **Text-to-Speech:** Web Speech Synthesis & Android `expo-speech` use the response's `tts_locale` (`en-IN`/`hi-IN`/`ur-IN`/`pa-IN`), support `0.75x`–`1.25x` speed control, and never fall back silently to English if an Indic/Urdu voice pack is missing.

### 4.2 RPA & Booking Workflow (`agents/rpa_agent.py`, `backend/routes/yatra.py`)
- Launches headless Chromium (`playwright.sync_api`) pointing strictly at a **local ephemeral HTML page** (`generate_mock_portal_html()`), titled *"Shri Mata Vaishno Devi Shrine Board — Mock Yatra Booking Portal"*.
- Supports **User-Controlled Checkpoints** (`/api/yatra/rpa/workflow/start` -> pauses at `OTP` or `CAPTCHA` or confirmation gate -> user reviews & confirms via `/api/yatra/rpa/workflow/resume` or aborts via `/cancel`).
- Never bypasses real CAPTCHAs/OTPs, never hits real SMVDSB/IRCTC/payment URLs, persists mock receipts strictly with `payment_status = "COMPLETED_SANDBOX"` and `status = "SIMULATED_ISSUED"`, and stamps `DEMO — LOCAL MOCK PORTAL — NOT AN OFFICIAL SHRINE BOARD BOOKING` across responses and PDFs (`utils/pdf_generator.py`).

---

## 5. Complete Verified Backend API Reference

### Group A: System, Privacy & Chat (`backend/main.py`)
| Method | Endpoint | Purpose | Auth | Request / Response Summary | Frontend Consumer |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `GET` | `/` | Service banner | None | `{"message":"Yatra Booking Agent API is running","status":"success"}` | Health probe |
| `GET` | `/api/health` | Liveness check | None | `{"status":"healthy","service":"Yatra Booking Agent"}` | `checkHealth` |
| `GET` | `/api/health/ready` | Readiness check | None | HTTP `200`/`503` `{status, dependencies: {database, mongodb, auth_config, email_provider, llm_provider}}` | `checkReadiness` |
| `GET` | `/api/privacy/policy` | Policy/Terms/AI disclosure alias | Optional Cookie/Bearer | `{status, privacy: {policy_version, grievance_contact, retention, ai_disclosure, ...}}` | `PrivacyPolicyView` |
| `POST` | `/api/chat` | Single-turn conversational agent | Auth or `X-Guest-Session-Token` + AI consent + CSRF | Body: `ChatRequest {message, session_id, current_request, current_itinerary, conversation_language}` -> `{reply, intent, plan, itinerary, weather, destination_images, tts_locale, guest_session_token}` | `sendChat` |
| `POST` | `/api/chat/stream` | Streaming SSE chat turn | Auth or Guest Token + AI consent + CSRF | Same body -> `text/event-stream` emitting `start`/`token`/`done`/`error` JSON events | `streamChat` (Web) |
| `GET` | `/api/chat/history/{session_id}` | Session message history | Auth owner or Guest Token | Returns `{session_id, messages}` normalized with `detected_language`/`tts_locale` | `getChatHistory` |

### Group B: Authentication, Profile, Saved Records & Privacy (`backend/routes/auth.py` prefix `/api/auth`)
| Method | Endpoint | Purpose | Auth | Key Request / Response Fields |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/auth/guest-session` | Mint guest session token | None | Optional `{session_id}` -> `{session_id, guest_session_token}` |
| `POST` | `/api/auth/request-otp` | Send 6-digit login OTP | None (rate-limited `8/min`) | `{email}` -> `{status, message}` (`503` if email unconfigured) |
| `POST` | `/api/auth/verify-otp` | Verify OTP & create session | None (rate-limited `10/min`) | `{email, otp_code, is_adult_confirmed, accept_policy, accept_ai_disclosure}` -> sets HttpOnly cookie + returns `{token, user}` |
| `GET` | `/api/auth/me` | Current user / guest check | Optional Session | `{authenticated, status: "authenticated"\|"guest", user}` |
| `POST` | `/api/auth/logout` | Revoke session & clear cookie | Session + CSRF | `{status:"success"}` |
| `GET` | `/api/auth/smtp-status`, `/email-status` | Safe provider diagnostics | None | `{configured, provider}` (zero secrets exposed) |
| `GET` | `/api/auth/privacy-policy` | Full Privacy, Terms, Consent status | Optional Session | `{privacy, latest_consent}` |
| `POST` | `/api/auth/consent` | Record Policy/Terms/AI acceptance | Auth or Guest + CSRF | `{policy_version, ai_disclosure_accepted, is_adult_confirmed, guest_token}` |
| `GET` | `/api/auth/profile` | User profile & counts summary | Required Auth | `{user_id, email, preferences, stats}` |
| `DELETE` | `/api/auth/account` | Permanent cascading account deletion | Required Auth + CSRF | `{confirm_phrase:"DELETE MY ACCOUNT", confirmation_email}` -> `{deleted, counts, retry_token}` |
| `POST/GET/DELETE` | `/api/auth/save-itinerary`, `/saved-itineraries`, `/saved-itinerary/{id}` | Legacy itinerary CRUD | Required Auth + CSRF | Owner-isolated saved itineraries |
| `POST/GET/DELETE` | `/api/auth/save-conversation`, `/conversations`, `/conversations/{id}` | Saved chat CRUD | Required Auth + CSRF | Syncs `messages`, `trip_request`, `itinerary` |
| `GET/POST` | `/api/auth/saved-bookings`, `/saved-bookings/{id}`, `/save-booking` | My Bookings receipts | Required Auth + CSRF | Account-isolated simulated receipts (`booking_id`) |
| `POST` | `/api/auth/transfer-conversation`, `/transfer-trip`, `/transfer-booking` | Adopt guest draft after login | Required Auth + Guest Proof + CSRF | Requires valid `guest_token` or `source_session_id` proof |
| `GET` | `/api/auth/test/latest-otp` | Dev-only mock OTP helper | Dev/Mock ONLY | Strictly `404` in staging & production |

### Group C: Itineraries, Public Sharing & Collaboration (`backend/routes/itineraries.py` prefix `/api/itineraries`)
| Method | Endpoint | Purpose | Auth | Key Request / Response Fields |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/itineraries/guest/generate` | Stateless guest itinerary generation | AI Consent | `GuestItineraryGenerateRequest` -> ephemeral itinerary JSON |
| `POST` | `/api/itineraries/generate` | Auth itinerary generation | Required Auth + AI Consent + CSRF | Same -> generated itinerary |
| `POST` | `/api/itineraries/guest/edit/preview` | Preview edit on guest draft | Conditional AI Consent | `ItineraryEditRequest` -> `{updated_itinerary, diff_summary}` |
| `GET` / `POST` | `/api/itineraries` | List / upsert collaborative itinerary | Required Auth + CSRF | `UpsertItineraryPayload {title, itinerary, expected_revision}` |
| `GET` / `DELETE` | `/api/itineraries/{id}` | Detail / delete itinerary | Required Member (`OWNER` delete) | Role checked (`OWNER`, `EDITOR`, `VIEWER`) |
| `GET` | `/api/itineraries/shared/{token}` | **Public read-only browser share** | **None (Anonymous)** | Rejects `COLLAB_INVITE` (`403`), revoked/expired (`410`); returns sanitized itinerary only |
| `POST` | `/api/itineraries/{id}/edit/preview`, `/edit/apply`, `/edit/undo` | Multi-step edit + optimistic concurrency | `OWNER` or `EDITOR` + CSRF | Enforces `expected_revision` (`409` on conflict); pushes undo history |
| `POST` / `GET` | `/api/itineraries/{id}/shares` | Create / list share links | `OWNER` (create/list) + CSRF | `CreateInviteRequest {role: "VIEWER"\|"EDITOR", access_mode: "PUBLIC_READ"\|"COLLAB_INVITE", expires_in_hours}` |
| `PATCH` / `DELETE` | `/api/itineraries/{id}/shares/members/{uid}`, `/invites/{inv_id}` | Update role or revoke member/invite | `OWNER` + CSRF | Immediately invalidates tokens & member access |
| `POST` | `/api/itineraries/invites/{token}/accept`, `/invites/accept` | Join shared itinerary as collaborator | Required Auth + CSRF | Rejects `PUBLIC_READ` tokens (`403`); grants `VIEWER` or `EDITOR` |

### Group D: Tourism, Weather, Travel & Mock Booking (`tourism.py`, `weather.py`, `yatra.py`)
| Method | Endpoint | Purpose | Auth | Summary |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/tourism/` | Tourism place search & enriched galleries | None | Body `{"query":"...", "last_place":...}` -> `{reply, matched_destination, destination_images}` |
| `POST` | `/api/weather/` | 4-elevation Yatra weather forecast | None | Body `{"location":"Katra"}` -> live Open-Meteo or climate fallback metrics |
| `POST` | `/api/yatra/` | Direct query / multimodal transport / AI turn | AI Consent + CSRF | `YatraRequest` -> plan / options / reply |
| `POST` | `/api/yatra/accommodation` | Katra hotels & Bhawans search | None | `HotelRequest {check_in_date, category, min_rooms}` |
| `POST` | `/api/yatra/sightseeing` | 43 curated places + photo galleries | None | `SightseeingRequest {category}` |
| `POST` | `/api/yatra/itinerary` | Build itinerary from selected option/stays | None | `ItineraryRequest` -> assembled multi-day plan |
| `POST` | `/api/yatra/authorize` | Human authorization gate check | Auth or Guest | Verifies option/pax alignment prior to confirmation |
| `POST` | `/api/yatra/confirm` | Confirm simulated reservation receipt | Required Auth + CSRF | Persists `VD-DEMO-...` simulated receipt + PDF availability |
| `POST` | `/api/yatra/rpa`, `/rpa/availability` | Direct Playwright mock booking / slot table | Auth (`/rpa`) or None (`/availability`) | Runs headless mock HTML portal interaction |
| `POST` / `GET` | `/api/yatra/rpa/workflow/start`, `/{id}`, `/resume`, `/cancel` | Checkpoint RPA workflow (OTP/CAPTCHA) | Auth + Ownership + CSRF | Pauses workflow in `user_workflows`, resumes cleanly only with user clearance |
| `GET` | `/api/yatra/booking/{booking_id}/pdf` | Download simulated PDF pass | Required Auth Owner | Streams `application/pdf` generated by `utils/pdf_generator.py` |


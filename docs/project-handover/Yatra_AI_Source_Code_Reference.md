# Yatra AI — Complete Source Code Reference Index

> **Scope:** Exhaustive file-by-file technical reference across `C:\Users\praga\OneDrive\Documents\Minor Project\yatra-ai` (`branch: main`, baseline commit `f3d66bf867ea3a378cbac9dee1b58f64a7051f59`). Excludes compiled caches (`__pycache__/`, `node_modules/`, `.wrangler/`, `dist/`).

---

## 1. Repository Root Modules & Configuration

| File | Bytes / Role | Verified Technical Purpose & Key Symbols |
|---|---|---|
| `agent.py` | `35,011 B` — Legacy Core Helper | Early yatra data & legacy helper functions referenced by `orchestrator.py` and `itinerary_agent.py`. |
| `airtable_store.py` | `3,136 B` — Legacy Connector | Optional historical Airtable helper retained for backward script compatibility. |
| `build_dataset.py` | `11,987 B` — Dataset Builder | Generates / refreshes structured prototype CSV/JSON schedule & slot tables. |
| `config.py` | `1,768 B` — Root Config | Shared configuration helpers & environment defaults. |
| `data_gen.py` | `1,091 B` — Synthetic Data Helper | Lightweight dataset seed helper. |
| `db.py` | `22,336 B` — CSV/Local Data Layer | Reads/manages structured hotel, transport, and yatra slot tables cleanly. |
| `Dockerfile` | `1,461 B` — Container Spec | Python 3.12 runtime + Playwright Chromium deps serving `backend.main:app` on Render. |
| `explore_data.py` | `60,447 B` — Destination Catalog | Master curated dataset (`PLACES` — 43 Jammu & Kashmir destinations, highlights, coordinates, categories). |
| `langchain_tools.py` | `3,368 B` — Legacy Tool Wrappers | Earlier LangChain tool adapters maintained alongside `agents/tools.py` and `agents/central_agent.py`. |
| `mongodb_agent.py` / `mongodb_tools.py` | `8.5 KB` / `22.2 KB` | MongoDB query tools and legacy agent bindings. |
| `mongo_db.py` | `7,976 B` — Atlas Catalog Connector | Manages `tourist_attractions` and `yatra_information` collections in MongoDB Atlas. |
| `payment.py` | `3,546 B` — Mock Payment Simulator | Simulated payment gateway helper with zero real payment gateway credentials. |
| `weather.py` | `43,115 B` — 4-Altitude Weather Engine | `PILGRIMAGE_LOCATIONS` (`Katra 750m`, `Ardhkuwari 1400m`, `Bhawan 1585m`, `Bhairon 2011m`); Open-Meteo queries + seasonal lapse-rate offline fallback. |
| `yatra_info.py` | `5,810 B` — Pilgrimage Knowledge Helpers | Structured Shrine rules, trekking guidance, and reference data consumed by `recommendation_agent.py` and `itinerary_agent.py`. |
| `requirements.txt` | `767 B` — Python Dependencies | Pinned FastAPI, Pydantic, PyMongo, Groq, LangChain, Pandas, Requests, BeautifulSoup4 specs. |
| `README.md` | `21,201 B` — Root Project Intro | Modernized repository overview covering features, dual-mode sharing, architecture, and setup. |
| `.env.example`, `.env.staging.example`, `.env.production.example` | Templates (`2.8–5.5 KB`) | Documented environment variable blueprints containing safe placeholders only. |
| `.gitignore`, `.dockerignore` | Ignore Rules | Prevents `.env`, `.env.production`, `.db`, `node_modules/`, and build outputs from VCS/Docker images. |

---

## 2. Backend HTTP Layer (`backend/`)

| File | Verified Lines | Key Responsibilities & Routes / Symbols |
|---|---|---|
| `backend/main.py` | `724` | FastAPI initialization, `validate_production_startup_config()`, `lifespan()` (`ensure_indexes()`, retention scheduler), ASGI security middlewares (`RateLimitMiddleware`, `RequestBodySizeMiddleware`, CORS, correlation IDs), `/`, `/api/health`, `/api/health/ready`, `/api/privacy/policy`, `/api/chat`, `/api/chat/stream`, `/api/chat/history/{session_id}`. |
| `backend/routes/auth.py` | `1,086` | Router `/api/auth`: `is_dev_test_mode_enabled()`, `verify_csrf_protection()`, `extract_session_token()`, OTP endpoints (`/request-otp`, `/verify-otp`, `/email-status`), session (`/me`, `/logout`), saved data CRUD, `/transfer-*`, `/guest-session`, `/consent`, `/privacy-policy`, cascade `/account` deletion, dev-only `/test/latest-otp`. |
| `backend/routes/itineraries.py` | `629` | Router `/api/itineraries`: guest `/guest/generate` & `/guest/edit/preview`, authenticated CRUD, `/edit/preview`, `/edit/apply`, `/edit/undo`, `/shares` creation/listing, member role updates (`PATCH/DELETE .../members/{id}`), invite revocation, unauthenticated `GET /shared/{token}`, authenticated `POST /invites/{token}/accept`. |
| `backend/routes/yatra.py` | `1,269` | Router `/api/yatra`: `_is_test_harness_bypass_allowed()`, `/accommodation`, `/sightseeing`, `/itinerary`, `/authorize`, `/confirm`, Playwright `/rpa`, `/rpa/availability`, `/rpa/workflow/{start,resume,cancel,{id}}`, `/booking/{booking_id}/pdf`. |
| `backend/routes/tourism.py` | `20` | Router `/api/tourism`: structured destination discovery endpoint. |
| `backend/routes/weather.py` | `18` | Router `/api/weather`: 4-altitude pilgrimage weather API endpoint. |

---

## 3. Multi-Agent, Persistence & Business Logic (`agents/`)

| File | Verified Lines | Key Responsibilities & Symbols |
|---|---|---|
| `agents/coordinator.py` | `923` | Top-level chat turn dispatcher (`route_message`), weather/tourism shortcuts, and `central_agent.process_conversational_turn()` delegation. |
| `agents/central_agent.py` | `3,499` | Groq `ChatGroq` (`openai/gpt-oss-20b` + `openai/gpt-oss-120b` fallback, `timeout=4.0`, `max_retries=1`), `llm_circuit_breaker`, and **14 structured `CENTRAL_TOOLS`**. |
| `agents/orchestrator.py` | `5,189` | Multi-turn slot accumulation (`extract_budget_preference`, pax/dates), missing-field clarification, replanning, and booking/workflow handoff. |
| `agents/budget_engine.py` | `518` | `_to_decimal()` fixed-point `Decimal` (`ROUND_HALF_UP`) evaluation, `calculate_rooms_required()`, date/inventory validation, confirmed vs estimated vs `EXCLUDED_EXPENSES`. |
| `agents/itinerary_agent.py` | `1,671` | Day-by-day generation grounded in `CANONICAL_PLACES` & `explore_data.PLACES`, duration sync, natural-language day edit parser (`MOVE`, `ADD`, `REMOVE`, `REPLACE`, `REST`). |
| `agents/itinerary_editor.py` | `1,293` | `ItineraryEditValidationError`, partial diff previews (`preview_itinerary_edit`), `PRIVATE_FIELD_KEYS`, `sanitize_itinerary_data_for_public()`, `sanitize_itinerary_data_for_member()`. |
| `agents/itinerary_collab_service.py` | `1,200` | Dual-store RBAC (`VALID_MEMBER_ROLES = {"OWNER", "EDITOR", "VIEWER"}`), optimistic concurrency (`ItineraryConflictError`), `MAX_EDIT_HISTORY = 25` undo stack, `VALID_SHARE_MODES = {"COLLAB_INVITE", "PUBLIC_READ"}`. |
| `agents/rpa_agent.py` | `2,135` | Local temporary HTML mock portal (`generate_mock_portal_html()`, `DEFAULT_MOCK_SLOTS`) automated safely with `playwright.sync_api`. |
| `agents/auth_service.py` | `3,329` | Passwordless OTP generation/verification, `MockEmailProvider` / Brevo / SMTP provider selection (`get_email_provider`), HMAC session issuing, dual-store CRUD & transfer operations. |
| `agents/mongo_store.py` | `1,573` | Manages all **13 operational MongoDB collections** + `ensure_indexes()` (unique + TTL auto-purge indexes). |
| `agents/session_store.py` | `1,440` | Thread-safe SQLite dev/test persistence (`sessions`, `messages`, `user_workflows` inside `data/sessions.db`). |
| `agents/privacy_service.py` | `553` | Versioned policy/terms/AI disclosure (`2026-12-05-v1`), `MINIMUM_ACCOUNT_AGE = 18`, `ACCOUNT_DELETION_CONFIRM_PHRASE = "DELETE MY ACCOUNT"`, `get_retention_policy_config()`, `RetentionCleanupScheduler`. |
| `agents/language_service.py` | `1,060` | `SUPPORTED_LANGS = ("en", "hi", "ur", "pa")`, `TTS_LOCALE_BY_LANG`, `_DEVANAGARI_RE` / `_GURMUKHI_RE` / `_ARABIC_URDU_RE`, `UNSUPPORTED_LANGUAGE_ALIASES`. |
| `agents/multilingual_canonicalizer.py` | `439` | Romanized Hindi/Urdu/Punjabi & domain synonym canonicalization into normalized search intents. |
| `agents/knowledge_agent.py` | `411` | Interfaces conversational Q&A with `rag/` retriever and curated pilgrimage guidance. |
| `agents/availability_agent.py` | `357` | Checks date validity, room capacity, and curated/mock slot availability checks. |
| `agents/recommendation_agent.py` | `192` | `extract_preferences()` (group type, pacing, focus, budget tier) generating explainable destination/trek advice. |
| `agents/conversation_agent.py` & `conversation_state.py` | `1,181` / `1,162` | Conversation memory helpers, preference persistence, and context formatting. |
| `agents/content_agent.py` & `agents/tools.py` | `41` / `310` | Content formatting and shared agent tool helpers. |

---

## 4. Retrieval-Augmented Generation (`rag/`)

| File | Verified Lines | Verified Role |
|---|---|---|
| `rag/retriever.py` | `350` | `YatraKnowledgeRetriever`: 4-stage pipeline (`Classifier` -> `Normalizer` -> `Embedding` -> `VectorStore` cosine >= `0.25`). |
| `rag/classifier.py` | `338` | `DomainRelevanceClassifier`: separates `IN_DOMAIN`, `OUT_OF_DOMAIN`, and `AMBIGUOUS` pilgrimage queries. |
| `rag/normalizer.py` | `168` | `QueryTerminologyNormalizer`: harmonizes SMVD & J&K pilgrimage synonyms/abbreviations. |
| `rag/embeddings.py` | `193` | `DomainTermEmbeddingModel`: deterministic **256-dim signed feature hashing** (unigrams + char 3/4-grams + `PILGRIMAGE_VOCAB`). |
| `rag/vector_store.py` | `223` | `VectorStore`: loads `data/vector_store.json` and runs L2 cosine similarity ranking + metadata filters. |
| `rag/chunker.py` & `rag/ingestion.py` | `126` / `129` | Splits `knowledge_base/*.json` files into semantic chunks and generates `vector_store.json`. |
| `rag/schema.py` & `rag/evaluation.py` | `116` / `749` | Typed chunk records (`ChunkRecord`) and offline RAG precision/recall evaluation harness. |

---

## 5. Domain Data Services, Live Adapters & Security Utilities (`services/`, `utils/`)

| File | Verified Lines | Verified Role |
|---|---|---|
| `services/live_data/base.py`, `contracts.py`, `exceptions.py` | `350`, `892`, `35` | Strict adapter contracts, exceptions, and freshness/provenance schemas. |
| `services/live_data/registry.py` & `manager.py` | `80`, `851` | Thread-safe `ProviderRegistry` and `LiveDataManager` fallback orchestration (`live` -> `curated`). |
| `services/live_data/adapters/*.py` (12 adapters) | `111–416` | `weather_adapter.py` (`OpenMeteoWeatherAdapter`), `live_flight/railway/accommodation_adapter.py`, `curated_flight/railway/bus/accommodation/contact/operational_notices_adapter.py`, `bus_data_adapter.py`, `mock_provider.py`. |
| `services/connecting_journey_engine.py` | `1,169` | Multi-leg transit composition when direct origin -> Katra connections do not exist. |
| `services/geo_resolver.py` | `1,362` | District, station (`SVDK`, `JAT`), airport (`IXJ`, `SXR`), and landmark resolution. |
| `services/flight_schedules.py`, `railway_schedules.py`, `bus_schedules.py` | `264`, `330`, `422` | Curated schedule loaders paired with `transport_schema.py` (`265`) and `transport_ingestion.py` (`350`). |
| `services/accommodation_catalog.py`, `verified_contacts.py`, `operational_notices.py` | `327`, `130`, `279` | Curated Katra stays, verified helplines, and Shrine operational notices. |
| `services/destination_ingestion/*.py` (6 modules) | `24–369` | Ingestion manager, scraper, deduplicator, storage, and MongoDB migration helpers for destination catalog. |
| `utils/rate_limiter.py` | `684` | Sliding-window ASGI rate limiter (`TRUSTED_PROXY_HOPS` right-boundary IP parsing, composite OTP limits, body byte limits). |
| `utils/masking.py` & `utils/logger.py` | `283`, `173` | PII/secret regex scrubbers (`GROQ_API_KEY`, `MONGO_URI`, Aadhaar, PAN, cards, OTP, email) + `X-Correlation-ID` structured logging. |
| `utils/http_security.py` | `128` | Security response headers & `Cache-Control: no-store` enforcement on sensitive endpoints. |
| `utils/provenance.py` | `593` | Tags responses as live API vs curated fallback vs simulated mock demo with timestamps. |
| `utils/pdf_generator.py` | `147` | Zero-dependency pure-Python `%PDF-1.4` demo booking pass generator (`generate_pdf_pass_bytes()`). |
| `utils/cache_manager.py` | `393` | In-memory TTL caching helper for expensive read lookups. |

---

## 6. Knowledge Base & Data Assets (`knowledge_base/`, `data/`)

| Location | Assets & Scale | Purpose |
|---|---|---|
| `knowledge_base/*.json` (6 files) | `vaishno_devi_pilgrimage.json`, `yatra_registration_guidance.json`, `routes_and_trekking.json`, `cultural_and_historical.json`, `jk_regional_tourism.json`, `yatra_faqs.json` | Human-editable canonical Vaishno Devi & J&K text corpus fed into RAG. |
| `data/vector_store.json` | `13,484` lines | Precomputed 256-dim JSON vector index for offline/zero-RAM-bloat RAG. |
| `data/curated_*_schedules.json` & catalog JSONs | Rail `3,059`, Bus `2,866`, Flight `2,097`, Hotels `716`, Contacts `146`, Notices `54` lines | Verified deterministic fallback travel & accommodation datasets. |
| `data/verified_destination_images.json` & `ingested_destinations.json` | `2,203` & `1,415` lines | Curated 43-destination catalog with validated Wikimedia photography metadata. |

---

## 7. Web Frontend Architecture (`frontend/src/`)

| Area | Key Files & Line Counts | Verified Capabilities |
|---|---|---|
| **Core Shell & Styles** | `main.jsx` (`12`), `App.jsx` (`859`), `Home.jsx` (`476`), `App.css` (`372`), `index.css` (`451`) | Root router, sidebar shell, auth state orchestration, responsive layout. |
| **AI Chat & Cards** | `AIChat.jsx` (`1011`), `chat/ChatHeader.jsx` (`482`), `HistoryDrawer.jsx` (`614`), `MessageComposer.jsx` (`506`), `MessageItem.jsx` (`574`), `MarkdownContent.jsx` (`209`), **12 card components** (`BookingHandoffCard`, `BudgetCard`, `DestinationGalleryCard`, `HotelMiniCard`, `InlineDatePickerCard`, `ItineraryCard`, `OperationalNoticeCard`, `PersonalizedPlanCard`, `SightseeingAdvisoryCard`, `TransportMiniCard`, `VerifiedContactCard`, `WeatherCard`), **5 provenance components** | Streaming & REST chat UI, safe non-HTML Markdown rendering, interactive destination photo lightbox, source provenance popovers. |
| **Itineraries & Sharing** | `ItinerariesView.jsx` (`2154`), `ItineraryTimeline.jsx` (`687`), `SharedItineraryView.jsx` (`743`), `SavedTripsModal.jsx` (`997`), `RecommendedYatra.jsx` (`834`), `shareLink.js` (`38`) | Multi-day builder, sightseeing editor, preview/apply/undo UI, `COLLAB_INVITE` management, zero-login `/shared/:token` web viewer. |
| **Booking, Travel & Auth** | `YatraBooking.jsx` (`1867`), `BookingConfirmation.jsx` (`450`), `Authorization.jsx` (`980`), `UserInterventionModal.jsx` (`615`), `TravelSearch.jsx` (`1045`), `TransportView.jsx` (`444`), `AccommodationView.jsx` (`370`), `SightseeingBrowser.jsx` (`693`), `WeatherView.jsx` (`233`), `AuthModal.jsx` (`489`), `SettingsView.jsx` (`953`), `ApplicationSettingsView.jsx` (`468`), `PrivacyPolicyView.jsx` (`224`) | Multi-step booking handoff, human RPA approval modal, My Bookings, OTP login + 18+ consent, independent settings views. |
| **Services, i18n & Utils** | `services/api.js` (`1262`), `i18n/LanguageContext.jsx` (`209`), `i18n/translations.js` (`1121`), `utils/{bookingDraftStorage,destinationGallery,markdownParser,pdfGenerator,privacyConfig,tts}.js` | Cookie+CSRF Axios client, 4-language UI dictionary, client PDF pass export, script-aware Web Speech TTS. |
| **Static Security Headers** | `frontend/public/_headers`, `frontend/public/_headers.staging.example`, `scripts/deploy_frontend_cloudflare.ps1` | Production/staging isolated Cloudflare CSP headers and guarded build script. |

---

## 8. Android Expo SDK 58 Architecture (`android/`)

| Area | Key Files | Verified Capabilities |
|---|---|---|
| **App Config & Build** | `app.config.js`, `app.json`, `eas.json`, `package.json` | Expo `~58.1.1`, RN `0.88.1`, `com.yatra.ai`, dynamic staging manifest sanitization, EAS `preview` APK profile (`cef3519e`), `expo-speech-recognition` plugin (`RECORD_AUDIO`). |
| **Navigation & Theme** | `AppNavigator.jsx` (`210`), `AuthContext.jsx` (`204`), `SidebarDrawer.jsx` (`1047`), `theme/colors.js` (`79`), `spacing.js` (`50`) | Chat-first navigation stack, slide-out drawer, protected auth state context. |
| **Screens (`14`)** | `SplashScreen`, `ChatScreen` (`674`), `AuthScreen` (`725`), `ItineraryScreen` (`2203`), `ItinerariesScreen` (`919`), `BookingScreen` (`3881`), `TourismScreen` (`296`), `TransportScreen` (`605`), `AccommodationScreen` (`231`), `WeatherScreen` (`199`), `HistoryScreen` (`306`), `SettingsScreen` (`1008`), `ApplicationSettingsScreen` (`335`), `PrivacyPolicyScreen` (`239`) | Full parity screens matching all web flows including pilgrim booking forms, sightseeing customization, collaboration invites, and OTP/account controls. |
| **Chat & Card Widgets** | `MessageComposer.jsx` (`843`), `ChatBubble.jsx` (`536`), `MarkdownView.jsx` (`597`), `ConnectionModal.jsx` (`505`), `StatusBanner.jsx` (`124`), `BookingDatePicker.jsx` (`484`), `HotelCard`, `TransportCard`, `TourismCard`, `WeatherCard`, `ItineraryPreviewCard`, `Icons` | Native direct mic modal/composer, offline status banners, tappable structured travel cards & image lightboxes. |
| **Services & Native Utils** | `services/api.js` (`1250`), `chatManager.js` (`377`), `utils/voiceInput.js` (`407`), `tts.js` (`557`), `storage.js` (`606`), `urlValidator.js` (`233`), `flightCatalog.js` (`795`), `destinationImages.js` (`1478`), `sightseeingEditor.js` (`459`), `pdfPass.js` (`89`), `externalLinks.js` (`88`), `privacyConfig.js` (`236`) | Native `expo-speech-recognition` (`en-IN`/`hi-IN`/`ur-IN`/`pa-IN`, `persist: false`), `SecureStore` + `AsyncStorage` isolation, staging API validation, bundled destination media, localized TTS. |

---

## 9. Automated Verification Suites & Operations Scripts

- **`tests/` (`134` `test_*.py` modules):** Comprehensive unit, integration, contract, security, RAG evaluation, date extraction, collaboration, public sharing, PDF, weather, and staging safety suites.
- **`frontend/src/__tests__/` (`20` `.test.mjs` suites):** Automated contract, security hardening, CSRF/guest chat, consent isolation, TTS quality, multilingual parity, and public sharing checks.
- **`android/src/__tests__/` (`42` `.test.mjs` suites):** Automated state, storage, UI contract, staging isolation, TTS, sightseeing, and direct voice recognition (`phase8_8_121_direct_voice_input.test.mjs`) checks.
- **`scripts/` (`49` helper & Playwright E2E scripts):** Image Commons verification, transport ingestion, Cloudflare/Render/Docker helpers, and Playwright headless screenshot acceptance verifiers generating `docs/screenshots/`.


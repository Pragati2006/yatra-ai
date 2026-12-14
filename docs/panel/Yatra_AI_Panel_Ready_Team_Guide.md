# Yatra AI — Panel-Ready Team Knowledge Guide

> **Why this guide exists:** This is our team's shared preparation manual for the university evaluation panel—covering project presentation, live demonstration, technical viva, cross-questioning, and final evaluation. It avoids obscure internal code trivia and focuses on **what we built, why we built it, how components interact, how AI and RAG actually work, what data is stored, what we verified, and what remains simulated or pending**.

---

## Yatra AI — Live Project & Android Application

Keep these verified links handy for live demonstrations, faculty inspection, and slide decks.

| Resource | Exact Verified URL & Metadata | Purpose & Important Notes |
|---|---|---|
| **Yatra AI — Live Web Application** | https://yatra-ai.pages.dev | Deployed React web version hosted on Cloudflare Pages. Works on desktop and mobile browsers without installing an app. |
| **Yatra AI — Backend API** | https://yatra-ai-smap.onrender.com | Deployed FastAPI backend on Render serving both the Web app and the Android app. *(Note: Render's free tier sleeps after inactivity, so the first request after idle may take ~30–50 seconds to wake up.)* |
| **Yatra AI — Latest Android APK (College Demo)** | https://expo.dev/artifacts/eas/aSFbAAOQ4Qq8WxOPhlan5hJdLfMGvQA0X1tH4ZSVDog.apk | Installable Android `.apk` (**College Demo build, NOT a Google Play Store release**).<br>**Package:** `com.yatra.ai` \| **Version:** `1.0.0` \| **Build ID:** `cef3519e-5359-443c-82dc-f1dd10c8df34` |
| **EAS Build Details Page** | https://expo.dev/accounts/pragatii_07/projects/yatra-ai/builds/cef3519e-5359-443c-82dc-f1dd10c8df34 | Official Expo Application Services (EAS) build details and download page for the demo APK above. |

### Quick Access & Android Installation Notes
- **Installing the Android APK:** Open the APK link in an Android phone browser, download the `.apk` file, and allow "Install unknown apps" from your browser or file manager if Android asks permission.
- **Connectivity Requirement:** The Android app requires an active internet connection to communicate with the deployed Render backend (`https://yatra-ai-smap.onrender.com`).
- **Pre-Demo Warm-Up Tip:** Always visit `https://yatra-ai-smap.onrender.com/api/health/ready` in a browser tab 1–2 minutes before your evaluation starts so Render is already awake.
- **Physical Testing Honesty:** Automated Android logic tests passed prior to compilation and the EAS build succeeded cleanly, but full physical-device hardware QA (including live mic testing on this APK) has **not** yet been formally signed off and should be presented honestly as an install-ready college demo build.

### QR-Code-Ready Quick Links (For Slides / Handout Sheet)
*If your team generates QR codes using a slide/QR tool before presentation, paste these exact plain URLs (never shorten or replace them):*
- Web App QR Target: `https://yatra-ai.pages.dev`
- College Demo APK QR Target: `https://expo.dev/artifacts/eas/aSFbAAOQ4Qq8WxOPhlan5hJdLfMGvQA0X1tH4ZSVDog.apk`

---

## 1. Project Introduction

### 1.1 Spoken Introductions (Memorize One & Adapt Naturally)

- **30-Second Introduction:**
  > "Good morning/afternoon, respected panel. Our project is **Yatra AI**, a unified multilingual pilgrimage and tourism assistant built specifically for **Shri Mata Vaishno Devi (Katra)** and **Jammu & Kashmir** tourism. Available on both **Web** and a native **Android application**, it solves the problem of scattered travel websites and ungrounded AI chatbots by combining conversational planning in **English, Hindi, Urdu, and Punjabi** with deterministic budget calculation, four-altitude mountain weather, curated transport and hotel discovery, read-only browser itinerary sharing, and an academic mock booking workflow."

- **1-Minute Introduction:**
  > "Pilgrims planning a Vaishno Devi yatra or Jammu & Kashmir trip normally juggle disconnected train websites, airline lists, mountain weather apps, blog posts about trek rules, and chat groups—while facing language barriers and generic chatbots that hallucinate ticket prices. **Yatra AI** unifies this journey into one cross-platform system built with a **React 19 Web frontend**, an **Expo React Native Android app**, a **Python FastAPI backend**, **MongoDB Atlas**, and **Groq LLM** inference. Instead of letting the AI guess prices or weather from memory, our backend binds structured lookup tools, a lightweight local **RAG (Retrieval-Augmented Generation)** knowledge base, and exact `Decimal` budget math. Users can try everything immediately in **Guest Mode**, switch UI, AI, and voice languages independently, collaborate on saved itineraries or share read-only browser links that require no login or app installation, and test a clearly disclosed mock booking and PDF pass flow."

- **2-Minute Introduction:**
  > *(Combine the 1-minute introduction with how we ensure honesty and safety:)* "Three design choices make Yatra AI technically distinct. First, **grounded AI rather than free-form guessing**: our FastAPI backend routes requests through a custom coordinator and a Groq tool-calling agent (`openai/gpt-oss-20b`) connected to 14 domain tools, a 256-dimensional feature-hashing RAG retriever over curated shrine guides, and four-altitude Open-Meteo weather forecasts (`750 m` Katra up to `2011 m` Bhairon Temple). If Groq is unavailable or times out, deterministic Python fallbacks keep core features working. Second, **accessibility and seamless continuity**: guests can plan trips without forced registration, transfer their drafts into a passwordless **Email OTP (One-Time Password)** account later, speak directly into the Android composer using native `expo-speech-recognition` (with zero raw audio saved), and share public schedules via web links that strip all personal data. Third, **honest engineering boundaries**: since students do not hold commercial IRCTC, Razorpay, or Shrine Board ticketing APIs, our transport/hotel catalogs are curated datasets and our **Playwright RPA (Robotic Process Automation)** booking demo executes strictly inside a local mock HTML portal clearly stamped `DEMO — LOCAL MOCK PORTAL`."

### 1.2 Core Project Answers At-a-Glance
- **What problem does it solve?** Eliminates fragmented pilgrimage planning, regional language barriers, dangerous single-temperature assumptions on steep treks, and AI price/schedule hallucinations.
- **Intended Users:** First-time and repeat pilgrims (including families with elderly travelers needing helicopter/battery-car/altitude info), J&K tourists, and group organizers coordinating shared schedules.
- **How is it different from a normal tourism website or generic chatbot?**
  - Normal websites are static forms without multilingual conversational guidance, smart day-by-day natural-language editing, or live tool orchestration.
  - Generic chatbots guess outdated slot rules, hallucinate train fares, miss four-altitude trek weather, and cannot save user accounts, enforce team editing permissions, or share live sanitized links.
- **Actual Scope:** End-to-end trip planning, multilingual Q&A, itinerary generation/editing/sharing, weather & destination discovery across 43 curated J&K locations, curated transport/hotel exploration, passwordless OTP accounts, privacy/consent controls, and an **educational simulated booking sandbox**.

---

## 2. System Architecture

### 2.1 High-Level Overview (Plain Language + Technical Terms)
Yatra AI uses a clean **three-tier decoupled architecture**:
1. **Presentation Tier (Clients):** Two thin client apps—a **React 19 Web app** hosted on **Cloudflare Pages** and a native **Android APK** built with **React Native & Expo SDK 58**. Neither client contains AI keys, database credentials, or complex pricing logic; both talk to the same backend API over HTTPS.
2. **Application & AI Tier (Backend Monolith):** A **Python FastAPI** server containerized with Docker and hosted on **Render**. Every incoming request passes through security middleware (correlation ID tagging, body size limits, rate limiting, CSRF protection, and CORS checks) before reaching route handlers (`chat`, `auth`, `itineraries`, `yatra`, `tourism`, `weather`). Inside, a **Coordinator** delegates to our **Groq tool-calling agent**, **local RAG pipeline**, **deterministic budget/itinerary/weather engines**, and **mock RPA simulator**.
3. **Data & External Services Tier:** **MongoDB Atlas** stores persistent user accounts, hashed sessions, OTPs, saved chats, collaborative itineraries, consent logs, and booking records. Local curated JSON files hold our 43 destinations, verified images, railway/bus/flight/hotel schedules, and the RAG vector index (`vector_store.json`), while **Open-Meteo**, **Groq**, and **Brevo** provide live weather, fast LLM inference, and OTP email delivery.

```mermaid
flowchart LR
    WEB["React 19 Web App\n(Cloudflare Pages)"] -->|HTTPS JSON / SSE\nCookie + CSRF Header| API
    AND["Expo Android APK\n(com.yatra.ai)"] -->|HTTPS JSON / SSE\nBearer Token| API

    subgraph BACKEND["FastAPI Backend (Render Docker Container)"]
        API["Security Middleware\nRate Limit • CSRF • CORS"] --> ROUTERS["API Routers\nchat • auth • itineraries • yatra"]
        ROUTERS --> COORD["AI Coordinator & Central Agent\nGroq LLM + 14 Tools + Circuit Breaker"]
        COORD --> RAG["Local RAG\n256-dim Hashing Retriever"]
        COORD --> ENGINES["Deterministic Engines\nDecimal Budget • 4-Alt Weather • Mock RPA"]
    end

    ROUTERS --> DB[("MongoDB Atlas\nUsers • Trips • Chats • Invites")]
    RAG & ENGINES --> DATA[("Curated JSON Datasets\n43 Destinations • Schedules • KB")]
    COORD -.->|Inference| GROQ["Groq Cloud API"]
    ENGINES -.->|Weather| METEO["Open-Meteo API"]
    ROUTERS -.->|OTP Email| BREVO["Brevo Email API"]
```

### 2.2 Complete Request Lifecycle Example: "Create a 3-Day Vaishno Devi Trip Itinerary"
Suppose a user taps **"Generate 3-day Vaishno Devi itinerary for 2 people under ₹15,000"** (either in chat or the Itinerary Builder):
1. **Client Request:** The Web/Android app sends an HTTPS `POST` request with the message/parameters, `session_id`, active `ai_language`, custom CSRF header (`X-Requested-With: XMLHttpRequest`), and session cookie/Bearer token (or anonymous guest ID).
2. **Middleware Security Gate:** FastAPI checks the request size, applies proxy-aware sliding-window rate limiting, validates CORS origin, and assigns a unique `X-Correlation-ID` for safe masked logging.
3. **Coordinator & Preference Extraction:** FastAPI passes the input to the coordinator, which identifies an itinerary planning goal, extracts key constraints (`days = 3`, `pax = 2`, `budget = 15000`), and pulls existing session context so the user isn't asked the same question twice.
4. **Grounded Data & Budget Calculation:** The backend fetches canonical Katra/SMVD/nearby places from the curated destination dataset, pulls relevant trekking/registration guidance via RAG if asked, pairs Katra stays and darshan slot options, and runs Python `Decimal` math (`budget_engine`) separating confirmed stay/slot costs from estimated meals/local taxis and excluded pony/palki fees.
5. **LLM Formatting / Deterministic Assembly:** Groq formats clear, helpful narrative explanations in the requested language (`en`/`hi`/`ur`/`pa`), while the itinerary object uses strict structured validation (so day numbers, timings, and place names cannot break). If Groq is down or slow, deterministic templates still produce a complete itinerary.
6. **Persistence & UI Rendering:** The backend saves the turn in session history (MongoDB in production) and returns JSON (or Server-Sent Events stream in chat) with text + structured itinerary cards. The React Web UI or Android screen renders formatted cards and saves a local guest draft automatically if the user isn't logged in yet.

---

## 3. Frontend — What We Built

### 3.1 Two Clients, One Experience
- **Web Application (`React 19.2.8` + `Vite 8.3.0` + `React Router 7` + `Axios`):** Built as a responsive single-page application (SPA) served on **Cloudflare Pages**. Ideal for desktop trip planning, printing PDFs, opening **public shared itinerary links** in any browser without installing software, and managing group collaborators.
- **Native Android Application (`React Native 0.88.1` + `Expo SDK ~58.1.1`, package `com.yatra.ai`):** Designed with a **chat-first landing experience** and a slide-out navigation drawer so pilgrims on the move can talk, view cached drafts/catalogs offline, save credentials securely inside Android's encrypted Keystore (`SecureStore`), and dictate questions directly inside the app via native Android speech recognition.

### 3.2 Key User Screens & Features
- **AI Chat Interface:** Streaming replies (`SSE`) plus 12 structured inline visual cards (weather altitudes, mini hotel cards, multi-modal transport cards, budget breakdowns, interactive date pickers, verified Shrine contacts, operational notices, and destination photo galleries with tap-to-zoom lightbox).
- **Itinerary Builder & Viewer:** Generate multi-day plans, customize sightseeing spots, preview before/after diffs (`Preview -> Apply`), undo up to 25 steps, and view/manage shared links (`PUBLIC_READ` browser link vs `COLLAB_INVITE` team access).
- **Destination Explorer:** Browse **43 curated J&K destinations** with district/category filters and validated Wikimedia photography (with clean offline fallback visuals if network drops).
- **Transport, Accommodation & Weather:** Compare curated railway, bus, and multi-airline flight schedules, browse Katra hotels, and inspect side-by-side **4-altitude weather** (`Katra 750 m`, `Ardhkuwari 1400 m`, `Bhawan 1585 m`, `Bhairon 2011 m`).
- **Booking & My Bookings:** Interactive pilgrim intake (names/ages), explicit review gate, human-in-the-loop mock confirmation, saved booking history, and demo PDF pass export.
- **Auth, Settings & Privacy:** Guest mode entry, passwordless 6-digit OTP modal/screen, independent UI/AI/Voice language controls, privacy consent acceptance, and one-click `"DELETE MY ACCOUNT"`.

### 3.3 Web vs Android Comparison

| Aspect | React Web App (`yatra-ai.pages.dev`) | Native Android App (`com.yatra.ai`) |
|---|---|---|
| **Primary Navigation** | Top/sidebar navigation + URL routes (`/shared/:token`) | Chat-first stack navigator + slide-out drawer |
| **Session Security Storage** | `HttpOnly; SameSite` browser cookies (`withCredentials`) | `expo-secure-store` (encrypted token) + Bearer header |
| **Offline Draft Storage** | Browser `localStorage` | `@react-native-async-storage/async-storage` |
| **Voice Input** | Browser Web Speech API (where browser supports it) | Native `expo-speech-recognition` (`en-IN`, `hi-IN`, `ur-IN`, `pa-IN`) |
| **TTS Playback** | Browser `SpeechSynthesis` API | Native `expo-speech` with script-aware locale mapping |
| **Install Required?** | Zero install (works instantly on any browser) | Installable `.apk` (`cef3519e`) for native Android UX |

### 3.4 Error Handling & Loading States
- **Safe Markdown Parsing:** Both Web and Android convert AI Markdown into safe UI components rather than using raw HTML (`dangerouslySetInnerHTML`), neutralizing XSS injection if untrusted text ever appeared.
- **Loading & Offline Banners:** Streaming typing animations, skeleton loaders, request timeouts, connection status banners/modals, and preserved unsent drafts ensure users never hit a blank crash screen if Render wakes from sleep or mobile signal drops in Katra.

### 3.5 Likely Panel Questions (Spoken Answers)
- *"Why maintain both a Web app and an Android app?"* -> **"Pilgrims on the road use our native Android APK for quick voice chat, SecureStore auth, and offline-cached drafts, while anyone receiving a shared itinerary link on WhatsApp can open our Cloudflare web app in Chrome immediately without having to log in or install an app."**
- *"Where do you store the login token on Android vs Web?"* -> **"On Web, the server issues an `HttpOnly` cookie so JavaScript cannot read it (`XSS` protection). On Android native apps where browser cookies don't apply naturally, we store the session token inside Android Keystore-backed `expo-secure-store`, separate from `AsyncStorage` which holds non-secret UI drafts."**

---

## 4. Backend — How the System Works

### 4.1 What FastAPI Does & Why We Built a Backend
**FastAPI** is our Python asynchronous web framework (`ASGI` served by Uvicorn). Think of the backend as the **trusted control room**: frontends are untrusted public interfaces, so all API keys (`GROQ_API_KEY`, `BREVO_API_KEY`), MongoDB connections, permission rules, OTP verification, budget math, and AI tool calls stay safely inside the backend.

### 4.2 Important Backend Layers (Conceptual View)
1. **Startup & Security Middleware (`backend/main.py` + `utils/rate_limiter.py`):**
   - Validates critical environment settings at startup (refusing weak auth secrets or SQLite fallback in production/staging).
   - Filters every request through request body size caps, proxy-aware sliding-window rate limits, CSRF header validation, strict CORS origin checking, and sanitized error handling (returning safe messages + correlation IDs instead of leaking stack traces or keys).
2. **Domain Route Groups:**
   - `/api/chat` & `/api/chat/stream`: Conversational AI replies and SSE token streaming.
   - `/api/auth/*`: OTP login/logout, saved user trips/chats/bookings, guest data transfer, 18+ consent, and cascade account deletion.
   - `/api/itineraries/*`: Guest & authenticated generation, non-destructive diff preview (`edit/preview`), optimistic concurrency apply (`edit/apply`), 25-step undo, team invites, and unauthenticated sanitized `/shared/{token}` public links.
   - `/api/yatra/*`, `/api/tourism/`, `/api/weather/`: Travel schedules, accommodation, destination discovery, 4-altitude weather, human-authorized mock RPA workflow (`start`/`resume`/`cancel`), and PDF pass export.
3. **Data Validation & Deterministic Calculators:**
   - Every incoming payload is strictly typed using **Pydantic v2** schemas before touching business logic (malformed dates, negative passenger counts, or huge inputs fail automatically with HTTP `422`).

### 4.3 Real Request-Response Example (`POST /api/weather/`)
**Client Request (`HTTPS POST`):**
```json
{
  "query": "weather at Katra and Bhawan",
  "location": "Katra"
}
```
**Backend Action:** Validates JSON via Pydantic -> `OpenMeteoWeatherAdapter` queries Open-Meteo coordinates for Katra (`750 m`), Ardhkuwari (`1400 m`), Bhawan (`1585 m`), and Bhairon (`2011 m`) -> falls back to meteorological altitude lapse-rate estimation if Open-Meteo is unreachable -> tags provenance (`Live Open-Meteo` vs `Seasonal Estimate`).
**JSON Response (`200 OK`, simplified):**
```json
{
  "status": "success",
  "source": "Open-Meteo",
  "locations": [
    { "name": "Katra Base", "elevation_m": 750, "temp_c": 19.4, "condition": "Clear" },
    { "name": "Bhawan", "elevation_m": 1585, "temp_c": 12.8, "condition": "Cool Breeze" }
  ],
  "provenance": { "mode": "live", "verified": true }
}
```

---

## 5. AI and Multi-Agent System

### 5.1 Plain-English Overview & Actual Stack
- **Analogy:** Imagine a hospital reception desk (**Coordinator**) and an intelligent senior doctor (**Central Agent** using our **Groq LLM**) who does *not* guess lab results from memory—instead, the doctor picks from **14 calibrated diagnostic instruments** (our Python tools for weather, trains, hotels, budgets, and RAG files) and explains the verified findings kindly in the patient's language.
- **Exact Technologies Used:**
  - **LLM Provider & Models:** **Groq Cloud** accessed through `langchain_groq.ChatGroq`. We use **`openai/gpt-oss-20b`** as the fast primary model (`4.0s` timeout, `1` retry) with **`openai/gpt-oss-120b`** as fallback, protected by a custom **circuit breaker** (`llm_circuit_breaker`).
  - **What LangChain Does Here:** We use `langchain-core` and `langchain-groq` strictly for standardized chat message abstractions and **`@tool` structured function binding (`bind_tools`)**.
  - **Crucial Clarification (Do NOT Misstate in Viva):** We do **not** use LangGraph, AutoGen, Pinecone, or ChromaDB. Our orchestration is a clean, custom Python multi-agent pipeline built directly on FastAPI + `langchain-core`.

### 5.2 How Our Multi-Agent Pipeline Works
1. **Top Dispatcher (`coordinator.py`):** Inspects the message and active session state. High-confidence requests (like direct weather or destination catalog requests) can route directly to domain handlers; rich open-ended queries go to the Central Agent.
2. **Central Tool-Calling Agent (`central_agent.py`):** Exposes **14 structured `@tool` functions** to Groq (`fetch_katra_weather`, `search_trains`, `search_buses`, `search_flights`, `search_transport_modes`, `search_katra_hotels`, `search_destinations`, `list_darshan_slot_options`, `prepare_booking_plan`, `open_booking_page_guidance`, `lookup_verified_contacts`, `lookup_operational_notices`, `query_yatra_knowledge`, `explain_booking_steps`). Groq reads tool docstrings and schemas, emits a structured tool-call request if needed, receives verified Python JSON back, and writes the final grounded reply.
3. **Specialized Domain Agents (`orchestrator.py`, `itinerary_agent.py`, `budget_engine.py`, `recommendation_agent.py`, `knowledge_agent.py`, `availability_agent.py`, `rpa_agent.py`):**
   - `orchestrator.py` remembers what the user already specified across chat turns (`budget`, passenger count `pax`, city, dates) so it asks only for missing information.
   - `budget_engine.py` uses Python **`Decimal`** math (`ROUND_HALF_UP`) so hotel nights × required rooms and per-passenger transport sums never suffer from LLM arithmetic mistakes.
   - `recommendation_agent.py` matches family/senior-citizen/adventure cues against verified attractions and accessibility options.

### 5.3 How Hallucinations & Outages Are Controlled
- **Structured Grounding:** Fares, contacts, trek timings, and schedules come from curated JSON/tools—the system prompt explicitly forbids inventing numbers or claiming unverified availability.
- **Circuit Breaker & Deterministic Fallback:** If `GROQ_API_KEY` fails, rate-limits (HTTP 429), or exceeds the 4-second timeout, the circuit breaker trips temporarily and deterministic Python templates/domain handlers still answer weather, transport, destinations, and itineraries without crashing the user's session.

### 5.4 Two Concrete AI Walkthroughs
- **Example A — Weather Query (`"Will I need a jacket at Bhawan tomorrow?"`):**
  1. Coordinator detects weather intent -> `central_agent` selects `fetch_katra_weather`.
  2. Weather tool returns 4-altitude Open-Meteo temperatures (`Katra 750 m` vs `Bhawan 1585 m` vs `Bhairon 2011 m`).
  3. LLM synthesizes practical advice grounded in the real Bhawan temperature difference rather than inventing a single Katra number.
- **Example B — Itinerary Request (`"Plan a relaxed 4-day Katra trip for parents"`):**
  1. `orchestrator` extracts `days=4` and `recommendation_agent` notes `group_type=family`, `travel_style=relaxed`.
  2. `central_agent` / `itinerary_agent` checks verified destinations (`explore_data`), darshan tiers (`Helicopter` / `Battery Car` comfort advice), and builds a balanced schedule—asking concisely only if origin city or passenger count is missing.

---

## 6. RAG — Retrieval-Augmented Generation

### 6.1 What RAG Is & Why Yatra AI Uses It
- **Analogy:** Asking a closed-book student from memory is a **plain LLM** (they might confidently bluff dates or rules). Giving the student an **open textbook** where they must flip to the exact relevant page before writing is **RAG (Retrieval-Augmented Generation)**.
- **Why Yatra AI uses RAG instead of fine-tuning:** Shrine Board RFID rules, cloakroom rules, route gradients, and J&K cultural details change periodically and must stay factually exact. Editing a JSON file in our `knowledge_base/` takes seconds and costs ₹0, whereas fine-tuning an LLM takes GPUs and can still bake stale/hallucinated rules into model weights.

### 6.2 Knowledge Sources & 4-Stage Pipeline
Our corpus consists of **6 topic-grouped JSON files** covering Vaishno Devi pilgrimage essentials, RFID/registration rules, routes & trekking, cultural history, J&K regional tourism, and FAQs, pre-chunked and indexed into `data/vector_store.json`.

```mermaid
flowchart LR
    Q["User Query\n(e.g., How to get RFID Yatra Parchi?)"] --> C["1. Domain Relevance Classifier\nFilters out-of-domain queries"]
    C -->|In-Domain / Ambiguous| N["2. Terminology Normalizer\nMaps aliases e.g. Garbh Joon -> Ardhkuwari"]
    N --> E["3. 256-Dim Deterministic Feature Hashing\nUnigrams + Char 3/4-grams + Domain Vocab"]
    E --> V["4. Vector Store Cosine Search\nSelects chunks with similarity >= 0.25"]
    V --> LLM["Grounded Context Injected Into Response"]
```

### 6.3 Honest Explanation of Embeddings & Limitations
- **How Embeddings Actually Work in Yatra AI:** Instead of loading a 500 MB neural transformer model (`BERT`/`SentenceTransformers`) or calling a paid embedding API on free hosting, our retriever uses a **deterministic 256-dimensional signed feature-hashing vectorizer**. It breaks words into unigrams and character 3-grams/4-grams, boosts curated pilgrimage vocabulary terms (`PILGRIMAGE_VOCAB`), normalizes the vector (`L2` norm), and scores **cosine similarity** against `data/vector_store.json` (ignoring weak matches below **`0.25`**).
- **Database Search vs RAG:** Exact SQL/Mongo lookups work great for structured rows (`train_number = 22439`), whereas RAG handles messy natural-language how-to questions (`"Where do elderly pilgrims rest near Ardhkuwari?"`) across prose paragraphs even with slight spelling variations.
- **Honest Limitation:** Lightweight hashing captures lexical spelling patterns and curated keywords very fast (`O(1)` memory footprint), but it is weaker on deep abstract paraphrases than dense transformer neural embeddings (which we mitigate using our `Terminology Normalizer` and `multilingual_canonicalizer`).

---

## 7. Database and Data Management

### 7.1 Why MongoDB Atlas + Local Fallback Exists
- **Cloud Production Persistence (`MongoDB Atlas`):** Container platforms like Render use ephemeral local disks that erase whenever the server restarts or sleeps. MongoDB Atlas provides durable cloud document storage for flexible JSON trips, nested multi-day itineraries, multilingual chats, and **TTL (Time-To-Live)** self-expiring security records.
- **SQLite Dev/Test Fallback:** For local developer laptops and offline automated testing, the backend mirrors schemas onto local SQLite files—**strictly blocked from running in production or staging** by our startup security validator.
- **Important Fact Note:** During live production verification, `/api/health/ready` confirmed live MongoDB connectivity (`ready_mongodb`), while the exact configured production database name remained masked inside Render secrets and is therefore never guessed.

### 7.2 Important MongoDB Collections & Roles
Our database layer manages **15 collections** conceptually grouped across 5 functions:
1. **Identity & Sessions:** Users (`auth_users`), short-lived hashed OTP challenges (`auth_otp_challenges`), and HMAC-hashed active login sessions (`auth_sessions`, auto-expiring via TTL).
2. **Itineraries & Sharing:** Saved user trips with version numbers & 25-step undo history (`auth_saved_itineraries`), collaborator role links (`itinerary_members`), and hashed share/invite tokens (`itinerary_invites`).
3. **Chat & Workflows:** Saved conversations (`auth_saved_conversations`), ephemeral chat threads & turn messages (`chat_sessions`, `chat_messages`), and resumable RPA workflow checkpoints (`user_workflows`).
4. **Bookings & Privacy Audit:** Simulated user bookings (`auth_user_bookings`), versioned consent records (`policy_consents`), and minimal account-deletion tombstones (`account_deletions`).
5. **Reference Catalogs:** Curated destination attractions (`tourist_attractions`) and pilgrimage reference docs (`yatra_information`).

### 7.3 Guest vs Logged-In Data Flow (Example)
Suppose a student opens Yatra AI in **Guest Mode** without logging in:
- **During Guest Mode:** Their temporary booking form inputs, itinerary draft, and active chat cache live in client storage (`localStorage` on Web / `AsyncStorage` on Android) plus a temporary guest `chat_session` on the server (auto-cleaned via 7-day TTL).
- **Logging In to Save:** When the user taps "Save" -> enters email -> verifies 6-digit OTP -> **authenticated transfer endpoints** (`/transfer-trip`, `/transfer-conversation`, `/transfer-booking`) copy their local guest draft cleanly into their private MongoDB user account and clear the anonymous local draft. If they cancel OTP login halfway, their guest draft stays safely intact on their device!
- **Account Deletion:** Requesting account deletion requires typing the exact confirmation phrase `"DELETE MY ACCOUNT"` and cascades deletion across profile, sessions, OTPs, chats, trips, collaborations, and bookings.

---

## 8. Authentication, Security and Privacy

### 8.1 Passwordless Email OTP Authentication
- **Why OTP instead of Passwords?** Pilgrims often use travel apps seasonally and forget passwords or reuse weak passwords across sites. Passwordless **6-digit Email OTP** removes stored password hashes completely.
- **Flow:** User submits email -> backend validates rate limit `(IP, email)` and **18+ consent acceptance** -> creates hashed OTP challenge (10-minute expiry) -> **Brevo** sends email -> user submits code -> backend verifies hash and creates a **Session**.
- **What is a Session?** Proof stored on the server (`token_hash` via HMAC-SHA256) linked to `user_id`. Web receives an **`HttpOnly; SameSite` cookie** (`withCredentials`); Android saves the token in encrypted **`expo-secure-store`** and sends an `Authorization: Bearer` header.

### 8.2 Key Cybersecurity Controls (Explained Simply + Technically)
- **CORS (Cross-Origin Resource Sharing):** Tells browsers strictly *which website domains* (`https://yatra-ai.pages.dev`) are allowed to read API responses from `yatra-ai-smap.onrender.com`, rejecting random rogue domains (`allow_credentials=True` never uses `*` wildcards).
- **CSRF (Cross-Site Request Forgery):** Stops a malicious website from silently submitting hidden requests using a logged-in user's cookies. Every state-changing web request must include a custom non-simple header (`X-Requested-With: XMLHttpRequest`) verified on the backend alongside CORS preflight + `SameSite` cookies.
- **Proxy-Aware Rate Limiting:** Behind Render/Cloudflare proxies, attackers can spoof left-hand `X-Forwarded-For` IPs. Our rate limiter reads from the **right boundary** (`-TRUSTED_PROXY_HOPS`) and hashes authenticated caller IDs so one spammer on shared college Wi-Fi does not lock out every student sharing that public IP.
- **Sensitive Log Masking:** Before printing diagnostic logs, our masking utility scrubs `GROQ_API_KEY`, `MONGO_URI`, OTP digits, emails (`pr***@...`), phone numbers, Aadhaar, PAN, and Bearer headers.
- **Privacy, 18+ Consent & Legal Honesty:** Tracks versioned privacy policy, terms, and Groq AI disclosures (`policy_consents`) and enforces 18+ account registration. Importantly, our privacy policy texts and grievance placeholders are **technical draft implementations** clearly labeled as requiring formal legal/DPO review before any commercial launch.

---

## 9. Multilingual and Voice Features

### 9.1 Independent 4-Language Architecture (`en`, `hi`, `ur`, `pa`)
Yatra AI supports **English (`en`), Hindi (`hi`), Urdu (`ur`), and Punjabi (`pa`)** across **three independent controls**:
1. **UI Language:** Buttons, tabs, headings, and labels.
2. **AI Response Language:** What language the assistant replies in.
3. **Voice / TTS Language:** What Indian locale speech recognition listens for and **Text-to-Speech (TTS)** speaks (`en-IN`, `hi-IN`, `ur-IN`, `pa-IN`).
*Why independent?* A user can keep buttons in English, speak a question in Punjabi, and ask the AI to reply in Hindi—changing one never secretly resets the others.

### 9.2 Script Detection & Canonicalization
Whether a user types Devanagari (`"कटरा मौसम"`), Gurmukhi (`"ਕਟੜਾ ਮੌਸਮ"`), Urdu script (`"کٹرا موسم"`), or Romanized Hinglish (`"katra ka mausam"`), `language_service` and `multilingual_canonicalizer` normalize pilgrimage terms so every language triggers the exact same grounded weather, train, hotel, and destination lookup engines. Unsupported languages (like French/Tamil) receive a polite honest message instead of broken guessing.

### 9.3 Speech Recognition (STT) vs Text-to-Speech (TTS)
- **Speech Recognition (Input — Ear):** Turns spoken voice into draft text inside the message box.
  - **Android Native:** Uses `expo-speech-recognition` connected to Android OS's native recognizer. Tapping the in-app mic checks **`RECORD_AUDIO` permission**, opens an in-app listening bar (without opening the keyboard), streams partial words live, and supports Stop/Cancel/Retry. If permission is denied, the app explains cleanly and lets the user keep typing. **Crucially: raw microphone audio is NOT stored (`persist: false`), and transcripts are NEVER auto-sent**—the user always reviews and taps Send manually.
  - **Web Browser:** Uses the browser's native Web Speech API cleanly where supported, degrading gracefully to typing otherwise.
- **Text-to-Speech (Output — Voice):** Strips Markdown symbols (`**bold**`, links) and plays responses in `en-IN`, `hi-IN`, `ur-IN`, or `pa-IN` using browser `SpeechSynthesis` (Web) or `expo-speech` (Android), preventing awkward silent/broken English fallback when reading Hindi/Urdu/Punjabi scripts.

---

## 10. Itinerary and Booking Workflow

### 10.1 Generating, Editing & Sharing Itineraries Safely
- **Generation:** Combines duration, group size, budget, and pacing preferences with canonical J&K spots (`explore_data`) to create a day-by-day schedule. Sightseeing spots can be added, moved, or swapped easily.
- **Preview -> Apply -> 25-Step Undo & Concurrency Lock:** Partial edits generate a non-destructive before/after preview first (warning explicitly if shortening days removes stops). Saving checks a **`version` integer** (**optimistic concurrency control**): if two editors tap Save at the exact same second, the second sees HTTP `409 Conflict` instead of silently overwriting the first teammate's work, and valid saves push onto a 25-step undo history.
- **Two Separate Sharing Modes:**
  1. **`PUBLIC_READ` Link:** Creates a tokenized web URL (`/shared/:token`) opened directly in any browser **with zero login and zero Android APK installation required**. The **server strips all emails, phone numbers, collaborator names, booking IDs, and chat logs** before sending JSON. Owners can revoke links anytime.
  2. **`COLLAB_INVITE` Link:** Requires OTP login and assigns **`VIEWER`** (read-only) or **`EDITOR`** (edit/undo, cannot delete or manage invites) permissions. Cross-mode token misuse is strictly rejected on the server.

### 10.2 Simulated Booking Workflow & Playwright RPA
> **Critical Evaluation Statement (Speak Clearly):**
> **"Yatra AI's booking workflow and Playwright RPA module are strictly a simulated academic prototype (`DEMO — LOCAL MOCK PORTAL`). We do NOT process real money, hit live bank gateways, book real Indian Railways/IRCTC tickets, or automate real Shri Mata Vaishno Devi Shrine Board websites."**

**How the prototype workflow operates cleanly end-to-end:**
1. User hands off an itinerary/stay/transport option into the Booking form (`BookingScreen` / `YatraBooking`) and enters pilgrim names, ages, and future dates.
2. User reviews the cost breakdown (`Decimal` math separating confirmed vs estimated vs excluded trek fees) and clicks Approve.
3. **Human-in-the-Loop RPA (`agents/rpa_agent.py`):** Instead of touching live portals or bypassing CAPTCHAs, our **Playwright** automation launches headless Chromium against a **locally generated temporary HTML mock booking page** (`DEFAULT_MOCK_SLOTS`), pauses cleanly whenever human confirmation is needed (`workflow/start` -> `resume`), and records a simulated confirmation.
4. A simulated booking summary is saved to **My Bookings**, and the backend's zero-dependency pure-Python PDF generator produces a downloadable demo pass clearly stamped **`DEMO — LOCAL MOCK PORTAL`**.

---

## 11. External Integrations

| Service | Category | What It Is & Why We Use It | Fits Into Architecture As |
|---|---|---|---|
| **Groq Cloud** | **Runtime API** | Ultra-fast LPU LLM inference (`openai/gpt-oss-20b` + `120b` fallback). | Brain behind tool selection & multilingual replies inside FastAPI. |
| **MongoDB Atlas** | **Runtime DB** | Managed cloud NoSQL database with automatic TTL index cleanup. | Persistent cloud storage for users, sessions, trips, chats, invites. |
| **Open-Meteo** | **Runtime API** | Free meteorological forecast API requiring no paid API key. | Powers real-time 4-altitude Katra–Bhawan–Bhairon weather (`750m–2011m`). |
| **Brevo** | **Runtime Email** | Transactional email delivery API (SMTP/REST). | Sends 6-digit passwordless OTP login verification emails. |
| **Render** | **Cloud Hosting** | Containerized cloud platform running our Python Docker image. | Hosts the live production FastAPI backend (`yatra-ai-smap.onrender.com`). |
| **Cloudflare Pages** | **Web Hosting/CDN** | Global edge static site host with custom security `_headers`. | Hosts the live production React Web app (`yatra-ai.pages.dev`). |
| **Expo EAS** | **Build Pipeline** | Cloud mobile build system compiling React Native + native Android code. | Compiled native Android APK `cef3519e` (with `expo-speech-recognition`). |

*(Runtime services execute during live user requests; Render, Cloudflare Pages, and Expo EAS host or compile builds.)*

---

## 12. Testing and Results

### 12.1 Automated Testing Pyramid
We maintain **196 automated test files** verified offline using isolated test doubles (temp SQLite DBs, mock email providers, relative dynamic date fixtures):
- **Backend (`134` Python test files):** Tested FastAPI endpoints, OTP/HMAC sessions, CSRF & proxy rate-limiting, `Decimal` budget rules, RAG retrieval evaluation, itinerary partial edits / OCC / `PUBLIC_READ` PII stripping, 4-altitude weather fallback, mock Playwright RPA, PDF pass generation, and staging isolation. *(Historical core 31-module suite baseline recorded in repo work: **315 passed, 1 expected offline Atlas skip**.)*
- **Web Frontend (`20` Node `.test.mjs` suites):** Tested API contracts, CSRF headers, guest itinerary/booking draft preservation, consent isolation, TTS locale selection, multilingual independence, and public sharing sanitization. *(Core release baseline: **96/96 passed**.)*
- **Android (`42` Node `.test.mjs` suites):** Tested `SecureStore`/`AsyncStorage` isolation, staging manifest URL validation (`app.config.js`), flight catalogs, destination imagery, TTS quality, and Phase 8.8.121 direct voice input state transitions. *(37-suite `npm test` manifest baseline: **239/239 passed**.)*
- **Note on Scope:** Node tests verify client business logic, state reducers, and static source contracts—they do **not** simulate live physical Android touchscreens or real device microphones.

### 12.2 Live Verification Summary
- **Web & Backend Live Sync (`Phase 8.8.123`):** Inspected `https://yatra-ai.pages.dev` and `https://yatra-ai-smap.onrender.com` cleanly in read-only mode on the deployed release; verified `/api/health` and `/api/health/ready` (`ready_mongodb`), zero console errors, and clean CSP headers.
- **College Demo APK (`Phase 8.8.124`):** Generated EAS Android APK `cef3519e-5359-443c-82dc-f1dd10c8df34` targeting the production backend with native `expo-speech-recognition` compiled in; **physical Android hardware install & live microphone QA remain pending final device execution**.

---

## 13. Challenges and Solutions

| Engineering Challenge Faced | How Our Team Solved It |
|---|---|
| **Guest drafts vanishing during login or cancellation** | Built client-side draft storage plus explicit `/transfer-trip`, `/transfer-conversation`, and `/transfer-booking` adoption endpoints; canceling login preserves anonymous drafts safely. |
| **LLM inventing prices or failing arithmetic** | Locked pricing inside Python `Decimal` (`budget_engine.py`) and curated JSON/tool calls; LLM explains verified totals rather than computing math. |
| **Free-tier Groq timeouts & rate limits** | Added `4.0s` bounded timeouts, `openai/gpt-oss-120b` fallback, `llm_circuit_breaker`, and deterministic rule-based travel/weather fallbacks. |
| **Broken/wrong destination photos & weak Katra hills network** | Curated 43 verified Wikimedia image sets and bundled offline fallback catalogs + non-crashing connection banners in Android/Web. |
| **Keyboard popping up when tapping voice mic on Android** | Integrated native `expo-speech-recognition` directly inside `MessageComposer` with in-app listening controls, `persist: false` audio privacy, and never auto-sending drafts. |
| **Multi-editor overwrites & PII leaking in shared links** | Added optimistic `version` locking (`409 Conflict`) + 25-step undo for collaborators, and server-side PII sanitization for zero-login `PUBLIC_READ` web URLs. |
| **Accidental staging/production leakage in Android manifests** | Switched Android config from static `app.json` to dynamic `app.config.js` + `urlValidator.js` stripping production URLs during staging builds. |

---

## 14. Limitations and Future Scope

### Honest Current Limitations (Implemented Scope Only)
1. **Simulated Transactional APIs:** Hotel bookings, train/bus/flight availability, darshan slot booking, payments, and Playwright RPA run on curated schedules and a local mock portal—not live commercial APIs.
2. **Lightweight Feature-Hash RAG:** Uses 256-dim deterministic hashing rather than dense multilingual neural embeddings, trading deeper semantic paraphrase understanding for zero-cost speed on free-tier hosting.
3. **Free-Tier Hosting Constraints:** Render free tier sleeps when idle (~30–50s wake-up delay) and operates on 1 worker with in-memory rate limiting.
4. **Pending External Milestones:** Physical Android device QA on APK `cef3519e`, live separate cloud staging provisioning, formal legal/DPO review of draft policy texts, and choosing an open-source/commercial license remain outside completed code work.

### Future Scope (Clearly Distinguished from Current Features)
1. **Official Partner Integrations:** Plug real IRCTC/airline/hotel aggregator APIs and official Shrine Board endpoints into our existing `ProviderRegistry` adapter layer without rewriting UI or agents.
2. **Multi-Worker Scale with Redis:** Enable Redis-backed distributed rate limiting to run multiple backend workers under heavy festival rush.
3. **Dense Multilingual Neural RAG:** Upgrade embeddings optionally to dense semantic models (`BGE-M3` or managed embeddings) and add Unicode Devanagari/Urdu/Gurmukhi fonts to backend PDF generation.
4. **Hardware QA & Store Distribution:** Complete physical-device Android testing and publish signed Play Store `.aab` releases following formal legal/DPO compliance sign-off.

---

## 15. Complete Project Demonstration Script (~4 Minutes Live Demo)

> **Before Stepping Up to Present (Crucial Prep):**
> 1. Open `https://yatra-ai-smap.onrender.com/api/health/ready` in Chrome 2 minutes early so Render wakes up smoothly!
> 2. Have `https://yatra-ai.pages.dev` open in Tab 1, an Incognito browser window ready nearby, and the demo APK (`com.yatra.ai`) installed on an Android phone (if presenting live device demo) or verified screenshots ready as backup.

### Step 1: Guest AI Chat, Grounded Budget & 4-Altitude Weather *(Web — 60s)*
- **Action:** Open `https://yatra-ai.pages.dev` -> enter straight into **Guest Mode** (point out zero forced login!). Send: `"Plan a 3-day Vaishno Devi trip for 2 people under 15000"`.
- **Say Aloud:** *"Notice we didn't force login first. Our FastAPI coordinator extracts duration, travelers, and budget, fetches curated destinations, and calculates costs deterministically—clearly separating confirmed stay/slot costs from estimated expenses."*
- **Action:** Ask `"What is the weather at Katra and Bhawan?"`.
- **Say Aloud:** *"Instead of one generic city temperature, Yatra AI fetches live Open-Meteo data across four elevations from Katra at 750 m up to Bhairon Temple at 2011 m, tagged transparently with its live data source badge."*

### Step 2: Independent Multilingual Switch + TTS *(Web — 40s)*
- **Action:** Open language settings -> keep UI in **English**, change **AI Response & TTS Language** to **Hindi (`hi`)** -> ask `"वैष्णो देवी यात्रा के लिए सबसे अच्छा समय कौन सा है?"` -> tap Play Audio (TTS).
- **Say Aloud:** *"UI language, AI response language, and voice locale operate independently. Even while menus stay English for convenience, the assistant answers in Hindi and speaks using the matching `hi-IN` Indian locale."*

### Step 3: Itinerary Customization & Zero-Login Public Sharing *(Web — 50s)*
- **Action:** Open **Itineraries** -> click **Generate** or **Customize Sightseeing** (add/remove a stop and show **Preview diff**) -> click **Share** -> generate a **`PUBLIC_READ`** link -> copy and paste it into an **Incognito Browser Tab**.
- **Say Aloud:** *"Look at this incognito window—zero login cookies, zero Android installation needed. Anyone on WhatsApp can read the trip schedule safely, while our backend strips all owner emails, phone numbers, booking references, and private chats from the payload."*

### Step 4: Native Android App & Direct Voice Input *(Android Phone — 45s)*
- **Action:** Show the installed `Yatra AI` (`com.yatra.ai`) Android app -> tap the **In-App Microphone Button** inside chat -> speak *"Show Katra hotels"* -> show text appearing live in the box without popping open the keyboard or auto-sending -> tap Send -> show hotel/destination cards + drawer navigation.
- **Say Aloud:** *"On Android, `expo-speech-recognition` runs directly inside the composer without forcing the keyboard open, saves zero raw microphone audio (`persist: false`), and keeps transcripts editable so noisy temple crowds never trigger accidental sends."*

### Step 5: Honest Simulated Booking & Demo PDF Pass *(Web or Android — 35s)*
- **Action:** Click **Proceed to Booking** -> enter demo pilgrim name/age -> review step -> approve simulated workflow -> open **My Bookings** -> show/download PDF pass stamped `DEMO — LOCAL MOCK PORTAL`.
- **Say Aloud:** *"To close the loop safely for an academic project, our booking confirmation and Playwright RPA step execute strictly in a local mock sandbox with clear demo labeling—never simulating fake real-world tickets or handling real payment cards."*


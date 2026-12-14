# Yatra AI — Quick Viva Revision Sheet (10-Minute Pre-Room Prep)

> Read this right before entering the evaluation room. Everything essential is distilled cleanly onto ~6 pages.

---

## Yatra AI — Live Project & Android Application

- **Yatra AI — Live Web Application:** https://yatra-ai.pages.dev *(Cloudflare Pages — desktop & mobile browsers, zero install)*
- **Yatra AI — Backend API:** https://yatra-ai-smap.onrender.com *(Render Docker — free tier sleeps after idle, wake `/api/health/ready` 2 min before demo!)*
- **Yatra AI — Latest Android APK (College Demo):** https://expo.dev/artifacts/eas/aSFbAAOQ4Qq8WxOPhlan5hJdLfMGvQA0X1tH4ZSVDog.apk
  - **Package:** `com.yatra.ai` | **Version:** `1.0.0` | **Build ID:** `cef3519e-5359-443c-82dc-f1dd10c8df34` *(College Demo APK, NOT Play Store; needs internet & browser/file-manager install permission; physical phone QA pending)*
- **EAS Build Details:** https://expo.dev/accounts/pragatii_07/projects/yatra-ai/builds/cef3519e-5359-443c-82dc-f1dd10c8df34

---

## 1. 30-Second Intro & Architecture at a Glance
**Yatra AI** is a cross-platform (React Web + Expo Android) multilingual pilgrimage and regional tourism assistant for **Shri Mata Vaishno Devi (SMVD)** and **Jammu & Kashmir**. It pairs a conversational AI concierge (**Groq LLM**) with grounded Python domain engines—eliminating scattered travel websites, language barriers (**English, Hindi, Urdu, Punjabi**), single-city trek weather mistakes, and unverified chatbot price hallucinations.

```mermaid
flowchart LR
    WEB["React 19 Web\n(Cloudflare Pages)"] --> API["FastAPI Backend\nSecurity • Rate Limit • CORS/CSRF\n(Render Docker)"]
    AND["Expo Android APK\n(com.yatra.ai + Native Voice)"] --> API
    API --> AI["Coordinator & Groq Tool Agent\nopenai/gpt-oss-20b (+ 120b Fallback)\n14 Grounded Tools + Circuit Breaker"]
    AI --> RAG["Local RAG\n256-dim Hashing (Cosine >= 0.25)"]
    AI --> ENG["Deterministic Engines\nDecimal Budget • 4-Alt Weather • Mock RPA"]
    API --> DB[("MongoDB Atlas\n15 Collections + TTL")]
    RAG & ENG --> JSON[("Curated JSON Datasets\n43 Destinations • Schedules • KB")]
```

---

## 2. Technology Stack Summary

| Component | Exact Technology | Why We Used It |
|---|---|---|
| **Web Frontend** | React `19.2.8`, Vite `8.3.0`, React Router `7`, Axios | Fast modular SPA + zero-login `/shared/:token` viewer on Cloudflare Pages |
| **Android App** | Expo SDK `~58.1.1`, React Native `0.88.1`, `expo-speech-recognition` | Cross-platform native APK with Keystore `SecureStore`, native TTS & direct mic input |
| **Backend API** | Python `3.12`, FastAPI `0.128.6`, Pydantic v2, Uvicorn | Async SSE streaming chat, strict request typing, high-speed modular monolith |
| **LLM & Tooling** | Groq Cloud (`openai/gpt-oss-20b` + `120b`), `langchain-groq` | Ultra-fast LPU inference + `@tool` structured function binding (NO LangGraph/AutoGen) |
| **Local RAG** | Custom 256-dim signed feature hashing + `data/vector_store.json` | Zero-RAM-bloat, ₹0 offline semantic/lexical retrieval (NO Pinecone/ChromaDB) |
| **Database** | MongoDB Atlas (`pymongo`, 15 collections) + SQLite (local test fallback) | Durable JSON documents & TTL auto-cleanup (SQLite blocked in prod/staging) |
| **Weather / Email / RPA** | Open-Meteo API \| Brevo OTP Email \| Playwright (Local Mock HTML) | 4-altitude forecasts \| Passwordless 6-digit login \| Sandboxed booking demo |

---

## 3. Core Subsystem Summaries

- **AI & Anti-Hallucination:** `Coordinator` routes requests to `central_agent` (**Groq** + **14 tools** + `4.0s` timeout + **circuit breaker**), `orchestrator` (remembers constraints across turns), and **`budget_engine`** (**Python `Decimal`** math). If Groq fails, deterministic fallbacks keep core features alive.
- **RAG Workflow:** `Query` -> `Domain Relevance Classifier` -> `Terminology Normalizer` -> `256-dim Signed Feature Hashing` -> `Cosine Similarity >= 0.25` against `vector_store.json` (built from 6 curated JSON knowledge files). Honest trade-off: lighter/faster than BERT, weaker on deep abstract paraphrases.
- **Database & Guest Continuity:** Guests chat & plan freely via local storage (`localStorage` / `AsyncStorage`). After OTP login, `/transfer-*` endpoints adopt guest drafts cleanly into MongoDB under `user_id`. **TTL indexes** auto-purge expired OTPs (`600s`), sessions (`30d`), guest sessions (`7d`), and invites. `"DELETE MY ACCOUNT"` cascades full erasure.
- **Auth & Security:** Passwordless **Email OTP** -> HMAC-SHA256 hashed session token (`HttpOnly; SameSite` cookie on Web; `SecureStore` Bearer token on Android). Protected by `X-Requested-With` **CSRF**, explicit **CORS** allowlist, right-boundary proxy IP rate limiting, PII log masking, and 18+ consent audit.
- **Multilingual & Voice (`en`, `hi`, `ur`, `pa`):** **UI**, **AI response**, and **Voice/TTS** settings are **independent**. Android uses `expo-speech-recognition` (`en-IN`, `hi-IN`, `ur-IN`, `pa-IN`) directly inside the composer **without opening the keyboard**, **stores NO raw audio (`persist: false`)**, and **NEVER auto-sends** recognized text.
- **Itineraries, Sharing & Mock Booking:** Partial edits use **Preview -> Apply -> 25-step Undo** with `version` optimistic concurrency (`409` on conflict). Sharing splits strictly into **`PUBLIC_READ`** (zero-login sanitized browser URL `/shared/:token`) vs **`COLLAB_INVITE`** (`VIEWER`/`EDITOR` roles). **Booking & Playwright RPA are strictly a local mock academic prototype (`DEMO — LOCAL MOCK PORTAL`)** generating pure-Python demo PDFs.

---

## 4. Must-Remember Numbers & Verified Facts

- **4 Supported Languages:** English (`en-IN`), Hindi (`hi-IN`), Urdu (`ur-IN`), Punjabi (`pa-IN`)
- **4 Weather Altitudes:** Katra (`750 m`), Ardhkuwari (`1400 m`), Bhawan (`1585 m`), Bhairon Temple (`2011 m`)
- **43 Curated Destinations:** Jammu & Kashmir catalog with verified Wikimedia imagery & lightbox
- **14 LLM Tools:** Grounded Python functions bound to Groq (`weather`, `trains`, `buses`, `flights`, `hotels`, `destinations`, `slots`, `contacts`, `notices`, `RAG`, `booking guidance`)
- **256-Dim RAG Embeddings & `0.25` Threshold:** Deterministic hashing over 6 `knowledge_base/*.json` files
- **15 MongoDB Collections:** Auth/OTP/sessions, itineraries/members/invites, chats/workflows, bookings, consents/deletions, destinations/yatra info
- **25-Step Undo & `409 Conflict`:** Optimistic concurrency version checking for collaborators
- **196 Automated Test Files:** `134` Python + `20` Web + `42` Android (core baselines: `315` backend pass + `1` expected offline Atlas skip; `96/96` Web; `239/239` Android manifest tests)

---

## 5. Honest Limitations (Never Exaggerate!)
1. Booking, payments, hotels, transport availability, and Playwright RPA are **simulated/curated prototype flows** (`DEMO — LOCAL MOCK PORTAL`)—no live IRCTC, Razorpay, or Shrine Board reservations happen.
2. RAG uses **deterministic 256-dim feature hashing**, not neural transformer embeddings.
3. **Render Free Tier** sleeps after ~15 minutes idle (~30–50s first wake-up) and runs `--workers 1` in memory without Redis.
4. **Physical Android hardware QA** on APK `cef3519e`, **formal legal/DPO sign-off** on draft privacy policy texts, and **project LICENSE choice** remain pending.

---

## 6. Top 30 Rapid-Fire Viva Q&As

1. **What is Yatra AI?** A unified Web + Android multilingual AI pilgrimage & J&K tourism assistant powered by FastAPI, Groq LLM, local RAG, and MongoDB Atlas.
2. **Why not just use ChatGPT?** ChatGPT hallucinates local fares, lacks 4-altitude telemetry, cannot access curated offline catalogs/user accounts, and has no RBAC sharing.
3. **Which LLM do we use?** Groq Cloud (`openai/gpt-oss-20b` primary with `4s` timeout + `120b` fallback).
4. **Do we use LangGraph or AutoGen?** **No**—we built a custom Python coordinator + `langchain-groq` `@tool` central agent.
5. **Do we use Pinecone or ChromaDB?** **No**—we use a local JSON vector index (`vector_store.json`) with 256-dim deterministic feature hashing (`>= 0.25` threshold).
6. **What happens if Groq goes down?** Our 4s timeout + circuit breaker switch smoothly to deterministic Python fallbacks and dedicated data tabs.
7. **Why does the LLM rarely get math wrong?** Because all room, night, and fare totals run in Python **`Decimal`** math (`budget_engine`), never LLM mental math.
8. **How is RAG different from fine-tuning?** RAG injects live editable knowledge JSON at query time for ₹0; fine-tuning freezes facts inside weights and costs GPUs.
9. **How is RAG different from database queries?** DB searches exact structured rows (`train=22439`); RAG searches descriptive text paragraphs by cosine similarity.
10. **Why 4 altitudes for weather?** The trek climbs from Katra (`750m`) to Bhairon (`2011m`), dropping temperatures significantly for senior pilgrims.
11. **What if Open-Meteo is offline?** Weather switches seamlessly to altitude lapse-rate seasonal estimation and labels its provenance badge honestly.
12. **Why React + Vite on Web & Expo React Native on Android?** React/Vite gives fast zero-install browser share viewing on Cloudflare; Expo compiles a native Android APK with `SecureStore` and OS voice recognition.
13. **Why passwordless Email OTP instead of passwords?** Eliminates stolen/forgotten password risk; short-lived 6-digit OTPs delivered via Brevo verify identity cleanly.
14. **How are tokens stored securely?** Hashed (`token_hash`) via HMAC-SHA256 in MongoDB; sent as `HttpOnly; SameSite` cookies on Web and encrypted inside `SecureStore` on Android.
15. **What is CSRF and how do we block it?** Cross-site form/cookie spoofing—blocked via `SameSite` cookies, strict CORS, and `X-Requested-With: XMLHttpRequest` verification on web mutations.
16. **What is CORS?** Browser origin allowlisting preventing unauthorized websites from reading backend API responses.
17. **Why right-boundary rate limiting?** Attackers spoof left-hand `X-Forwarded-For` IPs, and college Wi-Fi shares one IP; reading `-TRUSTED_PROXY_HOPS` plus hashed caller IDs solves both.
18. **Why MongoDB Atlas instead of local storage or SQLite?** Local storage wipes per browser tab and can't sync across devices; Render container disks wipe on restart (SQLite is strictly dev/test only).
19. **What are MongoDB TTL indexes used for?** Automatically purging expired OTPs, ended login sessions, old guest chats, completed workflows, and expired share invites.
20. **How do guest drafts survive login?** Client storage keeps guest drafts until OTP completes, then `/transfer-*` APIs save them cleanly under the user's `user_id`; canceling login leaves drafts intact.
21. **What does `"DELETE MY ACCOUNT"` do?** Cascades verified erasure across profile, sessions, OTPs, trips, shares, saved chats, and bookings.
22. **Explain `PUBLIC_READ` vs `COLLAB_INVITE` sharing.** `PUBLIC_READ` opens read-only in any browser with zero login and server-stripped PII; `COLLAB_INVITE` requires login and grants `VIEWER`/`EDITOR` permissions.
23. **How are concurrent edits prevented from overwriting each other?** Optimistic concurrency checking via an integer `version` field (`409 Conflict` if stale) plus a 25-step undo log.
24. **Why keep UI, AI, and Voice languages independent?** Lets a pilgrim navigate English menus while speaking Punjabi and getting Hindi answers.
25. **Difference between STT and TTS?** STT converts spoken microphone audio into draft text (`expo-speech-recognition`); TTS reads replies aloud (`expo-speech`).
26. **Do we store voice recordings or auto-send speech?** **Never.** `persist: false` stores zero raw audio, and transcripts always stay editable in the box until the user taps Send.
27. **What happens if Android mic permission is denied?** Graceful error guidance with retry—and seamless fallback to standard keyboard typing.
28. **What does Playwright RPA actually automate?** A local temporary mock HTML portal (`DEMO — LOCAL MOCK PORTAL`) with human pause/resume confirmation—never live Shrine Board or IRCTC websites.
29. **Why is Redis NOT required on Render right now?** Single-worker execution (`--workers 1`) holds rate-limit counters cleanly in process memory; Redis is needed only when scaling across multiple workers.
30. **What distinguishes verified results from pending items?** Web/Backend sync on Render+Cloudflare and automated suites (`315`/`96`/`239`) are verified; physical Android phone QA on APK `cef3519e` and formal legal/DPO review remain pending.


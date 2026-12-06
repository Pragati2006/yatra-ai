# PHASE 8.8.117 — STAGING INFRASTRUCTURE OWNER PROVISIONING GUIDE

> **Status:** External staging cloud resources have **NOT** been provisioned yet. Do **NOT** copy any production secrets, URIs, keys, or hostnames (`yatra-ai-smap.onrender.com`, `yatra-ai.pages.dev`, `yatra-booking-agent`) into staging configurations. Never paste real credentials into terminal logs, chat, or committed files.

---

## 1. Non-Secret Local Secret Generation (Run Offline Only)

Generate an independent 256-bit cryptographic signing secret locally and paste it directly into the Render Dashboard environment variables:

```powershell
# PowerShell
[Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32)).ToLower()
```

```bash
# Python / macOS / Linux
python -c "import secrets; print(secrets.token_hex(32))"
```

---

## 2. MongoDB Atlas Staging Provisioning Plan (`yatra_ai_staging`)

### Exact Backend Database Variables Inspected in Source (`mongo_db.py`, `agents/mongo_store.py`)
- `PERSISTENCE_BACKEND`: Expected `"mongodb"` in staging (`"sqlite"` raises `RuntimeError`; if `APP_ENV=staging`, `agents/mongo_store.is_mongodb_mode()` also enforces MongoDB and refuses SQLite fallback).
- `MONGO_URI`: Isolated staging connection string (`mongodb+srv://...`). Missing values, template markers (`<`, `>`, `replace_with`, `<username>`, `<password>`), or `/yatra-booking-agent` in the URI path fail closed on startup (`RuntimeError`).
- `MONGO_DB_NAME` (optional alias fallback `MONGODB_DB_NAME`): Must be set to **`yatra_ai_staging`**. `mongo_db.py` rejects `""`, `"yatra-booking-agent"`, `"yatra_ai"`, `"tourism_db"`, `"prod"`, `"production"`, `"live"`, placeholders, and `"your_staging"`.

### Owner Setup Steps
1. Open [MongoDB Atlas](https://cloud.mongodb.com) and select an isolated staging cluster (or a separate M0 free cluster if account quota allows). Do **NOT** copy un-anonymized data from `yatra-booking-agent`.
2. Go to **Security -> Database Access -> Add New Database User**:
   - Create a dedicated staging user (never reuse production DB credentials).
   - Set **Database User Privileges** -> **Specific Privileges** -> Role `readWrite` scoped **strictly** to database **`yatra_ai_staging`**.
   - Confirm this user has zero roles on `yatra-booking-agent`.
3. Go to **Security -> Network Access** -> allow only the outbound IP ranges required by your Render staging service (or scoped temporary testing IP per Render networking rules; avoid permanent open access when dedicated egress IPs exist).
4. Copy the driver connection string, embed the staging user/password directly when pasting into Render `MONGO_URI`, and do **not** include `/yatra-booking-agent` in the URI path.

### Safe Verification Without Exposing `MONGO_URI`
1. **HTTP Readiness Endpoint:**
   `GET https://<your-staging-backend>.onrender.com/api/health/ready`
   Verify HTTP `200`, `status: "ready"`, `dependencies.database: "ready_mongodb"`, and `dependencies.mongodb: "connected"`. *(This endpoint intentionally omits URIs and secrets.)*
2. **Non-Secret Render Shell Verification (proves active DB name is `yatra_ai_staging` without printing `MONGO_URI`):**
   ```bash
   python -c "import mongo_db; print('db_name=', mongo_db.resolve_configured_db_name(), 'available=', mongo_db.is_available())"
   ```
   Expected output: `db_name= yatra_ai_staging available= True`.
3. **Atlas Dashboard Collection Check:** After triggering one staging registration or guest/saved itinerary flow, refresh **Collections -> `yatra_ai_staging`** in Atlas and confirm collections (`auth_users`, `auth_sessions`, etc.) appear inside `yatra_ai_staging` while `yatra-booking-agent` counts remain unchanged.

---

## 3. Render Staging Backend Plan

Create a **brand-new** Web Service on [Render Dashboard](https://dashboard.render.com) connected to `yatra-ai` (`main` branch), named distinctly (e.g., `yatra-ai-staging`). Do **NOT** modify `yatra-ai-smap` and do **NOT** invoke `scripts/start_backend_production.ps1`.

### Runtime & Single-Worker Requirement (`Dockerfile`, `utils/rate_limiter.py`)
- Root `Dockerfile` bakes `APP_ENV=production` and `ENV=production` (`PORT=7860`). Therefore, Render Environment Variables **MUST** explicitly override **both** `APP_ENV=staging` and `ENV=staging`.
- Keep **`--workers 1`** in staging (and do not set `WEB_CONCURRENCY`, `UVICORN_WORKERS`, or `GUNICORN_WORKERS` > `1`) unless a dedicated staging Redis instance is provisioned (`RATE_LIMIT_BACKEND=redis` + `REDIS_URL` / `RATE_LIMIT_REDIS_URL`):
  ```bash
  uvicorn backend.main:app --host 0.0.0.0 --port $PORT --workers 1 --proxy-headers --forwarded-allow-ips='*'
  ```
- Source verification (`backend/main.py` lines 133–143): At module import and FastAPI `lifespan` startup, `validate_production_startup_config()` fails closed with `RuntimeError` if `AUTH_HMAC_SECRET`, `MONGO_URI` / `MONGO_DB_NAME` (`yatra_ai_staging`), or `PUBLIC_FRONTEND_URL` is missing, placeholder, or points to production.

### Render Environment Variables Verified Against Current Source Code

#### Mandatory in Staging
| Variable | Exact Code Consumers | Staging Requirement |
| :--- | :--- | :--- |
| `APP_ENV` | `backend/main.py`, `config.py`, `mongo_db.py`, `agents/auth_service.py`, `agents/mongo_store.py`, `backend/routes/auth.py`, `backend/routes/itineraries.py`, `utils/rate_limiter.py` | Must be `staging` |
| `ENV` | Fallback in all modules above (overrides `Dockerfile` `ENV=production`) | Must be `staging` |
| `ENABLE_DEV_TEST_ENDPOINTS` | `backend/routes/auth.py` | Set `false` (`/api/auth/test/latest-otp` also auto-returns `404` in staging) |
| `PERSISTENCE_BACKEND` | `mongo_db.py`, `agents/mongo_store.py` | Must be `mongodb` (`sqlite` forbidden) |
| `MONGO_URI` | `mongo_db.py` | Isolated staging cluster URI (no placeholders, no `/yatra-booking-agent`) |
| `MONGO_DB_NAME` | `mongo_db.py` (fallback alias `MONGODB_DB_NAME`) | Must be `yatra_ai_staging` |
| `AUTH_HMAC_SECRET` | `agents/auth_service.py` (fallback alias `AUTH_SALT`) | Fresh unique random secret, `>= 32` chars (never dev/prod secret) |
| `PUBLIC_FRONTEND_URL` | `backend/main.py`, `backend/routes/itineraries.py` | Exact staging Pages HTTPS origin (e.g. `https://<staging-pages>.pages.dev`); validated on startup |
| `CORS_ALLOWED_ORIGINS` | `backend/main.py`, `backend/routes/auth.py`, `backend/routes/itineraries.py` | Exact staging Pages HTTPS origin(s), comma-separated; required by browser CORS preflight because staging omits `https://yatra-ai.pages.dev` |
| `COOKIE_SECURE` | `backend/routes/auth.py` (`is_cookie_secure()` also returns `True` in staging mode) | Set `true` |
| `TRUSTED_PROXY_HOPS` | `utils/rate_limiter.py` | Set `1` for Render single reverse-proxy hop |
| `RATE_LIMIT_TRUSTED_PROXY_HOPS` | `utils/rate_limiter.py` (falls back to `TRUSTED_PROXY_HOPS`) | Set `1` |

#### Provider & Compliance Variables (Required for Live OTP, Real LLM & Privacy Metadata)
| Variable | Exact Code Consumers | Behavior When Set vs Omitted |
| :--- | :--- | :--- |
| `EMAIL_PROVIDER` | `agents/auth_service.py` | Must be `brevo` or `smtp` for live OTP; `mock` is blocked in staging (`EMAIL_SERVICE_UNAVAILABLE`); omitted yields `UnconfiguredEmailProvider` |
| `BREVO_API_KEY` | `agents/auth_service.py` | Staging sandbox/restricted Brevo key; placeholder/missing fails closed (`HTTP 503 EMAIL_SERVICE_UNAVAILABLE`) |
| `BREVO_SENDER_EMAIL` | `agents/auth_service.py` (`BREVO_FROM_EMAIL` checked first, then `BREVO_SENDER_EMAIL`, `SMTP_FROM_EMAIL`, `DEFAULT_FROM_EMAIL`) | Verified staging sender address |
| `GROQ_API_KEY` | `agents/central_agent.py`, `agents/availability_agent.py`, `agents/itinerary_editor.py`, `mongodb_agent.py`, `backend/main.py` | Dedicated staging Groq key; when absent, `/api/health/ready` reports `unconfigured_rule_based_fallback` and planner falls back deterministically |
| `GROQ_MODEL` | `agents/central_agent.py`, `agents/itinerary_editor.py`, `agents/availability_agent.py`, `mongodb_agent.py` | Recommended **`openai/gpt-oss-20b`** *(Note: `.env.staging.example` lists `llama-3.3-70b-versatile`, which `central_agent.py` remaps to `openai/gpt-oss-20b` while `itinerary_editor.py` uses `GROQ_MODEL` verbatim — use `openai/gpt-oss-20b` directly)* |
| `PRIVACY_APP_OPERATOR` | `agents/privacy_service.py` | Staging operator label shown on `/api/auth/privacy-policy` |
| `PRIVACY_GRIEVANCE_CONTACT_EMAIL` | `agents/privacy_service.py` | Dedicated test/grievance mailbox (never fabricated personal email) |
| `PRIVACY_GRIEVANCE_CONTACT_PHONE` | `agents/privacy_service.py` | Controlled non-personal staging phone string (optional) |

#### Optional Backend Variables (Not Required at `--workers 1`)
- **Redis / Rate Limiting (`utils/rate_limiter.py`):** `RATE_LIMIT_BACKEND` (default `auto`), `RATE_LIMIT_REDIS_URL`, `REDIS_URL`, `RATE_LIMIT_ENABLED` (default `true`), `RATE_LIMIT_WINDOW_SECONDS`, `RATE_LIMIT_*_PER_MIN`. Redis is **optional** at `--workers 1` and only needed if scaling beyond 1 worker.
- **Database Paths & TTL Overrides:** `DATA_DIR` (Dockerfile defaults `/app/data`), `AUTH_DB_PATH`, `SESSIONS_DB_PATH`, `RETENTION_*`, `PRIVACY_POLICY_VERSION`, `TERMS_OF_SERVICE_VERSION`, `AI_DISCLOSURE_VERSION`, `PRIVACY_GRIEVANCE_OFFICER_TITLE`, `PRIVACY_GRIEVANCE_RESPONSE_TARGET`, `ENFORCE_AI_DISCLOSURE_SERVER`, `AI_CONSENT_TTL_HOURS`, `ACCOUNT_DELETION_RETRY_TTL_SECONDS`.
- **LLM Fallback & Alternate Provider Hooks:** `GROQ_FALLBACK_MODEL` (default `openai/gpt-oss-120b`), `BREVO_FROM_EMAIL`, `BREVO_FROM_NAME`, `BREVO_API_URL`, `BREVO_TIMEOUT_SECONDS`, `SMTP_*`.
- **Optional Live Transit/Accommodation Adapters & Cache:** `SERPAPI_API_KEY`, `HOTEL_API_KEY`, `MAKCORPS_API_KEY`, `FLIGHT_API_KEY`, `AVIATIONSTACK_API_KEY`, `RAILCORE_API_KEY`, `RAILWAY_API_KEY`, `IRCTC_DEV_API_KEY`, `RAPIDAPI_KEY`, `CACHE_TTL_*`, `CACHE_MAX_*`. *(Leave unset unless specifically testing licensed live feeds.)*

### Render Health & Startup Verification Commands
```bash
# 1. Liveness
curl -sS https://<your-staging-backend>.onrender.com/api/health
# 2. Readiness (must return HTTP 200 and ready_mongodb)
curl -sS https://<your-staging-backend>.onrender.com/api/health/ready
# 3. Swagger docs must be disabled (expect HTTP 404)
curl -sS -o /dev/null -w "%{http_code}\n" https://<your-staging-backend>.onrender.com/docs
curl -sS -o /dev/null -w "%{http_code}\n" https://<your-staging-backend>.onrender.com/redoc
```

---

## 4. Cloudflare Pages Staging Frontend Plan

Create a **separate** Cloudflare Pages project (e.g., `yatra-ai-staging`). Do **NOT** modify or deploy to production `yatra-ai`, and do **NOT** commit `frontend/.env.staging`.

### Exact Build & Environment Settings (`frontend/package.json`, `frontend/src/services/api.js`)
- **Framework preset / Root directory:** Vite / `frontend`
- **Build command:** `npm run build -- --mode staging`
- **Build output directory:** `dist`
- **Build Environment Variables:**
  - `VITE_APP_ENV=staging`
  - `VITE_API_URL=https://<your-staging-backend>.onrender.com`
- **Fail-Closed Verification (`frontend/src/services/api.js` lines 187–194, 219–237):** When `MODE=staging` or `VITE_APP_ENV=staging`, `getBuildTimeProdHosts()` excludes `yatra-ai-smap.onrender.com` and `resolveApiConfig()` refuses any fallback to production if `VITE_API_URL` is missing/invalid.

### Critical `_headers` & SPA Routing Step Before Upload (`frontend/public/_headers.staging.example`)
> **Important Code Finding:** `frontend/public/_headers` currently hardcodes `https://yatra-ai-smap.onrender.com` in `img-src` and `connect-src`, so `vite build --mode staging` copies that production `_headers` file into `frontend/dist/_headers`. Moreover, `scripts/deploy_frontend_cloudflare.ps1` targets production (`yatra-ai`).

Before uploading `frontend/dist` to the **staging** Cloudflare Pages project (without modifying committed `frontend/public/_headers`):
1. Build locally in staging mode with `frontend/.env.staging` (untracked/ignored) set to `VITE_APP_ENV=staging` and `VITE_API_URL=https://<your-staging-backend>.onrender.com`.
2. Copy `frontend/public/_headers.staging.example` to `frontend/dist/_headers`, replacing every `<your-yatra-ai-staging-backend>.onrender.com` token with your exact staging Render hostname.
3. Confirm `frontend/dist/_redirects` exists (`/* /index.html 200`) so `/shared/<token>` routes resolve to the SPA.
4. Scan `frontend/dist` before upload to guarantee zero references to `yatra-ai-smap.onrender.com`:
   ```powershell
   Select-String -Path "frontend\dist\*" -Pattern "yatra-ai-smap" -ErrorAction SilentlyContinue
   Get-ChildItem "frontend\dist\assets" -Recurse | Select-String -Pattern "yatra-ai-smap"
   ```
   *(Both must return **zero** matches.)*

---

## 5. Email & AI Provider Isolation

### Email (`BREVO_*` / `SMTP_*`)
- Configure `EMAIL_PROVIDER=brevo` with a **separate** Brevo API key (`BREVO_API_KEY`) and verified staging sender (`BREVO_SENDER_EMAIL` or `BREVO_FROM_EMAIL`), OR an isolated staging SMTP sandbox (`EMAIL_PROVIDER=smtp` + `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM_EMAIL`).
- Restrict staging E2E OTP tests strictly to **owner-controlled test inboxes** (never real external user emails).
- Verified behavior (`agents/auth_service.py` lines 674–702, 1169–1185): missing `EMAIL_PROVIDER`, unreplaced `<...>`/`replace_with` placeholders, or `EMAIL_PROVIDER=mock` fail closed (`HTTP 503 EMAIL_SERVICE_UNAVAILABLE`) without falling back to dev mock OTP dispatch or exposing `/api/auth/test/latest-otp` (`404`).

### Groq (`GROQ_API_KEY`, `GROQ_MODEL`, `GROQ_FALLBACK_MODEL`)
- Issue a separate rate/quota-capped Groq API key for staging (`GROQ_API_KEY`) and set `GROQ_MODEL=openai/gpt-oss-20b`.
- Controlled testing only; monitor staging token consumption separately.
- Missing `GROQ_API_KEY` is handled safely: `/api/health/ready` reports `llm_provider: "unconfigured_rule_based_fallback"`, and planning endpoints fall back cleanly to deterministic rule-based responses without throwing `500` errors. Distinguish live LLM responses from rule-based fallback output in test notes.

---

## 6. EAS Staging Configuration Review (`android/eas.json`, `android/app.config.js`, `android/app.json`)

- **Verified Packaging Identity:** `com.yatra.ai`, Expo SDK `~58.1.1` (`58.0.0`), React Native `0.88.1`, EAS Project ID `0642e0c7-ec1a-4c32-851e-00ec5ef72684`.
- **Verified `build.staging` Profile (`android/eas.json`):** `distribution: "internal"`, `android.buildType: "apk"`, `env.EXPO_PUBLIC_APP_ENV: "staging"`.
- **Verified `android/app.config.js` Isolation:** When `EXPO_PUBLIC_APP_ENV=staging`, `app.config.js` injects `extra.appEnv: "staging"` and **strips** `extra.apiUrl` unless `EXPO_PUBLIC_API_URL` is a valid non-production `https://` URL (rejecting `yatra-ai-smap.onrender.com`, `http://`, localhost, wildcards, placeholders, and non-443 ports). Production (`android/app.json` + `eas.json` `build.production`) stays completely untouched.
- **Important `eas.json` Env Precedence Note:** `android/eas.json` line 26 currently specifies `"EXPO_PUBLIC_API_URL": ""` inside `build.staging.env`. Depending on your installed `eas-cli` version, an explicit `""` in `eas.json` can override an EAS dashboard environment variable for the same key. Before authorizing a staging build in a later phase, verify the resolved config via EAS or set the staging `EXPO_PUBLIC_API_URL` cleanly via `--environment staging` / updating the staging profile value only for the verified staging backend URL.

### Exact Account-Owner Commands (Run Later After Provisioning & Authorization — DO NOT RUN NOW)
```powershell
cd "c:\Users\praga\OneDrive\Documents\Minor Project\yatra-ai\android"

# 1. Verify local dynamic Expo manifest resolution cleanly strips production URL when unset vs valid staging URL
$env:EXPO_NO_TELEMETRY="1"
$env:EXPO_PUBLIC_APP_ENV="staging"
$env:EXPO_PUBLIC_API_URL="https://<your-staging-backend>.onrender.com"
npx expo config --type public

# 2. Authenticate and register EXPO_PUBLIC_API_URL in EAS staging environment (interactive prompt avoids shell history secret exposure)
npx eas-cli login
npx eas-cli env:create --environment staging --name EXPO_PUBLIC_API_URL --value "https://<your-staging-backend>.onrender.com" --visibility plaintext

# 3. Build internal staging APK only after Phase 8.8.113 staging E2E passes
npx eas-cli build --platform android --profile staging
```

---

## 7. Ordered Owner Provisioning Checklist (A–G)

| Step | Resource | What to Create & Why | Required Variables | Forbidden Prod Resources | Safe Verification & Non-Secret Evidence | Blocked If Missing |
| :---: | :--- | :--- | :--- | :--- | :--- | :--- |
| **A** | **MongoDB Atlas (`yatra_ai_staging`)** | Dedicated staging DB & least-privilege `readWrite` user on `yatra_ai_staging`; isolates auth, trips, shares, consents | `PERSISTENCE_BACKEND=mongodb`, `MONGO_URI`, `MONGO_DB_NAME=yatra_ai_staging` | `yatra-booking-agent`, prod DB user/URI | Non-secret Render Shell print of `resolve_configured_db_name()` + Atlas screenshot showing `yatra_ai_staging` collections (URI masked) | Backend startup (`RuntimeError`), live auth, DB persistence |
| **B** | **Render Staging Web Service** | Isolated `yatra-ai-staging` Python/Docker service (`--workers 1`) hosting API | `APP_ENV=staging`, `ENV=staging`, `ENABLE_DEV_TEST_ENDPOINTS=false`, `AUTH_HMAC_SECRET`, `CORS_ALLOWED_ORIGINS`, `PUBLIC_FRONTEND_URL`, `COOKIE_SECURE=true`, `TRUSTED_PROXY_HOPS=1`, `RATE_LIMIT_TRUSTED_PROXY_HOPS=1` | `yatra-ai-smap.onrender.com`, prod `AUTH_HMAC_SECRET`, `start_backend_production.ps1` | HTTP `200` on `/api/health/ready`, HTTP `404` on `/docs` & `/redoc`, Render service URL & commit SHA | All live E2E (`C01`–`C20`, `S1`–`S12`), Web & APK staging tests |
| **C** | **Cloudflare Pages Staging** | Separate `yatra-ai-staging` Pages project built `--mode staging` with staging `_headers` CSP | `VITE_APP_ENV=staging`, `VITE_API_URL` + substituted `_headers` | `yatra-ai.pages.dev`, prod CSP referencing `yatra-ai-smap.onrender.com` | Browser DevTools network tab showing API calls exclusively to staging Render URL + strict CSP response header | Live web staging E2E & `/shared/<token>` public share verification |
| **D** | **Brevo / SMTP Staging Email** | Dedicated staging Brevo key + verified sender (or isolated SMTP sandbox) using test-only recipient accounts | `EMAIL_PROVIDER=brevo`, `BREVO_API_KEY`, `BREVO_SENDER_EMAIL` (or `SMTP_*`) | Prod email keys, real user email addresses | `/api/health/ready` shows `email_provider: "ready_brevo"` (or `"ready_smtp"`) + OTP received by controlled test inbox | Live registration, OTP verify, login & passwordless session tests |
| **E** | **Groq Staging Key** | Separate quota-limited Groq API key for staging AI generation | `GROQ_API_KEY`, `GROQ_MODEL=openai/gpt-oss-20b` | Prod Groq API key | `/api/health/ready` shows `llm_provider: "configured"` + live chat itinerary returns structured AI output | Live Groq AI planning verification (falls back deterministically only) |
| **F** | **EAS Staging Env & Build Config** | `EXPO_PUBLIC_API_URL` set for EAS `staging` environment (never built yet) | `EXPO_PUBLIC_APP_ENV=staging`, `EXPO_PUBLIC_API_URL` | `build.production`, `build.preview`, `yatra-ai-smap.onrender.com` | Output of `npx expo config --type public` showing `extra.appEnv: "staging"` & staging `extra.apiUrl` only | Phase 8.8.115 staging APK build & Phase 8.8.114 physical Android QA |
| **G** | **Grievance, Operator & Legal Prerequisites** | Official non-personal grievance desk mailbox/phone & formal DPO/legal sign-off on Policy/Terms/AI disclosure & retention TTLs | `PRIVACY_APP_OPERATOR`, `PRIVACY_GRIEVANCE_CONTACT_EMAIL`, `PRIVACY_GRIEVANCE_CONTACT_PHONE` | Placeholder or fabricated personal email/phone | `GET /api/auth/privacy-policy` shows `grievance_contact.configured: true` + written legal sign-off record | Public release clearance (`PUBLIC RELEASE: NOT READY`) |


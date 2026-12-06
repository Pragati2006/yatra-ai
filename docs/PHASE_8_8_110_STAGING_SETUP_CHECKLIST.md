# PHASE 8.8.110 — STAGING INFRASTRUCTURE SETUP CHECKLIST & TEST PLAN

> **Status:** External staging infrastructure has **NOT** been provisioned yet. Every live staging test and physical Android QA item below remains **`NOT EXECUTED`** until the account owner manually provisions isolated resources using this guide.
>
> **Strict Isolation Rule:** Never point staging at production Render (`https://yatra-ai-smap.onrender.com`), production Cloudflare Pages (`https://yatra-ai.pages.dev`), production MongoDB database (`yatra-booking-agent`), or production secrets. Never commit `.env.staging`, `frontend/.env.staging`, or `android/.env.staging`.

---

## 1. Information the Account Owner Must Supply Before Live Testing

Before provisioning or testing staging, confirm and collect the following values outside Git:

- [ ] **Staging Hosting Identifiers:** Chosen Render staging web service name/URL (`https://<staging-backend>.onrender.com`) and Cloudflare Pages staging project name/URL (`https://<staging-pages>.pages.dev`).
- [ ] **Isolated MongoDB Atlas Staging URI:** Connection string (`MONGO_URI`) and dedicated database `yatra_ai_staging` using a least-privilege database user.
- [ ] **Independent Cryptographic Secret:** Fresh 256-bit `AUTH_HMAC_SECRET` (>= 32 chars, never reused from dev/prod).
- [ ] **Dedicated AI & Email Sandbox Keys:** Separate staging `GROQ_API_KEY` (with quota limit) and staging sandbox email credentials (`BREVO_API_KEY` + verified `BREVO_SENDER_EMAIL`, or `SMTP_*`).
- [ ] **Official Operator & Grievance Officer Metadata:**
  - `PRIVACY_APP_OPERATOR`
  - `PRIVACY_GRIEVANCE_CONTACT_EMAIL`
  - `PRIVACY_GRIEVANCE_CONTACT_PHONE`
  *(Note: Draft Privacy Policy and Terms served by `agents/privacy_service.py` still require formal legal/DPO sign-off before public release.)*
- [ ] **Multi-Worker Scaling Decision:** Confirm single worker (`--workers 1`) at free tier OR provision an isolated Redis URL (`REDIS_URL`, `RATE_LIMIT_REDIS_URL`, `RATE_LIMIT_BACKEND=redis`) before increasing worker count.

---

## 2. Generating Independent Secrets Safely (Local Terminal Only)

Generate a fresh 256-bit hex secret locally and paste it directly into the Render Dashboard environment variables (do not save secrets into committed files or terminal logs shared publicly):

```powershell
# PowerShell
[Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32)).ToLower()
```

```bash
# Python / macOS / Linux
python -c "import secrets; print(secrets.token_hex(32))"
```

---

## 3. Resource-by-Resource Account-Owner Actions (Part A)

### A. MongoDB Atlas — Isolated Staging Database (`yatra_ai_staging`)
- **Objective:** Isolate all staging users, sessions, consent logs, shared itineraries, and OTP records from production `yatra-booking-agent`.
- **Dashboard Navigation & Steps:**
  1. Sign in to [MongoDB Atlas](https://cloud.mongodb.com).
  2. Open **Database** -> select a free/dedicated staging cluster (or create a separate free M0 staging cluster if quota permits; no paid cluster is required unless your account exceeds free M0 cluster limits).
  3. Navigate to **Security -> Database Access** -> **Add New Database User**:
     - Authentication method: Password (auto-generated high-entropy password).
     - Database User Privileges -> **Specific Privileges** -> `readWrite` scoped **only** to database **`yatra_ai_staging`**.
     - Verify this user has **zero access** to `yatra-booking-agent`.
  4. Navigate to **Security -> Network Access** -> allow Render staging outbound IPs (or scoped staging access list per Render networking guidance).
  5. Copy the driver connection string (`mongodb+srv://...`) and replace `<username>` / `<password>` cleanly when entering `MONGO_URI` in Render staging secrets (or paste into Render Dashboard directly).
- **Mandatory Staging Values:**
  - `PERSISTENCE_BACKEND=mongodb`
  - `MONGO_DB_NAME=yatra_ai_staging`
  - `MONGO_URI` must **not** include `/yatra-booking-agent` in the URI path.
- **Verification:** Local `mongo_db.validate_staging_database_config()` and `mongo_store.is_mongodb_mode()` fail closed (`RuntimeError`) if `PERSISTENCE_BACKEND=sqlite` is set or `yatra-booking-agent` appears in `MONGO_DB_NAME` / `MONGO_URI`.

---

### B. Render — Separate Staging Web Service
- **Important Caution:** Root `Dockerfile` sets build-time defaults `APP_ENV=production` and `ENV=production`, and `scripts/start_backend_production.ps1` forces `APP_ENV=production`. **Do NOT run `scripts/start_backend_production.ps1` for staging**, and always override `APP_ENV=staging` and `ENV=staging` in Render's runtime Environment Variables.
- **Dashboard Navigation & Steps:**
  1. Sign in to [Render Dashboard](https://dashboard.render.com).
  2. Click **New + -> Web Service** and connect the `yatra-ai` repository (`main` branch), using a distinct service name (e.g., `yatra-ai-staging`, never `yatra-ai-smap`).
  3. Select Free/Starter web instance (note: free-tier instances sleep on inactivity; paid plans are not required for initial functional verification, subject to Render's current plan availability).
  4. Configure **Runtime / Start Command**:
     - If Docker runtime (`Dockerfile`): confirm Environment Variables override `APP_ENV=staging` and `ENV=staging`.
     - If native Python runtime: Build Command `pip install -r requirements.txt`; Start Command:
       ```bash
       uvicorn backend.main:app --host 0.0.0.0 --port $PORT --workers 1 --proxy-headers --forwarded-allow-ips='*'
       ```
  5. Under **Environment -> Environment Variables**, enter (from `.env.staging.example`, replacing placeholders with isolated staging values):
     - Runtime & Isolation: `APP_ENV=staging`, `ENV=staging`, `ENABLE_DEV_TEST_ENDPOINTS=false`
     - Persistence: `PERSISTENCE_BACKEND=mongodb`, `MONGO_URI=<staging URI>`, `MONGO_DB_NAME=yatra_ai_staging`
     - Signing Secret: `AUTH_HMAC_SECRET=<unique 64-char hex secret>`
     - Origins & Proxy: `PUBLIC_FRONTEND_URL=https://<staging-pages-project>.pages.dev` (**mandatory on startup** — fail-closed validator rejects missing, placeholder, HTTP, localhost, wildcard, or production `yatra-ai.pages.dev` URLs), `CORS_ALLOWED_ORIGINS=https://<staging-pages-project>.pages.dev`, `COOKIE_SECURE=true`, `TRUSTED_PROXY_HOPS=1`, `RATE_LIMIT_TRUSTED_PROXY_HOPS=1`
     - AI & Email: `GROQ_API_KEY=<staging key>`, `GROQ_MODEL=openai/gpt-oss-20b`, `EMAIL_PROVIDER=brevo` (explicitly required: `'brevo'` or `'smtp'`; missing/unsupported providers or placeholder credentials fail closed without falling back), `BREVO_API_KEY=<staging sandbox key>`, `BREVO_SENDER_EMAIL=<verified staging sender>` (or `SMTP_*` sandbox excluding `sandbox.smtp.example.org` / `<...>` placeholders)
     - Privacy Metadata: `PRIVACY_APP_OPERATOR`, `PRIVACY_GRIEVANCE_CONTACT_EMAIL`, `PRIVACY_GRIEVANCE_CONTACT_PHONE`
- **Verification Checklist:**
  - `/docs` and `/redoc` return `404` (`is_strict_deployed=True`).
  - `GET /api/health/ready` confirms MongoDB connection cleanly.
  - `PUBLIC_FRONTEND_URL` is explicitly set so Android-generated `PUBLIC_READ` share URLs point to `https://<staging-pages-project>.pages.dev/shared/<token>` (not `yatra-ai.pages.dev`).

---

### C. Cloudflare Pages — Separate Staging Web Project
- **Script Safety Warning:** Existing `scripts/deploy_frontend_cloudflare.ps1` defaults `$ProjectName = "yatra-ai"` (production!), runs `npm run build` without `--mode staging`, and does not swap `_headers.staging.example`. **Do NOT use `scripts/deploy_frontend_cloudflare.ps1` for staging deploys.**
- **Dashboard Navigation & Manual Staging Steps:**
  1. Sign in to [Cloudflare Dashboard](https://dash.cloudflare.com) -> **Workers & Pages -> Create -> Pages -> Upload assets** (or separate staging Git project).
  2. Name the project explicitly for staging (e.g., `yatra-ai-staging`, **never** `yatra-ai`).
  3. On your local workstation, copy `frontend/.env.staging.example` to `frontend/.env.staging` (gitignored) and set:
     - `VITE_APP_ENV=staging`
     - `VITE_API_URL=https://<staging-backend>.onrender.com`
  4. Prepare the staging headers file from `frontend/public/_headers.staging.example`, replacing `<your-yatra-ai-staging-backend>.onrender.com` with your exact staging Render hostname (no wildcards `*` or `*.onrender.com`, no `yatra-ai-smap.onrender.com`).
  5. Build and verify locally before upload:
     ```powershell
     npm --prefix frontend run build -- --mode staging
     Copy-Item <path-to-edited-staging-headers> frontend\dist\_headers -Force
     # Verify ZERO production backend URL references inside built staging assets:
     Select-String -Path "frontend\dist\assets\*.js","frontend\dist\_headers" -Pattern "yatra-ai-smap\.onrender\.com"
     ```
     Ensure the `Select-String` check returns **0 matches**, then upload `frontend/dist` directly to the staging Pages project (`npx wrangler pages deploy frontend/dist --project-name <your-staging-pages-project>` or via Dashboard Direct Upload).

---

### D. Groq Cloud — Independent Staging API Key
- **Steps:**
  1. Sign in to [Groq Console](https://console.groq.com/keys).
  2. Create a dedicated API key labeled `yatra-ai-staging` separate from any production/dev key.
  3. Apply a conservative usage/spend limit if available on your Groq tier to protect production quota.
  4. Enter the key only into Render staging `GROQ_API_KEY`.

---

### E. Email OTP Provider — Brevo / SMTP Sandbox
- **Steps (Brevo Recommended on Render):**
  1. Sign in to [Brevo](https://app.brevo.com) -> **SMTP & API -> API Keys -> Generate a new API key** dedicated to staging.
  2. Ensure `BREVO_SENDER_EMAIL` uses an authenticated sender/domain accepted by your Brevo account.
  3. Alternatively configure sandbox SMTP (`EMAIL_PROVIDER=smtp` + `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM_EMAIL`) using a non-production test inbox service (e.g., Mailtrap/sandbox SMTP) so real devotee addresses are never emailed during QA.
  4. Confirm `GET /api/auth/email-status` on staging reports `"configured": true` after deployment without disclosing keys.

---

### F. Privacy & Grievance Contact Configuration
- `PRIVACY_APP_OPERATOR`: Legal/academic operator name responsible for staging tests.
- `PRIVACY_GRIEVANCE_CONTACT_EMAIL`: Verified monitored grievance/DPO test inbox (do not invent fake addresses in production/staging).
- `PRIVACY_GRIEVANCE_CONTACT_PHONE`: Verified grievance contact number supplied by the owner.
- **Legal Blocker:** Privacy Policy and Terms served by `agents/privacy_service.py` remain draft technical implementations pending formal legal/DPO review.

---

### G. Optional Redis (Multi-Worker Rate Limiting)
- **Single-Worker Rule (Zero Extra Cost):** Keep Render staging at `--workers 1` so in-memory sliding-window rate limits in `utils/rate_limiter.py` remain consistent without Redis.
- **When Redis Becomes Necessary:** If scaling Render staging or production beyond 1 worker (`--workers > 1`), provision an isolated staging Redis instance and set `REDIS_URL`, `RATE_LIMIT_REDIS_URL`, and `RATE_LIMIT_BACKEND=redis` so OTP/chat rate-limit counters stay synchronized across worker processes.

---

### H. Android EAS Staging Profile (`android/eas.json`)
- Verified locally in `android/eas.json`: `"staging"` profile sets `"EXPO_PUBLIC_APP_ENV": "staging"` and `"EXPO_PUBLIC_API_URL": ""` with `"buildType": "apk"`.
- Verified locally in `android/src/utils/urlValidator.js`: `isApprovedHost(..., { isStaging: true })` explicitly rejects `yatra-ai-smap.onrender.com`, rejects private IPs/localhost, rejects wildcards, and fails closed unless an explicit HTTPS staging host is provided.
- **Manual Setup When Ready:**
  1. Copy `android/.env.staging.example` to `android/.env.staging` (gitignored) or configure `EXPO_PUBLIC_API_URL` as an EAS Secret for the `staging` environment in [Expo Dashboard](https://expo.dev) (`0642e0c7-ec1a-4c32-851e-00ec5ef72684`).
  2. Build staging APK only after backend & web staging health checks pass: `eas build --platform android --profile staging` (free EAS tier quota applies; **not executed in Phase 8.8.110**).

---

## 4. Environment Variable Inventory (Part B — Names Only)

- **Backend Staging (`Render`):** `APP_ENV`, `ENV`, `ENABLE_DEV_TEST_ENDPOINTS`, `PERSISTENCE_BACKEND`, `MONGO_URI`, `MONGO_DB_NAME`, `DATA_DIR`, `AUTH_DB_PATH`, `SESSIONS_DB_PATH`, `AUTH_HMAC_SECRET`, `PUBLIC_FRONTEND_URL`, `CORS_ALLOWED_ORIGINS`, `COOKIE_SECURE`, `TRUSTED_PROXY_HOPS`, `RATE_LIMIT_TRUSTED_PROXY_HOPS`, `REDIS_URL`, `RATE_LIMIT_REDIS_URL`, `RATE_LIMIT_BACKEND`, `GROQ_API_KEY`, `GROQ_MODEL`, `GROQ_FALLBACK_MODEL`, `EMAIL_PROVIDER`, `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM_EMAIL`, `PRIVACY_APP_OPERATOR`, `PRIVACY_GRIEVANCE_CONTACT_EMAIL`, `PRIVACY_GRIEVANCE_CONTACT_PHONE`.
- **Web Staging (`Cloudflare Pages`):** `VITE_APP_ENV`, `VITE_API_URL`.
- **Android Staging (`Expo EAS`):** `EXPO_PUBLIC_APP_ENV`, `EXPO_PUBLIC_API_URL`.

---

## 4B. Safe Local Configuration Validation (Part C — Offline Checks)

Run locally before provisioning or deploying (uses synthetic config and mocks only):

```powershell
# Backend staging safety, email isolation & sharing suites
$env:PERSISTENCE_BACKEND="sqlite"
python -u -m unittest tests.test_phase8_8_107_staging_isolation tests.test_phase8_8_111_staging_safety_hardening tests.test_itinerary_sharing_public_e2e tests.test_phase8_8_58_itinerary_collab tests.test_brevo_otp_email_provider -v

# Web staging isolation & public sharing suites
cd frontend
node --test src/__tests__/phase8_8_107_staging_isolation.test.mjs src/__tests__/itinerary_public_sharing.test.mjs

# Android staging isolation & public sharing suites
cd ..\android
node --test src/__tests__/phase8_8_107_staging_isolation.test.mjs src/__tests__/itinerary_public_sharing.test.mjs
```

### Non-Destructive Live Connectivity Checks (Run Only After Owner Provisions Staging)

Replace `<staging-backend-host>` and `<staging-pages-host>` with your actual staging hostnames. These read-only checks perform zero user registrations, zero OTP emails, zero bookings, and zero database writes:

```powershell
$StgApi = "https://<staging-backend-host>.onrender.com"
$StgWeb = "https://<staging-pages-host>.pages.dev"

# 1. Backend liveness & readiness (verifies MongoDB staging DB connectivity + auth/email readiness)
Invoke-RestMethod -Uri "$StgApi/api/health" -Method GET
Invoke-RestMethod -Uri "$StgApi/api/health/ready" -Method GET

# 2. Safe email provider diagnostics (discloses ZERO keys/secrets) & privacy metadata
Invoke-RestMethod -Uri "$StgApi/api/auth/email-status" -Method GET
Invoke-RestMethod -Uri "$StgApi/api/auth/privacy-policy" -Method GET

# 3. Verify staging backend disabled dev endpoints/docs (expect HTTP 404)
try { Invoke-WebRequest -Uri "$StgApi/docs" -Method GET -UseBasicParsing } catch { $_.Exception.Response.StatusCode.value__ }

# 4. Verify staging CORS allows ONLY your staging frontend and rejects production origin
Invoke-WebRequest -Uri "$StgApi/api/health" -Headers @{ Origin = $StgWeb } -UseBasicParsing
Invoke-WebRequest -Uri "$StgApi/api/health" -Headers @{ Origin = "https://yatra-ai.pages.dev" } -UseBasicParsing

# 5. Verify staging frontend serves SPA + /shared/<token> clean fail-closed check (expect 403 on bogus token)
Invoke-WebRequest -Uri "$StgWeb/" -UseBasicParsing | Select-Object StatusCode
try { Invoke-WebRequest -Uri "$StgApi/api/itineraries/shared/staging-probe-invalid" -UseBasicParsing } catch { $_.Exception.Response.StatusCode.value__ }
```

*(For MongoDB Atlas database identity confirmation: inspect `MONGO_DB_NAME=yatra_ai_staging` directly in Render Dashboard -> Environment -> verify `/api/health/ready` reports `"database": "ready_mongodb"`, `"mongodb": "connected"`, and verify the staging Render service logs show no `yatra-booking-agent` references.)*

---

## 5. Staging Verification Matrix (Part D & Part E — ALL `NOT EXECUTED`)

### A. Core 20-Scenario Live Staging Matrix (Carried from Phase 8.8.108)

| # | Live Staging Scenario | Status | Prerequisite Blocker |
| :---: | :--- | :---: | :--- |
| 1 | Registration with 18+ age & policy consent gates | **NOT EXECUTED** | Staging Render + Atlas DB unprovisioned |
| 2 | Live sandbox Email OTP dispatch & rate/attempt limits | **NOT EXECUTED** | Staging Brevo/SMTP sandbox unprovisioned |
| 3 | Login, logout & cross-store session revocation | **NOT EXECUTED** | Staging Render + Atlas unprovisioned |
| 4 | Session restoration & expiry handling | **NOT EXECUTED** | Live staging frontend/backend unprovisioned |
| 5 | Guest session access (`X-Guest-Session-Token`) | **NOT EXECUTED** | Staging Render unprovisioned |
| 6 | Guest itinerary generation & Before/After edit preview | **NOT EXECUTED** | Staging Render + Groq key unprovisioned |
| 7 | Authenticated itinerary saving & Save login gate | **NOT EXECUTED** | Staging Atlas DB unprovisioned |
| 8 | Collaborator sharing & RBAC (`OWNER`/`EDITOR`/`VIEWER`) | **NOT EXECUTED** | Staging Atlas DB unprovisioned |
| 9 | Sightseeing editing & persistence across reloads | **NOT EXECUTED** | Live staging UI/API unprovisioned |
| 10 | Booking handoff & pilgrim roster sizing | **NOT EXECUTED** | Live staging UI/API unprovisioned |
| 11 | Pilgrim details & Flexible-Dates booking flow | **NOT EXECUTED** | Live staging API unprovisioned |
| 12 | PDF pass export & client fallback generator | **NOT EXECUTED** | Live staging download endpoint unprovisioned |
| 13 | Multilingual AI responses (`en`/`hi`/`ur`/`pa`) | **NOT EXECUTED** | Staging Groq key unprovisioned |
| 14 | Independent UI / AI / TTS locale behavior | **NOT EXECUTED** | Live staging web/mobile QA unprovisioned |
| 15 | Accommodation & regional sightseeing discovery | **NOT EXECUTED** | Live staging API unprovisioned |
| 16 | Flight, train & bus info + graceful fallback notices | **NOT EXECUTED** | Live staging API unprovisioned |
| 17 | Consent & privacy (`X-AI-Consent-Token`) enforcement | **NOT EXECUTED** | Live staging API + DPO contact unprovisioned |
| 18 | Account deletion & cross-store purge (`DELETE MY ACCOUNT`) | **NOT EXECUTED** | Staging Atlas DB unprovisioned |
| 19 | Session ownership, CSRF & CORS origin enforcement | **NOT EXECUTED** | Live CF Pages + Render edge unprovisioned |
| 20 | MongoDB staging persistence (`yatra_ai_staging`) & TTL retention | **NOT EXECUTED** | Isolated staging Atlas DB unprovisioned |

### B. Dedicated Public Itinerary Sharing Live Matrix (12 Scenarios — Phase 8.8.110)

| # | Public Itinerary Sharing Verification Scenario | Status | Verification Criteria Once Staging Is Live |
| :---: | :--- | :---: | :--- |
| S1 | Owner creates `PUBLIC_READ` share link | **NOT EXECUTED** | Owner receives `<staging-pages>/shared/<token>` URL (`role=VIEWER`, `access_mode=PUBLIC_READ`) |
| S2 | Recipient opens link in desktop browser without login | **NOT EXECUTED** | Incognito desktop browser renders itinerary directly with zero `AuthModal` or session cookie |
| S3 | Recipient opens link on mobile browser without Android app | **NOT EXECUTED** | Mobile browser renders responsive `SharedItineraryView` with zero app-install requirement or horizontal overflow |
| S4 | Permitted itinerary information displays accurately | **NOT EXECUTED** | Destination(s), dates, duration, travel summary, sightseeing places, and day-wise schedule all render |
| S5 | Strict sanitization of private/sensitive data | **NOT EXECUTED** | Network response & DOM contain zero `chat_history`, `booking_refs`, `pilgrims`, emails, phones, internal IDs, or tokens |
| S6 | `COLLAB_INVITE` cannot be viewed anonymously via public endpoint | **NOT EXECUTED** | `GET /api/itineraries/shared/<collab_token>` fails closed with HTTP `403` |
| S7 | `PUBLIC_READ` token cannot be accepted as collaborator invite | **NOT EXECUTED** | `POST /api/itineraries/invites/accept` with public token returns HTTP `403` even when authenticated |
| S8 | Link revocation takes effect immediately | **NOT EXECUTED** | Revoking share returns HTTP `200`, and immediate browser reload shows HTTP `410` inactive message |
| S9 | Expired public links are rejected cleanly | **NOT EXECUTED** | Past `expires_at` link returns HTTP `410` with safe error UI |
| S10 | Invalid or malformed tokens are rejected cleanly | **NOT EXECUTED** | Random/tampered `/shared/<bad_token>` returns HTTP `403` error UI |
| S11 | Public link remains strictly read-only | **NOT EXECUTED** | Anonymous visitor has zero edit/delete controls and API refuses mutations without auth |
| S12 | Existing guest itinerary drafts remain unaffected | **NOT EXECUTED** | Guest visitor with active `yatra_guest_itinerary_session` opens `/shared/<token>`, returns to planner, and retains draft intact |

### C. Physical Android Hardware QA Plan (Part E — 14 Items, ALL `NOT EXECUTED`)
Requires staging EAS APK build (`eas build --platform android --profile staging`) and physical Android test hardware covering: (1) fresh install, (2) cold startup & staging URL policy, (3) OTP login/logout, (4) guest session & save/share prompts, (5) itinerary generation + AI consent modal, (6) itinerary/sightseeing edits & sharing, (7) booking handoff + flexible dates, (8) native PDF export & Android Share sheet, (9) EN/HI/UR(RTL)/PA locale switching, (10) TTS locale & cancellation, (11) keyboard/safe-area insets, (12) drawer & hardware Back navigation, (13) SecureStore session restoration, and (14) offline/airplane-mode graceful degradation.

---

## 6. Legal & Release Readiness Blockers (Part F)

1. **Legal / DPO Review Pending:** Privacy Policy and Terms texts served by `agents/privacy_service.py` are technical drafts requiring formal legal/DPO approval before public launch.
2. **Official Grievance Contact Required:** `PRIVACY_APP_OPERATOR`, `PRIVACY_GRIEVANCE_CONTACT_EMAIL`, and `PRIVACY_GRIEVANCE_CONTACT_PHONE` must be supplied and verified by the project owner.
3. **No License Selected:** No root `LICENSE` file exists; legal/academic licensing terms must be confirmed before open-source distribution.
4. **Live Staging Verification Pending:** All 20 core + 12 public-sharing staging tests remain `NOT EXECUTED`.
5. **Physical Android QA Pending:** All 14 physical-device Android QA checks remain `NOT EXECUTED`.


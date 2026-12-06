# PHASE 8.8.117 — STAGING READINESS AUDIT & OWNER HANDOFF REPORT

## 1. Mandatory Status Summary

```text
LOCAL CONFIGURATION: VERIFIED (with 4 documented config/tooling findings below)
STAGING INFRASTRUCTURE: PROVISIONING REQUIRED
LIVE STAGING E2E: BLOCKED UNTIL PROVISIONED
STAGING APK: NOT BUILT
PHYSICAL DEVICE QA: NOT EXECUTED
PUBLIC RELEASE: NOT READY
```

*(Zero cloud deployments, zero EAS builds, zero MongoDB production connections, zero real OTP emails, and zero commits or pushes occurred in Phase 8.8.117. `yatra-booking-agent` was never opened, inspected, or modified.)*

---

## 2. Classification Matrix (Strict Separation of Evidence)

| Classification | Scope Covered |
| :--- | :--- |
| **Verified Locally** | Source code & unit regression checks inspected/executed across `backend/main.py`, `mongo_db.py`, `config.py`, `agents/auth_service.py`, `agents/mongo_store.py`, `agents/central_agent.py`, `agents/itinerary_editor.py`, `agents/privacy_service.py`, `backend/routes/auth.py`, `backend/routes/itineraries.py`, `utils/rate_limiter.py`, `frontend/src/services/api.js`, `frontend/public/_headers*`, `android/app.config.js`, `android/app.json`, `android/eas.json`, `android/src/services/api.js`, `android/package.json`. Previous Phase 8.8.116 suites passed (`315` backend pass / `0` fail / `1` expected offline Atlas skip; `96/96` web pass + `vite build` pass + `oxlint` `0` errors / `41` warnings; `232/232` Android unit tests pass). |
| **Not Verified** | End-to-end network roundtrips against real MongoDB Atlas `yatra_ai_staging`, Render staging runtime, Cloudflare Pages staging edge CSP, Brevo sandbox SMTP/HTTPS delivery, staging Groq LLM latency/quotas, and `android` `npm run lint` (missing `oxlint` devDependency). |
| **Blocked by Missing External Resources** | `.env.staging`, `frontend/.env.staging`, `android/.env.staging` (`Test-Path` -> `False`), Render staging URL, Cloudflare Pages staging URL, Atlas `yatra_ai_staging` cluster/user, staging Brevo & Groq keys, EAS `staging` `EXPO_PUBLIC_API_URL`. |
| **Requires Account-Owner Action** | Steps `A`–`F` in [PHASE_8_8_117_STAGING_OWNER_PROVISIONING_GUIDE.md](file:///c:/Users/praga/OneDrive/Documents/Minor%20Project/yatra-ai/docs/PHASE_8_8_117_STAGING_OWNER_PROVISIONING_GUIDE.md) (Atlas DB/user, Render service, CF Pages site, Brevo/Groq keys, EAS env + staging APK authorization). |
| **Requires Physical-Device Testing** | All `24` checks (`AD-01`–`AD-24`) in [PHASE_8_8_117_STAGING_ACCEPTANCE_MATRIX.md](file:///c:/Users/praga/OneDrive/Documents/Minor%20Project/yatra-ai/docs/PHASE_8_8_117_STAGING_ACCEPTANCE_MATRIX.md) (APK install, `SecureStore`, `RECORD_AUDIO` mic, EN/HI/UR/PA TTS pronunciation & no-English-fallback error handling, Urdu RTL alignment, soft IME keyboard/safe areas). |
| **Requires Legal Review** | Formal Data Protection Officer / legal review of Privacy Policy, Terms of Service, External AI Disclosure wording, statutory retention TTLs, and verified permanent operator + grievance contact configuration (`Step G`). |

---

## 3. Repository Reconciliation & Configuration Audit (12 Mandatory Domains)

Verified directly against current source code on **`main` @ `b437c19d1d8db28b846ecccb33e750b7f5c5fd3c`**:

| # | Audit Domain | Code Verification Result | Source Evidence |
| :---: | :--- | :---: | :--- |
| 1 | **Backend staging startup validation** | **VERIFIED** | `backend/main.py` (`validate_production_startup_config()` runs at import & `lifespan`, verifying `AUTH_HMAC_SECRET`, `validate_staging_database_config()`, and `validate_staging_public_frontend_url()`; `/docs`, `/redoc`, `/openapi.json` disabled when strict deployed) |
| 2 | **MongoDB production database rejection** | **VERIFIED** | `mongo_db.py` & `agents/mongo_store.py` (`PERSISTENCE_BACKEND=sqlite` raises `RuntimeError` in staging; rejects empty/`<`/`>`/`replace_with` `MONGO_URI` and rejects `yatra-booking-agent` in `MONGO_DB_NAME` and URI paths) |
| 3 | **Independent staging HMAC secret enforcement** | **VERIFIED** | `agents/auth_service.py` (`validate_and_get_auth_secret()` requires `>= 32` chars and rejects default/template secrets in staging & production) |
| 4 | **Staging public frontend URL validation** | **VERIFIED** | `backend/routes/itineraries.py` (`_validate_staging_origin_candidate` & `_resolve_public_web_origin` require HTTPS staging `PUBLIC_FRONTEND_URL` and reject `yatra-ai.pages.dev`, `http://`, localhost, IPs, wildcards, placeholders) |
| 5 | **Staging email provider fail-closed behavior** | **VERIFIED** | `agents/auth_service.py` (`_is_placeholder_config_value`, `UnconfiguredEmailProvider` when `EMAIL_PROVIDER` missing/unsupported, `MockEmailProvider` blocked at OTP dispatch with `EMAIL_SERVICE_UNAVAILABLE`, `/api/auth/test/latest-otp` returns `404` when `is_strict_deployed_mode()`) |
| 6 | **CORS and CSRF origin restrictions** | **VERIFIED** | `backend/main.py` (`resolve_cors_origins()` rejects `*`, HTTP, localhost/LAN, and omits `yatra-ai.pages.dev` auto-allow in staging); `backend/routes/auth.py` (`verify_csrf_protection()` enforces HTTPS staging origin/anti-CSRF proof on cookie mutations) |
| 7 | **Frontend staging API URL validation** | **VERIFIED** | `frontend/src/services/api.js` (`getBuildTimeProdHosts` excludes `yatra-ai-smap.onrender.com` in staging; `resolveApiConfig` fails closed with `isMisconfigured=true` without fallback) |
| 8 | **Cloudflare staging CSP/header configuration** | **VERIFIED WITH FINDING** | `frontend/public/_headers.staging.example` isolates CSP cleanly, **but** `frontend/public/_headers` hardcodes `yatra-ai-smap.onrender.com` (see Finding #2 below) |
| 9 | **Android staging API URL validation** | **VERIFIED** | `android/src/services/api.js` (`getInitialDefaultBackend` returns `""` if `EXPO_PUBLIC_API_URL` missing/invalid; `getAllowedProductionHosts` strips `yatra-ai-smap.onrender.com` in staging) |
| 10 | **Dynamic Expo manifest isolation (`android/app.config.js`)** | **VERIFIED** | `android/app.config.js` sets `extra.appEnv: "staging"` and strips `extra.apiUrl` unless supplied a valid non-prod HTTPS staging URL; preserves `com.yatra.ai` |
| 11 | **EAS staging profile configuration** | **VERIFIED WITH FINDING** | `android/eas.json` `build.staging` uses `internal` + `apk` + `EXPO_PUBLIC_APP_ENV: "staging"`, **but** sets `"EXPO_PUBLIC_API_URL": ""` (see Finding #3 below) |
| 12 | **Production configuration unchanged** | **VERIFIED** | `android/app.json`, `android/eas.json` (`build.production`), `frontend/public/_headers`, `.env.production.example`, and `scripts/start_backend_production.ps1` remain untouched for production |

---

## 4. Discrepancies Found Between Prior Reports & Current Source Code

1. **`GROQ_MODEL` Default Mismatch (`.env.staging.example` vs `agents/central_agent.py` & `agents/itinerary_editor.py`):**
   - `.env.staging.example` line 45 specifies `GROQ_MODEL=llama-3.3-70b-versatile`.
   - In source code, `agents/central_agent.py` (line 7807) silently remaps `"llama-3.3-70b-versatile"` to `"openai/gpt-oss-20b"`, whereas `agents/itinerary_editor.py` (lines 452–459) passes `GROQ_MODEL` verbatim to Groq structured JSON generation (`DEFAULT_GROQ_MODEL = "openai/gpt-oss-20b"`).
   - **Remediation Guidance:** Configure **`GROQ_MODEL=openai/gpt-oss-20b`** in Render staging (do not leave `llama-3.3-70b-versatile`).
2. **Cloudflare `_headers` Build Copy (`frontend/public/_headers` vs `frontend/public/_headers.staging.example`):**
   - `frontend/vite.config.js` + Vite copy `frontend/public/_headers` (which hardcodes `https://yatra-ai-smap.onrender.com`) into `frontend/dist/_headers` during `vite build --mode staging`, and `scripts/deploy_frontend_cloudflare.ps1` does not substitute `_headers.staging.example` (`ProjectName` defaults to `"yatra-ai"`).
   - **Remediation Guidance:** Explicitly copy/substitute `frontend/public/_headers.staging.example` into `frontend/dist/_headers` before staging Pages upload and verify zero `yatra-ai-smap.onrender.com` strings in `frontend/dist/`.
3. **EAS `staging` Profile Empty String Override (`android/eas.json` line 26):**
   - `android/eas.json` sets `"EXPO_PUBLIC_API_URL": ""` inside `build.staging.env`, which can take precedence over EAS dashboard environment variables depending on `eas-cli` version behavior, whereas `build.preview` still targets `https://yatra-ai-smap.onrender.com`.
   - **Remediation Guidance:** Set `EXPO_PUBLIC_API_URL` cleanly via EAS `staging` environment / profile value only after Render staging exists, and verify `npx expo config --type public` prior to triggering `eas build --platform android --profile staging`.
4. **Prose Variable Naming in Earlier Reports (`PUBLIC_APP_BASE_URL` / `ALLOWED_ORIGINS` vs Code):**
   - Earlier Phase 8.8.110 text briefly referenced `PUBLIC_APP_BASE_URL` / `ALLOWED_ORIGINS`, whereas current backend source reads **`PUBLIC_FRONTEND_URL`** and **`CORS_ALLOWED_ORIGINS`** (and both `MONGO_DB_NAME` and fallback `MONGODB_DB_NAME`). Documented cleanly in the Phase 8.8.117 Provisioning Guide.

---

## 5. Android Tooling Finding (`android/package.json`)

- **Observed Issue:** [android/package.json](file:///c:/Users/praga/OneDrive/Documents/Minor%20Project/yatra-ai/android/package.json) declares `"lint": "oxlint"` in `scripts`, while `devDependencies` lists only `"@babel/core": "^7.25.0"` (unlike [frontend/package.json](file:///c:/Users/praga/OneDrive/Documents/Minor%20Project/yatra-ai/frontend/package.json), which includes `"oxlint": "^1.81.0"`). Running `cd android && npm run lint` fails locally with `'oxlint' is not recognized` (`exit 1`).
- **Why Left Unchanged Now:** Phase 8.8.117 prohibits installing or upgrading dependencies and modifying Expo SDK (`~58.1.1`) / React Native (`0.88.1`) versions.
- **Minimal Safe Fix Recommendation (Separate Tiny Maintenance Phase):** Add `"oxlint": "^1.81.0"` strictly to `android/package.json` `devDependencies` (without touching `expo`, `react`, `react-native`, or Expo packages) and regenerate `android/package-lock.json`, then verify `npm run lint` exits cleanly on `android/src`.

---

## 6. Safe Local Verification Commands

```powershell
# 1. Confirm staging override files remain absent locally before owner provisioning
Set-Location "c:\Users\praga\OneDrive\Documents\Minor Project\yatra-ai"
Test-Path ".env.staging"; Test-Path "frontend\.env.staging"; Test-Path "android\.env.staging"

# 2. Verify backend offline regression (SQLite mode — zero Atlas/prod calls)
$env:PERSISTENCE_BACKEND="sqlite"
python -u -m unittest tests.test_explicit_date_extraction tests.test_phase8_8_107_staging_isolation tests.test_phase8_8_111_staging_safety_hardening tests.test_itinerary_sharing_public_e2e

# 3. Verify frontend & Android staging isolation unit suites
Set-Location "c:\Users\praga\OneDrive\Documents\Minor Project\yatra-ai\frontend"
node --test src/__tests__/phase8_8_107_staging_isolation.test.mjs src/__tests__/api_service.test.mjs
Set-Location "c:\Users\praga\OneDrive\Documents\Minor Project\yatra-ai\android"
$env:EXPO_NO_TELEMETRY="1"; $env:EXPO_PUBLIC_APP_ENV="staging"; Remove-Item Env:EXPO_PUBLIC_API_URL -ErrorAction SilentlyContinue
npx expo config --type public
node --test src/__tests__/phase8_8_107_staging_isolation.test.mjs
```

---

## 7. Deliverables Created & Git State

- **Created in Phase 8.8.117:**
  - [PHASE_8_8_117_STAGING_OWNER_PROVISIONING_GUIDE.md](file:///c:/Users/praga/OneDrive/Documents/Minor%20Project/yatra-ai/docs/PHASE_8_8_117_STAGING_OWNER_PROVISIONING_GUIDE.md)
  - [PHASE_8_8_117_STAGING_ACCEPTANCE_MATRIX.md](file:///c:/Users/praga/OneDrive/Documents/Minor%20Project/yatra-ai/docs/PHASE_8_8_117_STAGING_ACCEPTANCE_MATRIX.md)
  - [PHASE_8_8_117_STAGING_READINESS_REPORT.md](file:///c:/Users/praga/OneDrive/Documents/Minor%20Project/yatra-ai/docs/PHASE_8_8_117_STAGING_READINESS_REPORT.md)
- **Git State (`main` @ `b437c19d1d8db28b846ecccb33e750b7f5c5fd3c`):**
  - Before Phase 8.8.117: `219` entries (`63` modified, `0` deleted, `156` untracked, `0` staged).
  - After Phase 8.8.117: `222` entries (`63` modified, `0` deleted, `159` untracked, `0` staged).
  - Zero commits, zero pushes, zero files staged, and zero modifications to application code or dependencies.


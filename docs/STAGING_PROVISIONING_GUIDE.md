# Yatra AI — Isolated Staging Provisioning & Security Guide

This document defines the safe provisioning procedure for an **isolated** Yatra AI staging environment.
Do **not** point staging resources at production hosting, production MongoDB (`yatra-booking-agent`), or production secrets.

---

## 1. Staging-to-Production Isolation Guarantees

Yatra AI enforces fail-closed boundaries across backend, web frontend, and Android:

1. **Backend (`APP_ENV=staging` / `ENV=staging`):**
   - Requires an explicit high-entropy `AUTH_HMAC_SECRET` (>= 32 chars, distinct from dev defaults and templates). Fails closed with `RuntimeError` if missing or weak.
   - Disables `/docs`, `/redoc`, `/openapi.json`, and development test endpoints (`ENABLE_DEV_TEST_ENDPOINTS` forced disabled).
   - Forces `Secure` cookies and HTTPS-only CORS/CSRF origins; never auto-trusts production `https://yatra-ai.pages.dev` unless explicitly configured.
   - Requires an isolated MongoDB staging database (`MONGO_URI` + explicit non-production `MONGO_DB_NAME`). Rejects `PERSISTENCE_BACKEND=sqlite` and rejects the production database name (`yatra-booking-agent`) at startup and runtime.
2. **Web Frontend (`VITE_APP_ENV=staging` / `vite build --mode staging`):**
   - Never falls back to `https://yatra-ai-smap.onrender.com` and explicitly rejects `yatra-ai-smap.onrender.com` if supplied.
   - Fails closed unless `VITE_API_URL` is configured with an explicit HTTPS staging backend host (no wildcards `*` or localhost).
   - Production builds keep strict pinning (`yatra-ai-smap.onrender.com` + `frontend/public/_headers`) unchanged.
3. **Android (`EXPO_PUBLIC_APP_ENV=staging` / EAS `staging` profile):**
   - `android/eas.json` defines an independent `staging` profile (`EXPO_PUBLIC_APP_ENV=staging`) with `EXPO_PUBLIC_API_URL=""` rather than copying production URL defaults.
   - `validateBackendUrl(..., { isStaging: true })` rejects `yatra-ai-smap.onrender.com`, rejects local/private IPs, rejects wildcards, and fails closed unless an explicit HTTPS staging backend URL is provided.
   - Package identity remains `com.yatra.ai` (Expo SDK 58; EAS project `0642e0c7-ec1a-4c32-851e-00ec5ef72684`).

---

## 2. Provisioning Checklist (Manual External Infrastructure)

### A. Isolated MongoDB Atlas Staging Database
1. Create a separate staging database (e.g., `yatra_ai_staging`) or dedicated Atlas M0 staging cluster.
2. Create a dedicated least-privilege database user scoped **only** to that staging database (`readWrite` on `yatra_ai_staging`, no access to `yatra-booking-agent`).
3. Put credentials only in Render/host staging secrets (never in Git).

### B. Render Staging Web Service
1. Create a dedicated Render Web Service (separate from `yatra-ai-smap`).
   - Note: `Dockerfile` defaults `APP_ENV=production` and `ENV=production` for production containers; for Docker-based staging deploys, explicitly override `APP_ENV=staging` and `ENV=staging` in Render runtime environment variables.
2. Copy `.env.staging.example` values into Render Environment Variables:
   - `APP_ENV=staging`, `ENV=staging`, `PERSISTENCE_BACKEND=mongodb`
   - `AUTH_HMAC_SECRET=<unique 64-char random hex secret>`
   - `MONGO_URI=<staging Atlas SRV URI>`, `MONGO_DB_NAME=yatra_ai_staging`
   - `PUBLIC_FRONTEND_URL=https://<staging-pages-project>.pages.dev`
   - `CORS_ALLOWED_ORIGINS=https://<staging-pages-project>.pages.dev`
   - `TRUSTED_PROXY_HOPS=1`, `RATE_LIMIT_TRUSTED_PROXY_HOPS=1`
   - Dedicated staging `GROQ_API_KEY` (independent quota cap)
   - Dedicated sandbox email transport (`EMAIL_PROVIDER=brevo` + `BREVO_API_KEY` + `BREVO_SENDER_EMAIL`, or sandbox `SMTP_*`)
   - Grievance contact vars (`PRIVACY_APP_OPERATOR`, `PRIVACY_GRIEVANCE_CONTACT_EMAIL`, `PRIVACY_GRIEVANCE_CONTACT_PHONE`)
3. **Multi-Worker / Redis Rule:** Keep staging at `--workers 1` OR configure `REDIS_URL`, `RATE_LIMIT_REDIS_URL`, and `RATE_LIMIT_BACKEND=redis` pointing to an isolated staging Redis instance so sliding-window rate limits remain globally shared across workers.

### C. Cloudflare Pages Staging Frontend & CSP Headers
1. Create a dedicated Cloudflare Pages project separate from `yatra-ai` (`https://yatra-ai.pages.dev`).
2. Create local `frontend/.env.staging` from `frontend/.env.staging.example` setting `VITE_API_URL` to the exact staging Render HTTPS origin.
3. Build with `npm --prefix frontend run build -- --mode staging`.
4. Copy `frontend/public/_headers.staging.example` to `frontend/dist/_headers` for staging upload and replace `<your-yatra-ai-staging-backend>.onrender.com` with the exact staging hostname (never add `*`, `*.onrender.com`, or production `yatra-ai-smap.onrender.com`).

### D. Android EAS Staging Build
1. Populate `EXPO_PUBLIC_API_URL` in your local `android/.env.staging` (copied from `android/.env.staging.example`) or in EAS `staging` environment secrets on Expo Dashboard.
2. Run `eas build --platform android --profile staging` only after verifying staging backend health and dependency audits.


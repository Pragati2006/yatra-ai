# PHASE 8.8.115 — STAGING APK BUILD, INSTALLATION & BACKEND ISOLATION VERIFICATION REPORT

## 1. Overall Verdict

**`BLOCKED` — PRE-BUILD GATES NOT MET (NO EAS BUILD EXECUTED)**

Per the Phase 8.8.115 pre-build gate and safety instructions (*"If any gate fails, STOP and report BLOCKED"* and *"If any unexpected production setting appears, STOP"*), execution halted after read-only Task A & Task B configuration inspection. Zero EAS builds were requested or triggered, no APK was generated or installed, and production profiles/services remain untouched.

---

## 2. Pre-Build Gate Results

| # | Pre-Build Gate | Status | Evidence & Finding |
| :---: | :--- | :---: | :--- |
| 1 | Live staging E2E tests have passed | **FAIL / BLOCKED** | [PHASE_8_8_113_LIVE_STAGING_E2E_REPORT.md](PHASE_8_8_113_LIVE_STAGING_E2E_REPORT.md): `20/20` core scenarios & Test Groups `A`–`I` are `BLOCKED` (staging unprovisioned). |
| 2 | Live public itinerary sharing has passed | **FAIL / BLOCKED** | [PHASE_8_8_113_LIVE_STAGING_E2E_REPORT.md](PHASE_8_8_113_LIVE_STAGING_E2E_REPORT.md): `S1`–`S12` live staging checks are `BLOCKED`. |
| 3 | No unresolved critical/high staging security findings | **PASS (Local)** | Local fail-closed staging validators passed in [PHASE_8_8_111_STAGING_SAFETY_AUDIT_REPORT.md](PHASE_8_8_111_STAGING_SAFETY_AUDIT_REPORT.md) (`41/41` backend, `7/7` web, `5/5` Android). |
| 4 | Live staging DB isolation verified (`yatra_ai_staging`) | **BLOCKED** | Verified locally via mocked tests; no live MongoDB Atlas staging database provisioned yet. |
| 5 | Live staging email isolation verified | **BLOCKED** | Verified locally via mocked/unconfigured provider tests; no live Brevo/SMTP sandbox configured yet. |
| 6 | Staging API URL configured in EAS `staging` environment | **FAIL / BLOCKED** | `android/eas.json` `build.staging.env.EXPO_PUBLIC_API_URL` is `""`, `android/.env.staging` does not exist (`False`), `eas` CLI is absent, and owner authorization + staging URL are absent. |
| 7 | Resolved Expo configuration identifies staging cleanly | **FAIL / FINDING** | Running `npx expo config --type public` with `EXPO_PUBLIC_APP_ENV=staging` emits static `extra.apiUrl: "https://yatra-ai-smap.onrender.com"` from `android/app.json` and does not populate `extra.appEnv`. *(Runtime JS in `android/src/services/api.js` ignores `extra.apiUrl` under `EXPO_PUBLIC_APP_ENV=staging`, but the resolved Expo manifest still exposes the production URL string.)* |
| 8 | Production EAS profile remains unchanged | **PASS** | `android/eas.json` `build.production` (`EXPO_PUBLIC_API_URL: "https://yatra-ai-smap.onrender.com"`, `"buildType": "apk"`) is completely untouched. |

---

## 3. Task A & Task B — Pre-Build & EAS Configuration Audit Results

- **Package Identity (`android/app.json`):** `com.yatra.ai`, version `1.0.0`, `versionCode: 1`, `sdkVersion: '58.0.0'` — preserved cleanly.
- **Assets (`android/assets/`):** Verified present — `icon.png`, `splash-icon.png`, `android-icon-foreground.png`, `android-icon-background.png`, `android-icon-monochrome.png`, `favicon.png`.
- **Android Permissions (`android/app.json`):** `RECORD_AUDIO` (voice input), `INTERNET`, and `ACCESS_NETWORK_STATE`; `softwareKeyboardLayoutMode: "resize"` — justified for app features.
- **Expo SDK Alignment (`npx expo install --check` in offline mode):** Reported `Dependencies are up to date` (offline local map; online registry not queried).
- **EAS Configuration (`android/eas.json`):**
  - `projectId`: `0642e0c7-ec1a-4c32-851e-00ec5ef72684` (`pragatii_07/yatra-ai`).
  - `build.staging`: `"distribution": "internal"`, `"android": { "buildType": "apk" }`, `"env": { "EXPO_PUBLIC_APP_ENV": "staging", "EXPO_PUBLIC_API_URL": "" }`.
  - **Resolved Manifest Finding (Task B STOP Condition):** Inspecting `npx expo config --type public` under `$env:EXPO_PUBLIC_APP_ENV="staging"` showed `extra.apiUrl: 'https://yatra-ai-smap.onrender.com'` still emitted from static `android/app.json`. Before running an actual staging EAS build, recommend using dynamic `app.config.js` (or clearing `extra.apiUrl` and setting `extra.appEnv = 'staging'` conditionally when `EXPO_PUBLIC_APP_ENV === 'staging'`) while keeping production `app.json`/`eas.json` behavior intact.
- **Runtime Fail-Closed Protection:** Verified earlier in `android/src/__tests__/phase8_8_107_staging_isolation.test.mjs` (`5/5` passed): `getInitialDefaultBackend()` and `getAllowedProductionHosts()` explicitly ignore `Constants.expoConfig.extra.apiUrl` and reject `yatra-ai-smap.onrender.com` whenever `EXPO_PUBLIC_APP_ENV=staging`.

---

## 4. Build, Artifact & Device Installation Results (Tasks C, D, E)

- **EAS Build Executed?:** **No (`BLOCKED` at Pre-Build Gates + no EAS CLI/auth/owner approval)**
- **EAS Build ID:** **None — Not Built (`BLOCKED`)**
- **Artifact Location:** **None — Not Built (`BLOCKED`)**
- **APK Package / Version:** Configured `com.yatra.ai` (`1.0.0`, `versionCode: 1`); no built `.apk` binary exists to verify.
- **Task D (Device Installation & 12-Item Staging APK Checks):** **All `12` checks `NOT EXECUTED` (`BLOCKED`)** (app launch, staging API usage, guest mode, login, itinerary generation, itinerary saving, public sharing, multilingual features, voice features, zero production data/API calls, restart/session restoration).
- **Task E (Artifact Safety Verification):** **`BLOCKED`** (no APK file generated or installed).

---

## 5. Production Isolation Confirmation

- Production EAS profile (`android/eas.json` `build.production`), `android/app.json`, production Render (`https://yatra-ai-smap.onrender.com`), production Cloudflare Pages (`https://yatra-ai.pages.dev`), and production MongoDB (`yatra-booking-agent`) remain untouched.
- Zero EAS builds, deployments, commits, pushes, or reference-repository accesses occurred.

---

## 6. Blocking Action Items Before Re-Running Phase 8.8.115

1. Provision isolated staging backend/frontend/MongoDB/email sandbox and pass **Phase 8.8.113** live staging E2E (`20` core + `12` public-sharing scenarios).
2. Remove/override static `extra.apiUrl` in resolved Expo config under staging (e.g., dynamic `app.config.js` returning clean staging `extra` without `yatra-ai-smap.onrender.com`).
3. Configure `EXPO_PUBLIC_API_URL` in EAS `staging` secrets/environment and install/authenticate `eas-cli` with explicit account-owner build authorization.
4. Execute `eas build --platform android --profile staging`, install the APK on physical Android hardware, and verify Tasks `D` and `E` plus Phase 8.8.114 hardware QA.

---

## 7. Git Status Before and After

- **Branch & HEAD:** `main @ b437c19d1d8db28b846ecccb33e750b7f5c5fd3c`
- **Before Phase 8.8.115:** `215` entries (`62` modified, `0` deleted, `153` untracked, `0` staged).
- **After Phase 8.8.115:** Created only `docs/PHASE_8_8_115_STAGING_APK_VERIFICATION_REPORT.md`; zero other workspace files modified, zero staged/committed/pushed.


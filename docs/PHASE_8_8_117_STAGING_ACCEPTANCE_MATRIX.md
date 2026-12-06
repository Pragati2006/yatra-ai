# PHASE 8.8.117 — LIVE STAGING & PHYSICAL ANDROID ACCEPTANCE MATRICES

> **Important Boundaries:**
> - **All live staging scenarios and physical-device checks below are currently `BLOCKED` / `NOT EXECUTED`** pending account-owner staging provisioning, EAS staging APK build, and physical Android hardware testing.
> - **Simulation Honesty:** Mock RPA flows MUST always display prototype/simulation disclaimers (`DEMO — LOCAL MOCK PORTAL` / `Demonstration Data` / `Simulated Pilgrimage Model (Academic Prototype)`) and MUST NEVER be reported as real bookings. Unverified/synthetic transit or hotel fares MUST NEVER be reported as live verified prices.
> - **Sharing Separation:** Unauthenticated **Public Read-Only Sharing** (`/api/itineraries/public/{token}`, `/shared/{token}`) is tested separately from **Authenticated Collaboration & RBAC** (`OWNER`, `EDITOR`, `VIEWER`, `COLLAB_INVITE`).

---

## 1. Live Staging Backend & Web End-to-End Acceptance Matrix

Every item below must be executed against the **isolated staging** Render backend, Cloudflare Pages staging SPA, and `yatra_ai_staging` MongoDB database (with zero requests to production hosts):

| ID | Gate Category | Preconditions | Verification Steps | Pass Criteria | Current Status |
| :---: | :--- | :--- | :--- | :--- | :---: |
| **LS-01** | **Backend Startup & Health** | Render staging service deployed (`APP_ENV=staging`, `ENV=staging`, `--workers 1`) | Query `/api/health`, `/api/health/ready`, `/docs`, `/redoc` | `/api/health` & `/api/health/ready` return `200` (`ready_mongodb`); `/docs` & `/redoc` return `404` | **BLOCKED** |
| **LS-02** | **MongoDB `yatra_ai_staging` Isolation** | Staging DB & user provisioned | Inspect non-secret `resolve_configured_db_name()` + write a test trip/user -> check Atlas collections | Active DB is `yatra_ai_staging`; new records appear only in `yatra_ai_staging`; zero writes to `yatra-booking-agent` | **BLOCKED** |
| **LS-03** | **Registration & Controlled OTP** | Brevo/SMTP sandbox + test inbox | Request OTP with 18+ age & policy consent -> verify valid OTP; reject minor (<18) / unconsented | Controlled inbox receives OTP; account created cleanly in `yatra_ai_staging`; `/api/auth/test/latest-otp` returns `404` | **BLOCKED** |
| **LS-04** | **Login, Logout & Session Restoration** | Registered test account | Log in -> refresh page -> verify `/api/auth/me` -> log out -> re-login | Session cookie (`HttpOnly`, `Secure`) restores auth cleanly across reload; logout invalidates server session | **BLOCKED** |
| **LS-05** | **Guest Itinerary Generation Without Login** | Fresh anonymous browser context | Open chat, generate Vaishno Devi itinerary as guest | Guest (`X-Guest-Session-Token`) receives generated multi-day itinerary without forced login wall | **BLOCKED** |
| **LS-06** | **Login Prompt Gated to Save/Share Only** | Active guest itinerary | Explore views vs click Save Itinerary / Share Link | Browsing, chat, weather, discovery stay open; saving or sharing prompts OTP sign-in cleanly | **BLOCKED** |
| **LS-07** | **Guest Draft Preservation on Login & Cancellation** | Guest itinerary + half-filled booking draft | Click Sign In -> cancel login (check draft intact) -> complete login | Cancelled login preserves guest draft & chat; completed login adopts/preserves data without loss | **BLOCKED** |
| **LS-08** | **Itinerary Generation & Editing** | Authenticated staging user | Generate itinerary -> add/edit/reorder sightseeing & save changes | Edited days & activities persist across reload in `yatra_ai_staging` | **BLOCKED** |
| **LS-09** | **Booking Draft Preservation & All Pilgrim Details** | Saved itinerary + mock booking screen | Enter multiple pilgrims (full names + exact ages for all pax) -> reload / re-enter step | Draft survives navigation; every pilgrim's name and age persists accurately and appears on receipt (`SIMULATED`) | **BLOCKED** |
| **LS-10** | **Accommodation & Transport Discovery** | Staging backend running | Query Katra accommodations, rail/bus routes; inspect badges/tier labels | Data renders cleanly with honest data-tier disclosures; mock/prototype entries clearly labeled | **BLOCKED** |
| **LS-11** | **Multiple Flight Options (When Supported)** | Live/fixture flight provider data available | Search multi-carrier Jammu (`IXJ`) flight options | Multiple selectable flight options render when provider returns >1; unverified fares never claimed as live confirmed tickets | **BLOCKED** |
| **LS-12** | **Destination Retrieval & Imagery** | Staging backend + curated/staging attractions | Load shrine/destination cards & galleries | Verified photos load with HTTPS CSP compliance (no broken image tags) | **BLOCKED** |
| **LS-13** | **Weather** | Staging backend | Open Elevation Weather view (Katra, Sanjichhat, Bhawan) | Current/fallback elevation weather data loads without error or NaN fields | **BLOCKED** |
| **LS-14** | **Chat History & Saved Conversations** | Authenticated staging user | Save chat conversation -> open History -> reload & delete | Saved conversation lists, reloads full history, and respects owner isolation | **BLOCKED** |
| **LS-15** | **PDF Export** | Generated itinerary / simulated receipt | Trigger PDF generation / download | Complete readable PDF exports cleanly with accurate dates, itinerary, and simulated pass disclaimers | **BLOCKED** |
| **LS-16** | **Public Read-Only Sharing (`PUBLIC_READ`)** | Saved itinerary + `PUBLIC_FRONTEND_URL` staging | Create public link -> open `https://<staging-pages>/shared/<token>` in incognito browser | URL points to staging Pages host (not `yatra-ai.pages.dev`); anonymous user can read itinerary & cannot edit/create invites | **BLOCKED** |
| **LS-17** | **Public Share Revocation & Expiry** | Active `PUBLIC_READ` link | Revoke link as owner (and test expired link token) -> open link anonymously | Revoked/expired token returns safe error view (`404`/`410`), blocking further public reads | **BLOCKED** |
| **LS-18** | **Authenticated Collaboration & RBAC** | 2 test users (`OWNER` + `VIEWER`/`EDITOR`) | Create `COLLAB_INVITE` -> accept -> verify `VIEWER` blocked (`403`) on edits, `EDITOR` allowed; reject using `PUBLIC_READ` on collab endpoint (`403`) | Role permissions enforced server-side (`OWNER`/`EDITOR`/`VIEWER`); invite tokens strictly separate from public links | **BLOCKED** |
| **LS-19** | **Privacy Consent & Full Account Deletion** | Registered test account | Inspect `/api/auth/privacy-policy` -> submit `DELETE MY ACCOUNT` deletion -> test old session | Account & owned sessions/trips removed from `yatra_ai_staging`; old token rejected (`401`); grievance metadata truthful | **BLOCKED** |
| **LS-20** | **CORS, CSRF, Rate Limits & Ownership Isolation** | HTTPS staging backend + two accounts | Send disallowed origin preflight, cookie POST without Origin/CSRF header, rapid OTP requests (`>8/min`), and cross-user GET/DELETE | Disallowed origins rejected; CSRF blocked (`403`); HTTP `429` returned cleanly at ceiling; User B gets `403`/`404` on User A resources | **BLOCKED** |
| **LS-21** | **Strict Non-Production Isolation Verification** | Complete Browser Network + Render log review | Inspect all XHR/fetch URLs, CSP headers, cookies, share URLs, and DB name | **Zero** requests to `yatra-ai-smap.onrender.com`, `yatra-ai.pages.dev`, or `yatra-booking-agent` | **BLOCKED** |

---

## 2. Physical Android Device QA Acceptance Matrix (Staging APK)

> **Distinction Rule:** Column 4 records what was already verified locally via Node/unit suites (`232/232` passing in Phase 8.8.116). Column 5 (`Physical Device QA`) remains **`NOT EXECUTED`** until an isolated staging APK (`eas build --platform android --profile staging`) is built and tested on real Android hardware.

| ID | Physical Device QA Item | Verification Steps on Real Handset | Local Automated Coverage (Already Verified) | Physical Device Status |
| :---: | :--- | :--- | :--- | :---: |
| **AD-01** | **Fresh Installation** | Sideload/install staging `.apk` on physical device (Android OS recorded); verify package `com.yatra.ai` | `app.json` / `app.config.js` metadata (`phase8_8_107`) | **NOT EXECUTED** |
| **AD-02** | **App Launch & Startup URL Check** | Launch app cold; confirm startup connects only to staging Render backend (inspect Connection Settings) | `phase8_8_107_staging_isolation.test.mjs` (`getInitialDefaultBackend`) | **NOT EXECUTED** |
| **AD-03** | **Registration & OTP Flow** | Register test email with 18+ consent -> enter OTP from controlled test inbox | `auth_contract.test.mjs`, `phase8_8_98_privacy_consent_ai.test.mjs` | **NOT EXECUTED** |
| **AD-04** | **Guest Mode Entry** | Continue as guest -> verify guest chat token stored cleanly without mandatory login | `phase8_8_97_p0_storage_and_guest_chat.test.mjs` | **NOT EXECUTED** |
| **AD-05** | **Guest Itinerary Generation** | Request multi-day pilgrimage plan as guest on staging API | `phase8_8_90`, `phase8_8_101` | **NOT EXECUTED** |
| **AD-06** | **Login & Logout** | Sign in from guest -> save trip -> tap Logout -> verify return to unauthenticated state | `phase8_8_41_unified_auth_booking.test.mjs` | **NOT EXECUTED** |
| **AD-07** | **Session Restoration (`SecureStore`)** | Force-close app while logged in -> relaunch -> confirm authenticated session restored cleanly | `phase8_8_94_booking_auth_drafts_pdf.test.mjs` | **NOT EXECUTED** |
| **AD-08** | **Itinerary Editing & Saving** | Edit sightseeing stops/days -> save to staging backend -> kill & relaunch app -> confirm persisted | `phase8_8_58_itinerary_collab.test.mjs`, `phase8_8_92_sightseeing_editor.test.mjs` | **NOT EXECUTED** |
| **AD-09** | **Booking Draft Preservation** | Populate multi-pax booking form -> navigate away / trigger auth modal / cancel -> return & check fields | `phase8_8_87_booking_draft_privacy.test.mjs`, `phase8_8_94` | **NOT EXECUTED** |
| **AD-10** | **Public Sharing** | Generate public read link in app -> confirm URL uses staging Pages host -> open in device browser | `itinerary_public_sharing.test.mjs` | **NOT EXECUTED** |
| **AD-11** | **Collaboration Access** | Generate & accept `COLLAB_INVITE` -> confirm `VIEWER` vs `EDITOR` permissions match API rules | `phase8_8_58_itinerary_collab.test.mjs` | **NOT EXECUTED** |
| **AD-12** | **PDF Export** | Generate printable/HTML/PDF itinerary & mock pass on device -> verify viewer opens cleanly | `phase8_8_94_booking_auth_drafts_pdf.test.mjs` (`pdfPass.js`) | **NOT EXECUTED** |
| **AD-13** | **Destination Images** | Open Katra / Bhawan / Jammu galleries on mobile data & Wi-Fi -> verify crisp load without broken icons | `destination_images_pipeline.test.mjs`, `android_destination_photographs_display.test.mjs` | **NOT EXECUTED** |
| **AD-14** | **Accommodation & Transport** | Browse hotels, flights, trains & buses; confirm clear mock/prototype disclaimers on simulation screens | `phase8_5_android_acceptance.test.mjs`, `phase8_8_57` | **NOT EXECUTED** |
| **AD-15** | **Network Interruption & Recovery** | Toggle Airplane Mode mid-request -> verify friendly retry UI (zero crash) -> restore network & retry | `phase8_8_47_itinerary_crash_resilience.test.mjs` | **NOT EXECUTED** |
| **AD-16** | **App Restart & Background Resume** | Background app for 2 min, switch apps, resume -> confirm state & navigation stability | `phase8_8_49_storage_data_loss_prevention.test.mjs` | **NOT EXECUTED** |
| **AD-17** | **Multilingual UI (`EN` / `HI` / `UR` / `PA`)** | Switch UI language across English, Hindi, Urdu, Punjabi -> verify localized screens & labels | `phase8_8_65_multilingual_ui.test.mjs` | **NOT EXECUTED** |
| **AD-18** | **Text & Voice Input (`EN` / `HI` / `UR` / `PA`)** | Grant `RECORD_AUDIO` permission -> test text AND voice composer input across all 4 languages | `phase8_8_93_multilingual_and_gallery.test.mjs` | **NOT EXECUTED** |
| **AD-19** | **AI Response Language Consistency** | Query staging backend in each of the 4 languages -> verify AI replies in matching script/language | `phase8_8_95_integrated_cross_feature.test.mjs` | **NOT EXECUTED** |
| **AD-20** | **Correct TTS Locale & Pronunciation (`EN`/`HI`/`UR`/`PA`)** | Play TTS responses across all 4 languages on device speaker -> verify `en-IN`/`hi-IN`/`ur-IN`/`pa-IN` audio | `phase8_8_70_tts_quality.test.mjs` | **NOT EXECUTED** |
| **AD-21** | **Strict Missing-Voice Handling (No English Fallback)** | Test on a device lacking Urdu or Punjabi TTS voice pack -> verify safe error/unavailable notice rather than English fallback reading | `phase8_8_70_tts_quality.test.mjs` | **NOT EXECUTED** |
| **AD-22** | **Urdu RTL Layout Inspection** | Switch to Urdu -> inspect chat bubbles, drawer, settings, itinerary cards & composer alignment for visual RTL readability | `phase8_8_65_multilingual_ui.test.mjs` | **NOT EXECUTED** |
| **AD-23** | **Keyboard & Safe-Area Behavior** | Open soft IME keyboard across chat, auth OTP & booking forms on notched/gesture navigation phone -> confirm composer unobstructed | `keyboard_composer_visibility.test.mjs`, `sidebar_drawer_visibility.test.mjs` | **NOT EXECUTED** |
| **AD-24** | **Visual Stability (No Crash / Blank / Broken Placeholder / Overflow)** | Traverse every tab & modal in portrait & scrolled views -> verify `0` crashes, `0` blank screens, `0` horizontal overflows | Covered structurally across `36` Android test files | **NOT EXECUTED** |


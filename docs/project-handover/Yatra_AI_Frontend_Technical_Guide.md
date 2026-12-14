# Yatra AI — Frontend Technical Guide (Web & Android)

---

## 1. Web Frontend Architecture (`frontend/`)

### 1.1 Stack & Build Setup
- **Framework & Tooling:** React `19.2.8`, Vite `8.3.0`, `@vitejs/plugin-react`, React Router DOM `7.18.7`, Axios `1.20.0`, Lucide React `1.55.0`, Oxlint `1.81.0`.
- **Vite Configuration (`frontend/vite.config.js`):** Dev server on `127.0.0.1:5173` and preview on `127.0.0.1:4173` with `/api` proxy targeting `http://127.0.0.1:8000` for local testing.
- **Security Headers (`frontend/public/_headers` & `_headers.staging.example`):** Enforces `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), geolocation=(), microphone=(self), payment=(), usb=()`, `Strict-Transport-Security`, and explicit `Content-Security-Policy` (`connect-src 'self' https://yatra-ai-smap.onrender.com`, `img-src` permitting Wikimedia Commons & backend).
- **Fail-Closed Environment Resolution (`frontend/src/services/api.js`):**
  - `isStaging`: checks `import.meta.env.MODE === 'staging'` or `VITE_APP_ENV === 'staging'`; strictly forbids fallback to `https://yatra-ai-smap.onrender.com` and marks `isApiMisconfigured = true` if `VITE_API_URL` is absent, localhost, HTTP, wildcard, or production.
  - `isProduction`: pins `DEFAULT_PRODUCTION_BACKEND` (`https://yatra-ai-smap.onrender.com`) and ignores untrusted `?backend=` / `?api=` query overrides (`dismissPendingProposedUrl()`).

### 1.2 Routing, Layouts & Navigation Hierarchy (`frontend/src/App.jsx`)
The application checks `parseSharedTokenFromLocation(window.location)` first (`frontend/src/utils/shareLink.js`):
- **Public Share Route (`/shared/{token}`):** Lazy-mounts `<SharedItineraryView />` cleanly in a standalone browser-only view without requiring login or navigation chrome.
- **Landing vs Main Shell (`hasStartedJourney`):** Displays `<LandingScreen />` initially; clicking launch enters `<Navbar />` + active lazy-loaded view controlled by `activeTab`:
  - `'assistant'` -> `<Home />` wrapping `<ChatHeader />`, `<HistoryDrawer />`, and `<AIChat />`
  - `'itineraries'` -> `<ItinerariesView />` (includes `<SavedTripsModal />` patterns & inline smart editor)
  - `'booking'` -> `<YatraBooking />` -> `<BookingConfirmation />` + `<UserInterventionModal />`
  - `'sightseeing'` -> `<SightseeingBrowser />` (with `<SightseeingCard />` multi-photo lightbox)
  - `'weather'` -> `<WeatherView />`
  - `'accommodation'` -> `<AccommodationView />` (`<HotelCard />`)
  - `'transport'` -> `<TransportView />` (`<TransportCard />`)
  - `'settings'` -> `<SettingsView />` (Auth / My Bookings / Account Deletion)
  - `'app-settings'` -> `<ApplicationSettingsView />` (UI/AI/TTS language, speech speed, appearance)
  - Modals: `<AuthModal />` (OTP + 18+ consent), `<PrivacyPolicyView />` (Privacy, Terms, Groq AI disclosure).

### 1.3 Major Web Screens — User-Action & Data Flow Table

| View / Component | What User Sees | User Actions | Key API Calls & Storage | Post-Action Behavior |
| :--- | :--- | :--- | :--- | :--- |
| **AIChat (`AIChat.jsx`)** | Welcome suggestions, message bubbles, inline cards (`ItineraryCard`, `DestinationGalleryCard`, `WeatherCard`, `HotelMiniCard`, `TransportMiniCard`, `BookingHandoffCard`, `VerifiedContactCard`, provenance badges), `MessageComposer` | Type or use Web Speech API mic (`en-IN`/`hi-IN`/`ur-IN`/`pa-IN`), switch AI reply language independently, listen via Web TTS, start booking handoff | `POST /api/chat/stream` (SSE) or `POST /api/chat`, `GET /api/chat/history/{id}`, `POST /api/auth/consent`; stores guest token in `sessionStorage` | Streams assistant reply incrementally; attaches server `guest_session_token`; updates chat context without auto-submitting voice text |
| **ItinerariesView (`ItinerariesView.jsx`)** | Guest Itinerary Generator, saved trip list, day-by-day timeline editor, Undo button, Share & Collaboration panel | Generate as guest, add/edit/reorder days/activities, save (prompts OTP if guest), create `PUBLIC_READ` link or `COLLAB_INVITE`, change member role / revoke | `POST /api/itineraries/guest/generate`, `POST /api/itineraries/guest/edit/preview`, `POST /api/itineraries`, `/edit/preview`, `/edit/apply`, `/undo`, `/shares`, `/invites/accept` | Saves optimistic `revision` updates; guest drafts survive cancelled login; generates `/shared/{token}` links cleanly |
| **SharedItineraryView (`SharedItineraryView.jsx`)** | Clean read-only public itinerary view (title, days, places, sanitized summary) | Open link in any desktop/mobile browser without login or Android app | `GET /api/itineraries/shared/{token}` (unauthenticated `fetch`) | Displays read-only plan or clear error notice (`404`/`410`/`403`) if revoked, expired, or invalid `COLLAB_INVITE` token |
| **YatraBooking & BookingConfirmation** | Route search (`TravelSearch`), transport/slot selector, pilgrim roster (`name`, `age`, `gender`), simulated payment/RPA checkpoint modal | Select options, enter multiple pilgrims (all names & ages), authorize plan, resume RPA checkpoint, export PDF pass (`pdfGenerator.js`) | `POST /api/yatra/`, `/authorize`, `/confirm`, `/rpa/workflow/start`, `/resume`, `/cancel`, `GET /api/yatra/booking/{id}/pdf`, `bookingDraftStorage.js` | Persists mock receipt (`DEMO — LOCAL MOCK PORTAL`) scoped per account/guest; enables client & server PDF download |
| **SightseeingBrowser / WeatherView / AccommodationView / TransportView** | 43 curated J&K places + category filters + lightbox, 4 shrine elevation forecasts, Katra hotels, train/bus/multi-carrier flight options | Filter/search places, view elevation weather, compare DEL->IXJ carriers (`IndiGo`, `Air India`, `Air India Express`) | `POST /api/yatra/sightseeing`, `POST /api/weather/`, `POST /api/yatra/accommodation`, `POST /api/yatra/` | Renders live/curated data with clear provenance badges; falls back gracefully on guest disclosure/missing-date constraints |
| **AuthModal / SettingsView / ApplicationSettingsView** | Email OTP form, 18+ consent checkbox, My Bookings, Account Deletion (`DELETE MY ACCOUNT`), independent UI/AI/Voice settings + TTS preview | Request/verify OTP, adopt guest drafts, export/delete account, test TTS speed (`0.75x`–`1.25x`), switch UI/AI/TTS independently | `POST /api/auth/request-otp`, `/verify-otp`, `/logout`, `GET /saved-bookings`, `DELETE /account`, `GET /privacy-policy` | Restores session in memory (never writes auth token to `localStorage`); clears scoped drafts & tokens cleanly on deletion |

### 1.4 Web Voice, TTS, PDF & Responsive Design
- **Web Speech-to-Text (`frontend/src/components/chat/MessageComposer.jsx`):** Uses `window.SpeechRecognition || window.webkitSpeechRecognition` with `interimResults = true`, streaming recognized text into the editable `<textarea>` in `voiceLanguage` without auto-submitting.
- **Web Text-to-Speech (`frontend/src/utils/tts.js`):** Selects explicit BCP-47 voice matching `en-IN` / `hi-IN` / `ur-IN` / `pa-IN` with tuned `TTS_PROSODY` rates, stops automatically on tab changes (`syncWebTtsOnTabChange`), and **blocks silent English fallback** when a native-script voice pack is unavailable.
- **Responsive & Accessible UX:** Responsive desktop/mobile breakpoints across `Home.jsx`, `HistoryDrawer.jsx`, ARIA labels, keyboard Enter-to-send (Shift+Enter newline), and automatic RTL styling for Urdu text.

---

## 2. Android Application Architecture (`android/`)

### 2.1 Stack & Expo Configuration
- **Core Versions:** Expo `~58.1.1` (`sdkVersion: '58.0.0'`), React `19.3.0`, React Native `0.88.1`, React Navigation Native `^7.1.33`, Bottom Tabs `^7.3.36`, Native Stack `^7.3.34`.
- **Key Native & Expo Packages (`android/package.json`):** `expo-speech-recognition@^58.2.0`, `expo-speech@~58.0.4`, `expo-secure-store@~58.0.3`, `@react-native-async-storage/async-storage@2.2.0`, `expo-file-system@~58.0.16`, `expo-clipboard@~58.0.4`, `expo-constants@~58.0.16`, `react-native-svg@15.16.0`, `react-native-safe-area-context@~5.11.1`, `react-native-screens@~4.30.1`.
- **Permissions & Plugin Config (`android/app.json` + `android/app.config.js`):**
  - Package ID `com.yatra.ai`, `version: "1.0.0"`, `versionCode: 1`, `softwareKeyboardLayoutMode: "resize"`.
  - Android permissions: `RECORD_AUDIO`, `INTERNET`, `ACCESS_NETWORK_STATE`.
  - Config plugin `"expo-speech-recognition"` declares microphone & speech rationales plus Android 11+ `<queries>` packages (`com.google.android.googlequicksearchbox`, `com.google.android.as`) for `RecognitionService` discovery.
  - Dynamic `android/app.config.js` preserves `com.yatra.ai` and plugins while stripping `extra.apiUrl` whenever `EXPO_PUBLIC_APP_ENV=staging` unless given a valid non-production HTTPS staging URL.
- **EAS Build Profiles (`android/eas.json`):** `development` (dev client), `preview` (`internal` APK -> `https://yatra-ai-smap.onrender.com`), `staging` (`internal` APK, `EXPO_PUBLIC_APP_ENV: "staging"`), `production` (`apk` -> `https://yatra-ai-smap.onrender.com`).

### 2.2 Navigation & Screen Hierarchy (`android/src/navigation/AppNavigator.jsx`)
- Root `Stack.Navigator` (`initialRouteName="Splash"`):
  - `Splash` -> `SplashScreen.jsx`
  - `MainTabs` -> `MainTabNavigator` (tab bar hidden; navigated seamlessly via `SidebarDrawer.jsx` across `Assistant` (`ChatScreen`), `Destinations` (`TourismScreen`), `Transport` (`TransportScreen`), `Weather` (`WeatherScreen`), `Booking` (`BookingScreen`), `Stay` (`AccommodationScreen`), `Settings` (`SettingsScreen`))
  - Modal / Stack routes: `Auth` (`AuthScreen`), `History` (`HistoryScreen`), `Itinerary` (`ItineraryScreen`), `Itineraries` (`ItinerariesScreen`), `Accommodation` (`AccommodationScreen`), `ApplicationSettings` (`ApplicationSettingsScreen`), `PrivacyPolicy` (`PrivacyPolicyScreen`), `SettingsModal` (`SettingsScreen`).

### 2.3 SecureStorage, Offline Caching & Voice / TTS Details
- **Token vs Draft Persistence (`android/src/utils/storage.js`):**
  - **Authenticated Bearer Session Token:** Stored strictly in hardware-backed `expo-secure-store` (if SecureStore is unavailable, remains strictly **in-memory only**, never written to plaintext `AsyncStorage`—verified by test `AUD-009`).
  - **Local Drafts & History (`AsyncStorage`):** Stores `AsyncStorage` guest booking drafts, per-user booking drafts, guest chat messages (`non-destructive read recovery` preserving records on transient IO delays), and `LanguageContext` preferences (`yatra_app_lang`, `yatra_voice_lang`, `yatra_chat_lang`, `yatra_speech_speed`, `yatra_appearance_theme`).
- **Direct In-App Speech Recognition (`android/src/utils/voiceInput.js` + `MessageComposer.jsx`):**
  - Lazily loads `expo-speech-recognition` (`loadNativeSpeechRecognitionModule()`) so stock Expo Go or un-rebuilt APKs never crash on boot (`requireNativeModule` guard).
  - On mic press: dismisses open keyboard cleanly (`Keyboard.dismiss()`), **never calls `inputRef.current?.focus()`**, checks `isRecognitionAvailable()`, requests `RECORD_AUDIO` runtime permission, checks supported locales, starts native `SpeechRecognizer` in `en-IN` / `hi-IN` / `ur-IN` / `pa-IN` with **`recordingOptions: { persist: false }`** (never stores raw audio files).
  - Streams live audio meter (`volumechange`) + interim partials merged cleanly (`mergeTranscriptWithDraft`) into the composer without duplicating words; exposes **Stop** (finalizes without auto-send), **Cancel** (aborts and restores pre-listening draft), **Retry**, and manual **Keyboard** fallback on errors.
- **TTS & PDF Export:**
  - `android/src/utils/tts.js` wraps `expo-speech` (`registerSpeechEngine(Speech)`), verifies locale availability (`inspectAndroidVoiceSupport`), enforces speed options (`0.75x`–`1.25x`), and shows OS voice download instructions instead of falling back silently to English.
  - `android/src/utils/pdfPass.js` fetches authorized PDF bytes from `GET /api/yatra/booking/{booking_id}/pdf`, writes to `expo-file-system` `documentDirectory`, and opens Android Share Sheet.

### 2.4 Shared vs Platform-Specific Capabilities

| Feature | Web Frontend (`frontend/`) | Android Mobile (`android/`) |
| :--- | :--- | :--- |
| **Auth Storage** | HttpOnly Cookie + in-memory Bearer fallback (`sessionStorage` guest token) | Bearer token in `expo-secure-store` (in-memory fallback only) + `X-Guest-Session-Token` |
| **CSRF Defense** | `X-Requested-With` + browser `Origin`/`Referer` check | Immune to ambient cookie CSRF (explicit `Authorization: Bearer`) |
| **Chat Transport** | Server-Sent Events (`POST /api/chat/stream` via `fetch`) + JSON fallback | `POST /api/chat` JSON client with health/wake timeout handling (`45s` chat) |
| **Speech Input (STT)** | Browser Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition`) | Direct native OS `SpeechRecognizer` (`expo-speech-recognition@58.2.0`), keyboard fallback |
| **Public `/shared/{token}` Viewer** | Full dedicated SPA view (`SharedItineraryView.jsx`) requiring zero login/install | Generates & copies/shares `/shared/{token}` web URLs for recipients' browsers |
| **PDF Pass Export** | Blob download / browser print view (`pdfGenerator.js` + `/pdf` API) | Writes API PDF binary to `documentDirectory` + OS Share (`pdfPass.js`) |

---

## 3. Verified Frontend-to-Backend Integration Examples

1. **Streaming Chat Turn (Web — `frontend/src/services/api.js` -> `POST /api/chat/stream`):**
   Attaches `Authorization: Bearer ...` (if signed in), `X-Requested-With: XMLHttpRequest`, `X-Guest-Session-Token` (for guest sessions), `X-AI-Consent-Token` / `X-AI-Consent-Enforce`, and `conversation_language` (`'auto'|'en'|'hi'|'ur'|'pa'`); reads SSE `data: {"type":"token|done|error", ...}` lines incrementally.
2. **OTP Verification & Guest Draft Adoption (Android — `AuthScreen.jsx` -> `POST /api/auth/verify-otp`):**
   Sends `{ email, otp_code, is_adult_confirmed: true, accept_policy: true, accept_ai_disclosure: true, policy_version, terms_version, ai_disclosure_version }`, saves returned token in `SecureStore`, then calls `adoptGuestBookingDraftForUser(user_id)` and `saveConversation(...)` cleanly without losing guest work.
3. **Collaborative Itinerary Save & Optimistic Edit (`ItinerariesView.jsx` / `ItineraryScreen.jsx` -> `POST /api/itineraries/{id}/edit/apply`):**
   Sends `{ expected_revision, operation, day_number, updates }`; backend checks collaborator role (`OWNER`/`EDITOR` allowed, `VIEWER` rejected `403`) and increments `revision` atomically (`409` on stale revision conflict).


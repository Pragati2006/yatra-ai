# Yatra AI — Data, Database & Security Technical Guide

---

## 1. MongoDB Atlas Architecture (`mongo_db.py`, `agents/mongo_store.py`)

### 1.1 Connection & Environment Isolation (`mongo_db.py`)
- **Driver & Persistence Gate:** Uses `pymongo` (`4.18.3`) with `dnspython` SRV resolution. `agents/mongo_store.is_mongodb_mode()` returns `True` when `PERSISTENCE_BACKEND=mongodb`, or automatically in `staging` mode (where `PERSISTENCE_BACKEND=sqlite` raises a fail-closed `RuntimeError`), or in `production` when `MONGO_URI` is set.
- **Database Resolution:** `resolve_configured_db_name()` reads `MONGO_DB_NAME` (falling back to `MONGODB_DB_NAME`). In staging, `validate_staging_database_config()` rejects empty names, placeholders (`<...>`, `replace_with`), `yatra-booking-agent` (both in `MONGO_DB_NAME` and parsed URI paths), and `sqlite`.
- **Circuit Breaker:** If `MONGO_URI` is absent in local dev/offline tests (`PERSISTENCE_BACKEND=sqlite`), `mongo_db.is_available()` safely returns `False` so tourist attraction queries fall back to local curated datasets and test suites remain offline-runnable.

### 1.2 Complete Verified MongoDB Collections Schema (`15` Collections)

#### Core Runtime Persistence Collections (`agents/mongo_store.py` — `13` Collections)

| Collection | Key Fields & Types | Indexes & Constraints | Creators / Readers / Updaters | Sensitivity |
| :--- | :--- | :--- | :--- | :--- |
| **`auth_users`** | `_id`, `user_id` (`usr_*`), `email` (`str`), `created_at`, `updated_at`, `preferences` (`dict`) | `email` (`unique=True`), `user_id` (`unique=True`) | Auth registration (`verify_otp`), `get_user_by_*`, deleted via `delete_user_account_data` | **PII (Email)** |
| **`auth_otp_challenges`** | `_id` (`email`), `email`, `otp_hash` (HMAC-SHA256 hex), `attempts` (`int`), `created_at`, `expires_at`, `last_requested_at`, **`ttl_expire_at`** (`datetime`) | `email` (`unique=True`), `expires_at`, `ttl_expire_at` (`expireAfterSeconds=0` TTL) | `request_otp` / `verify_otp` | **High (OTP Hash + Email)** |
| **`auth_sessions`** | `_id` (`token_hash`), `token_hash` (HMAC-SHA256 hex), `user_id`, `email`, `created_at`, `expires_at`, **`ttl_expire_at`** (`datetime`) | `token_hash` (`unique`, `sparse`), `user_id`, `expires_at`, `ttl_expire_at` (`expireAfterSeconds=0` TTL) | `verify_otp`, `get_user_by_session_token`, revoked on `logout` / `delete_account` | **High (Hashed Session + Email)** |
| **`auth_saved_itineraries`** | `_id`, `itinerary_id` (`itin_*`), `user_id` (owner), `title`, `created_at`, `updated_at`, `revision` (`int`), `source_key`, `data` (days/places/dates), `edit_history` (`list`, max 25) | `(user_id, created_at -1)`, `(user_id, source_key)` | Owners & `EDITOR` collaborators; anonymized/transferred cleanly on account deletion if active collaborators exist | **Low/Medium (Trip Plans)** |
| **`itinerary_members`** | `itinerary_id`, `user_id`, `role` (`OWNER`\|`EDITOR`\|`VIEWER`), `added_by`, `created_at`, `revoked_at` | `(itinerary_id, user_id)` (`unique=True`), `(user_id, revoked_at)` | `upsert_itinerary`, `accept_itinerary_invite`, `update_member_role`, `revoke_member` | **Low (RBAC Membership)** |
| **`itinerary_invites`** | `_id`, `invite_id`, `itinerary_id`, `token_hash` (HMAC-SHA256), `role`, `access_mode` (`PUBLIC_READ`\|`COLLAB_INVITE`), `created_by`, `created_at`, `expires_at`, `revoked_at`, `use_count` | `token_hash` (`unique=True`), `(itinerary_id, revoked_at)` | Owner creates share/invite; public reads match `access_mode == "PUBLIC_READ"`; collab accept requires `COLLAB_INVITE` | **Token Hash (Never raw share token)** |
| **`auth_saved_conversations`** | `_id`, `conversation_id`, `user_id`, `title`, `created_at`, `updated_at`, `messages` (`list`), `trip_request`, `itinerary` | `(user_id, created_at -1)` | Auth user save/sync/resume; deleted on `delete_account` | **Medium (User Chat History)** |
| **`auth_user_bookings`** | `_id`, `booking_id` (`VD-DEMO-*`), `user_id`, `session_id`, `plan_version`, `user_name`, `pax_count`, `slot_date`, `category`, `slot_time`, `transport_mode`, `hotel_name`, `total_price`, `payment_status` (`COMPLETED_SANDBOX`), `status` (`SIMULATED_ISSUED`), `created_at`, `receipt` (pilgrims `name`, `age`) | `booking_id` (`unique=True`), `(user_id, created_at -1)` | Created on simulated booking confirm; owner read-only PDF/My Bookings; deleted on `delete_account` | **PII (Pilgrim Names & Ages)** |
| **`chat_sessions`** | `_id`, `session_id`, `user_id` (`str\|None`), `guest_token_hash` (`str\|None`), `guest_token_expires_at`, `trip_request`, `itinerary`, `created_at`, `updated_at` | `session_id` (`unique=True`), `user_id`, `guest_token_expires_at` | Active chat turn persistence, `verify_chat_session_access`, periodic guest token purge | **Session Metadata** |
| **`chat_messages`** | `_id`, `message_id`, `session_id`, `role`, `content`, `metadata` (`detected_language`, `response_language`, `tts_locale`), `created_at` | `(session_id, created_at 1)` | Appended per `/api/chat` turn; deleted when user account deleted | **User Chat Prompts/Replies** |
| **`user_workflows`** | `_id`, `workflow_id`, `session_id`, `state`, `step`, `operation`, `pending_action`, `created_at`, `expires_at`, **`ttl_expire_at`**, `checkpoint_data`, `resume_token` | `workflow_id` (`unique`), `session_id`, `expires_at`, `ttl_expire_at` (`expireAfterSeconds=0` TTL) | Sandboxed RPA workflow pause/resume (`rpa_agent.py`) | **Ephemeral Workflow State** |
| **`policy_consents`** | `_id`, `consent_id`, `subject_key`, `user_id`, `policy_version`, `terms_version`, `ai_disclosure_version`, `is_adult_confirmed`, `scope`, `accepted_at` | `(user_id, accepted_at -1)`, `subject_key` | Recorded at OTP verify & `/api/auth/consent`; purged on account deletion | **Compliance Audit Log** |
| **`account_deletions`** | Partial-deletion retry tombstones (`user_id`, hashed retry token, failed stages, bounded expiry) | Indexed by cleanup retry handler | Created ONLY if multi-collection cascade deletion encounters a transient failure so old sessions stay blocked & cleanup retries cleanly | **Security State (Minimal)** |

#### Curated Tourism Knowledge Collections (`mongo_db.py` — `2` Collections)
- **`tourist_attractions`:** Curated Jammu & Kashmir destinations (`name`, `category`, `district`, `region`, `description`, `image_gallery`, coordinates, metadata).
- **`yatra_information`:** Pilgrimage operational/domain guidance records queried by `mongodb_agent.py`.

### 1.3 SQLite Offline / Test Parity (`agents/auth_service.py` & `agents/session_store.py`)
When `PERSISTENCE_BACKEND=sqlite` (local development & isolated tests), the backend mirrors the exact schemas cleanly across `14` SQLite tables in two local files (`data/auth_store.db`: `otp_challenges`, `auth_sessions`, `users`, `saved_itineraries`, `itinerary_members`, `itinerary_invites`, `saved_conversations`, `user_bookings`, `policy_consents`, `account_deletions`, `retention_purge_lease`; and `data/sessions.db`: `sessions`, `messages`, `user_workflows`).

---

## 2. Multi-Layer Storage Comparison Matrix (Part D2)

| Storage Medium | Purpose | Exact Data Stored | Lifetime / Persistence | Security Considerations |
| :--- | :--- | :--- | :--- | :--- |
| **MongoDB Atlas** | Cloud primary DB | Users, hashed OTP/session/invite tokens, itineraries, RBAC, chats, simulated bookings, consents, attractions | Persistent for user data; MongoDB TTL auto-purges expired OTP, sessions, and workflows | `readWrite` app user, encrypted TLS (`mongodb+srv`), HMAC token hashing, cascade account deletion |
| **SQLite (`auth_store.db`, `sessions.db`)** | Offline dev & isolated test DB | Exact relational parity schema for all auth, trip, chat, workflow & consent tables | Local disk (`./data/`) | Forbidden in staging (`RuntimeError`); protected by `DATA_DIR` writability checks |
| **Android `SecureStore`** | Mobile credential vault | Authenticated Bearer token (`AUTH_TOKEN_KEY`) | Hardware-backed Keystore until logout | Falls back to RAM-only (NEVER writes auth token to plaintext `AsyncStorage`) |
| **Android `AsyncStorage`** | Mobile app state & drafts | Language/theme/TTS prefs, per-user/guest booking drafts, guest chat messages | Local device persistence | Scrubbed per user; guest drafts isolated and adoptable on sign-in |
| **Web `sessionStorage` & RAM** | Web browser active session state | Auth bearer token held in JS memory (`currentToken`); `X-Guest-Session-Token` in `sessionStorage` | Tab lifetime (RAM/sessionStorage) + HttpOnly cookie | Auth token NEVER written to `localStorage`; legacy tokens purged; XSS-hardened CSP |
| **Web `localStorage`** | Non-sensitive web UX preferences & scoped drafts | UI/AI/TTS language prefs, guest/user booking drafts (`bookingDraftStorage.js`), AI consent ack version | Persistent across browser reloads | Sensitive booking IDs/tokens stripped; strictly scoped by `user_id` vs `guest` |

---

## 3. Guest vs Authenticated Users & Data Lifecycles (Part D3 & D4)

### Guest vs Authenticated Model
- **Guest Access:** Any visitor can open Web or Android directly, chat with Yatra AI, view weather/destinations/transport/stays, generate multi-day itineraries (`POST /api/itineraries/guest/generate`), preview edits, and prepare booking drafts **without logging in**. Guest chat sessions receive a server-minted capability secret (`X-Guest-Session-Token`, stored hashed on the server) preventing session ID guessing/hijacking (`test_session_ownership_security.py`).
- **Authenticated Gates:** Saving to account, viewing `My Bookings`, accepting collaborator invites, generating public/collab links, confirming mock bookings, and downloading server booking PDFs require Email OTP authentication (`18+` age & Policy consent).
- **Cancelling Login Preserves Drafts:** Closing the login modal/screen leaves guest itineraries, chat history, and booking drafts intact; completing OTP sign-in smoothly migrates/adopts guest drafts (`transfer-trip`, `transfer-booking`, `transfer-conversation` with valid guest proof).

### Key Data Lifecycles (Step-by-Step)
1. **Registration & OTP Verification:** `POST /api/auth/request-otp` -> validates normalized email + rate limit (`8/min`) -> generates 6-digit CSPRNG OTP -> hashes with `AUTH_HMAC_SECRET` -> stores `otp_hash` in `auth_otp_challenges` (`5 min` expiry) -> dispatches via Brevo/SMTP -> `POST /api/auth/verify-otp` verifies `18+` + Policy consent + HMAC hash (max `5` attempts) -> upserts `auth_users` & records `policy_consents` -> mints 256-bit session token, stores `token_hash` in `auth_sessions` (`30 day` TTL), returns token / sets `HttpOnly; Secure; SameSite=Lax` cookie.
2. **Public Share vs Collaborator Invite:** Owner sends `POST /api/itineraries/{id}/shares` -> backend generates random token, stores only `token_hash` in `itinerary_invites`:
   - If `access_mode="PUBLIC_READ"`: returns `https://<frontend>/shared/{raw_token}`. Recipient opens it in any browser (`GET /api/itineraries/shared/{token}`) without login or Android install; backend strips owner email/IDs/private booking refs (`_sanitize_public_itinerary`).
   - If `access_mode="COLLAB_INVITE"`: recipient must authenticate and call `POST /api/itineraries/invites/{token}/accept` -> inserts `itinerary_members` (`VIEWER` or `EDITOR`). Cross-mode token misuse returns `403`.
   - Owner revocation (`DELETE .../invites/{id}`) marks `revoked_at` and rejects further access immediately.
3. **Itinerary Optimistic Concurrency & Undo:** `POST /edit/apply` sends `expected_revision`; server checks `revision == expected_revision` (`409 Conflict` if stale), pushes previous state into `edit_history` (capped at 25), increments `revision`. `/undo` pops the latest snapshot cleanly.
4. **Cascading Account Deletion (`DELETE /api/auth/account`):** Requires exact confirmation phrase `"DELETE MY ACCOUNT"` (+ email confirmation & CSRF check). Under per-user lock, revokes `auth_sessions` immediately, deletes `auth_otp_challenges`, `policy_consents`, `auth_saved_conversations`, `auth_user_bookings`, `chat_sessions`, `chat_messages`, `user_workflows`, private `auth_saved_itineraries`, transfers/anonymizes shared itineraries that still have active collaborators so other teammates aren't broken, and deletes `auth_users`—recording a retry tombstone in `account_deletions` if any store transiently fails.

---

## 4. Implemented Security & Privacy Controls (Part D5)
- **Secret Management:** `validate_and_get_auth_secret()` fails closed on startup if `AUTH_HMAC_SECRET` is missing, `< 32` chars, or placeholder in deployed modes; `.env*` secrets ignored in `.gitignore`.
- **Cryptographic Hashing:** Session tokens, OTP codes, share/invite tokens, and guest session tokens are stored hashed server-side via HMAC-SHA256 keyed with `AUTH_HMAC_SECRET`.
- **CSRF & CORS:** Cookie-authenticated state changes require valid `https://` allowed `Origin`/`Referer` + anti-CSRF custom header (`verify_csrf_protection`); Bearer requests bypass cookie CSRF risk cleanly. CORS uses strict allowlists, zero wildcards.
- **Ownership & RBAC:** Every `/saved-*`, `/chat/history/{id}`, `/booking/{id}/pdf`, `/rpa/workflow/*`, and `/itineraries/{id}` endpoint verifies caller ownership or collaborator role (`OWNER` > `EDITOR` > `VIEWER`).
- **Privacy Compliance & Retention:** Configurable operational retention defaults in `agents/privacy_service.py` (`RETENTION_*` env vars), explicit Groq AI disclosure + pre-transmission regex PII scrubbing (`utils/masking.py`), `SanitizingFormatter` logging filter preventing leaked keys/OTPs in logs, and prominent legal-review banner (`DRAFT_REQUIRING_FORMAL_LEGAL_REVIEW`) acknowledging formal legal/DPO review is required prior to public launch.


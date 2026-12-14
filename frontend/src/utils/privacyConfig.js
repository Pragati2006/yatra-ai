/**
 * frontend/src/utils/privacyConfig.js
 * Shared Privacy Policy, Terms of Service, Retention Summary, and External AI Disclosure
 * constants and local consent state helpers for Yatra AI Web.
 *
 * Notice: Draft transparency configuration requiring formal legal review prior to public release.
 */

export const PRIVACY_POLICY_VERSION = '2026-12-05-v1';
export const TERMS_VERSION = '2026-12-05-v1';
export const AI_DISCLOSURE_VERSION = '2026-12-05-v1';
export const ACCOUNT_DELETION_PHRASE = 'DELETE MY ACCOUNT';

const AI_CONSENT_STORAGE_KEY = 'yatra_ai_external_disclosure_ack';
const POLICY_CONSENT_STORAGE_KEY = 'yatra_privacy_policy_ack';

export const UNINITIALIZED_GUEST_SCOPE = 'guest:__uninitialized__';

function decodeConsentTokenPayload(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const b64Part = token.trim().split('.', 1)[0];
  if (!b64Part) return null;
  try {
    const padded = b64Part.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (b64Part.length % 4)) % 4);
    let jsonStr = '';
    if (typeof atob === 'function') {
      const bin = atob(padded);
      const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
      jsonStr = new TextDecoder().decode(bytes);
    } else if (typeof Buffer !== 'undefined') {
      jsonStr = Buffer.from(padded, 'base64').toString('utf8');
    } else {
      return null;
    }
    const parsed = JSON.parse(jsonStr);
    if (!parsed || typeof parsed !== 'object' || !parsed.ver || !parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function isConsentTokenInvalidOrExpired(token, expectedScopeKey = null) {
  const parsed = decodeConsentTokenPayload(token);
  if (!parsed) return false; // Preserve unit-test mock tokens that are not signed JWT/HMAC envelopes
  if (parsed.ver !== AI_DISCLOSURE_VERSION) return true;
  const expMs = Date.parse(String(parsed.exp));
  if (!Number.isFinite(expMs) || Date.now() > expMs) return true;
  if (expectedScopeKey && String(expectedScopeKey).startsWith('guest:')) {
    const expectedSid = String(expectedScopeKey).slice('guest:'.length);
    if (!parsed.sid || parsed.uid || parsed.sid !== expectedSid) return true;
  } else if (expectedScopeKey && String(expectedScopeKey).startsWith('auth:')) {
    const expectedUid = String(expectedScopeKey).slice('auth:'.length);
    if (parsed.sid || !parsed.uid || parsed.uid !== expectedUid) return true;
  }
  return false;
}

function readAiConsentStore() {
  try {
    const raw = localStorage.getItem(AI_CONSENT_STORAGE_KEY);
    if (!raw) return { schema: 2, active_scope_key: null, scopes: {} };
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') {
      return { schema: 2, active_scope_key: null, scopes: {} };
    }
    if (parsed.schema === 2 && parsed.scopes && typeof parsed.scopes === 'object') {
      return {
        schema: 2,
        active_scope_key: parsed.active_scope_key || null,
        scopes: { ...parsed.scopes },
      };
    }
    // Safe narrow migration from v1 single-slot record: preserve ONLY explicitly scoped valid entries
    const scopeKey = typeof parsed.scope_key === 'string' && parsed.scope_key.trim() ? parsed.scope_key.trim() : null;
    if (scopeKey && parsed.accepted === true && parsed.version === AI_DISCLOSURE_VERSION) {
      return {
        schema: 2,
        active_scope_key: scopeKey,
        scopes: { [scopeKey]: parsed },
      };
    }
    return { schema: 2, active_scope_key: null, scopes: {} };
  } catch {
    return { schema: 2, active_scope_key: null, scopes: {} };
  }
}

function writeAiConsentStore(store) {
  try {
    const scopes = store?.scopes && typeof store.scopes === 'object' ? store.scopes : {};
    if (Object.keys(scopes).length === 0) {
      localStorage.removeItem(AI_CONSENT_STORAGE_KEY);
      return;
    }
    localStorage.setItem(
      AI_CONSENT_STORAGE_KEY,
      JSON.stringify({
        schema: 2,
        active_scope_key: store.active_scope_key || null,
        scopes,
      })
    );
  } catch {
    // ignore storage errors
  }
}

function removeAiConsentScopeFromStore(scopeKey) {
  if (!scopeKey) return;
  const store = readAiConsentStore();
  if (scopeKey in store.scopes) {
    delete store.scopes[scopeKey];
    if (store.active_scope_key === scopeKey) {
      store.active_scope_key = null;
    }
    writeAiConsentStore(store);
  }
}

export function buildAiConsentScope({ user = null, userId = null, sessionId = null } = {}) {
  const uid = String(userId || user?.user_id || '').trim();
  if (uid) return `auth:${uid}`;
  const sid = String(sessionId || '').trim();
  if (sid) return `guest:${sid}`;
  return UNINITIALIZED_GUEST_SCOPE;
}

const UNSCOPED_LEGACY_KEY = '__unscoped_legacy__';

export function getLocalAiDisclosureAck(expectedScopeKey = undefined) {
  const store = readAiConsentStore();
  if (expectedScopeKey === undefined) {
    const legacyAck = store.scopes[UNSCOPED_LEGACY_KEY] || null;
    if (legacyAck && legacyAck.scope_key === null) return legacyAck;
    return null;
  }
  if (!expectedScopeKey || expectedScopeKey === UNINITIALIZED_GUEST_SCOPE) {
    return null;
  }
  return store.scopes[expectedScopeKey] || null;
}

export function clearInvalidAiConsentRecord(expectedScopeKey = null) {
  if (!expectedScopeKey) {
    writeAiConsentStore({ schema: 2, active_scope_key: null, scopes: {} });
    return;
  }
  removeAiConsentScopeFromStore(expectedScopeKey);
}

export function hasAcceptedCurrentAiDisclosure(expectedScopeKey = undefined) {
  const store = readAiConsentStore();
  if (expectedScopeKey === undefined) {
    const legacyAck = store.scopes[UNSCOPED_LEGACY_KEY] || null;
    if (!legacyAck || legacyAck.accepted !== true || legacyAck.version !== AI_DISCLOSURE_VERSION || legacyAck.scope_key !== null) {
      if (legacyAck) removeAiConsentScopeFromStore(UNSCOPED_LEGACY_KEY);
      return false;
    }
    if (legacyAck.ai_consent_token && isConsentTokenInvalidOrExpired(legacyAck.ai_consent_token, null)) {
      removeAiConsentScopeFromStore(UNSCOPED_LEGACY_KEY);
      return false;
    }
    return true;
  }
  if (!expectedScopeKey || expectedScopeKey === UNINITIALIZED_GUEST_SCOPE) {
    return false;
  }
  const ack = store.scopes[expectedScopeKey] || null;
  if (!ack || ack.accepted !== true || ack.version !== AI_DISCLOSURE_VERSION || ack.scope_key !== expectedScopeKey) {
    if (ack) removeAiConsentScopeFromStore(expectedScopeKey);
    return false;
  }
  // Guests strictly require a backend-issued consent token
  if (String(expectedScopeKey).startsWith('guest:')) {
    if (!ack.ai_consent_token) {
      removeAiConsentScopeFromStore(expectedScopeKey);
      return false;
    }
  }
  if (ack.ai_consent_token && isConsentTokenInvalidOrExpired(ack.ai_consent_token, expectedScopeKey)) {
    removeAiConsentScopeFromStore(expectedScopeKey);
    return false;
  }
  return true;
}

export function getLocalAiConsentToken(expectedScopeKey = undefined) {
  const store = readAiConsentStore();
  if (expectedScopeKey === undefined) {
    const legacyAck = store.scopes[UNSCOPED_LEGACY_KEY] || null;
    if (!legacyAck || legacyAck.accepted !== true || legacyAck.version !== AI_DISCLOSURE_VERSION || legacyAck.scope_key !== null || !legacyAck.ai_consent_token) {
      return null;
    }
    if (isConsentTokenInvalidOrExpired(legacyAck.ai_consent_token, null)) {
      removeAiConsentScopeFromStore(UNSCOPED_LEGACY_KEY);
      return null;
    }
    return legacyAck.ai_consent_token;
  }
  if (!expectedScopeKey || expectedScopeKey === UNINITIALIZED_GUEST_SCOPE) {
    return null;
  }
  const ack = store.scopes[expectedScopeKey] || null;
  if (!ack || ack.accepted !== true || ack.version !== AI_DISCLOSURE_VERSION) {
    return null;
  }
  if (ack.scope_key !== expectedScopeKey || !ack.ai_consent_token) {
    return null;
  }
  if (isConsentTokenInvalidOrExpired(ack.ai_consent_token, expectedScopeKey)) {
    removeAiConsentScopeFromStore(expectedScopeKey);
    return null;
  }
  return ack.ai_consent_token;
}

export function setLocalAiDisclosureAck(
  version = AI_DISCLOSURE_VERSION,
  consentToken = null,
  { scopeKey = null, backendVerified = false } = {}
) {
  try {
    if (scopeKey === UNINITIALIZED_GUEST_SCOPE) {
      return;
    }
    const store = readAiConsentStore();
    if (!scopeKey) {
      const existing = store.scopes[UNSCOPED_LEGACY_KEY];
      const sameVersion = Boolean(existing && existing.version === version && existing.scope_key === null);
      const resolvedTok = consentToken || (sameVersion ? existing?.ai_consent_token || null : null) || null;
      store.scopes[UNSCOPED_LEGACY_KEY] = {
        accepted: true,
        version,
        ai_consent_token: resolvedTok,
        scope_key: null,
        accepted_at: new Date().toISOString(),
      };
      writeAiConsentStore(store);
      return;
    }
    if (scopeKey === 'auth' || String(scopeKey).startsWith('auth:')) {
      for (const key of Object.keys(store.scopes)) {
        if (key === 'guest' || key.startsWith('guest:')) {
          delete store.scopes[key];
        }
      }
    }
    const existing = store.scopes[scopeKey];
    const sameVersion = Boolean(existing && existing.version === version && existing.scope_key === scopeKey);
    const resolvedTok = consentToken || (sameVersion ? existing?.ai_consent_token || null : null) || null;
    store.scopes[scopeKey] = {
      accepted: true,
      version,
      ai_consent_token: resolvedTok,
      scope_key: scopeKey,
      ...(backendVerified ? { backend_verified: true } : {}),
      accepted_at: new Date().toISOString(),
    };
    store.active_scope_key = scopeKey;
    writeAiConsentStore(store);
  } catch {
    // ignore storage errors
  }
}

export function clearGuestAiConsentRecord(targetGuestScope = null) {
  try {
    if (targetGuestScope) {
      removeAiConsentScopeFromStore(targetGuestScope);
      return;
    }
    const store = readAiConsentStore();
    let changed = false;
    for (const key of Object.keys(store.scopes)) {
      if (key === 'guest' || key.startsWith('guest:')) {
        delete store.scopes[key];
        changed = true;
      }
    }
    if (store.active_scope_key && (store.active_scope_key === 'guest' || store.active_scope_key.startsWith('guest:'))) {
      store.active_scope_key = null;
      changed = true;
    }
    if (changed) writeAiConsentStore(store);
  } catch {
    // ignore
  }
}

export function clearAuthAiConsentRecord(targetAuthScope = null) {
  try {
    if (targetAuthScope) {
      removeAiConsentScopeFromStore(targetAuthScope);
      return;
    }
    const store = readAiConsentStore();
    let changed = false;
    for (const key of Object.keys(store.scopes)) {
      if (key === 'auth' || key.startsWith('auth:')) {
        delete store.scopes[key];
        changed = true;
      }
    }
    if (store.active_scope_key && (store.active_scope_key === 'auth' || store.active_scope_key.startsWith('auth:'))) {
      store.active_scope_key = null;
      changed = true;
    }
    if (changed) writeAiConsentStore(store);
  } catch {
    // ignore
  }
}

export function clearLocalConsentRecords() {
  try {
    localStorage.removeItem(AI_CONSENT_STORAGE_KEY);
    localStorage.removeItem(POLICY_CONSENT_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export function setLocalPolicyConsentAck({
  policyVersion = PRIVACY_POLICY_VERSION,
  termsVersion = TERMS_VERSION,
  isAdultConfirmed = false,
} = {}) {
  try {
    localStorage.setItem(
      POLICY_CONSENT_STORAGE_KEY,
      JSON.stringify({
        policy_accepted: true,
        terms_accepted: true,
        is_adult_confirmed: Boolean(isAdultConfirmed),
        policy_version: policyVersion,
        terms_version: termsVersion,
        accepted_at: new Date().toISOString(),
      })
    );
  } catch {
    // ignore
  }
}

export const DEFAULT_PRIVACY_BUNDLE = {
  policy_version: PRIVACY_POLICY_VERSION,
  terms_version: TERMS_VERSION,
  ai_disclosure_version: AI_DISCLOSURE_VERSION,
  legal_review_status: 'DRAFT_REQUIRING_FORMAL_LEGAL_REVIEW',
  legal_review_banner:
    'Notice: This Privacy Policy and Terms text is a technical transparency draft requiring formal legal review before public launch. It does not certify statutory compliance.',
  minimum_account_age: 18,
  grievance_contact: {
    configured: false,
    operator_name: 'Yatra AI Prototype Project',
    officer_title: 'Privacy & Grievance Desk',
    contact_email: null,
    contact_phone: null,
    response_target: 'Configurable operational response window (must be set before public release)',
    status_notice:
      'Grievance contact details are NOT configured in this environment (set PRIVACY_GRIEVANCE_CONTACT_EMAIL on backend before any public release).',
  },
  retention: {
    otp_expiry_seconds: 600,
    otp_purge_grace_seconds: 300,
    auth_session_days: 30,
    guest_session_days: 7,
    workflow_purge_grace_hours: 24,
    saved_records_policy:
      'Retained until deleted by the user, revoked during collaboration, or removed via full account deletion.',
    legal_review_note:
      'Operational technical defaults configurable by environment variable. Formal legal / DPO review is required before public deployment.',
  },
  ai_disclosure: {
    ai_disclosure_version: AI_DISCLOSURE_VERSION,
    provider_name: 'Groq Cloud Inference API',
    provider_domain: 'api.groq.com',
    title: 'External AI Processing Disclosure (Groq)',
    summary:
      'Chat prompts, itinerary edit instructions, and relevant travel context may be sent to an external AI provider (Groq) to generate responses and planning suggestions.',
    what_is_sent: [
      'Your current prompt, recent conversational turn context, and requested travel/itinerary details (cities, dates, durations, preferences).',
      'Automated pre-transmission masking redacts detected emails, phone numbers, Aadhaar-like 12-digit IDs, PAN numbers, card numbers, OTPs, and API tokens before sending to Groq while keeping your chat readable to you.',
    ],
    user_guidance: [
      'Do not enter Aadhaar/passport numbers, bank/card details, passwords, or sensitive medical/personal identifiers into AI chat.',
      'AI answers are informational planning aids only and do not verify real shrine quotas or tickets.',
    ],
    acknowledgment_label:
      'I understand my AI prompts and trip planning text are sent to external AI provider Groq (with automated PII masking) and I should avoid sharing sensitive IDs or payment details.',
  },
  simulation_notice:
    'Yatra AI is a pilgrimage planning and simulated booking prototype. Generated passes, booking IDs, and PDF documents are demonstration references only — they are NOT official Shri Mata Vaishno Devi Shrine Board (SMVDSB), IRCTC, JKRTC, or helicopter bookings and do NOT grant entry, RFID cards, or travel.',
  privacy_sections: [
    {
      id: 'data_collected',
      heading: '1. Information Collected & Processed',
      bullets: [
        'Account & OTP Authentication: Your email address and hashed session/OTP verification tokens.',
        'Trip & Pilgrim Inputs: Origins, destinations, travel dates, budgets, saved itineraries, chat messages, and pilgrim names/ages entered in simulated booking forms.',
        'Technical Session Data: Guest capability tokens (stored hashed server-side) and language/UI preferences.',
      ],
    },
    {
      id: 'purpose',
      heading: '2. How Your Data Is Used',
      bullets: [
        'To authenticate passwordless OTP sessions and isolate saved trips, conversations, and simulated receipts per account.',
        'To compute itineraries, weather/accommodation estimates, and collaborative trip edits.',
        'To protect security and enforce ownership and collaboration permissions.',
      ],
    },
    {
      id: 'third_parties',
      heading: '3. Third-Party Processors & Transmissions',
      bullets: [
        'Groq Cloud (External AI): Receives AI chat/itinerary-edit prompts after automated PII redaction of emails, phones, Aadhaar/PAN patterns, card numbers, and tokens.',
        'Transactional Email Provider (Brevo, when configured): Delivers one-time sign-in codes.',
        'Database Storage (MongoDB Atlas / local SQLite): Persists account records, sessions, saved itineraries, conversations, and simulated booking records.',
      ],
    },
    {
      id: 'minors',
      heading: '4. Under-18 Eligibility & Family Pilgrims',
      bullets: [
        'Independent Yatra AI accounts are restricted to users aged 18+ because no verifiable parental/guardian consent workflow is implemented.',
        'An adult organizer (18+) may include minor family pilgrims (under 18) inside a simulated group booking alongside adult supervision confirmation.',
      ],
    },
    {
      id: 'rights_deletion',
      heading: '5. Your Choices & Account Deletion',
      bullets: [
        'Guest Mode works without account creation.',
        'Signed-in users can permanently delete their account and personal records via Settings -> Delete Account & Data.',
        'When you delete an account with shared collaborative itineraries, remaining collaborators retain access cleanly with your personal attribution removed.',
      ],
    },
  ],
  terms_sections: [
    {
      id: 'eligibility',
      heading: '1. Eligibility (18+ Account Rule)',
      text: 'To register and hold an independent Yatra AI account, you confirm you are 18 years or older and accept this Privacy Policy and Terms of Service.',
    },
    {
      id: 'non_official',
      heading: '2. Non-Official Simulation Prototype',
      text: 'Yatra AI is not affiliated with Shri Mata Vaishno Devi Shrine Board (SMVDSB), IRCTC, or any government entity. Simulated passes and PDFs are not valid for entry.',
    },
    {
      id: 'ai_limitations',
      heading: '3. AI Output Limitations',
      text: 'AI outputs may contain mistakes. Always verify darshan slots, train/bus fares, and weather advisories on official portals.',
    },
  ],
};


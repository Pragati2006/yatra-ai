/**
 * android/src/utils/privacyConfig.js
 * Shared Privacy Policy, Terms of Service, Retention Summary, and External AI Disclosure
 * constants and persistent acknowledgment helpers for Yatra AI Android.
 *
 * Notice: Draft transparency configuration requiring formal legal review prior to public release.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { Buffer } from 'buffer';

export const PRIVACY_POLICY_VERSION = '2026-12-05-v1';
export const TERMS_VERSION = '2026-12-05-v1';
export const AI_DISCLOSURE_VERSION = '2026-12-05-v1';
export const ACCOUNT_DELETION_PHRASE = 'DELETE MY ACCOUNT';

const AI_ACK_KEY = '@yatra_ai_external_disclosure_ack_v1';
const POLICY_ACK_KEY = '@yatra_privacy_policy_ack_v1';

export const UNINITIALIZED_GUEST_SCOPE = 'guest:__uninitialized__';

let inMemoryConsentStore = null;

function emptyMobileConsentStore() {
  return { schema: 2, active_scope_key: null, scopes: {} };
}

async function readMobileConsentStore() {
  if (inMemoryConsentStore && inMemoryConsentStore.schema === 2) {
    return {
      schema: 2,
      active_scope_key: inMemoryConsentStore.active_scope_key || null,
      scopes: { ...(inMemoryConsentStore.scopes || {}) },
    };
  }
  try {
    const raw = await AsyncStorage.getItem(AI_ACK_KEY);
    if (!raw) {
      inMemoryConsentStore = emptyMobileConsentStore();
      return emptyMobileConsentStore();
    }
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && parsed.schema === 2 && parsed.scopes && typeof parsed.scopes === 'object') {
      inMemoryConsentStore = {
        schema: 2,
        active_scope_key: parsed.active_scope_key || null,
        scopes: { ...parsed.scopes },
      };
      return {
        schema: 2,
        active_scope_key: inMemoryConsentStore.active_scope_key,
        scopes: { ...inMemoryConsentStore.scopes },
      };
    }
    // Safe migration from single-slot format: keep ONLY explicitly scoped, current-version entries
    const scopeKey = typeof parsed?.scope_key === 'string' && parsed.scope_key.trim() ? parsed.scope_key.trim() : null;
    if (scopeKey && parsed?.accepted === true && parsed?.version === AI_DISCLOSURE_VERSION) {
      const migrated = {
        schema: 2,
        active_scope_key: scopeKey,
        scopes: { [scopeKey]: parsed },
      };
      inMemoryConsentStore = migrated;
      return { schema: 2, active_scope_key: scopeKey, scopes: { [scopeKey]: parsed } };
    }
  } catch {
    // ignore storage read error
  }
  inMemoryConsentStore = emptyMobileConsentStore();
  return emptyMobileConsentStore();
}

async function writeMobileConsentStore(store) {
  const cleanScopes = store?.scopes && typeof store.scopes === 'object' ? { ...store.scopes } : {};
  const next = {
    schema: 2,
    active_scope_key: store?.active_scope_key || null,
    scopes: cleanScopes,
  };
  if (Object.keys(cleanScopes).length === 0) {
    inMemoryConsentStore = emptyMobileConsentStore();
    try {
      await AsyncStorage.removeItem(AI_ACK_KEY);
    } catch {
      // ignore
    }
    return;
  }
  inMemoryConsentStore = next;
  try {
    await AsyncStorage.setItem(AI_ACK_KEY, JSON.stringify(next));
  } catch {
    // ignore storage write error
  }
}

async function removeMobileConsentScope(scopeKey) {
  if (!scopeKey) return;
  const store = await readMobileConsentStore();
  if (scopeKey in store.scopes) {
    delete store.scopes[scopeKey];
    if (store.active_scope_key === scopeKey) {
      store.active_scope_key = null;
    }
    await writeMobileConsentStore(store);
  }
}

function decodeConsentTokenPayload(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const b64Part = token.trim().split('.', 1)[0];
  if (!b64Part) return null;
  try {
    const padded = b64Part.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (b64Part.length % 4)) % 4);
    const jsonStr = Buffer.from(padded, 'base64').toString('utf8');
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
  if (!parsed) return false;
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

export function buildAiConsentScope({ user = null, userId = null, sessionId = null } = {}) {
  const uid = String(userId || user?.user_id || '').trim();
  if (uid) return `auth:${uid}`;
  const sid = String(sessionId || '').trim();
  if (sid) return `guest:${sid}`;
  return UNINITIALIZED_GUEST_SCOPE;
}

export function extractAiConsentRequiredError(err) {
  if (!err || typeof err !== 'object') return null;
  const status = err.status ?? err.response?.status ?? null;
  const detail = err.detail ?? err.data?.detail ?? err.response?.data?.detail ?? null;
  const errorCode =
    err.errorCode ||
    (detail && typeof detail === 'object' ? detail.error_code : null) ||
    err.data?.error_code ||
    null;

  if (status !== 403 || errorCode !== 'AI_DISCLOSURE_CONSENT_REQUIRED') {
    return null;
  }
  const message =
    (detail && typeof detail === 'object' && typeof detail.message === 'string' && detail.message.trim()) ||
    (typeof err.message === 'string' && err.message.trim() && !err.message.trim().startsWith('{') ? err.message.trim() : '') ||
    'External AI processing disclosure (Groq) must be accepted before using AI-backed features.';
  const requiredVersion =
    (detail && typeof detail === 'object' && detail.required_version) || null;
  return {
    status: 403,
    errorCode: 'AI_DISCLOSURE_CONSENT_REQUIRED',
    requiredVersion,
    message,
    detail,
  };
}

export async function clearInvalidMobileAiConsentRecord(expectedScopeKey = null) {
  if (!expectedScopeKey) {
    await writeMobileConsentStore(emptyMobileConsentStore());
    return;
  }
  await removeMobileConsentScope(expectedScopeKey);
}

export async function clearAuthMobileAiConsentRecord(targetAuthScope = null) {
  if (targetAuthScope) {
    await removeMobileConsentScope(targetAuthScope);
    return;
  }
  const store = await readMobileConsentStore();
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
  if (changed) {
    await writeMobileConsentStore(store);
  }
}

const UNSCOPED_LEGACY_KEY = '__unscoped_legacy__';

export async function hasAcceptedCurrentAiDisclosure(expectedScopeKey = undefined) {
  const store = await readMobileConsentStore();
  if (expectedScopeKey === undefined) {
    const legacyAck = store.scopes[UNSCOPED_LEGACY_KEY] || null;
    if (!legacyAck || legacyAck.accepted !== true || legacyAck.version !== AI_DISCLOSURE_VERSION || legacyAck.scope_key !== null) {
      if (legacyAck) await removeMobileConsentScope(UNSCOPED_LEGACY_KEY);
      return false;
    }
    if (legacyAck.ai_consent_token && isConsentTokenInvalidOrExpired(legacyAck.ai_consent_token, null)) {
      await removeMobileConsentScope(UNSCOPED_LEGACY_KEY);
      return false;
    }
    return true;
  }
  if (!expectedScopeKey || expectedScopeKey === UNINITIALIZED_GUEST_SCOPE) {
    return false;
  }
  const ack = store.scopes[expectedScopeKey] || null;
  if (!ack || ack.accepted !== true || ack.version !== AI_DISCLOSURE_VERSION || ack.scope_key !== expectedScopeKey) {
    if (ack) await removeMobileConsentScope(expectedScopeKey);
    return false;
  }
  if (String(expectedScopeKey).startsWith('guest:') && !ack.ai_consent_token) {
    await removeMobileConsentScope(expectedScopeKey);
    return false;
  }
  if (ack.ai_consent_token && isConsentTokenInvalidOrExpired(ack.ai_consent_token, expectedScopeKey)) {
    await removeMobileConsentScope(expectedScopeKey);
    return false;
  }
  return true;
}

export async function getMobileAiConsentToken(expectedScopeKey = undefined) {
  const store = await readMobileConsentStore();
  if (expectedScopeKey === undefined) {
    const legacyAck = store.scopes[UNSCOPED_LEGACY_KEY] || null;
    if (!legacyAck || legacyAck.accepted !== true || legacyAck.version !== AI_DISCLOSURE_VERSION || legacyAck.scope_key !== null || !legacyAck.ai_consent_token) {
      return null;
    }
    if (isConsentTokenInvalidOrExpired(legacyAck.ai_consent_token, null)) {
      await removeMobileConsentScope(UNSCOPED_LEGACY_KEY);
      return null;
    }
    return legacyAck.ai_consent_token;
  }
  if (!expectedScopeKey || expectedScopeKey === UNINITIALIZED_GUEST_SCOPE) {
    return null;
  }
  const ack = store.scopes[expectedScopeKey] || null;
  if (!ack || ack.accepted !== true || ack.version !== AI_DISCLOSURE_VERSION || ack.scope_key !== expectedScopeKey || !ack.ai_consent_token) {
    return null;
  }
  if (isConsentTokenInvalidOrExpired(ack.ai_consent_token, expectedScopeKey)) {
    await removeMobileConsentScope(expectedScopeKey);
    return null;
  }
  return ack.ai_consent_token;
}

export async function setMobileAiDisclosureAck(
  version = AI_DISCLOSURE_VERSION,
  consentToken = null,
  { scopeKey = null, backendVerified = false } = {}
) {
  if (scopeKey === UNINITIALIZED_GUEST_SCOPE) {
    return null;
  }
  const store = await readMobileConsentStore();
  if (!scopeKey) {
    const existing = store.scopes[UNSCOPED_LEGACY_KEY];
    const sameScope = Boolean(existing && existing.version === version && existing.scope_key === null);
    const existingToken = sameScope ? existing?.ai_consent_token || null : null;
    const payload = {
      accepted: true,
      version,
      ai_consent_token: consentToken || existingToken || null,
      scope_key: null,
      accepted_at: new Date().toISOString(),
    };
    store.scopes[UNSCOPED_LEGACY_KEY] = payload;
    await writeMobileConsentStore(store);
    return payload;
  }
  if (scopeKey === 'auth' || String(scopeKey).startsWith('auth:')) {
    for (const key of Object.keys(store.scopes)) {
      if (key === 'guest' || key.startsWith('guest:')) {
        delete store.scopes[key];
      }
    }
  }
  const existing = store.scopes[scopeKey];
  const sameScope = Boolean(existing && existing.version === version && existing.scope_key === scopeKey);
  const existingToken = sameScope ? existing?.ai_consent_token || null : null;
  const payload = {
    accepted: true,
    version,
    ai_consent_token: consentToken || existingToken || null,
    scope_key: scopeKey,
    ...(backendVerified ? { backend_verified: true } : {}),
    accepted_at: new Date().toISOString(),
  };
  store.scopes[scopeKey] = payload;
  store.active_scope_key = scopeKey;
  await writeMobileConsentStore(store);
  return payload;
}

export async function clearGuestMobileAiConsentRecord(targetGuestScope = null) {
  if (targetGuestScope) {
    await removeMobileConsentScope(targetGuestScope);
    return;
  }
  const store = await readMobileConsentStore();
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
  if (changed) {
    await writeMobileConsentStore(store);
  }
}

export async function setMobilePolicyConsentAck({
  policyVersion = PRIVACY_POLICY_VERSION,
  termsVersion = TERMS_VERSION,
  isAdultConfirmed = false,
} = {}) {
  const payload = {
    policy_accepted: true,
    terms_accepted: true,
    is_adult_confirmed: Boolean(isAdultConfirmed),
    policy_version: policyVersion,
    terms_version: termsVersion,
    accepted_at: new Date().toISOString(),
  };
  try {
    await AsyncStorage.setItem(POLICY_ACK_KEY, JSON.stringify(payload));
  } catch {
    // ignore
  }
  return payload;
}

export async function clearMobileConsentRecords() {
  inMemoryConsentStore = emptyMobileConsentStore();
  try {
    await AsyncStorage.multiRemove([AI_ACK_KEY, POLICY_ACK_KEY]);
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
      'Operational technical defaults configurable via environment variables. Formal legal / DPO review required prior to public deployment.',
  },
  ai_disclosure: {
    ai_disclosure_version: AI_DISCLOSURE_VERSION,
    provider_name: 'Groq Cloud Inference API',
    provider_domain: 'api.groq.com',
    title: 'External AI Processing Disclosure (Groq)',
    summary:
      'Chat prompts, itinerary edit instructions, and relevant trip planning context are sent to an external AI provider (Groq) to generate responses.',
    what_is_sent: [
      'Your prompt, recent conversation turn context, and travel parameters (cities, dates, budgets, preferences).',
      'Automated pre-transmission masking redacts detected emails, phone numbers, Aadhaar-like 12-digit numbers, PAN numbers, card numbers, OTPs, and API keys before sending to Groq while keeping your chat readable on-device.',
    ],
    user_guidance: [
      'Do not enter Aadhaar/passport numbers, bank/card details, or sensitive medical/personal identifiers into AI chat.',
      'AI responses are planning guidance only and do not verify official shrine quotas.',
    ],
    acknowledgment_label:
      'I understand my AI prompts are processed via external provider Groq (with automated PII masking) and I will avoid sharing sensitive IDs or payment details.',
  },
  simulation_notice:
    'Yatra AI is a pilgrimage planning and simulated booking prototype. Generated passes, booking IDs, and PDFs are NOT official SMVDSB/IRCTC/helicopter bookings and are NOT valid for counter entry or travel.',
  privacy_sections: [
    {
      id: 'data_collected',
      heading: '1. Information Collected & Processed',
      bullets: [
        'Account & OTP Authentication: Email address and hashed session/OTP verification tokens.',
        'Trip & Pilgrim Inputs: Origins, destinations, dates, budgets, saved itineraries, chat messages, and pilgrim names/ages entered in simulated booking forms.',
        'Device Storage: Session tokens stored in Expo SecureStore (or memory-only if unavailable); preferences stored locally.',
      ],
    },
    {
      id: 'purpose',
      heading: '2. How Your Data Is Used',
      bullets: [
        'Passwordless OTP sign-in and account-isolated sync of saved trips, conversations, and simulated bookings.',
        'Itinerary generation, collaborative trip edits, and simulated booking previews.',
      ],
    },
    {
      id: 'third_parties',
      heading: '3. Third-Party Processors',
      bullets: [
        'Groq Cloud (External AI): Receives prompts and trip planning text after automated masking of emails, phones, Aadhaar/PAN IDs, cards, and tokens.',
        'Transactional Email (Brevo, when configured): Sends 6-digit login verification codes.',
        'Backend Database (MongoDB Atlas / local SQLite): Stores persistent user data and shared itineraries.',
      ],
    },
    {
      id: 'minors',
      heading: '4. Under-18 Eligibility & Family Pilgrims',
      bullets: [
        'Independent Yatra AI accounts are restricted to users aged 18+ because no verifiable parental/guardian consent workflow exists.',
        'An adult organizer (18+) may include minor family pilgrims (under 18) inside a simulated group booking with adult supervision confirmation.',
      ],
    },
    {
      id: 'rights_deletion',
      heading: '5. Account Deletion & User Controls',
      bullets: [
        'Guest Mode works without creating an account.',
        'Signed-in users can permanently delete their account and personal records via Settings -> Delete Account & Data.',
        'Other collaborators keep access to shared itineraries with your personal attribution removed.',
      ],
    },
  ],
  terms_sections: [
    {
      id: 'eligibility',
      heading: '1. Eligibility (18+ Account Rule)',
      text: 'You must be 18 or older and accept this Privacy Policy & Terms to hold an independent Yatra AI account.',
    },
    {
      id: 'non_official',
      heading: '2. Non-Official Simulation Prototype',
      text: 'Yatra AI is not affiliated with Shri Mata Vaishno Devi Shrine Board or IRCTC. Simulated passes are not valid for entry.',
    },
  ],
};


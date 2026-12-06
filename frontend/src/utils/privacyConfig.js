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

export function getLocalAiDisclosureAck() {
  try {
    const raw = localStorage.getItem(AI_CONSENT_STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function hasAcceptedCurrentAiDisclosure(expectedScopeKey = null) {
  const ack = getLocalAiDisclosureAck();
  if (!ack || ack.accepted !== true || ack.version !== AI_DISCLOSURE_VERSION) {
    return false;
  }
  if (expectedScopeKey && ack.scope_key && ack.scope_key !== expectedScopeKey) {
    return false;
  }
  if (expectedScopeKey && !ack.scope_key) {
    return false;
  }
  return true;
}

export function getLocalAiConsentToken(expectedScopeKey = null) {
  const ack = getLocalAiDisclosureAck();
  if (!ack || ack.accepted !== true || ack.version !== AI_DISCLOSURE_VERSION) {
    return null;
  }
  if (expectedScopeKey && ack.scope_key !== expectedScopeKey) {
    return null;
  }
  return ack.ai_consent_token || null;
}

export function setLocalAiDisclosureAck(version = AI_DISCLOSURE_VERSION, consentToken = null, { scopeKey = null } = {}) {
  try {
    const existing = getLocalAiDisclosureAck();
    const resolvedTok =
      consentToken ||
      (existing && existing.version === version && (!scopeKey || existing.scope_key === scopeKey)
        ? existing.ai_consent_token
        : null) ||
      null;
    const resolvedScope =
      scopeKey ||
      (existing && existing.version === version ? existing.scope_key || null : null);
    localStorage.setItem(
      AI_CONSENT_STORAGE_KEY,
      JSON.stringify({
        accepted: true,
        version,
        ai_consent_token: resolvedTok,
        scope_key: resolvedScope,
        accepted_at: new Date().toISOString(),
      })
    );
  } catch {
    // ignore storage errors
  }
}

export function clearGuestAiConsentRecord() {
  try {
    const ack = getLocalAiDisclosureAck();
    if (!ack || !ack.scope_key || String(ack.scope_key).startsWith('guest')) {
      localStorage.removeItem(AI_CONSENT_STORAGE_KEY);
    }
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


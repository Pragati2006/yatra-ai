/**
 * android/src/utils/privacyConfig.js
 * Shared Privacy Policy, Terms of Service, Retention Summary, and External AI Disclosure
 * constants and persistent acknowledgment helpers for Yatra AI Android.
 *
 * Notice: Draft transparency configuration requiring formal legal review prior to public release.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';

export const PRIVACY_POLICY_VERSION = '2026-12-05-v1';
export const TERMS_VERSION = '2026-12-05-v1';
export const AI_DISCLOSURE_VERSION = '2026-12-05-v1';
export const ACCOUNT_DELETION_PHRASE = 'DELETE MY ACCOUNT';

const AI_ACK_KEY = '@yatra_ai_external_disclosure_ack_v1';
const POLICY_ACK_KEY = '@yatra_privacy_policy_ack_v1';

let inMemoryAiAck = null;

export async function hasAcceptedCurrentAiDisclosure(expectedScopeKey = null) {
  const matchesScope = (ack) => {
    if (!ack || ack.accepted !== true || ack.version !== AI_DISCLOSURE_VERSION) return false;
    if (expectedScopeKey && ack.scope_key !== expectedScopeKey) return false;
    return true;
  };
  if (matchesScope(inMemoryAiAck)) {
    return true;
  }
  try {
    const raw = await AsyncStorage.getItem(AI_ACK_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    if (matchesScope(parsed)) {
      inMemoryAiAck = parsed;
      return true;
    }
  } catch {
    // ignore storage read error
  }
  return false;
}

export async function getMobileAiConsentToken(expectedScopeKey = null) {
  const matchesToken = (ack) => {
    if (!ack || ack.accepted !== true || ack.version !== AI_DISCLOSURE_VERSION || !ack.ai_consent_token) {
      return false;
    }
    if (expectedScopeKey && ack.scope_key !== expectedScopeKey) return false;
    return true;
  };
  if (matchesToken(inMemoryAiAck)) {
    return inMemoryAiAck.ai_consent_token;
  }
  try {
    const raw = await AsyncStorage.getItem(AI_ACK_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (matchesToken(parsed)) {
      inMemoryAiAck = parsed;
      return parsed.ai_consent_token;
    }
  } catch {
    // ignore storage read error
  }
  return null;
}

export async function setMobileAiDisclosureAck(
  version = AI_DISCLOSURE_VERSION,
  consentToken = null,
  { scopeKey = null } = {}
) {
  const sameScope = !scopeKey || inMemoryAiAck?.scope_key === scopeKey;
  const existingToken =
    inMemoryAiAck?.version === version && sameScope ? inMemoryAiAck?.ai_consent_token || null : null;
  const resolvedScope =
    scopeKey ||
    (inMemoryAiAck?.version === version ? inMemoryAiAck?.scope_key || null : null);
  const payload = {
    accepted: true,
    version,
    ai_consent_token: consentToken || existingToken || null,
    scope_key: resolvedScope,
    accepted_at: new Date().toISOString(),
  };
  inMemoryAiAck = payload;
  try {
    await AsyncStorage.setItem(AI_ACK_KEY, JSON.stringify(payload));
  } catch {
    // ignore storage write error
  }
  return payload;
}

export async function clearGuestMobileAiConsentRecord() {
  if (!inMemoryAiAck || !inMemoryAiAck.scope_key || String(inMemoryAiAck.scope_key).startsWith('guest')) {
    inMemoryAiAck = null;
  }
  try {
    const raw = await AsyncStorage.getItem(AI_ACK_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (!parsed?.scope_key || String(parsed.scope_key).startsWith('guest')) {
        await AsyncStorage.removeItem(AI_ACK_KEY);
      }
    }
  } catch {
    // ignore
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
  inMemoryAiAck = null;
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


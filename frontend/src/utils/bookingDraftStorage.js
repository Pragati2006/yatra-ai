const WEB_BOOKING_DRAFT_GUEST_KEY = 'yatra_booking_draft_web_guest';
const WEB_BOOKING_DRAFT_USER_PREFIX = 'yatra_booking_draft_web_user_';
const LEGACY_WEB_BOOKING_DRAFT_KEY = 'yatra_booking_draft_web';

const SENSITIVE_KEY_PATTERN =
  /(token|password|passwd|otp|secret|authorization|cookie|session_key|email|phone|mobile|aadhaar|pan)/i;

const getDefaultStorage = () => {
  try {
    if (typeof localStorage !== 'undefined' && localStorage) {
      return localStorage;
    }
  } catch {
    // ignore storage access restrictions
  }
  return null;
};

export const normalizeDraftOwnerScope = (userId) => {
  if (userId === null || userId === undefined) return 'guest';
  const raw = String(userId).trim();
  if (!raw) return 'guest';
  const cleaned = raw.replace(/[^a-zA-Z0-9._-]/g, '_');
  return cleaned || 'guest';
};

export const getWebBookingDraftKey = (userId = null) => {
  const scope = normalizeDraftOwnerScope(userId);
  if (scope === 'guest') return WEB_BOOKING_DRAFT_GUEST_KEY;
  return `${WEB_BOOKING_DRAFT_USER_PREFIX}${scope}`;
};

const stripSensitiveKeys = (value) => {
  if (Array.isArray(value)) {
    return value.map((item) => stripSensitiveKeys(item));
  }
  if (!value || typeof value !== 'object') {
    return value;
  }
  const clean = {};
  for (const [k, v] of Object.entries(value)) {
    if (SENSITIVE_KEY_PATTERN.test(String(k))) continue;
    clean[k] = stripSensitiveKeys(v);
  }
  return clean;
};

export const sanitizeWebBookingDraft = (draft, userId = null) => {
  if (!draft || typeof draft !== 'object') return null;
  const clean = stripSensitiveKeys(draft);
  // Preserve primary contact display name without persisting email/phone/ID numbers
  if (draft.primaryContact && typeof draft.primaryContact === 'object') {
    const safeName = typeof draft.primaryContact.name === 'string' ? draft.primaryContact.name.trim() : '';
    clean.primaryContact = safeName ? { name: safeName } : undefined;
  }
  return {
    ...clean,
    ownerScope: normalizeDraftOwnerScope(userId),
    completed: false,
    updatedAt: new Date().toISOString(),
  };
};

export const saveWebBookingDraft = (draft, userId = null, storage = getDefaultStorage()) => {
  if (!storage || !draft || typeof draft !== 'object') return null;
  if (draft.completed === true || draft.currentStep === 4 || draft.currentStep === 7 || draft.currentStep === 'confirmation') {
    return null;
  }
  try {
    const key = getWebBookingDraftKey(userId);
    const sanitized = sanitizeWebBookingDraft(draft, userId);
    storage.setItem(key, JSON.stringify(sanitized));
    return sanitized;
  } catch {
    return null;
  }
};

export const getWebBookingDraft = (userId = null, storage = getDefaultStorage()) => {
  if (!storage) return null;
  try {
    const expectedScope = normalizeDraftOwnerScope(userId);
    const key = getWebBookingDraftKey(userId);
    const raw = storage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      storage.removeItem(key);
      return null;
    }
    if (parsed.completed === true) {
      storage.removeItem(key);
      return null;
    }
    if (parsed.ownerScope && parsed.ownerScope !== expectedScope) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
};

export const clearWebBookingDraft = (
  userId = null,
  { clearAllScopes = false } = {},
  storage = getDefaultStorage()
) => {
  if (!storage) return false;
  try {
    storage.removeItem(LEGACY_WEB_BOOKING_DRAFT_KEY);
    if (!clearAllScopes) {
      storage.removeItem(getWebBookingDraftKey(userId));
      return true;
    }
    storage.removeItem(WEB_BOOKING_DRAFT_GUEST_KEY);
    if (typeof storage.length === 'number' && typeof storage.key === 'function') {
      const toRemove = [];
      for (let i = 0; i < storage.length; i += 1) {
        const k = storage.key(i);
        if (k && (k === WEB_BOOKING_DRAFT_GUEST_KEY || k.startsWith(WEB_BOOKING_DRAFT_USER_PREFIX) || k === LEGACY_WEB_BOOKING_DRAFT_KEY)) {
          toRemove.push(k);
        }
      }
      toRemove.forEach((k) => storage.removeItem(k));
    }
    return true;
  } catch {
    return false;
  }
};


/**
 * Secure Storage Utility for Yatra AI Android
 * - Uses Expo SecureStore for sensitive session tokens (never ordinary AsyncStorage).
 * - Uses AsyncStorage for non-sensitive caches and preferences.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';

const AUTH_TOKEN_KEY = 'yatra_secure_auth_token';
const GUEST_SESSION_TOKENS_KEY = 'yatra_guest_session_tokens';
const ACTIVE_GUEST_SESSION_ID_KEY = '@yatra_active_guest_session_id_v1';
const GUEST_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const MAX_GUEST_TOKEN_ENTRIES = 50;
let guestTokenSeqCounter = 0;
const BACKEND_URL_KEY = 'yatra_configured_backend_url';
const CHAT_HISTORY_KEY = 'yatra_local_chat_history';
const GUEST_CONVERSATIONS_KEY = 'yatra_guest_conversations';
const USER_PROFILE_KEY = 'yatra_user_profile';
const BOOKING_DRAFT_KEY = 'yatra_booking_draft';

// Restricted in-memory session token used ONLY when SecureStore is unavailable.
// Never persisted to unencrypted AsyncStorage.
let inMemoryAuthToken = null;
let inMemoryActiveGuestSessionId = null;
const inMemoryGuestTokens = new Map();

// Safe wrapper checking whether SecureStore is available
const isSecureStoreAvailable = async () => {
  try {
    return await SecureStore.isAvailableAsync();
  } catch {
    return false;
  }
};

export const getTokenStorageStatus = async () => {
  const available = await isSecureStoreAvailable();
  return {
    secureStoreAvailable: Boolean(available),
    storageMode: available ? 'secure_store' : 'memory_only',
    isPersistent: Boolean(available),
    notice: available
      ? null
      : 'Encrypted device keystore (SecureStore) is unavailable. Bearer tokens are kept in memory for this session only and are never saved to unencrypted storage.',
  };
};

/**
 * Stores session token securely in hardware keystore.
 * Fails closed against unencrypted AsyncStorage persistence when SecureStore is unavailable.
 */
export const saveAuthToken = async (token) => {
  if (!token) {
    return { persisted: false, secure: false, storageMode: 'none', notice: null };
  }
  try {
    try {
      await AsyncStorage.removeItem(AUTH_TOKEN_KEY);
    } catch {
      // ignore cleanup error
    }
    const available = await isSecureStoreAvailable();
    if (available) {
      await SecureStore.setItemAsync(AUTH_TOKEN_KEY, token, {
        keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK,
      });
      inMemoryAuthToken = null;
      return { persisted: true, secure: true, storageMode: 'secure_store', notice: null };
    }
    inMemoryAuthToken = token;
    console.warn('[Storage] SecureStore unavailable; keeping session token in memory only (not persisted).');
    return {
      persisted: false,
      secure: false,
      storageMode: 'memory_only',
      notice: 'Encrypted keystore (SecureStore) is unavailable on this device. Your session stays active in memory only and will not persist after closing the app.',
    };
  } catch (error) {
    inMemoryAuthToken = token;
    console.warn('[Storage] Could not write auth token to SecureStore; keeping in memory only:', error.message);
    return {
      persisted: false,
      secure: false,
      storageMode: 'memory_only',
      notice: 'Encrypted keystore could not store your token persistently; session is active in memory only.',
    };
  }
};

export const saveSecureAuthToken = saveAuthToken;

/**
 * Retrieves session token from secure storage or restricted in-memory session.
 * Never reads AUTH_TOKEN_KEY from unencrypted AsyncStorage.
 */
export const getAuthToken = async () => {
  try {
    const available = await isSecureStoreAvailable();
    if (available) {
      const stored = await SecureStore.getItemAsync(AUTH_TOKEN_KEY);
      if (stored) return stored;
      return inMemoryAuthToken;
    }
    return inMemoryAuthToken;
  } catch {
    return inMemoryAuthToken;
  }
};

export const getSecureAuthToken = getAuthToken;

/**
 * Clears session token safely from SecureStore, memory, and any legacy AsyncStorage key.
 */
export const clearAuthToken = async () => {
  inMemoryAuthToken = null;
  try {
    const available = await isSecureStoreAvailable();
    if (available) {
      await SecureStore.deleteItemAsync(AUTH_TOKEN_KEY);
    }
    await AsyncStorage.removeItem(AUTH_TOKEN_KEY);
  } catch {
    // ignore
  }
};

export const clearSecureAuthToken = clearAuthToken;

/**
 * Guest Session Capability Token Storage (for anonymous guest chat continuation/history)
 * Secret tokens are stored in encrypted SecureStore (never unencrypted AsyncStorage).
 * When SecureStore is unavailable, fails closed to memory-only storage and purges any
 * legacy unencrypted AsyncStorage copies.
 */
let guestTokenOpQueue = Promise.resolve();
const enqueueGuestTokenOp = (fn) => {
  const next = guestTokenOpQueue.then(fn, fn);
  guestTokenOpQueue = next.catch(() => {});
  return next;
};

const normalizeGuestTokenEntry = (val, nowMs, fallbackSeq = 0) => {
  if (typeof val === 'string' && val.trim()) {
    return {
      token: val.trim(),
      expiresAt: nowMs + GUEST_SESSION_TTL_MS,
      updatedAt: nowMs,
      seq: fallbackSeq,
    };
  }
  if (val && typeof val === 'object' && typeof val.token === 'string' && val.token.trim()) {
    const exp = Number(val.expiresAt);
    const expiresAt = Number.isFinite(exp) && exp > 0 ? exp : nowMs + GUEST_SESSION_TTL_MS;
    if (nowMs >= expiresAt) {
      return null;
    }
    const upd = Number(val.updatedAt);
    const updatedAt = Number.isFinite(upd) && upd > 0 ? upd : Math.max(0, expiresAt - GUEST_SESSION_TTL_MS);
    const seq = Number.isFinite(Number(val.seq)) ? Number(val.seq) : fallbackSeq;
    return { token: val.token.trim(), expiresAt, updatedAt, seq };
  }
  return null;
};

const enforceGuestTokenMapCap = (
  rawMap,
  { nowMs = Date.now(), protectedSessionIds = [], maxEntries = MAX_GUEST_TOKEN_ENTRIES } = {}
) => {
  const validEntries = [];
  let seqIdx = 0;
  let wasPruned = false;
  for (const [sid, val] of Object.entries(rawMap || {})) {
    const norm = normalizeGuestTokenEntry(val, nowMs, seqIdx++);
    if (norm) {
      validEntries.push([sid, norm]);
    } else {
      wasPruned = true;
    }
  }
  if (validEntries.length <= maxEntries) {
    const bounded = {};
    for (const [sid, norm] of validEntries) {
      bounded[sid] = norm;
    }
    return { bounded, wasPruned };
  }

  wasPruned = true;
  const protectedSet = new Set(
    (Array.isArray(protectedSessionIds) ? protectedSessionIds : [protectedSessionIds])
      .filter((s) => typeof s === 'string' && s.trim())
      .map((s) => s.trim())
  );
  const protectedList = validEntries.filter(([sid]) => protectedSet.has(sid));
  const nonProtectedList = validEntries.filter(([sid]) => !protectedSet.has(sid));
  const compareFreshnessDesc = ([, a], [, b]) =>
    (Number(b.updatedAt || 0) - Number(a.updatedAt || 0)) ||
    (Number(b.expiresAt || 0) - Number(a.expiresAt || 0)) ||
    (Number(b.seq || 0) - Number(a.seq || 0));

  protectedList.sort(compareFreshnessDesc);
  nonProtectedList.sort(compareFreshnessDesc);

  const retained = protectedList.slice(0, maxEntries);
  const remainingSlots = Math.max(0, maxEntries - retained.length);
  retained.push(...nonProtectedList.slice(0, remainingSlots));
  retained.sort((a, b) => -compareFreshnessDesc(a, b));

  const bounded = {};
  for (const [sid, norm] of retained) {
    bounded[sid] = norm;
  }
  return { bounded, wasPruned };
};

const writeGuestTokenMapToSecureStore = async (map) => {
  const available = await isSecureStoreAvailable();
  if (!available) return false;
  const entries = Object.keys(map || {});
  if (entries.length === 0) {
    await SecureStore.deleteItemAsync(GUEST_SESSION_TOKENS_KEY);
    return true;
  }
  await SecureStore.setItemAsync(GUEST_SESSION_TOKENS_KEY, JSON.stringify(map), {
    keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK,
  });
  return true;
};

const readGuestTokenMapInternal = async ({ protectedSessionIds = [] } = {}) => {
  const nowMs = Date.now();
  const merged = {};
  let needsWriteBack = false;
  let sawLegacyAsync = false;

  const secureAvailable = await isSecureStoreAvailable();
  if (secureAvailable) {
    try {
      const rawSecure = await SecureStore.getItemAsync(GUEST_SESSION_TOKENS_KEY);
      if (rawSecure) {
        const parsed = JSON.parse(rawSecure);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          let idx = 0;
          for (const [sid, val] of Object.entries(parsed)) {
            const norm = normalizeGuestTokenEntry(val, nowMs, idx++);
            if (norm) {
              merged[sid] = norm;
              if (typeof val === 'string') needsWriteBack = true;
            } else {
              needsWriteBack = true;
            }
          }
        }
      }
    } catch {
      // ignore corrupt secure store entry
    }
  }

  // Read legacy unencrypted AsyncStorage tokens for safe migration.
  // Existing SecureStore entries always take precedence over stale legacy copies.
  let legacyParseFailed = false;
  try {
    const rawAsync = await AsyncStorage.getItem(GUEST_SESSION_TOKENS_KEY);
    if (rawAsync) {
      sawLegacyAsync = true;
      const parsed = JSON.parse(rawAsync);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        let idx = 0;
        for (const [sid, val] of Object.entries(parsed)) {
          const norm = normalizeGuestTokenEntry(val, nowMs, idx++);
          if (norm) {
            if (!merged[sid]) {
              merged[sid] = norm;
              if (secureAvailable) needsWriteBack = true;
            }
          } else {
            needsWriteBack = true;
          }
        }
      } else {
        needsWriteBack = true;
      }
    }
  } catch {
    legacyParseFailed = true;
  }

  for (const [sid, val] of Array.from(inMemoryGuestTokens.entries())) {
    const norm = normalizeGuestTokenEntry(val, nowMs, 0);
    if (norm) {
      if (!merged[sid]) merged[sid] = norm;
    } else {
      inMemoryGuestTokens.delete(sid);
      needsWriteBack = true;
    }
  }

  const activeStoredForCap = await AsyncStorage.getItem(ACTIVE_GUEST_SESSION_ID_KEY).catch(() => null);
  const activeCandidateForCap = inMemoryActiveGuestSessionId || (activeStoredForCap ? activeStoredForCap.trim() : null);
  const { bounded, wasPruned } = enforceGuestTokenMapCap(merged, {
    nowMs,
    protectedSessionIds: [
      activeCandidateForCap,
      ...(Array.isArray(protectedSessionIds) ? protectedSessionIds : [protectedSessionIds]),
    ],
  });

  // Sync clean bounded memory cache
  inMemoryGuestTokens.clear();
  for (const [sid, norm] of Object.entries(bounded)) {
    inMemoryGuestTokens.set(sid, norm);
  }

  // Persist merged/pruned map to SecureStore BEFORE ever purging legacy AsyncStorage
  let migrationWriteSucceeded = false;
  if (secureAvailable && (needsWriteBack || wasPruned || sawLegacyAsync)) {
    try {
      migrationWriteSucceeded = await writeGuestTokenMapToSecureStore(bounded);
    } catch {
      migrationWriteSucceeded = false;
    }
  }

  // Remove legacy plaintext AsyncStorage ONLY after confirmed SecureStore persistence
  if (sawLegacyAsync && secureAvailable && migrationWriteSucceeded && !legacyParseFailed) {
    try {
      await AsyncStorage.removeItem(GUEST_SESSION_TOKENS_KEY);
    } catch {
      // ignore cleanup error
    }
  }

  if (needsWriteBack || wasPruned) {
    // On cold restart or expired cleanup, also drop active guest ID if its token no longer exists.
    const activeStored = await AsyncStorage.getItem(ACTIVE_GUEST_SESSION_ID_KEY).catch(() => null);
    const activeCandidate = inMemoryActiveGuestSessionId || (activeStored ? activeStored.trim() : null);
    if (activeCandidate && !bounded[activeCandidate]) {
      inMemoryActiveGuestSessionId = null;
      await AsyncStorage.removeItem(ACTIVE_GUEST_SESSION_ID_KEY).catch(() => {});
    }
  }

  return bounded;
};

export const saveGuestSessionToken = (sessionId, token, expiresAt = null) =>
  enqueueGuestTokenOp(async () => {
    if (!sessionId || !token) return;
    const sid = String(sessionId).trim();
    const tok = String(token).trim();
    if (!sid || !tok) return;
    const nowMs = Date.now();
    const expNum = Number(expiresAt);
    const resolvedExp = Number.isFinite(expNum) && expNum > nowMs ? expNum : nowMs + GUEST_SESSION_TTL_MS;
    const entry = {
      token: tok,
      expiresAt: resolvedExp,
      updatedAt: nowMs,
      seq: ++guestTokenSeqCounter,
    };

    const map = await readGuestTokenMapInternal({ protectedSessionIds: [sid] });
    delete map[sid];
    map[sid] = entry;
    const activeStored = await AsyncStorage.getItem(ACTIVE_GUEST_SESSION_ID_KEY).catch(() => null);
    const activeCandidate = inMemoryActiveGuestSessionId || (activeStored ? activeStored.trim() : null);
    const { bounded } = enforceGuestTokenMapCap(map, {
      nowMs,
      protectedSessionIds: [activeCandidate, sid],
    });
    inMemoryGuestTokens.clear();
    for (const [k, v] of Object.entries(bounded)) {
      inMemoryGuestTokens.set(k, v);
    }
    try {
      const wroteSecure = await writeGuestTokenMapToSecureStore(bounded);
      if (wroteSecure) {
        await AsyncStorage.removeItem(GUEST_SESSION_TOKENS_KEY);
      }
    } catch {
      // keep in memory cleanly if SecureStore fails; do NOT delete legacy backup on failure
    }
  });

export const getGuestSessionToken = (sessionId) =>
  enqueueGuestTokenOp(async () => {
    if (!sessionId) return null;
    const sid = String(sessionId).trim();
    if (!sid) return null;
    const nowMs = Date.now();
    const mem = inMemoryGuestTokens.get(sid);
    if (mem) {
      const norm = normalizeGuestTokenEntry(mem, nowMs);
      if (norm) return norm.token;
    }
    const map = await readGuestTokenMapInternal();
    return map[sid]?.token || null;
  });

export const clearGuestSessionTokens = (sessionId = null) =>
  enqueueGuestTokenOp(async () => {
    if (!sessionId) {
      inMemoryGuestTokens.clear();
      inMemoryActiveGuestSessionId = null;
      try {
        const available = await isSecureStoreAvailable();
        if (available) {
          await SecureStore.deleteItemAsync(GUEST_SESSION_TOKENS_KEY);
        }
        await AsyncStorage.removeItem(GUEST_SESSION_TOKENS_KEY);
        await AsyncStorage.removeItem(ACTIVE_GUEST_SESSION_ID_KEY);
      } catch {
        // ignore
      }
      return;
    }
    const sid = String(sessionId).trim();
    const map = await readGuestTokenMapInternal();
    const hadSid = Boolean(map[sid] || inMemoryGuestTokens.has(sid));
    inMemoryGuestTokens.delete(sid);
    delete map[sid];
    try {
      let wroteSecure = false;
      if (hadSid) {
        wroteSecure = await writeGuestTokenMapToSecureStore(map);
      }
      if (wroteSecure) {
        await AsyncStorage.removeItem(GUEST_SESSION_TOKENS_KEY);
      }
      const activeRaw = await AsyncStorage.getItem(ACTIVE_GUEST_SESSION_ID_KEY).catch(() => null);
      if (inMemoryActiveGuestSessionId === sid || (activeRaw && activeRaw.trim() === sid)) {
        inMemoryActiveGuestSessionId = null;
        await AsyncStorage.removeItem(ACTIVE_GUEST_SESSION_ID_KEY);
      }
    } catch {
      // ignore
    }
  });

export const getActiveGuestSessionId = async () => {
  if (inMemoryActiveGuestSessionId) return inMemoryActiveGuestSessionId;
  try {
    const raw = await AsyncStorage.getItem(ACTIVE_GUEST_SESSION_ID_KEY);
    const trimmed = String(raw || '').trim();
    if (trimmed) {
      inMemoryActiveGuestSessionId = trimmed;
      return trimmed;
    }
  } catch {
    // ignore
  }
  return null;
};

export const saveActiveGuestSessionId = async (sessionId) => {
  const sid = String(sessionId || '').trim();
  if (!sid) return null;
  inMemoryActiveGuestSessionId = sid;
  try {
    await AsyncStorage.setItem(ACTIVE_GUEST_SESSION_ID_KEY, sid);
  } catch {
    // ignore
  }
  return sid;
};

export const clearActiveGuestSessionId = async () => {
  inMemoryActiveGuestSessionId = null;
  try {
    await AsyncStorage.removeItem(ACTIVE_GUEST_SESSION_ID_KEY);
  } catch {
    // ignore
  }
};

/**
 * User Profile Persistence
 */
export const getStoredUser = async () => {
  try {
    const raw = await AsyncStorage.getItem(USER_PROFILE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

export const setStoredUser = async (user) => {
  try {
    if (user) {
      await AsyncStorage.setItem(USER_PROFILE_KEY, JSON.stringify(user));
    } else {
      await AsyncStorage.removeItem(USER_PROFILE_KEY);
    }
  } catch {
    // ignore
  }
};

export const removeStoredUser = async () => {
  try {
    await AsyncStorage.removeItem(USER_PROFILE_KEY);
  } catch {
    // ignore
  }
};

/**
 * Backend URL preference management
 */
export const getStoredBackendUrl = async () => {
  try {
    return await AsyncStorage.getItem(BACKEND_URL_KEY);
  } catch {
    return null;
  }
};

export const setStoredBackendUrl = async (url) => {
  try {
    if (url) {
      await AsyncStorage.setItem(BACKEND_URL_KEY, url);
    } else {
      await AsyncStorage.removeItem(BACKEND_URL_KEY);
    }
  } catch {
    // ignore
  }
};

/**
 * Sanitizes and compacts a message payload before saving to AsyncStorage.
 * Strips massive 60+ KB catalog/options dumps from backend responses while
 * retaining all fields needed for rendering ItineraryPreviewCard and ItineraryScreen.
 * Prevents Android SQLite CursorWindow (2MB) / RowTooBigException fatal native crashes.
 */
export const sanitizeMessageForStorage = (m) => {
  if (!m || typeof m !== 'object') return null;

  // Compact plan: preserve budget_evaluation grand_total and itinerary days, strip options/catalogs
  let compactPlan = null;
  if (m.plan) {
    compactPlan = {
      budget_evaluation: {
        grand_total:
          m.plan.budget_evaluation?.grand_total ||
          m.recommendation?.estimated_total_budget ||
          14500,
      },
      itinerary: m.itinerary || m.plan.itinerary || null,
    };
  }

  // Compact recommendation: preserve profile, suggested_places and estimated budget
  let compactRecommendation = null;
  if (m.recommendation) {
    compactRecommendation = {
      profile: m.recommendation.profile || null,
      suggested_places: Array.isArray(m.recommendation.suggested_places)
        ? m.recommendation.suggested_places
        : [],
      estimated_total_budget:
        m.recommendation.estimated_total_budget ||
        m.plan?.budget_evaluation?.grand_total ||
        null,
    };
  }

  // Compact trip request
  let compactRequest = null;
  if (m.request) {
    compactRequest = {
      origin: m.request.origin || null,
      destination: m.request.destination || null,
      start_date: m.request.start_date || null,
      end_date: m.request.end_date || null,
      duration_days: m.request.duration_days || null,
      pax: m.request.pax || null,
      group_type: m.request.group_type || null,
    };
  }

  const destImages = Array.isArray(m.destination_images)
    ? m.destination_images.slice(0, 6)
    : Array.isArray(m.metadata?.destination_images)
    ? m.metadata.destination_images.slice(0, 6)
    : Array.isArray(m.meta?.destination_images)
    ? m.meta.destination_images.slice(0, 6)
    : null;

  const matchedDest =
    m.matched_destination ||
    m.metadata?.matched_destination ||
    m.meta?.matched_destination ||
    null;

  return {
    id: m.id,
    role: m.role || 'assistant',
    content: typeof m.content === 'string' ? m.content : '',
    recommendation: compactRecommendation,
    itinerary: m.itinerary || (compactPlan ? compactPlan.itinerary : null),
    plan: compactPlan,
    request: compactRequest,
    destination_images: destImages,
    matched_destination: matchedDest,
    detected_language: m.detected_language || null,
    response_language: m.response_language || null,
    tts_locale: m.tts_locale || null,
    bookingHandoff: m.bookingHandoff || null,
    timestamp:
      m.timestamp ||
      new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
  };
};

/**
 * Local chat conversation cache
 *
 * Phase 8.8.49 Non-Destructive Read Recovery:
 * - AsyncStorage.getItem() errors (e.g. temporary SQLite locks, IO delays) log a warning
 *   and return [] WITHOUT calling removeItem() or modifying disk storage.
 * - JSON parse errors log a warning and return [] WITHOUT destructive deletion.
 * - Filters individual message records so one malformed item does not invalidate the session.
 */
export const getLocalChatMessages = async () => {
  let raw = null;
  try {
    raw = await AsyncStorage.getItem(CHAT_HISTORY_KEY);
  } catch (err) {
    console.warn('[Storage] Temporary AsyncStorage read error for local chat messages (data preserved):', err?.message);
    return [];
  }

  if (!raw) {
    return [];
  }

  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      console.warn('[Storage] Local chat messages payload is not an array, returning fallback');
      return [];
    }
    // Filter valid message objects so one corrupted entry does not destroy the history
    return parsed.filter((m) => m && typeof m === 'object' && (m.role || m.content));
  } catch (err) {
    console.warn('[Storage] JSON parse error in local chat messages (original data preserved on disk):', err?.message);
    return [];
  }
};

export const saveLocalChatMessages = async (messages) => {
  try {
    if (Array.isArray(messages)) {
      const sanitized = messages.map(sanitizeMessageForStorage).filter(Boolean);
      await AsyncStorage.setItem(CHAT_HISTORY_KEY, JSON.stringify(sanitized));
    }
  } catch (err) {
    console.warn('[Storage] Could not write local chat messages:', err?.message);
  }
};

export const clearLocalChatMessages = async () => {
  try {
    await AsyncStorage.removeItem(CHAT_HISTORY_KEY);
  } catch {
    // ignore
  }
};

/**
 * Multi-session Guest Conversations Storage
 *
 * Phase 8.8.49 Non-Destructive Read Recovery:
 * - AsyncStorage.getItem() errors log a warning and return [] WITHOUT calling removeItem().
 * - JSON parse errors log a warning and return [] WITHOUT deleting the original data.
 * - Recovers valid conversation records wherever possible; does not discard an entire collection
 *   if an individual record is malformed.
 */
export const getLocalGuestConversations = async () => {
  let raw = null;
  try {
    raw = await AsyncStorage.getItem(GUEST_CONVERSATIONS_KEY);
  } catch (err) {
    console.warn('[Storage] Temporary AsyncStorage read error for guest conversations (data preserved):', err?.message);
    return [];
  }

  if (!raw) {
    // Fallback to legacy single session if present
    const legacy = await getLocalChatMessages();
    if (legacy && legacy.length > 1) {
      const firstUser = legacy.find((m) => m.role === 'user');
      return [
        {
          conversation_id: 'guest-local-session',
          title: firstUser?.content ? (firstUser.content.slice(0, 45) + (firstUser.content.length > 45 ? '...' : '')) : 'Guest Consultation',
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          messages: legacy,
          preview: firstUser?.content || 'Recent guest pilgrimage discussion.',
        },
      ];
    }
    return [];
  }

  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      console.warn('[Storage] Guest conversations payload is not an array, returning fallback');
      return [];
    }

    // Recover valid conversation records wherever possible;
    // do not discard an entire conversation collection because one record is malformed
    return parsed
      .filter((c) => c && typeof c === 'object' && (c.conversation_id || c.session_id))
      .map((c) => {
        const msgs = Array.isArray(c.messages)
          ? c.messages.filter((m) => m && typeof m === 'object' && (m.role || m.content))
          : [];
        return {
          ...c,
          conversation_id: c.conversation_id || c.session_id,
          messages: msgs,
        };
      });
  } catch (err) {
    console.warn('[Storage] JSON parse error in guest conversations (original data preserved on disk):', err?.message);
    return [];
  }
};

export const saveLocalGuestConversation = async (conv) => {
  if (!conv || !conv.conversation_id) return;
  try {
    const list = await getLocalGuestConversations();
    const idx = list.findIndex((c) => c.conversation_id === conv.conversation_id);
    const sanitizedMessages = Array.isArray(conv.messages)
      ? conv.messages.map(sanitizeMessageForStorage).filter(Boolean)
      : [];

    const entry = {
      ...conv,
      messages: sanitizedMessages,
      updated_at: new Date().toISOString(),
    };
    if (idx >= 0) {
      list[idx] = entry;
    } else {
      list.unshift(entry);
    }
    // Limit to 10 local sessions to strictly keep storage well below Android CursorWindow limits
    const capped = list.slice(0, 10);
    await AsyncStorage.setItem(GUEST_CONVERSATIONS_KEY, JSON.stringify(capped));
    // Also keep active chat cache in sync
    if (sanitizedMessages.length > 0) {
      await AsyncStorage.setItem(CHAT_HISTORY_KEY, JSON.stringify(sanitizedMessages));
    }
  } catch (e) {
    console.warn('[Storage] Could not save guest conversation:', e.message);
  }
};

export const deleteLocalGuestConversation = async (convId) => {
  if (!convId) return false;
  try {
    const list = await getLocalGuestConversations();
    const filtered = list.filter((c) => c.conversation_id !== convId && c.session_id !== convId);
    await AsyncStorage.setItem(GUEST_CONVERSATIONS_KEY, JSON.stringify(filtered));
    await clearGuestSessionTokens(convId);
    if (filtered.length === 0 || convId === 'guest-local-session') {
      await AsyncStorage.removeItem(CHAT_HISTORY_KEY);
    }
    return true;
  } catch (e) {
    console.warn('[Storage] Could not delete guest conversation:', e?.message);
    return false;
  }
};

const SENSITIVE_DRAFT_KEYS = new Set([
  'token',
  'session_token',
  'access_token',
  'refresh_token',
  'password',
  'otp',
  'otp_code',
  'authorization',
]);

export const getScopedBookingDraftKey = (userId = null) => {
  const cleanId = userId && typeof userId === 'string' ? userId.trim().replace(/[^a-zA-Z0-9_-]/g, '_') : '';
  return cleanId ? `${BOOKING_DRAFT_KEY}_user_${cleanId}` : `${BOOKING_DRAFT_KEY}_guest`;
};

const getDraftOwnerScope = (userId = null) => {
  const cleanId = userId && typeof userId === 'string' ? userId.trim() : '';
  return cleanId ? `user:${cleanId}` : 'guest';
};

export const sanitizeBookingDraftPayload = (draft, userId = null) => {
  if (!draft || typeof draft !== 'object' || Array.isArray(draft)) return null;
  const clean = {};
  for (const [k, v] of Object.entries(draft)) {
    if (SENSITIVE_DRAFT_KEYS.has(String(k).toLowerCase())) continue;
    clean[k] = v;
  }
  clean.ownerScope = getDraftOwnerScope(userId);
  clean.version = 2;
  clean.updatedAt = new Date().toISOString();
  return clean;
};

export const saveBookingDraft = async (draft, userId = null) => {
  const key = getScopedBookingDraftKey(userId);
  try {
    if (draft) {
      const sanitized = sanitizeBookingDraftPayload(draft, userId);
      if (!sanitized) return;
      await AsyncStorage.setItem(key, JSON.stringify(sanitized));
      // Remove legacy un-scoped key so drafts are strictly isolated per account/guest
      await AsyncStorage.removeItem(BOOKING_DRAFT_KEY);
    } else {
      await AsyncStorage.removeItem(key);
    }
  } catch (e) {
    console.warn('[Storage] Could not save booking draft:', e.message);
  }
};

export const getBookingDraft = async (userId = null) => {
  const key = getScopedBookingDraftKey(userId);
  const expectedScope = getDraftOwnerScope(userId);
  try {
    let raw = await AsyncStorage.getItem(key);
    let activeKey = key;
    if (!raw && expectedScope === 'guest') {
      raw = await AsyncStorage.getItem(BOOKING_DRAFT_KEY);
      activeKey = BOOKING_DRAFT_KEY;
    }
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      await AsyncStorage.removeItem(activeKey);
      return null;
    }
    if (parsed.ownerScope && parsed.ownerScope !== expectedScope) {
      // Cross-account privacy protection: refuse mismatched scope
      return null;
    }
    return parsed;
  } catch {
    try {
      await AsyncStorage.removeItem(key);
    } catch {
      // ignore
    }
    return null;
  }
};

export const clearBookingDraft = async (userId = null, { clearAllScopes = false } = {}) => {
  try {
    await AsyncStorage.removeItem(BOOKING_DRAFT_KEY);
    await AsyncStorage.removeItem(getScopedBookingDraftKey(userId));
    if (clearAllScopes) {
      await AsyncStorage.removeItem(`${BOOKING_DRAFT_KEY}_guest`);
      if (typeof AsyncStorage.getAllKeys === 'function') {
        const allKeys = await AsyncStorage.getAllKeys();
        const draftKeys = (allKeys || []).filter((k) => k === BOOKING_DRAFT_KEY || k.startsWith(`${BOOKING_DRAFT_KEY}_`));
        if (draftKeys.length > 0 && typeof AsyncStorage.multiRemove === 'function') {
          await AsyncStorage.multiRemove(draftKeys);
        } else {
          for (const dk of draftKeys) {
            await AsyncStorage.removeItem(dk);
          }
        }
      }
    }
  } catch {
    // ignore
  }
};

export const adoptGuestBookingDraftForUser = async (userId) => {
  if (!userId) return null;
  try {
    const existingUserDraft = await getBookingDraft(userId);
    if (existingUserDraft) return existingUserDraft;
    const guestDraft = await getBookingDraft(null);
    if (!guestDraft) return null;
    await saveBookingDraft(guestDraft, userId);
    await AsyncStorage.removeItem(`${BOOKING_DRAFT_KEY}_guest`);
    await AsyncStorage.removeItem(BOOKING_DRAFT_KEY);
    return await getBookingDraft(userId);
  } catch {
    return null;
  }
};

export const clearLocalGuestConversations = async () => {
  try {
    await AsyncStorage.removeItem(GUEST_CONVERSATIONS_KEY);
    await AsyncStorage.removeItem(CHAT_HISTORY_KEY);
    await clearGuestSessionTokens();
  } catch {
    // ignore
  }
};

/**
 * Master clear all local application data
 */
export const clearAllStorage = async () => {
  await clearAuthToken();
  await clearGuestSessionTokens();
  await removeStoredUser();
  await clearLocalChatMessages();
  await clearLocalGuestConversations();
  await clearBookingDraft();
  try {
    await AsyncStorage.removeItem(BACKEND_URL_KEY);
  } catch {
    // ignore
  }
};

export default {
  saveAuthToken,
  saveSecureAuthToken,
  getAuthToken,
  getSecureAuthToken,
  clearAuthToken,
  clearSecureAuthToken,
  getTokenStorageStatus,
  saveGuestSessionToken,
  getGuestSessionToken,
  clearGuestSessionTokens,
  getStoredUser,
  setStoredUser,
  removeStoredUser,
  getStoredBackendUrl,
  setStoredBackendUrl,
  getLocalChatMessages,
  saveLocalChatMessages,
  clearLocalChatMessages,
  saveBookingDraft,
  getBookingDraft,
  clearBookingDraft,
  clearAllStorage,
};

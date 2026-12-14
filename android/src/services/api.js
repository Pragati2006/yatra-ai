/**
 * Centralized REST API Service for Yatra AI Android
 * Reuses identical contracts and payloads as FastAPI backend.
 * Integrates SecureStore token persistence and strict host policy.
 */

import Constants from 'expo-constants';
import { validateBackendUrl } from '../utils/urlValidator.js';
import {
  getAuthToken,
  saveAuthToken,
  clearAuthToken,
  getGuestSessionToken,
  saveGuestSessionToken,
  clearGuestSessionTokens,
  getStoredBackendUrl,
  setStoredBackendUrl,
} from '../utils/storage';
import * as storage from '../utils/storage';
import { CURATED_FLIGHTS, filterAndSortFlights } from '../utils/flightCatalog.js';
import {
  AI_DISCLOSURE_VERSION,
  getMobileAiConsentToken,
  setMobileAiDisclosureAck,
} from '../utils/privacyConfig.js';
import * as privacyConfig from '../utils/privacyConfig.js';

const getApiIstDateString = (d = new Date()) => {
  const ist = new Date(d.getTime() + 330 * 60 * 1000);
  const y = ist.getUTCFullYear();
  const m = String(ist.getUTCMonth() + 1).padStart(2, '0');
  const day = String(ist.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

const normalizeApiWeatherLocationKey = (loc) => {
  const s = String(loc || '').trim().toLowerCase();
  if (s === 'all') return 'all';
  if (s.includes('bhairon') || s.includes('bhairo')) return 'bhairon';
  if (s.includes('bhawan') || s.includes('sanctum')) return 'bhawan';
  if (s.includes('ardhkuwari') || s.includes('adhkuwari')) return 'ardhkuwari';
  return 'katra';
};

const STATIC_CATALOG_TTL_MS = 10 * 60 * 1000; // 10 minutes
const WEATHER_CACHE_TTL_MS = 20 * 60 * 1000;  // 20 minutes IST-aligned refresh window
const HISTORY_CACHE_TTL_MS = 45 * 1000;       // 45 seconds (user-scoped)

const responseCache = new Map();
const inFlightRequests = new Map();
let activeAuthUserId = null;

export const setMobileAuthUserId = async (userOrId = null) => {
  const nextUid =
    typeof userOrId === 'string'
      ? userOrId.trim() || null
      : String(userOrId?.user_id || '').trim() || null;
  activeAuthUserId = nextUid;
};

export const getMobileAuthUserId = () => activeAuthUserId;

const getCachedEntry = (key, ttlMs) => {
  const entry = responseCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.timestamp > ttlMs) {
    responseCache.delete(key);
    return null;
  }
  return entry.data;
};

const setCachedEntry = (key, data) => {
  responseCache.set(key, { data, timestamp: Date.now() });
  return data;
};

const dedupedFetch = (key, fetcher) => {
  if (inFlightRequests.has(key)) {
    return inFlightRequests.get(key);
  }
  const promise = Promise.resolve()
    .then(fetcher)
    .finally(() => {
      if (inFlightRequests.get(key) === promise) {
        inFlightRequests.delete(key);
      }
    });
  inFlightRequests.set(key, promise);
  return promise;
};

let activeGuestSessionId = null;

export const getCurrentGuestSessionIdSync = () => activeGuestSessionId;

export const getMobileGuestSessionId = async () => {
  if (activeGuestSessionId) return activeGuestSessionId;
  if (typeof storage?.getActiveGuestSessionId === 'function') {
    const stored = await storage.getActiveGuestSessionId().catch(() => null);
    if (stored) {
      activeGuestSessionId = stored;
      return stored;
    }
  }
  return null;
};

export const invalidateGuestSession = async (sessionId = null) => {
  const targetSid = (sessionId || (await getMobileGuestSessionId()) || '').trim();
  if (!targetSid) {
    activeGuestSessionId = null;
    if (typeof storage?.clearActiveGuestSessionId === 'function') {
      await storage.clearActiveGuestSessionId();
    }
    return;
  }
  if (typeof clearGuestSessionTokens === 'function') {
    await clearGuestSessionTokens(targetSid);
  }
  if (typeof privacyConfig?.clearInvalidMobileAiConsentRecord === 'function') {
    await privacyConfig.clearInvalidMobileAiConsentRecord(`guest:${targetSid}`);
  }
  if (activeGuestSessionId === targetSid || (await getMobileGuestSessionId()) === targetSid) {
    activeGuestSessionId = null;
    if (typeof storage?.clearActiveGuestSessionId === 'function') {
      await storage.clearActiveGuestSessionId();
    }
  }
};

export const ensureGuestSession = async (preferredSessionId = null, { forceRefresh = false } = {}) => {
  const storedSid = await getMobileGuestSessionId();
  const candidate = forceRefresh ? '' : (preferredSessionId || storedSid || '').trim();
  if (candidate && typeof getGuestSessionToken === 'function') {
    const existing = await getGuestSessionToken(candidate).catch(() => null);
    if (existing) {
      activeGuestSessionId = candidate;
      if (typeof storage?.saveActiveGuestSessionId === 'function') {
        await storage.saveActiveGuestSessionId(candidate);
      }
      return { session_id: candidate, guest_session_token: existing };
    }
  }
  let res;
  try {
    res = await request('/api/auth/guest-session', {
      method: 'POST',
      timeoutMs: DEFAULT_REQUEST_TIMEOUT_MS,
      body: candidate ? { session_id: candidate } : {},
    });
  } catch (err) {
    const status = err?.status;
    if (candidate && (status === 400 || status === 403 || status === 404)) {
      await invalidateGuestSession(candidate);
      res = await request('/api/auth/guest-session', {
        method: 'POST',
        timeoutMs: DEFAULT_REQUEST_TIMEOUT_MS,
        body: {},
      });
    } else {
      throw err;
    }
  }
  const sid = res?.session_id || candidate || null;
  const tok = res?.guest_session_token || null;
  if (sid && tok && typeof saveGuestSessionToken === 'function') {
    await saveGuestSessionToken(sid, tok);
    activeGuestSessionId = sid;
    if (typeof storage?.saveActiveGuestSessionId === 'function') {
      await storage.saveActiveGuestSessionId(sid);
    }
  }
  return { session_id: sid, guest_session_token: tok };
};

export const ensureActiveGuestIdentity = () => ensureGuestSession();

export const clearUserSessionCaches = () => {
  for (const key of Array.from(responseCache.keys())) {
    if (key.startsWith('history:')) {
      responseCache.delete(key);
    }
  }
  for (const key of Array.from(inFlightRequests.keys())) {
    if (key.startsWith('history:')) {
      inFlightRequests.delete(key);
    }
  }
};

export const clearCatalogCaches = () => {
  responseCache.clear();
  inFlightRequests.clear();
};

// Production Render Cloud Backend
export const DEFAULT_PRODUCTION_BACKEND = 'https://yatra-ai-smap.onrender.com';
// Default development endpoint for Android Emulator
export const DEFAULT_EMULATOR_BACKEND = 'http://10.0.2.2:8000';
export const DEFAULT_LOCALHOST_BACKEND = 'http://127.0.0.1:8000';

export const isAndroidStaging = () => {
  const envVal = (
    (typeof process !== 'undefined' && process.env?.EXPO_PUBLIC_APP_ENV) ||
    Constants?.expoConfig?.extra?.appEnv ||
    ''
  ).toString().trim().toLowerCase();
  return envVal === 'staging' || envVal === 'stage';
};

export const isAndroidProduction = () => {
  if (isAndroidStaging()) {
    return false;
  }
  if (typeof __DEV__ !== 'undefined') {
    return !__DEV__;
  }
  return typeof process !== 'undefined' && process.env?.NODE_ENV === 'production';
};

export const getAllowedProductionHosts = ({ isStaging = isAndroidStaging(), envApiUrl = typeof process !== 'undefined' ? process.env?.EXPO_PUBLIC_API_URL : '' } = {}) => {
  const hosts = [];
  const addFromUrl = (raw) => {
    if (!raw || typeof raw !== 'string') return;
    try {
      const u = new URL(raw.trim());
      if (u.protocol === 'https:' && u.hostname) hosts.push(u.hostname.toLowerCase());
    } catch {
      // ignore malformed config
    }
  };
  if (isStaging) {
    // In staging builds, ONLY permit explicit staging HTTPS hosts (never fallback to prod)
    addFromUrl(envApiUrl);
    return Array.from(new Set(hosts.filter((h) => h !== 'yatra-ai-smap.onrender.com')));
  }
  addFromUrl(DEFAULT_PRODUCTION_BACKEND);
  if (envApiUrl) {
    addFromUrl(envApiUrl);
  }
  const extraApiUrl = Constants?.expoConfig?.extra?.apiUrl;
  if (extraApiUrl && typeof extraApiUrl === 'string') {
    addFromUrl(extraApiUrl);
  }
  return Array.from(new Set(hosts));
};

export const getInitialDefaultBackend = ({
  isStaging = isAndroidStaging(),
  isProd = isAndroidProduction(),
  envApiUrl = typeof process !== 'undefined' ? process.env?.EXPO_PUBLIC_API_URL : '',
} = {}) => {
  const allowedHosts = getAllowedProductionHosts({ isStaging, envApiUrl });
  if (isStaging) {
    if (envApiUrl && typeof envApiUrl === 'string') {
      const candidate = envApiUrl.trim().replace(/\/+$/, '');
      const check = validateBackendUrl(candidate, { isDev: false, isProd: false, isStaging: true, allowedHosts });
      if (check.isValid) return check.baseUrl;
    }
    // Fail closed in staging: NEVER fall back to DEFAULT_PRODUCTION_BACKEND or app.json extra prod url
    return '';
  }
  // 1. Check EXPO_PUBLIC_API_URL from environment (Expo build-time or runtime)
  if (envApiUrl && typeof envApiUrl === 'string') {
    const candidate = envApiUrl.trim().replace(/\/+$/, '');
    const check = validateBackendUrl(candidate, { isDev: !isProd, isProd, allowedHosts });
    if (check.isValid) return check.baseUrl;
  }
  // 2. Check app.json / eas.json extra config
  const extraApiUrl = Constants?.expoConfig?.extra?.apiUrl;
  if (extraApiUrl && typeof extraApiUrl === 'string') {
    const candidate = extraApiUrl.trim().replace(/\/+$/, '');
    const check = validateBackendUrl(candidate, { isDev: !isProd, isProd, allowedHosts });
    if (check.isValid) return check.baseUrl;
  }
  // 3. In production mode (standalone APK / release bundle), default strictly to live Render backend
  if (isProd) {
    return DEFAULT_PRODUCTION_BACKEND;
  }
  // 4. Default for local emulator development
  return DEFAULT_EMULATOR_BACKEND;
};

export const DEFAULT_REQUEST_TIMEOUT_MS = 25000;
export const WAKEUP_TIMEOUT_MS = 30000;
export const CHAT_TIMEOUT_MS = 45000;

let activeBaseUrl = getInitialDefaultBackend();
let isConfiguredState = false;
let configErrorState = '';
let _initApiPromise = null;
const authInvalidationListeners = new Set();

export const subscribeAuthInvalidation = (listener) => {
  if (typeof listener !== 'function') return () => {};
  authInvalidationListeners.add(listener);
  return () => {
    authInvalidationListeners.delete(listener);
  };
};

const notifyAuthInvalidated = (reason = 'session_expired') => {
  for (const listener of Array.from(authInvalidationListeners)) {
    try {
      listener(reason);
    } catch {
      // listener isolation
    }
  }
};

export const invalidateSessionLocally = async (reason = 'session_expired') => {
  clearUserSessionCaches();
  await clearAuthToken();
  if (typeof storage.removeStoredUser === 'function') {
    await storage.removeStoredUser();
  }
  if (typeof storage.clearBookingDraft === 'function') {
    await storage.clearBookingDraft(null, { clearAllScopes: true });
  }
  if (typeof clearGuestSessionTokens === 'function') {
    await clearGuestSessionTokens();
  }
  if (typeof privacyConfig?.clearMobileConsentRecords === 'function') {
    await privacyConfig.clearMobileConsentRecords();
  }
  activeAuthUserId = null;
  activeGuestSessionId = null;
  if (typeof storage?.clearActiveGuestSessionId === 'function') {
    await storage.clearActiveGuestSessionId();
  }
  notifyAuthInvalidated(reason);
};

/**
 * Initializes API configuration from persistent device storage.
 * Safe to invoke multiple times concurrently (shares single in-flight initialization).
 */
export const initApiConfig = async ({ force = false } = {}) => {
  if (!force && isConfiguredState) {
    return { ok: true, baseUrl: activeBaseUrl };
  }
  if (!force && _initApiPromise) {
    return _initApiPromise;
  }

  _initApiPromise = (async () => {
    try {
      const isStaging = isAndroidStaging();
      const isProd = isAndroidProduction();
      const allowedHosts = getAllowedProductionHosts({ isStaging });
      const stored = await getStoredBackendUrl();
      if (stored) {
        const validation = validateBackendUrl(stored, {
          isDev: !isProd && !isStaging,
          isProd,
          isStaging,
          allowedHosts,
        });
        if (validation.isValid) {
          activeBaseUrl = validation.baseUrl;
          isConfiguredState = true;
          configErrorState = '';
          return { ok: true, baseUrl: activeBaseUrl };
        }
        if (isProd || isStaging) {
          // Reject & clear untrusted production/staging backend override stored in AsyncStorage
          await setStoredBackendUrl('').catch(() => {});
        }
      }
      const defaultUrl = getInitialDefaultBackend({ isStaging, isProd });
      if (isStaging && !defaultUrl) {
        activeBaseUrl = '';
        isConfiguredState = false;
        configErrorState = 'Staging build requires an explicitly configured HTTPS staging backend URL (production fallback is forbidden).';
        return { ok: false, error: configErrorState, baseUrl: '' };
      }
      activeBaseUrl = defaultUrl;
      isConfiguredState = true;
      configErrorState = '';
      return { ok: true, baseUrl: activeBaseUrl };
    } catch (err) {
      const defaultUrl = getInitialDefaultBackend();
      activeBaseUrl = defaultUrl;
      isConfiguredState = false;
      configErrorState = err?.message || 'Unable to initialize API configuration.';
      _initApiPromise = null;
      return { ok: false, error: configErrorState, baseUrl: activeBaseUrl };
    }
  })();

  return _initApiPromise;
};

/**
 * Updates the backend URL and safely clears previous tokens to prevent leakage.
 * Rejects arbitrary overrides in production builds.
 */
export const setBackendUrl = async (newUrl) => {
  const isStaging = isAndroidStaging();
  const isProd = isAndroidProduction();
  const allowedHosts = getAllowedProductionHosts({ isStaging });
  const validation = validateBackendUrl(newUrl, {
    isDev: !isProd && !isStaging,
    isProd,
    isStaging,
    allowedHosts,
  });
  if (!validation.isValid) {
    return { ok: false, error: validation.error };
  }

  // Security Gate: Changing backend MUST clear active tokens and cached data to prevent leakage
  await invalidateSessionLocally('backend_changed');
  clearCatalogCaches();

  activeBaseUrl = validation.baseUrl;
  await setStoredBackendUrl(validation.baseUrl);
  isConfiguredState = true;
  configErrorState = '';
  _initApiPromise = Promise.resolve({ ok: true, baseUrl: activeBaseUrl });

  return { ok: true, baseUrl: activeBaseUrl };
};

export const getBackendUrl = () => activeBaseUrl;
export const isApiConfigured = () => isConfiguredState;
export const getApiConfigError = () => configErrorState;

// Screen Naming Aliases
export const getRuntimeApiUrl = async () => {
  if (!isConfiguredState) {
    await initApiConfig();
  }
  return activeBaseUrl;
};

export const setRuntimeApiUrl = async (url) => {
  const res = await setBackendUrl(url);
  return res.ok;
};

export const getStoredAuthToken = getAuthToken;

const isCredentialSubmissionEndpoint = (endpoint = '') =>
  endpoint.startsWith('/api/auth/verify-otp') || endpoint.startsWith('/api/auth/request-otp');

const isSafeIdempotentGet = (method = 'GET', allowRetry = null) => {
  if (typeof allowRetry === 'boolean') return allowRetry;
  return String(method || 'GET').toUpperCase() === 'GET';
};

const sleepMs = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Core HTTP Request Dispatcher
 */
async function request(endpoint, options = {}) {
  const {
    method = 'GET',
    body = null,
    headers = {},
    timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS,
    requiresAuth = false,
    overrideBaseUrl = null,
    maxRetries = null,
  } = options;

  if (!overrideBaseUrl && !isConfiguredState) {
    await initApiConfig();
  }

  let cleanBase = (overrideBaseUrl || activeBaseUrl || getInitialDefaultBackend()).trim().replace(/\/+$/, '');
  if (cleanBase.endsWith('/api') && endpoint.startsWith('/api/')) {
    cleanBase = cleanBase.slice(0, -4);
  }

  // AUD-016: Validate target base URL BEFORE attaching any tokens or dispatching fetch
  const isProd = isAndroidProduction();
  const allowedHosts = getAllowedProductionHosts();
  const baseValidation = validateBackendUrl(cleanBase, {
    isDev: !isProd,
    isProd,
    allowedHosts,
  });
  if (!baseValidation.isValid) {
    const blockedErr = new Error(baseValidation.error || 'Untrusted API backend host rejected before dispatch.');
    blockedErr.code = 'UNTRUSTED_BACKEND_URL';
    throw blockedErr;
  }
  const url = `${baseValidation.baseUrl}${endpoint}`;

  const requestHeaders = {
    'Content-Type': 'application/json',
    'Accept': 'application/json',
    'X-Client-Platform': 'android-react-native',
    'X-Requested-With': 'XMLHttpRequest',
    ...headers,
  };

  // Attach session token securely if present
  const token = await getAuthToken();
  const hadBearerToken = Boolean(token);
  if (token) {
    requestHeaders['Authorization'] = `Bearer ${token}`;
  } else if (requiresAuth) {
    throw new Error('Authentication required for this operation.');
  }

  const isAuthenticatedCaller = Boolean(hadBearerToken || activeAuthUserId);

  // Attach guest session capability token header ONLY for unauthenticated callers;
  // never leak guest identity headers on authenticated requests.
  let effectiveGuestSid = null;
  if (!isAuthenticatedCaller) {
    let conversationSid = body?.session_id || null;
    if (!conversationSid && typeof endpoint === 'string') {
      const histMatch = endpoint.match(/\/api\/chat\/history\/([^/?#]+)/);
      if (histMatch && histMatch[1]) {
        try {
          conversationSid = decodeURIComponent(histMatch[1]);
        } catch {
          conversationSid = histMatch[1];
        }
      } else if (
        endpoint.includes('/api/itineraries/guest/') ||
        endpoint.includes('/api/yatra') ||
        endpoint.includes('/api/tourism') ||
        endpoint.includes('/api/weather')
      ) {
        conversationSid = await getMobileGuestSessionId();
      }
    }
    const stableGuestSid = requestHeaders['X-Guest-Session-Id'] || (await getMobileGuestSessionId()) || null;
    const stableGuestTok =
      stableGuestSid && typeof getGuestSessionToken === 'function'
        ? await getGuestSessionToken(stableGuestSid)
        : null;
    const convGuestTok =
      conversationSid && conversationSid !== stableGuestSid && typeof getGuestSessionToken === 'function'
        ? await getGuestSessionToken(conversationSid)
        : null;

    effectiveGuestSid = stableGuestSid && stableGuestTok ? stableGuestSid : (conversationSid || stableGuestSid);
    const effectiveGuestTok =
      stableGuestSid && stableGuestTok
        ? stableGuestTok
        : (effectiveGuestSid && typeof getGuestSessionToken === 'function'
          ? await getGuestSessionToken(effectiveGuestSid)
          : null);

    if (!requestHeaders['X-Guest-Session-Token'] && effectiveGuestTok && effectiveGuestSid) {
      requestHeaders['X-Guest-Session-Token'] = effectiveGuestTok;
      if (!requestHeaders['X-Guest-Session-Id']) {
        requestHeaders['X-Guest-Session-Id'] = effectiveGuestSid;
      }
    }
    if (convGuestTok && !requestHeaders['X-Guest-Conversation-Token']) {
      requestHeaders['X-Guest-Conversation-Token'] = convGuestTok;
    }
  }

  if (!requestHeaders['X-AI-Consent-Token'] && typeof getMobileAiConsentToken === 'function') {
    const scopeKey = isAuthenticatedCaller
      ? (activeAuthUserId ? `auth:${activeAuthUserId}` : 'auth')
      : (effectiveGuestSid ? `guest:${effectiveGuestSid}` : null);
    const aiTok = scopeKey ? await getMobileAiConsentToken(scopeKey).catch(() => null) : null;
    if (aiTok) {
      requestHeaders['X-AI-Consent-Token'] = aiTok;
    }
  }

  const fetchOptionsBase = {
    method,
    headers: requestHeaders,
    credentials: 'omit',
  };

  if (body && (method === 'POST' || method === 'PUT' || method === 'PATCH' || method === 'DELETE')) {
    fetchOptionsBase.body = JSON.stringify(body);
  }

  // Retry ONLY safe idempotent reads (GET by default; never auto-retry non-idempotent POST/PUT/DELETE)
  const retryLimit =
    typeof maxRetries === 'number'
      ? Math.max(0, maxRetries)
      : isSafeIdempotentGet(method)
      ? 1
      : 0;

  let lastError = null;
  for (let attempt = 0; attempt <= retryLimit; attempt += 1) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, {
        ...fetchOptionsBase,
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      const contentType = response.headers.get('content-type') || '';
      let responseData = null;
      if (contentType.includes('application/json')) {
        responseData = await response.json();
      } else {
        responseData = await response.text();
      }

      if (!response.ok) {
        if (response.status === 401 && hadBearerToken && !isCredentialSubmissionEndpoint(endpoint)) {
          await invalidateSessionLocally('unauthorized_401');
        }
        const detail = responseData && typeof responseData === 'object' ? (responseData.detail ?? null) : null;
        const errorCode =
          (detail && typeof detail === 'object' ? detail.error_code : null) ||
          (responseData && typeof responseData === 'object' ? responseData.error_code : null) ||
          null;
        let readableMsg = `HTTP Error ${response.status}: ${response.statusText}`;
        if (detail && typeof detail === 'object' && typeof detail.message === 'string' && detail.message.trim()) {
          readableMsg = detail.message.trim();
        } else if (typeof detail === 'string' && detail.trim()) {
          readableMsg = detail.trim();
        } else if (responseData && typeof responseData === 'object' && typeof responseData.message === 'string' && responseData.message.trim()) {
          readableMsg = responseData.message.trim();
        } else if (responseData && typeof responseData === 'object' && typeof responseData.error === 'string' && responseData.error.trim()) {
          readableMsg = responseData.error.trim();
        } else if (typeof responseData === 'string' && responseData.trim()) {
          readableMsg = responseData.trim();
        }
        const err = new Error(readableMsg);
        err.status = response.status;
        err.detail = detail;
        if (errorCode) err.errorCode = errorCode;
        err.data = responseData;
        if (response.status === 401 && hadBearerToken && !isCredentialSubmissionEndpoint(endpoint)) {
          err.authInvalidated = true;
        }
        throw err;
      }

      return responseData;
    } catch (error) {
      clearTimeout(timeoutId);
      const isTimeout = error?.name === 'AbortError' || error?.code === 'TIMEOUT';
      const isTransientNetwork = !error?.status && (isTimeout || error instanceof TypeError || /network|fetch|connect|reset|econn/i.test(error?.message || ''));

      if (isTimeout) {
        lastError = new Error(
          `Server is waking up or taking longer than expected (${Math.round(timeoutMs / 1000)}s). Render free-tier instances can take up to ~50s to start — please try again shortly.`
        );
        lastError.code = 'TIMEOUT';
        lastError.isRetryable = true;
      } else if (isTransientNetwork) {
        lastError = error instanceof Error ? error : new Error(String(error || 'Network connection error.'));
        if (!lastError.code) lastError.code = 'NETWORK_ERROR';
        lastError.isRetryable = true;
      } else {
        throw error;
      }

      if (attempt < retryLimit && isTransientNetwork) {
        await sleepMs(250 * (attempt + 1));
        continue;
      }
      throw lastError;
    }
  }
  throw lastError;
}

// ==============================================================================
// 1. HEALTH & CONNECTIVITY
// ==============================================================================

export const checkHealth = async (overrideUrl = null) => {
  return request('/api/health', { timeoutMs: WAKEUP_TIMEOUT_MS, maxRetries: 1, overrideBaseUrl: overrideUrl });
};

export const checkReadiness = async (overrideUrl = null) => {
  return request('/api/health/ready', { timeoutMs: WAKEUP_TIMEOUT_MS, maxRetries: 0, overrideBaseUrl: overrideUrl });
};

export const checkBackendHealth = async (urlToTest = null) => {
  const start = Date.now();
  const targetUrl = urlToTest || activeBaseUrl;
  const cleanTarget = targetUrl.trim().replace(/\/+$/, '');
  try {
    const data = await checkHealth(cleanTarget);
    const latencyMs = Date.now() - start;
    return { ok: true, data, latencyMs };
  } catch (err) {
    // If /api/health timed out or failed on a waking Render server, attempt readiness probe
    try {
      const readyData = await checkReadiness(cleanTarget);
      const latencyMs = Date.now() - start;
      return { ok: true, data: readyData, latencyMs };
    } catch {
      const latencyMs = Date.now() - start;
      return { ok: false, error: err.message, latencyMs };
    }
  }
};

// ==============================================================================
// 2. CONVERSATIONAL AI AGENT
// ==============================================================================

export const sendChat = async (messageData) => {
  const payload = typeof messageData === 'string'
    ? { message: messageData }
    : {
        message: messageData.message,
        session_id: messageData.session_id || null,
        current_request: messageData.current_request || null,
        current_itinerary: messageData.current_itinerary || null,
        last_tourism_place: messageData.last_tourism_place || null,
        last_itinerary_context: messageData.last_itinerary_context || null,
        pending_options: messageData.pending_options || null,
        conversation_language: messageData.conversation_language || 'auto',
      };

  const res = await request('/api/chat', {
    method: 'POST',
    body: payload,
    timeoutMs: 45000, // 45s for LLM orchestration
  });
  if (res?.session_id && res?.guest_session_token && typeof saveGuestSessionToken === 'function') {
    await saveGuestSessionToken(res.session_id, res.guest_session_token);
  }
  return res;
};

export const sendChatMessage = async (text, sessionId = null, conversationLanguage = 'auto') => {
  const res = await sendChat({
    message: text,
    session_id: sessionId,
    conversation_language: conversationLanguage || 'auto',
  });
  if (!res) {
    return {
      response: 'Jai Mata Di',
      session_id: sessionId,
      status: 'ERROR',
    };
  }
  return {
    ...res,
    response: res.response || res.reply || res.message || (typeof res === 'string' ? res : 'Jai Mata Di'),
    session_id: res.session_id || sessionId,
    status: res.status,
    request: res.request || res.requirements,
    plan: res.plan,
    itinerary: res.itinerary,
    recommendation: res.recommendation,
    destination_images: res.destination_images || null,
    matched_destination: res.matched_destination || null,
    detected_language: res.detected_language || null,
    response_language: res.response_language || null,
    tts_locale: res.tts_locale || null,
  };
};

export const getChatHistory = async (sessionId) => {
  if (!sessionId) return { session_id: null, messages: [] };
  return request(`/api/chat/history/${encodeURIComponent(sessionId)}`);
};

export const getCachedChatHistory = async (sessionId = null) => {
  const token = (await getAuthToken()) || 'anon';
  const cacheKey = `history:${activeBaseUrl}:${token.slice(-12)}:${sessionId || 'list'}`;
  return getCachedEntry(cacheKey, HISTORY_CACHE_TTL_MS);
};

export const fetchChatHistory = async (sessionId = null, { forceRefresh = false } = {}) => {
  const token = (await getAuthToken()) || 'anon';
  const cacheKey = `history:${activeBaseUrl}:${token.slice(-12)}:${sessionId || 'list'}`;

  if (!forceRefresh) {
    const cached = getCachedEntry(cacheKey, HISTORY_CACHE_TTL_MS);
    if (cached !== null) return cached;
  }

  return dedupedFetch(cacheKey, async () => {
    try {
      const data = sessionId
        ? await getChatHistory(sessionId)
        : await request('/api/auth/saved-conversations', { timeoutMs: DEFAULT_REQUEST_TIMEOUT_MS });
      return setCachedEntry(cacheKey, data);
    } catch (e) {
      return [];
    }
  });
};

// ==============================================================================
// 3. TOURISM & DESTINATIONS
// ==============================================================================

export const getTourism = async (query, lastPlace = null) => {
  return request('/api/tourism/', {
    method: 'POST',
    body: {
      query,
      last_tourism_place: lastPlace,
    },
  });
};

export const getSightseeing = async (category = null) => {
  return request('/api/yatra/sightseeing', {
    method: 'POST',
    timeoutMs: DEFAULT_REQUEST_TIMEOUT_MS,
    body: { category: category || null },
  });
};

export const getCachedTourismSpots = () => {
  return getCachedEntry(`tourismSpots:${activeBaseUrl}`, STATIC_CATALOG_TTL_MS);
};

export const fetchTourismSpots = async ({ forceRefresh = false } = {}) => {
  const cacheKey = `tourismSpots:${activeBaseUrl}`;
  if (!forceRefresh) {
    const cached = getCachedEntry(cacheKey, STATIC_CATALOG_TTL_MS);
    if (cached) return cached;
  }

  return dedupedFetch(cacheKey, async () => {
    try {
      const res = await getSightseeing();
      const places = Array.isArray(res)
        ? res
        : res?.places && Array.isArray(res.places)
        ? res.places
        : null;
      if (places && places.length > 0) {
        return setCachedEntry(cacheKey, places);
      }
      return [];
    } catch (e) {
      return getCachedEntry(cacheKey, STATIC_CATALOG_TTL_MS) || [];
    }
  });
};

// ==============================================================================
// 4. WEATHER INTEGRATION
// ==============================================================================

export const getWeather = async (location = 'Katra', { forceRefresh = false } = {}) => {
  const body = forceRefresh ? { location, force_refresh: true } : { location };
  return request('/api/weather/', {
    method: 'POST',
    timeoutMs: DEFAULT_REQUEST_TIMEOUT_MS,
    body,
  });
};

export const getWeatherCacheKey = (location = 'katra', dateStr = getApiIstDateString()) => {
  const normLoc = normalizeApiWeatherLocationKey(location);
  return `weather:${activeBaseUrl}:${normLoc}:${dateStr}`;
};

export const getCachedWeather = (location = 'katra') => {
  return getCachedEntry(getWeatherCacheKey(location), WEATHER_CACHE_TTL_MS);
};

export const fetchWeather = async (location = 'katra', { forceRefresh = false } = {}) => {
  const cacheKey = getWeatherCacheKey(location);
  if (!forceRefresh) {
    const cached = getCachedEntry(cacheKey, WEATHER_CACHE_TTL_MS);
    if (cached) return cached;
  }

  return dedupedFetch(cacheKey, async () => {
    try {
      const res = await getWeather(location, { forceRefresh });
      if (res) {
        return setCachedEntry(cacheKey, res);
      }
      return null;
    } catch {
      return getCachedEntry(cacheKey, WEATHER_CACHE_TTL_MS) || null;
    }
  });
};

// ==============================================================================
// 5. ACCOMMODATION CATALOGUE
// ==============================================================================

export const getAccommodation = async (accommodationData = {}) => {
  return request('/api/yatra/accommodation', {
    method: 'POST',
    timeoutMs: DEFAULT_REQUEST_TIMEOUT_MS,
    body: {
      check_in_date: accommodationData.check_in_date || getApiIstDateString(),
      category: accommodationData.category || null,
      min_rooms: accommodationData.min_rooms || 1,
    },
  });
};

export const getCachedAccommodations = () => {
  return getCachedEntry(`accommodations:${activeBaseUrl}`, STATIC_CATALOG_TTL_MS);
};

export const fetchAccommodations = async ({ forceRefresh = false } = {}) => {
  const cacheKey = `accommodations:${activeBaseUrl}`;
  if (!forceRefresh) {
    const cached = getCachedEntry(cacheKey, STATIC_CATALOG_TTL_MS);
    if (cached) return cached;
  }

  return dedupedFetch(cacheKey, async () => {
    try {
      const res = await getAccommodation();
      const items = Array.isArray(res)
        ? res
        : res?.hotels && Array.isArray(res.hotels)
        ? res.hotels
        : res?.accommodations && Array.isArray(res.accommodations)
        ? res.accommodations
        : null;
      if (items && items.length > 0) {
        return setCachedEntry(cacheKey, items);
      }
      return [];
    } catch (e) {
      return getCachedEntry(cacheKey, STATIC_CATALOG_TTL_MS) || [];
    }
  });
};

// ==============================================================================
// 6. TRANSPORT GUIDANCE
// ==============================================================================

export const searchYatra = async (searchData) => {
  const payload = typeof searchData === 'string'
    ? { message: searchData }
    : {
        message: searchData.message,
        session_id: searchData.session_id || null,
      };

  const res = await request('/api/yatra/', {
    method: 'POST',
    body: payload,
  });
  const authTok = await getAuthToken();
  if (!authTok && !activeAuthUserId && res?.session_id && res?.guest_session_token && typeof saveGuestSessionToken === 'function') {
    await saveGuestSessionToken(res.session_id, res.guest_session_token);
  }
  return res;
};

export const getCachedTransportOptions = (origin = '', destination = '', travelDate = '') => {
  const cacheKey = `transport:${activeBaseUrl}:${origin}:${destination}:${travelDate}`;
  return getCachedEntry(cacheKey, STATIC_CATALOG_TTL_MS);
};

export const fetchTransportOptions = async ({
  origin = '',
  destination = '',
  travelDate = '',
  stopsFilter = 'all',
  sortBy = 'price_asc',
  forceRefresh = false,
} = {}) => {
  const cacheKey = `transport:${activeBaseUrl}:${origin}:${destination}:${travelDate}:${stopsFilter}:${sortBy}`;
  if (!forceRefresh) {
    const cached = getCachedEntry(cacheKey, STATIC_CATALOG_TTL_MS);
    if (cached) return cached;
  }

  return dedupedFetch(cacheKey, async () => {
    const curatedMatches = filterAndSortFlights(CURATED_FLIGHTS, {
      origin,
      destination,
      travelDate,
      stopsFilter,
      sortBy,
    });
    return setCachedEntry(cacheKey, curatedMatches);
  });
};

// ==============================================================================
// 7. ITINERARY & GUIDED BOOKING
// ==============================================================================

export const generateItinerary = async (itineraryData) => {
  return request('/api/yatra/itinerary', {
    method: 'POST',
    body: {
      option: itineraryData.option,
      hotel: itineraryData.hotel || null,
      hotel_nights: itineraryData.hotel_nights !== undefined ? itineraryData.hotel_nights : 2,
      sightseeing_places: itineraryData.sightseeing_places || [],
      request: itineraryData.request || null,
    },
  });
};

export const authorizePlan = async (authData) => {
  return request('/api/yatra/authorize', {
    method: 'POST',
    body: {
      session_id: authData.session_id || `session-${Date.now()}`,
      plan_version: authData.plan_version || 1,
      user_confirmation: authData.user_confirmation || 'Confirm booking',
    },
  });
};

export const authorizeBooking = authorizePlan;

export const confirmBooking = async (confirmData) => {
  return request('/api/yatra/confirm', {
    method: 'POST',
    body: {
      option: confirmData.option || 1,
      pax: confirmData.pax || confirmData.devoteeCount || 1,
      user_name: confirmData.user_name || confirmData.fullName || 'Guest-Pilgrim',
      hotel: confirmData.hotel || null,
      hotel_nights: confirmData.hotel_nights !== undefined ? confirmData.hotel_nights : 2,
      sightseeing_places: confirmData.sightseeing_places || [],
      human_authorized: confirmData.human_authorized === true || confirmData.authorized === true,
      session_id: confirmData.session_id || null,
      plan_version: confirmData.plan_version || null,
      pilgrims: confirmData.pilgrims || null,
      primary_contact: confirmData.primary_contact || null,
      hotel_selected: confirmData.hotel_selected !== undefined ? confirmData.hotel_selected : null,
      transport_selected: confirmData.transport_selected !== undefined ? confirmData.transport_selected : null,
      own_vehicle: confirmData.own_vehicle !== undefined ? confirmData.own_vehicle : null,
      start_date: confirmData.start_date || null,
      return_date: confirmData.return_date || null,
      duration: confirmData.duration || null,
      budget: confirmData.budget || null,
      accessibility_needs: confirmData.accessibility_needs || null,
    },
  });
};

export const runRPA = async (rpaData) => {
  return request('/api/yatra/rpa', {
    method: 'POST',
    body: {
      user_name: rpaData.user_name || rpaData.fullName || 'Guest-Pilgrim',
      pax_count: rpaData.pax_count || rpaData.devoteeCount || 1,
      transport_text: rpaData.transport_text || rpaData.transportMode || 'Traditional Trek',
      slot_text: rpaData.slot_text || rpaData.slot || 'Morning',
      total_price: parseFloat(rpaData.total_price || 0),
      headless: true,
      session_id: rpaData.session_id || null,
      plan_version: rpaData.plan_version || null,
      human_authorized: rpaData.human_authorized === true || rpaData.authorized === true,
    },
  });
};

export const triggerRpaBooking = runRPA;

// ==============================================================================
// 8. AUTHENTICATION & USER DATA
// ==============================================================================

export const requestOtp = async (email) => {
  return request('/api/auth/request-otp', {
    method: 'POST',
    timeoutMs: WAKEUP_TIMEOUT_MS,
    maxRetries: 0,
    body: { email },
  });
};

export const verifyOtp = async (email, otpCode, consentMeta = {}) => {
  const payload = { email, otp_code: otpCode };
  if (consentMeta.declaredAge !== undefined && consentMeta.declaredAge !== null) {
    payload.declared_age = consentMeta.declaredAge;
  }
  if (consentMeta.isAdultConfirmed !== undefined) {
    payload.is_adult_confirmed = consentMeta.isAdultConfirmed;
  }
  if (consentMeta.policyAccepted !== undefined) {
    payload.policy_accepted = consentMeta.policyAccepted;
  }
  if (consentMeta.policyVersion) {
    payload.policy_version = consentMeta.policyVersion;
  }
  if (consentMeta.termsVersion) {
    payload.terms_version = consentMeta.termsVersion;
  }
  const res = await request('/api/auth/verify-otp', {
    method: 'POST',
    timeoutMs: WAKEUP_TIMEOUT_MS,
    maxRetries: 0,
    body: payload,
  });

  if (res && res.session_token) {
    clearUserSessionCaches();
    activeGuestSessionId = null;
    if (typeof storage?.clearActiveGuestSessionId === 'function') {
      await storage.clearActiveGuestSessionId();
    }
    if (typeof privacyConfig?.clearGuestMobileAiConsentRecord === 'function') {
      await privacyConfig.clearGuestMobileAiConsentRecord();
    }
    await setMobileAuthUserId(res.user?.user_id || null);
    const tokenStorageResult = await saveAuthToken(res.session_token);
    await hydrateAuthAiConsent(res.user, res.ai_disclosure_consent, { fetchIfMissing: false });
    res._tokenStorage = tokenStorageResult;
  }
  return res;
};

export const fetchPrivacyPolicy = async () => {
  const tok = await getAuthToken();
  const headers = {};
  const guestSid = !tok && !activeAuthUserId ? await getMobileGuestSessionId() : null;
  if (!tok && !activeAuthUserId && guestSid && typeof getGuestSessionToken === 'function') {
    const gTok = await getGuestSessionToken(guestSid);
    if (gTok) {
      headers['X-Guest-Session-Id'] = guestSid;
      headers['X-Guest-Session-Token'] = gTok;
    }
  }
  return request('/api/auth/privacy-policy', {
    method: 'GET',
    headers,
    timeoutMs: DEFAULT_REQUEST_TIMEOUT_MS,
  });
};

export const hydrateAuthAiConsent = async (userOrId = null, directStatus = null, { fetchIfMissing = true } = {}) => {
  const uid =
    (typeof userOrId === 'string'
      ? userOrId.trim()
      : (userOrId && typeof userOrId === 'object' ? String(userOrId.user_id || '').trim() : '')) ||
    activeAuthUserId ||
    null;
  if (!uid) return { hydrated: false, accepted: false };
  const authScope = `auth:${uid}`;

  if (directStatus && typeof directStatus === 'object') {
    if (
      directStatus.accepted === true &&
      directStatus.version === AI_DISCLOSURE_VERSION &&
      (!directStatus.user_id || directStatus.user_id === uid)
    ) {
      if (typeof setMobileAiDisclosureAck === 'function') {
        await setMobileAiDisclosureAck(AI_DISCLOSURE_VERSION, null, {
          scopeKey: authScope,
          backendVerified: true,
        });
      }
      return { hydrated: true, accepted: true, version: AI_DISCLOSURE_VERSION, scopeKey: authScope };
    }
    if (directStatus.accepted === false) {
      if (typeof privacyConfig?.clearAuthMobileAiConsentRecord === 'function') {
        await privacyConfig.clearAuthMobileAiConsentRecord(authScope);
      }
      return { hydrated: true, accepted: false, scopeKey: authScope };
    }
  }

  if (!fetchIfMissing) {
    const existingNoFetch =
      typeof privacyConfig?.hasAcceptedCurrentAiDisclosure === 'function'
        ? await privacyConfig.hasAcceptedCurrentAiDisclosure(authScope).catch(() => false)
        : false;
    return { hydrated: false, accepted: existingNoFetch, scopeKey: authScope };
  }

  try {
    const policy = await fetchPrivacyPolicy();
    const statusObj = policy?.ai_disclosure_consent;
    const latest = policy?.latest_consent;
    const accepted = Boolean(
      (statusObj?.accepted === true && statusObj?.version === AI_DISCLOSURE_VERSION) ||
      (latest?.ai_disclosure_accepted === true && latest?.ai_disclosure_version === AI_DISCLOSURE_VERSION)
    );
    if (accepted) {
      if (typeof setMobileAiDisclosureAck === 'function') {
        await setMobileAiDisclosureAck(AI_DISCLOSURE_VERSION, null, {
          scopeKey: authScope,
          backendVerified: true,
        });
      }
      return { hydrated: true, accepted: true, version: AI_DISCLOSURE_VERSION, scopeKey: authScope };
    }
    if (statusObj || (policy && 'latest_consent' in policy)) {
      if (typeof privacyConfig?.clearAuthMobileAiConsentRecord === 'function') {
        await privacyConfig.clearAuthMobileAiConsentRecord(authScope);
      }
      return { hydrated: true, accepted: false, scopeKey: authScope };
    }
  } catch {
    // Non-fatal fallback if offline or /privacy-policy unmocked
  }
  const existing =
    typeof privacyConfig?.hasAcceptedCurrentAiDisclosure === 'function'
      ? await privacyConfig.hasAcceptedCurrentAiDisclosure(authScope).catch(() => false)
      : false;
  return { hydrated: false, accepted: existing, scopeKey: authScope };
};

export const recordPolicyConsent = async (consentPayload = {}) => {
  const payload = { ...consentPayload };
  const explicitUserId = payload.user_id || activeAuthUserId || null;
  if ('user_id' in payload) {
    delete payload.user_id;
  }
  const tok = await getAuthToken();
  const isAuthenticatedCaller = Boolean(tok);
  const reqHeaders = {};
  if (!isAuthenticatedCaller && payload.ai_disclosure_accepted) {
    const preferredSid =
      payload.session_id ||
      (await getMobileGuestSessionId()) ||
      (payload.subject_key && payload.subject_key !== 'guest' ? payload.subject_key : null);
    const guestSess = await ensureGuestSession(preferredSid);
    if (!guestSess?.session_id || !guestSess?.guest_session_token) {
      const sessErr = new Error('Unable to establish an active guest session to record AI disclosure consent.');
      sessErr.status = 403;
      sessErr.errorCode = 'GUEST_SESSION_REQUIRED';
      throw sessErr;
    }
    payload.session_id = guestSess.session_id;
    reqHeaders['X-Guest-Session-Id'] = guestSess.session_id;
    reqHeaders['X-Guest-Session-Token'] = guestSess.guest_session_token;
  }
  let res;
  try {
    res = await request('/api/auth/consent', {
      method: 'POST',
      timeoutMs: DEFAULT_REQUEST_TIMEOUT_MS,
      headers: reqHeaders,
      body: payload,
    });
  } catch (consentErr) {
    const errCode = consentErr?.detail?.error_code || consentErr?.errorCode;
    if (
      !isAuthenticatedCaller &&
      payload.ai_disclosure_accepted &&
      consentErr?.status === 403 &&
      (errCode === 'GUEST_SESSION_REQUIRED' || errCode === 'GUEST_SESSION_INVALID')
    ) {
      if (payload.session_id) {
        await invalidateGuestSession(payload.session_id);
      }
      const freshGuest = await ensureGuestSession(null, { forceRefresh: true });
      if (!freshGuest?.session_id || !freshGuest?.guest_session_token) {
        throw consentErr;
      }
      payload.session_id = freshGuest.session_id;
      reqHeaders['X-Guest-Session-Id'] = freshGuest.session_id;
      reqHeaders['X-Guest-Session-Token'] = freshGuest.guest_session_token;
      res = await request('/api/auth/consent', {
        method: 'POST',
        timeoutMs: DEFAULT_REQUEST_TIMEOUT_MS,
        headers: reqHeaders,
        body: payload,
      });
    } else {
      throw consentErr;
    }
  }
  const saved = res?.consent;
  if (!saved || res?.status === 'error') {
    throw new Error(res?.message || 'Unable to confirm AI disclosure consent persistence.');
  }
  const savedVersion = saved.ai_disclosure_version || AI_DISCLOSURE_VERSION;
  if (payload.ai_disclosure_accepted && savedVersion !== AI_DISCLOSURE_VERSION) {
    throw new Error('Server returned an outdated AI disclosure version.');
  }
  if (typeof setMobileAiDisclosureAck === 'function') {
    if (payload.ai_disclosure_accepted) {
      if (isAuthenticatedCaller) {
        const targetUid = saved.user_id || explicitUserId || activeAuthUserId || null;
        if (explicitUserId && saved.user_id && saved.user_id !== explicitUserId) {
          throw new Error('Consent response did not match the signed-in account.');
        }
        if (targetUid) {
          activeAuthUserId = targetUid;
        }
        const authScope = targetUid ? `auth:${targetUid}` : 'auth';
        await setMobileAiDisclosureAck(savedVersion, saved.ai_consent_token || null, {
          scopeKey: authScope,
        });
      } else {
        const resolvedSid = saved.session_id || payload.session_id || null;
        if (!saved.ai_consent_token || !resolvedSid || (payload.session_id && saved.session_id && saved.session_id !== payload.session_id)) {
          throw new Error('Guest AI disclosure consent did not return a valid session-bound token.');
        }
        activeGuestSessionId = resolvedSid;
        if (typeof storage?.saveActiveGuestSessionId === 'function') {
          await storage.saveActiveGuestSessionId(resolvedSid);
        }
        await setMobileAiDisclosureAck(savedVersion, saved.ai_consent_token, {
          scopeKey: `guest:${resolvedSid}`,
        });
      }
    } else if (saved.ai_consent_token) {
      const resolvedSid = saved.session_id || payload.session_id || null;
      const scopeKey = isAuthenticatedCaller
        ? (activeAuthUserId ? `auth:${activeAuthUserId}` : 'auth')
        : (resolvedSid ? `guest:${resolvedSid}` : null);
      await setMobileAiDisclosureAck(savedVersion, saved.ai_consent_token, { scopeKey });
    }
  }
  return res;
};

export const deleteUserAccount = async ({
  confirmDeletion = true,
  confirmationPhrase = 'DELETE MY ACCOUNT',
} = {}) => {
  const res = await request('/api/auth/account', {
    method: 'DELETE',
    timeoutMs: DEFAULT_REQUEST_TIMEOUT_MS,
    body: {
      confirm_deletion: confirmDeletion,
      confirmation_phrase: confirmationPhrase,
    },
  });
  await clearUserSessionCaches();
  return res;
};

export const getAuthMe = async () => {
  const existingToken = await getAuthToken();
  const res = await request('/api/auth/me', { timeoutMs: WAKEUP_TIMEOUT_MS, maxRetries: 1 });
  if (res?.authenticated && res?.user?.user_id) {
    await setMobileAuthUserId(res.user.user_id);
    await hydrateAuthAiConsent(res.user, res.ai_disclosure_consent, { fetchIfMissing: false });
  } else if (existingToken && res && res.authenticated === false) {
    await invalidateSessionLocally('session_expired');
  }
  return res;
};

export const logout = async () => {
  try {
    await request('/api/auth/logout', { method: 'POST', maxRetries: 0 });
  } finally {
    if (typeof clearGuestSessionTokens === 'function') {
      await clearGuestSessionTokens();
    }
    await invalidateSessionLocally('logout');
  }
};

export const logoutUser = logout;

export const getSavedItineraries = async () => {
  return request('/api/auth/saved-itineraries');
};

export const saveItinerary = async (title, itinerary, itineraryId = null, sourceKey = null) => {
  clearUserSessionCaches();
  const body = { title, itinerary };
  if (itineraryId) body.itinerary_id = itineraryId;
  if (sourceKey) body.source_key = sourceKey;
  return request('/api/auth/save-itinerary', {
    method: 'POST',
    body,
  });
};

// Phase 8.8.58: Smart Itinerary Management, Partial Editing & Group Collaboration
export const listItineraries = async () => {
  return request('/api/itineraries', { timeoutMs: WAKEUP_TIMEOUT_MS, maxRetries: 1 });
};

export const upsertItinerary = async ({ title, itinerary, itineraryId = null, sourceKey = null, expectedRevision = null }) => {
  clearUserSessionCaches();
  const body = { title, itinerary };
  if (itineraryId) body.itinerary_id = itineraryId;
  if (sourceKey) body.source_key = sourceKey;
  if (expectedRevision !== null && expectedRevision !== undefined) body.expected_revision = expectedRevision;
  return request('/api/itineraries', {
    method: 'POST',
    timeoutMs: WAKEUP_TIMEOUT_MS,
    maxRetries: 0,
    body,
  });
};

export const getItineraryDetail = async (itineraryId) => {
  return request(`/api/itineraries/${encodeURIComponent(itineraryId)}`, { timeoutMs: WAKEUP_TIMEOUT_MS, maxRetries: 1 });
};

export const deleteItineraryById = async (itineraryId) => {
  clearUserSessionCaches();
  return request(`/api/itineraries/${encodeURIComponent(itineraryId)}`, {
    method: 'DELETE',
  });
};

export const previewItineraryEdit = async (itineraryId, editPayload) => {
  return request(`/api/itineraries/${encodeURIComponent(itineraryId)}/edit/preview`, {
    method: 'POST',
    body: editPayload,
  });
};

export const applyItineraryEdit = async (itineraryId, editPayload) => {
  clearUserSessionCaches();
  return request(`/api/itineraries/${encodeURIComponent(itineraryId)}/edit/apply`, {
    method: 'POST',
    body: editPayload,
  });
};

export const undoItineraryEdit = async (itineraryId, expectedRevision = null) => {
  clearUserSessionCaches();
  return request(`/api/itineraries/${encodeURIComponent(itineraryId)}/edit/undo`, {
    method: 'POST',
    body: { expected_revision: expectedRevision },
  });
};

export const createItineraryInvite = async (
  itineraryId,
  { role = 'VIEWER', expiresInHours = 72, accessMode = 'COLLAB_INVITE' } = {}
) => {
  return request(`/api/itineraries/${encodeURIComponent(itineraryId)}/shares`, {
    method: 'POST',
    body: {
      role: accessMode === 'PUBLIC_READ' ? 'VIEWER' : role,
      expires_in_hours: expiresInHours,
      access_mode: accessMode,
    },
  });
};

export const listItineraryShares = async (itineraryId) => {
  return request(`/api/itineraries/${encodeURIComponent(itineraryId)}/shares`);
};

export const updateItineraryMemberRole = async (itineraryId, memberUserId, role) => {
  return request(
    `/api/itineraries/${encodeURIComponent(itineraryId)}/shares/members/${encodeURIComponent(memberUserId)}`,
    { method: 'PATCH', body: { role } }
  );
};

export const revokeItineraryMember = async (itineraryId, memberUserId) => {
  return request(
    `/api/itineraries/${encodeURIComponent(itineraryId)}/shares/members/${encodeURIComponent(memberUserId)}`,
    { method: 'DELETE' }
  );
};

export const revokeItineraryInvite = async (itineraryId, inviteId) => {
  return request(
    `/api/itineraries/${encodeURIComponent(itineraryId)}/shares/invites/${encodeURIComponent(inviteId)}`,
    { method: 'DELETE' }
  );
};

export const acceptItineraryInvite = async (token) => {
  clearUserSessionCaches();
  return request('/api/itineraries/invites/accept', {
    method: 'POST',
    body: { token },
  });
};

// Ephemeral, session-only guest itinerary store (zero DB persistence)
let _guestItinerarySession = { draft: null, undoStack: [] };

export const getGuestItinerarySession = () => ({
  draft: _guestItinerarySession.draft,
  undoStack: Array.isArray(_guestItinerarySession.undoStack) ? [..._guestItinerarySession.undoStack] : [],
});

export const setGuestItinerarySession = (draft, undoStack = []) => {
  _guestItinerarySession = {
    draft: draft || null,
    undoStack: Array.isArray(undoStack) ? undoStack.slice(-15) : [],
  };
};

export const clearGuestItinerarySession = () => {
  _guestItinerarySession = { draft: null, undoStack: [] };
};

export const generateGuestItinerary = async (params) => {
  return request('/api/itineraries/guest/generate', {
    method: 'POST',
    body: params,
    timeoutMs: WAKEUP_TIMEOUT_MS,
    maxRetries: 0,
  });
};

export const generateAuthenticatedItinerary = async (params) => {
  clearUserSessionCaches();
  return request('/api/itineraries/generate', {
    method: 'POST',
    body: params,
    timeoutMs: WAKEUP_TIMEOUT_MS,
    maxRetries: 0,
  });
};

export const previewGuestItineraryEdit = async (itineraryData, editPayload) => {
  return request('/api/itineraries/guest/edit/preview', {
    method: 'POST',
    body: { itinerary: itineraryData, ...editPayload },
    timeoutMs: WAKEUP_TIMEOUT_MS,
    maxRetries: 0,
  });
};

export const getSavedConversations = async () => {
  return request('/api/auth/saved-conversations');
};

export const getSavedConversation = async (conversationId) => {
  if (!conversationId) return null;
  return request(`/api/auth/saved-conversations/${encodeURIComponent(conversationId)}`);
};

export const saveConversation = async (title, messages, conversation_id = null, trip_request = null, itinerary = null) => {
  clearUserSessionCaches();
  const body = { title, messages };
  if (conversation_id) body.conversation_id = conversation_id;
  if (trip_request) body.trip_request = trip_request;
  if (itinerary) body.itinerary = itinerary;
  return request('/api/auth/save-conversation', {
    method: 'POST',
    body,
  });
};

export const deleteSavedConversation = async (conversationId) => {
  const cid = String(conversationId || '').trim();
  if (!cid) {
    throw new Error('Conversation identifier is required.');
  }
  clearUserSessionCaches();
  return request(`/api/auth/saved-conversation/${encodeURIComponent(cid)}`, {
    method: 'DELETE',
  });
};

export const deleteGuestChatHistory = async (sessionId) => {
  const sid = String(sessionId || '').trim();
  if (!sid) {
    throw new Error('Conversation session identifier is required.');
  }
  const guestTok = typeof getGuestSessionToken === 'function' ? await getGuestSessionToken(sid) : null;
  if (!guestTok) {
    return { status: 'local_only', session_id: sid };
  }
  try {
    const res = await request(`/api/chat/history/${encodeURIComponent(sid)}`, {
      method: 'DELETE',
      headers: {
        'X-Guest-Session-Token': guestTok,
      },
    });
    if (res?.status === 'success' || res?.already_absent === true) {
      if (typeof clearGuestSessionTokens === 'function') {
        await clearGuestSessionTokens(sid);
      }
    }
    return res;
  } catch (err) {
    if (err?.status === 404 && err?.data?.already_absent === true) {
      if (typeof clearGuestSessionTokens === 'function') {
        await clearGuestSessionTokens(sid);
      }
      return { status: 'success', already_absent: true, session_id: sid };
    }
    throw err;
  }
};

export const getSavedBookings = async () => {
  return request('/api/auth/saved-bookings');
};

export const saveBooking = async (bookingData) => {
  return request('/api/auth/save-booking', {
    method: 'POST',
    body: bookingData,
  });
};

export const fetchBookingPdf = async (bookingId) => {
  if (!bookingId || !String(bookingId).trim()) {
    throw new Error('Missing booking reference ID for PDF download.');
  }
  await initApiConfig();
  const token = await getAuthToken();
  if (!token) {
    const authErr = new Error('Authentication required to download your booking PDF pass. Please sign in.');
    authErr.status = 401;
    throw authErr;
  }
  const cleanId = encodeURIComponent(String(bookingId).trim());
  const url = `${activeBaseUrl}/api/yatra/booking/${cleanId}/pdf`;

  const response = await fetch(url, {
    method: 'GET',
    credentials: 'omit',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/pdf',
      'X-Client-Platform': 'android-react-native',
      'X-Requested-With': 'XMLHttpRequest',
    },
  });

  if (response.status === 401) {
    await invalidateSessionLocally('session_expired');
    const err = new Error('Your session expired. Please sign in again to download your PDF pass.');
    err.status = 401;
    err.authInvalidated = true;
    throw err;
  }

  if (!response.ok) {
    let detail = `Failed to download booking PDF (HTTP ${response.status}).`;
    try {
      const errJson = await response.json();
      detail = errJson?.detail?.message || errJson?.detail || detail;
    } catch {
      // keep default detail
    }
    const err = new Error(detail);
    err.status = response.status;
    throw err;
  }

  const arrayBuffer = await response.arrayBuffer();
  const { Buffer } = await import('buffer');
  const buf = Buffer.from(arrayBuffer);
  if (buf.length < 8 || buf.slice(0, 5).toString('ascii') !== '%PDF-') {
    throw new Error('Server did not return a valid PDF document.');
  }

  return {
    base64: buf.toString('base64'),
    byteLength: buf.length,
    filename: `Pilgrim_Pass_${String(bookingId).trim().replace(/[^\w-]/g, '')}.pdf`,
    contentType: 'application/pdf',
  };
};

export default {
  initApiConfig,
  subscribeAuthInvalidation,
  invalidateSessionLocally,
  DEFAULT_REQUEST_TIMEOUT_MS,
  WAKEUP_TIMEOUT_MS,
  CHAT_TIMEOUT_MS,
  setBackendUrl,
  getBackendUrl,
  isApiConfigured,
  getApiConfigError,
  getRuntimeApiUrl,
  setRuntimeApiUrl,
  getStoredAuthToken,
  checkHealth,
  checkReadiness,
  checkBackendHealth,
  sendChat,
  sendChatMessage,
  getChatHistory,
  getCachedChatHistory,
  fetchChatHistory,
  getTourism,
  getSightseeing,
  getCachedTourismSpots,
  fetchTourismSpots,
  getWeather,
  getCachedWeather,
  fetchWeather,
  getAccommodation,
  getCachedAccommodations,
  fetchAccommodations,
  searchYatra,
  getCachedTransportOptions,
  fetchTransportOptions,
  clearUserSessionCaches,
  clearCatalogCaches,
  generateItinerary,
  authorizePlan,
  authorizeBooking,
  confirmBooking,
  runRPA,
  triggerRpaBooking,
  requestOtp,
  verifyOtp,
  fetchPrivacyPolicy,
  recordPolicyConsent,
  deleteUserAccount,
  getAuthMe,
  setMobileAuthUserId,
  getMobileAuthUserId,
  logout,
  logoutUser,
  getSavedItineraries,
  saveItinerary,
  listItineraries,
  upsertItinerary,
  getItineraryDetail,
  deleteItineraryById,
  previewItineraryEdit,
  applyItineraryEdit,
  undoItineraryEdit,
  createItineraryInvite,
  listItineraryShares,
  updateItineraryMemberRole,
  revokeItineraryMember,
  revokeItineraryInvite,
  acceptItineraryInvite,
  generateGuestItinerary,
  generateAuthenticatedItinerary,
  previewGuestItineraryEdit,
  getGuestItinerarySession,
  setGuestItinerarySession,
  clearGuestItinerarySession,
  getSavedConversations,
  getSavedConversation,
  saveConversation,
  deleteSavedConversation,
  deleteGuestChatHistory,
  getSavedBookings,
  saveBooking,
  fetchBookingPdf,
  getMobileGuestSessionId,
  getCurrentGuestSessionIdSync,
  ensureActiveGuestIdentity,
  invalidateGuestSession,
  hydrateAuthAiConsent,
};

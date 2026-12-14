import axios from 'axios';
import { getLocalTodayIsoDate } from '../utils/bookingDates.js';
import { clearWebBookingDraft } from '../utils/bookingDraftStorage.js';
import {
  AI_DISCLOSURE_VERSION,
  clearAuthAiConsentRecord,
  clearGuestAiConsentRecord,
  clearInvalidAiConsentRecord,
  getLocalAiConsentToken,
  hasAcceptedCurrentAiDisclosure,
  setLocalAiDisclosureAck,
} from '../utils/privacyConfig.js';

// Standard production backend shared across Web and Android
export const DEFAULT_PRODUCTION_BACKEND = 'https://yatra-ai-smap.onrender.com';

// Resolve, normalize, and validate API_BASE_URL
export const normalizeApiUrl = (url) => {
  if (!url || typeof url !== 'string') return '';
  return url.trim().replace(/\/+$/, '');
};

export const DEFAULT_PRODUCTION_BACKEND_HOST = 'yatra-ai-smap.onrender.com';

/**
 * Validates whether a hostname satisfies the host security policy:
 * - Production (`isProd === true` and `!isDev`): ONLY approves the pinned production backend
 *   (`yatra-ai-smap.onrender.com`) and explicit build-time `allowedHosts`. Rejects wildcard
 *   `*.onrender.com`, `*.trycloudflare.com`, `*.hf.space`, loopback, trailing dots, and suffix lookalikes.
 * - Development (`isDev === true` and `!isProd`): allows localhost, 127.0.0.1, [::1], explicit
 *   `allowedHosts`, and verified dev tunnel/preview patterns.
 */
export const isApprovedHost = (hostname, { isDev = false, isProd = false, isStaging = false, allowedHosts = [] } = {}) => {
  if (!hostname || typeof hostname !== 'string') return false;
  const trimmed = hostname.trim();
  if (!trimmed || trimmed.endsWith('.') || trimmed.includes(':') && !trimmed.startsWith('[')) {
    return false;
  }
  const lower = trimmed.toLowerCase();
  if (lower.includes('*') || lower.includes('@') || /\s/.test(lower)) {
    return false;
  }

  // Exact explicit allowed hosts (never wildcard entries)
  const explicitSet = new Set();
  for (const host of allowedHosts) {
    if (host && typeof host === 'string' && !host.includes('*')) {
      const normalizedHost = host.trim().toLowerCase();
      if (!normalizedHost.endsWith('.') && !normalizedHost.includes('@') && !/\s/.test(normalizedHost)) {
        explicitSet.add(normalizedHost);
      }
    }
  }

  if (isStaging) {
    // Staging builds strictly isolate away from localhost/private networks and never fall back to production host
    if (
      lower === 'localhost' ||
      lower === '127.0.0.1' ||
      lower === '::1' ||
      lower === '[::1]' ||
      lower === '10.0.2.2' ||
      lower === DEFAULT_PRODUCTION_BACKEND_HOST
    ) {
      return false;
    }
    return explicitSet.has(lower);
  }

  if (isProd || !isDev) {
    // Reject loopback/private names in production even if accidentally passed in allowedHosts
    if (lower === 'localhost' || lower === '127.0.0.1' || lower === '::1' || lower === '[::1]' || lower === '10.0.2.2') {
      return false;
    }
    if (lower === DEFAULT_PRODUCTION_BACKEND_HOST) {
      return true;
    }
    return explicitSet.has(lower);
  }

  // Development mode allows local loopback addresses & explicit dev hosts/tunnels
  if (lower === 'localhost' || lower === '127.0.0.1' || lower === '::1' || lower === '[::1]') {
    return true;
  }

  if (explicitSet.has(lower)) {
    return true;
  }

  // Approved dev-only preview/tunnel patterns (never trusted in production)
  const quickTunnelRegex = /^[a-z0-9][a-z0-9-]{1,62}\.trycloudflare\.com$/;
  if (quickTunnelRegex.test(lower)) {
    return true;
  }

  const renderRegex = /^[a-z0-9][a-z0-9-]{1,62}\.onrender\.com$/;
  if (renderRegex.test(lower)) {
    return true;
  }

  const hfSpacesRegex = /^[a-z0-9][a-z0-9-]{1,62}\.hf\.space$/;
  if (hfSpacesRegex.test(lower)) {
    return true;
  }

  return false;
};

export const resolveApiConfig = (rawUrl, { isDev = false, isProd = false, isStaging = false, allowedHosts = [] } = {}) => {
  const normalized = normalizeApiUrl(rawUrl);
  const isStrictDeployed = isProd || isStaging;

  // 1. Explicit URL supplied
  if (normalized) {
    let parsed;
    try {
      parsed = new URL(normalized);
    } catch {
      return {
        baseUrl: '',
        isMisconfigured: true,
        errorMessage: `Malformed API URL: "${rawUrl}". Please provide a valid absolute URL (e.g. https://api.yatra.com).`,
      };
    }

    if (!parsed.protocol || !parsed.host) {
      return {
        baseUrl: '',
        isMisconfigured: true,
        errorMessage: `Malformed API URL: "${rawUrl}". Missing protocol or host.`,
      };
    }

    // Reject credentials in URL (e.g. https://user:pass@host)
    if (parsed.username || parsed.password) {
      return {
        baseUrl: '',
        isMisconfigured: true,
        errorMessage: `Credential-bearing API URLs are rejected for security: "${rawUrl}".`,
      };
    }

    // In production or staging, reject insecure HTTP URLs
    if (isStrictDeployed && parsed.protocol !== 'https:') {
      return {
        baseUrl: '',
        isMisconfigured: true,
        errorMessage: isStaging
          ? `Insecure backend URL rejected in staging: "${rawUrl}". Staging builds require a secure HTTPS URL.`
          : `Insecure backend URL rejected in production: "${rawUrl}". Production builds require a secure HTTPS URL.`,
      };
    }

    // In production or staging, reject unexpected non-443 ports and arbitrary unapproved PaaS/external hosts
    if (isStrictDeployed && parsed.port && parsed.port !== '443') {
      return {
        baseUrl: '',
        isMisconfigured: true,
        errorMessage: `Untrusted port "${parsed.port}" rejected for ${isStaging ? 'staging' : 'production'} backend URL: "${rawUrl}".`,
      };
    }

    if (isStrictDeployed && !isApprovedHost(parsed.hostname, { isDev, isProd, isStaging, allowedHosts })) {
      return {
        baseUrl: '',
        isMisconfigured: true,
        errorMessage: isStaging
          ? `Untrusted or forbidden staging backend origin rejected: "${parsed.hostname}". Staging builds permit only an explicit staging backend host (production fallback forbidden).`
          : `Untrusted backend origin rejected: "${parsed.hostname}". Production builds permit only the pinned official backend host (${DEFAULT_PRODUCTION_BACKEND_HOST}).`,
      };
    }

    if (isDev && !isStrictDeployed && !isApprovedHost(parsed.hostname, { isDev, isProd, isStaging, allowedHosts })) {
      return {
        baseUrl: '',
        isMisconfigured: true,
        errorMessage: `Untrusted development backend origin rejected: "${parsed.hostname}". Allowed origins are localhost, 127.0.0.1, or approved development tunnels.`,
      };
    }

    // Normalize to origin + port (strip path/query/hash to avoid route pollution)
    const cleanOrigin = `${parsed.protocol}//${parsed.host}`;

    return {
      baseUrl: cleanOrigin,
      isMisconfigured: false,
      errorMessage: '',
    };
  }

  // 2. Staging fail-closed: NEVER silently fall back to production or localhost
  if (isStaging) {
    return {
      baseUrl: '',
      isMisconfigured: true,
      errorMessage: 'Staging configuration error: explicit HTTPS VITE_API_URL is required in staging builds (production fallback forbidden).',
    };
  }

  // 3. Development default fallback
  if (isDev) {
    return {
      baseUrl: 'http://127.0.0.1:8000',
      isMisconfigured: false,
      errorMessage: '',
    };
  }

  // 4. Production default fallback (shared with Android)
  return {
    baseUrl: DEFAULT_PRODUCTION_BACKEND,
    isMisconfigured: false,
    errorMessage: '',
  };
};

/**
 * Inspects URL query parameter (?backend=... or ?api=...) safely.
 * Returns the validated candidate URL IF approved, or null.
 * NEVER activates or persists candidate automatically.
 * Automatically cleans untrusted/malicious params from the URL bar to prevent phishing.
 */
export const getBuildTimeProdHosts = ({ isStaging: stagingMode = isStaging } = {}) => {
  const hosts = [];
  const addHost = (raw) => {
    if (!raw || typeof raw !== 'string') return;
    try {
      const u = new URL(raw.trim());
      if (u.protocol === 'https:' && u.hostname) hosts.push(u.hostname.toLowerCase());
    } catch {
      // ignore invalid URL
    }
  };
  if (!stagingMode) {
    addHost(DEFAULT_PRODUCTION_BACKEND);
  }
  if (typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_URL) {
    addHost(import.meta.env.VITE_API_URL);
  }
  return Array.from(new Set(hosts));
};

export const getPendingProposedUrl = () => {
  if (typeof window === 'undefined' || !window.location || !window.location.search) {
    return null;
  }
  // In production builds, reject arbitrary ?backend= / ?api= URL overrides
  if (isProduction) {
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get('backend') || params.get('api')) {
        dismissPendingProposedUrl();
      }
    } catch {
      // ignore
    }
    return null;
  }
  try {
    const params = new URLSearchParams(window.location.search);
    const candidate = params.get('backend') || params.get('api');
    if (!candidate) return null;

    const config = resolveApiConfig(candidate, {
      isDev: isDevelopment,
      isProd: isProduction,
      allowedHosts: getBuildTimeProdHosts(),
    });

    if (config.isMisconfigured) {
      console.warn(`[Security] Untrusted backend URL parameter rejected: "${candidate}"`);
      dismissPendingProposedUrl();
      return null;
    }

    return config.baseUrl;
  } catch {
    return null;
  }
};

/**
 * Removes ?backend= or ?api= from the current window location without triggering a page reload.
 */
export const dismissPendingProposedUrl = () => {
  if (typeof window === 'undefined' || !window.location) return;
  try {
    const url = new URL(window.location.href);
    url.searchParams.delete('backend');
    url.searchParams.delete('api');
    window.history.replaceState({}, '', url.pathname + url.search + url.hash);
  } catch {
    // ignore
  }
};

/**
 * User explicitly confirms connection to proposed URL.
 */
export const confirmProposedUrl = (url) => {
  dismissPendingProposedUrl();
  setRuntimeApiUrl(url);
};

export const getRuntimeApiUrl = () => {
  const buildEnvUrl =
    typeof import.meta !== 'undefined' && import.meta.env ? import.meta.env.VITE_API_URL : '';

  // In production builds, ignore untrusted window/sessionStorage runtime overrides
  // unless they resolve to an approved build-time production host.
  if (typeof window !== 'undefined' && !isProduction) {
    // 1. Check window global override (e.g. dev config.js)
    if (window.__YATRA_API_URL__) {
      return window.__YATRA_API_URL__;
    }

    // 2. Check explicitly confirmed sessionStorage in development
    try {
      const stored = sessionStorage.getItem('yatra_runtime_api_url');
      if (stored) return stored;
    } catch {
      // ignore
    }
  } else if (typeof window !== 'undefined' && isProduction) {
    try {
      const stored = sessionStorage.getItem('yatra_runtime_api_url');
      if (stored) {
        const parsed = new URL(stored);
        if (getBuildTimeProdHosts().includes(parsed.hostname.toLowerCase())) {
          return stored;
        }
        sessionStorage.removeItem('yatra_runtime_api_url');
      }
    } catch {
      // ignore
    }
  }

  // 3. Fall back to Vite build-time environment variable
  return buildEnvUrl;
};

export const setRuntimeApiUrl = (url) => {
  if (typeof window !== 'undefined') {
    if (isProduction) {
      console.warn('[Security] Runtime API backend override is disabled in production builds.');
      return false;
    }
    // Switching or resetting backends MUST clear any active authentication tokens
    // to strictly prevent cross-origin token leakage across distinct backends
    setAuthToken(null);

    if (url) {
      const config = resolveApiConfig(url, {
        isDev: isDevelopment,
        isProd: isProduction,
        allowedHosts: getBuildTimeProdHosts(),
      });
      if (config.isMisconfigured) {
        console.error(`[Security] Cannot activate invalid or unapproved backend URL: ${config.errorMessage}`);
        return false;
      }
      sessionStorage.setItem('yatra_runtime_api_url', config.baseUrl);
    } else {
      sessionStorage.removeItem('yatra_runtime_api_url');
    }
    window.location.reload();
    return true;
  }
  return false;
};

export const isDevelopment = Boolean(typeof import.meta !== 'undefined' && import.meta.env && (import.meta.env.DEV || import.meta.env.MODE === 'development'));
export const isStaging = Boolean(
  typeof import.meta !== 'undefined' &&
    import.meta.env &&
    (String(import.meta.env.MODE || '').toLowerCase() === 'staging' ||
      String(import.meta.env.VITE_APP_ENV || '').toLowerCase() === 'staging')
);
export const isProduction = Boolean(typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.PROD && !isStaging);
const rawApiUrl = getRuntimeApiUrl();

const { baseUrl: resolvedBaseUrl, isMisconfigured: isApiMisconfigured, errorMessage: configErrorMessage } = resolveApiConfig(rawApiUrl, {
  isDev: isDevelopment,
  isProd: isProduction,
  isStaging,
  allowedHosts: getBuildTimeProdHosts({ isStaging }),
});

if (isApiMisconfigured) {
  console.error(`[Yatra AI Configuration Error] ${configErrorMessage}`);
}

export const getApiBaseUrl = () => resolvedBaseUrl;
export const getApiConfigError = () => configErrorMessage;
export const isApiConfigured = () => !isApiMisconfigured;

const client = axios.create({
  baseURL: resolvedBaseUrl || undefined,
  headers: {
    'Content-Type': 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
  },
  withCredentials: true,
  timeout: 45000, // 45s for LLM / tool chains
});

// Guest session capability store: single-copy localStorage (with sessionStorage fallback only if localStorage is unavailable).
// Residual XSS note: browser-readable storage cannot prevent same-origin XSS exfiltration; see Phase 8.8.180 audit notes.
const GUEST_TOKENS_STORAGE_KEY = 'yatra_guest_session_tokens';
const GUEST_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const MAX_GUEST_TOKEN_ENTRIES = 50;
const memoryGuestTokens = new Map();
let guestTokenSeqCounter = 0;

const getPrimaryGuestStorage = () => {
  if (typeof window === 'undefined') return null;
  return window.localStorage || window.sessionStorage || null;
};

const getReadableGuestStorages = () => {
  if (typeof window === 'undefined') return [];
  const list = [];
  if (window.sessionStorage) list.push(window.sessionStorage);
  if (window.localStorage) list.push(window.localStorage);
  return list;
};

const normalizeTokenEntry = (entry, nowMs, fallbackSeq = 0) => {
  if (typeof entry === 'string' && entry.trim()) {
    return {
      token: entry.trim(),
      expiresAt: nowMs + GUEST_SESSION_TTL_MS,
      updatedAt: nowMs,
      seq: fallbackSeq,
    };
  }
  if (entry && typeof entry === 'object' && typeof entry.token === 'string' && entry.token.trim()) {
    const exp = Number(entry.expiresAt);
    const expiresAt = Number.isFinite(exp) && exp > 0 ? exp : nowMs + GUEST_SESSION_TTL_MS;
    if (nowMs >= expiresAt) {
      return null; // expired
    }
    const upd = Number(entry.updatedAt);
    const updatedAt = Number.isFinite(upd) && upd > 0 ? upd : Math.max(0, expiresAt - GUEST_SESSION_TTL_MS);
    const seq = Number.isFinite(Number(entry.seq)) ? Number(entry.seq) : fallbackSeq;
    return { token: entry.token.trim(), expiresAt, updatedAt, seq };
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
    const norm = normalizeTokenEntry(val, nowMs, seqIdx++);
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
  // Preserve oldest->newest order in serialized map
  retained.sort((a, b) => -compareFreshnessDesc(a, b));

  const bounded = {};
  for (const [sid, norm] of retained) {
    bounded[sid] = norm;
  }
  return { bounded, wasPruned };
};

const readGuestTokenMap = ({ protectedSessionIds = [] } = {}) => {
  const nowMs = Date.now();
  const merged = {};
  let sawPrunedOrLegacy = false;
  for (const store of getReadableGuestStorages()) {
    try {
      const raw = store.getItem(GUEST_TOKENS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          let idx = 0;
          for (const [sid, val] of Object.entries(parsed)) {
            const norm = normalizeTokenEntry(val, nowMs, idx++);
            if (norm) {
              merged[sid] = norm;
              if (typeof val === 'string') sawPrunedOrLegacy = true;
            } else {
              sawPrunedOrLegacy = true;
            }
          }
        }
      }
    } catch {
      // ignore web storage parse errors
    }
  }
  for (const [sid, val] of Array.from(memoryGuestTokens.entries())) {
    const norm = normalizeTokenEntry(val, nowMs, 0);
    if (norm) {
      merged[sid] = norm;
    } else {
      memoryGuestTokens.delete(sid);
      sawPrunedOrLegacy = true;
    }
  }
  const activeSid = getActiveGuestSessionId();
  const { bounded, wasPruned } = enforceGuestTokenMapCap(merged, {
    nowMs,
    protectedSessionIds: [activeSid, ...(Array.isArray(protectedSessionIds) ? protectedSessionIds : [protectedSessionIds])],
  });
  memoryGuestTokens.clear();
  for (const [sid, norm] of Object.entries(bounded)) {
    memoryGuestTokens.set(sid, norm);
  }
  if (sawPrunedOrLegacy || wasPruned) {
    writeGuestTokenMap(bounded);
  }
  return bounded;
};

const writeGuestTokenMap = (map) => {
  const primary = getPrimaryGuestStorage();
  if (primary) {
    try {
      if (!map || Object.keys(map).length === 0) {
        primary.removeItem(GUEST_TOKENS_STORAGE_KEY);
      } else {
        primary.setItem(GUEST_TOKENS_STORAGE_KEY, JSON.stringify(map));
      }
    } catch {
      // ignore storage limits
    }
  }
  // Remove redundant duplicate copy from secondary storage (no credential duplication)
  if (typeof window !== 'undefined' && window.localStorage && window.sessionStorage && primary === window.localStorage) {
    try {
      window.sessionStorage.removeItem(GUEST_TOKENS_STORAGE_KEY);
    } catch {
      // ignore
    }
  }
};

const ACTIVE_GUEST_SID_STORAGE_KEY = 'yatra_active_guest_sid_v1';
let activeGuestSessionId = null;

export const getActiveGuestSessionId = () => {
  if (activeGuestSessionId) return activeGuestSessionId;
  if (typeof window !== 'undefined') {
    for (const store of [window.localStorage, window.sessionStorage].filter(Boolean)) {
      try {
        const s = store.getItem(ACTIVE_GUEST_SID_STORAGE_KEY);
        if (s && s.trim()) {
          activeGuestSessionId = s.trim();
          return activeGuestSessionId;
        }
      } catch {
        // ignore
      }
    }
  }
  return null;
};

const setActiveGuestSessionId = (sid) => {
  activeGuestSessionId = sid ? String(sid).trim() : null;
  const primary = getPrimaryGuestStorage();
  if (primary) {
    try {
      if (activeGuestSessionId) {
        primary.setItem(ACTIVE_GUEST_SID_STORAGE_KEY, activeGuestSessionId);
      } else {
        primary.removeItem(ACTIVE_GUEST_SID_STORAGE_KEY);
      }
    } catch {
      // ignore
    }
  }
  if (typeof window !== 'undefined' && window.localStorage && window.sessionStorage && primary === window.localStorage) {
    try {
      window.sessionStorage.removeItem(ACTIVE_GUEST_SID_STORAGE_KEY);
    } catch {
      // ignore
    }
  }
};

export const invalidateGuestSession = (sessionId = null) => {
  const targetSid = (sessionId || getActiveGuestSessionId() || '').trim();
  if (!targetSid) {
    setActiveGuestSessionId(null);
    return;
  }
  clearGuestSessionToken(targetSid);
  clearInvalidAiConsentRecord(`guest:${targetSid}`);
};

export const ensureGuestSession = async (preferredSessionId = null, { forceRefresh = false } = {}) => {
  const candidate = forceRefresh ? '' : (preferredSessionId || getActiveGuestSessionId() || '').trim();
  if (candidate) {
    const existingTok = getGuestSessionToken(candidate);
    if (existingTok) {
      setActiveGuestSessionId(candidate);
      return { session_id: candidate, guest_session_token: existingTok };
    }
  }
  let response;
  try {
    response = await client.post(
      '/api/auth/guest-session',
      candidate ? { session_id: candidate } : {}
    );
  } catch (err) {
    const status = err?.response?.status ?? err?.status;
    if (candidate && (status === 400 || status === 403 || status === 404)) {
      invalidateGuestSession(candidate);
      response = await client.post('/api/auth/guest-session', {});
    } else {
      throw err;
    }
  }
  const sid = response.data?.session_id;
  const tok = response.data?.guest_session_token;
  if (sid && tok) {
    setGuestSessionToken(sid, tok);
    setActiveGuestSessionId(sid);
  }
  return { session_id: sid || candidate || null, guest_session_token: tok || null };
};

export const ensureActiveGuestIdentity = () => ensureGuestSession();

export const getGuestSessionToken = (sessionId) => {
  if (!sessionId) return null;
  const sid = String(sessionId).trim();
  if (!sid) return null;
  const map = readGuestTokenMap();
  const entry = map[sid];
  return entry?.token || null;
};

export const setGuestSessionToken = (sessionId, token, expiresAt = null) => {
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
  const map = readGuestTokenMap({ protectedSessionIds: [sid] });
  delete map[sid];
  map[sid] = entry;
  const activeSid = getActiveGuestSessionId();
  const { bounded } = enforceGuestTokenMapCap(map, {
    nowMs,
    protectedSessionIds: [activeSid, sid],
  });
  memoryGuestTokens.clear();
  for (const [k, v] of Object.entries(bounded)) {
    memoryGuestTokens.set(k, v);
  }
  writeGuestTokenMap(bounded);
};

export const clearGuestSessionToken = (sessionId = null) => {
  if (!sessionId) {
    memoryGuestTokens.clear();
    setActiveGuestSessionId(null);
    for (const store of getReadableGuestStorages()) {
      try {
        store.removeItem(GUEST_TOKENS_STORAGE_KEY);
      } catch {
        // ignore
      }
    }
    return;
  }
  const sid = String(sessionId).trim();
  if (getActiveGuestSessionId() === sid) {
    setActiveGuestSessionId(null);
  }
  const map = readGuestTokenMap();
  memoryGuestTokens.delete(sid);
  if (sid in map) {
    delete map[sid];
    writeGuestTokenMap(map);
  }
};

// Guard against unconfigured production API calls and foreign origin credential dispatch
client.interceptors.request.use((config) => {
  if (isApiMisconfigured) {
    return Promise.reject(new Error(configErrorMessage));
  }

  // Verify request origin matches approved baseUrl before sending credentials
  if (currentToken && config.headers && resolvedBaseUrl) {
    try {
      const targetUrl = new URL(config.url || '', resolvedBaseUrl);
      const baseOrigin = new URL(resolvedBaseUrl).origin;
      if (targetUrl.origin !== baseOrigin) {
        // Drop Authorization header if request targets a different origin
        delete config.headers['Authorization'];
      }
    } catch {
      delete config.headers['Authorization'];
    }
  }

  const isAuthenticatedCaller = Boolean(currentToken || activeAuthUserId);

  // Attach guest session capability token header only for guest callers;
  // never leak guest identity headers on authenticated requests.
  let effectiveGuestSid = null;
  if (!isAuthenticatedCaller && config.headers) {
    let conversationSid = config.data?.session_id || config.params?.session_id || null;
    if (!conversationSid && typeof config.url === 'string') {
      const histMatch = config.url.match(/\/api\/chat\/history\/([^/?#]+)/);
      if (histMatch && histMatch[1]) {
        try {
          conversationSid = decodeURIComponent(histMatch[1]);
        } catch {
          conversationSid = histMatch[1];
        }
      } else if (
        config.url.includes('/api/itineraries/guest/') ||
        config.url.includes('/api/yatra') ||
        config.url.includes('/api/tourism') ||
        config.url.includes('/api/weather')
      ) {
        conversationSid = getActiveGuestSessionId();
      } else {
        const qIdx = config.url.indexOf('?');
        if (qIdx !== -1) {
          try {
            conversationSid = new URLSearchParams(config.url.slice(qIdx + 1)).get('session_id');
          } catch {
            // ignore
          }
        }
      }
    }
    const stableGuestSid = config.headers['X-Guest-Session-Id'] || getActiveGuestSessionId() || null;
    const stableGuestTok = stableGuestSid ? getGuestSessionToken(stableGuestSid) : null;
    const convGuestTok =
      conversationSid && conversationSid !== stableGuestSid
        ? getGuestSessionToken(conversationSid)
        : null;

    effectiveGuestSid = stableGuestSid && stableGuestTok ? stableGuestSid : (conversationSid || stableGuestSid);
    const effectiveGuestTok =
      stableGuestSid && stableGuestTok
        ? stableGuestTok
        : (effectiveGuestSid ? getGuestSessionToken(effectiveGuestSid) : null);

    if (!config.headers['X-Guest-Session-Token'] && effectiveGuestTok && effectiveGuestSid) {
      config.headers['X-Guest-Session-Token'] = effectiveGuestTok;
      if (!config.headers['X-Guest-Session-Id']) {
        config.headers['X-Guest-Session-Id'] = effectiveGuestSid;
      }
    }
    if (convGuestTok && !config.headers['X-Guest-Conversation-Token']) {
      config.headers['X-Guest-Conversation-Token'] = convGuestTok;
    }
  }

  if (config.headers && !config.headers['X-AI-Consent-Token']) {
    const effectiveScopeKey = isAuthenticatedCaller
      ? (activeAuthUserId ? `auth:${activeAuthUserId}` : 'auth')
      : (effectiveGuestSid ? `guest:${effectiveGuestSid}` : null);
    const aiTok = effectiveScopeKey ? getLocalAiConsentToken(effectiveScopeKey) : null;
    if (aiTok) {
      config.headers['X-AI-Consent-Token'] = aiTok;
    }
  }

  return config;
});

client.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error && error.response) {
      const resData = error.response.data;
      const detail = resData?.detail ?? null;
      const errorCode =
        (detail && typeof detail === 'object' ? detail.error_code : null) ||
        resData?.error_code ||
        null;
      const readableMsg =
        (detail && typeof detail === 'object' && typeof detail.message === 'string' && detail.message.trim()) ||
        (typeof detail === 'string' && detail.trim()) ||
        (typeof resData?.message === 'string' && resData.message.trim()) ||
        null;
      if (error.status === undefined) error.status = error.response.status;
      if (error.detail === undefined) error.detail = detail;
      if (error.errorCode === undefined && errorCode) error.errorCode = errorCode;
      if (readableMsg && (!error.message || error.message.startsWith('Request failed with status code'))) {
        error.message = readableMsg;
      }
    }
    return Promise.reject(error);
  }
);

// Manage session token strictly in memory (+ HttpOnly cookie on backend); NEVER store in localStorage (AUD-016)
const LEGACY_TOKEN_KEY = 'yatra_auth_token';
let currentToken = null;
let activeAuthUserId = null;
if (typeof window !== 'undefined' && window.localStorage) {
  try {
    // Actively purge any legacy localStorage auth token left by earlier builds
    window.localStorage.removeItem(LEGACY_TOKEN_KEY);
  } catch {
    // ignore storage errors
  }
}

export const setAuthUserContext = (userOrId = null) => {
  const nextUid =
    typeof userOrId === 'string'
      ? userOrId.trim() || null
      : String(userOrId?.user_id || '').trim() || null;
  activeAuthUserId = nextUid;
};

export const getAuthUserId = () => activeAuthUserId;

export const setAuthToken = (token, userOrId = undefined) => {
  const prevToken = currentToken;
  currentToken = token || null;
  clearGuestAiConsentRecord();
  if (userOrId !== undefined) {
    setAuthUserContext(userOrId);
  } else if (!currentToken) {
    if (prevToken || activeAuthUserId) {
      clearAuthAiConsentRecord();
    }
    activeAuthUserId = null;
  }
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.removeItem(LEGACY_TOKEN_KEY);
    } catch {
      // ignore
    }
  }
  if (currentToken) {
    client.defaults.headers.common['Authorization'] = `Bearer ${currentToken}`;
  } else {
    delete client.defaults.headers.common['Authorization'];
    clearAuthAiConsentRecord();
    clearWebBookingDraft(null, { clearAllScopes: true });
    clearGuestSessionToken();
    setActiveGuestSessionId(null);
  }
};

export const getAuthToken = () => currentToken;

// Centralized API Functions
export const streamChat = async (messageData, { onStart, onToken, onDone, onError, signal } = {}) => {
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
        conversation_language: messageData.conversation_language || null,
      };

  if (isApiMisconfigured) {
    const misconfigErr = new Error(configErrorMessage || 'Backend API is misconfigured.');
    if (onError) onError(misconfigErr);
    throw misconfigErr;
  }

  const resolvedBase = getApiBaseUrl();
  const baseUrl = resolvedBase ? resolvedBase.replace(/\/+$/, '') : '';
  const token = getAuthToken();
  const headers = {
    'Content-Type': 'application/json',
    'Accept': 'text/event-stream',
    'X-Requested-With': 'XMLHttpRequest',
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  const isAuthenticatedCaller = Boolean(token || activeAuthUserId);
  let consentScope = null;
  if (isAuthenticatedCaller) {
    consentScope = activeAuthUserId ? `auth:${activeAuthUserId}` : 'auth';
  } else {
    const stableGuestSid = getActiveGuestSessionId() || null;
    const convSid = payload.session_id || null;
    const stableGuestTok = stableGuestSid ? getGuestSessionToken(stableGuestSid) : null;
    const effectiveGuestSid = stableGuestSid && stableGuestTok ? stableGuestSid : (convSid || stableGuestSid);
    const effectiveGuestTok =
      stableGuestSid && stableGuestTok
        ? stableGuestTok
        : (effectiveGuestSid ? getGuestSessionToken(effectiveGuestSid) : null);
    if (effectiveGuestTok && effectiveGuestSid) {
      headers['X-Guest-Session-Token'] = effectiveGuestTok;
      headers['X-Guest-Session-Id'] = effectiveGuestSid;
    }
    const convTok = convSid && effectiveGuestSid && convSid !== effectiveGuestSid ? getGuestSessionToken(convSid) : null;
    if (convTok) {
      headers['X-Guest-Conversation-Token'] = convTok;
    }
    consentScope = effectiveGuestSid ? `guest:${effectiveGuestSid}` : null;
  }
  const aiTok = consentScope ? getLocalAiConsentToken(consentScope) : null;
  if (aiTok) {
    headers['X-AI-Consent-Token'] = aiTok;
  }

  try {
    const response = await fetch(`${baseUrl}/api/chat/stream`, {
      method: 'POST',
      headers,
      credentials: 'include',
      body: JSON.stringify(payload),
      signal,
    });

    if (!response.ok) {
      let errData = null;
      try {
        const rawErrText = typeof response.text === 'function' ? await response.text() : '';
        if (rawErrText) {
          try {
            errData = JSON.parse(rawErrText);
          } catch {
            errData = { detail: rawErrText };
          }
        } else if (typeof response.json === 'function') {
          errData = await response.json();
        }
      } catch {
        errData = null;
      }
      const detail = errData?.detail ?? errData ?? null;
      const errorCode =
        (detail && typeof detail === 'object' ? detail.error_code : null) ||
        errData?.error_code ||
        null;
      const readableMsg =
        (detail && typeof detail === 'object' && typeof detail.message === 'string' && detail.message.trim()) ||
        (typeof detail === 'string' && detail.trim()) ||
        (typeof errData?.message === 'string' && errData.message.trim()) ||
        `Streaming failed: HTTP ${response.status}`;
      const streamHttpErr = new Error(readableMsg);
      streamHttpErr.status = response.status;
      streamHttpErr.detail = detail;
      streamHttpErr.errorCode = errorCode;
      streamHttpErr.data = errData;
      streamHttpErr.response = { status: response.status, data: errData };
      throw streamHttpErr;
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    let finalResponse = null;

    const buildBackendStreamError = (event) => {
      const rawMsg =
        (typeof event?.error === 'string' && event.error.trim()) ||
        (typeof event?.error?.message === 'string' && event.error.message.trim()) ||
        (typeof event?.message === 'string' && event.message.trim()) ||
        '';
      const streamErr = new Error(rawMsg || 'An error occurred while streaming the response.');
      streamErr.isBackendStreamError = true;
      streamErr.hasLocalizedMessage = Boolean(rawMsg);
      streamErr.errorCategory = event?.error_category || event?.errorCategory || 'CHAT_STREAM_ERROR';
      streamErr.responseLanguage = event?.response_language || event?.responseLanguage || null;
      streamErr.correlationId = event?.correlation_id || event?.correlationId || null;
      streamErr.streamStatus = event?.status || 'ERROR';
      return streamErr;
    };

    const processSseLine = async (rawLine) => {
      const trimmed = String(rawLine || '').trim();
      if (!trimmed || !trimmed.startsWith('data:')) return false;
      const jsonStr = trimmed.slice(5).trim();
      let event = null;
      try {
        event = JSON.parse(jsonStr);
      } catch {
        return false; // Ignore partial JSON chunk until stream completes
      }
      if (!event || typeof event !== 'object') return false;

      if (event.type === 'error') {
        if (typeof reader?.cancel === 'function') {
          await reader.cancel().catch(() => {});
        }
        throw buildBackendStreamError(event);
      }
      if (event.type === 'start') {
        if (onStart) onStart(event);
      } else if (event.type === 'token') {
        if (onToken) onToken(event.content);
      } else if (event.type === 'done') {
        finalResponse = event.response || null;
        if (finalResponse?.session_id && finalResponse?.guest_session_token) {
          setGuestSessionToken(finalResponse.session_id, finalResponse.guest_session_token);
        }
        if (onDone) onDone(event.response);
        return true;
      }
      return false;
    };

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        await processSseLine(line);
      }
    }

    const remaining = `${buffer}${decoder.decode()}`.trim();
    if (remaining) {
      await processSseLine(remaining);
    }

    if (!finalResponse || typeof finalResponse !== 'object') {
      const incompleteErr = new Error('Streaming response ended unexpectedly before completion.');
      incompleteErr.code = 'INCOMPLETE_STREAM';
      throw incompleteErr;
    }

    return finalResponse;
  } catch (err) {
    if (onError) onError(err);
    throw err;
  }
};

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
        conversation_language: messageData.conversation_language || null,
      };

  const response = await client.post('/api/chat', payload);
  if (response.data?.session_id && response.data?.guest_session_token) {
    setGuestSessionToken(response.data.session_id, response.data.guest_session_token);
  }
  return response.data;
};

export const getChatHistory = async (sessionId) => {
  if (!sessionId) return { session_id: null, messages: [] };
  const isAuthenticatedCaller = Boolean(currentToken || activeAuthUserId);
  let headers;
  if (!isAuthenticatedCaller) {
    const guestTok = getGuestSessionToken(sessionId);
    if (guestTok) {
      headers = { 'X-Guest-Session-Token': guestTok };
    }
  }
  const response = await client.get(`/api/chat/history/${encodeURIComponent(sessionId)}`, { headers });
  return response.data;
};

export const searchYatra = async (searchData) => {
  const payload = typeof searchData === 'string'
    ? { message: searchData }
    : {
        message: searchData.message,
        session_id: searchData.session_id || null,
        current_request: searchData.current_request || null,
        current_itinerary: searchData.current_itinerary || null,
        last_itinerary_context: searchData.last_itinerary_context || null,
        pending_options: searchData.pending_options || null,
      };

  const response = await client.post('/api/yatra/', payload);
  if (!currentToken && !activeAuthUserId && response.data?.session_id && response.data?.guest_session_token) {
    setGuestSessionToken(response.data.session_id, response.data.guest_session_token);
  }
  return response.data;
};

export const getAccommodation = async (accommodationData) => {
  const payload = {
    check_in_date: accommodationData.check_in_date,
    category: accommodationData.category || null,
    min_rooms: accommodationData.min_rooms || 1,
  };

  const response = await client.post('/api/yatra/accommodation', payload);
  return response.data;
};

export const getSightseeing = async (category = null) => {
  const payload = {
    category: category || null,
  };

  const response = await client.post('/api/yatra/sightseeing', payload);
  return response.data;
};

export const generateItinerary = async (itineraryData) => {
  const payload = {
    option: itineraryData.option,
    hotel: itineraryData.hotel || null,
    hotel_nights: itineraryData.hotel_nights !== undefined ? itineraryData.hotel_nights : 2,
    sightseeing_places: itineraryData.sightseeing_places || [],
    request: itineraryData.request || null,
  };

  const response = await client.post('/api/yatra/itinerary', payload);
  return response.data;
};

export const confirmBooking = async (confirmData) => {
  const payload = {
    option: confirmData.option,
    pax: confirmData.pax || 1,
    user_name: confirmData.user_name || 'Guest-User',
    hotel: confirmData.hotel || null,
    hotel_nights: confirmData.hotel_nights !== undefined ? confirmData.hotel_nights : 2,
    sightseeing_places: confirmData.sightseeing_places || [],
    human_authorized: confirmData.human_authorized === true,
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
  };

  const response = await client.post('/api/yatra/confirm', payload);
  return response.data;
};

export const runRPA = async (rpaData) => {
  const payload = {
    user_name: rpaData.user_name || 'Guest-User',
    pax_count: rpaData.pax_count || 1,
    transport_text: rpaData.transport_text,
    slot_text: rpaData.slot_text,
    total_price: parseFloat(rpaData.total_price || 0),
    headless: rpaData.headless !== false,
    session_id: rpaData.session_id || null,
    plan_version: rpaData.plan_version || null,
    human_authorized: rpaData.human_authorized === true,
  };

  const response = await client.post('/api/yatra/rpa', payload);
  return response.data;
};

export const getTourism = async (query, lastPlace = null) => {
  const response = await client.post('/api/tourism/', {
    query,
    last_tourism_place: lastPlace,
  });
  return response.data;
};

export const getWeather = async (location = 'Katra', { forceRefresh = false } = {}) => {
  const body = forceRefresh ? { location, force_refresh: true } : { location };
  const response = await client.post('/api/weather/', body);
  return response.data;
};

export const authorizePlan = async (authData) => {
  const payload = {
    session_id: authData.session_id,
    plan_version: authData.plan_version,
    user_confirmation: authData.user_confirmation || 'Confirm booking',
  };

  const response = await client.post('/api/yatra/authorize', payload);
  return response.data;
};

export const checkHealth = async () => {
  const response = await client.get('/api/health');
  return response.data;
};

export const checkRPAAvailability = async (availabilityData = {}) => {
  const payload = {
    date: availabilityData.date || getLocalTodayIsoDate(),
    category: availabilityData.category || null,
    headless: availabilityData.headless !== false,
  };
  const response = await client.post('/api/yatra/rpa/availability', payload);
  return response.data;
};

// Week 8: User-Controlled Workflow API functions
export const startRPAWorkflow = async (workflowData) => {
  const payload = {
    session_id: workflowData.session_id,
    user_name: workflowData.user_name || 'Guest-Pilgrim',
    pax_count: workflowData.pax_count || 1,
    transport_text: workflowData.transport_text || 'Train',
    slot_text: workflowData.slot_text || 'Morning Darshan',
    total_price: parseFloat(workflowData.total_price || 0),
    checkpoint_mode: workflowData.checkpoint_mode || null,
    headless: workflowData.headless !== false,
    plan_version: workflowData.plan_version || null,
    human_authorized: workflowData.human_authorized === true,
  };
  const response = await client.post('/api/yatra/rpa/workflow/start', payload);
  return response.data;
};

export const getRPAWorkflowStatus = async (workflowId, sessionId) => {
  const guestTok = sessionId ? getGuestSessionToken(sessionId) : null;
  const headers = guestTok ? { 'X-Guest-Session-Token': guestTok } : undefined;
  const response = await client.get(
    `/api/yatra/rpa/workflow/${encodeURIComponent(workflowId)}?session_id=${encodeURIComponent(sessionId)}`,
    { headers }
  );
  return response.data;
};

export const resumeRPAWorkflow = async (resumeData) => {
  const payload = {
    session_id: resumeData.session_id,
    workflow_id: resumeData.workflow_id,
    user_confirmed_action: resumeData.user_confirmed_action === true,
    manual_input_value: resumeData.manual_input_value || null,
    simulate_manual_clearance: resumeData.simulate_manual_clearance === true,
    headless: resumeData.headless !== false,
  };
  const response = await client.post('/api/yatra/rpa/workflow/resume', payload);
  return response.data;
};

export const cancelRPAWorkflow = async (cancelData) => {
  const payload = {
    session_id: cancelData.session_id,
    workflow_id: cancelData.workflow_id,
    reason: cancelData.reason || 'Cancelled by user',
  };
  const response = await client.post('/api/yatra/rpa/workflow/cancel', payload);
  return response.data;
};

// ==============================================================================
// WEEK 9: OPTIONAL PASSWORDLESS EMAIL AUTHENTICATION & USER DATA APIs
// ==============================================================================

export const requestOtp = async (email) => {
  const response = await client.post('/api/auth/request-otp', { email });
  return response.data;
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
  const response = await client.post('/api/auth/verify-otp', payload);
  if (response.data && response.data.session_token) {
    setAuthToken(response.data.session_token, response.data.user?.user_id || null);
    await hydrateAuthAiConsent(response.data.user, response.data.ai_disclosure_consent, { fetchIfMissing: false });
  }
  return response.data;
};

export const fetchPrivacyPolicy = async () => {
  const headers = {};
  if (!currentToken && !activeAuthUserId) {
    const guestSid = getActiveGuestSessionId();
    const guestTok = guestSid ? getGuestSessionToken(guestSid) : null;
    if (guestSid && guestTok) {
      headers['X-Guest-Session-Id'] = guestSid;
      headers['X-Guest-Session-Token'] = guestTok;
    }
  }
  const response = await client.get('/api/auth/privacy-policy', { headers });
  return response.data;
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
      setLocalAiDisclosureAck(AI_DISCLOSURE_VERSION, null, {
        scopeKey: authScope,
        backendVerified: true,
      });
      return { hydrated: true, accepted: true, version: AI_DISCLOSURE_VERSION, scopeKey: authScope };
    }
    if (directStatus.accepted === false) {
      clearAuthAiConsentRecord(authScope);
      return { hydrated: true, accepted: false, scopeKey: authScope };
    }
  }

  if (!fetchIfMissing) {
    return { hydrated: false, accepted: hasAcceptedCurrentAiDisclosure(authScope), scopeKey: authScope };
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
      setLocalAiDisclosureAck(AI_DISCLOSURE_VERSION, null, {
        scopeKey: authScope,
        backendVerified: true,
      });
      return { hydrated: true, accepted: true, version: AI_DISCLOSURE_VERSION, scopeKey: authScope };
    }
    if (statusObj || (policy && 'latest_consent' in policy)) {
      clearAuthAiConsentRecord(authScope);
      return { hydrated: true, accepted: false, scopeKey: authScope };
    }
  } catch {
    // Non-fatal if /privacy-policy is unavailable or unmocked; keep existing valid scoped state
  }
  return { hydrated: false, accepted: hasAcceptedCurrentAiDisclosure(authScope), scopeKey: authScope };
};

export const recordPolicyConsent = async (consentPayload = {}) => {
  const payload = { ...consentPayload };
  const explicitUserId = payload.user_id || activeAuthUserId || null;
  if ('user_id' in payload) {
    delete payload.user_id;
  }
  const reqHeaders = {};
  const isAuthenticatedCaller = Boolean(currentToken || explicitUserId);
  if (!isAuthenticatedCaller && payload.ai_disclosure_accepted) {
    const preferredSid =
      payload.session_id ||
      getActiveGuestSessionId() ||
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
  let response;
  try {
    response = await client.post('/api/auth/consent', payload, { headers: reqHeaders });
  } catch (consentErr) {
    const status = consentErr?.response?.status ?? consentErr?.status;
    const errCode = consentErr?.response?.data?.detail?.error_code || consentErr?.errorCode;
    if (
      !isAuthenticatedCaller &&
      payload.ai_disclosure_accepted &&
      status === 403 &&
      (errCode === 'GUEST_SESSION_REQUIRED' || errCode === 'GUEST_SESSION_INVALID')
    ) {
      if (payload.session_id) {
        invalidateGuestSession(payload.session_id);
      }
      const freshGuest = await ensureGuestSession(null, { forceRefresh: true });
      if (!freshGuest?.session_id || !freshGuest?.guest_session_token) {
        throw consentErr;
      }
      payload.session_id = freshGuest.session_id;
      reqHeaders['X-Guest-Session-Id'] = freshGuest.session_id;
      reqHeaders['X-Guest-Session-Token'] = freshGuest.guest_session_token;
      response = await client.post('/api/auth/consent', payload, { headers: reqHeaders });
    } else {
      throw consentErr;
    }
  }
  const saved = response.data?.consent;
  if (!saved || response.data?.status === 'error') {
    throw new Error(response.data?.message || 'Unable to confirm AI disclosure consent persistence.');
  }
  const savedVersion = saved.ai_disclosure_version || AI_DISCLOSURE_VERSION;
  if (payload.ai_disclosure_accepted && savedVersion !== AI_DISCLOSURE_VERSION) {
    throw new Error('Server returned an outdated AI disclosure version.');
  }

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
      setLocalAiDisclosureAck(savedVersion, saved.ai_consent_token || null, {
        scopeKey: authScope,
      });
    } else {
      const resolvedSid = saved.session_id || payload.session_id || null;
      if (!saved.ai_consent_token || !resolvedSid || (payload.session_id && saved.session_id && saved.session_id !== payload.session_id)) {
        throw new Error('Guest AI disclosure consent did not return a valid session-bound token.');
      }
      setActiveGuestSessionId(resolvedSid);
      setLocalAiDisclosureAck(savedVersion, saved.ai_consent_token, {
        scopeKey: `guest:${resolvedSid}`,
      });
    }
  } else if (saved.ai_consent_token) {
    const resolvedSid = saved.session_id || payload.session_id || null;
    const scopeKey = isAuthenticatedCaller ? (activeAuthUserId ? `auth:${activeAuthUserId}` : 'auth') : (resolvedSid ? `guest:${resolvedSid}` : null);
    setLocalAiDisclosureAck(savedVersion, saved.ai_consent_token, { scopeKey });
  }
  return response.data;
};

export const deleteUserAccount = async ({
  confirmDeletion = true,
  confirmationPhrase = 'DELETE MY ACCOUNT',
} = {}) => {
  const response = await client.delete('/api/auth/account', {
    data: {
      confirm_deletion: confirmDeletion,
      confirmation_phrase: confirmationPhrase,
    },
  });
  setAuthToken(null);
  return response.data;
};

export const getAuthMe = async () => {
  const response = await client.get('/api/auth/me');
  if (response.data?.authenticated && response.data?.user?.user_id) {
    setAuthUserContext(response.data.user.user_id);
    await hydrateAuthAiConsent(response.data.user, response.data.ai_disclosure_consent, { fetchIfMissing: false });
  } else if (response.data && response.data.authenticated === false) {
    setAuthUserContext(null);
  }
  return response.data;
};

export const logout = async () => {
  try {
    const response = await client.post('/api/auth/logout');
    return response.data;
  } finally {
    setAuthToken(null);
  }
};

export const saveItinerary = async (title, itinerary, itineraryId = null, sourceKey = null) => {
  const payload = { title, itinerary };
  if (itineraryId) payload.itinerary_id = itineraryId;
  if (sourceKey) payload.source_key = sourceKey;
  const response = await client.post('/api/auth/save-itinerary', payload);
  return response.data;
};

export const getSavedItineraries = async () => {
  const response = await client.get('/api/auth/saved-itineraries');
  return response.data;
};

export const deleteSavedItinerary = async (itineraryId) => {
  const response = await client.delete(`/api/auth/saved-itinerary/${encodeURIComponent(itineraryId)}`);
  return response.data;
};

// Phase 8.8.58: Smart Itinerary Management, Partial Editing & Group Collaboration APIs
export const listItineraries = async () => {
  const response = await client.get('/api/itineraries');
  return response.data;
};

export const upsertItinerary = async ({ title, itinerary, itineraryId = null, sourceKey = null, expectedRevision = null }) => {
  const payload = { title, itinerary };
  if (itineraryId) payload.itinerary_id = itineraryId;
  if (sourceKey) payload.source_key = sourceKey;
  if (expectedRevision !== null && expectedRevision !== undefined) payload.expected_revision = expectedRevision;
  const response = await client.post('/api/itineraries', payload);
  return response.data;
};

export const getItineraryDetail = async (itineraryId) => {
  const response = await client.get(`/api/itineraries/${encodeURIComponent(itineraryId)}`);
  return response.data;
};

export const deleteItineraryById = async (itineraryId) => {
  const response = await client.delete(`/api/itineraries/${encodeURIComponent(itineraryId)}`);
  return response.data;
};

export const previewItineraryEdit = async (itineraryId, editPayload) => {
  const response = await client.post(`/api/itineraries/${encodeURIComponent(itineraryId)}/edit/preview`, editPayload);
  return response.data;
};

export const applyItineraryEdit = async (itineraryId, editPayload) => {
  const response = await client.post(`/api/itineraries/${encodeURIComponent(itineraryId)}/edit/apply`, editPayload);
  return response.data;
};

export const undoItineraryEdit = async (itineraryId, expectedRevision = null) => {
  const response = await client.post(`/api/itineraries/${encodeURIComponent(itineraryId)}/edit/undo`, {
    expected_revision: expectedRevision,
  });
  return response.data;
};

export const createItineraryInvite = async (
  itineraryId,
  { role = 'VIEWER', expiresInHours = 72, accessMode = 'COLLAB_INVITE' } = {}
) => {
  const response = await client.post(`/api/itineraries/${encodeURIComponent(itineraryId)}/shares`, {
    role,
    expires_in_hours: expiresInHours,
    access_mode: accessMode,
  });
  return response.data;
};

export const fetchPublicSharedItinerary = async (token) => {
  if (isApiMisconfigured) {
    throw new Error(configErrorMessage || 'Backend API is misconfigured.');
  }
  const cleanToken = String(token || '').trim();
  if (!cleanToken) {
    const err = new Error('Share token is required.');
    err.status = 400;
    throw err;
  }
  const baseUrl = resolvedBaseUrl ? resolvedBaseUrl.replace(/\/+$/, '') : '';
  const response = await axios.get(`${baseUrl}/api/itineraries/shared/${encodeURIComponent(cleanToken)}`, {
    headers: {
      'Accept': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
    },
    withCredentials: false,
    timeout: 25000,
  });
  return response.data;
};

export const listItineraryShares = async (itineraryId) => {
  const response = await client.get(`/api/itineraries/${encodeURIComponent(itineraryId)}/shares`);
  return response.data;
};

export const updateItineraryMemberRole = async (itineraryId, memberUserId, role) => {
  const response = await client.patch(
    `/api/itineraries/${encodeURIComponent(itineraryId)}/shares/members/${encodeURIComponent(memberUserId)}`,
    { role }
  );
  return response.data;
};

export const revokeItineraryMember = async (itineraryId, memberUserId) => {
  const response = await client.delete(
    `/api/itineraries/${encodeURIComponent(itineraryId)}/shares/members/${encodeURIComponent(memberUserId)}`
  );
  return response.data;
};

export const revokeItineraryInvite = async (itineraryId, inviteId) => {
  const response = await client.delete(
    `/api/itineraries/${encodeURIComponent(itineraryId)}/shares/invites/${encodeURIComponent(inviteId)}`
  );
  return response.data;
};

export const acceptItineraryInvite = async (token) => {
  const response = await client.post('/api/itineraries/invites/accept', { token });
  return response.data;
};

export const generateGuestItinerary = async (params) => {
  const response = await client.post('/api/itineraries/guest/generate', params);
  return response.data;
};

export const generateAuthenticatedItinerary = async (params) => {
  const response = await client.post('/api/itineraries/generate', params);
  return response.data;
};

export const previewGuestItineraryEdit = async (itineraryData, editPayload) => {
  const response = await client.post('/api/itineraries/guest/edit/preview', {
    itinerary: itineraryData,
    ...editPayload,
  });
  return response.data;
};

const CONVERSATION_SENSITIVE_KEY_PATTERN =
  /(token|guest_session_token|session_token|password|passwd|otp|secret|authorization|cookie|session_key|email|phone|mobile|aadhaar|pan)/i;

const sanitizeGuestConversationData = (value) => {
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeGuestConversationData(item));
  }
  if (!value || typeof value !== 'object') {
    return value;
  }
  const clean = {};
  for (const [k, v] of Object.entries(value)) {
    if (CONVERSATION_SENSITIVE_KEY_PATTERN.test(String(k))) continue;
    clean[k] = sanitizeGuestConversationData(v);
  }
  return clean;
};

export const getLocalGuestConversations = () => {
  try {
    const raw = localStorage.getItem('yatra_guest_conversations');
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.map((c) => sanitizeGuestConversationData(c)) : [];
  } catch {
    return [];
  }
};

export const saveLocalGuestConversation = (conv) => {
  try {
    if (!conv || !conv.conversation_id) return null;
    const list = getLocalGuestConversations();
    const idx = list.findIndex((c) => c.conversation_id === conv.conversation_id);
    const cleaned = sanitizeGuestConversationData(conv);
    const updated = {
      ...cleaned,
      updated_at: new Date().toISOString(),
      created_at: cleaned.created_at || (idx >= 0 ? list[idx].created_at : new Date().toISOString()),
    };
    if (idx >= 0) {
      list[idx] = updated;
    } else {
      list.unshift(updated);
    }
    localStorage.setItem('yatra_guest_conversations', JSON.stringify(list.slice(0, 20)));
    return updated;
  } catch {
    return null;
  }
};

export const deleteLocalGuestConversation = (convId) => {
  try {
    const list = getLocalGuestConversations().filter((c) => c.conversation_id !== convId);
    localStorage.setItem('yatra_guest_conversations', JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
};

export const clearLocalGuestConversations = () => {
  try {
    localStorage.removeItem('yatra_guest_conversations');
  } catch {}
};

export const saveConversation = async (title, messages, conversationId = null, tripRequest = null, itinerary = null) => {
  const payload = { title, messages };
  if (conversationId) payload.conversation_id = conversationId;
  if (tripRequest) payload.trip_request = tripRequest;
  if (itinerary) payload.itinerary = itinerary;
  const response = await client.post('/api/auth/save-conversation', payload);
  return response.data;
};

export const getSavedConversations = async () => {
  const response = await client.get('/api/auth/saved-conversations');
  return response.data;
};

export const getSavedConversation = async (conversationId) => {
  const response = await client.get(`/api/auth/saved-conversations/${encodeURIComponent(conversationId)}`);
  return response.data;
};

export const deleteGuestChatHistory = async (sessionId) => {
  const sid = String(sessionId || '').trim();
  if (!sid) {
    throw new Error('Conversation session identifier is required.');
  }
  const guestTok = getGuestSessionToken(sid);
  if (!guestTok) {
    return { status: 'local_only', session_id: sid };
  }
  try {
    const response = await client.delete(`/api/chat/history/${encodeURIComponent(sid)}`, {
      headers: {
        'X-Guest-Session-Token': guestTok,
      },
    });
    const data = response.data || {};
    if (data.status === 'success' || data.already_absent === true) {
      clearGuestSessionToken(sid);
    }
    return data;
  } catch (err) {
    if (err?.response?.status === 404 && err?.response?.data?.already_absent === true) {
      clearGuestSessionToken(sid);
      return { status: 'success', already_absent: true, session_id: sid };
    }
    throw err;
  }
};

export const deleteSavedConversation = async (conversationId) => {
  const response = await client.delete(`/api/auth/saved-conversation/${encodeURIComponent(conversationId)}`);
  return response.data;
};

export const getSavedBookings = async () => {
  const response = await client.get('/api/auth/saved-bookings');
  return response.data;
};

export const getSavedBooking = async (bookingId) => {
  const response = await client.get(`/api/auth/saved-bookings/${encodeURIComponent(bookingId)}`);
  return response.data;
};

export const saveBooking = async (bookingData) => {
  const response = await client.post('/api/auth/save-booking', bookingData);
  return response.data;
};

export const transferConversation = async (sessionId, title = null) => {
  const response = await client.post('/api/auth/transfer-conversation', { session_id: sessionId, title });
  return response.data;
};

export const transferTrip = async (sessionId, title = null) => {
  const response = await client.post('/api/auth/transfer-trip', { session_id: sessionId, title });
  return response.data;
};

export const transferBooking = async (bookingId, sessionId = null) => {
  const response = await client.post('/api/auth/transfer-booking', { booking_id: bookingId, session_id: sessionId });
  return response.data;
};

export const getUserProfile = async () => {
  const response = await client.get('/api/auth/profile');
  return response.data;
};

/**
 * Downloads the authentic pilgrim pass PDF generated on the backend.
 * Returns Blob of application/pdf bytes.
 * Requires authenticated session token for non-test bookings.
 */
export const fetchBookingPdf = async (bookingId) => {
  if (!bookingId) {
    throw new Error('Missing booking_id for PDF download');
  }
  const cleanId = encodeURIComponent(String(bookingId).trim());
  const response = await client.get(`/api/yatra/booking/${cleanId}/pdf`, {
    headers: {
      'X-Requested-With': 'XMLHttpRequest',
    },
    responseType: 'blob',
    timeout: 15000,
  });
  return response.data;
};

export default {
  sendChat,
  streamChat,
  searchYatra,
  getAccommodation,
  getSightseeing,
  generateItinerary,
  authorizePlan,
  confirmBooking,
  runRPA,
  checkRPAAvailability,
  startRPAWorkflow,
  getRPAWorkflowStatus,
  resumeRPAWorkflow,
  cancelRPAWorkflow,
  getTourism,
  getWeather,
  checkHealth,
  requestOtp,
  verifyOtp,
  fetchPrivacyPolicy,
  recordPolicyConsent,
  deleteUserAccount,
  getAuthMe,
  logout,
  saveItinerary,
  getSavedItineraries,
  deleteSavedItinerary,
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
  saveConversation,
  getSavedConversations,
  getSavedConversation,
  deleteSavedConversation,
  deleteGuestChatHistory,
  getLocalGuestConversations,
  saveLocalGuestConversation,
  deleteLocalGuestConversation,
  clearLocalGuestConversations,
  getSavedBookings,
  getSavedBooking,
  saveBooking,
  transferConversation,
  transferTrip,
  transferBooking,
  getUserProfile,
  fetchBookingPdf,
  setAuthToken,
  getAuthToken,
  setAuthUserContext,
  getAuthUserId,
  getActiveGuestSessionId,
  ensureActiveGuestIdentity,
  invalidateGuestSession,
  hydrateAuthAiConsent,
};

export { client };


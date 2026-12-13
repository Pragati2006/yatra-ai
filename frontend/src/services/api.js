import axios from 'axios';
import { getLocalTodayIsoDate } from '../utils/bookingDates.js';
import { clearWebBookingDraft } from '../utils/bookingDraftStorage.js';
import {
  AI_DISCLOSURE_VERSION,
  clearGuestAiConsentRecord,
  getLocalAiConsentToken,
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

// Guest session capability store (tab-scoped sessionStorage; never logged or put in URLs)
const GUEST_TOKENS_STORAGE_KEY = 'yatra_guest_session_tokens';
const memoryGuestTokens = new Map();

const readGuestTokenMap = () => {
  const merged = {};
  if (typeof window !== 'undefined' && window.sessionStorage) {
    try {
      const raw = window.sessionStorage.getItem(GUEST_TOKENS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          Object.assign(merged, parsed);
        }
      }
    } catch {
      // ignore sessionStorage parse errors
    }
  }
  for (const [sid, tok] of memoryGuestTokens.entries()) {
    merged[sid] = tok;
  }
  return merged;
};

const ACTIVE_GUEST_SID_STORAGE_KEY = 'yatra_active_guest_sid_v1';
let activeGuestSessionId = null;

const getActiveGuestSessionId = () => {
  if (activeGuestSessionId) return activeGuestSessionId;
  if (typeof window !== 'undefined' && window.sessionStorage) {
    try {
      const s = window.sessionStorage.getItem(ACTIVE_GUEST_SID_STORAGE_KEY);
      if (s && s.trim()) {
        activeGuestSessionId = s.trim();
        return activeGuestSessionId;
      }
    } catch {
      // ignore
    }
  }
  return null;
};

const setActiveGuestSessionId = (sid) => {
  activeGuestSessionId = sid ? String(sid).trim() : null;
  if (typeof window !== 'undefined' && window.sessionStorage) {
    try {
      if (activeGuestSessionId) {
        window.sessionStorage.setItem(ACTIVE_GUEST_SID_STORAGE_KEY, activeGuestSessionId);
      } else {
        window.sessionStorage.removeItem(ACTIVE_GUEST_SID_STORAGE_KEY);
      }
    } catch {
      // ignore
    }
  }
};

export const ensureGuestSession = async (preferredSessionId = null) => {
  const candidate = (preferredSessionId || getActiveGuestSessionId() || '').trim();
  if (candidate) {
    const existingTok = getGuestSessionToken(candidate);
    if (existingTok) {
      setActiveGuestSessionId(candidate);
      return { session_id: candidate, guest_session_token: existingTok };
    }
  }
  const response = await client.post(
    '/api/auth/guest-session',
    candidate ? { session_id: candidate } : {}
  );
  const sid = response.data?.session_id;
  const tok = response.data?.guest_session_token;
  if (sid && tok) {
    setGuestSessionToken(sid, tok);
    setActiveGuestSessionId(sid);
  }
  return { session_id: sid || candidate || null, guest_session_token: tok || null };
};

export const getGuestSessionToken = (sessionId) => {
  if (!sessionId) return null;
  const sid = String(sessionId).trim();
  if (!sid) return null;
  const map = readGuestTokenMap();
  return map[sid] || null;
};

export const setGuestSessionToken = (sessionId, token) => {
  if (!sessionId || !token) return;
  const sid = String(sessionId).trim();
  const tok = String(token).trim();
  if (!sid || !tok) return;
  memoryGuestTokens.set(sid, tok);
  if (typeof window !== 'undefined' && window.sessionStorage) {
    try {
      const map = readGuestTokenMap();
      map[sid] = tok;
      window.sessionStorage.setItem(GUEST_TOKENS_STORAGE_KEY, JSON.stringify(map));
    } catch {
      // ignore storage limits
    }
  }
};

export const clearGuestSessionToken = (sessionId = null) => {
  if (!sessionId) {
    memoryGuestTokens.clear();
    if (typeof window !== 'undefined' && window.sessionStorage) {
      try {
        window.sessionStorage.removeItem(GUEST_TOKENS_STORAGE_KEY);
      } catch {
        // ignore
      }
    }
    return;
  }
  const sid = String(sessionId).trim();
  memoryGuestTokens.delete(sid);
  if (typeof window !== 'undefined' && window.sessionStorage) {
    try {
      const map = readGuestTokenMap();
      delete map[sid];
      window.sessionStorage.setItem(GUEST_TOKENS_STORAGE_KEY, JSON.stringify(map));
    } catch {
      // ignore
    }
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

  // Attach guest session capability token header for matching session_id when available
  let resolvedGuestSid = config.data?.session_id || config.params?.session_id || config.headers?.['X-Guest-Session-Id'] || null;
  if (config.headers && !config.headers['X-Guest-Session-Token']) {
    if (!resolvedGuestSid && typeof config.url === 'string') {
      const histMatch = config.url.match(/\/api\/chat\/history\/([^/?#]+)/);
      if (histMatch && histMatch[1]) {
        try {
          resolvedGuestSid = decodeURIComponent(histMatch[1]);
        } catch {
          resolvedGuestSid = histMatch[1];
        }
      } else if (config.url.includes('/api/itineraries/guest/')) {
        resolvedGuestSid = getActiveGuestSessionId();
      } else {
        const qIdx = config.url.indexOf('?');
        if (qIdx !== -1) {
          try {
            resolvedGuestSid = new URLSearchParams(config.url.slice(qIdx + 1)).get('session_id');
          } catch {
            // ignore
          }
        }
      }
    }
    const guestTok = resolvedGuestSid ? getGuestSessionToken(resolvedGuestSid) : null;
    if (guestTok) {
      config.headers['X-Guest-Session-Token'] = guestTok;
      if (!config.headers['X-Guest-Session-Id']) {
        config.headers['X-Guest-Session-Id'] = resolvedGuestSid;
      }
    }
  }

  if (config.headers && !config.headers['X-AI-Consent-Token']) {
    const scopeKey = currentToken ? 'auth' : (resolvedGuestSid ? `guest:${resolvedGuestSid}` : null);
    const aiTok = getLocalAiConsentToken(scopeKey);
    if (aiTok) {
      config.headers['X-AI-Consent-Token'] = aiTok;
    }
  }

  return config;
});

// Manage session token strictly in memory (+ HttpOnly cookie on backend); NEVER store in localStorage (AUD-016)
const LEGACY_TOKEN_KEY = 'yatra_auth_token';
let currentToken = null;
if (typeof window !== 'undefined' && window.localStorage) {
  try {
    // Actively purge any legacy localStorage auth token left by earlier builds
    window.localStorage.removeItem(LEGACY_TOKEN_KEY);
  } catch {
    // ignore storage errors
  }
}

export const setAuthToken = (token) => {
  currentToken = token || null;
  clearGuestAiConsentRecord();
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
  const guestTok = payload.session_id ? getGuestSessionToken(payload.session_id) : null;
  if (guestTok) {
    headers['X-Guest-Session-Token'] = guestTok;
    headers['X-Guest-Session-Id'] = payload.session_id;
  }
  const consentScope = token ? 'auth' : (payload.session_id ? `guest:${payload.session_id}` : null);
  const aiTok = getLocalAiConsentToken(consentScope);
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
      throw new Error(`Streaming failed: HTTP ${response.status}`);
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
  const guestTok = getGuestSessionToken(sessionId);
  const headers = guestTok ? { 'X-Guest-Session-Token': guestTok } : undefined;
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
    setAuthToken(response.data.session_token);
  }
  return response.data;
};

export const fetchPrivacyPolicy = async () => {
  const headers = {};
  if (!currentToken) {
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

export const recordPolicyConsent = async (consentPayload = {}) => {
  const payload = { ...consentPayload };
  const reqHeaders = {};
  if (!currentToken && payload.ai_disclosure_accepted) {
    try {
      const preferredSid =
        payload.session_id ||
        (payload.subject_key && payload.subject_key !== 'guest' ? payload.subject_key : null);
      const guestSess = await ensureGuestSession(preferredSid);
      if (guestSess?.session_id) {
        payload.session_id = guestSess.session_id;
        reqHeaders['X-Guest-Session-Id'] = guestSess.session_id;
      }
      if (guestSess?.guest_session_token) {
        reqHeaders['X-Guest-Session-Token'] = guestSess.guest_session_token;
      }
    } catch {
      // ignore if offline; server enforces session-bound consent when reachable
    }
  }
  const response = await client.post('/api/auth/consent', payload, { headers: reqHeaders });
  const saved = response.data?.consent;
  if (saved?.ai_consent_token) {
    const resolvedSid = saved.session_id || payload.session_id || null;
    const scopeKey = currentToken ? 'auth' : (resolvedSid ? `guest:${resolvedSid}` : null);
    setLocalAiDisclosureAck(
      saved.ai_disclosure_version || AI_DISCLOSURE_VERSION,
      saved.ai_consent_token,
      { scopeKey }
    );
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
};


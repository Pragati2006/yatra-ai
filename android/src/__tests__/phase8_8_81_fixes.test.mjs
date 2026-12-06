/**
 * android/src/__tests__/phase8_8_81_fixes.test.mjs
 * Targeted regression suite for Phase 8.8.81 Android fixes:
 * - BUG-80-01: Startup initApiConfig hydration & active URL consistency
 * - BUG-80-02: Post-auth guest itinerary resume error preservation, retry & dedup
 * - BUG-80-03: Centralized 401/expired token cleanup across auth screens
 * - RISK-80-03: Render cold-start timeouts, safe idempotent GET retries & non-retryable POSTs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { registerHooks } from 'node:module';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..', '..');
const SRC_DIR = path.resolve(__dirname, '..');

// Shared mutable mock storage backing virtual expo-constants + ../utils/storage modules
const mockStorageState = {
  authToken: null,
  storedUser: null,
  backendUrl: null,
  clearTokenCalls: 0,
  removeUserCalls: 0,
};

globalThis.__TEST_ANDROID_MOCK__ = mockStorageState;

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'expo-constants') {
      return { shortCircuit: true, url: 'mock://expo-constants' };
    }
    if (specifier === '../utils/storage' && context.parentURL?.includes('/services/api.js')) {
      return { shortCircuit: true, url: 'mock://android-storage' };
    }
    if (specifier === '@react-native-async-storage/async-storage') {
      return { shortCircuit: true, url: 'mock://async-storage' };
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url === 'mock://expo-constants') {
      return {
        shortCircuit: true,
        format: 'module',
        source: 'export default { expoConfig: { extra: {} } };',
      };
    }
    if (url === 'mock://async-storage') {
      return {
        shortCircuit: true,
        format: 'module',
        source: 'export default { getItem: async () => null, setItem: async () => {}, removeItem: async () => {}, multiRemove: async () => {} };',
      };
    }
    if (url === 'mock://android-storage') {
      return {
        shortCircuit: true,
        format: 'module',
        source: `
          const st = () => globalThis.__TEST_ANDROID_MOCK__;
          export const getAuthToken = async () => st().authToken;
          export const saveAuthToken = async (t) => { st().authToken = t; };
          export const clearAuthToken = async () => { st().clearTokenCalls += 1; st().authToken = null; };
          export const getGuestSessionToken = async () => null;
          export const saveGuestSessionToken = async () => {};
          export const clearGuestSessionTokens = async () => {};
          export const getStoredUser = async () => st().storedUser;
          export const setStoredUser = async (u) => { st().storedUser = u; };
          export const removeStoredUser = async () => { st().removeUserCalls += 1; st().storedUser = null; };
          export const getStoredBackendUrl = async () => st().backendUrl;
          export const setStoredBackendUrl = async (u) => { st().backendUrl = u; };
        `,
      };
    }
    return nextLoad(url, context);
  },
});

let importNonce = 0;
async function loadFreshApiModule() {
  importNonce += 1;
  const apiUrl = new URL(`../services/api.js?v=${importNonce}`, import.meta.url).href;
  return import(apiUrl);
}

function resetStorage({ authToken = null, storedUser = null, backendUrl = null } = {}) {
  mockStorageState.authToken = authToken;
  mockStorageState.storedUser = storedUser;
  mockStorageState.backendUrl = backendUrl;
  mockStorageState.clearTokenCalls = 0;
  mockStorageState.removeUserCalls = 0;
}

// ==============================================================================
// 1. BUG-80-01: Startup URL Hydration & Live Runtime Config Consistency
// ==============================================================================

test('BUG-80-01: First install (no stored URL) initializes to default backend without throwing', async () => {
  resetStorage();
  const api = await loadFreshApiModule();
  const res = await api.initApiConfig();
  assert.equal(res.ok, true);
  assert.equal(res.baseUrl, api.getInitialDefaultBackend());
  assert.equal(await api.getRuntimeApiUrl(), api.getInitialDefaultBackend());
});

test('BUG-80-01: Restart with saved custom URL restores custom URL before first request & matches getRuntimeApiUrl()', async () => {
  resetStorage({ backendUrl: 'http://192.168.1.42:8000' });
  const api = await loadFreshApiModule();

  const seenUrls = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    seenUrls.push(url);
    return new Response(JSON.stringify({ status: 'ok' }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };

  try {
    // Even if checkHealth fires before explicit initApiConfig() completes, request() awaits initApiConfig()
    await api.checkHealth();
    assert.equal(seenUrls[0], 'http://192.168.1.42:8000/api/health');
    assert.equal(await api.getRuntimeApiUrl(), 'http://192.168.1.42:8000');
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('BUG-80-01: Invalid/untrusted stored URL falls back safely to default backend', async () => {
  resetStorage({ backendUrl: 'https://evil-untrusted-host.example.org' });
  const api = await loadFreshApiModule();
  const res = await api.initApiConfig();
  assert.equal(res.ok, true);
  assert.equal(res.baseUrl, api.getInitialDefaultBackend());
  assert.equal(await api.getRuntimeApiUrl(), api.getInitialDefaultBackend());
});

test('BUG-80-01: Live URL switch via setBackendUrl updates active & stored URL and clears old tokens', async () => {
  resetStorage({ authToken: 'old-token', storedUser: { email: 'a@b.com' }, backendUrl: null });
  const api = await loadFreshApiModule();
  let invalidatedCount = 0;
  api.subscribeAuthInvalidation(() => { invalidatedCount += 1; });

  const switchRes = await api.setBackendUrl('https://demo-tunnel.trycloudflare.com');
  assert.equal(switchRes.ok, true);
  assert.equal(switchRes.baseUrl, 'https://demo-tunnel.trycloudflare.com');
  assert.equal(await api.getRuntimeApiUrl(), 'https://demo-tunnel.trycloudflare.com');
  assert.equal(mockStorageState.backendUrl, 'https://demo-tunnel.trycloudflare.com');
  assert.equal(mockStorageState.authToken, null);
  assert.equal(mockStorageState.storedUser, null);
  assert.equal(invalidatedCount, 1);
});

test('BUG-80-01: App.js triggers non-blocking startup initApiConfig() hydration', () => {
  const appCode = fs.readFileSync(path.join(ROOT_DIR, 'App.js'), 'utf8');
  assert.ok(appCode.includes('initApiConfig'));
  assert.ok(appCode.includes('useEffect'));
});

// ==============================================================================
// 2. BUG-80-03: Centralized Expired/Invalid Token Cleanup & Auth Screens
// ==============================================================================

test('BUG-80-03: Valid token stays intact across requests and /api/auth/me check', async () => {
  resetStorage({ authToken: 'valid-tok-123', storedUser: { email: 'devotee@example.com' } });
  const api = await loadFreshApiModule();
  let invalidated = false;
  api.subscribeAuthInvalidation(() => { invalidated = true; });

  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    assert.equal(opts.headers.Authorization, 'Bearer valid-tok-123');
    return new Response(JSON.stringify({ authenticated: true, user: { email: 'devotee@example.com' } }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };
  try {
    const me = await api.getAuthMe();
    assert.equal(me.authenticated, true);
    assert.equal(mockStorageState.authToken, 'valid-tok-123');
    assert.deepEqual(mockStorageState.storedUser, { email: 'devotee@example.com' });
    assert.equal(invalidated, false);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('BUG-80-03: Expired token hitting protected route (401) clears token, stored user, and notifies listeners', async () => {
  resetStorage({ authToken: 'expired-tok', storedUser: { email: 'old@example.com' } });
  const api = await loadFreshApiModule();
  const reasons = [];
  api.subscribeAuthInvalidation((r) => reasons.push(r));

  const origFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(JSON.stringify({ detail: 'Session expired' }), {
      status: 401,
      headers: { 'content-type': 'application/json' },
    });
  try {
    await assert.rejects(() => api.listItineraries(), (err) => err.status === 401 && err.authInvalidated === true);
    assert.equal(mockStorageState.authToken, null);
    assert.equal(mockStorageState.storedUser, null);
    assert.deepEqual(reasons, ['unauthorized_401']);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('BUG-80-03: /api/auth/me returning authenticated=false with stale token clears stale local session', async () => {
  resetStorage({ authToken: 'stale-tok', storedUser: { email: 'stale@example.com' } });
  const api = await loadFreshApiModule();
  const reasons = [];
  api.subscribeAuthInvalidation((r) => reasons.push(r));

  const origFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(JSON.stringify({ status: 'guest', authenticated: false, user: null }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  try {
    const me = await api.getAuthMe();
    assert.equal(me.authenticated, false);
    assert.equal(mockStorageState.authToken, null);
    assert.equal(mockStorageState.storedUser, null);
    assert.deepEqual(reasons, ['session_expired']);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('BUG-80-03: Guest 401 without token or OTP verification 401 never wipes valid tokens/state incorrectly', async () => {
  // 1) Guest without token hits protected route -> 401 -> no clear calls, no listener fire
  resetStorage({ authToken: null, storedUser: null });
  const api = await loadFreshApiModule();
  let notified = 0;
  api.subscribeAuthInvalidation(() => { notified += 1; });

  const origFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(JSON.stringify({ detail: 'Authentication required' }), {
      status: 401,
      headers: { 'content-type': 'application/json' },
    });
  try {
    await assert.rejects(() => api.listItineraries(), (err) => err.status === 401);
    assert.equal(mockStorageState.clearTokenCalls, 0);
    assert.equal(mockStorageState.removeUserCalls, 0);
    assert.equal(notified, 0);
  } finally {
    globalThis.fetch = origFetch;
  }

  // 2) Wrong OTP code on verifyOtp -> 401 -> never triggers session invalidation
  resetStorage({ authToken: 'existing-valid-tok', storedUser: { email: 'ok@example.com' } });
  const origFetch2 = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(JSON.stringify({ detail: { error_code: 'INCORRECT_CODE', message: 'Wrong OTP' } }), {
      status: 401,
      headers: { 'content-type': 'application/json' },
    });
  try {
    await assert.rejects(() => api.verifyOtp('user@example.com', '000000'), (err) => err.status === 401);
    assert.equal(mockStorageState.authToken, 'existing-valid-tok');
    assert.equal(notified, 0);
  } finally {
    globalThis.fetch = origFetch2;
  }
});

test('BUG-80-03: Transient network error does NOT wipe valid auth token or profile', async () => {
  resetStorage({ authToken: 'good-tok', storedUser: { email: 'pilgrim@example.com' } });
  const api = await loadFreshApiModule();
  let notified = 0;
  api.subscribeAuthInvalidation(() => { notified += 1; });

  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new TypeError('Network request failed');
  };
  try {
    await assert.rejects(() => api.getAuthMe(), /Network request failed/);
    assert.equal(mockStorageState.authToken, 'good-tok');
    assert.deepEqual(mockStorageState.storedUser, { email: 'pilgrim@example.com' });
    assert.equal(notified, 0);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('BUG-80-03: AuthScreen, ChatScreen, and ItinerariesScreen wire getAuthMe & subscribeAuthInvalidation', () => {
  const authCode = fs.readFileSync(path.join(SRC_DIR, 'screens', 'AuthScreen.jsx'), 'utf8');
  const chatCode = fs.readFileSync(path.join(SRC_DIR, 'screens', 'ChatScreen.jsx'), 'utf8');
  const itinsCode = fs.readFileSync(path.join(SRC_DIR, 'screens', 'ItinerariesScreen.jsx'), 'utf8');

  assert.ok(authCode.includes('getAuthMe') && authCode.includes('subscribeAuthInvalidation'));
  assert.ok(chatCode.includes('getAuthMe') && chatCode.includes('subscribeAuthInvalidation'));
  assert.ok(itinsCode.includes('getAuthMe') && itinsCode.includes('subscribeAuthInvalidation'));
});

// ==============================================================================
// 3. BUG-80-02: Post-Login Guest Save/Share Resume Failure Handling & Deduplication
// ==============================================================================

test('BUG-80-02: ItineraryScreen preserves draft, supports Retry/Cancel without silent swallows or duplicate writes', () => {
  const code = fs.readFileSync(path.join(SRC_DIR, 'screens', 'ItineraryScreen.jsx'), 'utf8');
  const authCode = fs.readFileSync(path.join(SRC_DIR, 'screens', 'AuthScreen.jsx'), 'utf8');

  // Removed silent .catch(() => {}) on resume
  assert.ok(!code.includes("persistCurrentDraftForUser(completedAction === 'share').catch(() => {})"));
  // In-flight deduplication guard & deterministic fallback sourceKey
  assert.ok(code.includes('savingInFlightRef'));
  assert.ok(code.includes('stableDraftSourceKeyRef'));
  assert.ok(code.includes('activeResumeKeyRef'));
  assert.ok(code.includes('pendingResumeAction'));
  // Explicit Alert with Cancel + Retry preserving edits & draft
  assert.ok(code.includes("text: 'Retry'"));
  assert.ok(code.includes("text: 'Cancel'"));
  assert.ok(code.includes('clearPendingResume'));
  assert.ok(code.includes('disabled={isSavingToAccount}'));
  // AuthScreen passes unique authCompletedAt timestamp for re-auth retries
  assert.ok(authCode.includes('authCompletedAt'));
});

// ==============================================================================
// 4. RISK-80-03: Render Cold-Start Timeouts & Safe Read-Only Retry Policy
// ==============================================================================

test('RISK-80-03: Safe GET retries once on transient network failure and succeeds without user failure', async () => {
  resetStorage({ authToken: 'tok-1' });
  const api = await loadFreshApiModule();
  let calls = 0;

  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    calls += 1;
    if (calls === 1) {
      throw new TypeError('Connection reset during cold wakeup');
    }
    return new Response(JSON.stringify({ itineraries: [{ itinerary_id: 'it-1' }] }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };

  try {
    const res = await api.listItineraries();
    assert.equal(calls, 2);
    assert.equal(res.itineraries[0].itinerary_id, 'it-1');
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('RISK-80-03: Non-idempotent POST actions (OTP request, confirmBooking, upsertItinerary) NEVER auto-retry', async () => {
  resetStorage({ authToken: 'tok-1' });
  const api = await loadFreshApiModule();

  let otpCalls = 0;
  let saveCalls = 0;
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (url.includes('/api/auth/request-otp')) otpCalls += 1;
    if (url.includes('/api/itineraries')) saveCalls += 1;
    throw new TypeError('Temporary socket drop');
  };

  try {
    await assert.rejects(() => api.requestOtp('devotee@example.com'));
    await assert.rejects(() =>
      api.upsertItinerary({ title: 'Test Trip', itinerary: { days: [] }, sourceKey: 'k1' })
    );
    assert.equal(otpCalls, 1, 'requestOtp MUST NOT auto-retry');
    assert.equal(saveCalls, 1, 'upsertItinerary POST MUST NOT auto-retry without user action');
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('RISK-80-03: Cold-start timeout thresholds are bumped >=25s-30s and surface helpful Render wakeup guidance', async () => {
  const api = await loadFreshApiModule();
  assert.ok(api.DEFAULT_REQUEST_TIMEOUT_MS >= 25000);
  assert.ok(api.WAKEUP_TIMEOUT_MS >= 30000);
  assert.ok(api.CHAT_TIMEOUT_MS >= 45000);

  // Verify timeout surfaces clear message
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    const e = new Error('The operation was aborted');
    e.name = 'AbortError';
    throw e;
  };
  try {
    await assert.rejects(
      () => api.checkHealth(),
      (err) => err.code === 'TIMEOUT' && /waking up|Render/i.test(err.message)
    );
  } finally {
    globalThis.fetch = origFetch;
  }
});


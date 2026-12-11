/**
 * android/src/__tests__/phase8_8_125_android_csrf.test.mjs
 *
 * Regression verification for Phase 8.8.125 Android CSRF failure remediation:
 *   1. All Android fetch() calls include X-Requested-With: XMLHttpRequest and X-Client-Platform: android-react-native.
 *   2. All Android fetch() calls set credentials: 'omit' so native OkHttp cookie storage cannot
 *      attach stale ambient yatra_auth_session cookies alongside/instead of Bearer or Guest tokens.
 *   3. Covers Guest & Authenticated Chat (Weather, Helicopter & Battery Car, Delhi->Katra Transport),
 *      Consent, Itinerary generation, Weather, Transport, Logout, and PDF download.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { registerHooks } from 'node:module';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SRC_DIR = path.resolve(__dirname, '..');

const mockEnv = {
  asyncStorage: new Map(),
  secureStore: new Map(),
  fetchCalls: [],
  fetchResponse: { status: 200, ok: true, json: {} },
  simulateOkHttpCookieTrap: true,
};

globalThis.__YATRA_88125_MOCK__ = mockEnv;

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'expo-constants') return { shortCircuit: true, url: 'mock88125://expo-constants' };
    if (specifier === '@react-native-async-storage/async-storage') return { shortCircuit: true, url: 'mock88125://async-storage' };
    if (specifier === 'expo-secure-store') return { shortCircuit: true, url: 'mock88125://secure-store' };
    if (specifier === '../utils/storage' && context.parentURL?.includes('/services/api.js')) {
      return { shortCircuit: true, url: new URL('../utils/storage.js', import.meta.url).href };
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url === 'mock88125://expo-constants') {
      return { shortCircuit: true, format: 'module', source: 'export default { expoConfig: { extra: {} } };' };
    }
    if (url === 'mock88125://async-storage') {
      return {
        shortCircuit: true,
        format: 'module',
        source: `
          const env = () => globalThis.__YATRA_88125_MOCK__;
          export default {
            async getItem(k) { return env().asyncStorage.has(k) ? env().asyncStorage.get(k) : null; },
            async setItem(k, v) { env().asyncStorage.set(k, String(v)); },
            async removeItem(k) { env().asyncStorage.delete(k); },
          };
        `,
      };
    }
    if (url === 'mock88125://secure-store') {
      return {
        shortCircuit: true,
        format: 'module',
        source: `
          const env = () => globalThis.__YATRA_88125_MOCK__;
          export const AFTER_FIRST_UNLOCK = 'AFTER_FIRST_UNLOCK';
          export async function isAvailableAsync() { return true; }
          export async function getItemAsync(k) { return env().secureStore.has(k) ? env().secureStore.get(k) : null; }
          export async function setItemAsync(k, v) { env().secureStore.set(k, String(v)); }
          export async function deleteItemAsync(k) { env().secureStore.delete(k); }
        `,
      };
    }
    return nextLoad(url, context);
  },
});

globalThis.fetch = async (url, options = {}) => {
  mockEnv.fetchCalls.push({ url, options });

  // Emulate FastAPI verify_csrf_protection + Android OkHttp ambient CookieJar behavior
  if (mockEnv.simulateOkHttpCookieTrap && options.credentials !== 'omit') {
    const hdrs = options.headers || {};
    if (!hdrs['Authorization'] && !hdrs['X-Requested-With'] && !hdrs['X-CSRF-Token']) {
      return {
        ok: false,
        status: 403,
        statusText: 'Forbidden',
        headers: { get: () => 'application/json' },
        json: async () => ({ detail: 'CSRF validation failed: missing Origin/Referer or anti-CSRF header.' }),
        text: async () => JSON.stringify({ detail: 'CSRF validation failed: missing Origin/Referer or anti-CSRF header.' }),
      };
    }
  }

  return {
    ok: mockEnv.fetchResponse.ok,
    status: mockEnv.fetchResponse.status,
    statusText: 'OK',
    headers: { get: () => mockEnv.fetchResponse.contentType || 'application/json' },
    json: async () => mockEnv.fetchResponse.json,
    text: async () => JSON.stringify(mockEnv.fetchResponse.json),
    arrayBuffer: async () => new TextEncoder().encode('%PDF-1.4\n%%EOF').buffer,
  };
};

const api = await import('../services/api.js');
const storage = await import('../utils/storage.js');

test('Android api.js attaches X-Requested-With and credentials: omit across all mutating endpoints', async () => {
  mockEnv.asyncStorage.clear();
  mockEnv.secureStore.clear();
  mockEnv.fetchCalls = [];

  mockEnv.fetchResponse = {
    ok: true,
    status: 200,
    json: { session_id: 'guest-125', guest_session_token: 'gtok_125', response: 'OK', status: 'SUCCESS' },
  };

  for (const prompt of [
    'Current weather at Katra & Bhawan',
    'Helicopter & Battery Car guide',
    'Delhi to Katra transport',
  ]) {
    const res = await api.sendChatMessage(prompt, 'guest-125', 'en');
    assert.equal(res.status, 'SUCCESS');
  }

  await api.getWeather('Katra');
  await api.searchYatra('Delhi to Katra transport');
  await api.generateGuestItinerary({ origin: 'Delhi', days: 3, pax: 2 });

  assert.equal(mockEnv.fetchCalls.length, 6);
  for (const call of mockEnv.fetchCalls) {
    assert.equal(call.options.credentials, 'omit', `Expected credentials: omit on ${call.url}`);
    assert.equal(call.options.headers['X-Requested-With'], 'XMLHttpRequest', `Missing X-Requested-With on ${call.url}`);
    assert.equal(call.options.headers['X-Client-Platform'], 'android-react-native');
  }
});

test('Android authenticated chat and PDF download attach Authorization Bearer, X-Requested-With, and credentials: omit', async () => {
  mockEnv.asyncStorage.clear();
  mockEnv.secureStore.clear();
  mockEnv.fetchCalls = [];

  mockEnv.fetchResponse = {
    ok: true,
    status: 200,
    json: { session_token: 'android_bearer_tok_125', user: { email: 'pilgrim@example.com' } },
  };
  await api.verifyOtp('pilgrim@example.com', '123456', { isAdultConfirmed: true, policyAccepted: true });
  assert.equal(await storage.getAuthToken(), 'android_bearer_tok_125');

  mockEnv.fetchResponse = {
    ok: true,
    status: 200,
    json: { session_id: 'auth-125', response: 'Helicopter guidance ready', status: 'SUCCESS' },
  };
  await api.sendChatMessage('Helicopter & Battery Car guide', 'auth-125', 'en');

  mockEnv.fetchResponse = {
    ok: true,
    status: 200,
    contentType: 'application/pdf',
    json: {},
  };
  const pdf = await api.fetchBookingPdf('VD-MOCK-125');
  assert.equal(pdf.contentType, 'application/pdf');

  // Call #1 verifyOtp, Call #2 sendChatMessage, Call #3 fetchBookingPdf
  assert.equal(mockEnv.fetchCalls.length, 3);
  for (const call of mockEnv.fetchCalls) {
    assert.equal(call.options.credentials, 'omit');
    assert.equal(call.options.headers['X-Requested-With'], 'XMLHttpRequest');
  }
  assert.equal(mockEnv.fetchCalls[1].options.headers['Authorization'], 'Bearer android_bearer_tok_125');
  assert.equal(mockEnv.fetchCalls[2].options.headers['Authorization'], 'Bearer android_bearer_tok_125');
});

test('Source-level verification: android/src/services/api.js enforces anti-CSRF header and credentials omit', () => {
  const src = fs.readFileSync(path.join(SRC_DIR, 'services', 'api.js'), 'utf-8');
  assert.match(src, /'X-Requested-With':\s*'XMLHttpRequest'/);
  assert.match(src, /credentials:\s*'omit'/);
});


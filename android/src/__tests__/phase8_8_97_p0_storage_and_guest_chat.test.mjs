/**
 * android/src/__tests__/phase8_8_97_p0_storage_and_guest_chat.test.mjs
 * Verifies Phase 8.8.97 P0 Android remediations:
 *   AUD-009: Removal of plaintext AsyncStorage fallback for AUTH_TOKEN_KEY + accurate Settings UI
 *   AUD-008: Server-issued guest capability token stored and attached cleanly via header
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
  secureStoreAvailable: true,
  fetchCalls: [],
  fetchResponse: { status: 200, ok: true, json: {} },
};

globalThis.__YATRA_8897_MOCK__ = mockEnv;

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'expo-constants') {
      return { shortCircuit: true, url: 'mock8897://expo-constants' };
    }
    if (specifier === '@react-native-async-storage/async-storage') {
      return { shortCircuit: true, url: 'mock8897://async-storage' };
    }
    if (specifier === 'expo-secure-store') {
      return { shortCircuit: true, url: 'mock8897://secure-store' };
    }
    if (specifier === '../utils/storage' && context.parentURL?.includes('/services/api.js')) {
      return { shortCircuit: true, url: new URL('../utils/storage.js', import.meta.url).href };
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url === 'mock8897://expo-constants') {
      return {
        shortCircuit: true,
        format: 'module',
        source: 'export default { expoConfig: { extra: {} } };',
      };
    }
    if (url === 'mock8897://async-storage') {
      return {
        shortCircuit: true,
        format: 'module',
        source: `
          const env = () => globalThis.__YATRA_8897_MOCK__;
          export default {
            async getItem(k) { return env().asyncStorage.has(k) ? env().asyncStorage.get(k) : null; },
            async setItem(k, v) { env().asyncStorage.set(k, String(v)); },
            async removeItem(k) { env().asyncStorage.delete(k); },
          };
        `,
      };
    }
    if (url === 'mock8897://secure-store') {
      return {
        shortCircuit: true,
        format: 'module',
        source: `
          const env = () => globalThis.__YATRA_8897_MOCK__;
          export const AFTER_FIRST_UNLOCK = 'AFTER_FIRST_UNLOCK';
          export async function isAvailableAsync() { return env().secureStoreAvailable; }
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
  return {
    ok: mockEnv.fetchResponse.ok,
    status: mockEnv.fetchResponse.status,
    statusText: 'OK',
    headers: { get: () => 'application/json' },
    json: async () => mockEnv.fetchResponse.json,
    text: async () => JSON.stringify(mockEnv.fetchResponse.json),
  };
};

const storage = await import('../utils/storage.js');
const api = await import('../services/api.js');

test('AUD-009: SecureStore unavailable uses in-memory session only and never writes AUTH_TOKEN_KEY to AsyncStorage', async () => {
  mockEnv.asyncStorage.clear();
  mockEnv.secureStore.clear();
  mockEnv.secureStoreAvailable = false;

  // Simulate legacy leftover plaintext entry in AsyncStorage
  mockEnv.asyncStorage.set('yatra_secure_auth_token', 'old_plaintext_token');

  const saveStatus = await storage.saveAuthToken('fresh_bearer_tok_999');
  assert.equal(saveStatus.persisted, false);
  assert.equal(saveStatus.secure, false);
  assert.equal(saveStatus.storageMode, 'memory_only');
  assert.match(saveStatus.notice, /SecureStore.*unavailable/i);

  // Plaintext AsyncStorage must NEVER hold the token
  assert.equal(mockEnv.asyncStorage.has('yatra_secure_auth_token'), false);
  assert.equal(mockEnv.secureStore.has('yatra_secure_auth_token'), false);

  // Restricted in-memory session still works for current runtime
  assert.equal(await storage.getAuthToken(), 'fresh_bearer_tok_999');

  const storageStatus = await storage.getTokenStorageStatus();
  assert.equal(storageStatus.secureStoreAvailable, false);
  assert.equal(storageStatus.storageMode, 'memory_only');
  assert.equal(storageStatus.isPersistent, false);

  await storage.clearAuthToken();
  assert.equal(await storage.getAuthToken(), null);
  assert.equal(mockEnv.asyncStorage.has('yatra_secure_auth_token'), false);
});

test('AUD-009: Normal SecureStore persistence and SettingsScreen dynamic status reporting', async () => {
  mockEnv.asyncStorage.clear();
  mockEnv.secureStore.clear();
  mockEnv.secureStoreAvailable = true;

  const saveStatus = await storage.saveAuthToken('secure_hw_tok_123');
  assert.equal(saveStatus.persisted, true);
  assert.equal(saveStatus.secure, true);
  assert.equal(saveStatus.storageMode, 'secure_store');
  assert.equal(mockEnv.secureStore.get('yatra_secure_auth_token'), 'secure_hw_tok_123');
  assert.equal(mockEnv.asyncStorage.has('yatra_secure_auth_token'), false);
  assert.equal(await storage.getAuthToken(), 'secure_hw_tok_123');

  const settingsSrc = fs.readFileSync(path.join(SRC_DIR, 'screens', 'SettingsScreen.jsx'), 'utf-8');
  assert.match(settingsSrc, /getTokenStorageStatus/);
  assert.match(settingsSrc, /tokenStorageStatus\.secureStoreAvailable === true/);
  assert.match(settingsSrc, /Memory-Only Session \(SecureStore Unavailable\)/);
  await storage.clearAuthToken();
});

test('AUD-008: Android client stores server guest_session_token and attaches X-Guest-Session-Token header', async () => {
  mockEnv.asyncStorage.clear();
  mockEnv.secureStore.clear();
  mockEnv.fetchCalls = [];
  mockEnv.secureStoreAvailable = true;

  mockEnv.fetchResponse = {
    ok: true,
    status: 200,
    json: {
      session_id: 'guest-mob-01',
      guest_session_token: 'gcap_mob_secret_abc',
      reply: 'Jai Mata Di!',
    },
  };

  await api.sendChatMessage('Namaste Katra', null, 'en');
  assert.equal(await storage.getGuestSessionToken('guest-mob-01'), 'gcap_mob_secret_abc');

  mockEnv.fetchCalls = [];
  mockEnv.fetchResponse = { ok: true, status: 200, json: { session_id: 'guest-mob-01', messages: [] } };
  await api.getChatHistory('guest-mob-01');

  assert.equal(mockEnv.fetchCalls.length, 1);
  assert.equal(mockEnv.fetchCalls[0].options.headers['X-Guest-Session-Token'], 'gcap_mob_secret_abc');
  assert.doesNotMatch(mockEnv.fetchCalls[0].url, /gcap_mob_secret_abc/);
});


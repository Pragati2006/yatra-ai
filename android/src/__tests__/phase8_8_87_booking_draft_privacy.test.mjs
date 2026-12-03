/**
 * android/src/__tests__/phase8_8_87_booking_draft_privacy.test.mjs
 * Verifies Phase 8.8.87 Android Booking Draft Privacy across:
 * 1. Explicit logout & clearAllStorage()
 * 2. Backend URL switching (setBackendUrl)
 * 3. Invalid/expired authentication (401 & stale /api/auth/me)
 * 4. Login handoff preservation (guest -> failed OTP -> verified OTP)
 * 5. Preservation of unrelated language/voice/theme/guest-chat keys & safe error handling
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
  throwOnRemoveKeys: new Set(),
};

globalThis.__YATRA_8887_MOCK__ = mockEnv;

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'expo-constants') {
      return { shortCircuit: true, url: 'mock8887://expo-constants' };
    }
    if (specifier === '@react-native-async-storage/async-storage') {
      return { shortCircuit: true, url: 'mock8887://async-storage' };
    }
    if (specifier === 'expo-secure-store') {
      return { shortCircuit: true, url: 'mock8887://secure-store' };
    }
    if (specifier === '../utils/storage' && context.parentURL?.includes('/services/api.js')) {
      return { shortCircuit: true, url: new URL('../utils/storage.js', import.meta.url).href };
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url === 'mock8887://expo-constants') {
      return {
        shortCircuit: true,
        format: 'module',
        source: 'export default { expoConfig: { extra: {} } };',
      };
    }
    if (url === 'mock8887://async-storage') {
      return {
        shortCircuit: true,
        format: 'module',
        source: `
          const env = () => globalThis.__YATRA_8887_MOCK__;
          export default {
            async getItem(k) { return env().asyncStorage.has(k) ? env().asyncStorage.get(k) : null; },
            async setItem(k, v) { env().asyncStorage.set(k, String(v)); },
            async removeItem(k) {
              if (env().throwOnRemoveKeys.has(k)) throw new Error('Simulated AsyncStorage removeItem IO error');
              env().asyncStorage.delete(k);
            },
          };
        `,
      };
    }
    if (url === 'mock8887://secure-store') {
      return {
        shortCircuit: true,
        format: 'module',
        source: `
          const env = () => globalThis.__YATRA_8887_MOCK__;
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

const storage = await import('../utils/storage.js');
const api = await import('../services/api.js');

function seedTypicalDeviceState({ withAuth = true, withDraft = true } = {}) {
  mockEnv.asyncStorage.clear();
  mockEnv.secureStore.clear();
  mockEnv.throwOnRemoveKeys.clear();

  // App Settings + Guest Chats (must remain intact on auth events)
  mockEnv.asyncStorage.set('yatra_app_lang', 'hi-IN');
  mockEnv.asyncStorage.set('yatra_voice_lang', 'hi-IN');
  mockEnv.asyncStorage.set('yatra_chat_lang', 'hi');
  mockEnv.asyncStorage.set('yatra_speech_speed', '1.1');
  mockEnv.asyncStorage.set('yatra_appearance_theme', 'soft-cream');
  mockEnv.asyncStorage.set('yatra_configured_backend_url', 'https://yatra-ai-smap.onrender.com');
  mockEnv.asyncStorage.set(
    'yatra_guest_conversations',
    JSON.stringify([{ conversation_id: 'guest-1', messages: [{ role: 'user', content: 'Jai Mata Di' }] }])
  );

  if (withDraft) {
    mockEnv.asyncStorage.set(
      'yatra_booking_draft',
      JSON.stringify({
        step: 3,
        fullName: 'Aarav Sharma',
        phone: '9876543210',
        pilgrims: [{ id: 'p1', full_name: 'Aarav Sharma', age: '32', gender: 'Male' }],
      })
    );
  }
  if (withAuth) {
    mockEnv.secureStore.set('yatra_secure_auth_token', 'tok-secret-session');
    mockEnv.asyncStorage.set('yatra_user_profile', JSON.stringify({ user_id: 'u1', email: 'a@example.com' }));
  }
}

test('STEP 3.1: Explicit logout clears booking draft, auth token & profile while preserving settings & guest chats', async () => {
  seedTypicalDeviceState({ withAuth: true, withDraft: true });
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(JSON.stringify({ status: 'success' }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });

  try {
    await api.logout();
    assert.equal(await storage.getBookingDraft(), null);
    assert.equal(await storage.getAuthToken(), null);
    assert.equal(await storage.getStoredUser(), null);

    // Unrelated preferences and guest chat history remain intact
    assert.equal(mockEnv.asyncStorage.get('yatra_app_lang'), 'hi-IN');
    assert.equal(mockEnv.asyncStorage.get('yatra_appearance_theme'), 'soft-cream');
    assert.equal(mockEnv.asyncStorage.get('yatra_configured_backend_url'), 'https://yatra-ai-smap.onrender.com');
    assert.ok(mockEnv.asyncStorage.get('yatra_guest_conversations'));
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('STEP 3.2: Backend URL switching clears booking draft while preserving language & theme preferences', async () => {
  seedTypicalDeviceState({ withAuth: true, withDraft: true });
  const res = await api.setBackendUrl('https://new-tunnel.trycloudflare.com');
  assert.equal(res.ok, true);
  assert.equal(await storage.getBookingDraft(), null);
  assert.equal(await storage.getAuthToken(), null);
  assert.equal(mockEnv.asyncStorage.get('yatra_configured_backend_url'), 'https://new-tunnel.trycloudflare.com');
  assert.equal(mockEnv.asyncStorage.get('yatra_app_lang'), 'hi-IN');
  assert.equal(mockEnv.asyncStorage.get('yatra_appearance_theme'), 'soft-cream');
});

test('STEP 3.3: Expired or invalid authentication (401 & stale /api/auth/me) clears booking draft cleanly', async () => {
  seedTypicalDeviceState({ withAuth: true, withDraft: true });
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(JSON.stringify({ detail: 'Unauthorized' }), {
      status: 401,
      headers: { 'content-type': 'application/json' },
    });

  try {
    await assert.rejects(() => api.listItineraries(), (e) => e.status === 401);
    assert.equal(await storage.getBookingDraft(), null);
    assert.equal(await storage.getAuthToken(), null);
  } finally {
    globalThis.fetch = origFetch;
  }

  // Also test /api/auth/me returning authenticated=false for stale stored token
  seedTypicalDeviceState({ withAuth: true, withDraft: true });
  globalThis.fetch = async () =>
    new Response(JSON.stringify({ status: 'guest', authenticated: false, user: null }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  try {
    await api.getAuthMe();
    assert.equal(await storage.getBookingDraft(), null);
    assert.equal(await storage.getAuthToken(), null);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('STEP 3.4: Guest login handoff (getAuthMe guest -> wrong OTP -> verified OTP) preserves booking draft', async () => {
  seedTypicalDeviceState({ withAuth: false, withDraft: true });
  const origFetch = globalThis.fetch;

  try {
    // 1) Guest check on BookingScreen focus / mount returns guest (no token stored)
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ status: 'guest', authenticated: false, user: null }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    await api.getAuthMe();
    assert.equal((await storage.getBookingDraft())?.fullName, 'Aarav Sharma');

    // 2) Failed OTP attempt (401 INCORRECT_CODE) preserves booking draft for retry
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ detail: { error_code: 'INCORRECT_CODE' } }), {
        status: 401,
        headers: { 'content-type': 'application/json' },
      });
    await assert.rejects(() => api.verifyOtp('a@example.com', '000000'));
    assert.equal((await storage.getBookingDraft())?.fullName, 'Aarav Sharma');

    // 3) Successful OTP login preserves booking draft so BookingScreen Step 3 restores pilgrim data
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ session_token: 'fresh-session-tok', user: { user_id: 'u1', email: 'a@example.com' } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    await api.verifyOtp('a@example.com', '123456');
    assert.equal(await storage.getAuthToken(), 'fresh-session-tok');
    assert.equal((await storage.getBookingDraft())?.fullName, 'Aarav Sharma');
    assert.equal((await storage.getBookingDraft())?.step, 3);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('STEP 3.5: clearAllStorage clears booking draft & tolerates AsyncStorage errors without crashing logout', async () => {
  seedTypicalDeviceState({ withAuth: true, withDraft: true });
  mockEnv.throwOnRemoveKeys.add('yatra_booking_draft');
  // Must not throw even when AsyncStorage.removeItem fails
  await storage.clearAllStorage();
  assert.equal(await storage.getAuthToken(), null);

  // Screen integration check: ChatScreen & BookingScreen wire clearBookingDraft safely
  const chatCode = fs.readFileSync(path.join(SRC_DIR, 'screens', 'ChatScreen.jsx'), 'utf8');
  const bookingCode = fs.readFileSync(path.join(SRC_DIR, 'screens', 'BookingScreen.jsx'), 'utf8');
  assert.ok(chatCode.includes('clearBookingDraft') && chatCode.includes('logoutUser'));
  assert.ok(bookingCode.includes('clearBookingDraft') && bookingCode.includes('subscribeAuthInvalidation'));
  assert.ok(bookingCode.includes('skipNextDraftSaveRef'));
});


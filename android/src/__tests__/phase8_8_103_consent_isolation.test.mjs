import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { registerHooks } from 'node:module';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SRC_DIR = path.resolve(__dirname, '..');

const asyncStore = new Map();
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '@react-native-async-storage/async-storage') {
      return { shortCircuit: true, url: 'mock://async-storage-88103' };
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url === 'mock://async-storage-88103') {
      globalThis.__MOCK_ASYNC_88103__ = asyncStore;
      return {
        shortCircuit: true,
        format: 'module',
        source: `
          const m = () => globalThis.__MOCK_ASYNC_88103__;
          export default {
            getItem: async (k) => (m().has(k) ? m().get(k) : null),
            setItem: async (k, v) => { m().set(k, String(v)); },
            removeItem: async (k) => { m().delete(k); },
            multiRemove: async (ks) => { ks.forEach((k) => m().delete(k)); },
          };
        `,
      };
    }
    return nextLoad(url, context);
  },
});

const {
  AI_DISCLOSURE_VERSION,
  hasAcceptedCurrentAiDisclosure,
  getMobileAiConsentToken,
  setMobileAiDisclosureAck,
  clearGuestMobileAiConsentRecord,
  clearMobileConsentRecords,
} = await import('../utils/privacyConfig.js');

test('Phase 8.8.103 Android: scope_key isolates guest vs auth mobile AI consent tokens cleanly', async () => {
  await clearMobileConsentRecords();

  await setMobileAiDisclosureAck(AI_DISCLOSURE_VERSION, 'android-guest-tok-1', { scopeKey: 'guest:m-sess-1' });
  assert.equal(await hasAcceptedCurrentAiDisclosure('guest:m-sess-1'), true);
  assert.equal(await getMobileAiConsentToken('guest:m-sess-1'), 'android-guest-tok-1');

  assert.equal(await hasAcceptedCurrentAiDisclosure('guest:m-sess-2'), false);
  assert.equal(await getMobileAiConsentToken('guest:m-sess-2'), null);
  assert.equal(await hasAcceptedCurrentAiDisclosure('auth'), false);
  assert.equal(await getMobileAiConsentToken('auth'), null);

  await clearGuestMobileAiConsentRecord();
  assert.equal(await getMobileAiConsentToken('guest:m-sess-1'), null);

  await setMobileAiDisclosureAck(AI_DISCLOSURE_VERSION, 'android-auth-tok-1', { scopeKey: 'auth' });
  await clearGuestMobileAiConsentRecord();
  assert.equal(await hasAcceptedCurrentAiDisclosure('auth'), true);
  assert.equal(await getMobileAiConsentToken('auth'), 'android-auth-tok-1');
  assert.equal(await getMobileAiConsentToken('guest:m-sess-1'), null);
});

test('Phase 8.8.103 Android: api.js binds guest consent to server guest session and clears consent on login/logout', () => {
  const apiCode = fs.readFileSync(path.join(SRC_DIR, 'services', 'api.js'), 'utf8');
  assert.ok(apiCode.includes('export const ensureGuestSession ='), 'Android api.js must export ensureGuestSession');
  assert.ok(apiCode.includes("'/api/auth/guest-session'"), 'Android ensureGuestSession must call POST /api/auth/guest-session');
  assert.ok(apiCode.includes('clearGuestMobileAiConsentRecord'), 'Android verifyOtp must clear guest AI consent on login');
  assert.ok(apiCode.includes('clearMobileConsentRecords'), 'Android invalidateSessionLocally must clear cached consent records');
  assert.ok(!apiCode.includes("payload.subject_key = 'guest'"), 'Android api.js must not send global subject_key guest consent');

  const chatCode = fs.readFileSync(path.join(SRC_DIR, 'screens', 'ChatScreen.jsx'), 'utf8');
  assert.ok(!chatCode.includes("subject_key: 'guest'"), 'ChatScreen must not submit global guest subject_key consent');
  const itinsCode = fs.readFileSync(path.join(SRC_DIR, 'screens', 'ItinerariesScreen.jsx'), 'utf8');
  assert.ok(!itinsCode.includes("subject_key: 'guest'"), 'ItinerariesScreen must not submit global guest subject_key consent');
  const itinCode = fs.readFileSync(path.join(SRC_DIR, 'screens', 'ItineraryScreen.jsx'), 'utf8');
  assert.ok(!itinCode.includes("subject_key: 'guest'"), 'ItineraryScreen must not submit global guest subject_key consent');
});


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
const secureStore = new Map();

globalThis.__MOCK_88178__ = {
  asyncStore,
  secureStore,
  secureStoreAvailable: true,
  throwOnSecureSet: false,
  throwOnSecureDelete: false,
};

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '@react-native-async-storage/async-storage') {
      return { shortCircuit: true, url: 'mock://async-88178' };
    }
    if (specifier === 'expo-secure-store') {
      return { shortCircuit: true, url: 'mock://secure-88178' };
    }
    if (specifier === 'expo-constants') {
      return { shortCircuit: true, url: 'mock://expo-constants-88178' };
    }
    if (specifier.endsWith('/utils/urlValidator.js')) {
      return { shortCircuit: true, url: 'mock://urlvalidator-88178' };
    }
    if (specifier === '../utils/storage' && context.parentURL?.includes('/services/api.js')) {
      return nextResolve('../utils/storage.js', context);
    }
    if (specifier.endsWith('/utils/destinationImages.js')) {
      return { shortCircuit: true, url: 'mock://destimg-88178' };
    }
    if (specifier.endsWith('/utils/bookingHandoff.js')) {
      return { shortCircuit: true, url: 'mock://handoff-88178' };
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url === 'mock://async-88178') {
      return {
        shortCircuit: true,
        format: 'module',
        source: `
          const s = () => globalThis.__MOCK_88178__.asyncStore;
          export default {
            getItem: async (k) => (s().has(k) ? s().get(k) : null),
            setItem: async (k, v) => { s().set(k, String(v)); },
            removeItem: async (k) => { s().delete(k); },
            multiRemove: async (ks) => { ks.forEach((k) => s().delete(k)); },
          };
        `,
      };
    }
    if (url === 'mock://secure-88178') {
      return {
        shortCircuit: true,
        format: 'module',
        source: `
          const st = () => globalThis.__MOCK_88178__;
          const s = () => st().secureStore;
          export const AFTER_FIRST_UNLOCK = 'AFTER_FIRST_UNLOCK';
          export const isAvailableAsync = async () => st().secureStoreAvailable !== false;
          export const getItemAsync = async (k) => (s().has(k) ? s().get(k) : null);
          export const setItemAsync = async (k, v) => {
            if (st().throwOnSecureSet) throw new Error('Simulated SecureStore write failure');
            s().set(k, String(v));
          };
          export const deleteItemAsync = async (k) => {
            if (st().throwOnSecureDelete) throw new Error('Simulated SecureStore delete failure');
            s().delete(k);
          };
        `,
      };
    }
    if (url === 'mock://expo-constants-88178') {
      return { shortCircuit: true, format: 'module', source: `export default { expoConfig: { extra: {} } };` };
    }
    if (url === 'mock://urlvalidator-88178') {
      return {
        shortCircuit: true,
        format: 'module',
        source: `
          export const validateBackendUrl = (u) => ({ isValid: true, baseUrl: u || 'https://yatra-ai-smap.onrender.com' });
          export const getDefaultProductionBackend = () => 'https://yatra-ai-smap.onrender.com';
          export const isAndroidProduction = () => false;
          export const isAndroidStaging = () => false;
          export const getAllowedProductionHosts = () => ['yatra-ai-smap.onrender.com'];
        `,
      };
    }
    if (url === 'mock://destimg-88178') {
      return { shortCircuit: true, format: 'module', source: `export const resolveDestinationImages = () => ({ destinationImages: [], matchedDestination: null });` };
    }
    if (url === 'mock://handoff-88178') {
      return { shortCircuit: true, format: 'module', source: `export const normalizeChatBookingHandoff = (d) => d || {};` };
    }
    return nextLoad(url, context);
  },
});

const storage = await import('../utils/storage.js');
const privacy = await import('../utils/privacyConfig.js');
const api = await import('../services/api.js');
const { chatManager } = await import('../services/chatManager.js');

function makeSignedPayloadToken({ cid = 'cns_m1', sub = 'guest_session:mg1', ver = privacy.AI_DISCLOSURE_VERSION, expIso, sid = null, uid = null }) {
  const obj = { cid, sub, ver, exp: expIso };
  if (sid) obj.sid = sid;
  if (uid) obj.uid = uid;
  const b64 = Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
  return `${b64}.msig178`;
}

function futureIso(hours = 24) {
  return new Date(Date.now() + hours * 3600_000).toISOString();
}

test('Phase 8.8.178 Android Guest Persistence: 10 prompts, startNewChat(), conv switch, and cold restart preserve single consent', async () => {
  asyncStore.clear();
  secureStore.clear();
  await privacy.clearMobileConsentRecords();
  await storage.clearAuthToken();
  await storage.clearGuestSessionTokens();
  await api.setMobileAuthUserId(null);

  const origFetch = globalThis.fetch;
  const chatCalls = [];
  let guestMintCalls = 0;
  let consentPostCalls = 0;

  try {
    globalThis.fetch = async (url, init) => {
      const urlStr = String(url);
      if (urlStr.endsWith('/api/auth/guest-session')) {
        guestMintCalls += 1;
        return {
          ok: true,
          status: 200,
          headers: { get: () => 'application/json' },
          json: async () => ({ session_id: 'guest-mob-stable-1', guest_session_token: 'gtok-mob-stable-1' }),
        };
      }
      if (urlStr.endsWith('/api/auth/consent')) {
        consentPostCalls += 1;
        const tok = makeSignedPayloadToken({
          cid: 'cns_mob_1',
          sub: 'guest_session:guest-mob-stable-1',
          expIso: futureIso(48),
          sid: 'guest-mob-stable-1',
        });
        return {
          ok: true,
          status: 200,
          headers: { get: () => 'application/json' },
          json: async () => ({
            status: 'ok',
            consent: {
              session_id: 'guest-mob-stable-1',
              ai_disclosure_accepted: true,
              ai_disclosure_version: privacy.AI_DISCLOSURE_VERSION,
              ai_consent_token: tok,
            },
          }),
        };
      }
      if (urlStr.endsWith('/api/chat')) {
        chatCalls.push({
          headers: { ...(init.headers || {}) },
          body: JSON.parse(init.body),
        });
        return {
          ok: true,
          status: 200,
          headers: { get: () => 'application/json' },
          json: async () => ({ response: 'Jai Mata Di', session_id: JSON.parse(init.body).session_id }),
        };
      }
      throw new Error(`Unexpected mobile fetch: ${urlStr}`);
    };

    await api.initApiConfig({ force: true });
    await api.recordPolicyConsent({
      ai_disclosure_accepted: true,
      ai_disclosure_version: privacy.AI_DISCLOSURE_VERSION,
      scope: 'external_ai_groq',
    });
    assert.equal(guestMintCalls, 1);
    assert.equal(consentPostCalls, 1);
    assert.equal(await api.getMobileGuestSessionId(), 'guest-mob-stable-1');

    // 10 prompts across New Chat rotations & conversation switching
    const seenConvIds = [];
    for (let i = 0; i < 10; i++) {
      if (i % 3 === 0) {
        chatManager.startNewChat();
      } else if (i === 5) {
        chatManager.setActiveSessionId(seenConvIds[0]);
      }
      const convId = chatManager.getState().activeSessionId;
      seenConvIds.push(convId);

      const guestIdentitySid = await api.getMobileGuestSessionId();
      assert.equal(guestIdentitySid, 'guest-mob-stable-1');
      assert.equal(await privacy.hasAcceptedCurrentAiDisclosure(`guest:${guestIdentitySid}`), true);

      await chatManager.sendMessage(`Mobile prompt ${i + 1}`, 'en-IN');
    }

    assert.equal(chatCalls.length, 10);
    for (let i = 0; i < chatCalls.length; i++) {
      const c = chatCalls[i];
      assert.equal(c.body.session_id, seenConvIds[i], 'Chat body session_id remains conversation thread ID');
      assert.equal(c.headers['X-Guest-Session-Id'], 'guest-mob-stable-1');
      assert.equal(c.headers['X-Guest-Session-Token'], 'gtok-mob-stable-1');
      assert.ok(c.headers['X-AI-Consent-Token']);
    }

    // Simulate Android app restart: load fresh api & privacyConfig modules sharing persisted AsyncStorage
    const privacyRestart = await import('../utils/privacyConfig.js?restart=mob_178');
    const apiRestart = await import('../services/api.js?restart=mob_178');
    assert.equal(await apiRestart.getMobileGuestSessionId(), 'guest-mob-stable-1');
    assert.equal(await privacyRestart.hasAcceptedCurrentAiDisclosure('guest:guest-mob-stable-1'), true);
    assert.equal(consentPostCalls, 1);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('Phase 8.8.178 Android Auth Persistence & Isolation: User A logout->login reuses DB consent, User A->B->A isolated, zero guest headers, stale guest refresh', async () => {
  asyncStore.clear();
  secureStore.clear();
  await privacy.clearMobileConsentRecords();
  await storage.clearAuthToken();
  await storage.clearGuestSessionTokens();
  await api.setMobileAuthUserId(null);

  const origFetch = globalThis.fetch;
  const authRequests = [];
  const serverConsentDb = new Map();
  let currentAccount = 'mob-user-A';

  try {
    globalThis.fetch = async (url, init) => {
      const urlStr = String(url);
      if (urlStr.endsWith('/api/auth/verify-otp')) {
        const b = JSON.parse(init.body);
        currentAccount = b.email.includes('userb') ? 'mob-user-B' : 'mob-user-A';
        return {
          ok: true,
          status: 200,
          headers: { get: () => 'application/json' },
          json: async () => ({
            session_token: `mob-jwt-${currentAccount}`,
            user: { user_id: currentAccount, email: b.email },
            ai_disclosure_consent: {
              accepted: Boolean(serverConsentDb.get(currentAccount)),
              version: serverConsentDb.get(currentAccount) ? privacy.AI_DISCLOSURE_VERSION : null,
              user_id: currentAccount,
            },
          }),
        };
      }
      if (urlStr.endsWith('/api/auth/consent')) {
        const reqBody = JSON.parse(init.body);
        if (!init.headers?.Authorization && reqBody.session_id === 'stale-mob-guest') {
          return {
            ok: false,
            status: 403,
            headers: { get: () => 'application/json' },
            json: async () => ({ detail: { error_code: 'GUEST_SESSION_REQUIRED', message: 'Expired' } }),
          };
        }
        if (init.headers?.Authorization) {
          serverConsentDb.set(currentAccount, true);
          return {
            ok: true,
            status: 200,
            headers: { get: () => 'application/json' },
            json: async () => ({
              status: 'ok',
              consent: {
                user_id: currentAccount,
                ai_disclosure_accepted: true,
                ai_disclosure_version: privacy.AI_DISCLOSURE_VERSION,
                ai_consent_token: makeSignedPayloadToken({
                  cid: `cns_${currentAccount}`,
                  sub: `user:${currentAccount}`,
                  expIso: futureIso(24),
                  uid: currentAccount,
                }),
              },
            }),
          };
        }
        return {
          ok: true,
          status: 200,
          headers: { get: () => 'application/json' },
          json: async () => ({
            status: 'ok',
            consent: {
              session_id: 'fresh-mob-guest-2',
              ai_disclosure_accepted: true,
              ai_disclosure_version: privacy.AI_DISCLOSURE_VERSION,
              ai_consent_token: makeSignedPayloadToken({
                cid: 'cns_fresh_mob',
                sub: 'guest_session:fresh-mob-guest-2',
                expIso: futureIso(24),
                sid: 'fresh-mob-guest-2',
              }),
            },
          }),
        };
      }
      if (urlStr.endsWith('/api/auth/guest-session')) {
        return {
          ok: true,
          status: 200,
          headers: { get: () => 'application/json' },
          json: async () => ({ session_id: 'fresh-mob-guest-2', guest_session_token: 'gtok-fresh-mob-2' }),
        };
      }
      if (urlStr.endsWith('/api/auth/logout')) {
        return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({ ok: true }) };
      }
      if (urlStr.endsWith('/api/chat')) {
        authRequests.push({ headers: { ...(init.headers || {}) }, body: JSON.parse(init.body) });
        return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({ response: 'ok' }) };
      }
      throw new Error(`Unexpected url: ${urlStr}`);
    };

    await api.initApiConfig({ force: true });

    // Stale guest session refreshes cleanly on 403 GUEST_SESSION_REQUIRED
    await storage.saveActiveGuestSessionId('stale-mob-guest');
    await storage.saveGuestSessionToken('stale-mob-guest', 'gtok-stale');
    const guestConsentRes = await api.recordPolicyConsent({
      ai_disclosure_accepted: true,
      ai_disclosure_version: privacy.AI_DISCLOSURE_VERSION,
    });
    assert.equal(guestConsentRes.consent.session_id, 'fresh-mob-guest-2');
    assert.equal(await api.getMobileGuestSessionId(), 'fresh-mob-guest-2');
    assert.equal(await privacy.hasAcceptedCurrentAiDisclosure('guest:fresh-mob-guest-2'), true);

    // Log in User A -> guest consent cleared & does not transfer
    await api.verifyOtp('usera@example.com', '123456', { termsAccepted: true, privacyAccepted: true });
    assert.equal(await privacy.hasAcceptedCurrentAiDisclosure('guest:fresh-mob-guest-2'), false);
    assert.equal(await privacy.hasAcceptedCurrentAiDisclosure('auth:mob-user-A'), false);

    // User A accepts once
    await api.recordPolicyConsent({
      ai_disclosure_accepted: true,
      ai_disclosure_version: privacy.AI_DISCLOSURE_VERSION,
      user_id: 'mob-user-A',
    });
    assert.equal(await privacy.hasAcceptedCurrentAiDisclosure('auth:mob-user-A'), true);

    // Authenticated request never leaks guest headers even if session_id matches a stored guest token
    await storage.saveGuestSessionToken('conv-auth-m1', 'gtok-should-never-send');
    await api.sendChatMessage({ message: 'Auth prompt', session_id: 'conv-auth-m1' });
    assert.equal(authRequests.length, 1);
    assert.equal(authRequests[0].headers['X-Guest-Session-Id'], undefined);
    assert.equal(authRequests[0].headers['X-Guest-Session-Token'], undefined);
    assert.equal(authRequests[0].headers['X-Guest-Conversation-Token'], undefined);

    // Logout -> immediate post-logout local check is false, re-login User A -> rehydrates true!
    await api.logout();
    assert.equal(await privacy.hasAcceptedCurrentAiDisclosure('auth:mob-user-A'), false);

    await api.verifyOtp('usera@example.com', '123456', { termsAccepted: true, privacyAccepted: true });
    assert.equal(await privacy.hasAcceptedCurrentAiDisclosure('auth:mob-user-A'), true);

    // Logout User A -> User B logs in -> User B stays unconsented (isolated)
    await api.logout();
    await api.verifyOtp('userb@example.com', '123456', { termsAccepted: true, privacyAccepted: true });
    assert.equal(await privacy.hasAcceptedCurrentAiDisclosure('auth:mob-user-B'), false);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('Phase 8.8.178 Android Screen & F-07 Retry Contracts: separated guest identity & non-looping BookingScreen retry guard', () => {
  const chatSrc = fs.readFileSync(path.join(SRC_DIR, 'screens/ChatScreen.jsx'), 'utf8');
  const itinSrc = fs.readFileSync(path.join(SRC_DIR, 'screens/ItineraryScreen.jsx'), 'utf8');
  const itinsSrc = fs.readFileSync(path.join(SRC_DIR, 'screens/ItinerariesScreen.jsx'), 'utf8');
  const bookingSrc = fs.readFileSync(path.join(SRC_DIR, 'screens/BookingScreen.jsx'), 'utf8');

  assert.ok(chatSrc.includes('getMobileGuestSessionId'));
  assert.ok(!chatSrc.includes('chatManager.setActiveSessionId?.(boundSid)'));

  assert.ok(itinSrc.includes('getMobileGuestSessionId'));
  assert.ok(!itinSrc.includes('setAiGuestSessionId'));

  assert.ok(itinsSrc.includes('getMobileGuestSessionId'));
  assert.ok(!itinsSrc.includes('setAiGuestSessionId'));

  assert.ok(bookingSrc.includes('getMobileGuestSessionId'));
  assert.ok(bookingSrc.includes('postConsentConfirmRetryRef'));
  assert.ok(bookingSrc.includes('if (postConsentConfirmRetryRef.current)'));
});

test('Phase 8.8.180 Android SecureStore Guest Token Hardening, TTL Expiry, Fail-Closed & Scoped Invalidation', async () => {
  asyncStore.clear();
  secureStore.clear();
  globalThis.__MOCK_88178__.secureStoreAvailable = true;
  await privacy.clearMobileConsentRecords();
  await storage.clearAuthToken();
  await storage.clearGuestSessionTokens();
  await api.setMobileAuthUserId(null);

  // 1. Legacy plaintext AsyncStorage tokens are migrated to SecureStore and purged from AsyncStorage
  asyncStore.set('yatra_guest_session_tokens', JSON.stringify({ 'legacy-guest-1': 'gtok-legacy-1' }));
  const migratedTok = await storage.getGuestSessionToken('legacy-guest-1');
  assert.equal(migratedTok, 'gtok-legacy-1');
  assert.equal(asyncStore.has('yatra_guest_session_tokens'), false, 'Legacy plaintext AsyncStorage token map must be purged after migration');
  assert.ok(secureStore.has('yatra_guest_session_tokens'), 'Migrated token map must live in SecureStore');

  // 2. saveGuestSessionToken stores in SecureStore (never AsyncStorage)
  await storage.saveGuestSessionToken('mob-guest-a', 'gtok-mob-a');
  await storage.saveActiveGuestSessionId('mob-guest-a');
  assert.equal(asyncStore.has('yatra_guest_session_tokens'), false);
  const rawSec = JSON.parse(secureStore.get('yatra_guest_session_tokens'));
  assert.equal(rawSec['mob-guest-a']?.token, 'gtok-mob-a');
  assert.ok(Number(rawSec['mob-guest-a']?.expiresAt) > Date.now());

  // 3. Expired tokens in SecureStore are pruned automatically on restart/read and clear matching activeGuestSessionId
  await storage.saveGuestSessionToken('mob-guest-expired', 'gtok-exp');
  await storage.saveActiveGuestSessionId('mob-guest-expired');
  const mutated = JSON.parse(secureStore.get('yatra_guest_session_tokens'));
  mutated['mob-guest-expired'].expiresAt = Date.now() - 10_000;
  secureStore.set('yatra_guest_session_tokens', JSON.stringify(mutated));
  const storageCold = await import('../utils/storage.js?ttl_prune_check=1');
  assert.equal(await storageCold.getGuestSessionToken('mob-guest-expired'), null);
  assert.equal(await storageCold.getGuestSessionToken('mob-guest-a'), 'gtok-mob-a');
  assert.equal(await storageCold.getActiveGuestSessionId(), null);

  // 4. Fail-closed when SecureStore is unavailable: keeps in memory only, never writes plaintext AsyncStorage
  globalThis.__MOCK_88178__.secureStoreAvailable = false;
  await storage.saveGuestSessionToken('mem-only-guest', 'gtok-mem-only');
  assert.equal(asyncStore.has('yatra_guest_session_tokens'), false);
  assert.equal(await storage.getGuestSessionToken('mem-only-guest'), 'gtok-mem-only');
  globalThis.__MOCK_88178__.secureStoreAvailable = true;

  // 5. Scoped invalidation (invalidateGuestSession) clears only target guest while preserving siblings & auth consent
  await privacy.setMobileAiDisclosureAck(privacy.AI_DISCLOSURE_VERSION, 'tok-auth-keep', { scopeKey: 'auth:usr-keep' });
  await storage.saveGuestSessionToken('mob-keep-1', 'gtok-keep-1');
  await storage.saveGuestSessionToken('mob-drop-1', 'gtok-drop-1');
  await storage.saveActiveGuestSessionId('mob-drop-1');
  await api.invalidateGuestSession('mob-drop-1');
  assert.equal(await storage.getGuestSessionToken('mob-drop-1'), null);
  assert.equal(await storage.getGuestSessionToken('mob-keep-1'), 'gtok-keep-1');
  assert.equal(await api.getMobileGuestSessionId(), null);
  assert.equal(await privacy.hasAcceptedCurrentAiDisclosure('auth:usr-keep'), true);

  // 6. Full invalidateSessionLocally('unauthorized_401') wipes SecureStore guest tokens too
  await api.invalidateSessionLocally('unauthorized_401');
  assert.equal(await storage.getGuestSessionToken('mob-keep-1'), null);
  assert.equal(secureStore.has('yatra_guest_session_tokens'), false);
});

test('Phase 8.8.182 Android SecureStore Migration Safeguard (FIND-181-02) & 50-Entry Token Cap (FIND-181-03)', async () => {
  const realNow = Date.now;
  let clock = realNow();
  try {
    Date.now = () => clock;

    // Reset state
    asyncStore.clear();
    secureStore.clear();
    globalThis.__MOCK_88178__.secureStoreAvailable = true;
    globalThis.__MOCK_88178__.throwOnSecureSet = false;
    await storage.clearGuestSessionTokens();
    await privacy.clearMobileConsentRecords();

    // 1 & 2. SecureStore available but write throws -> MUST preserve legacy AsyncStorage (zero data loss)
    const legacyPayload = {
      'leg-valid-1': { token: 'tok-leg-1', expiresAt: clock + 500_000, updatedAt: clock - 2000 },
      'leg-valid-2': { token: 'tok-leg-2', expiresAt: clock + 500_000, updatedAt: clock - 1000 },
      'leg-expired': { token: 'tok-exp', expiresAt: clock - 5000 },
      'leg-malformed': { bad: true },
    };
    asyncStore.set('yatra_guest_session_tokens', JSON.stringify(legacyPayload));
    globalThis.__MOCK_88178__.throwOnSecureSet = true;
    const modFail = await import(`../utils/storage.js?mig_fail=${clock}`);
    assert.equal(await modFail.getGuestSessionToken('leg-valid-1'), 'tok-leg-1');
    assert.equal(asyncStore.has('yatra_guest_session_tokens'), true, 'Legacy AsyncStorage MUST NOT be deleted when SecureStore write fails');
    assert.equal(secureStore.has('yatra_guest_session_tokens'), false);

    // 7. Retrying after SecureStore recovers succeeds and cleans AsyncStorage; SecureStore wins on conflicts
    globalThis.__MOCK_88178__.throwOnSecureSet = false;
    secureStore.set(
      'yatra_guest_session_tokens',
      JSON.stringify({ 'leg-valid-1': { token: 'tok-secure-newer', expiresAt: clock + 900_000, updatedAt: clock } })
    );
    const modRetry = await import(`../utils/storage.js?mig_retry=${clock}`);
    assert.equal(await modRetry.getGuestSessionToken('leg-valid-1'), 'tok-secure-newer', 'Existing SecureStore entry MUST NOT be overwritten by stale legacy');
    assert.equal(await modRetry.getGuestSessionToken('leg-valid-2'), 'tok-leg-2', 'Valid legacy entries migrate on retry');
    assert.equal(await modRetry.getGuestSessionToken('leg-expired'), null, 'Expired legacy entries dropped');
    assert.equal(await modRetry.getGuestSessionToken('leg-malformed'), null, 'Malformed legacy entries dropped');
    assert.equal(asyncStore.has('yatra_guest_session_tokens'), false, 'Legacy AsyncStorage MUST be purged after confirmed SecureStore write');

    // 3. SecureStore unavailable -> fail-closed memory-only for new tokens AND retains legacy AsyncStorage
    await modRetry.clearGuestSessionTokens();
    asyncStore.set('yatra_guest_session_tokens', JSON.stringify({ 'unavail-leg': 'tok-unavail-leg' }));
    globalThis.__MOCK_88178__.secureStoreAvailable = false;
    const modUnavail = await import(`../utils/storage.js?mig_unavail=${clock}`);
    assert.equal(await modUnavail.getGuestSessionToken('unavail-leg'), 'tok-unavail-leg');
    await modUnavail.saveGuestSessionToken('mem-new-1', 'tok-mem-new');
    assert.equal(await modUnavail.getGuestSessionToken('mem-new-1'), 'tok-mem-new');
    assert.equal(asyncStore.get('yatra_guest_session_tokens'), JSON.stringify({ 'unavail-leg': 'tok-unavail-leg' }), 'Must NOT write new tokens to AsyncStorage or destroy unmigrated legacy');
    globalThis.__MOCK_88178__.secureStoreAvailable = true;

    // 9. Concurrent storage operations preserve every entry via serialized queue
    await storage.clearGuestSessionTokens();
    await Promise.all([
      storage.saveGuestSessionToken('conc-1', 't-1'),
      storage.saveGuestSessionToken('conc-2', 't-2'),
      storage.saveGuestSessionToken('conc-3', 't-3'),
    ]);
    assert.equal(await storage.getGuestSessionToken('conc-1'), 't-1');
    assert.equal(await storage.getGuestSessionToken('conc-2'), 't-2');
    assert.equal(await storage.getGuestSessionToken('conc-3'), 't-3');

    // FIND-181-03: 50-entry cap on Android matching Web semantics
    await storage.clearGuestSessionTokens();
    const activeSid = 'mob-active-cap-182';
    await storage.saveActiveGuestSessionId(activeSid);
    await storage.saveGuestSessionToken(activeSid, 'tok-mob-active');
    await privacy.setMobileAiDisclosureAck(privacy.AI_DISCLOSURE_VERSION, 'tok-cns-mob', { scopeKey: `guest:${activeSid}` });

    // Inject 2 expired entries before adding 49 valid entries (50 valid total)
    const preCap = JSON.parse(secureStore.get('yatra_guest_session_tokens'));
    preCap['mob-exp-1'] = { token: 'exp1', expiresAt: clock - 1000 };
    preCap['mob-exp-2'] = { token: 'exp2', expiresAt: clock - 500 };
    secureStore.set('yatra_guest_session_tokens', JSON.stringify(preCap));

    for (let i = 1; i <= 49; i += 1) {
      clock += 10;
      await storage.saveGuestSessionToken(`mob-wf-${i}`, `tok-mob-wf-${i}`);
    }
    let secMap = JSON.parse(secureStore.get('yatra_guest_session_tokens'));
    assert.equal(Object.keys(secMap).length, storage.MAX_GUEST_TOKEN_ENTRIES, '50 valid entries retained');
    assert.equal(secMap['mob-exp-1'], undefined);
    assert.equal(secMap['mob-exp-2'], undefined);

    clock += 10;
    await storage.saveGuestSessionToken('mob-wf-50', 'tok-mob-wf-50');
    secMap = JSON.parse(secureStore.get('yatra_guest_session_tokens'));
    assert.equal(Object.keys(secMap).length, storage.MAX_GUEST_TOKEN_ENTRIES);
    assert.equal(await storage.getGuestSessionToken(activeSid), 'tok-mob-active', 'Active guest token preserved');
    assert.equal(await storage.getGuestSessionToken('mob-wf-1'), null, 'Oldest unprotected entry evicted');
    assert.equal(await storage.getGuestSessionToken('mob-wf-50'), 'tok-mob-wf-50', 'Newest 51st entry kept');
    assert.equal(await storage.getActiveGuestSessionId(), activeSid, 'activeGuestSessionId preserved');
    assert.equal(await privacy.hasAcceptedCurrentAiDisclosure(`guest:${activeSid}`), true, 'AI consent preserved');
  } finally {
    globalThis.__MOCK_88178__.throwOnSecureSet = false;
    globalThis.__MOCK_88178__.throwOnSecureDelete = false;
    globalThis.__MOCK_88178__.secureStoreAvailable = true;
    Date.now = realNow;
  }
});

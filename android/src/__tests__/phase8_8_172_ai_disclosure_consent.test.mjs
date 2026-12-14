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
const guestTokenMap = new Map();
let authTokenMem = null;
let storedUserMem = null;
let localChatMsgs = [];
let guestConvs = [];

globalThis.__MOCK_88172__ = {
  asyncStore,
  guestTokenMap,
  getAuthToken: () => authTokenMem,
  setAuthToken: (t) => { authTokenMem = t; },
  getStoredUser: () => storedUserMem,
  setStoredUser: (u) => { storedUserMem = u; },
  saveChatMsgs: (m) => { localChatMsgs = m; },
  saveGuestConv: (c) => { guestConvs.push(c); },
};

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '@react-native-async-storage/async-storage') {
      return { shortCircuit: true, url: 'mock://async-88172' };
    }
    if (specifier === 'expo-constants') {
      return { shortCircuit: true, url: 'mock://expo-constants-88172' };
    }
    if (specifier.endsWith('/utils/storage') || specifier.endsWith('/utils/storage.js')) {
      return { shortCircuit: true, url: 'mock://storage-88172' };
    }
    if (specifier.endsWith('/utils/urlValidator.js')) {
      return { shortCircuit: true, url: 'mock://urlvalidator-88172' };
    }
    if (specifier.endsWith('/utils/destinationImages.js')) {
      return { shortCircuit: true, url: 'mock://destimg-88172' };
    }
    if (specifier.endsWith('/utils/bookingHandoff.js')) {
      return { shortCircuit: true, url: 'mock://handoff-88172' };
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url === 'mock://async-88172') {
      return {
        shortCircuit: true,
        format: 'module',
        source: `
          const s = () => globalThis.__MOCK_88172__.asyncStore;
          export default {
            getItem: async (k) => (s().has(k) ? s().get(k) : null),
            setItem: async (k, v) => { s().set(k, String(v)); },
            removeItem: async (k) => { s().delete(k); },
            multiRemove: async (ks) => { ks.forEach((k) => s().delete(k)); },
          };
        `,
      };
    }
    if (url === 'mock://expo-constants-88172') {
      return {
        shortCircuit: true,
        format: 'module',
        source: `export default { expoConfig: { extra: {} } };`,
      };
    }
    if (url === 'mock://storage-88172') {
      return {
        shortCircuit: true,
        format: 'module',
        source: `
          const st = () => globalThis.__MOCK_88172__;
          export const getAuthToken = async () => st().getAuthToken();
          export const saveAuthToken = async (t) => { st().setAuthToken(t); return { ok: true }; };
          export const clearAuthToken = async () => { st().setAuthToken(null); };
          export const getGuestSessionToken = async (sid) => st().guestTokenMap.get(sid) || null;
          export const saveGuestSessionToken = async (sid, tok) => { st().guestTokenMap.set(sid, tok); };
          export const clearGuestSessionTokens = async () => { st().guestTokenMap.clear(); st().asyncStore.delete('@yatra_active_guest_session_id_v1'); };
          export const getActiveGuestSessionId = async () => st().asyncStore.get('@yatra_active_guest_session_id_v1') || null;
          export const saveActiveGuestSessionId = async (sid) => { if (sid) st().asyncStore.set('@yatra_active_guest_session_id_v1', String(sid)); return sid || null; };
          export const clearActiveGuestSessionId = async () => { st().asyncStore.delete('@yatra_active_guest_session_id_v1'); };
          export const getStoredBackendUrl = async () => 'https://yatra-ai-smap.onrender.com';
          export const setStoredBackendUrl = async () => {};
          export const getStoredUser = async () => st().getStoredUser();
          export const setStoredUser = async (u) => { st().setStoredUser(u); };
          export const removeStoredUser = async () => { st().setStoredUser(null); };
          export const clearBookingDraft = async () => {};
          export const saveLocalChatMessages = async (m) => { st().saveChatMsgs(m); };
          export const saveLocalGuestConversation = async (c) => { st().saveGuestConv(c); };
          export const getLocalChatMessages = async () => [];
          export default {};
        `,
      };
    }
    if (url === 'mock://urlvalidator-88172') {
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
    if (url === 'mock://destimg-88172') {
      return { shortCircuit: true, format: 'module', source: `export const resolveDestinationImages = () => ({ destinationImages: [], matchedDestination: null });` };
    }
    if (url === 'mock://handoff-88172') {
      return { shortCircuit: true, format: 'module', source: `export const normalizeChatBookingHandoff = (d) => d || {};` };
    }
    return nextLoad(url, context);
  },
});

const privacy = await import('../utils/privacyConfig.js');
const api = await import('../services/api.js');
const { chatManager } = await import('../services/chatManager.js');

function makeSignedPayloadToken({ cid = 'cns_m1', sub = 'guest_session:mg1', ver = privacy.AI_DISCLOSURE_VERSION, expIso, sid = null, uid = null }) {
  const obj = { cid, sub, ver, exp: expIso };
  if (sid) obj.sid = sid;
  if (uid) obj.uid = uid;
  const b64 = Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
  return `${b64}.msig1234`;
}

test('Phase 8.8.172 Android Privacy Scope, Token Expiry & Unscoped Rejection', async () => {
  await privacy.clearMobileConsentRecords();
  assert.equal(await privacy.hasAcceptedCurrentAiDisclosure('guest:m-fresh'), false);
  assert.equal(await privacy.hasAcceptedCurrentAiDisclosure(privacy.UNINITIALIZED_GUEST_SCOPE), false);

  const validTok = makeSignedPayloadToken({
    sub: 'guest_session:m-sess-1',
    expIso: new Date(Date.now() + 3600_000).toISOString(),
    sid: 'm-sess-1',
  });
  await privacy.setMobileAiDisclosureAck(privacy.AI_DISCLOSURE_VERSION, validTok, { scopeKey: 'guest:m-sess-1' });
  assert.equal(await privacy.hasAcceptedCurrentAiDisclosure('guest:m-sess-1'), true);
  assert.equal(await privacy.hasAcceptedCurrentAiDisclosure('guest:m-sess-2'), false);
  assert.equal(await privacy.hasAcceptedCurrentAiDisclosure('auth:user-A'), false);
  assert.equal(await privacy.hasAcceptedCurrentAiDisclosure(null), false, 'Missing/null scope must not accept scoped record');
  assert.equal(await privacy.hasAcceptedCurrentAiDisclosure(), false, 'Missing undefined scope must not accept scoped record');

  // Tokenless guest ack is rejected
  await privacy.setMobileAiDisclosureAck(privacy.AI_DISCLOSURE_VERSION, null, { scopeKey: 'guest:m-tokenless' });
  assert.equal(await privacy.hasAcceptedCurrentAiDisclosure('guest:m-tokenless'), false);

  // Account-specific auth scopes are strictly isolated
  await privacy.setMobileAiDisclosureAck(privacy.AI_DISCLOSURE_VERSION, null, { scopeKey: 'auth:user-1' });
  assert.equal(await privacy.hasAcceptedCurrentAiDisclosure('auth:user-1'), true);
  assert.equal(await privacy.hasAcceptedCurrentAiDisclosure('auth:user-2'), false);
  assert.equal(await privacy.hasAcceptedCurrentAiDisclosure('guest:m-sess-1'), false);

  // Expired signed token is rejected
  const expiredTok = makeSignedPayloadToken({
    sub: 'auth:user-1',
    expIso: new Date(Date.now() - 30_000).toISOString(),
    uid: 'user-1',
  });
  await privacy.setMobileAiDisclosureAck(privacy.AI_DISCLOSURE_VERSION, expiredTok, { scopeKey: 'auth:user-1' });
  assert.equal(await privacy.hasAcceptedCurrentAiDisclosure('auth:user-1'), false);
});

test('Phase 8.8.172 Android API Structured Errors, Consent Persistence & Account Switching', async () => {
  await privacy.clearMobileConsentRecords();
  guestTokenMap.clear();
  authTokenMem = null;
  await api.setMobileAuthUserId(null);

  const origFetch = globalThis.fetch;
  try {
    await api.initApiConfig({ force: true });

    // 1. Structured 403 error never serializes raw JSON as Error.message
    globalThis.fetch = async () => ({
      ok: false,
      status: 403,
      statusText: 'Forbidden',
      headers: { get: () => 'application/json' },
      json: async () => ({
        detail: {
          error_code: 'AI_DISCLOSURE_CONSENT_REQUIRED',
          required_version: privacy.AI_DISCLOSURE_VERSION,
          message: 'External AI processing disclosure (Groq) must be accepted before using AI-backed features.',
        },
      }),
    });

    await assert.rejects(
      () => api.sendChatMessage('Weather', 'm-sess-err'),
      (err) => {
        assert.equal(err.status, 403);
        assert.equal(err.errorCode, 'AI_DISCLOSURE_CONSENT_REQUIRED');
        assert.equal(err.message, 'External AI processing disclosure (Groq) must be accepted before using AI-backed features.');
        assert.ok(!err.message.includes('{'), 'Structured detail must never serialize raw JSON into err.message');
        return true;
      }
    );

    // 2. Failed recordPolicyConsent persistence does NOT store accepted local record
    guestTokenMap.set('m-sess-p1', 'g-cap-1');
    await assert.rejects(
      () => api.recordPolicyConsent({
        ai_disclosure_accepted: true,
        ai_disclosure_version: privacy.AI_DISCLOSURE_VERSION,
        session_id: 'm-sess-p1',
      }),
      /External AI processing disclosure/
    );
    assert.equal(await privacy.hasAcceptedCurrentAiDisclosure('guest:m-sess-p1'), false);

    // 3. Account transition clears guest consent & isolates auth:user-A vs auth:user-B
    globalThis.fetch = async (url) => {
      if (String(url).endsWith('/api/auth/verify-otp')) {
        return {
          ok: true,
          status: 200,
          headers: { get: () => 'application/json' },
          json: async () => ({
            status: 'success',
            session_token: 'sess-tok-A',
            user: { user_id: 'user-A', email: 'a@example.com' },
          }),
        };
      }
      if (String(url).endsWith('/api/auth/consent')) {
        return {
          ok: true,
          status: 200,
          headers: { get: () => 'application/json' },
          json: async () => ({
            status: 'success',
            consent: {
              consent_id: 'cns_auth_a',
              user_id: 'user-A',
              ai_disclosure_version: privacy.AI_DISCLOSURE_VERSION,
              ai_consent_token: makeSignedPayloadToken({
                cid: 'cns_auth_a',
                sub: 'user-A',
                expIso: new Date(Date.now() + 3600_000).toISOString(),
                uid: 'user-A',
              }),
            },
          }),
        };
      }
      return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({ status: 'success' }) };
    };

    await api.verifyOtp('a@example.com', '123456', { isAdultConfirmed: true, policyAccepted: true });
    await api.recordPolicyConsent({
      ai_disclosure_accepted: true,
      ai_disclosure_version: privacy.AI_DISCLOSURE_VERSION,
      user_id: 'user-A',
    });
    assert.equal(await privacy.hasAcceptedCurrentAiDisclosure('auth:user-A'), true);

    await api.logout();
    assert.equal(await privacy.hasAcceptedCurrentAiDisclosure('auth:user-A'), false);
    assert.equal(await privacy.hasAcceptedCurrentAiDisclosure('auth:user-B'), false);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('Phase 8.8.172 Android ChatManager: isolates New Chat conversation IDs while preserving stable guest consent & cleanly recovering 403', async () => {
  await privacy.clearMobileConsentRecords();
  asyncStore.clear();
  guestTokenMap.clear();
  authTokenMem = null;
  await api.setMobileAuthUserId(null);

  const origFetch = globalThis.fetch;
  try {
    globalThis.fetch = async (url) => {
      if (String(url).endsWith('/api/auth/guest-session')) {
        return {
          ok: true,
          status: 200,
          headers: { get: () => 'application/json' },
          json: async () => ({ session_id: 'guest-stable-172', guest_session_token: 'gtok-stable-172' }),
        };
      }
      return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({}) };
    };
    await api.initApiConfig({ force: true });
    const gs = await api.ensureGuestSession();
    const stableSid = gs.session_id;
    chatManager.startNewChat();
    const convSid1 = chatManager.getState().activeSessionId;
    assert.notEqual(convSid1, stableSid);

    const validTok1 = makeSignedPayloadToken({
      cid: 'cns_cm1',
      sub: `guest_session:${stableSid}`,
      expIso: new Date(Date.now() + 3600_000).toISOString(),
      sid: stableSid,
    });
    await privacy.setMobileAiDisclosureAck(privacy.AI_DISCLOSURE_VERSION, validTok1, { scopeKey: `guest:${stableSid}` });
    assert.equal(await privacy.hasAcceptedCurrentAiDisclosure(`guest:${stableSid}`), true);

    // Starting New Chat issues a new conversation ID while preserving the stable guest identity and consent
    chatManager.startNewChat();
    const convSid2 = chatManager.getState().activeSessionId;
    assert.notEqual(convSid2, convSid1);
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(await api.getMobileGuestSessionId(), stableSid);
    assert.equal(await privacy.hasAcceptedCurrentAiDisclosure(`guest:${stableSid}`), true);

    // Backend 403 AI_DISCLOSURE_CONSENT_REQUIRED inside ChatManager.sendMessage rolls back user message & sets consentRequired event
    globalThis.fetch = async () => ({
      ok: false,
      status: 403,
      statusText: 'Forbidden',
      headers: { get: () => 'application/json' },
      json: async () => ({
        detail: {
          error_code: 'AI_DISCLOSURE_CONSENT_REQUIRED',
          required_version: privacy.AI_DISCLOSURE_VERSION,
          message: 'External AI processing disclosure (Groq) must be accepted before using AI-backed features.',
        },
      }),
    });

    const sendRes = await chatManager.sendMessage('Plan helicopter trip');
    assert.equal(sendRes.consentRequired, true);
    const st = chatManager.getState();
    assert.equal(st.isGenerating, false);
    assert.equal(st.consentRequired?.prompt, 'Plan helicopter trip');
    assert.equal(st.messages.length, 1, 'Unsent user message & error bubble must not remain in conversation on 403 consent prompt');
    assert.equal(st.messages[0].id, 'welcome-1');
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('Phase 8.8.172 Android Screen Contracts: ChatScreen, ItineraryScreen, ItinerariesScreen & BookingScreen scoping + recovery', () => {
  const chatSrc = fs.readFileSync(path.join(SRC_DIR, 'screens/ChatScreen.jsx'), 'utf8');
  const itinSrc = fs.readFileSync(path.join(SRC_DIR, 'screens/ItineraryScreen.jsx'), 'utf8');
  const itinsSrc = fs.readFileSync(path.join(SRC_DIR, 'screens/ItinerariesScreen.jsx'), 'utf8');
  const bookingSrc = fs.readFileSync(path.join(SRC_DIR, 'screens/BookingScreen.jsx'), 'utf8');

  assert.ok(chatSrc.includes('buildAiConsentScope'));
  assert.ok(chatSrc.includes('hasAcceptedCurrentAiDisclosure(expectedScope)'));
  assert.ok(chatSrc.includes('state.consentRequired?.prompt'));
  assert.ok(!chatSrc.includes('await setMobileAiDisclosureAck(AI_DISCLOSURE_VERSION, consentToken);'), 'ChatScreen must not bypass recordPolicyConsent failure');

  assert.ok(itinSrc.includes('buildAiConsentScope'));
  assert.ok(itinSrc.includes('extractAiConsentRequiredError'));
  assert.ok(itinSrc.includes('hasAcceptedCurrentAiDisclosure(expectedScope)'));
  assert.ok(!itinSrc.includes('await setMobileAiDisclosureAck(AI_DISCLOSURE_VERSION, consentToken);'), 'ItineraryScreen must not persist tokenless ack on error');

  assert.ok(itinsSrc.includes('buildAiConsentScope'));
  assert.ok(itinsSrc.includes('extractAiConsentRequiredError'));
  assert.ok(itinsSrc.includes("kind: 'createAuth'"));
  assert.ok(!itinsSrc.includes('await setMobileAiDisclosureAck(AI_DISCLOSURE_VERSION, consentToken);'), 'ItinerariesScreen must not persist tokenless ack on error');

  assert.ok(bookingSrc.includes('extractAiConsentRequiredError(orchestratorErr)'));
  assert.ok(bookingSrc.includes('android-booking-ai-disclosure-accept-btn'));
  assert.ok(bookingSrc.includes('handleConfirmBookingExecution()'));
});

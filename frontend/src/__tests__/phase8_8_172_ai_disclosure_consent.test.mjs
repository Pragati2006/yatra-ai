import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SRC_DIR = path.resolve(__dirname, '..');

function createStorageMock() {
  const store = new Map();
  return {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: (k) => { store.delete(k); },
    clear: () => { store.clear(); },
  };
}

globalThis.window = {
  location: { href: 'https://yatra-ai.pages.dev/', origin: 'https://yatra-ai.pages.dev', search: '', pathname: '/', hash: '', reload: () => {} },
  sessionStorage: createStorageMock(),
  localStorage: createStorageMock(),
};
globalThis.sessionStorage = globalThis.window.sessionStorage;
globalThis.localStorage = globalThis.window.localStorage;

const privacy = await import('../utils/privacyConfig.js');
const recovery = await import('../utils/chatErrorRecovery.js');
const api = await import('../services/api.js');

function makeSignedPayloadToken({ cid = 'cns_1', sub = 'guest_session:g1', ver = privacy.AI_DISCLOSURE_VERSION, expIso, sid = null, uid = null }) {
  const obj = { cid, sub, ver, exp: expIso };
  if (sid) obj.sid = sid;
  if (uid) obj.uid = uid;
  const b64 = Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
  return `${b64}.sig123456`;
}

test('Phase 8.8.172 Web Consent Scope: guest vs auth, outdated version, expired/mismatched token, tokenless guest rejection', () => {
  localStorage.clear();
  sessionStorage.clear();

  const freshGuestScope = privacy.buildAiConsentScope({ user: null, sessionId: 'sess-fresh' });
  assert.equal(freshGuestScope, 'guest:sess-fresh');
  assert.equal(privacy.hasAcceptedCurrentAiDisclosure(freshGuestScope), false);
  assert.equal(privacy.buildAiConsentScope({ user: null, sessionId: null }), privacy.UNINITIALIZED_GUEST_SCOPE);
  assert.equal(privacy.hasAcceptedCurrentAiDisclosure(privacy.UNINITIALIZED_GUEST_SCOPE), false);

  const authUserAScope = privacy.buildAiConsentScope({ user: { user_id: 'usr-A' } });
  const authUserBScope = privacy.buildAiConsentScope({ user: { user_id: 'usr-B' } });
  assert.equal(authUserAScope, 'auth:usr-A');
  assert.equal(privacy.hasAcceptedCurrentAiDisclosure(authUserAScope), false);

  // Valid guest token scoped to sess-1
  const futureExp = new Date(Date.now() + 3600_000).toISOString();
  const validGuestTok = makeSignedPayloadToken({ sub: 'guest_session:sess-1', expIso: futureExp, sid: 'sess-1' });
  privacy.setLocalAiDisclosureAck(privacy.AI_DISCLOSURE_VERSION, validGuestTok, { scopeKey: 'guest:sess-1' });
  assert.equal(privacy.hasAcceptedCurrentAiDisclosure('guest:sess-1'), true);
  assert.equal(privacy.hasAcceptedCurrentAiDisclosure('guest:sess-2'), false);
  assert.equal(privacy.hasAcceptedCurrentAiDisclosure(authUserAScope), false);
  assert.equal(privacy.hasAcceptedCurrentAiDisclosure(null), false, 'Scoped record never satisfies null/missing scope');
  assert.equal(privacy.hasAcceptedCurrentAiDisclosure(''), false);

  // Guest without token is rejected & cleared
  localStorage.setItem(
    'yatra_ai_external_disclosure_ack',
    JSON.stringify({ accepted: true, version: privacy.AI_DISCLOSURE_VERSION, ai_consent_token: null, scope_key: 'guest:sess-1' })
  );
  assert.equal(privacy.hasAcceptedCurrentAiDisclosure('guest:sess-1'), false);

  // Outdated version is rejected & cleared
  privacy.setLocalAiDisclosureAck('2024-01-01-old', validGuestTok, { scopeKey: 'guest:sess-1' });
  assert.equal(privacy.hasAcceptedCurrentAiDisclosure('guest:sess-1'), false);

  // Expired signed token is rejected
  const expiredTok = makeSignedPayloadToken({ sub: 'guest_session:sess-1', expIso: new Date(Date.now() - 60_000).toISOString(), sid: 'sess-1' });
  privacy.setLocalAiDisclosureAck(privacy.AI_DISCLOSURE_VERSION, expiredTok, { scopeKey: 'guest:sess-1' });
  assert.equal(privacy.hasAcceptedCurrentAiDisclosure('guest:sess-1'), false);

  // Account-bound consent works for User A (even DB-backed without token) and never leaks to User B
  privacy.setLocalAiDisclosureAck(privacy.AI_DISCLOSURE_VERSION, null, { scopeKey: authUserAScope });
  assert.equal(privacy.hasAcceptedCurrentAiDisclosure(authUserAScope), true);
  assert.equal(privacy.hasAcceptedCurrentAiDisclosure(authUserBScope), false);
  assert.equal(privacy.hasAcceptedCurrentAiDisclosure('guest:sess-1'), false);
});

test('Phase 8.8.172 Web HTTP 403 Recovery & Streaming: preserves structured detail, blocks fallback, uses effectiveSid', async () => {
  localStorage.clear();
  sessionStorage.clear();
  api.setAuthToken(null);

  const origFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => ({
      ok: false,
      status: 403,
      text: async () =>
        JSON.stringify({
          detail: {
            error_code: 'AI_DISCLOSURE_CONSENT_REQUIRED',
            required_version: privacy.AI_DISCLOSURE_VERSION,
            message: 'External AI processing disclosure (Groq) must be accepted before using AI-backed features.',
          },
        }),
    });

    await assert.rejects(
      () => api.streamChat({ message: 'Hello Katra', session_id: 'guest-stream-1' }),
      (err) => {
        assert.equal(err.status, 403);
        assert.equal(err.errorCode, 'AI_DISCLOSURE_CONSENT_REQUIRED');
        assert.equal(err.detail.required_version, privacy.AI_DISCLOSURE_VERSION);
        assert.equal(err.message, 'External AI processing disclosure (Groq) must be accepted before using AI-backed features.');
        assert.equal(recovery.shouldFallbackToNonStreamingChat(err), false, 'Streaming 403 consent error must NOT trigger POST /api/chat fallback');
        assert.ok(recovery.extractAiConsentRequiredError(err));
        const builtMsg = recovery.buildChatRecoveryMessage({ err, chatLanguagePref: 'hi', userText: 'नमस्ते' });
        assert.ok(!builtMsg.startsWith('{'), 'Raw JSON must never be rendered as message');
        return true;
      }
    );

    assert.equal(recovery.shouldFallbackToNonStreamingChat({ status: 401 }), false);
    assert.equal(recovery.shouldFallbackToNonStreamingChat({ status: 403 }), false);
    assert.equal(recovery.shouldFallbackToNonStreamingChat(new TypeError('Failed to fetch')), true);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('Phase 8.8.172 Web Persistence & Account Isolation: failed recordPolicyConsent writes nothing; User A -> User B switch isolates consent', async () => {
  localStorage.clear();
  sessionStorage.clear();
  api.setAuthToken(null);

  const origAdapter = api.client.defaults.adapter;
  try {
    // 1. Failed guest persistence must NOT write accepted local state
    api.setGuestSessionToken('gs-fail-1', 'gstok-1');
    api.client.defaults.adapter = async (cfg) => {
      if (cfg.url === '/api/auth/consent') {
        const err = new Error('Request failed with status code 500');
        err.response = {
          status: 500,
          data: { detail: { error_code: 'CONSENT_DB_ERROR', message: 'Temporary database issue.' } },
        };
        throw err;
      }
      return { status: 200, data: {}, headers: {}, config: cfg };
    };

    await assert.rejects(
      () => api.recordPolicyConsent({
        ai_disclosure_accepted: true,
        ai_disclosure_version: privacy.AI_DISCLOSURE_VERSION,
        session_id: 'gs-fail-1',
      }),
      /Temporary database issue/
    );
    assert.equal(privacy.hasAcceptedCurrentAiDisclosure('guest:gs-fail-1'), false);
    assert.equal(privacy.getLocalAiDisclosureAck(), null);

    // 2. Retry succeeds and writes scoped guest token
    const validGuestTok = makeSignedPayloadToken({
      cid: 'cns_g1',
      sub: 'guest_session:gs-fail-1',
      expIso: new Date(Date.now() + 3600_000).toISOString(),
      sid: 'gs-fail-1',
    });
    api.client.defaults.adapter = async (cfg) => ({
      status: 200,
      data: {
        status: 'success',
        consent: {
          consent_id: 'cns_g1',
          session_id: 'gs-fail-1',
          ai_disclosure_version: privacy.AI_DISCLOSURE_VERSION,
          ai_consent_token: validGuestTok,
        },
      },
      headers: {},
      config: cfg,
    });

    await api.recordPolicyConsent({
      ai_disclosure_accepted: true,
      ai_disclosure_version: privacy.AI_DISCLOSURE_VERSION,
      session_id: 'gs-fail-1',
    });
    assert.equal(privacy.hasAcceptedCurrentAiDisclosure('guest:gs-fail-1'), true);
    assert.equal(privacy.getLocalAiConsentToken('guest:gs-fail-1'), validGuestTok);

    // 3. User A logs in, accepts, logs out, User B logs in -> User A's consent never leaks to User B
    api.setAuthToken('tok-user-a', 'user-A');
    const tokA = makeSignedPayloadToken({
      cid: 'cns_a',
      sub: 'user-A',
      expIso: new Date(Date.now() + 3600_000).toISOString(),
      uid: 'user-A',
    });
    api.client.defaults.adapter = async (cfg) => ({
      status: 200,
      data: {
        status: 'success',
        consent: {
          consent_id: 'cns_a',
          user_id: 'user-A',
          ai_disclosure_version: privacy.AI_DISCLOSURE_VERSION,
          ai_consent_token: tokA,
        },
      },
      headers: {},
      config: cfg,
    });
    await api.recordPolicyConsent({
      ai_disclosure_accepted: true,
      ai_disclosure_version: privacy.AI_DISCLOSURE_VERSION,
      user_id: 'user-A',
    });
    assert.equal(privacy.hasAcceptedCurrentAiDisclosure('auth:user-A'), true);

    api.setAuthToken(null);
    assert.equal(privacy.hasAcceptedCurrentAiDisclosure('auth:user-A'), false);

    api.setAuthToken('tok-user-b', 'user-B');
    assert.equal(privacy.hasAcceptedCurrentAiDisclosure('auth:user-B'), false);
    assert.equal(privacy.getLocalAiConsentToken('auth:user-B'), null);
  } finally {
    api.client.defaults.adapter = origAdapter;
    api.setAuthToken(null);
  }
});

test('Phase 8.8.172 Web Component Wiring: AIChat, ItinerariesView, YatraBooking & App handle 403 recovery without duplicate messages or raw JSON', () => {
  const aiChat = fs.readFileSync(path.join(SRC_DIR, 'components/AIChat.jsx'), 'utf8');
  const itinView = fs.readFileSync(path.join(SRC_DIR, 'components/ItinerariesView.jsx'), 'utf8');
  const booking = fs.readFileSync(path.join(SRC_DIR, 'pages/YatraBooking.jsx'), 'utf8');
  const appSrc = fs.readFileSync(path.join(SRC_DIR, 'App.jsx'), 'utf8');

  // AIChat: separated conversationSid in streamChat & fallback, rollback on 403, single retry, no swallowed catch setting local ack
  assert.ok(aiChat.includes('session_id: conversationSid'), 'AIChat fallback must use conversationSid consistently with streamChat');
  assert.ok(aiChat.includes('extractAiConsentRequiredError(err)'), 'AIChat must catch structured 403 consent errors');
  assert.ok(aiChat.includes('prev.filter((m) => m.id !== userMsg.id && m.id !== assistantMsgId)'), 'AIChat must roll back unsent message so retry avoids duplicates');
  assert.ok(!aiChat.includes('ignore offline session init failures'), 'AIChat must not swallow consent persistence errors');
  assert.ok(aiChat.includes('data-testid="ai-disclosure-error"'), 'AIChat modal must render retryable persistence errors');

  // ItinerariesView: handles both preview & generation AI consent recovery and deterministic non-AI paths cleanly
  assert.ok(itinView.includes("kind: 'generateGuest'"));
  assert.ok(itinView.includes("kind: 'createAuth'"));
  assert.ok(itinView.includes('data-testid="itinerary-ai-disclosure-error"'));
  assert.ok(!itinView.includes('setLocalAiDisclosureAck(AI_DISCLOSURE_VERSION, null);'));

  // YatraBooking: handles 403 AI_DISCLOSURE_CONSENT_REQUIRED on searchYatra & date requery while keeping Katra-only design
  assert.ok(booking.includes('booking-ai-disclosure-modal'));
  assert.ok(booking.includes('booking-ai-disclosure-error'));
  assert.ok(booking.includes('extractAiConsentRequiredError'));
  assert.ok(booking.includes("kind: 'search'"));
  assert.ok(booking.includes("kind: 'dateRequery'"));
  assert.ok(booking.includes('KATRA_FIXED_DESTINATION'));

  // App syncs activeAuthUserId
  assert.ok(appSrc.includes('setAuthUserContext'));
});

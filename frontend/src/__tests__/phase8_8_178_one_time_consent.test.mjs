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
const api = await import('../services/api.js');

function makeSignedPayloadToken({ cid = 'cns_1', sub = 'guest_session:g1', ver = privacy.AI_DISCLOSURE_VERSION, expIso, sid = null, uid = null }) {
  const obj = { cid, sub, ver, exp: expIso };
  if (sid) obj.sid = sid;
  if (uid) obj.uid = uid;
  const b64 = Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
  return `${b64}.sig123456`;
}

function futureIso(hours = 24) {
  return new Date(Date.now() + hours * 3600_000).toISOString();
}

test('Phase 8.8.178 Web Guest Persistence: 10 prompts, New Chat, conversation switch & simulated page refresh/tab reopen require single acceptance', async () => {
  localStorage.clear();
  sessionStorage.clear();
  api.setAuthToken(null);

  const origAdapter = api.client.defaults.adapter;
  const origFetch = globalThis.fetch;
  const observedChatHeaders = [];
  let guestMintCalls = 0;
  let consentPostCalls = 0;

  try {
    api.client.defaults.adapter = async (config) => {
      const url = String(config.url || '');
      if (url.endsWith('/api/auth/guest-session')) {
        guestMintCalls += 1;
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: { session_id: 'guest-stable-web-1', guest_session_token: 'gtok-stable-web-1' },
        };
      }
      if (url.endsWith('/api/auth/consent')) {
        consentPostCalls += 1;
        const tok = makeSignedPayloadToken({
          cid: 'cns_web_1',
          sub: 'guest_session:guest-stable-web-1',
          expIso: futureIso(48),
          sid: 'guest-stable-web-1',
        });
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            status: 'ok',
            consent: {
              session_id: 'guest-stable-web-1',
              ai_disclosure_accepted: true,
              ai_disclosure_version: privacy.AI_DISCLOSURE_VERSION,
              ai_consent_token: tok,
            },
          },
        };
      }
      if (url.endsWith('/api/chat')) {
        observedChatHeaders.push({
          url,
          body: typeof config.data === 'string' ? JSON.parse(config.data) : config.data,
          headers: { ...(config.headers || {}) },
        });
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: { response: 'Jai Mata Di', session_id: JSON.parse(config.data).session_id },
        };
      }
      throw new Error(`Unexpected axios url: ${url}`);
    };

    globalThis.fetch = async (url, init) => {
      observedChatHeaders.push({
        url,
        body: JSON.parse(init.body),
        headers: { ...(init.headers || {}) },
      });
      return {
        ok: true,
        status: 200,
        headers: { get: () => 'text/event-stream' },
        body: new ReadableStream({
          start(controller) {
            const enc = new TextEncoder();
            const bodyObj = JSON.parse(init.body);
            controller.enqueue(enc.encode('data: {"type":"token","content":"Om "}\n\n'));
            controller.enqueue(enc.encode(`data: {"type":"done","response":{"response":"Om ","session_id":"${bodyObj.session_id}"}}\n\n`));
            controller.close();
          },
        }),
      };
    };

    // Guest has never consented yet
    assert.equal(privacy.hasAcceptedCurrentAiDisclosure(privacy.buildAiConsentScope({ user: null, sessionId: null })), false);

    // Accept once
    await api.recordPolicyConsent({
      ai_disclosure_accepted: true,
      ai_disclosure_version: privacy.AI_DISCLOSURE_VERSION,
      scope: 'external_ai_groq',
    });
    assert.equal(guestMintCalls, 1);
    assert.equal(consentPostCalls, 1);
    assert.equal(api.getActiveGuestSessionId(), 'guest-stable-web-1');

    // Simulate 10 prompts across New Chat and conversation switching (both chat & streamChat + itinerary + booking scopes)
    const convIds = ['conv-a1', 'conv-a2', 'conv-a3', 'conv-a1', 'conv-b1', 'conv-b2', 'conv-b3', 'conv-c1', 'conv-c2', 'conv-c3'];
    for (let i = 0; i < convIds.length; i++) {
      const convId = convIds[i];
      // Simulate frontend modal gate check across Chat / Itinerary / Booking
      const scope = privacy.buildAiConsentScope({ user: null, sessionId: api.getActiveGuestSessionId() });
      assert.equal(scope, 'guest:guest-stable-web-1');
      assert.equal(privacy.hasAcceptedCurrentAiDisclosure(scope), true, `Prompt ${i + 1} must NOT re-prompt`);

      if (i % 2 === 0) {
        await api.sendChat({ message: `Prompt ${i + 1}`, session_id: convId });
      } else {
        await api.streamChat({ message: `Prompt ${i + 1}`, session_id: convId });
      }
    }

    assert.equal(observedChatHeaders.length, 10);
    for (let i = 0; i < observedChatHeaders.length; i++) {
      const entry = observedChatHeaders[i];
      assert.equal(entry.body.session_id, convIds[i], 'Conversation session_id must remain independent');
      assert.equal(entry.headers['X-Guest-Session-Id'], 'guest-stable-web-1', 'Stable guest ID must be attached');
      assert.equal(entry.headers['X-Guest-Session-Token'], 'gtok-stable-web-1', 'Stable guest capability token must be attached');
      assert.ok(entry.headers['X-AI-Consent-Token'], 'Signed consent token must be attached across New Chats');
    }

    // Simulate Web browser page refresh & new tab reopen: sessionStorage cleared, fresh module import reads localStorage
    sessionStorage.clear();
    const privacyReloaded = await import('../utils/privacyConfig.js?reloaded=web_178');
    const apiReloaded = await import('../services/api.js?reloaded=web_178');
    assert.equal(apiReloaded.getActiveGuestSessionId(), 'guest-stable-web-1');
    assert.equal(apiReloaded.getGuestSessionToken('guest-stable-web-1'), 'gtok-stable-web-1');
    assert.equal(privacyReloaded.hasAcceptedCurrentAiDisclosure('guest:guest-stable-web-1'), true);
    assert.equal(consentPostCalls, 1, 'Total consent POSTs across entire lifecycle must remain 1');
  } finally {
    api.client.defaults.adapter = origAdapter;
    globalThis.fetch = origFetch;
  }
});

test('Phase 8.8.178 Web Stale Guest Session Refresh: expired 403 GUEST_SESSION_REQUIRED rotates guest identity once', async () => {
  localStorage.clear();
  sessionStorage.clear();
  api.setAuthToken(null);

  const origAdapter = api.client.defaults.adapter;
  try {
    // Plant an expired/stale guest session in storage
    localStorage.setItem('yatra_active_guest_sid_v1', 'guest-stale-old');
    localStorage.setItem('yatra_guest_session_tokens', JSON.stringify({ 'guest-stale-old': 'gtok-stale-old' }));

    let consentAttempt = 0;
    api.client.defaults.adapter = async (config) => {
      const url = String(config.url || '');
      if (url.endsWith('/api/auth/consent')) {
        consentAttempt += 1;
        if (consentAttempt === 1) {
          const err = new Error('Guest session expired');
          err.response = { status: 403, data: { detail: { error_code: 'GUEST_SESSION_REQUIRED' } } };
          throw err;
        }
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            status: 'ok',
            consent: {
              session_id: 'guest-fresh-2',
              ai_disclosure_accepted: true,
              ai_disclosure_version: privacy.AI_DISCLOSURE_VERSION,
              ai_consent_token: makeSignedPayloadToken({
                cid: 'cns_fresh_2',
                sub: 'guest_session:guest-fresh-2',
                expIso: futureIso(24),
                sid: 'guest-fresh-2',
              }),
            },
          },
        };
      }
      if (url.endsWith('/api/auth/guest-session')) {
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: { session_id: 'guest-fresh-2', guest_session_token: 'gtok-fresh-2' },
        };
      }
      throw new Error(`Unexpected url: ${url}`);
    };

    const res = await api.recordPolicyConsent({
      ai_disclosure_accepted: true,
      ai_disclosure_version: privacy.AI_DISCLOSURE_VERSION,
      scope: 'external_ai_groq',
    });
    assert.equal(consentAttempt, 2);
    assert.equal(res.consent.session_id, 'guest-fresh-2');
    assert.equal(api.getActiveGuestSessionId(), 'guest-fresh-2');
    assert.equal(api.getGuestSessionToken('guest-stale-old'), null);
    assert.equal(privacy.hasAcceptedCurrentAiDisclosure('guest:guest-fresh-2'), true);
  } finally {
    api.client.defaults.adapter = origAdapter;
  }
});

test('Phase 8.8.178 Web Auth Rehydration & Isolation: logout->login User A, User A->B->A, cookie refresh, zero guest headers', async () => {
  localStorage.clear();
  sessionStorage.clear();
  api.setAuthToken(null);

  const origAdapter = api.client.defaults.adapter;
  const origFetch = globalThis.fetch;
  const authReqSnapshots = [];

  try {
    // Seed prior guest session & consent first
    const guestTok = makeSignedPayloadToken({
      cid: 'cns_g9',
      sub: 'guest_session:guest-web-9',
      expIso: futureIso(24),
      sid: 'guest-web-9',
    });
    api.setGuestSessionToken('guest-web-9', 'gtok-web-9');
    privacy.setLocalAiDisclosureAck(privacy.AI_DISCLOSURE_VERSION, guestTok, { scopeKey: 'guest:guest-web-9' });

    const serverConsentDb = new Map();
    let currentMockAccount = 'user-A';

    api.client.defaults.adapter = async (config) => {
      const url = String(config.url || '');
      if (url.endsWith('/api/auth/verify-otp')) {
        const body = typeof config.data === 'string' ? JSON.parse(config.data) : config.data;
        currentMockAccount = body.email.includes('userb') ? 'user-B' : 'user-A';
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            session_token: `jwt-${currentMockAccount}`,
            user: { user_id: currentMockAccount, email: body.email },
            ai_disclosure_consent: {
              accepted: Boolean(serverConsentDb.get(currentMockAccount)),
              version: serverConsentDb.get(currentMockAccount) ? privacy.AI_DISCLOSURE_VERSION : null,
              user_id: currentMockAccount,
            },
          },
        };
      }
      if (url.endsWith('/api/auth/consent')) {
        const acceptedUid = config.headers?.Authorization?.includes('user-B') || currentMockAccount === 'user-B' ? 'user-B' : 'user-A';
        serverConsentDb.set(acceptedUid, true);
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            status: 'ok',
            consent: {
              user_id: acceptedUid,
              ai_disclosure_accepted: true,
              ai_disclosure_version: privacy.AI_DISCLOSURE_VERSION,
              ai_consent_token: makeSignedPayloadToken({
                cid: `cns_${acceptedUid}`,
                sub: `user:${acceptedUid}`,
                expIso: futureIso(24),
                uid: acceptedUid,
              }),
            },
          },
        };
      }
      if (url.endsWith('/api/auth/me')) {
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            authenticated: true,
            user: { user_id: currentMockAccount, email: `${currentMockAccount}@example.com` },
            ai_disclosure_consent: {
              accepted: Boolean(serverConsentDb.get(currentMockAccount)),
              version: serverConsentDb.get(currentMockAccount) ? privacy.AI_DISCLOSURE_VERSION : null,
              user_id: currentMockAccount,
            },
          },
        };
      }
      if (url.endsWith('/api/auth/privacy-policy')) {
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            ai_disclosure_consent: {
              accepted: Boolean(serverConsentDb.get(currentMockAccount)),
              version: serverConsentDb.get(currentMockAccount) ? privacy.AI_DISCLOSURE_VERSION : null,
              user_id: currentMockAccount,
            },
          },
        };
      }
      if (url.endsWith('/api/chat')) {
        authReqSnapshots.push({ headers: { ...(config.headers || {}) }, body: JSON.parse(config.data) });
        return { status: 200, statusText: 'OK', headers: {}, config, data: { response: 'ok' } };
      }
      throw new Error(`Unexpected url: ${url}`);
    };

    globalThis.fetch = async (url, init) => {
      authReqSnapshots.push({ headers: { ...(init.headers || {}) }, body: JSON.parse(init.body) });
      return {
        ok: true,
        status: 200,
        headers: { get: () => 'text/event-stream' },
        body: new ReadableStream({
          start(controller) {
            controller.enqueue(new TextEncoder().encode('data: {"type":"done","response":{"response":"ok"}}\n\n'));
            controller.close();
          },
        }),
      };
    };

    // 1. User A logs in: guest consent NEVER transfers to User A
    await api.verifyOtp('usera@example.com', '123456', { termsAccepted: true, privacyAccepted: true });
    assert.equal(privacy.hasAcceptedCurrentAiDisclosure('guest:guest-web-9'), false);
    assert.equal(privacy.hasAcceptedCurrentAiDisclosure('auth:user-A'), false);

    // 2. User A accepts once
    await api.recordPolicyConsent({
      ai_disclosure_accepted: true,
      ai_disclosure_version: privacy.AI_DISCLOSURE_VERSION,
      user_id: 'user-A',
    });
    assert.equal(privacy.hasAcceptedCurrentAiDisclosure('auth:user-A'), true);

    // Re-seed stray guest token into localStorage and verify authenticated calls NEVER leak guest headers
    api.setGuestSessionToken('guest-stray-1', 'gtok-stray-1');
    await api.sendChat({ message: 'Hi A', session_id: 'conv-auth-1' });
    await api.streamChat({ message: 'Hi A stream', session_id: 'conv-auth-2' });
    assert.equal(authReqSnapshots.length, 2);
    for (const req of authReqSnapshots) {
      assert.equal(req.headers['X-Guest-Session-Id'], undefined);
      assert.equal(req.headers['X-Guest-Session-Token'], undefined);
      assert.equal(req.headers['X-Guest-Conversation-Token'], undefined);
    }

    // 3. Logout clears local auth cache; logging back in as User A rehydrates accepted=true without prompting
    api.setAuthToken(null);
    assert.equal(privacy.hasAcceptedCurrentAiDisclosure('auth:user-A'), false);

    await api.verifyOtp('usera@example.com', '123456', { termsAccepted: true, privacyAccepted: true });
    assert.equal(privacy.hasAcceptedCurrentAiDisclosure('auth:user-A'), true, 'Returning User A must reuse consent after re-login');

    // 4. Logout User A -> Login User B: User B must prompt (isolated), then accept -> User A stays isolated when switching back
    api.setAuthToken(null);
    await api.verifyOtp('userb@example.com', '123456', { termsAccepted: true, privacyAccepted: true });
    assert.equal(privacy.hasAcceptedCurrentAiDisclosure('auth:user-B'), false, 'User B must NOT inherit User A consent');
    assert.equal(privacy.hasAcceptedCurrentAiDisclosure('auth:user-A'), false);

    // 5. Simulate Web cookie-only browser refresh (currentToken === null, getAuthMe returns authenticated user-A)
    currentMockAccount = 'user-A';
    api.setAuthToken(null);
    await api.getAuthMe();
    assert.equal(api.getAuthToken(), null);
    assert.equal(api.getAuthUserId(), 'user-A');
    assert.equal(privacy.hasAcceptedCurrentAiDisclosure('auth:user-A'), true, 'Cookie-only getAuthMe refresh must rehydrate auth:user-A');

    // Cookie-authenticated sendChat with currentToken===null & activeAuthUserId==='user-A' must NOT send guest headers
    api.setGuestSessionToken('conv-cookie-1', 'gtok-leaked');
    await api.sendChat({ message: 'Cookie chat', session_id: 'conv-cookie-1' });
    const lastSnap = authReqSnapshots[authReqSnapshots.length - 1];
    assert.equal(lastSnap.headers['X-Guest-Session-Token'], undefined);
    assert.equal(lastSnap.headers['X-Guest-Session-Id'], undefined);
  } finally {
    api.client.defaults.adapter = origAdapter;
    globalThis.fetch = origFetch;
  }
});

test('Phase 8.8.178 Web Cross-Feature Static Contracts: App, AIChat, ItinerariesView & YatraBooking separate conversation IDs from guest identity', () => {
  const appSrc = fs.readFileSync(path.join(SRC_DIR, 'App.jsx'), 'utf8');
  const chatSrc = fs.readFileSync(path.join(SRC_DIR, 'components/AIChat.jsx'), 'utf8');
  const itinsSrc = fs.readFileSync(path.join(SRC_DIR, 'components/ItinerariesView.jsx'), 'utf8');
  const bookingSrc = fs.readFileSync(path.join(SRC_DIR, 'pages/YatraBooking.jsx'), 'utf8');

  assert.ok(appSrc.includes('if (getAuthToken()) {\n            setAuthToken(null);'), 'App.jsx must not call setAuthToken(null) on unauthenticated guest page load');
  assert.ok(appSrc.includes('hydrateAuthAiConsent'), 'App.jsx must hydrate auth consent on AuthModal success');

  assert.ok(chatSrc.includes('const consentGuestSid = !user ? (getActiveGuestSessionId() || null) : null;'));
  assert.ok(chatSrc.includes('const conversationSid = overrideSessionId || chatState.session_id || null;'));
  assert.ok(chatSrc.includes('sessionId: consentGuestSid'));
  assert.ok(!chatSrc.includes('setChatState((prev) => ({ ...prev, session_id: gs.session_id }))'));

  assert.ok(!itinsSrc.includes('sessionId: !user ? (selectedDetail?.session_id'), 'ItinerariesView must not confuse itinerary session_id with consent identity');
  assert.ok(itinsSrc.includes('sessionId: !user ? (getActiveGuestSessionId() || null) : null'));

  assert.ok(bookingSrc.includes('const consentGuestSid = !activeUser ? (getActiveGuestSessionId() || null) : null;'));
  assert.ok(bookingSrc.includes('const bookingSessionId = overrideSessionId || sessionId || null;'));
  assert.ok(bookingSrc.includes('sessionId: consentGuestSid'));
});

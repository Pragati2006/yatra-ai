import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SRC_DIR = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(SRC_DIR, '..', '..');
const require = createRequire(import.meta.url);
const babel = require(path.join(REPO_ROOT, 'android', 'node_modules', '@babel', 'core'));

function createStorageMock() {
  const store = new Map();
  return {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: (k) => { store.delete(k); },
    clear: () => { store.clear(); },
    _rawMap: store,
  };
}

globalThis.window = {
  location: { href: 'https://yatra-ai.pages.dev/', origin: 'https://yatra-ai.pages.dev', search: '', pathname: '/', hash: '', reload: () => {} },
  sessionStorage: createStorageMock(),
  localStorage: createStorageMock(),
  scrollTo: () => {},
  HTMLElement: class {},
};
globalThis.sessionStorage = globalThis.window.sessionStorage;
globalThis.localStorage = globalThis.window.localStorage;
globalThis.Element = class {};

const privacy = await import('../utils/privacyConfig.js');
const api = await import('../services/api.js');

function makeSignedPayloadToken({ cid = 'cns_1', sub = 'guest_session:g1', ver = privacy.AI_DISCLOSURE_VERSION, expIso, sid = null, uid = null }) {
  const obj = { cid, sub, ver, exp: expIso };
  if (sid) obj.sid = sid;
  if (uid) obj.uid = uid;
  const b64 = Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
  return `${b64}.sig180`;
}

function futureIso(hours = 24) {
  return new Date(Date.now() + hours * 3600_000).toISOString();
}

const stubComp = (name) => {
  const fn = (p) => ({ type: name, props: p || {} });
  fn.__stubName = name;
  return { default: fn, __esModule: true };
};

/**
 * Headless React harness using Babel from android/node_modules so real AIChat.jsx & YatraBooking.jsx
 * execute cleanly in Node without installing extra test dependencies.
 */
function createWebComponentHarness(moduleOverrides = {}) {
  const states = [];
  const refs = [];
  const effects = [];
  const effectDeps = [];
  const effectCleanups = [];
  let hookIdx = 0;
  let refIdx = 0;
  let effectIdx = 0;
  let lastTree = null;
  let currentComp = null;
  let currentProps = {};
  const cache = new Map();

  if (typeof globalThis.window !== 'undefined') {
    globalThis.window.scrollTo = globalThis.window.scrollTo || (() => {});
  }

  const depsChanged = (prev, next) => {
    if (next === undefined) return true;
    if (!prev || prev.length !== next.length) return true;
    for (let i = 0; i < next.length; i += 1) {
      if (!Object.is(prev[i], next[i])) return true;
    }
    return false;
  };

  const flushEffects = () => {
    for (let i = 0; i < effects.length; i += 1) {
      const pending = effects[i];
      if (!pending) continue;
      effects[i] = null;
      if (typeof effectCleanups[i] === 'function') {
        try {
          effectCleanups[i]();
        } catch {
          // ignore cleanup errors in stub DOM
        }
      }
      const cleanup = pending();
      effectCleanups[i] = typeof cleanup === 'function' ? cleanup : null;
    }
  };

  const jsxFn = (type, props, key) => {
    if (typeof type === 'function' && type.__stubName) {
      return { type: type.__stubName, props: props || {}, key };
    }
    return { type, props: props || {}, key };
  };
  const MockReact = {
    default: null,
    createElement: (type, props, ...children) => ({
      type,
      props: { ...(props || {}), children: children.length <= 1 ? children[0] : children },
    }),
    Fragment: ({ children }) => children,
    useState: (init) => {
      const i = hookIdx++;
      if (!(i in states)) {
        states[i] = typeof init === 'function' ? init() : init;
      }
      const setState = (val) => {
        states[i] = typeof val === 'function' ? val(states[i]) : val;
      };
      return [states[i], setState];
    },
    useRef: (init) => {
      const i = refIdx++;
      if (!(i in refs)) {
        refs[i] = { current: init };
      }
      return refs[i];
    },
    useEffect: (cb, deps) => {
      const i = effectIdx++;
      if (depsChanged(effectDeps[i], deps)) {
        effectDeps[i] = deps;
        effects[i] = cb;
      }
    },
    useCallback: (fn) => fn,
    useMemo: (fn) => fn(),
    createContext: (def) => ({
      Provider: ({ children }) => children,
      Consumer: ({ children }) => (typeof children === 'function' ? children(def) : children),
      _defaultValue: def,
    }),
    useContext: (ctx) => ctx?._defaultValue,
    memo: (c) => c,
    forwardRef: (fn) => (props) => fn(props, null),
    cloneElement: (el, p) => (el ? { ...el, props: { ...(el.props || {}), ...(p || {}) } } : el),
  };
  MockReact.default = MockReact;

  const makeIconProxy = () =>
    new Proxy(
      {},
      {
        get: (_, prop) => {
          if (prop === '__esModule') return true;
          return (p) => jsxFn(String(prop), p);
        },
      }
    );

  const loadModule = (absPath) => {
    const cleanAbs = path.resolve(absPath);
    if (cache.has(cleanAbs)) return cache.get(cleanAbs).exports;
    const mod = { exports: {} };
    cache.set(cleanAbs, mod);
    const code = fs.readFileSync(cleanAbs, 'utf8');
    const out = babel.transformSync(code, {
      filename: cleanAbs,
      plugins: [
        [require.resolve(path.join(REPO_ROOT, 'android', 'node_modules', '@babel', 'plugin-transform-react-jsx')), { runtime: 'automatic' }],
        [require.resolve(path.join(REPO_ROOT, 'android', 'node_modules', '@babel', 'plugin-transform-modules-commonjs'))],
      ],
    });
    const localRequire = (spec) => {
      if (spec === 'react') return MockReact;
      if (spec === 'react/jsx-runtime') return { jsx: jsxFn, jsxs: jsxFn, Fragment: MockReact.Fragment };
      if (spec === 'lucide-react') return makeIconProxy();
      if (moduleOverrides[spec]) return moduleOverrides[spec];
      if (spec.endsWith('.css')) return {};
      if (spec.startsWith('.')) {
        const resolvedBase = path.resolve(path.dirname(cleanAbs), spec);
        const normResolved = resolvedBase.replace(/\\/g, '/').replace(/\.(jsx?|mjs)$/, '');
        for (const [ovKey, ovVal] of Object.entries(moduleOverrides)) {
          const cleanOv = ovKey.replace(/\\/g, '/').replace(/^(\.\.?\/)+/, '').replace(/\.(jsx?|mjs)$/, '');
          const srcResolved = path.resolve(SRC_DIR, cleanOv).replace(/\\/g, '/');
          if (normResolved === srcResolved || normResolved.endsWith('/' + cleanOv)) {
            return ovVal;
          }
        }
        for (const cand of [resolvedBase, `${resolvedBase}.jsx`, `${resolvedBase}.js`]) {
          if (fs.existsSync(cand) && fs.statSync(cand).isFile()) {
            return loadModule(cand);
          }
        }
        return new Proxy(() => null, {
          get: (t, p) => (p === '__esModule' ? true : p === 'default' ? t : () => null),
        });
      }
      return require(spec);
    };
    const fn = new Function('require', 'module', 'exports', '__filename', '__dirname', out.code);
    fn(localRequire, mod, mod.exports, cleanAbs, path.dirname(cleanAbs));
    return mod.exports;
  };

  const render = (relPath, props = {}) => {
    currentComp = loadModule(path.join(SRC_DIR, relPath)).default;
    currentProps = props;
    hookIdx = 0;
    refIdx = 0;
    effectIdx = 0;
    lastTree = currentComp(currentProps);
    flushEffects();
    return lastTree;
  };

  const rerender = (nextProps = null) => {
    if (nextProps) currentProps = { ...currentProps, ...nextProps };
    hookIdx = 0;
    refIdx = 0;
    effectIdx = 0;
    lastTree = currentComp(currentProps);
    flushEffects();
    return lastTree;
  };

  const findAll = (predicate, node = lastTree, acc = [], seen = new WeakSet()) => {
    if (!node || typeof node !== 'object') return acc;
    if (seen.has(node)) return acc;
    seen.add(node);
    if (Array.isArray(node)) {
      for (const child of node) findAll(predicate, child, acc, seen);
      return acc;
    }
    if (predicate(node)) acc.push(node);
    if (node.props?.children) findAll(predicate, node.props.children, acc, seen);
    return acc;
  };

  return { render, rerender, findAll, loadModule };
}

test('Phase 8.8.180 Behavioral Component Test (FIND-179-01): AIChat preserves conversation session_id independently of consent identity', async () => {
  localStorage.clear();
  sessionStorage.clear();

  const streamPayloads = [];
  const sendPayloads = [];
  const consentCalls = [];
  let activeGuestId = 'guest-stable-web-180';
  let localConsentAccepted = false;
  let forceStreamFailOnce = false;

  const apiStub = {
    streamChat: async (payload) => {
      streamPayloads.push(payload);
      if (forceStreamFailOnce) {
        forceStreamFailOnce = false;
        const err = new Error('Network Error');
        err.code = 'ERR_NETWORK';
        throw err;
      }
      return { reply: 'Jai Mata Di', session_id: payload.session_id };
    },
    sendChat: async (payload) => {
      sendPayloads.push(payload);
      return { reply: 'Fallback ok', session_id: payload.session_id };
    },
    getChatHistory: async () => ({ messages: [] }),
    ensureGuestSession: async (pref) => ({ session_id: pref || activeGuestId, guest_session_token: 'gtok-180' }),
    getGuestSessionToken: () => 'gtok-180',
    getActiveGuestSessionId: () => activeGuestId,
    clearGuestSessionToken: () => {},
    saveConversation: async () => {},
    saveLocalGuestConversation: () => {},
    recordPolicyConsent: async (p) => {
      consentCalls.push(p);
      localConsentAccepted = true;
      return {
        status: 'success',
        consent: {
          session_id: p.session_id || activeGuestId,
          user_id: p.user_id || null,
          ai_consent_token: makeSignedPayloadToken({
            cid: 'cns_comp_1',
            sub: p.user_id ? `user:${p.user_id}` : `guest_session:${activeGuestId}`,
            expIso: futureIso(24),
            sid: p.user_id ? null : activeGuestId,
            uid: p.user_id || null,
          }),
        },
      };
    },
  };

  const privacyStub = {
    AI_DISCLOSURE_VERSION: privacy.AI_DISCLOSURE_VERSION,
    DEFAULT_PRIVACY_BUNDLE: privacy.DEFAULT_PRIVACY_BUNDLE,
    buildAiConsentScope: privacy.buildAiConsentScope,
    clearInvalidAiConsentRecord: () => { localConsentAccepted = false; },
    hasAcceptedCurrentAiDisclosure: (scope) => {
      if (!scope || scope === privacy.UNINITIALIZED_GUEST_SCOPE) return false;
      return localConsentAccepted;
    },
  };

  const langStub = {
    useLanguage: () => ({ chatLanguagePref: 'en-IN', t: (_k, d) => d || _k }),
  };

  const h = createWebComponentHarness({
    'services/api': apiStub,
    'utils/privacyConfig': privacyStub,
    'i18n/LanguageContext': langStub,
    'utils/chatErrorRecovery': {
      buildChatRecoveryMessage: () => 'err',
      extractAiConsentRequiredError: () => null,
      resolveErrorLangForChat: () => 'en',
      shouldFallbackToNonStreamingChat: (e) => e?.code === 'ERR_NETWORK',
    },
    'utils/tts': { stopWebSpeech: () => {} },
    'utils/bookingHandoff': { normalizeChatBookingHandoff: (d) => d },
    'components/chat/WelcomeScreen': stubComp('WelcomeScreen'),
    'components/chat/MessageItem': stubComp('MessageItem'),
    'components/chat/MessageComposer': stubComp('MessageComposer'),
  });

  // Case A: Authenticated user retains conversation session_id (NEVER null)
  localConsentAccepted = true;
  h.render('components/AIChat.jsx', {
    user: { user_id: 'usr-auth-180', email: 'a@example.com' },
    sharedSessionId: 'auth-conv-42',
  });
  let composer = h.findAll((n) => n.type === 'MessageComposer')[0];
  await composer.props.onSend('Plan my darshan');
  assert.equal(streamPayloads.length, 1);
  assert.equal(streamPayloads[0].session_id, 'auth-conv-42', 'Authenticated send MUST preserve conversation session_id');

  // Case B: Guest user — first send triggers modal, accept binds consent to guest-stable-web-180 without overwriting conv-guest-1
  sessionStorage.clear();
  const hGuest = createWebComponentHarness({
    'services/api': apiStub,
    'utils/privacyConfig': privacyStub,
    'i18n/LanguageContext': langStub,
    'utils/chatErrorRecovery': {
      buildChatRecoveryMessage: () => 'err',
      extractAiConsentRequiredError: () => null,
      resolveErrorLangForChat: () => 'en',
      shouldFallbackToNonStreamingChat: (e) => e?.code === 'ERR_NETWORK',
    },
    'utils/tts': { stopWebSpeech: () => {} },
    'utils/bookingHandoff': { normalizeChatBookingHandoff: (d) => d },
    'components/chat/WelcomeScreen': stubComp('WelcomeScreen'),
    'components/chat/MessageItem': stubComp('MessageItem'),
    'components/chat/MessageComposer': stubComp('MessageComposer'),
  });

  localConsentAccepted = false;
  hGuest.render('components/AIChat.jsx', {
    user: null,
    sharedSessionId: 'conv-guest-1',
  });
  composer = hGuest.findAll((n) => n.type === 'MessageComposer')[0];
  await composer.props.onSend('Weather at Katra?');
  assert.equal(streamPayloads.length, 1, 'Should wait for modal acceptance first');

  hGuest.rerender();
  const checkbox = hGuest.findAll((n) => n.props?.['data-testid'] === 'ai-disclosure-checkbox')[0];
  assert.ok(checkbox, 'AI disclosure checkbox should render');
  checkbox.props.onChange({ target: { checked: true } });
  hGuest.rerender();
  const acceptBtn = hGuest.findAll((n) => n.props?.['data-testid'] === 'ai-disclosure-accept-btn')[0];
  assert.ok(acceptBtn, 'AI disclosure modal accept button should render');
  await acceptBtn.props.onClick();

  assert.equal(consentCalls.length, 1);
  assert.equal(consentCalls[0].session_id, activeGuestId, 'Consent must bind to stable guest identity');
  assert.equal(streamPayloads.length, 2);
  assert.equal(streamPayloads[1].session_id, 'conv-guest-1', 'Guest chat send MUST preserve conv-guest-1 instead of overwriting with activeGuestId');

  // Non-streaming fallback after stream error ALSO uses conversation ID
  forceStreamFailOnce = true;
  hGuest.rerender();
  composer = hGuest.findAll((n) => n.type === 'MessageComposer')[0];
  await composer.props.onSend('Hotel options?');
  assert.equal(sendPayloads.length, 1);
  assert.equal(sendPayloads[0].session_id, 'conv-guest-1', 'sendChat fallback MUST keep conversation session_id');
});

test('Phase 8.8.180 Behavioral Component Test (FIND-179-03): YatraBooking preserves booking sessionId for auth & guest searches/date requeries', async () => {
  localStorage.clear();
  sessionStorage.clear();

  const searchYatraCalls = [];
  const scopeChecks = [];
  let activeGuestId = 'guest-stable-web-180';

  const apiStub = {
    searchYatra: async (payload) => {
      searchYatraCalls.push(payload);
      return {
        status: 'SUCCESS',
        session_id: typeof payload === 'object' ? payload.session_id : 'yatra-minted-9',
        request: { origin: 'New Delhi', destination: 'Katra' },
        plan: { options: [{ id: 'opt-1', mode: 'train' }], hotel: { id: 'h-1' }, selected_option: { id: 'opt-1', mode: 'train' } },
      };
    },
    getSightseeing: async () => [],
    generateItinerary: async () => ({}),
    authorizePlan: async () => ({}),
    confirmBooking: async () => ({}),
    requestOtp: async () => ({}),
    verifyOtp: async () => ({}),
    recordPolicyConsent: async () => ({ status: 'success', consent: {} }),
    ensureGuestSession: async (pref) => ({ session_id: pref || activeGuestId, guest_session_token: 'gtok-180' }),
    getActiveGuestSessionId: () => activeGuestId,
    fetchBookingPdf: async () => new Blob([]),
    saveBooking: async () => ({}),
    setAuthUserContext: () => {},
    getAuthMe: async () => ({ authenticated: false, user: null }),
  };

  const privacyStub = {
    AI_DISCLOSURE_VERSION: privacy.AI_DISCLOSURE_VERSION,
    DEFAULT_PRIVACY_BUNDLE: privacy.DEFAULT_PRIVACY_BUNDLE,
    buildAiConsentScope: (args) => {
      const sc = privacy.buildAiConsentScope(args);
      scopeChecks.push(sc);
      return sc;
    },
    clearInvalidAiConsentRecord: () => {},
    hasAcceptedCurrentAiDisclosure: () => true,
  };

  const makeHarness = () =>
    createWebComponentHarness({
      'services/api': apiStub,
      'utils/privacyConfig': privacyStub,
      'i18n/LanguageContext': { useLanguage: () => ({ t: (_k, d) => d || _k }) },
      'utils/chatErrorRecovery': { extractAiConsentRequiredError: () => null },
      'utils/bookingDates': {
        getLocalTodayIsoDate: () => '2026-12-14',
        addDaysLocalIsoDate: () => '2026-12-18',
        computeInclusiveDurationDays: () => 4,
        deriveHotelNights: () => 3,
        evaluateDraftTravelDate: () => ({ isStalePast: false, date: null, notice: '' }),
      },
      'utils/transportCatalog': {
        KATRA_FIXED_DESTINATION: 'Shri Mata Vaishno Devi (Katra)',
        buildNonKatraTransportHandoffParams: () => ({}),
        isKatraPilgrimageDestination: () => true,
      },
      'utils/bookingDraftStorage': {
        getWebBookingDraft: () => null,
        saveWebBookingDraft: () => {},
        clearWebBookingDraft: () => {},
      },
      'utils/bookingHandoff': { normalizeChatBookingHandoff: (d) => d },
      'components/TravelSearch': stubComp('TravelSearch'),
      'components/RecommendedYatra': stubComp('RecommendedYatra'),
      'components/BookingConfirmation': stubComp('BookingConfirmation'),
      'components/AuthModal': stubComp('AuthModal'),
    });

  // 1. Authenticated user preserves booking workflow session_id (NOT null!)
  const hAuth = makeHarness();
  hAuth.render('pages/YatraBooking.jsx', {
    currentUser: { user_id: 'usr-book-1', email: 'b@example.com' },
    initialSearchParams: { sessionId: 'auth-booking-sess-1', planningMode: 'form', origin: 'New Delhi' },
  });
  let tsAuth = hAuth.findAll((n) => n.type === 'TravelSearch')[0];
  await tsAuth.props.onSearch({ queryText: 'Plan trip from New Delhi', origin: 'New Delhi' });
  assert.equal(searchYatraCalls.length, 1);
  assert.equal(searchYatraCalls[0].session_id, 'auth-booking-sess-1', 'Authenticated search MUST retain booking session_id');

  // 2. Guest user checks consent against activeGuestId, preserves booking session_id across search AND date requery
  const hGuest = makeHarness();
  hGuest.render('pages/YatraBooking.jsx', {
    currentUser: null,
    initialSearchParams: { sessionId: 'guest-book-sess-77', planningMode: 'form', origin: 'Mumbai' },
  });
  const tsGuest = hGuest.findAll((n) => n.type === 'TravelSearch')[0];
  await tsGuest.props.onSearch({ queryText: 'Plan trip from Mumbai', origin: 'Mumbai' });
  assert.equal(searchYatraCalls[1].session_id, 'guest-book-sess-77');
  assert.equal(scopeChecks[scopeChecks.length - 1], `guest:${activeGuestId}`, 'Consent scope MUST stay on stable guest identity');

  hGuest.rerender();
  const recYatra = hGuest.findAll((n) => n.type === 'RecommendedYatra')[0];
  if (recYatra?.props?.onDatesChanged) {
    await recYatra.props.onDatesChanged({
      startDate: '2026-12-20',
      endDate: '2026-12-24',
      durationDays: 4,
      impact: { changed: true, shouldRequery: true, scheduleInvalidated: false },
    });
    assert.equal(searchYatraCalls[2].session_id, 'guest-book-sess-77', 'Date requery MUST preserve booking session_id');
  }
});

test('Phase 8.8.180 Web Security Hardening (FIND-179-02, 04, 05): single-copy storage, TTL pruning, no authed getChatHistory header leak, no redundant OTP privacy-policy GET', async () => {
  localStorage.clear();
  sessionStorage.clear();
  api.setAuthToken(null);

  // FIND-179-02: Single-copy storage (no sessionStorage duplicate) + TTL pruning + atomic active ID clearing
  api.setGuestSessionToken('guest-active-1', 'gtok-active-1');
  await (async () => {
    const origAdapter = api.client.defaults.adapter;
    try {
      let privacyPolicyGetCount = 0;
      const historyCallHeaders = [];
      api.client.defaults.adapter = async (config) => {
        const url = String(config.url || '');
        if (url.endsWith('/api/auth/guest-session')) {
          return { status: 200, statusText: 'OK', headers: {}, config, data: { session_id: 'guest-active-1', guest_session_token: 'gtok-active-1' } };
        }
        if (url.startsWith('/api/chat/history/')) {
          historyCallHeaders.push({ ...(config.headers || {}) });
          return { status: 200, statusText: 'OK', headers: {}, config, data: { messages: [] } };
        }
        if (url.endsWith('/api/yatra/')) {
          const reqBody = typeof config.data === 'string' ? JSON.parse(config.data) : (config.data || {});
          const retSid = reqBody.session_id || 'yatra-wf-88';
          return { status: 200, statusText: 'OK', headers: {}, config, data: { status: 'SUCCESS', session_id: retSid, guest_session_token: `gtok-${retSid}` } };
        }
        if (url.endsWith('/api/auth/verify-otp')) {
          return {
            status: 200,
            statusText: 'OK',
            headers: {},
            config,
            data: {
              status: 'success',
              session_token: 'jwt-usr-opt',
              user: { user_id: 'usr-otp-1', email: 'o@example.com' },
              ai_disclosure_consent: { accepted: true, version: privacy.AI_DISCLOSURE_VERSION, user_id: 'usr-otp-1' },
            },
          };
        }
        if (url.endsWith('/api/auth/privacy-policy')) {
          privacyPolicyGetCount += 1;
          return {
            status: 200,
            statusText: 'OK',
            headers: {},
            config,
            data: { ai_disclosure_consent: { accepted: true, version: privacy.AI_DISCLOSURE_VERSION, user_id: 'usr-otp-1' } },
          };
        }
        if (url.endsWith('/api/auth/me')) {
          return {
            status: 200,
            statusText: 'OK',
            headers: {},
            config,
            data: { authenticated: true, user: { user_id: 'usr-otp-1', email: 'o@example.com' }, ai_disclosure_consent: { accepted: true, version: privacy.AI_DISCLOSURE_VERSION, user_id: 'usr-otp-1' } },
          };
        }
        throw new Error(`Unexpected url: ${url}`);
      };

      const gs = await api.ensureGuestSession();
      assert.equal(gs.session_id, 'guest-active-1');
      assert.ok(localStorage.getItem('yatra_guest_session_tokens'));
      assert.equal(sessionStorage.getItem('yatra_guest_session_tokens'), null, 'Must NOT duplicate guest tokens into sessionStorage');
      assert.equal(sessionStorage.getItem('yatra_active_guest_sid_v1'), null, 'Must NOT duplicate active guest sid into sessionStorage');

      // searchYatra stores returned guest token without altering activeGuestSessionId
      await api.searchYatra({ message: 'Katra from Pune', session_id: 'yatra-wf-88' });
      assert.equal(api.getActiveGuestSessionId(), 'guest-active-1');
      assert.equal(api.getGuestSessionToken('yatra-wf-88'), 'gtok-yatra-wf-88');

      // Expired guest token is automatically pruned after 7-day TTL via clock advance
      const realNow = Date.now;
      const baseNow = realNow();
      try {
        Date.now = () => baseNow + 4 * 24 * 60 * 60 * 1000;
        await api.searchYatra({ message: 'Refresh workflow token later', session_id: 'yatra-wf-later' });
        Date.now = () => baseNow + 7 * 24 * 60 * 60 * 1000 + 5000;
        assert.equal(api.getGuestSessionToken('guest-active-1'), null);
        assert.equal(api.getGuestSessionToken('yatra-wf-88'), null);
        assert.equal(api.getGuestSessionToken('yatra-wf-later'), 'gtok-yatra-wf-later');
      } finally {
        Date.now = realNow;
      }

      // clearGuestSessionToken(null) clears activeGuestSessionId too
      api.setGuestSessionToken('guest-temp-2', 'gtok-temp-2');
      api.clearGuestSessionToken(null);
      assert.equal(api.getGuestSessionToken('guest-temp-2'), null);
      assert.equal(api.getActiveGuestSessionId(), null);

      // FIND-179-04: Cookie-authenticated (or bearer) getChatHistory never leaks X-Guest-Session-Token
      api.setGuestSessionToken('prev-conv-1', 'gtok-prev-conv-1');
      await api.getAuthMe(); // sets activeAuthUserId='usr-otp-1' (cookie auth, currentToken===null)
      await api.getChatHistory('prev-conv-1');
      assert.equal(historyCallHeaders[0]['X-Guest-Session-Token'], undefined, 'Cookie-authenticated getChatHistory must NEVER send guest header');

      // FIND-179-05: verifyOtp + App.jsx onAuthSuccess(user, token, aiConsentStatus) avoids redundant /privacy-policy GET
      const otpRes = await api.verifyOtp('o@example.com', '123456', { isAdultConfirmed: true, policyAccepted: true });
      await api.hydrateAuthAiConsent(otpRes.user, otpRes.ai_disclosure_consent, {
        fetchIfMissing: otpRes.ai_disclosure_consent == null,
      });
      assert.equal(privacyPolicyGetCount, 0, 'Should NOT call /privacy-policy redundantly when verifyOtp already returned ai_disclosure_consent');

      // Still fetches /privacy-policy when aiConsentStatus is omitted (null)
      await api.hydrateAuthAiConsent(otpRes.user, null, { fetchIfMissing: true });
      assert.equal(privacyPolicyGetCount, 1);
    } finally {
      api.client.defaults.adapter = origAdapter;
    }
  })();

  // Confirm AuthModal forwards res.ai_disclosure_consent into onAuthSuccess
  const authModalSrc = fs.readFileSync(path.join(SRC_DIR, 'components', 'AuthModal.jsx'), 'utf8');
  assert.ok(authModalSrc.includes('res.ai_disclosure_consent'));
});

test('Phase 8.8.182 Web Booking Session Isolation & Standalone AIChat Separation (FIND-181-01, FIND-181-04)', async () => {
  localStorage.clear();
  sessionStorage.clear();
  api.setAuthToken(null);

  const activeGuestId = 'guest-stable-consent-182';
  api.setGuestSessionToken(activeGuestId, 'gtok-stable-182');
  const origAdapter = api.client.defaults.adapter;
  api.client.defaults.adapter = async (config) => {
    if (String(config.url || '').endsWith('/api/auth/guest-session')) {
      return { status: 200, statusText: 'OK', headers: {}, config, data: { session_id: activeGuestId, guest_session_token: 'gtok-stable-182' } };
    }
    throw new Error(`Unexpected adapter call: ${config.url}`);
  };
  try {
    await api.ensureGuestSession(activeGuestId);

    const validConsentToken = makeSignedPayloadToken({
      cid: 'cns_182',
      sub: `guest_session:${activeGuestId}`,
      expIso: futureIso(24),
      sid: activeGuestId,
    });
    privacy.setLocalAiDisclosureAck(privacy.AI_DISCLOSURE_VERSION, validConsentToken, {
      scopeKey: `guest:${activeGuestId}`,
    });

    // Case D pre-seed: active Chat session exists in shared browser sessionStorage
    sessionStorage.setItem('yatra_session_id', 'chat-conv-active-182');

    let mintCounter = 0;
    const bookingSearchPayloads = [];
    const yatraHarness = () =>
      createWebComponentHarness({
        'services/api': {
          searchYatra: async (payload) => {
            bookingSearchPayloads.push(payload);
            mintCounter += 1;
            const sid =
              typeof payload === 'object' && payload?.session_id
                ? payload.session_id
                : `wf-minted-${mintCounter}`;
            return {
              status: 'SUCCESS',
              session_id: sid,
              plan_version: 1,
              guest_session_token: `gtok-${sid}`,
              request: { origin: 'Pune', destination: 'Katra', pax: 1, start_date: '2026-12-20' },
              plan: {
                options: [{ id: `opt-${mintCounter}`, mode: 'train', transport: { mode: 'Train', name: 'Sampark Kranti' }, slot: { category: 'Normal Darshan', slot_date: '2026-12-20' }, total_price: 2500 }],
                hotel: { id: 'h-1', name: 'Hotel Shree Hari' },
                selected_option: { id: `opt-${mintCounter}`, mode: 'train', transport: { mode: 'Train', name: 'Sampark Kranti' }, slot: { category: 'Normal Darshan', slot_date: '2026-12-20' }, total_price: 2500 },
              },
            };
          },
          getSightseeing: async () => ({ places: [] }),
          generateItinerary: async () => ({}),
          authorizePlan: async () => ({ status: 'success' }),
          confirmBooking: async () => ({ status: 'success', booking_id: 'BKG-182-1' }),
          requestOtp: async () => ({}),
          verifyOtp: async () => ({}),
          recordPolicyConsent: async () => ({ status: 'success', consent: {} }),
          ensureGuestSession: async () => ({ session_id: activeGuestId, guest_session_token: 'gtok-stable-182' }),
          getActiveGuestSessionId: () => api.getActiveGuestSessionId(),
          fetchBookingPdf: async () => new Blob([]),
          saveBooking: async () => ({}),
          setAuthUserContext: () => {},
          getAuthMe: async () => ({ authenticated: false, user: null }),
        },
        'utils/privacyConfig': privacy,
        'i18n/LanguageContext': { useLanguage: () => ({ t: (_k, d) => d || _k }) },
        'utils/chatErrorRecovery': { extractAiConsentRequiredError: () => null },
        'utils/bookingDates': {
          getLocalTodayIsoDate: () => '2026-12-14',
          addDaysLocalIsoDate: () => '2026-12-18',
          computeInclusiveDurationDays: () => 4,
          deriveHotelNights: () => 3,
          evaluateDraftTravelDate: () => ({ isStalePast: false, date: null, notice: '' }),
        },
        'utils/transportCatalog': {
          KATRA_FIXED_DESTINATION: 'Shri Mata Vaishno Devi (Katra)',
          buildNonKatraTransportHandoffParams: () => ({}),
          isKatraPilgrimageDestination: () => true,
        },
        'utils/bookingDraftStorage': {
          getWebBookingDraft: () => null,
          saveWebBookingDraft: () => {},
          clearWebBookingDraft: () => {},
        },
        'utils/bookingHandoff': { normalizeChatBookingHandoff: (d) => d },
        'components/TravelSearch': stubComp('TravelSearch'),
        'components/RecommendedYatra': stubComp('RecommendedYatra'),
        'components/Authorization': stubComp('Authorization'),
        'components/BookingConfirmation': stubComp('BookingConfirmation'),
        'components/AuthModal': stubComp('AuthModal'),
      });

    // Case A: Fresh guest Booking starts with sessionId=null; MUST NOT adopt consentGuestSid or Chat's yatra_session_id
    const hBook = yatraHarness();
    hBook.render('pages/YatraBooking.jsx', {
      currentUser: null,
      initialSearchParams: { planningMode: 'form', origin: 'Pune' },
    });
    let ts = hBook.findAll((n) => n.type === 'TravelSearch')[0];
    await ts.props.onSearch({
      queryText: 'Plan trip from Pune',
      origin: 'Pune',
      pax: 1,
      pilgrims: [{ full_name: 'Pilgrim One', age: '32', gender: 'Male' }],
      primaryContact: { name: 'Pilgrim One', email: 'p@example.com', phone: '9876543210' },
    });
    hBook.rerender();

    assert.equal(
      typeof bookingSearchPayloads[0],
      'string',
      'Fresh guest Booking MUST NOT pass consentGuestSid or chat yatra_session_id as session_id'
    );
    assert.equal(sessionStorage.getItem('yatra_booking_session_id'), 'wf-minted-1', 'Returned backend workflow ID must persist in yatra_booking_session_id');
    assert.equal(sessionStorage.getItem('yatra_session_id'), 'chat-conv-active-182', 'Booking must NEVER overwrite Chat yatra_session_id');

    // Case C: Date requery reuses the minted Booking workflow session ID
    const rec = hBook.findAll((n) => n.type === 'RecommendedYatra')[0];
    assert.ok(rec?.props?.onDatesChanged, 'Step 2 RecommendedYatra must render onDatesChanged');
    await rec.props.onDatesChanged({
      startDate: '2026-12-22',
      endDate: '2026-12-26',
      durationDays: 4,
      impact: { changed: true, shouldRequery: true, scheduleInvalidated: false },
    });
    hBook.rerender();
    assert.equal(bookingSearchPayloads[1].session_id, 'wf-minted-1', 'Date requery MUST preserve wf-minted-1');

    // Case B & D: Guest "Start Fresh" reset & Authenticated Confirmation reset BOTH clear ONLY Booking key, preserve Chat & guest consent, and mint distinct workflow IDs
    const hGuestReset = createWebComponentHarness({
      'services/api': {
        searchYatra: async (payload) => {
          bookingSearchPayloads.push(payload);
          mintCounter += 1;
          const sid =
            typeof payload === 'object' && payload?.session_id
              ? payload.session_id
              : `wf-minted-${mintCounter}`;
          return {
            status: 'SUCCESS',
            session_id: sid,
            plan_version: 1,
            guest_session_token: `gtok-${sid}`,
            request: { origin: 'Jaipur', destination: 'Katra', pax: 1, start_date: '2026-12-20' },
            plan: {
              options: [{ id: `opt-${mintCounter}`, mode: 'train', transport: { mode: 'Train', name: 'Sampark Kranti' }, slot: { category: 'Normal Darshan', slot_date: '2026-12-20' }, total_price: 2500 }],
              hotel: { id: 'h-1', name: 'Hotel Shree Hari' },
              selected_option: { id: `opt-${mintCounter}`, mode: 'train', transport: { mode: 'Train', name: 'Sampark Kranti' }, slot: { category: 'Normal Darshan', slot_date: '2026-12-20' }, total_price: 2500 },
            },
          };
        },
        getSightseeing: async () => ({ places: [] }),
        generateItinerary: async () => ({}),
        authorizePlan: async () => ({ status: 'success' }),
        confirmBooking: async () => ({ status: 'success', booking_id: 'BKG-182-1' }),
        requestOtp: async () => ({}),
        verifyOtp: async () => ({}),
        recordPolicyConsent: async () => ({ status: 'success', consent: {} }),
        ensureGuestSession: async () => ({ session_id: activeGuestId, guest_session_token: 'gtok-stable-182' }),
        getActiveGuestSessionId: () => api.getActiveGuestSessionId(),
        fetchBookingPdf: async () => new Blob([]),
        saveBooking: async () => ({}),
        setAuthUserContext: () => {},
        getAuthMe: async () => ({ authenticated: false, user: null }),
      },
      'utils/privacyConfig': privacy,
      'i18n/LanguageContext': { useLanguage: () => ({ t: (_k, d) => d || _k }) },
      'utils/chatErrorRecovery': { extractAiConsentRequiredError: () => null },
      'utils/bookingDates': {
        getLocalTodayIsoDate: () => '2026-12-14',
        addDaysLocalIsoDate: () => '2026-12-18',
        computeInclusiveDurationDays: () => 4,
        deriveHotelNights: () => 3,
        evaluateDraftTravelDate: () => ({ isStalePast: false, date: null, notice: '' }),
      },
      'utils/transportCatalog': {
        KATRA_FIXED_DESTINATION: 'Shri Mata Vaishno Devi (Katra)',
        buildNonKatraTransportHandoffParams: () => ({}),
        isKatraPilgrimageDestination: () => true,
      },
      'utils/bookingDraftStorage': {
        getWebBookingDraft: () => ({
          sessionId: 'wf-minted-1',
          planningMode: 'form',
          currentStep: 2,
          tripRequest: { origin: 'Pune', pax: 1, start_date: '2026-12-22', destination: 'Shri Mata Vaishno Devi (Katra)' },
        }),
        saveWebBookingDraft: () => {},
        clearWebBookingDraft: () => {},
      },
      'utils/bookingHandoff': { normalizeChatBookingHandoff: (d) => d },
      'components/TravelSearch': stubComp('TravelSearch'),
      'components/RecommendedYatra': stubComp('RecommendedYatra'),
      'components/Authorization': stubComp('Authorization'),
      'components/BookingConfirmation': stubComp('BookingConfirmation'),
      'components/AuthModal': stubComp('AuthModal'),
    });
    hGuestReset.render('pages/YatraBooking.jsx', { currentUser: null });
    hGuestReset.rerender();
    const startFreshBtn = hGuestReset.findAll((n) => n.type === 'button' && n.props?.children === 'Start Fresh')[0];
    assert.ok(startFreshBtn, 'Restored guest draft banner must render Start Fresh reset button');
    startFreshBtn.props.onClick();
    hGuestReset.rerender();

    assert.equal(sessionStorage.getItem('yatra_booking_session_id'), null, 'Reset Booking MUST clear yatra_booking_session_id');
    assert.equal(sessionStorage.getItem('yatra_session_id'), 'chat-conv-active-182', 'Reset Booking MUST NOT erase Chat yatra_session_id');
    assert.equal(api.getActiveGuestSessionId(), activeGuestId, 'Reset Booking MUST preserve stable guest consent identity');
    assert.equal(privacy.hasAcceptedCurrentAiDisclosure(`guest:${activeGuestId}`), true, 'Reset Booking MUST keep valid guest AI consent intact');

    ts = hGuestReset.findAll((n) => n.type === 'TravelSearch')[0];
    await ts.props.onSearch({
      queryText: 'Plan second trip from Jaipur',
      origin: 'Jaipur',
      pax: 1,
      pilgrims: [{ full_name: 'Pilgrim Two', age: '35', gender: 'Female' }],
      primaryContact: { name: 'Pilgrim Two', email: 'p2@example.com', phone: '9876543211' },
    });
    hGuestReset.rerender();
    assert.equal(typeof bookingSearchPayloads[2], 'string', 'Post-reset Booking search MUST NOT fall back to consentGuestSid or prior wf-minted-1');
    assert.equal(sessionStorage.getItem('yatra_booking_session_id'), 'wf-minted-3', 'Independent second Booking journey receives distinct workflow ID');
    assert.notEqual(sessionStorage.getItem('yatra_booking_session_id'), 'wf-minted-1');
    assert.notEqual(sessionStorage.getItem('yatra_booking_session_id'), sessionStorage.getItem('yatra_session_id'));

    // Case E: Standalone AIChat without sharedSessionId & without prior yatra_session_id sends session_id: null (NEVER consentGuestSid)
    sessionStorage.removeItem('yatra_session_id');
    const standalonePayloads = [];
    const hChatStandalone = createWebComponentHarness({
      'services/api': {
        streamChat: async (p) => {
          standalonePayloads.push(p);
          return { reply: 'Standalone ok', session_id: p.session_id || 'chat-minted-standalone' };
        },
        sendChat: async (p) => {
          standalonePayloads.push(p);
          return { reply: 'Standalone ok', session_id: p.session_id || 'chat-minted-standalone' };
        },
        getChatHistory: async () => ({ messages: [] }),
        ensureGuestSession: async () => ({ session_id: activeGuestId, guest_session_token: 'gtok-stable-182' }),
        getGuestSessionToken: () => 'gtok-stable-182',
        getActiveGuestSessionId: () => activeGuestId,
        clearGuestSessionToken: () => {},
        saveConversation: async () => {},
        saveLocalGuestConversation: () => {},
        recordPolicyConsent: async () => ({ status: 'success', consent: {} }),
      },
      'utils/privacyConfig': privacy,
      'i18n/LanguageContext': { useLanguage: () => ({ chatLanguagePref: 'en-IN', t: (_k, d) => d || _k }) },
      'utils/chatErrorRecovery': {
        buildChatRecoveryMessage: () => 'err',
        extractAiConsentRequiredError: () => null,
        resolveErrorLangForChat: () => 'en',
        shouldFallbackToNonStreamingChat: () => false,
      },
      'utils/tts': { stopWebSpeech: () => {} },
      'utils/bookingHandoff': { normalizeChatBookingHandoff: (d) => d },
      'components/chat/WelcomeScreen': stubComp('WelcomeScreen'),
      'components/chat/MessageItem': stubComp('MessageItem'),
      'components/chat/MessageComposer': stubComp('MessageComposer'),
    });
    hChatStandalone.render('components/AIChat.jsx', { user: null });
    const comp = hChatStandalone.findAll((n) => n.type === 'MessageComposer')[0];
    await comp.props.onSend('Solo standalone greeting');
    assert.equal(standalonePayloads.length, 1);
    assert.equal(standalonePayloads[0].session_id, null, 'Standalone AIChat without sharedSessionId MUST send session_id: null instead of activeGuestSessionId');
  } finally {
    api.client.defaults.adapter = origAdapter;
  }
});

test('Phase 8.8.182 Web Guest Token Map Cap (FIND-181-03): 50-entry cap, expired-first pruning, active identity & consent preserved', () => {
  localStorage.clear();
  sessionStorage.clear();
  api.setAuthToken(null);

  const activeSid = 'guest-active-cap-182';
  const realNow = Date.now;
  let clock = realNow();
  try {
    Date.now = () => clock;
    api.setGuestSessionToken(activeSid, 'gtok-active-cap');
    localStorage.setItem('yatra_active_guest_sid_v1', activeSid);
    const consentTok = makeSignedPayloadToken({
      cid: 'cns_cap',
      sub: `guest_session:${activeSid}`,
      expIso: futureIso(24),
      sid: activeSid,
    });
    privacy.setLocalAiDisclosureAck(privacy.AI_DISCLOSURE_VERSION, consentTok, { scopeKey: `guest:${activeSid}` });

    // Seed expired entries (must be pruned BEFORE applying 50-entry cap)
    const rawMap = JSON.parse(localStorage.getItem('yatra_guest_session_tokens'));
    rawMap['wf-expired-a'] = { token: 'exp-a', expiresAt: clock - 5000, updatedAt: clock - 10000 };
    rawMap['wf-expired-b'] = { token: 'exp-b', expiresAt: clock - 1000, updatedAt: clock - 9000 };
    localStorage.setItem('yatra_guest_session_tokens', JSON.stringify(rawMap));

    // Add 49 newer workflow tokens (total valid = 50: activeSid + wf-1..wf-49)
    for (let i = 1; i <= 49; i += 1) {
      clock += 10;
      api.setGuestSessionToken(`wf-${i}`, `gtok-${i}`);
    }
    let stored = JSON.parse(localStorage.getItem('yatra_guest_session_tokens'));
    assert.equal(Object.keys(stored).length, api.MAX_GUEST_TOKEN_ENTRIES, '50 valid entries remain intact');
    assert.equal(stored['wf-expired-a'], undefined, 'Expired entry pruned before cap');
    assert.equal(stored['wf-expired-b'], undefined, 'Expired entry pruned before cap');

    // Adding 51st valid entry deterministically evicts oldest unprotected ('wf-1') while keeping activeSid and 'wf-50'
    clock += 10;
    api.setGuestSessionToken('wf-50', 'gtok-50');
    stored = JSON.parse(localStorage.getItem('yatra_guest_session_tokens'));
    assert.equal(Object.keys(stored).length, api.MAX_GUEST_TOKEN_ENTRIES);
    assert.equal(api.getGuestSessionToken(activeSid), 'gtok-active-cap', 'Active guest identity token MUST stay preserved');
    assert.equal(api.getGuestSessionToken('wf-1'), null, 'Oldest unprotected entry must be evicted cleanly');
    assert.equal(api.getGuestSessionToken('wf-50'), 'gtok-50', 'Newest 51st entry must be retained');
    assert.equal(api.getActiveGuestSessionId(), activeSid, 'Pruning MUST NOT alter activeGuestSessionId');
    assert.equal(privacy.hasAcceptedCurrentAiDisclosure(`guest:${activeSid}`), true, 'Pruning MUST NOT affect AI consent');
  } finally {
    Date.now = realNow;
  }
});

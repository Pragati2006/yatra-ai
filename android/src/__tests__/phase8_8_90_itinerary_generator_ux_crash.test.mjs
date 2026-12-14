import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

import {
  validateGuestItineraryForm,
  buildGuestItineraryRequest,
  validateCreateItineraryModal,
  normalizeGeneratedItineraryResponse,
  formatItineraryGenerationError,
  sanitizeWholeNumberInput,
} from '../utils/itineraryForm.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SRC_DIR = path.resolve(__dirname, '..');
const ANDROID_ROOT = path.resolve(SRC_DIR, '..');
const require = createRequire(path.join(ANDROID_ROOT, 'package.json'));
const babel = require('@babel/core');

/**
 * Lightweight Babel CJS component harness allowing interactive execution
 * of ItinerariesScreen and ItineraryScreen hooks/handlers without native runtime.
 */
function createComponentHarness({ apiOverrides = {} } = {}) {
  const hookSlots = [];
  let hookIdx = 0;
  let currentComp = null;
  let currentProps = null;
  const navigationCalls = [];
  const alerts = [];

  const rerender = () => {
    hookIdx = 0;
    return currentComp(currentProps);
  };

  const MockReact = {
    createContext: (def) => ({ _def: def, Provider: ({ children }) => children }),
    useState: (init) => {
      const i = hookIdx++;
      if (!(i in hookSlots)) hookSlots[i] = typeof init === 'function' ? init() : init;
      const setState = (val) => {
        hookSlots[i] = typeof val === 'function' ? val(hookSlots[i]) : val;
      };
      return [hookSlots[i], setState];
    },
    useEffect: () => {},
    useCallback: (fn) => fn,
    useMemo: (fn) => fn(),
    useRef: (init) => {
      const i = hookIdx++;
      if (!(i in hookSlots)) hookSlots[i] = { current: init };
      return hookSlots[i];
    },
    useContext: (ctx) => ctx?._def ?? null,
    memo: (c) => c,
  };
  MockReact.default = MockReact;

  const jsxFn = (type, props, key) => ({ type, props: props || {}, key });
  const makeComp = (name) => function RNComp(props) { return { __rn: name, props }; };

  const rnStub = {
    View: makeComp('View'),
    Text: makeComp('Text'),
    TextInput: makeComp('TextInput'),
    TouchableOpacity: makeComp('TouchableOpacity'),
    ScrollView: makeComp('ScrollView'),
    ActivityIndicator: makeComp('ActivityIndicator'),
    Modal: makeComp('Modal'),
    RefreshControl: makeComp('RefreshControl'),
    KeyboardAvoidingView: makeComp('KeyboardAvoidingView'),
    StatusBar: Object.assign(makeComp('StatusBar'), { currentHeight: 28 }),
    Alert: { alert: (...args) => alerts.push(args) },
    Share: { share: async () => {} },
    Keyboard: { dismiss: () => {}, addListener: () => ({ remove: () => {} }) },
    Platform: { OS: 'android', select: (o) => o.android || o.default },
    StyleSheet: { create: (s) => s },
  };

  let guestSession = { draft: null, undoStack: [] };
  const apiStub = {
    listItineraries: async () => ({ itineraries: [] }),
    upsertItinerary: async (p) => ({ itinerary: { itinerary_id: 'itin-1', ...p.itinerary } }),
    deleteItineraryById: async () => ({ status: 'success' }),
    acceptItineraryInvite: async () => ({}),
    getAuthMe: async () => ({ authenticated: false, user: null }),
    subscribeAuthInvalidation: () => () => {},
    generateGuestItinerary: async () => ({
      status: 'success',
      is_guest: true,
      itinerary: {
        title: 'Shri Mata Vaishno Devi Shrine (4 Days)',
        destination: 'Shri Mata Vaishno Devi Shrine',
        duration_days: 4,
        travellers_count: 2,
        request: { origin: 'New Delhi', duration_days: 4, pax: 2 },
        days: [{ day_number: 1, title: 'Arrival at Katra', activities: ['10:00 AM: Arrive Katra'] }],
      },
    }),
    previewGuestItineraryEdit: async (itinerary, payload) => ({
      preview: {
        operation: payload.operation,
        before: itinerary,
        after: { ...itinerary, duration_days: payload.duration_days || itinerary.duration_days },
        diff_summary: ['Updated'],
        requires_confirmation: false,
      },
    }),
    getGuestItinerarySession: () => guestSession,
    setGuestItinerarySession: (draft, undoStack = []) => { guestSession = { draft, undoStack }; },
    clearGuestItinerarySession: () => { guestSession = { draft: null, undoStack: [] }; },
    getItineraryDetail: async () => null,
    previewItineraryEdit: async () => ({}),
    applyItineraryEdit: async () => ({}),
    undoItineraryEdit: async () => ({}),
    createItineraryInvite: async () => ({}),
    listItineraryShares: async () => ({ members: [], invites: [] }),
    updateItineraryMemberRole: async () => ({}),
    revokeItineraryMember: async () => ({}),
    revokeItineraryInvite: async () => ({}),
    ensureGuestSession: async (preferredSid = null) => ({
      session_id: preferredSid || 'guest-stub-90',
      guest_session_token: 'gst-stub-90',
    }),
    recordPolicyConsent: async (payload = {}) => {
      const privMod = loadModule(path.join(SRC_DIR, 'utils', 'privacyConfig.js'));
      const sid = payload.session_id || 'guest-stub-90';
      const tok = 'stub-ai-consent-tok-90';
      await privMod.setMobileAiDisclosureAck(privMod.AI_DISCLOSURE_VERSION, tok, { scopeKey: `guest:${sid}` });
      return {
        status: 'success',
        consent: {
          consent_id: 'cns-stub-90',
          session_id: sid,
          ai_disclosure_version: privMod.AI_DISCLOSURE_VERSION,
          ai_consent_token: tok,
        },
      };
    },
    ...apiOverrides,
  };

  const cache = new Map();
  const stubs = {
    react: { ...MockReact, __esModule: true },
    'react/jsx-runtime': { jsx: jsxFn, jsxs: jsxFn, Fragment: ({ children }) => children },
    'react-native': rnStub,
    'react-native-safe-area-context': {
      useSafeAreaInsets: () => ({ top: 24, bottom: 16, left: 0, right: 0 }),
      SafeAreaProvider: ({ children }) => children,
    },
    'react-native-svg': new Proxy(makeComp('Svg'), {
      get: (target, prop) => (prop === '__esModule' ? true : prop === 'default' ? target : makeComp(String(prop))),
    }),
    'expo-clipboard': { setStringAsync: async () => {} },
    'expo-constants': { default: { expoConfig: { extra: { apiUrl: 'https://yatra-ai-smap.onrender.com' } } }, __esModule: true },
    '@react-native-async-storage/async-storage': {
      default: { getItem: async () => null, setItem: async () => {}, removeItem: async () => {}, multiRemove: async () => {} },
      __esModule: true,
    },
    'expo-secure-store': { isAvailableAsync: async () => true, getItemAsync: async () => null, setItemAsync: async () => {}, deleteItemAsync: async () => {} },
  };

  const loadModule = (filePath) => {
    const abs = path.resolve(filePath);
    if (cache.has(abs)) return cache.get(abs).exports;
    if (abs === path.join(SRC_DIR, 'services', 'api.js')) return apiStub;
    const mod = { exports: {} };
    cache.set(abs, mod);
    const code = fs.readFileSync(abs, 'utf8');
    const out = babel.transformSync(code, {
      filename: abs,
      plugins: [
        [require.resolve('@babel/plugin-transform-react-jsx'), { runtime: 'automatic' }],
        [require.resolve('@babel/plugin-transform-modules-commonjs')],
      ],
    });
    const localRequire = (spec) => {
      if (stubs[spec]) return stubs[spec];
      if (spec.startsWith('.')) {
        const base = path.resolve(path.dirname(abs), spec);
        for (const cand of [base, `${base}.jsx`, `${base}.js`]) {
          if (fs.existsSync(cand) && fs.statSync(cand).isFile()) return loadModule(cand);
        }
      }
      return require(spec);
    };
    const fn = new Function('require', 'module', 'exports', '__filename', '__dirname', out.code);
    fn(localRequire, mod, mod.exports, abs, path.dirname(abs));
    return mod.exports;
  };

  const navMock = {
    navigate: (screen, params) => navigationCalls.push({ screen, params }),
    canGoBack: () => true,
    goBack: () => {},
    addListener: () => () => {},
    setParams: () => {},
  };

  const mount = (screenRelPath, extraProps = {}) => {
    const Comp = loadModule(path.join(SRC_DIR, screenRelPath)).default;
    currentComp = Comp;
    currentProps = { navigation: navMock, ...extraProps };
    return rerender();
  };

  const validateRenderTree = (node, trace = []) => {
    if (node === null || node === undefined || typeof node === 'boolean') return;
    if (typeof node === 'string' || typeof node === 'number') {
      if (trace.length && trace[trace.length - 1] !== 'Text') {
        throw new Error(`Invalid RN text node ${JSON.stringify(node)} outside <Text> at <${trace.join(' > ')}>`);
      }
      return;
    }
    if (Array.isArray(node)) {
      node.forEach((child) => validateRenderTree(child, trace));
      return;
    }
    if (typeof node === 'object' && 'type' in node) {
      const t = node.type;
      assert.ok(t !== undefined && t !== null, `Element type is invalid (${String(t)}) inside <${trace.join(' > ')}>`);
      if (typeof t === 'function') {
        const rnMatch = Object.entries(rnStub).find(([, v]) => v === t);
        if (rnMatch) {
          validateRenderTree(node.props?.children, [...trace, rnMatch[0]]);
        } else {
          // Render statelessly for child helper components such as Header / Icons
          const childOut = t(node.props || {});
          validateRenderTree(childOut, [...trace, t.name || 'Component']);
        }
        return;
      }
      if (typeof t === 'object' && t.type) {
        const childOut = t.type(node.props || {});
        validateRenderTree(childOut, [...trace, t.type.name || 'Memo']);
        return;
      }
      validateRenderTree(node.props?.children, [...trace, String(t)]);
    }
  };

  const collectText = (node, out = []) => {
    if (node === null || node === undefined || typeof node === 'boolean') return out;
    if (typeof node === 'string' || typeof node === 'number') {
      out.push(String(node));
      return out;
    }
    if (Array.isArray(node)) {
      node.forEach((c) => collectText(c, out));
      return out;
    }
    if (typeof node === 'object' && node.props) {
      collectText(node.props.children, out);
    }
    return out;
  };

  const findElements = (node, predicate, out = []) => {
    if (!node) return out;
    if (Array.isArray(node)) {
      node.forEach((c) => findElements(c, predicate, out));
      return out;
    }
    if (typeof node === 'object' && 'type' in node) {
      if (predicate(node)) out.push(node);
      findElements(node.props?.children, predicate, out);
    }
    return out;
  };

  return {
    mount,
    rerender,
    validateRenderTree,
    collectText,
    findElements,
    navigationCalls,
    alerts,
    setStateSlot: (index, value) => { hookSlots[index] = value; },
    getHookSlots: () => hookSlots,
    loadModule,
  };
}

test('Phase 8.8.90 (1,4,5) — Icons exports CalendarIcon, every form field has visible label, optional Start Date labelled, and duplicate guest Create button removed', () => {
  const iconsSrc = fs.readFileSync(path.join(SRC_DIR, 'components', 'Icons.jsx'), 'utf8');
  assert.ok(iconsSrc.includes('export function CalendarIcon'), 'Icons.jsx must export CalendarIcon');

  const h = createComponentHarness();
  const tree = h.mount('screens/ItinerariesScreen.jsx');
  // Put screen in non-loading guest mode
  const slots = h.getHookSlots();
  // Set loading state (4th useState slot: user=0, items=1, loading=2) to false
  h.setStateSlot(2, false);
  const guestTree = h.rerender();

  h.validateRenderTree(guestTree, ['ItinerariesScreen']);
  const texts = h.collectText(guestTree).join('\n');

  for (const requiredLabel of [
    'Destination / Pilgrimage Site *',
    'Starting Location (Departure City) *',
    'Trip Duration (Days) *',
    'Travellers (People) *',
    'Estimated Total Budget (INR ₹, Optional)',
    'Travel Start Date (Optional, YYYY-MM-DD)',
    'Travel Pace',
  ]) {
    assert.ok(texts.includes(requiredLabel), `Missing visible label: ${requiredLabel}`);
  }

  // Only one primary generation button on the guest generator card
  const buttons = h.findElements(
    guestTree,
    (el) => typeof el.props?.onPress === 'function' && h.collectText(el).join('').trim().length > 0
  );
  const buttonLabels = buttons.map((b) => h.collectText(b).join('').trim());
  assert.ok(buttonLabels.includes('Generate Itinerary'), 'Guest form must expose Generate Itinerary button');
  assert.ok(!buttonLabels.includes('Create Itinerary'), 'Guest form must NOT show duplicate Create Itinerary button');
});

test('Phase 8.8.90 (2,3,4) — Form validation rejects empty required fields, bad numbers, bad dates, and accepts valid input', () => {
  const emptyCheck = validateGuestItineraryForm({
    destination: '',
    origin: '  ',
    duration: '',
    pax: '',
    budget: '',
    startDate: '',
  });
  assert.equal(emptyCheck.valid, false);
  assert.ok(emptyCheck.errors.destination);
  assert.ok(emptyCheck.errors.origin);
  assert.ok(emptyCheck.errors.duration);
  assert.ok(emptyCheck.errors.pax);
  assert.equal(emptyCheck.errors.budget, undefined);
  assert.equal(emptyCheck.errors.startDate, undefined);

  const badNumericAndDate = validateGuestItineraryForm({
    destination: 'Katra',
    origin: 'Delhi',
    duration: '0',
    pax: '45',
    budget: '250',
    startDate: '2026-02-30',
  });
  assert.equal(badNumericAndDate.valid, false);
  assert.ok(badNumericAndDate.errors.duration.includes('1 and 30'));
  assert.ok(badNumericAndDate.errors.pax.includes('1 and 30'));
  assert.ok(badNumericAndDate.errors.budget.includes('1,000'));
  assert.ok(badNumericAndDate.errors.startDate.includes('YYYY-MM-DD'));

  const decimalDuration = validateGuestItineraryForm({
    destination: 'Katra',
    origin: 'Delhi',
    duration: '3.5',
    pax: '2',
  });
  assert.equal(decimalDuration.valid, false);
  assert.ok(decimalDuration.errors.duration.includes('whole number'));

  const validFull = validateGuestItineraryForm({
    destination: 'Patnitop & Vaishno Devi',
    origin: 'Chandigarh',
    duration: '4',
    pax: '2',
    budget: '18000',
    startDate: '2026-12-15',
    pace: 'devotional',
  });
  assert.equal(validFull.valid, true);
  assert.deepEqual(buildGuestItineraryRequest(validFull.normalized), {
    title: 'Patnitop & Vaishno Devi (4 Days)',
    destination: 'Patnitop & Vaishno Devi',
    origin: 'Chandigarh',
    duration_days: 4,
    travellers_count: 2,
    start_date: '2026-12-15',
    budget: 18000,
    pace: 'devotional',
  });

  assert.equal(sanitizeWholeNumberInput('18a,000'), '18000');

  const modalInvalid = validateCreateItineraryModal({ title: '', days: '0', pax: '99', startDate: 'bad' });
  assert.equal(modalInvalid.valid, false);
  assert.ok(modalInvalid.errors.title && modalInvalid.errors.days && modalInvalid.errors.pax && modalInvalid.errors.startDate);
});

test('Phase 8.8.90 (6,7,10) — Pressing Generate Itinerary invokes guest generator without auth and renders ItineraryScreen cleanly without CalendarIcon crash', async () => {
  const apiCalls = [];
  const h = createComponentHarness({
    apiOverrides: {
      generateGuestItinerary: async (params) => {
        apiCalls.push(params);
        return {
          status: 'success',
          is_guest: true,
          itinerary: {
            title: `${params.destination} (${params.duration_days} Days)`,
            destination: params.destination,
            duration_days: params.duration_days,
            travellers_count: params.travellers_count,
            request: { origin: params.origin, duration_days: params.duration_days, pax: params.travellers_count },
            days: [
              { day_number: 1, title: 'Arrival at Katra', activities: ['10:00 AM: Arrive SVDK Katra'] },
              { day_number: 2, title: 'Holy Darshan', activities: ['06:00 AM: Bhawan Trek'] },
            ],
          },
        };
      },
    },
  });

  h.mount('screens/ItinerariesScreen.jsx');
  h.setStateSlot(2, false); // loading = false (guest form visible)
  const guestTree = h.rerender();

  const genBtn = h.findElements(
    guestTree,
    (el) => el.props?.accessibilityLabel === 'Generate Itinerary' && typeof el.props?.onPress === 'function'
  )[0];
  assert.ok(genBtn, 'Generate Itinerary button must be present');

  await genBtn.props.onPress();
  assert.equal(apiCalls.length, 1);
  assert.equal(apiCalls[0].destination, 'Shri Mata Vaishno Devi Shrine');
  assert.equal(apiCalls[0].origin, 'New Delhi');
  assert.equal(apiCalls[0].duration_days, 4);
  assert.equal(apiCalls[0].travellers_count, 2);
  assert.equal(apiCalls[0].budget, 18000);

  // Verify navigation to ItineraryScreen & clean rendering with CalendarIcon
  assert.equal(h.navigationCalls.length, 1);
  assert.equal(h.navigationCalls[0].screen, 'Itinerary');

  const hDetail = createComponentHarness();
  const detailTree = hDetail.mount('screens/ItineraryScreen.jsx', {
    route: { params: h.navigationCalls[0].params },
  });
  hDetail.validateRenderTree(detailTree, ['ItineraryScreen']);
  const detailText = hDetail.collectText(detailTree).join('\n');
  assert.ok(detailText.includes('Shri Mata Vaishno Devi Shrine'));
  assert.ok(detailText.includes('GUEST SESSION'));
  assert.ok(detailText.includes('Arrival at Katra'));
});

test('Phase 8.8.90 (7b) — ItineraryScreen guards null activities, null days, zero pax, and empty warnings without crashing', () => {
  const hDetail = createComponentHarness();
  const malformedDraft = {
    title: 'Resilient Trip',
    destination: 'Patnitop',
    duration_days: 0,
    travellers_count: 0,
    days: [
      null,
      { day_number: 1, title: 'Day 1', activities: [null, { time: '', activity: 'Check-in' }, 'Walk'] },
    ],
  };
  const tree = hDetail.mount('screens/ItineraryScreen.jsx', {
    route: {
      params: {
        guestItineraryDraft: malformedDraft,
        feasible_places: [null, { name: 'Nathatop' }],
        infeasible_places: [null, 'Srinagar'],
      },
    },
  });
  hDetail.validateRenderTree(tree, ['ItineraryScreen']);
});

test('Phase 8.8.90 (8,9) — API 500 error and network timeout show error message and Retry button without crashing, then succeed on Retry', async () => {
  let attempt = 0;
  const h = createComponentHarness({
    apiOverrides: {
      generateGuestItinerary: async (params) => {
        attempt += 1;
        if (attempt === 1) {
          const err = new Error('HTTP Error 500: Internal Server Error');
          err.status = 500;
          throw err;
        }
        if (attempt === 2) {
          const netErr = new Error('Server is waking up or taking longer than expected (30s).');
          netErr.code = 'TIMEOUT';
          netErr.isRetryable = true;
          throw netErr;
        }
        return {
          status: 'success',
          is_guest: true,
          itinerary: {
            title: `${params.destination} (${params.duration_days} Days)`,
            destination: params.destination,
            duration_days: params.duration_days,
            travellers_count: params.travellers_count,
            days: [{ day_number: 1, title: 'Recovered Day 1', activities: ['Darshan'] }],
          },
        };
      },
    },
  });

  h.mount('screens/ItinerariesScreen.jsx');
  h.setStateSlot(2, false);
  let tree = h.rerender();
  const genBtn = h.findElements(tree, (el) => el.props?.accessibilityLabel === 'Generate Itinerary')[0];

  // Attempt 1: HTTP 500
  await genBtn.props.onPress();
  tree = h.rerender();
  assert.equal(h.navigationCalls.length, 0, 'Must NOT navigate away on API error');
  assert.ok(h.collectText(tree).join('\n').includes('HTTP Error 500'), 'Must display actual API error');

  // Attempt 2: Network Timeout via Retry button
  let retryBtn = h.findElements(tree, (el) => el.props?.accessibilityLabel === 'Retry Generate Itinerary')[0];
  assert.ok(retryBtn, 'Retry button must be shown after error');
  await retryBtn.props.onPress();
  tree = h.rerender();
  assert.equal(h.navigationCalls.length, 0, 'Must NOT navigate away on network timeout');
  assert.ok(h.collectText(tree).join('\n').includes('waking up'), 'Must display timeout error');

  // Attempt 3: Retry recovers cleanly
  retryBtn = h.findElements(tree, (el) => el.props?.accessibilityLabel === 'Retry Generate Itinerary')[0];
  await retryBtn.props.onPress();
  assert.equal(h.navigationCalls.length, 1, 'Retry recovery must open ItineraryScreen');
  assert.equal(h.navigationCalls[0].screen, 'Itinerary');

  // Response structure check helper
  assert.throws(() => normalizeGeneratedItineraryResponse({ itinerary: { days: [] } }), /day-by-day schedule/);
  const errFmt = formatItineraryGenerationError({ code: 'NETWORK_ERROR', message: 'Network request failed' });
  assert.equal(errFmt.isNetworkOrTimeout, true);
});

test('Phase 8.8.90 (11,12) — Guest editing/regeneration and login handoff preserve guest itinerary draft cleanly', async () => {
  const draft = {
    title: 'Vaishno Devi (4 Days)',
    destination: 'Shri Mata Vaishno Devi Shrine',
    duration_days: 4,
    travellers_count: 2,
    days: [{ day_number: 1, title: 'Arrival', activities: ['Check-in'] }],
  };
  let editedPayloadSent = null;
  const hDetail = createComponentHarness({
    apiOverrides: {
      previewGuestItineraryEdit: async (curr, edit) => {
        editedPayloadSent = { curr, edit };
        return {
          preview: {
            operation: edit.operation,
            before: curr,
            after: { ...curr, duration_days: 5, days: [...curr.days, { day_number: 5, title: 'Day 5', activities: [] }] },
            diff_summary: ['Extended to 5 days'],
            requires_confirmation: false,
          },
        };
      },
    },
  });

  let detailTree = hDetail.mount('screens/ItineraryScreen.jsx', {
    route: { params: { guestItineraryDraft: draft, initialEditMode: true } },
  });
  // Select Preview Before & After button
  const previewBtn = hDetail.findElements(
    detailTree,
    (el) => typeof el.props?.onPress === 'function' && hDetail.collectText(el).join('').includes('Preview Before')
  )[0];
  assert.ok(previewBtn, 'Preview Before & After button must exist in editMode');
  await previewBtn.props.onPress();
  // AUD-015 / Phase 8.8.101: AI-backed regenerate_day requires explicit AI disclosure confirmation first
  assert.equal(editedPayloadSent, null, 'previewGuestItineraryEdit must wait for AI disclosure ack');
  detailTree = hDetail.rerender();
  const aiCheck = hDetail.findElements(
    detailTree,
    (el) => el.props?.testID === 'android-itin-ai-disclosure-checkbox'
  )[0];
  assert.ok(aiCheck, 'AI disclosure checkbox must appear before Groq-backed day regeneration');
  await aiCheck.props.onPress();
  detailTree = hDetail.rerender();
  const aiAcceptBtn = hDetail.findElements(
    detailTree,
    (el) => el.props?.testID === 'android-itin-ai-disclosure-accept-btn'
  )[0];
  assert.ok(aiAcceptBtn, 'AI disclosure Accept & Continue button must appear');
  await aiAcceptBtn.props.onPress();
  detailTree = hDetail.rerender();
  assert.ok(editedPayloadSent, 'Guest edit preview must invoke previewGuestItineraryEdit after AI consent');

  // Trigger Save to Itineraries -> must navigate to Auth with guestItineraryDraft preserved
  const saveBtn = hDetail.findElements(
    detailTree,
    (el) => typeof el.props?.onPress === 'function' && hDetail.collectText(el).join('').includes('Save to Itineraries')
  )[0];
  assert.ok(saveBtn);
  await saveBtn.props.onPress();
  assert.equal(hDetail.navigationCalls.length, 1);
  assert.equal(hDetail.navigationCalls[0].screen, 'Auth');
  assert.equal(hDetail.navigationCalls[0].params.returnScreen, 'Itinerary');
  assert.equal(hDetail.navigationCalls[0].params.returnAction, 'save');
  assert.ok(hDetail.navigationCalls[0].params.returnParams.guestItineraryDraft);
});


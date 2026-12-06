import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SRC_DIR = path.resolve(__dirname, '..');
const ANDROID_ROOT = path.resolve(SRC_DIR, '..');
const REPO_ROOT = path.resolve(ANDROID_ROOT, '..');
const require = createRequire(path.join(ANDROID_ROOT, 'package.json'));
const babel = require('@babel/core');

function loadScreen(absPath, { navCalls = [], alerts = [], apiOverrides = {}, authUser = null } = {}) {
  const hookSlots = [];
  let hookIdx = 0;
  let compFn = null;
  let propsObj = null;

  const rerender = () => {
    hookIdx = 0;
    return compFn(propsObj);
  };

  const MockReact = {
    createContext: (def) => ({ _def: def, Provider: ({ children }) => children }),
    useState: (init) => {
      const idx = hookIdx++;
      if (!(idx in hookSlots)) hookSlots[idx] = typeof init === 'function' ? init() : init;
      const setState = (val) => {
        hookSlots[idx] = typeof val === 'function' ? val(hookSlots[idx]) : val;
      };
      return [hookSlots[idx], setState];
    },
    useEffect: () => {},
    useCallback: (fn) => fn,
    useMemo: (fn) => fn(),
    useRef: (init) => {
      const idx = hookIdx++;
      if (!(idx in hookSlots)) hookSlots[idx] = { current: init };
      return hookSlots[idx];
    },
    useContext: (ctx) => ctx?._def ?? null,
    memo: (c) => c,
  };
  MockReact.default = MockReact;

  const makeComp = (name) => function RNComp(p) { return { __rn: name, props: p }; };
  const rnStub = {
    View: makeComp('View'),
    Text: makeComp('Text'),
    TextInput: makeComp('TextInput'),
    TouchableOpacity: makeComp('TouchableOpacity'),
    ScrollView: makeComp('ScrollView'),
    ActivityIndicator: makeComp('ActivityIndicator'),
    Modal: makeComp('Modal'),
    Switch: makeComp('Switch'),
    KeyboardAvoidingView: makeComp('KeyboardAvoidingView'),
    Platform: { OS: 'android', select: (o) => o.android ?? o.default },
    StyleSheet: { create: (s) => s, flatten: (s) => s },
    Alert: { alert: (title, message, buttons) => alerts.push({ title, message, buttons }) },
    Share: { share: async () => ({ action: 'sharedAction' }) },
    Linking: { canOpenURL: async () => false, openURL: async () => {} },
    Dimensions: { get: () => ({ width: 390, height: 844 }) },
  };

  const apiStub = {
    generateGuestItinerary: async (p) => ({
      status: 'success',
      itinerary: {
        title: `${p.destination} (${p.duration_days} Days)`,
        destination: p.destination,
        origin: p.origin,
        duration_days: p.duration_days,
        travellers_count: p.pax,
        days: [{ day: 1, title: 'Arrival', activities: ['Ardhkuwari Cave'] }],
        sightseeing_places: p.sightseeing_places || ['Ardhkuwari Cave', 'Bhairon Temple'],
        transport_summary: { recommended: { name: 'Vande Bharat Express', price_per_person: 1665 } },
        accommodation_summary: { recommended: { name: 'Hotel Katra', price_per_night: 2400 } },
        budget_evaluation: { within_budget: true, estimated_total: 16000 },
        recommendations: ['Book Shrine Board Parchi online'],
      },
    }),
    generateAuthenticatedItinerary: async () => ({ status: 'success', saved: true }),
    upsertItinerary: async (p) => ({
      status: 'success',
      itinerary: {
        itinerary_id: p.itineraryId || 'itin-8895',
        title: p.title,
        revision: (p.expectedRevision || 1) + 1,
        data: p.itinerary,
        can_edit: true,
        is_owner: true,
      },
    }),
    getItineraryDetail: async () => ({}),
    previewItineraryEdit: async () => ({}),
    applyItineraryEdit: async () => ({}),
    undoItineraryEdit: async () => ({}),
    previewGuestItineraryEdit: async () => ({}),
    getGuestItinerarySession: async () => null,
    setGuestItinerarySession: async () => {},
    clearGuestItinerarySession: async () => {},
    getAuthMe: async () => (authUser ? { authenticated: true, user: authUser } : { authenticated: false, user: null }),
    subscribeAuthInvalidation: () => () => {},
    ...apiOverrides,
  };

  const stubs = {
    react: MockReact,
    'react/jsx-runtime': {
      jsx: (t, p, k) => ({ type: t, props: p || {}, key: k }),
      jsxs: (t, p, k) => ({ type: t, props: p || {}, key: k }),
      Fragment: 'Fragment',
    },
    'react-native': rnStub,
    'react-native-safe-area-context': {
      useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
    },
    'react-native-svg': new Proxy(
      { __esModule: true, Svg: makeComp('Svg'), default: makeComp('Svg') },
      { get: (target, k) => (k in target ? target[k] : makeComp(String(k))) }
    ),
    '@expo/vector-icons': { Feather: makeComp('Feather'), Ionicons: makeComp('Ionicons') },
    'expo-clipboard': { setStringAsync: async () => {} },
    'expo-constants': { default: { expoConfig: { extra: {} } }, __esModule: true },
    'expo-secure-store': { isAvailableAsync: async () => true, getItemAsync: async () => null, setItemAsync: async () => {}, deleteItemAsync: async () => {} },
    '@react-native-async-storage/async-storage': {
      default: { getItem: async () => null, setItem: async () => {}, removeItem: async () => {}, multiRemove: async () => {} },
      __esModule: true,
    },
  };

  const cache = new Map();
  const loadMod = (filePath) => {
    const abs = path.resolve(filePath);
    if (cache.has(abs)) return cache.get(abs).exports;
    if (abs === path.join(SRC_DIR, 'services', 'api.js')) return apiStub;
    if (abs === path.join(SRC_DIR, 'i18n', 'LanguageContext.jsx')) {
      return { useLanguage: () => ({ t: (_k, f) => f || _k, language: 'en' }) };
    }
    if (abs === path.join(SRC_DIR, 'context', 'AuthContext.jsx')) {
      return {
        useAuth: () => ({
          user: authUser,
          isAuthenticated: Boolean(authUser),
          isHydrating: false,
          refreshAuth: async () => authUser,
        }),
      };
    }

    const mod = { exports: {} };
    cache.set(abs, mod);
    const code = fs.readFileSync(abs, 'utf8');
    const compiled = babel.transformSync(code, {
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
          if (fs.existsSync(cand) && fs.statSync(cand).isFile()) return loadMod(cand);
        }
      }
      return require(spec);
    };
    const fn = new Function('require', 'module', 'exports', compiled.code);
    fn(localRequire, mod, mod.exports);
    return mod.exports;
  };

  compFn = loadMod(absPath).default;
  return {
    mount: (routeParams = {}) => {
      propsObj = {
        route: { params: routeParams },
        navigation: {
          navigate: (screen, params) => navCalls.push({ screen, params }),
          canGoBack: () => true,
          goBack: () => {},
          addListener: () => () => {},
          setParams: () => {},
        },
      };
      return { tree: rerender(), rerender };
    },
  };
}

function collectNodes(node, pred, out = []) {
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node)) {
    node.forEach((n) => collectNodes(n, pred, out));
    return out;
  }
  if (pred(node)) out.push(node);
  if (node.props?.children) collectNodes(node.props.children, pred, out);
  return out;
}

function textOf(node) {
  if (node === null || node === undefined) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join(' ');
  if (typeof node === 'object' && node.props) return textOf(node.props.children);
  return '';
}

test('Phase 8.8.95 Integrated Flow (Section 2 & 4): Edited Sightseeing -> Save/Proceed to Booking preserves full edited itinerary & traveller count', async () => {
  const navCalls = [];
  const host = loadScreen(path.join(SRC_DIR, 'screens', 'ItineraryScreen.jsx'), {
    navCalls,
    authUser: { user_id: 'u-95', name: 'Neha Sharma', email: 'neha@example.com' },
  });

  const savedRec = {
    itinerary_id: 'itin-saved-95',
    revision: 1,
    title: 'Vaishno Devi Sacred Yatra (4 Days)',
    can_edit: true,
    is_owner: true,
    data: {
      title: 'Vaishno Devi Sacred Yatra (4 Days)',
      destination: 'Shri Mata Vaishno Devi Shrine',
      origin: 'New Delhi',
      duration_days: 4,
      travellers_count: 3,
      sightseeing_places: ['Ardhkuwari Cave', 'Bhairon Temple'],
      transport_summary: { recommended: { name: 'Vande Bharat Express', price_per_person: 1665 } },
      accommodation_summary: { recommended: { name: 'Hotel Katra', price_per_night: 2400 } },
      budget_evaluation: { within_budget: true, estimated_total: 18500 },
      recommendations: ['Book RFID online'],
      days: [
        { day: 1, title: 'Arrival in Katra', activities: ['Check into Hotel Katra'] },
        { day: 2, title: 'Bhawan & Sightseeing', activities: ['Visit Ardhkuwari Cave', 'Darshan at Bhairon Temple'] },
      ],
    },
  };

  let { tree, rerender } = host.mount({
    savedItinerary: savedRec,
    destination: 'Shri Mata Vaishno Devi Shrine',
    origin: 'New Delhi',
    startDate: 'Flexible Dates',
    duration: 4,
    pax: 3,
  });

  // Open interactive sightseeing editor (Phase 8.8.92) & add Patnitop
  const editBtns = collectNodes(tree, (n) => n.props?.accessibilityLabel === 'Edit Sightseeing & Holy Sites');
  assert.ok(editBtns.length > 0, 'Sightseeing Edit button should render');
  editBtns[0].props.onPress();
  tree = rerender();

  const addPlaceBtns = collectNodes(tree, (n) => n.props?.accessibilityLabel === 'Add Place');
  assert.ok(addPlaceBtns.length > 0, 'Add Place button should render');
  addPlaceBtns[0].props.onPress();
  tree = rerender();
  const selectPatnitopBtns = collectNodes(tree, (n) => n.props?.accessibilityLabel === 'Select Patnitop');
  assert.ok(selectPatnitopBtns.length > 0, 'Patnitop option should render in picker');
  selectPatnitopBtns[0].props.onPress();
  tree = rerender();

  // Trigger Proceed with Booking directly while sightseeing editor holds live edits
  const proceedBtns = collectNodes(
    tree,
    (n) =>
      typeof n.props?.onPress === 'function' &&
      (n.props?.accessibilityLabel === 'Proceed to Guided Booking Wizard' || textOf(n).includes('Proceed with Booking'))
  );
  assert.ok(proceedBtns.length > 0, 'Proceed with Booking CTA should render');
  proceedBtns[0].props.onPress();

  assert.equal(navCalls.length, 1);
  assert.equal(navCalls[0].screen, 'MainTabs');
  assert.equal(navCalls[0].params.screen, 'Booking');
  const bParams = navCalls[0].params.params;
  assert.equal(bParams.destination, 'Shri Mata Vaishno Devi Shrine');
  assert.equal(bParams.origin, 'New Delhi');
  assert.equal(bParams.duration, 4);
  assert.equal(bParams.pax, 3);
  assert.equal(bParams.pilgrims.length, 3);
  assert.equal(bParams.pilgrims[0].full_name, 'Neha Sharma');
  assert.ok(bParams.missingBookingFields.includes('Travel Start Date'));
  assert.ok(bParams.missingBookingFields.includes('Traveller Names & Ages'));
  assert.ok(bParams.itinerary.destinations.includes('Patnitop'), 'Live sightseeing edit (Patnitop) carries into Booking');
  assert.ok(bParams.itinerary.budget_evaluation);
  assert.ok(bParams.itinerary.transport_summary);
});

test('Phase 8.8.95 Integrated Draft Isolation & Guest-to-Login Adoption (Section 6)', async () => {
  const storeMap = new Map();
  const storagePath = path.join(SRC_DIR, 'utils', 'storage.js');
  const compiled = babel.transformSync(fs.readFileSync(storagePath, 'utf8'), {
    filename: storagePath,
    plugins: [
      [require.resolve('@babel/plugin-transform-react-jsx'), { runtime: 'automatic' }],
      [require.resolve('@babel/plugin-transform-modules-commonjs')],
    ],
  });
  const mod = { exports: {} };
  const fn = new Function('require', 'module', 'exports', compiled.code);
  fn(
    (id) => {
      if (id === 'expo-secure-store') {
        return { isAvailableAsync: async () => true, getItemAsync: async (k) => storeMap.get(k) || null, setItemAsync: async (k, v) => storeMap.set(k, v), deleteItemAsync: async (k) => storeMap.delete(k) };
      }
      if (id === '@react-native-async-storage/async-storage') {
        const asyncMock = {
          getItem: async (k) => storeMap.get(k) || null,
          setItem: async (k, v) => storeMap.set(k, v),
          removeItem: async (k) => storeMap.delete(k),
          getAllKeys: async () => Array.from(storeMap.keys()),
          multiRemove: async (keys) => keys.forEach((k) => storeMap.delete(k)),
        };
        return { default: asyncMock, __esModule: true };
      }
      return require(id);
    },
    mod,
    mod.exports
  );
  const storageMod = mod.exports;

  // User A has own draft; Guest starts another draft with sensitive secrets -> adopts cleanly on login without touching User A
  await storageMod.saveBookingDraft({ origin: 'Pune', pax: 4, step: 2 }, 'user_A');
  await storageMod.saveBookingDraft({ origin: 'Jaipur', pax: 2, step: 3, otp: '445566', access_token: 'secret-tok' }, null);

  const adoptedB = await storageMod.adoptGuestBookingDraftForUser('user_B');
  assert.equal(adoptedB.origin, 'Jaipur');
  assert.equal(adoptedB.ownerScope, 'user:user_B');
  assert.equal(adoptedB.otp, undefined);
  assert.equal(adoptedB.access_token, undefined);
  assert.equal(await storageMod.getBookingDraft(null), null);
  assert.equal((await storageMod.getBookingDraft('user_A')).origin, 'Pune');

  // Clear all scopes on logout leaves zero residual drafts
  await storageMod.clearBookingDraft('user_B', { clearAllScopes: true });
  assert.equal(await storageMod.getBookingDraft('user_A'), null);
  assert.equal(await storageMod.getBookingDraft('user_B'), null);
});

test('Phase 8.8.95 Preserved Scope Check: Chat photo components preserve photo logic (only AUD-014 link guard in ChatBubble.jsx)', () => {
  const outWeb = execSync(
    'git status --porcelain -- frontend/src/components/MessageItem.jsx frontend/src/components/DestinationGalleryCard.jsx',
    { cwd: REPO_ROOT, encoding: 'utf8' }
  ).trim();
  assert.equal(outWeb, '');

  const cbDiff = execSync('git diff -U0 -- android/src/components/ChatBubble.jsx', { cwd: REPO_ROOT, encoding: 'utf8' });
  const changedLines = cbDiff
    .split(/\r?\n/)
    .filter((line) => (line.startsWith('+') || line.startsWith('-')) && !line.startsWith('+++') && !line.startsWith('---'));
  for (const line of changedLines) {
    assert.ok(
      line.includes('openExternalUrlSafely') || line.includes('Linking') || line.includes("from 'react-native'"),
      `Only AUD-014 link guard may change in ChatBubble.jsx; got: ${line}`
    );
  }
});

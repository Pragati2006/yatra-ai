import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

import {
  getAvailableSightseeingCatalogue,
  searchSightseeingCatalogue,
  validateCustomPlaceName,
  getItinerarySightseeingPlaces,
  getAssignedDaysForPlace,
  addSightseeingPlace,
  removeSightseeingPlace,
  replaceSightseeingPlace,
  reorderSightseeingPlaces,
  buildUpdatedItineraryWithSightseeing,
} from '../utils/sightseeingEditor.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SRC_DIR = path.resolve(__dirname, '..');
const ANDROID_ROOT = path.resolve(SRC_DIR, '..');
const require = createRequire(path.join(ANDROID_ROOT, 'package.json'));
const babel = require('@babel/core');

function createItineraryHarness({ apiOverrides = {} } = {}) {
  const hookSlots = [];
  let hookIdx = 0;
  let currentComp = null;
  let currentProps = null;
  const navigationCalls = [];
  const alerts = [];
  let guestSession = { draft: null, undoStack: [] };

  const rerender = () => {
    hookIdx = 0;
    return currentComp(currentProps);
  };

  const MockReact = {
    createContext: (def) => ({ _def: def, Provider: ({ children }) => children }),
    useState: (init) => {
      const i = hookIdx++;
      if (!(i in hookSlots)) hookSlots[i] = typeof init === 'function' ? init() : init;
      return [
        hookSlots[i],
        (val) => {
          hookSlots[i] = typeof val === 'function' ? val(hookSlots[i]) : val;
        },
      ];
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

  const apiStub = {
    upsertItinerary: async (p) => ({
      itinerary: {
        itinerary_id: p.itineraryId || 'itin-saved-1',
        title: p.title,
        revision: (p.expectedRevision || 1) + 1,
        my_role: 'OWNER',
        can_edit: true,
        is_owner: true,
        data: p.itinerary,
      },
    }),
    getItineraryDetail: async () => null,
    previewItineraryEdit: async () => ({}),
    applyItineraryEdit: async () => ({}),
    undoItineraryEdit: async () => ({}),
    createItineraryInvite: async () => ({}),
    listItineraryShares: async () => ({ members: [], invites: [] }),
    updateItineraryMemberRole: async () => ({}),
    revokeItineraryMember: async () => ({}),
    revokeItineraryInvite: async () => ({}),
    getAuthMe: async () => ({ authenticated: false, user: null }),
    previewGuestItineraryEdit: async () => ({}),
    getGuestItinerarySession: () => guestSession,
    setGuestItinerarySession: (draft, undoStack = []) => { guestSession = { draft, undoStack }; },
    clearGuestItinerarySession: () => { guestSession = { draft: null, undoStack: [] }; },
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

  const mount = (routeParams) => {
    const Comp = loadModule(path.join(SRC_DIR, 'screens', 'ItineraryScreen.jsx')).default;
    currentComp = Comp;
    currentProps = { navigation: navMock, route: { params: routeParams } };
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
          validateRenderTree(t(node.props || {}), [...trace, t.name || 'Component']);
        }
        return;
      }
      if (typeof t === 'object' && t.type) {
        validateRenderTree(t.type(node.props || {}), [...trace, t.type.name || 'Memo']);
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

  const findEl = (node, predicate) => {
    if (!node) return null;
    if (Array.isArray(node)) {
      for (const c of node) {
        const found = findEl(c, predicate);
        if (found) return found;
      }
      return null;
    }
    if (typeof node === 'object' && 'type' in node) {
      if (predicate(node)) return node;
      return findEl(node.props?.children, predicate);
    }
    return null;
  };

  return {
    mount,
    rerender,
    validateRenderTree,
    collectText,
    findEl,
    navigationCalls,
    alerts,
    getGuestSession: () => guestSession,
  };
}

const SAMPLE_DAYS = [
  {
    day_number: 1,
    title: 'Arrival at Katra & Registration',
    activities: [
      '10:00 AM: Travel by Train from New Delhi to SVDK Katra',
      '02:00 PM: Hotel check-in & mandatory RFID registration',
    ],
  },
  {
    day_number: 2,
    title: 'Holy Bhawan Darshan',
    activities: [
      '06:00 AM: Trek pause at Charan Paduka & Ardhkuwari Cave',
      { time: '12:00 PM', duration: '2 hrs', activity: 'Visit Holy Cave Bhawan (Mata Vaishno Devi)', place: 'Holy Cave Bhawan (Mata Vaishno Devi)' },
      { time: '03:00 PM', duration: '1.5 hrs', activity: 'Visit Bhairavnath Temple', place: 'Bhairavnath Temple' },
    ],
  },
  {
    day_number: 3,
    title: 'Local Katra Excursion',
    activities: [
      '09:00 AM: Leisure breakfast at hotel',
      { time: '01:00 PM', duration: '2 hrs', activity: 'Visit Baba Dhansar', place: 'Baba Dhansar' },
    ],
  },
];

test('Phase 8.8.92 (1-6,9,10,14) — Helper logic: catalogue search, add, duplicate prevention, remove, replace, reorder, schedule consistency & invalid handling', () => {
  const cat = getAvailableSightseeingCatalogue();
  assert.ok(cat.length >= 43, `Expected >= 43 verified places, got ${cat.length}`);

  const initialPlaces = ['Charan Paduka', 'Ardhkuwari Cave', 'Baba Dhansar'];
  const filtered = searchSightseeingCatalogue(cat, 'patni', initialPlaces);
  assert.ok(filtered.some((p) => p.name === 'Patnitop'));

  // 3 & 14: Duplicate prevention (case-insensitive & alias) + invalid custom names
  assert.equal(validateCustomPlaceName('', initialPlaces).ok, false);
  assert.equal(validateCustomPlaceName('!', initialPlaces).ok, false);
  assert.equal(validateCustomPlaceName('a', initialPlaces).ok, false);
  assert.equal(validateCustomPlaceName('ardh kuwari', initialPlaces).ok, false);
  assert.equal(addSightseeingPlace({ places: initialPlaces, days: SAMPLE_DAYS, placeName: 'Baba Dhansar', targetDayNumber: 3 }).ok, false);

  // 2: Add Patnitop on Day 3
  const added = addSightseeingPlace({ places: initialPlaces, days: SAMPLE_DAYS, placeName: 'Patnitop', targetDayNumber: 3 });
  assert.equal(added.ok, true);
  assert.deepEqual(added.places, ['Charan Paduka', 'Ardhkuwari Cave', 'Baba Dhansar', 'Patnitop']);
  assert.deepEqual(getAssignedDaysForPlace(added.days, 'Patnitop'), [3]);
  // Non-existent day does not invent a day and surfaces explicit notice
  const unassignedAdd = addSightseeingPlace({ places: added.places, days: added.days, placeName: 'Shiv Khori', targetDayNumber: null });
  assert.equal(unassignedAdd.ok, true);
  assert.equal(unassignedAdd.assignedDay, null);
  assert.ok(unassignedAdd.notice.includes('without a scheduled day'));

  // 4 & 10: Remove Baba Dhansar removes Day 3 activity but preserves breakfast & Day 1 train/hotel
  const removed = removeSightseeingPlace({ places: added.places, days: added.days, placeName: 'Baba Dhansar' });
  assert.deepEqual(removed.places, ['Charan Paduka', 'Ardhkuwari Cave', 'Patnitop']);
  assert.deepEqual(getAssignedDaysForPlace(removed.days, 'Baba Dhansar'), []);
  assert.ok(removed.days[2].activities.some((a) => String(a).includes('Leisure breakfast')), 'Unrelated breakfast preserved');
  assert.ok(removed.days[0].activities[0].includes('Train'), 'Unrelated Day 1 train activity preserved');

  // Combined string activity pruning: remove Charan Paduka keeps Ardhkuwari Cave intact
  const pruned = removeSightseeingPlace({ places: removed.places, days: removed.days, placeName: 'Charan Paduka' });
  assert.ok(pruned.days[1].activities[0].includes('Ardhkuwari Cave'), 'Other place in combined activity preserved');
  assert.equal(getAssignedDaysForPlace(pruned.days, 'Charan Paduka').length, 0);

  // 5: Replace Patnitop -> Nau Devi Cave Temple preserves Day 3 assignment
  const replaced = replaceSightseeingPlace({ places: pruned.places, days: pruned.days, oldPlace: 'Patnitop', newPlace: 'Nau Devi Cave Temple' });
  assert.equal(replaced.ok, true);
  assert.deepEqual(replaced.places, ['Ardhkuwari Cave', 'Nau Devi Cave Temple']);
  assert.deepEqual(getAssignedDaysForPlace(replaced.days, 'Nau Devi Cave Temple'), [3]);
  assert.deepEqual(getAssignedDaysForPlace(replaced.days, 'Patnitop'), []);

  // 6: Reorder on same day updates both list order and Day 3 sightseeing order
  const twoOnDay3 = addSightseeingPlace({ places: ['Baba Dhansar', 'Nau Devi Cave Temple'], days: [
    {
      day_number: 1,
      title: 'Day 1',
      activities: [
        '09:00 AM: Leisure breakfast',
        { time: '11:00 AM', activity: 'Visit Baba Dhansar', place: 'Baba Dhansar' },
        { time: '03:00 PM', activity: 'Visit Nau Devi Cave Temple', place: 'Nau Devi Cave Temple' },
      ],
    },
  ], placeName: 'Sanasar', targetDayNumber: 1 });
  const reordered = reorderSightseeingPlaces({ places: twoOnDay3.places, days: twoOnDay3.days, fromIndex: 2, toIndex: 0 });
  assert.equal(reordered.ok, true);
  assert.deepEqual(reordered.places, ['Sanasar', 'Baba Dhansar', 'Nau Devi Cave Temple']);
  assert.equal(reordered.days[0].activities[0], '09:00 AM: Leisure breakfast', 'Non-sightseeing slot preserved');
  assert.equal(reordered.days[0].activities[1].place, 'Sanasar', 'Moved sight moved first in Day 1');

  // Build updated payload handles cleared list cleanly
  const clearedPayload = buildUpdatedItineraryWithSightseeing({ title: 'Test', destination: 'Vaishno Devi' }, { places: [], days: [] });
  assert.equal(clearedPayload.destinations_cleared, true);
  assert.deepEqual(getItinerarySightseeingPlaces(clearedPayload, ['Fallback']), []);
});

test('Phase 8.8.92 (1,2,4,5,6,7,8,11,12) — Guest ItineraryScreen: Edit, Add, Remove+Undo, Replace, Reorder, Save & Cancel preserve draft and Auth handoff', async () => {
  const draft = {
    title: 'Vaishno Devi Pilgrimage (3 Days)',
    destination: 'Shri Mata Vaishno Devi Shrine',
    duration_days: 3,
    travellers_count: 2,
    destinations: ['Charan Paduka', 'Ardhkuwari Cave', 'Baba Dhansar'],
    request: { origin: 'New Delhi', duration_days: 3, pax: 2 },
    days: SAMPLE_DAYS,
  };

  const h = createItineraryHarness();
  let tree = h.mount({ guestItineraryDraft: draft });
  h.validateRenderTree(tree, ['ItineraryScreen']);

  // 1: Open editor
  const editBtn = h.findEl(tree, (el) => el.props?.accessibilityLabel === 'Edit Sightseeing & Holy Sites');
  assert.ok(editBtn, 'Edit button must be rendered in Sightseeing & Holy Sites');
  editBtn.props.onPress();
  tree = h.rerender();
  h.validateRenderTree(tree, ['ItineraryScreen']);
  assert.ok(h.collectText(tree).join('\n').includes('Customize Sightseeing'));

  // 8: Cancel test -> add place then Cancel restores exact original places
  const addBtn1 = h.findEl(tree, (el) => el.props?.accessibilityLabel === 'Add Place');
  addBtn1.props.onPress();
  tree = h.rerender();
  const patnitopBtn = h.findEl(tree, (el) => el.props?.accessibilityLabel === 'Select Patnitop');
  assert.ok(patnitopBtn, 'Verified place Patnitop must appear in picker');
  patnitopBtn.props.onPress();
  tree = h.rerender();
  assert.ok(h.collectText(tree).join('\n').includes('Patnitop'));

  const cancelBtn = h.findEl(tree, (el) => el.props?.accessibilityLabel === 'Cancel Sightseeing Changes');
  cancelBtn.props.onPress();
  tree = h.rerender();
  assert.ok(!h.collectText(tree).join('\n').includes('Patnitop'), 'Cancel must discard unconfirmed additions');

  // Re-open editor -> Add custom place -> Remove + Undo -> Replace -> Reorder -> Save Changes
  h.findEl(tree, (el) => el.props?.accessibilityLabel === 'Edit Sightseeing & Holy Sites').props.onPress();
  tree = h.rerender();

  // Remove Baba Dhansar -> Undo Banner appears -> Undo restores it
  h.findEl(tree, (el) => el.props?.accessibilityLabel === 'Remove Baba Dhansar').props.onPress();
  tree = h.rerender();
  const undoBannerBtn = h.findEl(tree, (el) => el.props?.accessibilityLabel === 'Undo Remove Sightseeing Place');
  assert.ok(undoBannerBtn, 'Undo Remove banner must appear after deletion');
  undoBannerBtn.props.onPress();
  tree = h.rerender();
  assert.ok(h.collectText(tree).join('\n').includes('Baba Dhansar'), 'Undo must restore removed place');

  // Replace Baba Dhansar with Patnitop
  h.findEl(tree, (el) => el.props?.accessibilityLabel === 'Replace Baba Dhansar').props.onPress();
  tree = h.rerender();
  h.findEl(tree, (el) => el.props?.accessibilityLabel === 'Select Patnitop').props.onPress();
  tree = h.rerender();

  // Reorder Patnitop up (from index 2 -> 1)
  h.findEl(tree, (el) => el.props?.accessibilityLabel === 'Move Patnitop up').props.onPress();
  tree = h.rerender();

  // 7, 11, 12: Save Changes updates guestDraft & guestSession without requiring login
  h.findEl(tree, (el) => el.props?.accessibilityLabel === 'Save Sightseeing Changes').props.onPress();
  tree = h.rerender();
  h.validateRenderTree(tree, ['ItineraryScreen']);

  const savedSession = h.getGuestSession();
  assert.ok(savedSession.draft, 'Guest session draft must be updated');
  assert.deepEqual(savedSession.draft.destinations, ['Charan Paduka', 'Patnitop', 'Ardhkuwari Cave']);
  assert.equal(savedSession.undoStack.length, 1, 'Previous draft pushed to guestUndoStack');
  assert.equal(h.navigationCalls.length, 0, 'Guest editing must NOT navigate to Auth');

  // Trigger Save to Itineraries -> verifies Auth handoff preserves edited destinations
  const saveToAccountBtn = h.findEl(
    tree,
    (el) => typeof el.props?.onPress === 'function' && h.collectText(el).join('').includes('Save to Itineraries')
  );
  await saveToAccountBtn.props.onPress();
  assert.equal(h.navigationCalls[0].screen, 'Auth');
  assert.deepEqual(h.navigationCalls[0].params.returnParams.guestItineraryDraft.destinations, [
    'Charan Paduka',
    'Patnitop',
    'Ardhkuwari Cave',
  ]);
});

test('Phase 8.8.92 (13,14) — Authenticated OWNER persists changes via upsertItinerary, error preserves edits, and VIEWER cannot open editor', async () => {
  const upsertPayloads = [];
  let failNextSave = true;

  const hOwner = createItineraryHarness({
    apiOverrides: {
      upsertItinerary: async (payload) => {
        upsertPayloads.push(payload);
        if (failNextSave) {
          failNextSave = false;
          throw new Error('Revision conflict (409)');
        }
        return {
          itinerary: {
            itinerary_id: payload.itineraryId,
            title: payload.title,
            revision: 3,
            my_role: 'OWNER',
            can_edit: true,
            is_owner: true,
            destinations: payload.itinerary.destinations,
            data: payload.itinerary,
          },
        };
      },
    },
  });

  const savedOwnerRecord = {
    itinerary_id: 'itin-owner-92',
    title: 'Saved Vaishno Devi Plan',
    revision: 2,
    my_role: 'OWNER',
    can_edit: true,
    is_owner: true,
    destination: 'Shri Mata Vaishno Devi Shrine',
    duration_days: 3,
    travellers_count: 2,
    data: {
      title: 'Saved Vaishno Devi Plan',
      destination: 'Shri Mata Vaishno Devi Shrine',
      destinations: ['Baba Dhansar'],
      days: SAMPLE_DAYS,
    },
  };

  let tree = hOwner.mount({ savedItinerary: savedOwnerRecord, itinerary: savedOwnerRecord.data });
  hOwner.findEl(tree, (el) => el.props?.accessibilityLabel === 'Edit Sightseeing & Holy Sites').props.onPress();
  tree = hOwner.rerender();

  // Add custom place
  hOwner.findEl(tree, (el) => el.props?.accessibilityLabel === 'Add Place').props.onPress();
  tree = hOwner.rerender();
  const searchInput = hOwner.findEl(tree, (el) => el.props?.accessibilityLabel === 'Search or enter sightseeing place');
  searchInput.props.onChangeText('Darshan Point View');
  tree = hOwner.rerender();
  hOwner.findEl(tree, (el) => el.props?.accessibilityLabel === 'Use Custom Place Name').props.onPress();
  tree = hOwner.rerender();

  // First save fails -> stays in editor and displays error cleanly without crashing
  await hOwner.findEl(tree, (el) => el.props?.accessibilityLabel === 'Save Sightseeing Changes').props.onPress();
  tree = hOwner.rerender();
  assert.ok(hOwner.collectText(tree).join('\n').includes('Revision conflict (409)'));
  assert.ok(hOwner.findEl(tree, (el) => el.props?.accessibilityLabel === 'Save Sightseeing Changes'), 'Editor remains open on failure');

  // Second save succeeds via upsertItinerary
  await hOwner.findEl(tree, (el) => el.props?.accessibilityLabel === 'Save Sightseeing Changes').props.onPress();
  tree = hOwner.rerender();
  assert.equal(upsertPayloads.length, 2);
  assert.equal(upsertPayloads[1].itineraryId, 'itin-owner-92');
  assert.equal(upsertPayloads[1].expectedRevision, 2);
  assert.deepEqual(upsertPayloads[1].itinerary.destinations, ['Baba Dhansar', 'Darshan Point View']);
  assert.equal(hOwner.findEl(tree, (el) => el.props?.accessibilityLabel === 'Save Sightseeing Changes'), null, 'Editor closes cleanly after save');

  // VIEWER role cannot open Sightseeing Editor
  const hViewer = createItineraryHarness();
  const viewerTree = hViewer.mount({
    savedItinerary: { ...savedOwnerRecord, my_role: 'VIEWER', can_edit: false, is_owner: false },
    itinerary: savedOwnerRecord.data,
  });
  assert.equal(hViewer.findEl(viewerTree, (el) => el.props?.accessibilityLabel === 'Edit Sightseeing & Holy Sites'), null);
});


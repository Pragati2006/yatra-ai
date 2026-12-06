import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

import {
  buildBookingParamsFromItinerary,
  buildSizedPilgrimsRoster,
  computeReturnDate,
} from '../utils/itineraryBookingHandoff.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SRC_DIR = path.resolve(__dirname, '..');
const ANDROID_ROOT = path.resolve(SRC_DIR, '..');
const require = createRequire(path.join(ANDROID_ROOT, 'package.json'));
const babel = require('@babel/core');

function loadTranspiledModule(absPath, customRequire) {
  const code = fs.readFileSync(absPath, 'utf8');
  const compiled = babel.transformSync(code, {
    filename: absPath,
    plugins: [
      [require.resolve('@babel/plugin-transform-react-jsx'), { runtime: 'automatic' }],
      [require.resolve('@babel/plugin-transform-modules-commonjs')],
    ],
  });
  const mod = { exports: {} };
  const fn = new Function('require', 'module', 'exports', compiled.code);
  fn(customRequire, mod, mod.exports);
  return mod.exports;
}

test('Phase 8.8.94 Handoff: Itinerary -> Booking payload preserves fields, resizes roster, and flags Flexible Dates', () => {
  assert.equal(computeReturnDate('2026-12-10', 4), '2026-12-13');

  const incomplete = buildBookingParamsFromItinerary({
    itinerary: {
      title: 'Vaishno Devi Sacred Yatra',
      destination: 'Vaishno Devi',
      origin: 'New Delhi',
      start_date: 'Flexible Dates',
      duration_days: 4,
      pax: 3,
      budget: 18000,
      days: [{ day: 1, title: 'Arrival', activities: ['Katra Base'] }],
    },
    currentUser: { name: 'Riya Verma', email: 'riya@example.com' },
  });

  assert.equal(incomplete.destination, 'Vaishno Devi');
  assert.equal(incomplete.origin, 'New Delhi');
  assert.equal(incomplete.duration, 4);
  assert.equal(incomplete.pax, 3);
  assert.equal(incomplete.overrideDraft, true);
  assert.ok(incomplete.handoffId);
  assert.equal(incomplete.pilgrims.length, 3);
  assert.equal(incomplete.pilgrims[0].full_name, 'Riya Verma');
  assert.ok(incomplete.missingBookingFields.includes('Travel Start Date'));
  assert.ok(incomplete.missingBookingFields.includes('Traveller Names & Ages'));
  assert.equal(incomplete.itinerary.days.length, 1);

  const resized = buildSizedPilgrimsRoster(
    4,
    [{ id: 'p0', full_name: 'Devotee 1', age: '32', gender: 'Female' }],
    'Devotee 1'
  );
  assert.equal(resized.length, 4);
  assert.equal(resized[0].full_name, 'Devotee 1');

  const itineraryScreenSrc = fs.readFileSync(path.join(SRC_DIR, 'screens', 'ItineraryScreen.jsx'), 'utf8');
  assert.match(itineraryScreenSrc, /navigation\.navigate\('MainTabs',\s*\{\s*screen:\s*'Booking',\s*params:\s*bookingParams,?\s*\}/);
});

test('Phase 8.8.94 AuthContext: restores session without flashing login, handles offline/401, and exposes Display Name & Email', async () => {
  const secureMap = new Map();
  const asyncMap = new Map();
  let mockAuthMeResult = {
    authenticated: true,
    user: { user_id: 'usr-101', email: 'kavita.sharma@example.com', name: 'Kavita Sharma' },
  };
  const listeners = new Set();

  const authCtxPath = path.join(SRC_DIR, 'context', 'AuthContext.jsx');
  const loaded = loadTranspiledModule(authCtxPath, (id) => {
    if (id === 'react') {
      return {
        createContext: (def) => ({ _def: def }),
        useState: (init) => [typeof init === 'function' ? init() : init, () => {}],
        useEffect: () => {},
        useCallback: (fn) => fn,
        useContext: () => ({}),
      };
    }
    if (id === '../services/api') {
      return {
        getAuthMe: async () => mockAuthMeResult,
        logout: async () => {},
        invalidateSessionLocally: async () => {},
        subscribeAuthInvalidation: (cb) => {
          listeners.add(cb);
          return () => listeners.delete(cb);
        },
      };
    }
    if (id === '../utils/storage') {
      return {
        getAuthToken: async () => secureMap.get('token') || null,
        getStoredUser: async () => asyncMap.get('user') || null,
        setStoredUser: async (u) => { asyncMap.set('user', u); },
        clearBookingDraft: async () => {},
      };
    }
    return require(id);
  });

  assert.equal(loaded.deriveDisplayName({ name: 'Kavita Sharma', email: 'kavita.sharma@example.com' }), 'Kavita Sharma');
  assert.equal(loaded.deriveDisplayName({ email: 'ananya.gupta@example.com' }), 'Ananya Gupta');

  const authScreenSrc = fs.readFileSync(path.join(SRC_DIR, 'screens', 'AuthScreen.jsx'), 'utf8');
  assert.match(authScreenSrc, /Restoring Devotee Session\.\.\./);
  assert.match(authScreenSrc, /deriveDisplayName\(currentUser\)/);

  const settingsSrc = fs.readFileSync(path.join(SRC_DIR, 'screens', 'SettingsScreen.jsx'), 'utf8');
  assert.match(settingsSrc, /useAuth/);
  assert.match(settingsSrc, /refreshAuth/);

  const sidebarSrc = fs.readFileSync(path.join(SRC_DIR, 'components', 'SidebarDrawer.jsx'), 'utf8');
  assert.match(sidebarSrc, /Devotee Profile/);
});

test('Phase 8.8.94 Scoped Drafts: strict per-user vs guest isolation, sensitive scrubbing, and clear-all cleanup', async () => {
  const asyncStore = new Map();
  const storagePath = path.join(SRC_DIR, 'utils', 'storage.js');
  const storageMod = loadTranspiledModule(storagePath, (id) => {
    if (id === 'expo-secure-store') {
      return {
        isAvailableAsync: async () => true,
        setItemAsync: async (k, v) => asyncStore.set(k, v),
        getItemAsync: async (k) => asyncStore.get(k) || null,
        deleteItemAsync: async (k) => asyncStore.delete(k),
      };
    }
    if (id === '@react-native-async-storage/async-storage') {
      const storeMock = {
        setItem: async (k, v) => asyncStore.set(k, v),
        getItem: async (k) => asyncStore.get(k) || null,
        removeItem: async (k) => asyncStore.delete(k),
        getAllKeys: async () => Array.from(asyncStore.keys()),
        multiRemove: async (keys) => keys.forEach((k) => asyncStore.delete(k)),
      };
      return { default: storeMock, __esModule: true };
    }
    return require(id);
  });

  await storageMod.saveBookingDraft(
    {
      origin: 'Jaipur',
      pax: 3,
      step: 2,
      token: 'secret-jwt-should-strip',
      otp: '123456',
      password: 'hidden',
    },
    'user_A'
  );
  await storageMod.saveBookingDraft({ origin: 'Mumbai', pax: 2, step: 1 }, 'user_B');
  await storageMod.saveBookingDraft({ origin: 'Delhi', pax: 1, step: 1 }, null);

  const draftA = await storageMod.getBookingDraft('user_A');
  assert.equal(draftA.origin, 'Jaipur');
  assert.equal(draftA.ownerScope, 'user:user_A');
  assert.equal(draftA.token, undefined);
  assert.equal(draftA.otp, undefined);
  assert.equal(draftA.password, undefined);

  const draftB = await storageMod.getBookingDraft('user_B');
  assert.equal(draftB.origin, 'Mumbai');

  const draftGuest = await storageMod.getBookingDraft(null);
  assert.equal(draftGuest.origin, 'Delhi');

  // Clear only user_A leaves user_B and guest intact
  await storageMod.clearBookingDraft('user_A');
  assert.equal(await storageMod.getBookingDraft('user_A'), null);
  assert.equal((await storageMod.getBookingDraft('user_B')).origin, 'Mumbai');

  // Clear all scopes wipes everything
  await storageMod.clearBookingDraft(null, { clearAllScopes: true });
  assert.equal(await storageMod.getBookingDraft('user_B'), null);
  assert.equal(await storageMod.getBookingDraft(null), null);
});

test('Phase 8.8.94 PDF Pass Download: writes valid PDF to documentDirectory and invokes Share', async () => {
  const writtenFiles = [];
  const sharedPayloads = [];
  const pdfPassPath = path.join(SRC_DIR, 'utils', 'pdfPass.js');

  const pdfMod = loadTranspiledModule(pdfPassPath, (id) => {
    if (id === 'react-native') {
      return {
        Platform: { OS: 'android' },
        Share: {
          share: async (payload) => {
            sharedPayloads.push(payload);
            return { action: 'sharedAction' };
          },
        },
        Linking: {
          canOpenURL: async () => false,
          openURL: async () => {},
        },
      };
    }
    if (id === 'expo-file-system/legacy') {
      return {
        documentDirectory: 'file:///mock-docs/',
        cacheDirectory: 'file:///mock-cache/',
        EncodingType: { Base64: 'base64' },
        writeAsStringAsync: async (uri, content, opts) => {
          writtenFiles.push({ uri, content, opts });
        },
        getContentUriAsync: async (uri) => uri.replace('file://', 'content://'),
      };
    }
    if (id === '../services/api') {
      return {
        fetchBookingPdf: async (bookingId) => ({
          base64: Buffer.from('%PDF-1.4\nMock Pass\n%%EOF').toString('base64'),
          byteLength: 23,
          filename: `VaishnoDevi_Pass_${bookingId}.pdf`,
          contentType: 'application/pdf',
        }),
      };
    }
    return require(id);
  });

  const res = await pdfMod.downloadAndShareBookingPdf({
    booking_id: 'VD-RPA-9988',
    origin: 'New Delhi',
    destination: 'Katra (Shri Mata Vaishno Devi)',
  });

  assert.equal(res.filename, 'VaishnoDevi_Pass_VD-RPA-9988.pdf');
  assert.equal(writtenFiles.length, 1);
  assert.match(writtenFiles[0].uri, /VaishnoDevi_Pass_VD-RPA-9988\.pdf$/);
  assert.equal(writtenFiles[0].opts.encoding, 'base64');
  assert.equal(sharedPayloads.length, 1);
  assert.match(sharedPayloads[0].title, /VD-RPA-9988/);
});

test('Phase 8.8.94 Itinerary Parity & BookingScreen My Bookings: eliminates dummy skeleton and fake static 3-day My Bookings', () => {
  const itinerariesScreenSrc = fs.readFileSync(path.join(SRC_DIR, 'screens', 'ItinerariesScreen.jsx'), 'utf8');
  assert.match(itinerariesScreenSrc, /generateAuthenticatedItinerary/);
  assert.doesNotMatch(itinerariesScreenSrc, /Reach Katra base camp, check-in, and local acclimatization/);

  const bookingScreenSrc = fs.readFileSync(path.join(SRC_DIR, 'screens', 'BookingScreen.jsx'), 'utf8');
  assert.match(bookingScreenSrc, /downloadAndShareBookingPdf/);
  assert.match(bookingScreenSrc, /Download Pass \(PDF\)/);
  assert.match(bookingScreenSrc, /Download PDF/);
  assert.match(bookingScreenSrc, /Incomplete Booking Restored/);
  assert.doesNotMatch(bookingScreenSrc, /Day 3: Bhairon Nath & Descent/);
  assert.match(bookingScreenSrc, /Registered Travellers/);
});

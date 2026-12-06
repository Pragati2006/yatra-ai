import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  getWebBookingDraftKey,
  saveWebBookingDraft,
  getWebBookingDraft,
  clearWebBookingDraft,
} from '../utils/bookingDraftStorage.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SRC_DIR = path.resolve(__dirname, '..');

function createMemoryStorage() {
  const map = new Map();
  return {
    get length() {
      return map.size;
    },
    key(index) {
      return Array.from(map.keys())[index] ?? null;
    },
    getItem(k) {
      return map.has(k) ? map.get(k) : null;
    },
    setItem(k, v) {
      map.set(k, String(v));
    },
    removeItem(k) {
      map.delete(k);
    },
  };
}

test('Phase 8.8.94 Web Drafts: strict account vs guest isolation, token stripping, and completion exclusion', () => {
  const storage = createMemoryStorage();

  assert.equal(getWebBookingDraftKey(null), 'yatra_booking_draft_web_guest');
  assert.equal(getWebBookingDraftKey('user_1'), 'yatra_booking_draft_web_user_user_1');

  saveWebBookingDraft(
    {
      planningMode: 'form',
      currentStep: 2,
      tripRequest: { origin: 'Chandigarh', pax: 3 },
      session_token: 'strip-me',
      otp: '999999',
    },
    'user_1',
    storage
  );
  saveWebBookingDraft(
    {
      planningMode: 'form',
      currentStep: 1,
      tripRequest: { origin: 'Mumbai', pax: 2 },
    },
    'user_2',
    storage
  );
  saveWebBookingDraft(
    {
      planningMode: 'form',
      currentStep: 1,
      tripRequest: { origin: 'Delhi', pax: 1 },
    },
    null,
    storage
  );

  const d1 = getWebBookingDraft('user_1', storage);
  assert.equal(d1.tripRequest.origin, 'Chandigarh');
  assert.equal(d1.session_token, undefined);
  assert.equal(d1.otp, undefined);

  const d2 = getWebBookingDraft('user_2', storage);
  assert.equal(d2.tripRequest.origin, 'Mumbai');

  // Completed step drafts are never stored
  const skipped = saveWebBookingDraft({ planningMode: 'form', currentStep: 4 }, 'user_1', storage);
  assert.equal(skipped, null);

  clearWebBookingDraft('user_1', {}, storage);
  assert.equal(getWebBookingDraft('user_1', storage), null);
  assert.equal(getWebBookingDraft('user_2', storage).tripRequest.origin, 'Mumbai');

  clearWebBookingDraft(null, { clearAllScopes: true }, storage);
  assert.equal(getWebBookingDraft('user_2', storage), null);
  assert.equal(getWebBookingDraft(null, storage), null);
});

test('Phase 8.8.94 Web Parity & Reset: App handoff, ItinerariesView shared generator, YatraBooking draft reset, and SavedTripsModal details', () => {
  const itinerariesViewSrc = fs.readFileSync(path.join(SRC_DIR, 'components', 'ItinerariesView.jsx'), 'utf8');
  assert.match(itinerariesViewSrc, /generateAuthenticatedItinerary/);
  assert.doesNotMatch(itinerariesViewSrc, /Arrival & Sacred Transit Check-in/);

  const appSrc = fs.readFileSync(path.join(SRC_DIR, 'App.jsx'), 'utf8');
  assert.match(appSrc, /planningMode:\s*'form'/);
  assert.match(appSrc, /handoffId/);

  const bookingPageSrc = fs.readFileSync(path.join(SRC_DIR, 'pages', 'YatraBooking.jsx'), 'utf8');
  assert.match(bookingPageSrc, /saveWebBookingDraft/);
  assert.match(bookingPageSrc, /clearWebBookingDraft/);
  assert.match(bookingPageSrc, /resetBookingFlowState/);
  assert.match(bookingPageSrc, /Incomplete Booking Draft Restored/);

  const apiSrc = fs.readFileSync(path.join(SRC_DIR, 'services', 'api.js'), 'utf8');
  assert.match(apiSrc, /clearWebBookingDraft\(null,\s*\{\s*clearAllScopes:\s*true\s*\}\)/);

  const modalSrc = fs.readFileSync(path.join(SRC_DIR, 'components', 'SavedTripsModal.jsx'), 'utf8');
  assert.match(modalSrc, /Registered Travellers:/);
  assert.match(modalSrc, /Cost Breakdown:/);
  assert.match(modalSrc, /Ascent Preference:/);
});


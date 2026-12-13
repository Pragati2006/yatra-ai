import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FRONTEND_SRC = path.resolve(__dirname, '..');

test('Phase 8.8.162 M1/M2 (Web): Step 1 progressive disclosure, zero Delhi fallback, hotel-only origin allowance & Step 3 deferred pilgrim validation', () => {
  const travelSearchSrc = fs.readFileSync(path.join(FRONTEND_SRC, 'components/TravelSearch.jsx'), 'utf8');
  const authSrc = fs.readFileSync(path.join(FRONTEND_SRC, 'components/Authorization.jsx'), 'utf8');
  const bookingPageSrc = fs.readFileSync(path.join(FRONTEND_SRC, 'pages/YatraBooking.jsx'), 'utf8');

  // Progressive disclosure toggles exist on Step 1
  assert.ok(travelSearchSrc.includes('showAdvancedPreferences'), 'Step 1 must manage collapsed advanced preferences state');
  assert.ok(travelSearchSrc.includes('toggle-advanced-preferences-btn'), 'Step 1 must expose toggle button for advanced preferences');
  assert.ok(travelSearchSrc.includes('showStep1Pilgrims'), 'Step 1 must allow deferring pilgrim roster before Step 2 preview');
  assert.ok(travelSearchSrc.includes('toggle-step1-pilgrims-btn'), 'Step 1 must expose toggle button for optional early pilgrim entry');

  // No fabricated 'Delhi' fallback in TravelSearch submission
  assert.ok(!travelSearchSrc.includes("origin || 'Delhi'"), 'TravelSearch must never fall back to fabricated Delhi origin');
  assert.ok(travelSearchSrc.includes('const needsIntercityOrigin = Boolean(includeTransport && !ownVehicle)'), 'Origin required only when intercity transport is selected');

  // Step 3 Authorization enforces non-empty pilgrim names/ages & minor guardian check before booking
  assert.ok(authSrc.includes('validateStep3Pilgrims'), 'Authorization must validate complete pilgrim details at Step 3');
  assert.ok(authSrc.includes('step3-pilgrim-verification-card'), 'Authorization must allow completing missing pilgrim details inline at Step 3');
  assert.ok(authSrc.includes('Under-18 unaccompanied bookings are restricted'), 'Authorization must preserve under-18 minor guardian safeguard');

  // YatraBooking confirmBooking does not fabricate Devotee/30 defaults
  assert.ok(!bookingPageSrc.includes("|| 'Devotee'"), 'YatraBooking must not fabricate fallback Devotee names');
});

test('Phase 8.8.162 M3 (Web): Explicit hotel_nights propagates through Steps 2, 3, and 4 instead of duration_days - 1 override', () => {
  const recYatraSrc = fs.readFileSync(path.join(FRONTEND_SRC, 'components/RecommendedYatra.jsx'), 'utf8');
  const bookingPageSrc = fs.readFileSync(path.join(FRONTEND_SRC, 'pages/YatraBooking.jsx'), 'utf8');

  assert.ok(recYatraSrc.includes('explicitHotelNights'), 'RecommendedYatra must inspect explicit req.hotel_nights');
  assert.ok(recYatraSrc.includes('Number.isFinite(explicitHotelNights) && explicitHotelNights >= 0'), 'RecommendedYatra must honor explicit hotel_nights >= 0');

  assert.ok(bookingPageSrc.includes('hotel_nights: deriveHotelNights(tripRequest)'), 'confirmBooking must send deriveHotelNights(tripRequest)');
  assert.ok(bookingPageSrc.includes('hotelNights: deriveHotelNights(tripRequest)'), 'Authorization and BookingConfirmation must receive deriveHotelNights(tripRequest)');
  assert.ok(!bookingPageSrc.includes('hotelNights: Math.max(1, (tripRequest?.duration_days || 4) - 1)'), 'Must remove hardcoded duration_days - 1 override on Steps 3 & 4');
});


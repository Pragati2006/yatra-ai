import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ANDROID_SRC = path.resolve(__dirname, '..');

const { buildBookingParamsFromItinerary } = await import('../utils/itineraryBookingHandoff.js');
const { normalizeChatBookingHandoff } = await import('../utils/bookingHandoff.js');

test('Phase 8.8.164 Target 1 — Itinerary handoff preserves valid origin and preserves unrelated trip details', () => {
  const sampleItinerary = {
    itinerary_id: 'itin-164-valid',
    destination: 'Katra (Shri Mata Vaishno Devi)',
    duration_days: 3,
    request: { origin: 'Jammu', start_date: '2026-12-22', pax: 3 },
    days: [{ day: 1, title: 'Arrive Katra' }],
  };
  const params = buildBookingParamsFromItinerary({
    itinerary: sampleItinerary,
    budget: 24000,
    pilgrims: [
      { full_name: 'Asha Devi', age: '35', gender: 'Female' },
      { full_name: 'Rohan Kumar', age: '38', gender: 'Male' },
      { full_name: 'Meera Devi', age: '62', gender: 'Female' },
    ],
  });
  assert.equal(params.origin, 'Jammu');
  assert.equal(params.destination, 'Katra (Shri Mata Vaishno Devi)');
  assert.equal(params.startDate, '2026-12-22');
  assert.equal(params.duration, 3);
  assert.equal(params.pax, 3);
  assert.equal(params.budget, 24000);
  assert.ok(params.prefilledFields.includes('origin'));
  assert.equal(params.fieldSources.origin, 'conversation');
  assert.deepEqual(params.missingBookingFields, []);

  // Downstream canonical normalizer preserves valid origin without mutating
  const downstream = normalizeChatBookingHandoff(params);
  assert.equal(downstream.origin, 'Jammu');
});

test('Phase 8.8.164 Target 1 — Missing, empty, null, and whitespace-only origins stay absent across handoff and downstream normalizer', () => {
  const baseItinerary = {
    destination: 'Katra',
    start_date: '2026-12-24',
    duration_days: 3,
    pax: 2,
    days: [{ day: 1, title: 'Sightseeing' }],
  };

  for (const absentOrigin of [undefined, '', null, '   ', '\t\n']) {
    // When transport is enabled -> origin stays empty, is excluded from prefilledFields, and is flagged missing
    const withTransport = buildBookingParamsFromItinerary({
      origin: absentOrigin,
      includeTransport: true,
      ownVehicle: false,
      itinerary: { ...baseItinerary },
      pilgrims: [
        { full_name: 'Asha Devi', age: '34', gender: 'Female' },
        { full_name: 'Rohan Kumar', age: '36', gender: 'Male' },
      ],
    });
    assert.equal(withTransport.origin, '');
    assert.notEqual(withTransport.origin, 'Delhi');
    assert.notEqual(withTransport.origin, 'New Delhi');
    assert.ok(!withTransport.prefilledFields.includes('origin'));
    assert.equal(withTransport.fieldSources.origin, 'missing');
    assert.ok(withTransport.missingBookingFields.includes('Departure City / Origin'));
    assert.equal(withTransport.step, 1);

    // Downstream normalizer must not insert Delhi / New Delhi / Jammu
    const normWithTransport = normalizeChatBookingHandoff(withTransport);
    assert.equal(normWithTransport.origin, '');

    // When transport is excluded (hotel-only) -> missing origin is marked not_needed and does NOT block step 2
    const hotelOnly = buildBookingParamsFromItinerary({
      origin: absentOrigin,
      includeTransport: false,
      includeHotel: true,
      selectedHotel: { id: 'h1', name: 'Hotel Asia' },
      itinerary: { ...baseItinerary },
      pilgrims: [
        { full_name: 'Asha Devi', age: '34', gender: 'Female' },
        { full_name: 'Rohan Kumar', age: '36', gender: 'Male' },
      ],
    });
    assert.equal(hotelOnly.origin, '');
    assert.equal(hotelOnly.fieldSources.origin, 'not_needed');
    assert.ok(!hotelOnly.missingBookingFields.includes('Departure City / Origin'));
    assert.equal(hotelOnly.step, 2);

    // When ownVehicle is true -> missing origin does not trigger intercity transport requirement
    const ownCar = buildBookingParamsFromItinerary({
      origin: absentOrigin,
      includeTransport: true,
      ownVehicle: true,
      itinerary: { ...baseItinerary },
      pilgrims: [
        { full_name: 'Asha Devi', age: '34', gender: 'Female' },
        { full_name: 'Rohan Kumar', age: '36', gender: 'Male' },
      ],
    });
    assert.equal(ownCar.origin, '');
    assert.equal(ownCar.includeTransport, false);
    assert.equal(ownCar.ownVehicle, true);
    assert.ok(!ownCar.missingBookingFields.includes('Departure City / Origin'));
  }
});

test('Phase 8.8.164 Target 2 — BookingScreen resumableDraftNotice never invents Delhi or mutates origin state', () => {
  const bookingSrc = fs.readFileSync(path.join(ANDROID_SRC, 'screens/BookingScreen.jsx'), 'utf8');

  assert.ok(!bookingSrc.includes("draft.origin || 'Delhi'"), 'Must remove fabricated Delhi fallback in resumableDraftNotice');
  assert.ok(bookingSrc.includes('const cleanDraftOrigin = typeof draft.origin ==='), 'Must sanitize restored draft origin without inventing city');
  assert.ok(bookingSrc.includes('setOrigin(cleanDraftOrigin)'), 'Must set form origin state to empty when draft.origin is blank');
  assert.ok(bookingSrc.includes("resumableDraftNotice.origin ? resumableDraftNotice.origin : 'Origin not specified'"), 'Notice display must show neutral placeholder when origin missing without mutating origin state');
});


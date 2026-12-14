import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  buildNonKatraTransportHandoffParams,
  normalizeChatBookingHandoff,
} from '../utils/bookingHandoff.js';
import {
  buildTransportUnavailableGuidance,
  searchTransportCatalog,
  isKatraPilgrimageDestination,
  KATRA_FIXED_DESTINATION,
} from '../utils/transportCatalog.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SRC_DIR = path.resolve(__dirname, '..');

test('Phase 8.8.176 Web F-02: Non-Katra Explore Transport preserves origin, destination & valid travelDate', () => {
  // 1. Valid explicit date from handoff / Booking form is forwarded verbatim without changing non-Katra destination
  const handoffWithDate = buildNonKatraTransportHandoffParams({
    handoff: { origin: 'Pune', destination: 'Jammu' },
    origin: 'Mumbai',
    travelDate: '2026-12-25',
  });
  assert.deepEqual(handoffWithDate, {
    origin: 'Pune',
    destination: 'Jammu',
    travelDate: '2026-12-25',
  });
  assert.equal(isKatraPilgrimageDestination(handoffWithDate.destination), false);

  // 2. Absent or malformed/invalid calendar dates degrade cleanly to null without corrupting origin/destination
  assert.deepEqual(
    buildNonKatraTransportHandoffParams({
      handoff: { origin: 'Chandigarh', destination: 'Srinagar' },
      travelDate: '',
    }),
    { origin: 'Chandigarh', destination: 'Srinagar', travelDate: null }
  );
  assert.deepEqual(
    buildNonKatraTransportHandoffParams({
      handoff: { origin: 'Chandigarh', destination: 'Srinagar', travelDate: '2026-02-30' },
      travelDate: 'invalid-date',
    }),
    { origin: 'Chandigarh', destination: 'Srinagar', travelDate: null }
  );

  // 3. Forwarded date filters Transport catalog cleanly and survives nearby-origin guidance
  const direct = searchTransportCatalog({
    origin: 'Mandi',
    destination: 'Jammu',
    category: 'All',
    travelDate: '2026-12-25',
  });
  assert.equal(direct.travelDate, '2026-12-25');
  assert.ok(direct.items.length >= 1);

  const nearbyGuidance = buildTransportUnavailableGuidance({
    origin: 'Mandi',
    destination: 'Katra',
    category: 'All',
    travelDate: '2026-12-25',
  });
  assert.equal(nearbyGuidance.isProviderError, false);
  assert.ok(nearbyGuidance.alternatives.length > 0);
  assert.equal(nearbyGuidance.alternatives[0].city, 'Manali');

  // 4. Web components wire initialTravelDate from TravelSearch -> YatraBooking -> App -> TransportView
  const travelSearchSrc = fs.readFileSync(path.join(SRC_DIR, 'components/TravelSearch.jsx'), 'utf8');
  const bookingSrc = fs.readFileSync(path.join(SRC_DIR, 'pages/YatraBooking.jsx'), 'utf8');
  const appSrc = fs.readFileSync(path.join(SRC_DIR, 'App.jsx'), 'utf8');
  assert.ok(travelSearchSrc.includes('travelDate:'), 'TravelSearch must include live startDate on Explore Transport handoff');
  assert.ok(bookingSrc.includes('buildNonKatraTransportHandoffParams'), 'YatraBooking must forward travelDate via buildNonKatraTransportHandoffParams');
  assert.ok(appSrc.includes('initialTravelDate={transportInitialRoute?.travelDate || null}'), 'App must pass forwarded travelDate into TransportView');

  // Normal Katra normalization remains preserved
  const normKatra = normalizeChatBookingHandoff({ origin: 'Delhi', start_date: '2026-12-25' });
  assert.equal(normKatra.destination, KATRA_FIXED_DESTINATION);
});

test('Phase 8.8.176 Web F-03A: Provider errors hide irrelevant Show All / Check Jammu actions while preserving ordinary empty guidance', () => {
  // 1. Provider error disables nearby alternatives & exposes isProviderError=true
  const errGuidance = buildTransportUnavailableGuidance({
    origin: 'Mandi',
    destination: 'Katra',
    category: 'Flights',
    hasProviderError: true,
    canVerifyAvailability: false,
  });
  assert.equal(errGuidance.isProviderError, true);
  assert.equal(errGuidance.alternatives.length, 0);
  assert.match(errGuidance.apologyTitle, /Temporary transport service issue/i);

  // 2. Ordinary empty state (provider healthy) still exposes nearby alternatives
  const emptyGuidance = buildTransportUnavailableGuidance({
    origin: 'Mandi',
    destination: 'Katra',
    category: 'Flights',
    hasProviderError: false,
    canVerifyAvailability: true,
  });
  assert.equal(emptyGuidance.isProviderError, false);
  assert.ok(emptyGuidance.alternatives.length > 0);
  assert.equal(emptyGuidance.alternatives[0].city, 'Srinagar');

  // 3. TransportView gates Show All and Check Jammu container behind !unavailableGuidance?.isProviderError
  const transportViewSrc = fs.readFileSync(path.join(SRC_DIR, 'components/TransportView.jsx'), 'utf8');
  assert.match(
    transportViewSrc,
    /\{!unavailableGuidance\?\.isProviderError\s*&&\s*\([\s\S]*data-testid="transport-show-all-btn"[\s\S]*data-testid="transport-check-jammu-btn"/
  );
});


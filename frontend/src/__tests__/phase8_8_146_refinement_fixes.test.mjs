import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  TRANSPORT_SCREEN_CATEGORIES,
  SUPPORTED_ORIGIN_CITIES,
  SUPPORTED_DESTINATION_CITIES,
  searchTransportCatalog,
  toBookingOptionFromTransport,
  buildJourneyDetailsViewModel,
} from '../utils/transportCatalog.js';
import {
  BOOKING_TRANSPORT_CATEGORIES,
  filterBookingTransportsByCategory,
} from '../utils/flightCatalog.js';
import {
  CURATED_KATRA_ACCOMMODATIONS,
  WEB_BOOKING_HOTEL_CATEGORIES,
  normalizeBookingHotelCategory,
  filterBookingHotelsByCategory,
} from '../utils/accommodationCatalog.js';
import {
  evaluateDateChangeImpact,
  isOptionScheduleValidForDate,
} from '../utils/bookingDates.js';

import {
  searchTransportCatalog as androidSearchTransportCatalog,
  TRANSPORT_SCREEN_CATEGORIES as ANDROID_CATEGORIES,
} from '../../../android/src/utils/transportCatalog.js';
import {
  CURATED_KATRA_ACCOMMODATIONS as ANDROID_ACCOMMODATIONS,
} from '../../../android/src/utils/accommodationCatalog.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FRONTEND_SRC = path.resolve(__dirname, '..');

test('REF-01: Web TransportCard imports AlertCircle cleanly for connecting itineraries', () => {
  const src = fs.readFileSync(path.join(FRONTEND_SRC, 'components/TransportCard.jsx'), 'utf8');
  const importLine = src.split('\n')[1] || '';
  assert.ok(importLine.includes('AlertCircle'), 'TransportCard.jsx must import AlertCircle from lucide-react');
  assert.ok(src.includes('<AlertCircle'), 'Connecting itinerary warning renders AlertCircle icon');
});

test('REF-03: Web TransportView implements route-filtered From/To parity with Android & supports key routes', () => {
  const viewSrc = fs.readFileSync(path.join(FRONTEND_SRC, 'components/TransportView.jsx'), 'utf8');
  assert.ok(viewSrc.includes('TRANSPORT_SCREEN_CATEGORIES'));
  assert.ok(viewSrc.includes('SUPPORTED_ORIGIN_CITIES'));
  assert.ok(viewSrc.includes('SUPPORTED_DESTINATION_CITIES'));
  assert.ok(viewSrc.includes('searchTransportCatalog'));
  assert.ok(viewSrc.includes('buildJourneyDetailsViewModel'));
  assert.ok(viewSrc.includes('transport-from-btn'));
  assert.ok(viewSrc.includes('transport-to-btn'));
  assert.ok(viewSrc.includes('katra-airport-disclosure'));
  assert.ok(viewSrc.includes('transport-empty-guidance'));

  assert.deepEqual(TRANSPORT_SCREEN_CATEGORIES, ANDROID_CATEGORIES);
  assert.equal(SUPPORTED_ORIGIN_CITIES.some((c) => c.value === 'Pune'), true);
  assert.equal(SUPPORTED_DESTINATION_CITIES.some((c) => c.value === 'Katra'), true);

  // Verify parity across required REF-03 scenarios
  const scenarios = [
    ['Pune', 'Jammu'],
    ['Delhi', 'Jammu'],
    ['Jammu', 'Katra'],
    ['Pune', 'Katra'],
    ['Pune', 'Qatar'],
    ['Delhi', 'Delhi'],
  ];

  for (const [origin, destination] of scenarios) {
    const webRes = searchTransportCatalog({ origin, destination, category: 'All' });
    const androidRes = androidSearchTransportCatalog({ origin, destination, category: 'All' });
    assert.deepEqual(webRes.counts, androidRes.counts, `Count parity mismatch for ${origin} -> ${destination}`);
    assert.equal(webRes.emptyGuidance, androidRes.emptyGuidance, `Guidance parity mismatch for ${origin} -> ${destination}`);
    assert.deepEqual(
      webRes.items.map((i) => i.id),
      androidRes.items.map((i) => i.id),
      `Item IDs mismatch for ${origin} -> ${destination}`
    );
  }

  // Verify Katra airport-less disclosure on Pune -> Katra
  const puneKatra = searchTransportCatalog({ origin: 'Pune', destination: 'Katra', category: 'All' });
  assert.equal(puneKatra.flightAirportInfo.transferRequired, true);
  assert.ok(puneKatra.flightAirportInfo.transferNote.includes('IXJ'));
  assert.ok(puneKatra.flightAirportInfo.transferNote.includes('50 km'));

  // Connecting item details model & booking handoff conversion do not throw
  const detailVm = buildJourneyDetailsViewModel(puneKatra.items[0]);
  assert.ok(detailVm.roadTransferWarning.includes('IXJ'));
  const handoffOpt = toBookingOptionFromTransport(puneKatra.items[0]);
  assert.ok(handoffOpt.mode === 'Flight');

  // Unsupported destination returns empty guidance
  const qatarRes = searchTransportCatalog({ origin: 'Pune', destination: 'Qatar', category: 'All' });
  assert.equal(qatarRes.counts.All, 0);
  assert.ok(qatarRes.emptyGuidance.length > 20);
});

test('REF-06: Web YatraBooking hotel filters match actual 15-property catalog categories cleanly', () => {
  const bookingSrc = fs.readFileSync(path.join(FRONTEND_SRC, 'pages/YatraBooking.jsx'), 'utf8');
  assert.deepEqual(WEB_BOOKING_HOTEL_CATEGORIES, ['All', 'Budget', 'Dharamshala', 'Mid-Range', 'Premium']);
  assert.ok(!bookingSrc.includes("['All', 'Standard', 'Deluxe', 'Heritage']"), 'Legacy obsolete categories removed');
  assert.ok(bookingSrc.includes('WEB_BOOKING_HOTEL_CATEGORIES'));
  assert.ok(bookingSrc.includes('filterBookingHotelsByCategory'));

  // Verify all 15 genuine properties remain accessible across categories + cross-platform parity
  assert.equal(CURATED_KATRA_ACCOMMODATIONS.length, 15);
  assert.deepEqual(
    CURATED_KATRA_ACCOMMODATIONS.map((h) => h.property_id),
    ANDROID_ACCOMMODATIONS.map((h) => h.property_id)
  );

  assert.equal(filterBookingHotelsByCategory(CURATED_KATRA_ACCOMMODATIONS, 'All').length, 15);
  assert.equal(filterBookingHotelsByCategory(CURATED_KATRA_ACCOMMODATIONS, ' dharamshala ').length, 4);
  assert.equal(filterBookingHotelsByCategory(CURATED_KATRA_ACCOMMODATIONS, 'BUDGET').length, 3);
  assert.equal(filterBookingHotelsByCategory(CURATED_KATRA_ACCOMMODATIONS, 'Mid-Range ').length, 6);
  assert.equal(filterBookingHotelsByCategory(CURATED_KATRA_ACCOMMODATIONS, 'premium').length, 2);

  // Also test legacy/inconsistent label aliases normalize safely
  assert.equal(normalizeBookingHotelCategory({ operator_type: 'SMVDSB' }), 'Dharamshala');
  assert.equal(normalizeBookingHotelCategory({ category: '  Mid Range  ' }), 'Mid-Range');
  assert.equal(normalizeBookingHotelCategory({ type: 'Luxury / Star' }), 'Premium');
});

test('REF-07: Web YatraBooking derives hotel_nights dynamically and exposes simplified 4 transport category tabs', () => {
  const bookingSrc = fs.readFileSync(path.join(FRONTEND_SRC, 'pages/YatraBooking.jsx'), 'utf8');
  assert.ok(!bookingSrc.includes('hotel_nights: 2,'), 'Hardcoded hotel_nights: 2 must be removed everywhere');
  assert.ok(bookingSrc.includes('deriveHotelNights(tripRequest)'));
  assert.ok(bookingSrc.includes('BOOKING_TRANSPORT_CATEGORIES'));
  assert.ok(bookingSrc.includes('filterBookingTransportsByCategory'));

  assert.deepEqual(
    BOOKING_TRANSPORT_CATEGORIES.map((c) => c.id),
    ['All', 'Flights', 'Trains', 'Buses']
  );

  const sampleOptions = [
    { transport: { id: 'f1', mode: 'Flight' } },
    { transport: { id: 't1', mode: 'Train' } },
    { transport: { id: 'b1', mode: 'Bus' } },
  ];
  assert.equal(filterBookingTransportsByCategory(sampleOptions, 'All').length, 3);
  assert.equal(filterBookingTransportsByCategory(sampleOptions, 'Flights').length, 1);
  assert.equal(filterBookingTransportsByCategory(sampleOptions, 'Trains').length, 1);
  assert.equal(filterBookingTransportsByCategory(sampleOptions, 'Buses').length, 1);
});

test('REF-08: Web SightseeingCard positions category pill away from multi-photo count badge', () => {
  const cardSrc = fs.readFileSync(path.join(FRONTEND_SRC, 'components/SightseeingCard.jsx'), 'utf8');
  const bottomLeftMatches = cardSrc.match(/bottom:\s*'8px',\s*\r?\n\s*left:\s*'8px'/g) || [];
  assert.equal(bottomLeftMatches.length, 1, 'Only photo-count badge may occupy bottom-left corner');
  assert.ok(cardSrc.includes("top: '8px',\n            left: '8px'") || cardSrc.includes("top: '8px',\r\n            left: '8px'"));
});

test('REF-10: RecommendedYatra date/duration updates evaluate schedule staleness without silent retention', () => {
  const recSrc = fs.readFileSync(path.join(FRONTEND_SRC, 'components/RecommendedYatra.jsx'), 'utf8');
  const bookingSrc = fs.readFileSync(path.join(FRONTEND_SRC, 'pages/YatraBooking.jsx'), 'utf8');
  assert.ok(recSrc.includes('evaluateDateChangeImpact'));
  assert.ok(recSrc.includes('onDatesChanged'));
  assert.ok(bookingSrc.includes('handleDatesChanged'));
  assert.ok(bookingSrc.includes('dateRequeryInFlightRef'));

  const baseOption = {
    transport: { mode: 'Train', operator: 'Vande Bharat Express', days_of_run: ['MON', 'WED', 'THU', 'FRI', 'SAT', 'SUN'] },
    slot: { slot_date: '2026-12-14' }, // Monday
  };

  // Unchanged date & duration -> no requery
  const noOp = evaluateDateChangeImpact({
    prevStartDate: '2026-12-14',
    prevDurationDays: 4,
    nextStartDate: '2026-12-14',
    nextDurationDays: 4,
    selectedOption: baseOption,
  });
  assert.equal(noOp.changed, false);
  assert.equal(noOp.shouldRequery, false);
  assert.equal(noOp.preserveSelection, true);

  // Duration-only change -> recalculates nights without duplicate transport requery
  const durOnly = evaluateDateChangeImpact({
    prevStartDate: '2026-12-14',
    prevDurationDays: 4,
    nextStartDate: '2026-12-14',
    nextDurationDays: 6,
    selectedOption: baseOption,
  });
  assert.equal(durOnly.changed, true);
  assert.equal(durOnly.dateChanged, false);
  assert.equal(durOnly.durationChanged, true);
  assert.equal(durOnly.shouldRequery, false);
  assert.equal(durOnly.nextHotelNights, 5);

  // Date change to Tuesday -> invalidates slot date & Tuesday-excluded train, triggers requery
  assert.equal(isOptionScheduleValidForDate(baseOption, '2026-12-15'), false);
  const dateShift = evaluateDateChangeImpact({
    prevStartDate: '2026-12-14',
    prevDurationDays: 4,
    nextStartDate: '2026-12-15',
    nextDurationDays: 4,
    selectedOption: baseOption,
    transportActive: true,
  });
  assert.equal(dateShift.changed, true);
  assert.equal(dateShift.dateChanged, true);
  assert.equal(dateShift.shouldRequery, true);
  assert.equal(dateShift.scheduleInvalidated, true);
  assert.equal(dateShift.preserveSelection, false);
});


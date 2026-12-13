import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  CURATED_FLIGHTS,
  BOOKING_TRANSPORT_CATEGORIES,
  filterAndSortFlights,
  filterBookingTransportsByCategory,
  deduplicateFlights,
  toBookingTransportOption,
} from '../utils/flightCatalog.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SRC_DIR = path.resolve(__dirname, '..');

const SAMPLE_MIXED_OPTIONS = [
  { id: 'tr-1', name: 'Vande Bharat Express', mode: 'Train', pricePerPerson: 1665, depTime: '06:00', arrTime: '14:00', duration: '8h 00m' },
  { id: 'tr-2', name: 'Shri Shakti Express', mode: 'Train', pricePerPerson: 1045, depTime: '19:05', arrTime: '06:10', duration: '11h 05m' },
  { id: 'bus-1', name: 'Zingbus AC Sleeper', mode: 'Bus', pricePerPerson: 649, depTime: '20:00', arrTime: '07:30', duration: '11h 30m' },
  ...deduplicateFlights(
    filterAndSortFlights(CURATED_FLIGHTS, {
      origin: 'New Delhi',
      destination: 'IXJ',
      travelDate: '2026-12-15',
      stopsFilter: 'all',
      sortBy: 'price_asc',
    })
      .map(toBookingTransportOption)
      .filter(Boolean)
  ),
];

test('Phase 8.8.141: BOOKING_TRANSPORT_CATEGORIES contains only All, Flights, Trains, and Buses', () => {
  assert.deepEqual(
    BOOKING_TRANSPORT_CATEGORIES.map((c) => c.id),
    ['All', 'Flights', 'Trains', 'Buses']
  );
  assert.deepEqual(
    BOOKING_TRANSPORT_CATEGORIES.map((c) => c.label),
    ['All', 'Flights', 'Trains', 'Buses']
  );
});

test('Phase 8.8.141: Category "All" displays flights, trains, and buses', () => {
  const all = filterBookingTransportsByCategory(SAMPLE_MIXED_OPTIONS, 'All');
  assert.equal(all.length, SAMPLE_MIXED_OPTIONS.length);
  const modes = new Set(all.map((o) => o.mode));
  assert.ok(modes.has('Flight'), 'All must include Flight options');
  assert.ok(modes.has('Train'), 'All must include Train options');
  assert.ok(modes.has('Bus'), 'All must include Bus options');
});

test('Phase 8.8.141: "Flights" displays only flights (no trains or buses)', () => {
  const flights = filterBookingTransportsByCategory(SAMPLE_MIXED_OPTIONS, 'Flights');
  assert.ok(flights.length > 0, 'Expected sample Delhi -> IXJ flights');
  assert.ok(flights.every((o) => o.mode === 'Flight'));
});

test('Phase 8.8.141: "Trains" displays only trains (no flights or buses)', () => {
  const trains = filterBookingTransportsByCategory(SAMPLE_MIXED_OPTIONS, 'Trains');
  assert.equal(trains.length, 2);
  assert.ok(trains.every((o) => o.mode === 'Train'));
});

test('Phase 8.8.141: "Buses" displays only buses (no flights or trains)', () => {
  const buses = filterBookingTransportsByCategory(SAMPLE_MIXED_OPTIONS, 'Buses');
  assert.equal(buses.length, 1);
  assert.ok(buses.every((o) => o.mode === 'Bus'));
});

test('Phase 8.8.141: Switching categories updates visible cards immediately and returns empty list when no match', () => {
  const step1 = filterBookingTransportsByCategory(SAMPLE_MIXED_OPTIONS, 'Flights');
  const step2 = filterBookingTransportsByCategory(SAMPLE_MIXED_OPTIONS, 'Trains');
  const step3 = filterBookingTransportsByCategory(SAMPLE_MIXED_OPTIONS, 'Buses');
  const step4 = filterBookingTransportsByCategory(SAMPLE_MIXED_OPTIONS, 'All');
  assert.notEqual(step1.length, step2.length);
  assert.equal(step4.length, step1.length + step2.length + step3.length);

  const trainsAndBusesOnly = SAMPLE_MIXED_OPTIONS.filter((o) => o.mode !== 'Flight');
  const emptyFlights = filterBookingTransportsByCategory(trainsAndBusesOnly, 'Flights');
  assert.deepEqual(emptyFlights, []);
});

test('Phase 8.8.141: BookingScreen removes advanced flight sort/stop filters and uses 4 primary categories', () => {
  const bookingCode = fs.readFileSync(path.join(SRC_DIR, 'screens/BookingScreen.jsx'), 'utf8');

  // Removed advanced filter controls must not appear in BookingScreen
  for (const legacyText of [
    'Flights: Lowest Price',
    'Earliest Dep',
    'Earliest Departure',
    'Shortest Flight',
    'All Stops',
    'Non-Stop Flights',
    'transportSortBy',
    'setTransportSortBy',
    'flightStopsFilter',
    'setFlightStopsFilter',
  ]) {
    assert.ok(!bookingCode.includes(legacyText), `Removed filter token still present in BookingScreen: ${legacyText}`);
  }

  // Required category controls, mode tags, empty state, and theme colors
  assert.ok(bookingCode.includes('BOOKING_TRANSPORT_CATEGORIES'));
  assert.ok(bookingCode.includes('transportCategory'));
  assert.ok(bookingCode.includes('setTransportCategory'));
  assert.ok(bookingCode.includes('emptyCategoryBanner'));
  assert.ok(bookingCode.includes('No {transportCategory} options available'));
  assert.ok(bookingCode.includes('transportModeTag'));
  assert.ok(bookingCode.includes('#54152D') && bookingCode.includes('#A3826C') && bookingCode.includes('#F7F1EB'));

  // Preserved selection, pricing, passenger details, and booking workflow
  assert.ok(bookingCode.includes('setSelectedTransport(t)'));
  assert.ok(bookingCode.includes('selectedTransport.pricePerPerson'));
  assert.ok(bookingCode.includes('handleProceedToReview'));
  assert.ok(bookingCode.includes('pilgrims.map'));
  assert.ok(bookingCode.includes('isIndicativeFare'));
});


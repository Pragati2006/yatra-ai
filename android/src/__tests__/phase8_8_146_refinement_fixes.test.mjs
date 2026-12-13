import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  buildBookingRouteOptions,
  doesScheduleRunOnDate,
  normalizeTransportCity,
} from '../utils/transportCatalog.js';
import {
  CURATED_KATRA_ACCOMMODATIONS,
  filterAccommodationsByCategoryAndQuery,
} from '../utils/accommodationCatalog.js';
import {
  formatWeatherStatusLabel,
  extractCanonicalWeatherRecord,
} from '../utils/weatherContract.js';
import {
  CURATED_KATRA_ACCOMMODATIONS as WEB_ACCOMMODATIONS,
} from '../../../frontend/src/utils/accommodationCatalog.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ANDROID_SRC = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(ANDROID_SRC, '../..');

test('REF-02 & REF-04: Android detail modal opening never mutates active Transport or Accommodation selection', () => {
  const transportSrc = fs.readFileSync(path.join(ANDROID_SRC, 'screens/TransportScreen.jsx'), 'utf8');
  const accomSrc = fs.readFileSync(path.join(ANDROID_SRC, 'screens/AccommodationScreen.jsx'), 'utf8');

  // TransportScreen handleOpenDetails only sets detailItem
  const trOpenMatch = transportSrc.match(/const handleOpenDetails\s*=\s*\([^)]*\)\s*=>\s*\{[\s\S]*?\n\s*\};/);
  assert.ok(trOpenMatch, 'TransportScreen must define handleOpenDetails');
  assert.ok(!trOpenMatch[0].includes('setSelectedFlightId'), 'Transport handleOpenDetails must NOT mutate selectedFlightId');
  assert.ok(trOpenMatch[0].includes('setDetailItem('));

  // AccommodationScreen handleOpenDetails only sets detailHotel
  const accOpenMatch = accomSrc.match(/const handleOpenDetails\s*=\s*\([^)]*\)\s*=>\s*\{[\s\S]*?\n\s*\};/);
  assert.ok(accOpenMatch, 'AccommodationScreen must define handleOpenDetails');
  assert.ok(!accOpenMatch[0].includes('setSelectedHotelId'), 'Accommodation handleOpenDetails must NOT mutate selectedHotelId');
  assert.ok(accOpenMatch[0].includes('setDetailHotel('));
});

test('REF-05: Android BookingScreen route resolver prevents Delhi leakage and flags stale origin/date selections', () => {
  const bookingSrc = fs.readFileSync(path.join(ANDROID_SRC, 'screens/BookingScreen.jsx'), 'utf8');
  assert.ok(bookingSrc.includes('buildBookingRouteOptions'), 'BookingScreen must use buildBookingRouteOptions');
  assert.ok(!bookingSrc.includes("const nonFlights = REALISTIC_TRANSPORTS.filter((t) => t.mode !== 'Flight')"), 'Unconditional non-Delhi injection removed');
  assert.ok(bookingSrc.includes('transportNeedsReview'), 'BookingScreen must require explicit review after origin/date changes');

  const fakeRealistic = [
    { id: 'tr-vande-bharat', mode: 'Train', name: 'Vande Bharat Express (22439)', route: 'New Delhi (NDLS) → SVDK Katra' },
    { id: 'bus-zingbus', mode: 'Bus', name: 'Zingbus AC', route: 'Kashmiri Gate, Delhi → Katra' },
    { id: 'flight-indigo', mode: 'Flight', name: 'IndiGo 6E-2144', route: 'Delhi (DEL) → Jammu (IXJ)' },
  ];

  // 1. Delhi -> Katra on Monday includes Vande Bharat
  const delhiMon = buildBookingRouteOptions({ origin: 'Delhi', destination: 'Katra', startDate: '2026-12-14', realisticTransports: fakeRealistic });
  assert.ok(delhiMon.options.some((o) => o.id === 'tr-vande-bharat'));

  // 2. Delhi -> Katra on Tuesday excludes Vande Bharat 22439
  const delhiTue = buildBookingRouteOptions({ origin: 'Delhi', destination: 'Katra', startDate: '2026-12-15', realisticTransports: fakeRealistic });
  assert.equal(delhiTue.options.some((o) => o.id === 'tr-vande-bharat'), false, '22439 does not operate on Tuesdays');

  // 3. Pune -> Katra: ZERO Delhi trains/buses/flights; includes Pune flight -> IXJ and connecting 11077 via Jammu
  const puneKatra = buildBookingRouteOptions({ origin: 'Pune', destination: 'Katra', startDate: '2026-12-14', realisticTransports: fakeRealistic });
  assert.ok(puneKatra.options.length >= 2);
  for (const opt of puneKatra.options) {
    assert.equal(normalizeTransportCity(opt.originCity), 'Pune', `Must only show Pune origin, got ${opt.originCity}`);
    assert.ok(!String(opt.name).includes('22439'), 'Delhi train must not leak to Pune');
    assert.ok(!String(opt.route).includes('DEL →'), 'DEL flight must not leak to Pune');
  }
  const jhelumConn = puneKatra.options.find((o) => String(o.trainNumber) === '11077');
  assert.ok(jhelumConn?.isConnectingJourney, 'Pune -> Jammu rail must be flagged as connecting via Jammu');
  assert.ok(jhelumConn.restrictions.includes('50 km'));

  // 4. Patna -> Katra: Tue/Sat runs 12355 Archana Express via Jammu; Monday returns empty honestly (zero Delhi fallback!)
  const patnaMon = buildBookingRouteOptions({ origin: 'Patna', destination: 'Katra', startDate: '2026-12-14', realisticTransports: fakeRealistic });
  assert.equal(patnaMon.options.length, 0, 'Patna on Monday has no curated services and must NOT leak Delhi');
  assert.ok(patnaMon.emptyGuidance.length > 20);

  const patnaTue = buildBookingRouteOptions({ origin: 'Patna', destination: 'Katra', startDate: '2026-12-15', realisticTransports: fakeRealistic });
  assert.equal(patnaTue.options.length, 1);
  assert.equal(patnaTue.options[0].trainNumber, '12355');
  assert.equal(patnaTue.options[0].isConnectingJourney, true);

  // 5. Jammu -> Katra: only Jammu -> Katra buses, zero Delhi fallback
  const jammuKatra = buildBookingRouteOptions({ origin: 'Jammu', destination: 'Katra', startDate: '2026-12-14', realisticTransports: fakeRealistic });
  assert.ok(jammuKatra.options.length === 4);
  assert.ok(jammuKatra.options.every((o) => o.mode === 'Bus' && o.originCity === 'Jammu'));

  // 6. Qatar -> Katra: empty guidance, zero leaked options
  const qatarKatra = buildBookingRouteOptions({ origin: 'Qatar', destination: 'Katra', startDate: '2026-12-14', realisticTransports: fakeRealistic });
  assert.equal(qatarKatra.options.length, 0);
  assert.ok(qatarKatra.emptyGuidance.includes('Qatar'));

  assert.equal(doesScheduleRunOnDate({ daysOfOperation: ['Tue', 'Sat'] }, '2026-12-15'), true);
  assert.equal(doesScheduleRunOnDate({ daysOfOperation: ['Tue', 'Sat'] }, '2026-12-14'), false);
});

test('REF-09: Android accommodation availability stays NOT_CHECKED & Niharika price matches canonical catalog', () => {
  const bookingSrc = fs.readFileSync(path.join(ANDROID_SRC, 'screens/BookingScreen.jsx'), 'utf8');
  const accomSectionMatch = bookingSrc.match(/export const ACCOMMODATION_CATALOGUE = \[[\s\S]*?\n\];/);
  assert.ok(accomSectionMatch, 'ACCOMMODATION_CATALOGUE must exist');
  const accomBlock = accomSectionMatch[0];

  assert.ok(!accomBlock.includes("availability: 'Available'"), 'Misleading Available status must be removed');
  assert.ok(!accomBlock.includes("availability: 'Available (Curated)'"), 'Misleading Available (Curated) must be removed');
  assert.ok(accomBlock.includes("availability: 'NOT_CHECKED'"));

  // Check canonical Niharika tariff (150 base dormitory) across JSON, Web, Android Booking & Catalog
  const rawJson = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'data/katra_accommodation_catalog.json'), 'utf8'));
  const jsonNiharika = rawJson.properties.find((p) => p.property_id === 'SMVDSB_NIHARIKA_COMPLEX');
  const minTariff = Math.min(...jsonNiharika.tariffs.map((t) => Number(t.tariff_min_inr)));
  assert.equal(minTariff, 150);

  const niharikaSection = accomBlock.slice(accomBlock.indexOf("'htl-niharika'"), accomBlock.indexOf("'htl-trikuta'"));
  assert.ok(niharikaSection.includes('pricePerNight: 150'), 'BookingScreen Niharika pricePerNight must equal 150');

  // Verify 15-property ID + price parity between Android & Web catalogs
  assert.equal(CURATED_KATRA_ACCOMMODATIONS.length, 15);
  assert.deepEqual(
    CURATED_KATRA_ACCOMMODATIONS.map((h) => [h.property_id, h.pricePerNight]),
    WEB_ACCOMMODATIONS.map((h) => [h.property_id, h.pricePerNight])
  );
});

test('REF-11: Android Accommodation search filters 15 properties accurately alongside category pills', () => {
  const accomSrc = fs.readFileSync(path.join(ANDROID_SRC, 'screens/AccommodationScreen.jsx'), 'utf8');
  assert.ok(accomSrc.includes('filterAccommodationsByCategoryAndQuery'));
  assert.ok(accomSrc.includes('Search accommodations'));
  assert.ok(accomSrc.includes('ListEmptyComponent'));

  assert.equal(filterAccommodationsByCategoryAndQuery(CURATED_KATRA_ACCOMMODATIONS, 'All', '').length, 15);
  const niharikaRes = filterAccommodationsByCategoryAndQuery(CURATED_KATRA_ACCOMMODATIONS, 'Shrine Board', 'Niharika');
  assert.equal(niharikaRes.length, 1);
  assert.equal(niharikaRes[0].property_id, 'SMVDSB_NIHARIKA_COMPLEX');

  const wrongCatRes = filterAccommodationsByCategoryAndQuery(CURATED_KATRA_ACCOMMODATIONS, 'Luxury / Star', 'Niharika');
  assert.equal(wrongCatRes.length, 0);
});

test('REF-12: Android WeatherScreen labels seasonal fallbacks honestly without wall-clock live timestamps', () => {
  const weatherSrc = fs.readFileSync(path.join(ANDROID_SRC, 'screens/WeatherScreen.jsx'), 'utf8');
  assert.ok(weatherSrc.includes('formatWeatherStatusLabel'));
  assert.ok(!weatherSrc.includes('Last updated: ${lastUpdatedLabel}'));

  const fallbackRecord = extractCanonicalWeatherRecord(
    {
      location_key: 'katra',
      low_c: 5,
      high_c: 16,
      temperature_c: null,
      wind_speed_kmh: null,
      freshness_status: 'fallback',
      weather_type: 'seasonal_estimate',
    },
    'katra'
  );
  const fallbackLabel = formatWeatherStatusLabel([fallbackRecord], '2026-12-13');
  assert.ok(fallbackLabel.includes('Seasonal climate estimates'));
  assert.ok(!fallbackLabel.includes('Live observation:'));

  // Zero wind speed live reading with valid retrievalTimestamp preserves 0 km/h and reports Live observation
  const liveZero = extractCanonicalWeatherRecord(
    {
      location_key: 'bhawan',
      temperature_c: 0,
      wind_speed_kmh: 0.0,
      freshness_status: 'live',
      retrieval_timestamp: '2026-12-13T04:15:00.000Z',
    },
    'bhawan'
  );
  assert.equal(liveZero.windSpeedKmh, 0);
  const liveLabel = formatWeatherStatusLabel([liveZero], '2026-12-13');
  assert.ok(liveLabel.includes('Live observation:'));
  assert.ok(liveLabel.includes('IST 2026-12-13'));
});


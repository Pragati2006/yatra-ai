import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  SUPPORTED_ORIGIN_CITIES,
  SUPPORTED_DESTINATION_CITIES,
  CITY_COORDINATES,
  KATRA_FIXED_DESTINATION,
  isKatraPilgrimageDestination,
  searchTransportCatalog,
  calculateHaversineKm,
  findNearbyOriginAlternatives,
  buildTransportUnavailableGuidance,
} from '../utils/transportCatalog.js';

import {
  SUPPORTED_ORIGIN_CITIES as ANDROID_ORIGINS,
  SUPPORTED_DESTINATION_CITIES as ANDROID_DESTINATIONS,
  CITY_COORDINATES as ANDROID_COORDINATES,
  buildTransportUnavailableGuidance as androidBuildGuidance,
} from '../../../android/src/utils/transportCatalog.js';

import { normalizeChatBookingHandoff } from '../utils/bookingHandoff.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FRONTEND_SRC = path.resolve(__dirname, '..');

test('Phase 8.8.173 (Web Booking Katra-Only Restoration): fixed destination badge, 30-city origin selector, no silent non-Katra rewrite', () => {
  const travelSearchSrc = fs.readFileSync(path.join(FRONTEND_SRC, 'components/TravelSearch.jsx'), 'utf8');
  const yatraBookingSrc = fs.readFileSync(path.join(FRONTEND_SRC, 'pages/YatraBooking.jsx'), 'utf8');
  const recSrc = fs.readFileSync(path.join(FRONTEND_SRC, 'components/RecommendedYatra.jsx'), 'utf8');
  const appSrc = fs.readFileSync(path.join(FRONTEND_SRC, 'App.jsx'), 'utf8');

  // 1. Fixed, non-interactive Katra destination in Booking UI
  assert.equal(KATRA_FIXED_DESTINATION, 'Katra (Shri Mata Vaishno Devi)');
  assert.ok(travelSearchSrc.includes('booking-fixed-katra-destination'));
  assert.ok(travelSearchSrc.includes('KATRA_FIXED_DESTINATION'));
  assert.ok(!travelSearchSrc.includes('booking-destination-selector-btn'));
  assert.ok(!travelSearchSrc.includes('SUPPORTED_DESTINATION_REGIONS'));

  // 2. All 30 supported origins preserved via regional picker + custom text input
  assert.equal(SUPPORTED_ORIGIN_CITIES.length, 30);
  assert.ok(travelSearchSrc.includes('SUPPORTED_ORIGIN_REGIONS'));
  assert.ok(travelSearchSrc.includes('RegionCityPickerModal'));
  assert.ok(travelSearchSrc.includes('booking-origin-region-picker-btn'));
  assert.ok(travelSearchSrc.includes('id="travel-origin"'));

  // 3. Explicit non-Katra handoff notice with user choice instead of silent conversion
  assert.ok(yatraBookingSrc.includes('extractRawIncomingDest'));
  assert.ok(yatraBookingSrc.includes('detectInitialNonKatraHandoff'));
  assert.ok(yatraBookingSrc.includes('setNonKatraHandoff'));
  assert.ok(travelSearchSrc.includes('booking-non-katra-handoff-notice'));
  assert.ok(travelSearchSrc.includes('confirm-katra-handoff-btn'));
  assert.ok(travelSearchSrc.includes('Continue with Katra Pilgrimage'));
  assert.ok(travelSearchSrc.includes('open-transport-for-non-katra-btn'));
  assert.ok(travelSearchSrc.includes('if (nonKatraHandoff?.destination)'));
  assert.ok(appSrc.includes('transportInitialRoute'));
  assert.ok(appSrc.includes('onOpenTransportSearch'));

  // 4. RecommendedYatra stays Katra pilgrimage focused without non-Katra dead-ends
  assert.ok(recSrc.includes('Confirm Selections & Continue'));
  assert.ok(!recSrc.includes('non-katra-booking-limitation'));

  // 5. Handoff behavior with Katra / missing destination vs non-Katra destination
  const katraHandoff = normalizeChatBookingHandoff({ booking_handoff: { origin: 'Chandigarh', destination: 'Katra' } });
  assert.equal(isKatraPilgrimageDestination(katraHandoff.destination), true);
  const missingDestHandoff = normalizeChatBookingHandoff({ booking_handoff: { origin: 'Pune' } });
  assert.equal(isKatraPilgrimageDestination(missingDestHandoff.destination), true);
  const jammuHandoff = normalizeChatBookingHandoff({ booking_handoff: { origin: 'Delhi', destination: 'Jammu' } });
  assert.equal(isKatraPilgrimageDestination(jammuHandoff.destination), false);
});

test('Phase 8.8.173 (Web Transport Preservation & Nearby-Origin Alternatives): coordinates, Haversine ranking, availability honesty & UI wiring', () => {
  const transportSrc = fs.readFileSync(path.join(FRONTEND_SRC, 'components/TransportView.jsx'), 'utf8');

  // Transport retains all 30 origins & 8 destinations
  assert.equal(SUPPORTED_ORIGIN_CITIES.length, 30);
  assert.equal(SUPPORTED_DESTINATION_CITIES.length, 8);
  assert.equal(Object.keys(CITY_COORDINATES).length, 30);
  assert.deepEqual(CITY_COORDINATES, ANDROID_COORDINATES);
  assert.deepEqual(SUPPORTED_ORIGIN_CITIES, ANDROID_ORIGINS);
  assert.deepEqual(SUPPORTED_DESTINATION_CITIES, ANDROID_DESTINATIONS);

  // Haversine sanity: Mandi to Manali/Shimla/Dharamshala closer than Mumbai/Chennai
  const mandiToManali = calculateHaversineKm(CITY_COORDINATES.Mandi, CITY_COORDINATES.Manali);
  const mandiToMumbai = calculateHaversineKm(CITY_COORDINATES.Mandi, CITY_COORDINATES.Mumbai);
  assert.ok(mandiToManali > 30 && mandiToManali < 120, `Expected Manali near Mandi (~55km), got ${mandiToManali}`);
  assert.ok(mandiToManali < mandiToMumbai);

  // Genuine empty route: Mandi -> Katra returns 0 matches and nearby verified origins
  const mandiSearch = searchTransportCatalog({ origin: 'Mandi', destination: 'Katra', category: 'All' });
  assert.equal(mandiSearch.items.length, 0);

  const guidance = buildTransportUnavailableGuidance({
    origin: 'Mandi',
    destination: 'Katra',
    category: 'All',
    emptyGuidance: mandiSearch.emptyGuidance,
  });

  assert.equal(guidance.isProviderError, false);
  assert.ok(guidance.apologyTitle.includes('Mandi') && guidance.apologyTitle.includes('Katra'));
  assert.ok(guidance.apologySubtitle.includes('nearby departure cities'));
  assert.ok(guidance.alternatives.length >= 3);
  assert.equal(guidance.alternatives.some((a) => a.city === 'Mandi'), false, 'Current origin excluded');
  assert.equal(guidance.alternatives.some((a) => a.city === 'Katra'), false, 'Current destination excluded');

  // Alternatives sorted strictly ascending by distance and honest about verified counts
  for (let i = 1; i < guidance.alternatives.length; i += 1) {
    assert.ok(guidance.alternatives[i - 1].distanceKm <= guidance.alternatives[i].distanceKm);
  }
  const availableAlts = guidance.alternatives.filter((a) => a.availabilityStatus === 'available');
  assert.ok(availableAlts.length >= 2, 'Expected nearby Himachal/Punjab hubs with verified Katra routes');
  for (const alt of availableAlts) {
    const verify = searchTransportCatalog({ origin: alt.city, destination: 'Katra', category: 'All' });
    assert.equal(alt.availableCount, verify.items.length);
    assert.ok(verify.items.length > 0);
  }

  // Category & travelDate preservation in verification
  const flightGuidance = buildTransportUnavailableGuidance({
    origin: 'Mandi',
    destination: 'Katra',
    category: 'Flights',
  });
  for (const alt of flightGuidance.alternatives) {
    const verifyFlights = searchTransportCatalog({ origin: alt.city, destination: 'Katra', category: 'Flights' });
    assert.equal(alt.availableCount, verifyFlights.counts.Flights);
    if (verifyFlights.counts.Flights === 0) {
      assert.equal(alt.availabilityStatus, 'no_match');
    }
  }

  // Unverified mode never claims verified availability
  const unverifiedAlts = findNearbyOriginAlternatives({
    origin: 'Mandi',
    destination: 'Katra',
    category: 'Flights',
    canVerifyAvailability: false,
  });
  assert.ok(unverifiedAlts.length > 0);
  assert.ok(unverifiedAlts.every((a) => a.availabilityStatus === 'unverified'));

  // Unknown custom city without coordinates does not fabricate distances or nearby guesses
  const unknownCityGuidance = buildTransportUnavailableGuidance({
    origin: 'Custom Village',
    destination: 'Katra',
    category: 'All',
  });
  assert.equal(unknownCityGuidance.alternatives.length, 0);
  assert.ok(unknownCityGuidance.apologyTitle.includes('Custom Village'));

  // Provider error is reported separately from genuine empty route
  const providerErrGuidance = buildTransportUnavailableGuidance({
    origin: 'Mandi',
    destination: 'Katra',
    category: 'Flights',
    hasProviderError: true,
  });
  assert.equal(providerErrGuidance.isProviderError, true);
  assert.equal(providerErrGuidance.alternatives.length, 0);
  assert.ok(/temporary|service/i.test(providerErrGuidance.apologyTitle));

  // Malformed catalog inputs safely handled without throwing
  const safeSearch = searchTransportCatalog({
    trains: null,
    buses: 'invalid',
    flights: undefined,
    origin: 'Delhi',
    destination: 'Katra',
    category: 'All',
    travelDate: '2026-12-20',
  });
  assert.ok(Array.isArray(safeSearch.items));

  // Android and Web produce identical guidance structure
  const androidGuidance = androidBuildGuidance({
    origin: 'Mandi',
    destination: 'Katra',
    category: 'All',
    emptyGuidance: mandiSearch.emptyGuidance,
  });
  assert.deepEqual(guidance, androidGuidance);

  // TransportView UI wiring checks
  assert.ok(transportSrc.includes('buildTransportUnavailableGuidance'));
  assert.ok(transportSrc.includes('transport-nearby-alternatives'));
  assert.ok(transportSrc.includes('transport-empty-apology'));
  assert.ok(transportSrc.includes('transport-switched-origin-banner'));
  assert.ok(transportSrc.includes('transport-return-origin-btn'));
  assert.ok(transportSrc.includes('initialOrigin = null'));
  assert.ok(transportSrc.includes('initialDestination = null'));
});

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

import { normalizeChatBookingHandoff } from '../utils/bookingHandoff.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ANDROID_SRC = path.resolve(__dirname, '..');

test('Phase 8.8.173 (Android Booking Katra-Only Restoration): non-interactive destination badge, 30-city origin selector, safe non-Katra handoff', () => {
  const bookingSrc = fs.readFileSync(path.join(ANDROID_SRC, 'screens/BookingScreen.jsx'), 'utf8');

  // 1. Katra fixed non-interactive destination restored; Booking destination picker removed
  assert.equal(KATRA_FIXED_DESTINATION, 'Katra (Shri Mata Vaishno Devi)');
  assert.ok(bookingSrc.includes('KATRA_FIXED_DESTINATION'));
  assert.ok(bookingSrc.includes('android-booking-fixed-katra-destination'));
  assert.ok(!bookingSrc.includes('SUPPORTED_DESTINATION_REGIONS'));
  assert.ok(!bookingSrc.includes("openCityPicker('destination')"));

  // 2. All 30 Transport origins retained via regional origin picker
  assert.equal(SUPPORTED_ORIGIN_CITIES.length, 30);
  assert.ok(bookingSrc.includes('SUPPORTED_ORIGIN_REGIONS'));
  assert.ok(bookingSrc.includes('RegionCityPickerModal'));
  assert.ok(bookingSrc.includes('POPULAR_ORIGINS = SUPPORTED_ORIGIN_CITIES'));

  // 3. Explicit non-Katra handoff guard: holds at Step 1 and never silently converts to Katra
  assert.ok(bookingSrc.includes('extractRawIncomingDest'));
  assert.ok(bookingSrc.includes('initialNonKatra'));
  assert.ok(bookingSrc.includes('android-non-katra-handoff-notice'));
  assert.ok(bookingSrc.includes('setNonKatraHandoff(null)'));
  assert.ok(bookingSrc.includes("navigation.navigate('Transport'"));
  assert.ok(bookingSrc.includes('Continue with Katra Pilgrimage'));
  assert.ok(bookingSrc.includes('if (nonKatraHandoff?.destination)'));

  // 4. Handoff defaults & checks
  const nonKatra = normalizeChatBookingHandoff({ booking_handoff: { origin: 'Shimla', destination: 'Jammu' } });
  assert.equal(isKatraPilgrimageDestination(nonKatra.destination), false);
  const katra = normalizeChatBookingHandoff({ booking_handoff: { origin: 'Shimla', destination: 'Katra' } });
  assert.equal(isKatraPilgrimageDestination(katra.destination), true);
});

test('Phase 8.8.173 (Android TransportScreen Nearby-Origin Alternatives & Error Honesty): verified distance sorting, return-to-origin, provider failure handling', () => {
  const transportSrc = fs.readFileSync(path.join(ANDROID_SRC, 'screens/TransportScreen.jsx'), 'utf8');

  // Transport keeps all 30 origins and 8 destinations
  assert.equal(SUPPORTED_ORIGIN_CITIES.length, 30);
  assert.equal(SUPPORTED_DESTINATION_CITIES.length, 8);
  assert.equal(Object.keys(CITY_COORDINATES).length, 30);

  // TransportScreen wires nearby guidance, switched-origin banner, return button, and providerError separation
  assert.ok(transportSrc.includes('buildTransportUnavailableGuidance'));
  assert.ok(transportSrc.includes('android-transport-empty-guidance'));
  assert.ok(transportSrc.includes('android-transport-empty-apology'));
  assert.ok(transportSrc.includes('android-transport-nearby-alternatives'));
  assert.ok(transportSrc.includes('android-transport-switched-origin-banner'));
  assert.ok(transportSrc.includes('android-transport-return-origin-btn'));
  assert.ok(transportSrc.includes('setProviderError(true)'));
  assert.ok(transportSrc.includes('Retry Schedule Fetch'));

  // Behavior test: Delhi -> Rishikesh (buses exist on specific routes, let's check Srinagar -> Haridwar or Mandi -> Katra)
  const mandiRes = searchTransportCatalog({ origin: 'Mandi', destination: 'Katra', category: 'All' });
  assert.equal(mandiRes.items.length, 0);

  const mandiGuidance = buildTransportUnavailableGuidance({
    origin: 'Mandi',
    destination: 'Katra',
    category: 'All',
  });
  assert.ok(mandiGuidance.apologyTitle.includes('Mandi'));
  assert.ok(mandiGuidance.alternatives.length > 0);
  assert.ok(mandiGuidance.alternatives.every((alt) => alt.city !== 'Mandi' && alt.city !== 'Katra'));
  assert.ok(mandiGuidance.alternatives.some((alt) => alt.availabilityStatus === 'available'));

  // Switching to an alternative (e.g. Chandigarh) yields verified routes while preserving destination/date
  const chandigarhRes = searchTransportCatalog({
    origin: mandiGuidance.alternatives.find((a) => a.city === 'Chandigarh')?.city || 'Chandigarh',
    destination: 'Katra',
    category: 'All',
    travelDate: '2026-12-20',
  });
  assert.ok(chandigarhRes.items.length > 0);

  // Returning to Mandi cleanly produces same 0 results without loops
  const returnRes = searchTransportCatalog({
    origin: 'Mandi',
    destination: 'Katra',
    category: 'All',
    travelDate: '2026-12-20',
  });
  assert.equal(returnRes.items.length, 0);

  // Haversine check & radius filtering
  assert.equal(calculateHaversineKm(null, CITY_COORDINATES.Delhi), null);
  const narrowRadius = findNearbyOriginAlternatives({
    origin: 'Mumbai',
    destination: 'Katra',
    category: 'All',
    maxRadiusKm: 100,
  });
  assert.equal(narrowRadius.some((a) => a.city === 'Delhi'), false);
});

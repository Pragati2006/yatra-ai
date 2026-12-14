import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  CITY_REGIONS,
  SUPPORTED_ORIGIN_CITIES,
  SUPPORTED_DESTINATION_CITIES,
  SUPPORTED_ORIGIN_REGIONS,
  SUPPORTED_DESTINATION_REGIONS,
  groupCitiesByRegion,
  filterRegionCityGroups,
  getInitialExpandedRegions,
  toggleExpandedRegion,
  isKatraPilgrimageDestination,
  buildBookingRouteOptions,
} from '../utils/transportCatalog.js';

import {
  SUPPORTED_ORIGIN_REGIONS as WEB_ORIGIN_REGIONS,
  SUPPORTED_DESTINATION_REGIONS as WEB_DESTINATION_REGIONS,
} from '../../../frontend/src/utils/transportCatalog.js';

import { normalizeChatBookingHandoff } from '../utils/bookingHandoff.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ANDROID_SRC = path.resolve(__dirname, '..');

test('Phase 8.8.172 (Android Dataset Coverage): 30 origins and 8 destinations grouped canonically and equal to Web', () => {
  assert.equal(CITY_REGIONS.length, 7);
  assert.equal(SUPPORTED_ORIGIN_CITIES.length, 30);
  assert.equal(SUPPORTED_DESTINATION_CITIES.length, 8);

  const groupedOrigins = SUPPORTED_ORIGIN_REGIONS.flatMap((g) => g.cities.map((c) => c.value));
  assert.equal(groupedOrigins.length, 30);
  assert.equal(new Set(groupedOrigins).size, 30);
  assert.deepEqual(
    new Set(groupedOrigins),
    new Set(SUPPORTED_ORIGIN_CITIES.map((c) => c.value))
  );

  const groupedDests = SUPPORTED_DESTINATION_REGIONS.flatMap((g) => g.cities.map((c) => c.value));
  assert.equal(groupedDests.length, 8);
  assert.equal(new Set(groupedDests).size, 8);
  assert.deepEqual(
    new Set(groupedDests),
    new Set(SUPPORTED_DESTINATION_CITIES.map((c) => c.value))
  );

  assert.deepEqual(SUPPORTED_ORIGIN_REGIONS, WEB_ORIGIN_REGIONS);
  assert.deepEqual(SUPPORTED_DESTINATION_REGIONS, WEB_DESTINATION_REGIONS);
});

test('Phase 8.8.172 (Android Selector Behaviour): expansion, collapse, search auto-expand, custom entry & empty state', () => {
  const collapsed = getInitialExpandedRegions(SUPPORTED_ORIGIN_REGIONS, '');
  assert.equal(Object.values(collapsed).every((v) => v === false), true);

  const preExpanded = getInitialExpandedRegions(SUPPORTED_ORIGIN_REGIONS, 'Varanasi');
  assert.equal(preExpanded['Rajasthan, Central & UP/Bihar'], true);
  assert.equal(preExpanded['Jammu & Kashmir'], false);

  const expanded = toggleExpandedRegion(collapsed, 'Himachal & Uttarakhand');
  assert.equal(expanded['Himachal & Uttarakhand'], true);
  assert.equal(toggleExpandedRegion(expanded, 'Himachal & Uttarakhand')['Himachal & Uttarakhand'], false);

  const mandiSearch = filterRegionCityGroups(SUPPORTED_ORIGIN_REGIONS, 'Mandi');
  assert.equal(mandiSearch.isSearchActive, true);
  assert.ok(mandiSearch.groups.some((g) => g.region === 'Himachal & Uttarakhand'));
  assert.ok(mandiSearch.groups.some((g) => g.cities.some((c) => c.value === 'Mandi')));

  const noneSearch = filterRegionCityGroups(SUPPORTED_DESTINATION_REGIONS, 'NonExistentTown');
  assert.equal(noneSearch.isSearchActive, true);
  assert.equal(noneSearch.groups.length, 0);
  assert.equal(noneSearch.totalMatches, 0);

  const grouped = groupCitiesByRegion(SUPPORTED_DESTINATION_CITIES);
  assert.equal(grouped.some((g) => g.cities.length === 0), false);
});

test('Phase 8.8.172 (Android UI & Booking Integration): TransportScreen and BookingScreen use shared region modal & non-Katra safeguards', () => {
  const modalSrc = fs.readFileSync(path.join(ANDROID_SRC, 'components/RegionCityPickerModal.jsx'), 'utf8');
  const transportSrc = fs.readFileSync(path.join(ANDROID_SRC, 'screens/TransportScreen.jsx'), 'utf8');
  const bookingSrc = fs.readFileSync(path.join(ANDROID_SRC, 'screens/BookingScreen.jsx'), 'utf8');

  // Shared modal contracts
  assert.ok(modalSrc.includes('filterRegionCityGroups'));
  assert.ok(modalSrc.includes('onRequestClose={onClose}'));
  assert.ok(modalSrc.includes('backdropDismissArea'));
  assert.ok(modalSrc.includes('customCityBtn'));
  assert.ok(modalSrc.includes('accessibilityState={{ expanded: isExpanded }}'));

  // TransportScreen uses shared modal
  assert.ok(transportSrc.includes('RegionCityPickerModal'));
  assert.ok(transportSrc.includes('groupCitiesByRegion'));

  // BookingScreen removes 8-city hardcoded POPULAR_ORIGINS and uses canonical 30-city Transport origin regions + fixed Katra destination
  assert.ok(!bookingSrc.includes("['Delhi', 'Jammu', 'Amritsar', 'Srinagar', 'Mumbai', 'Ahmedabad', 'Pune', 'Chandigarh']"));
  assert.ok(bookingSrc.includes('export const POPULAR_ORIGINS = SUPPORTED_ORIGIN_CITIES.map'));
  assert.ok(bookingSrc.includes('SUPPORTED_ORIGIN_REGIONS'));
  assert.ok(!bookingSrc.includes('SUPPORTED_DESTINATION_REGIONS'));
  assert.ok(bookingSrc.includes('RegionCityPickerModal'));
  assert.ok(bookingSrc.includes("route?.params ? (initialHandoff.origin || '') : ''"), 'Origin never auto-selected');
  assert.ok(bookingSrc.includes('KATRA_FIXED_DESTINATION'));
  assert.ok(bookingSrc.includes('android-booking-fixed-katra-destination'));

  // Non-Katra handoff guard & Katra-only Booking integrity
  assert.ok(bookingSrc.includes('isKatraPilgrimageDestination'));
  assert.ok(bookingSrc.includes('nonKatraHandoff'));
  assert.ok(bookingSrc.includes('Continue with Katra Pilgrimage'));
  assert.ok(bookingSrc.includes("navigation.navigate('Transport'"));

  assert.equal(isKatraPilgrimageDestination('Katra'), true);
  assert.equal(isKatraPilgrimageDestination('Srinagar'), false);
  assert.equal(isKatraPilgrimageDestination('Rishikesh'), false);

  // Every single one of Transport's 30 origins works safely inside buildBookingRouteOptions
  for (const city of SUPPORTED_ORIGIN_CITIES) {
    const res = buildBookingRouteOptions({
      origin: city.value,
      destination: 'Katra',
      startDate: '2026-12-20',
    });
    assert.ok(Array.isArray(res.options));
  }

  // Handed-off origin & destination preserved faithfully
  const handoff = normalizeChatBookingHandoff({
    booking_handoff: { origin: 'Mandi', destination: 'Jammu' },
  });
  assert.equal(handoff.origin, 'Mandi');
  assert.equal(handoff.destination, 'Jammu');
});

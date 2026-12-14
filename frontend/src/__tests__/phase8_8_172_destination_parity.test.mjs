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
} from '../utils/transportCatalog.js';

import {
  CITY_REGIONS as ANDROID_CITY_REGIONS,
  SUPPORTED_ORIGIN_REGIONS as ANDROID_ORIGIN_REGIONS,
  SUPPORTED_DESTINATION_REGIONS as ANDROID_DESTINATION_REGIONS,
} from '../../../android/src/utils/transportCatalog.js';

import { normalizeChatBookingHandoff } from '../utils/bookingHandoff.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FRONTEND_SRC = path.resolve(__dirname, '..');

test('Phase 8.8.172 (Web Dataset Coverage): 30 origins and 8 destinations appear once in canonical regions and match Android', () => {
  assert.equal(SUPPORTED_ORIGIN_CITIES.length, 30);
  assert.equal(SUPPORTED_DESTINATION_CITIES.length, 8);

  const groupedOriginValues = SUPPORTED_ORIGIN_REGIONS.flatMap((g) => g.cities.map((c) => c.value));
  assert.equal(groupedOriginValues.length, 30);
  assert.equal(new Set(groupedOriginValues).size, 30);
  assert.deepEqual(
    new Set(groupedOriginValues),
    new Set(SUPPORTED_ORIGIN_CITIES.map((c) => c.value))
  );
  assert.ok(groupedOriginValues.includes('Bengaluru'));
  assert.ok(!groupedOriginValues.includes('Bangalore'), 'Canonical spelling Bengaluru preserved');

  const groupedDestValues = SUPPORTED_DESTINATION_REGIONS.flatMap((g) => g.cities.map((c) => c.value));
  assert.equal(groupedDestValues.length, 8);
  assert.equal(new Set(groupedDestValues).size, 8);
  assert.deepEqual(
    new Set(groupedDestValues),
    new Set(SUPPORTED_DESTINATION_CITIES.map((c) => c.value))
  );

  assert.deepEqual(CITY_REGIONS, ANDROID_CITY_REGIONS);
  assert.deepEqual(SUPPORTED_ORIGIN_REGIONS, ANDROID_ORIGIN_REGIONS);
  assert.deepEqual(SUPPORTED_DESTINATION_REGIONS, ANDROID_DESTINATION_REGIONS);
});

test('Phase 8.8.172 (Web Selector Logic): region expansion, collapse, search auto-expansion, aliases & empty state', () => {
  // Default expansion when no selection -> all collapsed
  const noneExpanded = getInitialExpandedRegions(SUPPORTED_ORIGIN_REGIONS, '');
  assert.equal(Object.values(noneExpanded).some(Boolean), false);

  // Default expansion when Mumbai is selected -> West India expanded
  const mumbaiExpanded = getInitialExpandedRegions(SUPPORTED_ORIGIN_REGIONS, 'Mumbai');
  assert.equal(mumbaiExpanded['West India'], true);
  assert.equal(mumbaiExpanded['Jammu & Kashmir'], false);

  // Toggle expand and collapse
  const toggledOn = toggleExpandedRegion(noneExpanded, 'Punjab & Chandigarh');
  assert.equal(toggledOn['Punjab & Chandigarh'], true);
  const toggledOff = toggleExpandedRegion(toggledOn, 'Punjab & Chandigarh');
  assert.equal(toggledOff['Punjab & Chandigarh'], false);

  // Search filtering & auto-expansion flag (city name + alias + region + empty)
  const bangaloreRes = filterRegionCityGroups(SUPPORTED_ORIGIN_REGIONS, 'bangalore');
  assert.equal(bangaloreRes.isSearchActive, true);
  assert.equal(bangaloreRes.totalMatches, 1);
  assert.equal(bangaloreRes.groups[0].region, 'East & South India');
  assert.equal(bangaloreRes.groups[0].cities[0].value, 'Bengaluru');

  const ixlRes = filterRegionCityGroups(SUPPORTED_DESTINATION_REGIONS, 'ixj');
  assert.equal(ixlRes.isSearchActive, true);
  assert.ok(ixlRes.groups.some((g) => g.cities.some((c) => c.value === 'Jammu')));

  const regionRes = filterRegionCityGroups(SUPPORTED_ORIGIN_REGIONS, 'Himachal');
  assert.equal(regionRes.isSearchActive, true);
  assert.equal(regionRes.groups.length, 1);
  assert.equal(regionRes.groups[0].cities.length, 6);

  const emptyRes = filterRegionCityGroups(SUPPORTED_ORIGIN_REGIONS, 'ZzzNoSuchCity');
  assert.equal(emptyRes.isSearchActive, true);
  assert.equal(emptyRes.groups.length, 0);
  assert.equal(emptyRes.totalMatches, 0);

  // groupCitiesByRegion deduplicates duplicates without altering order
  const deduped = groupCitiesByRegion([
    { value: 'Pune', label: 'Pune' },
    { value: 'Pune', label: 'Pune' },
    { value: 'Katra', label: 'Katra' },
  ]);
  assert.equal(deduped.flatMap((g) => g.cities).length, 2);
});

test('Phase 8.8.172 (Web UI & Booking Parity): TransportView, TravelSearch, YatraBooking, and RecommendedYatra integration & integrity', () => {
  const modalSrc = fs.readFileSync(path.join(FRONTEND_SRC, 'components/common/RegionCityPickerModal.jsx'), 'utf8');
  const transportSrc = fs.readFileSync(path.join(FRONTEND_SRC, 'components/TransportView.jsx'), 'utf8');
  const travelSearchSrc = fs.readFileSync(path.join(FRONTEND_SRC, 'components/TravelSearch.jsx'), 'utf8');
  const bookingSrc = fs.readFileSync(path.join(FRONTEND_SRC, 'pages/YatraBooking.jsx'), 'utf8');
  const recSrc = fs.readFileSync(path.join(FRONTEND_SRC, 'components/RecommendedYatra.jsx'), 'utf8');

  // Shared modal contracts
  assert.ok(modalSrc.includes('filterRegionCityGroups'));
  assert.ok(modalSrc.includes('aria-expanded={isExpanded}'));
  assert.ok(modalSrc.includes("e.key === 'Escape'"));
  assert.ok(modalSrc.includes('onClick={() => onClose?.()}'));
  assert.ok(modalSrc.includes('region-picker-custom-city-btn'));
  assert.ok(modalSrc.includes('region-picker-empty-state'));

  // TransportView uses shared modal and region grouping
  assert.ok(transportSrc.includes('RegionCityPickerModal'));
  assert.ok(transportSrc.includes('groupCitiesByRegion'));

  // TravelSearch no longer uses hardcoded POPULAR_HUBS; retains 30-city origin picker + fixed Katra destination
  assert.ok(!travelSearchSrc.includes('POPULAR_HUBS'));
  assert.ok(!travelSearchSrc.includes('popular-hubs-list'));
  assert.ok(travelSearchSrc.includes('SUPPORTED_ORIGIN_REGIONS'));
  assert.ok(travelSearchSrc.includes('RegionCityPickerModal'));
  assert.ok(travelSearchSrc.includes("useState(initialValues.origin || '')"), 'Origin never auto-selected');
  assert.ok(travelSearchSrc.includes('booking-origin-region-picker-btn'));
  assert.ok(travelSearchSrc.includes('booking-fixed-katra-destination'));
  assert.ok(!travelSearchSrc.includes('booking-destination-selector-btn'));

  // Katra-only Booking integrity & non-Katra handoff notice
  assert.ok(bookingSrc.includes('isKatraPilgrimageDestination'));
  assert.ok(bookingSrc.includes('detectInitialNonKatraHandoff'));
  assert.ok(travelSearchSrc.includes('booking-non-katra-handoff-notice'));
  assert.ok(recSrc.includes('Confirm Selections & Continue'));

  assert.equal(isKatraPilgrimageDestination('Katra'), true);
  assert.equal(isKatraPilgrimageDestination('Katra (Shri Mata Vaishno Devi)'), true);
  assert.equal(isKatraPilgrimageDestination('Jammu'), false);
  assert.equal(isKatraPilgrimageDestination('Mumbai'), false);

  // Handoff preserves incoming origin & non-Katra destination without fabricating defaults
  const handoffNonKatra = normalizeChatBookingHandoff({
    booking_handoff: { origin: 'Varanasi', destination: 'Jammu' },
  });
  assert.equal(handoffNonKatra.origin, 'Varanasi');
  assert.equal(handoffNonKatra.destination, 'Jammu');

  const handoffEmpty = normalizeChatBookingHandoff({});
  assert.equal(handoffEmpty.origin, '');
  assert.equal(handoffEmpty.destination, 'Katra (Shri Mata Vaishno Devi)');
});

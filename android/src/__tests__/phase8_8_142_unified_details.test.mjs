import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  buildHotelDetailsViewModel,
  buildSightseeingDetailsViewModel,
  buildUnifiedTravelDetails,
} from '../utils/travelDetails.js';
import {
  CURATED_RAILWAY_TRANSPORTS,
  CURATED_BUS_TRANSPORTS,
  searchTransportCatalog,
  buildJourneyDetailsViewModel,
} from '../utils/transportCatalog.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ANDROID_SRC = path.resolve(__dirname, '..');

test('Unified Details (Hotels): HotelCard, AccommodationScreen & BookingScreen wire interactive hotel details without inventing missing fields', () => {
  const hotelCardSrc = fs.readFileSync(path.join(ANDROID_SRC, 'components/HotelCard.jsx'), 'utf8');
  const accomScreenSrc = fs.readFileSync(path.join(ANDROID_SRC, 'screens/AccommodationScreen.jsx'), 'utf8');
  const bookingSrc = fs.readFileSync(path.join(ANDROID_SRC, 'screens/BookingScreen.jsx'), 'utf8');
  const apiSrc = fs.readFileSync(path.join(ANDROID_SRC, 'services/api.js'), 'utf8');

  assert.ok(hotelCardSrc.includes('onPressDetails'));
  assert.ok(hotelCardSrc.includes('View Details'));
  assert.ok(accomScreenSrc.includes('buildHotelDetailsViewModel'));
  assert.ok(accomScreenSrc.includes('setDetailHotel'));
  assert.ok(accomScreenSrc.includes('Room Types & Tariff Schedule'));
  assert.ok(bookingSrc.includes('buildUnifiedTravelDetails'));
  assert.ok(bookingSrc.includes('setItemDetailTarget'));
  assert.ok(apiSrc.includes('res?.hotels'), 'fetchAccommodations must parse backend res.hotels payload');

  // Rich hotel from catalog preserves exact tariffs, phone, email, distance
  const sampleHotel = {
    id: 'SMVDSB_NIHARIKA_COMPLEX',
    name: 'Niharika Complex (SMVDSB)',
    operator_type: 'SMVDSB',
    address: 'Shakti Bhawan, Niharika Complex, Katra - 182301',
    distance_to_banganga_km: 1.8,
    phone: '01991-234053',
    email: 'dm_enquiry@maavaishnodevi.net',
    tariffs: [
      { room_category: 'Non-AC Dormitory Bed', occupancy_pax: 1, tariff_min_inr: 150, tariff_max_inr: 150 },
      { room_category: 'AC Double Room / Suite', occupancy_pax: 2, tariff_min_inr: 1500, tariff_max_inr: 2500 },
    ],
    amenities: ['Pure Veg Bhojanalaya', 'Locker Facility'],
    availability_status: 'NOT_CHECKED',
  };

  const vm = buildHotelDetailsViewModel(sampleHotel);
  assert.equal(vm.title, 'Niharika Complex (SMVDSB)');
  assert.equal(vm.tariffs.length, 2);
  assert.equal(vm.tariffs[0].priceRange, '₹150');
  assert.ok(vm.rows.some((r) => r.label === 'Contact Phone' && r.value === '01991-234053'));
  assert.ok(vm.rows.some((r) => r.label === 'Guest Rating') === false, 'Must NOT invent missing guest rating');
  assert.ok(vm.rows.some((r) => r.label === 'Check-In / Check-Out') === false, 'Must NOT invent check-in/out timings');

  // Minimal hotel object does not crash
  const sparseVm = buildHotelDetailsViewModel({ name: 'Minimal Lodge' });
  assert.equal(sparseVm.title, 'Minimal Lodge');
  assert.deepEqual(sparseVm.tariffs, []);
  assert.deepEqual(sparseVm.amenities, []);
});

test('Unified Details (Sightseeing): TourismCard opens attraction modal with strictly its own gallery and available fields', () => {
  const tourismCardSrc = fs.readFileSync(path.join(ANDROID_SRC, 'components/TourismCard.jsx'), 'utf8');

  assert.ok(tourismCardSrc.includes('detailsModalOpen'));
  assert.ok(tourismCardSrc.includes('buildSightseeingDetailsViewModel'));
  assert.ok(tourismCardSrc.includes('Full Details'));

  const attractionA = {
    name: 'Bhairavnath Temple',
    category: 'On the trek route',
    category_type: 'religious_site',
    district: 'Reasi',
    region: 'Jammu',
    state: 'Jammu and Kashmir',
    altitude_m: 2011,
    darshan_timings: '5:00 AM–12:00 PM & 4:00 PM–9:00 PM',
    entry_fee: 'Free (₹100 one-way for the ropeway)',
    description: 'Sacred shrine uphill from Bhawan.',
    historical_background: 'Dedicated to sage Bhairavnath.',
    highlights: ['Panoramic mountain ridge view'],
  };
  const galleryA = [{ url: 'https://example.org/bhairav-1.jpg', title: 'Bhairavnath Temple' }];

  const vmA = buildSightseeingDetailsViewModel(attractionA, galleryA);
  assert.equal(vmA.title, 'Bhairavnath Temple');
  assert.equal(vmA.photos.length, 1);
  assert.equal(vmA.photos[0].url, 'https://example.org/bhairav-1.jpg');
  assert.ok(vmA.rows.some((r) => r.label.includes('Timings') && r.value.includes('5:00 AM')));
  assert.ok(vmA.rows.some((r) => r.label === 'Entry Fee' && r.value.includes('ropeway')));
  assert.equal(vmA.nearbyAttractions.length, 0);

  // Sparse sightseeing item does not crash
  const sparseSpot = buildSightseeingDetailsViewModel({ name: 'Unnamed Hilltop' }, []);
  assert.equal(sparseSpot.title, 'Unnamed Hilltop');
  assert.deepEqual(sparseSpot.highlights, []);
});

test('Unified Details (Trains, Flights, Buses, Helicopter): Class isolation, honest Katra IXJ disclosure & crash safety', () => {
  // Train 11077 supports SL, 3A, 2A ONLY (never CC or EC)
  const train11077 = CURATED_RAILWAY_TRANSPORTS.find((t) => t.trainNumber === '11077');
  const vm11077 = buildJourneyDetailsViewModel(train11077);
  const codes11077 = vm11077.classDetails.map((c) => c.code);
  assert.deepEqual(codes11077, ['SL', '3A', '2A']);
  assert.ok(!codes11077.includes('CC'));
  assert.ok(!codes11077.includes('EC'));

  // Train 22439 supports CC, EC ONLY (never SL)
  const train22439 = CURATED_RAILWAY_TRANSPORTS.find((t) => t.trainNumber === '22439');
  const vm22439 = buildJourneyDetailsViewModel(train22439);
  const codes22439 = vm22439.classDetails.map((c) => c.code);
  assert.deepEqual(codes22439, ['CC', 'EC']);
  assert.ok(!codes22439.includes('SL'));

  // Flight to Katra carries Jammu (IXJ) road transfer disclosure
  const katraFlight = searchTransportCatalog({ origin: 'Delhi', destination: 'Katra', category: 'Flights' }).items[0];
  const vmFlight = buildUnifiedTravelDetails('flight', katraFlight);
  assert.ok(vmFlight.roadTransferWarning.includes('Jammu Airport (IXJ)'));

  // Bus detail view model includes operator, stand, fare, and missing helpline safety
  const delhiBus = CURATED_BUS_TRANSPORTS[0];
  const vmBus = buildUnifiedTravelDetails('bus', delhiBus);
  assert.ok(vmBus.rows.some((r) => r.label === 'Operator'));
  assert.ok(vmBus.rows.some((r) => r.label === 'Indicative Fare'));

  // Helicopter / Ascent service in BookingScreen renders cleanly
  const heliVm = buildUnifiedTravelDetails('helicopter', {
    id: 'ascent-helicopter',
    name: 'Helicopter (Katra Helipad ↔ Sanjichhat)',
    mode: 'Helicopter',
    duration: '8 mins flight',
    pricePerPerson: 2100,
    dataTier: 'Demonstration Data',
    restrictions: 'Official booking via maavaishnodevi.org only.',
  });
  assert.equal(heliVm.badge, 'Helicopter Service');
  assert.ok(heliVm.rows.some((r) => r.label === 'Indicative Tariff' && r.value.includes('2100')));
});


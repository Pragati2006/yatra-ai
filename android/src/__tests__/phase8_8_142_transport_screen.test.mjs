import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  CURATED_RAILWAY_TRANSPORTS,
  CURATED_BUS_TRANSPORTS,
  TRANSPORT_SCREEN_CATEGORIES,
  SUPPORTED_ORIGIN_CITIES,
  SUPPORTED_DESTINATION_CITIES,
  normalizeTransportCity,
  resolveFlightDestinationAirport,
  searchTransportCatalog,
  toBookingOptionFromTransport,
  buildJourneyDetailsViewModel,
} from '../utils/transportCatalog.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ANDROID_SRC = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(ANDROID_SRC, '../..');

test('Phase 8.8.142 (1-2): TransportScreen implements compact From/To + 4-category UI and removes clutter filters', () => {
  const screenSrc = fs.readFileSync(path.join(ANDROID_SRC, 'screens/TransportScreen.jsx'), 'utf8');

  // Must expose compact From/To dropdown & 4 categories
  assert.ok(screenSrc.includes('JOURNEY ROUTE'));
  assert.ok(screenSrc.includes('FROM'));
  assert.ok(screenSrc.includes('TO'));
  assert.ok(screenSrc.includes('TRANSPORT_SCREEN_CATEGORIES'));
  assert.ok(screenSrc.includes('searchTransportCatalog'));

  // Must match exactly 4 categories: All, Flights, Trains, Buses
  assert.deepEqual(
    TRANSPORT_SCREEN_CATEGORIES.map((c) => c.id),
    ['All', 'Flights', 'Trains', 'Buses']
  );

  // Must remove clutter controls & Helicopter tab
  const forbiddenLabels = [
    'All Cities',
    'All Destinations',
    'All Stops',
    'Non-Stop Flights',
    'Lowest Price',
    'Earliest Departure',
    'Shortest Duration',
    "'Helicopter'",
  ];
  for (const label of forbiddenLabels) {
    assert.ok(
      !screenSrc.includes(label),
      `TransportScreen.jsx must not contain clutter control: ${label}`
    );
  }
});

test('Phase 8.8.142 (3): Curated railway and bus catalogs mirror JSON source counts accurately', () => {
  const railJson = JSON.parse(
    fs.readFileSync(path.join(REPO_ROOT, 'data/curated_railway_schedules.json'), 'utf8')
  );
  const busJson = JSON.parse(
    fs.readFileSync(path.join(REPO_ROOT, 'data/curated_bus_schedules.json'), 'utf8')
  );

  assert.equal(CURATED_RAILWAY_TRANSPORTS.length, railJson.schedules.length);
  assert.equal(CURATED_BUS_TRANSPORTS.length, busJson.schedules.length);
  assert.ok(SUPPORTED_ORIGIN_CITIES.some((c) => c.value === 'Pune'));
  assert.ok(SUPPORTED_ORIGIN_CITIES.some((c) => c.value === 'Delhi'));
  assert.ok(SUPPORTED_DESTINATION_CITIES.some((c) => c.value === 'Katra'));
  assert.ok(SUPPORTED_DESTINATION_CITIES.some((c) => c.value === 'Jammu'));
});

test('Phase 8.8.142 (4-8): Pune -> Jammu strictly shows Pune trains & flights and NEVER leaks Delhi/Amritsar/Chandigarh services', () => {
  const resAll = searchTransportCatalog({ origin: 'Pune', destination: 'Jammu', category: 'All' });
  assert.equal(resAll.origin, 'Pune');
  assert.equal(resAll.destination, 'Jammu');
  assert.ok(resAll.items.length >= 2);
  assert.ok(resAll.items.some((x) => x.mode === 'Train' && x.trainNumber === '11077'));
  assert.ok(resAll.items.some((x) => x.mode === 'Flight' && x.originAirportCode === 'PNQ'));

  // Zero origin leakage across all returned items
  for (const item of resAll.items) {
    assert.equal(
      normalizeTransportCity(item.originCity || item.origin),
      'Pune',
      `Expected Pune origin only, found ${item.originCity || item.origin} (${item.id})`
    );
  }

  // Category separation on Pune -> Jammu
  const resTrains = searchTransportCatalog({ origin: 'Pune', destination: 'Jammu', category: 'Trains' });
  assert.equal(resTrains.items.length, 1);
  assert.equal(resTrains.items[0].trainNumber, '11077');

  const resFlights = searchTransportCatalog({ origin: 'Pune', destination: 'Jammu', category: 'Flights' });
  assert.equal(resFlights.items.length, 1);
  assert.equal(resFlights.items[0].mode, 'Flight');

  const resBuses = searchTransportCatalog({ origin: 'Pune', destination: 'Jammu', category: 'Buses' });
  assert.equal(resBuses.items.length, 0);
  assert.ok(resBuses.emptyGuidance.length > 20);
});

test('Phase 8.8.142 (9-12): Katra airport-less flight resolution + JAT vs SVDK train distinction + directional matching', () => {
  const katraAirport = resolveFlightDestinationAirport('Katra');
  assert.equal(katraAirport.hasAirport, false);
  assert.equal(katraAirport.isSupportedAirportCorridor, true);
  assert.equal(katraAirport.airportCode, 'IXJ');
  assert.equal(katraAirport.transferRequired, true);
  assert.ok(katraAirport.transferNote.includes('Jammu Airport (IXJ)'));
  assert.ok(katraAirport.transferNote.includes('50 km'));

  const jammuAirport = resolveFlightDestinationAirport('Jammu');
  assert.equal(jammuAirport.hasAirport, true);
  assert.equal(jammuAirport.transferRequired, false);

  // Pune -> Katra: flights resolve to IXJ with explicit road-transfer disclosure
  const puneKatraFlights = searchTransportCatalog({
    origin: 'Pune',
    destination: 'Katra',
    category: 'Flights',
  });
  assert.equal(puneKatraFlights.items.length, 1);
  assert.equal(puneKatraFlights.items[0].requiresRoadTransfer, true);
  assert.ok(puneKatraFlights.items[0].nearestAirportDisclosure.includes('Jammu Airport (IXJ)'));
  assert.ok(puneKatraFlights.items[0].route.includes('IXJ'));

  // Pune -> Katra: Trains must NOT fabricate or conflate JAT train 11077 as SVDK
  const puneKatraTrains = searchTransportCatalog({
    origin: 'Pune',
    destination: 'Katra',
    category: 'Trains',
  });
  assert.equal(puneKatraTrains.items.length, 0);
  assert.ok(puneKatraTrains.emptyGuidance.includes('11077'));
  assert.ok(puneKatraTrains.emptyGuidance.includes('Jammu Tawi (JAT)'));

  // Delhi -> Katra must NEVER return reverse Katra -> Delhi trains (22440, 22478)
  const delhiKatra = searchTransportCatalog({
    origin: 'Delhi',
    destination: 'Katra',
    category: 'Trains',
  });
  assert.ok(delhiKatra.items.some((t) => t.trainNumber === '22439'));
  assert.ok(!delhiKatra.items.some((t) => t.trainNumber === '22440'));
  assert.ok(!delhiKatra.items.some((t) => t.trainNumber === '22478'));

  // Jammu -> Katra has local rail/bus road transfer only, no commercial flights
  const jammuKatraFlights = searchTransportCatalog({
    origin: 'Jammu',
    destination: 'Katra',
    category: 'Flights',
  });
  assert.equal(jammuKatraFlights.items.length, 0);
});

test('Phase 8.8.142 (13-15): Normalization and non-supported / identical origin-dest empty states', () => {
  assert.equal(normalizeTransportCity('New Delhi'), 'Delhi');
  assert.equal(normalizeTransportCity('NDLS'), 'Delhi');
  assert.equal(normalizeTransportCity('Pune (PNQ)'), 'Pune');
  assert.equal(normalizeTransportCity('SMVD Katra'), 'Katra');
  assert.equal(normalizeTransportCity('SVDK'), 'Katra');
  assert.equal(normalizeTransportCity('Jammu Tawi'), 'Jammu');
  assert.equal(normalizeTransportCity('JAT'), 'Jammu');

  const sameCity = searchTransportCatalog({ origin: 'Delhi', destination: 'Delhi', category: 'All' });
  assert.equal(sameCity.items.length, 0);
  assert.ok(sameCity.emptyGuidance.includes('both Delhi'));

  const jaipurFlights = searchTransportCatalog({ origin: 'Jaipur', destination: 'Jammu', category: 'Flights' });
  assert.equal(jaipurFlights.items.length, 0);
  assert.ok(jaipurFlights.emptyGuidance.length > 20);
});

test('Phase 8.8.142 (16-20): Interactive card, Journey Details modal, missing-field safety, and booking handoff', () => {
  const cardSrc = fs.readFileSync(path.join(ANDROID_SRC, 'components/TransportCard.jsx'), 'utf8');
  const screenSrc = fs.readFileSync(path.join(ANDROID_SRC, 'screens/TransportScreen.jsx'), 'utf8');

  // Card separates detail tap vs select button as siblings
  assert.ok(cardSrc.includes('onPressDetails'));
  assert.ok(cardSrc.includes('Journey Details'));
  assert.ok(cardSrc.includes('cardActionsRow'));

  // Screen opens details modal, preserves selection across category switch / modal close, and passes selectedTransport
  assert.ok(screenSrc.includes('buildJourneyDetailsViewModel'));
  assert.ok(screenSrc.includes('handleOpenDetails'));
  assert.ok(screenSrc.includes('toBookingOptionFromTransport'));
  assert.ok(screenSrc.includes('selectedTransport: bookingOption'));

  // Train details view model (with halts & null fare safety)
  const vandeBharat = CURATED_RAILWAY_TRANSPORTS.find((t) => t.trainNumber === '22439');
  const trainDetails = buildJourneyDetailsViewModel(vandeBharat);
  assert.equal(trainDetails.badge, 'Train #22439');
  assert.ok(trainDetails.halts.length >= 3);
  assert.ok(trainDetails.rows.some((r) => r.label === 'Indicative Fare' && r.value.includes('IRCTC')));

  // Bus details view model (with connecting leg breakdown & missing timestamps)
  const connBus = CURATED_BUS_TRANSPORTS.find((b) => b.id === 'bus_conn_delhi_jammu_katra');
  const busDetails = buildJourneyDetailsViewModel(connBus);
  assert.ok(busDetails.connectingDetails);
  assert.ok(busDetails.boardingPoints.length >= 1);

  // Flight details view model (with airport-less Katra warning)
  const katraFlight = searchTransportCatalog({
    origin: 'Pune',
    destination: 'Katra',
    category: 'Flights',
  }).items[0];
  const flightDetails = buildJourneyDetailsViewModel(katraFlight);
  assert.ok(flightDetails.roadTransferWarning.includes('Jammu Airport (IXJ)'));

  // Sparse object does not throw
  const sparseTrainDetails = buildJourneyDetailsViewModel({ mode: 'Train', name: 'Sample Rail' });
  assert.equal(sparseTrainDetails.title, 'Sample Rail');
  assert.deepEqual(sparseTrainDetails.halts, []);

  // Booking handoff for Train & Flight both preserve expected shape
  const trainBooking = toBookingOptionFromTransport(
    CURATED_RAILWAY_TRANSPORTS.find((t) => t.trainNumber === '11077')
  );
  assert.equal(trainBooking.mode, 'Train');
  assert.equal(trainBooking.pricePerPerson, 820);
  assert.ok(trainBooking.route.includes('Pune'));

  const flightBooking = toBookingOptionFromTransport(katraFlight);
  assert.equal(flightBooking.mode, 'Flight');
  assert.ok(flightBooking.restrictions.includes('Jammu Airport (IXJ)'));
});


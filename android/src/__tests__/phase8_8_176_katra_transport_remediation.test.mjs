import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  resolveRestoredBookingDraftState,
  buildNonKatraTransportHandoffParams,
} from '../utils/bookingHandoff.js';
import {
  isKatraPilgrimageDestination,
  KATRA_FIXED_DESTINATION,
  buildTransportUnavailableGuidance,
  searchTransportCatalog,
} from '../utils/transportCatalog.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SRC_DIR = path.resolve(__dirname, '..');

test('Phase 8.8.176 Android F-01: Non-Katra draft restoration enforces Step 1 notice across saved Steps 1, 2, and 3', () => {
  // 1. Non-Katra draft saved at Step 1 -> opens Step 1 with warning and preserves non-Katra destination in notice
  const step1NonKatra = resolveRestoredBookingDraftState(
    { origin: 'Pune', destination: 'Jammu', step: 1, pax: 2 },
    { katraDestination: KATRA_FIXED_DESTINATION, isKatraDestination: isKatraPilgrimageDestination }
  );
  assert.equal(step1NonKatra.step, 1);
  assert.equal(step1NonKatra.isNonKatraDraft, true);
  assert.deepEqual(step1NonKatra.nonKatraHandoff, { origin: 'Pune', destination: 'Jammu' });
  assert.equal(step1NonKatra.noticeDestination, 'Jammu');

  // 2. Non-Katra draft saved at Step 2 -> MUST stay on Step 1 (never jump to Step 2)
  const step2NonKatra = resolveRestoredBookingDraftState(
    { origin: 'Delhi', destination: 'Srinagar', step: 2, pax: 4 },
    { katraDestination: KATRA_FIXED_DESTINATION, isKatraDestination: isKatraPilgrimageDestination }
  );
  assert.equal(step2NonKatra.step, 1);
  assert.equal(step2NonKatra.noticeStep, 1);
  assert.equal(step2NonKatra.isNonKatraDraft, true);
  assert.deepEqual(step2NonKatra.nonKatraHandoff, { origin: 'Delhi', destination: 'Srinagar' });
  assert.equal(step2NonKatra.noticeDestination, 'Srinagar');

  // 3. Non-Katra draft saved at Step 3 -> MUST stay on Step 1 (never bypass non-Katra notice onto review/confirm)
  const step3NonKatra = resolveRestoredBookingDraftState(
    { origin: 'Mumbai', destination: 'Delhi', step: 3, pax: 1 },
    { katraDestination: KATRA_FIXED_DESTINATION, isKatraDestination: isKatraPilgrimageDestination }
  );
  assert.equal(step3NonKatra.step, 1);
  assert.equal(step3NonKatra.noticeStep, 1);
  assert.equal(step3NonKatra.isNonKatraDraft, true);
  assert.equal(step3NonKatra.noticeDestination, 'Delhi');

  // 4. Valid Katra drafts at Step 2 & Step 3 restore their saved steps cleanly
  const katraStep2 = resolveRestoredBookingDraftState(
    { origin: 'Delhi', destination: KATRA_FIXED_DESTINATION, step: 2 },
    { katraDestination: KATRA_FIXED_DESTINATION, isKatraDestination: isKatraPilgrimageDestination }
  );
  assert.equal(katraStep2.isNonKatraDraft, false);
  assert.equal(katraStep2.nonKatraHandoff, null);
  assert.equal(katraStep2.step, 2);

  const katraStep3 = resolveRestoredBookingDraftState(
    { origin: 'Pune', destination: 'Katra', step: 3 },
    { katraDestination: KATRA_FIXED_DESTINATION, isKatraDestination: isKatraPilgrimageDestination }
  );
  assert.equal(katraStep3.isNonKatraDraft, false);
  assert.equal(katraStep3.step, 3);

  // 5. Explicit route param overrides step restoration cleanly without breaking Katra enforcement
  const explicitRoute = resolveRestoredBookingDraftState(
    { origin: 'Delhi', destination: KATRA_FIXED_DESTINATION, step: 3 },
    { routeParams: { returnStep: 2 }, katraDestination: KATRA_FIXED_DESTINATION, isKatraDestination: isKatraPilgrimageDestination }
  );
  assert.equal(explicitRoute.step, 1);

  // 6. BookingScreen wires resolveRestoredBookingDraftState & guards step restore with !restoredDraft.isNonKatraDraft
  const bookingSrc = fs.readFileSync(path.join(SRC_DIR, 'screens/BookingScreen.jsx'), 'utf8');
  assert.ok(bookingSrc.includes('resolveRestoredBookingDraftState('));
  assert.ok(bookingSrc.includes('!restoredDraft.isNonKatraDraft && restoredDraft.step > 1'));
  assert.ok(bookingSrc.includes('if (nonKatraHandoff?.destination || !isKatraPilgrimageDestination(destination))'));
});

test('Phase 8.8.176 Android F-02: Non-Katra Explore Transport preserves origin, destination & valid travelDate', () => {
  const params = buildNonKatraTransportHandoffParams({
    handoff: { origin: 'Chandigarh', destination: 'Srinagar' },
    origin: 'Delhi',
    travelDate: '2026-12-28',
  });
  assert.deepEqual(params, {
    origin: 'Chandigarh',
    destination: 'Srinagar',
    travelDate: '2026-12-28',
  });

  // Invalid / missing date falls back safely to null without dropping origin or destination
  const noDate = buildNonKatraTransportHandoffParams({
    handoff: { origin: 'Jaipur', destination: 'Jammu' },
    travelDate: '2026-02-31',
  });
  assert.deepEqual(noDate, {
    origin: 'Jaipur',
    destination: 'Jammu',
    travelDate: null,
  });

  // BookingScreen & TransportScreen wire forwarded travelDate
  const bookingSrc = fs.readFileSync(path.join(SRC_DIR, 'screens/BookingScreen.jsx'), 'utf8');
  const transportSrc = fs.readFileSync(path.join(SRC_DIR, 'screens/TransportScreen.jsx'), 'utf8');
  assert.ok(bookingSrc.includes('buildNonKatraTransportHandoffParams('));
  assert.ok(transportSrc.includes('route?.params?.travelDate'));
});

test('Phase 8.8.176 Android F-03A: Provider errors hide Show All / Check Jammu while preserving Retry Schedule Fetch & ordinary empty alternatives', () => {
  const errGuidance = buildTransportUnavailableGuidance({
    origin: 'Mandi',
    destination: 'Katra',
    category: 'Flights',
    hasProviderError: true,
    canVerifyAvailability: false,
  });
  assert.equal(errGuidance.isProviderError, true);
  assert.equal(errGuidance.alternatives.length, 0);

  // Curated train/bus categories for Mandi -> Jammu remain usable when Flights upstream fails
  const nonFlightCurated = searchTransportCatalog({
    origin: 'Mandi',
    destination: 'Jammu',
    category: 'All',
  });
  assert.ok(nonFlightCurated.counts.Buses >= 1);

  const transportSrc = fs.readFileSync(path.join(SRC_DIR, 'screens/TransportScreen.jsx'), 'utf8');
  assert.ok(transportSrc.includes('Retry Schedule Fetch'));
  assert.match(transportSrc, /!unavailableGuidance\?\.isProviderError && selectedCategory !== 'All' && routeResult\.counts\.All > 0/);
  assert.match(transportSrc, /!unavailableGuidance\?\.isProviderError && destinationCity === 'Katra'/);
});


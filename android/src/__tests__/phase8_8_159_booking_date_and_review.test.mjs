import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  getLocalTodayIsoDate,
  addDaysLocalIsoDate,
  resolveDefaultTravelDate,
  evaluateDraftTravelDate,
} from '../utils/bookingDates.js';
import { computeReturnDate } from '../utils/itineraryBookingHandoff.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ANDROID_SRC = path.resolve(__dirname, '..');

test('Phase 8.8.159 (Android Dates): local calendar helper and return date arithmetic have zero UTC drift', () => {
  // Controlled clocks including early local morning where UTC is previous day
  assert.equal(getLocalTodayIsoDate(new Date(2026, 11, 13, 0, 10, 0)), '2026-12-13');
  assert.equal(getLocalTodayIsoDate(new Date(2026, 11, 14, 15, 0, 0)), '2026-12-14');
  assert.equal(getLocalTodayIsoDate(new Date(2027, 0, 1, 0, 5, 0)), '2027-01-01');

  // Return date across year boundary (4-day trip starting 2026-12-30 -> 3 nights -> 2027-01-02)
  assert.equal(addDaysLocalIsoDate('2026-12-30', 3), '2027-01-02');
  assert.equal(computeReturnDate('2026-12-30', 4), '2027-01-02');
  assert.equal(computeReturnDate('2026-12-13', 3), '2026-12-15');

  // Date priority & stale draft detection
  const clockDec13 = new Date(2026, 11, 13, 10, 0, 0);
  const resExplicit = resolveDefaultTravelDate('2027-01-05', clockDec13);
  assert.equal(resExplicit.date, '2027-01-05');
  assert.equal(resExplicit.isExplicit, true);
  assert.equal(resExplicit.status, 'valid');

  const resDefault = resolveDefaultTravelDate('', clockDec13);
  assert.equal(resDefault.date, '2026-12-13');
  assert.equal(resDefault.isExplicit, false);
  assert.equal(resDefault.status, 'default_today');

  const resPast = resolveDefaultTravelDate('2026-11-10', clockDec13);
  assert.equal(resPast.isPast, true);
  assert.equal(resPast.status, 'past');

  const staleDraft = evaluateDraftTravelDate('2026-11-10', clockDec13);
  assert.equal(staleDraft.isStalePast, true);
  assert.equal(staleDraft.todayIso, '2026-12-13');
  assert.equal(evaluateDraftTravelDate('2026-12-13', clockDec13).isStalePast, false);
});

test('Phase 8.8.159 (Android Dates): zero hardcoded historical dates across BookingScreen, ChatScreen & api.js', () => {
  for (const rel of ['screens/BookingScreen.jsx', 'screens/ChatScreen.jsx', 'services/api.js']) {
    const content = fs.readFileSync(path.join(ANDROID_SRC, rel), 'utf8');
    for (const stale of ["'2026-11-10'", "'2026-10-20'", "'2026-11-13'", "'2026-11-25'"]) {
      assert.ok(!content.includes(stale), `Stale hardcoded date ${stale} must not remain in ${rel}`);
    }
  }

  const bookingSrc = fs.readFileSync(path.join(ANDROID_SRC, 'screens/BookingScreen.jsx'), 'utf8');
  assert.ok(bookingSrc.includes('getLocalTodayIsoDate'));
  assert.ok(bookingSrc.includes('addDaysLocalIsoDate'));
  assert.ok(bookingSrc.includes('evaluateDraftTravelDate'));
  assert.ok(bookingSrc.includes('Past Travel Date'));
  assert.ok(bookingSrc.includes('staleDateWarningBanner'));
});

test('Phase 8.8.159 (Android Compact Review UX): Step 2 uses compact AI-selected review cards and on-demand change modals', () => {
  const bookingSrc = fs.readFileSync(path.join(ANDROID_SRC, 'screens/BookingScreen.jsx'), 'utf8');

  assert.ok(bookingSrc.includes('Step 2: Review AI-Selected Plan'));
  assert.ok(bookingSrc.includes('YOUR TRIP'));
  assert.ok(bookingSrc.includes('AI SELECTED HOTEL'));
  assert.ok(bookingSrc.includes('AI SELECTED TRANSPORT'));
  assert.ok(bookingSrc.includes('OTHER BOOKING DETAILS'));
  assert.ok(bookingSrc.includes('showHotelSelectorModal'));
  assert.ok(bookingSrc.includes('showTransportSelectorModal'));
  assert.ok(bookingSrc.includes('showAscentSelectorModal'));
  assert.ok(bookingSrc.includes('showItineraryExpanded'));
  assert.ok(bookingSrc.includes('Cost Summary'));
  assert.ok(bookingSrc.includes('ACCOMMODATION_CATALOGUE'));
  assert.ok(bookingSrc.includes('BOOKING_TRANSPORT_CATEGORIES'));
  assert.ok(bookingSrc.includes('buildUnifiedTravelDetails'));
  assert.ok(bookingSrc.includes('Own Vehicle / Self-Drive Active'));
  assert.ok(bookingSrc.includes('Self-Arranged Transport Active'));
  assert.ok(bookingSrc.includes('Self-Arranged Accommodation Active'));
});

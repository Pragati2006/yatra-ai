import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  formatLocalIsoDate,
  parseLocalIsoDate,
  getLocalTodayIsoDate,
  addDaysLocalIsoDate,
  resolveDefaultTravelDate,
  evaluateDraftTravelDate,
} from '../utils/bookingDates.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FRONTEND_SRC = path.resolve(__dirname, '..');

test('Phase 8.8.159 (Web Dates): local calendar today and rollover avoid UTC shift across controlled clocks', () => {
  // 2026-12-13 local noon & late night boundary
  const dec13 = new Date(2026, 11, 13, 0, 15, 0); // 12:15 AM IST/local (still Dec 12 in UTC!)
  assert.equal(getLocalTodayIsoDate(dec13), '2026-12-13');

  const dec14 = new Date(2026, 11, 14, 23, 55, 0);
  assert.equal(getLocalTodayIsoDate(dec14), '2026-12-14');

  const jan01 = new Date(2027, 0, 1, 0, 5, 0);
  assert.equal(getLocalTodayIsoDate(jan01), '2027-01-01');

  // Local arithmetic across year rollover
  assert.equal(addDaysLocalIsoDate('2026-12-30', 3), '2027-01-02');
  const parsed = parseLocalIsoDate('2026-12-13');
  assert.equal(formatLocalIsoDate(parsed), '2026-12-13');
});

test('Phase 8.8.159 (Web Dates): explicit date vs fallback today and stale draft flagging', () => {
  const clockDec13 = new Date(2026, 11, 13, 10, 0, 0);

  // Explicit future date is preserved verbatim
  const explicit = resolveDefaultTravelDate('2027-01-10', clockDec13);
  assert.equal(explicit.date, '2027-01-10');
  assert.equal(explicit.isExplicit, true);
  assert.equal(explicit.status, 'valid');

  // Empty or invalid date defaults cleanly to dynamic today
  const fallbackEmpty = resolveDefaultTravelDate('', clockDec13);
  assert.equal(fallbackEmpty.date, '2026-12-13');
  assert.equal(fallbackEmpty.isExplicit, false);
  assert.equal(fallbackEmpty.status, 'default_today');

  // Historical explicit past date is flagged rather than silently hidden
  const pastExplicit = resolveDefaultTravelDate('2026-11-10', clockDec13);
  assert.equal(pastExplicit.isPast, true);
  assert.equal(pastExplicit.status, 'past');
  assert.ok(pastExplicit.notice.includes('2026-11-10'));

  // Stale historical draft date flagged explicitly
  const staleNov = evaluateDraftTravelDate('2026-11-10', clockDec13);
  assert.equal(staleNov.isStalePast, true);
  assert.equal(staleNov.todayIso, '2026-12-13');
  assert.ok(staleNov.notice.includes('2026-11-10'));

  // Future or today draft date preserved
  assert.equal(evaluateDraftTravelDate('2026-12-13', clockDec13).isStalePast, false);
  assert.equal(evaluateDraftTravelDate('2027-01-01', clockDec13).isStalePast, false);
});

test('Phase 8.8.159 (Web Dates): zero hardcoded 2026-11-10 / 2026-10-20 / 2026-11-25 defaults in web booking flow', () => {
  const filesToCheck = [
    'pages/YatraBooking.jsx',
    'components/RecommendedYatra.jsx',
    'components/TravelSearch.jsx',
    'components/common/InteractiveDatePicker.jsx',
    'components/chat/cards/InlineDatePickerCard.jsx',
    'components/Authorization.jsx',
    'components/BookingConfirmation.jsx',
    'utils/pdfGenerator.js',
    'services/api.js',
  ];
  for (const rel of filesToCheck) {
    const content = fs.readFileSync(path.join(FRONTEND_SRC, rel), 'utf8');
    for (const stale of ["'2026-11-10'", "'2026-10-20'", "'2026-11-25'", "'2026-11-28'"]) {
      assert.ok(!content.includes(stale), `Stale hardcoded date ${stale} must not exist in ${rel}`);
    }
  }

  const bookingPage = fs.readFileSync(path.join(FRONTEND_SRC, 'pages/YatraBooking.jsx'), 'utf8');
  assert.ok(bookingPage.includes('getLocalTodayIsoDate'));
  assert.ok(bookingPage.includes('evaluateDraftTravelDate'));

  const travelSearch = fs.readFileSync(path.join(FRONTEND_SRC, 'components/TravelSearch.jsx'), 'utf8');
  assert.ok(travelSearch.includes('travel-search-past-date-warning'));
});

test('Phase 8.8.159 (Web Compact Review UX): RecommendedYatra displays AI-selected hotel/transport, details & change modals, all 5 combos & cost summary', () => {
  const src = fs.readFileSync(path.join(FRONTEND_SRC, 'components/RecommendedYatra.jsx'), 'utf8');

  // Compact review sections
  assert.ok(src.includes('Your Trip'));
  assert.ok(src.includes('AI SELECTED HOTEL'));
  assert.ok(src.includes('AI SELECTED ${mode}'));
  assert.ok(src.includes('OWN VEHICLE / SELF-DRIVE'));
  assert.ok(src.includes('SELF-ARRANGED TRANSPORT'));
  assert.ok(src.includes('SELF-ARRANGED STAY'));
  assert.ok(src.includes('Other Booking Details'));
  assert.ok(src.includes('Cost Summary'));

  // On-demand modals (alternatives NOT inline-cluttering default view)
  assert.ok(src.includes('review-hotel-details-modal'));
  assert.ok(src.includes('inline-hotel-selector'));
  assert.ok(src.includes('review-transport-details-modal'));
  assert.ok(src.includes('inline-transport-selector'));
  assert.ok(src.includes('BOOKING_TRANSPORT_CATEGORIES'));
  assert.ok(src.includes('filterBookingHotelsByCategory'));
  assert.ok(src.includes('filterBookingTransportsByCategory'));
  assert.ok(src.includes('past-date-warning-banner'));

  // Single primary confirmation CTA in Step 2 (no duplicate confirm bars)
  const confirmBtnOccurrences = src.match(/data-testid="confirm-selections-continue-btn"/g) || [];
  assert.equal(confirmBtnOccurrences.length, 1, 'Expected single primary confirmation button in RecommendedYatra');

  // Parent wiring in YatraBooking.jsx
  const pageSrc = fs.readFileSync(path.join(FRONTEND_SRC, 'pages/YatraBooking.jsx'), 'utf8');
  assert.ok(pageSrc.includes('available_hotels'));
  assert.ok(pageSrc.includes('onHotelChanged={handleSelectHotel}'));
  assert.ok(pageSrc.includes('onOptionSelected={handleSelectOption}'));
});

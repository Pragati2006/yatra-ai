import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  normalizeChatBookingHandoff,
  getFieldStatusMeta,
  FIELD_SOURCE_LABELS,
} from '../utils/bookingHandoff.js';
import { buildBookingParamsFromItinerary } from '../utils/itineraryBookingHandoff.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ANDROID_SRC = path.resolve(__dirname, '..');

test('Phase 8.8.160 (Android Handoff Parity): normalizes complete snake_case & camelCase booking_handoff without fabricating defaults', () => {
  const norm = normalizeChatBookingHandoff({
    action: 'NAVIGATE_TO_BOOKING',
    session_id: 'sess-and-160',
    booking_handoff: {
      session_id: 'sess-and-160',
      origin: 'Jammu',
      destination: 'Katra',
      start_date: '2026-12-20',
      return_date: '2026-12-22',
      duration: 3,
      hotel_nights: 2,
      pax: 3,
      budget: 20000,
      mode: 'train',
      hotel_selected: true,
      transport_selected: true,
      own_vehicle: false,
      pilgrims: [],
      prefilled_fields: ['origin', 'start_date', 'pax', 'hotel_nights', 'budget', 'mode'],
      missing_fields: ['pilgrims'],
      field_sources: {
        origin: 'conversation',
        pilgrims: 'missing',
        primary_contact: 'profile',
      },
      ambiguities: [],
    },
  });

  assert.equal(norm.origin, 'Jammu');
  assert.equal(norm.destination, 'Katra');
  assert.equal(norm.startDate, '2026-12-20');
  assert.equal(norm.hotelNights, 2);
  assert.equal(norm.pax, 3);
  assert.equal(norm.budget, 20000);
  assert.equal(norm.mode, 'train');
  assert.equal(norm.hotelSelected, true);
  assert.equal(norm.transportSelected, true);
  assert.equal(norm.ownVehicle, false);
  assert.deepEqual(norm.pilgrims, []);

  assert.equal(
    getFieldStatusMeta('origin', norm.fieldSources, norm.prefilledFields, norm.ambiguities).label,
    FIELD_SOURCE_LABELS.conversation
  );
  assert.equal(
    getFieldStatusMeta('primary_contact', norm.fieldSources, norm.prefilledFields, norm.ambiguities).label,
    FIELD_SOURCE_LABELS.profile
  );
  assert.equal(
    getFieldStatusMeta('pilgrims', norm.fieldSources, norm.prefilledFields, norm.ambiguities).label,
    FIELD_SOURCE_LABELS.missing
  );
});

test('Phase 8.8.160 (Android Security & Honesty): zero fabricated Ramesh Sharma, age 38, 15000/14500 budget defaults', () => {
  const bookingSrc = fs.readFileSync(path.join(ANDROID_SRC, 'screens/BookingScreen.jsx'), 'utf8');
  const chatMgrSrc = fs.readFileSync(path.join(ANDROID_SRC, 'services/chatManager.js'), 'utf8');
  const chatScreenSrc = fs.readFileSync(path.join(ANDROID_SRC, 'screens/ChatScreen.jsx'), 'utf8');
  const chatBubbleSrc = fs.readFileSync(path.join(ANDROID_SRC, 'components/ChatBubble.jsx'), 'utf8');
  const itinHandoffSrc = fs.readFileSync(path.join(ANDROID_SRC, 'utils/itineraryBookingHandoff.js'), 'utf8');

  assert.ok(!bookingSrc.includes('Ramesh Sharma'), 'BookingScreen must not contain fabricated Ramesh Sharma default or placeholder');
  assert.ok(!bookingSrc.includes("setAge('38')"), 'BookingScreen must not hardcode fictional age 38');
  assert.ok(!bookingSrc.includes("age: '38'"), 'BookingScreen pilgrim roster must not hardcode fictional age 38');
  assert.ok(!bookingSrc.includes("setBudgetAmount('15000')"), 'BookingScreen must not hardcode arbitrary 15000 budget default');
  assert.ok(!chatMgrSrc.includes('14500'), 'chatManager must not fabricate 14500 grand_total');
  assert.ok(!chatScreenSrc.includes('15000'), 'ChatScreen handoff must not fabricate 15000 budget');
  assert.ok(!itinHandoffSrc.includes('15000'), 'itineraryBookingHandoff must not fabricate 15000 budget');

  // Backend NAVIGATE_TO_BOOKING action & canonical helper wiring
  assert.ok(chatMgrSrc.includes("response.action === 'NAVIGATE_TO_BOOKING'"));
  assert.ok(chatMgrSrc.includes('booking_handoff: backendHandoff || structuredHandoff'));
  assert.ok(chatMgrSrc.includes('normalizeChatBookingHandoff'));
  assert.ok(chatScreenSrc.includes('normalizeChatBookingHandoff'));
  assert.ok(chatScreenSrc.includes("latest.action === 'NAVIGATE_TO_BOOKING'"));
  assert.ok(chatBubbleSrc.includes('message.booking_handoff || message.bookingHandoff'));
  assert.ok(bookingSrc.includes('normalizeChatBookingHandoff'));
  assert.ok(bookingSrc.includes('getFieldStatusMeta'));
  assert.ok(bookingSrc.includes('explicitHotelNights'));

  // Preserved itineraryBookingHandoff leaves budget null if unknown
  const itinRes = buildBookingParamsFromItinerary({
    itinerary: { origin: 'Jammu', destination: 'Katra', duration_days: 3, pax: 2 },
  });
  assert.equal(itinRes.origin, 'Jammu');
  assert.equal(itinRes.budget, null);
});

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

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FRONTEND_SRC = path.resolve(__dirname, '..');

test('Phase 8.8.160 (Web Handoff): normalizes complete backend snake_case & camelCase booking_handoff without fabricating defaults', () => {
  const payload = {
    action: 'NAVIGATE_TO_BOOKING',
    session_id: 'sess-web-160',
    plan_version: 3,
    booking_handoff: {
      session_id: 'sess-web-160',
      plan_version: 3,
      origin: 'Jammu',
      destination: 'Katra',
      start_date: '2026-12-20',
      return_date: '2026-12-22',
      duration: 3,
      hotel_nights: 2,
      pax: 3,
      adult_count: 2,
      child_count: 1,
      senior_count: 0,
      budget: 20000,
      currency: 'INR',
      mode: 'train',
      hotel_selected: true,
      transport_selected: true,
      own_vehicle: false,
      hotel_category: 'Standard',
      pilgrims: [],
      primary_contact: { name: '', email: '', phone: '' },
      prefilled_fields: ['origin', 'destination', 'start_date', 'pax', 'hotel_nights', 'budget', 'mode'],
      explicit_fields: ['origin', 'destination', 'start_date', 'pax', 'hotel_nights', 'budget', 'mode'],
      missing_fields: ['pilgrims'],
      field_sources: {
        origin: 'conversation',
        destination: 'conversation',
        start_date: 'conversation',
        pax: 'conversation',
        hotel_nights: 'conversation',
        budget: 'conversation',
        mode: 'conversation',
        pilgrims: 'missing',
        primary_contact: 'missing',
      },
      ambiguities: [],
    },
  };

  const norm = normalizeChatBookingHandoff(payload);
  assert.equal(norm.sessionId, 'sess-web-160');
  assert.equal(norm.planVersion, 3);
  assert.equal(norm.origin, 'Jammu');
  assert.equal(norm.destination, 'Katra');
  assert.equal(norm.startDate, '2026-12-20');
  assert.equal(norm.returnDate, '2026-12-22');
  assert.equal(norm.duration, 3);
  assert.equal(norm.hotelNights, 2);
  assert.equal(norm.pax, 3);
  assert.equal(norm.adultCount, 2);
  assert.equal(norm.childCount, 1);
  assert.equal(norm.budget, 20000);
  assert.equal(norm.mode, 'train');
  assert.equal(norm.hotelSelected, true);
  assert.equal(norm.transportSelected, true);
  assert.equal(norm.ownVehicle, false);
  assert.deepEqual(norm.pilgrims, []);
  assert.deepEqual(norm.missingFields, ['pilgrims']);

  // Truthful per-field indicators
  const originMeta = getFieldStatusMeta('origin', norm.fieldSources, norm.prefilledFields, norm.ambiguities);
  assert.equal(originMeta.label, FIELD_SOURCE_LABELS.conversation);
  assert.equal(originMeta.isPrefilled, true);

  const pilgrimMeta = getFieldStatusMeta('pilgrims', norm.fieldSources, norm.prefilledFields, norm.ambiguities);
  assert.equal(pilgrimMeta.label, FIELD_SOURCE_LABELS.missing);
  assert.equal(pilgrimMeta.isPrefilled, false);

  // Ambiguity overrides status cleanly
  const ambMeta = getFieldStatusMeta('start_date', { start_date: 'conversation' }, ['start_date'], ['start_date']);
  assert.equal(ambMeta.label, FIELD_SOURCE_LABELS.clarification);
  assert.equal(ambMeta.isClarification, true);
});

test('Phase 8.8.160 (Web Handoff): sparse payload keeps missing budget, origin, and pilgrims blank instead of inventing values', () => {
  const norm = normalizeChatBookingHandoff({
    action: 'NAVIGATE_TO_BOOKING',
    booking_handoff: {
      origin: null,
      destination: 'Patnitop',
      budget: null,
      hotel_selected: false,
      transport_selected: false,
      own_vehicle: true,
      pilgrims: [],
      missing_fields: ['origin', 'start_date', 'pilgrims'],
      field_sources: { origin: 'missing', budget: 'missing', destination: 'conversation' },
    },
  });

  assert.equal(norm.origin, '');
  assert.equal(norm.destination, 'Patnitop');
  assert.equal(norm.budget, null);
  assert.equal(norm.hotelSelected, false);
  assert.equal(norm.transportSelected, false);
  assert.equal(norm.ownVehicle, true);
  assert.equal(norm.mode, 'own_vehicle');
  assert.deepEqual(norm.pilgrims, []);
});

test('Phase 8.8.160 (Web Integration): AIChat, YatraBooking, TravelSearch & App wire canonical handoff and honest badges', () => {
  const aiChatSrc = fs.readFileSync(path.join(FRONTEND_SRC, 'components/AIChat.jsx'), 'utf8');
  const bookingSrc = fs.readFileSync(path.join(FRONTEND_SRC, 'pages/YatraBooking.jsx'), 'utf8');
  const searchSrc = fs.readFileSync(path.join(FRONTEND_SRC, 'components/TravelSearch.jsx'), 'utf8');

  assert.ok(aiChatSrc.includes('normalizeChatBookingHandoff'));
  assert.ok(bookingSrc.includes('normalizeChatBookingHandoff'));
  assert.ok(bookingSrc.includes('fieldSources'));
  assert.ok(bookingSrc.includes('tripRequest?.total_budget ?? \'\''), 'YatraBooking must not inject hardcoded 15000 budget default');
  assert.ok(bookingSrc.includes('hotel_nights'));
  assert.ok(searchSrc.includes('getFieldStatusMeta'));
  assert.ok(searchSrc.includes('field-status-pill-'));
  assert.ok(!searchSrc.includes('setPax(initialValues.pilgrims.length)'), 'TravelSearch must not shrink pax when partial pilgrim rows arrive');

  // Preserve App itinerary -> booking handoff compatibility
  const appSrc = fs.readFileSync(path.join(FRONTEND_SRC, 'App.jsx'), 'utf8');
  assert.ok(appSrc.includes('export function normalizeBookingHandoffPayload'));
  assert.ok(appSrc.includes('travellers_count: pax'));
});

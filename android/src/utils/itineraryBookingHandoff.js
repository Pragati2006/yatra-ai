/**
 * Shared Itinerary -> Booking handoff normalization helper for Yatra AI Android.
 * Ensures destination, dates, duration, traveller count, transport, accommodation,
 * and itinerary days carry cleanly into BookingScreen without silently failing.
 */

import { addDaysLocalIsoDate, parseLocalIsoDate } from './bookingDates.js';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function computeReturnDate(startDate, durationDays) {
  const parsed = parseLocalIsoDate(startDate);
  if (!parsed) return '';
  const dur = Math.max(1, parseInt(durationDays, 10) || 4);
  return addDaysLocalIsoDate(String(startDate).trim(), Math.max(1, dur - 1));
}

export function buildSizedPilgrimsRoster(paxCount, existingPilgrims = [], defaultPrimaryName = '') {
  const count = Math.max(1, Math.min(200, parseInt(paxCount, 10) || 1));
  const list = Array.isArray(existingPilgrims) ? existingPilgrims : [];
  return Array.from({ length: count }, (_, idx) => {
    const src = list[idx];
    if (src && typeof src === 'object') {
      return {
        id: src.id || `p_itin_${idx}`,
        full_name: String(src.full_name || src.name || (idx === 0 ? defaultPrimaryName : '') || ''),
        age: src.age !== undefined && src.age !== null ? String(src.age) : '',
        gender: src.gender || 'Male',
      };
    }
    return {
      id: `p_itin_${idx}`,
      full_name: idx === 0 ? String(defaultPrimaryName || '') : '',
      age: '',
      gender: 'Male',
    };
  });
}

export function buildBookingParamsFromItinerary({
  origin,
  destination,
  startDate,
  duration,
  pax,
  budget,
  selectedTransport,
  selectedHotel,
  selectedAscent,
  includeTransport = true,
  includeHotel,
  ownVehicle = false,
  itinerary,
  savedRecord = null,
  pilgrims = null,
  primaryName = '',
  currentUser = null,
  phone = '',
} = {}) {
  const rawOrigin = [origin, itinerary?.request?.origin, itinerary?.origin].find(
    (v) => typeof v === 'string' && v.trim().length > 0
  );
  const cleanOrigin = rawOrigin ? rawOrigin.trim() : '';
  const cleanDest =
    String(destination || itinerary?.destination || 'Shri Mata Vaishno Devi Shrine').trim() ||
    'Shri Mata Vaishno Devi Shrine';
  const rawStart = String(startDate || itinerary?.start_date || itinerary?.request?.start_date || '').trim();
  const validStartDate = ISO_DATE_RE.test(rawStart) ? rawStart : '';
  const cleanDuration = Math.max(1, parseInt(duration || itinerary?.duration_days || 4, 10) || 4);
  const cleanPax = Math.max(1, parseInt(pax || itinerary?.travellers_count || itinerary?.pax || itinerary?.request?.pax || 2, 10) || 2);
  const cleanReturnDate = computeReturnDate(validStartDate, cleanDuration);
  const effectivePrimaryName = primaryName || currentUser?.name || '';
  const roster = buildSizedPilgrimsRoster(cleanPax, pilgrims, effectivePrimaryName);

  const effectiveOwnVehicle = Boolean(ownVehicle);
  const effectiveTransport = effectiveOwnVehicle ? false : Boolean(includeTransport);
  const effectiveHotel = includeHotel !== undefined ? Boolean(includeHotel) : Boolean(selectedHotel !== null);

  const missingFields = [];
  if (effectiveTransport && !cleanOrigin) {
    missingFields.push('Departure City / Origin');
  }
  if (!validStartDate) {
    missingFields.push('Travel Start Date');
  }
  const hasCompletePilgrims = roster.every(
    (p) => String(p.full_name || '').trim().length > 0 && Number.isFinite(parseInt(p.age, 10)) && parseInt(p.age, 10) >= 1
  );
  if (!hasCompletePilgrims) {
    missingFields.push('Traveller Names & Ages');
  }

  const prefilledFields = ['destination', 'duration', 'pax'];
  if (cleanOrigin) prefilledFields.unshift('origin');
  if (validStartDate) prefilledFields.push('startDate');
  if (selectedTransport) prefilledFields.push('selectedTransport');
  if (selectedHotel) prefilledFields.push('selectedHotel');
  if (selectedAscent) prefilledFields.push('selectedAscent');

  const fieldSources = {
    origin: cleanOrigin ? 'conversation' : (effectiveTransport ? 'missing' : 'not_needed'),
    destination: 'conversation',
    duration: 'conversation',
    pax: 'conversation',
    start_date: validStartDate ? 'conversation' : 'missing',
    pilgrims: hasCompletePilgrims ? 'conversation' : 'missing',
  };

  return {
    origin: cleanOrigin,
    destination: cleanDest,
    startDate: validStartDate,
    returnDate: cleanReturnDate,
    duration: cleanDuration,
    pax: cleanPax,
    budget: budget ?? itinerary?.budget_evaluation?.estimated_total ?? null,
    selectedTransport: effectiveTransport ? (selectedTransport || null) : null,
    selectedHotel: selectedHotel || null,
    selectedAscent: selectedAscent || null,
    includeTransport: effectiveTransport,
    includeHotel: effectiveHotel,
    ownVehicle: effectiveOwnVehicle,
    pilgrims: roster,
    fullName: roster[0]?.full_name || '',
    phone: phone || '',
    prefilledFields,
    fieldSources,
    missingBookingFields: missingFields,
    fromItinerary: true,
    itineraryId: savedRecord?.itinerary_id || itinerary?.itinerary_id || null,
    // Land on Step 1 when required origin/traveller/date inputs still need completion; Step 2 when complete
    step: missingFields.length > 0 ? 1 : 2,
    overrideDraft: true,
    handoffId: Date.now(),
    itinerary: itinerary || null,
  };
}


/**
 * Shared validation, payload construction, and resilient error formatting
 * for Android itinerary generation and creation forms.
 */

const VALID_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const ALLOWED_PACES = new Set(['balanced', 'relaxed', 'devotional', 'packed']);

export function isValidIsoCalendarDate(rawDate) {
  const clean = String(rawDate || '').trim();
  if (!VALID_DATE_PATTERN.test(clean)) return false;
  const [y, m, d] = clean.split('-').map((n) => parseInt(n, 10));
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function sanitizeWholeNumberInput(rawValue) {
  return String(rawValue ?? '').replace(/[^\d]/g, '');
}

function validateWholeNumberField(rawValue, label, { min, max }) {
  const trimmed = String(rawValue ?? '').trim();
  if (!trimmed) {
    return { ok: false, error: `${label} is required.` };
  }
  if (!/^\d+$/.test(trimmed)) {
    return { ok: false, error: `${label} must be a whole number (${min}–${max}).` };
  }
  const num = parseInt(trimmed, 10);
  if (!Number.isFinite(num) || num < min || num > max) {
    return { ok: false, error: `${label} must be between ${min} and ${max}.` };
  }
  return { ok: true, value: num };
}

export function validateGuestItineraryForm({
  destination = '',
  origin = '',
  duration = '',
  pax = '',
  budget = '',
  startDate = '',
  pace = 'balanced',
} = {}) {
  const errors = {};

  const cleanDest = String(destination || '').trim();
  if (!cleanDest) {
    errors.destination = 'Destination is required (e.g., Shri Mata Vaishno Devi Shrine).';
  } else if (cleanDest.length < 2) {
    errors.destination = 'Enter a valid destination name (at least 2 characters).';
  }

  const cleanOrigin = String(origin || '').trim();
  if (!cleanOrigin) {
    errors.origin = 'Starting location is required (e.g., New Delhi).';
  } else if (cleanOrigin.length < 2) {
    errors.origin = 'Enter a valid starting city or station (at least 2 characters).';
  }

  const durCheck = validateWholeNumberField(duration, 'Trip duration (days)', { min: 1, max: 30 });
  if (!durCheck.ok) {
    errors.duration = durCheck.error;
  }

  const paxCheck = validateWholeNumberField(pax, 'Number of travellers', { min: 1, max: 30 });
  if (!paxCheck.ok) {
    errors.pax = paxCheck.error;
  }

  const cleanBudgetRaw = String(budget ?? '').trim();
  let parsedBudget;
  if (cleanBudgetRaw) {
    const cleanNumStr = cleanBudgetRaw.replace(/,/g, '');
    if (!/^\d+(?:\.\d+)?$/.test(cleanNumStr)) {
      errors.budget = 'Estimated budget must be a valid amount in INR (₹), e.g. 18000.';
    } else {
      const bVal = Number(cleanNumStr);
      if (!Number.isFinite(bVal) || bVal < 1000) {
        errors.budget = 'Budget must be at least ₹1,000, or leave blank.';
      } else {
        parsedBudget = Math.round(bVal);
      }
    }
  }

  const cleanStartDate = String(startDate ?? '').trim();
  if (cleanStartDate && !isValidIsoCalendarDate(cleanStartDate)) {
    errors.startDate = 'Start date must be a valid YYYY-MM-DD date (e.g., 2026-12-15).';
  }

  const cleanPace = String(pace || 'balanced').trim().toLowerCase();
  const normalizedPace = ALLOWED_PACES.has(cleanPace) ? cleanPace : 'balanced';

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    normalized: {
      destination: cleanDest,
      origin: cleanOrigin,
      duration_days: durCheck.ok ? durCheck.value : null,
      travellers_count: paxCheck.ok ? paxCheck.value : null,
      budget: parsedBudget,
      start_date: cleanStartDate || undefined,
      pace: normalizedPace,
    },
  };
}

export function buildGuestItineraryRequest(normalized) {
  const payload = {
    title: `${normalized.destination} (${normalized.duration_days} Days)`,
    destination: normalized.destination,
    origin: normalized.origin,
    duration_days: normalized.duration_days,
    travellers_count: normalized.travellers_count,
    pace: normalized.pace || 'balanced',
  };
  if (normalized.start_date) {
    payload.start_date = normalized.start_date;
  }
  if (typeof normalized.budget === 'number' && Number.isFinite(normalized.budget)) {
    payload.budget = normalized.budget;
  }
  return payload;
}

export function validateCreateItineraryModal({ title = '', days = '', pax = '', startDate = '' } = {}) {
  const errors = {};
  const cleanTitle = String(title || '').trim();
  if (!cleanTitle) {
    errors.title = 'Trip title is required.';
  }

  const durCheck = validateWholeNumberField(days, 'Trip duration (days)', { min: 1, max: 90 });
  if (!durCheck.ok) {
    errors.days = durCheck.error;
  }

  const paxCheck = validateWholeNumberField(pax, 'Number of travellers', { min: 1, max: 30 });
  if (!paxCheck.ok) {
    errors.pax = paxCheck.error;
  }

  const cleanDate = String(startDate ?? '').trim();
  if (cleanDate && !isValidIsoCalendarDate(cleanDate)) {
    errors.startDate = 'Start date must be a valid YYYY-MM-DD date (e.g., 2026-12-15).';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    normalized: {
      title: cleanTitle,
      duration_days: durCheck.ok ? durCheck.value : null,
      travellers_count: paxCheck.ok ? paxCheck.value : null,
      start_date: cleanDate || undefined,
    },
  };
}

export function normalizeGeneratedItineraryResponse(res) {
  const itin = res && typeof res === 'object' ? (res.itinerary || res) : null;
  if (!itin || typeof itin !== 'object' || Array.isArray(itin)) {
    throw new Error('The server returned an unexpected response while generating your itinerary. Please retry.');
  }
  const days = Array.isArray(itin.days) ? itin.days.filter((d) => d && typeof d === 'object') : null;
  if (!days || days.length === 0) {
    throw new Error('Generated itinerary did not contain any day-by-day schedule entries. Please retry.');
  }
  return {
    ...itin,
    days,
  };
}

export function formatItineraryGenerationError(err) {
  if (!err) {
    return {
      message: 'Unable to generate itinerary right now. Please try again.',
      isNetworkOrTimeout: true,
    };
  }
  const detailObj = err?.data?.detail;
  const rawMessage =
    (detailObj && typeof detailObj === 'object' && detailObj.message) ||
    (typeof detailObj === 'string' && detailObj) ||
    err?.message ||
    'Unable to generate itinerary right now. Please try again.';

  const isNetworkOrTimeout = Boolean(
    err?.isRetryable ||
    err?.code === 'TIMEOUT' ||
    err?.code === 'NETWORK_ERROR' ||
    /network|fetch|connect|timeout|waking up/i.test(String(rawMessage))
  );

  return {
    message: String(rawMessage),
    isNetworkOrTimeout,
  };
}


/**
 * Date and duration change helpers for YatraBooking and RecommendedYatra (REF-10 & Phase 8.8.159).
 * Keeps local calendar date resolution and schedule staleness detection pure and deterministic.
 */

const DAY_CODES = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function formatLocalIsoDate(dateObj) {
  if (!(dateObj instanceof Date) || Number.isNaN(dateObj.getTime())) return '';
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseLocalIsoDate(isoDate) {
  const clean = String(isoDate || '').trim();
  if (!ISO_DATE_RE.test(clean)) return null;
  const [yStr, mStr, dStr] = clean.split('-');
  const y = parseInt(yStr, 10);
  const m = parseInt(mStr, 10);
  const d = parseInt(dStr, 10);
  const dt = new Date(y, m - 1, d);
  if (
    Number.isNaN(dt.getTime()) ||
    dt.getFullYear() !== y ||
    dt.getMonth() !== m - 1 ||
    dt.getDate() !== d
  ) {
    return null;
  }
  dt.setHours(0, 0, 0, 0);
  return dt;
}

export function getLocalTodayIsoDate(now = new Date()) {
  const ref = now instanceof Date && !Number.isNaN(now.getTime()) ? new Date(now.getTime()) : new Date();
  ref.setHours(0, 0, 0, 0);
  return formatLocalIsoDate(ref);
}

export function addDaysLocalIsoDate(isoDate, days = 0, now = new Date()) {
  const base = parseLocalIsoDate(isoDate) || parseLocalIsoDate(getLocalTodayIsoDate(now));
  if (!base) return getLocalTodayIsoDate(now);
  const next = new Date(base.getFullYear(), base.getMonth(), base.getDate() + (Number(days) || 0));
  return formatLocalIsoDate(next);
}

export function resolveDefaultTravelDate(explicitDate, now = new Date()) {
  const todayIso = getLocalTodayIsoDate(now);
  const clean = String(explicitDate || '').trim();
  if (!clean) {
    return {
      date: todayIso,
      todayIso,
      isExplicit: false,
      isPast: false,
      status: 'default_today',
      notice: '',
    };
  }
  const parsed = parseLocalIsoDate(clean);
  if (!parsed) {
    return {
      date: todayIso,
      todayIso,
      isExplicit: false,
      isPast: false,
      status: 'invalid_fallback_today',
      notice: '',
    };
  }
  const normalized = formatLocalIsoDate(parsed);
  const isPast = normalized < todayIso;
  return {
    date: normalized,
    todayIso,
    isExplicit: true,
    isPast,
    status: isPast ? 'past' : 'valid',
    notice: isPast
      ? `Selected travel date (${normalized}) is in the past. Please choose a current or upcoming date (${todayIso} or later).`
      : '',
  };
}

export function evaluateDraftTravelDate(draftDate, now = new Date()) {
  const todayIso = getLocalTodayIsoDate(now);
  const clean = String(draftDate || '').trim();
  const parsed = parseLocalIsoDate(clean);
  if (!clean || !parsed) {
    return { date: todayIso, todayIso, isStalePast: false, notice: '' };
  }
  const normalized = formatLocalIsoDate(parsed);
  if (normalized < todayIso) {
    return {
      date: normalized,
      todayIso,
      isStalePast: true,
      notice: `Your saved draft travel date (${normalized}) has passed. Please pick a new travel date (${todayIso} or later).`,
    };
  }
  return { date: normalized, todayIso, isStalePast: false, notice: '' };
}

export function getDayCodeFromIsoDate(isoDate) {
  const d = parseLocalIsoDate(isoDate);
  if (!d) return null;
  return DAY_CODES[d.getDay()];
}

export function isOptionScheduleValidForDate(option, targetStartDate) {
  if (!option || !targetStartDate) return false;
  const tr = option.transport || option.flight || {};
  const slot = option.slot || {};
  const dayCode = getDayCodeFromIsoDate(targetStartDate);

  // If slot carries a specific date that mismatches new start date, require review
  if (slot.slot_date && String(slot.slot_date).trim() !== String(targetStartDate).trim()) {
    return false;
  }
  if (tr.travel_date && String(tr.travel_date).trim() !== String(targetStartDate).trim()) {
    return false;
  }

  // Check explicit operating days if provided
  const daysRaw = tr.days_of_run || tr.daysOfOperation || tr.operating_days || tr.operatingDays;
  if (dayCode && Array.isArray(daysRaw) && daysRaw.length > 0) {
    const joined = daysRaw.map((d) => String(d).trim().toUpperCase());
    const isDaily = joined.some((d) => d === 'DAILY' || d === 'ALL');
    if (!isDaily && !joined.some((d) => d.startsWith(dayCode))) {
      return false;
    }
  }

  return true;
}

export function evaluateDateChangeImpact({
  prevStartDate = '',
  prevDurationDays = 4,
  nextStartDate = '',
  nextDurationDays = 4,
  selectedOption = null,
  transportActive = true,
} = {}) {
  const cleanPrevDate = String(prevStartDate || '').trim();
  const cleanNextDate = String(nextStartDate || cleanPrevDate).trim();
  const cleanPrevDur = Math.max(1, parseInt(prevDurationDays, 10) || 4);
  const cleanNextDur = Math.max(1, parseInt(nextDurationDays, 10) || cleanPrevDur);

  const dateChanged = Boolean(cleanNextDate && cleanNextDate !== cleanPrevDate);
  const durationChanged = cleanNextDur !== cleanPrevDur;
  const changed = dateChanged || durationChanged;
  const nextHotelNights = Math.max(1, cleanNextDur - 1);

  if (!changed) {
    return {
      changed: false,
      dateChanged: false,
      durationChanged: false,
      shouldRequery: false,
      scheduleInvalidated: false,
      preserveSelection: true,
      nextHotelNights,
      notice: '',
    };
  }

  if (!dateChanged && durationChanged) {
    return {
      changed: true,
      dateChanged: false,
      durationChanged: true,
      shouldRequery: false,
      scheduleInvalidated: false,
      preserveSelection: true,
      nextHotelNights,
      notice: `Trip duration updated to ${cleanNextDur} days (${nextHotelNights} hotel night${nextHotelNights > 1 ? 's' : ''}). Please review your stay and return day plan.`,
    };
  }

  const stillValid = !transportActive || isOptionScheduleValidForDate(selectedOption, cleanNextDate);
  const scheduleInvalidated = Boolean(transportActive && selectedOption && !stillValid);

  return {
    changed: true,
    dateChanged: true,
    durationChanged,
    shouldRequery: true,
    scheduleInvalidated,
    preserveSelection: !scheduleInvalidated,
    nextHotelNights,
    notice: scheduleInvalidated
      ? `Travel date changed to ${cleanNextDate}. Your previous transport schedule and Darshan slot date are no longer guaranteed — refreshing live options for review.`
      : `Travel date updated to ${cleanNextDate}. Refreshing options to match the new schedule window.`,
  };
}


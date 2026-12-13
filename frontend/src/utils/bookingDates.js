/**
 * Date and duration change helpers for YatraBooking and RecommendedYatra (REF-10).
 * Keeps schedule staleness detection pure, deterministic, and testable across Node and browser.
 */

const DAY_CODES = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

export function getDayCodeFromIsoDate(isoDate) {
  if (!isoDate || typeof isoDate !== 'string') return null;
  const parts = isoDate.trim().split('-');
  if (parts.length !== 3) return null;
  const d = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
  if (Number.isNaN(d.getTime())) return null;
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


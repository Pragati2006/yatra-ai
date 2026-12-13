/**
 * Local calendar-date helpers for Yatra AI Android (Phase 8.8.159).
 * Prevents hardcoded past dates and UTC offset shifts around midnight boundaries.
 */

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


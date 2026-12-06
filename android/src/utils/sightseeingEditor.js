/**
 * Pure catalogue, validation, and schedule-synchronization helpers for the
 * interactive "Sightseeing & Holy Sites" editor in ItineraryScreen.jsx.
 */

import { VERIFIED_DESTINATION_GALLERIES, DESTINATION_ALIASES } from './destinationImages.js';

const EXTRA_PILGRIMAGE_STOPS = [
  { name: 'Himkoti', category: 'Trek Midpoint' },
  { name: 'Darshani Deodi', category: 'Sacred Gateway' },
  { name: 'Tarakote Marg', category: 'Pilgrimage Trail' },
];

const PLACE_ALIAS_GROUPS = [
  ['ban ganga', 'banganga', 'banganga holy checkpoint', 'banganga temple'],
  ['charan paduka', 'charan paduka temple'],
  ['ardhkuwari cave', 'ardhkuwari', 'ardh kuwari', 'ardhkuwari holy cave', 'garbh joon'],
  [
    'holy cave bhawan (mata vaishno devi)',
    'shri mata vaishno devi shrine',
    'shri mata vaishno devi bhawan',
    'mata vaishno devi bhawan',
    'vaishno devi bhawan',
    'holy cave bhawan',
    'bhawan',
    'vaishno devi',
  ],
  ['bhairavnath temple', 'bhairavnath temple & ropeway', 'bhairon', 'bhairavnath', 'bhairon temple'],
  ['raghunath temple, jammu', 'raghunath temple', 'raghunath'],
  ['bahu fort & bagh-e-bahu', 'bahu fort', 'bagh-e-bahu'],
  ['shiv khori', 'shivkhori', 'shiv khori cave shrine'],
  ['nau devi cave temple', 'nau devi', 'nav devi'],
];

const TRANSPORT_OR_STAY_PROTECTED_RE = /\b(train|railway station|flight|airport|return journey|hotel check-in|hotel check-out|breakfast|early dinner|rfid)\b/i;

function cleanText(raw) {
  return String(raw || '').trim();
}

export function normalizePlaceKey(rawName) {
  const base = cleanText(rawName)
    .toLowerCase()
    .replace(/\s+/g, ' ');
  if (!base) return '';

  const aliasMapped = DESTINATION_ALIASES?.[base];
  const candidate = aliasMapped ? aliasMapped.toLowerCase() : base;

  for (const group of PLACE_ALIAS_GROUPS) {
    if (group.includes(base) || group.includes(candidate)) {
      return group[0];
    }
  }
  return candidate;
}

export function isSamePlace(a, b) {
  const ka = normalizePlaceKey(getPlaceName(a));
  const kb = normalizePlaceKey(getPlaceName(b));
  return Boolean(ka && kb && ka === kb);
}

export function expandPlaceVariants(placeName) {
  const raw = cleanText(placeName);
  if (!raw) return [];
  const key = normalizePlaceKey(raw);
  const variants = new Set([raw.toLowerCase(), key]);
  for (const group of PLACE_ALIAS_GROUPS) {
    if (group.includes(key) || group.includes(raw.toLowerCase())) {
      group.forEach((g) => variants.add(g));
    }
  }
  for (const [alias, target] of Object.entries(DESTINATION_ALIASES || {})) {
    if (target.toLowerCase() === raw.toLowerCase() || normalizePlaceKey(target) === key) {
      variants.add(alias.toLowerCase());
    }
  }
  return Array.from(variants).filter((v) => v.length >= 3);
}

export function getPlaceName(item) {
  if (typeof item === 'string') return item.trim();
  if (item && typeof item === 'object') {
    return cleanText(item.name || item.place || item.title);
  }
  return '';
}

function isHolySiteName(name) {
  return /(temple|cave|shrine|bhawan|paduka|ganga|mata|mandir|gurudwara|darshan|mosque|jamia|hazrat|deodi|charar)/i.test(
    String(name || '')
  );
}

export function getAvailableSightseeingCatalogue() {
  const entries = [];
  const seen = new Set();

  const galleries = Object.values(VERIFIED_DESTINATION_GALLERIES || {});
  for (const g of galleries) {
    const name = cleanText(g?.name);
    if (!name) continue;
    const key = normalizePlaceKey(name);
    if (seen.has(key)) continue;
    seen.add(key);
    entries.push({
      id: g.id || `cat-${entries.length}`,
      name,
      category: isHolySiteName(name) ? 'Holy Site' : 'Attraction',
      isVerified: true,
    });
  }

  for (const extra of EXTRA_PILGRIMAGE_STOPS) {
    const key = normalizePlaceKey(extra.name);
    if (seen.has(key)) continue;
    seen.add(key);
    entries.push({
      id: `extra-${entries.length}`,
      name: extra.name,
      category: extra.category,
      isVerified: true,
    });
  }

  return entries;
}

export function searchSightseeingCatalogue(catalogue = [], query = '', selectedPlaces = []) {
  const q = cleanText(query).toLowerCase();
  const list = Array.isArray(catalogue) ? catalogue : [];
  return list.filter((entry) => {
    const entryName = getPlaceName(entry);
    if (!entryName) return false;
    if (selectedPlaces.some((sel) => isSamePlace(sel, entryName))) {
      return false;
    }
    if (!q) return true;
    return (
      entryName.toLowerCase().includes(q) ||
      String(entry.category || '').toLowerCase().includes(q)
    );
  });
}

export function validateCustomPlaceName(rawName, selectedPlaces = []) {
  const clean = cleanText(rawName).replace(/\s+/g, ' ');
  if (!clean) {
    return { ok: false, error: 'Enter a sightseeing place or holy site name.' };
  }
  if (clean.length < 2) {
    return { ok: false, error: 'Place name must be at least 2 characters.' };
  }
  if (clean.length > 80) {
    return { ok: false, error: 'Place name must be 80 characters or shorter.' };
  }
  if (!/[a-zA-Z0-9\u0900-\u097F\u0600-\u06FF\u0A00-\u0A7F]/.test(clean)) {
    return { ok: false, error: 'Enter a valid place name with letters or numbers.' };
  }
  if (selectedPlaces.some((p) => isSamePlace(p, clean))) {
    return { ok: false, error: `"${clean}" is already in your Sightseeing & Holy Sites list.` };
  }
  return { ok: true, name: clean };
}

export function deduplicatePlaces(places = []) {
  const out = [];
  for (const raw of Array.isArray(places) ? places : []) {
    const name = getPlaceName(raw);
    if (!name) continue;
    if (!out.some((existing) => isSamePlace(existing, name))) {
      out.push(name);
    }
  }
  return out;
}

export function getItinerarySightseeingPlaces(itineraryData, fallbackPlaces = []) {
  if (itineraryData && typeof itineraryData === 'object') {
    if (itineraryData.destinations_cleared === true) {
      return [];
    }
    if (Array.isArray(itineraryData.destinations)) {
      return deduplicatePlaces(itineraryData.destinations);
    }
    if (Array.isArray(itineraryData.feasible_places)) {
      return deduplicatePlaces(itineraryData.feasible_places);
    }
  }
  return deduplicatePlaces(fallbackPlaces);
}

function getActivityText(act) {
  if (typeof act === 'string') return act;
  if (act && typeof act === 'object') {
    return cleanText(act.activity || act.description || act.title || act.place);
  }
  return '';
}

export function activityMatchesPlace(act, placeName) {
  if (!act || !placeName) return false;
  const variants = expandPlaceVariants(placeName);
  if (variants.length === 0) return false;

  if (typeof act === 'object' && act.place) {
    if (isSamePlace(act.place, placeName)) return true;
  }

  const txt = getActivityText(act).toLowerCase();
  if (!txt) return false;
  return variants.some((v) => txt.includes(v));
}

export function getAssignedDaysForPlace(days = [], placeName) {
  const assigned = [];
  for (let i = 0; i < (Array.isArray(days) ? days.length : 0); i++) {
    const d = days[i];
    if (!d || typeof d !== 'object') continue;
    const acts = Array.isArray(d.activities) ? d.activities : [];
    if (acts.some((act) => activityMatchesPlace(act, placeName))) {
      assigned.push(Number(d.day_number || d.day || i + 1));
    }
  }
  return assigned;
}

function cloneDays(days) {
  return (Array.isArray(days) ? days : [])
    .filter((d) => d && typeof d === 'object')
    .map((d, idx) => ({
      ...d,
      day_number: Number(d.day_number || d.day || idx + 1),
      activities: Array.isArray(d.activities)
        ? d.activities.map((a) => (a && typeof a === 'object' ? { ...a } : a))
        : [],
    }));
}

function stripRemovedPlaceFromCombinedText(rawText, removedPlace) {
  let text = String(rawText || '');
  const variants = expandPlaceVariants(removedPlace).sort((a, b) => b.length - a.length);
  for (const v of variants) {
    const escaped = v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // Remove "<place> & " or " & <place>" or ", <place>" cleanly
    text = text
      .replace(new RegExp(`${escaped}\\s*&\\s*`, 'ig'), '')
      .replace(new RegExp(`\\s*&\\s*${escaped}`, 'ig'), '')
      .replace(new RegExp(`,\\s*${escaped}`, 'ig'), '')
      .replace(new RegExp(`${escaped}\\s*,\\s*`, 'ig'), '')
      .replace(new RegExp(`\\bat\\s+${escaped}\\b`, 'ig'), '')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }
  return text;
}

function replacePlaceInText(rawText, oldPlace, newPlace) {
  let text = String(rawText || '');
  const variants = expandPlaceVariants(oldPlace).sort((a, b) => b.length - a.length);
  let replaced = false;
  for (const v of variants) {
    const escaped = v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const rx = new RegExp(escaped, 'ig');
    if (rx.test(text)) {
      text = text.replace(rx, newPlace);
      replaced = true;
      break;
    }
  }
  if (!replaced) {
    return `Visit ${newPlace}`;
  }
  return text;
}

export function addSightseeingPlace({ places = [], days = [], placeName, targetDayNumber = null }) {
  const currentPlaces = deduplicatePlaces(places);
  const check = validateCustomPlaceName(placeName, currentPlaces);
  if (!check.ok) {
    return { ok: false, error: check.error, places: currentPlaces, days: cloneDays(days), assignedDay: null };
  }

  const cleanPlace = check.name;
  const nextPlaces = [...currentPlaces, cleanPlace];
  const nextDays = cloneDays(days);

  let assignedDay = null;
  let notice = '';

  if (targetDayNumber !== null && targetDayNumber !== undefined && targetDayNumber !== '') {
    const dayInt = parseInt(targetDayNumber, 10);
    const dayIdx = nextDays.findIndex((d) => Number(d.day_number) === dayInt);
    if (dayIdx >= 0) {
      const alreadyOnDay = nextDays[dayIdx].activities.some((act) => activityMatchesPlace(act, cleanPlace));
      if (!alreadyOnDay) {
        nextDays[dayIdx].activities.push({
          time: '03:00 PM',
          duration: '1.5 hrs',
          activity: `Visit ${cleanPlace}`,
          place: cleanPlace,
          notes: '',
        });
      }
      assignedDay = dayInt;
    } else {
      notice = `"${cleanPlace}" was added to highlights, but Day ${targetDayNumber} does not exist so no schedule item was invented.`;
    }
  } else {
    notice = `"${cleanPlace}" added to highlights without a scheduled day. Assign a day anytime via Edit.`;
  }

  return {
    ok: true,
    places: nextPlaces,
    days: nextDays,
    assignedDay,
    notice,
  };
}

export function removeSightseeingPlace({ places = [], days = [], placeName }) {
  const currentPlaces = deduplicatePlaces(places);
  const target = cleanText(placeName);
  const nextPlaces = currentPlaces.filter((p) => !isSamePlace(p, target));

  const nextDays = cloneDays(days).map((d) => {
    const nextActs = [];
    for (const act of d.activities) {
      if (!activityMatchesPlace(act, target)) {
        nextActs.push(act);
        continue;
      }

      // Check whether activity also covers another remaining highlight
      const txt = getActivityText(act);
      const mentionsRemaining = nextPlaces.some((rem) => activityMatchesPlace(act, rem));
      const isProtectedCore = TRANSPORT_OR_STAY_PROTECTED_RE.test(txt);

      if (mentionsRemaining || isProtectedCore) {
        if (typeof act === 'string') {
          const cleanedStr = stripRemovedPlaceFromCombinedText(act, target);
          if (cleanedStr) nextActs.push(cleanedStr);
        } else {
          const cleanedAct = stripRemovedPlaceFromCombinedText(act.activity || act.description || '', target);
          const nextObj = { ...act };
          if (nextObj.place && isSamePlace(nextObj.place, target)) {
            delete nextObj.place;
          }
          if (cleanedAct) {
            nextObj.activity = cleanedAct;
            nextActs.push(nextObj);
          }
        }
        continue;
      }

      // Sightseeing activity strictly for the removed place -> omit from day schedule
    }
    return { ...d, activities: nextActs };
  });

  return {
    ok: true,
    places: nextPlaces,
    days: nextDays,
  };
}

export function replaceSightseeingPlace({
  places = [],
  days = [],
  oldPlace,
  newPlace,
  targetDayNumber = null,
}) {
  const currentPlaces = deduplicatePlaces(places);
  const oldClean = cleanText(oldPlace);
  const otherPlaces = currentPlaces.filter((p) => !isSamePlace(p, oldClean));
  const check = validateCustomPlaceName(newPlace, otherPlaces);
  if (!check.ok) {
    return { ok: false, error: check.error, places: currentPlaces, days: cloneDays(days), assignedDays: [] };
  }

  const cleanNew = check.name;
  const idxInList = currentPlaces.findIndex((p) => isSamePlace(p, oldClean));
  if (idxInList < 0) {
    return {
      ok: false,
      error: `"${oldClean}" was not found in selected places.`,
      places: currentPlaces,
      days: cloneDays(days),
      assignedDays: [],
    };
  }

  const nextPlaces = [...currentPlaces];
  nextPlaces[idxInList] = cleanNew;

  let replacedCount = 0;
  const assignedDays = [];
  const nextDays = cloneDays(days).map((d) => {
    const nextActs = d.activities.map((act) => {
      if (!activityMatchesPlace(act, oldClean)) return act;
      replacedCount += 1;
      if (!assignedDays.includes(d.day_number)) assignedDays.push(d.day_number);
      if (typeof act === 'string') {
        return replacePlaceInText(act, oldClean, cleanNew);
      }
      const curDesc = act.activity || act.description || `Visit ${oldClean}`;
      return {
        ...act,
        activity: replacePlaceInText(curDesc, oldClean, cleanNew),
        place: cleanNew,
      };
    });
    return { ...d, activities: nextActs };
  });

  let notice = '';
  if (replacedCount === 0 && targetDayNumber !== null && targetDayNumber !== undefined && targetDayNumber !== '') {
    const dayInt = parseInt(targetDayNumber, 10);
    const dayIdx = nextDays.findIndex((d) => Number(d.day_number) === dayInt);
    if (dayIdx >= 0) {
      nextDays[dayIdx].activities.push({
        time: '03:00 PM',
        duration: '1.5 hrs',
        activity: `Visit ${cleanNew}`,
        place: cleanNew,
        notes: '',
      });
      assignedDays.push(dayInt);
    }
  } else if (replacedCount === 0) {
    notice = `"${cleanNew}" replaced "${oldClean}" in highlights (not currently assigned to a specific day).`;
  }

  return {
    ok: true,
    places: nextPlaces,
    days: nextDays,
    assignedDays,
    notice,
  };
}

export function reorderSightseeingPlaces({ places = [], days = [], fromIndex, toIndex }) {
  const currentPlaces = deduplicatePlaces(places);
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= currentPlaces.length ||
    toIndex >= currentPlaces.length ||
    fromIndex === toIndex
  ) {
    return { ok: false, places: currentPlaces, days: cloneDays(days) };
  }

  const nextPlaces = [...currentPlaces];
  const [moved] = nextPlaces.splice(fromIndex, 1);
  nextPlaces.splice(toIndex, 0, moved);

  const orderRank = (act) => {
    const idx = nextPlaces.findIndex((p) => activityMatchesPlace(act, p));
    return idx >= 0 ? idx : Number.MAX_SAFE_INTEGER;
  };

  // Reorder sightseeing-specific activities within each day while leaving non-sightseeing slots untouched
  const nextDays = cloneDays(days).map((d) => {
    const acts = d.activities;
    const sightseeingIndices = [];
    const sightseeingActs = [];

    acts.forEach((act, i) => {
      const rank = orderRank(act);
      const txt = getActivityText(act);
      if (rank < Number.MAX_SAFE_INTEGER && !TRANSPORT_OR_STAY_PROTECTED_RE.test(txt)) {
        sightseeingIndices.push(i);
        sightseeingActs.push({ act, rank });
      }
    });

    if (sightseeingActs.length <= 1) {
      return d;
    }

    sightseeingActs.sort((a, b) => a.rank - b.rank);
    const reorderedActs = [...acts];
    sightseeingIndices.forEach((slotIdx, sortedIdx) => {
      reorderedActs[slotIdx] = sightseeingActs[sortedIdx].act;
    });

    return { ...d, activities: reorderedActs };
  });

  return {
    ok: true,
    places: nextPlaces,
    days: nextDays,
  };
}

export function buildUpdatedItineraryWithSightseeing(baseItinerary = {}, { places = [], days = [] } = {}) {
  const cleanPlaces = deduplicatePlaces(places);
  const nextDays = cloneDays(days);
  return {
    ...(baseItinerary && typeof baseItinerary === 'object' ? baseItinerary : {}),
    destinations: cleanPlaces,
    feasible_places: cleanPlaces,
    destinations_cleared: cleanPlaces.length === 0,
    days: nextDays,
  };
}


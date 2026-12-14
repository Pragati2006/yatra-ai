/**
 * Canonical Structured Chat/Itinerary -> Booking Handoff Normalization Helper (Android)
 * Matches frontend/src/utils/bookingHandoff.js identically for cross-platform parity:
 * - One canonical snake_case / camelCase normalization layer.
 * - Truthful per-field provenance indicators (conversation vs profile vs inferred vs default vs missing vs clarification).
 * - Never fabricates personal names ('Ramesh Sharma'), ages ('38'), dates, or arbitrary budgets.
 */

export const FIELD_SOURCE_LABELS = {
  conversation: 'Filled from your conversation',
  profile: 'Filled from verified profile',
  inferred: 'Suggested by AI',
  default: 'Default setting',
  missing: 'Still required',
  clarification: 'Needs clarification',
  not_needed: 'Not required',
};

export function getFieldSourceKey(fieldName, fieldSources = {}, prefilledList = [], ambiguities = []) {
  if (Array.isArray(ambiguities) && ambiguities.includes(fieldName)) {
    return 'clarification';
  }
  const explicitSrc = fieldSources?.[fieldName];
  if (explicitSrc && FIELD_SOURCE_LABELS[explicitSrc]) {
    return explicitSrc;
  }
  const isPrefilled = prefilledList instanceof Set
    ? prefilledList.has(fieldName)
    : Array.isArray(prefilledList) && prefilledList.includes(fieldName);
  if (isPrefilled) {
    return 'conversation';
  }
  return 'missing';
}

export function getFieldStatusMeta(fieldName, fieldSources = {}, prefilledList = [], ambiguities = []) {
  const key = getFieldSourceKey(fieldName, fieldSources, prefilledList, ambiguities);
  return {
    key,
    label: FIELD_SOURCE_LABELS[key] || FIELD_SOURCE_LABELS.missing,
    isPrefilled: key === 'conversation' || key === 'profile',
    isClarification: key === 'clarification',
    isMissing: key === 'missing',
  };
}

export function normalizeChatBookingHandoff(rawPayload = {}, context = {}) {
  const p = rawPayload && typeof rawPayload === 'object' ? rawPayload : {};
  const ctx = context && typeof context === 'object' ? context : {};
  const bh = p.booking_handoff || p.bookingHandoff || {};
  const req = p.request || ctx.current_request || ctx.request || {};
  const plan = p.plan && typeof p.plan === 'object' ? p.plan : {};

  const pick = (...vals) => vals.find((v) => v !== undefined && v !== null && v !== '');
  const pickBool = (defaultVal, ...vals) => {
    for (const v of vals) {
      if (typeof v === 'boolean') return v;
    }
    return defaultVal;
  };

  const ownVehicle = pickBool(false, bh.own_vehicle, bh.ownVehicle, p.own_vehicle, p.ownVehicle, req.own_vehicle);
  const hotelSelected = pickBool(
    true,
    bh.hotel_selected,
    bh.includeHotel,
    p.hotel_selected,
    p.hotelSelected,
    p.includeHotel,
    req.hotel_selected
  );
  const transportSelected = ownVehicle
    ? false
    : pickBool(
        true,
        bh.transport_selected,
        bh.includeTransport,
        p.transport_selected,
        p.transportSelected,
        p.includeTransport,
        req.transport_selected
      );

  const origin = pick(bh.origin, p.origin, req.origin, ctx.origin) || '';
  const destination = pick(bh.destination, p.destination, req.destination, ctx.destination) || 'Katra (Shri Mata Vaishno Devi)';
  const startDate = pick(bh.start_date, bh.startDate, p.startDate, p.start_date, p.travelDate, req.start_date, req.travel_date) || '';
  const returnDate = pick(bh.return_date, bh.returnDate, p.returnDate, p.return_date, req.return_date) || '';

  const rawDuration = pick(bh.duration, bh.duration_days, p.duration, p.duration_days, req.duration_days, req.duration);
  const duration = rawDuration !== undefined ? Number(rawDuration) : null;

  const rawNights = pick(bh.hotel_nights, bh.hotelNights, p.hotel_nights, p.hotelNights, req.hotel_nights);
  const hotelNights =
    rawNights !== undefined
      ? Number(rawNights)
      : hotelSelected && duration && duration > 1
        ? duration - 1
        : hotelSelected && duration === 1
          ? 1
          : null;

  const rawPax = pick(bh.pax, p.pax, req.pax, req.pilgrim_count);
  const pax = rawPax !== undefined ? Number(rawPax) : null;

  const rawBudget = pick(bh.budget, bh.total_budget, p.budget, p.total_budget, req.total_budget, req.budget);
  const budget = rawBudget !== undefined && Number(rawBudget) > 0 ? Number(rawBudget) : null;

  const mode = ownVehicle
    ? 'own_vehicle'
    : !transportSelected
      ? 'none'
      : pick(bh.mode, p.mode, req.mode, req.transport_preference) || 'any';

  const hotelCategory = pick(bh.hotel_category, bh.hotelCategory, p.hotelCategory, req.hotel_category, req.accommodation_preference) || '';
  const sightseeingChoice = pick(bh.sightseeing_choice, bh.sightseeingChoice, p.sightseeing_choice, req.sightseeing_choice) || '';

  const pilgrims = Array.isArray(bh.pilgrims) && bh.pilgrims.length > 0
    ? bh.pilgrims
    : Array.isArray(p.pilgrims) && p.pilgrims.length > 0
      ? p.pilgrims
      : Array.isArray(req.pilgrims)
        ? req.pilgrims
        : [];

  const rawContact = bh.primary_contact || bh.primaryContact || p.primaryContact || p.primary_contact || req.primary_contact || {};
  const primaryContact = {
    name: rawContact.name || '',
    email: rawContact.email || '',
    phone: rawContact.phone || '',
  };

  const prefilledFields = Array.isArray(bh.prefilled_fields)
    ? bh.prefilled_fields
    : Array.isArray(p.prefilled_fields)
      ? p.prefilled_fields
      : Array.isArray(p.prefilledFields)
        ? p.prefilledFields
        : [];

  const explicitFields = Array.isArray(bh.explicit_fields)
    ? bh.explicit_fields
    : Array.isArray(p.explicit_fields)
      ? p.explicit_fields
      : Array.isArray(req._explicit_fields)
        ? req._explicit_fields
        : [];

  const missingFields = Array.isArray(bh.missing_fields)
    ? bh.missing_fields
    : Array.isArray(p.missing_fields)
      ? p.missing_fields
      : Array.isArray(p.missingFields)
        ? p.missingFields
        : [];

  const fieldSources = bh.field_sources || bh.fieldSources || p.field_sources || p.fieldSources || {};
  const ambiguities = Array.isArray(bh.ambiguities) ? bh.ambiguities : Array.isArray(p.ambiguities) ? p.ambiguities : [];

  const options = p.options || plan.options || ctx.pending_options || null;
  const selectedOption =
    bh.selected_option ||
    p.selected_option ||
    plan.selected_option ||
    ctx.selected_option ||
    (Array.isArray(options) && options.length > 0 ? options[0] : null);
  const selectedTransport =
    bh.selected_transport ||
    bh.selectedTransport ||
    p.selected_transport ||
    p.selectedTransport ||
    (selectedOption && (selectedOption.transport || selectedOption.flight)) ||
    null;
  const selectedHotel =
    bh.selected_hotel ||
    bh.selectedHotel ||
    p.selectedHotel ||
    p.hotel ||
    plan.hotel ||
    ctx.hotel ||
    null;

  const itinerary = bh.itinerary || p.itinerary || plan.itinerary || ctx.itinerary || ctx.current_itinerary || null;
  const budgetEvaluation = bh.budget_evaluation || p.budget_evaluation || plan.budget_evaluation || ctx.budget_evaluation || null;

  return {
    sessionId: pick(bh.session_id, p.session_id, p.sessionId, ctx.session_id, ctx.sessionId) || null,
    planVersion: Number(pick(bh.plan_version, p.plan_version, p.planVersion, ctx.plan_version) || 1),
    origin,
    destination,
    startDate,
    start_date: startDate,
    returnDate,
    return_date: returnDate,
    duration,
    duration_days: duration,
    hotelNights,
    hotel_nights: hotelNights,
    pax,
    adultCount: bh.adult_count ?? p.adult_count ?? req.adult_count ?? null,
    childCount: bh.child_count ?? p.child_count ?? req.child_count ?? null,
    seniorCount: bh.senior_count ?? p.senior_count ?? req.senior_count ?? null,
    budget,
    total_budget: budget,
    currency: bh.currency || 'INR',
    mode,
    hotelSelected,
    hotel_selected: hotelSelected,
    includeHotel: hotelSelected,
    transportSelected,
    transport_selected: transportSelected,
    includeTransport: transportSelected,
    ownVehicle,
    own_vehicle: ownVehicle,
    hotelCategory,
    accessibilityRequirements: bh.accessibility_requirements || req.accessibility_requirements || [],
    sightseeingChoice,
    sightseeing_choice: sightseeingChoice,
    pilgrims,
    primaryContact,
    primary_contact: primaryContact,
    prefilledFields,
    prefilled_fields: prefilledFields,
    explicitFields,
    explicit_fields: explicitFields,
    missingFields,
    missing_fields: missingFields,
    fieldSources,
    field_sources: fieldSources,
    ambiguities,
    clarificationRequired: Boolean(bh.clarification_required || ambiguities.length > 0),
    options,
    selected_option: selectedOption,
    selectedTransport,
    selected_transport: selectedTransport,
    selectedHotel,
    selected_hotel: selectedHotel,
    hotel: selectedHotel,
    itinerary,
    budget_evaluation: budgetEvaluation,
    booking_handoff: Object.keys(bh).length > 0 ? bh : p.booking_handoff || null,
    bookingHandoff: Object.keys(bh).length > 0 ? bh : p.bookingHandoff || null,
  };
}

/**
 * Validates strict calendar YYYY-MM-DD dates for cross-screen transport handoff.
 */
function sanitizeIsoTravelDate(rawDate) {
  const clean = typeof rawDate === 'string' ? rawDate.trim() : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return null;
  const [y, m, d] = clean.split('-').map((n) => Number(n));
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() + 1 !== m ||
    dt.getUTCDate() !== d
  ) {
    return null;
  }
  return clean;
}

/**
 * Builds Transport navigation params from a non-Katra Booking handoff while
 * preserving origin, requested non-Katra destination, and valid travelDate.
 */
export function buildNonKatraTransportHandoffParams({
  handoff = null,
  origin = '',
  travelDate = null,
} = {}) {
  const cleanOrigin = String(handoff?.origin || origin || '').trim() || 'Delhi';
  const cleanDest = String(handoff?.destination || '').trim() || 'Jammu';
  const validDate =
    sanitizeIsoTravelDate(handoff?.travelDate || handoff?.startDate || handoff?.start_date) ||
    sanitizeIsoTravelDate(travelDate);
  return {
    origin: cleanOrigin,
    destination: cleanDest,
    travelDate: validDate,
  };
}

/**
 * Computes step, handoff warning state, and draft notice fields when restoring
 * an Android booking draft. Ensures non-Katra drafts always stay on Step 1.
 */
export function resolveRestoredBookingDraftState(
  draft,
  {
    routeParams = {},
    katraDestination = 'Katra (Shri Mata Vaishno Devi)',
    isKatraDestination = (dest) => !dest || !String(dest).trim() || /katra|vaishno|bhawan|svdk/i.test(String(dest)),
  } = {}
) {
  if (!draft || typeof draft !== 'object') {
    return {
      origin: '',
      destination: katraDestination,
      nonKatraHandoff: null,
      isNonKatraDraft: false,
      step: 1,
      noticeDestination: katraDestination,
      noticeStep: 1,
    };
  }
  const cleanOrigin = typeof draft.origin === 'string' && draft.origin.trim() ? draft.origin.trim() : '';
  const rawDraftDest = typeof draft.destination === 'string' ? draft.destination.trim() : '';
  const isNonKatraDraft = Boolean(rawDraftDest && !isKatraDestination(rawDraftDest));
  const hasExplicitRouteStep = Boolean(routeParams?.step || routeParams?.returnStep);
  const parsedDraftStep = Number(draft.step);
  const validSavedStep =
    !isNonKatraDraft &&
    Number.isFinite(parsedDraftStep) &&
    parsedDraftStep > 1 &&
    parsedDraftStep < 4 &&
    !hasExplicitRouteStep
      ? parsedDraftStep
      : 1;

  return {
    origin: cleanOrigin,
    destination: katraDestination,
    nonKatraHandoff: isNonKatraDraft ? { destination: rawDraftDest, origin: cleanOrigin } : null,
    isNonKatraDraft,
    step: validSavedStep,
    noticeDestination: isNonKatraDraft ? rawDraftDest : katraDestination,
    noticeStep: isNonKatraDraft ? 1 : (Number.isFinite(parsedDraftStep) && parsedDraftStep >= 1 ? parsedDraftStep : 1),
  };
}

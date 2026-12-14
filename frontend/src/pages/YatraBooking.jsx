import React, { useState, useEffect } from 'react';
import { Compass, AlertCircle, AlertTriangle, X, ClipboardList, MessageSquare, Check, ArrowRight, MapPin, CheckCircle2, Info, Mountain, RotateCcw } from 'lucide-react';
import TravelSearch from '../components/TravelSearch';
import RecommendedYatra from '../components/RecommendedYatra';
import TransportCard from '../components/TransportCard';
import HotelCard from '../components/HotelCard';
import SightseeingBrowser from '../components/SightseeingBrowser';
import Authorization from '../components/Authorization';
import BookingConfirmation from '../components/BookingConfirmation';
import AIChat from '../components/AIChat';
import AuthModal from '../components/AuthModal';
import {
  searchYatra,
  getAccommodation,
  getSightseeing,
  generateItinerary,
  authorizePlan,
  confirmBooking,
  getAuthMe,
  saveBooking,
  setAuthToken,
  setAuthUserContext,
  ensureGuestSession,
  getActiveGuestSessionId,
  recordPolicyConsent,
} from '../services/api';
import {
  AI_DISCLOSURE_VERSION,
  DEFAULT_PRIVACY_BUNDLE,
  buildAiConsentScope,
  clearInvalidAiConsentRecord,
  hasAcceptedCurrentAiDisclosure,
} from '../utils/privacyConfig';
import { extractAiConsentRequiredError } from '../utils/chatErrorRecovery';
import {
  saveWebBookingDraft,
  getWebBookingDraft,
  clearWebBookingDraft,
} from '../utils/bookingDraftStorage.js';
import { useLanguage } from '../i18n/LanguageContext';
import {
  CURATED_KATRA_ACCOMMODATIONS,
  WEB_BOOKING_HOTEL_CATEGORIES,
  filterBookingHotelsByCategory,
  mergeAccommodationsCatalog,
} from '../utils/accommodationCatalog.js';
import {
  BOOKING_TRANSPORT_CATEGORIES,
  filterBookingTransportsByCategory,
} from '../utils/flightCatalog.js';
import {
  evaluateDraftTravelDate,
  getLocalTodayIsoDate,
} from '../utils/bookingDates.js';
import {
  normalizeChatBookingHandoff,
  buildNonKatraTransportHandoffParams,
} from '../utils/bookingHandoff.js';
import {
  KATRA_FIXED_DESTINATION,
  isKatraPilgrimageDestination,
} from '../utils/transportCatalog.js';

const BOOKING_SESSION_STORAGE_KEY = 'yatra_booking_session_id';
const BOOKING_PLAN_VERSION_STORAGE_KEY = 'yatra_booking_plan_version';

const STEPS = [
  { id: 1, label: '1. Preferences' },
  { id: 2, label: '2. Recommended Yatra' },
  { id: 3, label: '3. Booking Review & RPA' },
  { id: 4, label: '4. Confirmation' },
];

const isOptionEqual = (a, b) => {
  if (a === b) return true;
  if (!a || !b) return false;
  const trA = a.transport || a.flight || {};
  const trB = b.transport || b.flight || {};
  if (trA.id && trB.id) return trA.id === trB.id;
  if (trA.transport_no && trB.transport_no) return trA.transport_no === trB.transport_no;
  return trA.operator === trB.operator && trA.departure_time === trB.departure_time && trA.mode === trB.mode;
};

export default function YatraBooking({ 
  initialSearchParams = null, 
  onReturnHome,
  currentUser: propUser = null,
  onRequireAuth: propOnRequireAuth = null,
  onOpenTransportSearch = null,
}) {
  const extractRawIncomingDest = (payload) => {
    if (!payload || typeof payload !== 'object') return '';
    const bh = payload.booking_handoff || payload.bookingHandoff || {};
    const req = payload.request || {};
    const raw = bh.destination || req.destination || payload.destination || '';
    return typeof raw === 'string' ? raw.trim() : '';
  };

  const detectInitialNonKatraHandoff = (payload) => {
    const rawDest = extractRawIncomingDest(payload);
    if (!rawDest || isKatraPilgrimageDestination(rawDest)) return null;
    const norm = normalizeChatBookingHandoff(payload);
    return {
      destination: rawDest,
      origin: norm.origin || '',
    };
  };
  const { t } = useLanguage();
  const translatedSteps = [
    { id: 1, label: t('booking.stepSearch', '1. Preferences') },
    { id: 2, label: t('booking.stepOptions', '2. Recommended Yatra') },
    { id: 3, label: t('booking.stepReview', '3. Booking Review & RPA') },
    { id: 4, label: t('booking.stepConfirm', '4. Confirmation') },
  ];
  const [currentUser, setCurrentUser] = useState(null);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [showAiDisclosureModal, setShowAiDisclosureModal] = useState(false);
  const [aiDisclosureChecked, setAiDisclosureChecked] = useState(false);
  const [aiDisclosureError, setAiDisclosureError] = useState('');
  const [aiDisclosureBusy, setAiDisclosureBusy] = useState(false);
  const [pendingAiBookingAction, setPendingAiBookingAction] = useState(null);

  const activeUser = propUser || currentUser;

  useEffect(() => {
    if (propUser) return;
    let isMounted = true;
    getAuthMe()
      .then((res) => {
        if (isMounted && res.authenticated && res.user) {
          setAuthUserContext(res.user.user_id || null);
          setCurrentUser(res.user);
        }
      })
      .catch(() => {});
    return () => { isMounted = false; };
  }, [propUser]);

  // Planning Mode: null (Choice Screen) | 'form' (Guided Intake) | 'chat' (AI Companion)
  const [nonKatraHandoff, setNonKatraHandoff] = useState(() =>
    detectInitialNonKatraHandoff(initialSearchParams)
  );
  const [planningMode, setPlanningMode] = useState(() => {
    if (detectInitialNonKatraHandoff(initialSearchParams)) return 'form';
    if (initialSearchParams?.planningMode) return initialSearchParams.planningMode;
    if (initialSearchParams?.queryText) return 'form';
    if (initialSearchParams?.sessionId || initialSearchParams?.request || initialSearchParams?.itinerary || initialSearchParams?.options) return 'form';
    return null;
  });
  const [currentStep, setCurrentStep] = useState(() => {
    if (detectInitialNonKatraHandoff(initialSearchParams)) return 1;
    if (initialSearchParams?.step) return initialSearchParams.step;
    if (initialSearchParams?.options && initialSearchParams.options.length > 0) return 2;
    return 1;
  });
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  // Session & Version Tracking (strictly isolated from Chat yatra_session_id and guest consent identity)
  const [sessionId, setSessionId] = useState(() => {
    try {
      return initialSearchParams?.sessionId || sessionStorage.getItem(BOOKING_SESSION_STORAGE_KEY) || null;
    } catch {
      return initialSearchParams?.sessionId || null;
    }
  });
  const [planVersion, setPlanVersion] = useState(() => {
    try {
      return initialSearchParams?.planVersion || parseInt(sessionStorage.getItem(BOOKING_PLAN_VERSION_STORAGE_KEY) || '1', 10);
    } catch {
      return initialSearchParams?.planVersion || 1;
    }
  });

  useEffect(() => {
    if (sessionId) {
      try {
        sessionStorage.setItem(BOOKING_SESSION_STORAGE_KEY, sessionId);
      } catch {
        // ignore storage errors
      }
    }
  }, [sessionId]);

  useEffect(() => {
    if (planVersion) {
      try {
        sessionStorage.setItem(BOOKING_PLAN_VERSION_STORAGE_KEY, String(planVersion));
      } catch {
        // ignore storage errors
      }
    }
  }, [planVersion]);

  // Booking Flow State
  const [tripRequest, setTripRequest] = useState(() => initialSearchParams?.request || null);
  const [availableOptions, setAvailableOptions] = useState(() => initialSearchParams?.options || []);
  const [selectedOption, setSelectedOption] = useState(() => initialSearchParams?.selected_option || (initialSearchParams?.options && initialSearchParams.options.length > 0 ? initialSearchParams.options[0] : null));
  const [transportCategoryFilter, setTransportCategoryFilter] = useState('All');
  const [budgetEvaluation, setBudgetEvaluation] = useState(() => initialSearchParams?.budget_evaluation || null);

  // Flexible Service Preferences & Pilgrims State (Phase 8.8.54A)
  const [includeHotel, setIncludeHotel] = useState(() => {
    if (initialSearchParams?.hotelSelected !== undefined) return initialSearchParams.hotelSelected;
    if (initialSearchParams?.hotel_selected !== undefined) return initialSearchParams.hotel_selected;
    if (initialSearchParams?.booking_handoff?.hotel_selected !== undefined) return initialSearchParams.booking_handoff.hotel_selected;
    return true;
  });
  const [includeTransport, setIncludeTransport] = useState(() => {
    if (initialSearchParams?.transportSelected !== undefined) return initialSearchParams.transportSelected;
    if (initialSearchParams?.transport_selected !== undefined) return initialSearchParams.transport_selected;
    if (initialSearchParams?.booking_handoff?.transport_selected !== undefined) return initialSearchParams.booking_handoff.transport_selected;
    return true;
  });
  const [ownVehicle, setOwnVehicle] = useState(() => {
    if (initialSearchParams?.ownVehicle !== undefined) return initialSearchParams.ownVehicle;
    if (initialSearchParams?.own_vehicle !== undefined) return initialSearchParams.own_vehicle;
    if (initialSearchParams?.booking_handoff?.own_vehicle !== undefined) return initialSearchParams.booking_handoff.own_vehicle;
    return false;
  });

  const initialPaxCount = Math.max(1, parseInt(initialSearchParams?.request?.pax || initialSearchParams?.pax || 2, 10));
  const [pilgrims, setPilgrims] = useState(() => {
    if (Array.isArray(initialSearchParams?.pilgrims) && initialSearchParams.pilgrims.length > 0) {
      return initialSearchParams.pilgrims;
    }
    if (Array.isArray(initialSearchParams?.booking_handoff?.pilgrims) && initialSearchParams.booking_handoff.pilgrims.length > 0) {
      return initialSearchParams.booking_handoff.pilgrims;
    }
    const primaryName = initialSearchParams?.booking_handoff?.primary_contact?.name || activeUser?.name || '';
    const primaryAge = initialSearchParams?.booking_handoff?.primary_contact?.age || '';
    const list = [{ full_name: primaryName, age: primaryAge ? String(primaryAge) : '', gender: 'Male' }];
    while (list.length < initialPaxCount) {
      list.push({ full_name: '', age: '', gender: 'Male' });
    }
    return list;
  });

  const [primaryContact, setPrimaryContact] = useState(() => {
    return initialSearchParams?.primary_contact || initialSearchParams?.booking_handoff?.primary_contact || {
      name: activeUser?.name || '',
      email: activeUser?.email || '',
      phone: activeUser?.phone || '',
    };
  });

  const [prefilledFields, setPrefilledFields] = useState(() => {
    const raw = initialSearchParams?.prefilled_fields || initialSearchParams?.prefilledFields || initialSearchParams?.booking_handoff?.prefilled_fields || [];
    return new Set(Array.isArray(raw) ? raw : []);
  });
  const [fieldSources, setFieldSources] = useState(() => (
    initialSearchParams?.fieldSources || initialSearchParams?.field_sources || initialSearchParams?.booking_handoff?.field_sources || {}
  ));
  const [missingHandoffFields, setMissingHandoffFields] = useState(() => (
    initialSearchParams?.missingFields || initialSearchParams?.missing_fields || initialSearchParams?.booking_handoff?.missing_fields || []
  ));
  const [handoffAmbiguities, setHandoffAmbiguities] = useState(() => (
    initialSearchParams?.ambiguities || initialSearchParams?.booking_handoff?.ambiguities || []
  ));

  // Accommodation State
  const [hotels, setHotels] = useState([]);
  const [selectedHotel, setSelectedHotel] = useState(() => initialSearchParams?.hotel || null);
  const [hotelCategoryFilter, setHotelCategoryFilter] = useState('All');

  // Sightseeing State (All 29 destinations)
  const [allPlaces, setAllPlaces] = useState([]);
  const [selectedPlaces, setSelectedPlaces] = useState([]);
  const [sightseeingChoice, setSightseeingChoice] = useState(() => initialSearchParams?.sightseeing_choice || null);

  // Itinerary State & Feasibility Tracking
  const [itineraryDays, setItineraryDays] = useState(() => initialSearchParams?.itinerary || []);
  const [feasiblePlaces, setFeasiblePlaces] = useState(() => initialSearchParams?.feasible_places || []);
  const [infeasiblePlaces, setInfeasiblePlaces] = useState(() => initialSearchParams?.infeasible_places || []);

  // Confirmation State
  const [confirmationData, setConfirmationData] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const [planRevisionNotice, setPlanRevisionNotice] = useState('');
  const [resumableDraftNotice, setResumableDraftNotice] = useState(null);
  const bookingCompletedRef = React.useRef(false);
  const skipNextWebDraftSaveRef = React.useRef(false);
  const lastOwnerScopeRef = React.useRef(activeUser?.user_id || activeUser?.email || 'guest');
  const dateRequeryInFlightRef = React.useRef(false);

  const deriveHotelNights = (reqObj = tripRequest) => {
    if (reqObj?.hotel_nights !== undefined && reqObj?.hotel_nights !== null && reqObj?.hotel_nights !== '') {
      const explicitNights = parseInt(reqObj.hotel_nights, 10);
      if (Number.isFinite(explicitNights) && explicitNights >= 0) {
        return explicitNights;
      }
    }
    const days = parseInt(reqObj?.duration_days ?? reqObj?.duration, 10);
    return Math.max(1, (Number.isFinite(days) && days > 0 ? days : 4) - 1);
  };

  const loadSightseeing = async () => {
    try {
      const data = await getSightseeing();
      if (data && data.places) {
        setAllPlaces(data.places);
      }
    } catch (err) {
      console.error('Failed to fetch sightseeing destinations:', err);
    }
  };

  const handleSearch = async (params, { bypassAiAck = false, overrideSessionId = null } = {}) => {
    if (nonKatraHandoff?.destination) {
      setErrorMsg(
        `Guided Booking currently supports Shri Mata Vaishno Devi pilgrimages to Katra only. Click "Continue with Katra Pilgrimage" or open Transport Search for ${nonKatraHandoff.destination}.`
      );
      return;
    }

    const consentGuestSid = !activeUser ? (getActiveGuestSessionId() || null) : null;
    const expectedScope = buildAiConsentScope({
      user: activeUser,
      sessionId: consentGuestSid,
    });
    const bookingSessionId = overrideSessionId || sessionId || null;
    if (!bypassAiAck && !hasAcceptedCurrentAiDisclosure(expectedScope)) {
      setPendingAiBookingAction({ kind: 'search', params });
      setAiDisclosureError('');
      setAiDisclosureChecked(false);
      setShowAiDisclosureModal(true);
      return;
    }

    setLoading(true);
    setErrorMsg('');
    setPlanRevisionNotice('');

    if (params.hotelSelected !== undefined) setIncludeHotel(params.hotelSelected);
    if (params.transportSelected !== undefined) setIncludeTransport(params.transportSelected);
    if (params.ownVehicle !== undefined) setOwnVehicle(params.ownVehicle);
    if (Array.isArray(params.pilgrims) && params.pilgrims.length > 0) setPilgrims(params.pilgrims);
    if (params.primaryContact) setPrimaryContact(params.primaryContact);

    try {
      const searchPayload = bookingSessionId
        ? { message: params.queryText, session_id: bookingSessionId }
        : params.queryText;
      const result = await searchYatra(searchPayload);
      const req = {
        origin: params.origin || (result.request?.origin || ''),
        pax: params.pax || 2,
        start_date: params.startDate || getLocalTodayIsoDate(),
        mode: params.mode || 'any',
        category: params.category || 'Normal Darshan',
        duration_days: params.duration || 4,
        total_budget: params.total_budget || null,
        budget_type: params.budget_type || 'total',
        budget_per_person: params.budget_per_person || null,
        travel_style: params.travel_style || 'balanced',
        accommodation_preference: params.accommodation_preference || 'Standard',
        sightseeing_choice: params.sightseeing_choice || 'recommend',
        hotel_selected: params.hotelSelected !== undefined ? params.hotelSelected : includeHotel,
        transport_selected: params.transportSelected !== undefined ? params.transportSelected : includeTransport,
        own_vehicle: params.ownVehicle !== undefined ? params.ownVehicle : ownVehicle,
        pilgrims: params.pilgrims || pilgrims,
        primary_contact: params.primaryContact || primaryContact,
        ...result.request,
        destination: KATRA_FIXED_DESTINATION,
        hotel_nights: params.hotelNights ?? result.request?.hotel_nights ?? tripRequest?.hotel_nights ?? null,
      };
      setTripRequest(req);

      if (result.status === 'NO_AVAILABILITY' || result.plan?.status === 'NO_AVAILABILITY') {
        const msg = result.reply || result.plan?.message || `Direct transport availability from ${req.origin} is not present in the current prototype dataset.`;
        setErrorMsg(msg);
        setAvailableOptions([]);
        setSelectedOption(null);
        setSelectedHotel(null);
        return;
      }

      if (result.status === 'NO_COMBINATION' || result.plan?.status === 'NO_COMBINATION') {
        const msg = result.reply || result.plan?.message || 'Found travel options and darshan slots separately, but no timing-safe combination exists.';
        setErrorMsg(msg);
        setAvailableOptions([]);
        setSelectedOption(null);
        setSelectedHotel(null);
        return;
      }

      const plan = result.plan || {};
      const options = plan.options || [];

      if (result.session_id) {
        setSessionId(result.session_id);
      }
      if (result.plan_version) {
        setPlanVersion(result.plan_version);
      }

      if (plan.itinerary) {
        setItineraryDays(plan.itinerary);
      }

      // Refresh feasibility state to prevent stale advisories across search/replanning
      const feasible = result.feasible_places || plan.feasible_places || [];
      const infeasible = result.infeasible_places || plan.infeasible_places || [];
      setFeasiblePlaces(feasible);
      setInfeasiblePlaces(infeasible);
      if (req.sightseeing_choice) {
        setSightseeingChoice(req.sightseeing_choice);
      }

      const budgetEval = result.budget_evaluation || plan.budget_evaluation || null;
      setBudgetEvaluation(budgetEval);

      if (options.length > 0) {
        setAvailableOptions(options);
        const topOption = plan.selected_option || options[0];
        setSelectedOption(topOption);
        setSelectedHotel(plan.hotel || null);
        setCurrentStep(2); // Consolidated "Your Recommended Yatra" Page
      } else {
        setErrorMsg(plan.message || 'No direct options found for this date. Try another date or departure hub.');
      }
    } catch (err) {
      console.error('Yatra Search Error:', err);
      const consentErr = extractAiConsentRequiredError(err);
      if (consentErr) {
        clearInvalidAiConsentRecord(expectedScope);
        setPendingAiBookingAction({ kind: 'search', params });
        setAiDisclosureError('');
        setAiDisclosureChecked(false);
        setShowAiDisclosureModal(true);
        return;
      }
      const isMisconfigured = err?.message && (
        err.message.includes('Production API URL') ||
        err.message.includes('Insecure backend URL') ||
        err.message.includes('Malformed API URL')
      );
      setErrorMsg(isMisconfigured
        ? `Backend Disconnected: ${err.message}`
        : 'Search failed. Please ensure the backend is running.');
    } finally {
      setLoading(false);
    }
  };

  const resetBookingFlowState = ({ clearDraft = true } = {}) => {
    bookingCompletedRef.current = false;
    skipNextWebDraftSaveRef.current = true;
    if (clearDraft) {
      clearWebBookingDraft(activeUser?.user_id || activeUser?.email || null);
    }
    setConfirmationData(null);
    setConfirming(false);
    setErrorMsg('');
    setNonKatraHandoff(null);
    setPlanRevisionNotice('');
    setResumableDraftNotice(null);
    setCurrentStep(1);
    setSessionId(null);
    setPlanVersion(1);
    try {
      sessionStorage.removeItem(BOOKING_SESSION_STORAGE_KEY);
      sessionStorage.removeItem(BOOKING_PLAN_VERSION_STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
    setAvailableOptions([]);
    setSelectedOption(null);
    setTransportCategoryFilter('All');
    setSelectedHotel(null);
    setSelectedPlaces([]);
    setSightseeingChoice(null);
    setItineraryDays([]);
    setFeasiblePlaces([]);
    setInfeasiblePlaces([]);
    setBudgetEvaluation(null);
    setIncludeHotel(true);
    setIncludeTransport(true);
    setOwnVehicle(false);
    setTripRequest(null);
    setPilgrims([
      { full_name: activeUser?.name || '', age: '', gender: 'Male' },
      { full_name: '', age: '', gender: 'Male' },
    ]);
    setPrimaryContact({
      name: activeUser?.name || '',
      email: activeUser?.email || '',
      phone: activeUser?.phone || '',
    });
    setPrefilledFields(new Set());
    setFieldSources({});
    setMissingHandoffFields([]);
    setHandoffAmbiguities([]);
  };

  const applyNavPayload = (payload) => {
    if (!payload) return;
    bookingCompletedRef.current = false;
    setConfirmationData(null);
    setResumableDraftNotice(null);
    const norm = normalizeChatBookingHandoff(payload);
    const rawIncomingDest = extractRawIncomingDest(payload);
    const incomingNonKatra = rawIncomingDest && !isKatraPilgrimageDestination(rawIncomingDest);

    if (incomingNonKatra) {
      setNonKatraHandoff({
        destination: rawIncomingDest,
        origin: norm.origin || '',
      });
      setPlanningMode('form');
      setCurrentStep(1);
    } else {
      setNonKatraHandoff(null);
      if (payload.planningMode) {
        setPlanningMode(payload.planningMode);
      } else if (payload.sessionId || norm.request || norm.itinerary || norm.options || payload.queryText || norm.selectedTransport) {
        setPlanningMode('form');
      }
    }
    if (norm.sessionId) {
      setSessionId(norm.sessionId);
    }
    if (norm.planVersion) {
      setPlanVersion(norm.planVersion);
    }
    if (!incomingNonKatra && norm.itinerary) {
      setItineraryDays(norm.itinerary);
    }
    if (!incomingNonKatra && payload.feasible_places) {
      setFeasiblePlaces(payload.feasible_places);
    }
    if (!incomingNonKatra && payload.infeasible_places) {
      setInfeasiblePlaces(payload.infeasible_places);
    }
    if (norm.sightseeingChoice) {
      setSightseeingChoice(norm.sightseeingChoice);
    }
    if (norm.request) {
      setTripRequest({
        ...norm.request,
        destination: incomingNonKatra ? norm.request.destination : KATRA_FIXED_DESTINATION,
      });
    }
    if (!incomingNonKatra && norm.options && Array.isArray(norm.options) && norm.options.length > 0) {
      setAvailableOptions(norm.options);
      if (norm.selected_option) {
        const matched = norm.options.find((o) => isOptionEqual(o, norm.selected_option));
        setSelectedOption(matched || norm.selected_option);
      } else {
        setSelectedOption(norm.options[0]);
      }
    } else if (!incomingNonKatra && norm.selected_option) {
      setSelectedOption(norm.selected_option);
    } else if (!incomingNonKatra && norm.selectedTransport) {
      const tr = norm.selectedTransport;
      const wrappedOption = tr.transport || tr.flight
        ? tr
        : {
            transport: tr,
            slot: {
              category: tripRequest?.category || 'Normal Darshan',
              slot_date: norm.startDate || tripRequest?.start_date || getLocalTodayIsoDate(),
              price: 0,
            },
            total_price: Number(tr.pricePerPerson || 0) * Math.max(1, parseInt(norm.pax || tripRequest?.pax || pilgrims.length || 1, 10)),
          };
      setSelectedOption(wrappedOption);
      if (availableOptions.length === 0) {
        setAvailableOptions([wrappedOption]);
      }
      if (tr.originCity || tr.origin) {
        setTripRequest((prev) => ({
          ...(prev || {}),
          origin: tr.originCity || tr.origin,
          destination: KATRA_FIXED_DESTINATION,
        }));
      }
    }
    if (!incomingNonKatra && norm.selectedHotel) {
      setSelectedHotel(norm.selectedHotel);
    }
    if (!incomingNonKatra && norm.budget_evaluation) {
      setBudgetEvaluation(norm.budget_evaluation);
    }
    setIncludeHotel(norm.hotelSelected);
    setIncludeTransport(norm.transportSelected);
    setOwnVehicle(norm.ownVehicle);

    if (Array.isArray(norm.pilgrims) && norm.pilgrims.length > 0) {
      setPilgrims(norm.pilgrims);
    } else if (norm.pax && norm.pax > 0) {
      const sized = [];
      for (let i = 0; i < norm.pax; i++) {
        sized.push({ full_name: i === 0 ? (norm.primaryContact?.name || '') : '', age: '', gender: 'Male' });
      }
      setPilgrims(sized);
    }
    if (norm.primaryContact && (norm.primaryContact.name || norm.primaryContact.email || norm.primaryContact.phone)) {
      setPrimaryContact(norm.primaryContact);
    }
    setPrefilledFields(new Set(norm.prefilledFields || []));
    setFieldSources(norm.fieldSources || {});
    setMissingHandoffFields(norm.missingFields || []);
    setHandoffAmbiguities(norm.ambiguities || []);

    if (incomingNonKatra) {
      setCurrentStep(1);
    } else if (payload.step) {
      setCurrentStep(payload.step);
    } else if (!norm.clarificationRequired && norm.origin && norm.startDate && ((norm.options && norm.options.length > 0) || (norm.itinerary && norm.itinerary.length > 0))) {
      setCurrentStep(2);
    }
  };

  const [prevSearchParams, setPrevSearchParams] = useState(initialSearchParams);

  useEffect(() => {
    if (initialSearchParams !== prevSearchParams) {
      setPrevSearchParams(initialSearchParams);
      if (initialSearchParams) {
        applyNavPayload(initialSearchParams);
      }
    }
  }, [initialSearchParams]);

  // Restore scoped incomplete draft on mount / account swap when no explicit handoff params exist
  useEffect(() => {
    const scopeKey = activeUser?.user_id || activeUser?.email || null;
    const ownerChanged = lastOwnerScopeRef.current !== (scopeKey || 'guest');
    if (ownerChanged) {
      lastOwnerScopeRef.current = scopeKey || 'guest';
      skipNextWebDraftSaveRef.current = true;
      setConfirmationData(null);
      bookingCompletedRef.current = false;
    }

    const hasExplicitHandoff = Boolean(
      initialSearchParams?.queryText ||
      initialSearchParams?.sessionId ||
      initialSearchParams?.itinerary ||
      initialSearchParams?.options ||
      initialSearchParams?.handoffId
    );
    if (hasExplicitHandoff) return;

    const draft = getWebBookingDraft(scopeKey);
    if (draft) {
      skipNextWebDraftSaveRef.current = true;
      const draftRawDest = String(draft.tripRequest?.destination || '').trim();
      const draftNonKatra = draftRawDest && !isKatraPilgrimageDestination(draftRawDest);
      if (draft.sessionId && !initialSearchParams?.sessionId) {
        setSessionId(draft.sessionId);
      }
      if (draft.planningMode) setPlanningMode(draft.planningMode);
      if (draft.tripRequest) {
        setTripRequest(draftNonKatra ? draft.tripRequest : { ...draft.tripRequest, destination: KATRA_FIXED_DESTINATION });
      }
      if (draftNonKatra) {
        setNonKatraHandoff({ destination: draftRawDest, origin: draft.tripRequest?.origin || '' });
        setCurrentStep(1);
      } else {
        if (draft.selectedOption) setSelectedOption(draft.selectedOption);
        if (Array.isArray(draft.availableOptions)) setAvailableOptions(draft.availableOptions);
        if (draft.selectedHotel) setSelectedHotel(draft.selectedHotel);
        if (Array.isArray(draft.itineraryDays)) setItineraryDays(draft.itineraryDays);
        if (draft.currentStep && Number(draft.currentStep) > 1 && Number(draft.currentStep) < 4) {
          setCurrentStep(draft.currentStep);
        }
      }
      if (Array.isArray(draft.pilgrims) && draft.pilgrims.length > 0) setPilgrims(draft.pilgrims);
      if (draft.primaryContact) setPrimaryContact(draft.primaryContact);
      if (draft.includeHotel !== undefined) setIncludeHotel(Boolean(draft.includeHotel));
      if (draft.includeTransport !== undefined) setIncludeTransport(Boolean(draft.includeTransport));
      if (draft.ownVehicle !== undefined) setOwnVehicle(Boolean(draft.ownVehicle));
      const draftCheck = evaluateDraftTravelDate(draft.tripRequest?.start_date);
      if (draftCheck.isStalePast) {
        setPlanRevisionNotice(draftCheck.notice);
      }
      setResumableDraftNotice({
        origin: draft.tripRequest?.origin || 'Not set',
        pax: draft.tripRequest?.pax || draft.pilgrims?.length || 1,
        step: draft.currentStep || 1,
        isStaleDate: draftCheck.isStalePast,
        staleDate: draftCheck.isStalePast ? draftCheck.date : null,
      });
    } else if (ownerChanged) {
      setResumableDraftNotice(null);
    }
  }, [activeUser?.user_id, activeUser?.email]);

  // Auto-save incomplete Web booking draft scoped strictly to current identity
  useEffect(() => {
    if (skipNextWebDraftSaveRef.current) {
      skipNextWebDraftSaveRef.current = false;
      return;
    }
    if (bookingCompletedRef.current || confirmationData || currentStep === 4 || currentStep === 7 || currentStep === 'confirmation') {
      return;
    }
    if (!planningMode) return;
    const scopeKey = activeUser?.user_id || activeUser?.email || null;
    saveWebBookingDraft(
      {
        sessionId: sessionId || null,
        planningMode,
        currentStep,
        tripRequest,
        selectedOption,
        availableOptions,
        selectedHotel,
        pilgrims,
        primaryContact,
        includeHotel,
        includeTransport,
        ownVehicle,
        itineraryDays,
      },
      scopeKey
    );
  }, [
    planningMode,
    currentStep,
    tripRequest,
    selectedOption,
    availableOptions,
    selectedHotel,
    pilgrims,
    primaryContact,
    includeHotel,
    includeTransport,
    ownVehicle,
    itineraryDays,
    confirmationData,
    activeUser?.user_id,
    activeUser?.email,
  ]);

  // Auto-search or initialize if parameters provided
  useEffect(() => {
    let isCancelled = false;
    if (initialSearchParams?.queryText) {
      const timer = setTimeout(() => {
        handleSearch(initialSearchParams);
      }, 0);
      return () => clearTimeout(timer);
    } else {
      getSightseeing()
        .then((data) => {
          if (!isCancelled && data && data.places) {
            setAllPlaces(data.places);
          }
        })
        .catch((err) => {
          if (!isCancelled) {
            console.error('Failed to fetch sightseeing destinations:', err);
          }
        });
      return () => {
        isCancelled = true;
      };
    }
  }, [initialSearchParams]);

  const handleChatTripUpdated = (data) => {
    if (!data) return;
    if (data.session_id) setSessionId(data.session_id);
    if (data.plan_version) setPlanVersion(data.plan_version);

    if (data.request) {
      setTripRequest((prev) => ({ ...prev, ...data.request }));
      if (data.request.sightseeing_places && Array.isArray(data.request.sightseeing_places)) {
        const placeObjs = data.request.sightseeing_places.map((p) => {
          if (typeof p === 'object' && p.name) return p;
          const matched = allPlaces.find((ap) => ap.name.toLowerCase() === String(p).toLowerCase());
          return matched || { name: String(p) };
        });
        setSelectedPlaces(placeObjs);
      }
      if (data.request.sightseeing_choice) {
        setSightseeingChoice(data.request.sightseeing_choice);
      }
    }

    if (data.itinerary) {
      setItineraryDays(data.itinerary);
    }
    if (data.feasible_places) {
      setFeasiblePlaces(data.feasible_places);
    }
    if (data.infeasible_places) {
      setInfeasiblePlaces(data.infeasible_places);
    }

    const opts = data.plan?.options || data.pending_options || [];
    if (opts.length > 0) {
      setAvailableOptions(opts);
      if (!selectedOption) setSelectedOption(opts[0]);
    }
  };

  const handleSwitchMode = (targetMode) => {
    setErrorMsg('');
    if (targetMode === 'chat') {
      setPlanningMode('chat');
    } else if (targetMode === 'form') {
      setPlanningMode('form');
      if (!currentStep || currentStep === 1) {
        if ((availableOptions && availableOptions.length > 0) || (itineraryDays && itineraryDays.length > 0)) {
          setCurrentStep(2);
        } else {
          setCurrentStep(1);
        }
      }
    } else {
      setPlanningMode(null);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Step 2 -> Step 3: Load Hotels
  const handleProceedToHotels = async () => {
    if (!selectedOption) {
      setErrorMsg('Please select a travel & darshan option to proceed.');
      return;
    }
    setLoading(true);
    setErrorMsg('');
    try {
      const checkIn = tripRequest?.start_date || getLocalTodayIsoDate();
      const data = await getAccommodation({
        check_in_date: checkIn,
        category: null,
      });

      const remoteList = Array.isArray(data?.hotels) ? data.hotels : [];
      const mergedList = remoteList.length > 0
        ? mergeAccommodationsCatalog(remoteList, CURATED_KATRA_ACCOMMODATIONS)
        : CURATED_KATRA_ACCOMMODATIONS;
      setHotels(mergedList);
      if (mergedList.length > 0 && !selectedHotel) {
        setSelectedHotel(mergedList[0]); // default select first only if none selected
      }
      setCurrentStep('edit-accommodation'); // Move to Accommodation
    } catch (err) {
      console.error('Hotel fetch error:', err);
      setHotels(CURATED_KATRA_ACCOMMODATIONS);
      if (CURATED_KATRA_ACCOMMODATIONS.length > 0 && !selectedHotel) {
        setSelectedHotel(CURATED_KATRA_ACCOMMODATIONS[0]);
      }
      setErrorMsg('Live hotel sync unavailable; showing verified curated accommodation catalog.');
      setCurrentStep('edit-accommodation');
    } finally {
      setLoading(false);
    }
  };


  // Step 4 -> Step 5: Build Itinerary
  const handleGenerateItinerary = async () => {
    const placeNames = selectedPlaces.map((p) => (typeof p === 'object' && p.name ? p.name : String(p)));
    const choice = placeNames.length > 0 ? 'selected' : (sightseeingChoice || 'later');

    if (!selectedOption) {
      if (availableOptions && availableOptions.length > 0) {
        setSelectedOption(availableOptions[0]);
      } else {
        setCurrentStep(1);
        setErrorMsg('Destinations selected! Please confirm your travel dates and departure city to generate your full itinerary.');
        return;
      }
    }

    setLoading(true);
    setErrorMsg('');
    try {
      const data = await generateItinerary({
        option: selectedOption || availableOptions[0],
        hotel: selectedHotel,
        hotel_nights: deriveHotelNights(tripRequest),
        sightseeing_places: placeNames,
        request: {
          ...tripRequest,
          sightseeing_places: placeNames,
          sightseeing_choice: choice,
        },
      });

      if (data && data.itinerary) {
        setItineraryDays(data.itinerary);
        // Refresh feasibility metadata to ensure no stale data from prior plans
        setFeasiblePlaces(Array.isArray(data.feasible_places) ? data.feasible_places : []);
        setInfeasiblePlaces(Array.isArray(data.infeasible_places) ? data.infeasible_places : []);
        setSightseeingChoice(choice);
        triggerPlanRevision('sightseeing destinations');
        setCurrentStep(2);
      } else {
        setErrorMsg('Itinerary generation returned empty plan.');
      }
    } catch (err) {
      console.error('Itinerary error:', err);
      setErrorMsg('Failed to generate customized itinerary.');
    } finally {
      setLoading(false);
    }
  };

  // Step 4: Handle "Choose Later" for Sightseeing
  const handleChooseLater = async () => {
    setSelectedPlaces([]);
    setSightseeingChoice('later');
    setFeasiblePlaces([]);
    setInfeasiblePlaces([]);
    setLoading(true);
    setErrorMsg('');
    try {
      const data = await generateItinerary({
        option: selectedOption,
        hotel: selectedHotel,
        hotel_nights: deriveHotelNights(tripRequest),
        sightseeing_places: [],
        request: {
          ...tripRequest,
          sightseeing_choice: 'later',
        },
      });

      if (data && data.itinerary) {
        setItineraryDays(data.itinerary);
        setFeasiblePlaces(Array.isArray(data.feasible_places) ? data.feasible_places : []);
        setInfeasiblePlaces(Array.isArray(data.infeasible_places) ? data.infeasible_places : []);
        triggerPlanRevision('sightseeing set to later');
        setCurrentStep(2);
      } else {
        setErrorMsg('Itinerary generation returned empty plan.');
      }
    } catch (err) {
      console.error('Itinerary error:', err);
      setErrorMsg('Failed to generate customized itinerary.');
    } finally {
      setLoading(false);
    }
  };

  // Step 6: Confirm Booking
  const handleConfirmBooking = async (authorized) => {
    if (!authorized) {
      setErrorMsg('Human authorization is required to proceed with booking.');
      return;
    }

    // Compulsory Authentication Gate (Requirement 6)
    if (!activeUser) {
      if (propOnRequireAuth) {
        propOnRequireAuth();
      } else {
        setShowAuthModal(true);
      }
      return;
    }

    setConfirming(true);
    setErrorMsg('');
    try {
      if (sessionId) {
        await authorizePlan({
          session_id: sessionId,
          plan_version: planVersion || 1,
        });
      }

      const userName = activeUser.name || activeUser.email || activeUser.phone || 'Verified Devotee';
      if (!pilgrims || pilgrims.length === 0) {
        setErrorMsg('Please enter pilgrim details before confirming.');
        setConfirming(false);
        return;
      }
      const formattedPilgrims = [];
      for (let i = 0; i < pilgrims.length; i++) {
        const p = pilgrims[i];
        const cleanName = (p.full_name || '').trim();
        const ageNum = parseInt(p.age, 10);
        if (!cleanName || isNaN(ageNum) || ageNum < 1 || ageNum > 125) {
          setErrorMsg(`Please enter a valid full name and age (1-125) for Pilgrim ${i + 1} before confirming.`);
          setConfirming(false);
          return;
        }
        formattedPilgrims.push({
          full_name: cleanName,
          age: ageNum,
          gender: p.gender || 'Male',
        });
      }

      const hasMinorPilgrim = formattedPilgrims.some((p) => Number(p.age) < 18);
      const hasAdultPilgrim = formattedPilgrims.some((p) => Number(p.age) >= 18);
      if (hasMinorPilgrim && !hasAdultPilgrim) {
        setErrorMsg('Under-18 unaccompanied bookings are restricted. Please include at least one adult pilgrim (18+).');
        setConfirming(false);
        return;
      }

      const data = await confirmBooking({
        option: selectedOption,
        pax: tripRequest?.pax || formattedPilgrims.length || 1,
        user_name: userName,
        hotel: selectedHotel,
        hotel_nights: deriveHotelNights(tripRequest),
        sightseeing_places: selectedPlaces.map((p) => p.name),
        human_authorized: true,
        session_id: sessionId,
        plan_version: planVersion || 1,
        pilgrims: formattedPilgrims,
        minor_guardian_acknowledged: hasMinorPilgrim ? hasAdultPilgrim : undefined,
        primary_contact: primaryContact,
        hotel_selected: includeHotel,
        transport_selected: includeTransport,
        own_vehicle: ownVehicle,
        start_date: selectedOption?.slot?.slot_date || tripRequest?.start_date,
        return_date: tripRequest?.return_date,
        duration: tripRequest?.duration_days,
        budget: tripRequest?.total_budget,
      });

      if (data && data.status === 'success') {
        bookingCompletedRef.current = true;
        skipNextWebDraftSaveRef.current = true;
        clearWebBookingDraft(activeUser?.user_id || activeUser?.email || null);
        setResumableDraftNotice(null);
        setConfirmationData(data);
        setCurrentStep(7);
        // Persist booking to authenticated user account (Requirement 7)
        if (data.booking_id) {
          try {
            await saveBooking({
              booking_id: data.booking_id,
              pax_count: tripRequest?.pax || formattedPilgrims.length || 1,
              slot_date: selectedOption?.slot?.slot_date || tripRequest?.start_date || getLocalTodayIsoDate(),
              category: selectedOption?.slot?.category || 'Normal Darshan',
              slot_time: selectedOption?.slot?.slot_time || 'Morning (06:00)',
              transport_mode: ownVehicle ? 'Own Vehicle' : (!includeTransport ? 'Self-arranged' : (selectedOption?.transport?.mode || 'Train')),
              transport_info: ownVehicle ? 'Personal Vehicle / Car' : (!includeTransport ? 'Self-arranged Transport' : (selectedOption?.transport?.name || 'Express Service')),
              hotel_name: includeHotel && selectedHotel?.name ? selectedHotel.name : 'Accommodation not selected',
              total_price: data.total_price || selectedOption?.total_price || 0,
              session_id: sessionId,
              plan_version: planVersion || 1,
              pilgrims: formattedPilgrims,
              minor_guardian_acknowledged: hasMinorPilgrim ? hasAdultPilgrim : undefined,
              primary_contact: primaryContact,
              hotel_selected: includeHotel,
              transport_selected: includeTransport,
              own_vehicle: ownVehicle,
              start_date: selectedOption?.slot?.slot_date || tripRequest?.start_date,
              return_date: tripRequest?.return_date,
              duration: tripRequest?.duration_days,
              receipt: {
                ...(data.receipt || {}),
                origin: tripRequest?.origin || '',
                destination: KATRA_FIXED_DESTINATION,
                itinerary: itineraryDays && itineraryDays.length > 0 ? { days: itineraryDays } : undefined,
              },
            });
          } catch (e) {
            console.warn('Booking persistence warning:', e);
          }
        }
      } else {
        setErrorMsg(data.message || 'Booking confirmation returned error.');
      }
    } catch (err) {
      console.error('Confirmation error:', err);
      setErrorMsg('Booking confirmation failed. Please check backend connection.');
    } finally {
      setConfirming(false);
    }
  };


  const triggerPlanRevision = (reason) => {
    setPlanVersion((prev) => {
      const nextVer = prev + 1;
      setPlanRevisionNotice(`Trip ${reason} updated (Plan Revision #${nextVer}). Prior authorization has been reset. Please review your updated plan.`);
      return nextVer;
    });
  };

  const handleSelectOption = (opt) => {
    if (!isOptionEqual(selectedOption, opt)) {
      setSelectedOption(opt);
      triggerPlanRevision('transport option');
    }
  };

  const handleSelectHotel = (h) => {
    if (selectedHotel?.name !== h.name) {
      setSelectedHotel(h);
      triggerPlanRevision('accommodation');
    }
  };

  const handleDatesChanged = async ({ startDate, endDate, durationDays, impact, bypassAiAck = false, overrideSessionId = null }) => {
    if (!impact?.changed || dateRequeryInFlightRef.current) return;

    const updatedReq = {
      ...(tripRequest || {}),
      start_date: startDate || tripRequest?.start_date,
      end_date: endDate || tripRequest?.end_date,
      duration_days: durationDays || tripRequest?.duration_days || 4,
    };
    setTripRequest(updatedReq);

    if (impact.scheduleInvalidated) {
      setSelectedOption((prev) =>
        prev
          ? {
              ...prev,
              slot: prev.slot ? { ...prev.slot, slot_date: startDate } : prev.slot,
            }
          : null
      );
      setPlanRevisionNotice(impact.notice);
    } else if (impact.notice) {
      setPlanRevisionNotice(impact.notice);
    }

    if (!impact.shouldRequery || !updatedReq.origin) {
      return;
    }

    const consentGuestSid = !activeUser ? (getActiveGuestSessionId() || null) : null;
    const expectedScope = buildAiConsentScope({
      user: activeUser,
      sessionId: consentGuestSid,
    });
    const bookingSessionId = overrideSessionId || sessionId || null;
    if (!bypassAiAck && !hasAcceptedCurrentAiDisclosure(expectedScope)) {
      setPendingAiBookingAction({
        kind: 'dateRequery',
        args: { startDate, endDate, durationDays, impact },
      });
      setAiDisclosureError('');
      setAiDisclosureChecked(false);
      setShowAiDisclosureModal(true);
      return;
    }

    dateRequeryInFlightRef.current = true;
    setLoading(true);
    try {
      const dur = updatedReq.duration_days || 4;
      const paxCount = updatedReq.pax || pilgrims.length || 2;
      const queryText = `Plan a ${dur} day Vaishno Devi trip from ${updatedReq.origin} for ${paxCount} people starting on ${startDate}`;
      const result = await searchYatra(bookingSessionId ? { message: queryText, session_id: bookingSessionId } : queryText);
      const nextPlan = result?.plan || {};
      const nextOpts = Array.isArray(nextPlan.options) ? nextPlan.options : [];
      if (nextOpts.length > 0) {
        setAvailableOptions(nextOpts);
        setSelectedOption(nextPlan.selected_option || nextOpts[0]);
      } else if (impact.scheduleInvalidated) {
        setAvailableOptions([]);
        setSelectedOption(null);
      }
      if (Array.isArray(nextPlan.itinerary) && nextPlan.itinerary.length > 0) {
        setItineraryDays(nextPlan.itinerary);
      }
      if (result?.session_id && result.session_id !== sessionId) {
        setSessionId(result.session_id);
      }
      if (result?.plan_version) {
        setPlanVersion(result.plan_version);
      }
      setPlanRevisionNotice(
        nextOpts.length > 0
          ? `Schedules refreshed for ${startDate} (${dur} days). Please review your selected transport and Darshan guidance.`
          : `Date updated to ${startDate}. Please select a valid transport schedule for your new travel date.`
      );
    } catch (dateErr) {
      if (extractAiConsentRequiredError(dateErr)) {
        clearInvalidAiConsentRecord(expectedScope);
        setPendingAiBookingAction({
          kind: 'dateRequery',
          args: { startDate, endDate, durationDays, impact },
        });
        setAiDisclosureError('');
        setAiDisclosureChecked(false);
        setShowAiDisclosureModal(true);
        return;
      }
      if (impact.scheduleInvalidated) {
        setSelectedOption(null);
      }
      setPlanRevisionNotice(
        `Date changed to ${startDate}. Live schedule refresh failed — please review or re-select transport before proceeding.`
      );
    } finally {
      dateRequeryInFlightRef.current = false;
      setLoading(false);
    }
  };


  const handleSkipSightseeing = async () => {
    setSelectedPlaces([]);
    setSightseeingChoice('skipped');
    setFeasiblePlaces([]);
    setInfeasiblePlaces([]);
    triggerPlanRevision('sightseeing skipped');
    setLoading(true);
    setErrorMsg('');
    try {
      const activeOpt = selectedOption || availableOptions[0];
      const data = await generateItinerary({
        option: activeOpt,
        hotel: selectedHotel,
        hotel_nights: deriveHotelNights(tripRequest),
        sightseeing_places: [],
        request: {
          ...tripRequest,
          sightseeing_places: [],
          sightseeing_choice: 'skipped',
        },
      });
      if (data && data.itinerary) {
        setItineraryDays(data.itinerary);
        setFeasiblePlaces([]);
        setInfeasiblePlaces([]);
      }
      setCurrentStep(6);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      console.error('Skip sightseeing error:', err);
      setCurrentStep(6);
    } finally {
      setLoading(false);
    }
  };

  const togglePlaceSelection = (place) => {
    const targetName = typeof place === 'object' && place.name ? place.name : String(place);
    const exists = selectedPlaces.some((p) => {
      const pName = typeof p === 'object' && p.name ? p.name : String(p);
      return pName.toLowerCase() === targetName.toLowerCase();
    });
    if (exists) {
      setSelectedPlaces(selectedPlaces.filter((p) => {
        const pName = typeof p === 'object' && p.name ? p.name : String(p);
        return pName.toLowerCase() !== targetName.toLowerCase();
      }));
    } else {
      setSelectedPlaces([...selectedPlaces, place]);
    }
    triggerPlanRevision('sightseeing destination');
  };

  return (
    <div className="page-container">
      {/* Global Error Notice */}
      {errorMsg && (
        <div style={{
          background: '#FFF4F4',
          border: '1.5px solid #F5C6CB',
          color: '#721C24',
          borderRadius: '12px',
          padding: '12px 18px',
          marginBottom: '1.5rem',
          fontSize: '0.86rem',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <AlertCircle size={16} /> <b>Alert:</b> {errorMsg}
          </div>
          <button
            onClick={() => setErrorMsg('')}
            style={{ background: 'none', border: 'none', fontSize: '1rem', cursor: 'pointer', color: '#721C24', display: 'flex', alignItems: 'center' }}
          >
            <X size={16} />
          </button>
        </div>
      )}

      {/* ========================================================= */}
      {/* CHOICE SCREEN: PLAN WITH FORM vs CHAT WITH AI */}
      {/* ========================================================= */}
      {planningMode === null && (
        <div data-testid="choice-screen" style={{ maxWidth: '960px', margin: '1rem auto 3.5rem' }}>
          <div style={{ textAlign: 'center', marginBottom: '2.5rem' }}>
            <div style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              background: '#FAF5EE',
              border: '1px solid var(--gold-border)',
              borderRadius: '20px',
              padding: '6px 16px',
              fontSize: '0.82rem',
              fontWeight: 600,
              color: 'var(--burgundy)',
              marginBottom: '1rem',
            }}>
              <Compass size={16} /> {t('booking.title', 'Shri Mata Vaishno Devi Yatra Planning')}
            </div>
            <h1 style={{
              fontFamily: 'var(--font-serif)',
              fontSize: '2.3rem',
              fontWeight: 800,
              color: 'var(--burgundy)',
              marginBottom: '0.75rem',
              lineHeight: 1.25,
            }}>
              {t('booking.title', 'Choose How You Wish to Plan Your Yatra')}
            </h1>
            <p style={{
              fontSize: '1rem',
              color: 'var(--text-muted)',
              maxWidth: '650px',
              margin: '0 auto',
              lineHeight: 1.6,
            }}>
              {t('booking.subtitle', 'Personalize your sacred pilgrimage with our intelligent planning system. Choose between a structured, guided form or an interactive conversational AI companion. Both methods synchronize with the same verified transport, darshan slots, Katra stays, and realistic itinerary engine.')}
            </p>
          </div>

          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
            gap: '24px',
            alignItems: 'stretch',
          }}>
            {/* Option 1: Plan with a Form */}
            <div
              data-testid="choice-form-card"
              style={{
                background: 'var(--card-bg, #FFFFFF)',
                border: '1.5px solid var(--gold-border, #E4D5B7)',
                borderRadius: '16px',
                padding: '2.25rem 2rem',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                boxShadow: '0 8px 24px rgba(61, 8, 16, 0.06)',
                transition: 'transform 0.2s ease, box-shadow 0.2s ease',
              }}
            >
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem' }}>
                  <ClipboardList size={36} color="var(--burgundy)" />
                  <span style={{
                    background: '#FAF5EE',
                    border: '1px solid var(--gold-border)',
                    color: 'var(--burgundy)',
                    fontSize: '0.75rem',
                    fontWeight: 700,
                    textTransform: 'uppercase',
                    letterSpacing: '0.5px',
                    padding: '4px 10px',
                    borderRadius: '12px',
                  }}>
                    Structured & Direct
                  </span>
                </div>
                <h2 style={{
                  fontFamily: 'var(--font-serif)',
                  fontSize: '1.55rem',
                  fontWeight: 800,
                  color: 'var(--burgundy)',
                  marginBottom: '0.75rem',
                }}>
                  Plan with a Form
                </h2>
                <p style={{ fontSize: '0.92rem', color: 'var(--text-muted)', lineHeight: 1.6, marginBottom: '1.5rem' }}>
                  A guided, step-by-step intake form to configure your departure city, travel dates, pilgrim count, transport preference, darshan slot, hotel tier, budget, and travel pace.
                </p>

                <ul style={{
                  listStyle: 'none',
                  padding: 0,
                  margin: '0 0 1.75rem 0',
                  fontSize: '0.88rem',
                  color: 'var(--text-dark, #2D3748)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                }}>
                  <li style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <Check size={14} color="#2E7D32" strokeWidth={3} /> Guided step-by-step preference intake
                  </li>
                  <li style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <Check size={14} color="#2E7D32" strokeWidth={3} /> Compare direct train & flight options
                  </li>
                  <li style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <Check size={14} color="#2E7D32" strokeWidth={3} /> Select Katra hotels and sightseeing spots
                  </li>
                  <li style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <Check size={14} color="#2E7D32" strokeWidth={3} /> Clear timeline with feasibility advisories
                  </li>
                </ul>
              </div>

              <button
                data-testid="select-form-btn"
                onClick={() => handleSwitchMode('form')}
                className="btn btn-primary"
                style={{
                  width: '100%',
                  padding: '12px 20px',
                  fontSize: '1rem',
                  fontWeight: 700,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                }}
              >
                <span>Plan with Form</span>
                <ArrowRight size={16} />
              </button>
            </div>

            {/* Option 2: Chat with AI */}
            <div
              data-testid="choice-chat-card"
              style={{
                background: 'var(--card-bg, #FFFFFF)',
                border: '1.5px solid var(--gold-border, #E4D5B7)',
                borderRadius: '16px',
                padding: '2.25rem 2rem',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                boxShadow: '0 8px 24px rgba(61, 8, 16, 0.06)',
                transition: 'transform 0.2s ease, box-shadow 0.2s ease',
              }}
            >
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem' }}>
                  <MessageSquare size={36} color="#166534" />
                  <span style={{
                    background: '#F0FDF4',
                    border: '1px solid #BBF7D0',
                    color: '#166534',
                    fontSize: '0.75rem',
                    fontWeight: 700,
                    textTransform: 'uppercase',
                    letterSpacing: '0.5px',
                    padding: '4px 10px',
                    borderRadius: '12px',
                  }}>
                    Conversational & Flexible
                  </span>
                </div>
                <h2 style={{
                  fontFamily: 'var(--font-serif)',
                  fontSize: '1.55rem',
                  fontWeight: 800,
                  color: 'var(--burgundy)',
                  marginBottom: '0.75rem',
                }}>
                  Chat with AI
                </h2>
                <p style={{ fontSize: '0.92rem', color: 'var(--text-muted)', lineHeight: 1.6, marginBottom: '1.5rem' }}>
                  A conversational AI interface. Describe your pilgrimage vision naturally, ask questions regarding Katra weather, darshan slots, or local sights, and let AI build your plan.
                </p>

                <ul style={{
                  listStyle: 'none',
                  padding: 0,
                  margin: '0 0 1.75rem 0',
                  fontSize: '0.88rem',
                  color: 'var(--text-dark, #2D3748)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                }}>
                  <li style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <Check size={14} color="#2E7D32" strokeWidth={3} /> Natural speech and text conversation
                  </li>
                  <li style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <Check size={14} color="#2E7D32" strokeWidth={3} /> Answers tourism, weather & yatra queries
                  </li>
                  <li style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <Check size={14} color="#2E7D32" strokeWidth={3} /> AI gathers missing details conversationally
                  </li>
                  <li style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <Check size={14} color="#2E7D32" strokeWidth={3} /> Switch back to form with preserved state
                  </li>
                </ul>
              </div>

              <button
                data-testid="select-chat-btn"
                onClick={() => handleSwitchMode('chat')}
                className="btn btn-primary"
                style={{
                  width: '100%',
                  padding: '12px 20px',
                  fontSize: '1rem',
                  fontWeight: 700,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                }}
              >
                <span>Chat with AI</span>
                <ArrowRight size={16} />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* CHAT-BASED PLANNING WORKSPACE */}
      {/* ========================================================= */}
      {planningMode === 'chat' && (
        <div data-testid="chat-planning-workspace" style={{ maxWidth: '980px', margin: '0 auto 3rem' }}>
          {/* Top Mode Switcher Bar */}
          <div
            data-testid="mode-switcher-bar"
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              background: '#FAF5EE',
              border: '1px solid var(--gold-border)',
              borderRadius: '12px',
              padding: '10px 18px',
              marginBottom: '1.25rem',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              <MessageSquare size={18} color="var(--burgundy)" />
              <div>
                <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>Planning Mode: </span>
                <b style={{ color: 'var(--burgundy)', fontSize: '0.9rem' }}>Conversational AI Assistant</b>
                {tripRequest?.origin && (
                  <span style={{ marginLeft: '10px', fontSize: '0.8rem', background: '#FFFFFF', padding: '2px 8px', borderRadius: '8px', border: '1px solid var(--gold-border)', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                    <MapPin size={11} /> {tripRequest.origin} • {tripRequest.pax || 2} Pilgrims • {tripRequest.duration_days || 4} Days
                  </span>
                )}
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <button
                onClick={() => handleSwitchMode(null)}
                className="btn btn-outline"
                style={{ fontSize: '0.8rem', padding: '6px 12px' }}
                title="Change planning method"
              >
                Change Method
              </button>
              <button
                data-testid="switch-to-form-btn"
                onClick={() => handleSwitchMode('form')}
                className="btn btn-primary"
                style={{ fontSize: '0.82rem', padding: '6px 14px', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
              >
                <ClipboardList size={14} /> Switch to Form
              </button>
            </div>
          </div>

          {/* Shared Trip Context Notice if plan or itinerary active */}
          {itineraryDays && itineraryDays.length > 0 && (
            <div
              data-testid="chat-shared-trip-badge"
              style={{
                background: '#F0FDF4',
                border: '1px solid #BBF7D0',
                borderRadius: '10px',
                padding: '10px 16px',
                marginBottom: '1.25rem',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: '8px',
                fontSize: '0.85rem',
                color: '#166534',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                <CheckCircle2 size={16} color="#166534" />
                <span>
                  <b>Active Itinerary Synced:</b> {itineraryDays.length}-Day Plan
                  {tripRequest?.origin ? ` from ${tripRequest.origin}` : ''}
                  {feasiblePlaces.length > 0 ? ` • Feasible: ${feasiblePlaces.join(', ')}` : ''}
                  {infeasiblePlaces.length > 0 ? ` • Infeasible: ${infeasiblePlaces.map(p => (typeof p === 'object' ? p.destination || p.name : p)).join(', ')}` : ''}
                </span>
              </div>
              <button
                onClick={() => {
                  setCurrentStep(2);
                  setPlanningMode('form');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                style={{
                  background: 'none',
                  border: 'none',
                  color: '#166534',
                  textDecoration: 'underline',
                  cursor: 'pointer',
                  fontWeight: 700,
                  fontSize: '0.85rem',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                }}
              >
                View Full Timeline in Form <ArrowRight size={14} />
              </button>
            </div>
          )}

          <AIChat
            sharedTripRequest={tripRequest}
            sharedSessionId={sessionId}
            sharedPlanVersion={planVersion}
            onTripUpdated={handleChatTripUpdated}
            onSwitchToForm={(payload) => {
              if (payload) {
                applyNavPayload(payload);
              } else {
                handleSwitchMode('form');
              }
            }}
            onNavigateToBooking={(payload) => {
              if (payload) {
                applyNavPayload(payload);
              } else {
                handleSwitchMode('form');
              }
            }}
          />
        </div>
      )}

      {/* ========================================================= */}
      {/* FORM-BASED PLANNING WORKSPACE */}
      {/* ========================================================= */}
      {planningMode === 'form' && (
        <div>
          {/* Top Mode Switcher Bar */}
          <div
            data-testid="mode-switcher-bar"
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              background: '#FAF5EE',
              border: '1px solid var(--gold-border)',
              borderRadius: '12px',
              padding: '10px 18px',
              marginBottom: '1.25rem',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              <ClipboardList size={18} color="var(--burgundy)" />
              <div>
                <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>Planning Mode: </span>
                <b style={{ color: 'var(--burgundy)', fontSize: '0.9rem' }}>Guided Structured Form</b>
                {tripRequest?.origin && (
                  <span style={{ marginLeft: '10px', fontSize: '0.8rem', background: '#FFFFFF', padding: '2px 8px', borderRadius: '8px', border: '1px solid var(--gold-border)', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                    <MapPin size={11} /> {tripRequest.origin} • {tripRequest.pax || 2} Pilgrims • {tripRequest.duration_days || 4} Days
                  </span>
                )}
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <button
                onClick={() => handleSwitchMode(null)}
                className="btn btn-outline"
                style={{ fontSize: '0.8rem', padding: '6px 12px' }}
                title="Change planning method"
              >
                Change Method
              </button>
              <button
                data-testid="switch-to-chat-btn"
                onClick={() => handleSwitchMode('chat')}
                className="btn btn-primary"
                style={{ fontSize: '0.82rem', padding: '6px 14px', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
              >
                <MessageSquare size={14} /> Switch to Chat
              </button>
            </div>
          </div>

          {/* Stepper Breadcrumb */}
          {(() => {
            const getNormalizedStep = (step) => {
              if (step === 1) return 1;
              if (step === 2 || String(step).startsWith('edit-') || step === 'transport' || step === 'accommodation' || step === 'sightseeing') return 2;
              if (step === 3 || step === 6) return 3;
              if (step === 4 || step === 7 || step === 'confirmation') return 4;
              return 1;
            };
            const normStep = getNormalizedStep(currentStep);

            return (
              <div className="stepper-container" data-testid="main-4-step-stepper">
                {translatedSteps.map((step) => {
                  let isCompleted = false;
                  if (step.id === 1) {
                    isCompleted = (availableOptions.length > 0 && normStep > 1) || normStep > 1;
                  } else if (step.id === 2) {
                    isCompleted = normStep > 2;
                  } else if (step.id === 3) {
                    isCompleted = normStep > 3 || Boolean(confirmationData?.booking_id);
                  } else if (step.id === 4) {
                    isCompleted = Boolean(confirmationData?.booking_id) && normStep === 4;
                  }

                  const isActive = normStep === step.id;
                  const isClickable = (
                    (step.id === 1) ||
                    (step.id === 2 && availableOptions.length > 0) ||
                    (step.id === 3 && availableOptions.length > 0) ||
                    (step.id === 4 && Boolean(confirmationData?.booking_id))
                  );

                  return (
                    <React.Fragment key={step.id}>
                      <div
                        className={`step-item ${isActive ? 'active' : ''} ${isCompleted ? 'completed' : ''}`}
                        data-testid={`step-pill-${step.id}`}
                        data-step-item={`main-step-${step.id}-item`}
                        onClick={() => {
                          if (isClickable) {
                            if (step.id === 1) setCurrentStep(1);
                            else if (step.id === 2) setCurrentStep(2);
                            else if (step.id === 3) setCurrentStep(3);
                            else if (step.id === 4 && confirmationData?.booking_id) setCurrentStep(4);
                            window.scrollTo({ top: 0, behavior: 'smooth' });
                          }
                        }}
                        style={{ cursor: isClickable ? 'pointer' : 'not-allowed', opacity: !isClickable && step.id === 4 ? 0.6 : 1 }}
                        title={isClickable ? `Navigate to ${step.label}` : (step.id === 4 ? 'Complete booking verification to unlock confirmation' : 'Complete search to unlock')}
                      >
                        <div className="step-circle">
                          {isCompleted ? <Check size={12} strokeWidth={3} /> : step.id}
                        </div>
                        <span>{step.label}</span>
                      </div>
                      {step.id < translatedSteps.length && <div className="step-divider" />}
                    </React.Fragment>
                  );
                })}
              </div>
            );
          })()}

          {/* Resumable Incomplete Draft Notice */}
          {resumableDraftNotice && currentStep !== 4 && currentStep !== 7 && (
            <div style={{
              background: '#FEF3C7',
              border: '1.5px solid #F59E0B',
              color: '#92400E',
              borderRadius: '10px',
              padding: '10px 14px',
              marginBottom: '1rem',
              fontSize: '0.84rem',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '10px',
            }}>
              <div>
                <b>Incomplete Booking Draft Restored</b> ({resumableDraftNotice.origin} &bull; {resumableDraftNotice.pax} pax)
              </div>
              <button
                type="button"
                onClick={() => resetBookingFlowState({ clearDraft: true })}
                style={{
                  background: '#FFFFFF',
                  border: '1px solid #D97706',
                  color: '#92400E',
                  borderRadius: '6px',
                  padding: '4px 10px',
                  fontSize: '0.78rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Start Fresh
              </button>
            </div>
          )}

          {/* Plan Revision & Invalidation Notice */}
          {planRevisionNotice && (
            <div style={{
              background: '#FFF9E6',
              border: '1.5px solid var(--gold-border)',
              color: '#8A5800',
              borderRadius: '10px',
              padding: '10px 14px',
              marginBottom: '1.25rem',
              fontSize: '0.84rem',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Info size={15} /> <b>Plan Preference Updated:</b> {planRevisionNotice}
              </div>
              <button
                type="button"
                onClick={() => setPlanRevisionNotice('')}
                style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: '1rem', color: '#8A5800', display: 'flex', alignItems: 'center' }}
              >
                <X size={15} />
              </button>
            </div>
          )}

          {/* STEP 1: TRAVEL & DARSHAN SEARCH */}
          {currentStep === 1 && (
            <div>
              <TravelSearch
                onSearch={handleSearch}
                loading={loading}
                nonKatraHandoff={nonKatraHandoff}
                onAcceptKatraHandoff={() => {
                  setNonKatraHandoff(null);
                  setErrorMsg('');
                  setTripRequest((prev) => ({
                    ...(prev || {}),
                    destination: KATRA_FIXED_DESTINATION,
                  }));
                }}
                onOpenTransportForHandoff={(handoffInfo) => {
                  if (onOpenTransportSearch) {
                    onOpenTransportSearch(
                      buildNonKatraTransportHandoffParams({
                        handoff: handoffInfo,
                        origin: tripRequest?.origin,
                        travelDate: tripRequest?.start_date,
                      })
                    );
                  }
                }}
                initialValues={{
                  origin: tripRequest?.origin || '',
                  destination: KATRA_FIXED_DESTINATION,
                  pax: tripRequest?.pax || pilgrims.length || 2,
                  startDate: tripRequest?.start_date || getLocalTodayIsoDate(),
                  returnDate: tripRequest?.return_date || '',
                  mode: tripRequest?.mode || 'any',
                  category: tripRequest?.category || 'Normal Darshan',
                  duration: tripRequest?.duration_days || 4,
                  hotelNights: tripRequest?.hotel_nights ?? null,
                  budgetType: tripRequest?.budget_type || 'total',
                  budgetAmount: tripRequest?.total_budget ?? '',
                  travelStyle: tripRequest?.travel_style || 'balanced',
                  accommodationPreference: tripRequest?.accommodation_preference || 'Standard',
                  sightseeingChoice: sightseeingChoice || tripRequest?.sightseeing_choice || 'recommend',
                  hotelSelected: includeHotel,
                  transportSelected: includeTransport,
                  ownVehicle: ownVehicle,
                  pilgrims: pilgrims,
                  primaryContact: primaryContact,
                  prefilledFields: prefilledFields,
                  fieldSources: fieldSources,
                  missingFields: missingHandoffFields,
                  ambiguities: handoffAmbiguities,
                }}
              />
            </div>
          )}

          {/* ========================================================= */}
          {/* STEP 2: CONSOLIDATED "YOUR RECOMMENDED YATRA" PAGE        */}
          {/* ========================================================= */}
          {currentStep === 2 && (
            <RecommendedYatra
              planData={{
                selected_option: selectedOption,
                options: availableOptions,
                hotel: selectedHotel,
                available_hotels: hotels.length > 0 ? hotels : CURATED_KATRA_ACCOMMODATIONS,
                itinerary: itineraryDays,
                feasible_places: feasiblePlaces,
                infeasible_places: infeasiblePlaces,
                budget_evaluation: budgetEvaluation,
                hotel_selected: includeHotel,
                transport_selected: includeTransport,
                own_vehicle: ownVehicle,
                pilgrims: pilgrims,
              }}
              tripRequest={{
                ...tripRequest,
                hotel_selected: includeHotel,
                transport_selected: includeTransport,
                own_vehicle: ownVehicle,
                pilgrims: pilgrims,
              }}
              sessionId={sessionId}
              planVersion={planVersion}
              planRevisionNotice={planRevisionNotice}
              onDatesChanged={handleDatesChanged}
              onHotelChanged={handleSelectHotel}
              onOptionSelected={handleSelectOption}
              onConfirmSelections={() => {
                setCurrentStep(3);
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              onEditCategory={(category) => {
                if (category === 'transport' || category === 'darshan') {
                  setCurrentStep('edit-transport');
                } else if (category === 'accommodation') {
                  if (hotels.length === 0) {
                    handleProceedToHotels();
                  } else {
                    setCurrentStep('edit-accommodation');
                  }
                } else if (category === 'sightseeing') {
                  if (allPlaces.length === 0) {
                    loadSightseeing();
                  }
                  setCurrentStep('edit-sightseeing');
                } else if (category === 'dates' || category === 'budget' || category === 'style') {
                  setCurrentStep(1);
                  setPlanRevisionNotice(`Editing ${category}: Adjust your preference fields below and click "Search Yatra Options" to refresh recommendations.`);
                }
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
            />
          )}

          {/* ========================================================= */}
          {/* EDIT VIEW: TRANSPORT & DARSHAN SLOT SELECTION             */}
          {/* ========================================================= */}
          {(currentStep === 'edit-transport' || currentStep === 'transport') && (
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem', flexWrap: 'wrap', gap: '8px' }}>
                <div>
                  <div style={{ fontFamily: 'var(--font-serif)', fontWeight: 800, fontSize: '1.3rem', color: 'var(--burgundy)' }}>
                    Customize Travel & Darshan Option
                  </div>
                  <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                    Found <b>{availableOptions.length} verified distinct option{availableOptions.length !== 1 ? 's' : ''}</b> for {tripRequest?.origin || 'your origin'} to Katra. Your accommodation and itinerary will be preserved.
                  </div>
                </div>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    type="button"
                    data-testid="return-to-recommended-yatra-btn"
                    onClick={() => { setCurrentStep(2); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
                    className="btn btn-primary"
                    style={{ fontSize: '0.85rem', padding: '6px 16px', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                  >
                    <RotateCcw size={14} /> Return to Recommended Yatra
                  </button>
                </div>
              </div>

              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '1rem' }} role="tablist" aria-label="Filter transport options by category">
                {BOOKING_TRANSPORT_CATEGORIES.map((cat) => {
                  const isActiveCat = transportCategoryFilter === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      role="tab"
                      aria-selected={isActiveCat}
                      data-testid={`web-booking-transport-tab-${cat.id.toLowerCase()}`}
                      onClick={() => setTransportCategoryFilter(cat.id)}
                      className={`btn ${isActiveCat ? 'btn-primary' : 'btn-outline'}`}
                      style={{ padding: '6px 14px', fontSize: '0.8rem', borderRadius: '999px' }}
                    >
                      {cat.label}
                    </button>
                  );
                })}
              </div>

              {(() => {
                const filteredOptions = filterBookingTransportsByCategory(availableOptions, transportCategoryFilter);
                if (filteredOptions.length === 0) {
                  return (
                    <div
                      data-testid="web-booking-transport-empty"
                      style={{
                        background: '#FFFCF9',
                        border: '1px solid var(--gold-border, #E5D2AD)',
                        borderRadius: '12px',
                        padding: '1.25rem',
                        marginBottom: '1.5rem',
                        color: 'var(--text-muted)',
                        fontSize: '0.88rem',
                      }}
                    >
                      No {transportCategoryFilter === 'All' ? 'transport' : transportCategoryFilter.toLowerCase()} options match this itinerary search. Switch to <b>All</b> or try another category.
                    </div>
                  );
                }
                return (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '16px', marginBottom: '2rem' }}>
                    {filteredOptions.map((opt, i) => (
                      <TransportCard
                        key={opt?.transport?.id || opt?.flight?.id || i}
                        option={opt}
                        pax={tripRequest?.pax || 1}
                        isSelected={isOptionEqual(selectedOption, opt)}
                        onSelect={() => handleSelectOption(opt)}
                      />
                    ))}
                  </div>
                );
              })()}

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
                <button
                  type="button"
                  data-testid="transport-back-to-review-btn"
                  onClick={() => { setCurrentStep(2); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
                  className="btn btn-outline"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                >
                  <RotateCcw size={14} /> Return to Recommended Yatra
                </button>
                <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    data-testid="transport-review-direct-btn"
                    onClick={() => { setCurrentStep(2); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
                    disabled={!selectedOption || loading}
                    className="btn btn-outline"
                    style={{ borderColor: 'var(--gold-primary)', color: 'var(--burgundy)', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                  >
                    <ClipboardList size={14} /> Save Selection & Return <ArrowRight size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={handleProceedToHotels}
                    disabled={!selectedOption || loading}
                    className="btn btn-primary"
                    style={{ padding: '0.75rem 2rem', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                  >
                    {loading ? (
                      'Finding Hotels...'
                    ) : (
                      <>
                        Proceed to Accommodation <ArrowRight size={14} />
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* ========================================================= */}
          {/* EDIT VIEW: ACCOMMODATION SELECTION                        */}
          {/* ========================================================= */}
          {(currentStep === 'edit-accommodation' || currentStep === 'accommodation') && (
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem', flexWrap: 'wrap', gap: '8px' }}>
                <div>
                  <div style={{ fontFamily: 'var(--font-serif)', fontWeight: 800, fontSize: '1.3rem', color: 'var(--burgundy)' }}>
                    Customize Katra Accommodation
                  </div>
                  <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                    Select certified pilgrim guest houses, shrine bhawan lodges, or deluxe hotels
                  </div>
                </div>
                <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
                  {WEB_BOOKING_HOTEL_CATEGORIES.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      data-testid={`web-booking-hotel-cat-${cat.toLowerCase()}`}
                      onClick={async () => {
                        setHotelCategoryFilter(cat);
                        if (hotels.length === 0) {
                          setLoading(true);
                          try {
                            const checkIn = tripRequest?.start_date || getLocalTodayIsoDate();
                            const data = await getAccommodation({
                              check_in_date: checkIn,
                              category: null,
                            });
                            const remoteList = Array.isArray(data?.hotels) ? data.hotels : [];
                            setHotels(
                              remoteList.length > 0
                                ? mergeAccommodationsCatalog(remoteList, CURATED_KATRA_ACCOMMODATIONS)
                                : CURATED_KATRA_ACCOMMODATIONS
                            );
                          } catch {
                            setHotels(CURATED_KATRA_ACCOMMODATIONS);
                          } finally {
                            setLoading(false);
                          }
                        }
                      }}
                      className={`btn ${hotelCategoryFilter === cat ? 'btn-primary' : 'btn-outline'}`}
                      style={{ padding: '4px 12px', fontSize: '0.75rem' }}
                    >
                      {cat}
                    </button>
                  ))}
                  <button
                    type="button"
                    data-testid="return-to-recommended-yatra-btn"
                    onClick={() => { setCurrentStep(2); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
                    className="btn btn-primary"
                    style={{ fontSize: '0.85rem', padding: '6px 14px', marginLeft: '6px' }}
                  >
                    ↩ Return to Recommended Yatra
                  </button>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '16px', marginBottom: '2rem' }}>
                {filterBookingHotelsByCategory(
                  hotels.length > 0 ? hotels : CURATED_KATRA_ACCOMMODATIONS,
                  hotelCategoryFilter
                ).map((hotel, i) => (
                    <HotelCard
                      key={hotel.property_id || hotel.id || i}
                      hotel={hotel}
                      isSelected={selectedHotel?.name === hotel.name}
                      onSelect={() => handleSelectHotel(hotel)}
                    />
                  ))}
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
                <button
                  type="button"
                  data-testid="hotel-back-to-review-btn"
                  onClick={() => { setCurrentStep(2); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
                  className="btn btn-outline"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                >
                  <RotateCcw size={14} /> Return to Recommended Yatra
                </button>
                <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    data-testid="hotel-review-direct-btn"
                    onClick={() => { setCurrentStep(2); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
                    disabled={loading}
                    className="btn btn-outline"
                    style={{ borderColor: 'var(--gold-primary)', color: 'var(--burgundy)', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                  >
                    <ClipboardList size={14} /> Save Selection & Return <ArrowRight size={14} />
                  </button>
                  <button
                    onClick={() => { setSelectedHotel(null); triggerPlanRevision('hotel removed'); setCurrentStep(2); }}
                    className="btn btn-outline"
                  >
                    Remove Hotel
                  </button>
                  <button
                    onClick={() => {
                      if (allPlaces.length === 0) loadSightseeing();
                      setCurrentStep('edit-sightseeing');
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    className="btn btn-primary"
                    style={{ padding: '0.75rem 2rem', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                  >
                    Proceed to Sightseeing ({selectedPlaces.length} selected) <ArrowRight size={14} />
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* ========================================================= */}
          {/* EDIT VIEW: SIGHTSEEING SELECTION (All 29 Destinations)     */}
          {/* ========================================================= */}
          {(currentStep === 'edit-sightseeing' || currentStep === 'sightseeing') && (
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', flexWrap: 'wrap', gap: '8px' }}>
                <div style={{ fontSize: '0.9rem', color: 'var(--burgundy)', fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                  <Mountain size={16} /> Customizing Jammu & Kashmir Sightseeing
                </div>
                <button
                  type="button"
                  data-testid="return-to-recommended-yatra-btn"
                  onClick={() => { setCurrentStep(2); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
                  className="btn btn-outline"
                  style={{ fontSize: '0.82rem', padding: '5px 14px', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                >
                  <RotateCcw size={14} /> Return to Recommended Yatra
                </button>
              </div>

              <SightseeingBrowser
                places={allPlaces}
                selectedPlaces={selectedPlaces}
                onToggleSelect={togglePlaceSelection}
                onGenerateItinerary={handleGenerateItinerary}
                onChooseLater={handleChooseLater}
                onSkipSightseeing={handleSkipSightseeing}
                onReviewTripDirectly={() => { setCurrentStep(2); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
                returnedFromReview={true}
                onBack={() => { setCurrentStep(2); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
                loading={loading}
                tripRequest={tripRequest}
              />
            </div>
          )}

          {/* ========================================================= */}
          {/* STEP 3: HUMAN AUTHORIZATION & PLAYWRIGHT RPA (FINAL REVIEW)*/}
          {/* ========================================================= */}
          {(currentStep === 3 || currentStep === 6) && (
            <Authorization
              bookingSummary={{
                option: selectedOption,
                pax: tripRequest?.pax || pilgrims.length || 1,
                hotel: selectedHotel,
                hotelNights: deriveHotelNights(tripRequest),
                sightseeingPlaces: selectedPlaces,
                feasiblePlaces: feasiblePlaces,
                infeasiblePlaces: infeasiblePlaces,
                origin: tripRequest?.origin || '',
                sessionId: sessionId,
                planVersion: planVersion,
                tripRequest: tripRequest,
                itineraryDays: itineraryDays,
                pilgrims: pilgrims,
                primaryContact: primaryContact,
                hotelSelected: includeHotel,
                transportSelected: includeTransport,
                ownVehicle: ownVehicle,
              }}
              currentUser={activeUser}
              onUpdatePilgrims={(nextList) => setPilgrims(nextList)}
              onUpdatePrimaryContact={(nextContact) => setPrimaryContact(nextContact)}
              onRequireAuth={() => {
                if (propOnRequireAuth) {
                  propOnRequireAuth();
                } else {
                  setShowAuthModal(true);
                }
              }}
              onNavigateToConfirmation={(confirmedResult) => {
                bookingCompletedRef.current = true;
                skipNextWebDraftSaveRef.current = true;
                clearWebBookingDraft(activeUser?.user_id || activeUser?.email || null);
                setResumableDraftNotice(null);
                setConfirmationData(confirmedResult);
                setCurrentStep(4);
                window.scrollTo({ top: 0, behavior: 'smooth' });
                if (activeUser && confirmedResult?.booking_id) {
                  const bPrice = confirmedResult.total_price || selectedOption?.total_price || 0;
                  const formattedPilgrims = (pilgrims || []).filter((p) => (p.full_name || '').trim() && parseInt(p.age, 10) >= 1).map(p => ({
                    full_name: p.full_name.trim(),
                    age: parseInt(p.age, 10),
                    gender: p.gender || 'Male',
                  }));
                  saveBooking({
                    booking_id: confirmedResult.booking_id,
                    pax_count: tripRequest?.pax || formattedPilgrims.length || 1,
                    slot_date: selectedOption?.slot?.slot_date || tripRequest?.start_date || getLocalTodayIsoDate(),
                    category: selectedOption?.slot?.category || 'Normal Darshan',
                    slot_time: selectedOption?.slot?.slot_time || 'Morning (06:00)',
                    transport_mode: ownVehicle ? 'Own Vehicle' : (!includeTransport ? 'Self-arranged' : (selectedOption?.transport?.mode || 'Train')),
                    transport_info: ownVehicle ? 'Personal Vehicle / Car' : (!includeTransport ? 'Self-arranged Transport' : (selectedOption?.transport?.name || (tripRequest?.origin ? `${selectedOption?.transport?.mode || 'Train'} from ${tripRequest.origin}` : `${selectedOption?.transport?.mode || 'Train'} to Katra`))),
                    hotel_name: includeHotel && selectedHotel?.name ? selectedHotel.name : 'Accommodation not selected',
                    total_price: bPrice,
                    session_id: sessionId,
                    plan_version: planVersion || 1,
                    pilgrims: formattedPilgrims,
                    primary_contact: primaryContact,
                    hotel_selected: includeHotel,
                    transport_selected: includeTransport,
                    own_vehicle: ownVehicle,
                    start_date: selectedOption?.slot?.slot_date || tripRequest?.start_date,
                    return_date: tripRequest?.return_date,
                    duration: tripRequest?.duration_days,
                    receipt: {
                      booking_id: confirmedResult.booking_id,
                      user_name: activeUser?.name || activeUser?.email || 'Pilgrim Devotee',
                      email: activeUser?.email,
                      pax_count: tripRequest?.pax || formattedPilgrims.length || 1,
                      origin: tripRequest?.origin || '',
                      destination: KATRA_FIXED_DESTINATION,
                      slot_date: selectedOption?.slot?.slot_date || tripRequest?.start_date || getLocalTodayIsoDate(),
                      return_date: tripRequest?.return_date,
                      duration: tripRequest?.duration_days,
                      category: selectedOption?.slot?.category || 'Normal Darshan',
                      slot_time: selectedOption?.slot?.slot_time || 'Morning (06:00)',
                      transport_info: ownVehicle ? 'Personal Vehicle / Car' : (!includeTransport ? 'Self-arranged Transport' : (selectedOption?.transport?.name || (tripRequest?.origin ? `${selectedOption?.transport?.mode || 'Train'} from ${tripRequest.origin}` : `${selectedOption?.transport?.mode || 'Train'} to Katra`))),
                      hotel_name: includeHotel && selectedHotel?.name ? selectedHotel.name : 'Accommodation not selected',
                      total_price: bPrice,
                      confirmed_at: new Date().toISOString(),
                      portal_label: 'LOCAL MOCK PORTAL / DEMO',
                      disclaimer: 'NOT AN OFFICIAL SHRINE BOARD BOOKING',
                      pilgrims: formattedPilgrims,
                      primary_contact: primaryContact,
                      hotel_selected: includeHotel,
                      transport_selected: includeTransport,
                      own_vehicle: ownVehicle,
                      itinerary: itineraryDays && itineraryDays.length > 0 ? { days: itineraryDays } : undefined,
                    },
                  }).catch((err) => console.warn('Account sync notice:', err));
                }
              }}
              onConfirmBooking={handleConfirmBooking}
              onBack={() => { setCurrentStep(2); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
              onNavigateToStep={(stepId) => {
                if (stepId === 1) setCurrentStep(1);
                else if (stepId === 2) setCurrentStep('edit-transport');
                else if (stepId === 3) {
                  if (hotels.length === 0) handleProceedToHotels();
                  else setCurrentStep('edit-accommodation');
                } else if (stepId === 4) {
                  if (allPlaces.length === 0) loadSightseeing();
                  setCurrentStep('edit-sightseeing');
                } else {
                  setCurrentStep(2);
                }
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              confirming={confirming}
            />
          )}

          {/* ========================================================= */}
          {/* STEP 4: BOOKING CONFIRMATION & DOWNLOAD PASS              */}
          {/* ========================================================= */}
          {(currentStep === 4 || currentStep === 7 || currentStep === 'confirmation') && (
            <BookingConfirmation
              confirmationData={confirmationData}
              bookingSummary={{
                option: selectedOption,
                pax: tripRequest?.pax || pilgrims.length || 1,
                hotel: selectedHotel,
                hotelNights: deriveHotelNights(tripRequest),
                origin: tripRequest?.origin || '',
                tripRequest: tripRequest,
                pilgrims: pilgrims,
                primaryContact: primaryContact,
                hotelSelected: includeHotel,
                transportSelected: includeTransport,
                ownVehicle: ownVehicle,
              }}
              onReturnHome={onReturnHome}
              onStartNewBooking={() => {
                resetBookingFlowState({ clearDraft: true });
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
            />
          )}
        </div>
      )}

      {/* Embedded AuthModal for YatraBooking */}
      <AuthModal
        isOpen={showAuthModal}
        onClose={() => setShowAuthModal(false)}
        onAuthSuccess={(user, token) => {
          setAuthUserContext(user?.user_id || null);
          setCurrentUser(user);
          if (token) setAuthToken(token, user?.user_id || null);
          setShowAuthModal(false);
        }}
      />

      {/* External AI (Groq) Disclosure Modal for AI-Backed Booking Search */}
      {showAiDisclosureModal && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="booking-ai-disclosure-modal"
          style={{ position: 'fixed', inset: 0, zIndex: 1050, background: 'rgba(30, 8, 12, 0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}
        >
          <div style={{ background: '#FFFFFF', borderRadius: '16px', border: '1.5px solid #E5D2AD', maxWidth: '500px', width: '100%', padding: '1.25rem 1.4rem', color: '#2A2020' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '0.6rem' }}>
              <AlertTriangle size={20} color="#B45309" />
              <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800, color: '#58111A' }}>
                {DEFAULT_PRIVACY_BUNDLE.ai_disclosure.title}
              </h3>
            </div>
            <p style={{ fontSize: '0.84rem', lineHeight: 1.5, marginTop: 0 }}>
              {DEFAULT_PRIVACY_BUNDLE.ai_disclosure.summary}
            </p>
            <ul style={{ fontSize: '0.8rem', paddingLeft: '1.15rem', marginBottom: '0.85rem' }}>
              {DEFAULT_PRIVACY_BUNDLE.ai_disclosure.what_is_sent.map((item, idx) => (
                <li key={idx} style={{ marginBottom: '4px' }}>{item}</li>
              ))}
              {DEFAULT_PRIVACY_BUNDLE.ai_disclosure.user_guidance.map((item, idx) => (
                <li key={`bg-${idx}`} style={{ marginBottom: '4px' }}>{item}</li>
              ))}
            </ul>
            <label
              htmlFor="bookingAiDisclosureCheck"
              style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', background: '#F8F4EC', border: '1px solid #E5D2AD', borderRadius: '10px', padding: '0.65rem', fontSize: '0.79rem', marginBottom: '1rem', cursor: 'pointer' }}
            >
              <input
                id="bookingAiDisclosureCheck"
                data-testid="booking-ai-disclosure-checkbox"
                type="checkbox"
                checked={aiDisclosureChecked}
                onChange={(e) => setAiDisclosureChecked(e.target.checked)}
                style={{ marginTop: '2px', width: '16px', height: '16px', flexShrink: 0 }}
              />
              <span>{DEFAULT_PRIVACY_BUNDLE.ai_disclosure.acknowledgment_label}</span>
            </label>
            {aiDisclosureError && (
              <div
                role="alert"
                data-testid="booking-ai-disclosure-error"
                style={{ background: '#FEF2F2', border: '1px solid #FECACA', color: '#991B1B', borderRadius: '8px', padding: '0.55rem 0.75rem', fontSize: '0.78rem', fontWeight: 600, marginBottom: '0.85rem' }}
              >
                {aiDisclosureError}
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button
                type="button"
                data-testid="booking-ai-disclosure-cancel-btn"
                disabled={aiDisclosureBusy}
                onClick={() => {
                  setShowAiDisclosureModal(false);
                  setPendingAiBookingAction(null);
                  setAiDisclosureChecked(false);
                  setAiDisclosureError('');
                }}
                style={{ background: '#FFFFFF', border: '1px solid #D1D5DB', borderRadius: '8px', padding: '6px 14px', fontWeight: 700, cursor: aiDisclosureBusy ? 'not-allowed' : 'pointer' }}
              >
                Cancel
              </button>
              <button
                type="button"
                data-testid="booking-ai-disclosure-accept-btn"
                disabled={!aiDisclosureChecked || aiDisclosureBusy}
                onClick={async () => {
                  if (aiDisclosureBusy) return;
                  setAiDisclosureError('');
                  setAiDisclosureBusy(true);
                  let boundSid = !activeUser ? (getActiveGuestSessionId() || null) : null;
                  try {
                    if (!activeUser) {
                      const gs = await ensureGuestSession(boundSid);
                      if (gs?.session_id) {
                        boundSid = gs.session_id;
                      }
                      if (!boundSid) {
                        throw new Error('Unable to initialize a guest session for consent verification.');
                      }
                    }
                    const cRes = await recordPolicyConsent({
                      ai_disclosure_accepted: true,
                      ai_disclosure_version: AI_DISCLOSURE_VERSION,
                      user_id: activeUser?.user_id || undefined,
                      session_id: !activeUser ? boundSid : undefined,
                      scope: 'external_ai_groq',
                    });
                    if (!activeUser) {
                      boundSid = cRes?.consent?.session_id || boundSid;
                      if (!cRes?.consent?.ai_consent_token || !boundSid) {
                        throw new Error('Guest AI disclosure consent did not return a valid session token.');
                      }
                    }
                    const action = pendingAiBookingAction;
                    setShowAiDisclosureModal(false);
                    setPendingAiBookingAction(null);
                    setAiDisclosureChecked(false);
                    setAiDisclosureError('');
                    if (action?.kind === 'search' && action.params) {
                      await handleSearch(action.params, { bypassAiAck: true });
                    } else if (action?.kind === 'dateRequery' && action.args) {
                      await handleDatesChanged({ ...action.args, bypassAiAck: true });
                    }
                  } catch (persistErr) {
                    const msg =
                      (typeof persistErr?.detail?.message === 'string' && persistErr.detail.message.trim()) ||
                      (typeof persistErr?.message === 'string' && persistErr.message.trim() && !persistErr.message.startsWith('Request failed')
                        ? persistErr.message.trim()
                        : '') ||
                      'Could not save AI disclosure consent. Please check your connection and retry.';
                    setAiDisclosureError(msg);
                  } finally {
                    setAiDisclosureBusy(false);
                  }
                }}
                style={{ background: aiDisclosureChecked && !aiDisclosureBusy ? '#58111A' : '#D1D5DB', color: '#FFFFFF', border: 'none', borderRadius: '8px', padding: '6px 16px', fontWeight: 800, cursor: aiDisclosureChecked && !aiDisclosureBusy ? 'pointer' : 'not-allowed' }}
              >
                {aiDisclosureBusy ? 'Saving...' : 'Accept & Continue'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

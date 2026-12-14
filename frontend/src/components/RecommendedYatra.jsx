import React, { useState, useEffect, useMemo } from 'react';
import {
  Edit3,
  Info,
  X,
  Train,
  Plane,
  Bus,
  CheckCircle2,
  Building2,
  Mountain,
  Coins,
  Calendar,
  Compass,
  MapPin,
  Clock,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Car,
  AlertTriangle,
  Eye,
  Phone,
  Globe,
} from 'lucide-react';
import ItineraryTimeline from './ItineraryTimeline';
import InteractiveDatePicker from './common/InteractiveDatePicker';
import {
  addDaysLocalIsoDate,
  evaluateDateChangeImpact,
  getLocalTodayIsoDate,
} from '../utils/bookingDates';
import {
  CURATED_KATRA_ACCOMMODATIONS,
  WEB_BOOKING_HOTEL_CATEGORIES,
  filterBookingHotelsByCategory,
  mergeAccommodationsCatalog,
} from '../utils/accommodationCatalog';
import {
  BOOKING_TRANSPORT_CATEGORIES,
  filterBookingTransportsByCategory,
} from '../utils/flightCatalog';
import { useLanguage } from '../i18n/LanguageContext';

const isOptionSame = (a, b) => {
  if (a === b) return true;
  if (!a || !b) return false;
  const trA = a.transport || a.flight || {};
  const trB = b.transport || b.flight || {};
  if (trA.id && trB.id) return trA.id === trB.id;
  if (trA.transport_no && trB.transport_no) return trA.transport_no === trB.transport_no;
  return trA.operator === trB.operator && trA.departure_time === trB.departure_time && trA.mode === trB.mode;
};

const getTransportSummary = (option, reqOrigin = '', pax = 1) => {
  const tr = option?.transport || option?.flight || {};
  const slot = option?.slot || {};
  const mode = (tr.mode || 'train').toUpperCase();
  const isTrain = mode === 'TRAIN';
  const isBus = mode === 'BUS';
  const isFlight = mode === 'FLIGHT';

  const operator = tr.operator || tr.name || (isTrain ? 'Indian Railways' : (isFlight ? 'Airline Corridor' : 'Express Bus'));
  const serviceNo = tr.transport_no || tr.flight_no || (tr.id ? `ID #${tr.id}` : '');
  const origin = tr.origin || tr.origin_bus_stand || reqOrigin || 'Departure City';
  const destination = tr.destination || tr.destination_bus_stand || 'Katra';

  const isTrainTimetableUnverified = isTrain && (tr.timetable_verification?.status === 'unverified' || !tr.timetable_verification);
  const depTime = isTrainTimetableUnverified
    ? 'Check NTES (139)'
    : (tr.departure_time || (isBus ? '05:00 - 22:00 Window' : (isFlight ? 'Check airline schedule' : 'Check schedule')));
  const arrTime = isTrainTimetableUnverified
    ? 'Check NTES (139)'
    : (tr.arrival_time || (isBus ? 'Regular arrivals' : (isFlight ? 'Confirm with airline' : 'Enquire at counter')));
  const durationStr = !isFlight && !isTrainTimetableUnverified
    ? (tr.duration_str || (tr.duration_mins ? `${Math.floor(tr.duration_mins / 60)}h ${tr.duration_mins % 60}m` : null))
    : (tr.duration_str || null);

  const isFareUnavailable =
    tr.fare_classification === 'UNAVAILABLE' ||
    tr.fare_classification === 'STATUTORY_NOTIFIED_PER_KM_SLAB' ||
    (isFlight && tr.fare == null && tr.price == null && tr.indicative_fare_min == null) ||
    (isTrain && tr.fare == null && tr.price == null && tr.indicative_fare_min == null) ||
    (tr.fare == null && tr.price == null && tr.fare_per_person == null);

  const farePerPerson = isFareUnavailable ? null : (tr.fare_per_person || tr.price || null);
  const transportFareTotal = farePerPerson !== null ? (tr.total_fare || farePerPerson * pax) : null;
  const dataTier = tr.data_tier || tr.dataTier || (isFareUnavailable ? 'Unavailable / Unverified' : (tr.is_live_telemetry ? 'Live Availability' : 'Indicative Estimate'));

  return {
    tr,
    slot,
    mode,
    isTrain,
    isBus,
    isFlight,
    operator,
    serviceNo,
    origin,
    destination,
    isTrainTimetableUnverified,
    depTime,
    arrTime,
    durationStr,
    isFareUnavailable,
    farePerPerson,
    transportFareTotal,
    dataTier,
  };
};

/**
 * RecommendedYatra.jsx (Phase 8.8.159)
 * Compact, user-friendly Booking Review screen:
 * - Shows Your Trip overview, AI-selected Hotel card, AI-selected Transport card,
 *   compact Other Booking Details, and Cost Summary.
 * - Expands View Details or Change Hotel/Transport modals only on demand.
 */
export default function RecommendedYatra({
  planData,
  tripRequest,
  sessionId,
  planVersion = 1,
  onConfirmSelections,
  onEditCategory,
  onDatesChanged,
  onHotelChanged,
  onOptionSelected,
  planRevisionNotice = '',
}) {
  const { t } = useLanguage();
  const [showCategorySelector, setShowCategorySelector] = useState(false);
  const [showHotelSelector, setShowHotelSelector] = useState(false);
  const [hotelDetailsOpen, setHotelDetailsOpen] = useState(false);
  const [showTransportSelector, setShowTransportSelector] = useState(false);
  const [transportDetailsOpen, setTransportDetailsOpen] = useState(false);
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [showItineraryDetails, setShowItineraryDetails] = useState(false);
  const [hotelCategoryFilter, setHotelCategoryFilter] = useState('All');
  const [transportCategoryFilter, setTransportCategoryFilter] = useState('All');

  const todayIso = getLocalTodayIsoDate();
  const req = tripRequest || planData?.request || {};
  const availableOptions = Array.isArray(planData?.options) ? planData.options : [];
  const rawSelectedOption = planData?.selected_option || planData?.option || (availableOptions.length > 0 ? availableOptions[0] : null);

  const [currentOption, setCurrentOption] = useState(rawSelectedOption);
  const option = currentOption || rawSelectedOption || {};
  const itinerary = planData?.itinerary || [];
  const feasiblePlaces = planData?.feasible_places || [];
  const infeasiblePlaces = planData?.infeasible_places || [];
  const budgetEval = planData?.budget_evaluation || {};
  const hotel = planData?.hotel || planData?.selected_hotel || null;

  const pilgrimsList = planData?.pilgrims || req.pilgrims || [];
  const pax = pilgrimsList.length > 0 ? pilgrimsList.length : (req.pax || req.pilgrims || 1);
  const initialDuration = req.duration_days || req.duration || req.days || (itinerary.length > 0 ? itinerary.length : 4);
  const trRaw = option.transport || option.flight || {};
  const initialTravelDate = req.start_date || trRaw.travel_date || todayIso;

  const ownVehicle = Boolean(req.own_vehicle || req.ownVehicle || planData?.own_vehicle || planData?.ownVehicle);
  const transportSelected =
    planData?.transport_selected !== undefined
      ? planData.transport_selected
      : req.transport_selected !== undefined
        ? req.transport_selected
        : req.transportSelected !== undefined
          ? req.transportSelected
          : true;
  const hotelSelected =
    planData?.hotel_selected !== undefined
      ? planData.hotel_selected
      : req.hotel_selected !== undefined
        ? req.hotel_selected
        : req.hotelSelected !== undefined
          ? req.hotelSelected
          : true;

  const [currentHotel, setCurrentHotel] = useState(hotel);
  const [currentTravelDate, setCurrentTravelDate] = useState(initialTravelDate);
  const [currentDurationDays, setCurrentDurationDays] = useState(initialDuration);
  const [localDateNotice, setLocalDateNotice] = useState('');
  const [userChangedHotel, setUserChangedHotel] = useState(false);
  const [userChangedTransport, setUserChangedTransport] = useState(false);

  useEffect(() => {
    setCurrentTravelDate(initialTravelDate);
  }, [initialTravelDate]);

  useEffect(() => {
    setCurrentDurationDays(initialDuration);
  }, [initialDuration]);

  useEffect(() => {
    setCurrentHotel(hotel);
  }, [hotel]);

  useEffect(() => {
    setCurrentOption(rawSelectedOption);
  }, [rawSelectedOption]);

  const durationDays = Math.max(1, parseInt(currentDurationDays, 10) || 4);
  const travelDate = currentTravelDate || todayIso;
  const isTravelDatePast = Boolean(travelDate && travelDate < todayIso);
  const explicitHotelNights =
    req.hotel_nights !== undefined && req.hotel_nights !== null && req.hotel_nights !== ''
      ? parseInt(req.hotel_nights, 10)
      : NaN;
  const hotelNights =
    Number.isFinite(explicitHotelNights) && explicitHotelNights >= 0
      ? explicitHotelNights
      : Math.max(1, durationDays - 1);
  const returnDate = req.return_date || addDaysLocalIsoDate(travelDate, Math.max(1, durationDays - 1));
  const roomsCount = Math.ceil(pax / 2);

  // Preserved catalog registry covering all 15 authentic Katra properties
  const verifiedHotelsCatalog = [
    { name: 'Niharika Complex (SMVDSB)', category: 'Dharamshala', price_per_night: 150, location: 'Near Main Bus Stand, Katra', phone: '01991-234053', operator_type: 'SMVDSB' },
    { name: 'Trikuta Bhawan (SMVDSB)', category: 'Dharamshala', price_per_night: 150, location: 'Near YRC-II, Katra', phone: '01991-234053', operator_type: 'SMVDSB' },
    { name: 'Ardhkuwari Complex (SMVDSB)', category: 'Dharamshala', price_per_night: 150, location: 'Ardhkuwari Temple Complex (6 km mark)', phone: '01991-234053', operator_type: 'SMVDSB' },
    { name: 'Main Bhawan Complex (SMVDSB)', category: 'Dharamshala', price_per_night: 150, location: 'Holy Bhawan Shrine Area (13 km peak)', phone: '01991-234053', operator_type: 'SMVDSB' },
    { name: 'Vivanta Katra, Vaishno Devi', category: 'Premium', price_per_night: 6000, location: 'Jammu-Katra Highway', phone: '+91 1991 350200', operator_type: 'IHCL_TAJ' },
    { name: 'Welcomhotel by ITC Hotels, Katra', category: 'Premium', price_per_night: 6500, location: 'SMVD Chowk, Katra', phone: '+91 1991 351 000', operator_type: 'ITC_HOTELS' },
    { name: 'Lemon Tree Hotel, Katra', category: 'Mid-Range', price_per_night: 3200, location: 'Railway Station Road', phone: '+91 7298524450', operator_type: 'LEMON_TREE_HOTELS' },
    { name: 'Ramada by Wyndham Katra Station Road', category: 'Premium', price_per_night: 3500, location: 'Station Road, Katra', phone: '+91 1991 350 300', operator_type: 'WYNDHAM_HOTELS' },
    { name: 'The Vaishnodevi Sarovar Portico, Katra', category: 'Mid-Range', price_per_night: 3500, location: 'Jammu Road, Katra', phone: '+91 1991-233301', operator_type: 'SAROVAR_HOTELS' },
    { name: 'The White Hotel, Katra', category: 'Mid-Range', price_per_night: 4200, location: 'Reasi Road, Katra', phone: '+91 1991 350100', operator_type: 'INDEPENDENT' },
    { name: 'Hotel Asia Vaishno Devi', category: 'Mid-Range', price_per_night: 2200, location: 'Near Katra Bus Stand', phone: '+91 9070433364', operator_type: 'INDEPENDENT' },
    { name: 'Hotel Subash International', category: 'Budget', price_per_night: 1200, location: 'Main Bazaar, Katra', phone: '01991-232100', operator_type: 'INDEPENDENT' },
    { name: 'Hotel Shree Hari Niwas', category: 'Budget', price_per_night: 1200, location: 'Jammu Road, Katra', phone: '+91 1991-233601', operator_type: 'INDEPENDENT' },
    { name: 'Zone Connect by The Park, Katra', category: 'Mid-Range', price_per_night: 2800, location: 'Railway Road, Katra', phone: '01991-233001', operator_type: 'THE_PARK_HOTELS' },
    { name: 'Hotel The Vaishnavi', category: 'Budget', price_per_night: 1000, location: 'Jammu Road, Katra', phone: '+91 1991-233499', operator_type: 'INDEPENDENT' },
  ];

  const hotelList = useMemo(() => {
    const curatedBase = mergeAccommodationsCatalog(verifiedHotelsCatalog, CURATED_KATRA_ACCOMMODATIONS);
    return planData?.available_hotels && planData.available_hotels.length > 0
      ? mergeAccommodationsCatalog(planData.available_hotels, curatedBase)
      : curatedBase;
  }, [planData?.available_hotels]);

  const activeHotelRaw = hotelSelected ? (currentHotel || hotel) : null;
  const activeHotel = useMemo(() => {
    if (!activeHotelRaw) return null;
    const match = hotelList.find(
      (h) => String(h.name || '').trim().toLowerCase() === String(activeHotelRaw.name || '').trim().toLowerCase()
    );
    return match ? { ...match, ...activeHotelRaw, amenities: activeHotelRaw.amenities || match.amenities, description: activeHotelRaw.description || match.description, tariffs: activeHotelRaw.tariffs || match.tariffs, image: activeHotelRaw.image || activeHotelRaw.image_url || match.image || match.image_url } : activeHotelRaw;
  }, [activeHotelRaw, hotelList]);

  const filteredHotels = useMemo(
    () => filterBookingHotelsByCategory(hotelList, hotelCategoryFilter),
    [hotelList, hotelCategoryFilter]
  );

  const filteredTransportOptions = useMemo(
    () => filterBookingTransportsByCategory(availableOptions, transportCategoryFilter),
    [availableOptions, transportCategoryFilter]
  );

  const handleSelectHotel = (htl) => {
    setCurrentHotel(htl);
    setUserChangedHotel(true);
    if (planData) {
      planData.hotel = htl;
      planData.selected_hotel = htl;
    }
    if (typeof onHotelChanged === 'function') {
      onHotelChanged(htl);
    }
    setShowHotelSelector(false);
  };

  const handleChooseTransportOption = (opt) => {
    setCurrentOption(opt);
    setUserChangedTransport(true);
    if (planData) {
      planData.selected_option = opt;
    }
    if (typeof onOptionSelected === 'function') {
      onOptionSelected(opt);
    }
    setShowTransportSelector(false);
  };

  const handleApplyDates = async (dates) => {
    const nextStart = dates?.startDate || currentTravelDate;
    const nextEnd = dates?.endDate || '';
    const nextDur = Math.max(1, parseInt(dates?.durationDays, 10) || currentDurationDays);
    const impact = evaluateDateChangeImpact({
      prevStartDate: currentTravelDate,
      prevDurationDays: currentDurationDays,
      nextStartDate: nextStart,
      nextDurationDays: nextDur,
      selectedOption: option,
      transportActive: Boolean(transportSelected && !ownVehicle),
    });

    setShowDatePicker(false);
    if (!impact.changed) {
      return;
    }

    setCurrentTravelDate(nextStart);
    setCurrentDurationDays(nextDur);
    setLocalDateNotice(impact.notice);

    if (typeof onDatesChanged === 'function') {
      await onDatesChanged({
        startDate: nextStart,
        endDate: nextEnd,
        durationDays: nextDur,
        impact,
      });
    }
  };

  const trSummary = getTransportSummary(option, req.origin || '', pax);
  const {
    tr,
    slot,
    mode,
    isTrain,
    isFlight,
    operator,
    serviceNo,
    origin,
    destination: trDestination,
    depTime,
    arrTime,
    durationStr,
    isFareUnavailable,
    farePerPerson,
    transportFareTotal,
    dataTier: transportDataTier,
  } = trSummary;

  const slotCategory = slot.category || req.category || 'Normal Darshan';
  const slotPricePerPerson = slot.price || 0;
  const darshanTotal = slotPricePerPerson * pax;

  const hotelPricePerNight = Number(activeHotel?.price_per_night || activeHotel?.price || 0);
  const hotelTotal = hotelPricePerNight * roomsCount * hotelNights;
  const hotelThumb = activeHotel?.image || activeHotel?.image_url || (Array.isArray(activeHotel?.photos) ? activeHotel.photos[0] : null);
  const hotelAmenities = Array.isArray(activeHotel?.amenities)
    ? activeHotel.amenities
    : typeof activeHotel?.amenities === 'string'
      ? activeHotel.amenities.split(',').map((s) => s.trim()).filter(Boolean)
      : [];

  const isTransportActive = transportSelected && !ownVehicle;
  const isHotelActive = hotelSelected && Boolean(activeHotel);

  const effectiveTransportFareTotal = isTransportActive ? transportFareTotal : 0;
  const effectiveHotelTotal = isHotelActive ? hotelTotal : 0;

  const verifiedDirectTotal = (effectiveTransportFareTotal || 0) + darshanTotal + effectiveHotelTotal;
  const roadTransferEst = ownVehicle ? 0 : (budgetEval?.estimated_costs?.items?.local_road_transfer || (mode === 'FLIGHT' ? 1500 * pax : 350 * pax));
  const mealsEst = budgetEval?.estimated_costs?.items?.meals_and_refreshments || (350 * pax * durationDays);
  const totalEstimated = roadTransferEst + mealsEst;

  const isBudgetIncomplete = isTransportActive && isFareUnavailable;
  const grandTotal = isBudgetIncomplete ? null : verifiedDirectTotal + totalEstimated;
  const costPerPerson = grandTotal !== null && pax > 0 ? Math.round(grandTotal / pax) : null;
  const targetBudget = req.total_budget ? Number(req.total_budget) : (budgetEval.total_budget ? Number(budgetEval.total_budget) : null);
  const remainingBudget = targetBudget !== null && grandTotal !== null ? targetBudget - grandTotal : null;
  const isWithinBudget = grandTotal !== null && targetBudget !== null ? grandTotal <= targetBudget : null;

  return (
    <div data-testid="recommended-yatra-page" style={{ width: '100%' }}>
      {/* Page Header */}
      <div style={{ marginBottom: '1.25rem', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '10px' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <span className="pill pill-gold" style={{ fontSize: '0.78rem', fontWeight: 800 }}>
              AI Selected Plan
            </span>
            <span className="pill" style={{ background: '#F0EAE1', color: 'var(--burgundy)', fontSize: '0.76rem', fontWeight: 700 }}>
              Revision #{planVersion}
            </span>
          </div>
          <h1 style={{ fontFamily: 'var(--font-serif)', fontSize: '1.75rem', fontWeight: 800, color: 'var(--burgundy)', margin: '6px 0 2px 0' }}>
            Review Your Yatra Selection
          </h1>
          <p style={{ fontSize: '0.86rem', color: 'var(--text-muted)', margin: 0 }}>
            Inspect or adjust the hotel and transport selected by Yatra AI before final confirmation.
          </p>
        </div>

        <button
          type="button"
          data-testid="toggle-change-selections-btn"
          onClick={() => setShowCategorySelector(!showCategorySelector)}
          className="btn btn-outline"
          style={{ fontSize: '0.82rem', padding: '7px 14px', borderColor: 'var(--gold-primary)', color: 'var(--burgundy)', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
        >
          <Edit3 size={14} /> Customize Preferences
        </button>
      </div>

      {/* Past-Date Guard Banner */}
      {isTravelDatePast && (
        <div
          data-testid="past-date-warning-banner"
          style={{
            background: '#FEF2F2',
            border: '1.5px solid #F87171',
            borderRadius: '12px',
            padding: '12px 16px',
            marginBottom: '1rem',
            fontSize: '0.85rem',
            color: '#991B1B',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '10px',
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <AlertTriangle size={16} />
            <span>
              Your saved travel date (<b>{travelDate}</b>) is in the past. Please pick a current or future travel date ({todayIso} or later).
            </span>
          </div>
          <button
            type="button"
            onClick={() => setShowDatePicker(true)}
            className="btn btn-primary"
            style={{ fontSize: '0.76rem', padding: '5px 12px' }}
          >
            Update Travel Date
          </button>
        </div>
      )}

      {/* Plan Revision Banner if updated */}
      {(planRevisionNotice || localDateNotice) && (
        <div
          style={{
            background: '#FFFBEB',
            border: '1.5px solid #FCD34D',
            borderRadius: '12px',
            padding: '10px 14px',
            marginBottom: '1.25rem',
            fontSize: '0.84rem',
            color: '#92400E',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
          }}
        >
          <Info size={16} /> {planRevisionNotice || localDateNotice}
        </div>
      )}

      {/* Collapsible Category Quick-Links Drawer */}
      {showCategorySelector && (
        <div className="card" style={{ background: '#FFFDF7', border: '1.5px solid var(--gold-border)', marginBottom: '1.25rem', padding: '14px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
            <div style={{ fontWeight: 800, color: 'var(--burgundy)', fontSize: '0.9rem' }}>
              Select a category to adjust:
            </div>
            <button
              type="button"
              onClick={() => setShowCategorySelector(false)}
              style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', fontSize: '0.84rem', display: 'flex', alignItems: 'center', gap: '4px' }}
            >
              <X size={14} /> Close
            </button>
          </div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button type="button" data-testid="edit-cat-transport" onClick={() => onEditCategory('transport')} className="btn btn-secondary" style={{ fontSize: '0.8rem', padding: '6px 12px', display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
              <Train size={14} /> Transport
            </button>
            <button type="button" data-testid="edit-cat-darshan" onClick={() => onEditCategory('darshan')} className="btn btn-secondary" style={{ fontSize: '0.8rem', padding: '6px 12px', display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
              <CheckCircle2 size={14} /> Darshan Slot
            </button>
            <button type="button" data-testid="edit-cat-accommodation" onClick={() => onEditCategory('accommodation')} className="btn btn-secondary" style={{ fontSize: '0.8rem', padding: '6px 12px', display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
              <Building2 size={14} /> Accommodation
            </button>
            <button type="button" data-testid="edit-cat-sightseeing" onClick={() => onEditCategory('sightseeing')} className="btn btn-secondary" style={{ fontSize: '0.8rem', padding: '6px 12px', display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
              <Mountain size={14} /> Sightseeing
            </button>
            <button type="button" data-testid="edit-cat-budget" onClick={() => onEditCategory('budget')} className="btn btn-secondary" style={{ fontSize: '0.8rem', padding: '6px 12px', display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
              <Coins size={14} /> Budget
            </button>
            <button type="button" data-testid="edit-cat-dates" onClick={() => setShowDatePicker(!showDatePicker)} className="btn btn-secondary" style={{ fontSize: '0.8rem', padding: '6px 12px', display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
              <Calendar size={14} /> Dates & Duration
            </button>
            <button type="button" data-testid="edit-cat-style" onClick={() => onEditCategory('style')} className="btn btn-secondary" style={{ fontSize: '0.8rem', padding: '6px 12px', display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
              <Compass size={14} /> Style & Pacing
            </button>
          </div>
        </div>
      )}

      {/* Main Compact Review Layout */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '1.25rem', marginBottom: '1.5rem' }}>
        {/* Left Column: Your Trip + Selected Hotel + Selected Transport */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {/* 1. YOUR TRIP */}
          <div className="card" data-testid="review-your-trip-card" style={{ background: '#FFFFFF' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
              <div style={{ fontFamily: 'var(--font-serif)', fontWeight: 800, fontSize: '1.05rem', color: 'var(--burgundy)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <MapPin size={16} /> Your Trip
              </div>
              <button
                type="button"
                data-testid="change-dates-btn"
                onClick={() => setShowDatePicker(!showDatePicker)}
                style={{
                  fontSize: '0.75rem',
                  color: 'var(--burgundy)',
                  background: '#FAF5F0',
                  border: '1px solid var(--gold-border)',
                  borderRadius: '8px',
                  cursor: 'pointer',
                  padding: '4px 10px',
                  fontWeight: 700,
                }}
              >
                {showDatePicker ? 'Close Dates' : 'Change Dates'}
              </button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', fontSize: '0.85rem' }}>
              <div>
                <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '0.72rem', textTransform: 'uppercase' }}>Route</span>
                <b>{origin || 'Origin'} → Katra</b>
              </div>
              <div>
                <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '0.72rem', textTransform: 'uppercase' }}>Travel Dates</span>
                <b>{travelDate} → {returnDate}</b>
              </div>
              <div>
                <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '0.72rem', textTransform: 'uppercase' }}>Travellers</span>
                <b>{pax} {pax === 1 ? 'Pilgrim' : 'Pilgrims'}</b>
              </div>
              <div>
                <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '0.72rem', textTransform: 'uppercase' }}>Duration</span>
                <b>{durationDays} Days · {hotelNights} Nights</b>
              </div>
            </div>
            {showDatePicker && (
              <div style={{ marginTop: '12px', borderTop: '1px solid var(--gold-border)', paddingTop: '10px' }}>
                <InteractiveDatePicker
                  initialDeparture={travelDate}
                  initialReturn={returnDate}
                  onSelectDates={handleApplyDates}
                  onClose={() => setShowDatePicker(false)}
                />
              </div>
            )}
          </div>

          {/* 2. SELECTED HOTEL */}
          {!hotelSelected ? (
            <div className="card" style={{ background: '#F8FAFC', border: '1.5px solid #CBD5E1' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}>
                <div>
                  <span className="pill" style={{ background: '#E2E8F0', color: '#475569', fontSize: '0.7rem', fontWeight: 700 }}>
                    SELF-ARRANGED STAY
                  </span>
                  <div style={{ fontWeight: 800, fontSize: '0.95rem', color: '#334155', marginTop: '4px' }}>
                    No Hotel Included (₹0)
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onEditCategory('accommodation')}
                  className="btn btn-outline"
                  style={{ fontSize: '0.75rem', padding: '5px 12px' }}
                >
                  Change
                </button>
              </div>
            </div>
          ) : (
            <div className="card" data-testid="review-selected-hotel-card" style={{ background: '#FFFFFF', border: '1.5px solid var(--gold-border)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                <span className="pill pill-gold" style={{ fontSize: '0.7rem', fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                  <Building2 size={12} /> {userChangedHotel ? 'SELECTED HOTEL' : 'AI SELECTED HOTEL'}
                </span>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600 }}>
                  {hotelNights} night{hotelNights > 1 ? 's' : ''} · {roomsCount} rm
                </span>
              </div>

              <div
                onClick={() => setHotelDetailsOpen(true)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setHotelDetailsOpen(true); } }}
                style={{ display: 'flex', gap: '12px', alignItems: 'center', cursor: 'pointer', marginBottom: '12px' }}
              >
                {hotelThumb ? (
                  <img
                    src={hotelThumb}
                    alt={activeHotel?.name || 'Selected hotel'}
                    style={{ width: '68px', height: '68px', borderRadius: '10px', objectFit: 'cover', flexShrink: 0, border: '1px solid var(--border-subtle)' }}
                  />
                ) : (
                  <div style={{ width: '68px', height: '68px', borderRadius: '10px', background: '#FAF5F0', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, color: 'var(--burgundy)', border: '1px solid var(--gold-border)' }}>
                    <Building2 size={24} />
                  </div>
                )}
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 800, fontSize: '1.02rem', color: 'var(--burgundy)', lineHeight: 1.25 }}>
                    {activeHotel?.name || 'Katra Accommodation'}
                  </div>
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: '3px' }}>
                    Location: {activeHotel?.location || activeHotel?.landmark || 'Katra'}
                  </div>
                  <div style={{ fontSize: '0.84rem', marginTop: '4px', display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center' }}>
                    <b style={{ color: 'var(--burgundy)' }}>₹{hotelPricePerNight.toLocaleString('en-IN')} / night</b>
                    <span style={{ color: 'var(--text-muted)' }}>·</span>
                    <span style={{ fontWeight: 700, color: '#334155' }}>
                      {hotelNights} night{hotelNights > 1 ? 's' : ''} · ₹{hotelTotal.toLocaleString('en-IN')} total
                    </span>
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', borderTop: '1px solid var(--border-subtle)', paddingTop: '10px' }}>
                <button
                  type="button"
                  data-testid="review-hotel-details-btn"
                  onClick={() => setHotelDetailsOpen(true)}
                  className="btn btn-outline"
                  style={{ flex: 1, fontSize: '0.78rem', padding: '6px 12px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '5px' }}
                >
                  <Eye size={14} /> View Details
                </button>
                <button
                  type="button"
                  data-testid="change-hotel-btn"
                  onClick={() => setShowHotelSelector(true)}
                  className="btn btn-secondary"
                  style={{ flex: 1, fontSize: '0.78rem', padding: '6px 12px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '5px' }}
                >
                  <Edit3 size={14} /> Change Hotel
                </button>
              </div>
            </div>
          )}

          {/* 3. SELECTED TRANSPORT */}
          {ownVehicle ? (
            <div className="card" data-testid="review-own-vehicle-card" style={{ background: '#FFFDF9', border: '1.5px solid #F59E0B' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}>
                <div>
                  <span className="pill" style={{ background: '#FEF3C7', color: '#92400E', fontSize: '0.7rem', fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                    <Car size={12} /> OWN VEHICLE / SELF-DRIVE
                  </span>
                  <div style={{ fontWeight: 800, fontSize: '0.96rem', color: 'var(--burgundy)', marginTop: '4px' }}>
                    {origin || 'Origin'} → Katra (Personal Vehicle)
                  </div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                    No public carrier booked · Parking available at Katra Shrine lots (₹0 ticket fare).
                  </div>
                </div>
                <button type="button" onClick={() => onEditCategory('dates')} className="btn btn-outline" style={{ fontSize: '0.75rem', padding: '5px 12px' }}>
                  Edit Trip
                </button>
              </div>
            </div>
          ) : !transportSelected ? (
            <div className="card" data-testid="review-self-transport-card" style={{ background: '#F8FAFC', border: '1.5px solid #CBD5E1' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}>
                <div>
                  <span className="pill" style={{ background: '#E2E8F0', color: '#475569', fontSize: '0.7rem', fontWeight: 700 }}>
                    SELF-ARRANGED TRANSPORT
                  </span>
                  <div style={{ fontWeight: 800, fontSize: '0.95rem', color: '#334155', marginTop: '4px' }}>
                    No Carrier Included (₹0)
                  </div>
                </div>
                <button type="button" onClick={() => onEditCategory('transport')} className="btn btn-outline" style={{ fontSize: '0.75rem', padding: '5px 12px' }}>
                  Change
                </button>
              </div>
            </div>
          ) : (
            <div className="card" data-testid="review-selected-transport-card" style={{ background: '#FFFFFF', border: '1.5px solid var(--gold-border)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px', flexWrap: 'wrap', gap: '6px' }}>
                <span className="pill pill-gold" style={{ fontSize: '0.7rem', fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                  {isFlight ? <Plane size={12} /> : trSummary.isBus ? <Bus size={12} /> : <Train size={12} />}
                  {userChangedTransport ? `SELECTED ${mode}` : `AI SELECTED ${mode}`}
                </span>
                <span style={{ fontSize: '0.72rem', fontWeight: 700, color: isFareUnavailable ? '#856404' : '#155724' }}>
                  {transportDataTier}
                </span>
              </div>

              <div
                onClick={() => setTransportDetailsOpen(true)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setTransportDetailsOpen(true); } }}
                style={{ cursor: 'pointer', marginBottom: '12px' }}
              >
                <div style={{ fontWeight: 800, fontSize: '1.02rem', color: 'var(--burgundy)' }}>
                  {operator}{serviceNo ? ` · ${serviceNo}` : ''}
                </div>
                <div style={{ fontSize: '0.82rem', color: 'var(--text-dark)', marginTop: '3px', display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                  <span>{origin} → {trDestination}</span>
                  <span>·</span>
                  <span>Dep: <b>{depTime}</b></span>
                  {durationStr && (
                    <>
                      <span>·</span>
                      <span><Clock size={11} style={{ verticalAlign: 'middle' }} /> {durationStr}</span>
                    </>
                  )}
                </div>
                <div style={{ fontSize: '0.84rem', marginTop: '5px', color: 'var(--burgundy)', fontWeight: 700 }}>
                  {isFareUnavailable
                    ? (isFlight ? 'Indicative Airline Fare (Confirm on portal)' : isTrain ? 'Fare via IRCTC portal (139 / irctc.co.in)' : 'Tariff payable at bus counter')
                    : `Estimated Fare: ₹${transportFareTotal.toLocaleString('en-IN')} (${pax} ${pax === 1 ? 'traveller' : 'travellers'})`}
                </div>
              </div>

              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', borderTop: '1px solid var(--border-subtle)', paddingTop: '10px' }}>
                <button
                  type="button"
                  data-testid="review-transport-details-btn"
                  onClick={() => setTransportDetailsOpen(true)}
                  className="btn btn-outline"
                  style={{ flex: 1, fontSize: '0.78rem', padding: '6px 12px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '5px' }}
                >
                  <Eye size={14} /> View Details
                </button>
                <button
                  type="button"
                  data-testid="change-transport-btn"
                  onClick={() => {
                    if (availableOptions.length > 0) {
                      setShowTransportSelector(true);
                    } else {
                      onEditCategory('transport');
                    }
                  }}
                  className="btn btn-secondary"
                  style={{ flex: 1, fontSize: '0.78rem', padding: '6px 12px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '5px' }}
                >
                  <Edit3 size={14} /> Change Transport
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Right Column: Other Details (Compact/Expandable) + Cost Summary */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {/* 4. OTHER BOOKING DETAILS */}
          <div className="card" style={{ background: '#FFFFFF' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
              <div style={{ fontFamily: 'var(--font-serif)', fontWeight: 800, fontSize: '1.02rem', color: 'var(--burgundy)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <CheckCircle2 size={16} /> Other Booking Details
              </div>
              <span className="pill" style={{ background: '#F0EAE1', color: 'var(--burgundy)', fontSize: '0.68rem', fontWeight: 700 }}>
                Free RFID Entry
              </span>
            </div>

            <div style={{ fontSize: '0.84rem', color: 'var(--text-dark)', display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                <span style={{ color: 'var(--text-muted)' }}>Darshan Category:</span>
                <b>{slotCategory} ({slot.slot_date || travelDate})</b>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                <span style={{ color: 'var(--text-muted)' }}>Shrine Registration Fee:</span>
                <b style={{ color: '#155724' }}>{darshanTotal === 0 ? '₹0 (RFID at Katra)' : `₹${darshanTotal.toLocaleString('en-IN')}`}</b>
              </div>
              {pilgrimsList.length > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                  <span style={{ color: 'var(--text-muted)' }}>Travellers Entered:</span>
                  <b>{pilgrimsList.map((p) => p.full_name || 'Pilgrim').join(', ')}</b>
                </div>
              )}
            </div>

            <div style={{ marginTop: '10px', paddingTop: '8px', borderTop: '1px solid var(--border-subtle)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                {durationDays}-Day Itinerary · {feasiblePlaces.length} Sightseeing Spot(s)
              </span>
              <button
                type="button"
                data-testid="toggle-itinerary-details-btn"
                onClick={() => setShowItineraryDetails((prev) => !prev)}
                style={{
                  background: 'none',
                  border: 'none',
                  color: 'var(--burgundy)',
                  fontSize: '0.78rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                }}
              >
                {showItineraryDetails ? 'Hide Itinerary' : 'View Itinerary'}
                {showItineraryDetails ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
              </button>
            </div>

            {showItineraryDetails && (
              <div style={{ marginTop: '12px', paddingTop: '10px', borderTop: '1px solid var(--border-subtle)' }}>
                <ItineraryTimeline
                  itinerary={itinerary}
                  daysCount={durationDays}
                  feasiblePlaces={feasiblePlaces}
                  infeasiblePlaces={infeasiblePlaces}
                  onEditCategory={onEditCategory}
                />
              </div>
            )}
          </div>

          {/* 5. COST SUMMARY */}
          <div className="card" data-testid="review-cost-summary-card" style={{ background: 'var(--gold-subtle)', border: '1.5px solid var(--gold-border)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
              <div style={{ fontFamily: 'var(--font-serif)', fontWeight: 800, fontSize: '1.05rem', color: 'var(--burgundy)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Coins size={16} /> Cost Summary
              </div>
              <button
                type="button"
                onClick={() => onEditCategory('budget')}
                className="btn btn-outline"
                style={{ fontSize: '0.74rem', padding: '4px 10px', background: '#FFFFFF' }}
              >
                Adjust Budget
              </button>
            </div>

            <div style={{ fontSize: '0.82rem', color: 'var(--text-dark)', display: 'flex', flexDirection: 'column', gap: '6px', marginBottom: '10px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>Transport ({ownVehicle ? 'Own Vehicle' : !transportSelected ? 'Excluded' : `${mode}, ${pax} pax`}):</span>
                <b style={{ color: isFareUnavailable && isTransportActive ? '#856404' : 'inherit' }}>
                  {!isTransportActive ? '₹0' : isFareUnavailable ? 'Payable on carrier portal' : `₹${(effectiveTransportFareTotal || 0).toLocaleString('en-IN')} (Est.)`}
                </b>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>Accommodation ({isHotelActive ? `${roomsCount} rm × ${hotelNights} n` : 'Excluded'}):</span>
                <b>{isHotelActive ? `₹${effectiveHotelTotal.toLocaleString('en-IN')} (Indicative)` : '₹0'}</b>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>Shrine Darshan Entry:</span>
                <b style={{ color: '#155724' }}>{darshanTotal === 0 ? '₹0 (Confirmed Free)' : `₹${darshanTotal.toLocaleString('en-IN')}`}</b>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', color: '#856404' }}>
                <span>Local Transfers & Meals (Est.):</span>
                <b>₹{totalEstimated.toLocaleString('en-IN')}</b>
              </div>
            </div>

            <div style={{ background: '#FFFFFF', borderRadius: '10px', padding: '10px 14px', border: '1.5px solid var(--gold-border)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                    {isBudgetIncomplete ? 'Estimated Subtotal (Excl. Portal Fare)' : 'Estimated Total'}
                  </div>
                  <div style={{ fontSize: isBudgetIncomplete ? '1.15rem' : '1.4rem', fontWeight: 800, color: isBudgetIncomplete ? '#856404' : 'var(--burgundy)' }}>
                    {isBudgetIncomplete
                      ? `₹${(verifiedDirectTotal + totalEstimated).toLocaleString('en-IN')} + Carrier Fare`
                      : `₹${grandTotal.toLocaleString('en-IN')}`}
                  </div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', textTransform: 'uppercase' }}>Per Person</div>
                  <div style={{ fontSize: '1.1rem', fontWeight: 800, color: 'var(--burgundy-dark)' }}>
                    {costPerPerson !== null ? `₹${costPerPerson.toLocaleString('en-IN')}` : 'Pending Fare'}
                  </div>
                </div>
              </div>

              {targetBudget !== null && (
                <div style={{ marginTop: '8px', paddingTop: '6px', borderTop: '1px solid var(--border-subtle)', fontSize: '0.78rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>Target Budget: <b>₹{targetBudget.toLocaleString('en-IN')}</b></span>
                  {isWithinBudget ? (
                    <span className="pill pill-success" style={{ fontSize: '0.7rem' }}>
                      Within Budget (Surplus ₹{remainingBudget?.toLocaleString('en-IN')})
                    </span>
                  ) : (
                    <span className="pill" style={{ background: '#FEE2E2', color: '#991B1B', fontSize: '0.7rem' }}>
                      Over by ₹{Math.abs(remainingBudget || 0).toLocaleString('en-IN')}
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* FINAL ACTION */}
      <div
        className="card"
        style={{
          background: 'linear-gradient(135deg, #FFFCF7 0%, #FFF9F0 100%)',
          border: '2px solid var(--gold-primary)',
          borderRadius: '16px',
          padding: '1.25rem',
          textAlign: 'center',
        }}
      >
        <div style={{ fontFamily: 'var(--font-serif)', fontSize: '1.15rem', fontWeight: 800, color: 'var(--burgundy)', marginBottom: '6px' }}>
          Ready for Final Review &amp; Confirmation
        </div>
        <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)', marginBottom: '1rem' }}>
          Nothing is booked or charged until you confirm and authenticate on the next screen.
        </p>
        <div style={{ display: 'flex', gap: '12px', justifyContent: 'center', flexWrap: 'wrap' }}>
          <button
            type="button"
            data-testid="confirm-selections-continue-btn"
            onClick={onConfirmSelections}
            className="btn btn-primary"
            style={{ padding: '0.75rem 2rem', fontSize: '0.94rem', fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: '8px' }}
          >
            <Check size={16} /> {t('common.confirm', 'Confirm Selections & Continue')} <ArrowRight size={16} />
          </button>
          <button
            type="button"
            data-testid="change-my-selections-btn"
            onClick={() => setShowCategorySelector(!showCategorySelector)}
            className="btn btn-outline"
            style={{ padding: '0.75rem 1.5rem', fontSize: '0.9rem', fontWeight: 700, borderColor: 'var(--gold-primary)', color: 'var(--burgundy)', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
          >
            <Edit3 size={15} /> {t('common.edit', 'Change Selections')}
          </button>
        </div>
      </div>

      {/* ========================================================= */}
      {/* MODAL 1: HOTEL DETAILS                                    */}
      {/* ========================================================= */}
      {hotelDetailsOpen && activeHotel && (
        <div
          data-testid="review-hotel-details-modal"
          role="dialog"
          aria-modal="true"
          onClick={() => setHotelDetailsOpen(false)}
          style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.55)', zIndex: 1200, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}
        >
          <div onClick={(e) => e.stopPropagation()} style={{ background: '#FFFFFF', borderRadius: '16px', maxWidth: '540px', width: '100%', maxHeight: '85vh', overflowY: 'auto', padding: '20px', border: '1.5px solid var(--gold-border)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '10px', marginBottom: '12px' }}>
              <div>
                <span className="pill pill-gold" style={{ fontSize: '0.7rem', fontWeight: 700 }}>{activeHotel.category || 'Stay'}</span>
                <h3 style={{ margin: '6px 0 2px', color: 'var(--burgundy)', fontSize: '1.2rem' }}>{activeHotel.name}</h3>
                <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>{activeHotel.address || activeHotel.location || 'Katra'}</div>
              </div>
              <button type="button" onClick={() => setHotelDetailsOpen(false)} aria-label="Close hotel details" style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '4px' }}>
                <X size={18} />
              </button>
            </div>

            {hotelThumb && (
              <img src={hotelThumb} alt={activeHotel.name} style={{ width: '100%', height: '180px', objectFit: 'cover', borderRadius: '12px', marginBottom: '12px' }} />
            )}

            {activeHotel.description && (
              <p style={{ fontSize: '0.86rem', color: '#334155', lineHeight: 1.5, marginBottom: '12px' }}>{activeHotel.description}</p>
            )}

            <div style={{ background: '#FAF5F0', borderRadius: '10px', padding: '10px 12px', fontSize: '0.84rem', marginBottom: '12px' }}>
              <div><b>Price Breakdown:</b> ₹{hotelPricePerNight.toLocaleString('en-IN')} / night × {roomsCount} room(s) × {hotelNights} night(s) = <b>₹{hotelTotal.toLocaleString('en-IN')}</b></div>
              {activeHotel.check_in_time && <div style={{ marginTop: '4px' }}><b>Check-in / Check-out:</b> {activeHotel.check_in_time} / {activeHotel.check_out_time || 'Standard'}</div>}
              {activeHotel.distance_to_banganga_km != null && <div style={{ marginTop: '4px' }}><b>Distance to Banganga:</b> ~{activeHotel.distance_to_banganga_km} km</div>}
            </div>

            {Array.isArray(activeHotel.tariffs) && activeHotel.tariffs.length > 0 && (
              <div style={{ marginBottom: '12px' }}>
                <div style={{ fontWeight: 700, fontSize: '0.82rem', color: 'var(--burgundy)', marginBottom: '6px' }}>Available Room Categories</div>
                {activeHotel.tariffs.map((rf, idx) => (
                  <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', padding: '5px 0', borderBottom: '1px solid #F1ECE6' }}>
                    <span>{rf.room_category || rf.type}</span>
                    <b>₹{Number(rf.tariff_min_inr || rf.price || hotelPricePerNight).toLocaleString('en-IN')}{rf.tariff_max_inr && rf.tariff_max_inr !== rf.tariff_min_inr ? `–₹${Number(rf.tariff_max_inr).toLocaleString('en-IN')}` : ''}</b>
                  </div>
                ))}
              </div>
            )}

            {hotelAmenities.length > 0 && (
              <div style={{ marginBottom: '12px' }}>
                <div style={{ fontWeight: 700, fontSize: '0.82rem', color: 'var(--burgundy)', marginBottom: '6px' }}>Facilities</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                  {hotelAmenities.map((am, i) => (
                    <span key={i} className="pill" style={{ background: '#F2EAE4', color: 'var(--burgundy)', fontSize: '0.74rem' }}>{am}</span>
                  ))}
                </div>
              </div>
            )}

            {(activeHotel.phone || activeHotel.official_website || activeHotel.booking_channel) && (
              <div style={{ fontSize: '0.8rem', color: '#475569', display: 'flex', flexDirection: 'column', gap: '4px', borderTop: '1px solid #E2E8F0', paddingTop: '10px' }}>
                {activeHotel.phone && <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}><Phone size={13} /> {activeHotel.phone}</span>}
                {activeHotel.official_website && (
                  <a href={activeHotel.official_website} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--burgundy)', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                    <Globe size={13} /> Official Property Portal
                  </a>
                )}
                {activeHotel.tariff_disclaimer && <span style={{ fontStyle: 'italic', color: '#64748B' }}>{activeHotel.tariff_disclaimer}</span>}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* MODAL 2: CHANGE HOTEL (ON DEMAND ONLY)                    */}
      {/* ========================================================= */}
      {showHotelSelector && (
        <div
          data-testid="inline-hotel-selector"
          role="dialog"
          aria-modal="true"
          onClick={() => setShowHotelSelector(false)}
          style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.55)', zIndex: 1200, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}
        >
          <div onClick={(e) => e.stopPropagation()} style={{ background: '#FFFFFF', borderRadius: '16px', maxWidth: '640px', width: '100%', maxHeight: '85vh', overflowY: 'auto', padding: '20px', border: '1.5px solid var(--gold-border)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <div>
                <h3 style={{ margin: 0, color: 'var(--burgundy)', fontSize: '1.15rem' }}>Choose Katra Hotel ({hotelNights} Nights)</h3>
                <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Selecting a property updates your review & cost estimate immediately.</div>
              </div>
              <button type="button" onClick={() => setShowHotelSelector(false)} aria-label="Close hotel selector" style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '4px' }}>
                <X size={18} />
              </button>
            </div>

            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginBottom: '12px' }}>
              {WEB_BOOKING_HOTEL_CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setHotelCategoryFilter(cat)}
                  className={`btn ${hotelCategoryFilter === cat ? 'btn-primary' : 'btn-outline'}`}
                  style={{ fontSize: '0.75rem', padding: '4px 10px' }}
                >
                  {cat}
                </button>
              ))}
            </div>

            {filteredHotels.length === 0 ? (
              <div style={{ padding: '16px', background: '#FAF5F0', borderRadius: '10px', fontSize: '0.86rem', color: 'var(--text-muted)' }}>
                No matching properties found in the "{hotelCategoryFilter}" category. Choose "All" to compare all available stays.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {filteredHotels.map((h, i) => {
                  const isSelected = activeHotel?.name === h.name;
                  const nightly = Number(h.price_per_night || h.price || 0);
                  const totalStay = nightly * roomsCount * hotelNights;
                  return (
                    <div
                      key={h.id || h.property_id || i}
                      data-testid={`hotel-option-${i}`}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '10px',
                        padding: '10px 12px',
                        borderRadius: '10px',
                        border: isSelected ? '2px solid var(--burgundy)' : '1px solid #E2E8F0',
                        background: isSelected ? '#FDF7F8' : '#FFFFFF',
                      }}
                    >
                      <div style={{ flex: 1 }}>
                        <div style={{ fontWeight: 800, fontSize: '0.9rem', color: isSelected ? 'var(--burgundy)' : '#1E293B' }}>
                          {h.name} {isSelected && <span style={{ fontSize: '0.72rem', color: '#155724' }}> (Current)</span>}
                        </div>
                        <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                          {h.category} · {h.location || 'Katra'}
                        </div>
                        <div style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--burgundy)', marginTop: '2px' }}>
                          ₹{nightly.toLocaleString('en-IN')} / night · ₹{totalStay.toLocaleString('en-IN')} total
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleSelectHotel(h)}
                        className={`btn ${isSelected ? 'btn-primary' : 'btn-outline'}`}
                        style={{ padding: '6px 14px', fontSize: '0.78rem' }}
                      >
                        {isSelected ? 'Selected' : 'Select'}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* MODAL 3: TRANSPORT DETAILS                                */}
      {/* ========================================================= */}
      {transportDetailsOpen && isTransportActive && (
        <div
          data-testid="review-transport-details-modal"
          role="dialog"
          aria-modal="true"
          onClick={() => setTransportDetailsOpen(false)}
          style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.55)', zIndex: 1200, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}
        >
          <div onClick={(e) => e.stopPropagation()} style={{ background: '#FFFFFF', borderRadius: '16px', maxWidth: '520px', width: '100%', padding: '20px', border: '1.5px solid var(--gold-border)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '12px' }}>
              <div>
                <span className="pill pill-gold" style={{ fontSize: '0.7rem', fontWeight: 700 }}>{mode}</span>
                <h3 style={{ margin: '6px 0 2px', color: 'var(--burgundy)', fontSize: '1.15rem' }}>
                  {operator}{serviceNo ? ` · ${serviceNo}` : ''}
                </h3>
                <div style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>{origin} → {trDestination}</div>
              </div>
              <button type="button" onClick={() => setTransportDetailsOpen(false)} aria-label="Close transport details" style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '4px' }}>
                <X size={18} />
              </button>
            </div>

            <div style={{ background: '#FAF5F0', borderRadius: '10px', padding: '10px 12px', fontSize: '0.84rem', display: 'flex', flexDirection: 'column', gap: '6px', marginBottom: '12px' }}>
              <div><b>Departure / Arrival:</b> {depTime} → {arrTime}</div>
              {durationStr && <div><b>Duration:</b> {durationStr}</div>}
              <div><b>Passengers:</b> {pax}</div>
              <div><b>Data Tier:</b> {transportDataTier}</div>
              <div>
                <b>Fare:</b>{' '}
                {isFareUnavailable
                  ? (isFlight ? 'Dynamic airfare payable on airline portal' : isTrain ? 'Dynamic fare payable on IRCTC' : 'Payable at counter')
                  : `₹${farePerPerson.toLocaleString('en-IN')} / pax · ₹${transportFareTotal.toLocaleString('en-IN')} total`}
              </div>
            </div>

            {tr.restrictions && (
              <div style={{ fontSize: '0.8rem', color: '#856404', background: '#FFFBEB', border: '1px solid #FDE68A', borderRadius: '8px', padding: '8px 10px' }}>
                {tr.restrictions}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* MODAL 4: CHANGE TRANSPORT (ON DEMAND ONLY)                */}
      {/* ========================================================= */}
      {showTransportSelector && (
        <div
          data-testid="inline-transport-selector"
          role="dialog"
          aria-modal="true"
          onClick={() => setShowTransportSelector(false)}
          style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.55)', zIndex: 1200, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}
        >
          <div onClick={(e) => e.stopPropagation()} style={{ background: '#FFFFFF', borderRadius: '16px', maxWidth: '640px', width: '100%', maxHeight: '85vh', overflowY: 'auto', padding: '20px', border: '1.5px solid var(--gold-border)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <div>
                <h3 style={{ margin: 0, color: 'var(--burgundy)', fontSize: '1.15rem' }}>Change Intercity Transport</h3>
                <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Compare alternative transport modes for {origin || 'your route'} → {tripDestination}.</div>
              </div>
              <button type="button" onClick={() => setShowTransportSelector(false)} aria-label="Close transport selector" style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '4px' }}>
                <X size={18} />
              </button>
            </div>

            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginBottom: '12px' }}>
              {BOOKING_TRANSPORT_CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setTransportCategoryFilter(cat.id)}
                  className={`btn ${transportCategoryFilter === cat.id ? 'btn-primary' : 'btn-outline'}`}
                  style={{ fontSize: '0.75rem', padding: '4px 10px' }}
                >
                  {cat.label}
                </button>
              ))}
            </div>

            {filteredTransportOptions.length === 0 ? (
              <div style={{ padding: '16px', background: '#FAF5F0', borderRadius: '10px', fontSize: '0.86rem', color: 'var(--text-muted)' }}>
                No {transportCategoryFilter === 'All' ? 'transport' : transportCategoryFilter.toLowerCase()} options match this route. Switch category or{' '}
                <button type="button" onClick={() => { setShowTransportSelector(false); onEditCategory('transport'); }} style={{ background: 'none', border: 'none', color: 'var(--burgundy)', fontWeight: 700, textDecoration: 'underline', cursor: 'pointer' }}>
                  open full transport search
                </button>.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {filteredTransportOptions.map((opt, idx) => {
                  const s = getTransportSummary(opt, req.origin || '', pax);
                  const isSelected = isOptionSame(option, opt);
                  return (
                    <div
                      key={s.tr.id || idx}
                      data-testid={`transport-option-${idx}`}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '10px',
                        padding: '10px 12px',
                        borderRadius: '10px',
                        border: isSelected ? '2px solid var(--burgundy)' : '1px solid #E2E8F0',
                        background: isSelected ? '#FDF7F8' : '#FFFFFF',
                      }}
                    >
                      <div style={{ flex: 1 }}>
                        <div style={{ fontWeight: 800, fontSize: '0.9rem', color: isSelected ? 'var(--burgundy)' : '#1E293B' }}>
                          {s.mode}: {s.operator}{s.serviceNo ? ` · ${s.serviceNo}` : ''} {isSelected && <span style={{ fontSize: '0.72rem', color: '#155724' }}>(Current)</span>}
                        </div>
                        <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                          {s.origin} → {s.destination} · {s.depTime} ({s.dataTier})
                        </div>
                        <div style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--burgundy)', marginTop: '2px' }}>
                          {s.isFareUnavailable ? 'Dynamic carrier fare' : `Est. ₹${s.transportFareTotal.toLocaleString('en-IN')} (${pax} pax)`}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleChooseTransportOption(opt)}
                        className={`btn ${isSelected ? 'btn-primary' : 'btn-outline'}`}
                        style={{ padding: '6px 14px', fontSize: '0.78rem' }}
                      >
                        {isSelected ? 'Selected' : 'Select'}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

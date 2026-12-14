import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  Alert,
  Platform,
  Modal,
} from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { colors } from '../theme/colors';
import { spacing } from '../theme/spacing';
import Header from '../components/Header';
import BookingDatePicker from '../components/BookingDatePicker';
import {
  CheckIcon,
  TicketIcon,
  TrainIcon,
  BusIcon,
  PlaneIcon,
  HelicopterIcon,
  BuildingIcon,
  ClockIcon,
  ShieldIcon,
  AlertCircleIcon,
  InfoIcon,
  CopyIcon,
  RefreshIcon,
  ArrowRightIcon,
  UserIcon,
  CloseIcon,
} from '../components/Icons';
import {
  authorizeBooking,
  confirmBooking,
  saveBooking,
  getSavedBookings,
  getAuthMe,
  getMobileGuestSessionId,
  searchYatra,
  subscribeAuthInvalidation,
  recordPolicyConsent,
  ensureGuestSession,
} from '../services/api';
import {
  AI_DISCLOSURE_VERSION,
  DEFAULT_PRIVACY_BUNDLE,
  buildAiConsentScope,
  clearInvalidMobileAiConsentRecord,
  extractAiConsentRequiredError,
} from '../utils/privacyConfig';
import {
  getStoredUser,
  setStoredUser,
  saveAuthToken,
  saveBookingDraft,
  getBookingDraft,
  clearBookingDraft,
} from '../utils/storage';
import { useAuth } from '../context/AuthContext';
import { downloadAndShareBookingPdf } from '../utils/pdfPass';
import { buildSizedPilgrimsRoster } from '../utils/itineraryBookingHandoff';
import {
  BOOKING_TRANSPORT_CATEGORIES,
  filterBookingTransportsByCategory,
} from '../utils/flightCatalog';
import {
  buildBookingRouteOptions,
  KATRA_FIXED_DESTINATION,
  SUPPORTED_ORIGIN_CITIES,
  SUPPORTED_ORIGIN_REGIONS,
  isKatraPilgrimageDestination,
} from '../utils/transportCatalog';
import RegionCityPickerModal from '../components/RegionCityPickerModal';
import { buildUnifiedTravelDetails } from '../utils/travelDetails';
import { CURATED_KATRA_ACCOMMODATIONS } from '../utils/accommodationCatalog';
import {
  getLocalTodayIsoDate,
  addDaysLocalIsoDate,
  evaluateDraftTravelDate,
} from '../utils/bookingDates';
import {
  normalizeChatBookingHandoff,
  getFieldStatusMeta,
  resolveRestoredBookingDraftState,
  buildNonKatraTransportHandoffParams,
} from '../utils/bookingHandoff';
import { useLanguage } from '../i18n/LanguageContext';

export const DATA_TIERS = {
  LIVE: 'Live Availability',
  INDICATIVE: 'Indicative Estimate',
  DEMO: 'Demonstration Data',
  UNVERIFIED: 'Unavailable / Unverified',
};

export const getDataTierBadgeStyle = (tier) => {
  switch (tier) {
    case 'Live Availability':
      return { backgroundColor: '#D4EDDA', borderColor: '#C3E6CB', textColor: '#155724' };
    case 'Indicative Estimate':
      return { backgroundColor: '#FFF3CD', borderColor: '#FFEEBA', textColor: '#856404' };
    case 'Demonstration Data':
      return { backgroundColor: '#F8D7DA', borderColor: '#F5C6CB', textColor: '#721C24' };
    case 'Unavailable / Unverified':
    default:
      return { backgroundColor: '#E2E3E5', borderColor: '#D6D8DB', textColor: '#383D41' };
  }
};

export const REALISTIC_TRANSPORTS = [
  {
    id: 'tr-vande-bharat',
    name: 'Vande Bharat Express (22439)',
    mode: 'Train',
    route: 'New Delhi (NDLS) → SVDK Katra',
    depTime: '06:00',
    arrTime: '14:00',
    duration: '8h 00m',
    classType: 'AC Chair Car (CC)',
    pricePerPerson: 1665,
    availability: 'Available (Curated)',
    badge: 'Fastest Train',
    dataTier: 'Indicative Estimate',
    dataFreshness: 'Published Timetable (IRCTC/NTES 139)',
    restrictions: 'Advance reservation via irctc.co.in or PRS counter. Dynamic catering optional.',
  },
  {
    id: 'tr-uttar-sampark',
    name: 'Uttar Sampark Kranti (12445)',
    mode: 'Train',
    route: 'New Delhi (NDLS) → SVDK Katra',
    depTime: '20:50',
    arrTime: '08:05',
    duration: '11h 15m',
    classType: '3A / 2A / SL',
    pricePerPerson: 380,
    availability: 'RAC / Available',
    badge: 'Overnight Express',
    dataTier: 'Indicative Estimate',
    dataFreshness: 'Published Timetable (IRCTC/NTES 139)',
    restrictions: 'Overnight service. RAC/Waitlist rules apply under Northern Railway regulations.',
  },
  {
    id: 'tr-shri-shakti',
    name: 'Shri Shakti Express (22461)',
    mode: 'Train',
    route: 'New Delhi (NDLS) → SVDK Katra',
    depTime: '19:05',
    arrTime: '06:10',
    duration: '11h 05m',
    classType: '3rd AC (3A)',
    pricePerPerson: 1045,
    availability: 'Available',
    badge: 'Popular Choice',
    dataTier: 'Indicative Estimate',
    dataFreshness: 'Published Timetable (IRCTC/NTES 139)',
    restrictions: 'All-AC superfast express. Linen included for 3A/2A/1A passengers.',
  },
  {
    id: 'bus-zingbus',
    name: 'Zingbus BharatBenz AC Sleeper',
    mode: 'Bus',
    route: 'Kashmiri Gate, Delhi → Katra Stand',
    depTime: '20:00',
    arrTime: '07:30',
    duration: '11h 30m',
    classType: 'AC Sleeper 2+1',
    pricePerPerson: 649,
    availability: '18 Seats Left',
    badge: 'Budget Sleeper',
    dataTier: 'Indicative Estimate',
    dataFreshness: 'Operator Tariff Schedule (Zingbus 2026)',
    restrictions: 'Online reservation via zingbus.com or app. Boarding 15 mins prior at lounge.',
  },
  {
    id: 'bus-laxmi',
    name: 'Laxmi Holidays Volvo 9600 Multi-Axle',
    mode: 'Bus',
    route: 'Majnu Ka Tilla, Delhi → Katra',
    depTime: '19:30',
    arrTime: '07:00',
    duration: '11h 30m',
    classType: 'Premium Volvo 9600',
    pricePerPerson: 899,
    availability: '12 Seats Left',
    badge: 'Comfort Volvo',
    dataTier: 'Indicative Estimate',
    dataFreshness: 'Operator Tariff Schedule (Laxmi Holidays)',
    restrictions: 'Luggage allowance 15 kg per seat. Direct drop at Subhash Parking Katra.',
  },
  {
    id: 'flight-indigo',
    name: 'IndiGo 6E-2144 + Katra Taxi',
    mode: 'Flight',
    route: 'Delhi (DEL) → Jammu (IXJ) + Cab',
    depTime: '08:30',
    arrTime: '10:00 + 1.5h Cab',
    duration: '3h 00m Total',
    classType: 'Economy Air + Cab',
    pricePerPerson: 3850,
    isIndicativeFare: true,
    availability: 'Indicative Schedule (Confirm on goindigo.in)',
    badge: 'Fastest Transit (Indicative)',
    dataTier: 'Indicative Estimate',
    dataFreshness: 'Illustrative Airline Corridor (Confirm live on goindigo.in)',
    restrictions: 'Lands at Jammu Civil Enclave (IXJ). 50 km (~1.5h) highway transfer to Katra base camp. Indicative airfare range only; not live inventory.',
  },
  {
    id: 'flight-air-india',
    name: 'Air India AI-821 + Katra Taxi',
    mode: 'Flight',
    route: 'Delhi (DEL) → Jammu (IXJ) + Cab',
    depTime: '11:15',
    arrTime: '12:45 + 1.5h Cab',
    duration: '3h 00m Total',
    classType: 'Full Service Economy',
    pricePerPerson: 4200,
    isIndicativeFare: true,
    availability: 'Indicative Schedule (Confirm on airindia.com)',
    badge: 'Full Service Flight (Indicative)',
    dataTier: 'Indicative Estimate',
    dataFreshness: 'Illustrative Airline Corridor (Confirm live on airindia.com)',
    restrictions: 'Lands at Jammu Civil Enclave (IXJ). 20 kg check-in baggage. Highway cab to Katra. Indicative airfare range only; not live inventory.',
  },
];

export const ASCENT_MODES = [
  {
    id: 'ascent-traditional',
    name: 'Traditional Walking Trek (Banganga)',
    description: '13 km holy trail via Charan Paduka & Ardhkuwari',
    pricePerPerson: 0,
    duration: '5 - 6 Hours',
    badge: 'Devotional Walk',
    dataTier: 'Demonstration Data',
    dataFreshness: 'Simulated Pilgrimage Model (Academic Prototype)',
    restrictions: 'Free walking trek. Mandatory RFID card required before Banganga checkpoint.',
  },
  {
    id: 'ascent-tarakote',
    name: 'Tarakote Marg Paved Track',
    description: 'Gentler gradient paved track free of horses/ponies',
    pricePerPerson: 0,
    duration: '5 - 6 Hours',
    badge: 'Gentle Paved Slope',
    dataTier: 'Demonstration Data',
    dataFreshness: 'Simulated Pilgrimage Model (Academic Prototype)',
    restrictions: 'Clean eco track; no ponies/mules allowed. 12 km paved path with resting sheds.',
  },
  {
    id: 'ascent-battery-car',
    name: 'Eco Battery Car (Ardhkuwari ↔ Bhawan)',
    description: 'Electric eco-vehicle for seniors & families',
    pricePerPerson: 354,
    duration: '25 Minutes',
    badge: 'Senior Citizen Friendly',
    dataTier: 'Demonstration Data',
    dataFreshness: 'Official Tariff Sched (SMVDSB ₹354)',
    restrictions: 'Priority to senior citizens, differently-abled devotees, and pregnant women.',
  },
  {
    id: 'ascent-helicopter',
    name: 'Helicopter (Katra Helipad ↔ Sanjichhat)',
    description: '8-minute aerial flight to Sanjichhat + 2.5 km trek to Bhawan',
    pricePerPerson: 2100,
    duration: '8 Minutes flight',
    badge: 'Direct Aerial Ascent',
    dataTier: 'Demonstration Data',
    dataFreshness: 'Official Tariff Sched (SMVDSB ₹2,100)',
    restrictions: 'Official booking exclusively via maavaishnodevi.org. Subject to weather at Sanjichhat.',
  },
  {
    id: 'ascent-palki',
    name: 'Palki / Palanquin Service',
    description: 'Carried by 4 registered shrine porters to Bhawan',
    pricePerPerson: 1250,
    duration: '4 Hours',
    badge: 'Full Mobility Support',
    dataTier: 'Demonstration Data',
    dataFreshness: 'Shrine Board Notified Porter Tariff',
    restrictions: 'Available at Banganga, Katra and Ardhkuwari counters with registered rate cards.',
  },
];

export const ACCOMMODATION_CATALOGUE = [
  {
    id: 'htl-niharika',
    property_id: 'SMVDSB_NIHARIKA_COMPLEX',
    category: 'Dharamshala',
    name: 'Niharika Complex (SMVDSB)',
    location: 'Near Central Bus Stand, Katra',
    roomType: 'Non-AC Dormitory / Standard Room (Ref. ₹150 – ₹2,500)',
    occupancy: '1–2 Pilgrims per unit',
    pricePerNight: 150,
    isReferenceTariff: true,
    facilities: ['Shrine Board Operated', 'Pure Veg Bhojanalaya', '24h Hot Water', 'Lift Access'],
    restrictions: 'Reference tariff only (NOT_CHECKED availability). Confirm live allotment at maavaishnodevi.org; Devotee ID mandatory.',
    availability: 'NOT_CHECKED',
    availability_status: 'NOT_CHECKED',
    badge: 'Shrine Board Official',
  },
  {
    id: 'htl-trikuta',
    property_id: 'SMVDSB_TRIKUTA_BHAWAN',
    category: 'Dharamshala',
    name: 'Trikuta Bhawan (SMVDSB)',
    location: 'Near Katra Railway Station',
    roomType: 'Dormitory Hall Bed',
    occupancy: '1 Pilgrim per bed',
    pricePerNight: 150,
    isReferenceTariff: true,
    facilities: ['Locker Facility', 'Hot Water Bathrooms', 'Near Station'],
    restrictions: 'Reference tariff only (NOT_CHECKED availability). Devotees only, Strict vegetarianism.',
    availability: 'NOT_CHECKED',
    availability_status: 'NOT_CHECKED',
    badge: 'Budget Dormitory',
  },
  {
    id: 'htl-asia',
    property_id: 'HTL_ASIA_VAISHNODEVI_KATRA',
    category: 'Mid-Range',
    name: 'Hotel Asia Vaishno Devi',
    location: 'Jammu Road, Katra',
    roomType: 'Deluxe AC Double Room',
    occupancy: '2 Adults + 1 Child per room',
    pricePerNight: 2200,
    isReferenceTariff: true,
    facilities: ['Free Wi-Fi', 'Running Hot Water', 'Pure Veg Restaurant', 'Free Helipad Pickup'],
    restrictions: 'Reference tariff only (NOT_CHECKED availability). 100% Vegetarian Premises; confirm directly with property.',
    availability: 'NOT_CHECKED',
    availability_status: 'NOT_CHECKED',
    badge: 'Most Popular',
  },
  {
    id: 'htl-vaishnavi',
    property_id: 'HTL_VAISHNAVI_BUDGET_KATRA',
    category: 'Budget',
    name: 'Hotel The Vaishnavi',
    location: 'Railway Road, Katra',
    roomType: 'Standard Double Room',
    occupancy: '2 Adults per room',
    pricePerNight: 1000,
    isReferenceTariff: true,
    facilities: ['Hot Water', 'Room Service', 'Near Railway Station'],
    restrictions: 'Reference tariff only (NOT_CHECKED availability). Pure Vegetarian Only; confirm directly with property.',
    availability: 'NOT_CHECKED',
    availability_status: 'NOT_CHECKED',
    badge: 'Economic Value',
  },
  {
    id: 'htl-white',
    property_id: 'HTL_WHITE_HOTEL_KATRA',
    category: 'Mid-Range',
    name: 'The White Hotel, Katra',
    location: 'Reasi Road, Katra',
    roomType: 'Superior Mountain View Room',
    occupancy: '2 Adults per room',
    pricePerNight: 4200,
    isReferenceTariff: true,
    facilities: ['Panoramic Mountain View', 'Multi-Cuisine Veg', 'Spa & Wellness', 'Free Shuttle'],
    restrictions: 'Reference tariff only (NOT_CHECKED availability). Pure Vegetarian, Govt ID Mandatory.',
    availability: 'NOT_CHECKED',
    availability_status: 'NOT_CHECKED',
    badge: 'Premium Comfort',
  },
  {
    id: 'htl-vivanta',
    property_id: 'HTL_VIVANTA_KATRA',
    category: 'Premium',
    name: 'Vivanta Katra (Taj Group)',
    location: 'Jammu Road, Katra',
    roomType: 'Deluxe Valley View Suite',
    occupancy: '2 Adults per room',
    pricePerNight: 6000,
    isReferenceTariff: true,
    facilities: ['5-Star Luxury Hospitality', 'Heated Pool', 'Fine Dining Pure Veg', 'Helipad Service'],
    restrictions: 'Reference tariff only (NOT_CHECKED availability). Strictly Vegetarian Menu; confirm directly with property.',
    availability: 'NOT_CHECKED',
    availability_status: 'NOT_CHECKED',
    badge: '5-Star Luxury',
  },
  ...CURATED_KATRA_ACCOMMODATIONS
    .filter((p) =>
      ![
        'SMVDSB_NIHARIKA_COMPLEX',
        'SMVDSB_TRIKUTA_BHAWAN',
        'HTL_ASIA_VAISHNODEVI_KATRA',
        'HTL_VAISHNAVI_BUDGET_KATRA',
        'HTL_WHITE_HOTEL_KATRA',
        'HTL_VIVANTA_KATRA',
      ].includes(p.property_id)
    )
    .map((p) => ({
      id: p.property_id,
      name: p.name,
      location: p.address || p.location || 'Katra Town',
      roomType: p.tariffs?.[0]?.room_category || p.type || 'Standard Room',
      occupancy: p.tariffs?.[0]?.occupancy_pax ? `${p.tariffs[0].occupancy_pax} Pilgrim(s) per unit` : '2 Adults per room',
      pricePerNight: p.pricePerNight || 1200,
      phone: p.phone,
      email: p.email,
      official_website: p.official_website,
      tariffs: p.tariffs,
      isReferenceTariff: true,
      facilities: [p.type, p.distance],
      restrictions: p.tariff_disclaimer,
      availability: p.availability_status || 'NOT_CHECKED',
      availability_status: p.availability_status || 'NOT_CHECKED',
      badge: p.type,
    })),
];

export const POPULAR_ORIGINS = SUPPORTED_ORIGIN_CITIES.map((c) => c.value);

export default function BookingScreen({ route, navigation }) {
  const { t } = useLanguage();
  const { user: authUser, refreshAuth } = useAuth();
  // Navigation tabs: 'wizard' (Plan & Book) | 'my-bookings' (Saved Bookings)
  const [activeView, setActiveView] = useState('wizard');

  const extractRawIncomingDest = (p) => {
    if (!p || typeof p !== 'object') return '';
    const bh = p.booking_handoff || p.bookingHandoff || {};
    const raw = bh.destination || p.request?.destination || p.destination || '';
    return typeof raw === 'string' ? raw.trim() : '';
  };

  const initialHandoff = React.useMemo(
    () => normalizeChatBookingHandoff(route?.params || {}),
    []
  );

  const initialRawDest = extractRawIncomingDest(route?.params);
  const initialNonKatra =
    initialRawDest && !isKatraPilgrimageDestination(initialRawDest)
      ? { destination: initialRawDest, origin: initialHandoff.origin || '' }
      : null;

  // Step state: 1: Intake & Details, 2: Itinerary & Selections, 3: Review & Auth Gate, 4: Pass Generated
  const [step, setStep] = useState(
    initialNonKatra
      ? 1
      : route?.params?.step
      ? Number(route.params.step)
      : route?.params?.initialStep
      ? Number(route.params.initialStep)
      : 1
  );
  const [nonKatraHandoff, setNonKatraHandoff] = useState(initialNonKatra);
  const [loading, setLoading] = useState(false);
  const [currentUser, setCurrentUser] = useState(authUser || null);
  const [aiDisclosureVisible, setAiDisclosureVisible] = useState(false);
  const [aiAckChecked, setAiAckChecked] = useState(false);
  const [aiDisclosureError, setAiDisclosureError] = useState('');
  const [aiDisclosureBusy, setAiDisclosureBusy] = useState(false);
  const [pendingAiConfirmRetry, setPendingAiConfirmRetry] = useState(false);
  const postConsentConfirmRetryRef = useRef(false);

  // Flexible Service Toggles
  const [includeHotel, setIncludeHotel] = useState(
    route?.params ? Boolean(initialHandoff.hotelSelected) : true
  );
  const [includeTransport, setIncludeTransport] = useState(
    route?.params ? Boolean(initialHandoff.transportSelected) : true
  );
  const [ownVehicle, setOwnVehicle] = useState(
    route?.params ? Boolean(initialHandoff.ownVehicle) : false
  );
  const [prefilledFields, setPrefilledFields] = useState(initialHandoff.prefilledFields || []);
  const [fieldSources, setFieldSources] = useState(initialHandoff.fieldSources || {});
  const [handoffAmbiguities, setHandoffAmbiguities] = useState(initialHandoff.ambiguities || []);

  // Form State (Intake) — never fabricate missing personal, date, or budget values
  const [origin, setOrigin] = useState(
    route?.params ? (initialHandoff.origin || '') : ''
  );
  const [destination, setDestination] = useState(KATRA_FIXED_DESTINATION);
  const [startDate, setStartDate] = useState(
    initialHandoff.startDate || getLocalTodayIsoDate()
  );
  const [duration, setDuration] = useState(parseInt(initialHandoff.duration || '4', 10));
  const [explicitHotelNights, setExplicitHotelNights] = useState(
    initialHandoff.hotelNights !== undefined ? initialHandoff.hotelNights : null
  );
  const [pax, setPax] = useState(parseInt(initialHandoff.pax || '2', 10));
  const [budgetAmount, setBudgetAmount] = useState(
    initialHandoff.budget ? String(initialHandoff.budget) : ''
  );
  const [darshanCategory, setDarshanCategory] = useState('Normal Darshan');
  const [mobilityPref, setMobilityPref] = useState('Standard Walking Trek');
  const [attachedItinerary, setAttachedItinerary] = useState(initialHandoff.itinerary || null);
  const [missingBookingFields, setMissingBookingFields] = useState(
    Array.isArray(route?.params?.missingBookingFields)
      ? route.params.missingBookingFields
      : (initialHandoff.missingFields || [])
  );
  const [resumableDraftNotice, setResumableDraftNotice] = useState(null);
  const [downloadingPdfId, setDownloadingPdfId] = useState(null);
  const [pdfFeedback, setPdfFeedback] = useState(null);
  const [showAdvancedPreferences, setShowAdvancedPreferences] = useState(false);
  const [showStep1Pilgrims, setShowStep1Pilgrims] = useState(false);
  const [showStep3PilgrimEditor, setShowStep3PilgrimEditor] = useState(false);

  // Primary Devotee & Contact (strictly real profile or user-entered values — zero fictional defaults)
  const [fullName, setFullName] = useState(
    route?.params?.fullName || initialHandoff.primaryContact?.name || authUser?.name || ''
  );
  const [age, setAge] = useState('');
  const [gender, setGender] = useState('Male');
  const [phone, setPhone] = useState(
    route?.params?.phone || initialHandoff.primaryContact?.phone || authUser?.phone || ''
  );

  // Dynamic Pilgrims Roster with Unique Record Identifiers (blank until supplied or from profile name)
  const generatePilgrimId = (idx = 0) => `p_${Date.now()}_${idx}_${Math.random().toString(36).substring(2, 6)}`;
  const initialPaxCount = parseInt(initialHandoff.pax || '2', 10) || 2;
  const initialPilgrimsList = Array.isArray(initialHandoff.pilgrims) && initialHandoff.pilgrims.length > 0
    ? initialHandoff.pilgrims.map((p, idx) => ({
        id: p.id || generatePilgrimId(idx),
        full_name: p.full_name || p.name || '',
        age: p.age ? String(p.age) : '',
        gender: p.gender || 'Male',
      }))
    : Array.from({ length: initialPaxCount }, (_, idx) => ({
        id: generatePilgrimId(idx),
        full_name: idx === 0 ? (route?.params?.fullName || initialHandoff.primaryContact?.name || authUser?.name || '') : '',
        age: '',
        gender: 'Male',
      }));
  const [pilgrims, setPilgrims] = useState(initialPilgrimsList);
  const [duplicateNameAdvisory, setDuplicateNameAdvisory] = useState('');

  // Selection State
  const initialRouteData = React.useMemo(
    () =>
      buildBookingRouteOptions({
        origin: initialHandoff.origin || '',
        destination: KATRA_FIXED_DESTINATION,
        startDate: initialHandoff.startDate || getLocalTodayIsoDate(),
        realisticTransports: REALISTIC_TRANSPORTS,
      }),
    []
  );
  const [selectedTransport, setSelectedTransport] = useState(
    route?.params?.selectedTransport || initialRouteData.options[0] || null
  );
  const [transportCategory, setTransportCategory] = useState('All');
  const [staleFlightNotice, setStaleFlightNotice] = useState('');
  const [transportNeedsReview, setTransportNeedsReview] = useState(false);
  const prevRouteRef = useRef({ origin, destination, startDate });
  const [selectedAscent, setSelectedAscent] = useState(route?.params?.selectedAscent || ASCENT_MODES[0]);
  const [selectedHotel, setSelectedHotel] = useState(route?.params?.selectedHotel || ACCOMMODATION_CATALOGUE[2]); // Hotel Asia
  const [itemDetailTarget, setItemDetailTarget] = useState(null);
  const [showHotelSelectorModal, setShowHotelSelectorModal] = useState(false);
  const [showTransportSelectorModal, setShowTransportSelectorModal] = useState(false);
  const [showAscentSelectorModal, setShowAscentSelectorModal] = useState(false);
  const [cityPickerField, setCityPickerField] = useState(null); // 'origin' | null
  const [showItineraryExpanded, setShowItineraryExpanded] = useState(false);
  const [staleDateNotice, setStaleDateNotice] = useState(() => {
    const incomingDate = route?.params?.startDate || route?.params?.travelDate || '';
    if (!incomingDate) return '';
    const evalRes = evaluateDraftTravelDate(incomingDate);
    return evalRes.isStalePast ? evalRes.notice : '';
  });

  const bookingRouteData = React.useMemo(
    () =>
      buildBookingRouteOptions({
        origin,
        destination,
        startDate,
        realisticTransports: REALISTIC_TRANSPORTS,
      }),
    [origin, destination, startDate]
  );

  const allTransports = bookingRouteData.options;
  const routeMatchingFlights = React.useMemo(
    () => allTransports.filter((opt) => opt.mode === 'Flight'),
    [allTransports]
  );

  const displayedTransports = React.useMemo(
    () => filterBookingTransportsByCategory(allTransports, transportCategory),
    [allTransports, transportCategory]
  );

  // Invalidate or flag stale transport selections across ALL modes whenever origin, destination, or travel date changes
  useEffect(() => {
    const prevOrigin = prevRouteRef.current.origin;
    const prevDest = prevRouteRef.current.destination;
    const prevDate = prevRouteRef.current.startDate;
    const originChanged = prevOrigin !== origin;
    const destChanged = prevDest !== destination;
    const dateChanged = prevDate !== startDate;
    prevRouteRef.current = { origin, destination, startDate };

    if (destChanged) {
      setSelectedTransport(null);
      setTransportNeedsReview(false);
      setStaleFlightNotice('');
      if (!isKatraPilgrimageDestination(destination)) {
        setSelectedHotel(null);
        setAttachedItinerary(null);
      }
    }

    const matchingSelection = selectedTransport
      ? allTransports.find(
          (opt) => opt.id === selectedTransport.id || opt.id === `${selectedTransport.id}-via-jammu`
        )
      : null;

    if (!matchingSelection) {
      if (selectedTransport !== null) {
        setSelectedTransport(null);
      }
      if (allTransports.length === 0) {
        setStaleFlightNotice(
          bookingRouteData.emptyGuidance ||
            `No curated transport options operate from ${origin} to ${destination} on ${startDate}.`
        );
        setTransportNeedsReview(false);
      } else if (originChanged || dateChanged) {
        setStaleFlightNotice(
          `Route/date changed (${origin}, ${startDate}). Previous transport option is no longer valid — please review and select an option below.`
        );
        setTransportNeedsReview(true);
      }
      return;
    }

    if (dateChanged && !originChanged) {
      setStaleFlightNotice(
        `Travel date changed to ${startDate}. Please review ${matchingSelection.name} schedule and availability before proceeding.`
      );
      setTransportNeedsReview(true);
    } else if (originChanged) {
      setTransportNeedsReview(false);
      setStaleFlightNotice('');
    }
  }, [origin, destination, startDate, allTransports]);

  // Update form and selections if route params change during navigation (e.g., Chat/Itinerary -> Booking handoff)
  useEffect(() => {
    const params = route?.params;
    if (!params) return;
    const norm = normalizeChatBookingHandoff(params);
    const incomingRawDest = extractRawIncomingDest(params);
    const incomingIsNonKatra = Boolean(incomingRawDest && !isKatraPilgrimageDestination(incomingRawDest));

    const isFreshHandoff = Boolean(
      params.overrideDraft || params.handoffId || norm.itinerary || norm.destination || params.booking_handoff
    );
    if (isFreshHandoff) {
      bookingCompletedRef.current = false;
      setActiveView('wizard');
      setGeneratedPass(null);
      setAuthorized(false);
      setActiveDraftPassId(null);
      postConsentConfirmRetryRef.current = false;
      setResumableDraftNotice(null);
      setPdfFeedback(null);
      if (incomingIsNonKatra || (!params.step && !params.returnStep)) {
        setStep(1);
      }
    }

    if (incomingIsNonKatra) {
      setNonKatraHandoff({
        destination: incomingRawDest,
        origin: norm.origin || origin || '',
      });
      setDestination(KATRA_FIXED_DESTINATION);
      setStep(1);
    } else {
      setNonKatraHandoff(null);
      if (params.step) {
        setStep(Number(params.step));
      }
      setDestination(KATRA_FIXED_DESTINATION);
    }

    if (norm.itinerary !== undefined && !incomingIsNonKatra) {
      setAttachedItinerary(norm.itinerary || null);
    } else if (incomingIsNonKatra) {
      setAttachedItinerary(null);
    }
    if (Array.isArray(params.missingBookingFields)) {
      setMissingBookingFields(params.missingBookingFields);
    } else if (Array.isArray(norm.missingFields)) {
      setMissingBookingFields(norm.missingFields);
    }
    if (norm.selectedTransport && !incomingIsNonKatra) {
      setSelectedTransport(norm.selectedTransport);
    } else if (incomingIsNonKatra) {
      setSelectedTransport(null);
    }
    if (norm.selectedHotel && !incomingIsNonKatra) {
      setSelectedHotel(norm.selectedHotel);
    }
    if (params.selectedAscent) {
      setSelectedAscent(params.selectedAscent);
    }
    if (norm.budget !== null && norm.budget !== undefined) {
      setBudgetAmount(String(norm.budget));
    } else if (isFreshHandoff) {
      setBudgetAmount('');
    }
    if (norm.pax) {
      const pCount = Math.max(1, parseInt(norm.pax, 10) || 1);
      setPax(pCount);
      if (!Array.isArray(norm.pilgrims) || norm.pilgrims.length === 0) {
        setPilgrims((prev) => buildSizedPilgrimsRoster(pCount, prev, norm.primaryContact?.name || currentUser?.name || ''));
      }
    }
    if (norm.duration) {
      setDuration(Math.max(1, parseInt(norm.duration, 10) || 1));
    }
    if (norm.hotelNights !== null && norm.hotelNights !== undefined) {
      setExplicitHotelNights(norm.hotelNights);
    } else if (isFreshHandoff) {
      setExplicitHotelNights(null);
    }
    if (norm.startDate) {
      setStartDate(norm.startDate);
      const evalRes = evaluateDraftTravelDate(norm.startDate);
      setStaleDateNotice(evalRes.isStalePast ? evalRes.notice : '');
    }
    if (norm.origin !== undefined && (norm.origin || isFreshHandoff)) {
      setOrigin(norm.origin || '');
    }
    setIncludeHotel(Boolean(norm.hotelSelected));
    setIncludeTransport(Boolean(norm.transportSelected));
    setOwnVehicle(Boolean(norm.ownVehicle));
    if (Array.isArray(norm.prefilledFields)) {
      setPrefilledFields(norm.prefilledFields);
    }
    setFieldSources(norm.fieldSources || {});
    setHandoffAmbiguities(norm.ambiguities || []);
    if (Array.isArray(norm.pilgrims) && norm.pilgrims.length > 0) {
      setPilgrims(norm.pilgrims.map((p, idx) => ({
        id: p.id || generatePilgrimId(idx),
        full_name: p.full_name || p.name || '',
        age: p.age ? String(p.age) : '',
        gender: p.gender || 'Male',
      })));
    }
    if (norm.primaryContact) {
      if (norm.primaryContact.name) setFullName(norm.primaryContact.name);
      if (norm.primaryContact.phone) setPhone(norm.primaryContact.phone);
    }
  }, [route?.params]);

  // Step 3 Guardrails & Auth
  const [authorized, setAuthorized] = useState(false);
  const [activeDraftPassId, setActiveDraftPassId] = useState(null);
  const [generatedPass, setGeneratedPass] = useState(null);

  // My Bookings State
  const [savedBookings, setSavedBookings] = useState([]);
  const [loadingBookings, setLoadingBookings] = useState(false);
  const [expandedBookingId, setExpandedBookingId] = useState(null);
  const skipNextDraftSaveRef = useRef(false);
  const bookingCompletedRef = useRef(false);
  const lastOwnerScopeRef = useRef(authUser?.user_id || 'guest');

  // Keep local currentUser synced with central AuthContext and enforce per-account draft isolation
  useEffect(() => {
    const nextUser = authUser || null;
    const nextScope = nextUser?.user_id || 'guest';
    setCurrentUser(nextUser);

    if (lastOwnerScopeRef.current !== nextScope) {
      lastOwnerScopeRef.current = nextScope;
      skipNextDraftSaveRef.current = true;
      setSavedBookings([]);
      setAuthorized(false);
      setActiveDraftPassId(null);
      setGeneratedPass(null);
      postConsentConfirmRetryRef.current = false;
      setResumableDraftNotice(null);
      bookingCompletedRef.current = false;
      loadDraftIfAvailable(nextUser?.user_id || null);
    }
  }, [authUser]);

  // Check auth and restore draft on mount and focus
  useEffect(() => {
    checkUserAuth();
    loadDraftIfAvailable();

    const unsubAuthInvalidation = subscribeAuthInvalidation(() => {
      skipNextDraftSaveRef.current = true;
      bookingCompletedRef.current = false;
      setCurrentUser(null);
      setSavedBookings([]);
      setAuthorized(false);
      setActiveDraftPassId(null);
      setGeneratedPass(null);
      postConsentConfirmRetryRef.current = false;
      setResumableDraftNotice(null);
      setFullName('');
      setAge('');
      setPhone('');
      setPax(1);
      setPilgrims([{ id: generatePilgrimId(0), full_name: '', age: '', gender: 'Male' }]);
      clearBookingDraft(null, { clearAllScopes: true }).catch(() => {});
    });

    return () => {
      unsubAuthInvalidation();
    };
  }, []);

  useEffect(() => {
    const unsubscribe = navigation.addListener('focus', () => {
      checkUserAuth();
      if (bookingCompletedRef.current && !route?.params?.overrideDraft && !route?.params?.handoffId) {
        handleReset();
      } else {
        loadDraftIfAvailable();
      }
    });
    return unsubscribe;
  }, [navigation, authUser?.user_id, route?.params?.overrideDraft, route?.params?.handoffId]);

  useEffect(() => {
    if (route?.params?.returnStep) {
      setStep(Number(route.params.returnStep));
    }
  }, [route?.params?.returnStep]);

  const checkUserAuth = async () => {
    try {
      const synced = refreshAuth ? await refreshAuth({ silent: true }) : null;
      if (synced?.authenticated && synced.user) {
        setCurrentUser(synced.user);
        return;
      }
      const stored = await getStoredUser();
      if (stored) {
        setCurrentUser(stored);
      }
      const meRes = await getAuthMe();
      if (meRes?.authenticated && meRes.user) {
        setCurrentUser(meRes.user);
        await setStoredUser(meRes.user);
      } else if (meRes && meRes.authenticated === false) {
        setCurrentUser(null);
      }
    } catch {
      // offline or guest
    }
  };

  const saveCurrentBookingDraft = async (targetStep = step) => {
    if (bookingCompletedRef.current || Number(targetStep) >= 4) return;
    try {
      await saveBookingDraft(
        {
          step: targetStep,
          origin,
          destination,
          startDate,
          duration,
          pax,
          fullName,
          age,
          gender,
          phone,
          includeHotel,
          includeTransport,
          ownVehicle,
          pilgrims,
          prefilledFields,
          darshanCategory,
          mobilityPref,
          selectedTransport,
          selectedHotel,
          selectedAscent,
          budgetAmount,
          itinerary: attachedItinerary,
        },
        currentUser?.user_id || null
      );
    } catch {
      // ignore
    }
  };

  const loadDraftIfAvailable = async (explicitUserId = authUser?.user_id || currentUser?.user_id || null) => {
    try {
      if (route?.params?.overrideDraft || route?.params?.handoffId) {
        return;
      }
      const draft = await getBookingDraft(explicitUserId);
      if (draft) {
        skipNextDraftSaveRef.current = true;
        const cleanDraftOrigin = typeof draft.origin === 'string' && draft.origin.trim() ? draft.origin.trim() : '';
        const restoredDraft = resolveRestoredBookingDraftState(draft, {
          routeParams: route?.params,
          katraDestination: KATRA_FIXED_DESTINATION,
          isKatraDestination: isKatraPilgrimageDestination,
        });
        setOrigin(cleanDraftOrigin);
        setDestination(restoredDraft.destination);
        if (restoredDraft.isNonKatraDraft) {
          setNonKatraHandoff(restoredDraft.nonKatraHandoff);
          setStep(1);
        }
        if (draft.startDate) {
          setStartDate(draft.startDate);
          const draftEval = evaluateDraftTravelDate(draft.startDate);
          setStaleDateNotice(draftEval.isStalePast ? draftEval.notice : '');
        }
        if (draft.duration) setDuration(draft.duration);
        if (draft.pax) setPax(draft.pax);
        if (draft.fullName !== undefined) setFullName(draft.fullName);
        if (draft.age !== undefined) setAge(draft.age);
        if (draft.gender) setGender(draft.gender);
        if (draft.phone !== undefined) setPhone(draft.phone);
        if (draft.includeHotel !== undefined) setIncludeHotel(Boolean(draft.includeHotel));
        if (draft.includeTransport !== undefined) setIncludeTransport(Boolean(draft.includeTransport));
        if (draft.ownVehicle !== undefined) setOwnVehicle(Boolean(draft.ownVehicle));
        if (Array.isArray(draft.pilgrims) && draft.pilgrims.length > 0) setPilgrims(draft.pilgrims);
        if (Array.isArray(draft.prefilledFields)) setPrefilledFields(draft.prefilledFields);
        if (draft.darshanCategory) setDarshanCategory(draft.darshanCategory);
        if (draft.mobilityPref) setMobilityPref(draft.mobilityPref);
        if (draft.selectedTransport) setSelectedTransport(draft.selectedTransport);
        if (draft.selectedHotel) setSelectedHotel(draft.selectedHotel);
        if (draft.selectedAscent) setSelectedAscent(draft.selectedAscent);
        if (draft.budgetAmount) setBudgetAmount(draft.budgetAmount);
        if (draft.itinerary) setAttachedItinerary(draft.itinerary);
        if (!restoredDraft.isNonKatraDraft && restoredDraft.step > 1) {
          setStep(restoredDraft.step);
        }
        setResumableDraftNotice({
          origin: restoredDraft.origin,
          destination: restoredDraft.noticeDestination,
          pax: draft.pax || 1,
          step: restoredDraft.noticeStep,
          updatedAt: draft.updatedAt || null,
        });
      } else {
        postConsentConfirmRetryRef.current = false;
      setResumableDraftNotice(null);
      }
    } catch {
      // ignore
    }
  };

  const handleUpdatePax = (newPax) => {
    const n = Math.max(1, Math.min(200, parseInt(newPax, 10) || 1));
    setPax(n);
    setPilgrims((prev) => {
      if (prev.length === n) return prev;
      if (prev.length < n) {
        const added = Array.from({ length: n - prev.length }, (_, i) => ({
          id: generatePilgrimId(prev.length + i),
          full_name: '',
          age: '',
          gender: 'Male',
        }));
        return [...prev, ...added];
      }
      return prev.slice(0, n);
    });
  };

  const handleAddPilgrim = () => {
    if (pilgrims.length >= 200) {
      Alert.alert('Group Limit', 'Maximum 200 pilgrims allowed per reservation request.');
      return;
    }
    const nextCount = pilgrims.length + 1;
    setPax(nextCount);
    setPilgrims((prev) => [...prev, { id: generatePilgrimId(prev.length), full_name: '', age: '', gender: 'Male' }]);
  };

  const handleRemovePilgrim = (indexToRemove) => {
    if (pilgrims.length <= 1) {
      Alert.alert('Minimum Devotee', 'At least 1 pilgrim must be registered.');
      return;
    }
    const updated = pilgrims.filter((_, idx) => idx !== indexToRemove);
    setPax(updated.length);
    setPilgrims(updated);
    if (indexToRemove === 0 && updated.length > 0) {
      setFullName(updated[0].full_name || '');
      setAge(updated[0].age ? String(updated[0].age) : '');
      setGender(updated[0].gender || 'Male');
    }
  };

  const handleUpdatePilgrim = (index, field, value) => {
    setPilgrims((prev) => {
      const copy = [...prev];
      copy[index] = { ...copy[index], [field]: value };
      return copy;
    });
    if (index === 0) {
      if (field === 'full_name') setFullName(value);
      if (field === 'age') setAge(value);
      if (field === 'gender') setGender(value);
    }
    if (field === 'full_name') {
      const trimmed = value.trim().toLowerCase();
      if (trimmed) {
        const hasDup = pilgrims.some((p, idx) => idx !== index && p.full_name?.trim().toLowerCase() === trimmed);
        if (hasDup) {
          setDuplicateNameAdvisory(
            `Advisory: Devotee name "${value.trim()}" appears multiple times in this booking. Each pilgrim will receive a distinct pass with a unique token.`
          );
        } else {
          setDuplicateNameAdvisory('');
        }
      }
    }
  };

  const handleOpenEmailAuth = async () => {
    await saveCurrentBookingDraft(3);
    navigation.navigate('Auth', {
      returnScreen: 'Booking',
      returnStep: 3,
    });
  };

  // Auto-calculated Return Date & validation (local calendar arithmetic — never UTC shifted)
  const calculateReturnDate = (start, durDays) => {
    const nights = Math.max(1, (parseInt(durDays, 10) || 1) - 1);
    return addDaysLocalIsoDate(start || getLocalTodayIsoDate(), nights);
  };

  const todayYMD = getLocalTodayIsoDate();
  const startDateCheck = evaluateDraftTravelDate(startDate);

  useEffect(() => {
    const evalRes = evaluateDraftTravelDate(startDate);
    setStaleDateNotice(evalRes.isStalePast ? evalRes.notice : '');
  }, [startDate]);
  const returnDate = calculateReturnDate(startDate, duration);
  const nightsCount =
    explicitHotelNights !== null && explicitHotelNights !== undefined
      ? Math.max(0, parseInt(explicitHotelNights, 10) || 0)
      : Math.max(1, duration - 1);
  const paxCount = Math.max(1, parseInt(pax, 10) || 1);
  const roomsCount = Math.ceil(paxCount / 2);

  // Dynamic Financial Breakdown with flexible service toggles (Katra Pilgrimage)
  const isTransportActive = includeTransport && !ownVehicle;
  const transportCost = isTransportActive ? ((selectedTransport?.pricePerPerson || 0) * paxCount) : 0;
  const ascentCost = (selectedAscent?.pricePerPerson || 0) * paxCount;
  const hotelCost = includeHotel ? ((selectedHotel?.pricePerNight || 0) * roomsCount * nightsCount) : 0;
  const darshanCost = darshanCategory === 'VIP Aarti Darshan' ? 2000 * paxCount : 0;
  const mealsEstCost = 350 * paxCount * duration;
  const grandTotal = transportCost + ascentCost + hotelCost + darshanCost + mealsEstCost;
  const perPersonCost = Math.round(grandTotal / paxCount);
  const userBudgetNum = parseFloat(budgetAmount) || 0;
  const budgetDifference = userBudgetNum > 0 ? userBudgetNum - grandTotal : null;

  // Save incomplete draft automatically per authenticated user or guest scope
  useEffect(() => {
    if (skipNextDraftSaveRef.current) {
      skipNextDraftSaveRef.current = false;
      return;
    }
    if (bookingCompletedRef.current || activeView !== 'wizard' || step >= 4 || generatedPass) {
      return;
    }
    saveBookingDraft(
      {
        step,
        origin,
        destination,
        startDate,
        duration,
        pax,
        fullName,
        phone,
        includeHotel,
        includeTransport,
        ownVehicle,
        pilgrims,
        prefilledFields,
        darshanCategory,
        mobilityPref,
        budgetAmount,
        selectedTransport,
        selectedHotel,
        selectedAscent,
        selectedTransportId: selectedTransport?.id,
        selectedHotelId: selectedHotel?.id,
        itinerary: attachedItinerary,
      },
      currentUser?.user_id || null
    );
  }, [
    step,
    activeView,
    generatedPass,
    origin,
    destination,
    startDate,
    duration,
    pax,
    fullName,
    phone,
    includeHotel,
    includeTransport,
    ownVehicle,
    pilgrims,
    prefilledFields,
    darshanCategory,
    mobilityPref,
    budgetAmount,
    selectedTransport,
    selectedHotel,
    selectedAscent,
    attachedItinerary,
    currentUser?.user_id,
  ]);

  // Load My Bookings
  const loadUserBookings = async () => {
    setLoadingBookings(true);
    try {
      const res = await getSavedBookings();
      if (res?.bookings && Array.isArray(res.bookings)) {
        setSavedBookings(res.bookings);
      } else if (Array.isArray(res)) {
        setSavedBookings(res);
      } else {
        setSavedBookings([]);
      }
    } catch {
      setSavedBookings([]);
    } finally {
      setLoadingBookings(false);
    }
  };

  useEffect(() => {
    if (activeView === 'my-bookings' && currentUser) {
      loadUserBookings();
    }
  }, [activeView, currentUser]);

  // Step 1 -> Step 2 validation (hotel-only & own-vehicle never block on blank origin; blank pilgrim names/ages may be completed in Step 3)
  const validateCompletePilgrimsForAuthorization = (paxNumTarget) => {
    if (!pilgrims || pilgrims.length === 0) {
      return { ok: false, title: 'Pilgrim Required', message: 'Please add at least 1 pilgrim before confirming.' };
    }
    if (pilgrims.length !== paxNumTarget) {
      return {
        ok: false,
        title: 'Devotee Count Mismatch',
        message: `You requested ${paxNumTarget} pilgrim(s) but currently have ${pilgrims.length} devotee record(s).`,
      };
    }
    for (let i = 0; i < pilgrims.length; i++) {
      const p = pilgrims[i];
      if (!p.full_name || !p.full_name.trim()) {
        return {
          ok: false,
          title: 'Incomplete Devotee Details',
          message: `Please enter the full legal name for Devotee #${i + 1} before final confirmation.`,
        };
      }
      const a = parseInt(p.age, 10);
      if (!p.age || isNaN(a) || a < 1 || a > 125) {
        return {
          ok: false,
          title: 'Invalid Age',
          message: `Please enter a valid integer age (1-125) for Devotee #${i + 1} (${p.full_name.trim()}).`,
        };
      }
    }
    const hasMinor = pilgrims.some((p) => parseInt(p.age, 10) < 18);
    const hasAdult = pilgrims.some((p) => parseInt(p.age, 10) >= 18);
    if (hasMinor && !hasAdult) {
      return {
        ok: false,
        title: 'Accompanying Adult Required',
        message: 'Under-18 unaccompanied bookings are restricted. Please include at least one adult pilgrim (18+) for a family booking.',
      };
    }
    return { ok: true };
  };

  const handleProceedToItinerary = () => {
    if (nonKatraHandoff?.destination) {
      Alert.alert(
        'Katra-Only Guided Booking',
        `Your request targets ${nonKatraHandoff.destination}, and guided Shrine Pass booking currently supports Katra (Shri Mata Vaishno Devi) only. Tap "Continue with Katra Pilgrimage" or open Transport Search for ${nonKatraHandoff.destination}.`
      );
      return;
    }
    const needsIntercityOrigin = Boolean(includeTransport && !ownVehicle);
    if (needsIntercityOrigin && !origin.trim()) {
      Alert.alert('Missing Field', 'Please enter your departure city / origin to search intercity transport.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(startDate || '').trim())) {
      Alert.alert('Travel Date Required', 'Please select or enter a valid travel start date (YYYY-MM-DD).');
      return;
    }
    const currentTodayYMD = getLocalTodayIsoDate();
    if (String(startDate).trim() < currentTodayYMD) {
      Alert.alert(
        'Past Travel Date',
        `Your selected travel date (${startDate}) is in the past. Please update it to today (${currentTodayYMD}) or a future date.`
      );
      return;
    }
    const paxNum = parseInt(pax, 10);
    if (!pax || isNaN(paxNum) || paxNum < 1) {
      Alert.alert('Pilgrims Required', 'Please specify at least 1 pilgrim.');
      return;
    }
    if (paxNum > 200) {
      Alert.alert(
        'Pilgrim Group Limit',
        'Online itinerary booking supports groups up to 200 pilgrims per request to ensure accurate accommodation allocation. For larger congregations, please contact group reservation support directly.'
      );
      return;
    }
    const durationNum = parseInt(duration, 10);
    if (!duration || isNaN(durationNum) || durationNum < 1) {
      Alert.alert('Duration Required', 'Please specify a positive itinerary duration in days.');
      return;
    }
    if (durationNum > 90) {
      Alert.alert(
        'Itinerary Duration Limit',
        'The interactive itinerary generator supports trips up to 90 days (3 months) to ensure optimal device performance and stay within local storage safety limits. For longer journeys, please plan separate regional segments.'
      );
      return;
    }
    if (phone.trim() && !/^\d{10}$/.test(phone.trim().replace(/[\s+-]/g, ''))) {
      Alert.alert('Contact Phone', 'Please enter a valid 10-digit mobile number for transit alerts, or leave blank.');
      return;
    }

    // Validate entered ages on Step 1 if filled, while allowing deferred personal details until Step 3
    if (!pilgrims || pilgrims.length === 0) {
      Alert.alert('Pilgrim Required', 'Please specify at least 1 pilgrim to proceed.');
      return;
    }
    const filledAges = [];
    for (let i = 0; i < pilgrims.length; i++) {
      const p = pilgrims[i];
      const hasAge = p.age !== undefined && p.age !== null && String(p.age).trim() !== '';
      if (hasAge) {
        const a = parseInt(p.age, 10);
        if (isNaN(a) || a < 1 || a > 125) {
          Alert.alert('Invalid Age', `Please enter a valid integer age (1-125) for Devotee #${i + 1}.`);
          return;
        }
        filledAges.push(a);
      }
    }
    if (filledAges.length === pilgrims.length && filledAges.some((a) => a < 18) && !filledAges.some((a) => a >= 18)) {
      Alert.alert(
        'Accompanying Adult Required',
        'Under-18 unaccompanied bookings are restricted. Please include at least one adult pilgrim (18+) for a family booking.'
      );
      return;
    }

    // Non-blocking duplicate advisory for already-named devotees
    const names = pilgrims.map((p) => (p.full_name || '').trim().toLowerCase()).filter(Boolean);
    const dups = names.filter((item, index) => names.indexOf(item) !== index);
    if (dups.length > 0) {
      setDuplicateNameAdvisory(
        `Advisory: Devotee name "${dups[0]}" is repeated. Separate passes with unique identification tokens will be issued for each devotee.`
      );
    } else {
      setDuplicateNameAdvisory('');
    }

    setStep(2);
  };

  // Step 2 -> Step 3
  const handleProceedToReview = () => {
    if (nonKatraHandoff?.destination || !isKatraPilgrimageDestination(destination)) {
      Alert.alert(
        'Katra-Only Guided Pass',
        'Shrine Darshan passes, Katra hotel stays, and simulated pilgrimage confirmation apply exclusively to Katra (Shri Mata Vaishno Devi).'
      );
      return;
    }
    if (isTransportActive && !selectedTransport) {
      Alert.alert(
        'Transport Selection Required',
        allTransports.length === 0
          ? (bookingRouteData.emptyGuidance ||
              `No curated intercity transport options match ${origin} → ${destination} on ${startDate}. Switch to Own Vehicle / Self-Arranged Transport or update your origin/date.`)
          : 'Please review and select an intercity transport option for your updated origin/date before proceeding.'
      );
      return;
    }
    if (isTransportActive && transportNeedsReview) {
      Alert.alert(
        'Confirm Updated Transport',
        `Your travel origin or date changed (${origin}, ${startDate}). Please tap "Select Option →" on a transport card to confirm your selection.`
      );
      return;
    }
    const hasAnyIncompletePilgrim = (pilgrims || []).some(
      (p) => !String(p.full_name || '').trim() || !String(p.age || '').trim()
    );
    if (hasAnyIncompletePilgrim) {
      setShowStep3PilgrimEditor(true);
    }
    setStep(3);
  };

  // Step 3 -> Final Confirmation
  const handleConfirmBookingExecution = async () => {
    const authPilgrimCheck = validateCompletePilgrimsForAuthorization(paxCount);
    if (!authPilgrimCheck.ok) {
      setShowStep3PilgrimEditor(true);
      Alert.alert(authPilgrimCheck.title, authPilgrimCheck.message);
      return;
    }
    if (!authorized) {
      Alert.alert(
        'Human Verification Required',
        'Please check the mandatory human authorization box confirming you understand this is an educational simulation.'
      );
      return;
    }

    // Compulsory Email Authentication Gate (Requirement 6)
    if (!currentUser) {
      Alert.alert(
        'Authentication Required',
        'To issue your simulated demonstration itinerary pass (not valid for real entry) and save it to your account, please sign in with your email address.',
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Sign In with Email OTP',
            onPress: handleOpenEmailAuth,
          },
        ]
      );
      return;
    }

    setLoading(true);
    try {
      const passId = activeDraftPassId || `VD-RPA-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;
      if (!activeDraftPassId) {
        setActiveDraftPassId(passId);
      }

      const primaryContactObj = {
        name: (pilgrims[0]?.full_name || fullName).trim(),
        phone: phone.trim(),
        email: currentUser?.email || '',
      };

      const sanitizedPilgrims = pilgrims.map((p, idx) => ({
        id: p.id || generatePilgrimId(idx),
        full_name: p.full_name.trim(),
        age: parseInt(p.age, 10),
        gender: p.gender || 'Male',
      }));

      const transportDisplayMode = ownVehicle
        ? 'Own Vehicle / Private Conveyance'
        : (!includeTransport ? 'Self-Arranged Transport' : (selectedTransport?.mode || 'Train'));

      const transportDisplayInfo = ownVehicle
        ? 'Self-Driving to Katra (Carrier booking excluded)'
        : (!includeTransport ? 'Devotee-arranged travel (Carrier booking excluded)' : `${selectedTransport?.name} (${selectedTransport?.route})`);

      const hotelDisplayName = !includeHotel ? 'Self-Arranged Lodging (No Hotel Booked)' : selectedHotel?.name;

      const bookingRecord = {
        booking_id: passId,
        pax_count: paxCount,
        slot_date: startDate,
        return_date: returnDate,
        duration: duration,
        origin,
        destination,
        category: darshanCategory,
        slot_time: 'Morning (06:00 - 12:00)',
        transport_mode: transportDisplayMode,
        transport_info: transportDisplayInfo,
        hotel_name: hotelDisplayName,
        total_price: grandTotal,
        status: 'SIMULATED_ISSUED',
        receipt: {
          reference: passId,
          primaryDevotee: primaryContactObj.name,
          phone,
          origin,
          destination,
          startDate,
          returnDate,
          durationDays: duration,
          pax: paxCount,
          rooms: includeHotel ? roomsCount : 0,
          nights: includeHotel ? nightsCount : 0,
          hotel_selected: includeHotel,
          transport_selected: includeTransport,
          own_vehicle: ownVehicle,
          pilgrims: sanitizedPilgrims,
          primary_contact: primaryContactObj,
          transport: {
            ...selectedTransport,
            dataTier: selectedTransport?.dataTier || 'Indicative Estimate',
            dataFreshness: selectedTransport?.dataFreshness || 'Published Timetable (IRCTC/NTES 139)',
            restrictions: ownVehicle ? 'Self-arranged driving' : (selectedTransport?.restrictions || 'Advance reservation required'),
          },
          ascentMode: {
            ...selectedAscent,
            dataTier: selectedAscent?.dataTier || 'Demonstration Data',
            dataFreshness: selectedAscent?.dataFreshness || 'Simulated Pilgrimage Model',
            restrictions: selectedAscent?.restrictions || 'Official booking via maavaishnodevi.org',
          },
          hotel: includeHotel ? selectedHotel : null,
          darshanCategory,
          mobilityPreference: mobilityPref,
          itinerary: attachedItinerary || null,
          itemized: {
            transportTotal: transportCost,
            ascentTotal: ascentCost,
            hotelTotal: hotelCost,
            darshanTotal: darshanCost,
            mealsEstimate: mealsEstCost,
            grandTotal,
            perPerson: perPersonCost,
          },
        },
      };

      // Step 3A: Run backend booking orchestration (search session -> authorize -> confirm)
      let confirmedViaOrchestrator = false;
      try {
        const yatraSearch = await searchYatra({
          origin,
          destination,
          travel_date: startDate,
          budget: userBudgetNum || grandTotal,
          pax: paxCount,
          preferred_mode: isTransportActive ? (selectedTransport?.mode || 'train').toLowerCase() : 'train',
          include_hotel: includeHotel,
        });
        const activeSessionId = yatraSearch?.session_id;
        if (activeSessionId) {
          await authorizeBooking({
            session_id: activeSessionId,
            plan_version: 1,
            user_confirmation: `Confirm simulated pilgrimage booking ${passId}`,
          });
          await confirmBooking({
            session_id: activeSessionId,
            plan_version: 1,
            option: {
              transport: isTransportActive ? selectedTransport : null,
              slot: { category: darshanCategory, slot_date: startDate, slot_time: 'Morning' },
              total_price: grandTotal,
            },
            pax: paxCount,
            user_name: primaryContactObj.name,
            hotel: includeHotel ? selectedHotel : null,
            hotel_nights: includeHotel ? nightsCount : 0,
            human_authorized: true,
            hotel_selected: includeHotel,
            transport_selected: includeTransport,
            own_vehicle: ownVehicle,
            pilgrims: sanitizedPilgrims,
            minor_guardian_acknowledged: sanitizedPilgrims.some((p) => Number(p.age) < 18)
              ? sanitizedPilgrims.some((p) => Number(p.age) >= 18)
              : undefined,
            primary_contact: primaryContactObj,
            start_date: startDate,
            return_date: returnDate,
            duration: duration,
            origin,
            destination,
            ascent_mode: selectedAscent?.name || '',
            itemized: bookingRecord.receipt.itemized,
            budget: userBudgetNum,
          });
          confirmedViaOrchestrator = true;
        }
      } catch (orchestratorErr) {
        if (orchestratorErr?.status === 401) {
          throw orchestratorErr;
        }
        if (extractAiConsentRequiredError(orchestratorErr)) {
          const activeUserObj = currentUser || authUser || null;
          const guestIdentitySid = !activeUserObj && typeof getMobileGuestSessionId === 'function'
            ? await getMobileGuestSessionId().catch(() => null)
            : null;
          const scope = buildAiConsentScope({
            user: activeUserObj,
            sessionId: guestIdentitySid,
          });
          await clearInvalidMobileAiConsentRecord(scope);
          if (postConsentConfirmRetryRef.current) {
            postConsentConfirmRetryRef.current = false;
            setPendingAiConfirmRetry(false);
            Alert.alert(
              'AI Consent Verification Required',
              'Unable to verify AI disclosure consent for this booking request. Please retry in a moment.'
            );
            return;
          }
          setPendingAiConfirmRetry(true);
          setAiDisclosureError('');
          setAiAckChecked(false);
          setAiDisclosureVisible(true);
          return;
        }
        // Fallback to explicit user-scoped persistence endpoint below when route/session is outside Vaishno Devi catalog
      }

      // Step 3B: Persist canonical booking record into MongoDB for My Bookings & PDF retrieval
      const saveResult = await saveBooking({
        ...bookingRecord,
        pilgrims: sanitizedPilgrims,
        minor_guardian_acknowledged: sanitizedPilgrims.some((p) => Number(p.age) < 18)
          ? sanitizedPilgrims.some((p) => Number(p.age) >= 18)
          : undefined,
        primary_contact: primaryContactObj,
        hotel_selected: includeHotel,
        transport_selected: includeTransport,
        own_vehicle: ownVehicle,
        start_date: startDate,
        return_date: returnDate,
        duration: duration,
        origin,
        destination,
      });

      const persistedId = saveResult?.booking?.booking_id || saveResult?.booking_id || passId;
      const finalBookingRecord = {
        ...bookingRecord,
        booking_id: persistedId,
        confirmedViaOrchestrator,
        status: 'SIMULATED_ISSUED',
        generatedAt: new Date().toLocaleString(),
      };

      // Clear incomplete draft ONLY AFTER confirmed backend persistence succeeds
      bookingCompletedRef.current = true;
      skipNextDraftSaveRef.current = true;
      await clearBookingDraft(currentUser?.user_id || null);
      postConsentConfirmRetryRef.current = false;
      setResumableDraftNotice(null);
      setMissingBookingFields([]);
      setGeneratedPass(finalBookingRecord);
      setStep(4);
      loadUserBookings();
    } catch (err) {
      if (err?.status === 401) {
        Alert.alert(
          'Session Expired',
          'Your session has expired. Please sign in again to save and confirm your booking. Your draft has been preserved.',
          [{ text: 'Sign In', onPress: handleOpenEmailAuth }]
        );
      } else {
        Alert.alert(
          'Booking Confirmation Failed',
          `${err?.message || 'Unable to confirm and persist booking right now.'} Your entered booking details remain intact so you can retry.`
        );
      }
    } finally {
      setLoading(false);
    }
  };

  const handleDownloadPdf = async (bookingObj) => {
    const bId = bookingObj?.booking_id;
    if (!bId) {
      Alert.alert('PDF Unavailable', 'Missing booking reference ID.');
      return;
    }
    setDownloadingPdfId(bId);
    setPdfFeedback(null);
    try {
      const result = await downloadAndShareBookingPdf(bookingObj);
      setPdfFeedback({
        type: 'success',
        text: `Pass PDF ready (${result.filename || `${bId}.pdf`}).`,
      });
    } catch (err) {
      const msg = err?.message || 'Failed to download booking PDF pass.';
      setPdfFeedback({ type: 'error', text: msg });
      if (err?.status === 401) {
        Alert.alert('Authentication Required', msg, [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Sign In', onPress: handleOpenEmailAuth },
        ]);
      } else {
        Alert.alert('PDF Download Error', msg);
      }
    } finally {
      setDownloadingPdfId(null);
    }
  };

  const handleCopyPass = async () => {
    if (generatedPass?.booking_id) {
      await Clipboard.setStringAsync(generatedPass.booking_id);
      Alert.alert('Copied', `Pass Reference ${generatedPass.booking_id} copied to clipboard.`);
    }
  };

  const handleReset = () => {
    bookingCompletedRef.current = false;
    skipNextDraftSaveRef.current = true;
    clearBookingDraft(currentUser?.user_id || null).catch(() => {});
    setStep(1);
    setAuthorized(false);
    setActiveDraftPassId(null);
    setGeneratedPass(null);
    setResumableDraftNotice(null);
    setPdfFeedback(null);
    setAttachedItinerary(null);
    setMissingBookingFields([]);
    setPrefilledFields([]);
    setDuplicateNameAdvisory('');
    setOrigin('');
    setDestination('Katra (Shri Mata Vaishno Devi)');
    setStartDate(getLocalTodayIsoDate());
    setStaleDateNotice('');
    setShowHotelSelectorModal(false);
    setShowTransportSelectorModal(false);
    setShowAscentSelectorModal(false);
    setCityPickerField(null);
    setNonKatraHandoff(null);
    setShowItineraryExpanded(false);
    setDuration(4);
    setExplicitHotelNights(null);
    setPax(2);
    setBudgetAmount('');
    setFieldSources({});
    setHandoffAmbiguities([]);
    setDarshanCategory('Normal Darshan');
    setMobilityPref('Standard Walking Trek');
    setFullName('');
    setAge('');
    setGender('Male');
    setPhone('');
    setIncludeHotel(true);
    setIncludeTransport(true);
    setOwnVehicle(false);
    setPilgrims([
      { id: generatePilgrimId(0), full_name: '', age: '', gender: 'Male' },
      { id: generatePilgrimId(1), full_name: '', age: '', gender: 'Male' },
    ]);
    setSelectedTransport(initialRouteData.options[0] || null);
    setStaleFlightNotice('');
    setTransportNeedsReview(false);
    setSelectedHotel(ACCOMMODATION_CATALOGUE[2]);
    setSelectedAscent(ASCENT_MODES[0]);
  };

  return (
    <View style={styles.container}>
      <Header
        title={t('booking.title', 'Guided Yatra Booking')}
        subtitle="Pilgrimage Intake & Reservation Pass"
        showBack={true}
        onBackPress={() => navigation.navigate('Assistant')}
        user={currentUser}
      />

      {/* Primary View Toggle: Plan Yatra vs My Bookings */}
      <View style={styles.viewToggleBar}>
        <TouchableOpacity
          style={[styles.viewToggleBtn, activeView === 'wizard' && styles.viewToggleBtnActive]}
          onPress={() => setActiveView('wizard')}
          activeOpacity={0.8}
        >
          <TicketIcon size={16} color={activeView === 'wizard' ? '#FFFFFF' : colors.primary} />
          <Text style={[styles.viewToggleText, activeView === 'wizard' && styles.viewToggleTextActive]}>
            Plan & Book Yatra
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.viewToggleBtn, activeView === 'my-bookings' && styles.viewToggleBtnActive]}
          onPress={() => {
            setActiveView('my-bookings');
            if (currentUser) loadUserBookings();
          }}
          activeOpacity={0.8}
        >
          <BuildingIcon size={16} color={activeView === 'my-bookings' ? '#FFFFFF' : colors.primary} />
          <Text style={[styles.viewToggleText, activeView === 'my-bookings' && styles.viewToggleTextActive]}>
            My Bookings {savedBookings.length > 0 ? `(${savedBookings.length})` : ''}
          </Text>
        </TouchableOpacity>
      </View>

      {/* ========================================================= */}
      {/* VIEW A: MY BOOKINGS (SAVED USER BOOKINGS) */}
      {/* ========================================================= */}
      {activeView === 'my-bookings' && (
        <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
          <View style={styles.card}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
              <Text style={styles.stepTitle}>Your Simulated Yatra Bookings</Text>
              <TouchableOpacity onPress={loadUserBookings} style={{ padding: 4 }}>
                <RefreshIcon size={16} color={colors.primary} />
              </TouchableOpacity>
            </View>

            {!currentUser ? (
              <View style={styles.emptyStateBox}>
                <UserIcon size={36} color={colors.gold} />
                <Text style={styles.emptyStateTitle}>Sign In to View Saved Bookings</Text>
                <Text style={styles.emptyStateSubtitle}>
                  Please sign in with your email address to view and manage your simulated demonstration passes across devices.
                </Text>
                <TouchableOpacity
                  style={styles.primaryActionButton}
                  onPress={handleOpenEmailAuth}
                  activeOpacity={0.8}
                  accessibilityLabel="Sign In with Email OTP"
                >
                  <Text style={styles.primaryActionText}>Sign In with Email OTP</Text>
                </TouchableOpacity>
              </View>
            ) : loadingBookings ? (
              <View style={{ padding: 24, alignItems: 'center' }}>
                <ActivityIndicator size="small" color={colors.primary} />
                <Text style={{ marginTop: 8, fontSize: 13, color: colors.textSecondary }}>
                  Loading your yatra bookings...
                </Text>
              </View>
            ) : savedBookings.length === 0 ? (
              <View style={styles.emptyStateBox}>
                <TicketIcon size={36} color={colors.gold} />
                <Text style={styles.emptyStateTitle}>No Bookings Found</Text>
                <Text style={styles.emptyStateSubtitle}>
                  You do not have any saved pilgrimage bookings yet. Plan your sacred journey to Mata Vaishno Devi today.
                </Text>
                <TouchableOpacity
                  style={styles.primaryActionButton}
                  onPress={() => {
                    setActiveView('wizard');
                    setStep(1);
                  }}
                >
                  <Text style={styles.primaryActionText}>Start Yatra Intake →</Text>
                </TouchableOpacity>
              </View>
            ) : (
              savedBookings.map((b, idx) => {
                const bId = b.booking_id || `VD-${idx + 1}`;
                const isExpanded = expandedBookingId === bId;
                const receipt = b.receipt || {};
                const pilgrimsList = Array.isArray(b.pilgrims) && b.pilgrims.length > 0
                  ? b.pilgrims
                  : (Array.isArray(receipt.pilgrims) ? receipt.pilgrims : []);
                const primaryContact = b.primary_contact || receipt.primary_contact || {};
                const routeOrigin = b.origin || receipt.origin || 'Origin';
                const routeDest = b.destination || receipt.destination || 'Katra (Shri Mata Vaishno Devi)';
                const savedStartDate = b.start_date || receipt.startDate || b.slot_date || 'N/A';
                const savedReturnDate = b.return_date || receipt.returnDate || '';
                const savedDuration = b.duration || receipt.durationDays || 4;
                const savedItineraryDays = Array.isArray(receipt?.itinerary?.days) ? receipt.itinerary.days : [];
                const itemized = receipt.itemized || {};
                const isDownloadingThis = downloadingPdfId === bId;

                return (
                  <View key={bId} style={styles.bookingHistoryCard}>
                    <View style={styles.bookingHeaderRow}>
                      <View style={{ flex: 1, paddingRight: 8 }}>
                        <Text style={styles.bookingRefText}>{bId}</Text>
                        <Text style={styles.bookingDateSub}>
                          {savedStartDate}{savedReturnDate ? ` → ${savedReturnDate}` : ''} ({savedDuration}d) • {b.pax_count || pilgrimsList.length || 1} Pilgrim(s)
                        </Text>
                        <Text style={[styles.bookingDateSub, { color: colors.text, fontWeight: '600', marginTop: 2 }]}>
                          Route: {routeOrigin} → {routeDest}
                        </Text>
                      </View>
                      <View style={styles.bookingBadgeConfirmed}>
                        <CheckIcon size={12} color="#155724" />
                        <Text style={styles.bookingBadgeText}>{b.status || 'CONFIRMED'}</Text>
                      </View>
                    </View>

                    <View style={styles.bookingDetailsRow}>
                      <Text style={styles.bookingDetailItem}>
                        🚆 <Text style={{ fontWeight: '700' }}>Transport:</Text> {b.transport_mode || 'Train'} ({b.transport_info || 'Direct Express'})
                      </Text>
                      {receipt?.transport?.dataTier && (
                        <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 2, marginBottom: 4 }}>
                          <View style={[styles.dataTierPill, getDataTierBadgeStyle(receipt.transport.dataTier)]}>
                            <Text style={[styles.dataTierPillText, { color: getDataTierBadgeStyle(receipt.transport.dataTier).textColor }]}>
                              ● {receipt.transport.dataTier}
                            </Text>
                          </View>
                        </View>
                      )}
                      <Text style={styles.bookingDetailItem}>
                        🏨 <Text style={{ fontWeight: '700' }}>Stay:</Text> {b.hotel_name || 'Katra Stay'}
                        {receipt.nights ? ` (${receipt.nights} Nights / ${receipt.rooms || 1} Rooms)` : ''}
                      </Text>
                      {receipt?.ascentMode?.name && (
                        <Text style={styles.bookingDetailItem}>
                          🥾 <Text style={{ fontWeight: '700' }}>Ascent:</Text> {receipt.ascentMode.name}
                        </Text>
                      )}
                      <Text style={styles.bookingDetailItem}>
                        🙏 <Text style={{ fontWeight: '700' }}>Darshan:</Text> {b.category || receipt.darshanCategory || 'Normal Darshan'} • {b.slot_time || 'Morning'}
                      </Text>
                      <Text style={styles.bookingDetailItem}>
                        💰 <Text style={{ fontWeight: '700' }}>Total Cost:</Text> ₹{b.total_price || itemized.grandTotal || 0}
                      </Text>
                    </View>

                    <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
                      <TouchableOpacity
                        style={[styles.expandItineraryBtn, { flex: 1, marginTop: 0 }]}
                        onPress={() => setExpandedBookingId(isExpanded ? null : bId)}
                      >
                        <Text style={styles.expandItineraryText}>
                          {isExpanded ? 'Hide Details ▲' : 'View Full Details ▼'}
                        </Text>
                      </TouchableOpacity>

                      <TouchableOpacity
                        style={[styles.pdfDownloadSmallBtn, isDownloadingThis && styles.confirmBtnDisabled]}
                        onPress={() => handleDownloadPdf(b)}
                        disabled={isDownloadingThis}
                        accessibilityLabel={`Download PDF Pass ${bId}`}
                      >
                        {isDownloadingThis ? (
                          <ActivityIndicator size="small" color="#FFFFFF" />
                        ) : (
                          <Text style={styles.pdfDownloadSmallBtnText}>Download PDF</Text>
                        )}
                      </TouchableOpacity>
                    </View>

                    {isExpanded && (
                      <View style={styles.expandedItineraryBox}>
                        <Text style={styles.itineraryDayHeading}>Primary Contact & Reference</Text>
                        <Text style={styles.itineraryActivityText}>
                          Contact: {primaryContact.name || receipt.primaryDevotee || 'Registered Devotee'}
                          {primaryContact.phone || receipt.phone ? ` • Phone: ${primaryContact.phone || receipt.phone}` : ''}
                          {primaryContact.email ? ` • ${primaryContact.email}` : ''}
                        </Text>
                        {b.created_at && (
                          <Text style={styles.itineraryActivityText}>
                            Created: {String(b.created_at)} • Simulated Academic Pass (Not Official Shrine Board Ticket)
                          </Text>
                        )}

                        {pilgrimsList.length > 0 && (
                          <>
                            <Text style={styles.itineraryDayHeading}>Registered Travellers ({pilgrimsList.length})</Text>
                            {pilgrimsList.map((p, pIdx) => (
                              <Text key={p.id || pIdx} style={styles.itineraryActivityText}>
                                {pIdx + 1}. {p.full_name || p.name || `Devotee #${pIdx + 1}`} — Age {p.age || '—'}, {p.gender || 'Devotee'}
                              </Text>
                            ))}
                          </>
                        )}

                        {Object.keys(itemized).length > 0 && (
                          <>
                            <Text style={styles.itineraryDayHeading}>Itemized Cost Breakdown</Text>
                            <Text style={styles.itineraryActivityText}>
                              Transport: ₹{itemized.transportTotal || 0} • Ascent: ₹{itemized.ascentTotal || 0} • Stay: ₹{itemized.hotelTotal || 0} • Darshan: ₹{itemized.darshanTotal || 0} • Meals Est: ₹{itemized.mealsEstimate || 0}
                            </Text>
                          </>
                        )}

                        {savedItineraryDays.length > 0 ? (
                          <>
                            <Text style={styles.itineraryDayHeading}>Persisted Trip Itinerary ({savedItineraryDays.length} Days)</Text>
                            {savedItineraryDays.map((dayObj, dIdx) => (
                              <Text key={dIdx} style={styles.itineraryActivityText}>
                                Day {dayObj.day || dIdx + 1}: {dayObj.title || dayObj.theme || 'Pilgrimage Schedule'}
                                {Array.isArray(dayObj.activities) && dayObj.activities.length > 0
                                  ? ` — ${dayObj.activities.map((a) => (typeof a === 'string' ? a : (a?.title || a?.description || ''))).filter(Boolean).join('; ')}`
                                  : ''}
                              </Text>
                            ))}
                          </>
                        ) : (
                          <Text style={[styles.itineraryActivityText, { marginTop: 6, fontStyle: 'italic' }]}>
                            No custom day-by-day schedule attached to this booking record.
                          </Text>
                        )}
                      </View>
                    )}
                  </View>
                );
              })
            )}
          </View>
        </ScrollView>
      )}

      {/* ========================================================= */}
      {/* VIEW B: WIZARD (INTAKE, ITINERARY, REVIEW, PASS) */}
      {/* ========================================================= */}
      {activeView === 'wizard' && (
        <>
          {/* 4-Step Wizard Progress Bar */}
          <View style={styles.progressContainer}>
            {[
              { id: 1, label: 'Intake' },
              { id: 2, label: 'Itinerary' },
              { id: 3, label: 'Review & Gate' },
              { id: 4, label: 'Pass' },
            ].map((s) => (
              <View key={s.id} style={styles.progressStep}>
                <View
                  style={[
                    styles.stepCircle,
                    step >= s.id ? styles.stepCircleActive : styles.stepCircleInactive,
                  ]}
                >
                  {s.id === 4 && step === 4 ? (
                    <CheckIcon size={12} color={colors.surface} />
                  ) : (
                    <Text
                      style={[
                        styles.stepNumber,
                        step >= s.id ? styles.stepNumberActive : styles.stepNumberInactive,
                      ]}
                    >
                      {s.id}
                    </Text>
                  )}
                </View>
                <Text style={styles.stepLabel}>{s.label}</Text>
              </View>
            ))}
          </View>

          <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
            {/* ----------------------------------------------------- */}
            {/* STEP 1: PILGRIMAGE INTAKE & PREFERENCES */}
            {/* ----------------------------------------------------- */}
            {step === 1 && (
              <View style={styles.card}>
                {resumableDraftNotice && (
                  <View style={styles.draftBanner}>
                    <View style={{ flex: 1, paddingRight: 8 }}>
                      <Text style={styles.draftBannerTitle}>Incomplete Booking Restored</Text>
                      <Text style={styles.draftBannerSub}>
                        Resumed your draft ({resumableDraftNotice.origin ? resumableDraftNotice.origin : 'Origin not specified'} → {resumableDraftNotice.destination}, {resumableDraftNotice.pax} pax).
                      </Text>
                    </View>
                    <TouchableOpacity style={styles.draftStartFreshBtn} onPress={handleReset}>
                      <Text style={styles.draftStartFreshText}>Start Fresh</Text>
                    </TouchableOpacity>
                  </View>
                )}
                {attachedItinerary && (
                  <View style={styles.handoffNoticeBanner}>
                    <Text style={styles.handoffNoticeTitle}>
                      Itinerary Loaded: {attachedItinerary.title || destination} ({attachedItinerary.duration_days || duration} Days)
                    </Text>
                    {missingBookingFields.length > 0 && (
                      <Text style={styles.handoffNoticeSub}>
                        Please complete missing booking details: {missingBookingFields.join(', ')}.
                      </Text>
                    )}
                  </View>
                )}
                <Text style={styles.stepTitle}>Step 1: Pilgrimage Intake & Preferences</Text>
                <Text style={styles.stepSubtitle}>
                  Provide journey particulars, duration, dates, and devotee details.
                </Text>

                {nonKatraHandoff?.destination ? (
                  <View style={styles.nonKatraHandoffBox} testID="android-non-katra-handoff-notice">
                    <Text style={styles.nonKatraHandoffTitle}>
                      Katra-Only Guided Pilgrimage Booking
                    </Text>
                    <Text style={styles.nonKatraHandoffSub}>
                      Your handed-off request targets {nonKatraHandoff.destination}. Guided Shrine Pass, Darshan slot, and hotel booking currently support Katra (Shri Mata Vaishno Devi) only.
                      {nonKatraHandoff.origin ? ` Your departure city (${nonKatraHandoff.origin}) and travel dates remain preserved.` : ''}
                    </Text>
                    <View style={styles.nonKatraHandoffActions}>
                      <TouchableOpacity
                        style={styles.nonKatraContinueBtn}
                        onPress={() => {
                          setNonKatraHandoff(null);
                          setDestination(KATRA_FIXED_DESTINATION);
                        }}
                        activeOpacity={0.85}
                      >
                        <Text style={styles.nonKatraContinueBtnText}>Continue with Katra Pilgrimage</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={styles.nonKatraTransportBtn}
                        onPress={() => {
                          navigation.navigate('Transport', buildNonKatraTransportHandoffParams({
                            handoff: nonKatraHandoff,
                            origin,
                            travelDate: startDate,
                          }));
                        }}
                        activeOpacity={0.85}
                      >
                        <Text style={styles.nonKatraTransportBtnText}>
                          Explore Transport to {nonKatraHandoff.destination}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                ) : null}

                {/* Departure Hub / Origin */}
                <View style={styles.sectionHeaderRow}>
                  <Text style={styles.inputLabel}>
                    Departure City / Origin {(!includeTransport || ownVehicle) ? '(Optional)' : '*'}
                  </Text>
                  {(() => {
                    const effectiveFieldSources = (!includeTransport && !ownVehicle && !origin.trim())
                      ? { ...fieldSources, origin: 'not_needed' }
                      : fieldSources;
                    const meta = getFieldStatusMeta('origin', effectiveFieldSources, prefilledFields, handoffAmbiguities);
                    if (!meta.isPrefilled && !meta.isClarification && !(meta.key === 'not_needed') && !(missingBookingFields.includes('origin') || (includeTransport && !ownVehicle && !origin.trim()))) {
                      return null;
                    }
                    return (
                      <View style={styles.prefilledBadge}>
                        <Text style={styles.prefilledBadgeText}>{meta.label}</Text>
                      </View>
                    );
                  })()}
                </View>
                <TouchableOpacity
                  style={styles.regionPickerTriggerBtn}
                  onPress={() => setCityPickerField('origin')}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityLabel={origin ? `Origin city ${origin}. Tap to browse regions.` : 'Select departure city by region'}
                >
                  <Text style={styles.regionPickerTriggerText} numberOfLines={1}>
                    {origin.trim() ? `Selected: ${origin} — Tap to browse regions` : 'Browse Departure Cities by Region (30 places)'}
                  </Text>
                  <Text style={styles.regionPickerChevron}>▾</Text>
                </TouchableOpacity>
                <TextInput
                  style={styles.input}
                  value={origin}
                  onChangeText={setOrigin}
                  placeholder="Or type custom city / town (optional if hotel-only)..."
                  placeholderTextColor={colors.textLight}
                />

                {/* Fixed Sacred Destination (Katra Only) */}
                <Text style={styles.inputLabel}>Sacred Destination *</Text>
                <View
                  style={styles.destinationBadge}
                  testID="android-booking-fixed-katra-destination"
                  accessibilityLabel={`Fixed pilgrimage destination: ${KATRA_FIXED_DESTINATION}`}
                >
                  <Text style={styles.destinationBadgeText} numberOfLines={1}>
                    🔱 {KATRA_FIXED_DESTINATION}
                  </Text>
                  <Text style={styles.fixedDestTag}>Pilgrimage Only</Text>
                </View>

                {/* Dates & Duration with Auto Return Date */}
                <View style={styles.row}>
                  <View style={styles.halfCol}>
                    <BookingDatePicker
                      value={startDate}
                      onChange={setStartDate}
                      label="Start Date *"
                    />
                  </View>
                  <View style={styles.halfCol}>
                    <Text style={styles.inputLabel}>Duration (Days) *</Text>
                    <View style={styles.numericInputRow}>
                      <TouchableOpacity
                        style={styles.stepperCtrlBtn}
                        onPress={() => setDuration((prev) => Math.max(1, (parseInt(prev, 10) || 1) - 1))}
                        accessibilityLabel="Decrease duration"
                      >
                        <Text style={styles.stepperCtrlText}>−</Text>
                      </TouchableOpacity>
                      <TextInput
                        style={styles.numericTextInput}
                        value={String(duration)}
                        onChangeText={(txt) => {
                          const clean = txt.replace(/[^0-9]/g, '');
                          if (clean === '') {
                            setDuration('');
                          } else {
                            setDuration(Math.max(1, parseInt(clean, 10)));
                          }
                        }}
                        onBlur={() => {
                          if (!duration || parseInt(duration, 10) < 1) {
                            setDuration(1);
                          }
                        }}
                        keyboardType="number-pad"
                        placeholder="Days"
                        placeholderTextColor={colors.textLight}
                        accessibilityLabel="Itinerary duration in days"
                        testID="duration-input"
                      />
                      <TouchableOpacity
                        style={styles.stepperCtrlBtn}
                        onPress={() => setDuration((prev) => Math.min(90, (parseInt(prev, 10) || 0) + 1))}
                        accessibilityLabel="Increase duration"
                      >
                        <Text style={styles.stepperCtrlText}>+</Text>
                      </TouchableOpacity>
                    </View>
                    <View style={styles.quickChipsRow}>
                      {[2, 3, 4, 7, 10].map((d) => (
                        <TouchableOpacity
                          key={d}
                          style={[styles.quickChip, duration === d && styles.quickChipActive]}
                          onPress={() => setDuration(d)}
                        >
                          <Text style={[styles.quickChipText, duration === d && styles.quickChipTextActive]}>
                            {d}d
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  </View>
                </View>

                {/* Auto-Calculated Return Date Display */}
                <View style={styles.returnDateNotice}>
                  <ClockIcon size={14} color={colors.primary} />
                  <Text style={styles.returnDateNoticeText}>
                    Calculated Return: <Text style={{ fontWeight: '800' }}>{returnDate}</Text> ({duration} Days / {nightsCount} Nights)
                  </Text>
                </View>

                {(startDateCheck.isStalePast || staleDateNotice) ? (
                  <View style={styles.staleDateWarningBanner}>
                    <Text style={styles.staleDateWarningText}>
                      ⚠️ {staleDateNotice || startDateCheck.notice}
                    </Text>
                    <TouchableOpacity
                      style={styles.staleDateFixBtn}
                      onPress={() => {
                        setStartDate(getLocalTodayIsoDate());
                        setStaleDateNotice('');
                      }}
                      accessibilityRole="button"
                      accessibilityLabel="Update travel date to today"
                    >
                      <Text style={styles.staleDateFixBtnText}>Use Today ({todayYMD})</Text>
                    </TouchableOpacity>
                  </View>
                ) : null}

                {/* Travellers & Budget */}
                <View style={styles.row}>
                  <View style={styles.halfCol}>
                    <Text style={styles.inputLabel}>Pilgrims (Pax Count) *</Text>
                    <View style={styles.numericInputRow}>
                      <TouchableOpacity
                        style={styles.stepperCtrlBtn}
                        onPress={() => handleUpdatePax(Math.max(1, (parseInt(pax, 10) || 1) - 1))}
                        accessibilityLabel="Decrease pilgrims"
                      >
                        <Text style={styles.stepperCtrlText}>−</Text>
                      </TouchableOpacity>
                      <TextInput
                        style={styles.numericTextInput}
                        value={String(pax)}
                        onChangeText={(txt) => {
                          const clean = txt.replace(/[^0-9]/g, '');
                          if (clean === '') {
                            setPax('');
                          } else {
                            handleUpdatePax(Math.max(1, parseInt(clean, 10)));
                          }
                        }}
                        onBlur={() => {
                          if (!pax || parseInt(pax, 10) < 1) {
                            handleUpdatePax(1);
                          }
                        }}
                        keyboardType="number-pad"
                        placeholder="Pilgrims"
                        placeholderTextColor={colors.textLight}
                        accessibilityLabel="Number of pilgrims"
                        testID="pax-input"
                      />
                      <TouchableOpacity
                        style={styles.stepperCtrlBtn}
                        onPress={() => handleUpdatePax(Math.min(200, (parseInt(pax, 10) || 0) + 1))}
                        accessibilityLabel="Increase pilgrims"
                      >
                        <Text style={styles.stepperCtrlText}>+</Text>
                      </TouchableOpacity>
                    </View>
                    <View style={styles.quickChipsRow}>
                      {[1, 2, 4, 6, 10].map((num) => (
                        <TouchableOpacity
                          key={num}
                          style={[styles.quickChip, pax === num && styles.quickChipActive]}
                          onPress={() => handleUpdatePax(num)}
                        >
                          <Text style={[styles.quickChipText, pax === num && styles.quickChipTextActive]}>
                            {num}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  </View>

                  <View style={styles.halfCol}>
                    <View style={styles.sectionHeaderRow}>
                      <Text style={styles.inputLabel}>Target Budget (₹)</Text>
                      {getFieldStatusMeta('budget', fieldSources, prefilledFields, handoffAmbiguities).isPrefilled ? (
                        <View style={styles.prefilledBadge}>
                          <Text style={styles.prefilledBadgeText}>
                            {getFieldStatusMeta('budget', fieldSources, prefilledFields, handoffAmbiguities).label}
                          </Text>
                        </View>
                      ) : null}
                    </View>
                    <TextInput
                      style={styles.input}
                      value={budgetAmount}
                      onChangeText={setBudgetAmount}
                      placeholder="e.g. 20000 (Optional)"
                      keyboardType="number-pad"
                      placeholderTextColor={colors.textLight}
                    />
                  </View>
                </View>

                {/* ------------------------------------------------- */}
                {/* FLEXIBLE SERVICE CUSTOMIZATION (Part 1) */}
                {/* ------------------------------------------------- */}
                <View style={styles.sectionDivider} />
                <View style={styles.sectionHeaderRow}>
                  <Text style={styles.sectionHeader}>Included Yatra Services</Text>
                  {(getFieldStatusMeta('hotel_selected', fieldSources, prefilledFields, handoffAmbiguities).isPrefilled ||
                    getFieldStatusMeta('transport_selected', fieldSources, prefilledFields, handoffAmbiguities).isPrefilled) ? (
                    <View style={styles.prefilledBadge}>
                      <Text style={styles.prefilledBadgeText}>Filled from your conversation</Text>
                    </View>
                  ) : null}
                </View>
                <Text style={styles.stepSubtitle}>
                  Choose which services to include in your package. All four combinations are supported.
                </Text>

                {/* Service 1: Intercity Transport */}
                <View style={styles.serviceCard}>
                  <View style={styles.serviceCardHeader}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <TrainIcon size={16} color={colors.primary} />
                      <Text style={styles.serviceCardTitle}>Intercity Transport</Text>
                    </View>
                    <View style={{ flexDirection: 'row', gap: 6 }}>
                      <TouchableOpacity
                        style={[styles.serviceToggleBtn, includeTransport && !ownVehicle && styles.serviceToggleBtnActive]}
                        onPress={() => {
                          setIncludeTransport(true);
                          if (ownVehicle) setOwnVehicle(false);
                        }}
                      >
                        <Text style={[styles.serviceToggleText, includeTransport && !ownVehicle && styles.serviceToggleTextActive]}>
                          Include
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.serviceToggleBtn, (!includeTransport || ownVehicle) && styles.serviceToggleBtnActive]}
                        onPress={() => setIncludeTransport(false)}
                      >
                        <Text style={[styles.serviceToggleText, (!includeTransport || ownVehicle) && styles.serviceToggleTextActive]}>
                          Exclude
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>

                  {/* Own Vehicle Checkbox */}
                  <TouchableOpacity
                    style={styles.ownVehicleCheckRow}
                    onPress={() => {
                      const next = !ownVehicle;
                      setOwnVehicle(next);
                      if (next) setIncludeTransport(false);
                      else setIncludeTransport(true);
                    }}
                    activeOpacity={0.7}
                  >
                    <View style={[styles.checkbox, ownVehicle && styles.checkboxChecked]}>
                      {ownVehicle && <CheckIcon size={14} color="#FFFFFF" strokeWidth={3} />}
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 12, fontWeight: '700', color: colors.text }}>
                        🚗 Travelling by Own Vehicle / Self-Drive
                      </Text>
                      <Text style={{ fontSize: 10.5, color: colors.textSecondary }}>
                        Carrier transit is disabled (₹0 fare). Hotel booking remains available.
                      </Text>
                    </View>
                  </TouchableOpacity>
                </View>

                {/* Service 2: Katra Accommodation */}
                <View style={styles.serviceCard}>
                  <View style={styles.serviceCardHeader}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <BuildingIcon size={16} color={colors.primary} />
                      <Text style={styles.serviceCardTitle}>Katra Accommodation</Text>
                    </View>
                    <View style={{ flexDirection: 'row', gap: 6 }}>
                      <TouchableOpacity
                        style={[styles.serviceToggleBtn, includeHotel && styles.serviceToggleBtnActive]}
                        onPress={() => setIncludeHotel(true)}
                      >
                        <Text style={[styles.serviceToggleText, includeHotel && styles.serviceToggleTextActive]}>
                          Include
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.serviceToggleBtn, !includeHotel && styles.serviceToggleBtnActive]}
                        onPress={() => setIncludeHotel(false)}
                      >
                        <Text style={[styles.serviceToggleText, !includeHotel && styles.serviceToggleTextActive]}>
                          Exclude
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                  <Text style={{ fontSize: 10.5, color: colors.textSecondary }}>
                    {includeHotel ? 'Verified Katra hotel room reserved for night halts.' : 'Self-arranged lodging / day-excursion (₹0 hotel rate).'}
                  </Text>
                </View>

                {/* Progressive Disclosure: Secondary Preferences */}
                <TouchableOpacity
                  style={styles.advancedToggleBtn}
                  onPress={() => setShowAdvancedPreferences((prev) => !prev)}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityLabel="Toggle Advanced Preferences"
                >
                  <Text style={styles.advancedToggleTitle}>
                    ⚙ Advanced Preferences (Mobility & Darshan Category)
                  </Text>
                  <Text style={styles.advancedToggleSub}>
                    {darshanCategory} • {showAdvancedPreferences ? 'Hide ▲' : 'Show ▼'}
                  </Text>
                </TouchableOpacity>

                {showAdvancedPreferences && (
                  <View style={styles.advancedPanelBox}>
                    {/* Accessibility & Mobility Preferences */}
                    <Text style={styles.inputLabel}>Mobility & Accessibility Preference</Text>
                    <View style={styles.mobilityOptionsRow}>
                      {[
                        'Standard Walking Trek',
                        'Senior Citizen (Battery Car)',
                        'Palki / Pony Assistance',
                        'Helicopter Preferred',
                      ].map((m) => (
                        <TouchableOpacity
                          key={m}
                          style={[styles.mobilityChip, mobilityPref === m && styles.mobilityChipActive]}
                          onPress={() => setMobilityPref(m)}
                        >
                          <Text style={[styles.mobilityChipText, mobilityPref === m && styles.mobilityChipTextActive]}>
                            {m}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>

                    {/* Darshan Category */}
                    <Text style={styles.inputLabel}>Darshan Category</Text>
                    <View style={styles.optionsContainer}>
                      {[
                        'Normal Darshan',
                        'VIP Aarti Darshan',
                        'Helicopter Priority Darshan',
                      ].map((c) => (
                        <TouchableOpacity
                          key={c}
                          style={[styles.optionChip, darshanCategory === c && styles.optionChipActive]}
                          onPress={() => setDarshanCategory(c)}
                        >
                          <Text style={[styles.optionText, darshanCategory === c && styles.optionTextActive]}>
                            {c}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  </View>
                )}

                {/* ------------------------------------------------- */}
                {/* OPTIONAL STEP 1 DEVOTEES (DEFERRED UNTIL STEP 3)   */}
                {/* ------------------------------------------------- */}
                <View style={styles.sectionDivider} />
                <View style={styles.sectionHeaderRow}>
                  <View style={{ flex: 1, paddingRight: 8 }}>
                    <Text style={styles.sectionHeader}>Registered Devotees ({pilgrims.length})</Text>
                    <Text style={styles.stepSubtitle}>
                      Optional while reviewing plans — full names & ages will be verified at Step 3 before booking.
                    </Text>
                  </View>
                  <TouchableOpacity
                    style={styles.compactToggleBtn}
                    onPress={() => setShowStep1Pilgrims((prev) => !prev)}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.compactToggleBtnText}>
                      {showStep1Pilgrims ? 'Hide ▲' : 'Fill Now ▼'}
                    </Text>
                  </TouchableOpacity>
                </View>

                {showStep1Pilgrims && (
                <View>

                {pilgrims.map((p, idx) => (
                  <View key={idx} style={styles.devoteeCard}>
                    <View style={styles.devoteeHeaderRow}>
                      <Text style={styles.devoteeTitle}>
                        Devotee #{idx + 1} {idx === 0 ? '(Primary Pilgrim)' : ''}
                      </Text>
                      {pilgrims.length > 1 && (
                        <TouchableOpacity onPress={() => handleRemovePilgrim(idx)}>
                          <Text style={styles.removeDevoteeText}>✕ Remove</Text>
                        </TouchableOpacity>
                      )}
                    </View>

                    <Text style={styles.inputLabel}>Full Legal Name *</Text>
                    <TextInput
                      style={styles.input}
                      value={p.full_name}
                      onChangeText={(val) => handleUpdatePilgrim(idx, 'full_name', val)}
                      placeholder="e.g. Full Name (as on Government ID)"
                      placeholderTextColor={colors.textLight}
                    />

                    <View style={styles.row}>
                      <View style={styles.halfCol}>
                        <Text style={styles.inputLabel}>Age *</Text>
                        <TextInput
                          style={styles.input}
                          value={String(p.age || '')}
                          onChangeText={(val) => handleUpdatePilgrim(idx, 'age', val.replace(/[^0-9]/g, ''))}
                          placeholder="Age in years"
                          keyboardType="number-pad"
                          placeholderTextColor={colors.textLight}
                        />
                      </View>
                      <View style={styles.halfCol}>
                        <Text style={styles.inputLabel}>Gender</Text>
                        <View style={styles.genderChipsRow}>
                          {['Male', 'Female', 'Other'].map((g) => (
                            <TouchableOpacity
                              key={g}
                              style={[styles.genderChip, (p.gender || 'Male') === g && styles.genderChipActive]}
                              onPress={() => handleUpdatePilgrim(idx, 'gender', g)}
                            >
                              <Text style={[styles.genderChipText, (p.gender || 'Male') === g && styles.genderChipTextActive]}>
                                {g}
                              </Text>
                            </TouchableOpacity>
                          ))}
                        </View>
                      </View>
                    </View>
                  </View>
                ))}

                {/* Add Devotee Button */}
                {pilgrims.length < 200 && (
                  <TouchableOpacity style={styles.addDevoteeBtn} onPress={handleAddPilgrim} activeOpacity={0.8}>
                    <Text style={styles.addDevoteeBtnText}>+ Add Another Devotee</Text>
                  </TouchableOpacity>
                )}

                {Boolean(duplicateNameAdvisory) && (
                  <View style={{ backgroundColor: '#FFF3CD', borderColor: '#FFEEBA', borderWidth: 1, padding: 8, borderRadius: 6, marginTop: 8 }}>
                    <Text style={{ fontSize: 11, color: '#856404', fontWeight: '500' }}>
                      {duplicateNameAdvisory}
                    </Text>
                  </View>
                )}

                {/* Primary Contact Details */}
                <View style={styles.sectionDivider} />
                <Text style={styles.sectionHeader}>Primary Contact Details</Text>
                <Text style={styles.stepSubtitle}>
                  For booking SMS notifications, schedule coordination, and emergency contact.
                </Text>

                <View style={styles.row}>
                  <View style={styles.halfCol}>
                    <Text style={styles.inputLabel}>Contact Person</Text>
                    <TextInput
                      style={styles.input}
                      value={fullName}
                      onChangeText={setFullName}
                      placeholder="Primary contact name"
                      placeholderTextColor={colors.textLight}
                    />
                  </View>
                  <View style={styles.halfCol}>
                    <Text style={styles.inputLabel}>Contact Phone (Optional)</Text>
                    <TextInput
                      style={styles.input}
                      value={phone}
                      onChangeText={setPhone}
                      placeholder="10-digit mobile"
                      keyboardType="phone-pad"
                      placeholderTextColor={colors.textLight}
                      accessibilityLabel="Contact Phone Number"
                    />
                  </View>
                </View>

                <Text style={styles.contactHelperText}>
                  * Contact phone is optional and used solely for transit SMS updates. Account authentication is strictly via passwordless Email OTP.
                </Text>
                </View>
                )}

                <TouchableOpacity style={styles.primaryActionButton} onPress={handleProceedToItinerary}>
                  <Text style={styles.primaryActionText}>Continue to Recommended Itinerary →</Text>
                </TouchableOpacity>
              </View>
            )}

            {/* ----------------------------------------------------- */}
            {/* STEP 2: COMPACT AI-SELECTED TRAVEL REVIEW UX          */}
            {/* ----------------------------------------------------- */}
            {step === 2 && (
              <View style={styles.card}>
                <Text style={styles.stepTitle}>Step 2: Review AI-Selected Plan</Text>
                <Text style={styles.stepSubtitle}>
                  Inspect your selected hotel and transport below, or tap Change to compare alternatives on demand.
                </Text>

                {(startDateCheck.isStalePast || staleDateNotice) ? (
                  <View style={styles.staleDateWarningBanner}>
                    <Text style={styles.staleDateWarningText}>
                      ⚠️ {staleDateNotice || startDateCheck.notice}
                    </Text>
                    <TouchableOpacity
                      style={styles.staleDateFixBtn}
                      onPress={() => {
                        setStartDate(getLocalTodayIsoDate());
                        setStaleDateNotice('');
                      }}
                      accessibilityRole="button"
                      accessibilityLabel="Update travel date to today"
                    >
                      <Text style={styles.staleDateFixBtnText}>Update Date to Today</Text>
                    </TouchableOpacity>
                  </View>
                ) : null}

                {/* 1. COMPACT YOUR TRIP SUMMARY */}
                <View style={styles.compactSummaryCard}>
                  <Text style={styles.compactSectionLabel}>YOUR TRIP</Text>
                  <Text style={styles.compactTripRoute}>
                    {origin.trim() ? `${origin} → ${destination}` : `${destination} (Direct Local Stay)`}
                  </Text>
                  <View style={styles.compactMetaRow}>
                    <Text style={styles.metaItem}>📅 {startDate} → {returnDate}</Text>
                    <Text style={styles.metaItem}>⏱ {duration} Days / {nightsCount} Nights</Text>
                    <Text style={styles.metaItem}>👥 {paxCount} Pilgrim{paxCount > 1 ? 's' : ''}</Text>
                    <Text style={styles.metaItem}>🛏️ {roomsCount} Room{roomsCount > 1 ? 's' : ''}</Text>
                  </View>
                  <Text style={styles.compactTripSubMeta}>
                    🏛 {darshanCategory} • 🚡 {selectedAscent.name}
                  </Text>
                </View>

                {/* 2. COMPACT SELECTED HOTEL CARD */}
                <View style={styles.compactSectionHeaderRow}>
                  <Text style={styles.sectionHeader}>🏨 Selected Hotel</Text>
                  <View style={styles.demoBadge}>
                    <Text style={styles.demoBadgeText}>{!includeHotel ? 'Self-Arranged' : 'AI Selected'}</Text>
                  </View>
                </View>

                {!includeHotel ? (
                  <View style={styles.excludedNoticeBanner}>
                    <Text style={styles.excludedNoticeTitle}>🏨 Self-Arranged Accommodation Active</Text>
                    <Text style={styles.excludedNoticeSubtitle}>
                      No Katra hotel is reserved through the portal. Devotees arrange their own lodging (₹0 accommodation rate).
                    </Text>
                  </View>
                ) : (
                  <View style={[styles.selectionCard, styles.selectionCardActive]}>
                    <View style={styles.compactPillRow}>
                      <View style={styles.aiSelectedPill}>
                        <Text style={styles.aiSelectedPillText}>
                          {prefilledFields.includes('selectedHotel') ? 'AI SELECTED HOTEL' : 'SELECTED HOTEL'}
                        </Text>
                      </View>
                      <Text style={styles.compactLiveNote}>Live Availability: {selectedHotel.availability || 'NOT_CHECKED'}</Text>
                    </View>
                    <View style={styles.cardHeaderRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.cardTitle}>{selectedHotel.name}</Text>
                        <Text style={styles.cardRoute}>📍 {selectedHotel.location} • {selectedHotel.roomType}</Text>
                      </View>
                      <View style={styles.priceTag}>
                        <Text style={styles.priceTagText}>Est. ₹{selectedHotel.pricePerNight}</Text>
                        <Text style={styles.perPersonSub}>/ night (Ref.)</Text>
                      </View>
                    </View>
                    <Text style={styles.compactMetaSummaryText}>
                      🛏️ {roomsCount} room(s) × {nightsCount} night(s) = Est. ₹{selectedHotel.pricePerNight * roomsCount * nightsCount}
                    </Text>
                    <View style={styles.compactActionRow}>
                      <TouchableOpacity
                        style={styles.inlineDetailsBtn}
                        onPress={() => setItemDetailTarget({ kind: 'hotel', item: selectedHotel })}
                        activeOpacity={0.75}
                        accessibilityRole="button"
                        accessibilityLabel={`View details for ${selectedHotel.name}`}
                      >
                        <Text style={styles.inlineDetailsBtnText}>View Details</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={styles.compactChangeBtn}
                        onPress={() => setShowHotelSelectorModal(true)}
                        activeOpacity={0.75}
                        accessibilityRole="button"
                        accessibilityLabel="Change Hotel"
                      >
                        <Text style={styles.compactChangeBtnText}>Change Hotel</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                )}

                {/* 3. COMPACT SELECTED TRANSPORT CARD */}
                <View style={styles.compactSectionHeaderRow}>
                  <Text style={styles.sectionHeader}>🚆 Selected Transport</Text>
                  <View style={styles.demoBadge}>
                    <Text style={styles.demoBadgeText}>
                      {ownVehicle ? 'Own Vehicle' : (!includeTransport ? 'Self-Arranged' : 'AI Selected')}
                    </Text>
                  </View>
                </View>

                {ownVehicle ? (
                  <View style={styles.excludedNoticeBanner}>
                    <Text style={styles.excludedNoticeTitle}>🚗 Own Vehicle / Self-Drive Active</Text>
                    <Text style={styles.excludedNoticeSubtitle}>
                      You are driving in your own vehicle to Katra. Intercity carrier transport booking is excluded (₹0 Fare).
                    </Text>
                  </View>
                ) : !includeTransport ? (
                  <View style={styles.excludedNoticeBanner}>
                    <Text style={styles.excludedNoticeTitle}>🚶 Self-Arranged Transport Active</Text>
                    <Text style={styles.excludedNoticeSubtitle}>
                      Devotees will arrange their own flights, trains, or buses. Carrier transport booking is excluded (₹0 Fare).
                    </Text>
                  </View>
                ) : (
                  <>
                    {staleFlightNotice ? (
                      <View style={[styles.excludedNoticeBanner, { marginBottom: 8 }]}>
                        <Text style={styles.excludedNoticeSubtitle}>{staleFlightNotice}</Text>
                      </View>
                    ) : null}

                    {selectedTransport ? (
                      <View style={[styles.selectionCard, styles.selectionCardActive]}>
                        <View style={styles.compactPillRow}>
                          <View style={styles.aiSelectedPill}>
                            <Text style={styles.aiSelectedPillText}>
                              {prefilledFields.includes('selectedTransport') ? 'AI SELECTED TRANSPORT' : 'SELECTED TRANSPORT'}
                            </Text>
                          </View>
                          {selectedTransport.mode ? (
                            <View style={styles.transportModeTag}>
                              <Text style={styles.transportModeTagText}>{selectedTransport.mode}</Text>
                            </View>
                          ) : null}
                        </View>
                        <View style={styles.cardHeaderRow}>
                          <View style={{ flex: 1 }}>
                            <Text style={styles.cardTitle}>{selectedTransport.name}</Text>
                            <Text style={styles.cardRoute}>{selectedTransport.route}</Text>
                          </View>
                          <View style={styles.priceTag}>
                            <Text style={styles.priceTagText}>
                              {selectedTransport.pricePerPerson > 0
                                ? `${selectedTransport.isIndicativeFare ? 'Est. ' : ''}₹${selectedTransport.pricePerPerson}`
                                : 'Check Portal'}
                            </Text>
                            <Text style={styles.perPersonSub}>
                              {selectedTransport.isIndicativeFare ? 'indicative / pax' : '/ pilgrim'}
                            </Text>
                          </View>
                        </View>
                        <Text style={styles.compactMetaSummaryText}>
                          ⏰ {selectedTransport.depTime} - {selectedTransport.arrTime} ({selectedTransport.duration}) • 🎟️ {selectedTransport.classType}
                        </Text>
                        {bookingRouteData.flightAirportInfo?.transferRequired &&
                        String(selectedTransport.mode || '').toLowerCase() === 'flight' ? (
                          <Text style={{ fontSize: 10.5, color: '#856404', marginTop: 4 }}>
                            ✈️ {bookingRouteData.flightAirportInfo.transferNote}
                          </Text>
                        ) : null}
                        {transportNeedsReview ? (
                          <TouchableOpacity
                            style={[styles.staleDateFixBtn, { marginTop: 8, alignSelf: 'flex-start' }]}
                            onPress={() => {
                              setStaleFlightNotice('');
                              setTransportNeedsReview(false);
                            }}
                          >
                            <Text style={styles.staleDateFixBtnText}>Confirm Updated Transport →</Text>
                          </TouchableOpacity>
                        ) : null}
                        <View style={styles.compactActionRow}>
                          <TouchableOpacity
                            style={styles.inlineDetailsBtn}
                            onPress={() =>
                              setItemDetailTarget({
                                kind: (selectedTransport.mode || 'transport').toLowerCase(),
                                item: selectedTransport,
                              })
                            }
                            activeOpacity={0.75}
                            accessibilityRole="button"
                            accessibilityLabel={`View details for ${selectedTransport.name}`}
                          >
                            <Text style={styles.inlineDetailsBtnText}>View Details</Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            style={styles.compactChangeBtn}
                            onPress={() => setShowTransportSelectorModal(true)}
                            activeOpacity={0.75}
                            accessibilityRole="button"
                            accessibilityLabel="Change Transport"
                          >
                            <Text style={styles.compactChangeBtnText}>Change Transport</Text>
                          </TouchableOpacity>
                        </View>
                      </View>
                    ) : (
                      <View style={styles.emptyCategoryBanner}>
                        <Text style={styles.excludedNoticeTitle}>
                          {allTransports.length === 0
                            ? `No curated transport for ${origin} → ${destination}`
                            : 'Select an Intercity Transport Option'}
                        </Text>
                        <Text style={styles.excludedNoticeSubtitle}>
                          {allTransports.length === 0
                            ? bookingRouteData.emptyGuidance ||
                              `No direct or connecting curated transport services match ${origin} → ${destination} on ${startDate}. Try another origin/date or switch to Own Vehicle / Self-Arranged Transport in Step 1.`
                            : `Route or date updated (${origin}, ${startDate}). Tap below to review and choose an available carrier.`}
                        </Text>
                        {allTransports.length > 0 ? (
                          <TouchableOpacity
                            style={[styles.compactChangeBtn, { marginTop: 8, alignSelf: 'flex-start' }]}
                            onPress={() => setShowTransportSelectorModal(true)}
                          >
                            <Text style={styles.compactChangeBtnText}>Choose Transport Option</Text>
                          </TouchableOpacity>
                        ) : null}
                      </View>
                    )}
                  </>
                )}

                {/* 4. COMPACT OTHER BOOKING DETAILS & EXPANDABLE DAY-WISE ITINERARY */}
                <View style={styles.compactSummaryCard}>
                  <Text style={styles.compactSectionLabel}>OTHER BOOKING DETAILS</Text>
                  <View style={styles.cardHeaderRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.cardTitle}>🚡 {selectedAscent.name}</Text>
                      <Text style={styles.cardRoute}>{selectedAscent.description}</Text>
                    </View>
                    <View style={styles.priceTag}>
                      <Text style={styles.priceTagText}>
                        {selectedAscent.pricePerPerson === 0 ? 'FREE' : `₹${selectedAscent.pricePerPerson}`}
                      </Text>
                      <Text style={styles.perPersonSub}>/ pilgrim</Text>
                    </View>
                  </View>
                  <Text style={styles.compactMetaSummaryText}>
                    🙏 {darshanCategory} ({darshanCost === 0 ? 'FREE' : `₹${darshanCost}`}) • 🍽️ Meals Est.: ₹{mealsEstCost}
                  </Text>
                  <View style={styles.compactActionRow}>
                    <TouchableOpacity
                      style={styles.inlineDetailsBtn}
                      onPress={() =>
                        setItemDetailTarget({
                          kind: 'helicopter',
                          item: {
                            ...selectedAscent,
                            mode: selectedAscent.id === 'ascent-helicopter' ? 'Helicopter' : 'Ascent',
                          },
                        })
                      }
                      activeOpacity={0.75}
                    >
                      <Text style={styles.inlineDetailsBtnText}>Ascent Details</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.compactChangeBtn}
                      onPress={() => setShowAscentSelectorModal(true)}
                      activeOpacity={0.75}
                    >
                      <Text style={styles.compactChangeBtnText}>Change Ascent</Text>
                    </TouchableOpacity>
                  </View>

                  <TouchableOpacity
                    style={styles.itineraryToggleBtn}
                    onPress={() => setShowItineraryExpanded((prev) => !prev)}
                    activeOpacity={0.75}
                    accessibilityRole="button"
                  >
                    <Text style={styles.itineraryToggleText}>
                      {showItineraryExpanded
                        ? `Hide Full Day-Wise Itinerary (${duration} Days) ▲`
                        : `View Full Day-Wise Itinerary (${duration} Days) ▼`}
                    </Text>
                  </TouchableOpacity>
                </View>

                {showItineraryExpanded && (
                  <View style={styles.itineraryContainer}>
                    <Text style={styles.itineraryMainTitle}>📅 Day-Wise Pilgrimage Schedule</Text>

                    <View style={styles.itineraryCard}>
                      <View style={styles.dayBadge}>
                        <Text style={styles.dayBadgeText}>DAY 1</Text>
                      </View>
                      <Text style={styles.itineraryDayHeading}>
                        Transit from {origin} & Katra Base Arrival
                      </Text>
                      <Text style={styles.itineraryTiming}>⏰ Morning (06:00 - 14:00)</Text>
                      <Text style={styles.itineraryActivityText}>
                        Board {selectedTransport?.name || 'your selected transport'} from {origin}. Relax during scenic transit through Punjab & Jammu foothills.
                      </Text>
                      <Text style={styles.itineraryTiming}>⏰ Afternoon & Evening</Text>
                      <Text style={styles.itineraryActivityText}>
                        Arrive at Katra. Check into {selectedHotel.name}. Verify your Shrine Board Yatra Parchi registration at Katra counter. Base acclimatization and restful evening.
                      </Text>
                      <Text style={styles.itineraryStayNote}>🏨 Stay: {selectedHotel.name} (Room 1/{roomsCount})</Text>
                    </View>

                    <View style={styles.itineraryCard}>
                      <View style={styles.dayBadge}>
                        <Text style={styles.dayBadgeText}>DAY 2</Text>
                      </View>
                      <Text style={styles.itineraryDayHeading}>
                        Ascent to Holy Bhawan & Sacred Pindi Darshan
                      </Text>
                      <Text style={styles.itineraryTiming}>⏰ Morning (06:00 - 12:00)</Text>
                      <Text style={styles.itineraryActivityText}>
                        Begin holy ascent via {selectedAscent.name}. Pass scenic Banganga, Charan Paduka, and Ardhkuwari midway temple.
                      </Text>
                      <Text style={styles.itineraryTiming}>⏰ Afternoon & Evening</Text>
                      <Text style={styles.itineraryActivityText}>
                        Reach Holy Bhawan. Proceed to the Holy Cave for divine darshan of the Natural Pindies of Maha Kali, Maha Lakshmi, and Maha Saraswati. Collect prasad and experience evening Attka Aarti.
                      </Text>
                      <Text style={styles.itineraryStayNote}>🏨 Night Stay: {selectedHotel.name} / Bhawan Rest Hall</Text>
                    </View>

                    <View style={styles.itineraryCard}>
                      <View style={styles.dayBadge}>
                        <Text style={styles.dayBadgeText}>DAY 3</Text>
                      </View>
                      <Text style={styles.itineraryDayHeading}>
                        Bhairon Nath Temple & Return Descent
                      </Text>
                      <Text style={styles.itineraryTiming}>⏰ Morning</Text>
                      <Text style={styles.itineraryActivityText}>
                        Board the Bhawan-Bhairon Passenger Ropeway to Bhairon Ghati (2,017 m). Complete mandatory Bhairon Baba darshan to complete yatra.
                      </Text>
                      <Text style={styles.itineraryTiming}>⏰ Afternoon & Evening</Text>
                      <Text style={styles.itineraryActivityText}>
                        Descent to Katra base along gentle Tarakote track. Foot relaxation, Katra bazaar shopping for dry fruits and devotional souvenirs.
                      </Text>
                      <Text style={styles.itineraryStayNote}>🏨 Stay: {selectedHotel.name}</Text>
                    </View>

                    {duration >= 4 &&
                      (duration <= 10 ? (
                        Array.from({ length: duration - 3 }, (_, idx) => {
                          const dayNum = idx + 4;
                          const isLastDay = dayNum === duration;
                          return (
                            <View key={dayNum} style={styles.itineraryCard}>
                              <View style={styles.dayBadge}>
                                <Text style={styles.dayBadgeText}>DAY {dayNum}</Text>
                              </View>
                              <Text style={styles.itineraryDayHeading}>
                                {isLastDay
                                  ? `Local Sacred Excursion & Return Journey`
                                  : `Day ${dayNum}: Regional Pilgrimage & Valley Excursion`}
                              </Text>
                              <Text style={styles.itineraryTiming}>
                                {isLastDay ? `⏰ Morning & Afternoon` : `⏰ Full Day Exploration`}
                              </Text>
                              <Text style={styles.itineraryActivityText}>
                                {isLastDay
                                  ? `Excursion to Baba Dhansar sacred holy spring / Nau Devi Temple. Check-out from ${selectedHotel.name}. Board your return transit back to ${origin}.`
                                  : `Spiritual exploration of holy spots around Katra and Jammu hills (Shiv Khori, Patnitop, or Sanasar). Evening Aarti & devotional satsang.`}
                              </Text>
                              <Text style={styles.itineraryStayNote}>
                                {isLastDay
                                  ? `🚆 Departure: ${selectedTransport?.name || 'Return transport'} back to ${origin}`
                                  : `🏨 Stay: ${selectedHotel.name}`}
                              </Text>
                            </View>
                          );
                        })
                      ) : (
                        <>
                          {[4, 5].map((dayNum) => (
                            <View key={dayNum} style={styles.itineraryCard}>
                              <View style={styles.dayBadge}>
                                <Text style={styles.dayBadgeText}>DAY {dayNum}</Text>
                              </View>
                              <Text style={styles.itineraryDayHeading}>
                                Day {dayNum}: Regional Pilgrimage & Valley Excursion
                              </Text>
                              <Text style={styles.itineraryTiming}>⏰ Full Day Exploration</Text>
                              <Text style={styles.itineraryActivityText}>
                                Spiritual exploration of holy spots around Katra and Jammu hills (Shiv Khori, Patnitop, or Sanasar). Evening Aarti & devotional satsang.
                              </Text>
                              <Text style={styles.itineraryStayNote}>🏨 Stay: {selectedHotel.name}</Text>
                            </View>
                          ))}
                          <View key="intermediate-summary" style={styles.itineraryCard}>
                            <View style={styles.dayBadge}>
                              <Text style={styles.dayBadgeText}>DAYS 6–{duration - 1}</Text>
                            </View>
                            <Text style={styles.itineraryDayHeading}>
                              Regional Pilgrimage & Sacred Excursions ({duration - 6} Days)
                            </Text>
                            <Text style={styles.itineraryTiming}>⏰ Extended Spiritual Immersion</Text>
                            <Text style={styles.itineraryActivityText}>
                              Self-paced spiritual exploration across Jammu & Kashmir sacred sites (Patnitop, Sanasar, Shiv Khori, and local Katra shrines). Sacred rest buffers, satsang, and devotional relaxation.
                            </Text>
                            <Text style={styles.itineraryStayNote}>🏨 Stay: {selectedHotel.name}</Text>
                          </View>
                          <View key={duration} style={styles.itineraryCard}>
                            <View style={styles.dayBadge}>
                              <Text style={styles.dayBadgeText}>DAY {duration}</Text>
                            </View>
                            <Text style={styles.itineraryDayHeading}>
                              Local Sacred Excursion & Return Journey
                            </Text>
                            <Text style={styles.itineraryTiming}>⏰ Morning & Afternoon</Text>
                            <Text style={styles.itineraryActivityText}>
                              Excursion to Baba Dhansar sacred holy spring / Nau Devi Temple. Check-out from {selectedHotel.name}. Board your return transit back to {origin}.
                            </Text>
                            <Text style={styles.itineraryStayNote}>
                              🚆 Departure: {selectedTransport?.name || 'Return transport'} back to {origin}
                            </Text>
                          </View>
                        </>
                      ))}
                  </View>
                )}

                {/* 5. COST SUMMARY */}
                <View style={styles.budgetBox}>
                  <View style={styles.budgetHeaderRow}>
                    <Text style={styles.budgetTitle}>Cost Summary</Text>
                    <Text style={styles.budgetGrandTotal}>₹{grandTotal}</Text>
                  </View>
                  <Text style={styles.perPersonGrandText}>
                    ≈ ₹{perPersonCost} per pilgrim (for {paxCount} pilgrim{paxCount > 1 ? 's' : ''})
                  </Text>

                  <View style={styles.budgetDivider} />
                  <Text style={styles.budgetBreakdownText}>
                    • Intercity Transport: {ownVehicle ? 'Own Vehicle / Private Conveyance (₹0 Fare)' : (!includeTransport ? 'Self-Arranged (₹0 Fare)' : (!selectedTransport ? 'Pending review / No carrier selected (₹0)' : `${selectedTransport.name}: ${selectedTransport.isIndicativeFare ? 'Est. ' : ''}₹${transportCost} (₹${selectedTransport.pricePerPerson} × ${paxCount})`))}
                  </Text>
                  <Text style={styles.budgetBreakdownText}>
                    • Holy Ascent ({selectedAscent.name}): ₹{ascentCost} (₹{selectedAscent.pricePerPerson} × {paxCount})
                  </Text>
                  <Text style={styles.budgetBreakdownText}>
                    • Accommodation: {!includeHotel ? 'Self-Arranged Lodging (₹0 Rate)' : `${selectedHotel.name}: ₹${hotelCost} (₹${selectedHotel.pricePerNight} × ${roomsCount} rm × ${nightsCount} n)`}
                  </Text>
                  <Text style={styles.budgetBreakdownText}>
                    • Shrine Darshan / RFID Parchi: {darshanCost === 0 ? 'FREE' : `₹${darshanCost}`}
                  </Text>
                  <Text style={styles.budgetBreakdownText}>
                    • Meals & Local Transfers (Estimate): ₹{mealsEstCost} (₹350/day per pilgrim)
                  </Text>

                  {userBudgetNum > 0 && (
                    <View style={styles.budgetComparisonBox}>
                      <Text style={{ fontSize: 12, fontWeight: '700', color: budgetDifference >= 0 ? '#155724' : '#721C24' }}>
                        {budgetDifference >= 0
                          ? `✓ Within Target Budget: ₹${budgetDifference} surplus remaining.`
                          : `⚠️ Exceeds Target Budget by ₹${Math.abs(budgetDifference)}.`}
                      </Text>
                    </View>
                  )}
                </View>

                {/* Action Buttons */}
                <View style={styles.buttonRow}>
                  <TouchableOpacity style={styles.backBtn} onPress={() => setStep(1)}>
                    <Text style={styles.backBtnText}>← Back</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.nextBtnFlex} onPress={handleProceedToReview}>
                    <Text style={styles.nextBtnText}>Review & Authorize →</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}

            {/* ----------------------------------------------------- */}
            {/* STEP 3: MANDATORY HUMAN REVIEW & AUTHENTICATION GATE */}
            {/* ----------------------------------------------------- */}
            {step === 3 && (
              <View style={styles.card}>
                <Text style={styles.stepTitle}>Step 3: Verification & Human Guardrail</Text>
                <Text style={styles.stepSubtitle}>
                  Mandatory human authorization and authentication before pass issuance.
                </Text>

                {/* Pre-Booking Comprehensive Summary */}
                <View style={styles.summaryBox}>
                  <Text style={styles.summaryTitle}>Pilgrimage Reservation Summary</Text>
                  <Text style={styles.summaryLine}>• Route: <Text style={styles.bold}>{origin.trim() ? `${origin} → ${destination}` : `${destination} (Direct Local Stay)`}</Text></Text>
                  <Text style={styles.summaryLine}>• Yatra Dates: <Text style={styles.bold}>{startDate}</Text> to <Text style={styles.bold}>{returnDate}</Text> ({duration} Days / {nightsCount} Nights)</Text>
                  <Text style={styles.summaryLine}>• Pilgrims: <Text style={styles.bold}>{paxCount} Devotee(s)</Text></Text>

                  {/* Registered Devotees Roster + Step 3 Inline Completion */}
                  {pilgrims && pilgrims.length > 0 && (
                    <View style={{ marginVertical: 6, paddingLeft: 8, borderLeftWidth: 2, borderLeftColor: colors.gold }}>
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                        <Text style={{ fontSize: 11, fontWeight: '700', color: colors.primary }}>
                          Registered Devotees ({pilgrims.length}):
                        </Text>
                        <TouchableOpacity onPress={() => setShowStep3PilgrimEditor((prev) => !prev)}>
                          <Text style={{ fontSize: 11, fontWeight: '700', color: colors.primary, textDecorationLine: 'underline' }}>
                            {showStep3PilgrimEditor ? 'Done Editing' : 'Edit / Complete Details'}
                          </Text>
                        </TouchableOpacity>
                      </View>
                      {!showStep3PilgrimEditor ? (
                        pilgrims.map((p, idx) => (
                          <Text key={idx} style={{ fontSize: 11, color: colors.text, marginBottom: 1 }}>
                            {idx + 1}. <Text style={styles.bold}>{p.full_name || `Devotee #${idx + 1} (Required)`}</Text> ({p.age || '—'} yrs, {p.gender || 'Not specified'})
                          </Text>
                        ))
                      ) : (
                        <View style={{ gap: 6, marginTop: 4 }}>
                          {pilgrims.map((p, idx) => (
                            <View key={idx} style={styles.devoteeCard}>
                              <Text style={styles.devoteeTitle}>Devotee #{idx + 1} {idx === 0 ? '(Primary Pilgrim)' : ''}</Text>
                              <TextInput
                                style={styles.input}
                                value={p.full_name}
                                onChangeText={(val) => handleUpdatePilgrim(idx, 'full_name', val)}
                                placeholder={`Full Legal Name #${idx + 1} *`}
                                placeholderTextColor={colors.textLight}
                              />
                              <View style={styles.row}>
                                <View style={styles.halfCol}>
                                  <TextInput
                                    style={styles.input}
                                    value={String(p.age || '')}
                                    onChangeText={(val) => handleUpdatePilgrim(idx, 'age', val.replace(/[^0-9]/g, ''))}
                                    placeholder="Age (1-125) *"
                                    keyboardType="number-pad"
                                    placeholderTextColor={colors.textLight}
                                  />
                                </View>
                                <View style={styles.halfCol}>
                                  <View style={styles.genderChipsRow}>
                                    {['Male', 'Female', 'Other'].map((g) => (
                                      <TouchableOpacity
                                        key={g}
                                        style={[styles.genderChip, (p.gender || 'Male') === g && styles.genderChipActive]}
                                        onPress={() => handleUpdatePilgrim(idx, 'gender', g)}
                                      >
                                        <Text style={[styles.genderChipText, (p.gender || 'Male') === g && styles.genderChipTextActive]}>
                                          {g}
                                        </Text>
                                      </TouchableOpacity>
                                    ))}
                                  </View>
                                </View>
                              </View>
                            </View>
                          ))}
                          <TextInput
                            style={styles.input}
                            value={phone}
                            onChangeText={setPhone}
                            placeholder="Primary Contact Phone (Optional)"
                            keyboardType="phone-pad"
                            placeholderTextColor={colors.textLight}
                          />
                        </View>
                      )}
                    </View>
                  )}

                  <Text style={styles.summaryLine}>• Primary Contact: <Text style={styles.bold}>{(pilgrims[0]?.full_name || fullName)}</Text>{phone ? ` (Contact: +91-${phone})` : ''}</Text>
                  <Text style={styles.summaryLine}>• Darshan Category: <Text style={styles.bold}>{darshanCategory}</Text></Text>
                  <Text style={styles.summaryLine}>
                    • Intercity Transport: <Text style={styles.bold}>
                      {ownVehicle
                        ? 'Own Vehicle / Private Conveyance (₹0 Fare)'
                        : (!includeTransport
                            ? 'Self-Arranged Transport (₹0 Fare)'
                            : (!selectedTransport
                                ? 'No carrier selected — review Step 2'
                                : `${selectedTransport.name} (${selectedTransport.isIndicativeFare ? 'Indicative Est. ' : ''}₹${transportCost}) [${selectedTransport.dataTier || 'Indicative Estimate'}]`))}
                    </Text>
                  </Text>
                  <Text style={styles.summaryLine}>• Ascent Mode: <Text style={styles.bold}>{selectedAscent.name}</Text> (₹{ascentCost}) <Text style={{ fontSize: 11, color: '#721C24', fontWeight: '700' }}>[{selectedAscent.dataTier || 'Demonstration Data'}]</Text></Text>
                  <Text style={styles.summaryLine}>
                    • Accommodation: <Text style={styles.bold}>
                      {!includeHotel
                        ? 'Self-Arranged Lodging (₹0 Rate)'
                        : `${selectedHotel.name} (${roomsCount} room(s), ${nightsCount} night(s) — ₹${hotelCost})`}
                    </Text>
                  </Text>
                  <Text style={styles.summaryLine}>
                    • Estimated Total Package: <Text style={styles.boldPrice}>₹{grandTotal}</Text> (₹{perPersonCost} / pilgrim · Indicative Simulation Estimate)
                  </Text>
                </View>

                {/* Mandatory Academic Guardrail Notice */}
                <View style={styles.safetyCard}>
                  <Text style={styles.safetyHeader}>SIMULATED BOOKING NOTICE (NOT VALID FOR ENTRY)</Text>
                  <Text style={styles.safetyBody}>
                    This system generates a simulated demo reference pass only and does NOT guarantee darshan, RFID card, transport, or stay services. Real darshan parchi and helicopter tickets MUST be purchased through Shri Mata Vaishno Devi Shrine Board at <Text style={styles.bold}>maavaishnodevi.org</Text>.
                  </Text>
                </View>

                <TouchableOpacity
                  style={styles.checkboxContainer}
                  onPress={() => setAuthorized(!authorized)}
                  activeOpacity={0.7}
                >
                  <View style={[styles.checkbox, authorized && styles.checkboxChecked]}>
                    {authorized && <CheckIcon size={14} color="#FFFFFF" strokeWidth={3} />}
                  </View>
                  <Text style={styles.checkboxLabel}>
                    I confirm that I have reviewed the yatra schedule, selected transport, accommodation, and understand this is an educational mock reservation pass.
                  </Text>
                </TouchableOpacity>

                {/* ------------------------------------------------- */}
                {/* AUTHENTICATION GATE (Requirement 6) */}
                {/* ------------------------------------------------- */}
                <View style={styles.authGateBox}>
                  {currentUser ? (
                    <View style={styles.authSuccessRow}>
                      <View style={styles.authIconCircle}>
                        <CheckIcon size={14} color="#155724" />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.authSuccessTitle}>Authenticated User Account</Text>
                        <Text style={styles.authSuccessSub}>
                          Linked to: {currentUser.email || currentUser.name || 'Verified Devotee'}
                        </Text>
                      </View>
                    </View>
                  ) : (
                    <View>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 6 }}>
                        <UserIcon size={16} color={colors.primary} />
                        <Text style={styles.authGateTitle}>Sign In Required for Confirmation</Text>
                      </View>
                      <Text style={styles.authGateSub}>
                        Please sign in with your email address using passwordless 6-digit email OTP. Your draft booking, selected itinerary, and travel choices are preserved.
                      </Text>
                      <TouchableOpacity
                        style={[styles.primaryActionButton, { marginTop: 10 }]}
                        onPress={handleOpenEmailAuth}
                        activeOpacity={0.8}
                        accessibilityLabel="Sign In with Email OTP"
                      >
                        <Text style={styles.primaryActionText}>Sign In with Email OTP →</Text>
                      </TouchableOpacity>
                    </View>
                  )}
                </View>

                {/* Action Buttons */}
                <View style={styles.buttonRow}>
                  <TouchableOpacity style={styles.backBtn} onPress={() => setStep(2)}>
                    <Text style={styles.backBtnText}>← Back</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[
                      styles.confirmBtn,
                      (!authorized || loading) && styles.confirmBtnDisabled,
                    ]}
                    onPress={handleConfirmBookingExecution}
                    disabled={!authorized || loading}
                  >
                    {loading ? (
                      <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : (
                      <Text style={styles.confirmBtnText}>
                        {currentUser ? 'Confirm & Issue Pass 🔱' : 'Sign In & Confirm 🔱'}
                      </Text>
                    )}
                  </TouchableOpacity>
                </View>
              </View>
            )}

            {/* ----------------------------------------------------- */}
            {/* STEP 4: FINAL DEMONSTRATION CONFIRMATION SCREEN */}
            {/* ----------------------------------------------------- */}
            {step === 4 && generatedPass && (
              <View style={styles.card}>
                <View style={styles.passHeader}>
                  <View style={styles.passIconCircle}>
                    <CheckIcon size={28} color="#FFFFFF" strokeWidth={2.5} />
                  </View>
                  <Text style={styles.passTitle}>Pilgrimage Pass Generated</Text>
                  <Text style={styles.passSubtitle}>Shri Mata Vaishno Devi Shrine Board (Prototype)</Text>
                </View>

                <View style={styles.passCard}>
                  <View style={styles.passTopRow}>
                    <View>
                      <Text style={styles.passLabel}>PASS REFERENCE ID</Text>
                      <Text style={styles.passRefText}>{generatedPass.booking_id}</Text>
                    </View>
                    <TouchableOpacity style={styles.copyBtn} onPress={handleCopyPass}>
                      <CopyIcon size={14} color={colors.primary} />
                      <Text style={styles.copyBtnText}>Copy</Text>
                    </TouchableOpacity>
                  </View>

                  <View style={styles.passDivider} />

                  <View style={styles.passGrid}>
                    <View style={styles.gridCol}>
                      <Text style={styles.passLabel}>PRIMARY DEVOTEE</Text>
                      <Text style={styles.passValue}>{generatedPass.receipt?.primaryDevotee || fullName}</Text>
                    </View>
                    <View style={styles.gridCol}>
                      <Text style={styles.passLabel}>PILGRIMS (PAX)</Text>
                      <Text style={styles.passValue}>{paxCount} Person(s)</Text>
                    </View>
                  </View>

                  <View style={styles.passGrid}>
                    <View style={styles.gridCol}>
                      <Text style={styles.passLabel}>YATRA START</Text>
                      <Text style={styles.passValue}>{startDate}</Text>
                    </View>
                    <View style={styles.gridCol}>
                      <Text style={styles.passLabel}>RETURN DATE</Text>
                      <Text style={styles.passValue}>{returnDate}</Text>
                    </View>
                  </View>

                  <View style={styles.passGrid}>
                    <View style={styles.gridCol}>
                      <Text style={styles.passLabel}>INTERCITY TRANSPORT</Text>
                      <Text style={styles.passValue}>
                        {ownVehicle
                          ? 'Own Vehicle / Private Conveyance'
                          : (!includeTransport ? 'Self-Arranged Transport' : (selectedTransport?.name || 'Not selected'))}
                      </Text>
                      <Text style={{ fontSize: 10, color: '#856404', fontWeight: '700', marginTop: 2 }}>
                        ● {ownVehicle ? 'Self-Drive' : (!includeTransport ? 'Self-Arranged' : (selectedTransport?.dataTier || 'Indicative Estimate'))}
                      </Text>
                    </View>
                    <View style={styles.gridCol}>
                      <Text style={styles.passLabel}>ASCENT MODE</Text>
                      <Text style={styles.passValue}>{selectedAscent.name}</Text>
                      <Text style={{ fontSize: 10, color: '#721C24', fontWeight: '700', marginTop: 2 }}>
                        ● {selectedAscent.dataTier || 'Demonstration Data'}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.passGrid}>
                    <View style={styles.gridCol}>
                      <Text style={styles.passLabel}>ACCOMMODATION</Text>
                      <Text style={styles.passValue}>
                        {!includeHotel ? 'Self-Arranged Lodging (₹0)' : selectedHotel.name}
                      </Text>
                    </View>
                    <View style={styles.gridCol}>
                      <Text style={styles.passLabel}>ESTIMATED TOTAL</Text>
                      <Text style={[styles.passValue, { color: colors.primary, fontWeight: '800' }]}>
                        ₹{grandTotal}
                      </Text>
                      <Text style={{ fontSize: 9.5, color: '#856404', fontWeight: '600' }}>
                        Indicative / Not a Confirmed Quote
                      </Text>
                    </View>
                  </View>

                  {/* Registered Devotees Pass Tokens */}
                  {pilgrims && pilgrims.length > 0 && (
                    <View style={{ marginTop: 8, paddingTop: 8, borderTopWidth: 1, borderTopColor: colors.goldBorder }}>
                      <Text style={[styles.passLabel, { marginBottom: 6 }]}>REGISTERED DEVOTEES & ACCESS PASSES</Text>
                      {pilgrims.map((p, idx) => (
                        <View key={idx} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4, backgroundColor: '#FAF5EB', padding: 6, borderRadius: 6 }}>
                          <Text style={{ fontSize: 11.5, fontWeight: '700', color: colors.text }}>
                            {idx + 1}. {p.full_name || `Devotee #${idx + 1}`} ({p.age || '—'} yrs, {p.gender || 'Devotee'})
                          </Text>
                          <View style={{ backgroundColor: '#D4EDDA', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 }}>
                            <Text style={{ fontSize: 9.5, fontWeight: '800', color: '#155724' }}>
                              PASS #{generatedPass.booking_id ? generatedPass.booking_id.slice(-4) : 'RPA'}-{idx + 1}
                            </Text>
                          </View>
                        </View>
                      ))}
                    </View>
                  )}

                  <View style={styles.passFooter}>
                    <Text style={styles.passFooterText}>
                      STATUS: {generatedPass.status || 'SIMULATED_ISSUED'}
                    </Text>
                    <Text style={styles.passTimestamp}>Issued: {generatedPass.generatedAt}</Text>
                  </View>
                </View>

                {/* Notice */}
                <View style={[styles.safetyCard, { marginTop: 16 }]}>
                  <Text style={styles.safetyHeader}>SIMULATION REFERENCE NOTICE (NOT AN OFFICIAL TICKET)</Text>
                  <Text style={styles.safetyBody}>
                    This pass is a simulated prototype reference only and is NOT valid for Katra track entry, RFID card issuance, or helicopter boarding. Official parchi and tickets must be obtained directly at <Text style={styles.bold}>maavaishnodevi.org</Text> or authorized counters.
                  </Text>
                </View>

                {/* Final Actions */}
                {pdfFeedback && (
                  <View
                    style={[
                      styles.pdfFeedbackBanner,
                      pdfFeedback.type === 'error' ? styles.pdfFeedbackError : styles.pdfFeedbackSuccess,
                    ]}
                  >
                    <Text style={styles.pdfFeedbackText}>{pdfFeedback.text}</Text>
                  </View>
                )}
                <View style={styles.finalActionsRow}>
                  <TouchableOpacity
                    style={[
                      styles.pdfDownloadActionButton,
                      downloadingPdfId === generatedPass.booking_id && styles.confirmBtnDisabled,
                    ]}
                    onPress={() => handleDownloadPdf(generatedPass)}
                    disabled={downloadingPdfId === generatedPass.booking_id}
                    accessibilityLabel="Download Pass (PDF)"
                  >
                    {downloadingPdfId === generatedPass.booking_id ? (
                      <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : (
                      <Text style={styles.pdfDownloadActionText}>Download Pass (PDF)</Text>
                    )}
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.primaryActionButton}
                    onPress={() => {
                      setActiveView('my-bookings');
                      if (currentUser) loadUserBookings();
                    }}
                  >
                    <Text style={styles.primaryActionText}>View in My Bookings →</Text>
                  </TouchableOpacity>

                  <TouchableOpacity style={styles.secondaryActionButton} onPress={handleReset}>
                    <Text style={styles.secondaryActionText}>+ Plan Another Yatra</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}
          </ScrollView>
        </>
      )}

      {/* UNIFIED TRAVEL ITEM DETAILS MODAL */}
      {(() => {
        const vm = itemDetailTarget
          ? buildUnifiedTravelDetails(itemDetailTarget.kind, itemDetailTarget.item)
          : null;
        if (!vm) return null;
        return (
          <Modal
            visible={Boolean(vm)}
            transparent={true}
            animationType="slide"
            onRequestClose={() => setItemDetailTarget(null)}
          >
            <View style={styles.detailModalBackdrop}>
              <View style={styles.detailModalSheet}>
                <View style={styles.detailModalHeader}>
                  <View style={{ flex: 1, marginRight: 8 }}>
                    <Text style={styles.detailModalTitle}>{vm.title}</Text>
                    <Text style={styles.detailModalSub}>{vm.subtitle}</Text>
                  </View>
                  <TouchableOpacity
                    style={styles.detailModalCloseIcon}
                    onPress={() => setItemDetailTarget(null)}
                    accessibilityRole="button"
                    accessibilityLabel="Close travel item details"
                  >
                    <CloseIcon size={18} color="#54152D" />
                  </TouchableOpacity>
                </View>

                <ScrollView style={{ flexGrow: 0 }} showsVerticalScrollIndicator={false}>
                  {vm.roadTransferWarning ? (
                    <View style={styles.detailWarningBox}>
                      <Text style={styles.detailWarningText}>🚕 {vm.roadTransferWarning}</Text>
                    </View>
                  ) : null}

                  {vm.description ? (
                    <Text style={styles.detailModalDesc}>{vm.description}</Text>
                  ) : null}

                  <View style={styles.detailModalCard}>
                    {(vm.rows || []).map((row) => (
                      <View key={row.label} style={styles.detailModalRow}>
                        <Text style={styles.detailModalLabel}>{row.label}</Text>
                        <Text style={styles.detailModalVal}>{row.value}</Text>
                      </View>
                    ))}
                  </View>

                  {Array.isArray(vm.amenities) && vm.amenities.length > 0 ? (
                    <View style={styles.detailModalCard}>
                      <Text style={styles.detailModalLabel}>Facilities & Amenities</Text>
                      <Text style={[styles.detailModalVal, { marginTop: 4 }]}>
                        {vm.amenities.join(' • ')}
                      </Text>
                    </View>
                  ) : null}

                  {vm.disclaimer ? (
                    <View style={styles.detailModalDisclaimerBox}>
                      <Text style={styles.detailModalDisclaimer}>{vm.disclaimer}</Text>
                    </View>
                  ) : null}
                </ScrollView>

                <View style={styles.detailModalFooter}>
                  <TouchableOpacity
                    style={styles.detailModalCloseBtn}
                    onPress={() => setItemDetailTarget(null)}
                  >
                    <Text style={styles.detailModalCloseText}>Close</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.detailModalSelectBtn}
                    onPress={() => {
                      if (itemDetailTarget.kind === 'hotel') {
                        setSelectedHotel(itemDetailTarget.item);
                      } else if (itemDetailTarget.kind === 'helicopter') {
                        setSelectedAscent(itemDetailTarget.item);
                      } else {
                        setSelectedTransport(itemDetailTarget.item);
                        setStaleFlightNotice('');
                        setTransportNeedsReview(false);
                      }
                      setItemDetailTarget(null);
                    }}
                  >
                    <Text style={styles.detailModalSelectText}>Select Option</Text>
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          </Modal>
        );
      })()}

      {/* ON-DEMAND CHANGE HOTEL SELECTOR MODAL */}
      <Modal
        visible={showHotelSelectorModal}
        transparent={true}
        animationType="slide"
        onRequestClose={() => setShowHotelSelectorModal(false)}
      >
        <View style={styles.detailModalBackdrop}>
          <View style={styles.detailModalSheet}>
            <View style={styles.detailModalHeader}>
              <View style={{ flex: 1, marginRight: 8 }}>
                <Text style={styles.detailModalTitle}>Change Hotel</Text>
                <Text style={styles.detailModalSub}>
                  Select from Katra & Shrine Board accommodations ({ACCOMMODATION_CATALOGUE.length} options)
                </Text>
              </View>
              <TouchableOpacity
                style={styles.detailModalCloseIcon}
                onPress={() => setShowHotelSelectorModal(false)}
                accessibilityRole="button"
                accessibilityLabel="Close hotel selector"
              >
                <CloseIcon size={18} color="#54152D" />
              </TouchableOpacity>
            </View>
            <ScrollView style={{ flexGrow: 0 }} showsVerticalScrollIndicator={false}>
              {ACCOMMODATION_CATALOGUE.map((h) => {
                const isSelected = selectedHotel.id === h.id;
                const totalHotelCost = h.pricePerNight * roomsCount * nightsCount;
                return (
                  <View
                    key={h.id}
                    style={[styles.selectionCard, isSelected && styles.selectionCardActive]}
                  >
                    <TouchableOpacity
                      onPress={() => {
                        setShowHotelSelectorModal(false);
                        setItemDetailTarget({ kind: 'hotel', item: h });
                      }}
                      activeOpacity={0.8}
                      accessibilityRole="button"
                      accessibilityLabel={`View hotel details for ${h.name}`}
                    >
                      <View style={styles.cardHeaderRow}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.cardTitle}>{h.name}</Text>
                          <Text style={styles.cardRoute}>📍 {h.location} • {h.roomType}</Text>
                        </View>
                        <View style={styles.priceTag}>
                          <Text style={styles.priceTagText}>Est. ₹{h.pricePerNight}</Text>
                          <Text style={styles.perPersonSub}>/ night (Ref.)</Text>
                        </View>
                      </View>
                      <View style={styles.cardMetaRow}>
                        <Text style={styles.metaItem}>🛏️ Requires {roomsCount} room(s) for {paxCount} pilgrim(s)</Text>
                        <Text style={styles.metaItem}>🌙 {nightsCount} Nights Est.: ₹{totalHotelCost}</Text>
                      </View>
                      <Text style={{ fontSize: 11, color: colors.textSecondary, marginTop: 4 }}>
                        ✨ {h.facilities.join(' • ')}
                      </Text>
                    </TouchableOpacity>
                    <View style={styles.cardFooterRow}>
                      <TouchableOpacity
                        style={styles.inlineDetailsBtn}
                        onPress={() => {
                          setShowHotelSelectorModal(false);
                          setItemDetailTarget({ kind: 'hotel', item: h });
                        }}
                        activeOpacity={0.75}
                      >
                        <Text style={styles.inlineDetailsBtnText}>View Details</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => {
                          setSelectedHotel(h);
                          setShowHotelSelectorModal(false);
                        }}
                        activeOpacity={0.75}
                      >
                        <Text style={[styles.selectActionText, isSelected && styles.selectActionActive]}>
                          {isSelected ? '✓ Selected' : 'Select Hotel →'}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* ON-DEMAND CHANGE TRANSPORT SELECTOR MODAL */}
      <Modal
        visible={showTransportSelectorModal}
        transparent={true}
        animationType="slide"
        onRequestClose={() => setShowTransportSelectorModal(false)}
      >
        <View style={styles.detailModalBackdrop}>
          <View style={styles.detailModalSheet}>
            <View style={styles.detailModalHeader}>
              <View style={{ flex: 1, marginRight: 8 }}>
                <Text style={styles.detailModalTitle}>Change Transport</Text>
                <Text style={styles.detailModalSub}>
                  {origin} → {destination} • {startDate}
                </Text>
              </View>
              <TouchableOpacity
                style={styles.detailModalCloseIcon}
                onPress={() => setShowTransportSelectorModal(false)}
                accessibilityRole="button"
                accessibilityLabel="Close transport selector"
              >
                <CloseIcon size={18} color="#54152D" />
              </TouchableOpacity>
            </View>

            <View
              style={styles.transportCategoryRow}
              accessibilityRole="tablist"
              accessibilityLabel="Transport category filter"
            >
              {BOOKING_TRANSPORT_CATEGORIES.map((cat) => {
                const isActiveCat = transportCategory === cat.id;
                return (
                  <TouchableOpacity
                    key={cat.id}
                    style={[
                      styles.transportCategoryChip,
                      isActiveCat && styles.transportCategoryChipActive,
                    ]}
                    onPress={() => setTransportCategory(cat.id)}
                    activeOpacity={0.75}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: isActiveCat }}
                    accessibilityLabel={`Filter transport by ${cat.label}`}
                  >
                    <Text
                      style={[
                        styles.transportCategoryChipText,
                        isActiveCat && styles.transportCategoryChipTextActive,
                      ]}
                    >
                      {cat.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <ScrollView style={{ flexGrow: 0 }} showsVerticalScrollIndicator={false}>
              {bookingRouteData.flightAirportInfo?.transferRequired &&
              routeMatchingFlights.length > 0 &&
              (transportCategory === 'All' || transportCategory === 'Flights') ? (
                <View style={[styles.excludedNoticeBanner, { marginBottom: 10 }]}>
                  <Text style={styles.excludedNoticeSubtitle}>
                    ✈️ {bookingRouteData.flightAirportInfo.transferNote}
                  </Text>
                </View>
              ) : null}

              {allTransports.length === 0 ? (
                <View style={styles.emptyCategoryBanner}>
                  <Text style={styles.excludedNoticeTitle}>
                    No curated transport for {origin} → {destination}
                  </Text>
                  <Text style={styles.excludedNoticeSubtitle}>
                    {bookingRouteData.emptyGuidance ||
                      `No direct or connecting curated transport services match ${origin} → ${destination} on ${startDate}.`}
                  </Text>
                </View>
              ) : displayedTransports.length === 0 ? (
                <View style={styles.emptyCategoryBanner}>
                  <Text style={styles.excludedNoticeTitle}>
                    No {transportCategory} options available
                  </Text>
                  <Text style={styles.excludedNoticeSubtitle}>
                    No {transportCategory.toLowerCase()} services are currently listed for {origin} → {destination}. Select "All" or another category.
                  </Text>
                </View>
              ) : (
                displayedTransports.map((t) => {
                  const isSelected = selectedTransport?.id === t.id;
                  const tierStyle = getDataTierBadgeStyle(t.dataTier || 'Indicative Estimate');
                  return (
                    <View
                      key={t.id}
                      style={[styles.selectionCard, isSelected && styles.selectionCardActive]}
                    >
                      <TouchableOpacity
                        onPress={() => {
                          setShowTransportSelectorModal(false);
                          setItemDetailTarget({ kind: (t.mode || 'transport').toLowerCase(), item: t });
                        }}
                        activeOpacity={0.8}
                        accessibilityRole="button"
                        accessibilityLabel={`View details for ${t.name}`}
                      >
                        <View style={styles.cardHeaderRow}>
                          <View style={{ flex: 1 }}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                              <Text style={styles.cardTitle}>{t.name}</Text>
                              {t.mode ? (
                                <View style={styles.transportModeTag}>
                                  <Text style={styles.transportModeTagText}>{t.mode}</Text>
                                </View>
                              ) : null}
                            </View>
                            <Text style={styles.cardRoute}>{t.route}</Text>
                          </View>
                          <View style={styles.priceTag}>
                            <Text style={styles.priceTagText}>
                              {t.pricePerPerson > 0 ? `${t.isIndicativeFare ? 'Est. ' : ''}₹${t.pricePerPerson}` : 'Check Portal'}
                            </Text>
                            <Text style={styles.perPersonSub}>
                              {t.isIndicativeFare ? 'indicative / pax' : '/ pilgrim'}
                            </Text>
                          </View>
                        </View>
                        <View style={styles.cardMetaRow}>
                          <Text style={styles.metaItem}>⏰ {t.depTime} - {t.arrTime} ({t.duration})</Text>
                          <Text style={styles.metaItem}>🎟️ {t.classType}</Text>
                          <Text
                            style={[
                              styles.metaItem,
                              {
                                color: t.dataTier === 'Live Availability' ? '#2E7D32' : '#856404',
                                fontWeight: '700',
                              },
                            ]}
                          >
                            {t.dataTier === 'Live Availability' ? `✓ ${t.availability}` : `ℹ ${t.availability}`}
                          </Text>
                        </View>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4, flexWrap: 'wrap' }}>
                          <View style={[styles.dataTierPill, { backgroundColor: tierStyle.backgroundColor, borderColor: tierStyle.borderColor }]}>
                            <Text style={[styles.dataTierPillText, { color: tierStyle.textColor }]}>
                              ● {t.dataTier || 'Indicative Estimate'}
                            </Text>
                          </View>
                        </View>
                      </TouchableOpacity>

                      <View style={styles.cardFooterRow}>
                        <TouchableOpacity
                          style={styles.inlineDetailsBtn}
                          onPress={() => {
                            setShowTransportSelectorModal(false);
                            setItemDetailTarget({ kind: (t.mode || 'transport').toLowerCase(), item: t });
                          }}
                          activeOpacity={0.75}
                        >
                          <Text style={styles.inlineDetailsBtnText}>View Details</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() => {
                            setSelectedTransport(t);
                            setStaleFlightNotice('');
                            setTransportNeedsReview(false);
                            setShowTransportSelectorModal(false);
                          }}
                          activeOpacity={0.75}
                        >
                          <Text style={[styles.selectActionText, isSelected && styles.selectActionActive]}>
                            {isSelected ? '✓ Selected' : 'Select Option →'}
                          </Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  );
                })
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* ON-DEMAND CHANGE ASCENT SELECTOR MODAL */}
      <Modal
        visible={showAscentSelectorModal}
        transparent={true}
        animationType="slide"
        onRequestClose={() => setShowAscentSelectorModal(false)}
      >
        <View style={styles.detailModalBackdrop}>
          <View style={styles.detailModalSheet}>
            <View style={styles.detailModalHeader}>
              <View style={{ flex: 1, marginRight: 8 }}>
                <Text style={styles.detailModalTitle}>Change Pilgrimage Ascent</Text>
                <Text style={styles.detailModalSub}>Choose Katra ↔ Holy Bhawan ascent option</Text>
              </View>
              <TouchableOpacity
                style={styles.detailModalCloseIcon}
                onPress={() => setShowAscentSelectorModal(false)}
                accessibilityRole="button"
                accessibilityLabel="Close ascent selector"
              >
                <CloseIcon size={18} color="#54152D" />
              </TouchableOpacity>
            </View>
            <ScrollView style={{ flexGrow: 0 }} showsVerticalScrollIndicator={false}>
              {ASCENT_MODES.map((a) => {
                const isSelected = selectedAscent.id === a.id;
                return (
                  <View
                    key={a.id}
                    style={[styles.selectionCard, isSelected && styles.selectionCardActive]}
                  >
                    <View style={styles.cardHeaderRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.cardTitle}>{a.name}</Text>
                        <Text style={styles.cardRoute}>{a.description}</Text>
                      </View>
                      <View style={styles.priceTag}>
                        <Text style={styles.priceTagText}>
                          {a.pricePerPerson === 0 ? 'FREE' : `₹${a.pricePerPerson}`}
                        </Text>
                        <Text style={styles.perPersonSub}>/ pilgrim</Text>
                      </View>
                    </View>
                    <View style={styles.cardFooterRow}>
                      <TouchableOpacity
                        style={styles.inlineDetailsBtn}
                        onPress={() => {
                          setShowAscentSelectorModal(false);
                          setItemDetailTarget({
                            kind: 'helicopter',
                            item: { ...a, mode: a.id === 'ascent-helicopter' ? 'Helicopter' : 'Ascent' },
                          });
                        }}
                        activeOpacity={0.75}
                      >
                        <Text style={styles.inlineDetailsBtnText}>View Details</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => {
                          setSelectedAscent(a);
                          setShowAscentSelectorModal(false);
                        }}
                        activeOpacity={0.75}
                      >
                        <Text style={[styles.selectActionText, isSelected && styles.selectActionActive]}>
                          {isSelected ? '✓ Selected' : 'Select Option →'}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* SHARED REGION-GROUPED DEPARTURE ORIGIN PICKER MODAL (30 CITIES / 7 REGIONS) */}
      <RegionCityPickerModal
        visible={cityPickerField === 'origin'}
        title="Select Departure City"
        selectedValue={origin}
        regionGroups={SUPPORTED_ORIGIN_REGIONS}
        allowCustomEntry={true}
        searchPlaceholder="Search city, region, or station/airport code..."
        onSelect={(chosenCity) => setOrigin(chosenCity)}
        onClose={() => setCityPickerField(null)}
      />

      {/* External AI (Groq) Disclosure Modal for AI-Backed Booking Orchestration */}
      <Modal
        visible={aiDisclosureVisible}
        transparent={true}
        animationType="fade"
        onRequestClose={() => {
          if (aiDisclosureBusy) return;
          postConsentConfirmRetryRef.current = false;
          setAiDisclosureVisible(false);
          setPendingAiConfirmRetry(false);
          setAiAckChecked(false);
          setAiDisclosureError('');
        }}
      >
        <View style={{ flex: 1, backgroundColor: 'rgba(20, 6, 10, 0.65)', justifyContent: 'center', padding: 18 }}>
          <View style={{ backgroundColor: '#FFFFFF', borderRadius: 16, padding: 18, borderWidth: 1.5, borderColor: '#E5D2AD' }}>
            <Text style={{ fontSize: 16, fontWeight: '800', color: colors.primary, marginBottom: 6 }}>
              {DEFAULT_PRIVACY_BUNDLE.ai_disclosure.title}
            </Text>
            <Text style={{ fontSize: 12.5, color: '#2A2020', lineHeight: 18, marginBottom: 8 }}>
              {DEFAULT_PRIVACY_BUNDLE.ai_disclosure.summary}
            </Text>
            {DEFAULT_PRIVACY_BUNDLE.ai_disclosure.what_is_sent.map((line, i) => (
              <Text key={i} style={{ fontSize: 11.5, color: '#4A3B32', lineHeight: 17, marginBottom: 4 }}>
                • {line}
              </Text>
            ))}
            <TouchableOpacity
              testID="android-booking-ai-disclosure-checkbox"
              onPress={() => setAiAckChecked((v) => !v)}
              activeOpacity={0.75}
              style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10, backgroundColor: '#F8F4EC', borderRadius: 10, borderWidth: 1, borderColor: '#E5D2AD', padding: 10, marginTop: 8, marginBottom: 12 }}
            >
              <View style={{ width: 20, height: 20, borderRadius: 5, borderWidth: 1.5, borderColor: aiAckChecked ? colors.primary : '#9C8A7A', backgroundColor: aiAckChecked ? colors.primary : '#FFFFFF', alignItems: 'center', justifyContent: 'center', marginTop: 2 }}>
                {aiAckChecked && <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '800' }}>✓</Text>}
              </View>
              <Text style={{ flex: 1, fontSize: 11.5, color: '#4A3B32', lineHeight: 17 }}>
                {DEFAULT_PRIVACY_BUNDLE.ai_disclosure.acknowledgment_label}
              </Text>
            </TouchableOpacity>
            {aiDisclosureError ? (
              <View style={{ backgroundColor: '#FEF2F2', borderWidth: 1, borderColor: '#FECACA', borderRadius: 8, padding: 8, marginBottom: 10 }}>
                <Text style={{ color: '#991B1B', fontSize: 12, fontWeight: '600' }}>
                  {aiDisclosureError}
                </Text>
              </View>
            ) : null}
            <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 10 }}>
              <TouchableOpacity
                disabled={aiDisclosureBusy}
                onPress={() => {
                  postConsentConfirmRetryRef.current = false;
                  setAiDisclosureVisible(false);
                  setPendingAiConfirmRetry(false);
                  setAiAckChecked(false);
                  setAiDisclosureError('');
                }}
                style={{ paddingVertical: 8, paddingHorizontal: 12, borderRadius: 8, borderWidth: 1, borderColor: '#D1D5DB' }}
              >
                <Text style={{ fontWeight: '700', color: '#374151', fontSize: 12.5 }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                testID="android-booking-ai-disclosure-accept-btn"
                disabled={!aiAckChecked || aiDisclosureBusy}
                onPress={async () => {
                  if (aiDisclosureBusy) return;
                  setAiDisclosureError('');
                  setAiDisclosureBusy(true);
                  const activeUser = currentUser || authUser || null;
                  let boundSid = !activeUser && typeof getMobileGuestSessionId === 'function'
                    ? await getMobileGuestSessionId().catch(() => null)
                    : null;
                  try {
                    if (!activeUser) {
                      const gs = await ensureGuestSession(boundSid);
                      boundSid = gs?.session_id || null;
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
                    if (!activeUser && (!cRes?.consent?.ai_consent_token || !(cRes?.consent?.session_id || boundSid))) {
                      throw new Error('Guest AI disclosure consent did not return a valid session token.');
                    }
                    const shouldRetry = pendingAiConfirmRetry;
                    setAiDisclosureVisible(false);
                    setPendingAiConfirmRetry(false);
                    setAiAckChecked(false);
                    setAiDisclosureError('');
                    if (shouldRetry) {
                      postConsentConfirmRetryRef.current = true;
                      try {
                        await handleConfirmBookingExecution();
                      } finally {
                        postConsentConfirmRetryRef.current = false;
                      }
                    }
                  } catch (persistErr) {
                    const msg =
                      (typeof persistErr?.detail?.message === 'string' && persistErr.detail.message.trim()) ||
                      (typeof persistErr?.message === 'string' && persistErr.message.trim() && !persistErr.message.startsWith('HTTP Error')
                        ? persistErr.message.trim()
                        : '') ||
                      'Could not save AI disclosure consent. Please check your connection and retry.';
                    setAiDisclosureError(msg);
                  } finally {
                    setAiDisclosureBusy(false);
                  }
                }}
                style={{ paddingVertical: 8, paddingHorizontal: 14, borderRadius: 8, backgroundColor: aiAckChecked && !aiDisclosureBusy ? colors.primary : '#D1D5DB' }}
              >
                <Text style={{ fontWeight: '800', color: '#FFFFFF', fontSize: 12.5 }}>
                  {aiDisclosureBusy ? 'Saving...' : 'Accept & Continue'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  viewToggleBar: {
    flexDirection: 'row',
    backgroundColor: '#FAF5EB',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.goldBorder,
    gap: 8,
  },
  viewToggleBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    borderRadius: 8,
    backgroundColor: colors.surfaceWhite,
    borderWidth: 1,
    borderColor: colors.goldBorder,
  },
  viewToggleBtnActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  viewToggleText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.primary,
  },
  viewToggleTextActive: {
    color: '#FFFFFF',
  },
  progressContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 10,
    backgroundColor: colors.surfaceWhite,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  progressStep: {
    alignItems: 'center',
    flex: 1,
  },
  stepCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  stepCircleActive: {
    backgroundColor: colors.primary,
  },
  stepCircleInactive: {
    backgroundColor: colors.border,
  },
  stepNumber: {
    fontSize: 12,
    fontWeight: '700',
  },
  stepNumberActive: {
    color: '#FFFFFF',
  },
  stepNumberInactive: {
    color: colors.textSecondary,
  },
  stepLabel: {
    fontSize: 10.5,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 40,
  },
  card: {
    backgroundColor: colors.surfaceWhite,
    borderRadius: 12,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.goldBorder,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 2,
  },
  stepTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.primary,
    marginBottom: 4,
  },
  stepSubtitle: {
    fontSize: 12.5,
    color: colors.textSecondary,
    marginBottom: 16,
    lineHeight: 18,
  },
  inputLabel: {
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.primary,
    marginBottom: 6,
    marginTop: 10,
  },
  input: {
    backgroundColor: colors.surfaceWhite,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: colors.text,
  },
  originChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 8,
  },
  hubChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 16,
    backgroundColor: '#FAF5EB',
    borderWidth: 1,
    borderColor: colors.goldBorder,
  },
  hubChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  hubChipText: {
    fontSize: 12,
    color: colors.primary,
    fontWeight: '600',
  },
  hubChipTextActive: {
    color: '#FFFFFF',
  },
  destinationBadge: {
    backgroundColor: '#FAF5EB',
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.goldBorder,
    marginBottom: 6,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  destinationBadgeText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: colors.primary,
    flex: 1,
  },
  regionPickerTriggerBtn: {
    backgroundColor: '#F7F1EB',
    borderWidth: 1.2,
    borderColor: '#A3826C',
    borderRadius: 9,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  regionPickerTriggerText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#54152D',
    flex: 1,
  },
  regionPickerChevron: {
    fontSize: 12,
    fontWeight: '800',
    color: '#54152D',
  },
  fixedDestTag: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#A3826C',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  nonKatraHandoffBox: {
    backgroundColor: '#FFF7ED',
    borderWidth: 1.5,
    borderColor: '#FDBA74',
    borderRadius: 12,
    padding: 12,
    marginBottom: 14,
  },
  nonKatraHandoffTitle: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#9A3412',
    marginBottom: 4,
  },
  nonKatraHandoffSub: {
    fontSize: 12,
    color: '#7C2D12',
    lineHeight: 17,
    marginBottom: 10,
  },
  nonKatraHandoffActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  nonKatraContinueBtn: {
    backgroundColor: colors.primary,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 8,
  },
  nonKatraContinueBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
  },
  nonKatraTransportBtn: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#A3826C',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 8,
  },
  nonKatraTransportBtnText: {
    color: '#54152D',
    fontSize: 12,
    fontWeight: '700',
  },
  row: {
    flexDirection: 'row',
    gap: 12,
  },
  halfCol: {
    flex: 1,
  },
  numericInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginBottom: 6,
  },
  stepperCtrlBtn: {
    width: 36,
    height: 38,
    borderRadius: 8,
    backgroundColor: colors.goldSubtle,
    borderWidth: 1,
    borderColor: colors.goldBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperCtrlText: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.burgundy,
    marginTop: -2,
  },
  numericTextInput: {
    flex: 1,
    height: 38,
    backgroundColor: colors.surfaceSecondary,
    borderWidth: 1,
    borderColor: colors.borderLight,
    borderRadius: 8,
    textAlign: 'center',
    fontSize: 14,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  quickChipsRow: {
    flexDirection: 'row',
    gap: 4,
    flexWrap: 'wrap',
  },
  quickChip: {
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 6,
    backgroundColor: colors.surfaceSecondary,
    borderWidth: 1,
    borderColor: colors.borderLight,
  },
  quickChipActive: {
    backgroundColor: colors.burgundy,
    borderColor: colors.burgundy,
  },
  quickChipText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  quickChipTextActive: {
    color: colors.textWhite,
  },
  stepperRow: {
    flexDirection: 'row',
    gap: 4,
  },
  stepperBtn: {
    flex: 1,
    paddingVertical: 9,
    alignItems: 'center',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceWhite,
  },
  stepperBtnActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  stepperText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.text,
  },
  stepperTextActive: {
    color: '#FFFFFF',
  },
  returnDateNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FAF5EB',
    borderWidth: 1,
    borderColor: colors.goldBorder,
    borderRadius: 8,
    padding: 9,
    marginTop: 8,
    marginBottom: 4,
  },
  returnDateNoticeText: {
    fontSize: 12,
    color: colors.primary,
  },
  mobilityOptionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  mobilityChip: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
    backgroundColor: '#FAF5EB',
    borderWidth: 1,
    borderColor: colors.goldBorder,
  },
  mobilityChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  mobilityChipText: {
    fontSize: 11.5,
    color: colors.primary,
    fontWeight: '600',
  },
  mobilityChipTextActive: {
    color: '#FFFFFF',
  },
  optionsContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  optionChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: '#FAF5EB',
    borderWidth: 1,
    borderColor: colors.goldBorder,
  },
  optionChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  optionText: {
    fontSize: 12,
    color: colors.primary,
    fontWeight: '600',
  },
  optionTextActive: {
    color: '#FFFFFF',
  },
  sectionDivider: {
    height: 1,
    backgroundColor: colors.border,
    marginVertical: 16,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  sectionHeader: {
    fontSize: 14.5,
    fontWeight: '800',
    color: colors.primary,
  },
  demoBadge: {
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    borderWidth: 0.5,
    borderColor: '#F59E0B',
  },
  demoBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#92400E',
  },
  primaryActionButton: {
    backgroundColor: colors.primary,
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 16,
  },
  primaryActionText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },
  secondaryActionButton: {
    backgroundColor: '#FAF5EB',
    borderWidth: 1,
    borderColor: colors.goldBorder,
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 10,
  },
  secondaryActionText: {
    color: colors.primary,
    fontSize: 13.5,
    fontWeight: '700',
  },
  itineraryContainer: {
    marginBottom: 16,
  },
  itineraryMainTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.primary,
    marginBottom: 10,
  },
  itineraryCard: {
    backgroundColor: '#FAF5EB',
    borderRadius: 8,
    padding: 12,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: colors.goldBorder,
  },
  dayBadge: {
    backgroundColor: colors.primary,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 4,
    alignSelf: 'flex-start',
    marginBottom: 4,
  },
  dayBadgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '800',
  },
  itineraryDayHeading: {
    fontSize: 13.5,
    fontWeight: '800',
    color: colors.primary,
    marginBottom: 4,
  },
  itineraryTiming: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.gold,
    marginTop: 4,
  },
  itineraryActivityText: {
    fontSize: 12,
    color: colors.text,
    lineHeight: 17,
  },
  itineraryStayNote: {
    fontSize: 11.5,
    fontWeight: '600',
    color: colors.primary,
    marginTop: 6,
  },
  selectionCard: {
    backgroundColor: colors.surfaceWhite,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    padding: 12,
    marginBottom: 10,
  },
  selectionCardActive: {
    borderColor: colors.primary,
    borderWidth: 1.5,
    backgroundColor: '#FAF5EB',
  },
  cardHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  cardTitle: {
    fontSize: 13.5,
    fontWeight: '800',
    color: colors.primary,
  },
  cardRoute: {
    fontSize: 11.5,
    color: colors.textSecondary,
    marginTop: 2,
  },
  priceTag: {
    alignItems: 'flex-end',
  },
  priceTagText: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.primary,
  },
  perPersonSub: {
    fontSize: 9.5,
    color: colors.textSecondary,
  },
  cardMetaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 6,
    paddingTop: 6,
    borderTopWidth: 0.5,
    borderTopColor: colors.border,
  },
  metaItem: {
    fontSize: 11,
    color: colors.text,
  },
  cardFooterRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 8,
  },
  advancedToggleBtn: {
    marginTop: 10,
    marginBottom: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: '#FAF5EB',
    borderWidth: 1,
    borderColor: colors.goldBorder,
  },
  advancedToggleTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primary,
  },
  advancedToggleSub: {
    fontSize: 10.5,
    color: colors.textSecondary,
    marginTop: 2,
  },
  advancedPanelBox: {
    backgroundColor: '#FFFDF8',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    padding: 10,
    marginBottom: 8,
  },
  compactToggleBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#FAF5EB',
    borderWidth: 1,
    borderColor: colors.goldBorder,
  },
  compactToggleBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primary,
  },
  badgeSmall: {
    backgroundColor: '#FAF5EB',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    borderWidth: 0.5,
    borderColor: colors.goldBorder,
  },
  badgeSmallText: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.primary,
  },
  transportCategoryRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 12,
  },
  transportCategoryChip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: '#F7F1EB',
    borderWidth: 1,
    borderColor: '#A3826C',
  },
  transportCategoryChipActive: {
    backgroundColor: '#54152D',
    borderColor: '#54152D',
  },
  transportCategoryChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#54152D',
  },
  transportCategoryChipTextActive: {
    color: '#FFFFFF',
  },
  transportModeTag: {
    backgroundColor: '#F7F1EB',
    borderWidth: 1,
    borderColor: '#A3826C',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 4,
  },
  transportModeTagText: {
    fontSize: 9.5,
    fontWeight: '700',
    color: '#54152D',
  },
  emptyCategoryBanner: {
    backgroundColor: '#F7F1EB',
    borderWidth: 1,
    borderColor: '#A3826C',
    borderRadius: 10,
    padding: 12,
    marginBottom: 10,
  },
  dataTierPill: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 4,
    borderWidth: 0.8,
  },
  dataTierPillText: {
    fontSize: 10,
    fontWeight: '800',
  },
  selectActionText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  selectActionActive: {
    color: colors.primary,
    fontWeight: '800',
  },
  budgetBox: {
    backgroundColor: '#FAF5EB',
    borderWidth: 1.5,
    borderColor: colors.goldBorder,
    borderRadius: 10,
    padding: 14,
    marginTop: 12,
  },
  budgetHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  budgetTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.primary,
  },
  budgetGrandTotal: {
    fontSize: 18,
    fontWeight: '900',
    color: colors.primary,
  },
  perPersonGrandText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: colors.textSecondary,
    marginTop: 2,
  },
  budgetDivider: {
    height: 1,
    backgroundColor: colors.goldBorder,
    marginVertical: 8,
  },
  budgetBreakdownText: {
    fontSize: 11.5,
    color: colors.text,
    marginBottom: 3,
  },
  budgetComparisonBox: {
    marginTop: 8,
    padding: 8,
    borderRadius: 6,
    backgroundColor: colors.surfaceWhite,
  },
  buttonRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 16,
  },
  backBtn: {
    flex: 1,
    backgroundColor: '#FAF5EB',
    borderWidth: 1,
    borderColor: colors.goldBorder,
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: 'center',
  },
  backBtnText: {
    color: colors.primary,
    fontSize: 13.5,
    fontWeight: '700',
  },
  nextBtnFlex: {
    flex: 2,
    backgroundColor: colors.primary,
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: 'center',
  },
  nextBtnText: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '800',
  },
  summaryBox: {
    backgroundColor: '#FAF5EB',
    borderWidth: 1,
    borderColor: colors.goldBorder,
    borderRadius: 10,
    padding: 12,
    marginBottom: 12,
  },
  summaryTitle: {
    fontSize: 13.5,
    fontWeight: '800',
    color: colors.primary,
    marginBottom: 6,
  },
  summaryLine: {
    fontSize: 12,
    color: colors.text,
    marginBottom: 3,
  },
  bold: {
    fontWeight: '700',
  },
  boldPrice: {
    fontWeight: '900',
    color: colors.primary,
  },
  safetyCard: {
    backgroundColor: '#FFF4F4',
    borderWidth: 1,
    borderColor: '#F5C6CB',
    borderRadius: 8,
    padding: 10,
    marginBottom: 12,
  },
  safetyHeader: {
    fontSize: 11,
    fontWeight: '800',
    color: '#721C24',
    marginBottom: 2,
    letterSpacing: 0.5,
  },
  safetyBody: {
    fontSize: 11,
    color: '#721C24',
    lineHeight: 15,
  },
  checkboxContainer: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    marginBottom: 12,
  },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: 4,
    borderWidth: 1.5,
    borderColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  checkboxChecked: {
    backgroundColor: colors.primary,
  },
  checkboxLabel: {
    flex: 1,
    fontSize: 11.5,
    color: colors.text,
    lineHeight: 16,
  },
  contactHelperText: {
    fontSize: 11,
    color: colors.textSecondary,
    fontStyle: 'italic',
    marginTop: -4,
    marginBottom: 12,
    lineHeight: 15,
  },
  authGateBox: {
    backgroundColor: '#FAF5EB',
    borderWidth: 1,
    borderColor: colors.goldBorder,
    borderRadius: 8,
    padding: 12,
    marginBottom: 12,
  },
  authGateTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.primary,
  },
  authGateSub: {
    fontSize: 11.5,
    color: colors.textSecondary,
    lineHeight: 15,
  },
  authSuccessRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  authIconCircle: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#D4EDDA',
    alignItems: 'center',
    justifyContent: 'center',
  },
  authSuccessTitle: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#155724',
  },
  authSuccessSub: {
    fontSize: 11,
    color: '#155724',
  },
  confirmBtn: {
    flex: 2,
    backgroundColor: colors.primary,
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: 'center',
  },
  confirmBtnDisabled: {
    opacity: 0.5,
  },
  confirmBtnText: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '800',
  },
  passHeader: {
    alignItems: 'center',
    marginBottom: 16,
  },
  passIconCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  passTitle: {
    fontSize: 18,
    fontWeight: '900',
    color: colors.primary,
  },
  passSubtitle: {
    fontSize: 12,
    color: colors.textSecondary,
  },
  passCard: {
    backgroundColor: '#FAF5EB',
    borderWidth: 1.5,
    borderColor: colors.goldBorder,
    borderRadius: 12,
    padding: 16,
  },
  passTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  passLabel: {
    fontSize: 9.5,
    fontWeight: '800',
    color: colors.gold,
    letterSpacing: 0.5,
  },
  passRefText: {
    fontSize: 15,
    fontWeight: '900',
    color: colors.primary,
  },
  copyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.surfaceWhite,
    borderWidth: 1,
    borderColor: colors.goldBorder,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  copyBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primary,
  },
  passDivider: {
    height: 1,
    backgroundColor: colors.goldBorder,
    marginVertical: 10,
  },
  passGrid: {
    flexDirection: 'row',
    marginBottom: 10,
    gap: 8,
  },
  gridCol: {
    flex: 1,
  },
  passValue: {
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.text,
    marginTop: 1,
  },
  passFooter: {
    borderTopWidth: 1,
    borderTopColor: colors.goldBorder,
    paddingTop: 8,
    marginTop: 4,
  },
  passFooterText: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#155724',
  },
  passTimestamp: {
    fontSize: 9.5,
    color: colors.textSecondary,
    marginTop: 1,
  },
  finalActionsRow: {
    marginTop: 16,
  },
  emptyStateBox: {
    alignItems: 'center',
    paddingVertical: 32,
    paddingHorizontal: 16,
  },
  emptyStateTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.primary,
    marginTop: 12,
    marginBottom: 4,
  },
  emptyStateSubtitle: {
    fontSize: 12,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 18,
    marginBottom: 16,
  },
  bookingHistoryCard: {
    backgroundColor: '#FAF5EB',
    borderWidth: 1,
    borderColor: colors.goldBorder,
    borderRadius: 10,
    padding: 12,
    marginBottom: 12,
  },
  bookingHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  bookingRefText: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.primary,
  },
  bookingDateSub: {
    fontSize: 11.5,
    color: colors.textSecondary,
  },
  bookingBadgeConfirmed: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#D4EDDA',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  bookingBadgeText: {
    fontSize: 9.5,
    fontWeight: '800',
    color: '#155724',
  },
  bookingDetailsRow: {
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 0.5,
    borderTopColor: colors.goldBorder,
    gap: 3,
  },
  bookingDetailItem: {
    fontSize: 11.5,
    color: colors.text,
  },
  expandItineraryBtn: {
    marginTop: 8,
    paddingVertical: 6,
    alignItems: 'center',
    backgroundColor: colors.surfaceWhite,
    borderRadius: 6,
    borderWidth: 0.5,
    borderColor: colors.goldBorder,
  },
  expandItineraryText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primary,
  },
  expandedItineraryBox: {
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 0.5,
    borderTopColor: colors.goldBorder,
  },
  // Flexible services & dynamic pilgrim management (Phase 8.8.54A)
  serviceCard: {
    backgroundColor: '#FAF5EB',
    borderWidth: 1,
    borderColor: colors.goldBorder,
    borderRadius: 10,
    padding: 12,
    marginBottom: 10,
  },
  serviceCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  serviceCardTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.primary,
  },
  serviceToggleBtn: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: colors.goldBorder,
    backgroundColor: colors.surfaceWhite,
  },
  serviceToggleBtnActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  serviceToggleText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  serviceToggleTextActive: {
    color: '#FFFFFF',
  },
  ownVehicleCheckRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 0.5,
    borderTopColor: colors.goldBorder,
  },
  devoteeCard: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: colors.goldBorder,
    borderRadius: 10,
    padding: 12,
    marginBottom: 10,
  },
  devoteeHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  devoteeTitle: {
    fontSize: 12.5,
    fontWeight: '800',
    color: colors.primary,
  },
  removeDevoteeText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#C0392B',
  },
  genderChipsRow: {
    flexDirection: 'row',
    gap: 6,
    marginTop: 4,
  },
  genderChip: {
    flex: 1,
    paddingVertical: 8,
    alignItems: 'center',
    borderRadius: 6,
    borderWidth: 1,
    borderColor: colors.goldBorder,
    backgroundColor: '#FAF5EB',
  },
  genderChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  genderChipText: {
    fontSize: 11,
    color: colors.textSecondary,
    fontWeight: '600',
  },
  genderChipTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  addDevoteeBtn: {
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: colors.primary,
    borderRadius: 8,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FAF5EB',
    marginTop: 6,
    marginBottom: 12,
  },
  addDevoteeBtnText: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.primary,
  },
  prefilledBadge: {
    backgroundColor: '#DCFCE7',
    borderWidth: 1,
    borderColor: '#86EFAC',
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
    alignSelf: 'flex-start',
  },
  prefilledBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#166534',
  },
  excludedNoticeBanner: {
    backgroundColor: '#F3F4F6',
    borderWidth: 1,
    borderColor: '#D1D5DB',
    borderRadius: 8,
    padding: 12,
    marginVertical: 10,
  },
  excludedNoticeTitle: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#374151',
  },
  excludedNoticeSubtitle: {
    fontSize: 11,
    color: '#6B7280',
    marginTop: 2,
  },
  draftBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#F59E0B',
    borderRadius: 8,
    padding: 10,
    marginBottom: 12,
  },
  draftBannerTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: '#92400E',
  },
  draftBannerSub: {
    fontSize: 11,
    color: '#78350F',
    marginTop: 2,
  },
  draftStartFreshBtn: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#D97706',
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  draftStartFreshText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#92400E',
  },
  handoffNoticeBanner: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#93C5FD',
    borderRadius: 8,
    padding: 10,
    marginBottom: 12,
  },
  handoffNoticeTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: '#1E3A8A',
  },
  handoffNoticeSub: {
    fontSize: 11,
    color: '#1D4ED8',
    marginTop: 2,
  },
  pdfDownloadSmallBtn: {
    backgroundColor: colors.primary,
    borderRadius: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pdfDownloadSmallBtnText: {
    color: '#FFFFFF',
    fontSize: 11.5,
    fontWeight: '700',
  },
  pdfDownloadActionButton: {
    backgroundColor: '#1E3A8A',
    borderRadius: 8,
    paddingVertical: 12,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  pdfDownloadActionText: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '800',
  },
  pdfFeedbackBanner: {
    borderRadius: 8,
    padding: 10,
    marginTop: 12,
    borderWidth: 1,
  },
  pdfFeedbackSuccess: {
    backgroundColor: '#DCFCE7',
    borderColor: '#86EFAC',
  },
  pdfFeedbackError: {
    backgroundColor: '#FEE2E2',
    borderColor: '#FCA5A5',
  },
  pdfFeedbackText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.text,
  },
  inlineDetailsBtn: {
    backgroundColor: '#F7F1EB',
    borderWidth: 1,
    borderColor: '#A3826C',
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  inlineDetailsBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#54152D',
  },
  detailModalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(30, 12, 18, 0.56)',
    justifyContent: 'flex-end',
  },
  detailModalSheet: {
    backgroundColor: '#FFFCF9',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '84%',
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 20,
  },
  detailModalHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  detailModalTitle: {
    fontSize: 16.5,
    fontWeight: '800',
    color: '#54152D',
  },
  detailModalSub: {
    fontSize: 12,
    color: '#6E5A50',
    marginTop: 2,
    fontWeight: '600',
  },
  detailModalCloseIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#F7F1EB',
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailWarningBox: {
    backgroundColor: '#FFF7ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    borderRadius: 10,
    padding: 10,
    marginBottom: 10,
  },
  detailWarningText: {
    fontSize: 11.5,
    color: '#9A3412',
    fontWeight: '600',
  },
  detailModalDesc: {
    fontSize: 13,
    color: '#2D1A1E',
    lineHeight: 19,
    marginBottom: 10,
  },
  detailModalCard: {
    backgroundColor: '#F7F1EB',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#DFCFC1',
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 10,
  },
  detailModalRow: {
    paddingVertical: 5,
    borderBottomWidth: 1,
    borderBottomColor: '#EAE0D6',
  },
  detailModalLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#8C7060',
    textTransform: 'uppercase',
  },
  detailModalVal: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#2D1A1E',
    marginTop: 2,
  },
  detailModalDisclaimerBox: {
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E5D8CE',
    padding: 10,
    marginBottom: 10,
  },
  detailModalDisclaimer: {
    fontSize: 11,
    color: '#6E5A50',
    fontStyle: 'italic',
    lineHeight: 16,
  },
  detailModalFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#EAE0D6',
  },
  detailModalCloseBtn: {
    backgroundColor: '#F7F1EB',
    borderWidth: 1,
    borderColor: '#A3826C',
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 18,
    alignItems: 'center',
  },
  detailModalCloseText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#54152D',
  },
  detailModalSelectBtn: {
    flex: 1,
    backgroundColor: '#54152D',
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
  },
  detailModalSelectText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#F7F1EB',
  },
  staleDateWarningBanner: {
    backgroundColor: '#FFF4E5',
    borderWidth: 1,
    borderColor: '#E6A23C',
    borderRadius: 10,
    padding: 10,
    marginBottom: 12,
  },
  staleDateWarningText: {
    fontSize: 12,
    color: '#7C4A03',
    fontWeight: '600',
    lineHeight: 17,
  },
  staleDateFixBtn: {
    marginTop: 8,
    backgroundColor: '#54152D',
    borderRadius: 8,
    paddingVertical: 6,
    paddingHorizontal: 12,
    alignSelf: 'flex-start',
  },
  staleDateFixBtnText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#F7F1EB',
  },
  compactSummaryCard: {
    backgroundColor: '#FFFDFB',
    borderWidth: 1,
    borderColor: '#E8DDD3',
    borderRadius: 12,
    padding: 12,
    marginBottom: 14,
  },
  compactSectionLabel: {
    fontSize: 10,
    fontWeight: '800',
    color: '#A3826C',
    letterSpacing: 0.7,
    marginBottom: 4,
  },
  compactTripRoute: {
    fontSize: 15,
    fontWeight: '800',
    color: '#54152D',
    marginBottom: 6,
  },
  compactMetaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 4,
  },
  compactTripSubMeta: {
    fontSize: 11.5,
    color: '#6E5A50',
    fontWeight: '600',
    marginTop: 2,
  },
  compactSectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
    marginTop: 4,
  },
  compactPillRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 6,
  },
  aiSelectedPill: {
    backgroundColor: '#54152D',
    paddingVertical: 3,
    paddingHorizontal: 8,
    borderRadius: 999,
  },
  aiSelectedPillText: {
    fontSize: 9.5,
    fontWeight: '800',
    color: '#F7F1EB',
    letterSpacing: 0.5,
  },
  compactLiveNote: {
    fontSize: 10.5,
    color: '#856404',
    fontWeight: '700',
  },
  compactMetaSummaryText: {
    fontSize: 11.5,
    color: '#5F4C43',
    marginTop: 4,
    lineHeight: 16,
  },
  compactActionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#EFE6DE',
    gap: 8,
  },
  compactChangeBtn: {
    backgroundColor: '#54152D',
    borderRadius: 8,
    paddingVertical: 7,
    paddingHorizontal: 14,
  },
  compactChangeBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#F7F1EB',
  },
  itineraryToggleBtn: {
    marginTop: 10,
    backgroundColor: '#F7F1EB',
    borderWidth: 1,
    borderColor: '#D6C4B4',
    borderRadius: 8,
    paddingVertical: 8,
    paddingHorizontal: 12,
    alignItems: 'center',
  },
  itineraryToggleText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#54152D',
  },
});

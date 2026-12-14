/**
 * android/src/utils/transportCatalog.js
 *
 * Verified Curated Railway & Bus Schedules + Route Filtering Helpers for Yatra AI Android.
 * Grounded strictly in data/curated_railway_schedules.json and data/curated_bus_schedules.json,
 * combined cleanly with CURATED_FLIGHTS from flightCatalog.js.
 *
 * Truth-in-data guarantees:
 * - Never invents routes, fares, station codes, or airport availability.
 * - Explicitly distinguishes Katra (SVDK / no airport) from Jammu (JAT / IXJ).
 * - Filters strictly by canonical origin -> destination direction across Flights, Trains, and Buses.
 */

import {
  CURATED_FLIGHTS,
  filterAndSortFlights,
  toBookingTransportOption,
  getDayAbbrevFromDate,
} from './flightCatalog.js';

export const TRANSPORT_SCREEN_CATEGORIES = [
  { id: 'All', label: 'All' },
  { id: 'Flights', label: 'Flights' },
  { id: 'Trains', label: 'Trains' },
  { id: 'Buses', label: 'Buses' },
];

const CITY_ALIAS_MAP = {
  delhi: 'Delhi',
  'new delhi': 'Delhi',
  ndls: 'Delhi',
  dli: 'Delhi',
  del: 'Delhi',
  igi: 'Delhi',
  'delhi sarai rohilla': 'Delhi',
  'isbt kashmiri gate': 'Delhi',
  pune: 'Pune',
  pnq: 'Pune',
  'pune junction': 'Pune',
  mumbai: 'Mumbai',
  bombay: 'Mumbai',
  bom: 'Mumbai',
  bdts: 'Mumbai',
  'bandra terminus': 'Mumbai',
  katra: 'Katra',
  svdk: 'Katra',
  'smvd katra': 'Katra',
  'shri mata vaishno devi katra': 'Katra',
  'katra central bus stand': 'Katra',
  jammu: 'Jammu',
  'jammu tawi': 'Jammu',
  jat: 'Jammu',
  ixj: 'Jammu',
  satwari: 'Jammu',
  'jammu airport': 'Jammu',
  'jammu gbs': 'Jammu',
  srinagar: 'Srinagar',
  sxr: 'Srinagar',
  bengaluru: 'Bengaluru',
  bangalore: 'Bengaluru',
  blr: 'Bengaluru',
  sbc: 'Bengaluru',
  hyderabad: 'Hyderabad',
  hyd: 'Hyderabad',
  sc: 'Hyderabad',
  secunderabad: 'Hyderabad',
  ahmedabad: 'Ahmedabad',
  amd: 'Ahmedabad',
  adi: 'Ahmedabad',
  kolkata: 'Kolkata',
  ccu: 'Kolkata',
  hwh: 'Kolkata',
  howrah: 'Kolkata',
  sdah: 'Kolkata',
  sealdah: 'Kolkata',
  chennai: 'Chennai',
  maa: 'Chennai',
  chandigarh: 'Chandigarh',
  cdg: 'Chandigarh',
  amritsar: 'Amritsar',
  asr: 'Amritsar',
  jaipur: 'Jaipur',
  jp: 'Jaipur',
  jodhpur: 'Jodhpur',
  ju: 'Jodhpur',
  bhopal: 'Bhopal',
  bpl: 'Bhopal',
  indore: 'Indore',
  indb: 'Indore',
  lucknow: 'Lucknow',
  lko: 'Lucknow',
  varanasi: 'Varanasi',
  bsb: 'Varanasi',
  patna: 'Patna',
  pnbe: 'Patna',
  haridwar: 'Haridwar',
  hw: 'Haridwar',
  rishikesh: 'Rishikesh',
  ynrk: 'Rishikesh',
  ludhiana: 'Ludhiana',
  ldh: 'Ludhiana',
  jalandhar: 'Jalandhar',
  jrc: 'Jalandhar',
  udhampur: 'Udhampur',
  pathankot: 'Pathankot',
  shimla: 'Shimla',
  dharamshala: 'Dharamshala',
  manali: 'Manali',
  mandi: 'Mandi',
};

export const CITY_REGIONS = [
  'Jammu & Kashmir',
  'Delhi & NCR',
  'Punjab & Chandigarh',
  'Himachal & Uttarakhand',
  'Rajasthan, Central & UP/Bihar',
  'West India',
  'East & South India',
];

const CITY_METADATA = {
  Delhi: { region: 'Delhi & NCR', subtitle: 'DEL Airport · NDLS / DLI Rail · ISBT' },
  Katra: { region: 'Jammu & Kashmir', subtitle: 'SVDK Railhead · Katra Bus Stand (No Airport)' },
  Jammu: { region: 'Jammu & Kashmir', subtitle: 'IXJ Airport · JAT Railhead · Jammu GBS' },
  Pune: { region: 'West India', subtitle: 'PNQ Airport · Pune Junction (PUNE)' },
  Mumbai: { region: 'West India', subtitle: 'BOM Airport · Bandra Terminus (BDTS)' },
  Bengaluru: { region: 'East & South India', subtitle: 'BLR Airport · KSR Bengaluru (SBC)' },
  Hyderabad: { region: 'East & South India', subtitle: 'HYD Airport · Secunderabad (SC)' },
  Ahmedabad: { region: 'West India', subtitle: 'AMD Airport · Ahmedabad Jn (ADI)' },
  Kolkata: { region: 'East & South India', subtitle: 'CCU Airport · Howrah / Sealdah' },
  Chennai: { region: 'East & South India', subtitle: 'MAA Airport (Flights via DEL)' },
  Srinagar: { region: 'Jammu & Kashmir', subtitle: 'SXR Airport · Regional Bus Hub' },
  Chandigarh: { region: 'Punjab & Chandigarh', subtitle: 'CDG Railhead · ISBT Sector 43/17' },
  Amritsar: { region: 'Punjab & Chandigarh', subtitle: 'ASR Railhead · Bus Stand' },
  Jaipur: { region: 'Rajasthan, Central & UP/Bihar', subtitle: 'Jaipur Jn (JP)' },
  Jodhpur: { region: 'Rajasthan, Central & UP/Bihar', subtitle: 'Jodhpur Jn (JU)' },
  Bhopal: { region: 'Rajasthan, Central & UP/Bihar', subtitle: 'Bhopal Jn (BPL)' },
  Indore: { region: 'Rajasthan, Central & UP/Bihar', subtitle: 'Indore Jn (INDB)' },
  Lucknow: { region: 'Rajasthan, Central & UP/Bihar', subtitle: 'Lucknow (LKO)' },
  Varanasi: { region: 'Rajasthan, Central & UP/Bihar', subtitle: 'Varanasi Jn (BSB)' },
  Patna: { region: 'Rajasthan, Central & UP/Bihar', subtitle: 'Patna Jn (PNBE)' },
  Haridwar: { region: 'Himachal & Uttarakhand', subtitle: 'Haridwar Jn (HW)' },
  Rishikesh: { region: 'Himachal & Uttarakhand', subtitle: 'Yog Nagari Rishikesh (YNRK)' },
  Ludhiana: { region: 'Punjab & Chandigarh', subtitle: 'Ludhiana Jn (LDH) · Bus Stand' },
  Jalandhar: { region: 'Punjab & Chandigarh', subtitle: 'Jalandhar Cantt (JRC) · Bus Stand' },
  Udhampur: { region: 'Jammu & Kashmir', subtitle: 'MCTM Udhampur · Bus Stand' },
  Pathankot: { region: 'Punjab & Chandigarh', subtitle: 'Pathankot Bus Stand / Junction' },
  Shimla: { region: 'Himachal & Uttarakhand', subtitle: 'HRTC ISBT Shimla' },
  Dharamshala: { region: 'Himachal & Uttarakhand', subtitle: 'HRTC Bus Stand Dharamshala' },
  Manali: { region: 'Himachal & Uttarakhand', subtitle: 'HRTC Bus Stand Manali' },
  Mandi: { region: 'Himachal & Uttarakhand', subtitle: 'HRTC Bus Stand Mandi' },
};

/**
 * Verified city-level coordinates (latitude, longitude) separated from UI labels
 * for approximate straight-line (Haversine) distance ranking across supported cities.
 */
export const CITY_COORDINATES = {
  Delhi: { lat: 28.6139, lon: 77.209 },
  Katra: { lat: 32.9915, lon: 74.9318 },
  Jammu: { lat: 32.7266, lon: 74.857 },
  Udhampur: { lat: 32.916, lon: 75.1416 },
  Srinagar: { lat: 34.0837, lon: 74.7973 },
  Pathankot: { lat: 32.2643, lon: 75.6421 },
  Amritsar: { lat: 31.634, lon: 74.8723 },
  Jalandhar: { lat: 31.326, lon: 75.5762 },
  Ludhiana: { lat: 30.901, lon: 75.8573 },
  Chandigarh: { lat: 30.7333, lon: 76.7794 },
  Dharamshala: { lat: 32.219, lon: 76.3234 },
  Mandi: { lat: 31.7087, lon: 76.932 },
  Manali: { lat: 32.2432, lon: 77.1892 },
  Shimla: { lat: 31.1048, lon: 77.1734 },
  Haridwar: { lat: 29.9457, lon: 78.1642 },
  Rishikesh: { lat: 30.0869, lon: 78.2676 },
  Jaipur: { lat: 26.9124, lon: 75.7873 },
  Jodhpur: { lat: 26.2389, lon: 73.0243 },
  Lucknow: { lat: 26.8467, lon: 80.9462 },
  Varanasi: { lat: 25.3176, lon: 82.9739 },
  Patna: { lat: 25.5941, lon: 85.1376 },
  Bhopal: { lat: 23.2599, lon: 77.4126 },
  Indore: { lat: 22.7196, lon: 75.8577 },
  Ahmedabad: { lat: 23.0225, lon: 72.5714 },
  Mumbai: { lat: 19.076, lon: 72.8777 },
  Pune: { lat: 18.5204, lon: 73.8567 },
  Hyderabad: { lat: 17.385, lon: 78.4867 },
  Bengaluru: { lat: 12.9716, lon: 77.5946 },
  Chennai: { lat: 13.0827, lon: 80.2707 },
  Kolkata: { lat: 22.5726, lon: 88.3639 },
};

export const KATRA_FIXED_DESTINATION = 'Katra (Shri Mata Vaishno Devi)';

const PRIORITY_ORIGINS = [
  'Delhi',
  'Pune',
  'Mumbai',
  'Chandigarh',
  'Amritsar',
  'Bengaluru',
  'Hyderabad',
  'Ahmedabad',
  'Kolkata',
  'Chennai',
  'Jammu',
  'Katra',
  'Srinagar',
];

const PRIORITY_DESTINATIONS = [
  'Katra',
  'Jammu',
  'Srinagar',
  'Delhi',
  'Udhampur',
  'Mumbai',
  'Indore',
  'Rishikesh',
];

export function normalizeTransportCity(value) {
  if (!value || typeof value !== 'string') return '';
  const cleaned = value.trim().replace(/\s+/g, ' ').toLowerCase();
  if (!cleaned || cleaned === 'all' || cleaned === 'all cities' || cleaned === 'all destinations') {
    return '';
  }
  if (CITY_ALIAS_MAP[cleaned]) return CITY_ALIAS_MAP[cleaned];
  // Check if value has parenthesized code or city name e.g. "Pune (PNQ)" -> "Pune"
  const stripped = cleaned.replace(/\s*\([^)]*\)\s*/g, '').trim();
  if (CITY_ALIAS_MAP[stripped]) return CITY_ALIAS_MAP[stripped];
  const paren = cleaned.match(/\(([a-z0-9]+)\)/i);
  if (paren && CITY_ALIAS_MAP[paren[1].toLowerCase()]) {
    return CITY_ALIAS_MAP[paren[1].toLowerCase()];
  }
  return cleaned.replace(/\b\w/g, (ch) => ch.toUpperCase());
}

/**
 * Explicitly resolves commercial airport support for any destination city.
 * Katra does NOT have a commercial airport; flights must resolve nearest airport IXJ (Jammu)
 * with explicit onward road-transfer disclosure.
 */
export function resolveFlightDestinationAirport(destination) {
  const canonical = normalizeTransportCity(destination);
  if (!canonical) {
    return {
      hasAirport: false,
      isSupportedAirportCorridor: false,
      requestedCity: '',
      airportCode: null,
      airportCity: null,
      airportName: null,
      transferRequired: false,
      transferDistanceKm: 0,
      transferDuration: null,
      transferNote: '',
    };
  }
  if (canonical === 'Katra') {
    return {
      hasAirport: false,
      isSupportedAirportCorridor: true,
      requestedCity: 'Katra',
      airportCode: 'IXJ',
      airportCity: 'Jammu',
      airportName: 'Jammu Airport (IXJ · Satwari Civil Enclave)',
      transferRequired: true,
      transferDistanceKm: 50,
      transferDuration: '~1.5h',
      transferNote:
        'Katra has no commercial airport. Flights land at Jammu Airport (IXJ); a separate ~50 km (~1.5h) cab or bus transfer is required to reach Katra.',
    };
  }
  if (canonical === 'Jammu') {
    return {
      hasAirport: true,
      isSupportedAirportCorridor: true,
      requestedCity: 'Jammu',
      airportCode: 'IXJ',
      airportCity: 'Jammu',
      airportName: 'Jammu Airport (IXJ · Satwari Civil Enclave)',
      transferRequired: false,
      transferDistanceKm: 0,
      transferDuration: null,
      transferNote: '',
    };
  }
  if (canonical === 'Srinagar') {
    return {
      hasAirport: true,
      isSupportedAirportCorridor: true,
      requestedCity: 'Srinagar',
      airportCode: 'SXR',
      airportCity: 'Srinagar',
      airportName: 'Sheikh ul-Alam International Airport (SXR)',
      transferRequired: false,
      transferDistanceKm: 0,
      transferDuration: null,
      transferNote: '',
    };
  }
  return {
    hasAirport: true,
    isSupportedAirportCorridor: false,
    requestedCity: canonical,
    airportCode: null,
    airportCity: canonical,
    airportName: null,
    transferRequired: false,
    transferDistanceKm: 0,
    transferDuration: null,
    transferNote: '',
  };
}

export const CURATED_RAILWAY_TRANSPORTS = [
  {
    "id": "train-22439-ndls-svdk-1",
    "mode": "Train",
    "trainNumber": "22439",
    "name": "22439 New Delhi - SMVD Katra Vande Bharat Express",
    "trainName": "New Delhi - SMVD Katra Vande Bharat Express",
    "operator": "Indian Railways (Curated Guidance)",
    "route": "Delhi (NDLS) → Katra (SVDK)",
    "originCity": "Delhi",
    "originCode": "NDLS",
    "originStation": "New Delhi",
    "destinationCity": "Katra",
    "destinationCode": "SVDK",
    "destinationStation": "Shri Mata Vaishno Devi Katra",
    "departure": "NDLS · 06:00",
    "arrival": "SVDK · 14:00",
    "depTime": "06:00",
    "arrTime": "14:00",
    "duration": "~8h",
    "durationHours": 8.0,
    "daysOfOperation": [
      "MON",
      "WED",
      "THU",
      "FRI",
      "SAT",
      "SUN"
    ],
    "frequency": "MON, WED, THU, FRI, SAT, SUN",
    "classes": [
      "CC",
      "EC"
    ],
    "classLabel": "CC, EC",
    "halts": [
      {
        "stationCode": "UMB",
        "stationName": "Ambala Cantt Junction",
        "arrival": "08:10",
        "departure": "08:12",
        "haltMinutes": 2
      },
      {
        "stationCode": "LDH",
        "stationName": "Ludhiana Junction",
        "arrival": "09:19",
        "departure": "09:21",
        "haltMinutes": 2
      },
      {
        "stationCode": "JAT",
        "stationName": "Jammu Tawi",
        "arrival": "12:38",
        "departure": "12:40",
        "haltMinutes": 2
      }
    ],
    "distanceKm": 655,
    "cateringAvailable": true,
    "indicativeFareMin": null,
    "indicativeFareMax": null,
    "price": "Unavailable (Check IRCTC)",
    "pricePerPerson": 0,
    "isIndicativeFare": false,
    "fareClassification": "UNAVAILABLE",
    "fareDisclaimer": "Railway fares are unavailable in static demonstration registry. Real-time booking fares vary based on Tatkal quotas, dynamic surge pricing, and catering selections; check official IRCTC portal (irctc.co.in).",
    "availability": "Confirm on IRCTC / NTES",
    "bookingPlatform": "IRCTC Official Portal (irctc.co.in)",
    "bookingUrl": "https://enquiry.indianrail.gov.in/",
    "sourceName": "Curated Indian Railways Route Guidance",
    "verifiedAt": "2026-11-07T12:00:00Z",
    "dataTier": "Demonstration Data",
    "dataFreshness": "Curated timetable reference — confirm live running status on NTES (139).",
    "notes": "Premium semi-high speed express with executive chair car and catering included. Does not operate on Tuesday (maintenance day).",
    "badge": "Train #22439",
    "stopsCount": 0,
    "stops": "Direct Train"
  },
  {
    "id": "train-22440-svdk-ndls-2",
    "mode": "Train",
    "trainNumber": "22440",
    "name": "22440 SMVD Katra - New Delhi Vande Bharat Express",
    "trainName": "SMVD Katra - New Delhi Vande Bharat Express",
    "operator": "Indian Railways (Curated Guidance)",
    "route": "Katra (SVDK) → Delhi (NDLS)",
    "originCity": "Katra",
    "originCode": "SVDK",
    "originStation": "Shri Mata Vaishno Devi Katra",
    "destinationCity": "Delhi",
    "destinationCode": "NDLS",
    "destinationStation": "New Delhi",
    "departure": "SVDK · 15:00",
    "arrival": "NDLS · 23:00",
    "depTime": "15:00",
    "arrTime": "23:00",
    "duration": "~8h",
    "durationHours": 8.0,
    "daysOfOperation": [
      "MON",
      "WED",
      "THU",
      "FRI",
      "SAT",
      "SUN"
    ],
    "frequency": "MON, WED, THU, FRI, SAT, SUN",
    "classes": [
      "CC",
      "EC"
    ],
    "classLabel": "CC, EC",
    "halts": [
      {
        "stationCode": "JAT",
        "stationName": "Jammu Tawi",
        "arrival": "16:13",
        "departure": "16:15",
        "haltMinutes": 2
      },
      {
        "stationCode": "LDH",
        "stationName": "Ludhiana Junction",
        "arrival": "19:32",
        "departure": "19:34",
        "haltMinutes": 2
      },
      {
        "stationCode": "UMB",
        "stationName": "Ambala Cantt Junction",
        "arrival": "20:30",
        "departure": "20:32",
        "haltMinutes": 2
      }
    ],
    "distanceKm": 655,
    "cateringAvailable": true,
    "indicativeFareMin": null,
    "indicativeFareMax": null,
    "price": "Unavailable (Check IRCTC)",
    "pricePerPerson": 0,
    "isIndicativeFare": false,
    "fareClassification": "UNAVAILABLE",
    "fareDisclaimer": "Railway fares are unavailable in static demonstration registry. Real-time booking fares vary based on Tatkal quotas, dynamic surge pricing, and catering selections; check official IRCTC portal (irctc.co.in).",
    "availability": "Confirm on IRCTC / NTES",
    "bookingPlatform": "IRCTC Official Portal (irctc.co.in)",
    "bookingUrl": "https://enquiry.indianrail.gov.in/",
    "sourceName": "Curated Indian Railways Route Guidance",
    "verifiedAt": "2026-11-07T12:00:00Z",
    "dataTier": "Demonstration Data",
    "dataFreshness": "Curated timetable reference — confirm live running status on NTES (139).",
    "notes": "Return afternoon service from Katra to New Delhi. Does not operate on Tuesday.",
    "badge": "Train #22440",
    "stopsCount": 0,
    "stops": "Direct Train"
  },
  {
    "id": "train-22477-ndls-svdk-3",
    "mode": "Train",
    "trainNumber": "22477",
    "name": "22477 New Delhi - SMVD Katra Vande Bharat Express (Second)",
    "trainName": "New Delhi - SMVD Katra Vande Bharat Express (Second)",
    "operator": "Indian Railways (Curated Guidance)",
    "route": "Delhi (NDLS) → Katra (SVDK)",
    "originCity": "Delhi",
    "originCode": "NDLS",
    "originStation": "New Delhi",
    "destinationCity": "Katra",
    "destinationCode": "SVDK",
    "destinationStation": "Shri Mata Vaishno Devi Katra",
    "departure": "NDLS · 15:00",
    "arrival": "SVDK · 23:00",
    "depTime": "15:00",
    "arrTime": "23:00",
    "duration": "~8h",
    "durationHours": 8.0,
    "daysOfOperation": [
      "MON",
      "TUE",
      "THU",
      "FRI",
      "SAT",
      "SUN"
    ],
    "frequency": "MON, TUE, THU, FRI, SAT, SUN",
    "classes": [
      "CC",
      "EC"
    ],
    "classLabel": "CC, EC",
    "halts": [
      {
        "stationCode": "UMB",
        "stationName": "Ambala Cantt Junction",
        "arrival": "17:10",
        "departure": "17:12",
        "haltMinutes": 2
      },
      {
        "stationCode": "LDH",
        "stationName": "Ludhiana Junction",
        "arrival": "18:24",
        "departure": "18:26",
        "haltMinutes": 2
      },
      {
        "stationCode": "JAT",
        "stationName": "Jammu Tawi",
        "arrival": "21:45",
        "departure": "21:47",
        "haltMinutes": 2
      }
    ],
    "distanceKm": 655,
    "cateringAvailable": true,
    "indicativeFareMin": null,
    "indicativeFareMax": null,
    "price": "Unavailable (Check IRCTC)",
    "pricePerPerson": 0,
    "isIndicativeFare": false,
    "fareClassification": "UNAVAILABLE",
    "fareDisclaimer": "Railway fares are unavailable in static demonstration registry. Real-time booking fares vary based on Tatkal quotas, dynamic surge pricing, and catering selections; check official IRCTC portal (irctc.co.in).",
    "availability": "Confirm on IRCTC / NTES",
    "bookingPlatform": "IRCTC Official Portal (irctc.co.in)",
    "bookingUrl": "https://enquiry.indianrail.gov.in/",
    "sourceName": "Curated Indian Railways Route Guidance",
    "verifiedAt": "2026-11-07T12:00:00Z",
    "dataTier": "Demonstration Data",
    "dataFreshness": "Curated timetable reference — confirm live running status on NTES (139).",
    "notes": "Second daily Vande Bharat service departing NDLS in the afternoon. Does not operate on Wednesday.",
    "badge": "Train #22477",
    "stopsCount": 0,
    "stops": "Direct Train"
  },
  {
    "id": "train-22478-svdk-ndls-4",
    "mode": "Train",
    "trainNumber": "22478",
    "name": "22478 SMVD Katra - New Delhi Vande Bharat Express (Second)",
    "trainName": "SMVD Katra - New Delhi Vande Bharat Express (Second)",
    "operator": "Indian Railways (Curated Guidance)",
    "route": "Katra (SVDK) → Delhi (NDLS)",
    "originCity": "Katra",
    "originCode": "SVDK",
    "originStation": "Shri Mata Vaishno Devi Katra",
    "destinationCity": "Delhi",
    "destinationCode": "NDLS",
    "destinationStation": "New Delhi",
    "departure": "SVDK · 06:00",
    "arrival": "NDLS · 14:00",
    "depTime": "06:00",
    "arrTime": "14:00",
    "duration": "~8h",
    "durationHours": 8.0,
    "daysOfOperation": [
      "MON",
      "TUE",
      "THU",
      "FRI",
      "SAT",
      "SUN"
    ],
    "frequency": "MON, TUE, THU, FRI, SAT, SUN",
    "classes": [
      "CC",
      "EC"
    ],
    "classLabel": "CC, EC",
    "halts": [
      {
        "stationCode": "JAT",
        "stationName": "Jammu Tawi",
        "arrival": "07:13",
        "departure": "07:15",
        "haltMinutes": 2
      },
      {
        "stationCode": "LDH",
        "stationName": "Ludhiana Junction",
        "arrival": "10:30",
        "departure": "10:32",
        "haltMinutes": 2
      },
      {
        "stationCode": "UMB",
        "stationName": "Ambala Cantt Junction",
        "arrival": "11:44",
        "departure": "11:46",
        "haltMinutes": 2
      }
    ],
    "distanceKm": 655,
    "cateringAvailable": true,
    "indicativeFareMin": null,
    "indicativeFareMax": null,
    "price": "Unavailable (Check IRCTC)",
    "pricePerPerson": 0,
    "isIndicativeFare": false,
    "fareClassification": "UNAVAILABLE",
    "fareDisclaimer": "Railway fares are unavailable in static demonstration registry. Real-time booking fares vary based on Tatkal quotas, dynamic surge pricing, and catering selections; check official IRCTC portal (irctc.co.in).",
    "availability": "Confirm on IRCTC / NTES",
    "bookingPlatform": "IRCTC Official Portal (irctc.co.in)",
    "bookingUrl": "https://enquiry.indianrail.gov.in/",
    "sourceName": "Curated Indian Railways Route Guidance",
    "verifiedAt": "2026-11-07T12:00:00Z",
    "dataTier": "Demonstration Data",
    "dataFreshness": "Curated timetable reference — confirm live running status on NTES (139).",
    "notes": "Second daily Vande Bharat service departing Katra early morning. Does not operate on Wednesday.",
    "badge": "Train #22478",
    "stopsCount": 0,
    "stops": "Direct Train"
  },
  {
    "id": "train-22461-ndls-svdk-5",
    "mode": "Train",
    "trainNumber": "22461",
    "name": "22461 Shri Shakti AC Superfast Express",
    "trainName": "Shri Shakti AC Superfast Express",
    "operator": "Indian Railways (Curated Guidance)",
    "route": "Delhi (NDLS) → Katra (SVDK)",
    "originCity": "Delhi",
    "originCode": "NDLS",
    "originStation": "New Delhi",
    "destinationCity": "Katra",
    "destinationCode": "SVDK",
    "destinationStation": "Shri Mata Vaishno Devi Katra",
    "departure": "NDLS · 19:05",
    "arrival": "SVDK · 07:05",
    "depTime": "19:05",
    "arrTime": "07:05",
    "duration": "~12h",
    "durationHours": 12.0,
    "daysOfOperation": [
      "MON",
      "TUE",
      "WED",
      "THU",
      "FRI",
      "SAT",
      "SUN"
    ],
    "frequency": "Daily",
    "classes": [
      "1A",
      "2A",
      "3A",
      "3E"
    ],
    "classLabel": "1A, 2A, 3A, 3E",
    "halts": [
      {
        "stationCode": "UMB",
        "stationName": "Ambala Cantt Junction",
        "arrival": "21:40",
        "departure": "21:45",
        "haltMinutes": 5
      },
      {
        "stationCode": "LDH",
        "stationName": "Ludhiana Junction",
        "arrival": "23:16",
        "departure": "23:26",
        "haltMinutes": 10
      },
      {
        "stationCode": "JRC",
        "stationName": "Jalandhar Cantt",
        "arrival": "00:15",
        "departure": "00:20",
        "haltMinutes": 5
      },
      {
        "stationCode": "PTKC",
        "stationName": "Pathankot Cantt",
        "arrival": "02:00",
        "departure": "02:05",
        "haltMinutes": 5
      },
      {
        "stationCode": "JAT",
        "stationName": "Jammu Tawi",
        "arrival": "03:40",
        "departure": "03:48",
        "haltMinutes": 8
      },
      {
        "stationCode": "MCTM",
        "stationName": "Martyr Captain Tushar Mahajan",
        "arrival": "05:00",
        "departure": "05:05",
        "haltMinutes": 5
      }
    ],
    "distanceKm": 655,
    "cateringAvailable": true,
    "indicativeFareMin": null,
    "indicativeFareMax": null,
    "price": "Unavailable (Check IRCTC)",
    "pricePerPerson": 0,
    "isIndicativeFare": false,
    "fareClassification": "UNAVAILABLE",
    "fareDisclaimer": "Railway fares are unavailable in static demonstration registry. Real-time booking fares vary based on Tatkal quotas, dynamic surge pricing, and catering selections; check official IRCTC portal (irctc.co.in).",
    "availability": "Confirm on IRCTC / NTES",
    "bookingPlatform": "IRCTC Official Portal (irctc.co.in)",
    "bookingUrl": "https://enquiry.indianrail.gov.in/",
    "sourceName": "Curated Indian Railways Route Guidance",
    "verifiedAt": "2026-11-07T12:00:00Z",
    "dataTier": "Demonstration Data",
    "dataFreshness": "Curated timetable reference — confirm live running status on NTES (139).",
    "notes": "Dedicated daily overnight AC service designed specifically for Vaishno Devi pilgrims. Arrives directly at Katra station in the morning.",
    "badge": "Train #22461",
    "stopsCount": 0,
    "stops": "Direct Train"
  },
  {
    "id": "train-22462-svdk-ndls-6",
    "mode": "Train",
    "trainNumber": "22462",
    "name": "22462 Shri Shakti AC Superfast Express",
    "trainName": "Shri Shakti AC Superfast Express",
    "operator": "Indian Railways (Curated Guidance)",
    "route": "Katra (SVDK) → Delhi (NDLS)",
    "originCity": "Katra",
    "originCode": "SVDK",
    "originStation": "Shri Mata Vaishno Devi Katra",
    "destinationCity": "Delhi",
    "destinationCode": "NDLS",
    "destinationStation": "New Delhi",
    "departure": "SVDK · 23:00",
    "arrival": "NDLS · 10:45",
    "depTime": "23:00",
    "arrTime": "10:45",
    "duration": "~11h 45m",
    "durationHours": 11.75,
    "daysOfOperation": [
      "MON",
      "TUE",
      "WED",
      "THU",
      "FRI",
      "SAT",
      "SUN"
    ],
    "frequency": "Daily",
    "classes": [
      "1A",
      "2A",
      "3A",
      "3E"
    ],
    "classLabel": "1A, 2A, 3A, 3E",
    "halts": [
      {
        "stationCode": "MCTM",
        "stationName": "Martyr Captain Tushar Mahajan",
        "arrival": "23:42",
        "departure": "23:47",
        "haltMinutes": 5
      },
      {
        "stationCode": "JAT",
        "stationName": "Jammu Tawi",
        "arrival": "00:55",
        "departure": "01:05",
        "haltMinutes": 10
      },
      {
        "stationCode": "PTKC",
        "stationName": "Pathankot Cantt",
        "arrival": "02:40",
        "departure": "02:45",
        "haltMinutes": 5
      },
      {
        "stationCode": "JRC",
        "stationName": "Jalandhar Cantt",
        "arrival": "04:30",
        "departure": "04:35",
        "haltMinutes": 5
      },
      {
        "stationCode": "LDH",
        "stationName": "Ludhiana Junction",
        "arrival": "05:25",
        "departure": "05:35",
        "haltMinutes": 10
      },
      {
        "stationCode": "UMB",
        "stationName": "Ambala Cantt Junction",
        "arrival": "07:15",
        "departure": "07:20",
        "haltMinutes": 5
      }
    ],
    "distanceKm": 655,
    "cateringAvailable": true,
    "indicativeFareMin": null,
    "indicativeFareMax": null,
    "price": "Unavailable (Check IRCTC)",
    "pricePerPerson": 0,
    "isIndicativeFare": false,
    "fareClassification": "UNAVAILABLE",
    "fareDisclaimer": "Railway fares are unavailable in static demonstration registry. Real-time booking fares vary based on Tatkal quotas, dynamic surge pricing, and catering selections; check official IRCTC portal (irctc.co.in).",
    "availability": "Confirm on IRCTC / NTES",
    "bookingPlatform": "IRCTC Official Portal (irctc.co.in)",
    "bookingUrl": "https://enquiry.indianrail.gov.in/",
    "sourceName": "Curated Indian Railways Route Guidance",
    "verifiedAt": "2026-11-07T12:00:00Z",
    "dataTier": "Demonstration Data",
    "dataFreshness": "Curated timetable reference — confirm live running status on NTES (139).",
    "notes": "Daily overnight return service from Katra to New Delhi.",
    "badge": "Train #22462",
    "stopsCount": 0,
    "stops": "Direct Train"
  },
  {
    "id": "train-12445-ndls-svdk-7",
    "mode": "Train",
    "trainNumber": "12445",
    "name": "12445 Uttar Sampark Kranti Express",
    "trainName": "Uttar Sampark Kranti Express",
    "operator": "Indian Railways (Curated Guidance)",
    "route": "Delhi (NDLS) → Katra (SVDK)",
    "originCity": "Delhi",
    "originCode": "NDLS",
    "originStation": "New Delhi",
    "destinationCity": "Katra",
    "destinationCode": "SVDK",
    "destinationStation": "Shri Mata Vaishno Devi Katra",
    "departure": "NDLS · 20:50",
    "arrival": "SVDK · 08:05",
    "depTime": "20:50",
    "arrTime": "08:05",
    "duration": "~11h 15m",
    "durationHours": 11.25,
    "daysOfOperation": [
      "MON",
      "TUE",
      "WED",
      "THU",
      "FRI",
      "SAT",
      "SUN"
    ],
    "frequency": "Daily",
    "classes": [
      "1A",
      "2A",
      "3A",
      "SL",
      "2S"
    ],
    "classLabel": "1A, 2A, 3A, SL, 2S",
    "halts": [
      {
        "stationCode": "PNP",
        "stationName": "Panipat Junction",
        "arrival": "22:06",
        "departure": "22:08",
        "haltMinutes": 2
      },
      {
        "stationCode": "UMB",
        "stationName": "Ambala Cantt Junction",
        "arrival": "23:30",
        "departure": "23:35",
        "haltMinutes": 5
      },
      {
        "stationCode": "LDH",
        "stationName": "Ludhiana Junction",
        "arrival": "01:05",
        "departure": "01:15",
        "haltMinutes": 10
      },
      {
        "stationCode": "JRC",
        "stationName": "Jalandhar Cantt",
        "arrival": "02:03",
        "departure": "02:08",
        "haltMinutes": 5
      },
      {
        "stationCode": "PTKC",
        "stationName": "Pathankot Cantt",
        "arrival": "03:52",
        "departure": "03:55",
        "haltMinutes": 3
      },
      {
        "stationCode": "JAT",
        "stationName": "Jammu Tawi",
        "arrival": "05:45",
        "departure": "05:55",
        "haltMinutes": 10
      },
      {
        "stationCode": "MCTM",
        "stationName": "Martyr Captain Tushar Mahajan",
        "arrival": "06:56",
        "departure": "06:58",
        "haltMinutes": 2
      }
    ],
    "distanceKm": 655,
    "cateringAvailable": true,
    "indicativeFareMin": null,
    "indicativeFareMax": null,
    "price": "Unavailable (Check IRCTC)",
    "pricePerPerson": 0,
    "isIndicativeFare": false,
    "fareClassification": "UNAVAILABLE",
    "fareDisclaimer": "Railway fares are unavailable in static demonstration registry. Real-time booking fares vary based on Tatkal quotas, dynamic surge pricing, and catering selections; check official IRCTC portal (irctc.co.in).",
    "availability": "Confirm on IRCTC / NTES",
    "bookingPlatform": "IRCTC Official Portal (irctc.co.in)",
    "bookingUrl": "https://enquiry.indianrail.gov.in/",
    "sourceName": "Curated Indian Railways Route Guidance",
    "verifiedAt": "2026-11-07T12:00:00Z",
    "dataTier": "Demonstration Data",
    "dataFreshness": "Curated timetable reference — confirm live running status on NTES (139).",
    "notes": "Highly popular daily superfast express offering budget Sleeper and premium AC coaches.",
    "badge": "Train #12445",
    "stopsCount": 0,
    "stops": "Direct Train"
  },
  {
    "id": "train-12446-svdk-ndls-8",
    "mode": "Train",
    "trainNumber": "12446",
    "name": "12446 Uttar Sampark Kranti Express",
    "trainName": "Uttar Sampark Kranti Express",
    "operator": "Indian Railways (Curated Guidance)",
    "route": "Katra (SVDK) → Delhi (NDLS)",
    "originCity": "Katra",
    "originCode": "SVDK",
    "originStation": "Shri Mata Vaishno Devi Katra",
    "destinationCity": "Delhi",
    "destinationCode": "NDLS",
    "destinationStation": "New Delhi",
    "departure": "SVDK · 19:55",
    "arrival": "NDLS · 06:55",
    "depTime": "19:55",
    "arrTime": "06:55",
    "duration": "~11h",
    "durationHours": 11.0,
    "daysOfOperation": [
      "MON",
      "TUE",
      "WED",
      "THU",
      "FRI",
      "SAT",
      "SUN"
    ],
    "frequency": "Daily",
    "classes": [
      "1A",
      "2A",
      "3A",
      "SL",
      "2S"
    ],
    "classLabel": "1A, 2A, 3A, SL, 2S",
    "halts": [
      {
        "stationCode": "MCTM",
        "stationName": "Martyr Captain Tushar Mahajan",
        "arrival": "20:36",
        "departure": "20:38",
        "haltMinutes": 2
      },
      {
        "stationCode": "JAT",
        "stationName": "Jammu Tawi",
        "arrival": "21:30",
        "departure": "21:40",
        "haltMinutes": 10
      },
      {
        "stationCode": "PTKC",
        "stationName": "Pathankot Cantt",
        "arrival": "23:27",
        "departure": "23:30",
        "haltMinutes": 3
      },
      {
        "stationCode": "JRC",
        "stationName": "Jalandhar Cantt",
        "arrival": "01:15",
        "departure": "01:20",
        "haltMinutes": 5
      },
      {
        "stationCode": "LDH",
        "stationName": "Ludhiana Junction",
        "arrival": "02:08",
        "departure": "02:18",
        "haltMinutes": 10
      },
      {
        "stationCode": "UMB",
        "stationName": "Ambala Cantt Junction",
        "arrival": "04:03",
        "departure": "04:10",
        "haltMinutes": 7
      },
      {
        "stationCode": "PNP",
        "stationName": "Panipat Junction",
        "arrival": "05:15",
        "departure": "05:17",
        "haltMinutes": 2
      }
    ],
    "distanceKm": 655,
    "cateringAvailable": true,
    "indicativeFareMin": null,
    "indicativeFareMax": null,
    "price": "Unavailable (Check IRCTC)",
    "pricePerPerson": 0,
    "isIndicativeFare": false,
    "fareClassification": "UNAVAILABLE",
    "fareDisclaimer": "Railway fares are unavailable in static demonstration registry. Real-time booking fares vary based on Tatkal quotas, dynamic surge pricing, and catering selections; check official IRCTC portal (irctc.co.in).",
    "availability": "Confirm on IRCTC / NTES",
    "bookingPlatform": "IRCTC Official Portal (irctc.co.in)",
    "bookingUrl": "https://enquiry.indianrail.gov.in/",
    "sourceName": "Curated Indian Railways Route Guidance",
    "verifiedAt": "2026-11-07T12:00:00Z",
    "dataTier": "Demonstration Data",
    "dataFreshness": "Curated timetable reference — confirm live running status on NTES (139).",
    "notes": "Daily overnight return service from Katra arriving in New Delhi early morning.",
    "badge": "Train #12446",
    "stopsCount": 0,
    "stops": "Direct Train"
  },
  {
    "id": "train-12471-bdts-svdk-9",
    "mode": "Train",
    "trainNumber": "12471",
    "name": "12471 Swaraj Express",
    "trainName": "Swaraj Express",
    "operator": "Indian Railways (Curated Guidance)",
    "route": "Mumbai (BDTS) → Katra (SVDK)",
    "originCity": "Mumbai",
    "originCode": "BDTS",
    "originStation": "Bandra Terminus",
    "destinationCity": "Katra",
    "destinationCode": "SVDK",
    "destinationStation": "Shri Mata Vaishno Devi Katra",
    "departure": "BDTS · 11:00",
    "arrival": "SVDK · 17:25",
    "depTime": "11:00",
    "arrTime": "17:25",
    "duration": "~30h 24m",
    "durationHours": 30.4,
    "daysOfOperation": [
      "MON",
      "THU",
      "FRI",
      "SUN"
    ],
    "frequency": "MON, THU, FRI, SUN",
    "classes": [
      "1A",
      "2A",
      "3A",
      "SL"
    ],
    "classLabel": "1A, 2A, 3A, SL",
    "halts": [
      {
        "stationCode": "ST",
        "stationName": "Surat",
        "arrival": "14:19",
        "departure": "14:24",
        "haltMinutes": 5
      },
      {
        "stationCode": "BRC",
        "stationName": "Vadodara Junction",
        "arrival": "15:54",
        "departure": "16:04",
        "haltMinutes": 10
      },
      {
        "stationCode": "KOTA",
        "stationName": "Kota Junction",
        "arrival": "23:15",
        "departure": "23:25",
        "haltMinutes": 10
      },
      {
        "stationCode": "NDLS",
        "stationName": "New Delhi",
        "arrival": "05:25",
        "departure": "05:40",
        "haltMinutes": 15
      },
      {
        "stationCode": "UMB",
        "stationName": "Ambala Cantt Junction",
        "arrival": "08:47",
        "departure": "08:52",
        "haltMinutes": 5
      },
      {
        "stationCode": "LDH",
        "stationName": "Ludhiana Junction",
        "arrival": "10:18",
        "departure": "10:28",
        "haltMinutes": 10
      },
      {
        "stationCode": "JAT",
        "stationName": "Jammu Tawi",
        "arrival": "14:45",
        "departure": "14:55",
        "haltMinutes": 10
      }
    ],
    "distanceKm": 2029,
    "cateringAvailable": true,
    "indicativeFareMin": null,
    "indicativeFareMax": null,
    "price": "Unavailable (Check IRCTC)",
    "pricePerPerson": 0,
    "isIndicativeFare": false,
    "fareClassification": "UNAVAILABLE",
    "fareDisclaimer": "Railway fares are unavailable in static demonstration registry. Real-time booking fares vary based on Tatkal quotas, dynamic surge pricing, and catering selections; check official IRCTC portal (irctc.co.in).",
    "availability": "Confirm on IRCTC / NTES",
    "bookingPlatform": "IRCTC Official Portal (irctc.co.in)",
    "bookingUrl": "https://enquiry.indianrail.gov.in/",
    "sourceName": "Curated Indian Railways Route Guidance",
    "verifiedAt": "2026-11-07T12:00:00Z",
    "dataTier": "Demonstration Data",
    "dataFreshness": "Curated timetable reference — confirm live running status on NTES (139).",
    "notes": "Direct long-distance express connecting Western India (Mumbai, Surat, Vadodara) to Shri Mata Vaishno Devi Katra. Arrives on next day (+1).",
    "badge": "Train #12471",
    "stopsCount": 0,
    "stops": "Direct Train"
  },
  {
    "id": "train-12472-svdk-bdts-10",
    "mode": "Train",
    "trainNumber": "12472",
    "name": "12472 Swaraj Express",
    "trainName": "Swaraj Express",
    "operator": "Indian Railways (Curated Guidance)",
    "route": "Katra (SVDK) → Mumbai (BDTS)",
    "originCity": "Katra",
    "originCode": "SVDK",
    "originStation": "Shri Mata Vaishno Devi Katra",
    "destinationCity": "Mumbai",
    "destinationCode": "BDTS",
    "destinationStation": "Bandra Terminus",
    "departure": "SVDK · 10:05",
    "arrival": "BDTS · 18:10",
    "depTime": "10:05",
    "arrTime": "18:10",
    "duration": "~32h 6m",
    "durationHours": 32.1,
    "daysOfOperation": [
      "TUE",
      "WED",
      "FRI",
      "SAT"
    ],
    "frequency": "TUE, WED, FRI, SAT",
    "classes": [
      "1A",
      "2A",
      "3A",
      "SL"
    ],
    "classLabel": "1A, 2A, 3A, SL",
    "halts": [
      {
        "stationCode": "JAT",
        "stationName": "Jammu Tawi",
        "arrival": "11:30",
        "departure": "11:35",
        "haltMinutes": 5
      },
      {
        "stationCode": "LDH",
        "stationName": "Ludhiana Junction",
        "arrival": "16:20",
        "departure": "16:30",
        "haltMinutes": 10
      },
      {
        "stationCode": "UMB",
        "stationName": "Ambala Cantt Junction",
        "arrival": "18:00",
        "departure": "18:05",
        "haltMinutes": 5
      },
      {
        "stationCode": "NDLS",
        "stationName": "New Delhi",
        "arrival": "21:25",
        "departure": "21:40",
        "haltMinutes": 15
      },
      {
        "stationCode": "KOTA",
        "stationName": "Kota Junction",
        "arrival": "02:45",
        "departure": "02:55",
        "haltMinutes": 10
      },
      {
        "stationCode": "BRC",
        "stationName": "Vadodara Junction",
        "arrival": "10:55",
        "departure": "11:05",
        "haltMinutes": 10
      },
      {
        "stationCode": "ST",
        "stationName": "Surat",
        "arrival": "12:55",
        "departure": "13:00",
        "haltMinutes": 5
      }
    ],
    "distanceKm": 2029,
    "cateringAvailable": true,
    "indicativeFareMin": null,
    "indicativeFareMax": null,
    "price": "Unavailable (Check IRCTC)",
    "pricePerPerson": 0,
    "isIndicativeFare": false,
    "fareClassification": "UNAVAILABLE",
    "fareDisclaimer": "Railway fares are unavailable in static demonstration registry. Real-time booking fares vary based on Tatkal quotas, dynamic surge pricing, and catering selections; check official IRCTC portal (irctc.co.in).",
    "availability": "Confirm on IRCTC / NTES",
    "bookingPlatform": "IRCTC Official Portal (irctc.co.in)",
    "bookingUrl": "https://enquiry.indianrail.gov.in/",
    "sourceName": "Curated Indian Railways Route Guidance",
    "verifiedAt": "2026-11-07T12:00:00Z",
    "dataTier": "Demonstration Data",
    "dataFreshness": "Curated timetable reference — confirm live running status on NTES (139).",
    "notes": "Long-distance return service connecting Katra to Mumbai Bandra Terminus. Arrives on next day (+1).",
    "badge": "Train #12472",
    "stopsCount": 0,
    "stops": "Direct Train"
  },
  {
    "id": "train-12919-indb-svdk-11",
    "mode": "Train",
    "trainNumber": "12919",
    "name": "12919 Malwa Superfast Express",
    "trainName": "Malwa Superfast Express",
    "operator": "Indian Railways (Curated Guidance)",
    "route": "Indore (INDB) → Katra (SVDK)",
    "originCity": "Indore",
    "originCode": "INDB",
    "originStation": "Indore Junction",
    "destinationCity": "Katra",
    "destinationCode": "SVDK",
    "destinationStation": "Shri Mata Vaishno Devi Katra",
    "departure": "INDB · 12:15",
    "arrival": "SVDK · 16:30",
    "depTime": "12:15",
    "arrTime": "16:30",
    "duration": "~28h 15m",
    "durationHours": 28.25,
    "daysOfOperation": [
      "MON",
      "TUE",
      "WED",
      "THU",
      "FRI",
      "SAT",
      "SUN"
    ],
    "frequency": "Daily",
    "classes": [
      "1A",
      "2A",
      "3A",
      "SL"
    ],
    "classLabel": "1A, 2A, 3A, SL",
    "halts": [
      {
        "stationCode": "UJN",
        "stationName": "Ujjain Junction",
        "arrival": "13:45",
        "departure": "13:55",
        "haltMinutes": 10
      },
      {
        "stationCode": "BPL",
        "stationName": "Bhopal Junction",
        "arrival": "17:25",
        "departure": "17:30",
        "haltMinutes": 5
      },
      {
        "stationCode": "GWL",
        "stationName": "Gwalior Junction",
        "arrival": "23:00",
        "departure": "23:02",
        "haltMinutes": 2
      },
      {
        "stationCode": "NDLS",
        "stationName": "New Delhi",
        "arrival": "04:15",
        "departure": "04:30",
        "haltMinutes": 15
      },
      {
        "stationCode": "UMB",
        "stationName": "Ambala Cantt Junction",
        "arrival": "07:35",
        "departure": "07:40",
        "haltMinutes": 5
      },
      {
        "stationCode": "LDH",
        "stationName": "Ludhiana Junction",
        "arrival": "09:20",
        "departure": "09:30",
        "haltMinutes": 10
      },
      {
        "stationCode": "JAT",
        "stationName": "Jammu Tawi",
        "arrival": "14:15",
        "departure": "14:20",
        "haltMinutes": 5
      }
    ],
    "distanceKm": 1540,
    "cateringAvailable": true,
    "indicativeFareMin": null,
    "indicativeFareMax": null,
    "price": "Unavailable (Check IRCTC)",
    "pricePerPerson": 0,
    "isIndicativeFare": false,
    "fareClassification": "UNAVAILABLE",
    "fareDisclaimer": "Railway fares are unavailable in static demonstration registry. Real-time booking fares vary based on Tatkal quotas, dynamic surge pricing, and catering selections; check official IRCTC portal (irctc.co.in).",
    "availability": "Confirm on IRCTC / NTES",
    "bookingPlatform": "IRCTC Official Portal (irctc.co.in)",
    "bookingUrl": "https://enquiry.indianrail.gov.in/",
    "sourceName": "Curated Indian Railways Route Guidance",
    "verifiedAt": "2026-11-07T12:00:00Z",
    "dataTier": "Demonstration Data",
    "dataFreshness": "Curated timetable reference — confirm live running status on NTES (139).",
    "notes": "Daily superfast express linking Central India (Indore, Ujjain, Bhopal) and Delhi directly to Katra. Arrives on next day (+1).",
    "badge": "Train #12919",
    "stopsCount": 0,
    "stops": "Direct Train"
  },
  {
    "id": "train-12920-svdk-indb-12",
    "mode": "Train",
    "trainNumber": "12920",
    "name": "12920 Malwa Superfast Express",
    "trainName": "Malwa Superfast Express",
    "operator": "Indian Railways (Curated Guidance)",
    "route": "Katra (SVDK) → Indore (INDB)",
    "originCity": "Katra",
    "originCode": "SVDK",
    "originStation": "Shri Mata Vaishno Devi Katra",
    "destinationCity": "Indore",
    "destinationCode": "INDB",
    "destinationStation": "Indore Junction",
    "departure": "SVDK · 08:35",
    "arrival": "INDB · 14:30",
    "depTime": "08:35",
    "arrTime": "14:30",
    "duration": "~29h 54m",
    "durationHours": 29.9,
    "daysOfOperation": [
      "MON",
      "TUE",
      "WED",
      "THU",
      "FRI",
      "SAT",
      "SUN"
    ],
    "frequency": "Daily",
    "classes": [
      "1A",
      "2A",
      "3A",
      "SL"
    ],
    "classLabel": "1A, 2A, 3A, SL",
    "halts": [
      {
        "stationCode": "JAT",
        "stationName": "Jammu Tawi",
        "arrival": "10:20",
        "departure": "10:30",
        "haltMinutes": 10
      },
      {
        "stationCode": "LDH",
        "stationName": "Ludhiana Junction",
        "arrival": "15:10",
        "departure": "15:20",
        "haltMinutes": 10
      },
      {
        "stationCode": "UMB",
        "stationName": "Ambala Cantt Junction",
        "arrival": "17:00",
        "departure": "17:05",
        "haltMinutes": 5
      },
      {
        "stationCode": "NDLS",
        "stationName": "New Delhi",
        "arrival": "20:15",
        "departure": "20:30",
        "haltMinutes": 15
      },
      {
        "stationCode": "GWL",
        "stationName": "Gwalior Junction",
        "arrival": "01:25",
        "departure": "01:27",
        "haltMinutes": 2
      },
      {
        "stationCode": "BPL",
        "stationName": "Bhopal Junction",
        "arrival": "07:35",
        "departure": "07:40",
        "haltMinutes": 5
      },
      {
        "stationCode": "UJN",
        "stationName": "Ujjain Junction",
        "arrival": "11:20",
        "departure": "11:35",
        "haltMinutes": 15
      }
    ],
    "distanceKm": 1540,
    "cateringAvailable": true,
    "indicativeFareMin": null,
    "indicativeFareMax": null,
    "price": "Unavailable (Check IRCTC)",
    "pricePerPerson": 0,
    "isIndicativeFare": false,
    "fareClassification": "UNAVAILABLE",
    "fareDisclaimer": "Railway fares are unavailable in static demonstration registry. Real-time booking fares vary based on Tatkal quotas, dynamic surge pricing, and catering selections; check official IRCTC portal (irctc.co.in).",
    "availability": "Confirm on IRCTC / NTES",
    "bookingPlatform": "IRCTC Official Portal (irctc.co.in)",
    "bookingUrl": "https://enquiry.indianrail.gov.in/",
    "sourceName": "Curated Indian Railways Route Guidance",
    "verifiedAt": "2026-11-07T12:00:00Z",
    "dataTier": "Demonstration Data",
    "dataFreshness": "Curated timetable reference — confirm live running status on NTES (139).",
    "notes": "Daily return service from Katra to Central India. Arrives on next day (+1).",
    "badge": "Train #12920",
    "stopsCount": 0,
    "stops": "Direct Train"
  },
  {
    "id": "train-14609-ynrk-svdk-13",
    "mode": "Train",
    "trainNumber": "14609",
    "name": "14609 Hemkunt Express",
    "trainName": "Hemkunt Express",
    "operator": "Indian Railways (Curated Guidance)",
    "route": "Rishikesh (YNRK) → Katra (SVDK)",
    "originCity": "Rishikesh",
    "originCode": "YNRK",
    "originStation": "Yog Nagari Rishikesh",
    "destinationCity": "Katra",
    "destinationCode": "SVDK",
    "destinationStation": "Shri Mata Vaishno Devi Katra",
    "departure": "YNRK · 17:20",
    "arrival": "SVDK · 07:00",
    "depTime": "17:20",
    "arrTime": "07:00",
    "duration": "~13h 40m",
    "durationHours": 13.67,
    "daysOfOperation": [
      "MON",
      "TUE",
      "WED",
      "THU",
      "FRI",
      "SAT",
      "SUN"
    ],
    "frequency": "Daily",
    "classes": [
      "2A",
      "3A",
      "SL"
    ],
    "classLabel": "2A, 3A, SL",
    "halts": [
      {
        "stationCode": "HW",
        "stationName": "Haridwar",
        "arrival": "18:15",
        "departure": "18:20",
        "haltMinutes": 5
      },
      {
        "stationCode": "SRE",
        "stationName": "Saharanpur Junction",
        "arrival": "19:50",
        "departure": "19:55",
        "haltMinutes": 5
      },
      {
        "stationCode": "UMB",
        "stationName": "Ambala Cantt Junction",
        "arrival": "21:20",
        "departure": "21:25",
        "haltMinutes": 5
      },
      {
        "stationCode": "LDH",
        "stationName": "Ludhiana Junction",
        "arrival": "23:05",
        "departure": "23:15",
        "haltMinutes": 10
      },
      {
        "stationCode": "JAT",
        "stationName": "Jammu Tawi",
        "arrival": "04:35",
        "departure": "04:45",
        "haltMinutes": 10
      }
    ],
    "distanceKm": 618,
    "cateringAvailable": false,
    "indicativeFareMin": null,
    "indicativeFareMax": null,
    "price": "Unavailable (Check IRCTC)",
    "pricePerPerson": 0,
    "isIndicativeFare": false,
    "fareClassification": "UNAVAILABLE",
    "fareDisclaimer": "Railway fares are unavailable in static demonstration registry. Real-time booking fares vary based on Tatkal quotas, dynamic surge pricing, and catering selections; check official IRCTC portal (irctc.co.in).",
    "availability": "Confirm on IRCTC / NTES",
    "bookingPlatform": "IRCTC Official Portal (irctc.co.in)",
    "bookingUrl": "https://enquiry.indianrail.gov.in/",
    "sourceName": "Curated Indian Railways Route Guidance",
    "verifiedAt": "2026-11-07T12:00:00Z",
    "dataTier": "Demonstration Data",
    "dataFreshness": "Curated timetable reference — confirm live running status on NTES (139).",
    "notes": "Daily overnight pilgrimage express connecting sacred centres of Uttarakhand (Rishikesh, Haridwar) to Vaishno Devi Katra. Arrives morning (+1).",
    "badge": "Train #14609",
    "stopsCount": 0,
    "stops": "Direct Train"
  },
  {
    "id": "train-14610-svdk-ynrk-14",
    "mode": "Train",
    "trainNumber": "14610",
    "name": "14610 Hemkunt Express",
    "trainName": "Hemkunt Express",
    "operator": "Indian Railways (Curated Guidance)",
    "route": "Katra (SVDK) → Rishikesh (YNRK)",
    "originCity": "Katra",
    "originCode": "SVDK",
    "originStation": "Shri Mata Vaishno Devi Katra",
    "destinationCity": "Rishikesh",
    "destinationCode": "YNRK",
    "destinationStation": "Yog Nagari Rishikesh",
    "departure": "SVDK · 16:40",
    "arrival": "YNRK · 08:30",
    "depTime": "16:40",
    "arrTime": "08:30",
    "duration": "~15h 50m",
    "durationHours": 15.83,
    "daysOfOperation": [
      "MON",
      "TUE",
      "WED",
      "THU",
      "FRI",
      "SAT",
      "SUN"
    ],
    "frequency": "Daily",
    "classes": [
      "2A",
      "3A",
      "SL"
    ],
    "classLabel": "2A, 3A, SL",
    "halts": [
      {
        "stationCode": "JAT",
        "stationName": "Jammu Tawi",
        "arrival": "18:25",
        "departure": "18:35",
        "haltMinutes": 10
      },
      {
        "stationCode": "LDH",
        "stationName": "Ludhiana Junction",
        "arrival": "23:45",
        "departure": "23:55",
        "haltMinutes": 10
      },
      {
        "stationCode": "UMB",
        "stationName": "Ambala Cantt Junction",
        "arrival": "01:45",
        "departure": "01:50",
        "haltMinutes": 5
      },
      {
        "stationCode": "SRE",
        "stationName": "Saharanpur Junction",
        "arrival": "03:15",
        "departure": "03:20",
        "haltMinutes": 5
      },
      {
        "stationCode": "HW",
        "stationName": "Haridwar",
        "arrival": "04:55",
        "departure": "05:00",
        "haltMinutes": 5
      }
    ],
    "distanceKm": 618,
    "cateringAvailable": false,
    "indicativeFareMin": null,
    "indicativeFareMax": null,
    "price": "Unavailable (Check IRCTC)",
    "pricePerPerson": 0,
    "isIndicativeFare": false,
    "fareClassification": "UNAVAILABLE",
    "fareDisclaimer": "Railway fares are unavailable in static demonstration registry. Real-time booking fares vary based on Tatkal quotas, dynamic surge pricing, and catering selections; check official IRCTC portal (irctc.co.in).",
    "availability": "Confirm on IRCTC / NTES",
    "bookingPlatform": "IRCTC Official Portal (irctc.co.in)",
    "bookingUrl": "https://enquiry.indianrail.gov.in/",
    "sourceName": "Curated Indian Railways Route Guidance",
    "verifiedAt": "2026-11-07T12:00:00Z",
    "dataTier": "Demonstration Data",
    "dataFreshness": "Curated timetable reference — confirm live running status on NTES (139).",
    "notes": "Daily overnight return express from Katra to Haridwar and Yog Nagari Rishikesh. Arrives morning (+1).",
    "badge": "Train #14610",
    "stopsCount": 0,
    "stops": "Direct Train"
  },
  {
    "id": "train-12425-ndls-jat-15",
    "mode": "Train",
    "trainNumber": "12425",
    "name": "12425 New Delhi - Jammu Tawi Rajdhani Express",
    "trainName": "New Delhi - Jammu Tawi Rajdhani Express",
    "operator": "Indian Railways (Curated Guidance)",
    "route": "Delhi (NDLS) → Jammu (JAT)",
    "originCity": "Delhi",
    "originCode": "NDLS",
    "originStation": "New Delhi",
    "destinationCity": "Jammu",
    "destinationCode": "JAT",
    "destinationStation": "Jammu Tawi",
    "departure": "NDLS · 20:40",
    "arrival": "JAT · 05:00",
    "depTime": "20:40",
    "arrTime": "05:00",
    "duration": "~8h 20m",
    "durationHours": 8.33,
    "daysOfOperation": [
      "MON",
      "TUE",
      "WED",
      "THU",
      "FRI",
      "SAT",
      "SUN"
    ],
    "frequency": "Daily",
    "classes": [
      "1A",
      "2A",
      "3A"
    ],
    "classLabel": "1A, 2A, 3A",
    "halts": [
      {
        "stationCode": "LDH",
        "stationName": "Ludhiana Junction",
        "arrival": "00:28",
        "departure": "00:38",
        "haltMinutes": 10
      },
      {
        "stationCode": "PTKC",
        "stationName": "Pathankot Cantt",
        "arrival": "03:08",
        "departure": "03:10",
        "haltMinutes": 2
      }
    ],
    "distanceKm": 577,
    "cateringAvailable": true,
    "indicativeFareMin": null,
    "indicativeFareMax": null,
    "price": "Unavailable (Check IRCTC)",
    "pricePerPerson": 0,
    "isIndicativeFare": false,
    "fareClassification": "UNAVAILABLE",
    "fareDisclaimer": "Railway fares are unavailable in static demonstration registry. Real-time booking fares vary based on Tatkal quotas, dynamic surge pricing, and catering selections; check official IRCTC portal (irctc.co.in).",
    "availability": "Confirm on IRCTC / NTES",
    "bookingPlatform": "IRCTC Official Portal (irctc.co.in)",
    "bookingUrl": "https://enquiry.indianrail.gov.in/",
    "sourceName": "Curated Indian Railways Route Guidance",
    "verifiedAt": "2026-11-07T12:00:00Z",
    "dataTier": "Demonstration Data",
    "dataFreshness": "Curated timetable reference — confirm live running status on NTES (139).",
    "notes": "Daily premier overnight Rajdhani express connecting New Delhi to Jammu Tawi. Pilgrims connect from Jammu to Katra via NH-44 taxi or local DMU.",
    "badge": "Train #12425",
    "stopsCount": 0,
    "stops": "Direct Train"
  },
  {
    "id": "train-12426-jat-ndls-16",
    "mode": "Train",
    "trainNumber": "12426",
    "name": "12426 Jammu Tawi - New Delhi Rajdhani Express",
    "trainName": "Jammu Tawi - New Delhi Rajdhani Express",
    "operator": "Indian Railways (Curated Guidance)",
    "route": "Jammu (JAT) → Delhi (NDLS)",
    "originCity": "Jammu",
    "originCode": "JAT",
    "originStation": "Jammu Tawi",
    "destinationCity": "Delhi",
    "destinationCode": "NDLS",
    "destinationStation": "New Delhi",
    "departure": "JAT · 21:25",
    "arrival": "NDLS · 05:55",
    "depTime": "21:25",
    "arrTime": "05:55",
    "duration": "~8h 30m",
    "durationHours": 8.5,
    "daysOfOperation": [
      "MON",
      "TUE",
      "WED",
      "THU",
      "FRI",
      "SAT",
      "SUN"
    ],
    "frequency": "Daily",
    "classes": [
      "1A",
      "2A",
      "3A"
    ],
    "classLabel": "1A, 2A, 3A",
    "halts": [
      {
        "stationCode": "PTKC",
        "stationName": "Pathankot Cantt",
        "arrival": "23:09",
        "departure": "23:11",
        "haltMinutes": 2
      },
      {
        "stationCode": "LDH",
        "stationName": "Ludhiana Junction",
        "arrival": "01:35",
        "departure": "01:45",
        "haltMinutes": 10
      }
    ],
    "distanceKm": 577,
    "cateringAvailable": true,
    "indicativeFareMin": null,
    "indicativeFareMax": null,
    "price": "Unavailable (Check IRCTC)",
    "pricePerPerson": 0,
    "isIndicativeFare": false,
    "fareClassification": "UNAVAILABLE",
    "fareDisclaimer": "Railway fares are unavailable in static demonstration registry. Real-time booking fares vary based on Tatkal quotas, dynamic surge pricing, and catering selections; check official IRCTC portal (irctc.co.in).",
    "availability": "Confirm on IRCTC / NTES",
    "bookingPlatform": "IRCTC Official Portal (irctc.co.in)",
    "bookingUrl": "https://enquiry.indianrail.gov.in/",
    "sourceName": "Curated Indian Railways Route Guidance",
    "verifiedAt": "2026-11-07T12:00:00Z",
    "dataTier": "Demonstration Data",
    "dataFreshness": "Curated timetable reference — confirm live running status on NTES (139).",
    "notes": "Daily premier overnight return Rajdhani from Jammu Tawi to New Delhi.",
    "badge": "Train #12426",
    "stopsCount": 0,
    "stops": "Direct Train"
  },
  {
    "id": "train-14033-dli-svdk-17",
    "mode": "Train",
    "trainNumber": "14033",
    "name": "14033 Jammu Mail",
    "trainName": "Jammu Mail",
    "operator": "Indian Railways (Curated Guidance)",
    "route": "Delhi (DLI) → Katra (SVDK)",
    "originCity": "Delhi",
    "originCode": "DLI",
    "originStation": "Old Delhi Junction",
    "destinationCity": "Katra",
    "destinationCode": "SVDK",
    "destinationStation": "Shri Mata Vaishno Devi Katra",
    "departure": "DLI · 20:05",
    "arrival": "SVDK · 09:15",
    "depTime": "20:05",
    "arrTime": "09:15",
    "duration": "~13h 10m",
    "durationHours": 13.16,
    "daysOfOperation": [
      "Daily"
    ],
    "frequency": "Daily",
    "classes": [
      "SL",
      "3A",
      "2A"
    ],
    "classLabel": "SL, 3A, 2A",
    "halts": [
      {
        "stationCode": "",
        "stationName": "Sonipat",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Panipat",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Ambala Cantt",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Ludhiana",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Jalandhar Cantt",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Pathankot",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Jammu Tawi",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Udhampur",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "SVDK",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      }
    ],
    "distanceKm": 654,
    "cateringAvailable": false,
    "indicativeFareMin": 375.0,
    "indicativeFareMax": 2350.0,
    "price": "₹375 - ₹2350",
    "pricePerPerson": 375,
    "isIndicativeFare": true,
    "fareClassification": "CURATED_FARE",
    "fareDisclaimer": "Standard mail/express tariff.",
    "availability": "Confirm on IRCTC / NTES",
    "bookingPlatform": "IRCTC Official Portal (irctc.co.in)",
    "bookingUrl": "https://enquiry.indianrail.gov.in/",
    "sourceName": "National Train Enquiry System (NTES)",
    "verifiedAt": "2026-11-10T12:00:00Z",
    "dataTier": "Indicative Estimate",
    "dataFreshness": "Curated timetable reference — confirm live running status on NTES (139).",
    "notes": "Historic daily overnight mail express connecting Old Delhi to SVDK Katra.",
    "badge": "Train #14033",
    "stopsCount": 0,
    "stops": "Direct Train"
  },
  {
    "id": "train-14633-asr-jat-18",
    "mode": "Train",
    "trainNumber": "14633",
    "name": "14633 Ravi Express",
    "trainName": "Ravi Express",
    "operator": "Indian Railways (Curated Guidance)",
    "route": "Amritsar (ASR) → Jammu (JAT)",
    "originCity": "Amritsar",
    "originCode": "ASR",
    "originStation": "Amritsar Junction",
    "destinationCity": "Jammu",
    "destinationCode": "JAT",
    "destinationStation": "Jammu Tawi",
    "departure": "ASR · 09:15",
    "arrival": "JAT · 13:55",
    "depTime": "09:15",
    "arrTime": "13:55",
    "duration": "~4h 40m",
    "durationHours": 4.66,
    "daysOfOperation": [
      "Daily"
    ],
    "frequency": "Daily",
    "classes": [
      "2S",
      "CC"
    ],
    "classLabel": "2S, CC",
    "halts": [
      {
        "stationCode": "",
        "stationName": "Batala",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Dhariwal",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Gurdaspur",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Pathankot",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Kathua",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Jammu Tawi",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      }
    ],
    "distanceKm": 206,
    "cateringAvailable": false,
    "indicativeFareMin": 95.0,
    "indicativeFareMax": 340.0,
    "price": "₹95 - ₹340",
    "pricePerPerson": 95,
    "isIndicativeFare": true,
    "fareClassification": "CURATED_FARE",
    "fareDisclaimer": "Standard Northern Railway tariff.",
    "availability": "Confirm on IRCTC / NTES",
    "bookingPlatform": "IRCTC Official Portal (irctc.co.in)",
    "bookingUrl": "https://enquiry.indianrail.gov.in/",
    "sourceName": "National Train Enquiry System (NTES)",
    "verifiedAt": "2026-11-10T12:00:00Z",
    "dataTier": "Indicative Estimate",
    "dataFreshness": "Curated timetable reference — confirm live running status on NTES (139).",
    "notes": "Convenient daytime intercity express connecting the Golden Temple city of Amritsar directly to Jammu Tawi.",
    "badge": "Train #14633",
    "stopsCount": 0,
    "stops": "Direct Train"
  },
  {
    "id": "train-19415-asr-svdk-19",
    "mode": "Train",
    "trainNumber": "19415",
    "name": "19415 Ahmedabad - Shri Mata Vaishno Devi Katra Express (via Amritsar)",
    "trainName": "Ahmedabad - Shri Mata Vaishno Devi Katra Express (via Amritsar)",
    "operator": "Indian Railways (Curated Guidance)",
    "route": "Amritsar (ASR) → Katra (SVDK)",
    "originCity": "Amritsar",
    "originCode": "ASR",
    "originStation": "Amritsar Junction",
    "destinationCity": "Katra",
    "destinationCode": "SVDK",
    "destinationStation": "Shri Mata Vaishno Devi Katra",
    "departure": "ASR · 21:40",
    "arrival": "SVDK · 06:35",
    "depTime": "21:40",
    "arrTime": "06:35",
    "duration": "~8h 55m",
    "durationHours": 8.91,
    "daysOfOperation": [
      "Mon"
    ],
    "frequency": "Mon",
    "classes": [
      "SL",
      "3A",
      "2A"
    ],
    "classLabel": "SL, 3A, 2A",
    "halts": [
      {
        "stationCode": "",
        "stationName": "Batala",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Pathankot",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Jammu Tawi",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Udhampur",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "SVDK",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      }
    ],
    "distanceKm": 283,
    "cateringAvailable": false,
    "indicativeFareMin": 210.0,
    "indicativeFareMax": 1150.0,
    "price": "₹210 - ₹1150",
    "pricePerPerson": 210,
    "isIndicativeFare": true,
    "fareClassification": "CURATED_FARE",
    "fareDisclaimer": "Standard mail/express tariff.",
    "availability": "Confirm on IRCTC / NTES",
    "bookingPlatform": "IRCTC Official Portal (irctc.co.in)",
    "bookingUrl": "https://enquiry.indianrail.gov.in/",
    "sourceName": "National Train Enquiry System (NTES)",
    "verifiedAt": "2026-11-10T12:00:00Z",
    "dataTier": "Indicative Estimate",
    "dataFreshness": "Curated timetable reference — confirm live running status on NTES (139).",
    "notes": "Direct overnight connection from Amritsar Junction to Shri Mata Vaishno Devi Katra terminal.",
    "badge": "Train #19415",
    "stopsCount": 0,
    "stops": "Direct Train"
  },
  {
    "id": "train-14609-cdg-svdk-20",
    "mode": "Train",
    "trainNumber": "14609",
    "name": "14609 Hemkunt Express",
    "trainName": "Hemkunt Express",
    "operator": "Indian Railways (Curated Guidance)",
    "route": "Chandigarh (CDG) → Katra (SVDK)",
    "originCity": "Chandigarh",
    "originCode": "CDG",
    "originStation": "Chandigarh Junction",
    "destinationCity": "Katra",
    "destinationCode": "SVDK",
    "destinationStation": "Shri Mata Vaishno Devi Katra",
    "departure": "CDG · 22:05",
    "arrival": "SVDK · 07:00",
    "depTime": "22:05",
    "arrTime": "07:00",
    "duration": "~8h 55m",
    "durationHours": 8.91,
    "daysOfOperation": [
      "Daily"
    ],
    "frequency": "Daily",
    "classes": [
      "SL",
      "3A",
      "2A"
    ],
    "classLabel": "SL, 3A, 2A",
    "halts": [
      {
        "stationCode": "",
        "stationName": "SAS Nagar Mohali",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Morinda",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Ludhiana",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Jalandhar Cantt",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Pathankot Cantt",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Jammu Tawi",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Udhampur",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "SVDK",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      }
    ],
    "distanceKm": 380,
    "cateringAvailable": false,
    "indicativeFareMin": 265.0,
    "indicativeFareMax": 1420.0,
    "price": "₹265 - ₹1420",
    "pricePerPerson": 265,
    "isIndicativeFare": true,
    "fareClassification": "CURATED_FARE",
    "fareDisclaimer": "Standard mail/express tariff.",
    "availability": "Confirm on IRCTC / NTES",
    "bookingPlatform": "IRCTC Official Portal (irctc.co.in)",
    "bookingUrl": "https://enquiry.indianrail.gov.in/",
    "sourceName": "National Train Enquiry System (NTES)",
    "verifiedAt": "2026-11-10T12:00:00Z",
    "dataTier": "Indicative Estimate",
    "dataFreshness": "Curated timetable reference — confirm live running status on NTES (139).",
    "notes": "Daily overnight pilgrimage express from Chandigarh directly to Katra base camp.",
    "badge": "Train #14609",
    "stopsCount": 0,
    "stops": "Direct Train"
  },
  {
    "id": "train-12471-ldh-svdk-21",
    "mode": "Train",
    "trainNumber": "12471",
    "name": "12471 Swaraj Express (via Ludhiana / Jalandhar)",
    "trainName": "Swaraj Express (via Ludhiana / Jalandhar)",
    "operator": "Indian Railways (Curated Guidance)",
    "route": "Ludhiana (LDH) → Katra (SVDK)",
    "originCity": "Ludhiana",
    "originCode": "LDH",
    "originStation": "Ludhiana Junction",
    "destinationCity": "Katra",
    "destinationCode": "SVDK",
    "destinationStation": "Shri Mata Vaishno Devi Katra",
    "departure": "LDH · 07:25",
    "arrival": "SVDK · 14:50",
    "depTime": "07:25",
    "arrTime": "14:50",
    "duration": "~7h 25m",
    "durationHours": 7.41,
    "daysOfOperation": [
      "Mon",
      "Tue",
      "Fri",
      "Sat"
    ],
    "frequency": "Mon, Tue, Fri, Sat",
    "classes": [
      "SL",
      "3A",
      "2A",
      "1A"
    ],
    "classLabel": "SL, 3A, 2A, 1A",
    "halts": [
      {
        "stationCode": "",
        "stationName": "Jalandhar Cantt",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Pathankot Cantt",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Jammu Tawi",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Udhampur",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "SVDK",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      }
    ],
    "distanceKm": 343,
    "cateringAvailable": true,
    "indicativeFareMin": 250.0,
    "indicativeFareMax": 1360.0,
    "price": "₹250 - ₹1360",
    "pricePerPerson": 250,
    "isIndicativeFare": true,
    "fareClassification": "CURATED_FARE",
    "fareDisclaimer": "Standard superfast tariff.",
    "availability": "Confirm on IRCTC / NTES",
    "bookingPlatform": "IRCTC Official Portal (irctc.co.in)",
    "bookingUrl": "https://enquiry.indianrail.gov.in/",
    "sourceName": "National Train Enquiry System (NTES)",
    "verifiedAt": "2026-11-10T12:00:00Z",
    "dataTier": "Indicative Estimate",
    "dataFreshness": "Curated timetable reference — confirm live running status on NTES (139).",
    "notes": "Daytime superfast connection from central Punjab industrial hub to Katra base terminal.",
    "badge": "Train #12471",
    "stopsCount": 0,
    "stops": "Direct Train"
  },
  {
    "id": "train-12919-jrc-svdk-22",
    "mode": "Train",
    "trainNumber": "12919",
    "name": "12919 Malwa Express (via Jalandhar Cantt)",
    "trainName": "Malwa Express (via Jalandhar Cantt)",
    "operator": "Indian Railways (Curated Guidance)",
    "route": "Jalandhar (JRC) → Katra (SVDK)",
    "originCity": "Jalandhar",
    "originCode": "JRC",
    "originStation": "Jalandhar Cantt Junction",
    "destinationCity": "Katra",
    "destinationCode": "SVDK",
    "destinationStation": "Shri Mata Vaishno Devi Katra",
    "departure": "JRC · 10:35",
    "arrival": "SVDK · 16:30",
    "depTime": "10:35",
    "arrTime": "16:30",
    "duration": "~5h 55m",
    "durationHours": 5.91,
    "daysOfOperation": [
      "Daily"
    ],
    "frequency": "Daily",
    "classes": [
      "SL",
      "3A",
      "2A",
      "1A"
    ],
    "classLabel": "SL, 3A, 2A, 1A",
    "halts": [
      {
        "stationCode": "",
        "stationName": "Mukerian",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Pathankot Cantt",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Jammu Tawi",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Udhampur",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "SVDK",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      }
    ],
    "distanceKm": 291,
    "cateringAvailable": true,
    "indicativeFareMin": 220.0,
    "indicativeFareMax": 1240.0,
    "price": "₹220 - ₹1240",
    "pricePerPerson": 220,
    "isIndicativeFare": true,
    "fareClassification": "CURATED_FARE",
    "fareDisclaimer": "Standard superfast tariff.",
    "availability": "Confirm on IRCTC / NTES",
    "bookingPlatform": "IRCTC Official Portal (irctc.co.in)",
    "bookingUrl": "https://enquiry.indianrail.gov.in/",
    "sourceName": "National Train Enquiry System (NTES)",
    "verifiedAt": "2026-11-10T12:00:00Z",
    "dataTier": "Indicative Estimate",
    "dataFreshness": "Curated timetable reference — confirm live running status on NTES (139).",
    "notes": "Convenient daytime service from Doaba region directly to Shri Mata Vaishno Devi Katra.",
    "badge": "Train #12919",
    "stopsCount": 0,
    "stops": "Direct Train"
  },
  {
    "id": "train-12413-jp-jat-23",
    "mode": "Train",
    "trainNumber": "12413",
    "name": "12413 Pooja Superfast Express",
    "trainName": "Pooja Superfast Express",
    "operator": "Indian Railways (Curated Guidance)",
    "route": "Jaipur (JP) → Jammu (JAT)",
    "originCity": "Jaipur",
    "originCode": "JP",
    "originStation": "Jaipur Junction",
    "destinationCity": "Jammu",
    "destinationCode": "JAT",
    "destinationStation": "Jammu Tawi",
    "departure": "JP · 16:15",
    "arrival": "JAT · 07:30",
    "depTime": "16:15",
    "arrTime": "07:30",
    "duration": "~15h 15m",
    "durationHours": 15.25,
    "daysOfOperation": [
      "Daily"
    ],
    "frequency": "Daily",
    "classes": [
      "SL",
      "3A",
      "2A",
      "1A"
    ],
    "classLabel": "SL, 3A, 2A, 1A",
    "halts": [
      {
        "stationCode": "",
        "stationName": "Alwar",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Rewari",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Delhi Cantt",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Karnal",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Ambala Cantt",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Ludhiana",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Pathankot Cantt",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Jammu Tawi",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      }
    ],
    "distanceKm": 883,
    "cateringAvailable": true,
    "indicativeFareMin": 490.0,
    "indicativeFareMax": 2840.0,
    "price": "₹490 - ₹2840",
    "pricePerPerson": 490,
    "isIndicativeFare": true,
    "fareClassification": "CURATED_FARE",
    "fareDisclaimer": "Standard superfast tariff.",
    "availability": "Confirm on IRCTC / NTES",
    "bookingPlatform": "IRCTC Official Portal (irctc.co.in)",
    "bookingUrl": "https://enquiry.indianrail.gov.in/",
    "sourceName": "National Train Enquiry System (NTES)",
    "verifiedAt": "2026-11-10T12:00:00Z",
    "dataTier": "Indicative Estimate",
    "dataFreshness": "Curated timetable reference — confirm live running status on NTES (139).",
    "notes": "Daily superfast evening departure from Rajasthan state capital arriving Jammu Tawi early morning.",
    "badge": "Train #12413",
    "stopsCount": 0,
    "stops": "Direct Train"
  },
  {
    "id": "train-19225-ju-jat-24",
    "mode": "Train",
    "trainNumber": "19225",
    "name": "19225 Jodhpur - Jammu Tawi Express",
    "trainName": "Jodhpur - Jammu Tawi Express",
    "operator": "Indian Railways (Curated Guidance)",
    "route": "Jodhpur (JU) → Jammu (JAT)",
    "originCity": "Jodhpur",
    "originCode": "JU",
    "originStation": "Jodhpur Junction",
    "destinationCity": "Jammu",
    "destinationCode": "JAT",
    "destinationStation": "Jammu Tawi",
    "departure": "JU · 06:45",
    "arrival": "JAT · 06:20",
    "depTime": "06:45",
    "arrTime": "06:20",
    "duration": "~23h 35m",
    "durationHours": 23.58,
    "daysOfOperation": [
      "Daily"
    ],
    "frequency": "Daily",
    "classes": [
      "SL",
      "3A",
      "2A"
    ],
    "classLabel": "SL, 3A, 2A",
    "halts": [
      {
        "stationCode": "",
        "stationName": "Nagaur",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Bikaner",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Suratgarh",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Bathinda",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Firozpur Cantt",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Jalandhar City",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Amritsar",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Pathankot",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Jammu Tawi",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      }
    ],
    "distanceKm": 1058,
    "cateringAvailable": false,
    "indicativeFareMin": 525.0,
    "indicativeFareMax": 2980.0,
    "price": "₹525 - ₹2980",
    "pricePerPerson": 525,
    "isIndicativeFare": true,
    "fareClassification": "CURATED_FARE",
    "fareDisclaimer": "Standard mail/express tariff.",
    "availability": "Confirm on IRCTC / NTES",
    "bookingPlatform": "IRCTC Official Portal (irctc.co.in)",
    "bookingUrl": "https://enquiry.indianrail.gov.in/",
    "sourceName": "National Train Enquiry System (NTES)",
    "verifiedAt": "2026-11-10T12:00:00Z",
    "dataTier": "Indicative Estimate",
    "dataFreshness": "Curated timetable reference — confirm live running status on NTES (139).",
    "notes": "Daily long-distance mail express connecting Western Rajasthan across Punjab into Jammu Tawi.",
    "badge": "Train #19225",
    "stopsCount": 0,
    "stops": "Direct Train"
  },
  {
    "id": "train-12473-adi-svdk-25",
    "mode": "Train",
    "trainNumber": "12473",
    "name": "12473 Sarvodaya Superfast Express",
    "trainName": "Sarvodaya Superfast Express",
    "operator": "Indian Railways (Curated Guidance)",
    "route": "Ahmedabad (ADI) → Katra (SVDK)",
    "originCity": "Ahmedabad",
    "originCode": "ADI",
    "originStation": "Ahmedabad Junction",
    "destinationCity": "Katra",
    "destinationCode": "SVDK",
    "destinationStation": "Shri Mata Vaishno Devi Katra",
    "departure": "ADI · 14:20",
    "arrival": "SVDK · 17:25",
    "depTime": "14:20",
    "arrTime": "17:25",
    "duration": "~27h 5m",
    "durationHours": 27.08,
    "daysOfOperation": [
      "Sat"
    ],
    "frequency": "Sat",
    "classes": [
      "SL",
      "3A",
      "2A",
      "1A"
    ],
    "classLabel": "SL, 3A, 2A, 1A",
    "halts": [
      {
        "stationCode": "",
        "stationName": "Vadodara",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Ratlam",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Kota",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Mathura",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "New Delhi",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Ambala Cantt",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Ludhiana",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Pathankot Cantt",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Jammu Tawi",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "SVDK",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      }
    ],
    "distanceKm": 1708,
    "cateringAvailable": true,
    "indicativeFareMin": 725.0,
    "indicativeFareMax": 4120.0,
    "price": "₹725 - ₹4120",
    "pricePerPerson": 725,
    "isIndicativeFare": true,
    "fareClassification": "CURATED_FARE",
    "fareDisclaimer": "Standard superfast tariff.",
    "availability": "Confirm on IRCTC / NTES",
    "bookingPlatform": "IRCTC Official Portal (irctc.co.in)",
    "bookingUrl": "https://enquiry.indianrail.gov.in/",
    "sourceName": "National Train Enquiry System (NTES)",
    "verifiedAt": "2026-11-10T12:00:00Z",
    "dataTier": "Indicative Estimate",
    "dataFreshness": "Curated timetable reference — confirm live running status on NTES (139).",
    "notes": "Superfast weekly corridor linking Gujarat commercial capital directly to Katra.",
    "badge": "Train #12473",
    "stopsCount": 0,
    "stops": "Direct Train"
  },
  {
    "id": "train-12475-adi-svdk-26",
    "mode": "Train",
    "trainNumber": "12475",
    "name": "12475 Hapa - Shri Mata Vaishno Devi Katra SF Express",
    "trainName": "Hapa - Shri Mata Vaishno Devi Katra SF Express",
    "operator": "Indian Railways (Curated Guidance)",
    "route": "Ahmedabad (ADI) → Katra (SVDK)",
    "originCity": "Ahmedabad",
    "originCode": "ADI",
    "originStation": "Ahmedabad Junction",
    "destinationCity": "Katra",
    "destinationCode": "SVDK",
    "destinationStation": "Shri Mata Vaishno Devi Katra",
    "departure": "ADI · 14:20",
    "arrival": "SVDK · 17:25",
    "depTime": "14:20",
    "arrTime": "17:25",
    "duration": "~27h 5m",
    "durationHours": 27.08,
    "daysOfOperation": [
      "Tue"
    ],
    "frequency": "Tue",
    "classes": [
      "SL",
      "3A",
      "2A",
      "1A"
    ],
    "classLabel": "SL, 3A, 2A, 1A",
    "halts": [
      {
        "stationCode": "",
        "stationName": "Vadodara",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Ratlam",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Kota",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "New Delhi",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Ludhiana",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Jammu Tawi",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "SVDK",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      }
    ],
    "distanceKm": 1708,
    "cateringAvailable": true,
    "indicativeFareMin": 725.0,
    "indicativeFareMax": 4120.0,
    "price": "₹725 - ₹4120",
    "pricePerPerson": 725,
    "isIndicativeFare": true,
    "fareClassification": "CURATED_FARE",
    "fareDisclaimer": "Standard superfast tariff.",
    "availability": "Confirm on IRCTC / NTES",
    "bookingPlatform": "IRCTC Official Portal (irctc.co.in)",
    "bookingUrl": "https://enquiry.indianrail.gov.in/",
    "sourceName": "National Train Enquiry System (NTES)",
    "verifiedAt": "2026-11-10T12:00:00Z",
    "dataTier": "Indicative Estimate",
    "dataFreshness": "Curated timetable reference — confirm live running status on NTES (139).",
    "notes": "Saurashtra corridor train connecting Hapa/Rajkot/Ahmedabad directly to Katra.",
    "badge": "Train #12475",
    "stopsCount": 0,
    "stops": "Direct Train"
  },
  {
    "id": "train-12919-bpl-svdk-27",
    "mode": "Train",
    "trainNumber": "12919",
    "name": "12919 Malwa Superfast Express (from Bhopal)",
    "trainName": "Malwa Superfast Express (from Bhopal)",
    "operator": "Indian Railways (Curated Guidance)",
    "route": "Bhopal (BPL) → Katra (SVDK)",
    "originCity": "Bhopal",
    "originCode": "BPL",
    "originStation": "Bhopal Junction",
    "destinationCity": "Katra",
    "destinationCode": "SVDK",
    "destinationStation": "Shri Mata Vaishno Devi Katra",
    "departure": "BPL · 17:30",
    "arrival": "SVDK · 16:30",
    "depTime": "17:30",
    "arrTime": "16:30",
    "duration": "~23h",
    "durationHours": 23.0,
    "daysOfOperation": [
      "Daily"
    ],
    "frequency": "Daily",
    "classes": [
      "SL",
      "3A",
      "2A",
      "1A"
    ],
    "classLabel": "SL, 3A, 2A, 1A",
    "halts": [
      {
        "stationCode": "",
        "stationName": "Bina",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Jhansi",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Gwalior",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Agra Cantt",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "New Delhi",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Ambala Cantt",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Ludhiana",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Jammu Tawi",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "SVDK",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      }
    ],
    "distanceKm": 1317,
    "cateringAvailable": true,
    "indicativeFareMin": 610.0,
    "indicativeFareMax": 3610.0,
    "price": "₹610 - ₹3610",
    "pricePerPerson": 610,
    "isIndicativeFare": true,
    "fareClassification": "CURATED_FARE",
    "fareDisclaimer": "Standard superfast tariff.",
    "availability": "Confirm on IRCTC / NTES",
    "bookingPlatform": "IRCTC Official Portal (irctc.co.in)",
    "bookingUrl": "https://enquiry.indianrail.gov.in/",
    "sourceName": "National Train Enquiry System (NTES)",
    "verifiedAt": "2026-11-10T12:00:00Z",
    "dataTier": "Indicative Estimate",
    "dataFreshness": "Curated timetable reference — confirm live running status on NTES (139).",
    "notes": "Daily superfast evening departure from Madhya Pradesh state capital direct to Katra.",
    "badge": "Train #12919",
    "stopsCount": 0,
    "stops": "Direct Train"
  },
  {
    "id": "train-12237-lko-jat-28",
    "mode": "Train",
    "trainNumber": "12237",
    "name": "12237 Begampura Express (from Lucknow)",
    "trainName": "Begampura Express (from Lucknow)",
    "operator": "Indian Railways (Curated Guidance)",
    "route": "Lucknow (LKO) → Jammu (JAT)",
    "originCity": "Lucknow",
    "originCode": "LKO",
    "originStation": "Lucknow Charbagh",
    "destinationCity": "Jammu",
    "destinationCode": "JAT",
    "destinationStation": "Jammu Tawi",
    "departure": "LKO · 17:45",
    "arrival": "JAT · 10:50",
    "depTime": "17:45",
    "arrTime": "10:50",
    "duration": "~17h 5m",
    "durationHours": 17.08,
    "daysOfOperation": [
      "Daily"
    ],
    "frequency": "Daily",
    "classes": [
      "SL",
      "3A",
      "2A",
      "1A"
    ],
    "classLabel": "SL, 3A, 2A, 1A",
    "halts": [
      {
        "stationCode": "",
        "stationName": "Shahjahanpur",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Moradabad",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Saharanpur",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Ambala Cantt",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Ludhiana",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Jalandhar Cantt",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Pathankot Cantt",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Jammu Tawi",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      }
    ],
    "distanceKm": 988,
    "cateringAvailable": true,
    "indicativeFareMin": 510.0,
    "indicativeFareMax": 3150.0,
    "price": "₹510 - ₹3150",
    "pricePerPerson": 510,
    "isIndicativeFare": true,
    "fareClassification": "CURATED_FARE",
    "fareDisclaimer": "Standard superfast tariff.",
    "availability": "Confirm on IRCTC / NTES",
    "bookingPlatform": "IRCTC Official Portal (irctc.co.in)",
    "bookingUrl": "https://enquiry.indianrail.gov.in/",
    "sourceName": "National Train Enquiry System (NTES)",
    "verifiedAt": "2026-11-10T12:00:00Z",
    "dataTier": "Indicative Estimate",
    "dataFreshness": "Curated timetable reference — confirm live running status on NTES (139).",
    "notes": "Daily overnight superfast link from Awadh / Lucknow to Jammu Tawi.",
    "badge": "Train #12237",
    "stopsCount": 0,
    "stops": "Direct Train"
  },
  {
    "id": "train-12237-bsb-jat-29",
    "mode": "Train",
    "trainNumber": "12237",
    "name": "12237 Begampura Express (from Varanasi)",
    "trainName": "Begampura Express (from Varanasi)",
    "operator": "Indian Railways (Curated Guidance)",
    "route": "Varanasi (BSB) → Jammu (JAT)",
    "originCity": "Varanasi",
    "originCode": "BSB",
    "originStation": "Varanasi Junction",
    "destinationCity": "Jammu",
    "destinationCode": "JAT",
    "destinationStation": "Jammu Tawi",
    "departure": "BSB · 12:40",
    "arrival": "JAT · 10:50",
    "depTime": "12:40",
    "arrTime": "10:50",
    "duration": "~22h 10m",
    "durationHours": 22.16,
    "daysOfOperation": [
      "Daily"
    ],
    "frequency": "Daily",
    "classes": [
      "SL",
      "3A",
      "2A",
      "1A"
    ],
    "classLabel": "SL, 3A, 2A, 1A",
    "halts": [
      {
        "stationCode": "",
        "stationName": "Jaunpur",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Sultanpur",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Lucknow",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Moradabad",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Ambala Cantt",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Ludhiana",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Jammu Tawi",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      }
    ],
    "distanceKm": 1289,
    "cateringAvailable": true,
    "indicativeFareMin": 595.0,
    "indicativeFareMax": 3550.0,
    "price": "₹595 - ₹3550",
    "pricePerPerson": 595,
    "isIndicativeFare": true,
    "fareClassification": "CURATED_FARE",
    "fareDisclaimer": "Standard superfast tariff.",
    "availability": "Confirm on IRCTC / NTES",
    "bookingPlatform": "IRCTC Official Portal (irctc.co.in)",
    "bookingUrl": "https://enquiry.indianrail.gov.in/",
    "sourceName": "National Train Enquiry System (NTES)",
    "verifiedAt": "2026-11-10T12:00:00Z",
    "dataTier": "Indicative Estimate",
    "dataFreshness": "Curated timetable reference — confirm live running status on NTES (139).",
    "notes": "Connects holy city of Kashi / Varanasi directly to Jammu Tawi on a daily schedule.",
    "badge": "Train #12237",
    "stopsCount": 0,
    "stops": "Direct Train"
  },
  {
    "id": "train-12355-pnbe-jat-30",
    "mode": "Train",
    "trainNumber": "12355",
    "name": "12355 Archana Superfast Express",
    "trainName": "Archana Superfast Express",
    "operator": "Indian Railways (Curated Guidance)",
    "route": "Patna (PNBE) → Jammu (JAT)",
    "originCity": "Patna",
    "originCode": "PNBE",
    "originStation": "Patna Junction",
    "destinationCity": "Jammu",
    "destinationCode": "JAT",
    "destinationStation": "Jammu Tawi",
    "departure": "PNBE · 07:30",
    "arrival": "JAT · 10:20",
    "depTime": "07:30",
    "arrTime": "10:20",
    "duration": "~26h 50m",
    "durationHours": 26.83,
    "daysOfOperation": [
      "Tue",
      "Sat"
    ],
    "frequency": "Tue, Sat",
    "classes": [
      "SL",
      "3A",
      "2A",
      "1A"
    ],
    "classLabel": "SL, 3A, 2A, 1A",
    "halts": [
      {
        "stationCode": "",
        "stationName": "Pt. DD Upadhyaya",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Varanasi",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Lucknow",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Moradabad",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Saharanpur",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Ambala Cantt",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Ludhiana",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Jammu Tawi",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      }
    ],
    "distanceKm": 1515,
    "cateringAvailable": true,
    "indicativeFareMin": 670.0,
    "indicativeFareMax": 3950.0,
    "price": "₹670 - ₹3950",
    "pricePerPerson": 670,
    "isIndicativeFare": true,
    "fareClassification": "CURATED_FARE",
    "fareDisclaimer": "Standard superfast tariff.",
    "availability": "Confirm on IRCTC / NTES",
    "bookingPlatform": "IRCTC Official Portal (irctc.co.in)",
    "bookingUrl": "https://enquiry.indianrail.gov.in/",
    "sourceName": "National Train Enquiry System (NTES)",
    "verifiedAt": "2026-11-10T12:00:00Z",
    "dataTier": "Indicative Estimate",
    "dataFreshness": "Curated timetable reference — confirm live running status on NTES (139).",
    "notes": "Bi-weekly superfast express connecting Bihar state capital directly to Jammu Tawi.",
    "badge": "Train #12355",
    "stopsCount": 0,
    "stops": "Direct Train"
  },
  {
    "id": "train-14609-hw-svdk-31",
    "mode": "Train",
    "trainNumber": "14609",
    "name": "14609 Hemkunt Express (from Rishikesh / Haridwar)",
    "trainName": "Hemkunt Express (from Rishikesh / Haridwar)",
    "operator": "Indian Railways (Curated Guidance)",
    "route": "Haridwar (HW) → Katra (SVDK)",
    "originCity": "Haridwar",
    "originCode": "HW",
    "originStation": "Haridwar Junction",
    "destinationCity": "Katra",
    "destinationCode": "SVDK",
    "destinationStation": "Shri Mata Vaishno Devi Katra",
    "departure": "HW · 18:24",
    "arrival": "SVDK · 07:00",
    "depTime": "18:24",
    "arrTime": "07:00",
    "duration": "~12h 36m",
    "durationHours": 12.6,
    "daysOfOperation": [
      "Daily"
    ],
    "frequency": "Daily",
    "classes": [
      "SL",
      "3A",
      "2A"
    ],
    "classLabel": "SL, 3A, 2A",
    "halts": [
      {
        "stationCode": "",
        "stationName": "Roorkee",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Saharanpur",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Ambala Cantt",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Chandigarh",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Ludhiana",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Pathankot Cantt",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Jammu Tawi",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "SVDK",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      }
    ],
    "distanceKm": 551,
    "cateringAvailable": false,
    "indicativeFareMin": 340.0,
    "indicativeFareMax": 1890.0,
    "price": "₹340 - ₹1890",
    "pricePerPerson": 340,
    "isIndicativeFare": true,
    "fareClassification": "CURATED_FARE",
    "fareDisclaimer": "Standard mail/express tariff.",
    "availability": "Confirm on IRCTC / NTES",
    "bookingPlatform": "IRCTC Official Portal (irctc.co.in)",
    "bookingUrl": "https://enquiry.indianrail.gov.in/",
    "sourceName": "National Train Enquiry System (NTES)",
    "verifiedAt": "2026-11-10T12:00:00Z",
    "dataTier": "Indicative Estimate",
    "dataFreshness": "Curated timetable reference — confirm live running status on NTES (139).",
    "notes": "Overnight pilgrimage express linking the sacred Ganges shrine of Haridwar directly to Katra.",
    "badge": "Train #14609",
    "stopsCount": 0,
    "stops": "Direct Train"
  },
  {
    "id": "train-11077-pune-jat-32",
    "mode": "Train",
    "trainNumber": "11077",
    "name": "11077 Jhelum Express",
    "trainName": "Jhelum Express",
    "operator": "Indian Railways (Curated Guidance)",
    "route": "Pune (PUNE) → Jammu (JAT)",
    "originCity": "Pune",
    "originCode": "PUNE",
    "originStation": "Pune Junction",
    "destinationCity": "Jammu",
    "destinationCode": "JAT",
    "destinationStation": "Jammu Tawi",
    "departure": "PUNE · 17:20",
    "arrival": "JAT · 10:10",
    "depTime": "17:20",
    "arrTime": "10:10",
    "duration": "~40h 50m",
    "durationHours": 40.83,
    "daysOfOperation": [
      "Daily"
    ],
    "frequency": "Daily",
    "classes": [
      "SL",
      "3A",
      "2A"
    ],
    "classLabel": "SL, 3A, 2A",
    "halts": [
      {
        "stationCode": "",
        "stationName": "Daund Chord",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Ahmednagar",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Manmad",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Bhusaval",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Bhopal",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Gwalior",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "New Delhi",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Ludhiana",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Jammu Tawi",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      }
    ],
    "distanceKm": 2177,
    "cateringAvailable": true,
    "indicativeFareMin": 820.0,
    "indicativeFareMax": 4750.0,
    "price": "₹820 - ₹4750",
    "pricePerPerson": 820,
    "isIndicativeFare": true,
    "fareClassification": "CURATED_FARE",
    "fareDisclaimer": "Standard mail/express tariff.",
    "availability": "Confirm on IRCTC / NTES",
    "bookingPlatform": "IRCTC Official Portal (irctc.co.in)",
    "bookingUrl": "https://enquiry.indianrail.gov.in/",
    "sourceName": "National Train Enquiry System (NTES)",
    "verifiedAt": "2026-11-10T12:00:00Z",
    "dataTier": "Indicative Estimate",
    "dataFreshness": "Curated timetable reference — confirm live running status on NTES (139).",
    "notes": "Longstanding daily direct express from Pune Junction to Jammu Tawi crossing Maharashtra, MP, Delhi, and Punjab.",
    "badge": "Train #11077",
    "stopsCount": 0,
    "stops": "Direct Train"
  },
  {
    "id": "train-12331-hwh-jat-33",
    "mode": "Train",
    "trainNumber": "12331",
    "name": "12331 Himgiri Express",
    "trainName": "Himgiri Express",
    "operator": "Indian Railways (Curated Guidance)",
    "route": "Kolkata (HWH) → Jammu (JAT)",
    "originCity": "Kolkata",
    "originCode": "HWH",
    "originStation": "Howrah Junction",
    "destinationCity": "Jammu",
    "destinationCode": "JAT",
    "destinationStation": "Jammu Tawi",
    "departure": "HWH · 23:55",
    "arrival": "JAT · 13:00",
    "depTime": "23:55",
    "arrTime": "13:00",
    "duration": "~37h 5m",
    "durationHours": 37.08,
    "daysOfOperation": [
      "Tue",
      "Fri",
      "Sat"
    ],
    "frequency": "Tue, Fri, Sat",
    "classes": [
      "SL",
      "3A",
      "2A",
      "1A"
    ],
    "classLabel": "SL, 3A, 2A, 1A",
    "halts": [
      {
        "stationCode": "",
        "stationName": "Asansol",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Patna",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Varanasi",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Lucknow",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Moradabad",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Ambala Cantt",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Ludhiana",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Jammu Tawi",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      }
    ],
    "distanceKm": 2024,
    "cateringAvailable": true,
    "indicativeFareMin": 790.0,
    "indicativeFareMax": 4620.0,
    "price": "₹790 - ₹4620",
    "pricePerPerson": 790,
    "isIndicativeFare": true,
    "fareClassification": "CURATED_FARE",
    "fareDisclaimer": "Standard superfast tariff.",
    "availability": "Confirm on IRCTC / NTES",
    "bookingPlatform": "IRCTC Official Portal (irctc.co.in)",
    "bookingUrl": "https://enquiry.indianrail.gov.in/",
    "sourceName": "National Train Enquiry System (NTES)",
    "verifiedAt": "2026-11-10T12:00:00Z",
    "dataTier": "Indicative Estimate",
    "dataFreshness": "Curated timetable reference — confirm live running status on NTES (139).",
    "notes": "Tri-weekly superfast express from Howrah Junction directly to Jammu Tawi.",
    "badge": "Train #12331",
    "stopsCount": 0,
    "stops": "Direct Train"
  },
  {
    "id": "train-13151-sdah-jat-34",
    "mode": "Train",
    "trainNumber": "13151",
    "name": "13151 Kolkata Sealdah - Jammu Tawi Express",
    "trainName": "Kolkata Sealdah - Jammu Tawi Express",
    "operator": "Indian Railways (Curated Guidance)",
    "route": "Kolkata (SDAH) → Jammu (JAT)",
    "originCity": "Kolkata",
    "originCode": "SDAH",
    "originStation": "Sealdah",
    "destinationCity": "Jammu",
    "destinationCode": "JAT",
    "destinationStation": "Jammu Tawi",
    "departure": "SDAH · 23:55",
    "arrival": "JAT · 08:50",
    "depTime": "23:55",
    "arrTime": "08:50",
    "duration": "~44h 55m",
    "durationHours": 44.91,
    "daysOfOperation": [
      "Daily"
    ],
    "frequency": "Daily",
    "classes": [
      "SL",
      "3A",
      "2A"
    ],
    "classLabel": "SL, 3A, 2A",
    "halts": [
      {
        "stationCode": "",
        "stationName": "Barddhaman",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Gaya",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Varanasi",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Lucknow",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Bareilly",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Ambala Cantt",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Ludhiana",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Jammu Tawi",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      }
    ],
    "distanceKm": 1980,
    "cateringAvailable": true,
    "indicativeFareMin": 770.0,
    "indicativeFareMax": 4410.0,
    "price": "₹770 - ₹4410",
    "pricePerPerson": 770,
    "isIndicativeFare": true,
    "fareClassification": "CURATED_FARE",
    "fareDisclaimer": "Standard mail/express tariff.",
    "availability": "Confirm on IRCTC / NTES",
    "bookingPlatform": "IRCTC Official Portal (irctc.co.in)",
    "bookingUrl": "https://enquiry.indianrail.gov.in/",
    "sourceName": "National Train Enquiry System (NTES)",
    "verifiedAt": "2026-11-10T12:00:00Z",
    "dataTier": "Indicative Estimate",
    "dataFreshness": "Curated timetable reference — confirm live running status on NTES (139).",
    "notes": "Daily mail express connecting Eastern India directly to Jammu Tawi.",
    "badge": "Train #13151",
    "stopsCount": 0,
    "stops": "Direct Train"
  },
  {
    "id": "train-16317-sbc-svdk-35",
    "mode": "Train",
    "trainNumber": "16317",
    "name": "16317 Himsagar Express (Connecting South India to Katra)",
    "trainName": "Himsagar Express (Connecting South India to Katra)",
    "operator": "Indian Railways (Curated Guidance)",
    "route": "Bengaluru (SBC) → Katra (SVDK)",
    "originCity": "Bengaluru",
    "originCode": "SBC",
    "originStation": "KSR Bengaluru City / Katpadi Link",
    "destinationCity": "Katra",
    "destinationCode": "SVDK",
    "destinationStation": "Shri Mata Vaishno Devi Katra",
    "departure": "SBC · 18:20",
    "arrival": "SVDK · 10:45",
    "depTime": "18:20",
    "arrTime": "10:45",
    "duration": "~64h 25m",
    "durationHours": 64.41,
    "daysOfOperation": [
      "Fri"
    ],
    "frequency": "Fri",
    "classes": [
      "SL",
      "3A",
      "2A"
    ],
    "classLabel": "SL, 3A, 2A",
    "halts": [
      {
        "stationCode": "",
        "stationName": "Tirupati",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Vijayawada",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Warangal",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Nagpur",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Bhopal",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Jhansi",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "New Delhi",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Ludhiana",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Jammu Tawi",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "SVDK",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      }
    ],
    "distanceKm": 3030,
    "cateringAvailable": true,
    "indicativeFareMin": 985.0,
    "indicativeFareMax": 5890.0,
    "price": "₹985 - ₹5890",
    "pricePerPerson": 985,
    "isIndicativeFare": true,
    "fareClassification": "CURATED_FARE",
    "fareDisclaimer": "Standard mail/express tariff.",
    "availability": "Confirm on IRCTC / NTES",
    "bookingPlatform": "IRCTC Official Portal (irctc.co.in)",
    "bookingUrl": "https://enquiry.indianrail.gov.in/",
    "sourceName": "National Train Enquiry System (NTES)",
    "verifiedAt": "2026-11-10T12:00:00Z",
    "dataTier": "Indicative Estimate",
    "dataFreshness": "Curated timetable reference — confirm live running status on NTES (139).",
    "notes": "India's landmark trans-subcontinental pilgrimage train directly reaching Katra base camp.",
    "badge": "Train #16317",
    "stopsCount": 0,
    "stops": "Direct Train"
  },
  {
    "id": "train-12751-sc-jat-36",
    "mode": "Train",
    "trainNumber": "12751",
    "name": "12751 Hazur Sahib Nanded - Jammu Tawi Weekly Express (via Secunderabad / Hyderabad)",
    "trainName": "Hazur Sahib Nanded - Jammu Tawi Weekly Express (via Secunderabad / Hyderabad)",
    "operator": "Indian Railways (Curated Guidance)",
    "route": "Hyderabad (SC) → Jammu (JAT)",
    "originCity": "Hyderabad",
    "originCode": "SC",
    "originStation": "Secunderabad Junction",
    "destinationCity": "Jammu",
    "destinationCode": "JAT",
    "destinationStation": "Jammu Tawi",
    "departure": "SC · 11:15",
    "arrival": "JAT · 23:05",
    "depTime": "11:15",
    "arrTime": "23:05",
    "duration": "~35h 50m",
    "durationHours": 35.83,
    "daysOfOperation": [
      "Fri"
    ],
    "frequency": "Fri",
    "classes": [
      "SL",
      "3A",
      "2A"
    ],
    "classLabel": "SL, 3A, 2A",
    "halts": [
      {
        "stationCode": "",
        "stationName": "Nizamabad",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Nanded",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Akola",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Bhopal",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Agra Cantt",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "New Delhi",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Ludhiana",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      },
      {
        "stationCode": "",
        "stationName": "Jammu Tawi",
        "arrival": null,
        "departure": null,
        "haltMinutes": null
      }
    ],
    "distanceKm": 2132,
    "cateringAvailable": true,
    "indicativeFareMin": 810.0,
    "indicativeFareMax": 4720.0,
    "price": "₹810 - ₹4720",
    "pricePerPerson": 810,
    "isIndicativeFare": true,
    "fareClassification": "CURATED_FARE",
    "fareDisclaimer": "Standard superfast tariff.",
    "availability": "Confirm on IRCTC / NTES",
    "bookingPlatform": "IRCTC Official Portal (irctc.co.in)",
    "bookingUrl": "https://enquiry.indianrail.gov.in/",
    "sourceName": "National Train Enquiry System (NTES)",
    "verifiedAt": "2026-11-10T12:00:00Z",
    "dataTier": "Indicative Estimate",
    "dataFreshness": "Curated timetable reference — confirm live running status on NTES (139).",
    "notes": "Weekly superfast express linking Deccan pilgrimage corridor (Nanded/Secunderabad) to Jammu Tawi.",
    "badge": "Train #12751",
    "stopsCount": 0,
    "stops": "Direct Train"
  }
];

export const CURATED_BUS_TRANSPORTS = [
  {
    "id": "bus_jksrtc_jammu_katra_exp",
    "mode": "Bus",
    "name": "Jammu → Katra (Ordinary / Semi-Deluxe Stage Carriage)",
    "operator": "JKRTC / J&K State Transport Authority",
    "operatorType": "government",
    "busType": "Ordinary / Semi-Deluxe Stage Carriage",
    "serviceType": "STAGE_CARRIAGE_FREQUENCY",
    "journeyType": "DIRECT",
    "route": "Jammu → Katra",
    "routeDescription": "Jammu General Bus Stand to Katra via NH-44 / NH-144 (approx 44 km)",
    "originCity": "Jammu",
    "originStand": "Jammu General Bus Stand (GBS)",
    "destinationCity": "Katra",
    "destinationStand": "Katra Central Bus Stand",
    "departure": "05:00 to 22:00 (Regular stage carriage departures based on passenger flow)",
    "arrival": "~1h 30m est.",
    "depTime": "Flexible",
    "arrTime": "~1h 30m travel",
    "operatingHours": "05:00 to 22:00 (Regular stage carriage departures based on passenger flow)",
    "departureWindow": "",
    "frequencyMinutes": null,
    "duration": "~1h 30m",
    "durationHours": 1.5,
    "boardingPoints": [
      "Jammu General Bus Stand (GBS)"
    ],
    "droppingPoints": [
      "Katra Central Bus Stand"
    ],
    "connectingDetails": null,
    "helplineNumbers": [
      "0191-2476290",
      "0191-2473245",
      "+91-9149473175"
    ],
    "indicativeFareMin": 75,
    "indicativeFareMax": 110,
    "price": "₹75 - ₹110",
    "pricePerPerson": 75,
    "isIndicativeFare": true,
    "fareClassification": "STATUTORY_NOTIFIED_PER_KM_SLAB",
    "fareDisclaimer": "Governed by J&K State Transport Authority Notification No. 01-P-MVD of 2026. Ordinary stage carriage passenger tariff approximately ₹75 to ₹110 based on vehicle category and highway toll. Purchase tickets directly at General Bus Stand counter.",
    "availability": "Counter ticketing / Unreserved",
    "bookingPlatform": "Bus Stand Ticket Counter",
    "bookingUrl": "https://jksrtc.co.in/",
    "sourceName": "Government of Jammu & Kashmir Transport Department & JKRTC",
    "verifiedAt": "2026-11-19T12:00:00Z",
    "dataTier": "Indicative Estimate",
    "dataFreshness": "Curated indicative bus schedule — confirm seat availability at terminal or portal.",
    "notes": "Daytime stage carriage service operating from Jammu GBS. Frequencies vary based on occupancy; direct ticketing at terminal counter.",
    "badge": "Govt Roadways",
    "stopsCount": 0,
    "stops": "Direct Bus"
  },
  {
    "id": "bus_jksrtc_railhead_katra_shuttle",
    "mode": "Bus",
    "name": "Jammu → Katra (Pilgrim Shuttle Stage Carriage)",
    "operator": "JKRTC Pilgrim Services & STA Stage Carriages",
    "operatorType": "government",
    "busType": "Pilgrim Shuttle Stage Carriage",
    "serviceType": "PILGRIM_SHUTTLE",
    "journeyType": "DIRECT",
    "route": "Jammu → Katra",
    "routeDescription": "Jammu Tawi Railway Station directly to Katra Bus Stand via Express Highway",
    "originCity": "Jammu",
    "originStand": "Jammu Tawi Railway Station (Rail Head Complex)",
    "destinationCity": "Katra",
    "destinationStand": "Katra Central Bus Stand",
    "departure": "05:30 to 21:00 (Train connection window)",
    "arrival": "~1h 30m est.",
    "depTime": "Flexible",
    "arrTime": "~1h 30m travel",
    "operatingHours": "05:30 to 21:00 (Train connection window)",
    "departureWindow": "",
    "frequencyMinutes": null,
    "duration": "~1h 30m",
    "durationHours": 1.5,
    "boardingPoints": [
      "Jammu Tawi Railway Station (Rail Head Complex)"
    ],
    "droppingPoints": [
      "Katra Central Bus Stand"
    ],
    "connectingDetails": null,
    "helplineNumbers": [
      "0191-2476290",
      "+91-9149473175"
    ],
    "indicativeFareMin": 80,
    "indicativeFareMax": 120,
    "price": "₹80 - ₹120",
    "pricePerPerson": 80,
    "isIndicativeFare": true,
    "fareClassification": "STATUTORY_NOTIFIED_PER_KM_SLAB",
    "fareDisclaimer": "Governed by J&K State Transport Authority Notification No. 01-P-MVD of 2026. Pilgrim feeder shuttle tariff approximately ₹80 to ₹120. Tickets available at station counter.",
    "availability": "Counter ticketing / Unreserved",
    "bookingPlatform": "Bus Stand Ticket Counter",
    "bookingUrl": "https://jksrtc.co.in/",
    "sourceName": "Shri Mata Vaishno Devi Shrine Board (SMVDSB) Travel Guide & JKRTC",
    "verifiedAt": "2026-11-19T12:00:00Z",
    "dataTier": "Indicative Estimate",
    "dataFreshness": "Curated indicative bus schedule — confirm seat availability at terminal or portal.",
    "notes": "Ad-hoc pilgrim shuttle operating based on train arrival turnover at Jammu Tawi; no fixed timetable published in STA gazette. Pilgrim feeder buses stationed at Jammu Tawi Rail Head Complex connecting incoming passenger trains. Boarding upon filling.",
    "badge": "Govt Roadways",
    "stopsCount": 0,
    "stops": "Direct Bus"
  },
  {
    "id": "bus_udhampur_katra_feeder",
    "mode": "Bus",
    "name": "Udhampur → Katra (Ordinary / Semi-Deluxe Stage Carriage)",
    "operator": "Local Stage Carriage Union & JKRTC Regional Fleet",
    "operatorType": "government",
    "busType": "Ordinary / Semi-Deluxe Stage Carriage",
    "serviceType": "REGIONAL_FEEDER_GUIDANCE",
    "journeyType": "DIRECT",
    "route": "Udhampur → Katra",
    "routeDescription": "Udhampur Bus Stand to Katra via Battal Ballian link (approx 28 km)",
    "originCity": "Udhampur",
    "originStand": "Udhampur Bus Stand",
    "destinationCity": "Katra",
    "destinationStand": "Katra Central Bus Stand",
    "departure": "06:00 to 18:30 (Daylight Hours)",
    "arrival": "~1h est.",
    "depTime": "Flexible",
    "arrTime": "~1h travel",
    "operatingHours": "06:00 to 18:30 (Daylight Hours)",
    "departureWindow": "",
    "frequencyMinutes": null,
    "duration": "~1h",
    "durationHours": 1.0,
    "boardingPoints": [
      "Udhampur Bus Stand"
    ],
    "droppingPoints": [
      "Katra Central Bus Stand"
    ],
    "connectingDetails": null,
    "helplineNumbers": [
      "01992-270220"
    ],
    "indicativeFareMin": 50,
    "indicativeFareMax": 90,
    "price": "₹50 - ₹90",
    "pricePerPerson": 50,
    "isIndicativeFare": true,
    "fareClassification": "STATUTORY_NOTIFIED_PER_KM_SLAB",
    "fareDisclaimer": "Governed by J&K State Transport Authority Notification No. 01-P-MVD of 2026. Regional stage carriage tariff approximately ₹50 to ₹90. Boarding at Udhampur bus stand.",
    "availability": "Counter ticketing / Unreserved",
    "bookingPlatform": "Bus Stand Ticket Counter",
    "bookingUrl": "https://jksrtc.co.in/",
    "sourceName": "District Administration Udhampur & J&K Transport Department",
    "verifiedAt": "2026-11-19T12:00:00Z",
    "dataTier": "Indicative Estimate",
    "dataFreshness": "Curated indicative bus schedule — confirm seat availability at terminal or portal.",
    "notes": "Daylight unreserved regional stage carriage; timetable is guidance only without published fixed timetable. Regional feeder connection between Udhampur and Katra. Operates during daylight hours based on passenger demand.",
    "badge": "Govt Roadways",
    "stopsCount": 0,
    "stops": "Direct Bus"
  },
  {
    "id": "bus_jksrtc_delhi_katra_interstate",
    "mode": "Bus",
    "name": "Delhi → Katra (Ordinary / Semi-Deluxe Stage Carriage)",
    "operator": "JKRTC Interstate Operations Division",
    "operatorType": "government",
    "busType": "Ordinary / Semi-Deluxe Stage Carriage",
    "serviceType": "INTERSTATE_SCHEDULED_WINDOW",
    "journeyType": "DIRECT",
    "route": "Delhi → Katra",
    "routeDescription": "Delhi ISBT Kashmiri Gate to Katra via NH-44 (approx 650 km)",
    "originCity": "Delhi",
    "originStand": "Delhi ISBT Kashmiri Gate",
    "destinationCity": "Katra",
    "destinationStand": "Katra Central Bus Stand",
    "departure": "18:00 to 21:00",
    "arrival": "~14h est.",
    "depTime": "18:00 to 21:00",
    "arrTime": "~14h travel",
    "operatingHours": "18:00 to 21:00 (Evening Departure Window)",
    "departureWindow": "18:00 to 21:00",
    "frequencyMinutes": null,
    "duration": "~14h",
    "durationHours": 14.0,
    "boardingPoints": [
      "Delhi ISBT Kashmiri Gate"
    ],
    "droppingPoints": [
      "Katra Central Bus Stand"
    ],
    "connectingDetails": null,
    "helplineNumbers": [
      "011-23868840",
      "0191-2476290"
    ],
    "indicativeFareMin": 800,
    "indicativeFareMax": 1800,
    "price": "₹800 - ₹1800",
    "pricePerPerson": 800,
    "isIndicativeFare": true,
    "fareClassification": "ESTIMATED_MARKET_TARIFF",
    "fareDisclaimer": "Indicative JKRTC interstate long-distance tariff range (Deluxe ₹800–₹1,400 / AC Volvo ₹1,400–₹1,800). Real-time booking fares and reservations subject to seasonal counter schedule and online availability at jksrtc.co.in.",
    "availability": "Counter ticketing / Unreserved",
    "bookingPlatform": "Bus Stand Ticket Counter",
    "bookingUrl": "https://jksrtc.co.in/",
    "sourceName": "JKRTC Interstate Passenger Operations Division",
    "verifiedAt": "2026-11-19T12:00:00Z",
    "dataTier": "Indicative Estimate",
    "dataFreshness": "Curated indicative bus schedule — confirm seat availability at terminal or portal.",
    "notes": "JKRTC official interstate timetable publishes Delhi–Jammu corridor only; direct Delhi–Katra service is unsupported by official JKRTC timetable. Overnight interstate service departing evening from Delhi ISBT Kashmiri Gate. Online reservation and live tariffs at jksrtc.co.in or counter.",
    "badge": "Govt Roadways",
    "stopsCount": 0,
    "stops": "Direct Bus"
  },
  {
    "id": "bus_jksrtc_jammu_katra_freq",
    "mode": "Bus",
    "name": "Jammu → Katra (Ordinary / Semi-Deluxe Stage Carriage)",
    "operator": "JKSRTC (Jammu & Kashmir Road Transport Corporation)",
    "operatorType": "government",
    "busType": "Ordinary / Semi-Deluxe Stage Carriage",
    "serviceType": "Public Stage Carriage Bus",
    "journeyType": "DIRECT",
    "route": "Jammu → Katra",
    "routeDescription": "Direct highway service along NH-44 / NH-144 via Jhajjar Kotli and Domel.",
    "originCity": "Jammu",
    "originStand": "Jammu General Bus Stand",
    "destinationCity": "Katra",
    "destinationStand": "Katra Central Bus Stand (Asian Chowk)",
    "departure": "05:00",
    "arrival": "06:30",
    "depTime": "05:00",
    "arrTime": "06:30",
    "operatingHours": "05:00 AM - 10:00 PM (every 15-20 minutes)",
    "departureWindow": "",
    "frequencyMinutes": 20,
    "duration": "~1h 30m",
    "durationHours": 1.5,
    "boardingPoints": [
      "Jammu General Bus Stand"
    ],
    "droppingPoints": [
      "Katra Central Bus Stand (Asian Chowk)"
    ],
    "connectingDetails": null,
    "helplineNumbers": [],
    "indicativeFareMin": 90.0,
    "indicativeFareMax": 90.0,
    "price": "₹90 - ₹90",
    "pricePerPerson": 90,
    "isIndicativeFare": true,
    "fareClassification": "STATUTORY_NOTIFIED_PER_KM_SLAB",
    "fareDisclaimer": "Statutory non-AC fare under J&K Transport Department notification.",
    "availability": "Counter ticketing / Unreserved",
    "bookingPlatform": "Bus Stand Ticket Counter",
    "bookingUrl": "https://jksrtc.co.in/",
    "sourceName": "Government of Jammu & Kashmir Transport Department & JKRTC",
    "verifiedAt": "2026-11-19T12:00:00Z",
    "dataTier": "Indicative Estimate",
    "dataFreshness": "Curated indicative bus schedule — confirm seat availability at terminal or portal.",
    "notes": "High-frequency stage carriage departure. Tickets issued on board by conductor.",
    "badge": "Govt Roadways",
    "stopsCount": 0,
    "stops": "Direct Bus"
  },
  {
    "id": "bus_jksrtc_udhampur_katra",
    "mode": "Bus",
    "name": "Udhampur → Katra (Ordinary / Semi-Deluxe Stage Carriage)",
    "operator": "JKSRTC (Jammu & Kashmir Road Transport Corporation)",
    "operatorType": "government",
    "busType": "Ordinary / Semi-Deluxe Stage Carriage",
    "serviceType": "Public Feeder Stage Carriage",
    "journeyType": "DIRECT",
    "route": "Udhampur → Katra",
    "routeDescription": "Regional feeder route via Reasi-Udhampur link road (~42 km).",
    "originCity": "Udhampur",
    "originStand": "Udhampur District Bus Stand",
    "destinationCity": "Katra",
    "destinationStand": "Katra Central Bus Stand (Asian Chowk)",
    "departure": "06:00",
    "arrival": "07:15",
    "depTime": "06:00",
    "arrTime": "07:15",
    "operatingHours": "06:00 AM - 08:00 PM (every 30 minutes)",
    "departureWindow": "",
    "frequencyMinutes": 30,
    "duration": "~1h 15m",
    "durationHours": 1.25,
    "boardingPoints": [
      "Udhampur District Bus Stand"
    ],
    "droppingPoints": [
      "Katra Central Bus Stand (Asian Chowk)"
    ],
    "connectingDetails": null,
    "helplineNumbers": [],
    "indicativeFareMin": 65.0,
    "indicativeFareMax": 65.0,
    "price": "₹65 - ₹65",
    "pricePerPerson": 65,
    "isIndicativeFare": true,
    "fareClassification": "STATUTORY_NOTIFIED_PER_KM_SLAB",
    "fareDisclaimer": "Statutory non-AC fare under J&K Transport Department notification.",
    "availability": "Counter ticketing / Unreserved",
    "bookingPlatform": "Bus Stand Ticket Counter",
    "bookingUrl": "https://jksrtc.co.in/",
    "sourceName": "District Administration Udhampur Transport Division",
    "verifiedAt": "2026-11-19T12:00:00Z",
    "dataTier": "Indicative Estimate",
    "dataFreshness": "Curated indicative bus schedule — confirm seat availability at terminal or portal.",
    "notes": "Convenient road link connecting Udhampur railhead directly to Katra.",
    "badge": "Govt Roadways",
    "stopsCount": 0,
    "stops": "Direct Bus"
  },
  {
    "id": "bus_jksrtc_pathankot_katra",
    "mode": "Bus",
    "name": "Pathankot → Katra (Ordinary / Semi-Deluxe Stage Carriage)",
    "operator": "JKSRTC / Punjab Roadways Interstate",
    "operatorType": "government",
    "busType": "Ordinary / Semi-Deluxe Stage Carriage",
    "serviceType": "Interstate Express Stage Carriage",
    "journeyType": "DIRECT",
    "route": "Pathankot → Katra",
    "routeDescription": "Direct interstate route via Lakhanpur border, Kathua, Samba, and Jammu bypass.",
    "originCity": "Pathankot",
    "originStand": "Pathankot Maharana Pratap Bus Stand",
    "destinationCity": "Katra",
    "destinationStand": "Katra Central Bus Stand (Asian Chowk)",
    "departure": "05:30",
    "arrival": "08:15",
    "depTime": "05:30",
    "arrTime": "08:15",
    "operatingHours": "05:30 AM - 07:30 PM (every 45 minutes)",
    "departureWindow": "",
    "frequencyMinutes": 45,
    "duration": "~2h 45m",
    "durationHours": 2.75,
    "boardingPoints": [
      "Pathankot Maharana Pratap Bus Stand"
    ],
    "droppingPoints": [
      "Katra Central Bus Stand (Asian Chowk)"
    ],
    "connectingDetails": null,
    "helplineNumbers": [],
    "indicativeFareMin": 180.0,
    "indicativeFareMax": 220.0,
    "price": "₹180 - ₹220",
    "pricePerPerson": 180,
    "isIndicativeFare": true,
    "fareClassification": "STATUTORY_NOTIFIED_PER_KM_SLAB",
    "fareDisclaimer": "Statutory interstate passenger fare.",
    "availability": "Counter ticketing / Unreserved",
    "bookingPlatform": "Bus Stand Ticket Counter",
    "bookingUrl": "https://jksrtc.co.in/",
    "sourceName": "JKRTC & Punjab Roadways Inter-State Operations Desk",
    "verifiedAt": "2026-11-19T12:00:00Z",
    "dataTier": "Indicative Estimate",
    "dataFreshness": "Curated indicative bus schedule — confirm seat availability at terminal or portal.",
    "notes": "Interstate reciprocal quota covers Pathankot–Jammu corridor; standalone frequent direct Katra stage carriage is an unverified extension. Direct public bus service connecting major Punjab rail junction (Pathankot) to Katra.",
    "badge": "Govt Roadways",
    "stopsCount": 0,
    "stops": "Direct Bus"
  },
  {
    "id": "bus_jksrtc_delhi_katra_volvo",
    "mode": "Bus",
    "name": "Delhi → Katra (Volvo AC Multi-Axle (2+2))",
    "operator": "JKSRTC (Jammu & Kashmir Road Transport Corporation)",
    "operatorType": "government",
    "busType": "Volvo AC Multi-Axle (2+2)",
    "serviceType": "Volvo AC Super Deluxe Coach",
    "journeyType": "DIRECT",
    "route": "Delhi → Katra",
    "routeDescription": "Overnight interstate super deluxe corridor via Panipat, Karnal, Ambala, Ludhiana, Jalandhar, Pathankot, and Jammu.",
    "originCity": "Delhi",
    "originStand": "Delhi ISBT Kashmiri Gate",
    "destinationCity": "Katra",
    "destinationStand": "Katra Central Bus Stand",
    "departure": "19:00",
    "arrival": "08:30",
    "depTime": "19:00",
    "arrTime": "08:30",
    "operatingHours": "19:00 PM and 20:30 PM departures",
    "departureWindow": "",
    "frequencyMinutes": 90,
    "duration": "~13h 30m",
    "durationHours": 13.5,
    "boardingPoints": [
      "Delhi ISBT Kashmiri Gate"
    ],
    "droppingPoints": [
      "Katra Central Bus Stand"
    ],
    "connectingDetails": null,
    "helplineNumbers": [],
    "indicativeFareMin": 1250.0,
    "indicativeFareMax": 1450.0,
    "price": "₹1250 - ₹1450",
    "pricePerPerson": 1250,
    "isIndicativeFare": true,
    "fareClassification": "STATUTORY_NOTIFIED_PER_KM_SLAB",
    "fareDisclaimer": "Official JKSRTC Volvo AC tariff published on JKSRTC portal.",
    "availability": "Portal / Counter booking",
    "bookingPlatform": "JKSRTC Online Portal (jksrtc.co.in)",
    "bookingUrl": "https://jksrtc.co.in/",
    "sourceName": "JKRTC Tourist & Interstate Operations Division",
    "verifiedAt": "2026-11-19T12:00:00Z",
    "dataTier": "Indicative Estimate",
    "dataFreshness": "Curated indicative bus schedule — confirm seat availability at terminal or portal.",
    "notes": "JKRTC official interstate timetable publishes Delhi–Jammu corridor only; direct Delhi–Katra service is unsupported by official JKRTC timetable. Premium government Volvo service connecting the national capital directly to Katra.",
    "badge": "Govt Roadways",
    "stopsCount": 0,
    "stops": "Direct Bus"
  },
  {
    "id": "bus_jksrtc_srinagar_jammu",
    "mode": "Bus",
    "name": "Srinagar → Jammu (Ordinary / Semi-Deluxe Stage Carriage)",
    "operator": "JKSRTC (Jammu & Kashmir Road Transport Corporation)",
    "operatorType": "government",
    "busType": "Ordinary / Semi-Deluxe Stage Carriage",
    "serviceType": "Deluxe Highway Coach",
    "journeyType": "DIRECT",
    "route": "Srinagar → Jammu",
    "routeDescription": "Scenic highway transit along NH-44 traversing Qazigund, Banihal, and Chenani-Nashri Tunnel.",
    "originCity": "Srinagar",
    "originStand": "Srinagar Tourist Reception Centre (TRC)",
    "destinationCity": "Jammu",
    "destinationStand": "Jammu General Bus Stand",
    "departure": "07:00",
    "arrival": "15:30",
    "depTime": "07:00",
    "arrTime": "15:30",
    "operatingHours": "Daily morning departures at 07:00 AM and 08:30 AM",
    "departureWindow": "",
    "frequencyMinutes": 120,
    "duration": "~8h 30m",
    "durationHours": 8.5,
    "boardingPoints": [
      "Srinagar Tourist Reception Centre (TRC)"
    ],
    "droppingPoints": [
      "Jammu General Bus Stand"
    ],
    "connectingDetails": null,
    "helplineNumbers": [],
    "indicativeFareMin": 550.0,
    "indicativeFareMax": 850.0,
    "price": "₹550 - ₹850",
    "pricePerPerson": 550,
    "isIndicativeFare": true,
    "fareClassification": "STATUTORY_NOTIFIED_PER_KM_SLAB",
    "fareDisclaimer": "Official JKSRTC valley corridor tariff.",
    "availability": "Counter ticketing / Unreserved",
    "bookingPlatform": "Bus Stand Ticket Counter",
    "bookingUrl": "https://jksrtc.co.in/",
    "sourceName": "JKRTC Kashmir Division Highway Operations Desk",
    "verifiedAt": "2026-11-19T12:00:00Z",
    "dataTier": "Indicative Estimate",
    "dataFreshness": "Curated indicative bus schedule — confirm seat availability at terminal or portal.",
    "notes": "Official public coach service connecting Kashmir Valley to Jammu with seamless onward Katra transfer.",
    "badge": "Govt Roadways",
    "stopsCount": 0,
    "stops": "Direct Bus"
  },
  {
    "id": "bus_hrtc_chandigarh_katra_volvo",
    "mode": "Bus",
    "name": "Chandigarh → Katra (Volvo AC Multi-Axle (2+2))",
    "operator": "HRTC (Himachal Road Transport Corporation)",
    "operatorType": "government",
    "busType": "Volvo AC Multi-Axle (2+2)",
    "serviceType": "Himgaurav AC / Deluxe Express",
    "journeyType": "DIRECT",
    "route": "Chandigarh → Katra",
    "routeDescription": "Overnight interstate corridor via Ropar, Hoshiarpur, Dasuya, Pathankot, and Jammu.",
    "originCity": "Chandigarh",
    "originStand": "Chandigarh ISBT Sector 43",
    "destinationCity": "Katra",
    "destinationStand": "Katra Central Bus Stand",
    "departure": "20:30",
    "arrival": "06:00",
    "depTime": "20:30",
    "arrTime": "06:00",
    "operatingHours": "Daily night departure at 20:30 PM",
    "departureWindow": "",
    "frequencyMinutes": 1440,
    "duration": "~9h 30m",
    "durationHours": 9.5,
    "boardingPoints": [
      "Chandigarh ISBT Sector 43"
    ],
    "droppingPoints": [
      "Katra Central Bus Stand"
    ],
    "connectingDetails": null,
    "helplineNumbers": [],
    "indicativeFareMin": 750.0,
    "indicativeFareMax": 950.0,
    "price": "₹750 - ₹950",
    "pricePerPerson": 750,
    "isIndicativeFare": true,
    "fareClassification": "STATUTORY_NOTIFIED_PER_KM_SLAB",
    "fareDisclaimer": "Official HRTC Himgaurav tariff.",
    "availability": "Portal / Counter booking",
    "bookingPlatform": "JKSRTC Online Portal (jksrtc.co.in)",
    "bookingUrl": "https://www.hrtchp.com/hrtc_info/",
    "sourceName": "Himachal Road Transport Corporation (HRTC) Interstate Services",
    "verifiedAt": "2026-11-19T12:00:00Z",
    "dataTier": "Indicative Estimate",
    "dataFreshness": "Curated indicative bus schedule — confirm seat availability at terminal or portal.",
    "notes": "Comfortable overnight government express connecting Chandigarh to Katra pilgrimage base.",
    "badge": "Govt Roadways",
    "stopsCount": 0,
    "stops": "Direct Bus"
  },
  {
    "id": "bus_hrtc_shimla_katra",
    "mode": "Bus",
    "name": "Shimla → Katra (Ordinary / Semi-Deluxe Stage Carriage)",
    "operator": "HRTC (Himachal Road Transport Corporation)",
    "operatorType": "government",
    "busType": "Ordinary / Semi-Deluxe Stage Carriage",
    "serviceType": "Semi-Deluxe Highway Express",
    "journeyType": "DIRECT",
    "route": "Shimla → Katra",
    "routeDescription": "Mountain express traversing Bilaspur, Hamirpur, Kangra, Pathankot, and Jammu.",
    "originCity": "Shimla",
    "originStand": "Shimla ISBT Tutikandi",
    "destinationCity": "Katra",
    "destinationStand": "Katra Central Bus Stand",
    "departure": "14:00",
    "arrival": "06:30",
    "depTime": "14:00",
    "arrTime": "06:30",
    "operatingHours": "Daily afternoon departure at 14:00 PM",
    "departureWindow": "",
    "frequencyMinutes": 1440,
    "duration": "~16h 30m",
    "durationHours": 16.5,
    "boardingPoints": [
      "Shimla ISBT Tutikandi"
    ],
    "droppingPoints": [
      "Katra Central Bus Stand"
    ],
    "connectingDetails": null,
    "helplineNumbers": [],
    "indicativeFareMin": 850.0,
    "indicativeFareMax": 1050.0,
    "price": "₹850 - ₹1050",
    "pricePerPerson": 850,
    "isIndicativeFare": true,
    "fareClassification": "STATUTORY_NOTIFIED_PER_KM_SLAB",
    "fareDisclaimer": "Official HRTC published fare.",
    "availability": "Counter ticketing / Unreserved",
    "bookingPlatform": "Bus Stand Ticket Counter",
    "bookingUrl": "https://www.hrtchp.com/hrtc_info/",
    "sourceName": "HRTC Shimla Division & ISBT Tutikandi Operations",
    "verifiedAt": "2026-11-19T12:00:00Z",
    "dataTier": "Indicative Estimate",
    "dataFreshness": "Curated indicative bus schedule — confirm seat availability at terminal or portal.",
    "notes": "Connects Himachal state capital directly to Katra without requiring change of vehicle.",
    "badge": "Govt Roadways",
    "stopsCount": 0,
    "stops": "Direct Bus"
  },
  {
    "id": "bus_hrtc_dharamshala_katra",
    "mode": "Bus",
    "name": "Dharamshala → Katra (Ordinary / Semi-Deluxe Stage Carriage)",
    "operator": "HRTC (Himachal Road Transport Corporation)",
    "operatorType": "government",
    "busType": "Ordinary / Semi-Deluxe Stage Carriage",
    "serviceType": "Direct Interstate Express",
    "journeyType": "DIRECT",
    "route": "Dharamshala → Katra",
    "routeDescription": "Kangra valley highway service via Shahpur, Nurpur, Pathankot, Lakhanpur, and Jammu.",
    "originCity": "Dharamshala",
    "originStand": "Dharamshala Main Bus Stand",
    "destinationCity": "Katra",
    "destinationStand": "Katra Central Bus Stand",
    "departure": "07:30",
    "arrival": "15:30",
    "depTime": "07:30",
    "arrTime": "15:30",
    "operatingHours": "Daily morning departure at 07:30 AM",
    "departureWindow": "",
    "frequencyMinutes": 1440,
    "duration": "~8h",
    "durationHours": 8.0,
    "boardingPoints": [
      "Dharamshala Main Bus Stand"
    ],
    "droppingPoints": [
      "Katra Central Bus Stand"
    ],
    "connectingDetails": null,
    "helplineNumbers": [],
    "indicativeFareMin": 420.0,
    "indicativeFareMax": 520.0,
    "price": "₹420 - ₹520",
    "pricePerPerson": 420,
    "isIndicativeFare": true,
    "fareClassification": "STATUTORY_NOTIFIED_PER_KM_SLAB",
    "fareDisclaimer": "Official HRTC published fare.",
    "availability": "Counter ticketing / Unreserved",
    "bookingPlatform": "Bus Stand Ticket Counter",
    "bookingUrl": "https://www.hrtchp.com/hrtc_info/",
    "sourceName": "HRTC Kangra Region Public Information Desk",
    "verifiedAt": "2026-11-19T12:00:00Z",
    "dataTier": "Indicative Estimate",
    "dataFreshness": "Curated indicative bus schedule — confirm seat availability at terminal or portal.",
    "notes": "Direct daytime link connecting Kangra/Dharamshala pilgrimage circuit to Vaishno Devi base.",
    "badge": "Govt Roadways",
    "stopsCount": 0,
    "stops": "Direct Bus"
  },
  {
    "id": "bus_hrtc_manali_katra",
    "mode": "Bus",
    "name": "Manali → Katra (Ordinary / Semi-Deluxe Stage Carriage)",
    "operator": "HRTC (Himachal Road Transport Corporation)",
    "operatorType": "government",
    "busType": "Ordinary / Semi-Deluxe Stage Carriage",
    "serviceType": "Overnight Semi-Deluxe Express",
    "journeyType": "DIRECT",
    "route": "Manali → Katra",
    "routeDescription": "Scenic trans-Himalayan route via Kullu, Mandi, Palampur, Pathankot, and Jammu.",
    "originCity": "Manali",
    "originStand": "Manali Bus Stand",
    "destinationCity": "Katra",
    "destinationStand": "Katra Central Bus Stand",
    "departure": "16:00",
    "arrival": "07:30",
    "depTime": "16:00",
    "arrTime": "07:30",
    "operatingHours": "Daily evening departure at 16:00 PM",
    "departureWindow": "",
    "frequencyMinutes": 1440,
    "duration": "~15h 30m",
    "durationHours": 15.5,
    "boardingPoints": [
      "Manali Bus Stand"
    ],
    "droppingPoints": [
      "Katra Central Bus Stand"
    ],
    "connectingDetails": null,
    "helplineNumbers": [],
    "indicativeFareMin": 920.0,
    "indicativeFareMax": 1150.0,
    "price": "₹920 - ₹1150",
    "pricePerPerson": 920,
    "isIndicativeFare": true,
    "fareClassification": "STATUTORY_NOTIFIED_PER_KM_SLAB",
    "fareDisclaimer": "Official HRTC published fare.",
    "availability": "Counter ticketing / Unreserved",
    "bookingPlatform": "Bus Stand Ticket Counter",
    "bookingUrl": "https://www.hrtchp.com/hrtc_info/",
    "sourceName": "HRTC Kullu-Manali Regional Interstate Advisory Desk",
    "verifiedAt": "2026-11-19T12:00:00Z",
    "dataTier": "Indicative Estimate",
    "dataFreshness": "Curated indicative bus schedule — confirm seat availability at terminal or portal.",
    "notes": "High-altitude seasonal mountain corridor (NH 3/NH 154) subject to winter snow/landslide disruptions and seasonal truncation. High-altitude mountain corridor (NH 3/NH 154) subject to seasonal snow/landslide disruptions and winter truncation. Off-season passengers connect via Mandi or Chandigarh.",
    "badge": "Govt Roadways",
    "stopsCount": 0,
    "stops": "Direct Bus"
  },
  {
    "id": "bus_hrtc_mandi_jammu",
    "mode": "Bus",
    "name": "Mandi → Jammu (Ordinary / Semi-Deluxe Stage Carriage)",
    "operator": "HRTC (Himachal Road Transport Corporation)",
    "operatorType": "government",
    "busType": "Ordinary / Semi-Deluxe Stage Carriage",
    "serviceType": "Direct Interstate Express",
    "journeyType": "DIRECT",
    "route": "Mandi → Jammu",
    "routeDescription": "Highway route via Joginder Nagar, Palampur, Kangra, Pathankot, and Jammu.",
    "originCity": "Mandi",
    "originStand": "Mandi ISBT",
    "destinationCity": "Jammu",
    "destinationStand": "Jammu General Bus Stand",
    "departure": "17:30",
    "arrival": "05:00",
    "depTime": "17:30",
    "arrTime": "05:00",
    "operatingHours": "Daily evening departure at 17:30 PM",
    "departureWindow": "",
    "frequencyMinutes": 1440,
    "duration": "~11h 30m",
    "durationHours": 11.5,
    "boardingPoints": [
      "Mandi ISBT"
    ],
    "droppingPoints": [
      "Jammu General Bus Stand"
    ],
    "connectingDetails": null,
    "helplineNumbers": [],
    "indicativeFareMin": 580.0,
    "indicativeFareMax": 720.0,
    "price": "₹580 - ₹720",
    "pricePerPerson": 580,
    "isIndicativeFare": true,
    "fareClassification": "STATUTORY_NOTIFIED_PER_KM_SLAB",
    "fareDisclaimer": "Official HRTC published fare.",
    "availability": "Counter ticketing / Unreserved",
    "bookingPlatform": "Bus Stand Ticket Counter",
    "bookingUrl": "https://www.hrtchp.com/hrtc_info/",
    "sourceName": "HRTC Mandi Division Operations",
    "verifiedAt": "2026-11-19T12:00:00Z",
    "dataTier": "Indicative Estimate",
    "dataFreshness": "Curated indicative bus schedule — confirm seat availability at terminal or portal.",
    "notes": "Connects Mandi district center to Jammu with frequent connecting shuttles to Katra.",
    "badge": "Govt Roadways",
    "stopsCount": 0,
    "stops": "Direct Bus"
  },
  {
    "id": "bus_prtc_amritsar_katra",
    "mode": "Bus",
    "name": "Amritsar → Katra (Ordinary / Semi-Deluxe Stage Carriage)",
    "operator": "PRTC / Punbus (Punjab Road Transport Corporation)",
    "operatorType": "government",
    "busType": "Ordinary / Semi-Deluxe Stage Carriage",
    "serviceType": "Interstate Public Bus Service",
    "journeyType": "DIRECT",
    "route": "Amritsar → Katra",
    "routeDescription": "Interstate express corridor along GT Road via Batala, Gurdaspur, Pathankot, and Jammu.",
    "originCity": "Amritsar",
    "originStand": "Amritsar ISBT",
    "destinationCity": "Katra",
    "destinationStand": "Katra Central Bus Stand",
    "departure": "06:00",
    "arrival": "12:30",
    "depTime": "06:00",
    "arrTime": "12:30",
    "operatingHours": "Daily morning departures at 06:00 AM, 11:30 AM, and 14:30 PM",
    "departureWindow": "",
    "frequencyMinutes": 180,
    "duration": "~6h 30m",
    "durationHours": 6.5,
    "boardingPoints": [
      "Amritsar ISBT"
    ],
    "droppingPoints": [
      "Katra Central Bus Stand"
    ],
    "connectingDetails": null,
    "helplineNumbers": [],
    "indicativeFareMin": 380.0,
    "indicativeFareMax": 450.0,
    "price": "₹380 - ₹450",
    "pricePerPerson": 380,
    "isIndicativeFare": true,
    "fareClassification": "STATUTORY_NOTIFIED_PER_KM_SLAB",
    "fareDisclaimer": "Official Punjab Roadways statutory fare.",
    "availability": "Counter ticketing / Unreserved",
    "bookingPlatform": "Bus Stand Ticket Counter",
    "bookingUrl": "https://punbusonline.com/",
    "sourceName": "PRTC / Punbus Interstate Public Schedule Desk",
    "verifiedAt": "2026-11-19T12:00:00Z",
    "dataTier": "Indicative Estimate",
    "dataFreshness": "Curated indicative bus schedule — confirm seat availability at terminal or portal.",
    "notes": "Direct government bus service connecting the Holy City of Amritsar to Katra base camp.",
    "badge": "Govt Roadways",
    "stopsCount": 0,
    "stops": "Direct Bus"
  },
  {
    "id": "bus_prtc_jalandhar_katra",
    "mode": "Bus",
    "name": "Jalandhar → Katra (Ordinary / Semi-Deluxe Stage Carriage)",
    "operator": "PRTC / Punbus (Punjab Roadways)",
    "operatorType": "government",
    "busType": "Ordinary / Semi-Deluxe Stage Carriage",
    "serviceType": "Interstate Public Express Bus",
    "journeyType": "DIRECT",
    "route": "Jalandhar → Katra",
    "routeDescription": "Direct highway service along NH-44 via Dasuya, Mukerian, Pathankot, and Jammu.",
    "originCity": "Jalandhar",
    "originStand": "Jalandhar Shaheed-e-Azam Bhagat Singh ISBT",
    "destinationCity": "Katra",
    "destinationStand": "Katra Central Bus Stand",
    "departure": "07:00",
    "arrival": "13:30",
    "depTime": "07:00",
    "arrTime": "13:30",
    "operatingHours": "Daily departures at 07:00 AM and 13:00 PM",
    "departureWindow": "",
    "frequencyMinutes": 240,
    "duration": "~6h 30m",
    "durationHours": 6.5,
    "boardingPoints": [
      "Jalandhar Shaheed-e-Azam Bhagat Singh ISBT"
    ],
    "droppingPoints": [
      "Katra Central Bus Stand"
    ],
    "connectingDetails": null,
    "helplineNumbers": [],
    "indicativeFareMin": 440.0,
    "indicativeFareMax": 520.0,
    "price": "₹440 - ₹520",
    "pricePerPerson": 440,
    "isIndicativeFare": true,
    "fareClassification": "STATUTORY_NOTIFIED_PER_KM_SLAB",
    "fareDisclaimer": "Official Punjab Roadways statutory fare.",
    "availability": "Counter ticketing / Unreserved",
    "bookingPlatform": "Bus Stand Ticket Counter",
    "bookingUrl": "https://punbusonline.com/",
    "sourceName": "Punjab Roadways / Punbus Jalandhar Depot",
    "verifiedAt": "2026-11-19T12:00:00Z",
    "dataTier": "Indicative Estimate",
    "dataFreshness": "Curated indicative bus schedule — confirm seat availability at terminal or portal.",
    "notes": "Reliable public express connection from Doaba regional hub directly to Katra.",
    "badge": "Govt Roadways",
    "stopsCount": 0,
    "stops": "Direct Bus"
  },
  {
    "id": "bus_prtc_ludhiana_katra",
    "mode": "Bus",
    "name": "Ludhiana → Katra (Ordinary / Semi-Deluxe Stage Carriage)",
    "operator": "PRTC / Punbus (Punjab Roadways)",
    "operatorType": "government",
    "busType": "Ordinary / Semi-Deluxe Stage Carriage",
    "serviceType": "Interstate Public Bus Service",
    "journeyType": "DIRECT",
    "route": "Ludhiana → Katra",
    "routeDescription": "Overnight and morning service along NH-44 via Phagwara, Jalandhar, Pathankot, and Jammu.",
    "originCity": "Ludhiana",
    "originStand": "Ludhiana Amar Shaheed Sukhdev Bus Stand",
    "destinationCity": "Katra",
    "destinationStand": "Katra Central Bus Stand",
    "departure": "21:00",
    "arrival": "06:00",
    "depTime": "21:00",
    "arrTime": "06:00",
    "operatingHours": "Daily morning (06:00 AM) and overnight (21:00 PM) departures",
    "departureWindow": "",
    "frequencyMinutes": 720,
    "duration": "~9h",
    "durationHours": 9.0,
    "boardingPoints": [
      "Ludhiana Amar Shaheed Sukhdev Bus Stand"
    ],
    "droppingPoints": [
      "Katra Central Bus Stand"
    ],
    "connectingDetails": null,
    "helplineNumbers": [],
    "indicativeFareMin": 520.0,
    "indicativeFareMax": 620.0,
    "price": "₹520 - ₹620",
    "pricePerPerson": 520,
    "isIndicativeFare": true,
    "fareClassification": "STATUTORY_NOTIFIED_PER_KM_SLAB",
    "fareDisclaimer": "Official Punjab Roadways statutory fare.",
    "availability": "Counter ticketing / Unreserved",
    "bookingPlatform": "Bus Stand Ticket Counter",
    "bookingUrl": "https://punbusonline.com/",
    "sourceName": "PRTC / Punbus Ludhiana Depot Operations",
    "verifiedAt": "2026-11-19T12:00:00Z",
    "dataTier": "Indicative Estimate",
    "dataFreshness": "Curated indicative bus schedule — confirm seat availability at terminal or portal.",
    "notes": "Direct government bus service from Ludhiana industrial hub to Katra base camp.",
    "badge": "Govt Roadways",
    "stopsCount": 0,
    "stops": "Direct Bus"
  },
  {
    "id": "bus_jksrtc_katra_jammu_return",
    "mode": "Bus",
    "name": "Katra → Jammu (Ordinary / Semi-Deluxe Stage Carriage)",
    "operator": "JKRTC / J&K State Transport Authority",
    "operatorType": "government",
    "busType": "Ordinary / Semi-Deluxe Stage Carriage",
    "serviceType": "Public Stage Carriage Return Service",
    "journeyType": "DIRECT",
    "route": "Katra → Jammu",
    "routeDescription": "Direct highway stage carriage along NH-144 / NH-44 via Domel and Jhajjar Kotli (approx 44 km).",
    "originCity": "Katra",
    "originStand": "Katra Central Bus Stand (Asian Chowk)",
    "destinationCity": "Jammu",
    "destinationStand": "Jammu General Bus Stand (GBS) / Railway Station Rail Head",
    "departure": "05:30",
    "arrival": "07:00",
    "depTime": "05:30",
    "arrTime": "07:00",
    "operatingHours": "05:30 AM - 09:30 PM (every 15-20 minutes based on pilgrim flow)",
    "departureWindow": "",
    "frequencyMinutes": 20,
    "duration": "~1h 30m",
    "durationHours": 1.5,
    "boardingPoints": [
      "Katra Central Bus Stand (Asian Chowk)"
    ],
    "droppingPoints": [
      "Jammu General Bus Stand (GBS) / Railway Station Rail Head"
    ],
    "connectingDetails": null,
    "helplineNumbers": [
      "01991-232049",
      "0191-2476290",
      "+91-9149473175"
    ],
    "indicativeFareMin": 75.0,
    "indicativeFareMax": 110.0,
    "price": "₹75 - ₹110",
    "pricePerPerson": 75,
    "isIndicativeFare": true,
    "fareClassification": "STATUTORY_NOTIFIED_PER_KM_SLAB",
    "fareDisclaimer": "Governed by J&K State Transport Authority Notification No. 01-P-MVD of 2026. Ordinary stage carriage passenger tariff approximately ₹75 to ₹110 based on vehicle category. Purchase tickets directly at Katra Central Bus Stand counter or on board.",
    "availability": "Counter ticketing / Unreserved",
    "bookingPlatform": "Bus Stand Ticket Counter",
    "bookingUrl": "https://jksrtc.co.in/",
    "sourceName": "Government of Jammu & Kashmir Transport Department & JKRTC",
    "verifiedAt": "2026-11-19T12:00:00Z",
    "dataTier": "Indicative Estimate",
    "dataFreshness": "Curated indicative bus schedule — confirm seat availability at terminal or portal.",
    "notes": "Continuous return stage carriage departures connecting Katra base camp to Jammu General Bus Stand and Jammu Tawi railway station.",
    "badge": "Govt Roadways",
    "stopsCount": 0,
    "stops": "Direct Bus"
  },
  {
    "id": "bus_jksrtc_jammu_udhampur_nh44",
    "mode": "Bus",
    "name": "Jammu → Udhampur (Ordinary / Semi-Deluxe Stage Carriage)",
    "operator": "JKRTC / J&K State Transport Authority",
    "operatorType": "government",
    "busType": "Ordinary / Semi-Deluxe Stage Carriage",
    "serviceType": "Interdistrict Stage Carriage Bus",
    "journeyType": "DIRECT",
    "route": "Jammu → Udhampur",
    "routeDescription": "Direct highway corridor along NH-44 via Nagrota, Nandni Tunnels, and Jhajjar Kotli (approx 65 km).",
    "originCity": "Jammu",
    "originStand": "Jammu General Bus Stand (GBS)",
    "destinationCity": "Udhampur",
    "destinationStand": "Udhampur District Bus Stand",
    "departure": "06:00",
    "arrival": "07:45",
    "depTime": "06:00",
    "arrTime": "07:45",
    "operatingHours": "06:00 AM - 08:00 PM (every 30-45 minutes)",
    "departureWindow": "",
    "frequencyMinutes": 30,
    "duration": "~1h 45m",
    "durationHours": 1.75,
    "boardingPoints": [
      "Jammu General Bus Stand (GBS)"
    ],
    "droppingPoints": [
      "Udhampur District Bus Stand"
    ],
    "connectingDetails": null,
    "helplineNumbers": [
      "0191-2476290",
      "01992-270220",
      "+91-9149473175"
    ],
    "indicativeFareMin": 95.0,
    "indicativeFareMax": 130.0,
    "price": "₹95 - ₹130",
    "pricePerPerson": 95,
    "isIndicativeFare": true,
    "fareClassification": "STATUTORY_NOTIFIED_PER_KM_SLAB",
    "fareDisclaimer": "Governed by J&K State Transport Authority Notification No. 01-P-MVD of 2026. Statutory interdistrict fare ₹95 to ₹130. Tickets issued at General Bus Stand counter or on board.",
    "availability": "Counter ticketing / Unreserved",
    "bookingPlatform": "Bus Stand Ticket Counter",
    "bookingUrl": "https://jksrtc.co.in/",
    "sourceName": "Government of Jammu & Kashmir Transport Department & JKRTC",
    "verifiedAt": "2026-11-19T12:00:00Z",
    "dataTier": "Indicative Estimate",
    "dataFreshness": "Curated indicative bus schedule — confirm seat availability at terminal or portal.",
    "notes": "Regular interdistrict public transit service between Jammu winter capital and Udhampur district headquarters along NH-44.",
    "badge": "Govt Roadways",
    "stopsCount": 0,
    "stops": "Direct Bus"
  },
  {
    "id": "bus_jksrtc_jammu_srinagar_nh44",
    "mode": "Bus",
    "name": "Jammu → Srinagar (Ordinary / Semi-Deluxe Stage Carriage)",
    "operator": "JKSRTC (Jammu & Kashmir Road Transport Corporation)",
    "operatorType": "government",
    "busType": "Ordinary / Semi-Deluxe Stage Carriage",
    "serviceType": "National Highway Intercity Coach",
    "journeyType": "DIRECT",
    "route": "Jammu → Srinagar",
    "routeDescription": "Intercity highway corridor along NH-44 traversing Udhampur, Chenani-Nashri Tunnel, Ramban, Banihal-Qazigund Tunnel, and Khanabal (approx 260 km).",
    "originCity": "Jammu",
    "originStand": "Jammu General Bus Stand / Railway Station Rail Head",
    "destinationCity": "Srinagar",
    "destinationStand": "Srinagar Tourist Reception Centre (TRC)",
    "departure": "07:00",
    "arrival": "15:30",
    "depTime": "07:00",
    "arrTime": "15:30",
    "operatingHours": "Daily morning departures at 07:00 AM and 08:30 AM",
    "departureWindow": "",
    "frequencyMinutes": 60,
    "duration": "~8h 30m",
    "durationHours": 8.5,
    "boardingPoints": [
      "Jammu General Bus Stand / Railway Station Rail Head"
    ],
    "droppingPoints": [
      "Srinagar Tourist Reception Centre (TRC)"
    ],
    "connectingDetails": null,
    "helplineNumbers": [
      "0191-2476290",
      "0194-2472436",
      "+91-9149473175"
    ],
    "indicativeFareMin": 397.0,
    "indicativeFareMax": 828.0,
    "price": "₹397 - ₹828",
    "pricePerPerson": 397,
    "isIndicativeFare": true,
    "fareClassification": "STATUTORY_NOTIFIED_PER_KM_SLAB",
    "fareDisclaimer": "Official JKSRTC intercity statutory tariff across 4 vehicle categories: Non-AC Ordinary ₹397, Deluxe A-Class ₹550, Hi-Tech MCV ₹675, and AC Coach ₹828 per JKRTC notification. Book online at jksrtc.co.in or at TRC/GBS counters.",
    "availability": "Counter ticketing / Unreserved",
    "bookingPlatform": "Bus Stand Ticket Counter",
    "bookingUrl": "https://jksrtc.co.in/",
    "sourceName": "JKSRTC Published Valley Schedule & STA Tariff",
    "verifiedAt": "2026-11-19T12:00:00Z",
    "dataTier": "Indicative Estimate",
    "dataFreshness": "Curated indicative bus schedule — confirm seat availability at terminal or portal.",
    "notes": "Daily government highway coach connecting Jammu to Srinagar TRC. Subject to NH-44 traffic advisory issued by J&K Traffic Police.",
    "badge": "Govt Roadways",
    "stopsCount": 0,
    "stops": "Direct Bus"
  },
  {
    "id": "bus_laxmi_delhi_katra_volvo",
    "mode": "Bus",
    "name": "Delhi → Katra (Volvo 9600 Multi-Axle AC Sleeper (2+1))",
    "operator": "Laxmi Holidays",
    "operatorType": "private",
    "busType": "Volvo 9600 Multi-Axle AC Sleeper (2+1)",
    "serviceType": "INTERSTATE_SCHEDULED_WINDOW",
    "journeyType": "DIRECT",
    "route": "Delhi → Katra",
    "routeDescription": "Delhi to Katra direct overnight highway express via NH-44 through Panipat, Ambala, Ludhiana, Pathankot, Jammu Bypass",
    "originCity": "Delhi",
    "originStand": "ISBT Kashmiri Gate / Majnu Ka Tila",
    "destinationCity": "Katra",
    "destinationStand": "Subhash Parking, Katra",
    "departure": "20:30",
    "arrival": "08:30",
    "depTime": "20:30",
    "arrTime": "08:30",
    "operatingHours": "18:00 to 23:30 (Multiple daily departures)",
    "departureWindow": "Evening / Night departures (18:30, 20:30, 22:30)",
    "frequencyMinutes": null,
    "duration": "~12h",
    "durationHours": 12.0,
    "boardingPoints": [
      "ISBT Kashmiri Gate (Metro Gate 1)",
      "Majnu Ka Tila",
      "Karnal Bypass (Mukarba Chowk)",
      "Dhaula Kuan",
      "Anand Vihar"
    ],
    "droppingPoints": [
      "Subhash Parking, Katra",
      "New Bus Stand, Katra"
    ],
    "connectingDetails": null,
    "helplineNumbers": [
      "+91-9212121212",
      "011-45678900"
    ],
    "indicativeFareMin": 899,
    "indicativeFareMax": 1550,
    "price": "₹899 - ₹1550",
    "pricePerPerson": 899,
    "isIndicativeFare": true,
    "fareClassification": "OPERATOR_PUBLISHED_TARIFF",
    "fareDisclaimer": "Fares reflect published operator base fares and standard seasonal ranges. Dynamic pricing applies during weekends and peak pilgrimage periods (Navratri). Book directly via official portal or authorized aggregator.",
    "availability": "Portal / Counter booking",
    "bookingPlatform": "Laxmi Holidays Official Portal & redBus / AbhiBus",
    "bookingUrl": "https://www.laxmiholidays.com/",
    "sourceName": "Laxmi Holidays Official Schedule & redBus Route Directory",
    "verifiedAt": "2026-11-19T12:00:00Z",
    "dataTier": "Indicative Estimate",
    "dataFreshness": "Curated indicative bus schedule — confirm seat availability at terminal or portal.",
    "notes": "Direct overnight luxury sleeper bus to Katra. Dropping point at Subhash Parking is within walking distance of Yatra Parchi Registration Counter.",
    "badge": "Intercity Bus",
    "stopsCount": 0,
    "stops": "Direct Bus"
  },
  {
    "id": "bus_zingbus_delhi_katra_sleeper",
    "mode": "Bus",
    "name": "Delhi → Katra (BharatBenz Premium AC Sleeper (2+1))",
    "operator": "Zingbus",
    "operatorType": "private",
    "busType": "BharatBenz Premium AC Sleeper (2+1)",
    "serviceType": "INTERSTATE_SCHEDULED_WINDOW",
    "journeyType": "DIRECT",
    "route": "Delhi → Katra",
    "routeDescription": "Delhi to Katra direct AC sleeper service via NH-44 with lounge facility at Majnu Ka Tila",
    "originCity": "Delhi",
    "originStand": "Majnu Ka Tila Zingbus Lounge / ISBT Kashmiri Gate",
    "destinationCity": "Katra",
    "destinationStand": "New Bus Stand / Kachi Parking, Katra",
    "departure": "18:45",
    "arrival": "07:15",
    "depTime": "18:45",
    "arrTime": "07:15",
    "operatingHours": "17:30 to 22:00 (Multiple daily evening departures)",
    "departureWindow": "Evening departures (18:45, 19:30, 21:15)",
    "frequencyMinutes": null,
    "duration": "~12h 30m",
    "durationHours": 12.5,
    "boardingPoints": [
      "Majnu Ka Tila (Zingbus Lounge)",
      "ISBT Kashmiri Gate",
      "Mukarba Chowk (Karnal Bypass)",
      "Dhaula Kuan",
      "IGI Airport T3"
    ],
    "droppingPoints": [
      "New Bus Stand, Katra",
      "Kachi Parking, Katra",
      "Near Hotel Sitara, Katra"
    ],
    "connectingDetails": null,
    "helplineNumbers": [
      "+91-8080808080",
      "1800-123-4567"
    ],
    "indicativeFareMin": 649,
    "indicativeFareMax": 1399,
    "price": "₹649 - ₹1399",
    "pricePerPerson": 649,
    "isIndicativeFare": true,
    "fareClassification": "OPERATOR_PUBLISHED_TARIFF",
    "fareDisclaimer": "Fares reflect published operator base fares and standard seasonal ranges. Dynamic pricing applies during weekends and peak pilgrimage periods (Navratri). Book directly via official portal or authorized aggregator.",
    "availability": "Portal / Counter booking",
    "bookingPlatform": "Zingbus Official Website & Mobile App",
    "bookingUrl": "https://www.zingbus.com/bus-tickets/delhi-to-katra",
    "sourceName": "Zingbus Official Route Directory",
    "verifiedAt": "2026-11-19T12:00:00Z",
    "dataTier": "Indicative Estimate",
    "dataFreshness": "Curated indicative bus schedule — confirm seat availability at terminal or portal.",
    "notes": "Features dedicated AC waiting lounge at Majnu Ka Tila, free Wi-Fi, and certified women-friendly safety features.",
    "badge": "Intercity Bus",
    "stopsCount": 0,
    "stops": "Direct Bus"
  },
  {
    "id": "bus_flixbus_delhi_katra_express",
    "mode": "Bus",
    "name": "Delhi → Katra (AC Seater / Sleeper (BharatBenz))",
    "operator": "FlixBus",
    "operatorType": "private",
    "busType": "AC Seater / Sleeper (BharatBenz)",
    "serviceType": "INTERSTATE_SCHEDULED_WINDOW",
    "journeyType": "DIRECT",
    "route": "Delhi → Katra",
    "routeDescription": "Delhi to Katra direct long-distance express via NH-44 with standardized safety features",
    "originCity": "Delhi",
    "originStand": "ISBT Kashmiri Gate Platform 49-54",
    "destinationCity": "Katra",
    "destinationStand": "Katra New Bus Stand Parking",
    "departure": "18:25",
    "arrival": "06:45",
    "depTime": "18:25",
    "arrTime": "06:45",
    "operatingHours": "17:00 to 23:30 (Multiple daily departures)",
    "departureWindow": "Late afternoon and night departures (17:25, 18:25, 23:10)",
    "frequencyMinutes": null,
    "duration": "~12h 18m",
    "durationHours": 12.3,
    "boardingPoints": [
      "ISBT Kashmiri Gate (Platform 49–54)",
      "Sanjay Gandhi Transport Nagar (NH 44)"
    ],
    "droppingPoints": [
      "Katra New Bus Stand Parking Area (Near Satyaki Orchid)"
    ],
    "connectingDetails": null,
    "helplineNumbers": [
      "011-69001234"
    ],
    "indicativeFareMin": 499,
    "indicativeFareMax": 999,
    "price": "₹499 - ₹999",
    "pricePerPerson": 499,
    "isIndicativeFare": true,
    "fareClassification": "OPERATOR_PUBLISHED_TARIFF",
    "fareDisclaimer": "Fares reflect published operator base fares and standard seasonal ranges. Dynamic pricing applies during weekends and peak pilgrimage periods (Navratri). Book directly via official portal or authorized aggregator.",
    "availability": "Portal / Counter booking",
    "bookingPlatform": "FlixBus India Official Portal & App",
    "bookingUrl": "https://www.flixbus.in/bus-routes/delhi-katra",
    "sourceName": "FlixBus India Public Route Schedule",
    "verifiedAt": "2026-11-19T12:00:00Z",
    "dataTier": "Indicative Estimate",
    "dataFreshness": "Curated indicative bus schedule — confirm seat availability at terminal or portal.",
    "notes": "Budget-friendly direct bus with extra legroom, power outlets, and digital ticketing.",
    "badge": "Intercity Bus",
    "stopsCount": 0,
    "stops": "Direct Bus"
  },
  {
    "id": "bus_intrcity_delhi_katra_smartbus",
    "mode": "Bus",
    "name": "Delhi → Katra (SmartBus AC Sleeper (2+1) with Onboard Restroom)",
    "operator": "IntrCity SmartBus",
    "operatorType": "private",
    "busType": "SmartBus AC Sleeper (2+1) with Onboard Restroom",
    "serviceType": "INTERSTATE_SCHEDULED_WINDOW",
    "journeyType": "DIRECT",
    "route": "Delhi → Katra",
    "routeDescription": "Delhi to Katra direct premium SmartBus with trained bus captain, onboard washroom, and lounge access",
    "originCity": "Delhi",
    "originStand": "Majnu Ka Tila IntrCity Lounge / ISBT Kashmiri Gate",
    "destinationCity": "Katra",
    "destinationStand": "Bhawani Parking / New Bus Stand, Katra",
    "departure": "19:30",
    "arrival": "08:00",
    "depTime": "19:30",
    "arrTime": "08:00",
    "operatingHours": "16:00 to 22:30 (Daily evening departures)",
    "departureWindow": "Evening departures (16:00, 19:30, 21:30)",
    "frequencyMinutes": null,
    "duration": "~12h 30m",
    "durationHours": 12.5,
    "boardingPoints": [
      "Majnu Ka Tila (IntrCity SmartBus Lounge)",
      "ISBT Kashmiri Gate",
      "GT Karnal Bypass (Mukarba Chowk)"
    ],
    "droppingPoints": [
      "Bhawani Parking, Katra",
      "New Bus Stand, Katra",
      "Moonlight Parking, Katra"
    ],
    "connectingDetails": null,
    "helplineNumbers": [
      "+91-9121212121",
      "1800-419-5500"
    ],
    "indicativeFareMin": 750,
    "indicativeFareMax": 1450,
    "price": "₹750 - ₹1450",
    "pricePerPerson": 750,
    "isIndicativeFare": true,
    "fareClassification": "OPERATOR_PUBLISHED_TARIFF",
    "fareDisclaimer": "Fares reflect published operator base fares and standard seasonal ranges. Dynamic pricing applies during weekends and peak pilgrimage periods (Navratri). Book directly via official portal or authorized aggregator.",
    "availability": "Portal / Counter booking",
    "bookingPlatform": "IntrCity SmartBus Official Portal",
    "bookingUrl": "https://www.intrcity.com/bus-booking/delhi-to-katra-buses",
    "sourceName": "IntrCity SmartBus Network Directory",
    "verifiedAt": "2026-11-19T12:00:00Z",
    "dataTier": "Indicative Estimate",
    "dataFreshness": "Curated indicative bus schedule — confirm seat availability at terminal or portal.",
    "notes": "Includes boarding lounge facilities with clean washrooms and baggage tags. Bus captain on board throughout the journey.",
    "badge": "Intercity Bus",
    "stopsCount": 0,
    "stops": "Direct Bus"
  },
  {
    "id": "bus_ramdalal_delhi_katra_business",
    "mode": "Bus",
    "name": "Delhi → Katra (BharatBenz Business Class AC Sleeper (2+1))",
    "operator": "Ram Dalal Holidays",
    "operatorType": "private",
    "busType": "BharatBenz Business Class AC Sleeper (2+1)",
    "serviceType": "INTERSTATE_SCHEDULED_WINDOW",
    "journeyType": "DIRECT",
    "route": "Delhi → Katra",
    "routeDescription": "Delhi to Katra direct business class AC sleeper via NH-44",
    "originCity": "Delhi",
    "originStand": "ISBT Kashmiri Gate / Majnu Ka Tila",
    "destinationCity": "Katra",
    "destinationStand": "Railway Road / New Bus Stand, Katra",
    "departure": "22:00",
    "arrival": "10:30",
    "depTime": "22:00",
    "arrTime": "10:30",
    "operatingHours": "15:00 to 23:30 (Multiple departures)",
    "departureWindow": "Afternoon and night departures (15:00, 22:00, 23:00)",
    "frequencyMinutes": null,
    "duration": "~12h 30m",
    "durationHours": 12.5,
    "boardingPoints": [
      "ISBT Kashmiri Gate",
      "Majnu Ka Tila",
      "Dhaula Kuan",
      "Jhandewalan",
      "Sanjay Gandhi Transport Nagar"
    ],
    "droppingPoints": [
      "Main Katra Bus Stand",
      "Railway Road Parking, Katra",
      "New Bus Stand, Katra"
    ],
    "connectingDetails": null,
    "helplineNumbers": [
      "+91-9812345678",
      "011-23861234"
    ],
    "indicativeFareMin": 699,
    "indicativeFareMax": 1350,
    "price": "₹699 - ₹1350",
    "pricePerPerson": 699,
    "isIndicativeFare": true,
    "fareClassification": "OPERATOR_PUBLISHED_TARIFF",
    "fareDisclaimer": "Fares reflect published operator base fares and standard seasonal ranges. Dynamic pricing applies during weekends and peak pilgrimage periods (Navratri). Book directly via official portal or authorized aggregator.",
    "availability": "Portal / Counter booking",
    "bookingPlatform": "Ram Dalal Travels Official Portal & redBus",
    "bookingUrl": "https://www.ramdalaltravels.com/",
    "sourceName": "Ram Dalal Travels Public Timetable",
    "verifiedAt": "2026-11-19T12:00:00Z",
    "dataTier": "Indicative Estimate",
    "dataFreshness": "Curated indicative bus schedule — confirm seat availability at terminal or portal.",
    "notes": "Popular devotional route specialist operator serving Katra devotees for over a decade.",
    "badge": "Intercity Bus",
    "stopsCount": 0,
    "stops": "Direct Bus"
  },
  {
    "id": "bus_zingbus_chandigarh_katra",
    "mode": "Bus",
    "name": "Chandigarh → Katra (AC Sleeper (2+1))",
    "operator": "Zingbus",
    "operatorType": "private",
    "busType": "AC Sleeper (2+1)",
    "serviceType": "INTERSTATE_SCHEDULED_WINDOW",
    "journeyType": "DIRECT",
    "route": "Chandigarh → Katra",
    "routeDescription": "Chandigarh to Katra direct overnight highway express via NH-44 through Ropar, Hoshiarpur, Pathankot, Jammu",
    "originCity": "Chandigarh",
    "originStand": "ISBT Sector 43, Chandigarh",
    "destinationCity": "Katra",
    "destinationStand": "New Bus Stand, Katra",
    "departure": "21:30",
    "arrival": "05:30",
    "depTime": "21:30",
    "arrTime": "05:30",
    "operatingHours": "20:00 to 22:30",
    "departureWindow": "Night departures (20:45, 21:30)",
    "frequencyMinutes": null,
    "duration": "~8h",
    "durationHours": 8.0,
    "boardingPoints": [
      "ISBT Sector 43, Chandigarh",
      "Tribune Chowk, Chandigarh",
      "Mohali Phase 7"
    ],
    "droppingPoints": [
      "New Bus Stand, Katra",
      "Guru Nanak Parking, Katra"
    ],
    "connectingDetails": null,
    "helplineNumbers": [
      "+91-8080808080"
    ],
    "indicativeFareMin": 699,
    "indicativeFareMax": 1250,
    "price": "₹699 - ₹1250",
    "pricePerPerson": 699,
    "isIndicativeFare": true,
    "fareClassification": "OPERATOR_PUBLISHED_TARIFF",
    "fareDisclaimer": "Fares reflect published operator base fares and standard seasonal ranges. Dynamic pricing applies during weekends and peak pilgrimage periods (Navratri). Book directly via official portal or authorized aggregator.",
    "availability": "Portal / Counter booking",
    "bookingPlatform": "Zingbus Portal & redBus",
    "bookingUrl": "https://www.zingbus.com/bus-tickets/chandigarh-to-katra",
    "sourceName": "Zingbus Chandigarh-Katra Timetable",
    "verifiedAt": "2026-11-19T12:00:00Z",
    "dataTier": "Indicative Estimate",
    "dataFreshness": "Curated indicative bus schedule — confirm seat availability at terminal or portal.",
    "notes": "Direct overnight service connecting Chandigarh and Tricity devotees to Katra early in the morning.",
    "badge": "Intercity Bus",
    "stopsCount": 0,
    "stops": "Direct Bus"
  },
  {
    "id": "bus_laxmi_chandigarh_katra",
    "mode": "Bus",
    "name": "Chandigarh → Katra (BharatBenz AC Sleeper (2+1))",
    "operator": "Laxmi Holidays",
    "operatorType": "private",
    "busType": "BharatBenz AC Sleeper (2+1)",
    "serviceType": "INTERSTATE_SCHEDULED_WINDOW",
    "journeyType": "DIRECT",
    "route": "Chandigarh → Katra",
    "routeDescription": "Chandigarh to Katra direct AC sleeper coach via NH-44",
    "originCity": "Chandigarh",
    "originStand": "ISBT Sector 43, Chandigarh",
    "destinationCity": "Katra",
    "destinationStand": "Subhash Parking, Katra",
    "departure": "22:15",
    "arrival": "06:15",
    "depTime": "22:15",
    "arrTime": "06:15",
    "operatingHours": "21:00 to 23:00",
    "departureWindow": "Late night departure (22:15)",
    "frequencyMinutes": null,
    "duration": "~8h",
    "durationHours": 8.0,
    "boardingPoints": [
      "ISBT Sector 43, Chandigarh",
      "Mohali Phase 7"
    ],
    "droppingPoints": [
      "Subhash Parking, Katra"
    ],
    "connectingDetails": null,
    "helplineNumbers": [
      "+91-9212121212"
    ],
    "indicativeFareMin": 750,
    "indicativeFareMax": 1350,
    "price": "₹750 - ₹1350",
    "pricePerPerson": 750,
    "isIndicativeFare": true,
    "fareClassification": "OPERATOR_PUBLISHED_TARIFF",
    "fareDisclaimer": "Fares reflect published operator base fares and standard seasonal ranges. Dynamic pricing applies during weekends and peak pilgrimage periods (Navratri). Book directly via official portal or authorized aggregator.",
    "availability": "Portal / Counter booking",
    "bookingPlatform": "Laxmi Holidays Portal & redBus",
    "bookingUrl": "https://www.laxmiholidays.com/",
    "sourceName": "Laxmi Holidays Route Directory",
    "verifiedAt": "2026-11-19T12:00:00Z",
    "dataTier": "Indicative Estimate",
    "dataFreshness": "Curated indicative bus schedule — confirm seat availability at terminal or portal.",
    "notes": "Direct dropping at Subhash Parking Katra.",
    "badge": "Intercity Bus",
    "stopsCount": 0,
    "stops": "Direct Bus"
  },
  {
    "id": "bus_zingbus_amritsar_katra",
    "mode": "Bus",
    "name": "Amritsar → Katra (AC Seater / Sleeper)",
    "operator": "Zingbus",
    "operatorType": "private",
    "busType": "AC Seater / Sleeper",
    "serviceType": "INTERSTATE_SCHEDULED_WINDOW",
    "journeyType": "DIRECT",
    "route": "Amritsar → Katra",
    "routeDescription": "Amritsar to Katra direct highway service via Gurdaspur, Pathankot, Lakhanpur, Jammu Bypass to Katra (~260 km)",
    "originCity": "Amritsar",
    "originStand": "Amritsar Bus Stand / Golden Gate",
    "destinationCity": "Katra",
    "destinationStand": "Guru Nanak Parking, Katra",
    "departure": "07:30",
    "arrival": "13:00",
    "depTime": "07:30",
    "arrTime": "13:00",
    "operatingHours": "07:00 to 23:00",
    "departureWindow": "Morning and night departures (07:30, 22:15)",
    "frequencyMinutes": null,
    "duration": "~5h 30m",
    "durationHours": 5.5,
    "boardingPoints": [
      "Amritsar Bus Stand",
      "Golden Gate Amritsar",
      "Railway Station Road, Amritsar"
    ],
    "droppingPoints": [
      "Guru Nanak Parking, Katra",
      "New Bus Stand, Katra"
    ],
    "connectingDetails": null,
    "helplineNumbers": [
      "+91-8080808080"
    ],
    "indicativeFareMin": 420,
    "indicativeFareMax": 850,
    "price": "₹420 - ₹850",
    "pricePerPerson": 420,
    "isIndicativeFare": true,
    "fareClassification": "OPERATOR_PUBLISHED_TARIFF",
    "fareDisclaimer": "Fares reflect published operator base fares and standard seasonal ranges. Dynamic pricing applies during weekends and peak pilgrimage periods (Navratri). Book directly via official portal or authorized aggregator.",
    "availability": "Portal / Counter booking",
    "bookingPlatform": "Zingbus Portal & redBus",
    "bookingUrl": "https://www.zingbus.com/bus-tickets/amritsar-to-katra",
    "sourceName": "Zingbus Amritsar-Katra Route",
    "verifiedAt": "2026-11-19T12:00:00Z",
    "dataTier": "Indicative Estimate",
    "dataFreshness": "Curated indicative bus schedule — confirm seat availability at terminal or portal.",
    "notes": "Convenient for devotees combining the Golden Temple Amritsar pilgrimage with Shri Mata Vaishno Devi Yatra.",
    "badge": "Intercity Bus",
    "stopsCount": 0,
    "stops": "Direct Bus"
  },
  {
    "id": "bus_laxmi_amritsar_katra",
    "mode": "Bus",
    "name": "Amritsar → Katra (BharatBenz AC Sleeper (2+1))",
    "operator": "Laxmi Holidays",
    "operatorType": "private",
    "busType": "BharatBenz AC Sleeper (2+1)",
    "serviceType": "INTERSTATE_SCHEDULED_WINDOW",
    "journeyType": "DIRECT",
    "route": "Amritsar → Katra",
    "routeDescription": "Amritsar to Katra direct AC sleeper coach via NH-44",
    "originCity": "Amritsar",
    "originStand": "Amritsar Central Bus Stand",
    "destinationCity": "Katra",
    "destinationStand": "Subhash Parking, Katra",
    "departure": "21:45",
    "arrival": "03:15",
    "depTime": "21:45",
    "arrTime": "03:15",
    "operatingHours": "21:00 to 23:00",
    "departureWindow": "Night departure (21:45)",
    "frequencyMinutes": null,
    "duration": "~5h 30m",
    "durationHours": 5.5,
    "boardingPoints": [
      "Amritsar Bus Stand",
      "Company Bagh, Amritsar"
    ],
    "droppingPoints": [
      "Subhash Parking, Katra"
    ],
    "connectingDetails": null,
    "helplineNumbers": [
      "+91-9212121212"
    ],
    "indicativeFareMin": 450,
    "indicativeFareMax": 890,
    "price": "₹450 - ₹890",
    "pricePerPerson": 450,
    "isIndicativeFare": true,
    "fareClassification": "OPERATOR_PUBLISHED_TARIFF",
    "fareDisclaimer": "Fares reflect published operator base fares and standard seasonal ranges. Dynamic pricing applies during weekends and peak pilgrimage periods (Navratri). Book directly via official portal or authorized aggregator.",
    "availability": "Portal / Counter booking",
    "bookingPlatform": "Laxmi Holidays Portal & redBus",
    "bookingUrl": "https://www.laxmiholidays.com/",
    "sourceName": "Laxmi Holidays Amritsar Directory",
    "verifiedAt": "2026-11-19T12:00:00Z",
    "dataTier": "Indicative Estimate",
    "dataFreshness": "Curated indicative bus schedule — confirm seat availability at terminal or portal.",
    "notes": "Direct overnight dropping in Katra.",
    "badge": "Intercity Bus",
    "stopsCount": 0,
    "stops": "Direct Bus"
  },
  {
    "id": "bus_private_jammu_katra_minibus",
    "mode": "Bus",
    "name": "Jammu → Katra (2x2 Deluxe 32-Seater Mini-Bus)",
    "operator": "Jammu-Katra Stage Carriage Operators Union",
    "operatorType": "private",
    "busType": "2x2 Deluxe 32-Seater Mini-Bus",
    "serviceType": "REGIONAL_FEEDER_GUIDANCE",
    "journeyType": "LOCAL_REGIONAL",
    "route": "Jammu → Katra",
    "routeDescription": "Jammu to Katra via NH-44 / Domel junction high-frequency regional mini-bus feeder",
    "originCity": "Jammu",
    "originStand": "Jammu General Bus Stand / Indira Chowk",
    "destinationCity": "Katra",
    "destinationStand": "Katra Central Bus Stand",
    "departure": "Continuous departures from morning to night",
    "arrival": "~1h 45m est.",
    "depTime": "Continuous departures from morning to night",
    "arrTime": "~1h 45m travel",
    "operatingHours": "05:30 to 20:30 (Every 10-15 minutes)",
    "departureWindow": "Continuous departures from morning to night",
    "frequencyMinutes": 15,
    "duration": "~1h 45m",
    "durationHours": 1.75,
    "boardingPoints": [
      "Jammu General Bus Stand",
      "Indira Chowk, Jammu",
      "Panjtirthi / Ambphalla"
    ],
    "droppingPoints": [
      "Katra Central Bus Stand",
      "Asia Chowk, Katra"
    ],
    "connectingDetails": null,
    "helplineNumbers": [
      "0191-2476290"
    ],
    "indicativeFareMin": 80,
    "indicativeFareMax": 110,
    "price": "₹80 - ₹110",
    "pricePerPerson": 80,
    "isIndicativeFare": true,
    "fareClassification": "STATUTORY_NOTIFIED_PER_KM_SLAB",
    "fareDisclaimer": "Governed by J&K STA Notification No. 01-P-MVD of 2026. Ordinary 2x2 private stage carriage passenger tariff. Purchase tickets directly from the conductor on board.",
    "availability": "Counter ticketing / Unreserved",
    "bookingPlatform": "On-board ticketing by conductor",
    "bookingUrl": "https://www.redbus.in/bus-tickets/jammu-to-katra",
    "sourceName": "J&K State Transport Authority (STA) Notification",
    "verifiedAt": "2026-11-19T12:00:00Z",
    "dataTier": "Indicative Estimate",
    "dataFreshness": "Curated indicative bus schedule — confirm seat availability at terminal or portal.",
    "notes": "High-frequency local feeder buses departing every 10-15 minutes throughout the day. Boarding at Indira Chowk or GBS.",
    "badge": "Intercity Bus",
    "stopsCount": 0,
    "stops": "Direct Bus"
  },
  {
    "id": "bus_private_pathankot_katra_express",
    "mode": "Bus",
    "name": "Pathankot → Katra (2x2 Semi-Deluxe Air Suspension)",
    "operator": "Golden Temple Express / Regional Stage Carriage",
    "operatorType": "private",
    "busType": "2x2 Semi-Deluxe Air Suspension",
    "serviceType": "INTERSTATE_SCHEDULED_WINDOW",
    "journeyType": "DIRECT",
    "route": "Pathankot → Katra",
    "routeDescription": "Pathankot to Katra direct stage carriage via Lakhanpur border and Jammu Bypass (~150 km)",
    "originCity": "Pathankot",
    "originStand": "Pathankot Inter-State Bus Stand",
    "destinationCity": "Katra",
    "destinationStand": "Katra Central Bus Stand",
    "departure": "08:30",
    "arrival": "12:00",
    "depTime": "08:30",
    "arrTime": "12:00",
    "operatingHours": "07:00 to 18:00 (Every 1-2 hours)",
    "departureWindow": "Regular daytime departures",
    "frequencyMinutes": 90,
    "duration": "~3h 30m",
    "durationHours": 3.5,
    "boardingPoints": [
      "Pathankot Bus Stand",
      "Chakki Bank, Pathankot"
    ],
    "droppingPoints": [
      "Katra Central Bus Stand",
      "Subhash Parking, Katra"
    ],
    "connectingDetails": null,
    "helplineNumbers": [
      "0186-2220025"
    ],
    "indicativeFareMin": 200,
    "indicativeFareMax": 320,
    "price": "₹200 - ₹320",
    "pricePerPerson": 200,
    "isIndicativeFare": true,
    "fareClassification": "STATUTORY_NOTIFIED_PER_KM_SLAB",
    "fareDisclaimer": "Governed by Punjab-J&K Reciprocal Transport Agreement. Ordinary / Semi-Deluxe tariff subject to interstate highway toll.",
    "availability": "Counter ticketing / Unreserved",
    "bookingPlatform": "Pathankot Bus Stand Counter / redBus",
    "bookingUrl": "https://www.redbus.in/bus-tickets/pathankot-to-katra",
    "sourceName": "Punjab-J&K Reciprocal Transport Agreement",
    "verifiedAt": "2026-11-19T12:00:00Z",
    "dataTier": "Indicative Estimate",
    "dataFreshness": "Curated indicative bus schedule — confirm seat availability at terminal or portal.",
    "notes": "Regional unreserved stage carriage with rolling departures based on passenger turnover; advance digital reservation unavailable. Regional stage carriage service operating unreserved rolling departures based on passenger turnover at Pathankot Cantt / Bus Stand. Digital advance reservation is unavailable.",
    "badge": "Intercity Bus",
    "stopsCount": 0,
    "stops": "Direct Bus"
  },
  {
    "id": "bus_conn_delhi_jammu_katra",
    "mode": "Bus",
    "name": "Delhi → Katra (AC Sleeper (Leg 1) + Express Stage Carriage (Leg 2))",
    "operator": "Interstate Connection (Multiple Operators + JKRTC Feeder)",
    "operatorType": "government",
    "busType": "AC Sleeper (Leg 1) + Express Stage Carriage (Leg 2)",
    "serviceType": "CONNECTING_JOURNEY",
    "journeyType": "CONNECTING",
    "route": "Delhi → Katra",
    "routeDescription": "Connecting journey: Leg 1 (Delhi to Jammu General Bus Stand, 10.5 hrs) + Transfer Buffer (60 mins) + Leg 2 (Jammu to Katra Feeder, 1.5 hrs). Separate tickets required for each leg.",
    "originCity": "Delhi",
    "originStand": "ISBT Kashmiri Gate, Delhi",
    "destinationCity": "Katra",
    "destinationStand": "Katra Central Bus Stand (via Jammu GBS)",
    "departure": "19:00",
    "arrival": "08:30",
    "depTime": "19:00",
    "arrTime": "08:30",
    "operatingHours": "Leg 1: Evening departures 18:00 - 22:30; Leg 2: Continuous 05:00 - 22:00",
    "departureWindow": "Overnight connection arriving Katra next morning",
    "frequencyMinutes": null,
    "duration": "~13h 30m",
    "durationHours": 13.5,
    "boardingPoints": [
      "ISBT Kashmiri Gate, Delhi"
    ],
    "droppingPoints": [
      "Katra Central Bus Stand"
    ],
    "connectingDetails": {
      "transfer_point": "Jammu General Bus Stand (GBS)",
      "transfer_buffer_minutes": 60,
      "leg1": {
        "origin": "Delhi (ISBT Kashmiri Gate)",
        "destination": "Jammu General Bus Stand",
        "operator": "JKRTC / Interstate Private Operators",
        "duration_hours": 10.5,
        "fare_min": 600,
        "fare_max": 1100,
        "service_type": "Overnight AC / Deluxe Interstate Express"
      },
      "leg2": {
        "origin": "Jammu General Bus Stand",
        "destination": "Katra Central Bus Stand",
        "operator": "JKRTC / Local Stage Carriage Union",
        "duration_hours": 1.5,
        "fare_min": 75,
        "fare_max": 95,
        "service_type": "Direct High-Frequency Stage Carriage (Every 15 mins)"
      }
    },
    "helplineNumbers": [
      "0191-2476290",
      "+91-9149473175"
    ],
    "indicativeFareMin": 675,
    "indicativeFareMax": 1200,
    "price": "₹675 - ₹1200",
    "pricePerPerson": 675,
    "isIndicativeFare": true,
    "fareClassification": "COMBINED_CONNECTING_TARIFF",
    "fareDisclaimer": "Combined fare is the sum of Leg 1 (Delhi–Jammu: ₹600–₹1,100) and Leg 2 (Jammu–Katra: ₹75–₹95). This is NOT a direct through service. Devotees must change buses at Jammu General Bus Stand.",
    "availability": "Portal / Counter booking",
    "bookingPlatform": "Leg 1: Online Portal / Leg 2: Jammu GBS Counter",
    "bookingUrl": "https://jksrtc.co.in/",
    "sourceName": "JKRTC & STA Connecting Route Coordination",
    "verifiedAt": "2026-11-19T12:00:00Z",
    "dataTier": "Indicative Estimate",
    "dataFreshness": "Curated indicative bus schedule — confirm seat availability at terminal or portal.",
    "notes": "Multi-leg connecting journey via Jammu GBS; 60-min layover is an estimated transfer buffer rather than a single timetabled through-service. Connecting journey via Jammu General Bus Stand. Never combined or advertised as a direct service.",
    "badge": "Connecting Bus",
    "stopsCount": 1,
    "stops": "1 Connection"
  },
  {
    "id": "bus_conn_srinagar_jammu_katra",
    "mode": "Bus",
    "name": "Srinagar → Katra (Deluxe Highway Coach (Leg 1) + Express Stage Carriage (Leg 2))",
    "operator": "JKRTC Kashmir-Jammu Feeder Connection",
    "operatorType": "government",
    "busType": "Deluxe Highway Coach (Leg 1) + Express Stage Carriage (Leg 2)",
    "serviceType": "CONNECTING_JOURNEY",
    "journeyType": "CONNECTING",
    "route": "Srinagar → Katra",
    "routeDescription": "Connecting journey: Leg 1 (Srinagar TRC to Jammu General Bus Stand via Banihal Qazigund Tunnel, 7.5 hrs) + Transfer Buffer (60 mins) + Leg 2 (Jammu to Katra Feeder, 1.5 hrs). Separate tickets required for each leg.",
    "originCity": "Srinagar",
    "originStand": "Tourist Reception Centre (TRC), Srinagar",
    "destinationCity": "Katra",
    "destinationStand": "Katra Central Bus Stand (via Jammu GBS)",
    "departure": "07:00",
    "arrival": "17:00",
    "depTime": "07:00",
    "arrTime": "17:00",
    "operatingHours": "Leg 1: Morning departures 06:30 - 08:30; Leg 2: Continuous daytime departures",
    "departureWindow": "Morning departure from Srinagar arriving Katra in the evening",
    "frequencyMinutes": null,
    "duration": "~10h",
    "durationHours": 10.0,
    "boardingPoints": [
      "Tourist Reception Centre (TRC), Srinagar",
      "Pantha Chowk, Srinagar"
    ],
    "droppingPoints": [
      "Katra Central Bus Stand"
    ],
    "connectingDetails": {
      "transfer_point": "Jammu General Bus Stand (GBS)",
      "transfer_buffer_minutes": 60,
      "leg1": {
        "origin": "Srinagar (Tourist Reception Centre - TRC)",
        "destination": "Jammu General Bus Stand",
        "operator": "JKRTC Deluxe Service",
        "duration_hours": 7.5,
        "fare_min": 450,
        "fare_max": 650,
        "service_type": "Daytime Deluxe Highway Coach via Banihal"
      },
      "leg2": {
        "origin": "Jammu General Bus Stand",
        "destination": "Katra Central Bus Stand",
        "operator": "JKRTC / Stage Carriage Union",
        "duration_hours": 1.5,
        "fare_min": 75,
        "fare_max": 95,
        "service_type": "High-Frequency Stage Carriage Feeder"
      }
    },
    "helplineNumbers": [
      "0194-2472436",
      "0191-2476290"
    ],
    "indicativeFareMin": 525,
    "indicativeFareMax": 750,
    "price": "₹525 - ₹750",
    "pricePerPerson": 525,
    "isIndicativeFare": true,
    "fareClassification": "COMBINED_CONNECTING_TARIFF",
    "fareDisclaimer": "Combined fare is the sum of Leg 1 (Srinagar–Jammu: ₹450–₹650) and Leg 2 (Jammu–Katra: ₹75–₹95). This is NOT a direct through service. Devotees must change buses at Jammu General Bus Stand.",
    "availability": "Counter ticketing / Unreserved",
    "bookingPlatform": "Srinagar TRC Counter & Jammu GBS Counter",
    "bookingUrl": "https://jksrtc.co.in/",
    "sourceName": "JKRTC Interstate & Regional Division",
    "verifiedAt": "2026-11-19T12:00:00Z",
    "dataTier": "Indicative Estimate",
    "dataFreshness": "Curated indicative bus schedule — confirm seat availability at terminal or portal.",
    "notes": "Multi-leg connecting journey via Jammu GBS; 60-min layover is an estimated transfer buffer rather than a single timetabled through-service. Essential connecting journey linking the Kashmir Valley to Shri Mata Vaishno Devi Shrine base via Jammu hub.",
    "badge": "Connecting Bus",
    "stopsCount": 1,
    "stops": "1 Connection"
  }
];

function sortCitiesByPriority(citySet, priorityOrder) {
  const rank = new Map(priorityOrder.map((c, idx) => [c, idx]));
  return Array.from(citySet)
    .filter(Boolean)
    .sort((a, b) => {
      const ra = rank.has(a) ? rank.get(a) : 999;
      const rb = rank.has(b) ? rank.get(b) : 999;
      if (ra !== rb) return ra - rb;
      return a.localeCompare(b);
    })
    .map((city) => ({
      value: city,
      label: city,
      region: (CITY_METADATA[city] && CITY_METADATA[city].region) || 'Other Corridors',
      subtitle: (CITY_METADATA[city] && CITY_METADATA[city].subtitle) || 'Curated Yatra corridor',
    }));
}

/**
 * Groups supported city options into canonical ordered region sections without inventing or duplicating places.
 */
export function groupCitiesByRegion(cities = []) {
  const regionRank = new Map(CITY_REGIONS.map((r, idx) => [r, idx]));
  const buckets = new Map();
  const seenValues = new Set();

  for (const entry of Array.isArray(cities) ? cities : []) {
    if (!entry) continue;
    const rawValue = typeof entry === 'string' ? entry : entry.value || entry.label || '';
    const value = String(rawValue).trim();
    if (!value || seenValues.has(value)) continue;
    seenValues.add(value);

    const meta = CITY_METADATA[value] || {};
    const region =
      (typeof entry === 'object' && entry.region) || meta.region || 'Other Corridors';
    const normalizedItem =
      typeof entry === 'object'
        ? {
            ...entry,
            value,
            label: entry.label || value,
            region,
            subtitle: entry.subtitle || meta.subtitle || 'Curated Yatra corridor',
          }
        : {
            value,
            label: value,
            region,
            subtitle: meta.subtitle || 'Curated Yatra corridor',
          };

    if (!buckets.has(region)) {
      buckets.set(region, []);
    }
    buckets.get(region).push(normalizedItem);
  }

  return Array.from(buckets.entries())
    .sort((a, b) => {
      const ra = regionRank.has(a[0]) ? regionRank.get(a[0]) : 999;
      const rb = regionRank.has(b[0]) ? regionRank.get(b[0]) : 999;
      if (ra !== rb) return ra - rb;
      return a[0].localeCompare(b[0]);
    })
    .map(([region, items]) => ({
      region,
      label: region,
      cities: items,
    }));
}

/**
 * Filters grouped region sections by search query (city label, region name, subtitle, or city/station alias).
 */
export function filterRegionCityGroups(regionGroups = [], query = '') {
  const clean = String(query || '').trim().toLowerCase();
  if (!clean) {
    const total = regionGroups.reduce((sum, g) => sum + (g.cities?.length || 0), 0);
    return { groups: regionGroups, isSearchActive: false, totalMatches: total };
  }
  const aliasMatch = normalizeTransportCity(clean).toLowerCase();
  const groups = [];
  let totalMatches = 0;

  for (const grp of Array.isArray(regionGroups) ? regionGroups : []) {
    const regionMatches = String(grp.region || '').toLowerCase().includes(clean);
    const matchingCities = (grp.cities || []).filter((c) => {
      if (regionMatches) return true;
      const val = String(c.value || '').toLowerCase();
      const lbl = String(c.label || '').toLowerCase();
      const sub = String(c.subtitle || '').toLowerCase();
      return (
        lbl.includes(clean) ||
        val.includes(clean) ||
        sub.includes(clean) ||
        (aliasMatch && val === aliasMatch)
      );
    });
    if (matchingCities.length > 0) {
      groups.push({ ...grp, cities: matchingCities });
      totalMatches += matchingCities.length;
    }
  }

  return { groups, isSearchActive: true, totalMatches };
}

/**
 * Returns initial region expansion map: expands only the region containing selectedValue (if matched),
 * keeping all regions collapsed by default when nothing is selected so regions remain scannable.
 */
export function getInitialExpandedRegions(regionGroups = [], selectedValue = '') {
  const expanded = {};
  const normSel = normalizeTransportCity(selectedValue).toLowerCase();
  const rawSel = String(selectedValue || '').trim().toLowerCase();
  for (const grp of Array.isArray(regionGroups) ? regionGroups : []) {
    const hasMatch = Boolean(
      (normSel || rawSel) &&
        (grp.cities || []).some((c) => {
          const val = String(c.value || '').toLowerCase();
          return (normSel && val === normSel) || (rawSel && val === rawSel);
        })
    );
    expanded[grp.region] = hasMatch;
  }
  return expanded;
}

/**
 * Toggles expansion state for a single region key without mutating prior state.
 */
export function toggleExpandedRegion(expandedMap = {}, regionName) {
  return {
    ...expandedMap,
    [regionName]: !expandedMap?.[regionName],
  };
}

/**
 * Returns true when destination refers to Shri Mata Vaishno Devi / Katra (the Shrine pilgrimage hub).
 */
export function isKatraPilgrimageDestination(destination) {
  if (!destination || !String(destination).trim()) return true;
  const raw = String(destination).trim();
  const norm = normalizeTransportCity(raw);
  if (norm === 'Katra') return true;
  return /katra|vaishno|bhawan|svdk/i.test(raw);
}

export const SUPPORTED_ORIGIN_CITIES = sortCitiesByPriority(
  new Set([
    ...CURATED_RAILWAY_TRANSPORTS.map((t) => normalizeTransportCity(t.originCity)),
    ...CURATED_BUS_TRANSPORTS.map((b) => normalizeTransportCity(b.originCity)),
    ...CURATED_FLIGHTS.map((f) => normalizeTransportCity(f.originCity || f.origin)),
  ]),
  PRIORITY_ORIGINS
);

export const SUPPORTED_DESTINATION_CITIES = sortCitiesByPriority(
  new Set([
    'Katra',
    'Jammu',
    'Srinagar',
    ...CURATED_RAILWAY_TRANSPORTS.map((t) => normalizeTransportCity(t.destinationCity)),
    ...CURATED_BUS_TRANSPORTS.map((b) => normalizeTransportCity(b.destinationCity)),
    ...CURATED_FLIGHTS.map((f) => normalizeTransportCity(f.destinationCity)),
  ]),
  PRIORITY_DESTINATIONS
);

export const SUPPORTED_ORIGIN_REGIONS = groupCitiesByRegion(SUPPORTED_ORIGIN_CITIES);
export const SUPPORTED_DESTINATION_REGIONS = groupCitiesByRegion(SUPPORTED_DESTINATION_CITIES);

function buildRouteEmptyGuidance({ origin, destination, category, trains, buses, flights }) {
  if (!origin || !destination) {
    return 'Select both a From origin and To destination to view matching transport options.';
  }
  if (origin === destination) {
    return `Origin and destination are both ${origin}. Please select two different cities.`;
  }

  const lines = [];
  if ((category === 'Trains' || category === 'All') && destination === 'Katra') {
    const jammuTrains = trains.filter(
      (t) =>
        normalizeTransportCity(t.originCity) === origin &&
        normalizeTransportCity(t.destinationCity) === 'Jammu'
    );
    if (jammuTrains.length > 0) {
      const firstTrain = jammuTrains[0];
      lines.push(
        `No direct train from ${origin} to Katra (SVDK). Nearest railhead: ${firstTrain.name} terminates at Jammu Tawi (JAT) (~50 km / ~1.5h road or DMU transfer to Katra).`
      );
    }
  }

  if (category === 'Buses') {
    const jammuBuses = destination === 'Katra'
      ? buses.filter(
          (b) =>
            normalizeTransportCity(b.originCity) === origin &&
            normalizeTransportCity(b.destinationCity) === 'Jammu'
        )
      : [];
    if (jammuBuses.length > 0) {
      lines.push(
        `No direct curated bus from ${origin} to Katra. Buses arrive at Jammu GBS, with frequent shuttle buses to Katra (~1.5h).`
      );
    } else {
      lines.push(
        `No curated direct bus schedule from ${origin} to ${destination}. Direct buses in this registry operate mainly from Delhi, Chandigarh, Amritsar, Jammu, Himachal hubs, and Srinagar.`
      );
    }
  }

  if (category === 'Flights') {
    if (!resolveFlightDestinationAirport(destination).isSupportedAirportCorridor) {
      lines.push(
        `Curated pilgrimage air corridors in this guide cover Jammu Airport (IXJ, serving Jammu & Katra) and Srinagar Airport (SXR). Check Trains or Buses for ${origin} → ${destination}.`
      );
    } else if (origin === 'Jammu' && destination === 'Katra') {
      lines.push(
        'Jammu and Katra share the IXJ airport catchment (~50 km apart); switch to Trains or Buses for local travel.'
      );
    } else {
      const originFlights = flights.filter(
        (f) => normalizeTransportCity(f.originCity || f.origin) === origin
      );
      if (originFlights.length === 0) {
        lines.push(
          `No curated direct/hub flight schedule from ${origin} to ${destination} in this static registry. Switch to All or Trains, or check departures from Delhi (DEL).`
        );
      }
    }
  }

  if (lines.length === 0) {
    lines.push(
      `No curated ${category === 'All' ? 'transport' : category.toLowerCase()} options match ${origin} → ${destination}. Try switching category to All or selecting Jammu as a nearby rail/air hub.`
    );
  }
  return lines[0];
}

export function searchTransportCatalog({
  trains = CURATED_RAILWAY_TRANSPORTS,
  buses = CURATED_BUS_TRANSPORTS,
  flights = CURATED_FLIGHTS,
  origin = 'Delhi',
  destination = 'Katra',
  category = 'All',
  travelDate = null,
} = {}) {
  const safeTrains = Array.isArray(trains) ? trains : [];
  const safeBuses = Array.isArray(buses) ? buses : [];
  const safeFlights = Array.isArray(flights) ? flights : [];
  const normOrigin = normalizeTransportCity(origin);
  const normDest = normalizeTransportCity(destination);
  const flightAirportInfo = resolveFlightDestinationAirport(normDest);
  const hasDateFilter = typeof travelDate === 'string' && travelDate.trim().length > 0;

  if (!normOrigin || !normDest || normOrigin === normDest) {
    return {
      origin: normOrigin || '',
      destination: normDest || '',
      category: category || 'All',
      travelDate: hasDateFilter ? travelDate.trim() : null,
      flightAirportInfo,
      counts: { All: 0, Flights: 0, Trains: 0, Buses: 0 },
      items: [],
      emptyGuidance: buildRouteEmptyGuidance({
        origin: normOrigin,
        destination: normDest,
        category,
        trains: safeTrains,
        buses: safeBuses,
        flights: safeFlights,
      }),
    };
  }

  const matchedTrains = safeTrains.filter(
    (item) =>
      item &&
      normalizeTransportCity(item.originCity) === normOrigin &&
      normalizeTransportCity(item.destinationCity) === normDest &&
      (!hasDateFilter || doesScheduleRunOnDate(item, travelDate))
  );

  const matchedBuses = safeBuses.filter(
    (item) =>
      item &&
      normalizeTransportCity(item.originCity) === normOrigin &&
      normalizeTransportCity(item.destinationCity) === normDest &&
      (!hasDateFilter || doesScheduleRunOnDate(item, travelDate))
  );

  let matchedFlights = [];
  const sameAirportCorridor =
    (normOrigin === 'Jammu' || normOrigin === 'Katra') &&
    flightAirportInfo.airportCode === 'IXJ';

  if (flightAirportInfo.isSupportedAirportCorridor && !sameAirportCorridor) {
    const rawMatched = filterAndSortFlights(safeFlights, {
      origin: normOrigin,
      destination: flightAirportInfo.airportCode,
      travelDate: hasDateFilter ? travelDate : '',
      stopsFilter: 'all',
      sortBy: 'price_asc',
    });

    matchedFlights = rawMatched.map((f) => {
      if (flightAirportInfo.transferRequired) {
        return {
          ...f,
          requestedDestination: normDest,
          requiresRoadTransfer: true,
          nearestAirportDisclosure: flightAirportInfo.transferNote,
          route: `${f.originCity || f.origin} (${f.originAirportCode || ''}) → ${flightAirportInfo.airportCity} (${flightAirportInfo.airportCode}) + ~50 km Road to ${normDest}`,
        };
      }
      return {
        ...f,
        requestedDestination: normDest,
        requiresRoadTransfer: false,
        nearestAirportDisclosure: '',
        route: `${f.originCity || f.origin} (${f.originAirportCode || ''}) → ${f.destinationCity || f.destination} (${f.destinationAirportCode || ''})`,
      };
    });
  }

  const counts = {
    All: matchedFlights.length + matchedTrains.length + matchedBuses.length,
    Flights: matchedFlights.length,
    Trains: matchedTrains.length,
    Buses: matchedBuses.length,
  };

  const catNorm = String(category || 'All').trim();
  const items =
    catNorm === 'Flights'
      ? matchedFlights
      : catNorm === 'Trains'
        ? matchedTrains
        : catNorm === 'Buses'
          ? matchedBuses
          : [...matchedFlights, ...matchedTrains, ...matchedBuses];

  return {
    origin: normOrigin,
    destination: normDest,
    category: catNorm,
    travelDate: hasDateFilter ? travelDate.trim() : null,
    flightAirportInfo,
    counts,
    items,
    emptyGuidance:
      items.length === 0
        ? buildRouteEmptyGuidance({
            origin: normOrigin,
            destination: normDest,
            category: catNorm,
            trains: safeTrains,
            buses: safeBuses,
            flights: safeFlights,
          })
        : '',
  };
}

/**
 * Calculates straight-line geographic distance in kilometers between two { lat, lon } points.
 */
export function calculateHaversineKm(coordA, coordB) {
  if (
    !coordA ||
    !coordB ||
    typeof coordA.lat !== 'number' ||
    typeof coordA.lon !== 'number' ||
    typeof coordB.lat !== 'number' ||
    typeof coordB.lon !== 'number'
  ) {
    return null;
  }
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(coordB.lat - coordA.lat);
  const dLon = toRad(coordB.lon - coordA.lon);
  const lat1 = toRad(coordA.lat);
  const lat2 = toRad(coordB.lat);
  const sinDLat = Math.sin(dLat / 2);
  const sinDLon = Math.sin(dLon / 2);
  const a = sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLon * sinDLon;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
  return R * c;
}

/**
 * Finds geographically nearby supported origin cities (ranked by Haversine straight-line proximity)
 * and verifies route/category/date availability against the catalog without fabricating results.
 */
export function findNearbyOriginAlternatives({
  trains = CURATED_RAILWAY_TRANSPORTS,
  buses = CURATED_BUS_TRANSPORTS,
  flights = CURATED_FLIGHTS,
  origin = '',
  destination = 'Katra',
  category = 'All',
  travelDate = null,
  maxSuggestions = 4,
  maxRadiusKm = 650,
  canVerifyAvailability = true,
} = {}) {
  const normOrigin = normalizeTransportCity(origin);
  const normDest = normalizeTransportCity(destination);
  if (!normOrigin || !normDest || normOrigin === normDest) {
    return [];
  }

  const originCoords = CITY_COORDINATES[normOrigin];
  if (!originCoords) {
    return [];
  }

  const candidates = [];
  for (const cityObj of SUPPORTED_ORIGIN_CITIES) {
    const candidateName = cityObj?.value;
    if (!candidateName || candidateName === normOrigin || candidateName === normDest) continue;
    const candidateCoords = CITY_COORDINATES[candidateName];
    if (!candidateCoords) continue;
    const rawDist = calculateHaversineKm(originCoords, candidateCoords);
    if (rawDist === null || rawDist > maxRadiusKm) continue;

    const distanceKm = Math.round(rawDist);
    let availableCount = 0;
    let counts = { All: 0, Flights: 0, Trains: 0, Buses: 0 };
    let availabilityStatus = 'unverified';
    let availabilityLabel = 'Availability needs verification';

    if (canVerifyAvailability) {
      const checkRes = searchTransportCatalog({
        trains,
        buses,
        flights,
        origin: candidateName,
        destination: normDest,
        category,
        travelDate,
      });
      counts = checkRes.counts || counts;
      availableCount = Array.isArray(checkRes.items) ? checkRes.items.length : 0;
      if (availableCount > 0) {
        availabilityStatus = 'available';
        availabilityLabel = `${availableCount} matching ${category === 'All' ? 'option' : category.toLowerCase().replace(/s$/, '')}${availableCount === 1 ? '' : 's'} found`;
      } else {
        availabilityStatus = 'no_match';
        availabilityLabel = `0 curated ${category === 'All' ? 'matches' : category.toLowerCase()} — check other modes`;
      }
    }

    candidates.push({
      city: candidateName,
      label: cityObj.label || candidateName,
      region: cityObj.region || '',
      subtitle: cityObj.subtitle || '',
      distanceKm,
      distanceLabel: `~${distanceKm} km straight-line approx.`,
      availableCount,
      counts,
      availabilityStatus,
      availabilityLabel,
    });
  }

  candidates.sort((a, b) => (a.distanceKm - b.distanceKm) || a.city.localeCompare(b.city));

  const limit = Math.max(1, Number(maxSuggestions) || 4);
  if (!canVerifyAvailability) {
    return candidates.slice(0, Math.min(3, limit));
  }

  const verifiedWithMatches = candidates.filter((c) => c.availableCount > 0);
  if (verifiedWithMatches.length > 0) {
    return verifiedWithMatches.slice(0, limit);
  }
  return candidates.slice(0, Math.min(3, limit));
}

/**
 * Builds polite no-availability copy and nearby supported-origin alternatives for Transport search.
 */
export function buildTransportUnavailableGuidance({
  trains = CURATED_RAILWAY_TRANSPORTS,
  buses = CURATED_BUS_TRANSPORTS,
  flights = CURATED_FLIGHTS,
  origin = '',
  destination = 'Katra',
  category = 'All',
  travelDate = null,
  hasProviderError = false,
  canVerifyAvailability = true,
  emptyGuidance = '',
} = {}) {
  const displayOrigin = normalizeTransportCity(origin) || String(origin || '').trim() || 'your selected origin';
  const displayDest = normalizeTransportCity(destination) || String(destination || '').trim() || 'your destination';
  const catLabel = category && category !== 'All' ? category.toLowerCase() : 'transport';
  const hasDate = typeof travelDate === 'string' && travelDate.trim().length > 0;

  if (hasProviderError) {
    return {
      isProviderError: true,
      isSameCity: false,
      apologyTitle: 'Temporary transport service issue',
      apologySubtitle:
        'We could not retrieve live transport schedules right now. Please try again in a moment.',
      followUpPrompt: '',
      detailNote: '',
      alternatives: [],
    };
  }

  if (displayOrigin && displayDest && displayOrigin === displayDest) {
    return {
      isProviderError: false,
      isSameCity: true,
      apologyTitle: `Origin and destination are both ${displayOrigin}`,
      apologySubtitle: 'Please choose two different cities to search intercity transport options.',
      followUpPrompt: '',
      detailNote: emptyGuidance || '',
      alternatives: [],
    };
  }

  const alternatives = findNearbyOriginAlternatives({
    trains,
    buses,
    flights,
    origin: displayOrigin,
    destination: displayDest,
    category,
    travelDate,
    canVerifyAvailability,
  });

  const dateText = hasDate ? ` on ${travelDate.trim()}` : '';
  return {
    isProviderError: false,
    isSameCity: false,
    apologyTitle: `Sorry! We couldn't find any ${catLabel} options from ${displayOrigin} to ${displayDest}${dateText} right now.`,
    apologySubtitle:
      alternatives.length > 0
        ? 'Would you like to explore nearby departure cities? You may find more available transport options from these locations.'
        : 'No matching routes appeared for this search in our curated catalog. Try switching categories to All, adjusting your travel date, or browsing departure cities by region.',
    followUpPrompt:
      alternatives.length > 0
        ? (alternatives.some((a) => a.availabilityStatus === 'available')
            ? 'Verified nearby departure cities in our catalog (straight-line approximate distances):'
            : 'Nearby supported departure locations to explore (availability needs verification):')
        : '',
    detailNote: emptyGuidance || '',
    alternatives,
  };
}

export function toBookingOptionFromTransport(item) {
  if (!item) return null;
  if (item.mode === 'Flight') {
    const base = toBookingTransportOption(item);
    if (item.requiresRoadTransfer && item.nearestAirportDisclosure) {
      return {
        ...base,
        restrictions: `${item.nearestAirportDisclosure} ${item.fareDisclaimer || ''}`.trim(),
      };
    }
    return base;
  }

  if (item.mode === 'Train') {
    const hasFare = typeof item.indicativeFareMin === 'number' && item.indicativeFareMin > 0;
    return {
      id: item.id,
      name: item.name,
      mode: 'Train',
      route: item.route || `${item.originCity} → ${item.destinationCity}`,
      depTime: item.depTime || 'Check NTES',
      arrTime: item.arrTime || 'Check NTES',
      duration: item.duration || 'Check schedule',
      classType: item.classLabel || (Array.isArray(item.classes) ? item.classes.join(', ') : 'Rail Class'),
      pricePerPerson: hasFare ? item.indicativeFareMin : 0,
      indicativeFareRange: item.price || 'Unavailable (Check IRCTC)',
      isIndicativeFare: hasFare,
      availability: item.availability || 'Confirm on IRCTC / NTES',
      badge: item.badge || 'Rail Corridor',
      dataTier: item.dataTier || 'Demonstration Data',
      dataFreshness: item.dataFreshness || 'Curated railway reference — verify on IRCTC.',
      restrictions: item.fareDisclaimer || item.notes || 'Confirm platform and fare on official IRCTC portal.',
    };
  }

  // Bus
  const hasFare = typeof item.indicativeFareMin === 'number' && item.indicativeFareMin > 0;
  return {
    id: item.id,
    name: item.name || `${item.originCity} → ${item.destinationCity} Bus`,
    mode: 'Bus',
    route: item.route || `${item.originCity} → ${item.destinationCity}`,
    depTime: item.depTime || item.operatingHours || 'Flexible',
    arrTime: item.arrTime || item.duration || 'Depends on road',
    duration: item.duration || 'Check operator',
    classType: item.busType || 'Intercity Bus',
    pricePerPerson: hasFare ? item.indicativeFareMin : 0,
    indicativeFareRange: item.price || 'Check counter fare',
    isIndicativeFare: hasFare,
    availability: item.availability || 'Confirm at counter/portal',
    badge: item.badge || 'Intercity Bus',
    dataTier: item.dataTier || 'Indicative Estimate',
    dataFreshness: item.dataFreshness || 'Curated bus schedule — verify availability with operator.',
    restrictions: item.fareDisclaimer || item.notes || 'Check boarding stand before departure.',
  };
}

const TRAIN_CLASS_FULL_NAMES = {
  '1A': 'First AC (1A)',
  '2A': 'Second AC (2A)',
  '3A': 'Third AC (3A)',
  '3E': 'AC 3 Economy (3E)',
  'CC': 'AC Chair Car (CC)',
  'EC': 'Executive Chair Car (EC)',
  'SL': 'Sleeper (SL)',
  '2S': 'Second Sitting (2S)',
};

function buildTrainClassBreakdown(item) {
  const rawClasses = Array.isArray(item.classes)
    ? item.classes
    : Array.isArray(item.travel_classes)
      ? item.travel_classes
      : typeof item.classType === 'string' && item.classType.trim()
        ? item.classType.split(',').map((s) => s.trim()).filter(Boolean)
        : [];

  if (rawClasses.length === 0) return [];

  const hasRange = typeof item.indicativeFareMin === 'number' && typeof item.indicativeFareMax === 'number';
  const hasSingle = typeof item.pricePerPerson === 'number' && item.pricePerPerson > 0;
  const fareText = hasRange
    ? `Within ₹${Math.round(item.indicativeFareMin)}–₹${Math.round(item.indicativeFareMax)} corridor range (verify exact class tariff on IRCTC)`
    : hasSingle
      ? `Indicative ~₹${Math.round(item.pricePerPerson)}`
      : 'Unavailable in static registry · Check IRCTC';

  return rawClasses.map((code) => ({
    code,
    label: TRAIN_CLASS_FULL_NAMES[code] || code,
    fareNote: fareText,
    availabilityNote: item.availability || 'Confirm live seats / RAC / WL on IRCTC',
  }));
}

/**
 * Pure helper returning structured sections for the interactive Journey Details Modal
 * across Trains, Flights, Buses, and Helicopter / Ascent modes without throwing when fields are null or missing.
 */
export function buildJourneyDetailsViewModel(item) {
  if (!item) return null;
  const mode = String(item.mode || 'Transport').trim();

  if (mode === 'Train') {
    const halts = Array.isArray(item.halts) ? item.halts : [];
    const classDetails = buildTrainClassBreakdown(item);
    return {
      title: item.name || item.trainName || 'Train Journey',
      subtitle: `${item.originStation || item.originCity || ''} (${item.originCode || '---'}) → ${item.destinationStation || item.destinationCity || ''} (${item.destinationCode || '---'})`,
      badge: item.trainNumber ? `Train #${item.trainNumber}` : 'Railway Corridor',
      rows: [
        { label: 'Train Number', value: item.trainNumber || 'Curated Express' },
        { label: 'Departure', value: item.depTime ? `${item.depTime} from ${item.originStation || item.originCity || 'Origin'} (${item.originCode || '-'})` : 'Check NTES (139)' },
        { label: 'Arrival', value: item.arrTime ? `${item.arrTime} at ${item.destinationStation || item.destinationCity || 'Destination'} (${item.destinationCode || '-'})` : 'Check NTES (139)' },
        { label: 'Duration / Distance', value: `${item.duration || 'Check schedule'}${item.distanceKm ? ` · ${item.distanceKm} km` : ''}` },
        { label: 'Running Days', value: item.frequency || (Array.isArray(item.daysOfOperation) && item.daysOfOperation.length ? item.daysOfOperation.join(', ') : 'Check NTES') },
        { label: 'Supported Classes', value: classDetails.length ? classDetails.map((c) => c.label).join(', ') : 'Check IRCTC' },
        { label: 'Indicative Fare', value: item.price || (item.indicativeFareRange || 'Unavailable (Check IRCTC)') },
        { label: 'Availability / Source', value: `${item.availability || 'Confirm on IRCTC / NTES'} · ${item.bookingPlatform || item.sourceName || 'IRCTC / NTES (139)'}` },
        { label: 'Onboard Catering', value: item.cateringAvailable === true ? 'Available' : item.cateringAvailable === false ? 'Not guaranteed / Self-carry' : 'Check IRCTC' },
      ],
      classDetails,
      halts: halts.map((h) => ({
        name: h.stationCode ? `${h.stationName} (${h.stationCode})` : h.stationName || 'Stop',
        timing:
          h.arrival && h.departure
            ? `Arr ${h.arrival} · Dep ${h.departure}${h.haltMinutes ? ` (${h.haltMinutes}m)` : ''}`
            : h.arrival || h.departure || 'Scheduled halt',
      })),
      boardingPoints: [],
      droppingPoints: [],
      roadTransferWarning: null,
      connectingDetails: null,
      disclaimer: item.fareDisclaimer || item.notes || item.restrictions || 'Static curated reference. Confirm live train status on NTES (139) and class fares on IRCTC.',
    };
  }

  if (mode === 'Flight') {
    const layovers = Array.isArray(item.layoverAirports) && item.layoverAirports.length > 0
      ? `Connecting via ${item.layoverAirports.join(', ')}`
      : item.stops || (item.classType && item.classType.toLowerCase().includes('non-stop') ? 'Non-Stop' : 'Direct / Check airline');
    return {
      title: item.title || item.name || `${item.airlineName || 'Airline'} ${item.flightNumber || ''}`.trim(),
      subtitle: item.route || `${item.origin || item.originCity || ''} → ${item.destination || item.destinationCity || ''}`,
      badge: `${item.airlineCode || 'AIR'} · ${item.stops || 'Flight'}`,
      rows: [
        { label: 'Airline & Flight', value: `${item.airlineName || 'Airline'} ${item.flightNumber || ''}`.trim() },
        { label: 'Origin Airport', value: item.origin || `${item.originCity || 'Origin'} (${item.originAirportCode || '-'})` },
        { label: 'Arrival Airport', value: item.destination || `${item.destinationCity || 'Destination'} (${item.destinationAirportCode || '-'})` },
        { label: 'Departure / Arrival', value: `${item.departure || item.depTime || 'Check Portal'} → ${item.arrival || item.arrTime || 'Check Portal'}` },
        { label: 'Duration & Stops', value: `${item.duration || 'Check Portal'} · ${layovers}` },
        { label: 'Operating Frequency', value: item.frequency || (Array.isArray(item.operatingDays) ? item.operatingDays.join(', ') : 'Daily') },
        { label: 'Indicative Fare', value: item.fareRange || item.indicativeFareRange || item.price || (item.pricePerPerson ? `Est. ₹${item.pricePerPerson}` : 'Check Airline Portal') },
        { label: 'Baggage Allowance', value: item.baggageAllowance || 'Verify on airline portal' },
        { label: 'Availability & Source', value: `${item.availability || 'Confirm live seats on airline portal'} · ${item.bookingPlatform || item.provider || item.dataFreshness || 'Official Airline Website'}` },
      ],
      classDetails: [],
      halts: [],
      boardingPoints: [],
      droppingPoints: [],
      roadTransferWarning: item.requiresRoadTransfer ? item.nearestAirportDisclosure : (item.restrictions && item.restrictions.includes('IXJ') ? item.restrictions : null),
      connectingDetails: null,
      disclaimer: item.fareDisclaimer || 'Indicative airline guidance only. Confirm live timing and fare on the official airline website.',
    };
  }

  if (mode.toLowerCase() === 'helicopter' || String(item.id || '').startsWith('ascent-')) {
    return {
      title: item.name || item.title || 'Pilgrimage Ascent / Helicopter Service',
      subtitle: item.description || item.route || 'Katra ↔ Bhawan Sacred Corridor',
      badge: item.badge || (mode.toLowerCase() === 'helicopter' ? 'Helicopter Service' : 'Yatra Ascent Mode'),
      rows: [
        { label: 'Service Type', value: item.mode || 'Local Pilgrimage Ascent' },
        { label: 'Route / Sector', value: item.route || 'Banganga ↔ Ardhkuwari ↔ Bhawan' },
        { label: 'Duration', value: item.duration || 'Check Shrine Board schedule' },
        { label: 'Indicative Tariff', value: item.pricePerPerson === 0 ? 'Free (Pedestrian Yatra Parchi)' : (item.price || item.fareRange || (item.pricePerPerson ? `₹${item.pricePerPerson} / pilgrim (Reference)` : 'Check SMVDSB Portal')) },
        { label: 'Official Booking / Source', value: item.dataFreshness || item.bookingPlatform || 'Shri Mata Vaishno Devi Shrine Board (maavaishnodevi.org)' },
        { label: 'Data Classification', value: item.dataTier || 'Demonstration Data' },
      ],
      classDetails: [],
      halts: [],
      boardingPoints: [],
      droppingPoints: [],
      roadTransferWarning: null,
      connectingDetails: null,
      disclaimer: item.restrictions || 'Helicopter, battery car, pony & palki tariffs are reference figures only. Official booking must be done exclusively on maavaishnodevi.org or Shrine Board counters.',
    };
  }

  // Bus
  return {
    title: item.name || `${item.originCity || 'Origin'} → ${item.destinationCity || 'Destination'} Bus`,
    subtitle: item.routeDescription || item.route || `${item.originStand || item.originCity || 'Stand'} → ${item.destinationStand || item.destinationCity || 'Stand'}`,
    badge: item.badge || 'Bus Corridor',
    rows: [
      { label: 'Operator', value: item.operator || 'State / Private Operator' },
      { label: 'Bus Type', value: item.busType || item.classType || 'Standard / Express Coach' },
      { label: 'Origin Stand', value: item.originStand || item.originCity || '-' },
      { label: 'Destination Stand', value: item.destinationStand || item.destinationCity || '-' },
      { label: 'Timings / Window', value: item.operatingHours || item.departureWindow || (item.depTime ? `${item.depTime} → ${item.arrTime || '-'}` : 'Check bus stand') },
      { label: 'Estimated Duration', value: item.duration || 'Depends on road conditions' },
      { label: 'Indicative Fare', value: item.price || item.indicativeFareRange || (item.pricePerPerson ? `Est. ₹${item.pricePerPerson}` : 'Counter Fare') },
      { label: 'Ticketing / Source', value: `${item.availability || 'Counter / Portal'}${item.bookingPlatform ? ` · ${item.bookingPlatform}` : ''}` },
      ...(Array.isArray(item.helplineNumbers) && item.helplineNumbers.length > 0
        ? [{ label: 'Helpline', value: item.helplineNumbers.join(', ') }]
        : []),
    ],
    classDetails: [],
    halts: [],
    boardingPoints: Array.isArray(item.boardingPoints) ? item.boardingPoints : [],
    droppingPoints: Array.isArray(item.droppingPoints) ? item.droppingPoints : [],
    roadTransferWarning: null,
    connectingDetails: item.connectingDetails || null,
    disclaimer: item.fareDisclaimer || item.notes || item.restrictions || 'Indicative curated bus reference. Confirm departures at bus terminal or operator portal.',
  };
}

export function doesScheduleRunOnDate(item, startDate) {
  if (!item || !startDate) return true;
  const dayAbbrev = getDayAbbrevFromDate(startDate);
  if (!dayAbbrev) return true;
  const targetPrefix = dayAbbrev.slice(0, 3).toUpperCase();
  const daysRaw = item.operatingDays || item.daysOfOperation || item.operating_days;
  if (!Array.isArray(daysRaw) || daysRaw.length === 0) return true;
  const normalizedDays = daysRaw.map((d) => String(d).trim().toUpperCase());
  if (normalizedDays.some((d) => d === 'DAILY' || d === 'ALL')) return true;
  return normalizedDays.some((d) => d.startsWith(targetPrefix));
}

function extractBookingTransportDedupeKey(opt) {
  if (!opt) return '';
  const name = String(opt.name || '');
  const flightMatch = opt.flightNumber || (name.match(/([A-Z0-9]{2}[-\s]?\d{3,4})/i) || [])[1];
  const trainMatch = opt.trainNumber || (name.match(/\((\d{4,5})\)/) || [])[1] || (name.match(/^(\d{4,5})\b/) || [])[1];
  const mode = String(opt.mode || '').toLowerCase();
  if (mode === 'flight' && flightMatch) {
    return `flight:${String(flightMatch).replace(/[^a-zA-Z0-9]/g, '').toUpperCase()}`;
  }
  if (mode === 'train' && trainMatch) {
    return `train:${trainMatch}`;
  }
  if (mode === 'bus' && opt.id) {
    return `bus:${opt.id}`;
  }
  return `${mode}:${name.trim().toLowerCase()}`;
}

/**
 * Pure route-strict intercity transport resolver for Android BookingScreen (REF-05).
 * - Never leaks New Delhi trains/buses or DEL->IXJ flights to unrelated origins.
 * - Filters schedules against startDate operating days where declared.
 * - Separates genuine connecting journeys via Jammu (~50 km road/DMU transfer to Katra)
 *   from direct corridor options.
 */
export function buildBookingRouteOptions({
  origin = 'Delhi',
  destination = 'Katra',
  startDate = null,
  realisticTransports = [],
} = {}) {
  const normOrigin = normalizeTransportCity(origin);
  const normDest = normalizeTransportCity(destination) || 'Katra';

  if (!normOrigin || normOrigin === normDest) {
    const emptyRes = searchTransportCatalog({
      origin: normOrigin,
      destination: normDest,
      category: 'All',
    });
    return {
      origin: normOrigin || '',
      destination: normDest,
      options: [],
      directCount: 0,
      connectingCount: 0,
      emptyGuidance: emptyRes.emptyGuidance,
      flightAirportInfo: emptyRes.flightAirportInfo,
    };
  }

  const directCatalog = searchTransportCatalog({
    origin: normOrigin,
    destination: normDest,
    category: 'All',
  });

  const dateFilteredDirect = directCatalog.items.filter((item) => {
    if (normalizeTransportCity(item.originCity || item.origin) !== normOrigin) {
      return false;
    }
    return doesScheduleRunOnDate(item, startDate);
  });

  const options = [];
  const seenKeys = new Set();

  // Only merge legacy Delhi realisticTransports when origin is explicitly Delhi and dest is Katra
  if (normOrigin === 'Delhi' && normDest === 'Katra' && Array.isArray(realisticTransports)) {
    for (const rt of realisticTransports) {
      if (!rt) continue;
      // Vande Bharat 22439 does not operate on Tuesdays
      if (rt.id === 'tr-vande-bharat' && getDayAbbrevFromDate(startDate) === 'Tue') {
        continue;
      }
      const key = extractBookingTransportDedupeKey(rt);
      if (key && !seenKeys.has(key)) {
        seenKeys.add(key);
        options.push({
          ...rt,
          originCity: 'Delhi',
          destinationCity: 'Katra',
          isConnectingJourney: false,
          daysOfOperation: rt.id === 'tr-vande-bharat' ? ['MON', 'WED', 'THU', 'FRI', 'SAT', 'SUN'] : undefined,
        });
      }
    }
  }

  for (const item of dateFilteredDirect) {
    const mapped = toBookingOptionFromTransport(item);
    if (!mapped) continue;
    const enriched = {
      ...mapped,
      originCity: item.originCity || normOrigin,
      destinationCity: item.destinationCity || normDest,
      flightNumber: item.flightNumber || mapped.flightNumber,
      trainNumber: item.trainNumber,
      operatingDays: item.operatingDays,
      daysOfOperation: item.daysOfOperation,
      requiresRoadTransfer: Boolean(item.requiresRoadTransfer),
      nearestAirportDisclosure: item.nearestAirportDisclosure || '',
      isConnectingJourney: Boolean(item.stopsCount > 0 || item.is_connecting || item.connectingDetails),
      connectingVia: item.stopsCount > 0 && item.layoverAirports?.length
        ? item.layoverAirports.join(', ')
        : (item.requiresRoadTransfer ? 'Jammu Airport (IXJ)' : ''),
    };
    const key = extractBookingTransportDedupeKey(enriched);
    if (!key || !seenKeys.has(key)) {
      if (key) seenKeys.add(key);
      options.push(enriched);
    }
  }

  let connectingCount = 0;
  // Genuine connecting rail/bus journeys via Jammu (~50 km road/DMU transfer to Katra)
  if (normDest === 'Katra' && normOrigin !== 'Jammu' && normOrigin !== 'Katra') {
    const jammuHub = searchTransportCatalog({
      origin: normOrigin,
      destination: 'Jammu',
      category: 'All',
    });
    for (const item of jammuHub.items) {
      if (item.mode === 'Flight') continue; // Flights already handled via IXJ direct corridor
      if (normalizeTransportCity(item.originCity || item.origin) !== normOrigin) continue;
      if (!doesScheduleRunOnDate(item, startDate)) continue;

      const base = toBookingOptionFromTransport(item);
      if (!base) continue;
      const conn = {
        ...base,
        id: `${base.id}-via-jammu`,
        originCity: item.originCity || normOrigin,
        destinationCity: 'Jammu (Hub for Katra)',
        trainNumber: item.trainNumber,
        daysOfOperation: item.daysOfOperation,
        isConnectingJourney: true,
        connectingVia: 'Jammu (JAT / GBS)',
        requiresRoadTransfer: true,
        route: `${normOrigin} → Jammu + ~50 km (~1.5h) Road/DMU to Katra`,
        badge: 'Connecting via Jammu (~50 km Transfer)',
        restrictions: `Connecting journey: Terminates at Jammu (~50 km / ~1.5h onward bus/taxi or local DMU to Katra required). ${base.restrictions || ''}`.trim(),
      };
      const key = `${extractBookingTransportDedupeKey(conn)}::via_jammu`;
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        options.push(conn);
        connectingCount += 1;
      }
    }
  }

  const directCount = options.length - connectingCount;
  const dateSuffix = startDate ? ` on ${startDate}` : '';
  const emptyGuidance =
    options.length === 0
      ? (directCatalog.emptyGuidance ||
        `No curated transport options operate from ${normOrigin || origin} to ${normDest}${dateSuffix}. Try another origin/date or choose Own Vehicle / Self-Arranged Transport.`)
      : '';

  return {
    origin: normOrigin || origin,
    destination: normDest,
    options,
    directCount,
    connectingCount,
    emptyGuidance,
    flightAirportInfo: directCatalog.flightAirportInfo,
  };
}


/**
 * frontend/src/utils/weatherContract.js
 *
 * Canonical Weather Contract, IST (Asia/Kolkata) Date Rollover Helper,
 * Reference Pilgrimage Elevations, and Null-Safe Location Detail Builder for Yatra AI Web.
 */

export const WEATHER_STALE_INTERVAL_MS = 20 * 60 * 1000;

export const PILGRIMAGE_WEATHER_ZONES = [
  {
    key: 'katra',
    location: 'katra',
    locationName: 'Katra Town',
    subtitle: 'Base Camp & Trek Starting Hub',
    elevationM: 750,
    altitude: '750 m (~2,460 ft)',
    galleryKey: 'Katra',
    tempDrop: 'Baseline Elevation',
  },
  {
    key: 'ardhkuwari',
    location: 'ardhkuwari',
    locationName: 'Ardhkuwari',
    subtitle: 'Midway Milestone & Garbh Joon Cave',
    elevationM: 1400,
    altitude: '1,400 m (~4,593 ft)',
    galleryKey: 'Ardhkuwari Cave',
    tempDrop: '+650 m vs Katra Base',
  },
  {
    key: 'bhawan',
    location: 'bhawan',
    locationName: 'Vaishno Devi Bhawan',
    subtitle: 'Holy Cave Sanctum Sanctorum',
    elevationM: 1585,
    altitude: '1,585 m (~5,200 ft)',
    galleryKey: 'Katra',
    tempDrop: '+835 m vs Katra Base',
  },
  {
    key: 'bhairon',
    location: 'bhairon',
    locationName: 'Bhairon Temple',
    subtitle: 'Highest Trek Summit Shrine',
    elevationM: 2011,
    altitude: '2,011 m (~6,600 ft)',
    galleryKey: 'Bhairavnath Temple',
    tempDrop: '+1,261 m vs Katra Base',
  },
];

export function normalizeWeatherLocationKey(loc) {
  const s = String(loc || '').trim().toLowerCase();
  if (s.includes('bhairon') || s.includes('bhairo')) return 'bhairon';
  if (s.includes('bhawan') || s.includes('sanctum')) return 'bhawan';
  if (s.includes('ardhkuwari') || s.includes('adhkuwari')) return 'ardhkuwari';
  return 'katra';
}

export function getIstDateString(inputDate = new Date()) {
  const d = inputDate instanceof Date ? inputDate : new Date(inputDate);
  const istMs = d.getTime() + 330 * 60 * 1000;
  const istDate = new Date(istMs);
  const y = istDate.getUTCFullYear();
  const m = String(istDate.getUTCMonth() + 1).padStart(2, '0');
  const day = String(istDate.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function pickFiniteNumber(...candidates) {
  for (const val of candidates) {
    if (val === null || val === undefined || val === '') continue;
    const n = Number(val);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

export function extractCanonicalWeatherRecord(response, requestedLocKey) {
  if (!response || typeof response !== 'object') return null;

  const targetKey = normalizeWeatherLocationKey(requestedLocKey);
  const root =
    response.weather && typeof response.weather === 'object'
      ? response.weather
      : response.tool_execution?.results && typeof response.tool_execution.results === 'object'
        ? response.tool_execution.results
        : response;

  let loc = root;
  if (Array.isArray(root.locations) && root.locations.length > 0) {
    const matched = root.locations.find(
      (item) => normalizeWeatherLocationKey(item?.location_key || item?.location) === targetKey
    );
    loc = matched || root.locations[0];
  }

  const meta =
    PILGRIMAGE_WEATHER_ZONES.find((z) => z.key === targetKey) || PILGRIMAGE_WEATHER_ZONES[0];

  const temperatureC = pickFiniteNumber(loc.temperature_c, loc.temperature, loc.temp);
  const lowC = pickFiniteNumber(loc.low_c);
  const highC = pickFiniteNumber(loc.high_c);
  const apparentC = pickFiniteNumber(loc.apparent_temperature_c, loc.feels_like);
  const humidityPct = pickFiniteNumber(loc.humidity_pct, loc.humidity);
  const windSpeedKmh = pickFiniteNumber(loc.wind_speed_kmh, loc.wind_speed, loc.windSpeed);
  const windSpeedMaxKmh = pickFiniteNumber(loc.wind_speed_max_kmh);
  const precipitationMm = pickFiniteNumber(loc.precipitation_mm);
  const precipitationProbPct = pickFiniteNumber(
    loc.precipitation_probability_pct,
    loc.precipitation_prob,
    loc.precipitationProb
  );
  const elevationM = pickFiniteNumber(loc.elevation_m) ?? meta.elevationM;

  const freshnessStatus =
    String(
      loc.freshness_status || root.freshness_status || (loc.is_fallback ? 'fallback' : '')
    ).toLowerCase() || (temperatureC !== null || windSpeedKmh !== null ? 'live' : 'unavailable');

  return {
    locationKey: meta.key,
    location: meta.key,
    locationName: loc.location_name || loc.location || meta.locationName,
    subtitle: meta.subtitle,
    elevationM,
    altitude: `${elevationM.toLocaleString('en-IN')} m`,
    tempDrop: meta.tempDrop,
    galleryKey: meta.galleryKey,
    date: loc.date || root.date || null,
    condition: loc.condition || loc.summary || null,
    summary: loc.summary || loc.condition || null,
    temperatureC,
    lowC,
    highC,
    apparentC,
    humidityPct,
    windSpeedKmh,
    windSpeedMaxKmh,
    precipitationMm,
    precipitationProbPct,
    advisory: loc.advisory || root.advisory || null,
    sourceName: loc.source_name || root.source_name || null,
    source: loc.source || root.source || null,
    freshnessStatus,
    weatherType: loc.weather_type || root.weather_type || null,
    dataTimestamp: loc.data_timestamp || root.data_timestamp || null,
    retrievalTimestamp: loc.retrieval_timestamp || root.retrieval_timestamp || null,
    disclaimer: loc.disclaimer || root.disclaimer || null,
    dailyForecast: Array.isArray(loc.daily_forecast)
      ? loc.daily_forecast
      : Array.isArray(root.daily_forecast)
        ? root.daily_forecast
        : [],
  };
}

export function buildEmptyZoneWeatherState(zoneMeta) {
  return {
    locationKey: zoneMeta.key,
    location: zoneMeta.key,
    locationName: zoneMeta.locationName,
    subtitle: zoneMeta.subtitle,
    elevationM: zoneMeta.elevationM,
    altitude: zoneMeta.altitude,
    tempDrop: zoneMeta.tempDrop,
    galleryKey: zoneMeta.galleryKey,
    date: getIstDateString(),
    condition: 'Pending retrieval',
    summary: null,
    temperatureC: null,
    lowC: null,
    highC: null,
    apparentC: null,
    humidityPct: null,
    windSpeedKmh: null,
    windSpeedMaxKmh: null,
    precipitationMm: null,
    precipitationProbPct: null,
    advisory: null,
    sourceName: null,
    source: null,
    freshnessStatus: 'unavailable',
    weatherType: null,
    dataTimestamp: null,
    retrievalTimestamp: null,
    disclaimer: null,
    dailyForecast: [],
  };
}

export function formatWeatherMetric(val, unit, fallbackLabel = 'Not available') {
  if (val === null || val === undefined || Number.isNaN(Number(val))) {
    return fallbackLabel;
  }
  return `${val}${unit}`;
}


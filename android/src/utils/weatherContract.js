/**
 * android/src/utils/weatherContract.js
 *
 * Canonical Weather Contract, IST (Asia/Kolkata) Date Rollover Helper,
 * Reference Pilgrimage Elevations, and Null-Safe Location Detail Builder.
 *
 * Truth-in-data guarantees:
 * - Aligns strictly with weather.py elevations: Katra (750 m), Ardhkuwari (1,400 m),
 *   Vaishno Devi Bhawan (1,585 m), Bhairon Temple (2,011 m).
 * - Preserves genuine numeric zero readings (0°C, 0.0 km/h, 0%) while marking null/missing as unavailable.
 * - Never fabricates dummy weather temperatures, humidity, or wind speeds.
 */

export const WEATHER_STALE_INTERVAL_MS = 20 * 60 * 1000; // 20 minutes refresh window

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

/**
 * Computes YYYY-MM-DD in India Standard Time (Asia/Kolkata, UTC+05:30).
 * Ensures 19:00 UTC rolls over cleanly to 00:30 IST next day.
 */
export function getIstDateString(inputDate = new Date()) {
  const d = inputDate instanceof Date ? inputDate : new Date(inputDate);
  const utcMs = d.getTime();
  const istMs = utcMs + 330 * 60 * 1000; // +05:30 fixed IST offset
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

  const freshnessStatus = String(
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

export function buildLocationWeatherDetailViewModel(zone) {
  if (!zone) return null;
  const isFallback = zone.freshnessStatus === 'fallback' || zone.weatherType === 'seasonal_estimate';
  const unavailLabel = isFallback ? 'Not available (seasonal estimate)' : 'Unavailable';

  const currentTempDisplay =
    zone.temperatureC !== null && zone.temperatureC !== undefined
      ? `${Math.round(zone.temperatureC)}°C`
      : isFallback
        ? 'Seasonal estimate only'
        : 'Unavailable';

  const rangeDisplay =
    zone.lowC !== null && zone.highC !== null
      ? `${zone.lowC}°C – ${zone.highC}°C`
      : 'Unavailable';

  const rows = [
    { label: 'Location', value: zone.locationName },
    { label: 'Elevation', value: `${zone.elevationM} m (${zone.tempDrop})` },
    { label: 'Forecast Date (IST)', value: zone.date || getIstDateString() },
    { label: 'Current Temperature', value: currentTempDisplay },
    { label: "Today's Min / Max", value: rangeDisplay },
    { label: 'Weather Condition', value: zone.condition || 'Unavailable' },
    { label: 'Humidity', value: formatWeatherMetric(zone.humidityPct, '%', unavailLabel) },
    { label: 'Current Wind Speed', value: formatWeatherMetric(zone.windSpeedKmh, ' km/h', unavailLabel) },
    ...(zone.windSpeedMaxKmh !== null && zone.windSpeedMaxKmh !== undefined
      ? [{ label: 'Daily Max Wind Speed', value: `${zone.windSpeedMaxKmh} km/h` }]
      : []),
    {
      label: 'Precipitation & Chance',
      value:
        zone.precipitationProbPct !== null || zone.precipitationMm !== null
          ? `${zone.precipitationProbPct !== null ? `${zone.precipitationProbPct}%` : unavailLabel}${zone.precipitationMm !== null ? ` (${zone.precipitationMm} mm)` : ''}`
          : unavailLabel,
    },
    { label: 'Data Source', value: zone.sourceName || 'Open-Meteo Weather API' },
    {
      label: 'Freshness Status',
      value:
        zone.freshnessStatus === 'live'
          ? 'Live API Forecast'
          : zone.freshnessStatus === 'cached'
            ? 'Cached Live Forecast'
            : zone.freshnessStatus === 'stale'
              ? 'Stale Cached Data'
              : zone.freshnessStatus === 'fallback'
                ? 'Seasonal Climate Estimate'
                : 'Unavailable',
    },
    ...(zone.retrievalTimestamp ? [{ label: 'Last Updated', value: zone.retrievalTimestamp }] : []),
    ...(zone.dataTimestamp ? [{ label: 'Provider Timestamp', value: zone.dataTimestamp }] : []),
  ];

  return {
    title: zone.locationName,
    subtitle: zone.subtitle || zone.altitude,
    galleryKey: zone.galleryKey,
    freshnessStatus: zone.freshnessStatus,
    rows,
    dailyForecast: Array.isArray(zone.dailyForecast) ? zone.dailyForecast : [],
    advisory: zone.advisory || null,
    disclaimer: zone.disclaimer || null,
  };
}

/**
 * Formats the honest freshness/timestamp banner label for WeatherScreen (REF-12).
 * Only displays a live observation timestamp when at least one record has
 * freshnessStatus === 'live' AND a valid source retrievalTimestamp / dataTimestamp.
 * Never stamps wall-clock device time onto seasonal fallback responses.
 */
export function formatWeatherStatusLabel(weatherItems = [], istDate = getIstDateString()) {
  const list = Array.isArray(weatherItems) ? weatherItems : [weatherItems].filter(Boolean);
  if (list.length === 0) return '';

  const liveWithTimestamp = list.find((item) => {
    if (!item || item.freshnessStatus !== 'live') return false;
    const rawTs = item.retrievalTimestamp || item.dataTimestamp;
    if (!rawTs) return false;
    const parsed = new Date(rawTs);
    return !Number.isNaN(parsed.getTime());
  });

  if (liveWithTimestamp) {
    const parsed = new Date(liveWithTimestamp.retrievalTimestamp || liveWithTimestamp.dataTimestamp);
    const timeStr = parsed.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    return `Live observation: ${timeStr} (IST ${istDate})`;
  }

  const hasCached = list.some((item) => item?.freshnessStatus === 'cached' || item?.freshnessStatus === 'stale');
  if (hasCached) {
    const tsItem = list.find((item) => item?.retrievalTimestamp || item?.dataTimestamp);
    const rawTs = tsItem?.retrievalTimestamp || tsItem?.dataTimestamp;
    const parsed = rawTs ? new Date(rawTs) : null;
    if (parsed && !Number.isNaN(parsed.getTime())) {
      const timeStr = parsed.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      return `Cached forecast (${timeStr} · IST ${istDate})`;
    }
    return `Cached forecast (IST ${istDate})`;
  }

  const hasFallback = list.some((item) => item?.freshnessStatus === 'fallback' || item?.weatherType === 'seasonal_estimate');
  if (hasFallback) {
    return `Seasonal climate estimates · Live observation unavailable (IST ${istDate})`;
  }

  return '';
}



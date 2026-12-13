import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  PILGRIMAGE_WEATHER_ZONES,
  getIstDateString,
  extractCanonicalWeatherRecord,
  formatWeatherMetric,
} from '../utils/weatherContract.js';
import {
  CURATED_KATRA_ACCOMMODATIONS,
  ACCOMMODATION_CATEGORIES,
  mergeAccommodationsCatalog,
} from '../utils/accommodationCatalog.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FRONTEND_SRC = path.resolve(__dirname, '..');

test('Phase 8.8.143 Web Weather: IST rollover, elevation parity, canonical parsing & 0-preservation', () => {
  assert.equal(getIstDateString('2026-12-12T19:00:00.000Z'), '2026-12-13');
  assert.deepEqual(
    PILGRIMAGE_WEATHER_ZONES.map((z) => [z.key, z.elevationM]),
    [
      ['katra', 750],
      ['ardhkuwari', 1400],
      ['bhawan', 1585],
      ['bhairon', 2011],
    ]
  );

  // Genuine 0.0 km/h wind speed preserved
  const liveZeroWind = extractCanonicalWeatherRecord(
    {
      weather: {
        locations: [
          {
            location_key: 'bhawan',
            location: 'Vaishno Devi Bhawan',
            elevation_m: 1585,
            temperature_c: 0,
            low_c: -1,
            high_c: 6,
            humidity_pct: 58,
            wind_speed_kmh: 0.0,
            precipitation_probability_pct: 0,
            freshness_status: 'live',
          },
        ],
      },
    },
    'bhawan'
  );
  assert.equal(liveZeroWind.temperatureC, 0);
  assert.equal(liveZeroWind.windSpeedKmh, 0);
  assert.equal(liveZeroWind.precipitationProbPct, 0);
  assert.equal(formatWeatherMetric(0, ' km/h', 'Unavailable'), '0 km/h');

  // Missing fallback values stay null (never replaced by fake defaults)
  const fallbackRec = extractCanonicalWeatherRecord(
    {
      location_key: 'katra',
      low_c: 5,
      high_c: 16,
      temperature_c: null,
      humidity_pct: null,
      wind_speed_kmh: null,
      freshness_status: 'fallback',
      weather_type: 'seasonal_estimate',
    },
    'katra'
  );
  assert.equal(fallbackRec.windSpeedKmh, null);
  assert.equal(fallbackRec.humidityPct, null);
  assert.equal(formatWeatherMetric(fallbackRec.windSpeedKmh, ' km/h', 'Not available (seasonal estimate)'), 'Not available (seasonal estimate)');

  // Web WeatherView + chat WeatherCard implement modal & canonical keys
  const viewSrc = fs.readFileSync(path.join(FRONTEND_SRC, 'components/WeatherView.jsx'), 'utf8');
  const cardSrc = fs.readFileSync(path.join(FRONTEND_SRC, 'components/chat/cards/WeatherCard.jsx'), 'utf8');
  assert.ok(viewSrc.includes('weather-location-details-modal'));
  assert.ok(viewSrc.includes('visibilitychange'));
  assert.ok(cardSrc.includes('extractCanonicalWeatherRecord'));
});

test('Phase 8.8.143 Web Accommodation: Exposes >= 10 unique properties without duplication or truncation', () => {
  assert.ok(CURATED_KATRA_ACCOMMODATIONS.length >= 10);
  assert.equal(CURATED_KATRA_ACCOMMODATIONS.length, 15);
  const ids = CURATED_KATRA_ACCOMMODATIONS.map((h) => h.property_id);
  assert.equal(new Set(ids).size, 15);
  assert.ok(ACCOMMODATION_CATEGORIES.includes('Mid-Range'));

  const merged = mergeAccommodationsCatalog(
    [
      {
        property_id: 'SMVDSB_NIHARIKA_COMPLEX',
        name: 'Niharika Complex (Yatri Niwas, Shakti Bhawan & Ashirwad)',
        category: 'Dharamshala',
        price_per_night: 150,
        availability_status: 'NOT_CHECKED',
        rooms_available: null,
      },
    ],
    CURATED_KATRA_ACCOMMODATIONS
  );
  assert.equal(merged.length, 15, 'Remote sync must deduplicate instead of creating duplicates');

  const accomViewSrc = fs.readFileSync(path.join(FRONTEND_SRC, 'components/AccommodationView.jsx'), 'utf8');
  assert.ok(!accomViewSrc.includes('slice(0, 10)'), 'AccommodationView must not truncate remote hotels');
  assert.ok(accomViewSrc.includes('CURATED_KATRA_ACCOMMODATIONS'));
});


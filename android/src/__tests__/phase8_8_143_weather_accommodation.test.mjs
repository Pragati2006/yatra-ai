import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  PILGRIMAGE_WEATHER_ZONES,
  getIstDateString,
  extractCanonicalWeatherRecord,
  buildLocationWeatherDetailViewModel,
} from '../utils/weatherContract.js';
import {
  CURATED_KATRA_ACCOMMODATIONS,
  mergeAccommodationsCatalog,
} from '../utils/accommodationCatalog.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ANDROID_SRC = path.resolve(__dirname, '..');

test('Phase 8.8.143 Android Weather: Canonical contract, IST cache key, 0-preservation & all 4 location details', () => {
  assert.equal(getIstDateString('2026-12-12T19:00:00.000Z'), '2026-12-13');
  const apiSrc = fs.readFileSync(path.join(ANDROID_SRC, 'services/api.js'), 'utf8');
  assert.ok(apiSrc.includes('getApiIstDateString'), 'Android API client must include IST date key generator');
  assert.ok(apiSrc.includes('weather:${activeBaseUrl}:${normLoc}:${dateStr}'), 'Android weather cache key must include IST date');
  assert.ok(apiSrc.includes('force_refresh: true'), 'Android weather refresh must forward force_refresh flag');

  for (const zone of PILGRIMAGE_WEATHER_ZONES) {
    const rec = extractCanonicalWeatherRecord(
      {
        weather: {
          locations: [
            {
              location_key: zone.key,
              location: zone.locationName,
              elevation_m: zone.elevationM,
              date: '2026-12-13',
              temperature_c: zone.key === 'bhairon' ? 0 : 12,
              low_c: -2,
              high_c: 14,
              humidity_pct: 60,
              wind_speed_kmh: zone.key === 'katra' ? 0 : 14,
              wind_speed_max_kmh: 18,
              precipitation_probability_pct: 15,
              precipitation_mm: 0.4,
              freshness_status: 'live',
              daily_forecast: [{ date: '2026-12-14', low_c: 0, high_c: 13, condition: 'Clear sky', precipitation_probability_pct: 0 }],
            },
          ],
        },
      },
      zone.key
    );
    const vm = buildLocationWeatherDetailViewModel(rec);
    assert.equal(vm.title, zone.locationName);
    assert.ok(vm.rows.some((r) => r.label === 'Elevation' && r.value.includes(String(zone.elevationM))));
    assert.equal(vm.dailyForecast.length, 1);
    if (zone.key === 'katra') {
      assert.ok(vm.rows.some((r) => r.label === 'Current Wind Speed' && r.value === '0 km/h'));
    }
  }

  const screenSrc = fs.readFileSync(path.join(ANDROID_SRC, 'screens/WeatherScreen.jsx'), 'utf8');
  const cardSrc = fs.readFileSync(path.join(ANDROID_SRC, 'components/WeatherCard.jsx'), 'utf8');
  assert.ok(screenSrc.includes('AppState.addEventListener'));
  assert.ok(screenSrc.includes("navigation.addListener('focus'"));
  assert.ok(screenSrc.includes('LOCATION WEATHER DETAILS'));
  assert.ok(cardSrc.includes('onPressDetails'));
});

test('Phase 8.8.143 Android Accommodation: Exposes 15 unique genuine properties across Accommodation & Booking screens', () => {
  assert.ok(CURATED_KATRA_ACCOMMODATIONS.length >= 10);
  assert.equal(CURATED_KATRA_ACCOMMODATIONS.length, 15);
  const ids = CURATED_KATRA_ACCOMMODATIONS.map((h) => h.property_id);
  const names = CURATED_KATRA_ACCOMMODATIONS.map((h) => h.name);
  assert.equal(new Set(ids).size, 15);
  assert.equal(new Set(names).size, 15);

  const zoneConnect = CURATED_KATRA_ACCOMMODATIONS.find((p) => p.property_id === 'HTL_ZONE_CONNECT_KATRA');
  assert.equal(zoneConnect.phone, null, 'Missing phone must remain null');
  assert.equal(zoneConnect.availability_status, 'NOT_CHECKED');

  const merged = mergeAccommodationsCatalog([], CURATED_KATRA_ACCOMMODATIONS);
  assert.equal(merged.length, 15);

  const accomSrc = fs.readFileSync(path.join(ANDROID_SRC, 'screens/AccommodationScreen.jsx'), 'utf8');
  const bookingSrc = fs.readFileSync(path.join(ANDROID_SRC, 'screens/BookingScreen.jsx'), 'utf8');
  assert.ok(accomSrc.includes('CURATED_KATRA_ACCOMMODATIONS'));
  assert.ok(bookingSrc.includes('CURATED_KATRA_ACCOMMODATIONS'));
});

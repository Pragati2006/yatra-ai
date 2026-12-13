import React, { useState, useEffect, useRef } from 'react';
import { CloudSun, Mountain, Wind, Droplets, RefreshCw, AlertTriangle, ArrowLeft, X, Calendar } from 'lucide-react';
import { getWeather } from '../services/api';
import { useLanguage } from '../i18n/LanguageContext';
import {
  PILGRIMAGE_WEATHER_ZONES,
  WEATHER_STALE_INTERVAL_MS,
  getIstDateString,
  buildEmptyZoneWeatherState,
  extractCanonicalWeatherRecord,
  formatWeatherMetric,
} from '../utils/weatherContract';

const LOCATION_IMAGES = {
  katra: '/assets/images/places/' + encodeURI('vaishno devi.jpg'),
  ardhkuwari: '/assets/images/places/' + encodeURI('Ardhkuwari, Maa Vaishno Devi!.jpg'),
  bhawan: '/assets/images/places/' + encodeURI('vaishno devi.jpg'),
  bhairon: '/assets/images/places/' + encodeURI('Bhairavnath Temple.png'),
};

function readWebWeatherCache(istDateStr) {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return null;
    const raw = window.sessionStorage.getItem(`yatra_web_weather_all_${istDateStr}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.ts !== 'number' || !Array.isArray(parsed.zones)) return null;
    if (Date.now() - parsed.ts > WEATHER_STALE_INTERVAL_MS) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeWebWeatherCache(istDateStr, zones) {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return;
    window.sessionStorage.setItem(
      `yatra_web_weather_all_${istDateStr}`,
      JSON.stringify({ ts: Date.now(), istDate: istDateStr, zones })
    );
  } catch {
    // Ignore storage quota errors cleanly
  }
}

function getFreshnessStyle(freshnessStatus) {
  switch (freshnessStatus) {
    case 'live':
      return { bg: '#DCFCE7', color: '#166534', border: '#BBF7D0', label: 'Live API' };
    case 'cached':
      return { bg: '#DBEAFE', color: '#1E40AF', border: '#BFDBFE', label: 'Cached' };
    case 'stale':
      return { bg: '#FEF3C7', color: '#92400E', border: '#FDE68A', label: 'Stale' };
    case 'fallback':
      return { bg: '#FFF7ED', color: '#9A3412', border: '#FED7AA', label: 'Seasonal Estimate' };
    default:
      return { bg: '#F3F4F6', color: '#4B5563', border: '#D1D5DB', label: 'Unavailable' };
  }
}

export default function WeatherView({ onReturnToAssistant }) {
  const { isRTL, t } = useLanguage();
  const [istDate, setIstDate] = useState(() => getIstDateString());
  const [zones, setZones] = useState(() => {
    const cached = readWebWeatherCache(getIstDateString());
    return cached ? cached.zones : PILGRIMAGE_WEATHER_ZONES.map(buildEmptyZoneWeatherState);
  });
  const [loading, setLoading] = useState(false);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [selectedLocKey, setSelectedLocKey] = useState(null);
  const lastFetchedRef = useRef({ ts: 0, istDate: getIstDateString() });

  const fetchLiveForecasts = async ({ forceRefresh = false } = {}) => {
    const currentIst = getIstDateString();
    setIstDate(currentIst);

    if (!forceRefresh) {
      const cached = readWebWeatherCache(currentIst);
      if (cached) {
        setZones(cached.zones);
        lastFetchedRef.current = { ts: cached.ts, istDate: currentIst };
        setLastUpdated(new Date(cached.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
        return;
      }
    }

    setLoading(true);
    try {
      const allData = await getWeather('all', { forceRefresh });
      let updatedZones = null;
      if (allData) {
        const mapped = PILGRIMAGE_WEATHER_ZONES.map(
          (meta) => extractCanonicalWeatherRecord(allData, meta.key) || buildEmptyZoneWeatherState(meta)
        );
        if (mapped.some((z) => z.temperatureC !== null || z.lowC !== null || z.retrievalTimestamp)) {
          updatedZones = mapped;
        }
      }

      if (!updatedZones) {
        updatedZones = await Promise.all(
          PILGRIMAGE_WEATHER_ZONES.map(async (meta) => {
            try {
              const single = await getWeather(meta.key, { forceRefresh });
              return extractCanonicalWeatherRecord(single, meta.key) || buildEmptyZoneWeatherState(meta);
            } catch {
              return buildEmptyZoneWeatherState(meta);
            }
          })
        );
      }

      const anySuccess = updatedZones.some(
        (z) => z.temperatureC !== null || z.lowC !== null || z.retrievalTimestamp
      );
      if (anySuccess) {
        setZones(updatedZones);
        const ts = Date.now();
        lastFetchedRef.current = { ts, istDate: currentIst };
        writeWebWeatherCache(currentIst, updatedZones);
        const retTs = updatedZones.find((z) => z.retrievalTimestamp)?.retrievalTimestamp;
        setLastUpdated(
          retTs
            ? new Date(retTs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
            : new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        );
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchLiveForecasts({ forceRefresh: false });
    const onVisChange = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        const curIst = getIstDateString();
        const ageMs = Date.now() - lastFetchedRef.current.ts;
        if (curIst !== lastFetchedRef.current.istDate || ageMs >= WEATHER_STALE_INTERVAL_MS) {
          fetchLiveForecasts({ forceRefresh: curIst !== lastFetchedRef.current.istDate });
        }
      }
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisChange);
    }
    return () => {
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisChange);
      }
    };
  }, []);

  const selectedZone = zones.find((z) => z.locationKey === selectedLocKey) || null;

  return (
    <div data-testid="weather-view-screen" style={{ maxWidth: '1100px', margin: '0 auto', padding: '1.25rem 1rem', width: '100%' }}>
      {/* Navigation and Title Bar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem', flexWrap: 'wrap', gap: '10px' }}>
        <div>
          {onReturnToAssistant && (
            <button
              type="button"
              data-testid="weather-back-btn"
              onClick={onReturnToAssistant}
              className="btn btn-secondary"
              style={{ fontSize: '0.82rem', padding: '0.4rem 0.85rem', marginBottom: '0.5rem', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
            >
              <ArrowLeft size={14} style={{ transform: isRTL ? 'rotate(180deg)' : 'none' }} /> {t('common.backToAssistant', 'Return to Yatra AI Companion')}
            </button>
          )}
          <h1 style={{ fontFamily: 'var(--font-serif, Cinzel, serif)', fontSize: '1.65rem', fontWeight: 800, color: 'var(--royal-plum, #54152D)', margin: 0 }}>
            {t('weather.title', 'Vaishno Devi Multi-Altitude Weather')}
          </h1>
          <p style={{ fontSize: '0.84rem', color: 'var(--text-muted, #6B5C5C)', marginTop: '4px', margin: 0 }}>
            {t('weather.subtitle', 'Elevation-aware forecasts from Katra (750 m) to Bhairon Temple (2,011 m). Tap any location card for detailed conditions.')} · IST {istDate}
          </p>
        </div>

        <button
          type="button"
          data-testid="weather-refresh-btn"
          onClick={() => fetchLiveForecasts({ forceRefresh: true })}
          disabled={loading}
          style={{
            background: '#FFFFFF',
            border: '1.5px solid #A3826C',
            borderRadius: '8px',
            padding: '6px 14px',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            fontSize: '0.82rem',
            fontWeight: 700,
            color: '#54152D',
            cursor: 'pointer',
          }}
        >
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          <span>{loading ? 'Refreshing...' : 'Refresh Weather'}</span>
        </button>
      </div>

      {/* Elevation Zones Grid */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
          gap: '16px',
          marginBottom: '1.75rem',
        }}
      >
        {zones.map((zone) => {
          const isFallback = zone.freshnessStatus === 'fallback' || zone.weatherType === 'seasonal_estimate';
          const naLabel = isFallback ? 'N/A (Seasonal)' : 'Unavailable';
          const badgeStyle = getFreshnessStyle(zone.freshnessStatus);
          const primaryTemp =
            zone.temperatureC !== null
              ? `${Math.round(zone.temperatureC)}°C`
              : zone.lowC !== null && zone.highC !== null
                ? `${zone.lowC}–${zone.highC}°`
                : '--';

          return (
            <div
              key={zone.locationKey}
              role="button"
              tabIndex={0}
              data-testid={`weather-zone-card-${zone.locationKey}`}
              onClick={() => setSelectedLocKey(zone.locationKey)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setSelectedLocKey(zone.locationKey);
                }
              }}
              style={{
                background: '#FFFCF9',
                border: '1.5px solid #DFCFC1',
                borderRadius: '14px',
                padding: '1.15rem',
                boxShadow: '0 2px 10px rgba(84, 21, 45, 0.04)',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                cursor: 'pointer',
              }}
            >
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '8px', gap: '6px' }}>
                  <span
                    style={{
                      background: '#F7F1EB',
                      color: '#54152D',
                      fontSize: '0.7rem',
                      fontWeight: 700,
                      padding: '2px 8px',
                      borderRadius: '6px',
                      border: '1px solid #A3826C',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                    }}
                  >
                    <Mountain size={11} /> {zone.altitude}
                  </span>
                  <span
                    style={{
                      fontSize: '0.68rem',
                      background: badgeStyle.bg,
                      color: badgeStyle.color,
                      border: `1px solid ${badgeStyle.border}`,
                      padding: '2px 8px',
                      borderRadius: '999px',
                      fontWeight: 700,
                    }}
                  >
                    ● {badgeStyle.label}
                  </span>
                </div>

                <h2 style={{ fontSize: '1.1rem', fontWeight: 800, color: '#54152D', margin: '0 0 4px 0' }}>
                  {zone.locationName}
                </h2>

                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', margin: '8px 0' }}>
                  <CloudSun size={28} color="#A3826C" />
                  <span style={{ fontSize: '1.65rem', fontWeight: 800, color: '#1B4965' }}>
                    {primaryTemp}
                  </span>
                  <span style={{ fontSize: '0.84rem', color: '#4A5568', fontWeight: 600 }}>
                    {zone.condition || 'Unavailable'}
                  </span>
                </div>

                {zone.lowC !== null && zone.highC !== null ? (
                  <div style={{ fontSize: '0.74rem', color: '#6E5A50', fontWeight: 600, marginBottom: '4px' }}>
                    Min / Max: {zone.lowC}°C – {zone.highC}°C
                  </div>
                ) : null}

                <div style={{ display: 'flex', gap: '12px', fontSize: '0.75rem', color: '#4A5568', margin: '6px 0 12px 0', flexWrap: 'wrap' }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                    <Droplets size={13} color="#2B6CB0" /> {formatWeatherMetric(zone.humidityPct, '%', naLabel)} Humidity
                  </span>
                  <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                    <Wind size={13} color="#4A5568" /> {formatWeatherMetric(zone.windSpeedKmh, ' km/h', naLabel)} Wind
                  </span>
                </div>
              </div>

              <div>
                <div
                  style={{
                    background: '#F7F1EB',
                    borderTop: '1px solid #EBE1D0',
                    padding: '8px',
                    borderRadius: '8px',
                    fontSize: '0.75rem',
                    color: '#744210',
                    lineHeight: 1.4,
                    marginBottom: '8px',
                  }}
                >
                  <div style={{ fontWeight: 700, marginBottom: '2px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                    <AlertTriangle size={12} color="#C05621" /> Advisory:
                  </div>
                  {zone.advisory || 'Tap for detailed weather advisories and multi-day outlook.'}
                </div>
                <div style={{ textAlign: 'right', fontSize: '0.76rem', fontWeight: 800, color: '#54152D' }}>
                  View Location Details →
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Footer Info */}
      <div style={{ textAlign: 'center', fontSize: '0.75rem', color: 'var(--text-muted, #6B5C5C)' }}>
        Data Source: Open-Meteo Elevation-Aware Meteorological API {lastUpdated ? `· Last checked ${lastUpdated} (IST ${istDate})` : ''}
      </div>

      {/* LOCATION WEATHER DETAILS MODAL */}
      {selectedZone && (
        <div
          data-testid="weather-location-details-modal"
          onClick={() => setSelectedLocKey(null)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(26, 10, 16, 0.6)',
            zIndex: 9999,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: '#FFFCF9',
              borderRadius: '16px',
              maxWidth: '580px',
              width: '100%',
              maxHeight: '86vh',
              overflowY: 'auto',
              padding: '1.25rem',
              border: '1px solid #DFCFC1',
              boxShadow: '0 14px 40px rgba(0,0,0,0.28)',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '10px' }}>
              <div>
                <div style={{ fontSize: '0.7rem', fontWeight: 800, color: '#A3826C', letterSpacing: '0.06em' }}>
                  LOCATION WEATHER DETAILS
                </div>
                <h2 style={{ fontSize: '1.2rem', fontWeight: 800, color: '#54152D', margin: '4px 0 2px' }}>
                  {selectedZone.locationName}
                </h2>
                <div style={{ fontSize: '0.82rem', color: '#6E5A50' }}>
                  {selectedZone.subtitle} · {selectedZone.altitude}
                </div>
              </div>
              <div style={{ display: 'flex', gap: '6px' }}>
                <button
                  type="button"
                  aria-label={`Refresh ${selectedZone.locationName}`}
                  onClick={() => fetchLiveForecasts({ forceRefresh: true })}
                  style={{ background: '#F7F1EB', border: '1px solid #A3826C', borderRadius: '999px', width: '32px', height: '32px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: '#54152D' }}
                >
                  <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
                </button>
                <button
                  type="button"
                  aria-label="Close weather details"
                  onClick={() => setSelectedLocKey(null)}
                  style={{ background: '#F7F1EB', border: '1px solid #A3826C', borderRadius: '999px', width: '32px', height: '32px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: '#54152D' }}
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            {LOCATION_IMAGES[selectedZone.locationKey] && (
              <img
                src={LOCATION_IMAGES[selectedZone.locationKey]}
                alt={selectedZone.locationName}
                style={{ width: '100%', height: '165px', objectFit: 'cover', borderRadius: '12px' }}
              />
            )}

            {(() => {
              const isFb = selectedZone.freshnessStatus === 'fallback' || selectedZone.weatherType === 'seasonal_estimate';
              const unavail = isFb ? 'Not available (seasonal estimate)' : 'Unavailable';
              return (
                <div style={{ background: '#F7F1EB', borderRadius: '10px', padding: '10px 12px', fontSize: '0.82rem', display: 'grid', gap: '6px' }}>
                  <div><strong>Elevation:</strong> {selectedZone.elevationM} m ({selectedZone.tempDrop})</div>
                  <div><strong>Forecast Date (IST):</strong> {selectedZone.date || istDate}</div>
                  <div><strong>Current Temperature:</strong> {selectedZone.temperatureC !== null ? `${selectedZone.temperatureC}°C` : unavail}</div>
                  <div><strong>Today&apos;s Min / Max:</strong> {selectedZone.lowC !== null && selectedZone.highC !== null ? `${selectedZone.lowC}°C – ${selectedZone.highC}°C` : unavail}</div>
                  <div><strong>Condition:</strong> {selectedZone.condition || 'Unavailable'}</div>
                  <div><strong>Humidity:</strong> {formatWeatherMetric(selectedZone.humidityPct, '%', unavail)}</div>
                  <div><strong>Current Wind Speed:</strong> {formatWeatherMetric(selectedZone.windSpeedKmh, ' km/h', unavail)}</div>
                  {selectedZone.windSpeedMaxKmh !== null && (
                    <div><strong>Daily Max Wind Speed:</strong> {selectedZone.windSpeedMaxKmh} km/h</div>
                  )}
                  <div>
                    <strong>Precipitation &amp; Chance:</strong>{' '}
                    {selectedZone.precipitationProbPct !== null || selectedZone.precipitationMm !== null
                      ? `${selectedZone.precipitationProbPct !== null ? `${selectedZone.precipitationProbPct}%` : unavail}${selectedZone.precipitationMm !== null ? ` (${selectedZone.precipitationMm} mm)` : ''}`
                      : unavail}
                  </div>
                  <div><strong>Weather Source:</strong> {selectedZone.sourceName || 'Open-Meteo Weather API'}</div>
                  <div><strong>Freshness Status:</strong> {getFreshnessStyle(selectedZone.freshnessStatus).label}</div>
                  {selectedZone.retrievalTimestamp && (
                    <div><strong>Last Updated:</strong> {selectedZone.retrievalTimestamp}</div>
                  )}
                </div>
              );
            })()}

            {Array.isArray(selectedZone.dailyForecast) && selectedZone.dailyForecast.length > 0 && (
              <div>
                <div style={{ fontSize: '0.82rem', fontWeight: 800, color: '#54152D', marginBottom: '6px', display: 'flex', alignItems: 'center', gap: '5px' }}>
                  <Calendar size={14} /> Upcoming Days Forecast
                </div>
                <div style={{ display: 'grid', gap: '6px' }}>
                  {selectedZone.dailyForecast.map((day, idx) => (
                    <div key={`${day.date}-${idx}`} style={{ background: '#FFFFFF', border: '1px solid #E5D8CE', borderRadius: '8px', padding: '7px 10px', fontSize: '0.78rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span><strong>{day.date}</strong> · {day.condition || 'Forecast'}</span>
                      <span style={{ fontWeight: 800, color: '#54152D' }}>
                        {day.low_c !== null && day.high_c !== null ? `${day.low_c}°C – ${day.high_c}°C` : '--'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {selectedZone.advisory && (
              <div style={{ background: '#FFFBEB', border: '1px solid #FDE68A', borderRadius: '10px', padding: '10px', fontSize: '0.78rem', color: '#78350F' }}>
                <strong>Pilgrim Precautions:</strong> {selectedZone.advisory}
              </div>
            )}

            {selectedZone.disclaimer && (
              <div style={{ fontSize: '0.72rem', color: '#6E5A50', fontStyle: 'italic' }}>
                {selectedZone.disclaimer}
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', paddingTop: '8px', borderTop: '1px solid #EAE0D6' }}>
              <button
                type="button"
                onClick={() => setSelectedLocKey(null)}
                style={{ background: '#54152D', border: 'none', borderRadius: '8px', padding: '8px 18px', fontSize: '0.82rem', fontWeight: 700, color: '#F7F1EB', cursor: 'pointer' }}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

import React from 'react';
import { CloudSun, Mountain, AlertTriangle } from 'lucide-react';
import FreshnessIndicator from '../provenance/FreshnessIndicator';
import { formatTimestamp } from '../provenance/provenanceUtils';
import { extractCanonicalWeatherRecord, formatWeatherMetric } from '../../../utils/weatherContract';

/**
 * Structured Weather Summary Card for AI Chat stream.
 * Displays elevation-aware weather conditions alongside honest source and freshness attribution.
 */
export default function WeatherCard({ weatherData }) {
  if (!weatherData) return null;

  const canonical = extractCanonicalWeatherRecord(weatherData, weatherData.location_key || weatherData.location) || {};
  const loc = weatherData.location_name || weatherData.location || canonical.locationName || 'Katra Town';

  const curTempNum = canonical.temperatureC;
  const lowC = canonical.lowC;
  const highC = canonical.highC;
  const tempDisplay =
    curTempNum !== null
      ? `${curTempNum}°C`
      : lowC !== null && highC !== null
        ? `${lowC}–${highC}°C`
        : (weatherData.temperature || weatherData.temp || '--');

  const condition = canonical.condition || weatherData.condition || weatherData.weather || 'Weather Update';
  const forecast = weatherData.forecast || canonical.summary || '';
  const advisory = canonical.advisory || weatherData.advisory || null;

  const isFallback =
    canonical.freshnessStatus === 'fallback' ||
    canonical.weatherType === 'seasonal_estimate' ||
    weatherData.is_fallback ||
    weatherData.status === 'FALLBACK';
  const isCached = !isFallback && (weatherData.is_cached || canonical.freshnessStatus === 'cached');
  const isStale = !isFallback && canonical.freshnessStatus === 'stale';
  const freshness = isFallback ? 'fallback' : (isStale ? 'stale' : (isCached ? 'cached' : 'live'));
  const sourceType = isFallback ? 'curated_data' : (isCached || isStale ? 'cached_api' : 'live_api');
  const provider = weatherData.provider || canonical.sourceName || (isFallback ? 'Climatological Model' : 'Open-Meteo High-Resolution API');
  const formattedTime = formatTimestamp(canonical.retrievalTimestamp || weatherData.timestamp);
  const elevation = canonical.elevationM ? `${canonical.elevationM}m` : (weatherData.elevation || null);

  const naLabel = isFallback ? 'Not available (seasonal estimate)' : 'Not available';
  const windStr = formatWeatherMetric(canonical.windSpeedKmh, ' km/h', naLabel);
  const humidityStr = canonical.humidityPct !== null ? `${canonical.humidityPct}%` : null;

  return (
    <div
      data-testid="chat-weather-card"
      style={{
        marginTop: '0.65rem',
        background: 'linear-gradient(135deg, #F0F7FF 0%, #E8F1FC 100%)',
        border: '1px solid #B8D5E5',
        borderRadius: '12px',
        padding: '10px 14px',
        boxShadow: '0 2px 6px rgba(0, 0, 0, 0.04)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
          <CloudSun size={18} color="#1B4965" />
          <span style={{ fontWeight: 700, fontSize: '0.84rem', color: '#1B4965' }}>
            Weather: {loc}
          </span>
          {elevation && (
            <span
              style={{
                fontSize: '0.68rem',
                padding: '1px 5px',
                borderRadius: '4px',
                background: '#D9E8F5',
                color: '#1B4965',
                fontWeight: 600,
                display: 'inline-flex',
                alignItems: 'center',
                gap: '3px',
              }}
            >
              <Mountain size={11} /> {elevation}
            </span>
          )}
        </div>
        <span style={{ fontWeight: 800, fontSize: '1.05rem', color: '#0F3057' }}>
          {tempDisplay}
        </span>
      </div>

      <div style={{ fontSize: '0.8rem', color: '#2B4162', lineHeight: 1.4 }}>
        <b>Condition:</b> {condition}{forecast && forecast !== condition ? ` — ${forecast}` : ''}
      </div>

      <div style={{ fontSize: '0.74rem', color: '#3A5A78', marginTop: '4px' }}>
        <b>Wind:</b> {windStr}{humidityStr ? ` · Humidity: ${humidityStr}` : ''}
        {canonical.date ? ` · Date: ${canonical.date}` : ''}
      </div>

      {advisory && (
        <div style={{ marginTop: '4px', fontSize: '0.74rem', color: '#C0392B', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '4px' }}>
          <AlertTriangle size={12} color="#C0392B" />
          <span>Trek Advisory: {advisory}</span>
        </div>
      )}

      {/* Provenance strip */}
      <div
        style={{
          marginTop: '8px',
          paddingTop: '6px',
          borderTop: '1px solid rgba(184, 213, 229, 0.6)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '4px',
          fontSize: '0.68rem',
          color: '#3A5A78',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <FreshnessIndicator
            freshnessStatus={freshness}
            sourceType={sourceType}
            customText={isFallback ? 'Seasonal Estimate' : (isStale ? 'Stale Cache' : (isCached ? 'Cached API' : 'Live API'))}
          />
          <span>• {provider}</span>
        </div>
        {formattedTime && (
          <span>Updated: {formattedTime}</span>
        )}
      </div>
    </div>
  );
}

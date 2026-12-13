import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { colors } from '../theme/colors';
import {
  CloudRainIcon,
  SnowIcon,
  CloudSunIcon,
  SunIcon,
  MountainIcon,
} from './Icons';
import { formatWeatherMetric, pickFiniteNumber } from '../utils/weatherContract';

function getFreshnessStyle(freshnessStatus) {
  switch (freshnessStatus) {
    case 'live':
      return { bg: '#DCFCE7', text: '#166534', border: '#BBF7D0', label: 'Live API' };
    case 'cached':
      return { bg: '#DBEAFE', text: '#1E40AF', border: '#BFDBFE', label: 'Cached' };
    case 'stale':
      return { bg: '#FEF3C7', text: '#92400E', border: '#FDE68A', label: 'Stale' };
    case 'fallback':
      return { bg: '#FFF7ED', text: '#9A3412', border: '#FED7AA', label: 'Seasonal Estimate' };
    default:
      return { bg: '#F3F4F6', text: '#4B5563', border: '#D1D5DB', label: 'Unavailable' };
  }
}

export default function WeatherCard({ data, onPressDetails }) {
  if (!data) return null;

  const renderWeatherIcon = (condition) => {
    const c = (condition || '').toLowerCase();
    if (c.includes('rain') || c.includes('shower') || c.includes('drizzle')) {
      return <CloudRainIcon size={24} color={colors.primary} />;
    }
    if (c.includes('snow') || c.includes('frost')) {
      return <SnowIcon size={24} color={colors.primary} />;
    }
    if (c.includes('cloud') || c.includes('overcast') || c.includes('fog')) {
      return <CloudSunIcon size={24} color={colors.primary} />;
    }
    if (c.includes('clear') || c.includes('sun')) {
      return <SunIcon size={24} color={colors.gold} />;
    }
    return <MountainIcon size={24} color={colors.primary} />;
  };

  const title = data.locationName || data.location || 'Katra Town';
  const altitude = data.altitude || (data.elevationM ? `${data.elevationM} m` : '750 m');
  const tempDrop = data.tempDrop || null;

  const tempVal = pickFiniteNumber(data.temperatureC, data.temperature_c, data.temperature);
  const lowVal = pickFiniteNumber(data.lowC, data.low_c);
  const highVal = pickFiniteNumber(data.highC, data.high_c);
  const humidityVal = pickFiniteNumber(data.humidityPct, data.humidity_pct, data.humidity);
  const windVal = pickFiniteNumber(data.windSpeedKmh, data.wind_speed_kmh, data.windSpeed, data.wind_speed);
  const precipProbVal = pickFiniteNumber(
    data.precipitationProbPct,
    data.precipitation_probability_pct,
    data.precipitationProb
  );
  const freshness = String(data.freshnessStatus || data.freshness_status || 'unavailable').toLowerCase();
  const isFallback = freshness === 'fallback' || data.weatherType === 'seasonal_estimate';
  const badge = getFreshnessStyle(freshness);

  const primaryTempLabel =
    tempVal !== null
      ? `${Math.round(tempVal)}°C`
      : lowVal !== null && highVal !== null
        ? `${lowVal}–${highVal}°`
        : '--';

  const naLabel = isFallback ? 'N/A (Seasonal)' : 'Unavailable';

  return (
    <TouchableOpacity
      style={styles.card}
      activeOpacity={0.85}
      onPress={() => onPressDetails?.(data)}
      disabled={typeof onPressDetails !== 'function'}
      accessibilityRole="button"
      accessibilityLabel={`View detailed weather for ${title}`}
    >
      <View style={styles.topRow}>
        <View style={styles.titleContainer}>
          <Text style={styles.locationTitle}>{title}</Text>
          <View style={styles.altitudeRow}>
            <Text style={styles.altitudeTag}>Elevation: {altitude}</Text>
            {tempDrop ? <Text style={styles.tempDropTag}>{tempDrop}</Text> : null}
          </View>
        </View>
        <View style={styles.rightHeader}>
          <View style={[styles.freshnessBadge, { backgroundColor: badge.bg, borderColor: badge.border }]}>
            <Text style={[styles.freshnessText, { color: badge.text }]}>● {badge.label}</Text>
          </View>
          <View style={styles.weatherIconBox}>{renderWeatherIcon(data.condition || data.weather)}</View>
        </View>
      </View>

      <View style={styles.tempRow}>
        <Text style={styles.tempText}>{primaryTempLabel}</Text>
        <View style={styles.conditionBox}>
          <Text style={styles.conditionText}>{data.condition || data.weather || 'Unavailable'}</Text>
          {lowVal !== null && highVal !== null ? (
            <Text style={styles.feelsLike}>
              Today Range: {lowVal}°C to {highVal}°C{data.date ? ` (${data.date})` : ''}
            </Text>
          ) : null}
          <Text style={styles.metricsText}>
            Wind: {formatWeatherMetric(windVal, ' km/h', naLabel)} · Humidity: {formatWeatherMetric(humidityVal, '%', naLabel)}
          </Text>
          <Text style={styles.metricsText}>
            Rain Chance: {formatWeatherMetric(precipProbVal, '%', naLabel)}
          </Text>
        </View>
      </View>

      {data.advisory ? (
        <View style={styles.advisoryBox}>
          <Text style={styles.advisoryLabel}>Pilgrim Advisory</Text>
          <Text style={styles.advisoryText} numberOfLines={2}>{data.advisory}</Text>
        </View>
      ) : null}

      <View style={styles.sourceRow}>
        <Text style={styles.sourceText} numberOfLines={1}>
          {data.sourceName || data.source || 'Open-Meteo Weather API'}
        </Text>
        {typeof onPressDetails === 'function' ? (
          <Text style={styles.detailsHintText}>Tap for Details →</Text>
        ) : null}
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.bgCard,
    borderRadius: 14,
    borderWidth: 1.2,
    borderColor: colors.goldBorder,
    padding: 14,
    marginBottom: 12,
    shadowColor: '#58111A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 2,
  },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 8,
  },
  titleContainer: {
    flex: 1,
    marginRight: 8,
  },
  rightHeader: {
    alignItems: 'flex-end',
    gap: 6,
  },
  locationTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.burgundy,
  },
  altitudeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 2,
    flexWrap: 'wrap',
  },
  altitudeTag: {
    fontSize: 11,
    color: colors.goldDark,
    fontWeight: '700',
  },
  tempDropTag: {
    fontSize: 10,
    color: colors.burgundy,
    backgroundColor: colors.goldSubtle,
    paddingVertical: 1,
    paddingHorizontal: 6,
    borderRadius: 4,
    fontWeight: '700',
  },
  freshnessBadge: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  freshnessText: {
    fontSize: 10,
    fontWeight: '700',
  },
  weatherIconBox: {
    width: 36,
    height: 36,
    borderRadius: 8,
    backgroundColor: colors.goldSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tempRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 6,
  },
  tempText: {
    fontSize: 30,
    fontWeight: '800',
    color: colors.burgundy,
    marginRight: 12,
  },
  conditionBox: {
    justifyContent: 'center',
    flex: 1,
  },
  conditionText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  feelsLike: {
    fontSize: 11.5,
    color: colors.textMuted,
    marginTop: 1,
  },
  metricsText: {
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 2,
  },
  advisoryBox: {
    backgroundColor: colors.goldSubtle,
    borderRadius: 8,
    padding: 8,
    marginTop: 6,
    borderWidth: 1,
    borderColor: colors.goldBorder,
  },
  advisoryLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.burgundy,
  },
  advisoryText: {
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 2,
    lineHeight: 16,
  },
  sourceRow: {
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  sourceText: {
    fontSize: 10,
    color: colors.textMuted,
    fontStyle: 'italic',
    flex: 1,
  },
  detailsHintText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#54152D',
  },
});

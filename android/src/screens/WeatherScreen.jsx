import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  View,
  Text,
  FlatList,
  StyleSheet,
  RefreshControl,
  TouchableOpacity,
  Modal,
  ScrollView,
  Image,
  AppState,
} from 'react-native';
import { colors } from '../theme/colors';
import { spacing } from '../theme/spacing';
import Header from '../components/Header';
import WeatherCard from '../components/WeatherCard';
import { MountainIcon, CloseIcon, RefreshIcon } from '../components/Icons';
import { fetchWeather, getCachedWeather } from '../services/api';
import { useLanguage } from '../i18n/LanguageContext';
import {
  VERIFIED_DESTINATION_GALLERIES,
  buildAndroidImageSource,
} from '../utils/destinationImages';
import {
  PILGRIMAGE_WEATHER_ZONES,
  WEATHER_STALE_INTERVAL_MS,
  getIstDateString,
  buildEmptyZoneWeatherState,
  extractCanonicalWeatherRecord,
  buildLocationWeatherDetailViewModel,
  formatWeatherStatusLabel,
} from '../utils/weatherContract';

function hydrateFromCache() {
  const cachedAll = getCachedWeather('all');
  return PILGRIMAGE_WEATHER_ZONES.map((zone) => {
    const perLoc = getCachedWeather(zone.key) || cachedAll;
    return extractCanonicalWeatherRecord(perLoc, zone.key) || buildEmptyZoneWeatherState(zone);
  });
}

export default function WeatherScreen({ navigation }) {
  const { t } = useLanguage();
  const [weatherData, setWeatherData] = useState(() => hydrateFromCache());
  const [refreshing, setRefreshing] = useState(false);
  const [lastFetchedAtMs, setLastFetchedAtMs] = useState(0);
  const [lastFetchedIstDate, setLastFetchedIstDate] = useState(() => getIstDateString());
  const [lastUpdatedLabel, setLastUpdatedLabel] = useState('');
  const [selectedLocKey, setSelectedLocKey] = useState(null);
  const [modalRefreshing, setModalRefreshing] = useState(false);

  const lastFetchedRef = useRef({ ms: 0, istDate: getIstDateString() });

  const applyAllLocationsResponse = (allPayload) => {
    const updated = PILGRIMAGE_WEATHER_ZONES.map(
      (zone) => extractCanonicalWeatherRecord(allPayload, zone.key) || buildEmptyZoneWeatherState(zone)
    );
    setWeatherData(updated);
    const now = new Date();
    const nowIst = getIstDateString(now);
    const nowMs = now.getTime();
    lastFetchedRef.current = { ms: nowMs, istDate: nowIst };
    setLastFetchedAtMs(nowMs);
    setLastFetchedIstDate(nowIst);
    setLastUpdatedLabel(formatWeatherStatusLabel(updated, nowIst));
  };

  const loadLiveWeather = async ({ forceRefresh = false } = {}) => {
    try {
      // Request all 4 pilgrimage locations through the canonical Open-Meteo /api/weather/ pipeline
      const allRes = await fetchWeather('all', { forceRefresh });
      if (allRes) {
        applyAllLocationsResponse(allRes);
        return;
      }

      // Per-location fallback query if batch fails
      const updated = await Promise.all(
        PILGRIMAGE_WEATHER_ZONES.map(async (zone) => {
          try {
            const res = await fetchWeather(zone.key, { forceRefresh });
            return extractCanonicalWeatherRecord(res, zone.key) || buildEmptyZoneWeatherState(zone);
          } catch {
            return buildEmptyZoneWeatherState(zone);
          }
        })
      );
      setWeatherData(updated);
      const hasAnyRecord = updated.some(
        (u) => u.temperatureC !== null || u.lowC !== null || u.retrievalTimestamp
      );
      if (hasAnyRecord) {
        const now = new Date();
        const nowIst = getIstDateString(now);
        const nowMs = now.getTime();
        lastFetchedRef.current = { ms: nowMs, istDate: nowIst };
        setLastFetchedAtMs(nowMs);
        setLastFetchedIstDate(nowIst);
        setLastUpdatedLabel(formatWeatherStatusLabel(updated, nowIst));
      }
    } finally {
      setRefreshing(false);
    }
  };

  const refreshSelectedLocation = async (locKey) => {
    if (!locKey) return;
    setModalRefreshing(true);
    try {
      const res = await fetchWeather(locKey, { forceRefresh: true });
      const parsed = extractCanonicalWeatherRecord(res, locKey);
      if (parsed) {
        setWeatherData((prev) => {
          const next = prev.map((item) => (item.locationKey === locKey ? parsed : item));
          setLastUpdatedLabel(formatWeatherStatusLabel(next, getIstDateString()));
          return next;
        });
      }
    } finally {
      setModalRefreshing(false);
    }
  };

  const maybeRefreshIfStale = () => {
    const curIst = getIstDateString();
    const ageMs = Date.now() - lastFetchedRef.current.ms;
    if (curIst !== lastFetchedRef.current.istDate || ageMs >= WEATHER_STALE_INTERVAL_MS) {
      loadLiveWeather({ forceRefresh: curIst !== lastFetchedRef.current.istDate });
    }
  };

  useEffect(() => {
    loadLiveWeather({ forceRefresh: false });

    const unsubFocus =
      navigation && typeof navigation.addListener === 'function'
        ? navigation.addListener('focus', maybeRefreshIfStale)
        : null;

    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        maybeRefreshIfStale();
      }
    });

    return () => {
      if (typeof unsubFocus === 'function') unsubFocus();
      if (appStateSub && typeof appStateSub.remove === 'function') appStateSub.remove();
    };
  }, [navigation]);

  const handleRefresh = () => {
    setRefreshing(true);
    loadLiveWeather({ forceRefresh: true });
  };

  const selectedZone = useMemo(
    () => weatherData.find((z) => z.locationKey === selectedLocKey) || null,
    [weatherData, selectedLocKey]
  );

  const selectedDetailModel = useMemo(
    () => (selectedZone ? buildLocationWeatherDetailViewModel(selectedZone) : null),
    [selectedZone]
  );

  const selectedLocationPhotos = useMemo(() => {
    if (!selectedDetailModel?.galleryKey) return [];
    const entry = VERIFIED_DESTINATION_GALLERIES[selectedDetailModel.galleryKey];
    return Array.isArray(entry?.images) ? entry.images : [];
  }, [selectedDetailModel?.galleryKey]);

  return (
    <View style={styles.container}>
      <Header
        title={t('weather.title', 'Microclimate & Weather')}
        subtitle={`Elevation-Aware Advisory · IST ${lastFetchedIstDate}`}
        showBack={true}
        onBackPress={() => navigation.navigate('Assistant')}
      />

      <View style={styles.elevationInfoBanner}>
        <View style={styles.bannerIconContainer}>
          <MountainIcon size={24} color={colors.primary} />
        </View>
        <View style={styles.bannerTextContainer}>
          <Text style={styles.bannerTitle}>Trikuta Hills Altitude Weather</Text>
          <Text style={styles.bannerDescription}>
            Temperatures drop ~6.5°C per 1,000 m ascent from Katra (750 m) to Bhairon Temple (2,011 m). Tap any location for full details & upcoming days.
          </Text>
          {lastUpdatedLabel ? (
            <Text style={styles.lastCheckedText}>{lastUpdatedLabel}</Text>
          ) : null}
        </View>
        <TouchableOpacity
          style={styles.refreshChipBtn}
          onPress={handleRefresh}
          disabled={refreshing}
          accessibilityRole="button"
          accessibilityLabel="Refresh weather"
        >
          <RefreshIcon size={14} color="#54152D" />
        </TouchableOpacity>
      </View>

      <FlatList
        data={weatherData}
        keyExtractor={(item) => item.locationKey || item.location}
        renderItem={({ item }) => (
          <WeatherCard
            data={item}
            onPressDetails={(zone) => setSelectedLocKey(zone.locationKey || zone.location)}
          />
        )}
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            colors={[colors.primary]}
          />
        }
      />

      {/* INDIVIDUAL LOCATION WEATHER DETAILS MODAL */}
      <Modal
        visible={Boolean(selectedDetailModel)}
        transparent={true}
        animationType="slide"
        onRequestClose={() => setSelectedLocKey(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.detailsSheet}>
            {selectedDetailModel ? (
              <>
                <View style={styles.modalHeaderRow}>
                  <View style={{ flex: 1, marginRight: 8 }}>
                    <Text style={styles.modalKicker}>LOCATION WEATHER DETAILS</Text>
                    <Text style={styles.modalTitle}>{selectedDetailModel.title}</Text>
                    <Text style={styles.modalSubtitle}>{selectedDetailModel.subtitle}</Text>
                  </View>
                  <TouchableOpacity
                    onPress={() => refreshSelectedLocation(selectedLocKey)}
                    style={styles.modalIconBtn}
                    disabled={modalRefreshing}
                    accessibilityRole="button"
                    accessibilityLabel={`Refresh ${selectedDetailModel.title} weather`}
                  >
                    <RefreshIcon size={16} color="#54152D" />
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => setSelectedLocKey(null)}
                    style={styles.modalIconBtn}
                    accessibilityRole="button"
                    accessibilityLabel="Close weather details"
                  >
                    <CloseIcon size={18} color="#54152D" />
                  </TouchableOpacity>
                </View>

                <ScrollView style={{ flexGrow: 0 }} showsVerticalScrollIndicator={false}>
                  {selectedLocationPhotos.length > 0 ? (
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      style={{ marginBottom: 12 }}
                    >
                      {selectedLocationPhotos.map((img, idx) => {
                        const uri = img?.thumbnail_url || img?.image_url;
                        if (!uri) return null;
                        const src = buildAndroidImageSource(uri) || { uri };
                        return (
                          <Image
                            key={`${uri}-${idx}`}
                            source={src}
                            style={styles.locationPhoto}
                            resizeMode="cover"
                          />
                        );
                      })}
                    </ScrollView>
                  ) : null}

                  <View style={styles.detailsCard}>
                    {selectedDetailModel.rows.map((row) => (
                      <View key={row.label} style={styles.detailRow}>
                        <Text style={styles.detailLabel}>{row.label}</Text>
                        <Text style={styles.detailValue}>{row.value}</Text>
                      </View>
                    ))}
                  </View>

                  {selectedDetailModel.dailyForecast.length > 0 ? (
                    <View style={styles.forecastSection}>
                      <Text style={styles.forecastSectionTitle}>
                        Upcoming Forecast Days
                      </Text>
                      {selectedDetailModel.dailyForecast.map((day, idx) => (
                        <View key={`${day.date}-${idx}`} style={styles.forecastDayRow}>
                          <View style={{ flex: 1 }}>
                            <Text style={styles.forecastDayDate}>{day.date}</Text>
                            <Text style={styles.forecastDayCond}>{day.condition || 'Forecast available'}</Text>
                          </View>
                          <View style={{ alignItems: 'flex-end' }}>
                            <Text style={styles.forecastDayTemps}>
                              {day.low_c !== null && day.high_c !== null ? `${day.low_c}°C – ${day.high_c}°C` : '--'}
                            </Text>
                            <Text style={styles.forecastDayRain}>
                              {day.precipitation_probability_pct !== null && day.precipitation_probability_pct !== undefined
                                ? `Rain: ${day.precipitation_probability_pct}%`
                                : ''}
                            </Text>
                          </View>
                        </View>
                      ))}
                    </View>
                  ) : null}

                  {selectedDetailModel.advisory ? (
                    <View style={styles.advisoryModalBox}>
                      <Text style={styles.advisoryModalTitle}>Travel & Weather Precautions</Text>
                      <Text style={styles.advisoryModalText}>{selectedDetailModel.advisory}</Text>
                    </View>
                  ) : null}

                  {selectedDetailModel.disclaimer ? (
                    <View style={styles.disclaimerModalBox}>
                      <Text style={styles.disclaimerModalText}>{selectedDetailModel.disclaimer}</Text>
                    </View>
                  ) : null}
                </ScrollView>

                <View style={styles.modalFooterRow}>
                  <TouchableOpacity
                    style={styles.modalClosePillBtn}
                    onPress={() => setSelectedLocKey(null)}
                  >
                    <Text style={styles.modalClosePillText}>Close</Text>
                  </TouchableOpacity>
                </View>
              </>
            ) : null}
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
  elevationInfoBanner: {
    flexDirection: 'row',
    backgroundColor: colors.surfaceSecondary,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderLight,
    padding: spacing.md,
    alignItems: 'center',
    ...spacing.shadowSm,
  },
  bannerIconContainer: {
    marginRight: spacing.sm,
    justifyContent: 'center',
    alignItems: 'center',
  },
  bannerTextContainer: {
    flex: 1,
  },
  bannerTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.primary,
    marginBottom: 2,
  },
  bannerDescription: {
    fontSize: 11,
    color: colors.textSecondary,
    lineHeight: 15,
  },
  lastCheckedText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#54152D',
    marginTop: 4,
  },
  refreshChipBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#F7F1EB',
    borderWidth: 1,
    borderColor: '#A3826C',
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 8,
  },
  listContent: {
    padding: spacing.md,
    gap: spacing.md,
    paddingBottom: 40,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(30, 12, 18, 0.56)',
    justifyContent: 'flex-end',
  },
  detailsSheet: {
    backgroundColor: '#FFFCF9',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '86%',
    paddingHorizontal: spacing.base,
    paddingTop: 16,
    paddingBottom: 20,
  },
  modalHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  modalKicker: {
    fontSize: 10,
    fontWeight: '800',
    color: '#A3826C',
    letterSpacing: 0.8,
    marginBottom: 2,
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#54152D',
  },
  modalSubtitle: {
    fontSize: 12.5,
    color: '#6E5A50',
    marginTop: 2,
    fontWeight: '600',
  },
  modalIconBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#F7F1EB',
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 6,
  },
  locationPhoto: {
    width: 210,
    height: 130,
    borderRadius: 12,
    marginRight: 10,
    backgroundColor: '#240B15',
  },
  detailsCard: {
    backgroundColor: '#F7F1EB',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#DFCFC1',
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 12,
  },
  detailRow: {
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: '#EAE0D6',
  },
  detailLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#8C7060',
    textTransform: 'uppercase',
    marginBottom: 2,
  },
  detailValue: {
    fontSize: 13,
    fontWeight: '700',
    color: '#2D1A1E',
  },
  forecastSection: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E5D8CE',
    padding: 12,
    marginBottom: 12,
  },
  forecastSectionTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: '#54152D',
    marginBottom: 8,
  },
  forecastDayRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: '#EFE5DC',
  },
  forecastDayDate: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#54152D',
  },
  forecastDayCond: {
    fontSize: 11.5,
    color: '#6E5A50',
  },
  forecastDayTemps: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#2D1A1E',
  },
  forecastDayRain: {
    fontSize: 11,
    color: '#1E40AF',
    fontWeight: '600',
  },
  advisoryModalBox: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 12,
    padding: 12,
    marginBottom: 10,
  },
  advisoryModalTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: '#92400E',
    marginBottom: 4,
  },
  advisoryModalText: {
    fontSize: 12.5,
    color: '#78350F',
    lineHeight: 18,
  },
  disclaimerModalBox: {
    backgroundColor: '#F7F1EB',
    borderRadius: 10,
    padding: 10,
    marginBottom: 10,
  },
  disclaimerModalText: {
    fontSize: 11,
    color: '#6E5A50',
    fontStyle: 'italic',
    lineHeight: 16,
  },
  modalFooterRow: {
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#EAE0D6',
  },
  modalClosePillBtn: {
    backgroundColor: '#54152D',
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
  },
  modalClosePillText: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#F7F1EB',
  },
});

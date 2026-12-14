import React, { useState, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  RefreshControl,
  Modal,
  ScrollView,
} from 'react-native';
import { colors } from '../theme/colors';
import { spacing } from '../theme/spacing';
import Header from '../components/Header';
import TransportCard from '../components/TransportCard';
import {
  TrainIcon,
  BusIcon,
  PlaneIcon,
  InfoIcon,
  CloseIcon,
} from '../components/Icons';
import { fetchTransportOptions, getCachedTransportOptions } from '../services/api';
import { useLanguage } from '../i18n/LanguageContext';
import {
  CURATED_FLIGHTS,
  deduplicateFlights,
  filterAndSortFlights,
  toBookingTransportOption,
} from '../utils/flightCatalog';
import {
  CURATED_RAILWAY_TRANSPORTS,
  CURATED_BUS_TRANSPORTS,
  TRANSPORT_SCREEN_CATEGORIES,
  SUPPORTED_ORIGIN_CITIES,
  SUPPORTED_DESTINATION_CITIES,
  groupCitiesByRegion,
  normalizeTransportCity,
  searchTransportCatalog,
  buildTransportUnavailableGuidance,
  toBookingOptionFromTransport,
  buildJourneyDetailsViewModel,
} from '../utils/transportCatalog';
import RegionCityPickerModal from '../components/RegionCityPickerModal';

export default function TransportScreen({ navigation, route }) {
  const initialFrom = normalizeTransportCity(route?.params?.origin) || (route?.params?.origin ? String(route.params.origin).trim() : 'Delhi');
  const initialTo = normalizeTransportCity(route?.params?.destination) || (route?.params?.destination ? String(route.params.destination).trim() : 'Katra');

  const [flightsCatalog, setFlightsCatalog] = useState(() => {
    const cachedFlights = getCachedTransportOptions();
    if (Array.isArray(cachedFlights) && cachedFlights.length > 0) {
      return deduplicateFlights([...cachedFlights, ...CURATED_FLIGHTS]);
    }
    return CURATED_FLIGHTS;
  });

  const [originCity, setOriginCity] = useState(initialFrom);
  const [destinationCity, setDestinationCity] = useState(
    initialTo === initialFrom ? 'Katra' : initialTo
  );
  const [travelDate, setTravelDate] = useState(route?.params?.travelDate || null);
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [switchedFromOrigin, setSwitchedFromOrigin] = useState(null);
  const [providerError, setProviderError] = useState(false);
  const [selectedFlightId, setSelectedFlightId] = useState(null);
  const [refreshing, setRefreshing] = useState(false);

  // Region-grouped city picker modal state ('origin' | 'destination' | null)
  const [cityPickerField, setCityPickerField] = useState(null);

  // Interactive journey details modal state
  const [detailItem, setDetailItem] = useState(null);

  const { t } = useLanguage();

  useEffect(() => {
    loadTransports({ forceRefresh: false });
  }, []);

  useEffect(() => {
    const incomingOrigin = route?.params?.origin;
    const incomingDestination = route?.params?.destination;
    const incomingDate = route?.params?.travelDate;
    if (!incomingOrigin && !incomingDestination && incomingDate === undefined) return;
    if (incomingOrigin) {
      const normalizedOrigin = normalizeTransportCity(incomingOrigin) || String(incomingOrigin).trim();
      if (normalizedOrigin) setOriginCity(normalizedOrigin);
    }
    if (incomingDestination) {
      const normalizedDest = normalizeTransportCity(incomingDestination) || String(incomingDestination).trim();
      if (normalizedDest) setDestinationCity(normalizedDest);
    }
    if (incomingDate !== undefined) {
      setTravelDate(incomingDate || null);
    }
    setSwitchedFromOrigin(null);
  }, [route?.params?.origin, route?.params?.destination, route?.params?.travelDate]);

  // Invalidate stale selection only when user changes From / To route
  useEffect(() => {
    setSelectedFlightId(null);
  }, [originCity, destinationCity]);

  const loadTransports = async ({ forceRefresh = false } = {}) => {
    try {
      const data = await fetchTransportOptions({ forceRefresh });
      setProviderError(false);
      if (Array.isArray(data) && data.length > 0) {
        const mergedFlights = filterAndSortFlights(
          deduplicateFlights([...data, ...CURATED_FLIGHTS]),
          { origin: 'All', destination: 'All', stopsFilter: 'all', sortBy: 'price_asc' }
        );
        setFlightsCatalog(mergedFlights);
      }
    } catch {
      // Mark upstream live fetch failure without discarding local curated/cached data
      setProviderError(true);
    } finally {
      setRefreshing(false);
    }
  };

  const handleRefresh = () => {
    setRefreshing(true);
    loadTransports({ forceRefresh: true });
  };

  const routeResult = useMemo(
    () =>
      searchTransportCatalog({
        trains: CURATED_RAILWAY_TRANSPORTS,
        buses: CURATED_BUS_TRANSPORTS,
        flights: flightsCatalog,
        origin: originCity,
        destination: destinationCity,
        category: selectedCategory,
        travelDate,
      }),
    [flightsCatalog, originCity, destinationCity, selectedCategory, travelDate]
  );

  const unavailableGuidance = useMemo(() => {
    if (routeResult.items.length > 0) return null;
    const isDynamicFlightServiceFailure = providerError && selectedCategory === 'Flights';
    return buildTransportUnavailableGuidance({
      trains: CURATED_RAILWAY_TRANSPORTS,
      buses: CURATED_BUS_TRANSPORTS,
      flights: flightsCatalog,
      origin: originCity,
      destination: destinationCity,
      category: selectedCategory,
      travelDate,
      hasProviderError: isDynamicFlightServiceFailure,
      canVerifyAvailability: !isDynamicFlightServiceFailure,
      emptyGuidance: routeResult.emptyGuidance,
    });
  }, [routeResult, providerError, selectedCategory, flightsCatalog, originCity, destinationCity, travelDate]);

  const handleSwapRoute = () => {
    const prevOrigin = originCity;
    const prevDest = destinationCity;
    setOriginCity(prevDest);
    setDestinationCity(prevOrigin);
    setSwitchedFromOrigin(null);
  };

  const openCityPicker = (field) => {
    setCityPickerField(field);
  };

  const handlePickCity = (cityValue) => {
    if (cityPickerField === 'origin') {
      setOriginCity(cityValue);
      setSwitchedFromOrigin(null);
    } else if (cityPickerField === 'destination') {
      setDestinationCity(cityValue);
    }
    setCityPickerField(null);
  };

  const handleSwitchToNearbyOrigin = (altCity) => {
    if (!altCity || altCity === originCity) return;
    setSwitchedFromOrigin((prev) => prev || originCity);
    setOriginCity(altCity);
  };

  const handleReturnToOriginalOrigin = () => {
    if (!switchedFromOrigin) return;
    setOriginCity(switchedFromOrigin);
    setSwitchedFromOrigin(null);
  };

  const handleSelectForBooking = (item) => {
    if (!item) return;
    setSelectedFlightId(item.id);
    const bookingOption =
      item.mode === 'Flight'
        ? (() => {
            const base = toBookingTransportOption(item);
            return item.requiresRoadTransfer && item.nearestAirportDisclosure
              ? {
                  ...base,
                  restrictions: `${item.nearestAirportDisclosure} ${item.fareDisclaimer || ''}`.trim(),
                }
              : base;
          })()
        : toBookingOptionFromTransport(item);

    setDetailItem(null);
    navigation.navigate('Booking', {
      selectedTransport: bookingOption,
      origin: item.originCity || originCity || 'Delhi',
      destination: destinationCity || 'Katra',
      includeTransport: true,
      ownVehicle: false,
      step: 2,
      overrideDraft: true,
    });
  };

  const handleOpenDetails = (item) => {
    if (!item) return;
    setDetailItem(item);
  };

  const pickerRegionGroups = useMemo(
    () =>
      groupCitiesByRegion(
        cityPickerField === 'origin'
          ? SUPPORTED_ORIGIN_CITIES
          : SUPPORTED_DESTINATION_CITIES
      ),
    [cityPickerField]
  );

  const detailsModel = useMemo(
    () => (detailItem ? buildJourneyDetailsViewModel(detailItem) : null),
    [detailItem]
  );

  const showKatraAirportNotice =
    Boolean(routeResult.flightAirportInfo?.transferRequired) &&
    routeResult.counts.Flights > 0 &&
    (selectedCategory === 'All' || selectedCategory === 'Flights');

  const renderCategoryIcon = (catId, active) => {
    const iconColor = active ? '#F7F1EB' : '#54152D';
    if (catId === 'Flights') return <PlaneIcon size={13} color={iconColor} />;
    if (catId === 'Trains') return <TrainIcon size={13} color={iconColor} />;
    if (catId === 'Buses') return <BusIcon size={13} color={iconColor} />;
    return null;
  };

  return (
    <View style={styles.container}>
      <Header
        title={t('transport.title', 'Transport & Schedules')}
        subtitle={`${originCity || 'Origin'} → ${destinationCity || 'Destination'}`}
        showBack={true}
        onBackPress={() => navigation.navigate('Assistant')}
      />

      {/* ROW 1 — JOURNEY ROUTE (From / To Compact Selectors) */}
      <View style={styles.routePanel}>
        <Text style={styles.sectionKicker}>JOURNEY ROUTE</Text>
        <View style={styles.routeSelectorsRow}>
          <TouchableOpacity
            style={styles.routeSelectorBtn}
            onPress={() => openCityPicker('origin')}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel={`From city: ${originCity}. Tap to change.`}
          >
            <Text style={styles.routeFieldLabel}>FROM</Text>
            <View style={styles.routeValueRow}>
              <Text style={styles.routeValueText} numberOfLines={1}>
                {originCity || 'Select Origin'}
              </Text>
              <Text style={styles.dropdownChevron}>▾</Text>
            </View>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.swapBtn}
            onPress={handleSwapRoute}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel="Swap From and To cities"
          >
            <Text style={styles.swapBtnText}>⇄</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.routeSelectorBtn}
            onPress={() => openCityPicker('destination')}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel={`To city: ${destinationCity}. Tap to change.`}
          >
            <Text style={styles.routeFieldLabel}>TO</Text>
            <View style={styles.routeValueRow}>
              <Text style={styles.routeValueText} numberOfLines={1}>
                {destinationCity || 'Select Destination'}
              </Text>
              <Text style={styles.dropdownChevron}>▾</Text>
            </View>
          </TouchableOpacity>
        </View>

        {/* Switched Origin Context Banner */}
        {switchedFromOrigin ? (
          <View style={styles.switchedOriginBanner} testID="android-transport-switched-origin-banner">
            <Text style={styles.switchedOriginText}>
              Showing departures from {originCity} instead of {switchedFromOrigin}
              {travelDate ? ` · ${travelDate}` : ''}.
            </Text>
            <TouchableOpacity
              style={styles.returnOriginBtn}
              onPress={handleReturnToOriginalOrigin}
              activeOpacity={0.8}
              testID="android-transport-return-origin-btn"
            >
              <Text style={styles.returnOriginBtnText}>Return to {switchedFromOrigin}</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {/* Optional Travel Date Filter Banner */}
        {travelDate ? (
          <View style={styles.dateFilterBanner}>
            <Text style={styles.dateFilterText}>Travel date: {travelDate}</Text>
            <TouchableOpacity onPress={() => setTravelDate(null)} activeOpacity={0.7}>
              <Text style={styles.dateFilterClearText}>Clear</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {/* ROW 2 — TRANSPORT CATEGORY (Strictly 4 options: All, Flights, Trains, Buses) */}
        <View style={styles.categoryRow}>
          {TRANSPORT_SCREEN_CATEGORIES.map((cat) => {
            const active = selectedCategory === cat.id;
            const count = routeResult.counts[cat.id] ?? 0;
            return (
              <TouchableOpacity
                key={cat.id}
                style={[styles.categoryPill, active && styles.categoryPillActive]}
                onPress={() => setSelectedCategory(cat.id)}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                accessibilityLabel={`${cat.label} category, ${count} options`}
              >
                {renderCategoryIcon(cat.id, active)}
                <Text
                  style={[
                    styles.categoryPillText,
                    active && styles.categoryPillTextActive,
                    cat.id !== 'All' && { marginLeft: 4 },
                  ]}
                  numberOfLines={1}
                >
                  {cat.label} ({count})
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {/* Honest Road Transfer Disclosure when destination is airport-less Katra */}
      {showKatraAirportNotice ? (
        <View style={styles.airportNoticeBar}>
          <InfoIcon size={14} color="#9A3412" />
          <Text style={styles.airportNoticeText}>
            {routeResult.flightAirportInfo.transferNote}
          </Text>
        </View>
      ) : (
        <View style={styles.disclaimerBar}>
          <InfoIcon size={13} color="#54152D" />
          <Text style={styles.disclaimerText}>
            Showing verified curated options strictly for {originCity} → {destinationCity}. Tap any card for halts & journey details.
          </Text>
        </View>
      )}

      <FlatList
        data={routeResult.items}
        keyExtractor={(item, idx) => item.id || String(idx)}
        renderItem={({ item }) => (
          <TransportCard
            transport={item}
            selected={selectedFlightId === item.id}
            onPressDetails={handleOpenDetails}
            onSelect={handleSelectForBooking}
          />
        )}
        contentContainerStyle={styles.listContent}
        ListEmptyComponent={
          <View style={styles.emptyBox} testID="android-transport-empty-guidance">
            <Text style={styles.emptyTitle} testID="android-transport-empty-apology">
              {unavailableGuidance?.apologyTitle || 'No matching transport options found for this route.'}
            </Text>
            <Text style={styles.emptySubtitle}>
              {unavailableGuidance?.apologySubtitle || routeResult.emptyGuidance}
            </Text>
            {unavailableGuidance?.detailNote ? (
              <Text style={styles.emptyDetailNote}>
                {unavailableGuidance.detailNote}
              </Text>
            ) : null}
            <View style={styles.emptyActionsRow}>
              {unavailableGuidance?.isProviderError ? (
                <TouchableOpacity
                  style={styles.emptyActionBtn}
                  onPress={handleRefresh}
                  activeOpacity={0.8}
                >
                  <Text style={styles.emptyActionBtnText}>Retry Schedule Fetch</Text>
                </TouchableOpacity>
              ) : null}
              {!unavailableGuidance?.isProviderError && selectedCategory !== 'All' && routeResult.counts.All > 0 ? (
                <TouchableOpacity
                  style={styles.emptyActionBtn}
                  onPress={() => setSelectedCategory('All')}
                  activeOpacity={0.8}
                >
                  <Text style={styles.emptyActionBtnText}>
                    Show All ({routeResult.counts.All})
                  </Text>
                </TouchableOpacity>
              ) : null}
              {!unavailableGuidance?.isProviderError && destinationCity === 'Katra' ? (
                <TouchableOpacity
                  style={styles.emptyActionBtnSecondary}
                  onPress={() => setDestinationCity('Jammu')}
                  activeOpacity={0.8}
                >
                  <Text style={styles.emptyActionBtnSecondaryText}>
                    Check Jammu (JAT / IXJ)
                  </Text>
                </TouchableOpacity>
              ) : null}
            </View>

            {!unavailableGuidance?.isProviderError && unavailableGuidance?.alternatives?.length > 0 ? (
              <View style={styles.nearbyAlternativesSection} testID="android-transport-nearby-alternatives">
                <Text style={styles.nearbyAlternativesHeading}>
                  {unavailableGuidance.followUpPrompt}
                </Text>
                {unavailableGuidance.alternatives.map((alt) => (
                  <View key={alt.city} style={styles.nearbyAltCard}>
                    <View style={styles.nearbyAltHeader}>
                      <Text style={styles.nearbyAltTitle}>{alt.label || alt.city}</Text>
                      <Text style={styles.nearbyAltDist}>{alt.distanceLabel}</Text>
                    </View>
                    <Text style={styles.nearbyAltMeta}>
                      {alt.region}{alt.subtitle ? ` · ${alt.subtitle}` : ''}
                    </Text>
                    <Text
                      style={[
                        styles.nearbyAltStatus,
                        alt.availabilityStatus === 'available'
                          ? styles.nearbyAltStatusAvailable
                          : styles.nearbyAltStatusMuted,
                      ]}
                    >
                      {alt.availabilityLabel}
                    </Text>
                    <TouchableOpacity
                      style={[
                        styles.nearbyAltBtn,
                        alt.availabilityStatus !== 'available' && styles.nearbyAltBtnSecondary,
                      ]}
                      onPress={() => handleSwitchToNearbyOrigin(alt.city)}
                      activeOpacity={0.8}
                    >
                      <Text
                        style={[
                          styles.nearbyAltBtnText,
                          alt.availabilityStatus !== 'available' && styles.nearbyAltBtnTextSecondary,
                        ]}
                      >
                        Search from {alt.city}
                      </Text>
                    </TouchableOpacity>
                  </View>
                ))}
              </View>
            ) : null}
          </View>
        }
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            colors={[colors.primary]}
          />
        }
      />

      {/* REGION-GROUPED SEARCHABLE CITY PICKER MODAL */}
      <RegionCityPickerModal
        visible={Boolean(cityPickerField)}
        title={cityPickerField === 'origin' ? 'Select From City' : 'Select To Destination'}
        selectedValue={cityPickerField === 'origin' ? originCity : destinationCity}
        regionGroups={pickerRegionGroups}
        allowCustomEntry={true}
        searchPlaceholder="Search city, region, or station/airport code..."
        onSelect={handlePickCity}
        onClose={() => setCityPickerField(null)}
      />

      {/* INTERACTIVE JOURNEY DETAILS MODAL */}
      <Modal
        visible={Boolean(detailsModel)}
        transparent={true}
        animationType="slide"
        onRequestClose={() => setDetailItem(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.detailsSheet}>
            {detailsModel ? (
              <>
                <View style={styles.modalHeaderRow}>
                  <View style={styles.detailsHeaderLeft}>
                    <View style={styles.detailsBadge}>
                      <Text style={styles.detailsBadgeText}>{detailsModel.badge}</Text>
                    </View>
                    <Text style={styles.detailsTitle}>{detailsModel.title}</Text>
                    <Text style={styles.detailsSubtitle}>{detailsModel.subtitle}</Text>
                  </View>
                  <TouchableOpacity
                    onPress={() => setDetailItem(null)}
                    style={styles.modalCloseBtn}
                    accessibilityRole="button"
                    accessibilityLabel="Close journey details"
                  >
                    <CloseIcon size={18} color="#54152D" />
                  </TouchableOpacity>
                </View>

                <ScrollView
                  style={styles.detailsScroll}
                  showsVerticalScrollIndicator={false}
                >
                  {detailsModel.roadTransferWarning ? (
                    <View style={styles.modalWarningBox}>
                      <Text style={styles.modalWarningText}>
                        🚕 {detailsModel.roadTransferWarning}
                      </Text>
                    </View>
                  ) : null}

                  <View style={styles.detailsCard}>
                    {detailsModel.rows.map((row) => (
                      <View key={row.label} style={styles.detailRow}>
                        <Text style={styles.detailLabel}>{row.label}</Text>
                        <Text style={styles.detailValue}>{row.value}</Text>
                      </View>
                    ))}
                  </View>

                  {Array.isArray(detailsModel.classDetails) && detailsModel.classDetails.length > 0 ? (
                    <View style={styles.detailsSection}>
                      <Text style={styles.detailsSectionTitle}>
                        Available Travel Classes ({detailsModel.classDetails.length})
                      </Text>
                      {detailsModel.classDetails.map((cls) => (
                        <View key={cls.code} style={styles.classBreakdownRow}>
                          <Text style={styles.classBreakdownLabel}>{cls.label}</Text>
                          <Text style={styles.classBreakdownFare}>{cls.fareNote}</Text>
                          <Text style={styles.classBreakdownAvail}>{cls.availabilityNote}</Text>
                        </View>
                      ))}
                    </View>
                  ) : null}

                  {detailsModel.halts.length > 0 ? (
                    <View style={styles.detailsSection}>
                      <Text style={styles.detailsSectionTitle}>
                        Major Intermediate Halts ({detailsModel.halts.length})
                      </Text>
                      {detailsModel.halts.map((halt, idx) => (
                        <View key={`${halt.name}-${idx}`} style={styles.haltRow}>
                          <View style={styles.haltDot} />
                          <View style={styles.haltTextCol}>
                            <Text style={styles.haltName}>{halt.name}</Text>
                            <Text style={styles.haltTiming}>{halt.timing}</Text>
                          </View>
                        </View>
                      ))}
                    </View>
                  ) : null}

                  {detailsModel.boardingPoints.length > 0 || detailsModel.droppingPoints.length > 0 ? (
                    <View style={styles.detailsSection}>
                      <Text style={styles.detailsSectionTitle}>Boarding & Dropping Points</Text>
                      {detailsModel.boardingPoints.length > 0 ? (
                        <Text style={styles.pointsText}>
                          <Text style={styles.pointsBold}>Boarding: </Text>
                          {detailsModel.boardingPoints.join(' · ')}
                        </Text>
                      ) : null}
                      {detailsModel.droppingPoints.length > 0 ? (
                        <Text style={[styles.pointsText, { marginTop: 4 }]}>
                          <Text style={styles.pointsBold}>Dropping: </Text>
                          {detailsModel.droppingPoints.join(' · ')}
                        </Text>
                      ) : null}
                    </View>
                  ) : null}

                  {detailsModel.connectingDetails ? (
                    <View style={styles.detailsSection}>
                      <Text style={styles.detailsSectionTitle}>
                        Connecting Journey Breakdown
                      </Text>
                      <Text style={styles.pointsText}>
                        Transfer Point: {detailsModel.connectingDetails.transfer_point || 'Jammu GBS'} (Buffer ~{detailsModel.connectingDetails.transfer_buffer_minutes || 60} mins)
                      </Text>
                      {detailsModel.connectingDetails.leg1 ? (
                        <Text style={[styles.pointsText, { marginTop: 4 }]}>
                          Leg 1: {detailsModel.connectingDetails.leg1.origin} → {detailsModel.connectingDetails.leg1.destination} ({detailsModel.connectingDetails.leg1.service_type})
                        </Text>
                      ) : null}
                      {detailsModel.connectingDetails.leg2 ? (
                        <Text style={[styles.pointsText, { marginTop: 4 }]}>
                          Leg 2: {detailsModel.connectingDetails.leg2.origin} → {detailsModel.connectingDetails.leg2.destination} ({detailsModel.connectingDetails.leg2.service_type})
                        </Text>
                      ) : null}
                    </View>
                  ) : null}

                  <View style={styles.modalDisclaimerBox}>
                    <Text style={styles.modalDisclaimerText}>{detailsModel.disclaimer}</Text>
                  </View>
                </ScrollView>

                <View style={styles.modalFooterRow}>
                  <TouchableOpacity
                    style={styles.modalClosePillBtn}
                    onPress={() => setDetailItem(null)}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.modalClosePillText}>Close</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.modalSelectBtn}
                    onPress={() => handleSelectForBooking(detailItem)}
                    activeOpacity={0.85}
                  >
                    <Text style={styles.modalSelectBtnText}>Select for Booking →</Text>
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
    backgroundColor: '#F7F1EB',
  },
  routePanel: {
    backgroundColor: '#FFFCF9',
    paddingHorizontal: spacing.base,
    paddingTop: 10,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#E5D8CE',
  },
  sectionKicker: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.9,
    color: '#A3826C',
    marginBottom: 6,
  },
  routeSelectorsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  routeSelectorBtn: {
    flex: 1,
    backgroundColor: '#F7F1EB',
    borderWidth: 1.2,
    borderColor: '#A3826C',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  routeFieldLabel: {
    fontSize: 9.5,
    fontWeight: '800',
    color: '#A3826C',
    letterSpacing: 0.7,
    marginBottom: 2,
  },
  routeValueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  routeValueText: {
    fontSize: 14,
    fontWeight: '800',
    color: '#54152D',
    flex: 1,
  },
  dropdownChevron: {
    fontSize: 12,
    color: '#54152D',
    marginLeft: 4,
  },
  swapBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#54152D',
    alignItems: 'center',
    justifyContent: 'center',
  },
  swapBtnText: {
    color: '#F7F1EB',
    fontSize: 16,
    fontWeight: '800',
  },
  categoryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
    marginTop: 10,
  },
  categoryPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F7F1EB',
    borderWidth: 1.2,
    borderColor: '#A3826C',
    borderRadius: 20,
    paddingVertical: 7,
    paddingHorizontal: 6,
  },
  categoryPillActive: {
    backgroundColor: '#54152D',
    borderColor: '#54152D',
  },
  categoryPillText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#54152D',
  },
  categoryPillTextActive: {
    color: '#F7F1EB',
  },
  disclaimerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F2E7DC',
    paddingHorizontal: spacing.base,
    paddingVertical: 7,
    borderBottomWidth: 1,
    borderBottomColor: '#E0CFC0',
  },
  disclaimerText: {
    flex: 1,
    fontSize: 11.5,
    color: '#54152D',
    marginLeft: 6,
    fontWeight: '500',
  },
  airportNoticeBar: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: '#FFF7ED',
    paddingHorizontal: spacing.base,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#FED7AA',
  },
  airportNoticeText: {
    flex: 1,
    fontSize: 11.5,
    color: '#9A3412',
    marginLeft: 6,
    fontWeight: '600',
    lineHeight: 16,
  },
  listContent: {
    padding: spacing.base,
    paddingBottom: 40,
  },
  emptyBox: {
    backgroundColor: '#FFFCF9',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#D6C4B6',
    padding: 20,
    marginTop: 16,
    alignItems: 'center',
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#54152D',
    textAlign: 'center',
    marginBottom: 8,
  },
  emptySubtitle: {
    fontSize: 12.5,
    color: '#5C4B42',
    textAlign: 'center',
    lineHeight: 18,
  },
  emptyDetailNote: {
    fontSize: 11.5,
    color: '#796D69',
    textAlign: 'center',
    lineHeight: 16,
    marginTop: 6,
  },
  switchedOriginBanner: {
    backgroundColor: '#FAF5EE',
    borderWidth: 1,
    borderColor: '#C8B4A3',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  switchedOriginText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '700',
    color: '#54152D',
  },
  returnOriginBtn: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#A3826C',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  returnOriginBtnText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#54152D',
  },
  dateFilterBanner: {
    backgroundColor: '#FFFCF9',
    borderWidth: 1,
    borderColor: '#E9DED6',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  dateFilterText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#54152D',
  },
  dateFilterClearText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#A3826C',
  },
  nearbyAlternativesSection: {
    width: '100%',
    marginTop: 16,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: '#EAE0D6',
    gap: 10,
  },
  nearbyAlternativesHeading: {
    fontSize: 13,
    fontWeight: '800',
    color: '#54152D',
  },
  nearbyAltCard: {
    backgroundColor: '#FAF5EE',
    borderWidth: 1,
    borderColor: '#DFCFC1',
    borderRadius: 10,
    padding: 12,
    gap: 4,
  },
  nearbyAltHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  nearbyAltTitle: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#54152D',
    flex: 1,
  },
  nearbyAltDist: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#A3826C',
  },
  nearbyAltMeta: {
    fontSize: 11.5,
    color: '#796D69',
  },
  nearbyAltStatus: {
    fontSize: 11.5,
    fontWeight: '700',
    marginTop: 2,
  },
  nearbyAltStatusAvailable: {
    color: '#155724',
  },
  nearbyAltStatusMuted: {
    color: '#856404',
  },
  nearbyAltBtn: {
    marginTop: 6,
    backgroundColor: '#54152D',
    borderRadius: 8,
    paddingVertical: 8,
    paddingHorizontal: 12,
    alignItems: 'center',
  },
  nearbyAltBtnSecondary: {
    backgroundColor: '#F7F1EB',
    borderWidth: 1,
    borderColor: '#54152D',
  },
  nearbyAltBtnText: {
    color: '#F7F1EB',
    fontSize: 12,
    fontWeight: '700',
  },
  nearbyAltBtnTextSecondary: {
    color: '#54152D',
  },
  emptyActionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
    marginTop: 14,
  },
  emptyActionBtn: {
    backgroundColor: '#54152D',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
  },
  emptyActionBtnText: {
    color: '#F7F1EB',
    fontSize: 12,
    fontWeight: '700',
  },
  emptyActionBtnSecondary: {
    backgroundColor: '#F7F1EB',
    borderWidth: 1,
    borderColor: '#A3826C',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
  },
  emptyActionBtnSecondaryText: {
    color: '#54152D',
    fontSize: 12,
    fontWeight: '700',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(30, 12, 18, 0.55)',
    justifyContent: 'flex-end',
  },
  pickerSheet: {
    backgroundColor: '#FFFCF9',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '78%',
    paddingHorizontal: spacing.base,
    paddingTop: 16,
    paddingBottom: 24,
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
  modalTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#54152D',
    flex: 1,
  },
  modalCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#F7F1EB',
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 8,
  },
  searchInput: {
    backgroundColor: '#F7F1EB',
    borderWidth: 1,
    borderColor: '#A3826C',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13.5,
    color: '#2D1A1E',
    marginBottom: 10,
  },
  cityOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 11,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#EFE5DC',
  },
  cityOptionRowActive: {
    backgroundColor: '#F7F1EB',
    borderWidth: 1,
    borderColor: '#54152D',
  },
  cityOptionTextCol: {
    flex: 1,
    marginRight: 8,
  },
  cityOptionLabel: {
    fontSize: 14,
    fontWeight: '700',
    color: '#2D1A1E',
  },
  cityOptionLabelActive: {
    color: '#54152D',
    fontWeight: '800',
  },
  cityOptionSubtitle: {
    fontSize: 11.5,
    color: '#78655B',
    marginTop: 2,
  },
  citySelectedCheck: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#54152D',
  },
  noCityFoundText: {
    textAlign: 'center',
    paddingVertical: 20,
    color: '#78655B',
    fontSize: 13,
  },
  detailsHeaderLeft: {
    flex: 1,
  },
  detailsBadge: {
    alignSelf: 'flex-start',
    backgroundColor: '#F7F1EB',
    borderWidth: 1,
    borderColor: '#A3826C',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
    marginBottom: 6,
  },
  detailsBadgeText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#54152D',
  },
  detailsTitle: {
    fontSize: 16.5,
    fontWeight: '800',
    color: '#54152D',
  },
  detailsSubtitle: {
    fontSize: 12.5,
    color: '#6E5A50',
    marginTop: 3,
    fontWeight: '600',
  },
  detailsScroll: {
    flexGrow: 0,
  },
  modalWarningBox: {
    backgroundColor: '#FFF7ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    borderRadius: 10,
    padding: 10,
    marginBottom: 12,
  },
  modalWarningText: {
    fontSize: 12,
    color: '#9A3412',
    fontWeight: '600',
    lineHeight: 17,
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
  detailsSection: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E5D8CE',
    padding: 12,
    marginBottom: 12,
  },
  detailsSectionTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: '#54152D',
    marginBottom: 8,
  },
  classBreakdownRow: {
    backgroundColor: '#F7F1EB',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E5D8CE',
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginBottom: 7,
  },
  classBreakdownLabel: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#54152D',
  },
  classBreakdownFare: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#2D1A1E',
    marginTop: 2,
  },
  classBreakdownAvail: {
    fontSize: 11,
    color: '#78655B',
    marginTop: 2,
  },
  haltRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 7,
  },
  haltDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#A3826C',
    marginTop: 5,
    marginRight: 8,
  },
  haltTextCol: {
    flex: 1,
  },
  haltName: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#2D1A1E',
  },
  haltTiming: {
    fontSize: 11,
    color: '#78655B',
    marginTop: 1,
  },
  pointsText: {
    fontSize: 12,
    color: '#46362F',
    lineHeight: 17,
  },
  pointsBold: {
    fontWeight: '800',
    color: '#54152D',
  },
  modalDisclaimerBox: {
    backgroundColor: '#F7F1EB',
    borderRadius: 10,
    padding: 10,
    marginBottom: 12,
  },
  modalDisclaimerText: {
    fontSize: 11,
    color: '#6E5A50',
    fontStyle: 'italic',
    lineHeight: 16,
  },
  modalFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#EAE0D6',
  },
  modalClosePillBtn: {
    backgroundColor: '#F7F1EB',
    borderWidth: 1,
    borderColor: '#A3826C',
    borderRadius: 10,
    paddingVertical: 11,
    paddingHorizontal: 18,
    alignItems: 'center',
  },
  modalClosePillText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#54152D',
  },
  modalSelectBtn: {
    flex: 1,
    backgroundColor: '#54152D',
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
  },
  modalSelectBtnText: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#F7F1EB',
  },
});

import React, { useState, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  TextInput,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  RefreshControl,
  ScrollView,
  Modal,
  Image,
} from 'react-native';
import { colors } from '../theme/colors';
import { spacing } from '../theme/spacing';
import Header from '../components/Header';
import HotelCard from '../components/HotelCard';
import { CloseIcon, SearchIcon } from '../components/Icons';
import { fetchAccommodations, getCachedAccommodations } from '../services/api';
import { useLanguage } from '../i18n/LanguageContext';
import { buildHotelDetailsViewModel } from '../utils/travelDetails';
import {
  ACCOMMODATION_CATEGORIES,
  CURATED_KATRA_ACCOMMODATIONS,
  mergeAccommodationsCatalog,
  filterAccommodationsByCategoryAndQuery,
} from '../utils/accommodationCatalog';

export default function AccommodationScreen({ navigation }) {
  const { t } = useLanguage();
  const [accommodations, setAccommodations] = useState(() => {
    const cached = getCachedAccommodations();
    return Array.isArray(cached) && cached.length > 0
      ? mergeAccommodationsCatalog(cached, CURATED_KATRA_ACCOMMODATIONS)
      : CURATED_KATRA_ACCOMMODATIONS;
  });
  const [selectedCat, setSelectedCat] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedHotelId, setSelectedHotelId] = useState(null);
  const [detailHotel, setDetailHotel] = useState(null);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    loadAccommodations({ forceRefresh: false });
  }, []);

  const loadAccommodations = async ({ forceRefresh = false } = {}) => {
    try {
      const data = await fetchAccommodations({ forceRefresh });
      if (Array.isArray(data) && data.length > 0) {
        setAccommodations(mergeAccommodationsCatalog(data, CURATED_KATRA_ACCOMMODATIONS));
      }
    } catch {
      // Keep cached or curated list
    } finally {
      setRefreshing(false);
    }
  };

  const handleRefresh = () => {
    setRefreshing(true);
    loadAccommodations({ forceRefresh: true });
  };

  const handleSelectHotel = (hotel) => {
    if (!hotel) return;
    setSelectedHotelId(hotel.id || hotel.name);
    setDetailHotel(null);
    navigation.navigate('Booking', {
      initialHotel: hotel.name,
      selectedHotel: hotel.pricePerNight || hotel.price_per_night
        ? {
            id: hotel.id,
            name: hotel.name,
            location: hotel.address || hotel.location || 'Katra',
            roomType: hotel.tariffs?.[0]?.room_category || hotel.category || 'Standard Room',
            pricePerNight: Math.round(hotel.pricePerNight || hotel.price_per_night || 1200),
            badge: hotel.category || hotel.type || 'Pilgrim Stay',
            facilities: Array.isArray(hotel.amenities) ? hotel.amenities : ['Basic Pilgrim Amenities'],
            restrictions: hotel.tariff_disclaimer || hotel.inventoryNote || 'Confirm availability directly with property.',
          }
        : undefined,
    });
  };

  const handleOpenDetails = (hotel) => {
    if (!hotel) return;
    setDetailHotel(hotel);
  };

  const filteredAccommodations = useMemo(
    () => filterAccommodationsByCategoryAndQuery(accommodations, selectedCat, searchQuery),
    [accommodations, selectedCat, searchQuery]
  );

  const hotelDetailsModel = useMemo(
    () => (detailHotel ? buildHotelDetailsViewModel(detailHotel) : null),
    [detailHotel]
  );

  return (
    <View style={styles.container}>
      <Header
        title={t('accommodation.title', 'Pilgrim Accommodation')}
        subtitle="Bhawans, Ashrams & Hotels"
        showBack={true}
        onBackPress={() => navigation.navigate('Assistant')}
      />

      <View style={styles.filterBar}>
        <View style={styles.searchBoxRow}>
          <SearchIcon size={15} color={colors.textSecondary} />
          <TextInput
            style={styles.searchInput}
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Search Katra bhawan, hotel, or landmark..."
            placeholderTextColor={colors.textLight || '#9B8B84'}
            returnKeyType="search"
            accessibilityLabel="Search accommodations"
          />
          {searchQuery.trim().length > 0 ? (
            <TouchableOpacity
              onPress={() => setSearchQuery('')}
              style={styles.searchClearBtn}
              accessibilityRole="button"
              accessibilityLabel="Clear search"
            >
              <CloseIcon size={13} color={colors.primary} />
            </TouchableOpacity>
          ) : null}
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterContent}>
          {ACCOMMODATION_CATEGORIES.map((cat) => (
            <TouchableOpacity
              key={cat}
              style={[
                styles.filterBtn,
                selectedCat === cat && styles.filterBtnActive,
              ]}
              onPress={() => setSelectedCat(cat)}
            >
              <Text
                style={[
                  styles.filterText,
                  selectedCat === cat && styles.filterTextActive,
                ]}
              >
                {cat}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>

      <View style={styles.noticeBar}>
        <Text style={styles.noticeText}>
          Tap any property card to inspect room tariffs, full address, contact info, and Shrine Board advisories. Official bookings open at maavaishnodevi.org.
        </Text>
      </View>

      <FlatList
        data={filteredAccommodations}
        keyExtractor={(item, idx) => item.id || String(idx)}
        renderItem={({ item }) => (
          <HotelCard
            hotel={item}
            selected={selectedHotelId === (item.id || item.name)}
            onPressDetails={handleOpenDetails}
            onSelect={() => handleSelectHotel(item)}
          />
        )}
        contentContainerStyle={styles.listContent}
        ListEmptyComponent={
          <View style={styles.emptyCard}>
            <Text style={styles.emptyTitle}>No matching stays found</Text>
            <Text style={styles.emptySub}>
              No curated stays match "{searchQuery.trim()}" in {selectedCat}. Clear your search or switch to All.
            </Text>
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

      {/* INTERACTIVE HOTEL DETAILS MODAL */}
      <Modal
        visible={Boolean(hotelDetailsModel)}
        transparent={true}
        animationType="slide"
        onRequestClose={() => setDetailHotel(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.detailsSheet}>
            {hotelDetailsModel ? (
              <>
                <View style={styles.modalHeaderRow}>
                  <View style={styles.detailsHeaderLeft}>
                    <View style={styles.categoryPill}>
                      <Text style={styles.categoryPillText}>{hotelDetailsModel.category}</Text>
                    </View>
                    <Text style={styles.detailsTitle}>{hotelDetailsModel.title}</Text>
                    <Text style={styles.detailsSubtitle}>{hotelDetailsModel.subtitle}</Text>
                  </View>
                  <TouchableOpacity
                    onPress={() => setDetailHotel(null)}
                    style={styles.modalCloseBtn}
                    accessibilityRole="button"
                    accessibilityLabel="Close hotel details"
                  >
                    <CloseIcon size={18} color="#54152D" />
                  </TouchableOpacity>
                </View>

                <ScrollView style={styles.detailsScroll} showsVerticalScrollIndicator={false}>
                  {hotelDetailsModel.photos.length > 0 ? (
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      style={{ marginBottom: 12 }}
                    >
                      {hotelDetailsModel.photos.map((p, idx) => {
                        const uri = p.thumbnail_url || p.image_url || p.url;
                        return uri ? (
                          <Image
                            key={`${uri}-${idx}`}
                            source={{ uri }}
                            style={styles.modalPhoto}
                            resizeMode="cover"
                          />
                        ) : null;
                      })}
                    </ScrollView>
                  ) : null}

                  {hotelDetailsModel.description ? (
                    <Text style={styles.modalDesc}>{hotelDetailsModel.description}</Text>
                  ) : null}

                  <View style={styles.detailsCard}>
                    {hotelDetailsModel.rows.map((row) => (
                      <View key={row.label} style={styles.detailRow}>
                        <Text style={styles.detailLabel}>{row.label}</Text>
                        <Text style={styles.detailValue}>{row.value}</Text>
                      </View>
                    ))}
                  </View>

                  {hotelDetailsModel.tariffs.length > 0 ? (
                    <View style={styles.detailsSection}>
                      <Text style={styles.detailsSectionTitle}>
                        Room Types & Tariff Schedule ({hotelDetailsModel.tariffs.length})
                      </Text>
                      {hotelDetailsModel.tariffs.map((tItem, idx) => (
                        <View key={`${tItem.roomCategory}-${idx}`} style={styles.tariffRowBox}>
                          <View style={styles.tariffRowTop}>
                            <Text style={styles.tariffRoomName}>{tItem.roomCategory}</Text>
                            <Text style={styles.tariffPriceText}>{tItem.priceRange}</Text>
                          </View>
                          <Text style={styles.tariffMeta}>
                            {tItem.occupancyPax ? `Max ${tItem.occupancyPax} pax · ` : ''}
                            {tItem.cancellationPolicy ? tItem.cancellationPolicy.replace(/_/g, ' ') : 'Check cancellation rules'}
                          </Text>
                          {tItem.validityNotes ? (
                            <Text style={styles.tariffMeta}>{tItem.validityNotes}</Text>
                          ) : null}
                        </View>
                      ))}
                    </View>
                  ) : null}

                  {hotelDetailsModel.amenities.length > 0 ? (
                    <View style={styles.detailsSection}>
                      <Text style={styles.detailsSectionTitle}>Amenities & Facilities</Text>
                      <View style={styles.amenitiesWrap}>
                        {hotelDetailsModel.amenities.map((am, idx) => (
                          <View key={`${am}-${idx}`} style={styles.amenityChipModal}>
                            <Text style={styles.amenityChipTextModal}>{am}</Text>
                          </View>
                        ))}
                      </View>
                    </View>
                  ) : null}

                  <View style={styles.modalDisclaimerBox}>
                    <Text style={styles.modalDisclaimerText}>{hotelDetailsModel.disclaimer}</Text>
                  </View>
                </ScrollView>

                <View style={styles.modalFooterRow}>
                  <TouchableOpacity
                    style={styles.modalClosePillBtn}
                    onPress={() => setDetailHotel(null)}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.modalClosePillText}>Close</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.modalSelectBtn}
                    onPress={() => handleSelectHotel(detailHotel)}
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
    backgroundColor: colors.background,
  },
  filterBar: {
    backgroundColor: colors.surface,
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderLight,
    ...spacing.shadowSm,
  },
  filterContent: {
    paddingHorizontal: spacing.md,
    gap: spacing.xs,
  },
  searchBoxRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F7F1EB',
    borderWidth: 1,
    borderColor: '#DFCFC1',
    borderRadius: 10,
    marginHorizontal: spacing.md,
    marginBottom: spacing.xs,
    paddingHorizontal: 10,
    height: 38,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    color: colors.text,
    paddingVertical: 4,
  },
  searchClearBtn: {
    padding: 4,
  },
  emptyCard: {
    backgroundColor: '#FFFCF9',
    borderWidth: 1,
    borderColor: '#DFCFC1',
    borderRadius: 12,
    padding: 16,
  },
  emptyTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#54152D',
    marginBottom: 4,
  },
  emptySub: {
    fontSize: 12.5,
    color: '#6E5A50',
    lineHeight: 18,
  },
  filterBtn: {
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: spacing.radiusSm,
    backgroundColor: colors.surfaceSecondary,
    borderWidth: 1,
    borderColor: colors.borderLight,
  },
  filterBtnActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  filterText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.text,
  },
  filterTextActive: {
    color: colors.surface,
    fontWeight: '700',
  },
  noticeBar: {
    backgroundColor: '#FEF3C7',
    paddingHorizontal: spacing.md,
    paddingVertical: 7,
    borderBottomWidth: 1,
    borderBottomColor: '#F59E0B',
  },
  noticeText: {
    fontSize: 11,
    color: '#92400E',
    lineHeight: 15,
  },
  listContent: {
    padding: spacing.md,
    gap: spacing.md,
    paddingBottom: 40,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(30, 12, 18, 0.55)',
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
  detailsHeaderLeft: {
    flex: 1,
  },
  categoryPill: {
    alignSelf: 'flex-start',
    backgroundColor: '#F7F1EB',
    borderWidth: 1,
    borderColor: '#A3826C',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
    marginBottom: 6,
  },
  categoryPillText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#54152D',
  },
  detailsTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#54152D',
  },
  detailsSubtitle: {
    fontSize: 12.5,
    color: '#6E5A50',
    marginTop: 3,
    fontWeight: '600',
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
  detailsScroll: {
    flexGrow: 0,
  },
  modalPhoto: {
    width: 220,
    height: 140,
    borderRadius: 12,
    marginRight: 10,
    backgroundColor: '#F2E7DC',
  },
  modalDesc: {
    fontSize: 13,
    color: '#2D1A1E',
    lineHeight: 19,
    marginBottom: 12,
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
  tariffRowBox: {
    backgroundColor: '#F7F1EB',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E5D8CE',
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginBottom: 7,
  },
  tariffRowTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  tariffRoomName: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#54152D',
    flex: 1,
    marginRight: 8,
  },
  tariffPriceText: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#92400E',
  },
  tariffMeta: {
    fontSize: 11,
    color: '#6E5A50',
    marginTop: 2,
  },
  amenitiesWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  amenityChipModal: {
    backgroundColor: '#F7F1EB',
    borderWidth: 1,
    borderColor: '#A3826C',
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  amenityChipTextModal: {
    fontSize: 11.5,
    fontWeight: '700',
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

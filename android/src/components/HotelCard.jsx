import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Image } from 'react-native';
import { colors } from '../theme/colors';

export default function HotelCard({ hotel, onSelect, onPressDetails, selected = false }) {
  if (!hotel) return null;

  const name = hotel.name || hotel.property_name || 'Katra Accommodation';
  const category = hotel.category || hotel.type || (hotel.operator_type === 'SMVDSB' ? 'Shrine Board' : 'Pilgrim Stay');
  const location = hotel.address || hotel.location || 'Katra Town';
  const distance =
    hotel.distance ||
    (hotel.distance_to_banganga_km != null ? `${hotel.distance_to_banganga_km} km to Banganga Gate` : null);
  const tariffDisplay =
    hotel.tariff ||
    (typeof hotel.price_per_night === 'number' && hotel.price_per_night > 0
      ? `From ₹${Math.round(hotel.price_per_night)} / night`
      : null);
  const amenities = Array.isArray(hotel.amenities)
    ? hotel.amenities
    : Array.isArray(hotel.facilities)
      ? hotel.facilities
      : [];
  const previewPhoto =
    (Array.isArray(hotel.image_gallery) && hotel.image_gallery[0]?.thumbnail_url) ||
    (Array.isArray(hotel.image_gallery) && hotel.image_gallery[0]?.image_url) ||
    hotel.image_url ||
    null;

  return (
    <View style={[styles.card, selected && styles.cardSelected]}>
      <TouchableOpacity
        activeOpacity={0.85}
        onPress={() => (typeof onPressDetails === 'function' ? onPressDetails(hotel) : onSelect?.(hotel))}
        disabled={typeof onPressDetails !== 'function' && typeof onSelect !== 'function'}
        accessibilityRole="button"
        accessibilityLabel={`View hotel details for ${name}`}
      >
        {previewPhoto ? (
          <Image
            source={{ uri: previewPhoto }}
            style={styles.previewImage}
            resizeMode="cover"
          />
        ) : null}

        <View style={styles.headerRow}>
          <View style={styles.titleBox}>
            <Text style={styles.hotelName}>{name}</Text>
            <Text style={styles.locationSub} numberOfLines={2}>{location}</Text>
          </View>

          <View style={styles.badgeCol}>
            <View style={styles.categoryBadge}>
              <Text style={styles.categoryText}>{category}</Text>
            </View>
            {typeof hotel.rating === 'number' && hotel.rating > 0 ? (
              <Text style={styles.ratingText}>★ {hotel.rating}</Text>
            ) : null}
          </View>
        </View>

        {hotel.description ? (
          <Text style={styles.desc} numberOfLines={2}>{hotel.description}</Text>
        ) : hotel.inventoryNote || hotel.room_requirement_note ? (
          <Text style={styles.desc} numberOfLines={2}>{hotel.inventoryNote || hotel.room_requirement_note}</Text>
        ) : null}

        {/* Facilities & Distance */}
        {(distance || tariffDisplay) ? (
          <View style={styles.infoGrid}>
            {distance ? (
              <View style={styles.infoCol}>
                <Text style={styles.infoLabel}>Distance</Text>
                <Text style={styles.infoVal} numberOfLines={2}>{distance}</Text>
              </View>
            ) : null}
            {tariffDisplay ? (
              <View style={styles.infoCol}>
                <Text style={styles.infoLabel}>Tariff</Text>
                <Text style={styles.tariffVal}>{tariffDisplay}</Text>
              </View>
            ) : null}
          </View>
        ) : null}

        {amenities.length > 0 ? (
          <View style={styles.amenitiesRow}>
            {amenities.slice(0, 3).map((am, idx) => (
              <View key={`${am}-${idx}`} style={styles.amenityChip}>
                <Text style={styles.amenityText}>{am}</Text>
              </View>
            ))}
          </View>
        ) : null}
      </TouchableOpacity>

      {/* Isolated Action Buttons */}
      {(typeof onPressDetails === 'function' || typeof onSelect === 'function') ? (
        <View style={styles.actionsRow}>
          {typeof onPressDetails === 'function' ? (
            <TouchableOpacity
              style={styles.detailsBtn}
              onPress={() => onPressDetails(hotel)}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel={`View details for ${name}`}
            >
              <Text style={styles.detailsBtnText}>View Details</Text>
            </TouchableOpacity>
          ) : null}
          {typeof onSelect === 'function' ? (
            <TouchableOpacity
              style={[
                styles.selectBtn,
                typeof onPressDetails === 'function' && styles.selectBtnFlex,
                selected && styles.selectBtnActive,
              ]}
              onPress={() => onSelect(hotel)}
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityLabel={`Select ${name} for booking`}
            >
              <Text style={[styles.selectBtnText, selected && styles.selectBtnTextActive]}>
                {selected ? '✓ Selected' : 'Select for Booking →'}
              </Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : null}

      {/* Honest Inventory Notice */}
      <View style={styles.noticeBox}>
        <Text style={styles.noticeText}>
          {hotel.tariff_disclaimer ||
            'Real-time room availability is not connected; confirm directly on property channels or maavaishnodevi.org.'}
        </Text>
      </View>
    </View>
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
  cardSelected: {
    borderWidth: 2,
    borderColor: '#54152D',
  },
  previewImage: {
    width: '100%',
    height: 135,
    borderRadius: 10,
    marginBottom: 10,
    backgroundColor: '#F2E7DC',
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 8,
  },
  titleBox: {
    flex: 1,
    marginRight: 8,
  },
  hotelName: {
    fontSize: 15.5,
    fontWeight: '800',
    color: colors.burgundy,
  },
  locationSub: {
    fontSize: 11.5,
    color: colors.textSecondary,
    fontWeight: '600',
    marginTop: 2,
  },
  badgeCol: {
    alignItems: 'flex-end',
    gap: 4,
  },
  categoryBadge: {
    backgroundColor: colors.goldSubtle,
    paddingVertical: 3,
    paddingHorizontal: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.goldBorder,
  },
  categoryText: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.burgundy,
  },
  ratingText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#92400E',
  },
  desc: {
    fontSize: 13,
    color: colors.textPrimary,
    lineHeight: 18,
    marginBottom: 8,
  },
  infoGrid: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
    backgroundColor: colors.bgSubtle,
    borderRadius: 8,
    padding: 8,
    marginBottom: 8,
  },
  infoCol: {
    flex: 1,
  },
  infoLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.textMuted,
    textTransform: 'uppercase',
  },
  infoVal: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.burgundy,
    marginTop: 1,
  },
  tariffVal: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.goldDark,
    marginTop: 1,
  },
  amenitiesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 8,
  },
  amenityChip: {
    backgroundColor: '#F7F1EB',
    borderWidth: 1,
    borderColor: '#E5D8CE',
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  amenityText: {
    fontSize: 10.5,
    fontWeight: '600',
    color: '#54152D',
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 6,
  },
  detailsBtn: {
    backgroundColor: '#F7F1EB',
    borderWidth: 1,
    borderColor: '#A3826C',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 8,
    alignItems: 'center',
  },
  detailsBtnText: {
    color: '#54152D',
    fontSize: 12,
    fontWeight: '700',
  },
  selectBtn: {
    backgroundColor: colors.goldSubtle,
    borderWidth: 1.2,
    borderColor: colors.gold,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 8,
    alignItems: 'center',
  },
  selectBtnFlex: {
    flex: 1,
  },
  selectBtnActive: {
    backgroundColor: '#54152D',
    borderColor: '#54152D',
  },
  selectBtnText: {
    color: colors.burgundy,
    fontSize: 12,
    fontWeight: '700',
  },
  selectBtnTextActive: {
    color: '#F7F1EB',
  },
  noticeBox: {
    paddingTop: 4,
  },
  noticeText: {
    fontSize: 10.5,
    color: colors.textMuted,
    lineHeight: 14,
    fontStyle: 'italic',
  },
});

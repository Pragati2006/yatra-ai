import React, { useState, useEffect, useMemo } from 'react';
import {
  Modal,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { spacing } from '../theme/spacing';
import { CloseIcon } from './Icons';
import {
  filterRegionCityGroups,
  getInitialExpandedRegions,
  toggleExpandedRegion,
  normalizeTransportCity,
} from '../utils/transportCatalog';

/**
 * Shared searchable region-based location selector modal for Android Transport & Booking.
 * Matches the established TransportScreen picker-sheet design (#FFFCF9 / #54152D / #A3826C / #F7F1EB).
 */
export default function RegionCityPickerModal({
  visible = false,
  title = 'Select City',
  selectedValue = '',
  regionGroups = [],
  allowCustomEntry = false,
  searchPlaceholder = 'Search city, region, or station/airport code...',
  onSelect,
  onClose,
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedRegions, setExpandedRegions] = useState(() =>
    getInitialExpandedRegions(regionGroups, selectedValue)
  );

  useEffect(() => {
    if (!visible) return;
    setSearchQuery('');
    setExpandedRegions(getInitialExpandedRegions(regionGroups, selectedValue));
  }, [visible, selectedValue, regionGroups]);

  const filtered = useMemo(
    () => filterRegionCityGroups(regionGroups, searchQuery),
    [regionGroups, searchQuery]
  );

  const trimmedQuery = searchQuery.trim();
  const normalizedSelected = normalizeTransportCity(selectedValue);
  const hasExactMatch = filtered.groups.some((grp) =>
    grp.cities.some(
      (c) => c.value.toLowerCase() === trimmedQuery.toLowerCase()
    )
  );

  const handleToggleRegion = (regionName) => {
    setExpandedRegions((prev) => toggleExpandedRegion(prev, regionName));
  };

  const handleChooseCity = (cityVal) => {
    setSearchQuery('');
    onSelect?.(cityVal);
    onClose?.();
  };

  return (
    <Modal
      visible={Boolean(visible)}
      transparent={true}
      animationType="slide"
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.modalBackdrop}
      >
        <TouchableOpacity
          style={styles.backdropDismissArea}
          activeOpacity={1}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Dismiss city selector"
        />
        <View style={styles.pickerSheet}>
          <View style={styles.modalHeaderRow}>
            <Text style={styles.modalTitle}>{title}</Text>
            <TouchableOpacity
              onPress={onClose}
              style={styles.modalCloseBtn}
              accessibilityRole="button"
              accessibilityLabel="Close city selector"
            >
              <CloseIcon size={18} color="#54152D" />
            </TouchableOpacity>
          </View>

          <TextInput
            style={styles.searchInput}
            placeholder={searchPlaceholder}
            placeholderTextColor="#8C7B70"
            value={searchQuery}
            onChangeText={setSearchQuery}
            autoCapitalize="words"
            autoCorrect={false}
          />

          {allowCustomEntry && trimmedQuery && !hasExactMatch ? (
            <TouchableOpacity
              style={styles.customCityBtn}
              onPress={() => handleChooseCity(trimmedQuery)}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel={`Use custom city ${trimmedQuery}`}
            >
              <Text style={styles.customCityBtnText}>
                Use &ldquo;{trimmedQuery}&rdquo;
              </Text>
            </TouchableOpacity>
          ) : null}

          <ScrollView
            style={styles.scrollArea}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {filtered.groups.length === 0 ? (
              <View style={styles.emptyBox}>
                <Text style={styles.noCityFoundText}>
                  {allowCustomEntry
                    ? `No curated place matched "${trimmedQuery}". Tap "Use ${trimmedQuery}" above to enter a custom departure location.`
                    : `No supported place matched "${trimmedQuery}".`}
                </Text>
              </View>
            ) : (
              filtered.groups.map((grp) => {
                const isExpanded =
                  filtered.isSearchActive || Boolean(expandedRegions[grp.region]);
                const containsSelected = grp.cities.some(
                  (c) =>
                    c.value === selectedValue ||
                    (Boolean(normalizedSelected) && c.value === normalizedSelected)
                );

                return (
                  <View
                    key={grp.region}
                    style={[
                      styles.regionCard,
                      containsSelected && styles.regionCardActive,
                    ]}
                  >
                    <TouchableOpacity
                      style={[
                        styles.regionHeaderBtn,
                        isExpanded && styles.regionHeaderBtnExpanded,
                      ]}
                      onPress={() => handleToggleRegion(grp.region)}
                      activeOpacity={0.75}
                      accessibilityRole="button"
                      accessibilityState={{ expanded: isExpanded }}
                      accessibilityLabel={`${grp.label}, ${grp.cities.length} places`}
                    >
                      <View style={styles.regionHeaderLeft}>
                        <Text style={styles.regionTitle}>{grp.label}</Text>
                        <View style={styles.regionCountPill}>
                          <Text style={styles.regionCountText}>
                            {grp.cities.length} {grp.cities.length === 1 ? 'place' : 'places'}
                          </Text>
                        </View>
                      </View>
                      <Text style={styles.regionChevron}>
                        {isExpanded ? '▾' : '▸'}
                      </Text>
                    </TouchableOpacity>

                    {isExpanded ? (
                      <View style={styles.regionCitiesList}>
                        {grp.cities.map((c) => {
                          const isSelected =
                            selectedValue === c.value ||
                            (Boolean(normalizedSelected) && normalizedSelected === c.value);
                          return (
                            <TouchableOpacity
                              key={c.value}
                              style={[
                                styles.cityOptionRow,
                                isSelected && styles.cityOptionRowActive,
                              ]}
                              onPress={() => handleChooseCity(c.value)}
                              activeOpacity={0.75}
                              accessibilityRole="button"
                              accessibilityState={{ selected: isSelected }}
                              accessibilityLabel={`${c.label}${c.subtitle ? `, ${c.subtitle}` : ''}`}
                            >
                              <View style={styles.cityOptionTextCol}>
                                <Text
                                  style={[
                                    styles.cityOptionLabel,
                                    isSelected && styles.cityOptionLabelActive,
                                  ]}
                                >
                                  {c.label}
                                </Text>
                                {c.subtitle ? (
                                  <Text
                                    style={[
                                      styles.cityOptionSubtitle,
                                      isSelected && styles.cityOptionSubtitleActive,
                                    ]}
                                  >
                                    {c.subtitle}
                                  </Text>
                                ) : null}
                              </View>
                              {isSelected ? (
                                <Text style={styles.citySelectedCheck}>Selected</Text>
                              ) : null}
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    ) : null}
                  </View>
                );
              })
            )}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(30, 12, 18, 0.55)',
    justifyContent: 'flex-end',
  },
  backdropDismissArea: {
    flex: 1,
  },
  pickerSheet: {
    backgroundColor: '#FFFCF9',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '82%',
    paddingHorizontal: spacing.base,
    paddingTop: 16,
    paddingBottom: 24,
  },
  modalHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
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
    borderWidth: 1,
    borderColor: '#A3826C',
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
  customCityBtn: {
    backgroundColor: '#F7F1EB',
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: '#A3826C',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    marginBottom: 10,
  },
  customCityBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#54152D',
  },
  scrollArea: {
    flexGrow: 0,
  },
  emptyBox: {
    backgroundColor: '#F7F1EB',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E5D8CE',
    padding: 16,
    alignItems: 'center',
  },
  noCityFoundText: {
    textAlign: 'center',
    color: '#78655B',
    fontSize: 13,
  },
  regionCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E5D8CE',
    marginBottom: 9,
    overflow: 'hidden',
  },
  regionCardActive: {
    borderColor: '#A3826C',
  },
  regionHeaderBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: '#FFFCF9',
  },
  regionHeaderBtnExpanded: {
    backgroundColor: '#F7F1EB',
    borderBottomWidth: 1,
    borderBottomColor: '#E5D8CE',
  },
  regionHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    gap: 8,
    flexWrap: 'wrap',
  },
  regionTitle: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#54152D',
  },
  regionCountPill: {
    backgroundColor: '#EADFD5',
    borderRadius: 12,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  regionCountText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#54152D',
  },
  regionChevron: {
    fontSize: 13,
    color: '#54152D',
    marginLeft: 8,
  },
  regionCitiesList: {
    padding: 8,
    gap: 6,
  },
  cityOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 9,
    paddingHorizontal: 11,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#EFE5DC',
    backgroundColor: '#FFFCF9',
  },
  cityOptionRowActive: {
    backgroundColor: '#54152D',
    borderColor: '#54152D',
  },
  cityOptionTextCol: {
    flex: 1,
    marginRight: 8,
  },
  cityOptionLabel: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#54152D',
  },
  cityOptionLabelActive: {
    color: '#F7F1EB',
    fontWeight: '800',
  },
  cityOptionSubtitle: {
    fontSize: 11,
    color: '#78655B',
    marginTop: 2,
  },
  cityOptionSubtitleActive: {
    color: '#E7D8C9',
  },
  citySelectedCheck: {
    fontSize: 11,
    fontWeight: '800',
    color: '#F7F1EB',
  },
});

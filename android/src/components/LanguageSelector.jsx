import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  Modal,
  ScrollView,
  StyleSheet,
  Pressable,
} from 'react-native';
import { GlobeIcon, CheckIcon, CloseIcon } from './Icons';
import {
  buildLanguageSelectorOptions,
  resolveSelectedLanguageOption,
} from '../i18n/languageSelectorModel';

/**
 * Polished native bottom-sheet language selector for Yatra AI Android.
 * Uses Royal Plum (#54152D), Champagne Taupe (#A3826C), Warm Ivory (#F7F1EB).
 * Never alters preferences on open/dismiss; supports Android back-button dismissal.
 */
export default function LanguageSelector({
  testID,
  value,
  onChange,
  mode = 'ui', // 'ui' | 'chat' | 'voice'
  includeAuto = false,
  label = '',
  helperText = '',
  panelSubtitle = '',
  disabled = false,
  accessibilityLabel = '',
}) {
  const [isOpen, setIsOpen] = useState(false);

  const options = useMemo(
    () => buildLanguageSelectorOptions({ mode, includeAuto }),
    [mode, includeAuto]
  );
  const selectedOption = useMemo(
    () => resolveSelectedLanguageOption(options, value),
    [options, value]
  );

  const handleSelectOption = (opt) => {
    if (!opt || disabled) return;
    setIsOpen(false);
    if (typeof onChange === 'function') {
      onChange(opt.value);
    }
  };

  const triggerA11yLabel =
    accessibilityLabel ||
    `${label || 'Language'}: ${selectedOption?.primaryLabel || 'English'}, ${selectedOption?.modeBadge || 'Manual'}`;

  return (
    <View style={styles.wrapper}>
      {label ? <Text style={styles.fieldLabel}>{label}</Text> : null}

      <TouchableOpacity
        testID={testID}
        activeOpacity={0.8}
        disabled={disabled}
        onPress={() => !disabled && setIsOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={triggerA11yLabel}
        accessibilityState={{ expanded: isOpen, disabled }}
        style={[styles.triggerCard, isOpen && styles.triggerCardOpen, disabled && styles.triggerDisabled]}
      >
        <View style={styles.triggerLeft}>
          <View style={styles.globeBadge}>
            <GlobeIcon size={16} color="#54152D" strokeWidth={2.1} />
          </View>
          <View style={styles.triggerTextCol}>
            <View style={styles.triggerNameRow}>
              <Text style={styles.triggerPrimaryName}>
                {selectedOption?.primaryLabel || 'English'}
              </Text>
              {selectedOption?.secondaryLabel ? (
                <Text style={styles.triggerSecondaryName}>
                  — {selectedOption.secondaryLabel}
                </Text>
              ) : null}
            </View>
            {selectedOption?.description ? (
              <Text style={styles.triggerDesc} numberOfLines={1}>
                {selectedOption.description}
              </Text>
            ) : null}
          </View>
        </View>

        <View style={styles.triggerRight}>
          <View style={[styles.modePill, selectedOption?.isAuto && styles.modePillAuto]}>
            <Text style={styles.modePillText}>{selectedOption?.modeBadge || 'Manual'}</Text>
          </View>
          <Text style={styles.chevronText}>{isOpen ? '▲' : '▼'}</Text>
        </View>
      </TouchableOpacity>

      {helperText ? <Text style={styles.helperText}>{helperText}</Text> : null}

      <Modal
        visible={isOpen}
        transparent={true}
        animationType="slide"
        onRequestClose={() => setIsOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setIsOpen(false)}
            accessibilityLabel="Dismiss language selector"
          />
          <View style={styles.sheetContainer} testID={testID ? `${testID}-sheet` : undefined}>
            <View style={styles.sheetHandle} />
            <View style={styles.sheetHeaderRow}>
              <View style={{ flex: 1, marginRight: 10 }}>
                <Text style={styles.sheetTitle}>{label || 'Select Language'}</Text>
                {panelSubtitle ? (
                  <Text style={styles.sheetSubtitle}>{panelSubtitle}</Text>
                ) : null}
              </View>
              <TouchableOpacity
                onPress={() => setIsOpen(false)}
                style={styles.sheetCloseBtn}
                accessibilityRole="button"
                accessibilityLabel="Close language selector"
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <CloseIcon size={17} color="#54152D" />
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.optionsScroll} showsVerticalScrollIndicator={false}>
              {options.map((opt) => {
                const isSelected = opt.value === selectedOption?.value;
                return (
                  <TouchableOpacity
                    key={opt.value}
                    testID={testID ? `${testID}-option-${opt.value}` : undefined}
                    activeOpacity={0.8}
                    onPress={() => handleSelectOption(opt)}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: isSelected }}
                    accessibilityLabel={`${opt.primaryLabel}${opt.secondaryLabel ? `, ${opt.secondaryLabel}` : ''}, ${opt.modeBadge}`}
                    style={[styles.optionRow, isSelected && styles.optionRowSelected]}
                  >
                    <View style={styles.optionLeft}>
                      <View style={styles.optionTitleRow}>
                        <Text
                          style={[
                            styles.optionPrimaryText,
                            opt.dir === 'rtl' && styles.optionPrimaryRtl,
                          ]}
                        >
                          {opt.primaryLabel}
                        </Text>
                        {opt.secondaryLabel ? (
                          <Text style={styles.optionSecondaryText}>— {opt.secondaryLabel}</Text>
                        ) : null}
                      </View>
                      {opt.description ? (
                        <Text style={styles.optionDescription}>{opt.description}</Text>
                      ) : null}
                    </View>

                    <View style={styles.optionRight}>
                      <View style={[styles.modePill, opt.isAuto && styles.modePillAuto]}>
                        <Text style={styles.modePillText}>{opt.modeBadge}</Text>
                      </View>
                      {isSelected ? (
                        <View style={styles.checkCircle}>
                          <CheckIcon size={13} color="#F7F1EB" strokeWidth={2.5} />
                        </View>
                      ) : (
                        <View style={styles.uncheckedCircle} />
                      )}
                    </View>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    width: '100%',
  },
  fieldLabel: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#54152D',
    marginBottom: 6,
  },
  triggerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFCF9',
    borderWidth: 1.5,
    borderColor: '#DFCFC1',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 11,
    minHeight: 50,
    gap: 8,
  },
  triggerCardOpen: {
    borderColor: '#54152D',
  },
  triggerDisabled: {
    opacity: 0.6,
  },
  triggerLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  globeBadge: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: '#F7F1EB',
    borderWidth: 1,
    borderColor: '#DFCFC1',
    alignItems: 'center',
    justifyContent: 'center',
  },
  triggerTextCol: {
    flex: 1,
  },
  triggerNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 5,
  },
  triggerPrimaryName: {
    fontSize: 14.5,
    fontWeight: '800',
    color: '#54152D',
  },
  triggerSecondaryName: {
    fontSize: 12.5,
    fontWeight: '600',
    color: '#796D69',
  },
  triggerDesc: {
    fontSize: 11.5,
    color: '#6E5A50',
    marginTop: 2,
  },
  triggerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  modePill: {
    backgroundColor: '#F7F1EB',
    borderWidth: 1,
    borderColor: '#DFCFC1',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  modePillAuto: {
    backgroundColor: '#EFE4DA',
    borderColor: '#A3826C',
  },
  modePillText: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#54152D',
  },
  chevronText: {
    fontSize: 10,
    color: '#54152D',
    fontWeight: '800',
  },
  helperText: {
    fontSize: 11.5,
    color: '#796D69',
    marginTop: 5,
    lineHeight: 16,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(26, 10, 16, 0.56)',
    justifyContent: 'flex-end',
  },
  sheetContainer: {
    backgroundColor: '#FFFCF9',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderTopWidth: 1.5,
    borderColor: '#DFCFC1',
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 24,
    maxHeight: '78%',
  },
  sheetHandle: {
    alignSelf: 'center',
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#DFCFC1',
    marginBottom: 12,
  },
  sheetHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#EAE0D6',
    marginBottom: 10,
  },
  sheetTitle: {
    fontSize: 16.5,
    fontWeight: '800',
    color: '#54152D',
  },
  sheetSubtitle: {
    fontSize: 12,
    color: '#6E5A50',
    marginTop: 3,
    lineHeight: 17,
  },
  sheetCloseBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#F7F1EB',
    borderWidth: 1,
    borderColor: '#DFCFC1',
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionsScroll: {
    flexGrow: 0,
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 12,
    minHeight: 54,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#EAE0D6',
    backgroundColor: '#FFFFFF',
    marginBottom: 8,
    gap: 10,
  },
  optionRowSelected: {
    backgroundColor: '#F7F1EB',
    borderWidth: 1.5,
    borderColor: '#54152D',
  },
  optionLeft: {
    flex: 1,
  },
  optionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  optionPrimaryText: {
    fontSize: 15.5,
    fontWeight: '800',
    color: '#54152D',
  },
  optionPrimaryRtl: {
    writingDirection: 'rtl',
  },
  optionSecondaryText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#796D69',
  },
  optionDescription: {
    fontSize: 12,
    color: '#6E5A50',
    marginTop: 3,
    lineHeight: 16,
  },
  optionRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  checkCircle: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#54152D',
    alignItems: 'center',
    justifyContent: 'center',
  },
  uncheckedCircle: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    borderColor: '#A3826C',
    backgroundColor: '#FFFCF9',
  },
});


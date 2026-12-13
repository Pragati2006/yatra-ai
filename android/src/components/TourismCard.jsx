import React, { useState, useEffect, useMemo, useRef } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Image, ActivityIndicator, Modal, ScrollView, Dimensions } from 'react-native';
import { colors } from '../theme/colors';
import { CloseIcon } from './Icons';
import {
  VERIFIED_DESTINATION_GALLERIES,
  getCandidateImageUrls,
  buildAndroidImageSource,
  markImageUriFailed,
} from '../utils/destinationImages';
import {
  buildDestinationPhotoList,
  filterWorkingPhotos,
  clampPhotoIndex,
  getStepPhotoIndex,
  formatPhotoCounter,
} from '../utils/destinationGallery';
import { buildSightseeingDetailsViewModel } from '../utils/travelDetails';

export default function TourismCard({ place, spot, onAskAssistant }) {
  const [expanded, setExpanded] = useState(false);
  const [detailsModalOpen, setDetailsModalOpen] = useState(false);
  const [imageError, setImageError] = useState(false);
  const [imageLoading, setImageLoading] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [candidateIdx, setCandidateIdx] = useState(0);
  const target = place || spot || {};

  const name = target.name || 'Holy Pilgrimage Site';
  const categoryType = target.category_type || null;
  const isReligious = categoryType === 'religious_site' || (!categoryType && !['Nature', 'Hill station', 'Hill station / adventure', 'Kashmir', 'nature_destination', 'historical_site', 'tourist_attraction'].includes(target.category));
  const category = target.category || (isReligious ? 'Holy Shrine' : 'Tourist Attraction');
  const altitude = target.altitude_m ? `~${target.altitude_m} m` : (target.altitude || target.elevation || 'Katra Region');
  const description = target.description || '';
  const distance = target.distance || null;

  // Resolve gallery from target or local verified catalogue
  const localEntry =
    VERIFIED_DESTINATION_GALLERIES[name] ||
    VERIFIED_DESTINATION_GALLERIES[target.name] ||
    Object.values(VERIFIED_DESTINATION_GALLERIES).find(
      (v) => (v.name || '').toLowerCase() === (name || '').toLowerCase()
    ) ||
    null;

  const gallery =
    Array.isArray(target.image_gallery) && target.image_gallery.length > 0
      ? target.image_gallery
      : localEntry?.images || [];

  const candidateUrls = useMemo(
    () => getCandidateImageUrls(target, gallery),
    [name, target.image_url, target.thumbnail_url, target.image, gallery]
  );

  useEffect(() => {
    setCandidateIdx(0);
    setImageError(candidateUrls.length === 0);
  }, [name, candidateUrls.length]);

  const rawCandidate = candidateUrls[candidateIdx] || null;
  let imageUrl = null;
  if (rawCandidate) {
    try {
      imageUrl = encodeURI(decodeURI(rawCandidate));
    } catch {
      imageUrl = rawCandidate;
    }
  }
  const imageSourceMeta = imageUrl ? buildAndroidImageSource(imageUrl) : null;

  const allGalleryPhotos = useMemo(() => {
    return buildDestinationPhotoList({ ...target, image_gallery: gallery }, (u) => {
      if (!u) return null;
      const built = buildAndroidImageSource(u);
      return built?.uri || (typeof u === 'string' ? u : null);
    });
  }, [target, gallery]);
  const [failedGalleryUrls, setFailedGalleryUrls] = useState([]);
  const [activePhotoIdx, setActivePhotoIdx] = useState(0);
  const [modalLoading, setModalLoading] = useState(false);
  const galleryScrollRef = useRef(null);
  const modalSlideWidth = Math.max(240, Math.min(360, (Dimensions.get('window')?.width || 360) - 56));

  const validGalleryPhotos = useMemo(
    () => filterWorkingPhotos(allGalleryPhotos, failedGalleryUrls),
    [allGalleryPhotos, failedGalleryUrls]
  );
  const safeGalleryIdx = clampPhotoIndex(activePhotoIdx, validGalleryPhotos.length);
  const activeGalleryPhoto = validGalleryPhotos[safeGalleryIdx] || null;
  const photoMeta = activeGalleryPhoto || gallery[0] || (imageUrl ? { title: name, image_url: imageUrl, thumbnail_url: imageUrl } : null);
  const lightboxUrl = activeGalleryPhoto?.url || imageUrl || photoMeta?.thumbnail_url || photoMeta?.image_url || null;
  const lightboxSource = lightboxUrl ? buildAndroidImageSource(lightboxUrl) : null;

  useEffect(() => {
    setFailedGalleryUrls([]);
    setActivePhotoIdx(0);
    setModalLoading(false);
  }, [name, target?.id]);

  const markGalleryPhotoFailed = (badUrl) => {
    if (!badUrl) return;
    setFailedGalleryUrls((prev) => {
      const next = prev.includes(badUrl) ? prev : [...prev, badUrl];
      const remaining = filterWorkingPhotos(allGalleryPhotos, next);
      if (remaining.length === 0) {
        setLightboxOpen(false);
      } else {
        setActivePhotoIdx((idx) => clampPhotoIndex(idx, remaining.length));
      }
      return next;
    });
    setModalLoading(false);
  };

  const scrollToGalleryIndex = (nextIdx) => {
    if (!validGalleryPhotos.length) return;
    const clamped = clampPhotoIndex(nextIdx, validGalleryPhotos.length);
    setActivePhotoIdx(clamped);
    if (galleryScrollRef.current && typeof galleryScrollRef.current.scrollTo === 'function') {
      galleryScrollRef.current.scrollTo({ x: clamped * modalSlideWidth, animated: true });
    }
  };
  const timings = isReligious
    ? (target.darshan_timings || target.timings || null)
    : (target.visiting_hours || (target.visiting_hours_verified ? target.timings : 'Daytime access (weather permitting)'));
  const timingsLabel = isReligious ? 'Darshan Timings:' : 'Visiting Hours:';
  const significance = isReligious ? (target.religious_information || target.significance || null) : (target.historical_background || target.significance || null);
  const significanceLabel = isReligious ? 'Sacred Significance:' : 'Historical / Cultural Background:';
  const bestTime = !isReligious ? target.best_time_to_visit : null;
  const entryFee = target.entry_fee || null;
  const accessibility = !isReligious ? target.accessibility : null;
  const seasonalRestrictions = !isReligious ? target.seasonal_restrictions : null;
  const tips = target.travel_tips || target.darshanTips || null;
  const detailsModel = useMemo(
    () => (detailsModalOpen ? buildSightseeingDetailsViewModel(target, validGalleryPhotos) : null),
    [detailsModalOpen, target, validGalleryPhotos]
  );

  return (
    <View style={styles.card}>
      {imageUrl && !imageError ? (
        <TouchableOpacity
          style={styles.imageContainer}
          onPress={() => {
            setActivePhotoIdx(0);
            setLightboxOpen(true);
          }}
          activeOpacity={0.9}
          accessibilityLabel={`View full photo for ${name}`}
        >
          <Image
            source={imageSourceMeta?.headers ? { uri: imageUrl, headers: imageSourceMeta.headers } : { uri: imageUrl }}
            style={styles.cardImage}
            onLoadStart={() => setImageLoading(true)}
            onLoadEnd={() => setImageLoading(false)}
            onError={() => {
              setImageLoading(false);
              if (imageUrl) {
                markImageUriFailed(imageUrl);
                markGalleryPhotoFailed(imageUrl);
              }
              if (candidateIdx < candidateUrls.length - 1) {
                setCandidateIdx((prev) => prev + 1);
              } else {
                setImageError(true);
              }
            }}
            resizeMode="cover"
          />
          {imageLoading && (
            <View style={styles.imageLoadingOverlay}>
              <ActivityIndicator size="small" color={colors.goldDark} />
            </View>
          )}
          {validGalleryPhotos.length > 1 && (
            <View style={styles.photoCountBadge} testID="tourism-photo-count-badge">
              <Text style={styles.photoCountText}>📷 {validGalleryPhotos.length} photos</Text>
            </View>
          )}
        </TouchableOpacity>
      ) : null}

      {/* Lightbox Modal */}
      {lightboxOpen && photoMeta && !imageError && lightboxUrl && (
        <Modal
          visible={lightboxOpen}
          transparent
          animationType="fade"
          onRequestClose={() => setLightboxOpen(false)}
        >
          <View style={styles.lightboxBackdrop}>
            <View style={styles.lightboxCard}>
              <View style={styles.lightboxTopBar}>
                <Text style={styles.lightboxTitle} numberOfLines={1}>
                  {name} — {photoMeta.title || 'Verified Photograph'}
                </Text>
                <TouchableOpacity
                  style={styles.lightboxCloseBtn}
                  onPress={() => setLightboxOpen(false)}
                  activeOpacity={0.7}
                >
                  <CloseIcon size={18} color="#FFFFFF" strokeWidth={2.2} />
                </TouchableOpacity>
              </View>

              {validGalleryPhotos.length > 0 ? (
                <View style={{ width: '100%', alignItems: 'center' }}>
                  <View
                    style={{
                      width: modalSlideWidth,
                      flexDirection: 'row',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      marginBottom: 8,
                    }}
                  >
                    <View
                      testID="tourism-gallery-counter"
                      style={{
                        backgroundColor: 'rgba(84, 21, 45, 0.12)',
                        paddingHorizontal: 10,
                        paddingVertical: 3,
                        borderRadius: 12,
                      }}
                    >
                      <Text style={{ fontSize: 12, fontWeight: '700', color: '#54152D' }}>
                        {formatPhotoCounter(safeGalleryIdx, validGalleryPhotos.length)}
                      </Text>
                    </View>
                    {validGalleryPhotos.length > 1 && (
                      <View style={{ flexDirection: 'row', gap: 8 }}>
                        <TouchableOpacity
                          testID="tourism-gallery-prev"
                          onPress={() => scrollToGalleryIndex(getStepPhotoIndex(safeGalleryIdx, -1, validGalleryPhotos.length))}
                          style={{
                            backgroundColor: '#54152D',
                            paddingHorizontal: 12,
                            paddingVertical: 5,
                            borderRadius: 14,
                          }}
                        >
                          <Text style={{ color: '#FFFFFF', fontWeight: '700', fontSize: 12 }}>‹ Prev</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          testID="tourism-gallery-next"
                          onPress={() => scrollToGalleryIndex(getStepPhotoIndex(safeGalleryIdx, 1, validGalleryPhotos.length))}
                          style={{
                            backgroundColor: '#54152D',
                            paddingHorizontal: 12,
                            paddingVertical: 5,
                            borderRadius: 14,
                          }}
                        >
                          <Text style={{ color: '#FFFFFF', fontWeight: '700', fontSize: 12 }}>Next ›</Text>
                        </TouchableOpacity>
                      </View>
                    )}
                  </View>

                  <View style={{ width: modalSlideWidth, height: 280, position: 'relative' }}>
                    <ScrollView
                      ref={galleryScrollRef}
                      horizontal
                      pagingEnabled
                      showsHorizontalScrollIndicator={false}
                      onMomentumScrollEnd={(e) => {
                        const offsetX = e?.nativeEvent?.contentOffset?.x || 0;
                        const nextIdx = Math.round(offsetX / Math.max(1, modalSlideWidth));
                        setActivePhotoIdx(clampPhotoIndex(nextIdx, validGalleryPhotos.length));
                      }}
                      style={{ width: modalSlideWidth, height: 280 }}
                    >
                      {validGalleryPhotos.map((item, idx) => {
                        const slideSource = buildAndroidImageSource(item.url) || { uri: item.url };
                        return (
                          <View
                            key={item.url || `slide-${idx}`}
                            style={{
                              width: modalSlideWidth,
                              height: 280,
                              backgroundColor: '#1A0E10',
                              borderRadius: 10,
                              overflow: 'hidden',
                              justifyContent: 'center',
                              alignItems: 'center',
                            }}
                          >
                            <Image
                              source={slideSource}
                              style={{ width: modalSlideWidth, height: 280 }}
                              resizeMode="contain"
                              onLoadStart={() => {
                                if (idx === safeGalleryIdx) setModalLoading(true);
                              }}
                              onLoadEnd={() => setModalLoading(false)}
                              onError={() => markGalleryPhotoFailed(item.url)}
                            />
                          </View>
                        );
                      })}
                    </ScrollView>
                    {modalLoading && (
                      <View
                        style={{
                          ...StyleSheet.absoluteFillObject,
                          justifyContent: 'center',
                          alignItems: 'center',
                          backgroundColor: 'rgba(26, 14, 16, 0.35)',
                        }}
                      >
                        <ActivityIndicator size="small" color="#F4E5BE" />
                      </View>
                    )}
                  </View>

                  {validGalleryPhotos.length > 1 && (
                    <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 6, marginTop: 10 }}>
                      {validGalleryPhotos.map((p, idx) => (
                        <TouchableOpacity
                          key={p.url || `dot-${idx}`}
                          onPress={() => scrollToGalleryIndex(idx)}
                          style={{
                            width: idx === safeGalleryIdx ? 18 : 7,
                            height: 7,
                            borderRadius: 4,
                            backgroundColor: idx === safeGalleryIdx ? '#54152D' : '#D5C7BA',
                          }}
                        />
                      ))}
                    </View>
                  )}
                </View>
              ) : (
                <Image
                  source={lightboxSource || { uri: lightboxUrl }}
                  style={styles.lightboxFullImage}
                  resizeMode="contain"
                  onError={() => setLightboxOpen(false)}
                />
              )}

              <View style={styles.lightboxMetaRow}>
                <Text style={styles.lightboxAttribution} numberOfLines={2}>
                  {photoMeta.attribution || (photoMeta.photographer ? `Photo by ${photoMeta.photographer}` : 'Wikimedia Commons')}
                </Text>
              </View>
            </View>
          </View>
        </Modal>
      )}

      <TouchableOpacity
        activeOpacity={0.85}
        onPress={() => setDetailsModalOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={`View full details for ${name}`}
      >
        <View style={styles.headerRow}>
          <View style={styles.titleContainer}>
            <Text style={styles.placeName}>{name}</Text>
            <Text style={styles.categoryBadge}>{category}</Text>
          </View>
          <Text style={styles.altitudeText}>{altitude}</Text>
        </View>

        <Text style={styles.description} numberOfLines={expanded ? undefined : 3}>
          {description}
        </Text>
      </TouchableOpacity>

      {/* Expanded Particulars */}
      {expanded && (
        <View style={styles.detailsBox}>
          {distance && (
            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Distance from Bhawan/Katra:</Text>
              <Text style={styles.detailValue}>{distance}</Text>
            </View>
          )}
          {timings && (
            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>{timingsLabel}</Text>
              <Text style={styles.detailValue}>{timings}</Text>
            </View>
          )}
          {bestTime && (
            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Best Time to Visit:</Text>
              <Text style={styles.detailValue}>{bestTime}</Text>
            </View>
          )}
          {entryFee && (
            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Entry Fee:</Text>
              <Text style={styles.detailValue}>{entryFee}</Text>
            </View>
          )}
          {accessibility && (
            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Accessibility:</Text>
              <Text style={styles.detailValue}>{accessibility}</Text>
            </View>
          )}
          {seasonalRestrictions && (
            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Seasonal Restrictions:</Text>
              <Text style={styles.detailValue}>{seasonalRestrictions}</Text>
            </View>
          )}
          {significance && (
            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>{significanceLabel}</Text>
              <Text style={styles.detailValue}>{significance}</Text>
            </View>
          )}
          {tips && (
            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>{isReligious ? 'Pilgrim Advisory:' : 'Traveler Advisory:'}</Text>
              <Text style={styles.detailValue}>{tips}</Text>
            </View>
          )}
          {photoMeta?.attribution && (
            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Photograph:</Text>
              <Text style={styles.detailValue}>{photoMeta.attribution}</Text>
            </View>
          )}
        </View>
      )}

      {/* Action Row */}
      <View style={styles.footerRow}>
        <TouchableOpacity onPress={() => setDetailsModalOpen(true)} style={styles.expandBtn}>
          <Text style={styles.expandText}>Full Details →</Text>
        </TouchableOpacity>

        <TouchableOpacity onPress={() => setExpanded(!expanded)} style={styles.expandBtn}>
          <Text style={styles.expandText}>{expanded ? 'Show Less ▲' : 'View Guidelines ▼'}</Text>
        </TouchableOpacity>

        {onAskAssistant && (
          <TouchableOpacity
            style={styles.askBtn}
            onPress={() => onAskAssistant(`Tell me details about visiting ${name}`)}
          >
            <Text style={styles.askBtnText}>Ask AI</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Complete Attraction Details Modal */}
      {detailsModalOpen && detailsModel ? (
        <Modal
          visible={detailsModalOpen}
          transparent
          animationType="slide"
          onRequestClose={() => setDetailsModalOpen(false)}
        >
          <View style={styles.detailsBackdrop}>
            <View style={styles.detailsSheet}>
              <View style={styles.detailsModalHeader}>
                <View style={{ flex: 1, marginRight: 8 }}>
                  <View style={styles.detailsModalCatPill}>
                    <Text style={styles.detailsModalCatText}>{detailsModel.category}</Text>
                  </View>
                  <Text style={styles.detailsModalTitle}>{detailsModel.title}</Text>
                  <Text style={styles.detailsModalSub}>{detailsModel.subtitle}</Text>
                </View>
                <TouchableOpacity
                  onPress={() => setDetailsModalOpen(false)}
                  style={styles.detailsModalCloseIcon}
                  accessibilityRole="button"
                  accessibilityLabel={`Close details for ${detailsModel.title}`}
                >
                  <CloseIcon size={18} color="#54152D" />
                </TouchableOpacity>
              </View>

              <ScrollView style={{ flexGrow: 0 }} showsVerticalScrollIndicator={false}>
                {detailsModel.photos.length > 0 ? (
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    style={{ marginBottom: 12 }}
                  >
                    {detailsModel.photos.map((photo, idx) => {
                      const photoUri = photo?.url || photo?.thumbnailUrl || photo?.thumbnail_url || photo?.image_url;
                      if (!photoUri) return null;
                      const srcMeta = buildAndroidImageSource(photoUri) || { uri: photoUri };
                      return (
                        <Image
                          key={`${photoUri}-${idx}`}
                          source={srcMeta}
                          style={styles.detailsModalGalleryImg}
                          resizeMode="cover"
                        />
                      );
                    })}
                  </ScrollView>
                ) : null}

                {detailsModel.description ? (
                  <Text style={styles.detailsModalDesc}>{detailsModel.description}</Text>
                ) : null}

                {detailsModel.significanceText ? (
                  <View style={styles.detailsModalHighlightBox}>
                    <Text style={styles.detailsModalHighlightTitle}>
                      {detailsModel.significanceLabel}
                    </Text>
                    <Text style={styles.detailsModalHighlightText}>
                      {detailsModel.significanceText}
                    </Text>
                  </View>
                ) : null}

                {detailsModel.rows.length > 0 ? (
                  <View style={styles.detailsModalInfoCard}>
                    {detailsModel.rows.map((row) => (
                      <View key={row.label} style={styles.detailsModalInfoRow}>
                        <Text style={styles.detailsModalInfoLabel}>{row.label}</Text>
                        <Text style={styles.detailsModalInfoVal}>{row.value}</Text>
                      </View>
                    ))}
                  </View>
                ) : null}

                {detailsModel.highlights.length > 0 ? (
                  <View style={styles.detailsModalListBox}>
                    <Text style={styles.detailsModalListTitle}>Key Highlights</Text>
                    {detailsModel.highlights.map((h, i) => (
                      <Text key={`${h}-${i}`} style={styles.detailsModalListItem}>• {h}</Text>
                    ))}
                  </View>
                ) : null}

                {detailsModel.facilities.length > 0 ? (
                  <View style={styles.detailsModalListBox}>
                    <Text style={styles.detailsModalListTitle}>Available Facilities</Text>
                    {detailsModel.facilities.map((fac, i) => (
                      <Text key={`${fac}-${i}`} style={styles.detailsModalListItem}>• {fac}</Text>
                    ))}
                  </View>
                ) : null}

                {detailsModel.nearbyAttractions.length > 0 ? (
                  <View style={styles.detailsModalListBox}>
                    <Text style={styles.detailsModalListTitle}>Nearby Attractions</Text>
                    {detailsModel.nearbyAttractions.map((nb, i) => (
                      <Text key={`${nb}-${i}`} style={styles.detailsModalListItem}>• {nb}</Text>
                    ))}
                  </View>
                ) : null}

                {detailsModel.tips ? (
                  <View style={styles.detailsModalTipsBox}>
                    <Text style={styles.detailsModalListTitle}>
                      {detailsModel.isReligious ? 'Pilgrim Advisory & Notes' : 'Traveler Safety & Tips'}
                    </Text>
                    <Text style={styles.detailsModalHighlightText}>{detailsModel.tips}</Text>
                  </View>
                ) : null}
              </ScrollView>

              <View style={styles.detailsModalFooter}>
                <TouchableOpacity
                  style={styles.detailsModalCloseBtn}
                  onPress={() => setDetailsModalOpen(false)}
                  activeOpacity={0.8}
                >
                  <Text style={styles.detailsModalCloseText}>Close</Text>
                </TouchableOpacity>
                {onAskAssistant ? (
                  <TouchableOpacity
                    style={styles.detailsModalAskBtn}
                    onPress={() => {
                      setDetailsModalOpen(false);
                      onAskAssistant(`Tell me details about visiting ${name}`);
                    }}
                    activeOpacity={0.85}
                  >
                    <Text style={styles.detailsModalAskText}>Ask Yatra AI</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            </View>
          </View>
        </Modal>
      ) : null}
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
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 2,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 8,
  },
  titleContainer: {
    flex: 1,
    marginRight: 8,
  },
  placeName: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.burgundy,
  },
  categoryBadge: {
    fontSize: 11,
    color: colors.goldDark,
    fontWeight: '700',
    marginTop: 2,
  },
  altitudeText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textSecondary,
    backgroundColor: colors.goldSubtle,
    paddingVertical: 2,
    paddingHorizontal: 8,
    borderRadius: 8,
  },
  description: {
    fontSize: 13.5,
    color: colors.textPrimary,
    lineHeight: 19,
    marginBottom: 8,
  },
  detailsBox: {
    backgroundColor: colors.bgSubtle,
    padding: 10,
    borderRadius: 8,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: colors.borderLight,
  },
  detailRow: {
    marginBottom: 6,
  },
  detailLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.burgundy,
  },
  detailValue: {
    fontSize: 12.5,
    color: colors.textSecondary,
    marginTop: 1,
  },
  footerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: colors.borderLight,
    paddingTop: 8,
  },
  expandText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.burgundy,
  },
  askBtn: {
    backgroundColor: colors.goldSubtle,
    borderWidth: 1,
    borderColor: colors.goldBorder,
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: 8,
  },
  askBtnText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: colors.burgundy,
  },
  imageContainer: {
    position: 'relative',
    height: 140,
    borderRadius: 10,
    overflow: 'hidden',
    marginBottom: 10,
    backgroundColor: '#3D0810',
  },
  cardImage: {
    width: '100%',
    height: '100%',
  },
  imageLoadingOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(61, 8, 16, 0.4)',
  },
  photoCountBadge: {
    position: 'absolute',
    bottom: 6,
    right: 6,
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    paddingVertical: 2,
    paddingHorizontal: 8,
    borderRadius: 8,
  },
  photoCountText: {
    color: '#F4E5BE',
    fontSize: 10.5,
    fontWeight: '700',
  },
  lightboxBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(26, 12, 18, 0.92)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  lightboxCard: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: '#240B15',
    borderRadius: 14,
    overflow: 'hidden',
    borderWidth: 1.2,
    borderColor: colors.goldBorder,
  },
  lightboxTopBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(163, 130, 108, 0.3)',
  },
  lightboxTitle: {
    color: '#F4E5BE',
    fontSize: 13,
    fontWeight: '700',
    flex: 1,
    marginRight: 8,
  },
  lightboxCloseBtn: {
    padding: 4,
  },
  lightboxFullImage: {
    width: '100%',
    height: 260,
    backgroundColor: '#15050C',
  },
  lightboxMetaRow: {
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  lightboxAttribution: {
    color: '#E0D0C0',
    fontSize: 11,
  },
  detailsBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(30, 12, 18, 0.58)',
    justifyContent: 'flex-end',
  },
  detailsSheet: {
    backgroundColor: '#FFFCF9',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '86%',
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 20,
  },
  detailsModalHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  detailsModalCatPill: {
    alignSelf: 'flex-start',
    backgroundColor: '#F7F1EB',
    borderWidth: 1,
    borderColor: '#A3826C',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
    marginBottom: 6,
  },
  detailsModalCatText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#54152D',
  },
  detailsModalTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#54152D',
  },
  detailsModalSub: {
    fontSize: 12.5,
    color: '#6E5A50',
    marginTop: 2,
    fontWeight: '600',
  },
  detailsModalCloseIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#F7F1EB',
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailsModalGalleryImg: {
    width: 220,
    height: 140,
    borderRadius: 12,
    marginRight: 10,
    backgroundColor: '#240B15',
  },
  detailsModalDesc: {
    fontSize: 13.5,
    color: '#2D1A1E',
    lineHeight: 20,
    marginBottom: 12,
  },
  detailsModalHighlightBox: {
    backgroundColor: '#F7F1EB',
    borderWidth: 1,
    borderColor: '#DFCFC1',
    borderRadius: 12,
    padding: 12,
    marginBottom: 12,
  },
  detailsModalHighlightTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: '#54152D',
    marginBottom: 4,
  },
  detailsModalHighlightText: {
    fontSize: 12.5,
    color: '#3D2B2F',
    lineHeight: 18,
  },
  detailsModalInfoCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E5D8CE',
    paddingHorizontal: 12,
    paddingVertical: 6,
    marginBottom: 12,
  },
  detailsModalInfoRow: {
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: '#EFE5DC',
  },
  detailsModalInfoLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#8C7060',
    textTransform: 'uppercase',
    marginBottom: 2,
  },
  detailsModalInfoVal: {
    fontSize: 13,
    fontWeight: '700',
    color: '#2D1A1E',
  },
  detailsModalListBox: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E5D8CE',
    padding: 12,
    marginBottom: 12,
  },
  detailsModalListTitle: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#54152D',
    marginBottom: 6,
  },
  detailsModalListItem: {
    fontSize: 12.5,
    color: '#3D2B2F',
    lineHeight: 19,
  },
  detailsModalTipsBox: {
    backgroundColor: '#FFFBEB',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#FDE68A',
    padding: 12,
    marginBottom: 12,
  },
  detailsModalFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#EAE0D6',
  },
  detailsModalCloseBtn: {
    backgroundColor: '#F7F1EB',
    borderWidth: 1,
    borderColor: '#A3826C',
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 18,
    alignItems: 'center',
  },
  detailsModalCloseText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#54152D',
  },
  detailsModalAskBtn: {
    flex: 1,
    backgroundColor: '#54152D',
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
  },
  detailsModalAskText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#F7F1EB',
  },
});

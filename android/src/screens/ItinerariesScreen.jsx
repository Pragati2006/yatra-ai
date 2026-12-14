import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Alert,
  Modal,
  RefreshControl,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from '../theme/colors';
import Header from '../components/Header';
import {
  MapIcon,
  CalendarIcon,
  UserIcon,
  PlusIcon,
  RefreshIcon,
  SearchIcon,
  EditIcon,
  ShareIcon,
  TrashIcon,
  ClockIcon,
  ArrowRightIcon,
} from '../components/Icons';
import {
  listItineraries,
  upsertItinerary,
  deleteItineraryById,
  acceptItineraryInvite,
  getAuthMe,
  getMobileGuestSessionId,
  subscribeAuthInvalidation,
  generateGuestItinerary,
  generateAuthenticatedItinerary,
  getGuestItinerarySession,
  setGuestItinerarySession,
  recordPolicyConsent,
  ensureGuestSession,
} from '../services/api';
import {
  AI_DISCLOSURE_VERSION,
  DEFAULT_PRIVACY_BUNDLE,
  buildAiConsentScope,
  clearInvalidMobileAiConsentRecord,
  extractAiConsentRequiredError,
  hasAcceptedCurrentAiDisclosure,
} from '../utils/privacyConfig';
import {
  validateGuestItineraryForm,
  buildGuestItineraryRequest,
  validateCreateItineraryModal,
  normalizeGeneratedItineraryResponse,
  formatItineraryGenerationError,
  sanitizeWholeNumberInput,
} from '../utils/itineraryForm';
import { useLanguage } from '../i18n/LanguageContext';

function RoleChip({ role }) {
  const r = String(role || 'VIEWER').toUpperCase();
  const bg = r === 'OWNER' ? colors.royalPlum : r === 'EDITOR' ? '#D1FAE5' : '#F2EAE4';
  const fg = r === 'OWNER' ? '#FFFFFF' : r === 'EDITOR' ? '#065F46' : colors.royalPlum;
  return (
    <View style={[styles.roleChip, { backgroundColor: bg }]}>
      <Text style={[styles.roleChipText, { color: fg }]}>{r}</Text>
    </View>
  );
}

export default function ItinerariesScreen({ navigation }) {
  const insets = useSafeAreaInsets();
  const { t, textAlign } = useLanguage();
  const [user, setUser] = useState(null);
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);
  const [deletingId, setDeletingId] = useState(null);
  const [statusNotice, setStatusNotice] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [inviteToken, setInviteToken] = useState('');

  // Create modal
  const [createVisible, setCreateVisible] = useState(false);
  const [newTitle, setNewTitle] = useState('Sacred Vaishno Devi Yatra');
  const [newDays, setNewDays] = useState('4');
  const [newPax, setNewPax] = useState('2');
  const [newStartDate, setNewStartDate] = useState('');
  const [createFieldErrors, setCreateFieldErrors] = useState({});
  const [creatingTrip, setCreatingTrip] = useState(false);

  // Guest generator state (no auth required)
  const [guestSessionDraft, setGuestSessionDraft] = useState(() => getGuestItinerarySession().draft);
  const [guestDest, setGuestDest] = useState('Shri Mata Vaishno Devi Shrine');
  const [guestOrigin, setGuestOrigin] = useState('New Delhi');
  const [guestStartDate, setGuestStartDate] = useState('');
  const [guestDuration, setGuestDuration] = useState('4');
  const [guestPax, setGuestPax] = useState('2');
  const [guestBudget, setGuestBudget] = useState('18000');
  const [guestPace, setGuestPace] = useState('balanced');
  const [generatingGuest, setGeneratingGuest] = useState(false);
  const [guestFieldErrors, setGuestFieldErrors] = useState({});
  const [guestError, setGuestError] = useState(null);
  const [aiDisclosureVisible, setAiDisclosureVisible] = useState(false);
  const [aiAckChecked, setAiAckChecked] = useState(false);
  const [aiDisclosureError, setAiDisclosureError] = useState('');
  const [aiDisclosureBusy, setAiDisclosureBusy] = useState(false);
  const [pendingAiGenerate, setPendingAiGenerate] = useState(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const loadData = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    setGuestSessionDraft(getGuestItinerarySession().draft);
    try {
      const me = await getAuthMe();
      if (!isMountedRef.current) return;
      if (!me?.authenticated || !me?.user) {
        setUser(null);
        setItems([]);
        return;
      }
      setUser(me.user);
      const res = await listItineraries();
      if (!isMountedRef.current) return;
      setItems(res?.itinerary_list || res?.itineraries || []);
    } catch (err) {
      if (isMountedRef.current) {
        setError(err?.message || 'Unable to load saved itineraries.');
      }
    } finally {
      if (isMountedRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    loadData();
    const unsub = navigation?.addListener?.('focus', () => loadData());
    const unsubInvalidation = subscribeAuthInvalidation(() => {
      setUser(null);
      setItems([]);
    });
    return () => {
      if (typeof unsub === 'function') unsub();
      unsubInvalidation();
    };
  }, [loadData, navigation]);

  const handleOpenItinerary = (item, openEditor = false, openShare = false) => {
    navigation.navigate('Itinerary', {
      savedItinerary: item,
      itineraryId: item.itinerary_id,
      destination: item.destination || item.title,
      duration: item.duration_days,
      pax: item.travellers_count,
      startDate: item.start_date,
      itinerary: item.data,
      initialEditMode: openEditor,
      initialShareModal: openShare,
    });
  };

  const handleDelete = (item) => {
    if (!item?.itinerary_id || deletingId) return;
    Alert.alert(
      'Delete Itinerary',
      `Permanently delete "${item.title}"? Shared access will also be removed, while separate booking records remain intact.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            setDeletingId(item.itinerary_id);
            setStatusNotice(null);
            setError(null);
            try {
              await deleteItineraryById(item.itinerary_id);
              await loadData();
              setStatusNotice(`Deleted "${item.title}". Separate booking records remain preserved.`);
            } catch (err) {
              const errMsg = err?.message || 'Unable to delete itinerary.';
              setError(errMsg);
              Alert.alert('Delete Failed', errMsg);
            } finally {
              setDeletingId(null);
            }
          },
        },
      ]
    );
  };

  const handleOpenGuestDraft = (draftObj, openEditor = false) => {
    if (!draftObj) return;
    navigation.navigate('Itinerary', {
      guestItineraryDraft: draftObj,
      destination: draftObj.destination || draftObj.title,
      duration: draftObj.duration_days,
      pax: draftObj.travellers_count,
      origin: draftObj.request?.origin || guestOrigin.trim() || 'New Delhi',
      startDate: draftObj.start_date,
      itinerary: draftObj,
      initialEditMode: openEditor,
    });
  };

  const handleGenerateGuest = async (overrideParams = null, { bypassAiAck = false, overrideGuestSessionId = null } = {}) => {
    if (generatingGuest) return;
    setGuestError(null);

    let params = overrideParams;
    if (!params) {
      const validation = validateGuestItineraryForm({
        destination: guestDest,
        origin: guestOrigin,
        duration: guestDuration,
        pax: guestPax,
        budget: guestBudget,
        startDate: guestStartDate,
        pace: guestPace,
      });
      if (!validation.valid) {
        setGuestFieldErrors(validation.errors);
        return;
      }
      setGuestFieldErrors({});
      params = buildGuestItineraryRequest(validation.normalized);
    }

    const guestIdentitySid =
      overrideGuestSessionId ||
      (typeof getMobileGuestSessionId === 'function' ? await getMobileGuestSessionId().catch(() => null) : null) ||
      null;
    if (guestIdentitySid && !params?.session_id) {
      params = { ...params, session_id: guestIdentitySid };
    }
    const expectedScope = buildAiConsentScope({
      user: null,
      sessionId: guestIdentitySid,
    });

    if (params?.use_ai && !bypassAiAck) {
      const acked = await hasAcceptedCurrentAiDisclosure(expectedScope);
      if (!acked) {
        setPendingAiGenerate({ kind: 'guest', params });
        setAiDisclosureError('');
        setAiAckChecked(false);
        setAiDisclosureVisible(true);
        return;
      }
    }

    setGeneratingGuest(true);
    try {
      const res = await generateGuestItinerary(params);
      const generated = normalizeGeneratedItineraryResponse(res);
      if (!isMountedRef.current) return;
      setGuestItinerarySession(generated, []);
      setGuestSessionDraft(generated);
      handleOpenGuestDraft(generated, false);
    } catch (err) {
      if (!isMountedRef.current) return;
      if (extractAiConsentRequiredError(err)) {
        await clearInvalidMobileAiConsentRecord(expectedScope);
        setPendingAiGenerate({ kind: 'guest', params });
        setAiDisclosureError('');
        setAiAckChecked(false);
        setAiDisclosureVisible(true);
        return;
      }
      setGuestError(formatItineraryGenerationError(err));
    } finally {
      if (isMountedRef.current) {
        setGeneratingGuest(false);
      }
    }
  };

  const handleCreate = async ({ bypassAiAck = false, explicitGenParams = null } = {}) => {
    let cleanTitle = explicitGenParams?.title || '';
    let dur = explicitGenParams?.duration_days || 4;
    let pax = explicitGenParams?.travellers_count || 2;
    let cleanStart = explicitGenParams?.start_date || '';
    if (!explicitGenParams) {
      const modalValidation = validateCreateItineraryModal({
        title: newTitle,
        days: newDays,
        pax: newPax,
        startDate: newStartDate,
      });
      if (!modalValidation.valid) {
        setCreateFieldErrors(modalValidation.errors);
        return;
      }
      setCreateFieldErrors({});
      cleanTitle = modalValidation.normalized.title;
      dur = modalValidation.normalized.duration_days;
      pax = modalValidation.normalized.travellers_count;
      cleanStart = modalValidation.normalized.start_date;
    }

    if (!user) {
      setCreateVisible(false);
      await handleGenerateGuest({
        title: cleanTitle,
        destination: guestDest.trim() || 'Shri Mata Vaishno Devi Shrine',
        origin: guestOrigin.trim() || 'New Delhi',
        start_date: cleanStart,
        duration_days: Math.min(30, dur),
        travellers_count: pax,
        pace: guestPace,
      }, { bypassAiAck });
      return;
    }

    const genParams = explicitGenParams || {
      title: cleanTitle,
      destination: guestDest.trim() || 'Shri Mata Vaishno Devi Shrine',
      origin: guestOrigin.trim() || 'New Delhi',
      start_date: cleanStart,
      duration_days: Math.min(30, dur),
      travellers_count: pax,
      pace: guestPace || 'balanced',
      ...(guestBudget && Number(guestBudget) >= 1000 ? { budget: Number(guestBudget) } : {}),
      save: true,
    };
    const expectedAuthScope = buildAiConsentScope({ user });
    if (genParams.use_ai && !bypassAiAck) {
      const acked = await hasAcceptedCurrentAiDisclosure(expectedAuthScope);
      if (!acked) {
        setPendingAiGenerate({ kind: 'createAuth', params: genParams });
        setAiDisclosureError('');
        setAiAckChecked(false);
        setAiDisclosureVisible(true);
        return;
      }
    }

    setCreatingTrip(true);
    try {
      let res = null;
      if (typeof generateAuthenticatedItinerary === 'function') {
        try {
          res = await generateAuthenticatedItinerary(genParams);
        } catch (genErr) {
          if (extractAiConsentRequiredError(genErr)) {
            await clearInvalidMobileAiConsentRecord(expectedAuthScope);
            setPendingAiGenerate({ kind: 'createAuth', params: genParams });
            setAiDisclosureError('');
            setAiAckChecked(false);
            setAiDisclosureVisible(true);
            return;
          }
          if (genErr?.status !== 404) throw genErr;
        }
      }
      if (!res?.itinerary) {
        const guestRes = await generateGuestItinerary(genParams);
        const generated = normalizeGeneratedItineraryResponse(guestRes);
        res = await upsertItinerary({
          title: cleanTitle,
          itinerary: {
            ...generated,
            title: cleanTitle,
          },
        });
      }
      if (!isMountedRef.current) return;
      setCreateVisible(false);
      await loadData();
      if (res?.itinerary) {
        handleOpenItinerary(res.itinerary, false, false);
      }
    } catch (err) {
      if (isMountedRef.current) {
        if (extractAiConsentRequiredError(err)) {
          await clearInvalidMobileAiConsentRecord(expectedAuthScope);
          setPendingAiGenerate({ kind: 'createAuth', params: genParams });
          setAiDisclosureError('');
          setAiAckChecked(false);
          setAiDisclosureVisible(true);
          return;
        }
        Alert.alert('Create Failed', err?.message || 'Unable to create itinerary.');
      }
    } finally {
      if (isMountedRef.current) {
        setCreatingTrip(false);
      }
    }
  };

  const handleJoinInvite = async () => {
    const clean = inviteToken.trim();
    if (!clean) return;
    try {
      const extracted = clean.includes('invite=') ? clean.split('invite=').pop().split('&')[0] : clean;
      const res = await acceptItineraryInvite(extracted);
      setInviteToken('');
      await loadData();
      if (res?.itinerary) {
        handleOpenItinerary(res.itinerary, false, false);
      }
    } catch (err) {
      Alert.alert('Invite Error', err?.message || 'Invalid, expired, or revoked invite token.');
    }
  };

  const filtered = items.filter((item) => {
    if (roleFilter === 'OWNER' && item.my_role !== 'OWNER') return false;
    if (roleFilter === 'SHARED' && item.my_role === 'OWNER') return false;
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      String(item.title || '').toLowerCase().includes(q) ||
      String(item.destination || '').toLowerCase().includes(q) ||
      (item.destinations || []).some((d) => String(d).toLowerCase().includes(q))
    );
  });

  return (
    <View style={styles.screen}>
      <Header
        title={t('itineraries.title', 'My Itineraries')}
        subtitle="Saved Plans, Editing & Group Sharing"
        showBack={true}
        onBackPress={() => (navigation.canGoBack() ? navigation.goBack() : navigation.navigate('MainTabs', { screen: 'Assistant' }))}
      />

      <ScrollView
        style={styles.container}
        contentContainerStyle={[styles.content, { paddingBottom: Math.max(40, insets.bottom + 24) }]}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => loadData(true)} tintColor={colors.royalPlum} />}
      >
        {!user && !loading ? (
          <View>
            <View style={styles.card}>
              <View style={styles.cardHeader}>
                <Text style={styles.cardTitle}>Guest Itinerary Generator</Text>
                <View style={[styles.roleChip, { backgroundColor: colors.softPlum || '#F0E3E7' }]}>
                  <Text style={[styles.roleChipText, { color: colors.royalPlum || '#54152D' }]}>NO LOGIN REQUIRED</Text>
                </View>
              </View>
              <Text style={styles.metaText}>
                Generate, view, edit, and regenerate your complete pilgrimage itinerary without signing in. Sign in only when you choose Save or Share.
              </Text>

              <Text style={styles.fieldLabel}>Destination / Pilgrimage Site *</Text>
              <TextInput
                style={[styles.modalInput, Boolean(guestFieldErrors.destination) && styles.inputError]}
                value={guestDest}
                onChangeText={(val) => {
                  setGuestDest(val);
                  if (guestFieldErrors.destination) setGuestFieldErrors((p) => ({ ...p, destination: null }));
                }}
                placeholder="e.g., Shri Mata Vaishno Devi Shrine"
                placeholderTextColor={colors.textPlaceholder || '#A39994'}
                accessibilityLabel="Destination or Pilgrimage Site"
              />
              {Boolean(guestFieldErrors.destination) && (
                <Text style={styles.fieldErrorText}>{guestFieldErrors.destination}</Text>
              )}

              <Text style={styles.fieldLabel}>Starting Location (Departure City) *</Text>
              <TextInput
                style={[styles.modalInput, Boolean(guestFieldErrors.origin) && styles.inputError]}
                value={guestOrigin}
                onChangeText={(val) => {
                  setGuestOrigin(val);
                  if (guestFieldErrors.origin) setGuestFieldErrors((p) => ({ ...p, origin: null }));
                }}
                placeholder="e.g., New Delhi"
                placeholderTextColor={colors.textPlaceholder || '#A39994'}
                accessibilityLabel="Starting Location"
              />
              {Boolean(guestFieldErrors.origin) && (
                <Text style={styles.fieldErrorText}>{guestFieldErrors.origin}</Text>
              )}

              <View style={styles.modalRow}>
                <View style={styles.halfCol}>
                  <Text style={styles.fieldLabel}>Trip Duration (Days) *</Text>
                  <TextInput
                    style={[styles.modalInput, styles.compactInput, Boolean(guestFieldErrors.duration) && styles.inputError]}
                    value={guestDuration}
                    onChangeText={(val) => {
                      setGuestDuration(sanitizeWholeNumberInput(val));
                      if (guestFieldErrors.duration) setGuestFieldErrors((p) => ({ ...p, duration: null }));
                    }}
                    keyboardType="number-pad"
                    inputMode="numeric"
                    maxLength={2}
                    placeholder="e.g., 4"
                    placeholderTextColor={colors.textPlaceholder || '#A39994'}
                    accessibilityLabel="Trip Duration in Days"
                  />
                  <Text style={styles.helperText}>Whole days (1–30)</Text>
                  {Boolean(guestFieldErrors.duration) && (
                    <Text style={styles.fieldErrorText}>{guestFieldErrors.duration}</Text>
                  )}
                </View>

                <View style={styles.halfCol}>
                  <Text style={styles.fieldLabel}>Travellers (People) *</Text>
                  <TextInput
                    style={[styles.modalInput, styles.compactInput, Boolean(guestFieldErrors.pax) && styles.inputError]}
                    value={guestPax}
                    onChangeText={(val) => {
                      setGuestPax(sanitizeWholeNumberInput(val));
                      if (guestFieldErrors.pax) setGuestFieldErrors((p) => ({ ...p, pax: null }));
                    }}
                    keyboardType="number-pad"
                    inputMode="numeric"
                    maxLength={2}
                    placeholder="e.g., 2"
                    placeholderTextColor={colors.textPlaceholder || '#A39994'}
                    accessibilityLabel="Number of Travellers"
                  />
                  <Text style={styles.helperText}>1–30 pilgrims</Text>
                  {Boolean(guestFieldErrors.pax) && (
                    <Text style={styles.fieldErrorText}>{guestFieldErrors.pax}</Text>
                  )}
                </View>
              </View>

              <Text style={styles.fieldLabel}>Estimated Total Budget (INR ₹, Optional)</Text>
              <TextInput
                style={[styles.modalInput, Boolean(guestFieldErrors.budget) && styles.inputError]}
                value={guestBudget}
                onChangeText={(val) => {
                  setGuestBudget(sanitizeWholeNumberInput(val));
                  if (guestFieldErrors.budget) setGuestFieldErrors((p) => ({ ...p, budget: null }));
                }}
                keyboardType="number-pad"
                inputMode="numeric"
                placeholder="e.g., 18000 (minimum ₹1,000 or leave blank)"
                placeholderTextColor={colors.textPlaceholder || '#A39994'}
                accessibilityLabel="Estimated Total Budget in INR"
              />
              {Boolean(guestFieldErrors.budget) && (
                <Text style={styles.fieldErrorText}>{guestFieldErrors.budget}</Text>
              )}

              <Text style={styles.fieldLabel}>Travel Start Date (Optional, YYYY-MM-DD)</Text>
              <TextInput
                style={[styles.modalInput, Boolean(guestFieldErrors.startDate) && styles.inputError]}
                value={guestStartDate}
                onChangeText={(val) => {
                  setGuestStartDate(val);
                  if (guestFieldErrors.startDate) setGuestFieldErrors((p) => ({ ...p, startDate: null }));
                }}
                placeholder="e.g., 2026-12-15 (leave blank for flexible dates)"
                placeholderTextColor={colors.textPlaceholder || '#A39994'}
                autoCapitalize="none"
                maxLength={10}
                accessibilityLabel="Optional Travel Start Date YYYY-MM-DD"
              />
              {Boolean(guestFieldErrors.startDate) && (
                <Text style={styles.fieldErrorText}>{guestFieldErrors.startDate}</Text>
              )}

              <Text style={styles.fieldLabel}>Travel Pace</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
                {['balanced', 'relaxed', 'devotional', 'packed'].map((p) => (
                  <TouchableOpacity
                    key={p}
                    style={[styles.filterPill, guestPace === p && styles.filterPillActive]}
                    onPress={() => setGuestPace(p)}
                  >
                    <Text style={[styles.filterText, guestPace === p && styles.filterTextActive]}>
                      {p.toUpperCase()}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              {Boolean(guestError?.message) && (
                <View style={styles.errorBanner}>
                  <Text style={styles.errorText}>{guestError.message}</Text>
                  <TouchableOpacity onPress={() => handleGenerateGuest()} accessibilityLabel="Retry Generate Itinerary">
                    <Text style={styles.retryText}>Retry</Text>
                  </TouchableOpacity>
                </View>
              )}

              <TouchableOpacity
                style={[styles.primaryBtn, { alignItems: 'center' }, generatingGuest && { opacity: 0.7 }]}
                onPress={() => handleGenerateGuest()}
                disabled={generatingGuest}
                accessibilityLabel="Generate Itinerary"
              >
                <Text style={styles.primaryBtnText}>
                  {generatingGuest ? 'Generating...' : 'Generate Itinerary'}
                </Text>
              </TouchableOpacity>
            </View>

            {guestSessionDraft && (
              <View style={[styles.card, { borderColor: colors.royalPlum || '#54152D' }]}>
                <View style={styles.cardHeader}>
                  <RoleChip role="GUEST DRAFT" />
                  <Text style={styles.sharingText}>Session Draft</Text>
                </View>
                <Text style={styles.cardTitle}>{guestSessionDraft.title || guestSessionDraft.destination}</Text>
                <Text style={styles.metaText}>
                  {guestSessionDraft.duration_days} Days · {guestSessionDraft.travellers_count} Travellers
                </Text>
                <View style={styles.cardActions}>
                  <TouchableOpacity style={styles.viewBtn} onPress={() => handleOpenGuestDraft(guestSessionDraft, false)}>
                    <Text style={styles.viewBtnText}>View & Edit</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.actionPill}
                    onPress={() =>
                      navigation.navigate('Auth', {
                        returnScreen: 'Itinerary',
                        returnAction: 'save',
                        returnParams: { guestItineraryDraft: guestSessionDraft },
                      })
                    }
                  >
                    <Text style={styles.actionPillText}>Save</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.actionPill}
                    onPress={() =>
                      navigation.navigate('Auth', {
                        returnScreen: 'Itinerary',
                        returnAction: 'share',
                        returnParams: { guestItineraryDraft: guestSessionDraft },
                      })
                    }
                  >
                    <Text style={styles.actionPillText}>Share</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}

            <View style={styles.emptyCard}>
              <MapIcon size={28} color={colors.royalPlum} />
              <Text style={[styles.emptyTitle, { textAlign }]}>{t('itineraries.emptyGuestTitle', 'Sign in to save, sync & share itineraries')}</Text>
              <Text style={[styles.emptySub, { textAlign }]}>
                {t('itineraries.subtitle', 'Authenticate via Email OTP to save trips permanently and collaborate with family members.')}
              </Text>
              <TouchableOpacity style={styles.primaryBtn} onPress={() => navigation.navigate('Auth')}>
                <Text style={styles.primaryBtnText}>{t('common.signInRegister', 'Sign In with Email OTP')}</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : loading ? (
          <View style={styles.centerBox}>
            <ActivityIndicator size="large" color={colors.royalPlum} />
            <Text style={styles.loadingText}>Loading your itineraries...</Text>
          </View>
        ) : (
          <>
            {error && (
              <View style={styles.errorBanner}>
                <Text style={styles.errorText}>{error}</Text>
                <TouchableOpacity onPress={() => loadData()}>
                  <Text style={styles.retryText}>Retry</Text>
                </TouchableOpacity>
              </View>
            )}

            {statusNotice && (
              <View style={styles.statusBanner}>
                <Text style={styles.statusBannerText}>{statusNotice}</Text>
                <TouchableOpacity onPress={() => setStatusNotice(null)}>
                  <Text style={styles.statusDismissText}>Dismiss</Text>
                </TouchableOpacity>
              </View>
            )}

            {/* Search & Create Toolbar */}
            <View style={styles.toolbarRow}>
              <View style={styles.searchBox}>
                <SearchIcon size={15} color={colors.textSecondary} />
                <TextInput
                  style={styles.searchInput}
                  value={searchQuery}
                  onChangeText={setSearchQuery}
                  placeholder="Search itineraries or places..."
                  placeholderTextColor={colors.textSecondary}
                />
              </View>
              <TouchableOpacity style={styles.iconBtn} onPress={() => loadData(true)} accessibilityLabel="Refresh Itineraries">
                <RefreshIcon size={17} color={colors.royalPlum} />
              </TouchableOpacity>
              <TouchableOpacity style={styles.createBtnSmall} onPress={() => setCreateVisible(true)}>
                <PlusIcon size={16} color="#FFFFFF" />
                <Text style={styles.createBtnSmallText}>New</Text>
              </TouchableOpacity>
            </View>

            {/* Filter Chips */}
            <View style={styles.filterRow}>
              {['ALL', 'OWNER', 'SHARED'].map((f) => (
                <TouchableOpacity
                  key={f}
                  style={[styles.filterPill, roleFilter === f && styles.filterPillActive]}
                  onPress={() => setRoleFilter(f)}
                >
                  <Text style={[styles.filterText, roleFilter === f && styles.filterTextActive]}>
                    {f === 'ALL' ? 'All Trips' : f === 'OWNER' ? 'Owned' : 'Shared with Me'}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            {/* Join via Invite Link / Token */}
            <View style={styles.inviteJoinRow}>
              <TextInput
                style={styles.inviteInput}
                value={inviteToken}
                onChangeText={setInviteToken}
                placeholder="Paste share invite token or URL..."
                placeholderTextColor={colors.textSecondary}
              />
              <TouchableOpacity style={styles.joinBtn} onPress={handleJoinInvite}>
                <Text style={styles.joinBtnText}>Join</Text>
              </TouchableOpacity>
            </View>

            {filtered.length === 0 ? (
              <View style={styles.emptyCard}>
                <CalendarIcon size={32} color={colors.royalPlum} />
                <Text style={styles.emptyTitle}>No saved itineraries yet</Text>
                <Text style={styles.emptySub}>Create your first structured pilgrimage plan or save one from AI Chat.</Text>
                <TouchableOpacity style={styles.primaryBtn} onPress={() => setCreateVisible(true)}>
                  <Text style={styles.primaryBtnText}>Create Itinerary</Text>
                </TouchableOpacity>
              </View>
            ) : (
              filtered.map((item) => (
                <View key={item.itinerary_id} style={styles.card}>
                  <View style={styles.cardHeader}>
                    <RoleChip role={item.my_role} />
                    <Text style={styles.sharingText}>{item.sharing_status} · v{item.revision}</Text>
                  </View>
                  <Text style={styles.cardTitle}>{item.title}</Text>
                  <Text style={styles.metaText}>
                    {(item.destinations || []).slice(0, 3).join(', ') || item.destination}
                  </Text>
                  <View style={styles.metaLine}>
                    <CalendarIcon size={13} color={colors.royalPlum} />
                    <Text style={styles.metaLineText}>
                      {item.start_date || 'Flexible Dates'} · {item.duration_days} Days
                    </Text>
                    <UserIcon size={13} color={colors.royalPlum} />
                    <Text style={styles.metaLineText}>{item.travellers_count} Travellers</Text>
                  </View>
                  <View style={styles.metaLine}>
                    <ClockIcon size={12} color={colors.textSecondary} />
                    <Text style={styles.updatedText}>
                      Updated {item.updated_at && !isNaN(new Date(item.updated_at).getTime()) ? new Date(item.updated_at).toLocaleDateString() : 'Recently'}
                    </Text>
                  </View>

                  <View style={styles.cardActions}>
                    <TouchableOpacity style={styles.viewBtn} onPress={() => handleOpenItinerary(item, false, false)}>
                      <Text style={styles.viewBtnText}>View</Text>
                      <ArrowRightIcon size={13} color="#FFFFFF" />
                    </TouchableOpacity>
                    {item.can_edit && (
                      <TouchableOpacity style={styles.actionPill} onPress={() => handleOpenItinerary(item, true, false)}>
                        <EditIcon size={13} color={colors.royalPlum} />
                        <Text style={styles.actionPillText}>Edit</Text>
                      </TouchableOpacity>
                    )}
                    {item.can_manage_shares && (
                      <TouchableOpacity style={styles.actionPill} onPress={() => handleOpenItinerary(item, false, true)}>
                        <ShareIcon size={13} color={colors.royalPlum} />
                        <Text style={styles.actionPillText}>Share</Text>
                      </TouchableOpacity>
                    )}
                    {item.can_delete && (
                      <TouchableOpacity
                        style={[styles.deleteBtn, deletingId === item.itinerary_id && { opacity: 0.45 }]}
                        disabled={deletingId === item.itinerary_id}
                        onPress={() => handleDelete(item)}
                        accessibilityLabel={`Delete itinerary ${item.title}`}
                      >
                        <TrashIcon size={14} color="#991B1B" />
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              ))
            )}
          </>
        )}
      </ScrollView>

      {/* Create Itinerary Modal */}
      <Modal visible={createVisible} transparent animationType="slide" onRequestClose={() => setCreateVisible(false)}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={[styles.modalBackdrop, { paddingBottom: Math.max(18, insets.bottom + 14) }]}
        >
          <View style={[styles.modalCard, { maxHeight: '85%' }]}>
            <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
              <Text style={styles.modalTitle}>Create Itinerary</Text>

              <Text style={styles.fieldLabel}>Trip Title *</Text>
              <TextInput
                style={[styles.modalInput, Boolean(createFieldErrors.title) && styles.inputError]}
                value={newTitle}
                onChangeText={(val) => {
                  setNewTitle(val);
                  if (createFieldErrors.title) setCreateFieldErrors((p) => ({ ...p, title: null }));
                }}
                placeholder="e.g., Sacred Vaishno Devi Yatra"
                placeholderTextColor={colors.textPlaceholder || '#A39994'}
              />
              {Boolean(createFieldErrors.title) && (
                <Text style={styles.fieldErrorText}>{createFieldErrors.title}</Text>
              )}

              <View style={styles.modalRow}>
                <View style={styles.halfCol}>
                  <Text style={styles.fieldLabel}>Trip Duration (Days) *</Text>
                  <TextInput
                    style={[styles.modalInput, Boolean(createFieldErrors.days) && styles.inputError]}
                    value={newDays}
                    onChangeText={(val) => {
                      setNewDays(sanitizeWholeNumberInput(val));
                      if (createFieldErrors.days) setCreateFieldErrors((p) => ({ ...p, days: null }));
                    }}
                    keyboardType="number-pad"
                    inputMode="numeric"
                    maxLength={2}
                    placeholder="e.g., 4"
                    placeholderTextColor={colors.textPlaceholder || '#A39994'}
                  />
                  {Boolean(createFieldErrors.days) && (
                    <Text style={styles.fieldErrorText}>{createFieldErrors.days}</Text>
                  )}
                </View>

                <View style={styles.halfCol}>
                  <Text style={styles.fieldLabel}>Travellers *</Text>
                  <TextInput
                    style={[styles.modalInput, Boolean(createFieldErrors.pax) && styles.inputError]}
                    value={newPax}
                    onChangeText={(val) => {
                      setNewPax(sanitizeWholeNumberInput(val));
                      if (createFieldErrors.pax) setCreateFieldErrors((p) => ({ ...p, pax: null }));
                    }}
                    keyboardType="number-pad"
                    inputMode="numeric"
                    maxLength={2}
                    placeholder="e.g., 2"
                    placeholderTextColor={colors.textPlaceholder || '#A39994'}
                  />
                  {Boolean(createFieldErrors.pax) && (
                    <Text style={styles.fieldErrorText}>{createFieldErrors.pax}</Text>
                  )}
                </View>
              </View>

              <Text style={styles.fieldLabel}>Travel Start Date (Optional, YYYY-MM-DD)</Text>
              <TextInput
                style={[styles.modalInput, Boolean(createFieldErrors.startDate) && styles.inputError]}
                value={newStartDate}
                onChangeText={(val) => {
                  setNewStartDate(val);
                  if (createFieldErrors.startDate) setCreateFieldErrors((p) => ({ ...p, startDate: null }));
                }}
                placeholder="e.g., 2026-12-15 (optional)"
                placeholderTextColor={colors.textPlaceholder || '#A39994'}
                autoCapitalize="none"
                maxLength={10}
              />
              {Boolean(createFieldErrors.startDate) && (
                <Text style={styles.fieldErrorText}>{createFieldErrors.startDate}</Text>
              )}

              <View style={styles.modalActions}>
                <TouchableOpacity style={styles.cancelBtn} onPress={() => setCreateVisible(false)}>
                  <Text style={styles.cancelBtnText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.primaryBtn, creatingTrip && { opacity: 0.7 }]}
                  onPress={handleCreate}
                  disabled={creatingTrip}
                >
                  <Text style={styles.primaryBtnText}>{creatingTrip ? 'Creating...' : 'Create'}</Text>
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* External AI (Groq) Disclosure Modal (AUD-015) */}
      <Modal
        visible={aiDisclosureVisible}
        transparent
        animationType="fade"
        onRequestClose={() => {
          setAiDisclosureVisible(false);
          setPendingAiGenerate(null);
          setAiAckChecked(false);
        }}
      >
        <View style={{ flex: 1, backgroundColor: 'rgba(20, 6, 10, 0.65)', justifyContent: 'center', padding: 18 }}>
          <View style={{ backgroundColor: '#FFFFFF', borderRadius: 16, padding: 18, borderWidth: 1.5, borderColor: '#E5D2AD' }}>
            <Text style={{ fontSize: 16, fontWeight: '800', color: colors.royalPlum || '#54152D', marginBottom: 6 }}>
              {DEFAULT_PRIVACY_BUNDLE.ai_disclosure.title}
            </Text>
            <Text style={{ fontSize: 12.5, color: '#2A2020', lineHeight: 18, marginBottom: 8 }}>
              {DEFAULT_PRIVACY_BUNDLE.ai_disclosure.summary}
            </Text>
            <TouchableOpacity
              onPress={() => setAiAckChecked((v) => !v)}
              activeOpacity={0.75}
              style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10, backgroundColor: '#F8F4EC', borderRadius: 10, borderWidth: 1, borderColor: '#E5D2AD', padding: 10, marginTop: 8, marginBottom: 12 }}
            >
              <View style={{ width: 20, height: 20, borderRadius: 5, borderWidth: 1.5, borderColor: aiAckChecked ? (colors.royalPlum || '#54152D') : '#9C8A7A', backgroundColor: aiAckChecked ? (colors.royalPlum || '#54152D') : '#FFFFFF', alignItems: 'center', justifyContent: 'center', marginTop: 2 }}>
                {aiAckChecked && <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '800' }}>✓</Text>}
              </View>
              <Text style={{ flex: 1, fontSize: 11.5, color: '#4A3B32', lineHeight: 17 }}>
                {DEFAULT_PRIVACY_BUNDLE.ai_disclosure.acknowledgment_label}
              </Text>
            </TouchableOpacity>
            {aiDisclosureError ? (
              <View style={{ backgroundColor: '#FEF2F2', borderWidth: 1, borderColor: '#FECACA', borderRadius: 8, padding: 8, marginBottom: 10 }}>
                <Text style={{ color: '#991B1B', fontSize: 12, fontWeight: '600' }}>
                  {aiDisclosureError}
                </Text>
              </View>
            ) : null}
            <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 10 }}>
              <TouchableOpacity
                disabled={aiDisclosureBusy}
                onPress={() => {
                  setAiDisclosureVisible(false);
                  setPendingAiGenerate(null);
                  setAiAckChecked(false);
                  setAiDisclosureError('');
                }}
                style={{ paddingVertical: 8, paddingHorizontal: 12, borderRadius: 8, borderWidth: 1, borderColor: '#D1D5DB' }}
              >
                <Text style={{ fontWeight: '700', color: '#374151', fontSize: 12.5 }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                testID="android-itins-ai-disclosure-accept-btn"
                disabled={!aiAckChecked || aiDisclosureBusy}
                onPress={async () => {
                  if (aiDisclosureBusy) return;
                  setAiDisclosureError('');
                  setAiDisclosureBusy(true);
                  const isAuthAction = pendingAiGenerate?.kind === 'createAuth' && Boolean(user?.user_id);
                  let boundSid = !isAuthAction && typeof getMobileGuestSessionId === 'function'
                    ? await getMobileGuestSessionId().catch(() => null)
                    : null;
                  try {
                    if (!isAuthAction) {
                      const gs = await ensureGuestSession(boundSid);
                      if (gs?.session_id) {
                        boundSid = gs.session_id;
                      }
                      if (!boundSid) {
                        throw new Error('Unable to initialize a guest session for consent verification.');
                      }
                    }
                    const cRes = await recordPolicyConsent({
                      ai_disclosure_accepted: true,
                      ai_disclosure_version: AI_DISCLOSURE_VERSION,
                      user_id: isAuthAction ? user?.user_id : undefined,
                      session_id: !isAuthAction ? boundSid : undefined,
                      scope: 'external_ai_groq',
                    });
                    if (!isAuthAction) {
                      boundSid = cRes?.consent?.session_id || boundSid;
                      if (!cRes?.consent?.ai_consent_token || !boundSid) {
                        throw new Error('Guest AI disclosure consent did not return a valid session token.');
                      }
                    }
                    const nextAction = pendingAiGenerate;
                    setAiDisclosureVisible(false);
                    setPendingAiGenerate(null);
                    setAiAckChecked(false);
                    setAiDisclosureError('');
                    if (nextAction?.kind === 'guest' && nextAction.params) {
                      await handleGenerateGuest(
                        { ...nextAction.params, ...(!nextAction.params.session_id && boundSid ? { session_id: boundSid } : {}) },
                        { bypassAiAck: true }
                      );
                    } else if (nextAction?.kind === 'createAuth' && nextAction.params) {
                      await handleCreate({ bypassAiAck: true, explicitGenParams: nextAction.params });
                    }
                  } catch (persistErr) {
                    const msg =
                      (typeof persistErr?.detail?.message === 'string' && persistErr.detail.message.trim()) ||
                      (typeof persistErr?.message === 'string' && persistErr.message.trim() && !persistErr.message.startsWith('HTTP Error')
                        ? persistErr.message.trim()
                        : '') ||
                      'Could not save AI disclosure consent. Please check your connection and retry.';
                    setAiDisclosureError(msg);
                  } finally {
                    setAiDisclosureBusy(false);
                  }
                }}
                style={{ paddingVertical: 8, paddingHorizontal: 14, borderRadius: 8, backgroundColor: aiAckChecked && !aiDisclosureBusy ? (colors.royalPlum || '#54152D') : '#D1D5DB' }}
              >
                <Text style={{ fontWeight: '800', color: '#FFFFFF', fontSize: 12.5 }}>
                  {aiDisclosureBusy ? 'Saving...' : 'Accept & Continue'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surfaceWarm || '#F7F1EB' },
  container: { flex: 1 },
  content: { padding: 14, paddingBottom: 40 },
  centerBox: { padding: 36, alignItems: 'center' },
  loadingText: { marginTop: 10, color: colors.textSecondary, fontWeight: '600' },
  errorBanner: { backgroundColor: '#FEE2E2', padding: 10, borderRadius: 10, marginBottom: 10, flexDirection: 'row', justifyContent: 'space-between' },
  errorText: { color: '#991B1B', fontWeight: '600', flex: 1 },
  retryText: { color: '#991B1B', fontWeight: '800', marginLeft: 8 },
  statusBanner: { backgroundColor: '#ECFDF5', padding: 10, borderRadius: 10, marginBottom: 10, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  statusBannerText: { color: '#065F46', fontWeight: '600', flex: 1, fontSize: 12.5 },
  statusDismissText: { color: '#065F46', fontWeight: '800', marginLeft: 8, fontSize: 12 },
  toolbarRow: { flexDirection: 'row', gap: 8, marginBottom: 10, alignItems: 'center' },
  searchBox: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#FFFFFF', borderRadius: 10, borderWidth: 1, borderColor: '#E9DED6', paddingHorizontal: 10, height: 40 },
  searchInput: { flex: 1, fontSize: 13.5, color: '#30272A' },
  iconBtn: { width: 40, height: 40, borderRadius: 10, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E9DED6', alignItems: 'center', justifyContent: 'center' },
  createBtnSmall: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: colors.royalPlum || '#54152D', paddingHorizontal: 12, height: 40, borderRadius: 10 },
  createBtnSmallText: { color: '#FFFFFF', fontWeight: '800', fontSize: 13 },
  filterRow: { flexDirection: 'row', gap: 6, marginBottom: 10 },
  filterPill: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, backgroundColor: '#EFE5DD' },
  filterPillActive: { backgroundColor: colors.royalPlum || '#54152D' },
  filterText: { fontSize: 12, fontWeight: '700', color: colors.royalPlum || '#54152D' },
  filterTextActive: { color: '#FFFFFF' },
  inviteJoinRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  inviteInput: { flex: 1, backgroundColor: '#FFFFFF', borderRadius: 10, borderWidth: 1, borderColor: '#E9DED6', paddingHorizontal: 10, height: 38, fontSize: 12.5 },
  joinBtn: { backgroundColor: '#FFFFFF', borderWidth: 1.2, borderColor: colors.royalPlum || '#54152D', paddingHorizontal: 14, borderRadius: 10, justifyContent: 'center' },
  joinBtnText: { color: colors.royalPlum || '#54152D', fontWeight: '800', fontSize: 12.5 },
  emptyCard: { backgroundColor: '#FFFFFF', borderRadius: 14, borderWidth: 1.2, borderColor: '#E9DED6', padding: 24, alignItems: 'center', marginTop: 10 },
  emptyTitle: { fontSize: 16, fontWeight: '800', color: colors.royalPlum || '#54152D', marginTop: 10, marginBottom: 6, textAlign: 'center' },
  emptySub: { fontSize: 13, color: colors.textSecondary, textAlign: 'center', marginBottom: 16 },
  primaryBtn: { backgroundColor: colors.royalPlum || '#54152D', paddingHorizontal: 18, paddingVertical: 10, borderRadius: 10 },
  primaryBtnText: { color: '#FFFFFF', fontWeight: '800', fontSize: 13.5 },
  card: { backgroundColor: '#FFFFFF', borderRadius: 14, borderWidth: 1.2, borderColor: '#E9DED6', padding: 14, marginBottom: 12 },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  roleChip: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 },
  roleChipText: { fontSize: 10, fontWeight: '800' },
  sharingText: { fontSize: 11.5, fontWeight: '600', color: colors.textSecondary },
  cardTitle: { fontSize: 16, fontWeight: '800', color: colors.royalPlum || '#54152D', marginBottom: 4 },
  metaText: { fontSize: 12.5, color: '#5D4B4F', marginBottom: 6 },
  metaLine: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 },
  metaLineText: { fontSize: 12, color: '#30272A', fontWeight: '600', marginRight: 8 },
  updatedText: { fontSize: 11.5, color: colors.textSecondary },
  cardActions: { flexDirection: 'row', gap: 8, marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: '#EFE5DD' },
  viewBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, backgroundColor: colors.royalPlum || '#54152D', paddingVertical: 8, borderRadius: 8 },
  viewBtnText: { color: '#FFFFFF', fontWeight: '800', fontSize: 12.5 },
  actionPill: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#F2EAE4', paddingHorizontal: 10, paddingVertical: 8, borderRadius: 8 },
  actionPillText: { color: colors.royalPlum || '#54152D', fontWeight: '700', fontSize: 12 },
  deleteBtn: { backgroundColor: '#FEE2E2', paddingHorizontal: 10, paddingVertical: 8, borderRadius: 8, justifyContent: 'center' },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(42, 10, 24, 0.5)', justifyContent: 'center', padding: 18 },
  modalCard: { backgroundColor: '#FFFCF9', borderRadius: 16, padding: 18 },
  modalTitle: { fontSize: 17, fontWeight: '800', color: colors.royalPlum || '#54152D', marginBottom: 12 },
  fieldLabel: { fontSize: 12, fontWeight: '700', color: colors.royalPlum || '#54152D', marginBottom: 4, marginTop: 2 },
  helperText: { fontSize: 11, color: colors.textSecondary || '#796D69', marginTop: -6, marginBottom: 8 },
  fieldErrorText: { fontSize: 11.5, color: colors.danger || '#C75A60', fontWeight: '600', marginTop: -6, marginBottom: 8 },
  modalInput: { borderWidth: 1, borderColor: '#E9DED6', borderRadius: 10, padding: 10, marginBottom: 10, backgroundColor: '#FFFFFF', color: colors.textPrimary || '#30272A', fontSize: 13.5 },
  compactInput: { marginBottom: 8 },
  inputError: { borderColor: colors.danger || '#C75A60' },
  modalRow: { flexDirection: 'row', gap: 10 },
  halfCol: { flex: 1, minWidth: 0 },
  modalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, marginTop: 4 },
  cancelBtn: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 10, borderWidth: 1, borderColor: '#E9DED6' },
  cancelBtnText: { fontWeight: '700', color: '#30272A' },
});


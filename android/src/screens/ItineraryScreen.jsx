import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
  Modal,
  TextInput,
  Share,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Clipboard from 'expo-clipboard';
import { colors } from '../theme/colors';
import Header from '../components/Header';
import {
  MountainIcon,
  TrainIcon,
  BuildingIcon,
  CalendarIcon,
  TicketIcon,
  ClockIcon,
  CheckIcon,
  AlertCircleIcon,
  UserIcon,
  EditIcon,
  ShareIcon,
  UndoIcon,
  TrashIcon,
  CopyIcon,
  PlusIcon,
  SearchIcon,
} from '../components/Icons';
import {
  REALISTIC_TRANSPORTS,
  ASCENT_MODES,
  ACCOMMODATION_CATALOGUE,
} from './BookingScreen';
import {
  upsertItinerary,
  getItineraryDetail,
  previewItineraryEdit,
  applyItineraryEdit,
  undoItineraryEdit,
  createItineraryInvite,
  listItineraryShares,
  updateItineraryMemberRole,
  revokeItineraryMember,
  revokeItineraryInvite,
  getAuthMe,
  getMobileGuestSessionId,
  previewGuestItineraryEdit,
  getGuestItinerarySession,
  setGuestItinerarySession,
  clearGuestItinerarySession,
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
import { useLanguage } from '../i18n/LanguageContext';
import { useAuth } from '../context/AuthContext';
import {
  getAvailableSightseeingCatalogue,
  searchSightseeingCatalogue,
  getItinerarySightseeingPlaces,
  getAssignedDaysForPlace,
  addSightseeingPlace,
  removeSightseeingPlace,
  replaceSightseeingPlace,
  reorderSightseeingPlaces,
  buildUpdatedItineraryWithSightseeing,
} from '../utils/sightseeingEditor';
import { buildBookingParamsFromItinerary } from '../utils/itineraryBookingHandoff';

/**
 * android/src/screens/ItineraryScreen.jsx
 *
 * Dedicated Full Itinerary Screen for Yatra AI Android.
 *
 * Displays:
 * 1. Day-by-day complete schedule with activity highlights and timings
 * 2. Sightseeing recommendations (feasible and infeasible places)
 * 3. Transport recommendations with interactive customization controls
 * 4. Accommodation options with interactive customization controls
 * 5. Detailed budget breakdown (transport, lodging, meals, darshan, total)
 * 6. Direct booking handoff to Guided Booking without re-generating
 * 7. Complete data preservation across back-and-forth navigation
 */
export default function ItineraryScreen({ route, navigation }) {
  const insets = useSafeAreaInsets();
  const { t } = useLanguage();
  const { user: authUser } = useAuth();
  const params = route?.params || {};
  const req = params.request || params.recommendation?.profile || {};

  // Collaborative saved itinerary state (Phase 8.8.58)
  const [savedRecord, setSavedRecord] = useState(params.savedItinerary || null);
  const [guestDraft, setGuestDraft] = useState(
    () =>
      params.guestItineraryDraft ||
      params.itinerary ||
      params.recommendation?.itinerary ||
      params.plan?.itinerary ||
      getGuestItinerarySession().draft ||
      null
  );
  const [guestUndoStack, setGuestUndoStack] = useState(() => getGuestItinerarySession().undoStack || []);
  const recData = savedRecord?.data || guestDraft || {};

  const destination =
    savedRecord?.destination ||
    recData.destination ||
    params.destination ||
    req.destination ||
    'Shri Mata Vaishno Devi Shrine';
  const parsedDuration = parseInt(
    savedRecord?.duration_days ||
      recData.duration_days ||
      (Array.isArray(recData.days) && recData.days.length) ||
      params.duration ||
      req.duration_days ||
      4,
    10
  );
  const duration = Number.isFinite(parsedDuration) && parsedDuration > 0 ? parsedDuration : 4;
  const nights = Math.max(1, duration - 1);
  const parsedPax = parseInt(
    savedRecord?.travellers_count || recData.travellers_count || params.pax || req.pax || 2,
    10
  );
  const pax = Number.isFinite(parsedPax) && parsedPax > 0 ? parsedPax : 2;
  const origin = recData.request?.origin || params.origin || req.origin || 'New Delhi';
  const initialStartDate =
    savedRecord?.start_date || recData.start_date || params.startDate || req.start_date || 'Flexible Dates';

  // Editable trip states
  const [startDate, setStartDate] = useState(initialStartDate);
  const lastSyncedRevRef = useRef(savedRecord ? `${savedRecord.itinerary_id}:${savedRecord.revision}` : null);
  const [selectedTransport, setSelectedTransport] = useState(() => {
    if (params.selected_option?.transport_id) {
      const match = REALISTIC_TRANSPORTS.find((t) => t.id === params.selected_option.transport_id);
      if (match) return match;
    }
    return REALISTIC_TRANSPORTS[0]; // Vande Bharat Express
  });

  const [selectedHotel, setSelectedHotel] = useState(() => {
    if (params.hotel?.hotel_id) {
      const match = ACCOMMODATION_CATALOGUE.find((h) => h.id === params.hotel.hotel_id);
      if (match) return match;
    }
    return ACCOMMODATION_CATALOGUE[2]; // Hotel Asia Katra
  });

  const [selectedAscent, setSelectedAscent] = useState(ASCENT_MODES[0]);
  const [showTransportPicker, setShowTransportPicker] = useState(false);
  const [showHotelPicker, setShowHotelPicker] = useState(false);

  const [editMode, setEditMode] = useState(Boolean(params.initialEditMode));
  const [selectedDayNum, setSelectedDayNum] = useState(1);
  const [editOp, setEditOp] = useState('regenerate_day');
  const [aiInstruction, setAiInstruction] = useState('');
  const [editPlace, setEditPlace] = useState('Baba Dhansar');
  const [editTime, setEditTime] = useState('02:30 PM');
  const [editDurStr, setEditDurStr] = useState('2 hrs');
  const [notesInput, setNotesInput] = useState('');
  const [durDaysInput, setDurDaysInput] = useState(String(duration));

  // Sync displayed fields cleanly when savedRecord loads or updates revision
  useEffect(() => {
    if (!savedRecord) return;
    const revKey = `${savedRecord.itinerary_id}:${savedRecord.revision}`;
    if (lastSyncedRevRef.current === revKey) return;
    lastSyncedRevRef.current = revKey;
    const syncedStart =
      savedRecord.start_date || savedRecord.data?.start_date || savedRecord.data?.request?.start_date;
    if (syncedStart) setStartDate(syncedStart);
    const syncedDur =
      savedRecord.duration_days || savedRecord.data?.duration_days || savedRecord.data?.days?.length;
    if (syncedDur) setDurDaysInput(String(syncedDur));
  }, [savedRecord]);
  const [previewState, setPreviewState] = useState(null);
  const [pendingPayload, setPendingPayload] = useState(null);
  const [confirmImpact, setConfirmImpact] = useState(false);
  const [aiDisclosureVisible, setAiDisclosureVisible] = useState(false);
  const [aiAckChecked, setAiAckChecked] = useState(false);
  const [aiDisclosureError, setAiDisclosureError] = useState('');
  const [aiDisclosureBusy, setAiDisclosureBusy] = useState(false);
  const [pendingAiPreviewPayload, setPendingAiPreviewPayload] = useState(null);

  // Interactive Sightseeing & Holy Sites Editor state (Phase 8.8.92)
  const [sightseeingEditActive, setSightseeingEditActive] = useState(false);
  const [sightseeingDraftPlaces, setSightseeingDraftPlaces] = useState([]);
  const [sightseeingDraftDays, setSightseeingDraftDays] = useState([]);
  const [sightseeingPickerMode, setSightseeingPickerMode] = useState(null); // null | 'add' | 'replace'
  const [sightseeingReplacingPlace, setSightseeingReplacingPlace] = useState(null);
  const [sightseeingSearchQuery, setSightseeingSearchQuery] = useState('');
  const [sightseeingTargetDay, setSightseeingTargetDay] = useState(null);
  const [sightseeingError, setSightseeingError] = useState('');
  const [sightseeingNotice, setSightseeingNotice] = useState('');
  const [lastRemovedSnapshot, setLastRemovedSnapshot] = useState(null);
  const [savingSightseeing, setSavingSightseeing] = useState(false);

  // Sharing modal state
  const [shareVisible, setShareVisible] = useState(Boolean(params.initialShareModal));
  const [shareInfo, setShareInfo] = useState({ members: [], invites: [] });
  const [shareAccessMode, setShareAccessMode] = useState('PUBLIC_READ');
  const [shareRole, setShareRole] = useState('VIEWER');
  const [latestInvite, setLatestInvite] = useState(null);
  const [isSavingToAccount, setIsSavingToAccount] = useState(false);
  const [pendingResumeAction, setPendingResumeAction] = useState(null);
  const savingInFlightRef = useRef(false);
  const activeResumeKeyRef = useRef(null);
  const stableDraftSourceKeyRef = useRef(
    params.sessionId ? `android-itin-${params.sessionId}` : `android-guest-${Date.now().toString(36)}`
  );

  useEffect(() => {
    const id = params.itineraryId || params.savedItinerary?.itinerary_id;
    if (id && !params.savedItinerary) {
      getItineraryDetail(id)
        .then((res) => {
          if (res?.itinerary) setSavedRecord(res.itinerary);
        })
        .catch(() => {});
    }
  }, [params.itineraryId, params.savedItinerary]);

  // Day-wise Schedule data
  const activeItinSource = savedRecord?.data || guestDraft || params.itinerary || params.recommendation?.itinerary || params.plan?.itinerary || null;
  const rawItin = activeItinSource;
  const rawItinDays = activeItinSource?.days || (Array.isArray(activeItinSource) ? activeItinSource : []);
  const itinDays = Array.isArray(rawItinDays) ? rawItinDays.filter((d) => d && typeof d === 'object') : [];
  const isGuestMode = !savedRecord?.itinerary_id;
  const myRole = savedRecord?.my_role || 'GUEST';
  const canEdit = savedRecord ? savedRecord.can_edit : true;
  const isOwner = savedRecord ? savedRecord.is_owner : false;

  const buildCurrentDraftPayload = () => {
    const daysPayload =
      itinDays && itinDays.length > 0
        ? itinDays
        : [
            { day_number: 1, title: 'Arrival at Katra Base Camp', activities: ['Hotel check-in & RFID card collection'] },
            { day_number: 2, title: 'Sacred Trek & Mata Vaishno Devi Darshan', activities: ['Trek via Ardhkuwari to Bhawan & Bhairavnath Temple'] },
          ];
    const src = activeItinSource || guestDraft || {};
    return {
      title: src.title || guestDraft?.title || `${destination} (${duration} Days)`,
      destination,
      origin: src.origin || origin,
      start_date: startDate && startDate !== 'Flexible Dates' ? startDate : undefined,
      duration_days: src.duration_days || guestDraft?.duration_days || daysPayload.length || duration,
      travellers_count: pax,
      request: src.request || req,
      preferences: src.preferences || guestDraft?.preferences || {},
      recommendations: src.recommendations || guestDraft?.recommendations || [],
      budget_evaluation: src.budget_evaluation || guestDraft?.budget_evaluation,
      transport_summary: src.transport_summary || null,
      accommodation_summary: src.accommodation_summary || null,
      notes: src.notes || [],
      ...(Array.isArray(src.sightseeing_places) ? { sightseeing_places: src.sightseeing_places } : {}),
      ...(Array.isArray(activeItinSource?.destinations) ? { destinations: activeItinSource.destinations } : {}),
      ...(Array.isArray(activeItinSource?.feasible_places) ? { feasible_places: activeItinSource.feasible_places } : {}),
      ...(activeItinSource?.destinations_cleared ? { destinations_cleared: true } : {}),
      days: daysPayload,
    };
  };

  const persistCurrentDraftForUser = async (openShareAfterSave = false) => {
    if (savingInFlightRef.current) return null;
    savingInFlightRef.current = true;
    setIsSavingToAccount(true);
    const draftPayload = buildCurrentDraftPayload();
    setGuestItinerarySession(draftPayload, guestUndoStack);

    try {
      const res = await upsertItinerary({
        title: draftPayload.title,
        itineraryId: savedRecord?.itinerary_id || null,
        sourceKey: stableDraftSourceKeyRef.current,
        itinerary: draftPayload,
      });
      if (!res?.itinerary) {
        throw new Error('Server did not return a saved itinerary record.');
      }
      setSavedRecord(res.itinerary);
      clearGuestItinerarySession();
      setPendingResumeAction(null);
      navigation?.setParams?.({ completedAuthAction: undefined, authCompletedAt: undefined });
      if (openShareAfterSave) {
        setShareVisible(true);
        try {
          const sRes = await listItineraryShares(res.itinerary.itinerary_id);
          setShareInfo({ members: sRes.members || [], invites: sRes.invites || [] });
        } catch (shareErr) {
          Alert.alert(
            'Itinerary Saved',
            shareErr?.message || 'Saved to My Itineraries, though share details could not be loaded immediately.'
          );
        }
      } else {
        Alert.alert('Itinerary Saved', 'Saved to My Itineraries cleanly without duplicates.');
      }
      return res.itinerary;
    } finally {
      savingInFlightRef.current = false;
      setIsSavingToAccount(false);
    }
  };

  const clearPendingResume = () => {
    activeResumeKeyRef.current = null;
    setPendingResumeAction(null);
    navigation?.setParams?.({ completedAuthAction: undefined, authCompletedAt: undefined });
  };

  const runResumeSaveOrShare = async (action) => {
    setPendingResumeAction(action);
    try {
      await persistCurrentDraftForUser(action === 'share');
    } catch (err) {
      activeResumeKeyRef.current = null;
      const draftPayload = buildCurrentDraftPayload();
      setGuestItinerarySession(draftPayload, guestUndoStack);
      Alert.alert(
        action === 'share' ? 'Could Not Complete Share' : 'Could Not Save Itinerary',
        `${err?.message || 'Unable to save your itinerary right now.'}\n\nYour itinerary and edits remain preserved in this session.`,
        [
          { text: 'Cancel', style: 'cancel', onPress: clearPendingResume },
          { text: 'Retry', onPress: () => runResumeSaveOrShare(action) },
        ]
      );
    }
  };

  useEffect(() => {
    const completedAction = route?.params?.completedAuthAction;
    if (!completedAction || savedRecord?.itinerary_id) return;
    const resumeKey = `${completedAction}:${route?.params?.authCompletedAt || 'default'}`;
    if (activeResumeKeyRef.current === resumeKey || savingInFlightRef.current) return;
    activeResumeKeyRef.current = resumeKey;
    runResumeSaveOrShare(completedAction);
  }, [route?.params?.completedAuthAction, route?.params?.authCompletedAt]);

  const handleSaveToAccount = async () => {
    if (isSavingToAccount || savingInFlightRef.current) return;
    let me = null;
    try {
      me = await getAuthMe();
    } catch {
      me = null;
    }
    if (!me?.authenticated || !me?.user) {
      const draftPayload = buildCurrentDraftPayload();
      setGuestItinerarySession(draftPayload, guestUndoStack);
      navigation.navigate('Auth', {
        returnScreen: 'Itinerary',
        returnAction: 'save',
        returnParams: { guestItineraryDraft: draftPayload },
      });
      return;
    }

    try {
      await persistCurrentDraftForUser(false);
    } catch (err) {
      Alert.alert(
        'Save Failed',
        `${err?.message || 'Unable to save itinerary right now.'}\n\nYour draft and edits remain preserved.`,
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Retry', onPress: handleSaveToAccount },
        ]
      );
    }
  };

  const triggerEditPreview = async (explicitPayload = null, { bypassAiAck = false, overrideGuestSessionId = null } = {}) => {
    const payload =
      explicitPayload ||
      (editOp === 'regenerate_itinerary'
        ? {
            operation: 'regenerate_itinerary',
            destination,
            origin,
            duration_days: parseInt(durDaysInput, 10) || duration,
            travellers_count: pax,
            start_date: startDate,
            preferences: { pace: guestDraft?.preferences?.pace || 'balanced' },
            instruction: aiInstruction.trim() || undefined,
          }
        : editOp === 'regenerate_day'
        ? { operation: 'regenerate_day', day_number: selectedDayNum, instruction: aiInstruction.trim() || undefined }
        : editOp === 'add_destination'
        ? { operation: 'add_destination', day_number: selectedDayNum, place: editPlace.trim(), time: editTime.trim(), duration: editDurStr.trim() }
        : editOp === 'update_preferences'
        ? { operation: 'update_preferences', day_number: selectedDayNum, preferences: { pace: 'relaxed' } }
        : editOp === 'update_notes'
        ? { operation: 'update_notes', day_number: selectedDayNum, notes: notesInput.trim() }
        : { operation: 'adjust_duration', duration_days: parseInt(durDaysInput, 10) || duration });
    const isGuestMode = !savedRecord?.itinerary_id;
    const activeGuestSid = overrideGuestSessionId || params.sessionId || null;
    const guestIdentitySid =
      isGuestMode && typeof getMobileGuestSessionId === 'function'
        ? await getMobileGuestSessionId().catch(() => null)
        : null;
    const expectedScope = buildAiConsentScope({
      user: !isGuestMode ? authUser : null,
      sessionId: isGuestMode ? guestIdentitySid : null,
    });
    const usesGroqAi = payload.operation === 'regenerate_day' && payload.use_ai !== false;
    if (usesGroqAi && !bypassAiAck) {
      const acked = await hasAcceptedCurrentAiDisclosure(expectedScope);
      if (!acked) {
        setPendingAiPreviewPayload(payload);
        setAiDisclosureError('');
        setAiAckChecked(false);
        setAiDisclosureVisible(true);
        return;
      }
    }
    try {
      setConfirmImpact(false);
      if (!savedRecord?.itinerary_id) {
        const currentObj = buildCurrentDraftPayload();
        try {
          const guestPayload = activeGuestSid ? { ...payload, session_id: activeGuestSid } : payload;
          const res = await previewGuestItineraryEdit(currentObj, guestPayload);
          if (!res?.preview) {
            throw new Error('Preview response was incomplete.');
          }
          setPreviewState(res.preview);
          setPendingPayload(payload);
        } catch (guestErr) {
          if (extractAiConsentRequiredError(guestErr)) {
            await clearInvalidMobileAiConsentRecord(expectedScope);
            setPendingAiPreviewPayload(payload);
            setAiDisclosureError('');
            setAiAckChecked(false);
            setAiDisclosureVisible(true);
            return;
          }
          const before = JSON.parse(JSON.stringify(currentObj));
          const after = JSON.parse(JSON.stringify(before));
          if (payload.operation === 'regenerate_day') {
            const idx = (after.days || []).findIndex((d) => Number(d.day_number) === Number(payload.day_number));
            if (idx >= 0) after.days[idx].title = `Day ${payload.day_number}: Refined Schedule${payload.instruction ? ` (${payload.instruction})` : ''}`;
          } else if (payload.operation === 'add_destination') {
            const idx = (after.days || []).findIndex((d) => Number(d.day_number) === Number(payload.day_number));
            if (idx >= 0) after.days[idx].activities = [...(after.days[idx].activities || []), { time: payload.time || '02:30 PM', duration: payload.duration || '2 hrs', activity: `Visit ${payload.place}`, place: payload.place }];
          } else if (payload.operation === 'regenerate_itinerary') {
            after.days = [...(after.days || [])];
            if (after.days[0]) after.days[0].title = `${destination} Day 1 (${payload.preferences?.pace || 'balanced'} pace)`;
          }
          setPreviewState({ operation: payload.operation, before, after, diff_summary: [`Updated guest draft (${payload.operation}).`], requires_confirmation: false });
          setPendingPayload(payload);
        }
        return;
      }
      const res = await previewItineraryEdit(savedRecord.itinerary_id, payload);
      setPreviewState(res.preview);
      setPendingPayload(payload);
    } catch (err) {
      if (extractAiConsentRequiredError(err)) {
        await clearInvalidMobileAiConsentRecord(expectedScope);
        setPendingAiPreviewPayload(payload);
        setAiDisclosureError('');
        setAiAckChecked(false);
        setAiDisclosureVisible(true);
        return;
      }
      Alert.alert('Preview Error', err?.message || 'Unable to compute preview.');
    }
  };

  const handleApplyPreview = async () => {
    if (!pendingPayload) return;
    try {
      if (!savedRecord?.itinerary_id) {
        if (previewState?.requires_confirmation && !confirmImpact) {
          Alert.alert('Confirm Impact', 'Please confirm the schedule impact checkbox before applying.');
          return;
        }
        const prevSnapshot = buildCurrentDraftPayload();
        const nextStack = [...guestUndoStack, prevSnapshot];
        setGuestUndoStack(nextStack);
        setGuestDraft(previewState.after);
        setGuestItinerarySession(previewState.after, nextStack);
        if (previewState.after?.duration_days) setDurDaysInput(String(previewState.after.duration_days));
        if (previewState.after?.start_date) setStartDate(previewState.after.start_date);
        setPreviewState(null);
        setPendingPayload(null);
        return;
      }
      const res = await applyItineraryEdit(savedRecord.itinerary_id, {
        ...pendingPayload,
        expected_revision: previewState?.expected_revision ?? savedRecord.revision,
        confirm_impact: Boolean(confirmImpact || !previewState?.requires_confirmation),
      });
      if (res?.itinerary) setSavedRecord(res.itinerary);
      setPreviewState(null);
      setPendingPayload(null);
    } catch (err) {
      Alert.alert('Update Conflict or Error', err?.message || 'Could not apply changes. Please refresh.');
    }
  };

  const handleUndo = async () => {
    if (!savedRecord?.itinerary_id) {
      if (!guestUndoStack.length) return;
      const nextStack = [...guestUndoStack];
      const prevSnapshot = nextStack.pop();
      setGuestUndoStack(nextStack);
      setGuestDraft(prevSnapshot);
      setGuestItinerarySession(prevSnapshot, nextStack);
      return;
    }
    try {
      const res = await undoItineraryEdit(savedRecord.itinerary_id, savedRecord.revision);
      if (res?.itinerary) setSavedRecord(res.itinerary);
    } catch (err) {
      Alert.alert('Undo Failed', err?.message || 'No earlier edits to revert.');
    }
  };

  const openShares = async () => {
    if (!savedRecord?.itinerary_id) {
      if (isSavingToAccount || savingInFlightRef.current) return;
      let me = null;
      try {
        me = await getAuthMe();
      } catch {
        me = null;
      }
      if (!me?.authenticated || !me?.user) {
        const draftPayload = buildCurrentDraftPayload();
        setGuestItinerarySession(draftPayload, guestUndoStack);
        navigation.navigate('Auth', {
          returnScreen: 'Itinerary',
          returnAction: 'share',
          returnParams: { guestItineraryDraft: draftPayload },
        });
        return;
      }
      try {
        await persistCurrentDraftForUser(true);
      } catch (err) {
        Alert.alert(
          'Share Unavailable',
          `${err?.message || 'Unable to save before sharing right now.'}\n\nYour draft and edits remain preserved.`,
          [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Retry', onPress: openShares },
          ]
        );
      }
      return;
    }
    setShareVisible(true);
    try {
      const res = await listItineraryShares(savedRecord.itinerary_id);
      setShareInfo({ members: res.members || [], invites: res.invites || [] });
    } catch (err) {
      setShareVisible(false);
      Alert.alert('Access Restricted', err?.message || 'Only the owner can manage sharing.');
    }
  };

  const handleCreateInvite = async () => {
    if (!savedRecord?.itinerary_id) return;
    try {
      const effectiveRole = shareAccessMode === 'PUBLIC_READ' ? 'VIEWER' : shareRole;
      const res = await createItineraryInvite(savedRecord.itinerary_id, {
        role: effectiveRole,
        expiresInHours: 72,
        accessMode: shareAccessMode,
      });
      setLatestInvite(res.share);
      const updated = await listItineraryShares(savedRecord.itinerary_id);
      setShareInfo({ members: updated.members || [], invites: updated.invites || [] });
    } catch (err) {
      Alert.alert('Share Error', err?.message || 'Could not generate link.');
    }
  };

  // Sightseeing places & interactive editor state
  const defaultSightseeingFallback = params.feasible_places || params.recommendation?.suggested_places || [
    'Ban Ganga',
    'Charan Paduka',
    'Ardhkuwari Cave',
    'Holy Cave Bhawan (Mata Vaishno Devi)',
    'Bhairavnath Temple',
  ];
  const feasiblePlaces = getItinerarySightseeingPlaces(activeItinSource, defaultSightseeingFallback);
  const displayedSightseeingPlaces = sightseeingEditActive ? sightseeingDraftPlaces : feasiblePlaces;
  const displayedItinDays = sightseeingEditActive ? sightseeingDraftDays : itinDays;
  const sightseeingCatalogue = getAvailableSightseeingCatalogue();
  const filteredSightseeingChoices = searchSightseeingCatalogue(
    sightseeingCatalogue,
    sightseeingSearchQuery,
    sightseeingReplacingPlace
      ? sightseeingDraftPlaces.filter((p) => p !== sightseeingReplacingPlace)
      : sightseeingDraftPlaces
  );

  const openSightseeingEditor = (openAddDirectly = false) => {
    const basePlaces = [...feasiblePlaces];
    const baseDays = JSON.parse(JSON.stringify(itinDays || []));
    const defaultDay = baseDays.length >= 3 ? baseDays[2]?.day_number || 3 : baseDays.length >= 2 ? baseDays[1]?.day_number || 2 : baseDays[0]?.day_number || null;
    setSightseeingDraftPlaces(basePlaces);
    setSightseeingDraftDays(baseDays);
    setSightseeingPickerMode(openAddDirectly ? 'add' : null);
    setSightseeingReplacingPlace(null);
    setSightseeingSearchQuery('');
    setSightseeingTargetDay(defaultDay);
    setSightseeingError('');
    setSightseeingNotice('');
    setLastRemovedSnapshot(null);
    setSightseeingEditActive(true);
  };

  const cancelSightseeingEditor = () => {
    setSightseeingEditActive(false);
    setSightseeingPickerMode(null);
    setSightseeingReplacingPlace(null);
    setSightseeingSearchQuery('');
    setSightseeingError('');
    setSightseeingNotice('');
    setLastRemovedSnapshot(null);
  };

  const handleSightseeingAdd = (placeName) => {
    setSightseeingError('');
    setSightseeingNotice('');
    const res = addSightseeingPlace({
      places: sightseeingDraftPlaces,
      days: sightseeingDraftDays,
      placeName,
      targetDayNumber: sightseeingTargetDay,
    });
    if (!res.ok) {
      setSightseeingError(res.error);
      return;
    }
    setSightseeingDraftPlaces(res.places);
    setSightseeingDraftDays(res.days);
    setLastRemovedSnapshot(null);
    setSightseeingPickerMode(null);
    setSightseeingSearchQuery('');
    if (res.notice) setSightseeingNotice(res.notice);
  };

  const handleSightseeingRemove = (placeName) => {
    setSightseeingError('');
    setSightseeingNotice('');
    const snapshot = {
      placeName,
      places: [...sightseeingDraftPlaces],
      days: JSON.parse(JSON.stringify(sightseeingDraftDays)),
    };
    const res = removeSightseeingPlace({
      places: sightseeingDraftPlaces,
      days: sightseeingDraftDays,
      placeName,
    });
    setLastRemovedSnapshot(snapshot);
    setSightseeingDraftPlaces(res.places);
    setSightseeingDraftDays(res.days);
    if (sightseeingReplacingPlace === placeName) {
      setSightseeingReplacingPlace(null);
      setSightseeingPickerMode(null);
    }
  };

  const handleSightseeingUndoRemove = () => {
    if (!lastRemovedSnapshot) return;
    setSightseeingDraftPlaces(lastRemovedSnapshot.places);
    setSightseeingDraftDays(lastRemovedSnapshot.days);
    setLastRemovedSnapshot(null);
    setSightseeingError('');
    setSightseeingNotice('');
  };

  const handleSightseeingReplace = (newPlaceName) => {
    if (!sightseeingReplacingPlace) return;
    setSightseeingError('');
    setSightseeingNotice('');
    const res = replaceSightseeingPlace({
      places: sightseeingDraftPlaces,
      days: sightseeingDraftDays,
      oldPlace: sightseeingReplacingPlace,
      newPlace: newPlaceName,
      targetDayNumber: sightseeingTargetDay,
    });
    if (!res.ok) {
      setSightseeingError(res.error);
      return;
    }
    setSightseeingDraftPlaces(res.places);
    setSightseeingDraftDays(res.days);
    setLastRemovedSnapshot(null);
    setSightseeingPickerMode(null);
    setSightseeingReplacingPlace(null);
    setSightseeingSearchQuery('');
    if (res.notice) setSightseeingNotice(res.notice);
  };

  const handleSightseeingReorder = (fromIdx, toIdx) => {
    setSightseeingError('');
    const res = reorderSightseeingPlaces({
      places: sightseeingDraftPlaces,
      days: sightseeingDraftDays,
      fromIndex: fromIdx,
      toIndex: toIdx,
    });
    if (res.ok) {
      setSightseeingDraftPlaces(res.places);
      setSightseeingDraftDays(res.days);
    }
  };

  const handleSaveSightseeingChanges = async () => {
    if (savingSightseeing) return;
    setSightseeingError('');
    const baseObj = buildCurrentDraftPayload();
    const updatedItinerary = buildUpdatedItineraryWithSightseeing(baseObj, {
      places: sightseeingDraftPlaces,
      days: sightseeingDraftDays,
    });

    if (!savedRecord?.itinerary_id) {
      const nextStack = [...guestUndoStack, baseObj];
      setGuestUndoStack(nextStack);
      setGuestDraft(updatedItinerary);
      setGuestItinerarySession(updatedItinerary, nextStack);
      setSightseeingEditActive(false);
      setSightseeingPickerMode(null);
      setSightseeingReplacingPlace(null);
      setLastRemovedSnapshot(null);
      return;
    }

    setSavingSightseeing(true);
    try {
      const res = await upsertItinerary({
        title: updatedItinerary.title || savedRecord.title,
        itineraryId: savedRecord.itinerary_id,
        expectedRevision: savedRecord.revision,
        itinerary: updatedItinerary,
      });
      if (!res?.itinerary) {
        throw new Error('Server did not confirm the saved itinerary update.');
      }
      setSavedRecord(res.itinerary);
      setSightseeingEditActive(false);
      setSightseeingPickerMode(null);
      setSightseeingReplacingPlace(null);
      setLastRemovedSnapshot(null);
    } catch (err) {
      setSightseeingError(err?.message || 'Unable to save sightseeing changes. Your edits remain active — please retry.');
    } finally {
      setSavingSightseeing(false);
    }
  };

  const infeasiblePlaces = Array.isArray(params.infeasible_places)
    ? params.infeasible_places.filter((p) => p !== null && p !== undefined)
    : [];

  // Recalculate itemized budget dynamically based on user selections
  const roomsCount = Math.ceil(pax / 2);
  const transportCost = (selectedTransport?.pricePerPerson || 1665) * pax;
  const ascentCost = (selectedAscent?.pricePerPerson || 0) * pax;
  const hotelCost = (selectedHotel?.pricePerNight || 2400) * roomsCount * nights;
  const mealsCost = 350 * pax * duration;
  const grandTotal = transportCost + ascentCost + hotelCost + mealsCost;
  const perPersonCost = Math.round(grandTotal / pax);

  // Direct Handoff to Booking Screen (preserving destination, dates, travellers, transport, stay, sightseeing edits, and itinerary)
  const handleProceedBooking = () => {
    const baseItinerary = rawItin || buildCurrentDraftPayload();
    const effectiveItinerary = sightseeingEditActive
      ? buildUpdatedItineraryWithSightseeing(baseItinerary, {
          places: sightseeingDraftPlaces,
          days: sightseeingDraftDays,
        })
      : baseItinerary;

    const bookingParams = buildBookingParamsFromItinerary({
      origin,
      destination,
      startDate,
      duration,
      pax,
      budget: grandTotal,
      selectedTransport,
      selectedHotel,
      selectedAscent,
      itinerary: effectiveItinerary,
      savedRecord,
      primaryName: authUser?.name || '',
      currentUser: authUser || null,
    });
    navigation.navigate('MainTabs', {
      screen: 'Booking',
      params: bookingParams,
    });
  };

  return (
    <View style={styles.screen}>
      <Header
        title={t('itineraries.title', 'SACRED ITINERARY')}
        subtitle={`${destination} · ${duration}D/${nights}N`}
        showBack={true}
        onBackPress={() => {
          if (navigation.canGoBack()) {
            navigation.goBack();
          } else {
            navigation.navigate('MainTabs', { screen: 'Assistant' });
          }
        }}
      />

      <ScrollView
        style={styles.container}
        contentContainerStyle={[styles.contentContainer, { paddingBottom: Math.max(40, insets.bottom + 24) }]}
        showsVerticalScrollIndicator={false}
      >
        {/* 1. Trip Overview Card */}
        <View style={styles.overviewCard}>
          <View style={styles.overviewBadgeRow}>
            <View style={styles.sacredBadge}>
              <Text style={styles.sacredBadgeText}>VERIFIED PILGRIMAGE ITINERARY</Text>
            </View>
            <Text style={styles.nightsBadge}>{duration} Days / {nights} Nights</Text>
          </View>

          <Text style={styles.destinationHeading}>{destination}</Text>

          <View style={styles.chipsRow}>
            <View style={styles.metaChip}>
              <UserIcon size={13} color={colors.royalPlum} strokeWidth={2.2} />
              <Text style={styles.metaChipText}>{pax} Devotees</Text>
            </View>

            <View style={styles.metaChip}>
              <MountainIcon size={13} color={colors.royalPlum} strokeWidth={2.2} />
              <Text style={styles.metaChipText}>From {origin}</Text>
            </View>

            <View style={styles.metaChip}>
              <CalendarIcon size={13} color={colors.royalPlum} strokeWidth={2.2} />
              <Text style={styles.metaChipText}>Start: {startDate}</Text>
            </View>
          </View>

          {/* Save / Partial Edit / Undo / Share Bar */}
          <View style={styles.collabToolbar}>
            {!savedRecord ? (
              <>
                <View style={styles.roleBadgePill}>
                  <Text style={styles.roleBadgeText}>GUEST SESSION</Text>
                </View>
                <TouchableOpacity style={styles.collabActionPill} onPress={() => setEditMode((v) => !v)}>
                  <EditIcon size={13} color={colors.royalPlum} />
                  <Text style={styles.collabActionText}>{editMode ? 'Close Editor' : 'Smart Edit'}</Text>
                </TouchableOpacity>
                {guestUndoStack.length > 0 && (
                  <TouchableOpacity style={styles.collabActionPill} onPress={handleUndo}>
                    <UndoIcon size={13} color={colors.royalPlum} />
                    <Text style={styles.collabActionText}>Undo</Text>
                  </TouchableOpacity>
                )}
                <TouchableOpacity
                  style={[styles.collabPrimaryPill, isSavingToAccount && { opacity: 0.65 }]}
                  onPress={handleSaveToAccount}
                  disabled={isSavingToAccount}
                >
                  <CheckIcon size={13} color="#FFFFFF" />
                  <Text style={styles.collabPrimaryText}>
                    {isSavingToAccount
                      ? 'Saving...'
                      : pendingResumeAction === 'save'
                      ? 'Retry Save'
                      : 'Save to Itineraries'}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.collabActionPill, isSavingToAccount && { opacity: 0.65 }]}
                  onPress={openShares}
                  disabled={isSavingToAccount}
                >
                  <ShareIcon size={13} color={colors.royalPlum} />
                  <Text style={styles.collabActionText}>
                    {pendingResumeAction === 'share' && !isSavingToAccount ? 'Retry Share' : 'Share'}
                  </Text>
                </TouchableOpacity>
              </>
            ) : (
              <>
                <View style={styles.roleBadgePill}>
                  <Text style={styles.roleBadgeText}>{myRole} · v{savedRecord.revision || 1}</Text>
                </View>
                {canEdit && (
                  <TouchableOpacity style={styles.collabActionPill} onPress={() => setEditMode((v) => !v)}>
                    <EditIcon size={13} color={colors.royalPlum} />
                    <Text style={styles.collabActionText}>{editMode ? 'Close Editor' : 'Smart Edit'}</Text>
                  </TouchableOpacity>
                )}
                {canEdit && savedRecord.can_undo && (
                  <TouchableOpacity style={styles.collabActionPill} onPress={handleUndo}>
                    <UndoIcon size={13} color={colors.royalPlum} />
                    <Text style={styles.collabActionText}>Undo</Text>
                  </TouchableOpacity>
                )}
                {isOwner && (
                  <TouchableOpacity style={styles.collabActionPill} onPress={openShares}>
                    <ShareIcon size={13} color={colors.royalPlum} />
                    <Text style={styles.collabActionText}>Share</Text>
                  </TouchableOpacity>
                )}
              </>
            )}
          </View>
        </View>

        {/* Smart Partial Editor Card (Guest session OR OWNER/EDITOR) */}
        {(isGuestMode || canEdit) && editMode && (
          <View style={styles.editorCard}>
            <Text style={styles.editorHeading}>Smart Partial Editor (Selected Day Only)</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 8 }}>
              <View style={{ flexDirection: 'row', gap: 6 }}>
                {(itinDays || []).map((d, i) => {
                  const dn = d.day_number || i + 1;
                  return (
                    <TouchableOpacity
                      key={`sel-day-${dn}`}
                      style={[styles.daySelectPill, selectedDayNum === dn && styles.daySelectPillActive]}
                      onPress={() => setSelectedDayNum(dn)}
                    >
                      <Text style={[styles.daySelectText, selectedDayNum === dn && { color: '#FFFFFF' }]}>Day {dn}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </ScrollView>

            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
              {[
                { key: 'regenerate_day', label: 'Regenerate Day' },
                { key: 'regenerate_itinerary', label: 'Regenerate All' },
                { key: 'add_destination', label: 'Add Place' },
                { key: 'update_preferences', label: 'Relaxed Pace' },
                { key: 'update_notes', label: 'Day Note' },
                { key: 'adjust_duration', label: 'Trip Days' },
              ].map((op) => (
                <TouchableOpacity
                  key={op.key}
                  style={[styles.opPill, editOp === op.key && styles.opPillActive]}
                  onPress={() => setEditOp(op.key)}
                >
                  <Text style={[styles.opPillText, editOp === op.key && { color: '#FFFFFF' }]}>{op.label}</Text>
                </TouchableOpacity>
              ))}
            </View>

            {(editOp === 'regenerate_day' || editOp === 'regenerate_itinerary') && (
              <TextInput
                style={styles.editorInput}
                value={aiInstruction}
                onChangeText={setAiInstruction}
                placeholder={`Describe change for Day ${selectedDayNum} only...`}
              />
            )}
            {editOp === 'add_destination' && (
              <>
                <TextInput style={styles.editorInput} value={editPlace} onChangeText={setEditPlace} placeholder="Place name (e.g. Baba Dhansar)" />
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <TextInput style={[styles.editorInput, { flex: 1 }]} value={editTime} onChangeText={setEditTime} placeholder="Time" />
                  <TextInput style={[styles.editorInput, { flex: 1 }]} value={editDurStr} onChangeText={setEditDurStr} placeholder="Duration" />
                </View>
              </>
            )}
            {editOp === 'update_notes' && (
              <TextInput style={styles.editorInput} value={notesInput} onChangeText={setNotesInput} placeholder="Enter notes for this day..." />
            )}
            {editOp === 'adjust_duration' && (
              <TextInput style={styles.editorInput} value={durDaysInput} onChangeText={setDurDaysInput} keyboardType="numeric" placeholder="Total trip days (1-90)" />
            )}

            <TouchableOpacity style={styles.previewEditBtn} onPress={() => triggerEditPreview()}>
              <Text style={styles.previewEditBtnText}>Preview Before &amp; After</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* 2. Day-by-Day Schedule Timeline */}
        <View style={styles.sectionCard}>
          <View style={styles.sectionHeader}>
            <CalendarIcon size={17} color={colors.royalPlum} strokeWidth={2.2} />
            <Text style={styles.sectionTitle}>Day-by-Day Pilgrimage Schedule</Text>
          </View>

          {displayedItinDays && displayedItinDays.length > 0 ? (
            displayedItinDays.map((d, idx) => {
              const dayNum = d.day_number || d.day || idx + 1;
              const title = d.title || d.theme || `Day ${dayNum} Schedule`;
              const activities = Array.isArray(d.activities) ? d.activities : [];

              return (
                <View key={`day-${dayNum}`} style={styles.dayCard}>
                  <View style={styles.dayHeaderRow}>
                    <View style={styles.dayBadge}>
                      <Text style={styles.dayBadgeText}>DAY {dayNum}</Text>
                    </View>
                    <Text style={styles.dayThemeText} numberOfLines={1}>
                      {title}
                    </Text>
                  </View>

                  {activities
                    .filter((act) => act !== null && act !== undefined)
                    .map((act, actIdx) => {
                      const isObj = typeof act === 'object';
                      const actText =
                        typeof act === 'string'
                          ? act
                          : act.activity || act.description || act.title || act.place || 'Devotional activity';
                      const timeText = isObj && act.time ? String(act.time).trim() : '';

                      return (
                        <View key={`act-${actIdx}`} style={styles.activityRow}>
                          <View style={styles.activityDot} />
                          <View style={styles.activityBody}>
                            {Boolean(timeText) && <Text style={styles.activityTime}>{timeText}</Text>}
                            <Text style={styles.activityDesc}>{String(actText)}</Text>
                          </View>
                        </View>
                      );
                    })}
                </View>
              );
            })
          ) : (
            // Standard fallback schedule for Vaishno Devi
            [
              {
                day: 1,
                title: 'Arrival at Katra Base Camp & Hotel Check-in',
                desc: 'Arrive at SVDK Railway Station / Katra. Hotel check-in, freshen up, and collect physical Yatra RFID Access Card from Shrine counter.',
              },
              {
                day: 2,
                title: 'Sacred Trek & Mata Vaishno Devi Darshan',
                desc: 'Early morning trek via Banganga, Charan Paduka, and Ardhkuwari. Attend Holy Darshan at Bhawan, followed by Bhairavnath Temple visit.',
              },
              {
                day: 3,
                title: 'Descent to Katra & Regional Excursion',
                desc: 'Descend safely back to Katra base. Relaxing afternoon with optional excursion to Shiv Khori or Patnitop cedar groves.',
              },
              {
                day: 4,
                title: 'Morning Aarti & Return Journey',
                desc: 'Attend morning prayers, purchase prasad & dry fruits in Katra bazaar, and board return train with sacred blessings.',
              },
            ].map((item) => (
              <View key={`fallback-day-${item.day}`} style={styles.dayCard}>
                <View style={styles.dayHeaderRow}>
                  <View style={styles.dayBadge}>
                    <Text style={styles.dayBadgeText}>DAY {item.day}</Text>
                  </View>
                  <Text style={styles.dayThemeText}>{item.title}</Text>
                </View>
                <View style={styles.activityRow}>
                  <View style={styles.activityDot} />
                  <Text style={styles.activityDesc}>{item.desc}</Text>
                </View>
              </View>
            ))
          )}
        </View>

        {/* 3. Interactive Sightseeing & Holy Sites Section */}
        <View style={styles.sectionCard}>
          <View style={styles.sectionHeaderBetween}>
            <View style={styles.sectionHeader}>
              <MountainIcon size={17} color={colors.royalPlum} strokeWidth={2.2} />
              <Text style={styles.sectionTitle}>Sightseeing &amp; Holy Sites</Text>
            </View>
            {(isGuestMode || canEdit) && (
              <TouchableOpacity
                style={styles.editPill}
                onPress={() => (sightseeingEditActive ? cancelSightseeingEditor() : openSightseeingEditor(false))}
                accessibilityLabel={sightseeingEditActive ? 'Close Sightseeing Editor' : 'Edit Sightseeing & Holy Sites'}
                activeOpacity={0.75}
              >
                <Text style={styles.editPillText}>{sightseeingEditActive ? 'Cancel' : 'Edit'}</Text>
              </TouchableOpacity>
            )}
          </View>

          {!sightseeingEditActive ? (
            <>
              <Text style={styles.subsectionLabel}>
                {displayedSightseeingPlaces.length > 0
                  ? `Selected Highlights (${displayedSightseeingPlaces.length})`
                  : 'No sightseeing highlights selected'}
              </Text>
              {displayedSightseeingPlaces.length === 0 ? (
                <View style={styles.sightseeingEmptyBox}>
                  <Text style={styles.sightseeingEmptyText}>
                    No sightseeing places or holy sites are selected in this itinerary yet.
                  </Text>
                  {(isGuestMode || canEdit) && (
                    <TouchableOpacity
                      style={styles.sightseeingAddSmallBtn}
                      onPress={() => openSightseeingEditor(true)}
                      accessibilityLabel="Add First Sightseeing Place"
                    >
                      <PlusIcon size={14} color="#FFFFFF" strokeWidth={2.4} />
                      <Text style={styles.sightseeingAddSmallText}>Add Sightseeing Place</Text>
                    </TouchableOpacity>
                  )}
                </View>
              ) : (
                <View style={styles.sightseeingList}>
                  {displayedSightseeingPlaces.map((place, idx) => {
                    const pName = typeof place === 'string' ? place : place?.name || 'Holy Site';
                    const assignedDays = getAssignedDaysForPlace(displayedItinDays, pName);
                    return (
                      <View key={`feas-${idx}-${pName}`} style={styles.feasibleRow}>
                        <CheckIcon size={15} color={colors.royalPlum} strokeWidth={2.5} />
                        <Text style={[styles.feasibleText, { flex: 1 }]}>{pName}</Text>
                        <View style={styles.dayTagPill}>
                          <Text style={styles.dayTagText}>
                            {assignedDays.length > 0 ? `Day ${assignedDays.join(', ')}` : 'Highlight only'}
                          </Text>
                        </View>
                      </View>
                    );
                  })}
                </View>
              )}
            </>
          ) : (
            <View>
              <Text style={styles.subsectionLabel}>
                Customize Sightseeing &amp; Holy Sites ({sightseeingDraftPlaces.length} selected)
              </Text>

              {Boolean(lastRemovedSnapshot?.placeName) && (
                <View style={styles.undoDeleteBanner}>
                  <Text style={styles.undoDeleteText}>
                    Removed "{lastRemovedSnapshot.placeName}" from highlights &amp; schedule.
                  </Text>
                  <TouchableOpacity
                    style={styles.undoDeleteBtn}
                    onPress={handleSightseeingUndoRemove}
                    accessibilityLabel="Undo Remove Sightseeing Place"
                  >
                    <Text style={styles.undoDeleteBtnText}>Undo</Text>
                  </TouchableOpacity>
                </View>
              )}

              {Boolean(sightseeingNotice) && (
                <View style={styles.sightseeingNoticeBox}>
                  <Text style={styles.sightseeingNoticeText}>{sightseeingNotice}</Text>
                </View>
              )}

              {Boolean(sightseeingError) && (
                <View style={styles.sightseeingErrorBox}>
                  <Text style={styles.sightseeingErrorText}>{sightseeingError}</Text>
                </View>
              )}

              {sightseeingDraftPlaces.length === 0 ? (
                <View style={styles.sightseeingEmptyBox}>
                  <Text style={styles.sightseeingEmptyText}>
                    No sightseeing places selected. Tap "+ Add Place" below or Cancel to restore.
                  </Text>
                </View>
              ) : (
                <View style={styles.sightseeingEditList}>
                  {sightseeingDraftPlaces.map((pName, idx) => {
                    const assignedDays = getAssignedDaysForPlace(sightseeingDraftDays, pName);
                    const isFirst = idx === 0;
                    const isLast = idx === sightseeingDraftPlaces.length - 1;
                    return (
                      <View key={`edit-site-${idx}-${pName}`} style={styles.sightseeingEditCard}>
                        <View style={styles.sightseeingEditTop}>
                          <View style={styles.orderBadge}>
                            <Text style={styles.orderBadgeText}>{idx + 1}</Text>
                          </View>
                          <View style={{ flex: 1 }}>
                            <Text style={styles.sightseeingEditName}>{pName}</Text>
                            <Text style={styles.sightseeingEditMeta}>
                              {assignedDays.length > 0
                                ? `Scheduled on Day ${assignedDays.join(', ')}`
                                : 'Not scheduled on a specific day yet'}
                            </Text>
                          </View>
                        </View>
                        <View style={styles.sightseeingControlsRow}>
                          <TouchableOpacity
                            style={[styles.reorderBtn, isFirst && styles.controlDisabled]}
                            disabled={isFirst}
                            onPress={() => handleSightseeingReorder(idx, idx - 1)}
                            accessibilityLabel={`Move ${pName} up`}
                          >
                            <Text style={styles.reorderBtnText}>↑ Up</Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            style={[styles.reorderBtn, isLast && styles.controlDisabled]}
                            disabled={isLast}
                            onPress={() => handleSightseeingReorder(idx, idx + 1)}
                            accessibilityLabel={`Move ${pName} down`}
                          >
                            <Text style={styles.reorderBtnText}>↓ Down</Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            style={styles.replaceBtn}
                            onPress={() => {
                              setSightseeingReplacingPlace(pName);
                              setSightseeingPickerMode('replace');
                              setSightseeingSearchQuery('');
                              setSightseeingError('');
                            }}
                            accessibilityLabel={`Replace ${pName}`}
                          >
                            <Text style={styles.replaceBtnText}>Replace</Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            style={styles.removeSiteBtn}
                            onPress={() => handleSightseeingRemove(pName)}
                            accessibilityLabel={`Remove ${pName}`}
                          >
                            <TrashIcon size={13} color="#991B1B" />
                            <Text style={styles.removeSiteBtnText}>Remove</Text>
                          </TouchableOpacity>
                        </View>
                      </View>
                    );
                  })}
                </View>
              )}

              {!sightseeingPickerMode ? (
                <TouchableOpacity
                  style={styles.openAddPlaceBtn}
                  onPress={() => {
                    setSightseeingReplacingPlace(null);
                    setSightseeingPickerMode('add');
                    setSightseeingSearchQuery('');
                    setSightseeingError('');
                  }}
                  accessibilityLabel="Add Place"
                >
                  <PlusIcon size={15} color={colors.royalPlum} strokeWidth={2.4} />
                  <Text style={styles.openAddPlaceText}>Add Place</Text>
                </TouchableOpacity>
              ) : (
                <View style={styles.sightseeingPickerBox}>
                  <View style={styles.pickerHeaderRow}>
                    <Text style={styles.sightseeingPickerTitle}>
                      {sightseeingPickerMode === 'replace'
                        ? `Replace "${sightseeingReplacingPlace}" with:`
                        : 'Add Sightseeing Place or Holy Site'}
                    </Text>
                    <TouchableOpacity
                      onPress={() => {
                        setSightseeingPickerMode(null);
                        setSightseeingReplacingPlace(null);
                        setSightseeingSearchQuery('');
                      }}
                      accessibilityLabel="Close Place Picker"
                    >
                      <Text style={styles.pickerCloseText}>Close</Text>
                    </TouchableOpacity>
                  </View>

                  {sightseeingDraftDays.length > 0 && (
                    <View style={{ marginBottom: 8 }}>
                      <Text style={styles.pickerSubLabel}>
                        {sightseeingPickerMode === 'replace'
                          ? 'If unscheduled, optionally assign to day:'
                          : 'Schedule on day:'}
                      </Text>
                      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                        <View style={{ flexDirection: 'row', gap: 6 }}>
                          {sightseeingDraftDays.map((d, dIdx) => {
                            const dNum = Number(d.day_number || dIdx + 1);
                            const active = sightseeingTargetDay === dNum;
                            return (
                              <TouchableOpacity
                                key={`target-day-${dNum}`}
                                style={[styles.daySelectPill, active && styles.daySelectPillActive]}
                                onPress={() => setSightseeingTargetDay(dNum)}
                                accessibilityLabel={`Select Day ${dNum} for place`}
                              >
                                <Text style={[styles.daySelectText, active && { color: '#FFFFFF' }]}>Day {dNum}</Text>
                              </TouchableOpacity>
                            );
                          })}
                          <TouchableOpacity
                            style={[styles.daySelectPill, sightseeingTargetDay === null && styles.daySelectPillActive]}
                            onPress={() => setSightseeingTargetDay(null)}
                            accessibilityLabel="Highlights only without day assignment"
                          >
                            <Text style={[styles.daySelectText, sightseeingTargetDay === null && { color: '#FFFFFF' }]}>
                              Highlight Only
                            </Text>
                          </TouchableOpacity>
                        </View>
                      </ScrollView>
                    </View>
                  )}

                  <View style={styles.sightseeingSearchRow}>
                    <SearchIcon size={14} color={colors.textSecondary} />
                    <TextInput
                      style={styles.sightseeingSearchInput}
                      value={sightseeingSearchQuery}
                      onChangeText={(txt) => {
                        setSightseeingSearchQuery(txt);
                        if (sightseeingError) setSightseeingError('');
                      }}
                      placeholder="Search places or enter a custom name..."
                      placeholderTextColor={colors.textPlaceholder || '#A39994'}
                      accessibilityLabel="Search or enter sightseeing place"
                    />
                  </View>

                  <ScrollView style={styles.sightseeingCatalogueScroll} nestedScrollEnabled={true}>
                    {filteredSightseeingChoices.slice(0, 20).map((item) => (
                      <TouchableOpacity
                        key={item.id || item.name}
                        style={styles.catalogueItemRow}
                        onPress={() =>
                          sightseeingPickerMode === 'replace'
                            ? handleSightseeingReplace(item.name)
                            : handleSightseeingAdd(item.name)
                        }
                        accessibilityLabel={`Select ${item.name}`}
                      >
                        <Text style={styles.catalogueItemName}>{item.name}</Text>
                        <View style={styles.catalogueCatPill}>
                          <Text style={styles.catalogueCatText}>{item.category}</Text>
                        </View>
                      </TouchableOpacity>
                    ))}
                    {filteredSightseeingChoices.length === 0 && !sightseeingSearchQuery.trim() && (
                      <Text style={styles.sightseeingEmptyText}>All verified catalogue destinations are already selected.</Text>
                    )}
                  </ScrollView>

                  {Boolean(sightseeingSearchQuery.trim()) && (
                    <TouchableOpacity
                      style={styles.customPlaceBtn}
                      onPress={() =>
                        sightseeingPickerMode === 'replace'
                          ? handleSightseeingReplace(sightseeingSearchQuery)
                          : handleSightseeingAdd(sightseeingSearchQuery)
                      }
                      accessibilityLabel="Use Custom Place Name"
                    >
                      <Text style={styles.customPlaceBtnText}>
                        {sightseeingPickerMode === 'replace'
                          ? `Replace with custom "${sightseeingSearchQuery.trim()}"`
                          : `+ Add custom place "${sightseeingSearchQuery.trim()}"`}
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>
              )}

              <View style={styles.sightseeingSaveBar}>
                <TouchableOpacity
                  style={styles.cancelBtn}
                  onPress={cancelSightseeingEditor}
                  accessibilityLabel="Cancel Sightseeing Changes"
                >
                  <Text style={styles.cancelBtnText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.applyBtn, savingSightseeing && { opacity: 0.65 }]}
                  disabled={savingSightseeing}
                  onPress={handleSaveSightseeingChanges}
                  accessibilityLabel="Save Sightseeing Changes"
                >
                  <Text style={styles.applyBtnText}>
                    {savingSightseeing ? 'Saving...' : 'Save Changes'}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

          {infeasiblePlaces.length > 0 && (
            <View style={styles.infeasibleBox}>
              <View style={styles.infeasibleHeader}>
                <AlertCircleIcon size={14} color="#856404" strokeWidth={2.2} />
                <Text style={styles.infeasibleHeading}>Advisory: Time-Constrained Sites</Text>
              </View>
              {infeasiblePlaces.map((item, idx) => (
                <Text key={`inf-${idx}`} style={styles.infeasibleItem}>
                  • {typeof item === 'string' ? item : item?.name || 'Site'}: excluded to maintain reasonable darshan pace.
                </Text>
              ))}
            </View>
          )}
        </View>

        {/* 4. Transport Recommendations & Customization */}
        <View style={styles.sectionCard}>
          <View style={styles.sectionHeaderBetween}>
            <View style={styles.sectionHeader}>
              <TrainIcon size={17} color={colors.royalPlum} strokeWidth={2.2} />
              <Text style={styles.sectionTitle}>Transport Selection</Text>
            </View>
            <TouchableOpacity
              onPress={() => setShowTransportPicker(!showTransportPicker)}
              style={styles.editPill}
              activeOpacity={0.7}
            >
              <Text style={styles.editPillText}>{showTransportPicker ? 'Done' : 'Change'}</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.selectedOptionBox}>
            <View style={styles.optionHeader}>
              <Text style={styles.optionName}>{selectedTransport.name}</Text>
              <Text style={styles.optionPrice}>₹{selectedTransport.pricePerPerson} / person</Text>
            </View>
            <Text style={styles.optionRoute}>{selectedTransport.route}</Text>
            <Text style={styles.optionTiming}>
              Dep: {selectedTransport.depTime} · Arr: {selectedTransport.arrTime} ({selectedTransport.duration})
            </Text>
          </View>

          {/* Interactive Transport Options Picker */}
          {showTransportPicker && (
            <View style={styles.pickerContainer}>
              <Text style={styles.pickerTitle}>Available Transport Alternatives:</Text>
              {REALISTIC_TRANSPORTS.map((t) => {
                const isCur = t.id === selectedTransport.id;
                return (
                  <TouchableOpacity
                    key={t.id}
                    style={[styles.pickerItem, isCur && styles.pickerItemActive]}
                    onPress={() => {
                      setSelectedTransport(t);
                      setShowTransportPicker(false);
                    }}
                    activeOpacity={0.8}
                  >
                    <View style={styles.pickerItemInfo}>
                      <Text style={[styles.pickerItemName, isCur && styles.pickerItemNameActive]}>
                        {t.name}
                      </Text>
                      <Text style={styles.pickerItemSub}>{t.route} · {t.duration}</Text>
                    </View>
                    <Text style={styles.pickerItemPrice}>₹{t.pricePerPerson}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}
        </View>

        {/* 5. Accommodation Options & Customization */}
        <View style={styles.sectionCard}>
          <View style={styles.sectionHeaderBetween}>
            <View style={styles.sectionHeader}>
              <BuildingIcon size={17} color={colors.royalPlum} strokeWidth={2.2} />
              <Text style={styles.sectionTitle}>Accommodation</Text>
            </View>
            <TouchableOpacity
              onPress={() => setShowHotelPicker(!showHotelPicker)}
              style={styles.editPill}
              activeOpacity={0.7}
            >
              <Text style={styles.editPillText}>{showHotelPicker ? 'Done' : 'Change'}</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.selectedOptionBox}>
            <View style={styles.optionHeader}>
              <Text style={styles.optionName}>{selectedHotel.name}</Text>
              <Text style={styles.optionPrice}>₹{selectedHotel.pricePerNight} / night</Text>
            </View>
            <Text style={styles.optionRoute}>{selectedHotel.location}</Text>
            <Text style={styles.optionTiming}>
              {roomsCount} {roomsCount === 1 ? 'Room' : 'Rooms'} for {nights} {nights === 1 ? 'Night' : 'Nights'} · {selectedHotel.roomType}
            </Text>
          </View>

          {/* Interactive Hotel Options Picker */}
          {showHotelPicker && (
            <View style={styles.pickerContainer}>
              <Text style={styles.pickerTitle}>Select Bhawan or Hotel:</Text>
              {ACCOMMODATION_CATALOGUE.map((h) => {
                const isCur = h.id === selectedHotel.id;
                return (
                  <TouchableOpacity
                    key={h.id}
                    style={[styles.pickerItem, isCur && styles.pickerItemActive]}
                    onPress={() => {
                      setSelectedHotel(h);
                      setShowHotelPicker(false);
                    }}
                    activeOpacity={0.8}
                  >
                    <View style={styles.pickerItemInfo}>
                      <Text style={[styles.pickerItemName, isCur && styles.pickerItemNameActive]}>
                        {h.name}
                      </Text>
                      <Text style={styles.pickerItemSub}>{h.location} · {h.roomType}</Text>
                    </View>
                    <Text style={styles.pickerItemPrice}>₹{h.pricePerNight}/n</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}
        </View>

        {/* 6. Detailed Itemized Budget Breakdown */}
        <View style={styles.sectionCard}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>💰 Detailed Budget Breakdown</Text>
          </View>

          <View style={styles.budgetTable}>
            <View style={styles.budgetRow}>
              <Text style={styles.budgetCategory}>Transit ({selectedTransport.name} × {pax})</Text>
              <Text style={styles.budgetValue}>₹{transportCost.toLocaleString('en-IN')}</Text>
            </View>

            <View style={styles.budgetRow}>
              <Text style={styles.budgetCategory}>Lodging ({selectedHotel.name} × {nights}N)</Text>
              <Text style={styles.budgetValue}>₹{hotelCost.toLocaleString('en-IN')}</Text>
            </View>

            {ascentCost > 0 && (
              <View style={styles.budgetRow}>
                <Text style={styles.budgetCategory}>Ascent ({selectedAscent.name} × {pax})</Text>
                <Text style={styles.budgetValue}>₹{ascentCost.toLocaleString('en-IN')}</Text>
              </View>
            )}

            <View style={styles.budgetRow}>
              <Text style={styles.budgetCategory}>Meals & Refreshment Estimate</Text>
              <Text style={styles.budgetValue}>₹{mealsCost.toLocaleString('en-IN')}</Text>
            </View>

            <View style={[styles.budgetRow, styles.budgetGrandTotalRow]}>
              <View>
                <Text style={styles.grandTotalLabel}>ESTIMATED TOTAL BUDGET</Text>
                <Text style={styles.grandTotalSub}>₹{perPersonCost.toLocaleString('en-IN')} per devotee</Text>
              </View>
              <Text style={styles.grandTotalValue}>₹{grandTotal.toLocaleString('en-IN')}</Text>
            </View>
          </View>
        </View>

        {/* 7. Action Button: Proceed Directly with Booking Wizard */}
        <TouchableOpacity
          style={styles.bookingProceedBtn}
          onPress={handleProceedBooking}
          activeOpacity={0.85}
          accessibilityLabel="Proceed to Guided Booking Wizard"
        >
          <TicketIcon size={18} color="#FFFFFF" strokeWidth={2.4} />
          <Text style={styles.bookingProceedText}>Proceed with Booking</Text>
        </TouchableOpacity>
      </ScrollView>

      {/* Before & After Preview Modal */}
      <Modal visible={Boolean(previewState)} transparent animationType="slide" onRequestClose={() => setPreviewState(null)}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={[styles.modalBackdrop, { paddingBottom: Math.max(16, insets.bottom + 12) }]}
        >
          <View style={[styles.modalCard, { maxHeight: '88%' }]}>
            <Text style={styles.modalTitle}>Review Changes (Before &amp; After)</Text>
            <ScrollView style={{ maxHeight: 340 }}>
              {(previewState?.diff_summary || []).map((line, i) => (
                <Text key={`diff-${i}`} style={styles.diffBullet}>• {line}</Text>
              ))}
              {Boolean(previewState?.impact_warning) && (
                <View style={styles.impactWarnBox}>
                  <Text style={styles.impactWarnText}>{previewState.impact_warning}</Text>
                  <TouchableOpacity
                    style={styles.confirmRow}
                    onPress={() => setConfirmImpact((c) => !c)}
                  >
                    <Text style={styles.confirmCheckText}>{confirmImpact ? '[✓] ' : '[ ] '}Confirm removing impacted day(s)</Text>
                  </TouchableOpacity>
                </View>
              )}
              {(previewState?.after?.days || [])
                .filter((d) => d && typeof d === 'object')
                .filter((d) => !(previewState?.affected_days || []).length || previewState.affected_days.includes(d.day_number))
                .map((d, dIdx) => (
                  <View key={`after-${d.day_number || dIdx}`} style={styles.afterPreviewBox}>
                    <Text style={{ fontWeight: '800', color: colors.royalPlum }}>Updated Day {d.day_number || dIdx + 1}: {d.title}</Text>
                    {(Array.isArray(d.activities) ? d.activities : [])
                      .filter((a) => a !== null && a !== undefined)
                      .map((a, idx) => (
                        <Text key={`a-${idx}`} style={{ fontSize: 12, marginTop: 2 }}>
                          • {typeof a === 'string' ? a : `${a.time ? a.time + ' · ' : ''}${a.activity || a.description || ''}`}
                        </Text>
                      ))}
                  </View>
                ))}
            </ScrollView>
            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.cancelBtn} onPress={() => setPreviewState(null)}>
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.applyBtn, previewState?.requires_confirmation && !confirmImpact && { opacity: 0.5 }]}
                disabled={Boolean(previewState?.requires_confirmation && !confirmImpact)}
                onPress={handleApplyPreview}
              >
                <Text style={styles.applyBtnText}>Apply Changes</Text>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Group Collaboration & Sharing Modal (OWNER only) */}
      <Modal visible={shareVisible} transparent animationType="slide" onRequestClose={() => setShareVisible(false)}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={[styles.modalBackdrop, { paddingBottom: Math.max(16, insets.bottom + 12) }]}
        >
          <View style={[styles.modalCard, { maxHeight: '88%' }]}>
            <Text style={styles.modalTitle}>Share &amp; Group Access</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
              <TouchableOpacity
                style={[styles.opPill, shareAccessMode === 'PUBLIC_READ' && styles.opPillActive]}
                onPress={() => setShareAccessMode('PUBLIC_READ')}
              >
                <Text style={[styles.opPillText, shareAccessMode === 'PUBLIC_READ' && { color: '#FFFFFF' }]}>
                  Public Web Link (No App Needed)
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.opPill, shareAccessMode === 'COLLAB_INVITE' && styles.opPillActive]}
                onPress={() => setShareAccessMode('COLLAB_INVITE')}
              >
                <Text style={[styles.opPillText, shareAccessMode === 'COLLAB_INVITE' && { color: '#FFFFFF' }]}>
                  Collaborator Invite
                </Text>
              </TouchableOpacity>
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
              {shareAccessMode === 'COLLAB_INVITE' &&
                ['VIEWER', 'EDITOR'].map((r) => (
                  <TouchableOpacity
                    key={r}
                    style={[styles.opPill, shareRole === r && styles.opPillActive]}
                    onPress={() => setShareRole(r)}
                  >
                    <Text style={[styles.opPillText, shareRole === r && { color: '#FFFFFF' }]}>{r}</Text>
                  </TouchableOpacity>
                ))}
              <TouchableOpacity style={styles.applyBtn} onPress={handleCreateInvite}>
                <Text style={styles.applyBtnText}>
                  {shareAccessMode === 'PUBLIC_READ' ? 'Create Public Link' : 'Create Invite'}
                </Text>
              </TouchableOpacity>
            </View>

            {latestInvite && (() => {
              const resolvedUrl = latestInvite.share_url || latestInvite.invite_url || '';
              const isPublic = latestInvite.access_mode === 'PUBLIC_READ';
              return (
                <View style={styles.inviteTokenBox}>
                  <Text style={{ fontWeight: '700', color: '#065F46', fontSize: 12 }}>
                    {isPublic
                      ? 'Public Read-Only Web Link Ready (Opens in Any Browser)'
                      : `Collaborator Invite Ready (${latestInvite.role})`}
                  </Text>
                  {resolvedUrl ? (
                    <Text selectable style={{ fontSize: 11, color: '#30272A', marginTop: 4 }}>
                      {resolvedUrl}
                    </Text>
                  ) : null}
                  <View style={{ flexDirection: 'row', gap: 8, marginTop: 6 }}>
                    <TouchableOpacity
                      style={styles.opPill}
                      onPress={async () => {
                        await Clipboard.setStringAsync(resolvedUrl || latestInvite.invite_token);
                        Alert.alert('Copied', isPublic ? 'Public web link copied to clipboard.' : 'Invite link copied to clipboard.');
                      }}
                    >
                      <CopyIcon size={12} color={colors.royalPlum} />
                      <Text style={styles.opPillText}>Copy</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.opPill}
                      onPress={() => {
                        const tripName = savedRecord?.title || destination || 'Yatra AI';
                        const linkTarget = resolvedUrl || latestInvite.invite_token;
                        Share.share({
                          message: isPublic
                            ? `View my ${tripName} itinerary in any browser: ${linkTarget}`
                            : `Join my ${tripName} itinerary on Yatra AI: ${linkTarget}`,
                        });
                      }}
                    >
                      <ShareIcon size={12} color={colors.royalPlum} />
                      <Text style={styles.opPillText}>Share</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              );
            })()}

            <ScrollView style={{ maxHeight: 210 }}>
              <Text style={styles.sectionSubLabel}>Members ({shareInfo.members.length})</Text>
              {shareInfo.members.map((m) => (
                <View key={m.user_id} style={styles.memberRow}>
                  <Text style={{ fontSize: 12.5, flex: 1 }}>{m.masked_email} ({m.role})</Text>
                  {m.role !== 'OWNER' && (
                    <View style={{ flexDirection: 'row', gap: 6 }}>
                      <TouchableOpacity
                        style={styles.opPill}
                        onPress={async () => {
                          await updateItineraryMemberRole(savedRecord.itinerary_id, m.user_id, m.role === 'VIEWER' ? 'EDITOR' : 'VIEWER');
                          openShares();
                        }}
                      >
                        <Text style={styles.opPillText}>{m.role === 'VIEWER' ? 'Make Editor' : 'Make Viewer'}</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.opPill, { backgroundColor: '#FEE2E2' }]}
                        onPress={async () => {
                          await revokeItineraryMember(savedRecord.itinerary_id, m.user_id);
                          openShares();
                        }}
                      >
                        <TrashIcon size={12} color="#991B1B" />
                      </TouchableOpacity>
                    </View>
                  )}
                </View>
              ))}

              <Text style={[styles.sectionSubLabel, { marginTop: 8 }]}>Links &amp; Invites ({shareInfo.invites.length})</Text>
              {shareInfo.invites.map((inv) => (
                <View key={inv.invite_id} style={styles.memberRow}>
                  <Text style={{ fontSize: 12, flex: 1 }}>
                    {inv.access_mode === 'PUBLIC_READ' ? 'Public Web Link' : `Invite (${inv.role})`} · {inv.status}
                  </Text>
                  {inv.status === 'ACTIVE' && (
                    <TouchableOpacity
                      style={[styles.opPill, { backgroundColor: '#FEE2E2' }]}
                      onPress={async () => {
                        await revokeItineraryInvite(savedRecord.itinerary_id, inv.invite_id);
                        openShares();
                      }}
                    >
                      <Text style={{ fontSize: 11, color: '#991B1B', fontWeight: '700' }}>Revoke</Text>
                    </TouchableOpacity>
                  )}
                </View>
              ))}
            </ScrollView>

            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.cancelBtn} onPress={() => setShareVisible(false)}>
                <Text style={styles.cancelBtnText}>Close</Text>
              </TouchableOpacity>
            </View>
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
          setPendingAiPreviewPayload(null);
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
            {DEFAULT_PRIVACY_BUNDLE.ai_disclosure.what_is_sent.map((line, i) => (
              <Text key={i} style={{ fontSize: 11.5, color: '#4A3B32', lineHeight: 17, marginBottom: 4 }}>
                • {line}
              </Text>
            ))}
            <TouchableOpacity
              testID="android-itin-ai-disclosure-checkbox"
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
                  setPendingAiPreviewPayload(null);
                  setAiAckChecked(false);
                  setAiDisclosureError('');
                }}
                style={{ paddingVertical: 8, paddingHorizontal: 12, borderRadius: 8, borderWidth: 1, borderColor: '#D1D5DB' }}
              >
                <Text style={{ fontWeight: '700', color: '#374151', fontSize: 12.5 }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                testID="android-itin-ai-disclosure-accept-btn"
                disabled={!aiAckChecked || aiDisclosureBusy}
                onPress={async () => {
                  if (aiDisclosureBusy) return;
                  setAiDisclosureError('');
                  setAiDisclosureBusy(true);
                  const isAuthFlow = Boolean(savedRecord?.itinerary_id && authUser?.user_id);
                  let boundSid = !isAuthFlow && typeof getMobileGuestSessionId === 'function'
                    ? await getMobileGuestSessionId().catch(() => null)
                    : null;
                  try {
                    if (!isAuthFlow) {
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
                      user_id: isAuthFlow ? authUser?.user_id : undefined,
                      session_id: !isAuthFlow ? boundSid : undefined,
                      scope: 'external_ai_groq',
                    });
                    if (!isAuthFlow) {
                      boundSid = cRes?.consent?.session_id || boundSid;
                      if (!cRes?.consent?.ai_consent_token || !boundSid) {
                        throw new Error('Guest AI disclosure consent did not return a valid session token.');
                      }
                    }
                    const payloadToRun = pendingAiPreviewPayload;
                    setAiDisclosureVisible(false);
                    setPendingAiPreviewPayload(null);
                    setAiAckChecked(false);
                    setAiDisclosureError('');
                    if (payloadToRun) {
                      await triggerEditPreview(payloadToRun, {
                        bypassAiAck: true,
                      });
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
  screen: {
    flex: 1,
    backgroundColor: colors.surfaceWarm || '#F7F1EB',
  },
  container: {
    flex: 1,
  },
  contentContainer: {
    padding: 16,
    paddingBottom: 40,
  },
  overviewCard: {
    backgroundColor: colors.surfaceWhite || '#FFFFFF',
    borderWidth: 1.2,
    borderColor: colors.borderDefault || '#E9DED6',
    borderRadius: 14,
    padding: 16,
    marginBottom: 14,
    shadowColor: '#54152D',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 5,
    elevation: 2,
  },
  overviewBadgeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  sacredBadge: {
    backgroundColor: 'rgba(84, 21, 45, 0.08)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  sacredBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: colors.royalPlum || '#54152D',
    letterSpacing: 0.4,
  },
  nightsBadge: {
    fontSize: 11.5,
    fontWeight: '700',
    color: colors.champagneTaupe || '#A3826C',
  },
  destinationHeading: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.royalPlum || '#54152D',
    marginBottom: 10,
  },
  chipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  metaChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.softPlum || '#F0E3E7',
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 8,
  },
  metaChipText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: colors.royalPlum || '#54152D',
  },
  sectionCard: {
    backgroundColor: colors.surfaceWhite || '#FFFFFF',
    borderWidth: 1,
    borderColor: colors.borderDefault || '#E9DED6',
    borderRadius: 14,
    padding: 14,
    marginBottom: 14,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 12,
  },
  sectionHeaderBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  sectionTitle: {
    fontSize: 14.5,
    fontWeight: '700',
    color: colors.royalPlum || '#54152D',
  },
  editPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    backgroundColor: colors.softPlum || '#F0E3E7',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.borderDefault || '#E9DED6',
  },
  editPillText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.royalPlum || '#54152D',
  },
  dayCard: {
    backgroundColor: '#FAF7F5',
    borderWidth: 1,
    borderColor: colors.borderSubtle || '#F5ECE6',
    borderRadius: 10,
    padding: 10,
    marginBottom: 10,
  },
  dayHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 6,
  },
  dayBadge: {
    backgroundColor: colors.royalPlum || '#54152D',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  dayBadgeText: {
    color: '#FFFFFF',
    fontSize: 9.5,
    fontWeight: '800',
  },
  dayThemeText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.royalPlum || '#54152D',
    flex: 1,
  },
  activityRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    marginTop: 4,
    paddingLeft: 4,
  },
  activityDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.champagneTaupe || '#A3826C',
    marginTop: 6,
  },
  activityBody: {
    flex: 1,
  },
  activityTime: {
    fontSize: 10.5,
    fontWeight: '700',
    color: colors.champagneTaupe || '#A3826C',
    marginBottom: 1,
  },
  activityDesc: {
    fontSize: 12.5,
    lineHeight: 18,
    color: colors.textPrimary || '#30272A',
  },
  subsectionLabel: {
    fontSize: 11.5,
    fontWeight: '700',
    color: colors.champagneTaupe || '#A3826C',
    marginBottom: 8,
  },
  sightseeingList: {
    gap: 6,
    marginBottom: 8,
  },
  feasibleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  feasibleText: {
    fontSize: 13,
    color: colors.textPrimary || '#30272A',
  },
  infeasibleBox: {
    backgroundColor: '#FFF9E6',
    borderWidth: 1,
    borderColor: '#FFEEBA',
    borderRadius: 8,
    padding: 10,
    marginTop: 8,
  },
  infeasibleHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 4,
  },
  infeasibleHeading: {
    fontSize: 12,
    fontWeight: '700',
    color: '#856404',
  },
  infeasibleItem: {
    fontSize: 11.5,
    color: '#856404',
    lineHeight: 16,
  },
  selectedOptionBox: {
    backgroundColor: colors.softPlum || '#F0E3E7',
    borderRadius: 10,
    padding: 12,
  },
  optionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  optionName: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.royalPlum || '#54152D',
    flex: 1,
  },
  optionPrice: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.royalPlum || '#54152D',
  },
  optionRoute: {
    fontSize: 12,
    color: colors.textPrimary || '#30272A',
    marginBottom: 2,
  },
  optionTiming: {
    fontSize: 11,
    color: colors.textSecondary || '#736B66',
  },
  pickerContainer: {
    marginTop: 10,
    backgroundColor: '#FAF7F5',
    borderRadius: 10,
    padding: 8,
    gap: 6,
  },
  pickerTitle: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.champagneTaupe || '#A3826C',
    marginBottom: 4,
  },
  pickerItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: colors.borderDefault || '#E9DED6',
    borderRadius: 8,
    padding: 8,
  },
  pickerItemActive: {
    borderColor: colors.royalPlum || '#54152D',
    backgroundColor: colors.softPlum || '#F0E3E7',
  },
  pickerItemInfo: {
    flex: 1,
  },
  pickerItemName: {
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.textPrimary || '#30272A',
  },
  pickerItemNameActive: {
    color: colors.royalPlum || '#54152D',
  },
  pickerItemSub: {
    fontSize: 10.5,
    color: colors.textSecondary || '#736B66',
  },
  pickerItemPrice: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.royalPlum || '#54152D',
  },
  budgetTable: {
    gap: 8,
  },
  budgetRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 4,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle || '#F5ECE6',
  },
  budgetCategory: {
    fontSize: 12.5,
    color: colors.textPrimary || '#30272A',
  },
  budgetValue: {
    fontSize: 12.5,
    fontWeight: '600',
    color: colors.textPrimary || '#30272A',
  },
  budgetGrandTotalRow: {
    marginTop: 6,
    paddingTop: 8,
    borderBottomWidth: 0,
    backgroundColor: colors.softPlum || '#F0E3E7',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 10,
  },
  grandTotalLabel: {
    fontSize: 10,
    fontWeight: '800',
    color: colors.royalPlum || '#54152D',
    letterSpacing: 0.4,
  },
  grandTotalSub: {
    fontSize: 10,
    color: colors.textSecondary || '#736B66',
  },
  grandTotalValue: {
    fontSize: 16.5,
    fontWeight: '800',
    color: colors.royalPlum || '#54152D',
  },
  bookingProceedBtn: {
    backgroundColor: colors.royalPlum || '#54152D',
    borderRadius: 12,
    paddingVertical: 13,
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 8,
    shadowColor: '#54152D',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.15,
    shadowRadius: 5,
    elevation: 3,
  },
  bookingProceedText: {
    color: '#FFFFFF',
    fontSize: 14.5,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  collabToolbar: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 },
  collabPrimaryPill: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: '#54152D', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999 },
  collabPrimaryText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
  roleBadgePill: { backgroundColor: '#54152D', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999 },
  roleBadgeText: { color: '#FFFFFF', fontSize: 11, fontWeight: '800' },
  collabActionPill: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#F2EAE4', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, borderWidth: 1, borderColor: '#E9DED6' },
  collabActionText: { color: '#54152D', fontSize: 11.5, fontWeight: '700' },
  editorCard: { backgroundColor: '#FAF5F0', borderWidth: 1.2, borderColor: '#D9C3B4', borderRadius: 14, padding: 12, marginBottom: 14 },
  editorHeading: { fontSize: 13.5, fontWeight: '800', color: '#54152D', marginBottom: 8 },
  daySelectPill: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E9DED6' },
  daySelectPillActive: { backgroundColor: '#54152D', borderColor: '#54152D' },
  daySelectText: { fontSize: 11.5, fontWeight: '700', color: '#54152D' },
  opPill: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E9DED6' },
  opPillActive: { backgroundColor: '#54152D', borderColor: '#54152D' },
  opPillText: { fontSize: 11.5, fontWeight: '700', color: '#54152D' },
  editorInput: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E9DED6', borderRadius: 10, padding: 9, marginBottom: 8, fontSize: 13 },
  previewEditBtn: { backgroundColor: '#54152D', paddingVertical: 10, borderRadius: 10, alignItems: 'center' },
  previewEditBtnText: { color: '#FFFFFF', fontWeight: '800', fontSize: 13 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(42, 10, 24, 0.5)', justifyContent: 'center', padding: 16 },
  modalCard: { backgroundColor: '#FFFCF9', borderRadius: 16, padding: 16 },
  modalTitle: { fontSize: 16.5, fontWeight: '800', color: '#54152D', marginBottom: 10 },
  diffBullet: { fontSize: 12.5, color: '#30272A', marginBottom: 4 },
  impactWarnBox: { backgroundColor: '#FEF3C7', padding: 10, borderRadius: 10, marginVertical: 6 },
  impactWarnText: { fontSize: 12, color: '#92400E', fontWeight: '700', marginBottom: 4 },
  confirmRow: { paddingVertical: 4 },
  confirmCheckText: { fontSize: 12, fontWeight: '800', color: '#92400E' },
  afterPreviewBox: { backgroundColor: '#F2EAE4', padding: 10, borderRadius: 10, marginTop: 6 },
  modalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, marginTop: 12 },
  cancelBtn: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 10, borderWidth: 1, borderColor: '#E9DED6' },
  cancelBtnText: { fontWeight: '700', color: '#30272A' },
  applyBtn: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 10, backgroundColor: '#54152D' },
  applyBtnText: { color: '#FFFFFF', fontWeight: '800', fontSize: 12.5 },
  inviteTokenBox: { backgroundColor: '#D1FAE5', padding: 10, borderRadius: 10, marginBottom: 10 },
  sectionSubLabel: { fontSize: 11.5, fontWeight: '800', color: '#54152D', marginBottom: 4 },
  memberRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: '#EFE5DD' },
  dayTagPill: { backgroundColor: '#F2EAE4', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 },
  dayTagText: { fontSize: 10.5, fontWeight: '700', color: '#54152D' },
  sightseeingEmptyBox: { backgroundColor: '#FAF7F5', borderWidth: 1, borderColor: '#E9DED6', borderRadius: 10, padding: 12, alignItems: 'center', gap: 8 },
  sightseeingEmptyText: { fontSize: 12.5, color: '#796D69', textAlign: 'center' },
  sightseeingAddSmallBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#54152D', paddingHorizontal: 12, paddingVertical: 7, borderRadius: 8 },
  sightseeingAddSmallText: { color: '#FFFFFF', fontWeight: '800', fontSize: 12 },
  undoDeleteBanner: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#FAF2E6', borderWidth: 1, borderColor: '#D7C2B2', borderRadius: 10, padding: 10, marginBottom: 8, gap: 8 },
  undoDeleteText: { flex: 1, fontSize: 12, color: '#54152D', fontWeight: '600' },
  undoDeleteBtn: { backgroundColor: '#54152D', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8 },
  undoDeleteBtnText: { color: '#FFFFFF', fontSize: 11.5, fontWeight: '800' },
  sightseeingNoticeBox: { backgroundColor: '#F4EFF6', borderWidth: 1, borderColor: '#D9C3B4', borderRadius: 8, padding: 9, marginBottom: 8 },
  sightseeingNoticeText: { fontSize: 12, color: '#54152D', fontWeight: '600' },
  sightseeingErrorBox: { backgroundColor: '#FEE2E2', borderRadius: 8, padding: 9, marginBottom: 8 },
  sightseeingErrorText: { fontSize: 12, color: '#991B1B', fontWeight: '700' },
  sightseeingEditList: { gap: 8, marginBottom: 10 },
  sightseeingEditCard: { backgroundColor: '#FAF7F5', borderWidth: 1, borderColor: '#E9DED6', borderRadius: 10, padding: 10 },
  sightseeingEditTop: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 },
  orderBadge: { width: 24, height: 24, borderRadius: 12, backgroundColor: '#54152D', alignItems: 'center', justifyContent: 'center' },
  orderBadgeText: { color: '#FFFFFF', fontSize: 11.5, fontWeight: '800' },
  sightseeingEditName: { fontSize: 13.5, fontWeight: '800', color: '#30272A' },
  sightseeingEditMeta: { fontSize: 11, color: '#A3826C', fontWeight: '600', marginTop: 1 },
  sightseeingControlsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  reorderBtn: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E9DED6', paddingHorizontal: 9, paddingVertical: 5, borderRadius: 8 },
  reorderBtnText: { fontSize: 11.5, fontWeight: '700', color: '#54152D' },
  controlDisabled: { opacity: 0.4 },
  replaceBtn: { backgroundColor: '#F0E3E7', borderWidth: 1, borderColor: '#D7C2B2', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8 },
  replaceBtnText: { fontSize: 11.5, fontWeight: '700', color: '#54152D' },
  removeSiteBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#FEE2E2', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8 },
  removeSiteBtnText: { fontSize: 11.5, fontWeight: '700', color: '#991B1B' },
  openAddPlaceBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: '#F0E3E7', borderWidth: 1, borderColor: '#D7C2B2', borderRadius: 10, paddingVertical: 9, marginBottom: 10 },
  openAddPlaceText: { fontSize: 13, fontWeight: '800', color: '#54152D' },
  sightseeingPickerBox: { backgroundColor: '#FAF5F0', borderWidth: 1.2, borderColor: '#D7C2B2', borderRadius: 12, padding: 10, marginBottom: 10 },
  pickerHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  sightseeingPickerTitle: { fontSize: 13, fontWeight: '800', color: '#54152D', flex: 1 },
  pickerCloseText: { fontSize: 12, fontWeight: '800', color: '#A3826C', marginLeft: 8 },
  pickerSubLabel: { fontSize: 11, fontWeight: '700', color: '#796D69', marginBottom: 5 },
  sightseeingSearchRow: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E9DED6', borderRadius: 8, paddingHorizontal: 10, height: 38, marginBottom: 8 },
  sightseeingSearchInput: { flex: 1, fontSize: 13, color: '#30272A' },
  sightseeingCatalogueScroll: { maxHeight: 190 },
  catalogueItemRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E9DED6', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, marginBottom: 5 },
  catalogueItemName: { fontSize: 12.5, fontWeight: '700', color: '#30272A', flex: 1, marginRight: 6 },
  catalogueCatPill: { backgroundColor: '#F0E3E7', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 999 },
  catalogueCatText: { fontSize: 10, fontWeight: '700', color: '#54152D' },
  customPlaceBtn: { backgroundColor: '#54152D', borderRadius: 8, paddingVertical: 8, paddingHorizontal: 12, alignItems: 'center', marginTop: 6 },
  customPlaceBtnText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
  sightseeingSaveBar: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, marginTop: 4 },
});
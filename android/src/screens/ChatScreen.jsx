import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  FlatList,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  KeyboardAvoidingView,
  Keyboard,
  Platform,
  Modal,
} from 'react-native';
import { colors } from '../theme/colors';
import { spacing } from '../theme/spacing';
import Header from '../components/Header';
import ChatBubble from '../components/ChatBubble';
import MessageComposer from '../components/MessageComposer';
import ConnectionModal from '../components/ConnectionModal';
import SidebarDrawer from '../components/SidebarDrawer';
import YatraLogo from '../components/YatraLogo';
import * as Speech from 'expo-speech';
import { chatManager } from '../services/chatManager';
import { registerSpeechEngine, stopAndroidSpeech } from '../utils/tts';
import { getLocalTodayIsoDate } from '../utils/bookingDates';
import { normalizeChatBookingHandoff } from '../utils/bookingHandoff';
import { useLanguage } from '../i18n/LanguageContext';
import { useAuth } from '../context/AuthContext';

registerSpeechEngine(Speech);
import {
  sendChatMessage,
  checkBackendHealth,
  getRuntimeApiUrl,
  saveConversation,
  getChatHistory,
  getAuthMe,
  getMobileGuestSessionId,
  logoutUser,
  subscribeAuthInvalidation,
  recordPolicyConsent,
  ensureGuestSession,
} from '../services/api';
import {
  AI_DISCLOSURE_VERSION,
  DEFAULT_PRIVACY_BUNDLE,
  buildAiConsentScope,
  hasAcceptedCurrentAiDisclosure,
} from '../utils/privacyConfig';
import {
  getStoredUser,
  setStoredUser,
  removeStoredUser,
  clearAuthToken,
  saveLocalChatMessages,
  saveLocalGuestConversation,
  getAuthToken,
  clearBookingDraft,
} from '../utils/storage';

const QUICK_SUGGESTIONS = [
  'Current weather at Bhawan',
  'Vande Bharat Express train schedule',
  'Helicopter from Katra to Sanjichhat',
  'Ardhkuwari cave darshan wait time',
  'How to book Yatra Parchi online?',
];

const INITIAL_WELCOME_MESSAGE = {
  id: 'welcome-1',
  role: 'assistant',
  content:
    'Jai Mata Di! Welcome to Yatra AI — your intelligent pilgrimage guide for Shri Mata Vaishno Devi Ji.\n\nI can assist you with:\n- **Darshan & Aarti Timings**\n- **Live Elevation-Aware Weather**\n- **Train, Bus & Helicopter Schedules**\n- **Verified Accommodation & Shrine Board Bhawans**\n- **Guided Booking Simulation**\n\nHow may I assist your holy pilgrimage today?',
  timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
};

export default function ChatScreen({ navigation, route }) {
  const { t, chatLanguagePref, textAlign, rowDirection, shortLang, themeColors } = useLanguage();
  const { user: authUser, refreshAuth, signOut } = useAuth();
  const [messages, setMessages] = useState(() => chatManager.getState().messages);
  const [loading, setLoading] = useState(() => chatManager.getState().isGenerating);
  const [backendUrl, setBackendUrl] = useState('');
  const [isConnected, setIsConnected] = useState(true);
  const [latency, setLatency] = useState(null);
  const [modalVisible, setModalVisible] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [user, setUser] = useState(authUser || null);

  useEffect(() => {
    setUser(authUser || null);
  }, [authUser]);
  const [sessionId, setSessionId] = useState(() => chatManager.getState().activeSessionId);
  const [activeTripRequest, setActiveTripRequest] = useState(() => chatManager.getState().activeTripRequest);
  const flatListRef = useRef(null);
  const lastAutoNavMsgIdRef = useRef(null);

  const formatIncomingMessages = (rawList) => {
    return chatManager.formatIncomingMessages(rawList);
  };

  useEffect(() => {
    checkHealth();
    loadUser();

    const unsubAuthInvalidation = subscribeAuthInvalidation(() => {
      setUser(null);
    });

    // Subscribe to singleton chatManager for persistent generation across navigation
    const unsubscribe = chatManager.subscribe((state) => {
      setMessages(state.messages);
      setLoading(state.isGenerating);
      setSessionId(state.activeSessionId);
      if (state.activeTripRequest) {
        setActiveTripRequest(state.activeTripRequest);
      }
      if (state.consentRequired?.prompt) {
        setPendingAiPromptText(state.consentRequired.prompt);
        setAiDisclosureError('');
        setAiAckChecked(false);
        setAiDisclosureVisible(true);
        chatManager.clearConsentRequired?.();
      }
    });

    const blurUnsubscribe = navigation?.addListener
      ? navigation.addListener('blur', () => {
          stopAndroidSpeech({ speech: Speech });
        })
      : null;

    return () => {
      unsubAuthInvalidation();
      unsubscribe();
      if (typeof blurUnsubscribe === 'function') blurUnsubscribe();
      stopAndroidSpeech({ speech: Speech });
    };
  }, [navigation]);

  useEffect(() => {
    if (route?.params?.sessionId) {
      stopAndroidSpeech({ speech: Speech });
      chatManager.loadConversation(route.params.sessionId, route.params.messages, route.params.tripRequest);
    } else if (route?.params?.loadedAt) {
      stopAndroidSpeech({ speech: Speech });
      chatManager.startNewChat();
    }
  }, [route?.params?.sessionId, route?.params?.loadedAt]);

  const [isKeyboardVisible, setIsKeyboardVisible] = useState(false);
  const [aiDisclosureVisible, setAiDisclosureVisible] = useState(false);
  const [pendingAiPromptText, setPendingAiPromptText] = useState(null);
  const [aiAckChecked, setAiAckChecked] = useState(false);
  const [aiDisclosureError, setAiDisclosureError] = useState('');
  const [aiDisclosureBusy, setAiDisclosureBusy] = useState(false);

  const safeScrollToEnd = (animated = true) => {
    try {
      if (flatListRef.current) {
        flatListRef.current.scrollToEnd({ animated });
      }
    } catch {
      // ignore scroll layout exceptions during rapid keyboard/message transitions
    }
  };

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSub = Keyboard.addListener(showEvent, () => {
      setIsKeyboardVisible(true);
      setTimeout(() => {
        safeScrollToEnd(true);
      }, 100);
    });
    const hideSub = Keyboard.addListener(hideEvent, () => {
      setIsKeyboardVisible(false);
    });
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  useEffect(() => {
    if (drawerOpen) {
      Keyboard.dismiss();
    }
  }, [drawerOpen]);

  useEffect(() => {
    const unsubscribe = navigation.addListener('blur', () => {
      Keyboard.dismiss();
    });
    return unsubscribe;
  }, [navigation]);

  const handleStartNewChat = () => {
    stopAndroidSpeech({ speech: Speech });
    chatManager.startNewChat();
  };

  const handleSelectConversation = (conv) => {
    const convId = conv.conversation_id || conv.session_id;
    if (!convId) return;
    stopAndroidSpeech({ speech: Speech });
    chatManager.loadConversation(convId, conv.messages, conv.trip_request);
  };

  const handleLogout = async () => {
    await signOut();
    await clearBookingDraft();
    setUser(null);
  };

  useEffect(() => {
    // Note: Local storage persistence is managed by chatManager.persistMessages.
    // Sync remote authenticated conversation if user is logged in:
    if (messages.length > 1 && sessionId) {
      getAuthToken().then((token) => {
        if (token) {
          const firstUserMsg = messages.find((m) => m.role === 'user');
          const title = firstUserMsg?.content
            ? firstUserMsg.content.slice(0, 45) + (firstUserMsg.content.length > 45 ? '...' : '')
            : 'Pilgrimage Consultation';
          saveConversation(title, messages, sessionId, activeTripRequest, null).catch(() => {});
        }
      }).catch(() => {});
    }
  }, [messages, sessionId]);

  const loadUser = async () => {
    const restored = await refreshAuth({ silent: Boolean(authUser) });
    if (restored) {
      setUser(restored);
      return;
    }
    const token = await getAuthToken();
    const u = await getStoredUser();
    if (!token) {
      if (u) await removeStoredUser();
      setUser(null);
      return;
    }
    if (u) setUser(u);
  };

  const checkHealth = async (retryCount = 0) => {
    const url = await getRuntimeApiUrl();
    setBackendUrl(url);
    const health = await checkBackendHealth(url);
    setIsConnected(health.ok);
    setLatency(health.latencyMs);

    if (!health.ok && retryCount < 2) {
      setTimeout(() => {
        checkHealth(retryCount + 1);
      }, retryCount === 0 ? 3500 : 8000);
    }
  };

  const localizedQuickSuggestions = [
    t('welcome.prompt1', 'Current weather at Bhawan'),
    t('welcome.prompt2', 'Helicopter from Katra to Sanjichhat'),
    t('welcome.prompt3', 'How to book Yatra Parchi online?'),
    t('welcome.prompt4', 'Plan a 3-day Katra trip from Delhi'),
  ];

  const handleSend = async (text, { bypassAiAck = false } = {}) => {
    if (!text || !text.trim()) return;

    const effectiveUser = user || authUser || null;
    const effectiveGuestSid = !effectiveUser && typeof getMobileGuestSessionId === 'function'
      ? await getMobileGuestSessionId().catch(() => null)
      : null;
    const expectedScope = buildAiConsentScope({
      user: effectiveUser,
      sessionId: effectiveGuestSid,
    });

    if (!bypassAiAck) {
      const acked = await hasAcceptedCurrentAiDisclosure(expectedScope);
      if (!acked) {
        setPendingAiPromptText(text);
        setAiDisclosureError('');
        setAiAckChecked(false);
        setAiDisclosureVisible(true);
        return;
      }
    }

    await stopAndroidSpeech({ speech: Speech });

    await chatManager.sendMessage(text, chatLanguagePref);
  };

  const handleBookingHandoff = (bookingData) => {
    Keyboard.dismiss();
    const norm = normalizeChatBookingHandoff(bookingData, {
      session_id: sessionId,
      request: activeTripRequest,
    });
    const shouldStartStep2 = Boolean(
      !norm.clarificationRequired &&
      norm.origin &&
      norm.startDate &&
      ((Array.isArray(norm.options) && norm.options.length > 0) ||
        norm.selectedTransport ||
        norm.selectedHotel ||
        (Array.isArray(norm.itinerary) && norm.itinerary.length > 0))
    );
    navigation.navigate('Booking', {
      initialService: bookingData?.service || norm.bookingHandoff?.service || 'Yatra Parchi',
      sessionId: norm.sessionId,
      planVersion: norm.planVersion,
      origin: norm.origin || '',
      destination: norm.destination || 'Katra (Shri Mata Vaishno Devi)',
      startDate: norm.startDate || getLocalTodayIsoDate(),
      returnDate: norm.returnDate || null,
      duration: norm.duration || 4,
      hotelNights: norm.hotelNights,
      pax: norm.pax || 2,
      budget: norm.budget ?? '',
      step: shouldStartStep2 ? 2 : 1,
      overrideDraft: true,
      handoffId: Date.now(),
      selectedTransport: norm.selectedTransport,
      selectedHotel: norm.selectedHotel,
      itinerary: norm.itinerary,
      booking_handoff: norm.booking_handoff || norm,
      pilgrims: norm.pilgrims,
      primary_contact: norm.primaryContact,
      primaryContact: norm.primaryContact,
      includeHotel: norm.hotelSelected,
      hotel_selected: norm.hotelSelected,
      includeTransport: norm.transportSelected,
      transport_selected: norm.transportSelected,
      ownVehicle: norm.ownVehicle,
      own_vehicle: norm.ownVehicle,
      prefilledFields: norm.prefilledFields,
      prefilled_fields: norm.prefilledFields,
      missingBookingFields: norm.missingFields,
      fieldSources: norm.fieldSources,
      ambiguities: norm.ambiguities,
    });
  };

  useEffect(() => {
    const latest = Array.isArray(messages) && messages.length > 0 ? messages[messages.length - 1] : null;
    if (
      latest &&
      latest.role === 'assistant' &&
      latest.isLiveTurnHandoff &&
      (latest.action === 'NAVIGATE_TO_BOOKING' || latest.status === 'NAVIGATE_TO_BOOKING') &&
      lastAutoNavMsgIdRef.current !== latest.id
    ) {
      lastAutoNavMsgIdRef.current = latest.id;
      handleBookingHandoff(latest);
    }
  }, [messages]);

  // Check if there are active user messages in the chat
  const hasUserMessage = messages.some((m) => m.role === 'user');

  return (
    <KeyboardAvoidingView
      style={[styles.container, { backgroundColor: themeColors?.background || colors.background }]}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 90 : 0}
    >
      {/* 1. Minimal Header with Hamburger Menu */}
      <Header
        title="Yatra AI"
        subtitle={t('header.brandSubtitle', 'Pilgrimage & Tourism Assistant')}
        isConnected={isConnected}
        user={user}
        onMenuPress={() => setDrawerOpen(true)}
        onOpenAuth={() => {
          Keyboard.dismiss();
          navigation.navigate('Auth');
        }}
      />

      {/* 2. Non-intrusive Offline Notice (Only shown if disconnected) */}
      {!isConnected && (
        <TouchableOpacity
          style={styles.offlineNotice}
          onPress={() => setModalVisible(true)}
          activeOpacity={0.8}
        >
          <View style={styles.offlineDot} />
          <Text style={styles.offlineNoticeText}>
            Offline or reconnecting to server... Tap to configure connection
          </Text>
        </TouchableOpacity>
      )}

      {/* 3. Main Content: Welcome Hero (if fresh) OR Conversational Messages (if active) */}
      {!hasUserMessage ? (
        <ScrollView
          style={styles.welcomeScroll}
          contentContainerStyle={[
            styles.welcomeContentContainer,
            isKeyboardVisible && { justifyContent: 'flex-start' },
          ]}
          showsVerticalScrollIndicator={false}
          keyboardDismissMode="on-drag"
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.welcomeHero}>
            <View style={styles.heroLogoWrapper}>
              <YatraLogo size={48} />
            </View>

            <View style={styles.greetingBadge}>
              <Text style={styles.greetingBadgeText}>{t('welcome.badge', '🙏 JAI MATA DI')}</Text>
            </View>

            <Text style={[styles.welcomePrompt, { textAlign }]}>{t('welcome.title', 'Where would you like to go?')}</Text>

            <Text style={[styles.welcomeSupportingText, { textAlign }]}>
              {t('welcome.subtitle', 'Your journey, thoughtfully planned. Pilgrimage guidance, multi-operator transport, live weather & shrine accommodations across Jammu & Kashmir.')}
            </Text>

            <View style={styles.suggestionsContainer}>
              <Text style={styles.suggestionsTitle}>{t('nav.yatraServices', 'SUGGESTED CONSULTATIONS')}</Text>
              <View style={[styles.suggestionsWrapper, { flexDirection: rowDirection }]}>
                {localizedQuickSuggestions.map((item, idx) => (
                  <TouchableOpacity
                    key={`hero-sugg-${idx}`}
                    style={styles.suggestionPill}
                    onPress={() => handleSend(item)}
                    activeOpacity={0.7}
                  >
                    <Text style={[styles.suggestionPillText, { textAlign }]}>{item}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          </View>
        </ScrollView>
      ) : (
        <FlatList
          ref={flatListRef}
          data={messages}
          keyExtractor={(item, idx) => item.id || `msg-${idx}`}
          renderItem={({ item }) => (
            <ChatBubble
              message={item}
              onActionPress={handleBookingHandoff}
              onNavigateToBooking={handleBookingHandoff}
              onViewFullItinerary={(payload) => {
                Keyboard.dismiss();
                navigation.navigate('Itinerary', payload);
              }}
            />
          )}
          contentContainerStyle={styles.messageList}
          onContentSizeChange={() => safeScrollToEnd(true)}
          onLayout={() => safeScrollToEnd(false)}
          keyboardDismissMode="on-drag"
          keyboardShouldPersistTaps="handled"
          ListFooterComponent={
            loading ? (
              <View style={[styles.loadingContainer, { flexDirection: rowDirection }]}>
                <ActivityIndicator size="small" color={colors.primary} />
                <Text style={styles.loadingText}>{t('chat.thinking', 'Mata Rani Sahayata... consulting Yatra AI')}</Text>
              </View>
            ) : null
          }
        />
      )}

      {/* 4. Chat Input Composer fixed at the bottom */}
      <MessageComposer
        onSend={handleSend}
        disabled={loading}
        isLoading={loading}
        suggestions={hasUserMessage && messages.length <= 4 ? localizedQuickSuggestions : []}
      />

      {/* 5. Collapsible Side Navigation Drawer */}
      <SidebarDrawer
        isOpen={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        onNewChat={handleStartNewChat}
        onSelectConversation={handleSelectConversation}
        onDeleteConversation={async (deletedId) => {
          if (sessionId === deletedId) {
            stopAndroidSpeech({ speech: Speech });
          }
          await chatManager.handleConversationDeleted(deletedId);
        }}
        onNavigate={(screen) => navigation.navigate(screen)}
        onOpenSettings={() => setModalVisible(true)}
        onOpenAppSettings={() => navigation.navigate('ApplicationSettings')}
        onOpenAuth={() => navigation.navigate('Auth')}
        onLogout={handleLogout}
        user={user}
        currentSessionId={sessionId}
        activeRoute="Assistant"
      />

      {/* 6. Connection & Settings Modal */}
      <ConnectionModal
        visible={modalVisible}
        onClose={() => setModalVisible(false)}
        onConnected={(newUrl) => {
          setBackendUrl(newUrl);
          checkHealth();
        }}
      />

      {/* 7. External AI (Groq) Disclosure & Consent Modal (AUD-015) */}
      <Modal
        visible={aiDisclosureVisible}
        transparent={true}
        animationType="fade"
        onRequestClose={() => {
          setAiDisclosureVisible(false);
          setPendingAiPromptText(null);
        }}
      >
        <View style={{ flex: 1, backgroundColor: 'rgba(20, 6, 10, 0.65)', justifyContent: 'center', padding: 18 }}>
          <View style={{ backgroundColor: '#FFFFFF', borderRadius: 16, padding: 18, borderWidth: 1.5, borderColor: '#E5D2AD' }}>
            <Text style={{ fontSize: 16, fontWeight: '800', color: colors.primary, marginBottom: 6 }}>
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
            {DEFAULT_PRIVACY_BUNDLE.ai_disclosure.user_guidance.map((line, i) => (
              <Text key={`g-${i}`} style={{ fontSize: 11.5, color: '#7F1D1D', lineHeight: 17, marginBottom: 4 }}>
                • {line}
              </Text>
            ))}
            <TouchableOpacity
              testID="android-ai-disclosure-checkbox"
              onPress={() => setAiAckChecked((v) => !v)}
              activeOpacity={0.75}
              style={{
                flexDirection: 'row',
                alignItems: 'flex-start',
                gap: 10,
                backgroundColor: '#F8F4EC',
                borderRadius: 10,
                borderWidth: 1,
                borderColor: '#E5D2AD',
                padding: 10,
                marginTop: 8,
                marginBottom: 12,
              }}
            >
              <View
                style={{
                  width: 20,
                  height: 20,
                  borderRadius: 5,
                  borderWidth: 1.5,
                  borderColor: aiAckChecked ? colors.primary : '#9C8A7A',
                  backgroundColor: aiAckChecked ? colors.primary : '#FFFFFF',
                  alignItems: 'center',
                  justifyContent: 'center',
                  marginTop: 2,
                }}
              >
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
                  setPendingAiPromptText(null);
                  setAiAckChecked(false);
                  setAiDisclosureError('');
                }}
                style={{ paddingVertical: 8, paddingHorizontal: 12, borderRadius: 8, borderWidth: 1, borderColor: '#D1D5DB' }}
              >
                <Text style={{ fontWeight: '700', color: '#374151', fontSize: 12.5 }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                testID="android-ai-disclosure-accept-btn"
                disabled={!aiAckChecked || aiDisclosureBusy}
                onPress={async () => {
                  if (aiDisclosureBusy) return;
                  setAiDisclosureError('');
                  setAiDisclosureBusy(true);
                  const activeUser = user || authUser || null;
                  let boundSid = !activeUser && typeof getMobileGuestSessionId === 'function'
                    ? await getMobileGuestSessionId().catch(() => null)
                    : null;
                  try {
                    if (!activeUser) {
                      const gs = await ensureGuestSession(boundSid);
                      if (gs?.session_id) {
                        boundSid = gs.session_id;
                      }
                      if (!boundSid) {
                        throw new Error('Unable to initialize a guest session for consent verification.');
                      }
                    }
                    const consentRes = await recordPolicyConsent({
                      ai_disclosure_accepted: true,
                      ai_disclosure_version: AI_DISCLOSURE_VERSION,
                      user_id: activeUser?.user_id || undefined,
                      session_id: !activeUser ? boundSid : undefined,
                      scope: 'external_ai_groq',
                    });
                    if (!activeUser) {
                      if (consentRes?.consent?.session_id) {
                        boundSid = consentRes.consent.session_id;
                      }
                      if (!consentRes?.consent?.ai_consent_token || !boundSid) {
                        throw new Error('Guest AI disclosure consent did not return a valid session token.');
                      }
                    }
                    const promptToDispatch = pendingAiPromptText;
                    setAiDisclosureVisible(false);
                    setPendingAiPromptText(null);
                    setAiAckChecked(false);
                    setAiDisclosureError('');
                    if (promptToDispatch) {
                      await handleSend(promptToDispatch, { bypassAiAck: true });
                    }
                  } catch (persistErr) {
                    const lang = chatManager._resolveErrorLang?.(chatLanguagePref, pendingAiPromptText || '') || 'en';
                    const fallbackCopy = {
                      hi: 'सहमति सुरक्षित नहीं हो सकी। कृपया कनेक्शन जांचें और पुनः प्रयास करें।',
                      ur: 'رضامندی محفوظ نہیں ہو سکی۔ براہ کرم اپنا کنکشن چیک کریں اور دوبارہ کوشش کریں۔',
                      pa: 'ਸਹਿਮਤੀ ਸੁਰੱਖਿਅਤ ਨਹੀਂ ਹੋ ਸਕੀ। ਕਿਰਪਾ ਕਰਕੇ ਕੁਨੈਕਸ਼ਨ ਚੈੱਕ ਕਰੋ ਅਤੇ ਦੁਬਾਰਾ ਕੋਸ਼ਿਸ਼ ਕਰੋ।',
                      as: 'সন্মতি সংৰক্ষণ কৰিব পৰা নগ’ল। অনুগ্ৰহ কৰি সংযোগ পৰীক্ষা কৰি পুনৰ চেষ্টা কৰক।',
                      ta: 'ஒப்புதலைச் சேமிக்க முடியவில்லை. இணைய இணைப்பைச் சரிபார்த்து மீண்டும் முயற்சிக்கவும்.',
                      te: 'సమ్మతిని సేవ్ చేయలేకపోయాము. దయచేసి కనెక్షన్‌ని తనిఖీ చేసి మళ్లీ ప్రయత్నించండి.',
                      en: 'Could not save AI disclosure consent. Please check your connection and retry.',
                    };
                    const msg =
                      (typeof persistErr?.detail?.message === 'string' && persistErr.detail.message.trim()) ||
                      (typeof persistErr?.message === 'string' && persistErr.message.trim() && !persistErr.message.startsWith('HTTP Error')
                        ? persistErr.message.trim()
                        : '') ||
                      fallbackCopy[lang] ||
                      fallbackCopy.en;
                    setAiDisclosureError(msg);
                  } finally {
                    setAiDisclosureBusy(false);
                  }
                }}
                style={{
                  paddingVertical: 8,
                  paddingHorizontal: 14,
                  borderRadius: 8,
                  backgroundColor: aiAckChecked && !aiDisclosureBusy ? colors.primary : '#D1D5DB',
                }}
              >
                <Text style={{ fontWeight: '800', color: '#FFFFFF', fontSize: 12.5 }}>
                  {aiDisclosureBusy ? 'Saving...' : 'Accept & Send'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background || '#F7F1EB',
  },
  offlineNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FAF2E6',
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#E9DED6',
    gap: 8,
  },
  offlineDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.warning || '#C28B42',
  },
  offlineNoticeText: {
    fontSize: 11.5,
    color: '#8A5818',
    fontWeight: '600',
  },
  welcomeScroll: {
    flex: 1,
  },
  welcomeContentContainer: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 24,
  },
  welcomeHero: {
    alignItems: 'center',
    maxWidth: 440,
    alignSelf: 'center',
    width: '100%',
  },
  heroLogoWrapper: {
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: colors.surfaceWhite,
    borderWidth: 1.5,
    borderColor: colors.borderDefault,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 18,
    marginBottom: 14,
    ...Platform.select({
      android: { elevation: 2 },
      ios: {
        shadowColor: '#54152D',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.06,
        shadowRadius: 6,
      },
    }),
  },
  greetingBadge: {
    backgroundColor: colors.softPlum,
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.borderDefault,
    marginBottom: 12,
  },
  greetingBadgeText: {
    fontSize: 10.5,
    fontWeight: '800',
    color: colors.royalPlum,
    letterSpacing: 0.8,
  },
  welcomePrompt: {
    fontSize: 24,
    fontWeight: '800',
    color: colors.textPrimary,
    textAlign: 'center',
    marginBottom: 10,
    letterSpacing: 0.2,
    lineHeight: 30,
  },
  welcomeSupportingText: {
    fontSize: 13,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 26,
    paddingHorizontal: 8,
  },
  suggestionsContainer: {
    width: '100%',
    alignItems: 'center',
  },
  suggestionsTitle: {
    fontSize: 10.5,
    fontWeight: '800',
    color: colors.champagneTaupe,
    letterSpacing: 0.8,
    marginBottom: 10,
  },
  suggestionsWrapper: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
  },
  suggestionPill: {
    backgroundColor: colors.surfaceWhite,
    borderWidth: 1,
    borderColor: colors.borderDefault,
    borderRadius: 20,
    paddingVertical: 8,
    paddingHorizontal: 14,
    ...Platform.select({
      android: { elevation: 1 },
      ios: {
        shadowColor: '#54152D',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.04,
        shadowRadius: 3,
      },
    }),
  },
  suggestionPillText: {
    fontSize: 12.5,
    color: colors.textPrimary,
    fontWeight: '600',
  },
  messageList: {
    paddingHorizontal: spacing.sm || 8,
    paddingVertical: spacing.md || 12,
  },
  loadingContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.sm || 8,
    gap: spacing.xs || 4,
  },
  loadingText: {
    fontSize: 12,
    color: colors.royalPlum,
    fontStyle: 'italic',
  },
});

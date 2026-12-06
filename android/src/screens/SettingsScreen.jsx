import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  Alert,
  ActivityIndicator,
  Platform,
  Modal,
  TextInput,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Speech from 'expo-speech';
import { colors } from '../theme/colors';
import { spacing } from '../theme/spacing';
import Header from '../components/Header';
import ConnectionModal from '../components/ConnectionModal';
import {
  SettingsIcon,
  UserIcon,
  ShieldIcon,
  GlobeIcon,
  MicIcon,
  InfoIcon,
  RefreshIcon,
  TrashIcon,
  CheckIcon,
  VolumeIcon,
  SquareIcon,
} from '../components/Icons';
import {
  getRuntimeApiUrl,
  checkBackendHealth,
  logoutUser,
  getStoredAuthToken,
  deleteUserAccount,
} from '../services/api';
import { getStoredUser, clearAllStorage, getTokenStorageStatus } from '../utils/storage';
import { ACCOUNT_DELETION_PHRASE, clearMobileConsentRecords } from '../utils/privacyConfig';
import { useLanguage } from '../i18n/LanguageContext';
import { useAuth, deriveDisplayName } from '../context/AuthContext';
import { SUPPORTED_UI_LANGUAGES, AI_CHAT_LANGUAGES, getShortLang } from '../i18n/translations';
import {
  TTS_PREVIEW_SAMPLES,
  getAndroidTtsSnapshot,
  inspectAndroidVoiceSupport,
  previewAndroidLanguageVoice,
  registerSpeechEngine,
  stopAndroidSpeech,
  subscribeAndroidTts,
} from '../utils/tts';

registerSpeechEngine(Speech);

export default function SettingsScreen({ navigation }) {
  const insets = useSafeAreaInsets();
  const {
    appLanguage,
    shortLang,
    voiceLanguage,
    chatLanguagePref,
    textAlign,
    rowDirection,
    setAppLanguage,
    setVoiceLanguage,
    setChatLanguagePref,
    t,
  } = useLanguage();
  const {
    user: authUser,
    hasToken: authHasToken,
    isHydrating: authHydrating,
    refreshAuth,
    signOut,
  } = useAuth();
  const [backendUrl, setBackendUrl] = useState('');
  const [healthStatus, setHealthStatus] = useState(null);
  const [checking, setChecking] = useState(false);
  const [modalVisible, setModalVisible] = useState(false);
  const [hasAuthToken, setHasAuthToken] = useState(Boolean(authHasToken));
  const [user, setUser] = useState(authUser || null);
  const [tokenStorageStatus, setTokenStorageStatus] = useState({
    secureStoreAvailable: null,
    storageMode: 'checking',
    isPersistent: false,
    notice: null,
  });

  useEffect(() => {
    setHasAuthToken(Boolean(authHasToken));
    setUser(authUser || null);
  }, [authHasToken, authUser]);
  const [previewLang, setPreviewLang] = useState(voiceLanguage || 'en-IN');
  const [voiceSupport, setVoiceSupport] = useState(null);
  const [ttsSnapshot, setTtsSnapshot] = useState(() => getAndroidTtsSnapshot());
  const [previewNotice, setPreviewNotice] = useState('');
  const [deleteModalVisible, setDeleteModalVisible] = useState(false);
  const [deletePhrase, setDeletePhrase] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);

  const handleConfirmDeleteAccount = async () => {
    if (deletePhrase.trim().toUpperCase() !== ACCOUNT_DELETION_PHRASE) {
      Alert.alert(
        'Confirmation Required',
        `Please type "${ACCOUNT_DELETION_PHRASE}" to permanently delete your account.`
      );
      return;
    }
    setDeletingAccount(true);
    try {
      await deleteUserAccount({
        confirmDeletion: true,
        confirmationPhrase: deletePhrase.trim(),
      });
      await clearAllStorage();
      await clearMobileConsentRecords();
      await signOut();
      setHasAuthToken(false);
      setUser(null);
      setDeleteModalVisible(false);
      setDeletePhrase('');
      Alert.alert(
        'Account Deleted',
        'Your account and personal records have been permanently deleted. Shared collaborative trips remain accessible to remaining collaborators.'
      );
      loadSettings();
    } catch (err) {
      Alert.alert(
        'Deletion Failed',
        err?.data?.detail?.message || err?.message || 'Unable to delete account right now.'
      );
    } finally {
      setDeletingAccount(false);
    }
  };
  const previewLangRef = useRef(previewLang);
  previewLangRef.current = previewLang;
  const activeInspectionReqRef = useRef(0);
  const inFlightRefreshRef = useRef(null);
  const mountedRef = useRef(true);
  const previewOwnerId = `android-settings-preview-${previewLang}`;
  const isPreviewSpeaking = Boolean(ttsSnapshot.isSpeaking && ttsSnapshot.ownerId === previewOwnerId);

  const refreshVoiceSupport = (targetLang = previewLangRef.current) => {
    const langToCheck = targetLang || 'en-IN';
    if (inFlightRefreshRef.current && inFlightRefreshRef.current.lang === langToCheck) {
      return inFlightRefreshRef.current.promise;
    }
    const reqId = ++activeInspectionReqRef.current;
    const promise = inspectAndroidVoiceSupport(langToCheck, { speech: Speech })
      .then((info) => {
        if (mountedRef.current && activeInspectionReqRef.current === reqId) {
          setVoiceSupport(info);
        }
        return info;
      })
      .finally(() => {
        if (inFlightRefreshRef.current && inFlightRefreshRef.current.reqId === reqId) {
          inFlightRefreshRef.current = null;
        }
      });
    inFlightRefreshRef.current = { lang: langToCheck, reqId, promise };
    return promise;
  };

  useEffect(() => {
    mountedRef.current = true;
    loadSettings();
    const unsubscribe = subscribeAndroidTts(setTtsSnapshot);
    const focusUnsubscribe = navigation?.addListener
      ? navigation.addListener('focus', () => {
          refreshVoiceSupport(previewLangRef.current);
          refreshAuth({ silent: Boolean(authUser) });
        })
      : null;
    const blurUnsubscribe = navigation?.addListener
      ? navigation.addListener('blur', () => {
          stopAndroidSpeech({ speech: Speech });
        })
      : null;
    return () => {
      mountedRef.current = false;
      unsubscribe();
      if (typeof focusUnsubscribe === 'function') focusUnsubscribe();
      if (typeof blurUnsubscribe === 'function') blurUnsubscribe();
      stopAndroidSpeech({ speech: Speech });
    };
  }, [navigation]);

  useEffect(() => {
    refreshVoiceSupport(previewLang);
  }, [previewLang]);

  const handleSelectLanguage = (langCode) => {
    setAppLanguage(langCode);
  };

  const handleSelectVoiceLanguage = (v) => {
    setVoiceLanguage(v);
    setPreviewLang(v);
    setPreviewNotice('');
  };

  const handlePreviewVoice = async () => {
    setPreviewNotice('');
    if (isPreviewSpeaking) {
      await stopAndroidSpeech({ speech: Speech });
      return;
    }

    const result = await previewAndroidLanguageVoice(
      previewLang,
      { ownerId: previewOwnerId },
      { speech: Speech }
    );
    if (result && !result.ok && result.reason !== 'cancelled') {
      const langMeta = SUPPORTED_UI_LANGUAGES.find((l) => l.code === previewLang);
      const label = langMeta ? `${langMeta.nativeLabel} (${langMeta.label})` : previewLang;
      if (result.reason === 'voice_unavailable') {
        const msg = t(
          'settings.ttsVoiceUnavailable',
          'No suitable {lang} voice is installed. Open Android Settings → Text-to-speech output → Preferred engine settings → Install voice data to add {lang}.',
          { lang: label }
        );
        setPreviewNotice(msg);
        Alert.alert(t('chat.ttsNoVoiceTitle', 'Language Voice Unavailable'), msg);
      } else {
        const msg = t('chat.ttsErrorBody', 'Unable to start speech synthesis on this device.');
        setPreviewNotice(msg);
        Alert.alert(t('chat.ttsErrorTitle', 'Voice Playback Notice'), msg);
      }
    }
  };

  const loadSettings = async () => {
    const url = await getRuntimeApiUrl();
    setBackendUrl(url);
    try {
      const secStatus = await getTokenStorageStatus();
      if (mountedRef.current && secStatus) {
        setTokenStorageStatus(secStatus);
      }
    } catch {
      // keep safe checking/fallback state
    }
    await refreshAuth({ silent: Boolean(authUser) });
    const token = await getStoredAuthToken();
    setHasAuthToken(!!token);
    const u = await getStoredUser();
    setUser(u || null);
    runHealthTest(url);
  };

  const runHealthTest = async (urlToTest) => {
    setChecking(true);
    try {
      const res = await checkBackendHealth(urlToTest || backendUrl);
      setHealthStatus(res);
    } catch (e) {
      setHealthStatus({ ok: false, error: e.message });
    } finally {
      setChecking(false);
    }
  };

  const handleLogout = async () => {
    Alert.alert(
      'Sign Out Devotee',
      'Are you sure you want to sign out from your Yatra AI session?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Sign Out',
          style: 'destructive',
          onPress: async () => {
            await signOut();
            setHasAuthToken(false);
            setUser(null);
            Alert.alert('Signed Out', 'You have been signed out. Returned to guest mode.');
          },
        },
      ]
    );
  };

  const handleClearCache = async () => {
    Alert.alert(
      'Clear Application Storage',
      'This will erase saved auth tokens, cached messages, and reset settings to default.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clear All Data',
          style: 'destructive',
          onPress: async () => {
            await logoutUser();
            await clearAllStorage();
            setHasAuthToken(false);
            setUser(null);
            Alert.alert('Data Cleared', 'All local cached data has been cleared.');
            loadSettings();
          },
        },
      ]
    );
  };

  return (
    <View style={styles.container}>
      <Header
        title={t('settings.title', 'Settings & System')}
        subtitle={t('settings.accountSection', 'Account, Preferences & Security')}
        showBack={true}
        onBackPress={() => navigation.navigate('Assistant')}
      />

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(insets.bottom, spacing.xxl) + 16 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {/* A & B: ACCOUNT & AUTHENTICATION */}
        <View style={styles.sectionCard}>
          <View style={[styles.sectionHeaderRow, { flexDirection: rowDirection }]}>
            <UserIcon size={18} color={colors.primary} />
            <Text style={[styles.sectionHeader, { textAlign }]}>{t('settings.accountSection', 'Account & Authentication')}</Text>
          </View>
          <Text style={[styles.sectionSubtitle, { textAlign }]}>
            {t('settings.accountDesc', 'Manage your devotee session credentials and cloud sync.')}
          </Text>

          <View style={[styles.infoRow, { flexDirection: rowDirection }]}>
            <Text style={styles.infoLabel}>{t('settings.currentStatus', 'Account Status:')}</Text>
            <Text style={styles.infoValue}>
              {authHydrating && !hasAuthToken
                ? t('common.loading', 'Restoring Session...')
                : hasAuthToken
                ? t('auth.verifiedBadge', 'Authenticated Devotee')
                : t('common.guestMode', 'Guest Mode (No Token)')}
            </Text>
          </View>

          {user && (
            <>
              <View style={[styles.infoRow, { flexDirection: rowDirection }]}>
                <Text style={styles.infoLabel}>{t('settings.profileNameLabel', 'Devotee Name:')}</Text>
                <Text style={styles.infoValue}>{deriveDisplayName(user)}</Text>
              </View>
              <View style={[styles.infoRow, { flexDirection: rowDirection }]}>
                <Text style={styles.infoLabel}>{t('auth.emailLabel', 'Registered User:')}</Text>
                <Text style={styles.infoValue}>{user.email || user.name || 'Devotee'}</Text>
              </View>
            </>
          )}

          {authHydrating && !user ? (
            <ActivityIndicator size="small" color={colors.primary} style={{ marginVertical: 10 }} />
          ) : hasAuthToken ? (
            <View>
              <TouchableOpacity style={styles.logoutBtn} onPress={handleLogout} activeOpacity={0.8}>
                <Text style={styles.logoutBtnText}>{t('common.signOut', 'Sign Out Devotee')}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                testID="android-settings-delete-account-btn"
                style={styles.dangerBtn}
                onPress={() => {
                  setDeletePhrase('');
                  setDeleteModalVisible(true);
                }}
                activeOpacity={0.8}
              >
                <TrashIcon size={14} color="#C0392B" />
                <Text style={styles.dangerBtnText}>Delete Account &amp; Data</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <TouchableOpacity
              style={styles.authActionBtn}
              onPress={() => navigation.navigate('Auth')}
              activeOpacity={0.8}
            >
              <Text style={styles.authActionBtnText}>{t('common.signInRegister', 'Sign In with Email OTP')}</Text>
            </TouchableOpacity>
          )}
        </View>

        {/* C & D: PREFERENCES */}
        <View style={styles.sectionCard}>
          <View style={[styles.sectionHeaderRow, { flexDirection: rowDirection }]}>
            <GlobeIcon size={18} color={colors.primary} />
            <Text style={[styles.sectionHeader, { textAlign }]}>{t('settings.languageSection', 'Language & Display')}</Text>
          </View>
          <Text style={[styles.sectionSubtitle, { textAlign }]}>
            {t('settings.languageDesc', 'Interface presentation and regional settings.')}
          </Text>

          <View style={styles.preferenceRow}>
            <Text style={[styles.infoLabel, { textAlign }]}>{t('settings.appLanguageLabel', 'App Language:')}</Text>
            <View style={[styles.pillRow, { flexDirection: rowDirection }]}>
              {SUPPORTED_UI_LANGUAGES.map((lang) => (
                <TouchableOpacity
                  key={lang.code}
                  style={[styles.smallPill, appLanguage === lang.code && styles.smallPillActive]}
                  onPress={() => handleSelectLanguage(lang.code)}
                >
                  <Text
                    style={[styles.smallPillText, appLanguage === lang.code && styles.smallPillTextActive]}
                  >
                    {lang.nativeLabel}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          <View style={[styles.preferenceRow, { marginTop: spacing.sm }]}>
            <Text style={[styles.infoLabel, { textAlign }]}>{t('settings.aiChatLanguageLabel', 'AI Conversation Language:')}</Text>
            <View style={[styles.pillRow, { flexDirection: rowDirection }]}>
              {AI_CHAT_LANGUAGES.map((lang) => (
                <TouchableOpacity
                  key={lang.code}
                  style={[styles.smallPill, chatLanguagePref === lang.code && styles.smallPillActive]}
                  onPress={() => setChatLanguagePref(lang.code)}
                >
                  <Text
                    style={[styles.smallPillText, chatLanguagePref === lang.code && styles.smallPillTextActive]}
                  >
                    {lang.nativeLabel}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
            <Text style={[styles.sectionSubtitle, { marginTop: 4, marginBottom: 0, textAlign }]}>
              {t('settings.aiChatLanguageHelp', 'Auto-Detect matches your typed or spoken language independently of UI language.')}
            </Text>
          </View>

          <View style={[styles.infoRow, { marginTop: spacing.sm, flexDirection: rowDirection }]}>
            <Text style={styles.infoLabel}>{t('settings.visualThemeLabel', 'Visual Theme:')}</Text>
            <Text style={styles.infoValue}>Sacred Burgundy & Warm Ivory</Text>
          </View>
        </View>

        {/* E: VOICE SETTINGS */}
        <View style={styles.sectionCard}>
          <View style={[styles.sectionHeaderRow, { flexDirection: rowDirection }]}>
            <MicIcon size={18} color={colors.primary} />
            <Text style={[styles.sectionHeader, { textAlign }]}>{t('settings.voiceSection', 'Voice Input Settings')}</Text>
          </View>
          <Text style={[styles.sectionSubtitle, { textAlign }]}>
            {t('settings.voiceDefaultLang', 'Speech typing configuration and platform audio capabilities.')}
          </Text>

          <View style={styles.preferenceRow}>
            <Text style={[styles.infoLabel, { textAlign }]}>{t('chat.voiceLangLabel', 'Voice Language:')}</Text>
            <View style={[styles.pillRow, { flexDirection: rowDirection }]}>
              {SUPPORTED_UI_LANGUAGES.map((lang) => (
                <TouchableOpacity
                  key={lang.code}
                  style={[styles.smallPill, voiceLanguage === lang.code && styles.smallPillActive]}
                  onPress={() => handleSelectVoiceLanguage(lang.code)}
                >
                  <Text
                    style={[styles.smallPillText, voiceLanguage === lang.code && styles.smallPillTextActive]}
                  >
                    {lang.nativeLabel} ({lang.code})
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          <View style={styles.platformNoticeBox}>
            <Text style={[styles.platformNoticeText, { textAlign }]}>
              {t('settings.voiceDescAndroid', 'Platform Speech Engine: In Expo Go, voice input is powered by your Android system keyboard (Gboard / Samsung Voice Typing) with offline language packs.')}
            </Text>
          </View>

          <View style={styles.previewBox}>
            <Text style={[styles.infoLabel, { textAlign, marginBottom: 6 }]}>
              {t('settings.ttsPreviewTitle', 'Voice Playback Preview')}
            </Text>
            <View style={[styles.pillRow, { flexDirection: rowDirection }]}>
              {SUPPORTED_UI_LANGUAGES.map((lang) => (
                <TouchableOpacity
                  key={`preview-${lang.code}`}
                  style={[styles.smallPill, previewLang === lang.code && styles.smallPillActive]}
                  onPress={() => {
                    stopAndroidSpeech({ speech: Speech });
                    setPreviewLang(lang.code);
                    setPreviewNotice('');
                  }}
                >
                  <Text
                    style={[styles.smallPillText, previewLang === lang.code && styles.smallPillTextActive]}
                  >
                    {lang.nativeLabel} ({lang.code})
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
            <Text
              style={[
                styles.previewSampleText,
                { textAlign: getShortLang(previewLang) === 'ur' ? 'right' : 'left' },
              ]}
            >
              {TTS_PREVIEW_SAMPLES[previewLang] || TTS_PREVIEW_SAMPLES['en-IN']}
            </Text>
            <TouchableOpacity
              style={[styles.previewActionBtn, isPreviewSpeaking && styles.previewActionBtnStop]}
              onPress={handlePreviewVoice}
              activeOpacity={0.8}
            >
              {isPreviewSpeaking ? (
                <SquareIcon size={13} color="#FFFFFF" />
              ) : (
                <VolumeIcon size={14} color="#FFFFFF" />
              )}
              <Text style={styles.previewActionText}>
                {isPreviewSpeaking
                  ? t('settings.ttsStopPreviewBtn', 'Stop Preview')
                  : t('settings.ttsPreviewBtn', 'Preview Voice')}
              </Text>
            </TouchableOpacity>
            {voiceSupport && voiceSupport.available && voiceSupport.selectedVoice && (
              <Text style={[styles.previewStatusOk, { textAlign }]}>
                {t('settings.ttsMatchedVoice', 'Installed voice: {name} ({locale})', {
                  name: voiceSupport.selectedVoice.name,
                  locale: voiceSupport.selectedVoice.language,
                })}
              </Text>
            )}
            {voiceSupport && !voiceSupport.available && (
              <Text style={[styles.previewStatusMissing, { textAlign }]}>
                {t(
                  'settings.ttsVoiceUnavailable',
                  'No suitable {lang} voice is installed. Open Android Settings → Text-to-speech output → Preferred engine settings → Install voice data to add {lang}.',
                  {
                    lang:
                      SUPPORTED_UI_LANGUAGES.find((l) => l.code === previewLang)?.nativeLabel || previewLang,
                  }
                )}
              </Text>
            )}
            {Boolean(previewNotice) && (
              <Text style={[styles.previewStatusMissing, { textAlign }]}>{previewNotice}</Text>
            )}
          </View>
        </View>

        {/* F: BACKEND CONNECTIVITY */}
        <View style={styles.sectionCard}>
          <View style={styles.sectionHeaderRow}>
            <SettingsIcon size={18} color={colors.primary} />
            <Text style={styles.sectionHeader}>Backend Connectivity</Text>
          </View>
          <Text style={styles.sectionSubtitle}>
            FastAPI endpoint configuration and live health monitoring.
          </Text>

          <View style={styles.urlBox}>
            <Text style={styles.urlLabel}>ACTIVE BACKEND URL:</Text>
            <Text style={styles.urlValue} numberOfLines={1}>
              {backendUrl || 'Loading...'}
            </Text>
          </View>

          <View style={styles.statusRow}>
            <View
              style={[
                styles.statusPill,
                healthStatus?.ok ? styles.statusPillSuccess : styles.statusPillError,
              ]}
            >
              <Text
                style={[
                  styles.statusPillText,
                  healthStatus?.ok ? styles.statusTextSuccess : styles.statusTextError,
                ]}
              >
                {healthStatus?.ok
                  ? `ONLINE (${healthStatus.latencyMs}ms)`
                  : 'OFFLINE / UNREACHABLE'}
              </Text>
            </View>

            <TouchableOpacity
              style={styles.checkBtn}
              onPress={() => runHealthTest(backendUrl)}
              disabled={checking}
              activeOpacity={0.7}
            >
              {checking ? (
                <ActivityIndicator size="small" color={colors.primary} />
              ) : (
                <View style={styles.btnInnerRow}>
                  <RefreshIcon size={12} color={colors.primary} />
                  <Text style={styles.checkBtnText}>Ping</Text>
                </View>
              )}
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            style={styles.configureBtn}
            onPress={() => setModalVisible(true)}
            activeOpacity={0.8}
          >
            <Text style={styles.configureBtnText}>Configure Backend & Tunnel</Text>
          </TouchableOpacity>
        </View>

        {/* G: PRIVACY & DATA MANAGEMENT */}
        <View style={styles.sectionCard}>
          <View style={styles.sectionHeaderRow}>
            <ShieldIcon size={18} color={colors.primary} />
            <Text style={styles.sectionHeader}>Privacy & Storage</Text>
          </View>
          <Text style={styles.sectionSubtitle}>
            Device keystore encryption and local storage isolation.
          </Text>

          <View style={styles.infoRow}>
            <Text style={styles.infoLabel}>Token Storage:</Text>
            <Text style={styles.infoValue}>
              {tokenStorageStatus.secureStoreAvailable === true
                ? 'Expo.SecureStore (Encrypted)'
                : tokenStorageStatus.secureStoreAvailable === false
                ? 'Memory-Only Session (SecureStore Unavailable)'
                : 'Checking Device Keystore...'}
            </Text>
          </View>
          {tokenStorageStatus.secureStoreAvailable === false && (
            <View style={{ backgroundColor: '#FFF7ED', borderColor: '#FDBA74', borderWidth: 1, borderRadius: 8, padding: 10, marginBottom: 10 }}>
              <Text style={{ fontSize: 12, color: '#9A3412', lineHeight: 17 }}>
                {tokenStorageStatus.notice ||
                  'Encrypted SecureStore is unavailable on this device. Your authentication token is kept in memory only and will not be saved to unencrypted AsyncStorage.'}
              </Text>
            </View>
          )}
          <View style={styles.infoRow}>
            <Text style={styles.infoLabel}>Host Policy:</Text>
            <Text style={styles.infoValue}>10.0.2.2 / *.trycloudflare.com</Text>
          </View>

          <TouchableOpacity
            testID="android-settings-privacy-policy-btn"
            style={[styles.configureBtn, { marginBottom: 4 }]}
            onPress={() => navigation.navigate('PrivacyPolicy')}
            activeOpacity={0.8}
          >
            <Text style={styles.configureBtnText}>Privacy Policy, Terms &amp; Grievance Desk</Text>
          </TouchableOpacity>

          <TouchableOpacity style={styles.dangerBtn} onPress={handleClearCache} activeOpacity={0.8}>
            <TrashIcon size={14} color="#C0392B" />
            <Text style={styles.dangerBtnText}>{t('settings.clearCache', 'Clear Storage & Reset Tokens')}</Text>
          </TouchableOpacity>

          <Modal
            visible={deleteModalVisible}
            transparent={true}
            animationType="fade"
            onRequestClose={() => !deletingAccount && setDeleteModalVisible(false)}
          >
            <View style={{ flex: 1, backgroundColor: 'rgba(20, 6, 10, 0.65)', justifyContent: 'center', padding: 20 }}>
              <View style={{ backgroundColor: '#FFFFFF', borderRadius: 16, padding: 18, borderWidth: 1.5, borderColor: '#FCA5A5' }}>
                <Text style={{ fontSize: 16, fontWeight: '800', color: '#991B1B', marginBottom: 8 }}>
                  Permanent Account Deletion
                </Text>
                <Text style={{ fontSize: 12.5, color: '#4A3B32', lineHeight: 18, marginBottom: 10 }}>
                  This permanently removes your account, active sessions, saved conversations, private saved itineraries, and simulated booking records. Remaining collaborators keep shared itinerary access with your personal attribution removed.
                </Text>
                <Text style={{ fontSize: 12, fontWeight: '700', color: '#7F1D1D', marginBottom: 6 }}>
                  Type "{ACCOUNT_DELETION_PHRASE}" to confirm:
                </Text>
                <TextInput
                  testID="android-settings-delete-phrase-input"
                  value={deletePhrase}
                  onChangeText={setDeletePhrase}
                  placeholder={ACCOUNT_DELETION_PHRASE}
                  autoCapitalize="characters"
                  style={{
                    borderWidth: 1,
                    borderColor: '#FCA5A5',
                    borderRadius: 8,
                    paddingHorizontal: 10,
                    paddingVertical: 8,
                    fontSize: 13,
                    marginBottom: 12,
                  }}
                />
                <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 10 }}>
                  <TouchableOpacity
                    disabled={deletingAccount}
                    onPress={() => setDeleteModalVisible(false)}
                    style={{ paddingVertical: 8, paddingHorizontal: 12, borderRadius: 8, borderWidth: 1, borderColor: '#D1D5DB' }}
                  >
                    <Text style={{ fontWeight: '700', color: '#374151', fontSize: 12.5 }}>Cancel</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    testID="android-settings-confirm-delete-btn"
                    disabled={deletingAccount}
                    onPress={handleConfirmDeleteAccount}
                    style={{ paddingVertical: 8, paddingHorizontal: 14, borderRadius: 8, backgroundColor: '#B91C1C' }}
                  >
                    <Text style={{ fontWeight: '800', color: '#FFFFFF', fontSize: 12.5 }}>
                      {deletingAccount ? 'Deleting...' : 'Permanently Delete'}
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          </Modal>
        </View>

        {/* H: ABOUT YATRA AI */}
        <View style={styles.sectionCard}>
          <View style={[styles.sectionHeaderRow, { flexDirection: rowDirection }]}>
            <InfoIcon size={18} color={colors.primary} />
            <Text style={[styles.sectionHeader, { textAlign }]}>{t('settings.aboutSection', 'About Yatra AI')}</Text>
          </View>

          <View style={styles.infoRow}>
            <Text style={styles.infoLabel}>Application:</Text>
            <Text style={styles.infoValue}>Yatra AI — Maa Vaishno Devi Edition</Text>
          </View>
          <View style={styles.infoRow}>
            <Text style={styles.infoLabel}>Version:</Text>
            <Text style={styles.infoValue}>1.0.0 (Phase 16.1 UI/UX Refinement)</Text>
          </View>
          <View style={styles.infoRow}>
            <Text style={styles.infoLabel}>Client Engine:</Text>
            <Text style={styles.infoValue}>React Native 0.88.1 / Expo SDK 58</Text>
          </View>
          <View style={styles.infoRow}>
            <Text style={styles.infoLabel}>AI LLM:</Text>
            <Text style={styles.infoValue}>Groq / LLaMA / LangChain Agent</Text>
          </View>
          <View style={styles.infoRow}>
            <Text style={styles.infoLabel}>Project Nature:</Text>
            <Text style={styles.infoValue}>Minor Project • Academic Development</Text>
          </View>
        </View>

        <View style={styles.footerNotice}>
          <Text style={styles.footerNoticeText}>
            Yatra AI — Dedicated to Devotees of Shri Mata Vaishno Devi{'\n'}
            Official parchi bookings must be confirmed via maavaishnodevi.org.
          </Text>
        </View>
      </ScrollView>

      <ConnectionModal
        visible={modalVisible}
        onClose={() => setModalVisible(false)}
        onConnected={(newUrl) => {
          setBackendUrl(newUrl);
          runHealthTest(newUrl);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  scrollContent: {
    padding: spacing.md,
    gap: spacing.md,
    paddingBottom: spacing.xxl,
  },
  sectionCard: {
    backgroundColor: colors.surface,
    borderRadius: spacing.radiusMd,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderLight,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 4,
  },
  sectionHeader: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.primary,
  },
  sectionSubtitle: {
    fontSize: 11.5,
    color: colors.textSecondary,
    marginBottom: spacing.md,
  },
  urlBox: {
    backgroundColor: colors.surfaceSecondary,
    padding: spacing.sm,
    borderRadius: spacing.radiusSm,
    borderLeftWidth: 3,
    borderLeftColor: colors.primary,
    marginBottom: spacing.sm,
  },
  urlLabel: {
    fontSize: 9.5,
    fontWeight: '700',
    color: colors.textSecondary,
    letterSpacing: 0.5,
  },
  urlValue: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.primary,
    marginTop: 2,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  statusPill: {
    flex: 1,
    paddingVertical: 6,
    paddingHorizontal: spacing.sm,
    borderRadius: spacing.radiusSm,
    alignItems: 'center',
  },
  statusPillSuccess: {
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#10B981',
  },
  statusPillError: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#EF4444',
  },
  statusPillText: {
    fontSize: 11,
    fontWeight: '700',
  },
  statusTextSuccess: {
    color: '#065F46',
  },
  statusTextError: {
    color: '#991B1B',
  },
  checkBtn: {
    paddingVertical: 6,
    paddingHorizontal: spacing.md,
    borderRadius: spacing.radiusSm,
    backgroundColor: colors.goldSubtle,
    borderWidth: 1,
    borderColor: colors.goldBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnInnerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  checkBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primary,
  },
  configureBtn: {
    backgroundColor: colors.primary,
    paddingVertical: 10,
    borderRadius: spacing.radiusSm,
    alignItems: 'center',
  },
  configureBtnText: {
    color: colors.goldLight,
    fontSize: 12.5,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 5,
    borderBottomWidth: 0.5,
    borderBottomColor: colors.borderLight,
  },
  infoLabel: {
    fontSize: 12,
    color: colors.textSecondary,
  },
  infoValue: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  preferenceRow: {
    marginVertical: 4,
  },
  pillRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 6,
  },
  smallPill: {
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: 12,
    backgroundColor: colors.bgSubtle,
    borderWidth: 1,
    borderColor: colors.goldBorder,
  },
  smallPillActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  smallPillText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  smallPillTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  platformNoticeBox: {
    backgroundColor: colors.bgSubtle,
    borderWidth: 1,
    borderColor: colors.goldBorder,
    borderRadius: spacing.radiusSm,
    padding: spacing.sm,
    marginTop: spacing.sm,
  },
  platformNoticeText: {
    fontSize: 10.5,
    color: colors.textSecondary,
    lineHeight: 15,
  },
  previewBox: {
    backgroundColor: '#FDFBF7',
    borderWidth: 1,
    borderColor: colors.goldBorder,
    borderRadius: spacing.radiusSm,
    padding: spacing.sm,
    marginTop: spacing.sm,
  },
  previewSampleText: {
    fontSize: 11.5,
    color: colors.textPrimary,
    lineHeight: 17,
    marginTop: spacing.xs,
    marginBottom: spacing.xs,
  },
  previewActionBtn: {
    backgroundColor: colors.primary,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: spacing.radiusSm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    marginTop: 4,
  },
  previewActionBtnStop: {
    backgroundColor: '#991B1B',
  },
  previewActionText: {
    color: '#FFFFFF',
    fontSize: 11.5,
    fontWeight: '700',
  },
  previewStatusOk: {
    fontSize: 10.5,
    color: '#15803D',
    fontWeight: '600',
    marginTop: 6,
    lineHeight: 14,
  },
  previewStatusMissing: {
    fontSize: 10.5,
    color: '#991B1B',
    fontWeight: '600',
    marginTop: 6,
    lineHeight: 15,
  },
  authActionBtn: {
    backgroundColor: colors.primary,
    paddingVertical: 10,
    borderRadius: spacing.radiusSm,
    alignItems: 'center',
    marginTop: spacing.md,
  },
  authActionBtnText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '700',
  },
  logoutBtn: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: '#C0392B',
    paddingVertical: 8,
    borderRadius: spacing.radiusSm,
    alignItems: 'center',
    marginTop: spacing.md,
  },
  logoutBtnText: {
    color: '#C0392B',
    fontSize: 12,
    fontWeight: '700',
  },
  dangerBtn: {
    backgroundColor: '#FFF0F0',
    borderWidth: 1,
    borderColor: '#C0392B',
    paddingVertical: 10,
    borderRadius: spacing.radiusSm,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: spacing.md,
    flexDirection: 'row',
    gap: 6,
  },
  dangerBtnText: {
    color: '#C0392B',
    fontSize: 12,
    fontWeight: '700',
  },
  footerNotice: {
    paddingVertical: spacing.md,
    alignItems: 'center',
  },
  footerNoticeText: {
    fontSize: 10.5,
    color: colors.textMuted,
    textAlign: 'center',
    lineHeight: 15,
  },
});

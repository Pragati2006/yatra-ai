import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
} from 'react-native';
import * as Speech from 'expo-speech';
import { colors, spacing, typography } from '../theme/colors';
import Header from '../components/Header';
import { SlidersIcon, GlobeIcon, VolumeIcon, SquareIcon } from '../components/Icons';
import { useLanguage } from '../i18n/LanguageContext';
import { SUPPORTED_UI_LANGUAGES, AI_CHAT_LANGUAGES, getShortLang } from '../i18n/translations';
import {
  SPEECH_SPEED_OPTIONS,
  TTS_PREVIEW_SAMPLES,
  getAndroidTtsSnapshot,
  inspectAndroidVoiceSupport,
  previewAndroidLanguageVoice,
  registerSpeechEngine,
  stopAndroidSpeech,
  subscribeAndroidTts,
} from '../utils/tts';

registerSpeechEngine(Speech);

export default function ApplicationSettingsScreen({ navigation }) {
  const {
    appLanguage,
    setAppLanguage,
    voiceLanguage,
    setVoiceLanguage,
    chatLanguagePref,
    setChatLanguagePref,
    speechSpeed,
    setSpeechSpeed,
    appearanceTheme,
    setAppearanceTheme,
    themeColors,
    resetAppPreferences,
    t,
    textAlign,
    rowDirection,
  } = useLanguage();

  const [previewLang, setPreviewLang] = useState(voiceLanguage || 'en-IN');
  const [voiceSupport, setVoiceSupport] = useState(null);
  const [ttsSnapshot, setTtsSnapshot] = useState(() => getAndroidTtsSnapshot());
  const [statusMsg, setStatusMsg] = useState('');
  const previewOwnerId = `app-settings-preview-${previewLang}`;
  const isPreviewSpeaking = Boolean(ttsSnapshot.isSpeaking && ttsSnapshot.ownerId === previewOwnerId);

  useEffect(() => {
    const unsub = subscribeAndroidTts((next) => setTtsSnapshot(next));
    return () => {
      unsub();
      if (String(getAndroidTtsSnapshot().ownerId || '').startsWith('app-settings-preview-')) {
        stopAndroidSpeech({ speech: Speech });
      }
    };
  }, []);

  useEffect(() => {
    let active = true;
    inspectAndroidVoiceSupport(previewLang, { speech: Speech }).then((res) => {
      if (active) setVoiceSupport(res);
    });
    return () => {
      active = false;
    };
  }, [previewLang]);

  const handlePreviewVoice = async () => {
    if (isPreviewSpeaking) {
      await stopAndroidSpeech({ speech: Speech });
      return;
    }
    await previewAndroidLanguageVoice(
      previewLang,
      { ownerId: previewOwnerId, speechSpeed },
      { speech: Speech }
    );
  };

  const handleReset = () => {
    stopAndroidSpeech({ speech: Speech });
    resetAppPreferences();
    setPreviewLang('en-IN');
    setStatusMsg(t('appSettings.resetDone', 'Application preferences reset to defaults.'));
  };

  const speedLabels = {
    slow: t('appSettings.speechSpeedSlow', 'Slow (0.75x)'),
    calm: t('appSettings.speechSpeedCalm', 'Calm (0.9x)'),
    normal: t('appSettings.speechSpeedNormal', 'Normal (1.0x)'),
    brisk: t('appSettings.speechSpeedBrisk', 'Brisk (1.15x)'),
    fast: t('appSettings.speechSpeedFast', 'Fast (1.25x)'),
  };

  const themeOptions = [
    { id: 'classic', label: t('appSettings.themeClassic', 'Warm Ivory (Classic)') },
    { id: 'soft-cream', label: t('appSettings.themeSoftCream', 'Soft Cream (High Contrast)') },
    { id: 'twilight-sand', label: t('appSettings.themeTwilightSand', 'Warm Sandstone') },
  ];

  return (
    <View style={[styles.container, { backgroundColor: themeColors?.background || colors.background }]}>
      <Header
        title={t('appSettings.title', 'Application Settings')}
        subtitle={t('appSettings.subtitle', 'Customize app language, AI reply language, voice narration speed, and visual theme.')}
        showBack={true}
        onBackPress={() => navigation.goBack()}
      />

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {Boolean(statusMsg) && (
          <View style={styles.statusBanner}>
            <Text style={[styles.statusBannerText, { textAlign }]}>{statusMsg}</Text>
          </View>
        )}

        {/* Language & AI Control */}
        <View style={[styles.sectionCard, { backgroundColor: themeColors?.surface || colors.surface }]}>
          <View style={[styles.sectionHeaderRow, { flexDirection: rowDirection }]}>
            <GlobeIcon size={18} color={colors.primary} />
            <Text style={[styles.sectionHeader, { textAlign }]}>
              {t('appSettings.languageCard', 'Language & AI Control')}
            </Text>
          </View>

          <Text style={[styles.fieldLabel, { textAlign }]}>
            {t('settings.appLanguageLabel', 'App Language:')}
          </Text>
          <View style={[styles.pillRow, { flexDirection: rowDirection }]}>
            {SUPPORTED_UI_LANGUAGES.map((lang) => (
              <TouchableOpacity
                key={lang.code}
                style={[styles.pill, appLanguage === lang.code && styles.pillActive]}
                onPress={() => setAppLanguage(lang.code)}
              >
                <Text style={[styles.pillText, appLanguage === lang.code && styles.pillTextActive]}>
                  {lang.nativeLabel}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          <Text style={[styles.fieldLabel, { textAlign, marginTop: 12 }]}>
            {t('settings.aiChatLanguageLabel', 'AI Conversation Language:')}
          </Text>
          <View style={[styles.pillRow, { flexDirection: rowDirection }]}>
            {AI_CHAT_LANGUAGES.map((lang) => (
              <TouchableOpacity
                key={lang.code}
                style={[styles.pill, chatLanguagePref === lang.code && styles.pillActive]}
                onPress={() => setChatLanguagePref(lang.code)}
              >
                <Text style={[styles.pillText, chatLanguagePref === lang.code && styles.pillTextActive]}>
                  {lang.nativeLabel}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
          <Text style={[styles.helperText, { textAlign }]}>
            {t('settings.aiChatLanguageHelp', 'Auto-Detect matches your typed or spoken language independently of UI language.')}
          </Text>
        </View>

        {/* Voice Narration & Speech Speed */}
        <View style={[styles.sectionCard, { backgroundColor: themeColors?.surface || colors.surface }]}>
          <View style={[styles.sectionHeaderRow, { flexDirection: rowDirection }]}>
            <VolumeIcon size={18} color={colors.primary} />
            <Text style={[styles.sectionHeader, { textAlign }]}>
              {t('appSettings.speechCard', 'Voice & Speech Speed')}
            </Text>
          </View>

          <Text style={[styles.fieldLabel, { textAlign }]}>
            {t('chat.voiceLangLabel', 'Voice Language:')}
          </Text>
          <View style={[styles.pillRow, { flexDirection: rowDirection }]}>
            {SUPPORTED_UI_LANGUAGES.map((lang) => (
              <TouchableOpacity
                key={lang.code}
                style={[styles.pill, voiceLanguage === lang.code && styles.pillActive]}
                onPress={() => {
                  setVoiceLanguage(lang.code);
                  setPreviewLang(lang.code);
                }}
              >
                <Text style={[styles.pillText, voiceLanguage === lang.code && styles.pillTextActive]}>
                  {lang.nativeLabel} ({lang.code})
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          <Text style={[styles.fieldLabel, { textAlign, marginTop: 12 }]}>
            {t('appSettings.speechSpeedLabel', 'Speech Narration Speed')}
          </Text>
          <View style={[styles.pillRow, { flexDirection: rowDirection }]}>
            {SPEECH_SPEED_OPTIONS.map((opt) => {
              const active = Number(speechSpeed) === opt.value;
              return (
                <TouchableOpacity
                  key={opt.id}
                  style={[styles.pill, active && styles.pillActive]}
                  onPress={() => setSpeechSpeed(opt.value)}
                >
                  <Text style={[styles.pillText, active && styles.pillTextActive]}>
                    {speedLabels[opt.id] || opt.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
          <Text style={[styles.helperText, { textAlign }]}>
            {t('appSettings.speechSpeedHelp', 'Adjusts expo-speech playback rate across English, Hindi, Urdu, and Punjabi narration.')}
          </Text>

          <View style={styles.previewBox}>
            <Text style={[styles.fieldLabel, { textAlign }]}>
              {t('settings.ttsPreviewTitle', 'Voice Playback Preview')}
            </Text>
            <Text style={[styles.previewText, { textAlign: getShortLang(previewLang) === 'ur' ? 'right' : 'left' }]}>
              {TTS_PREVIEW_SAMPLES[previewLang] || TTS_PREVIEW_SAMPLES['en-IN']}
            </Text>
            <TouchableOpacity
              style={[styles.previewBtn, isPreviewSpeaking && styles.previewBtnStop]}
              onPress={handlePreviewVoice}
              activeOpacity={0.8}
            >
              {isPreviewSpeaking ? <SquareIcon size={13} color="#FFFFFF" /> : <VolumeIcon size={14} color="#FFFFFF" />}
              <Text style={styles.previewBtnText}>
                {isPreviewSpeaking
                  ? t('settings.ttsStopPreviewBtn', 'Stop Preview')
                  : t('settings.ttsPreviewBtn', 'Preview Voice')}
              </Text>
            </TouchableOpacity>
            {voiceSupport && voiceSupport.available && voiceSupport.selectedVoice && (
              <Text style={[styles.voiceOkText, { textAlign }]}>
                {voiceSupport.selectedVoice.name} ({voiceSupport.selectedVoice.language})
              </Text>
            )}
          </View>
        </View>

        {/* Appearance & Theme */}
        <View style={[styles.sectionCard, { backgroundColor: themeColors?.surface || colors.surface }]}>
          <View style={[styles.sectionHeaderRow, { flexDirection: rowDirection }]}>
            <SlidersIcon size={18} color={colors.primary} />
            <Text style={[styles.sectionHeader, { textAlign }]}>
              {t('appSettings.appearanceCard', 'Appearance & Theme')}
            </Text>
          </View>
          <View style={[styles.pillRow, { flexDirection: rowDirection }]}>
            {themeOptions.map((opt) => {
              const active = appearanceTheme === opt.id;
              return (
                <TouchableOpacity
                  key={opt.id}
                  style={[styles.pill, active && styles.pillActive]}
                  onPress={() => setAppearanceTheme(opt.id)}
                >
                  <Text style={[styles.pillText, active && styles.pillTextActive]}>
                    {opt.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        {/* Scope Notice & Reset */}
        <Text style={[styles.scopeText, { textAlign }]}>
          {t('appSettings.scopeNote', 'Application settings stay completely separate from server connection & tunnel configuration.')}
        </Text>

        <TouchableOpacity style={styles.resetBtn} onPress={handleReset} activeOpacity={0.8}>
          <Text style={styles.resetBtnText}>
            {t('appSettings.resetBtn', 'Reset Application Preferences')}
          </Text>
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scrollContent: { padding: spacing?.md || 16, paddingBottom: 40 },
  statusBanner: {
    backgroundColor: '#F0FDF4',
    borderColor: '#16A34A',
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
    marginBottom: 12,
  },
  statusBannerText: { color: '#15803D', fontWeight: '600', fontSize: 13 },
  sectionCard: {
    borderRadius: 14,
    padding: 16,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: colors.borderDefault || '#E9DED6',
  },
  sectionHeaderRow: { alignItems: 'center', gap: 8, marginBottom: 10 },
  sectionHeader: { fontSize: 16, fontWeight: '800', color: colors.primary },
  fieldLabel: { fontSize: 13, fontWeight: '700', color: colors.textPrimary, marginBottom: 6 },
  helperText: { fontSize: 12, color: colors.textSecondary, marginTop: 6 },
  pillRow: { flexWrap: 'wrap', gap: 8 },
  pill: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.borderDefault || '#E9DED6',
    backgroundColor: '#FFFFFF',
  },
  pillActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  pillText: { fontSize: 12, fontWeight: '700', color: colors.textPrimary },
  pillTextActive: { color: '#FFFFFF' },
  previewBox: {
    marginTop: 14,
    padding: 12,
    borderRadius: 10,
    backgroundColor: colors.secondaryBackground || '#F2EAE4',
    borderWidth: 1,
    borderColor: colors.borderDefault || '#E9DED6',
  },
  previewText: { fontSize: 13, color: colors.textPrimary, lineHeight: 19, marginBottom: 10 },
  previewBtn: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.primary,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
  },
  previewBtnStop: { backgroundColor: '#991B1B' },
  previewBtnText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
  voiceOkText: { marginTop: 6, fontSize: 11, color: '#15803D', fontWeight: '600' },
  scopeText: { fontSize: 12, color: colors.textSecondary, marginBottom: 10 },
  resetBtn: {
    alignItems: 'center',
    paddingVertical: 11,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.borderDefault || '#E9DED6',
    backgroundColor: '#FFFFFF',
  },
  resetBtnText: { color: colors.primary, fontSize: 13, fontWeight: '700' },
});


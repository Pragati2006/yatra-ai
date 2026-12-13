import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  SUPPORTED_UI_LANGUAGES,
  AI_CHAT_LANGUAGES,
  normalizeUiLangCode,
  getShortLang,
  createTranslator,
} from './translations';

export const STORAGE_KEYS = {
  APP_LANG: 'yatra_app_lang',
  VOICE_LANG: 'yatra_voice_lang',
  CHAT_LANG: 'yatra_chat_lang',
  SPEECH_SPEED: 'yatra_speech_speed',
  APPEARANCE_THEME: 'yatra_appearance_theme',
};

export const APPEARANCE_THEMES = ['classic', 'soft-cream', 'twilight-sand'];

export const ANDROID_THEME_PALETTES = {
  classic: {
    background: '#F7F1EB',
    surface: '#FFFCF9',
    secondaryBackground: '#F2EAE4',
    textPrimary: '#30272A',
    primary: '#54152D',
  },
  'soft-cream': {
    background: '#FFFFFF',
    surface: '#FAF6F0',
    secondaryBackground: '#F3ECE4',
    textPrimary: '#211A1D',
    primary: '#4A1026',
  },
  'twilight-sand': {
    background: '#F3ECE4',
    surface: '#FCF8F3',
    secondaryBackground: '#EAE0D5',
    textPrimary: '#2A2023',
    primary: '#54152D',
  },
};

function normalizeSpeechSpeedPref(raw) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return 1.0;
  return Math.min(1.25, Math.max(0.75, Number(n.toFixed(2))));
}

function normalizeThemePref(raw) {
  const v = String(raw || 'classic').trim().toLowerCase();
  return APPEARANCE_THEMES.includes(v) ? v : 'classic';
}

const LanguageContext = createContext(null);

function matchesChatLocale(v, shortCode, aliases) {
  if (v === shortCode || v.startsWith(`${shortCode}-`)) return true;
  for (const alias of aliases) {
    if (v === alias) return true;
    const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`(?:^|[\\s(\\[/,])${escaped}(?:$|[\\s)\\]/,])`).test(v)) {
      return true;
    }
  }
  return false;
}

function normalizeChatPref(raw) {
  if (!raw || typeof raw !== 'string') return 'auto';
  const v = raw.trim().replace(/_/g, '-').toLowerCase();
  if (!v || v === 'auto' || v === 'default') return 'auto';
  if (matchesChatLocale(v, 'hi', ['hindi', 'हिन्दी', 'हिंदी'])) return 'hi';
  if (matchesChatLocale(v, 'ur', ['urdu', 'اردو'])) return 'ur';
  if (matchesChatLocale(v, 'pa', ['punjabi', 'ਪੰਜਾਬੀ'])) return 'pa';
  if (matchesChatLocale(v, 'as', ['assamese', 'অসমীয়া', 'असमिया'])) return 'as';
  if (matchesChatLocale(v, 'ta', ['tamil', 'தமிழ்', 'तमिल'])) return 'ta';
  if (matchesChatLocale(v, 'te', ['telugu', 'తెలుగు', 'तेलुगु'])) return 'te';
  if (matchesChatLocale(v, 'en', ['english'])) return 'en';
  return 'auto';
}

export function LanguageProvider({ children }) {
  const [appLanguage, setAppLanguageState] = useState('en-IN');
  const [voiceLanguage, setVoiceLanguageState] = useState('en-IN');
  const [chatLanguagePref, setChatLanguagePrefState] = useState('auto');
  const [speechSpeed, setSpeechSpeedState] = useState(1.0);
  const [appearanceTheme, setAppearanceThemeState] = useState('classic');
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const [savedApp, savedVoice, savedChat, savedSpeed, savedTheme] = await Promise.all([
          AsyncStorage.getItem(STORAGE_KEYS.APP_LANG),
          AsyncStorage.getItem(STORAGE_KEYS.VOICE_LANG),
          AsyncStorage.getItem(STORAGE_KEYS.CHAT_LANG),
          AsyncStorage.getItem(STORAGE_KEYS.SPEECH_SPEED),
          AsyncStorage.getItem(STORAGE_KEYS.APPEARANCE_THEME),
        ]);
        if (!mounted) return;
        if (savedApp) setAppLanguageState(normalizeUiLangCode(savedApp));
        if (savedVoice) setVoiceLanguageState(normalizeUiLangCode(savedVoice));
        if (savedChat) setChatLanguagePrefState(normalizeChatPref(savedChat));
        if (savedSpeed) setSpeechSpeedState(normalizeSpeechSpeedPref(savedSpeed));
        if (savedTheme) setAppearanceThemeState(normalizeThemePref(savedTheme));
      } catch {
        // Fallback safely to English / Auto defaults
      } finally {
        if (mounted) setLoaded(true);
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  const setAppLanguage = (nextLang) => {
    const normalized = normalizeUiLangCode(nextLang);
    setAppLanguageState(normalized);
    AsyncStorage.setItem(STORAGE_KEYS.APP_LANG, normalized).catch(() => {});
  };

  const setVoiceLanguage = (nextVoiceLang) => {
    const normalized = normalizeUiLangCode(nextVoiceLang);
    setVoiceLanguageState(normalized);
    AsyncStorage.setItem(STORAGE_KEYS.VOICE_LANG, normalized).catch(() => {});
  };

  const setChatLanguagePref = (nextChatPref) => {
    const normalized = normalizeChatPref(nextChatPref);
    setChatLanguagePrefState(normalized);
    AsyncStorage.setItem(STORAGE_KEYS.CHAT_LANG, normalized).catch(() => {});
  };

  const setSpeechSpeed = (nextSpeed) => {
    const normalized = normalizeSpeechSpeedPref(nextSpeed);
    setSpeechSpeedState(normalized);
    AsyncStorage.setItem(STORAGE_KEYS.SPEECH_SPEED, String(normalized)).catch(() => {});
  };

  const setAppearanceTheme = (nextTheme) => {
    const normalized = normalizeThemePref(nextTheme);
    setAppearanceThemeState(normalized);
    AsyncStorage.setItem(STORAGE_KEYS.APPEARANCE_THEME, normalized).catch(() => {});
  };

  const resetAppPreferences = () => {
    setAppLanguageState('en-IN');
    setVoiceLanguageState('en-IN');
    setChatLanguagePrefState('auto');
    setSpeechSpeedState(1.0);
    setAppearanceThemeState('classic');
    AsyncStorage.multiRemove([
      STORAGE_KEYS.APP_LANG,
      STORAGE_KEYS.VOICE_LANG,
      STORAGE_KEYS.CHAT_LANG,
      STORAGE_KEYS.SPEECH_SPEED,
      STORAGE_KEYS.APPEARANCE_THEME,
    ]).catch(() => {});
  };

  const shortLang = getShortLang(appLanguage);
  const isRTL = shortLang === 'ur';
  const themeColors = ANDROID_THEME_PALETTES[appearanceTheme] || ANDROID_THEME_PALETTES.classic;

  const value = useMemo(() => {
    const t = createTranslator(appLanguage);
    return {
      appLanguage,
      shortLang,
      voiceLanguage,
      chatLanguagePref,
      speechSpeed,
      appearanceTheme,
      themeColors,
      dir: isRTL ? 'rtl' : 'ltr',
      isRTL,
      textAlign: isRTL ? 'right' : 'left',
      writingDirection: isRTL ? 'rtl' : 'ltr',
      rowDirection: isRTL ? 'row-reverse' : 'row',
      loaded,
      setAppLanguage,
      setVoiceLanguage,
      setChatLanguagePref,
      setSpeechSpeed,
      setAppearanceTheme,
      resetAppPreferences,
      t,
      supportedLanguages: SUPPORTED_UI_LANGUAGES,
      aiChatLanguages: AI_CHAT_LANGUAGES,
    };
  }, [appLanguage, shortLang, voiceLanguage, chatLanguagePref, speechSpeed, appearanceTheme, themeColors, isRTL, loaded]);

  return (
    <LanguageContext.Provider value={value}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  const ctx = useContext(LanguageContext);
  if (!ctx) {
    const t = createTranslator('en-IN');
    return {
      appLanguage: 'en-IN',
      shortLang: 'en',
      voiceLanguage: 'en-IN',
      chatLanguagePref: 'auto',
      speechSpeed: 1.0,
      appearanceTheme: 'classic',
      themeColors: ANDROID_THEME_PALETTES.classic,
      dir: 'ltr',
      isRTL: false,
      textAlign: 'left',
      writingDirection: 'ltr',
      rowDirection: 'row',
      loaded: true,
      setAppLanguage: () => {},
      setVoiceLanguage: () => {},
      setChatLanguagePref: () => {},
      setSpeechSpeed: () => {},
      setAppearanceTheme: () => {},
      resetAppPreferences: () => {},
      t,
      supportedLanguages: SUPPORTED_UI_LANGUAGES,
      aiChatLanguages: AI_CHAT_LANGUAGES,
    };
  }
  return ctx;
}


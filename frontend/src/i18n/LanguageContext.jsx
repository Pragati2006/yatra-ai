import React, { createContext, useContext, useState, useEffect, useMemo, useCallback } from 'react';
import {
  SUPPORTED_UI_LANGUAGES,
  AI_CHAT_LANGUAGES,
  normalizeUiLangCode,
  getShortLang,
  createTranslator,
} from './translations';

const APP_LANG_KEY = 'yatra_app_lang';
const VOICE_LANG_KEY = 'yatra_voice_lang';
const CHAT_LANG_KEY = 'yatra_chat_lang';
const SPEECH_SPEED_KEY = 'yatra_speech_speed';
const APPEARANCE_THEME_KEY = 'yatra_appearance_theme';

export const APPEARANCE_THEMES = ['classic', 'soft-cream', 'twilight-sand'];

function normalizeSpeechSpeedPref(raw) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return 1.0;
  return Math.min(1.25, Math.max(0.75, Number(n.toFixed(2))));
}

function normalizeThemePref(raw) {
  const v = String(raw || 'classic').trim().toLowerCase();
  return APPEARANCE_THEMES.includes(v) ? v : 'classic';
}

const LanguageContext = createContext({
  appLanguage: 'en-IN',
  shortLang: 'en',
  isRTL: false,
  dir: 'ltr',
  voiceLanguage: 'en-IN',
  chatLanguagePref: 'auto',
  speechSpeed: 1.0,
  appearanceTheme: 'classic',
  setAppLanguage: () => {},
  setVoiceLanguage: () => {},
  setChatLanguagePref: () => {},
  setSpeechSpeed: () => {},
  setAppearanceTheme: () => {},
  resetLanguages: () => {},
  resetAppPreferences: () => {},
  t: createTranslator('en-IN'),
});

export function LanguageProvider({ children }) {
  const [appLanguage, setAppLanguageState] = useState(() => {
    try {
      return normalizeUiLangCode(localStorage.getItem(APP_LANG_KEY) || 'en-IN');
    } catch {
      return 'en-IN';
    }
  });

  const [voiceLanguage, setVoiceLanguageState] = useState(() => {
    try {
      return normalizeUiLangCode(localStorage.getItem(VOICE_LANG_KEY) || 'en-IN');
    } catch {
      return 'en-IN';
    }
  });

  const [chatLanguagePref, setChatLanguagePrefState] = useState(() => {
    try {
      const saved = (localStorage.getItem(CHAT_LANG_KEY) || 'auto').trim().toLowerCase();
      if (saved === 'auto') return 'auto';
      if (saved === 'as' || saved.startsWith('as-') || saved.includes('assamese')) return 'as';
      const short = saved.split('-')[0];
      return ['en', 'hi', 'ur', 'pa', 'as', 'ta', 'te'].includes(short) ? short : 'auto';
    } catch {
      return 'auto';
    }
  });

  const [speechSpeed, setSpeechSpeedState] = useState(() => {
    try {
      const saved = localStorage.getItem(SPEECH_SPEED_KEY);
      return saved ? normalizeSpeechSpeedPref(saved) : 1.0;
    } catch {
      return 1.0;
    }
  });

  const [appearanceTheme, setAppearanceThemeState] = useState(() => {
    try {
      return normalizeThemePref(localStorage.getItem(APPEARANCE_THEME_KEY) || 'classic');
    } catch {
      return 'classic';
    }
  });

  const shortLang = getShortLang(appLanguage);
  const isRTL = shortLang === 'ur';
  const dir = isRTL ? 'rtl' : 'ltr';

  useEffect(() => {
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.setAttribute('dir', dir);
      document.documentElement.setAttribute('lang', shortLang);
      document.documentElement.setAttribute('data-yatra-theme', appearanceTheme);
    }
  }, [dir, shortLang, appearanceTheme]);

  const setAppLanguage = useCallback((code) => {
    const normalized = normalizeUiLangCode(code);
    setAppLanguageState(normalized);
    try {
      localStorage.setItem(APP_LANG_KEY, normalized);
    } catch {
      // ignore storage errors
    }
  }, []);

  const setVoiceLanguage = useCallback((code) => {
    const normalized = normalizeUiLangCode(code);
    setVoiceLanguageState(normalized);
    try {
      localStorage.setItem(VOICE_LANG_KEY, normalized);
    } catch {
      // ignore
    }
  }, []);

  const setChatLanguagePref = useCallback((pref) => {
    const cleaned = String(pref || 'auto').trim().toLowerCase();
    let valid = 'auto';
    if (cleaned !== 'auto') {
      const short = cleaned.split('-')[0];
      if (cleaned === 'as' || cleaned.startsWith('as-') || cleaned.includes('assamese')) {
        valid = 'as';
      } else if (['en', 'hi', 'ur', 'pa', 'as', 'ta', 'te'].includes(short)) {
        valid = short;
      }
    }
    setChatLanguagePrefState(valid);
    try {
      localStorage.setItem(CHAT_LANG_KEY, valid);
    } catch {
      // ignore
    }
  }, []);

  const setSpeechSpeed = useCallback((speedVal) => {
    const normalized = normalizeSpeechSpeedPref(speedVal);
    setSpeechSpeedState(normalized);
    try {
      localStorage.setItem(SPEECH_SPEED_KEY, String(normalized));
    } catch {
      // ignore
    }
  }, []);

  const setAppearanceTheme = useCallback((themeVal) => {
    const normalized = normalizeThemePref(themeVal);
    setAppearanceThemeState(normalized);
    try {
      localStorage.setItem(APPEARANCE_THEME_KEY, normalized);
    } catch {
      // ignore
    }
  }, []);

  const resetLanguages = useCallback(() => {
    setAppLanguageState('en-IN');
    setVoiceLanguageState('en-IN');
    setChatLanguagePrefState('auto');
    try {
      localStorage.removeItem(APP_LANG_KEY);
      localStorage.removeItem(VOICE_LANG_KEY);
      localStorage.removeItem(CHAT_LANG_KEY);
    } catch {
      // ignore
    }
  }, []);

  const resetAppPreferences = useCallback(() => {
    setAppLanguageState('en-IN');
    setVoiceLanguageState('en-IN');
    setChatLanguagePrefState('auto');
    setSpeechSpeedState(1.0);
    setAppearanceThemeState('classic');
    try {
      localStorage.removeItem(APP_LANG_KEY);
      localStorage.removeItem(VOICE_LANG_KEY);
      localStorage.removeItem(CHAT_LANG_KEY);
      localStorage.removeItem(SPEECH_SPEED_KEY);
      localStorage.removeItem(APPEARANCE_THEME_KEY);
    } catch {
      // ignore
    }
  }, []);

  const t = useMemo(() => createTranslator(appLanguage), [appLanguage]);

  const value = useMemo(
    () => ({
      appLanguage,
      shortLang,
      isRTL,
      dir,
      voiceLanguage,
      chatLanguagePref,
      speechSpeed,
      appearanceTheme,
      setAppLanguage,
      setVoiceLanguage,
      setChatLanguagePref,
      setSpeechSpeed,
      setAppearanceTheme,
      resetLanguages,
      resetAppPreferences,
      t,
      supportedLanguages: SUPPORTED_UI_LANGUAGES,
      aiChatLanguages: AI_CHAT_LANGUAGES,
    }),
    [
      appLanguage,
      shortLang,
      isRTL,
      dir,
      voiceLanguage,
      chatLanguagePref,
      speechSpeed,
      appearanceTheme,
      setAppLanguage,
      setVoiceLanguage,
      setChatLanguagePref,
      setSpeechSpeed,
      setAppearanceTheme,
      resetLanguages,
      resetAppPreferences,
      t,
    ]
  );

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useLanguage() {
  return useContext(LanguageContext);
}


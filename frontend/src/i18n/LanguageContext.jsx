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

const LanguageContext = createContext({
  appLanguage: 'en-IN',
  shortLang: 'en',
  isRTL: false,
  dir: 'ltr',
  voiceLanguage: 'en-IN',
  chatLanguagePref: 'auto',
  setAppLanguage: () => {},
  setVoiceLanguage: () => {},
  setChatLanguagePref: () => {},
  resetLanguages: () => {},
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
      return ['auto', 'en', 'hi', 'ur', 'pa'].includes(saved) ? saved : 'auto';
    } catch {
      return 'auto';
    }
  });

  const shortLang = getShortLang(appLanguage);
  const isRTL = shortLang === 'ur';
  const dir = isRTL ? 'rtl' : 'ltr';

  useEffect(() => {
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.setAttribute('dir', dir);
      document.documentElement.setAttribute('lang', shortLang);
    }
  }, [dir, shortLang]);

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
    const valid = ['auto', 'en', 'hi', 'ur', 'pa'].includes(cleaned) ? cleaned : 'auto';
    setChatLanguagePrefState(valid);
    try {
      localStorage.setItem(CHAT_LANG_KEY, valid);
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

  const t = useMemo(() => createTranslator(appLanguage), [appLanguage]);

  const value = useMemo(
    () => ({
      appLanguage,
      shortLang,
      isRTL,
      dir,
      voiceLanguage,
      chatLanguagePref,
      setAppLanguage,
      setVoiceLanguage,
      setChatLanguagePref,
      resetLanguages,
      t,
      supportedLanguages: SUPPORTED_UI_LANGUAGES,
      aiChatLanguages: AI_CHAT_LANGUAGES,
    }),
    [appLanguage, shortLang, isRTL, dir, voiceLanguage, chatLanguagePref, setAppLanguage, setVoiceLanguage, setChatLanguagePref, resetLanguages, t]
  );

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useLanguage() {
  return useContext(LanguageContext);
}


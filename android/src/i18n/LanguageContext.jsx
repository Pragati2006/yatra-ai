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
};

const LanguageContext = createContext(null);

function normalizeChatPref(raw) {
  const v = String(raw || 'auto').trim().toLowerCase();
  if (v === 'auto') return 'auto';
  if (v.startsWith('hi') || v.includes('hindi')) return 'hi';
  if (v.startsWith('ur') || v.includes('urdu')) return 'ur';
  if (v.startsWith('pa') || v.includes('punjabi')) return 'pa';
  if (v.startsWith('en') || v.includes('english')) return 'en';
  return 'auto';
}

export function LanguageProvider({ children }) {
  const [appLanguage, setAppLanguageState] = useState('en-IN');
  const [voiceLanguage, setVoiceLanguageState] = useState('en-IN');
  const [chatLanguagePref, setChatLanguagePrefState] = useState('auto');
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const [savedApp, savedVoice, savedChat] = await Promise.all([
          AsyncStorage.getItem(STORAGE_KEYS.APP_LANG),
          AsyncStorage.getItem(STORAGE_KEYS.VOICE_LANG),
          AsyncStorage.getItem(STORAGE_KEYS.CHAT_LANG),
        ]);
        if (!mounted) return;
        if (savedApp) setAppLanguageState(normalizeUiLangCode(savedApp));
        if (savedVoice) setVoiceLanguageState(normalizeUiLangCode(savedVoice));
        if (savedChat) setChatLanguagePrefState(normalizeChatPref(savedChat));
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

  const shortLang = getShortLang(appLanguage);
  const isRTL = shortLang === 'ur';

  const value = useMemo(() => {
    const t = createTranslator(appLanguage);
    return {
      appLanguage,
      shortLang,
      voiceLanguage,
      chatLanguagePref,
      dir: isRTL ? 'rtl' : 'ltr',
      isRTL,
      textAlign: isRTL ? 'right' : 'left',
      writingDirection: isRTL ? 'rtl' : 'ltr',
      rowDirection: isRTL ? 'row-reverse' : 'row',
      loaded,
      setAppLanguage,
      setVoiceLanguage,
      setChatLanguagePref,
      t,
      supportedLanguages: SUPPORTED_UI_LANGUAGES,
      aiChatLanguages: AI_CHAT_LANGUAGES,
    };
  }, [appLanguage, shortLang, voiceLanguage, chatLanguagePref, isRTL, loaded]);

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
      dir: 'ltr',
      isRTL: false,
      textAlign: 'left',
      writingDirection: 'ltr',
      rowDirection: 'row',
      loaded: true,
      setAppLanguage: () => {},
      setVoiceLanguage: () => {},
      setChatLanguagePref: () => {},
      t,
      supportedLanguages: SUPPORTED_UI_LANGUAGES,
      aiChatLanguages: AI_CHAT_LANGUAGES,
    };
  }
  return ctx;
}


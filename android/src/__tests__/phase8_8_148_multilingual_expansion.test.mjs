import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { registerHooks } from 'node:module';

globalThis.__YATRA_88150_MOCK__ = {
  asyncStorage: new Map(),
  secureStore: new Map(),
};

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'expo-constants') return { shortCircuit: true, url: 'mock88150://expo-constants' };
    if (specifier === '@react-native-async-storage/async-storage') return { shortCircuit: true, url: 'mock88150://async-storage' };
    if (specifier === 'expo-secure-store') return { shortCircuit: true, url: 'mock88150://secure-store' };
    if (specifier === '../utils/storage' && context.parentURL?.includes('/services/api.js')) {
      return { shortCircuit: true, url: new URL('../utils/storage.js', import.meta.url).href };
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url === 'mock88150://expo-constants') {
      return { shortCircuit: true, format: 'module', source: 'export default { expoConfig: { extra: {} } };' };
    }
    if (url === 'mock88150://async-storage') {
      return {
        shortCircuit: true,
        format: 'module',
        source: `
          const env = () => globalThis.__YATRA_88150_MOCK__;
          export default {
            async getItem(k) { return env().asyncStorage.has(k) ? env().asyncStorage.get(k) : null; },
            async setItem(k, v) { env().asyncStorage.set(k, String(v)); },
            async removeItem(k) { env().asyncStorage.delete(k); },
            async getAllKeys() { return Array.from(env().asyncStorage.keys()); },
            async multiRemove(keys) { for (const k of keys) env().asyncStorage.delete(k); },
          };
        `,
      };
    }
    if (url === 'mock88150://secure-store') {
      return {
        shortCircuit: true,
        format: 'module',
        source: `
          const env = () => globalThis.__YATRA_88150_MOCK__;
          export const AFTER_FIRST_UNLOCK = 'AFTER_FIRST_UNLOCK';
          export async function isAvailableAsync() { return true; }
          export async function getItemAsync(k) { return env().secureStore.has(k) ? env().secureStore.get(k) : null; }
          export async function setItemAsync(k, v) { env().secureStore.set(k, String(v)); }
          export async function deleteItemAsync(k) { env().secureStore.delete(k); }
        `,
      };
    }
    return nextLoad(url, context);
  },
});

import {
  CANONICAL_SELECTOR_LANGUAGES as WEB_CANONICAL_LANGUAGES,
  buildLanguageSelectorOptions as webBuildSelectorOptions,
} from '../../../frontend/src/i18n/languageSelectorModel.js';
import {
  CANONICAL_SELECTOR_LANGUAGES,
  buildLanguageSelectorOptions,
  resolveSelectedLanguageOption,
} from '../i18n/languageSelectorModel.js';
import {
  SUPPORTED_UI_LANGUAGES,
  AI_CHAT_LANGUAGES,
  TRANSLATIONS,
  normalizeUiLangCode,
  getShortLang,
  createTranslator,
  detectTextTtsLocale,
} from '../i18n/translations.js';
import {
  SUPPORTED_VOICE_LANGUAGES,
  VOICE_STATES,
  normalizeVoiceLocale,
  getVoicePlatformCapabilityNote,
  startDirectNativeVoiceSession,
} from '../utils/voiceInput.js';
import {
  TTS_PROSODY,
  TTS_PREVIEW_SAMPLES,
  selectBestNativeVoice,
  resolveMessageTtsLocale,
  splitSpeechSegments,
} from '../utils/tts.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ANDROID_SRC = path.resolve(__dirname, '..');

test('Phase 8.8.148 Android (1): Cross-platform selector parity (8 chat / 7 UI) & LTR/RTL rules', () => {
  assert.deepEqual(CANONICAL_SELECTOR_LANGUAGES, WEB_CANONICAL_LANGUAGES);
  assert.deepEqual(
    buildLanguageSelectorOptions({ mode: 'chat', includeAuto: true }),
    webBuildSelectorOptions({ mode: 'chat', includeAuto: true })
  );
  assert.deepEqual(
    buildLanguageSelectorOptions({ mode: 'ui', includeAuto: false }),
    webBuildSelectorOptions({ mode: 'ui', includeAuto: false })
  );

  const chatOpts = buildLanguageSelectorOptions({ mode: 'chat', includeAuto: true });
  assert.equal(AI_CHAT_LANGUAGES.length, 8);
  assert.equal(SUPPORTED_UI_LANGUAGES.length, 7);
  assert.equal(resolveSelectedLanguageOption(chatOpts, 'as-IN')?.value, 'as');
  assert.equal(resolveSelectedLanguageOption(chatOpts, 'ta-IN')?.value, 'ta');
  assert.equal(resolveSelectedLanguageOption(chatOpts, 'te-IN')?.value, 'te');

  // Strictly Urdu is RTL; Assamese, Tamil, and Telugu remain LTR
  assert.equal(SUPPORTED_UI_LANGUAGES.find((l) => l.code === 'ur-IN')?.dir, 'rtl');
  for (const code of ['en-IN', 'hi-IN', 'pa-IN', 'as-IN', 'ta-IN', 'te-IN']) {
    assert.equal(SUPPORTED_UI_LANGUAGES.find((l) => l.code === code)?.dir, 'ltr', code);
  }
});

test('Phase 8.8.148 Android (2): 100% UI dictionary key parity across en, hi, ur, pa, as, ta, te', () => {
  const enKeys = Object.keys(TRANSLATIONS.en);
  assert.ok(enKeys.length >= 195, `Expected full Android keyset, found ${enKeys.length}`);

  for (const short of ['hi', 'ur', 'pa', 'as', 'ta', 'te']) {
    const dict = TRANSLATIONS[short];
    assert.ok(dict, `Missing Android TRANSLATIONS.${short}`);
    for (const k of enKeys) {
      assert.ok(
        typeof dict[k] === 'string' && dict[k].trim().length > 0,
        `Missing or empty Android translation for ${short}['${k}']`
      );
    }
    const t = createTranslator(`${short}-IN`);
    assert.notEqual(t('splash.title'), TRANSLATIONS.en['splash.title']);
  }

  assert.equal(normalizeUiLangCode('as-IN'), 'as-IN');
  assert.equal(normalizeUiLangCode('ta-IN'), 'ta-IN');
  assert.equal(normalizeUiLangCode('te-IN'), 'te-IN');
  assert.equal(getShortLang('ta-IN'), 'ta');
});

test('Phase 8.8.148 Android (3): Direct voice & TTS degrade honestly without English fallback when OS pack unavailable', async () => {
  assert.deepEqual(
    SUPPORTED_VOICE_LANGUAGES.map((v) => v.code),
    ['en-IN', 'hi-IN', 'ur-IN', 'pa-IN', 'as-IN', 'ta-IN', 'te-IN']
  );
  assert.equal(normalizeVoiceLocale('as-IN'), 'as-IN');
  assert.equal(normalizeVoiceLocale('ta-IN'), 'ta-IN');
  assert.equal(normalizeVoiceLocale('te-IN'), 'te-IN');
  assert.equal(normalizeVoiceLocale('invalid'), 'en-IN');
  assert.ok(getVoicePlatformCapabilityNote('as-IN').toLowerCase().includes('pack'));

  // Mock Android SpeechRecognizer lacking as-IN installed -> emits structured LANGUAGE_UNAVAILABLE
  const mockSpeechModule = {
    isRecognitionAvailable: () => true,
    getPermissionsAsync: async () => ({ granted: true }),
    getSupportedLocales: async () => ({
      locales: ['en-IN', 'hi-IN', 'ta-IN', 'te-IN'],
      installedLocales: ['en-IN', 'hi-IN'],
    }),
    start: () => {
      throw new Error('Should not start recognition when locale is unsupported');
    },
  };

  let capturedError = null;
  let capturedState = null;
  const session = await startDirectNativeVoiceSession({
    lang: 'as-IN',
    speechModule: mockSpeechModule,
    onStateChange: (s) => {
      capturedState = s;
    },
    onError: (e) => {
      capturedError = e;
    },
  });
  assert.equal(session, null);
  assert.equal(capturedState, VOICE_STATES.ERROR);
  assert.equal(capturedError?.category, 'LANGUAGE_UNAVAILABLE');
  assert.equal(capturedError?.suggestKeyboardFallback, true);

  // Android TTS checks
  for (const locale of ['as-IN', 'ta-IN', 'te-IN']) {
    assert.ok(TTS_PROSODY[locale]);
    assert.ok(TTS_PREVIEW_SAMPLES[locale]?.length > 20);
  }
  assert.equal(detectTextTtsLocale('নমস্কাৰ'), 'as-IN');
  assert.equal(detectTextTtsLocale('வணக்கம்'), 'ta-IN');
  assert.equal(detectTextTtsLocale('నమస్కారం'), 'te-IN');

  const englishVoices = [{ identifier: 'en-in-1', name: 'English India', language: 'en-IN' }];
  assert.equal(selectBestNativeVoice(englishVoices, 'as-IN'), null);
  assert.equal(selectBestNativeVoice(englishVoices, 'ta-IN'), null);
  assert.equal(selectBestNativeVoice(englishVoices, 'te-IN'), null);

  assert.equal(
    resolveMessageTtsLocale('నమస్కారం, కట్రా వాతావరణం బాగుంది.', { response_language: 'te' }),
    'te-IN'
  );
  const segs = splitSpeechSegments('வணக்கம். கட்ரா வானிலை நன்றாக உள்ளது.', 'ta-IN');
  assert.ok(segs.every((s) => s.locale === 'ta-IN'));
});

test('Phase 8.8.148 Android (4): LanguageContext normalizes as/ta/te strictly without false positives', () => {
  const ctxSrc = fs.readFileSync(path.join(ANDROID_SRC, 'i18n/LanguageContext.jsx'), 'utf8');
  assert.ok(ctxSrc.includes("matchesChatLocale(v, 'as'"));
  assert.ok(ctxSrc.includes("matchesChatLocale(v, 'ta'"));
  assert.ok(ctxSrc.includes("matchesChatLocale(v, 'te'"));
  assert.ok(ctxSrc.includes("const isRTL = shortLang === 'ur'"));
});

test('Phase 8.8.150 Android (5): ChatManager error localization & booking handoff cover as, ta, te cleanly', async () => {
  const { default: chatManager } = await import('../services/chatManager.js');
  const cmSrc = fs.readFileSync(path.join(ANDROID_SRC, 'services/chatManager.js'), 'utf8');

  assert.equal(chatManager._resolveErrorLang('as'), 'as');
  assert.equal(chatManager._resolveErrorLang('as-IN'), 'as');
  assert.equal(chatManager._resolveErrorLang('ta'), 'ta');
  assert.equal(chatManager._resolveErrorLang('ta-IN'), 'ta');
  assert.equal(chatManager._resolveErrorLang('te'), 'te');
  assert.equal(chatManager._resolveErrorLang('te-IN'), 'te');
  assert.equal(chatManager._resolveErrorLang('hi'), 'hi');
  assert.equal(chatManager._resolveErrorLang('ur'), 'ur');
  assert.equal(chatManager._resolveErrorLang('pa'), 'pa');
  assert.equal(chatManager._resolveErrorLang('auto', 'নমস্কাৰ কাটৰা বতৰ'), 'as');
  assert.equal(chatManager._resolveErrorLang('auto', 'வணக்கம் கட்ரா வானிலை'), 'ta');
  assert.equal(chatManager._resolveErrorLang('auto', 'నమస్కారం కట్రా వాతావరణం'), 'te');
  assert.equal(chatManager._resolveErrorLang('pashto', 'Hello'), 'en');
  assert.equal(chatManager._resolveErrorLang('tamilian', 'Hello'), 'en');
  assert.equal(chatManager._resolveErrorLang('xx-YY', 'Hello'), 'en');

  assert.ok(cmSrc.includes('Yatra AI তীৰ্থযাত্ৰা ছাৰ্ভাৰৰ সৈতে সংযোগ স্থাপন কৰিব পৰা নগ’ল'));
  assert.ok(cmSrc.includes('Yatra AI யாத்திரை சேவையகத்தைத் தொடர்பு கொள்ள முடியவில்லை'));
  assert.ok(cmSrc.includes('Yatra AI యాత్రా సర్వర్‌ను సంప్రదించలేకపోయాము'));
  assert.ok(cmSrc.includes('আপুনি পৰ্চি / সেৱা বুকিঙৰ বাবে আগবাঢ়িবলৈ সাজু নে?'));
  assert.ok(cmSrc.includes('பர்ச்சி / சேவை முன்பதிவுக்குத் தொடரத் தயாரா?'));
  assert.ok(cmSrc.includes('పర్చి / సేవా బుకింగ్‌తో ముందుకు వెళ్లడానికి సిద్ధంగా ఉన్నారా?'));

  // Exercise sendMessage runtime error bubbles across as/ta/te/hi/ur/pa/en/auto without real network
  const origFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => {
      throw new Error('Network request failed');
    };
    const cases = [
      ['as', 'কাটৰা বতৰ', 'তীৰ্থযাত্ৰা ছাৰ্ভাৰ'],
      ['ta', 'கட்ரா வானிலை', 'யாத்திரை சேவையகத்தை'],
      ['te', 'కట్రా వాతావరణం', 'యాత్రా సర్వర్‌ను'],
      ['hi', 'कटरा मौसम', 'इंटरनेट कनेक्शन'],
      ['ur', 'کٹرا موسم', 'انٹرنیٹ کنکشن'],
      ['pa', 'ਕਟੜਾ ਮੌਸਮ', 'ਇੰਟਰਨੈੱਟ ਕੁਨੈਕਸ਼ਨ'],
      ['auto', 'வணக்கம்', 'யாத்திரை சேவையகத்தை'],
      ['pashto', 'Hello', 'Could not reach the Yatra AI pilgrimage server'],
    ];
    for (const [langPref, queryTxt, expectedSubstr] of cases) {
      chatManager.startNewChat();
      await chatManager.sendMessage(queryTxt, langPref);
      const last = chatManager.messages[chatManager.messages.length - 1];
      assert.equal(last.role, 'assistant');
      assert.ok(last.content.includes(expectedSubstr), `Expected '${expectedSubstr}' for ${langPref}, got: ${last.content}`);
    }
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('Phase 8.8.150 Android (6): Strict locale normalization & FIND-03 updated voice descriptions + app.json', () => {
  for (const neg of ['pashto', 'tamilian', 'fast', 'caste', 'indian', 'xx-YY', 'auto', '', null, undefined]) {
    assert.equal(normalizeUiLangCode(neg), 'en-IN', `UI fallback failed for ${String(neg)}`);
    assert.equal(normalizeVoiceLocale(neg), 'en-IN', `Voice fallback failed for ${String(neg)}`);
  }
  for (const [inp, exp] of [
    ['pa', 'pa-IN'],
    ['pa-IN', 'pa-IN'],
    ['pa_IN', 'pa-IN'],
    ['Punjabi', 'pa-IN'],
    ['ta', 'ta-IN'],
    ['ta-IN', 'ta-IN'],
    ['Tamil', 'ta-IN'],
    ['as', 'as-IN'],
    ['as-IN', 'as-IN'],
    ['Assamese', 'as-IN'],
    ['te', 'te-IN'],
    ['te-IN', 'te-IN'],
    ['Telugu', 'te-IN'],
    ['  hi-IN ', 'hi-IN'],
  ]) {
    assert.equal(normalizeUiLangCode(inp), exp, `UI ${inp}`);
    assert.equal(normalizeVoiceLocale(inp), exp, `Voice ${inp}`);
  }

  for (const short of ['hi', 'ur', 'pa']) {
    const desc = TRANSLATIONS[short]['settings.voiceDescAndroid'];
    for (const loc of ['en-IN', 'hi-IN', 'ur-IN', 'pa-IN', 'as-IN', 'ta-IN', 'te-IN']) {
      assert.ok(desc.includes(loc), `Missing ${loc} in Android ${short} settings.voiceDescAndroid`);
    }
    assert.ok(desc.includes('expo-speech-recognition'), `Missing expo-speech-recognition in ${short}`);
    assert.ok(!desc.includes('कीबोर्ड') && !desc.includes('کی بورڈ') && !desc.includes('ਕੀਬੋਰਡ'));
  }

  const appJson = JSON.parse(fs.readFileSync(path.join(ANDROID_SRC, '..', 'app.json'), 'utf8'));
  const micPerm = appJson.expo.plugins.find((p) => Array.isArray(p) && p[0] === 'expo-speech-recognition')[1].microphonePermission;
  for (const langName of ['English', 'Hindi', 'Urdu', 'Punjabi', 'Assamese', 'Tamil', 'Telugu']) {
    assert.ok(micPerm.includes(langName), `Missing ${langName} in app.json microphonePermission`);
  }
});


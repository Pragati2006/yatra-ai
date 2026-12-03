import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  SUPPORTED_UI_LANGUAGES,
  AI_CHAT_LANGUAGES,
  TRANSLATIONS,
  normalizeUiLangCode,
  getShortLang,
  createTranslator,
  detectTextTtsLocale,
} from '../i18n/translations.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SRC_DIR = path.resolve(__dirname, '..');

test('Phase 8.8.65 Android i18n — Complete dictionary parity across en, hi, ur, pa', () => {
  const enKeys = Object.keys(TRANSLATIONS.en);
  assert.ok(enKeys.length >= 90, 'Android English dictionary must contain complete screen & chrome strings');

  for (const lang of ['hi', 'ur', 'pa']) {
    const dict = TRANSLATIONS[lang];
    assert.ok(dict, `Dictionary must exist for ${lang}`);
    for (const k of enKeys) {
      assert.ok(typeof dict[k] === 'string' && dict[k].trim().length > 0, `Missing translation key ${k} in ${lang}`);
    }
  }

  assert.match(TRANSLATIONS.hi['splash.title'], /[\u0900-\u097F]/);
  assert.match(TRANSLATIONS.ur['splash.title'], /[\u0600-\u06FF]/);
  assert.match(TRANSLATIONS.pa['splash.title'], /[\u0A00-\u0A7F]/);
});

test('Phase 8.8.65 Android i18n — Legacy value normalization, RTL & TTS locale detection', () => {
  // Backward compatibility with previous plain English/Hindi/Urdu/Punjabi AsyncStorage strings
  assert.equal(normalizeUiLangCode('English'), 'en-IN');
  assert.equal(normalizeUiLangCode('Hindi'), 'hi-IN');
  assert.equal(normalizeUiLangCode('Urdu'), 'ur-IN');
  assert.equal(normalizeUiLangCode('Punjabi'), 'pa-IN');
  assert.equal(normalizeUiLangCode('English (IN)'), 'en-IN');
  assert.equal(getShortLang('Urdu'), 'ur');

  assert.equal(detectTextTtsLocale('कैसे बनवाएं पर्ची?'), 'hi-IN');
  assert.equal(detectTextTtsLocale('کٹرا کیسے جائیں؟'), 'ur-IN');
  assert.equal(detectTextTtsLocale('ਕਟਰਾ ਕਿਵੇਂ ਜਾਈਏ?'), 'pa-IN');
  assert.equal(detectTextTtsLocale('How to reach Katra?'), 'en-IN');
  assert.equal(detectTextTtsLocale('fallback', 'pa-IN'), 'pa-IN');

  const tUr = createTranslator('ur-IN');
  assert.match(tUr('chat.androidVoicePromptTitle', { lang: 'اردو' }), /اردو/);
});

test('Phase 8.8.65 Android UI — Provider, Settings, Composer, TTS, API & RTL integration', () => {
  const appJs = fs.readFileSync(path.join(SRC_DIR, '..', 'App.js'), 'utf8');
  const ctxCode = fs.readFileSync(path.join(SRC_DIR, 'i18n', 'LanguageContext.jsx'), 'utf8');
  const apiCode = fs.readFileSync(path.join(SRC_DIR, 'services', 'api.js'), 'utf8');
  const chatMgrCode = fs.readFileSync(path.join(SRC_DIR, 'services', 'chatManager.js'), 'utf8');
  const chatScreenCode = fs.readFileSync(path.join(SRC_DIR, 'screens', 'ChatScreen.jsx'), 'utf8');
  const bubbleCode = fs.readFileSync(path.join(SRC_DIR, 'components', 'ChatBubble.jsx'), 'utf8');
  const composerCode = fs.readFileSync(path.join(SRC_DIR, 'components', 'MessageComposer.jsx'), 'utf8');
  const settingsCode = fs.readFileSync(path.join(SRC_DIR, 'screens', 'SettingsScreen.jsx'), 'utf8');
  const drawerCode = fs.readFileSync(path.join(SRC_DIR, 'components', 'SidebarDrawer.jsx'), 'utf8');

  assert.ok(appJs.includes('LanguageProvider'), 'App.js wraps AppNavigator in LanguageProvider');
  assert.ok(ctxCode.includes('AsyncStorage') && ctxCode.includes('rowDirection') && ctxCode.includes("shortLang === 'ur'"), 'LanguageContext manages live Urdu RTL and AsyncStorage persistence');
  assert.ok(apiCode.includes('conversation_language') && apiCode.includes('tts_locale'), 'Android api.js forwards conversation_language and extracts tts_locale');
  assert.ok(chatMgrCode.includes('sendChatMessage(cleanText, currentSession, conversationLanguage)'), 'chatManager passes conversationLanguage independently');
  assert.ok(chatScreenCode.includes('chatManager.sendMessage(text, chatLanguagePref)'), 'ChatScreen uses independent chatLanguagePref');
  const ttsCode = fs.readFileSync(path.join(SRC_DIR, 'utils', 'tts.js'), 'utf8');
  assert.ok(
    bubbleCode.includes('speakAndroidText') &&
      ttsCode.includes('language: seg.locale') &&
      ttsCode.includes('getAvailableVoicesAsync') &&
      ttsCode.includes('detectTextTtsLocale'),
    'ChatBubble delegates to multilingual Android TTS utility using getAvailableVoicesAsync and dynamic locale selection'
  );
  assert.ok(composerCode.includes('chatLanguagePref') && composerCode.includes('voiceLanguage'), 'MessageComposer exposes both Voice Locale and AI Reply Language controls');
  assert.ok(settingsCode.includes('setAppLanguage') && settingsCode.includes('setChatLanguagePref') && settingsCode.includes('setVoiceLanguage'), 'SettingsScreen wires all 3 independent language settings');
  assert.ok(drawerCode.includes('useLanguage') && drawerCode.includes('rowDirection'), 'SidebarDrawer uses useLanguage and RTL rowDirection');
  assert.ok(SUPPORTED_UI_LANGUAGES.length === 4 && AI_CHAT_LANGUAGES.length === 5);
});


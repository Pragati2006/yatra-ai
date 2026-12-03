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

test('Phase 8.8.65 Web i18n — Complete dictionary parity across en, hi, ur, pa', () => {
  const enKeys = Object.keys(TRANSLATIONS.en);
  assert.ok(enKeys.length >= 100, 'English dictionary must contain full app strings');

  for (const lang of ['hi', 'ur', 'pa']) {
    const dict = TRANSLATIONS[lang];
    assert.ok(dict, `Dictionary must exist for ${lang}`);
    for (const k of enKeys) {
      assert.ok(typeof dict[k] === 'string' && dict[k].trim().length > 0, `Missing translation key ${k} in ${lang}`);
    }
  }

  // Script sanity checks
  assert.match(TRANSLATIONS.hi['welcome.title'], /[\u0900-\u097F]/, 'Hindi UI title uses Devanagari');
  assert.match(TRANSLATIONS.ur['welcome.title'], /[\u0600-\u06FF]/, 'Urdu UI title uses Perso-Arabic');
  assert.match(TRANSLATIONS.pa['welcome.title'], /[\u0A00-\u0A7F]/, 'Punjabi UI title uses Gurmukhi');
});

test('Phase 8.8.65 Web i18n — Locale normalization, RTL metadata, TTS detection & interpolation', () => {
  assert.equal(normalizeUiLangCode('en-IN'), 'en-IN');
  assert.equal(normalizeUiLangCode('Hindi'), 'hi-IN');
  assert.equal(normalizeUiLangCode('ur-PK'), 'ur-IN');
  assert.equal(normalizeUiLangCode('Punjabi'), 'pa-IN');
  assert.equal(getShortLang('ur-IN'), 'ur');

  const urMeta = SUPPORTED_UI_LANGUAGES.find((l) => l.short === 'ur');
  assert.equal(urMeta?.dir, 'rtl', 'Urdu must specify dir: rtl');

  assert.equal(detectTextTtsLocale('कटरा का मौसम कैसा है?'), 'hi-IN');
  assert.equal(detectTextTtsLocale('کٹرا کا موسم کیسا ہے؟'), 'ur-IN');
  assert.equal(detectTextTtsLocale('ਕਟਰਾ ਦਾ ਮੌਸਮ ਕਿਵੇਂ ਹੈ?'), 'pa-IN');
  assert.equal(detectTextTtsLocale('Weather at Katra'), 'en-IN');
  assert.equal(detectTextTtsLocale('Mixed 123', 'ur'), 'ur-IN');

  const tHi = createTranslator('hi-IN');
  assert.match(tHi('auth.resendIn', { seconds: 15 }), /15/);
});

test('Phase 8.8.65 Web UI — LanguageContext, Settings, Composer, TTS & RTL wiring', () => {
  const ctxCode = fs.readFileSync(path.join(SRC_DIR, 'i18n', 'LanguageContext.jsx'), 'utf8');
  const appCode = fs.readFileSync(path.join(SRC_DIR, 'App.jsx'), 'utf8');
  const mainCode = fs.readFileSync(path.join(SRC_DIR, 'main.jsx'), 'utf8');
  const settingsCode = fs.readFileSync(path.join(SRC_DIR, 'components', 'SettingsView.jsx'), 'utf8');
  const composerCode = fs.readFileSync(path.join(SRC_DIR, 'components', 'chat', 'MessageComposer.jsx'), 'utf8');
  const msgItemCode = fs.readFileSync(path.join(SRC_DIR, 'components', 'chat', 'MessageItem.jsx'), 'utf8');
  const aiChatCode = fs.readFileSync(path.join(SRC_DIR, 'components', 'AIChat.jsx'), 'utf8');
  const apiCode = fs.readFileSync(path.join(SRC_DIR, 'services', 'api.js'), 'utf8');

  assert.ok(mainCode.includes('LanguageProvider'), 'main.jsx must wrap App with LanguageProvider');
  assert.ok(appCode.includes('dir={dir}'), 'App.jsx root container must apply dynamic dir (RTL/LTR)');
  assert.ok(ctxCode.includes('yatra_app_lang') && ctxCode.includes('yatra_voice_lang') && ctxCode.includes('yatra_chat_lang'), 'LanguageContext persists UI, voice, and AI chat preferences independently');
  assert.ok(ctxCode.includes("document.documentElement.setAttribute('dir', dir)"), 'LanguageContext updates document RTL/LTR dynamically');

  // Language independence verification
  assert.ok(settingsCode.includes('settings-ai-chat-lang-select'), 'SettingsView provides independent AI conversation language control');
  assert.ok(composerCode.includes('composer-ai-lang-select'), 'MessageComposer exposes independent AI reply language switcher');
  assert.ok(apiCode.includes('conversation_language'), 'Web api.js forwards conversation_language to backend');
  assert.ok(aiChatCode.includes('chatLanguagePref'), 'AIChat sends chatLanguagePref independently of UI appLanguage');

  // Web SpeechRecognition + multilingual TTS
  const ttsCode = fs.readFileSync(path.join(SRC_DIR, 'utils', 'tts.js'), 'utf8');
  assert.ok(composerCode.includes('micStateRef'), 'MessageComposer uses ref to avoid stale micState closure onend');
  assert.ok(
    msgItemCode.includes('speakWebText') &&
      ttsCode.includes('utter.lang = seg.locale') &&
      ttsCode.includes('utter.voice = seg.voice') &&
      ttsCode.includes('detectTextTtsLocale'),
    'MessageItem delegates to multilingual Web TTS utility configuring utter.lang and utter.voice across en/hi/ur/pa'
  );
  assert.ok(AI_CHAT_LANGUAGES.some((x) => x.code === 'auto'), 'AI chat defaults to auto-detect');
});

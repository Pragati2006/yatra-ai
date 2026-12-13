import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  AUTO_OPTION_DESCRIPTION,
  CANONICAL_SELECTOR_LANGUAGES,
  buildLanguageSelectorOptions,
  resolveSelectedLanguageOption,
} from '../i18n/languageSelectorModel.js';
import {
  SUPPORTED_UI_LANGUAGES,
  AI_CHAT_LANGUAGES,
  normalizeUiLangCode,
  getShortLang,
} from '../i18n/translations.js';
import {
  buildLanguageSelectorOptions as webBuildLanguageSelectorOptions,
  CANONICAL_SELECTOR_LANGUAGES as WEB_CANONICAL_LANGUAGES,
} from '../../../frontend/src/i18n/languageSelectorModel.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ANDROID_SRC = path.resolve(__dirname, '..');

test('Phase 8.8.147 Android (1-4): Bottom-sheet LanguageSelector exposes 8 chat / 7 UI native options, selected state, and no locale brackets', () => {
  const chatOpts = buildLanguageSelectorOptions({ mode: 'chat', includeAuto: true });
  const uiOpts = buildLanguageSelectorOptions({ mode: 'ui', includeAuto: false });
  const voiceOpts = buildLanguageSelectorOptions({ mode: 'voice', includeAuto: false });

  assert.deepEqual(chatOpts.map((o) => o.value), ['auto', 'en', 'hi', 'ur', 'pa', 'as', 'ta', 'te']);
  assert.deepEqual(uiOpts.map((o) => o.value), ['en-IN', 'hi-IN', 'ur-IN', 'pa-IN', 'as-IN', 'ta-IN', 'te-IN']);
  assert.deepEqual(voiceOpts.map((o) => o.value), ['en-IN', 'hi-IN', 'ur-IN', 'pa-IN', 'as-IN', 'ta-IN', 'te-IN']);

  assert.equal(chatOpts[0].primaryLabel, 'Auto');
  assert.equal(chatOpts[0].secondaryLabel, 'Detect automatically');
  assert.equal(chatOpts[0].description, AUTO_OPTION_DESCRIPTION);
  assert.deepEqual(
    chatOpts.slice(1).map((o) => [o.primaryLabel, o.secondaryLabel, o.modeBadge]),
    [
      ['English', '', 'Manual'],
      ['हिन्दी', 'Hindi', 'Manual'],
      ['اردو', 'Urdu', 'Manual'],
      ['ਪੰਜਾਬੀ', 'Punjabi', 'Manual'],
      ['অসমীয়া', 'Assamese', 'Manual'],
      ['தமிழ்', 'Tamil', 'Manual'],
      ['తెలుగు', 'Telugu', 'Manual'],
    ]
  );

  for (const opt of [...chatOpts, ...uiOpts, ...voiceOpts]) {
    assert.ok(!/\([a-z]{2}-[A-Z]{2}\)|\[[a-z]{2}-[A-Z]{2}\]/.test(opt.primaryLabel));
  }

  const selectorSrc = fs.readFileSync(path.join(ANDROID_SRC, 'components/LanguageSelector.jsx'), 'utf8');
  assert.ok(selectorSrc.includes('onRequestClose={() => setIsOpen(false)}'), 'Supports Android back button dismissal');
  assert.ok(selectorSrc.includes('accessibilityRole="radio"'));
  assert.ok(selectorSrc.includes('accessibilityState={{ selected: isSelected }}'));
  assert.ok(selectorSrc.includes('minHeight: 54'), 'Comfortable touch targets on options');
  assert.ok(selectorSrc.includes('CheckIcon'));
});

test('Phase 8.8.147 Android (5-12): MessageComposer, Settings, RTL, AsyncStorage independence & Auto preservation', () => {
  const composerSrc = fs.readFileSync(path.join(ANDROID_SRC, 'components/MessageComposer.jsx'), 'utf8');
  const appSettingsSrc = fs.readFileSync(path.join(ANDROID_SRC, 'screens/ApplicationSettingsScreen.jsx'), 'utf8');
  const settingsSrc = fs.readFileSync(path.join(ANDROID_SRC, 'screens/SettingsScreen.jsx'), 'utf8');
  const ctxSrc = fs.readFileSync(path.join(ANDROID_SRC, 'i18n/LanguageContext.jsx'), 'utf8');

  // MessageComposer renders native bottom sheet modal with independent AI & Voice sections + back dismissal
  assert.ok(composerSrc.includes('composer-language-sheet'));
  assert.ok(composerSrc.includes('onRequestClose={() => setShowLangMenu(false)}'));
  assert.ok(composerSrc.includes('composer-ai-lang-option-'));
  assert.ok(composerSrc.includes('composer-voice-lang-option-'));
  assert.ok(composerSrc.includes('accessibilityState={{ expanded: showLangMenu }}'));
  assert.ok(composerSrc.includes('setChatLanguagePref(opt.value)'));
  assert.ok(composerSrc.includes('setSelectedLang(opt.value)'));

  // ApplicationSettingsScreen and SettingsScreen wire polished LanguageSelector for UI, AI, and Voice independently
  assert.ok(appSettingsSrc.includes('app-settings-ui-lang-select'));
  assert.ok(appSettingsSrc.includes('app-settings-ai-lang-select'));
  assert.ok(appSettingsSrc.includes('app-settings-voice-lang-select'));
  assert.ok(settingsSrc.includes('settings-app-lang-select'));
  assert.ok(settingsSrc.includes('settings-ai-chat-lang-select'));
  assert.ok(settingsSrc.includes('settings-voice-lang-select'));
  assert.ok(!settingsSrc.includes('{lang.nativeLabel} ({lang.code})'));
  assert.ok(!appSettingsSrc.includes('{lang.nativeLabel} ({lang.code})'));

  // AsyncStorage keeps all 3 keys independent and normalizes missing/invalid fallbacks safely
  assert.ok(ctxSrc.includes("APP_LANG: 'yatra_app_lang'"));
  assert.ok(ctxSrc.includes("VOICE_LANG: 'yatra_voice_lang'"));
  assert.ok(ctxSrc.includes("CHAT_LANG: 'yatra_chat_lang'"));
  assert.equal(resolveSelectedLanguageOption(buildLanguageSelectorOptions({ mode: 'chat', includeAuto: true }), 'auto')?.value, 'auto');
  assert.equal(normalizeUiLangCode('corrupt-value'), 'en-IN');

  // Urdu RTL checks & non-leakage
  assert.equal(getShortLang('ur-IN'), 'ur');
  assert.equal(getShortLang('hi-IN'), 'hi');
  assert.equal(SUPPORTED_UI_LANGUAGES.find((l) => l.code === 'ur-IN')?.dir, 'rtl');
  assert.equal(SUPPORTED_UI_LANGUAGES.find((l) => l.code === 'pa-IN')?.dir, 'ltr');
  assert.equal(AI_CHAT_LANGUAGES.length, 8);

  // Cross-platform parity between Android and Web
  assert.deepEqual(CANONICAL_SELECTOR_LANGUAGES, WEB_CANONICAL_LANGUAGES);
  assert.deepEqual(
    buildLanguageSelectorOptions({ mode: 'chat', includeAuto: true }),
    webBuildLanguageSelectorOptions({ mode: 'chat', includeAuto: true })
  );
});


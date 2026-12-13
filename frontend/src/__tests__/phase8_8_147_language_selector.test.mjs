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
  getNextKeyboardIndex,
} from '../i18n/languageSelectorModel.js';
import {
  SUPPORTED_UI_LANGUAGES,
  AI_CHAT_LANGUAGES,
  normalizeUiLangCode,
  getShortLang,
} from '../i18n/translations.js';
import {
  buildLanguageSelectorOptions as androidBuildLanguageSelectorOptions,
  CANONICAL_SELECTOR_LANGUAGES as ANDROID_CANONICAL_LANGUAGES,
} from '../../../android/src/i18n/languageSelectorModel.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FRONTEND_SRC = path.resolve(__dirname, '..');

test('Phase 8.8.147 Web (1-3): Selector renders exact 8 chat / 7 UI choices with native scripts, clear selected indicator, and no primary locale brackets', () => {
  const chatOpts = buildLanguageSelectorOptions({ mode: 'chat', includeAuto: true });
  const uiOpts = buildLanguageSelectorOptions({ mode: 'ui', includeAuto: false });
  const voiceOpts = buildLanguageSelectorOptions({ mode: 'voice', includeAuto: false });

  assert.deepEqual(
    chatOpts.map((o) => o.value),
    ['auto', 'en', 'hi', 'ur', 'pa', 'as', 'ta', 'te']
  );
  assert.deepEqual(
    uiOpts.map((o) => o.value),
    ['en-IN', 'hi-IN', 'ur-IN', 'pa-IN', 'as-IN', 'ta-IN', 'te-IN']
  );
  assert.deepEqual(
    voiceOpts.map((o) => o.value),
    ['en-IN', 'hi-IN', 'ur-IN', 'pa-IN', 'as-IN', 'ta-IN', 'te-IN']
  );

  // Exact native-script display names and Auto description
  assert.equal(chatOpts[0].primaryLabel, 'Auto');
  assert.equal(chatOpts[0].secondaryLabel, 'Detect automatically');
  assert.equal(chatOpts[0].description, 'Automatically detect the language of your message.');
  assert.equal(chatOpts[0].modeBadge, 'Auto');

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

  // Primary labels do NOT expose raw technical locale codes like [en-IN] / [hi-IN]
  for (const opt of [...chatOpts, ...uiOpts, ...voiceOpts]) {
    assert.ok(!/\[[a-z]{2}-[A-Z]{2}\]/.test(opt.primaryLabel));
    assert.ok(!/\[[a-z]{2}-[A-Z]{2}\]/.test(opt.secondaryLabel));
  }

  const selectorSrc = fs.readFileSync(path.join(FRONTEND_SRC, 'components/common/LanguageSelector.jsx'), 'utf8');
  assert.ok(selectorSrc.includes('aria-selected={isSelected}'));
  assert.ok(selectorSrc.includes('<Check'));
  assert.ok(selectorSrc.includes('selectedOption?.modeBadge'));
});

test('Phase 8.8.147 Web (4-7): Keyboard navigation, focus return, dismissal preservation & Auto honesty', () => {
  const selectorSrc = fs.readFileSync(path.join(FRONTEND_SRC, 'components/common/LanguageSelector.jsx'), 'utf8');
  const ctxSrc = fs.readFileSync(path.join(FRONTEND_SRC, 'i18n/LanguageContext.jsx'), 'utf8');

  // Keyboard navigation sequence
  assert.equal(getNextKeyboardIndex(0, 'ArrowDown', 5), 1);
  assert.equal(getNextKeyboardIndex(4, 'ArrowDown', 5), 0);
  assert.equal(getNextKeyboardIndex(0, 'ArrowUp', 5), 4);
  assert.equal(getNextKeyboardIndex(2, 'Home', 5), 0);
  assert.equal(getNextKeyboardIndex(1, 'End', 5), 4);

  // Dismissal (Escape & outside click) closes without calling onChange, returns focus to trigger
  assert.ok(selectorSrc.includes("if (event.key === 'Escape')"));
  assert.ok(selectorSrc.includes('triggerRef.current?.focus()'));
  assert.ok(selectorSrc.includes('mousedown'));
  assert.ok(selectorSrc.includes('role="listbox"'));
  assert.ok(selectorSrc.includes('role="option"'));

  // Viewport safety & upward flip for bottom composer
  assert.ok(selectorSrc.includes("maxWidth: 'calc(100vw - 24px)'"));
  assert.ok(selectorSrc.includes("maxHeight: 'min(360px, 70vh)'"));
  assert.ok(selectorSrc.includes("openDirection === 'up'"));

  // Auto remains 'auto' cleanly and does not convert into 'en'
  const autoResolved = resolveSelectedLanguageOption(
    buildLanguageSelectorOptions({ mode: 'chat', includeAuto: true }),
    'auto'
  );
  assert.equal(autoResolved.value, 'auto');
  assert.equal(autoResolved.isAuto, true);
  assert.equal(autoResolved.description, AUTO_OPTION_DESCRIPTION);
  assert.ok(ctxSrc.includes("['en', 'hi', 'ur', 'pa', 'as', 'ta', 'te'].includes(short)"));
});

test('Phase 8.8.147 Web (8-12): Independent UI/AI/Voice preferences, storage restoration, Urdu RTL, and parent wiring', () => {
  const headerSrc = fs.readFileSync(path.join(FRONTEND_SRC, 'components/chat/ChatHeader.jsx'), 'utf8');
  const composerSrc = fs.readFileSync(path.join(FRONTEND_SRC, 'components/chat/MessageComposer.jsx'), 'utf8');
  const appSettingsSrc = fs.readFileSync(path.join(FRONTEND_SRC, 'components/ApplicationSettingsView.jsx'), 'utf8');
  const settingsSrc = fs.readFileSync(path.join(FRONTEND_SRC, 'components/SettingsView.jsx'), 'utf8');
  const ctxSrc = fs.readFileSync(path.join(FRONTEND_SRC, 'i18n/LanguageContext.jsx'), 'utf8');

  // All 4 Web host components wire LanguageSelector while preserving exact test IDs & independent handlers
  assert.ok(headerSrc.includes('header-lang-select') && headerSrc.includes('setAppLanguage'));
  assert.ok(composerSrc.includes('composer-lang-select') && composerSrc.includes('composer-ai-lang-select'));
  assert.ok(composerSrc.includes("openDirection=\"up\""));
  assert.ok(appSettingsSrc.includes('app-settings-ui-lang-select') && appSettingsSrc.includes('app-settings-ai-lang-select') && appSettingsSrc.includes('app-settings-voice-lang-select'));
  assert.ok(settingsSrc.includes('settings-app-lang-select') && settingsSrc.includes('settings-ai-chat-lang-select') && settingsSrc.includes('settings-voice-lang-select'));
  assert.ok(!settingsSrc.includes('[en-IN]') && !settingsSrc.includes('[hi-IN]') && !settingsSrc.includes('[ur-IN]') && !settingsSrc.includes('[pa-IN]'));

  // Independent persistence keys in LanguageContext
  assert.ok(ctxSrc.includes("const APP_LANG_KEY = 'yatra_app_lang'"));
  assert.ok(ctxSrc.includes("const VOICE_LANG_KEY = 'yatra_voice_lang'"));
  assert.ok(ctxSrc.includes("const CHAT_LANG_KEY = 'yatra_chat_lang'"));

  // Safe normalization & Urdu -> English -> Urdu RTL semantics
  assert.equal(normalizeUiLangCode('invalid-locale'), 'en-IN');
  assert.equal(getShortLang('ur-IN'), 'ur');
  assert.equal(getShortLang('en-IN'), 'en');
  assert.equal(SUPPORTED_UI_LANGUAGES.find((l) => l.code === 'ur-IN')?.dir, 'rtl');
  assert.equal(SUPPORTED_UI_LANGUAGES.find((l) => l.code === 'hi-IN')?.dir, 'ltr');
  assert.equal(AI_CHAT_LANGUAGES.length, 8);

  // Cross-platform parity between Web and Android option definitions
  assert.deepEqual(CANONICAL_SELECTOR_LANGUAGES, ANDROID_CANONICAL_LANGUAGES);
  assert.deepEqual(
    buildLanguageSelectorOptions({ mode: 'chat', includeAuto: true }),
    androidBuildLanguageSelectorOptions({ mode: 'chat', includeAuto: true })
  );
  assert.deepEqual(
    buildLanguageSelectorOptions({ mode: 'voice', includeAuto: false }),
    androidBuildLanguageSelectorOptions({ mode: 'voice', includeAuto: false })
  );
});


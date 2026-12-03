import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { TRANSLATIONS } from '../i18n/translations.js';
import {
  SPEECH_SPEED_OPTIONS,
  getProsodyForLocale,
  normalizeSpeechSpeed,
  speakWebText,
} from '../utils/tts.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SRC_DIR = path.resolve(__dirname, '..');

test('Phase 8.8.75 Web — Translation dictionary 100% key parity for Application & Server Settings', () => {
  const enKeys = Object.keys(TRANSLATIONS.en);
  assert.ok(enKeys.includes('nav.appSettings'));
  assert.ok(enKeys.includes('nav.serverSettings'));
  assert.ok(enKeys.includes('appSettings.speechSpeedLabel'));
  assert.ok(enKeys.includes('appSettings.appearanceCard'));

  for (const lang of ['hi', 'ur', 'pa']) {
    const dict = TRANSLATIONS[lang];
    for (const k of enKeys) {
      assert.ok(typeof dict[k] === 'string' && dict[k].trim().length > 0, `Missing Web translation key ${k} in ${lang}`);
    }
  }
});

test('Phase 8.8.75 Web — Speech speed scales prosody safely while preserving 1.0x Phase 8.8.70 defaults', async () => {
  assert.equal(SPEECH_SPEED_OPTIONS.length, 5);
  assert.equal(normalizeSpeechSpeed('bad'), 1.0);
  assert.equal(normalizeSpeechSpeed(2.5), 1.35);
  assert.equal(getProsodyForLocale('en-IN', 1.0).rate, 0.96);
  assert.equal(getProsodyForLocale('hi-IN', 1.0).rate, 0.92);
  assert.equal(getProsodyForLocale('ur-IN', 1.0).rate, 0.9);
  assert.ok(getProsodyForLocale('hi-IN', 0.75).rate < 0.92);
  assert.ok(getProsodyForLocale('hi-IN', 1.25).rate > 0.92);

  const spokenRates = [];
  const fakeSynth = {
    getVoices: () => [{ name: 'Google हिन्दी', lang: 'hi-IN', localService: true }],
    speak: (utter) => {
      spokenRates.push(utter.rate);
      utter.onstart?.();
      utter.onend?.();
    },
    cancel: () => {},
  };
  class FakeUtterance {
    constructor(text) {
      this.text = text;
    }
  }

  const res = await speakWebText(
    'जय माता दी। कटरा मौसम साफ है।',
    { ownerId: 'speed-test', metadata: { tts_locale: 'hi-IN' }, speechSpeed: 1.25 },
    { synth: fakeSynth, UtteranceCtor: FakeUtterance }
  );
  assert.equal(res.ok, true);
  assert.equal(spokenRates[0], getProsodyForLocale('hi-IN', 1.25).rate);
});

test('Phase 8.8.75 Web — Application Settings vs Server Settings strict sidebar & view separation', () => {
  const drawerCode = fs.readFileSync(path.join(SRC_DIR, 'components', 'chat', 'HistoryDrawer.jsx'), 'utf8');
  const appCode = fs.readFileSync(path.join(SRC_DIR, 'App.jsx'), 'utf8');
  const appSettingsCode = fs.readFileSync(path.join(SRC_DIR, 'components', 'ApplicationSettingsView.jsx'), 'utf8');
  const serverSettingsCode = fs.readFileSync(path.join(SRC_DIR, 'components', 'SettingsView.jsx'), 'utf8');
  const ctxCode = fs.readFileSync(path.join(SRC_DIR, 'i18n', 'LanguageContext.jsx'), 'utf8');
  const msgItemCode = fs.readFileSync(path.join(SRC_DIR, 'components', 'chat', 'MessageItem.jsx'), 'utf8');

  // Separate sidebar options
  assert.ok(drawerCode.includes('sidebar-footer-app-settings'), 'Sidebar exposes dedicated Application Settings trigger');
  assert.ok(drawerCode.includes('sidebar-footer-settings'), 'Sidebar preserves Server Settings trigger');
  assert.ok(appCode.includes("activeTab === 'app-settings'") && appCode.includes('ApplicationSettingsView'));

  // Unified LanguageContext state
  assert.ok(ctxCode.includes('yatra_speech_speed') && ctxCode.includes('yatra_appearance_theme'));
  assert.ok(ctxCode.includes('setSpeechSpeed') && ctxCode.includes('setAppearanceTheme'));

  // MessageItem forwards speechSpeed from unified LanguageContext
  assert.ok(msgItemCode.includes('speechSpeed'));

  // ApplicationSettingsView contains UI/AI/Voice/Speed/Theme controls and NO Server/Backend URL logic
  assert.ok(appSettingsCode.includes('app-settings-ui-lang-select'));
  assert.ok(appSettingsCode.includes('app-settings-ai-lang-select'));
  assert.ok(appSettingsCode.includes('app-settings-voice-lang-select'));
  assert.ok(appSettingsCode.includes('app-settings-speed-'));
  assert.ok(appSettingsCode.includes('app-settings-theme-'));
  assert.equal(appSettingsCode.includes('getApiBaseUrl'), false, 'ApplicationSettingsView must not access/modify server URL');
  assert.equal(appSettingsCode.includes('setRuntimeApiUrl'), false, 'ApplicationSettingsView must not modify server config');

  // Server settings keeps server connection intact
  assert.ok(serverSettingsCode.includes('getApiBaseUrl') && serverSettingsCode.includes('settings-ai-chat-lang-select'));
});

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
  speakAndroidText,
} from '../utils/tts.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SRC_DIR = path.resolve(__dirname, '..');

test('Phase 8.8.75 Android — Translation dictionary 100% key parity across en, hi, ur, pa', () => {
  const enKeys = Object.keys(TRANSLATIONS.en);
  assert.ok(enKeys.includes('nav.appSettings'));
  assert.ok(enKeys.includes('nav.serverSettings'));
  assert.ok(enKeys.includes('appSettings.speechSpeedLabel'));
  assert.ok(enKeys.includes('appSettings.appearanceCard'));

  for (const lang of ['hi', 'ur', 'pa']) {
    const dict = TRANSLATIONS[lang];
    for (const k of enKeys) {
      assert.ok(typeof dict[k] === 'string' && dict[k].trim().length > 0, `Missing Android key ${k} in ${lang}`);
    }
  }
});

test('Phase 8.8.75 Android — Speech speed scales prosody cleanly while keeping 1.0x Phase 8.8.70 defaults', async () => {
  assert.equal(SPEECH_SPEED_OPTIONS.length, 5);
  assert.equal(normalizeSpeechSpeed(undefined), 1.0);
  assert.equal(getProsodyForLocale('en-IN', 1.0).rate, 0.96);
  assert.equal(getProsodyForLocale('hi-IN', 1.0).rate, 0.92);
  assert.equal(getProsodyForLocale('ur-IN', 1.0).rate, 0.9);
  assert.ok(getProsodyForLocale('pa-IN', 1.25).rate > 0.92);

  const spokenRates = [];
  const fakeSpeech = {
    getAvailableVoicesAsync: async () => [{ identifier: 'pa-in-x-pac', name: 'Punjabi', language: 'pa-IN' }],
    speak: (_txt, opts) => {
      spokenRates.push(opts.rate);
      opts.onStart?.();
      opts.onDone?.();
    },
    stop: async () => {},
  };

  const res = await speakAndroidText(
    'ਜੈ ਮਾਤਾ ਦੀ। ਕਟਰਾ ਮੌਸਮ ਸਾਫ਼ ਹੈ।',
    { ownerId: 'android-speed', metadata: { tts_locale: 'pa-IN' }, speechSpeed: 0.75 },
    { speech: fakeSpeech }
  );
  assert.equal(res.ok, true);
  assert.equal(spokenRates[0], getProsodyForLocale('pa-IN', 0.75).rate);
});

test('Phase 8.8.75 Android — Separate Application Settings vs Server Settings & unified context', () => {
  const drawerCode = fs.readFileSync(path.join(SRC_DIR, 'components', 'SidebarDrawer.jsx'), 'utf8');
  const navCode = fs.readFileSync(path.join(SRC_DIR, 'navigation', 'AppNavigator.jsx'), 'utf8');
  const chatCode = fs.readFileSync(path.join(SRC_DIR, 'screens', 'ChatScreen.jsx'), 'utf8');
  const appSettingsCode = fs.readFileSync(path.join(SRC_DIR, 'screens', 'ApplicationSettingsScreen.jsx'), 'utf8');
  const serverSettingsCode = fs.readFileSync(path.join(SRC_DIR, 'screens', 'SettingsScreen.jsx'), 'utf8');
  const ctxCode = fs.readFileSync(path.join(SRC_DIR, 'i18n', 'LanguageContext.jsx'), 'utf8');
  const bubbleCode = fs.readFileSync(path.join(SRC_DIR, 'components', 'ChatBubble.jsx'), 'utf8');

  assert.ok(drawerCode.includes('Application Settings') && drawerCode.includes('Server Settings'));
  assert.ok(drawerCode.includes('onOpenAppSettings') && drawerCode.includes('onOpenSettings'));
  assert.ok(navCode.includes('name="ApplicationSettings"') && navCode.includes('name="SettingsModal"'));
  assert.ok(chatCode.includes("navigation.navigate('ApplicationSettings')"));

  assert.ok(ctxCode.includes('yatra_speech_speed') && ctxCode.includes('yatra_appearance_theme'));
  assert.ok(bubbleCode.includes('speechSpeed'));

  // ApplicationSettingsScreen manages preferences without modifying or exposing server config
  assert.ok(appSettingsCode.includes('setAppLanguage') && appSettingsCode.includes('setSpeechSpeed') && appSettingsCode.includes('setAppearanceTheme'));
  assert.equal(appSettingsCode.includes('getRuntimeApiUrl'), false);
  assert.equal(appSettingsCode.includes('setRuntimeApiUrl'), false);
  assert.equal(appSettingsCode.includes('checkBackendHealth'), false);

  // Server SettingsScreen retains backend diagnostics & tunnel configuration
  assert.ok(serverSettingsCode.includes('Configure Backend & Tunnel') && serverSettingsCode.includes('runHealthTest'));
});


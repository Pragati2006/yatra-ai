import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  SUPPORTED_VOICE_LANGUAGES,
  VOICE_STATES,
  getVoiceLanguageMeta,
  isLocaleSupportedByDeviceList,
  loadNativeSpeechRecognitionModule,
  mapVoiceRecognitionError,
  mergeTranscriptWithDraft,
  normalizeVoiceLocale,
  startDirectNativeVoiceSession,
} from '../utils/voiceInput.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ANDROID_ROOT = path.resolve(__dirname, '..', '..');

function createMockSpeechModule({
  available = true,
  initialPerm = { granted: false },
  requestedPerm = { granted: true },
  supportedLocales = { locales: ['en-IN', 'hi-IN', 'ur-IN', 'pa-IN'], installedLocales: ['en-IN', 'hi-IN'] },
} = {}) {
  const listeners = new Map();
  const calls = {
    startedWith: null,
    stopped: 0,
    aborted: 0,
    requestedPermissions: 0,
  };

  return {
    calls,
    listeners,
    isRecognitionAvailable: () => available,
    getPermissionsAsync: async () => initialPerm,
    requestPermissionsAsync: async () => {
      calls.requestedPermissions += 1;
      return requestedPerm;
    },
    getSupportedLocales: async () => supportedLocales,
    addListener: (eventName, cb) => {
      if (!listeners.has(eventName)) listeners.set(eventName, new Set());
      listeners.get(eventName).add(cb);
      return {
        remove: () => listeners.get(eventName)?.delete(cb),
      };
    },
    emit: (eventName, payload) => {
      for (const cb of [...(listeners.get(eventName) || [])]) {
        cb(payload);
      }
    },
    start: (options) => {
      calls.startedWith = options;
      for (const cb of [...(listeners.get('start') || [])]) {
        cb(null);
      }
    },
    stop: () => {
      calls.stopped += 1;
    },
    abort: () => {
      calls.aborted += 1;
      for (const cb of [...(listeners.get('error') || [])]) {
        cb({ error: 'aborted', message: 'Aborted' });
      }
    },
  };
}

test('Phase 8.8.121: Supports en-IN, hi-IN, ur-IN, pa-IN, as-IN, ta-IN, and te-IN locales independently', () => {
  assert.deepEqual(
    SUPPORTED_VOICE_LANGUAGES.map((l) => l.code),
    ['en-IN', 'hi-IN', 'ur-IN', 'pa-IN', 'as-IN', 'ta-IN', 'te-IN']
  );
  assert.equal(normalizeVoiceLocale('en_IN'), 'en-IN');
  assert.equal(normalizeVoiceLocale('hi'), 'hi-IN');
  assert.equal(normalizeVoiceLocale('ur-IN'), 'ur-IN');
  assert.equal(normalizeVoiceLocale('pa'), 'pa-IN');
  assert.equal(getVoiceLanguageMeta('hi-IN').shortLabel, 'HI');
});

test('Phase 8.8.121: Permission denial returns retryable PERMISSION_DENIED without starting mic', async () => {
  const mock = createMockSpeechModule({
    initialPerm: { granted: false },
    requestedPerm: { granted: false },
  });
  const errors = [];
  const states = [];

  const session = await startDirectNativeVoiceSession({
    lang: 'hi-IN',
    speechModule: mock,
    onStateChange: (s) => states.push(s),
    onError: (err) => errors.push(err),
  });

  assert.equal(session, null);
  assert.equal(mock.calls.requestedPermissions, 1);
  assert.equal(mock.calls.startedWith, null);
  assert.equal(errors[0]?.category, 'PERMISSION_DENIED');
  assert.equal(errors[0]?.canRetry, true);
  assert.ok(states.includes(VOICE_STATES.REQUESTING_PERMISSION));
  assert.equal(states[states.length - 1], VOICE_STATES.ERROR);
});

test('Phase 8.8.121: Unavailable native module or recognizer fails gracefully without throwing', async () => {
  assert.equal(loadNativeSpeechRecognitionModule({ speechModule: null }), null);

  const errNoMod = [];
  const sessionNoMod = await startDirectNativeVoiceSession({
    lang: 'en-IN',
    speechModule: {},
    onError: (e) => errNoMod.push(e),
  });
  assert.equal(sessionNoMod, null);
  assert.equal(errNoMod[0]?.category, 'REBUILD_REQUIRED');
  assert.equal(errNoMod[0]?.suggestKeyboardFallback, true);

  const unavailableMock = createMockSpeechModule({ available: false });
  const errUnavailable = [];
  const sessionUnavailable = await startDirectNativeVoiceSession({
    lang: 'ur-IN',
    speechModule: unavailableMock,
    onError: (e) => errUnavailable.push(e),
  });
  assert.equal(sessionUnavailable, null);
  assert.equal(errUnavailable[0]?.category, 'MICROPHONE_UNAVAILABLE');
});

test('Phase 8.8.121: Partial and final transcripts merge cleanly without duplication or auto-send', async () => {
  const mock = createMockSpeechModule({
    initialPerm: { granted: true },
  });
  const updates = [];
  const finals = [];

  assert.equal(mergeTranscriptWithDraft('Morning', 'Katra weather'), 'Morning Katra weather');
  assert.equal(mergeTranscriptWithDraft('', 'Jai Mata Di'), 'Jai Mata Di');

  const session = await startDirectNativeVoiceSession({
    lang: 'pa-IN',
    baseDraft: 'Tomorrow:',
    speechModule: mock,
    onTranscriptChange: (merged, meta) => updates.push({ merged, ...meta }),
    onFinalTranscript: (merged, meta) => finals.push({ merged, ...meta }),
  });

  assert.ok(session);
  assert.equal(mock.calls.startedWith.lang, 'pa-IN');
  assert.equal(mock.calls.startedWith.interimResults, true);
  assert.deepEqual(mock.calls.startedWith.recordingOptions, { persist: false });

  mock.emit('result', { isFinal: false, results: [{ transcript: 'Katra' }] });
  mock.emit('result', { isFinal: false, results: [{ transcript: 'Katra weather' }] });
  mock.emit('result', { isFinal: true, results: [{ transcript: 'Katra weather forecast' }] });

  assert.deepEqual(updates.map((u) => u.merged), [
    'Tomorrow: Katra',
    'Tomorrow: Katra weather',
    'Tomorrow: Katra weather forecast',
  ]);
  assert.equal(finals.length, 1);
  assert.equal(finals[0].merged, 'Tomorrow: Katra weather forecast');
  assert.equal(mock.listeners.get('result')?.size || 0, 0, 'Finalization must clean up native listeners');
});

test('Phase 8.8.121: Stop finalizes while Cancel aborts and restores original draft', async () => {
  const mock = createMockSpeechModule({ initialPerm: { granted: true } });
  let restored = null;
  const states = [];

  const session = await startDirectNativeVoiceSession({
    lang: 'ur-IN',
    baseDraft: 'Existing note',
    speechModule: mock,
    onStateChange: (s) => states.push(s),
    onCancel: (draft) => {
      restored = draft;
    },
  });

  mock.emit('result', { isFinal: false, results: [{ transcript: 'partial words' }] });
  session.stop();
  assert.equal(mock.calls.stopped, 1);
  assert.ok(states.includes(VOICE_STATES.PROCESSING));

  session.cancel();
  assert.equal(mock.calls.aborted, 1);
  assert.equal(restored, 'Existing note');
  assert.equal(states[states.length - 1], VOICE_STATES.IDLE);
});

test('Phase 8.8.121: Error mapping handles network, unsupported locale, hardware, and no-speech states', () => {
  assert.equal(mapVoiceRecognitionError('network').category, 'NETWORK_ERROR');
  assert.equal(mapVoiceRecognitionError('language-not-supported', '', 'pa-IN').category, 'LANGUAGE_UNAVAILABLE');
  assert.equal(mapVoiceRecognitionError('audio-capture').category, 'MIC_HARDWARE_ERROR');
  assert.equal(mapVoiceRecognitionError('no-speech').category, 'NO_SPEECH');
  assert.equal(mapVoiceRecognitionError('aborted').category, 'CANCELLED');
  assert.equal(isLocaleSupportedByDeviceList('pa-IN', { locales: ['en-IN', 'hi-IN'] }), false);
  assert.equal(isLocaleSupportedByDeviceList('pa-IN', { locales: ['en-IN', 'pa'] }), true);
});

test('Phase 8.8.121: MessageComposer never opens keyboard automatically on mic tap and configures plugin', () => {
  const composerCode = fs.readFileSync(
    path.join(ANDROID_ROOT, 'src', 'components', 'MessageComposer.jsx'),
    'utf8'
  );
  const appJson = JSON.parse(fs.readFileSync(path.join(ANDROID_ROOT, 'app.json'), 'utf8'));

  assert.doesNotMatch(
    composerCode,
    /Android Keyboard Voice Input|Alert\.alert\(/,
    'Mic press must start direct in-app recognition instead of keyboard Alert modal'
  );
  assert.match(composerCode, /startDirectNativeVoiceSession/);
  assert.match(composerCode, /cancelListening/);
  assert.match(composerCode, /stopListening/);
  assert.match(composerCode, /chatLanguagePref/);
  assert.match(composerCode, /voiceLanguage/);

  // Only manual error fallback helper calls inputRef.current?.focus(), never handleMicPress
  const micHandlerSection = composerCode.slice(
    composerCode.indexOf('const handleMicPress'),
    composerCode.indexOf('const activeLang =')
  );
  assert.doesNotMatch(micHandlerSection, /\.focus\(\)/, 'Mic handler must never auto-focus input/open keyboard');

  const plugins = appJson?.expo?.plugins || [];
  const speechPlugin = plugins.find((p) => (Array.isArray(p) ? p[0] : p) === 'expo-speech-recognition');
  assert.ok(speechPlugin, 'app.json must configure expo-speech-recognition config plugin');
  assert.ok(appJson.expo.android.permissions.includes('android.permission.RECORD_AUDIO'));
});


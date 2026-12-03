import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  TTS_PROSODY,
  TTS_PREVIEW_SAMPLES,
  prepareSpeechText,
  resolveMessageTtsLocale,
  splitSpeechSegments,
  selectBestNativeVoice,
  loadAndroidVoices,
  inspectAndroidVoiceSupport,
  speakAndroidText,
  stopAndroidSpeech,
  previewAndroidLanguageVoice,
  subscribeAndroidTts,
  getAndroidTtsSnapshot,
} from '../utils/tts.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SRC_DIR = path.resolve(__dirname, '..');

function createMockExpoSpeech(voices = [], opts = {}) {
  const calls = [];
  let stopCount = 0;
  let discoverCalls = 0;

  return {
    getAvailableVoicesAsync: async () => {
      discoverCalls += 1;
      if (opts.emptyFirstCall && discoverCalls === 1) return [];
      if (opts.throwOnDiscover) throw new Error('TTS service unavailable');
      return voices;
    },
    speak: (text, options) => {
      calls.push({ text, options });
      options.onStart?.();
    },
    stop: async () => {
      stopCount += 1;
    },
    _getCalls: () => calls,
    _getStopCount: () => stopCount,
    _getDiscoverCalls: () => discoverCalls,
  };
}

const ANDROID_VOICES = [
  { identifier: 'en-us-x-sfg-local', name: 'en-us-x-sfg-local', language: 'en-US', quality: 'Default' },
  { identifier: 'en-in-x-ene-network', name: 'en-in-x-ene-network', language: 'en-IN', quality: 'Enhanced' },
  { identifier: 'hi-in-x-hia-local', name: 'hi-in-x-hia-local', language: 'hi_IN', quality: 'Default' },
  { identifier: 'hi-in-x-hid-network', name: 'hi-in-x-hid-network', language: 'hi-IN', quality: 'Enhanced' },
  { identifier: 'ur-pk-x-urm-network', name: 'ur-pk-x-urm-network', language: 'ur_PK', quality: 'Enhanced' },
  { identifier: 'pa-in-x-pag-local', name: 'pa-in-x-pag-local', language: 'pa-IN', quality: 'Default' },
  // Voice whose name includes language words but whose language is en-US must NEVER match hi/ur/pa
  { identifier: 'Hindi Urdu Punjabi Fake', name: 'Hindi Urdu Punjabi Fake', language: 'en-US', quality: 'Enhanced' },
];

test('Phase 8.8.70 Android TTS — getAvailableVoicesAsync discovery, Enhanced ranking & locale validation', async () => {
  const retryMock = createMockExpoSpeech(ANDROID_VOICES, { emptyFirstCall: true });
  const discovery = await loadAndroidVoices(retryMock, 10);
  assert.equal(discovery.ok, true);
  assert.equal(retryMock._getDiscoverCalls(), 2, 'Retries voice discovery once if initial call returns []');

  const enVoice = selectBestNativeVoice(discovery.voices, 'en-IN');
  assert.equal(enVoice?.voice.identifier, 'en-in-x-ene-network', 'Selects Enhanced en-IN voice');

  const hiVoice = selectBestNativeVoice(discovery.voices, 'hi-IN');
  assert.equal(hiVoice?.voice.identifier, 'hi-in-x-hid-network', 'Prefers Enhanced network hi-IN voice over Default');

  const urVoice = selectBestNativeVoice(discovery.voices, 'ur-IN');
  assert.equal(urVoice?.voice.identifier, 'ur-pk-x-urm-network', 'Normalizes underscore ur_PK for Urdu');

  const paVoice = selectBestNativeVoice(discovery.voices, 'pa-IN');
  assert.equal(paVoice?.voice.identifier, 'pa-in-x-pag-local');

  // Strict locale check: misnamed English voice must never match non-English targets
  const englishOnly = [
    { identifier: 'en-in-x-ene-network', name: 'en-in-x-ene-network', language: 'en-IN', quality: 'Enhanced' },
    { identifier: 'Hindi Urdu Punjabi Fake', name: 'Hindi Urdu Punjabi Fake', language: 'en-US', quality: 'Enhanced' },
  ];
  assert.equal(selectBestNativeVoice(englishOnly, 'hi-IN'), null);
  assert.equal(selectBestNativeVoice(englishOnly, 'ur-IN'), null);
  assert.equal(selectBestNativeVoice(englishOnly, 'pa-IN'), null);
});

test('Phase 8.8.70 Android TTS — Native-script playback, voice identifier, prosody & non-truncated long responses', async () => {
  const cases = [
    {
      locale: 'en-IN',
      text: 'Jai Mata Di. Book your helicopter from Katra to Sanjichhat at [Shrine Board](https://www.maavaishnodevi.org).',
      expectedIdentifier: 'en-in-x-ene-network',
      expectedScriptSnippet: 'Shrine Board',
    },
    {
      locale: 'hi-IN',
      text: 'जय माता दी। कटरा में आज मौसम सुहावना है और भवन मार्ग पर यात्रा सामान्य रूप से चल रही है।',
      expectedIdentifier: 'hi-in-x-hid-network',
      expectedScriptSnippet: 'जय माता दी',
    },
    {
      locale: 'ur-IN',
      text: 'جے ماتا دی۔ کٹرا میں آج موسم خوشگوار ہے اور بھون کا راستہ کھلا ہے۔',
      expectedIdentifier: 'ur-pk-x-urm-network',
      expectedScriptSnippet: 'جے ماتا دی',
    },
    {
      locale: 'pa-IN',
      text: 'ਜੈ ਮਾਤਾ ਦੀ। ਕਟਰਾ ਵਿੱਚ ਅੱਜ ਮੌਸਮ ਸੁਹਾਵਣਾ ਹੈ ਅਤੇ ਭਵਨ ਦਾ ਰਸਤਾ ਖੁੱਲ੍ਹਾ ਹੈ।',
      expectedIdentifier: 'pa-in-x-pag-local',
      expectedScriptSnippet: 'ਜੈ ਮਾਤਾ ਦੀ',
    },
  ];

  for (const c of cases) {
    const speech = createMockExpoSpeech(ANDROID_VOICES);
    const res = await speakAndroidText(
      c.text,
      {
        ownerId: `bubble-${c.locale}`,
        metadata: { tts_locale: c.locale, response_language: c.locale.slice(0, 2) },
      },
      { speech, retryDelayMs: 0 }
    );

    assert.equal(res.ok, true, `${c.locale} Android playback must succeed`);
    const call = speech._getCalls()[0];
    assert.ok(call, 'Speech.speak invoked');
    assert.equal(call.options.voice, c.expectedIdentifier, 'Passes discovered voice identifier');
    assert.equal(call.options.rate, TTS_PROSODY[c.locale].rate);
    assert.equal(call.options.pitch, TTS_PROSODY[c.locale].pitch);
    assert.ok(call.text.includes(c.expectedScriptSnippet));
    assert.ok(!call.text.includes('https://'), 'Removes raw URL before speaking');
    await stopAndroidSpeech({ speech });
  }

  // Long Hindi itinerary (> 1000 chars) chunks smoothly without English truncation tail
  const longHindi = Array(18)
    .fill('दिन 1: कटरा पहुंचकर आरएफआईडी पर्ची प्राप्त करें और विश्राम करें।')
    .join(' ');
  const preparedLong = prepareSpeechText(longHindi);
  const segs = splitSpeechSegments(preparedLong, 'hi-IN', 360);
  assert.ok(segs.length >= 3, 'Long response is split cleanly into multiple natural chunks');
  assert.ok(
    !segs.some((s) => s.text.includes('review the cards below')),
    'Must not append foreign English truncation tail'
  );
});

test('Phase 8.8.70 Android TTS — Stop halts playback & missing voice rejects English fallback cleanly', async () => {
  const englishOnlySpeech = createMockExpoSpeech([
    { identifier: 'en-in-x-ene-network', name: 'en-in-x-ene-network', language: 'en-IN', quality: 'Enhanced' },
  ]);

  for (const lang of ['hi-IN', 'ur-IN', 'pa-IN']) {
    let errObj = null;
    const res = await speakAndroidText(
      TTS_PREVIEW_SAMPLES[lang],
      {
        ownerId: `missing-${lang}`,
        metadata: { tts_locale: lang },
        onError: (err) => {
          errObj = err;
        },
      },
      { speech: englishOnlySpeech, retryDelayMs: 0 }
    );

    assert.equal(res.ok, false);
    assert.equal(res.reason, 'voice_unavailable');
    assert.equal(errObj?.reason, 'voice_unavailable');
    assert.equal(englishOnlySpeech._getCalls().length, 0, `Must NEVER call Speech.speak with English fallback for ${lang}`);
  }

  // Multi-chunk stop and Settings voice inspection/preview
  const speech = createMockExpoSpeech(ANDROID_VOICES);
  const longUrdu = Array(10).fill('جے ماتا دی۔ کٹرا سے بھون تک یاترا کی تفصیل ملاحظہ کریں۔').join(' ');
  const states = [];
  const unsub = subscribeAndroidTts((s) => states.push(s));

  await speakAndroidText(
    longUrdu,
    { ownerId: 'urdu-long', metadata: { tts_locale: 'ur-IN' } },
    { speech, retryDelayMs: 0 }
  );
  assert.equal(getAndroidTtsSnapshot().isSpeaking, true);
  assert.equal(speech._getCalls().length, 1);

  await stopAndroidSpeech({ speech });
  assert.ok(speech._getStopCount() >= 2);
  assert.equal(getAndroidTtsSnapshot().isSpeaking, false);
  // Triggering onDone after stop must not advance to chunk 2
  speech._getCalls()[0].options.onDone?.();
  assert.equal(speech._getCalls().length, 1);
  unsub();

  const supportHi = await inspectAndroidVoiceSupport('hi-IN', { speech, retryDelayMs: 0 });
  assert.equal(supportHi.available, true);
  assert.equal(supportHi.selectedVoice.quality, 'Enhanced');

  const previewRes = await previewAndroidLanguageVoice('hi-IN', {}, { speech, retryDelayMs: 0 });
  assert.equal(previewRes.ok, true);
  assert.equal(previewRes.voiceIdentifier, 'hi-in-x-hid-network');
  await stopAndroidSpeech({ speech });
  assert.ok(states.length > 0);
  assert.equal(resolveMessageTtsLocale('Hello welcome to Katra', { tts_locale: 'en-IN' }), 'en-IN');
});

test('Phase 8.8.70 Android Wiring — Settings preview, ChatScreen blur stop, storage & chatManager metadata', () => {
  const settingsCode = fs.readFileSync(path.join(SRC_DIR, 'screens', 'SettingsScreen.jsx'), 'utf8');
  const chatScreenCode = fs.readFileSync(path.join(SRC_DIR, 'screens', 'ChatScreen.jsx'), 'utf8');
  const bubbleCode = fs.readFileSync(path.join(SRC_DIR, 'components', 'ChatBubble.jsx'), 'utf8');
  const storageCode = fs.readFileSync(path.join(SRC_DIR, 'utils', 'storage.js'), 'utf8');
  const chatMgrCode = fs.readFileSync(path.join(SRC_DIR, 'services', 'chatManager.js'), 'utf8');

  assert.ok(settingsCode.includes('previewAndroidLanguageVoice') && settingsCode.includes('inspectAndroidVoiceSupport'));
  assert.ok(
    settingsCode.includes("addListener('focus'") &&
      settingsCode.includes('refreshVoiceSupport') &&
      settingsCode.includes('focusUnsubscribe') &&
      settingsCode.includes('inFlightRefreshRef'),
    'SettingsScreen refreshes voices on focus, deduplicates calls, and cleans up listener'
  );
  assert.ok(settingsCode.includes("addListener('blur'") && settingsCode.includes('stopAndroidSpeech'));
  assert.ok(chatScreenCode.includes("addListener('blur'") && chatScreenCode.includes('stopAndroidSpeech'));
  assert.ok(
    chatScreenCode.includes('handleStartNewChat') &&
      /handleStartNewChat[\s\S]*?stopAndroidSpeech/.test(chatScreenCode) &&
      /handleSelectConversation[\s\S]*?stopAndroidSpeech/.test(chatScreenCode),
    'ChatScreen stops speech immediately on drawer New Chat and conversation switch'
  );
  assert.ok(bubbleCode.includes('ttsNoticeBox') && bubbleCode.includes('stopAndroidSpeech'));
  assert.ok(storageCode.includes('tts_locale: m.tts_locale') && storageCode.includes('response_language'));
  assert.ok(chatMgrCode.includes('tts_locale:') && chatMgrCode.includes('response_language:'));
});

test('Phase 8.8.72 Android H1 & M3 — English dominance (7 scenarios) & numbered list voice attachment', () => {
  // H1: 7 scenarios
  const enOneHi = 'Show your पर्ची (Parchi) at Banganga before proceeding.';
  assert.equal(resolveMessageTtsLocale(enOneHi, { tts_locale: 'en-IN', response_language: 'en' }), 'en-IN');
  assert.equal(resolveMessageTtsLocale(enOneHi, {}), 'en-IN');

  const enManyHi = 'In Katra, check पर्ची (Parchi), आरती (Aarti), and भवन (Bhawan) schedule before dinner.';
  assert.equal(resolveMessageTtsLocale(enManyHi, { tts_locale: 'en-IN', response_language: 'en' }), 'en-IN');

  const enWithUr = 'Take a cab to شری ماتا ویشنو دیوی Shrine from Jammu station.';
  assert.equal(resolveMessageTtsLocale(enWithUr, { tts_locale: 'en-IN', response_language: 'en' }), 'en-IN');
  assert.equal(resolveMessageTtsLocale(enWithUr, {}), 'en-IN');

  const enWithPa = 'Travel from ਅੰਮ੍ਰਿਤਸਰ (Amritsar) towards Katra and Jammu railway station.';
  assert.equal(resolveMessageTtsLocale(enWithPa, { tts_locale: 'en-IN', response_language: 'en' }), 'en-IN');
  assert.equal(resolveMessageTtsLocale(enWithPa, {}), 'en-IN');

  const hiWithEn = 'आज Train 22439 Vande Bharat Express समय पर कटरा पहुंच रही है और यात्रा सामान्य है।';
  assert.equal(resolveMessageTtsLocale(hiWithEn, { tts_locale: 'hi-IN', response_language: 'hi' }), 'hi-IN');

  const urWithEn = 'آج Train 22439 Vande Bharat Express وقت پر کٹرا پہنچ رہی ہے اور سفر جاری ہے۔';
  assert.equal(resolveMessageTtsLocale(urWithEn, { tts_locale: 'ur-IN', response_language: 'ur' }), 'ur-IN');

  const paWithEn = 'ਅੱਜ Train 22439 Vande Bharat Express ਸਮੇਂ ਸਿਰ ਕਟਰਾ ਪਹੁੰਚ ਰਹੀ ਹੈ ਅਤੇ ਦਰਸ਼ਨ ਖੁੱਲ੍ਹੇ ਹਨ।';
  assert.equal(resolveMessageTtsLocale(paWithEn, { tts_locale: 'pa-IN', response_language: 'pa' }), 'pa-IN');

  // M3: Numbered English lists inside Hindi, Urdu, and Punjabi responses
  for (const locale of ['hi-IN', 'ur-IN', 'pa-IN']) {
    const header =
      locale === 'hi-IN'
        ? 'यात्रा के मुख्य चरण:'
        : locale === 'ur-IN'
        ? 'سفر کے اہم مراحل:'
        : 'ਯਾਤਰਾ ਦੇ ਮੁੱਖ ਕਦਮ:';
    const prep = prepareSpeechText(`${header}\n1. Book Yatra Parchi online.\n2. Collect RFID card at Katra.`);
    const segs = splitSpeechSegments(prep, locale);
    assert.ok(!segs.some((s) => /^\d+\.$/.test(s.text.trim())), 'Standalone number prefix must not isolate');
    const enSeg = segs.find((s) => s.text.includes('1. Book Yatra Parchi online.'));
    assert.ok(enSeg, `Numbered English item retained for ${locale}`);
    assert.equal(enSeg.locale, 'en-IN');
    assert.ok(enSeg.text.includes('2. Collect RFID card at Katra.'));
  }
});


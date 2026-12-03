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
  selectBestWebVoice,
  loadWebVoices,
  inspectWebVoiceSupport,
  speakWebText,
  stopWebSpeech,
  syncWebTtsOnTabChange,
  previewWebLanguageVoice,
  subscribeWebTts,
  getWebTtsSnapshot,
} from '../utils/tts.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SRC_DIR = path.resolve(__dirname, '..');

function createMockWebSynth(initialVoices = [], asyncVoices = null) {
  const listeners = new Map();
  const spoken = [];
  let cancelCount = 0;

  class MockUtterance {
    constructor(text) {
      this.text = text;
      this.lang = '';
      this.voice = null;
      this.rate = 1;
      this.pitch = 1;
      this.onstart = null;
      this.onend = null;
      this.onerror = null;
    }
  }

  let currentVoices = [...initialVoices];

  const synth = {
    getVoices: () => currentVoices,
    addEventListener: (event, cb) => {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(cb);
    },
    removeEventListener: (event, cb) => {
      listeners.get(event)?.delete(cb);
    },
    speak: (utter) => {
      spoken.push(utter);
      utter.onstart?.();
    },
    cancel: () => {
      cancelCount += 1;
    },
    _emitVoicesChanged: (nextVoices) => {
      currentVoices = [...nextVoices];
      for (const cb of listeners.get('voiceschanged') || []) {
        cb();
      }
    },
    _getSpoken: () => spoken,
    _getCancelCount: () => cancelCount,
  };

  if (asyncVoices) {
    setTimeout(() => {
      synth._emitVoicesChanged(asyncVoices);
    }, 20);
  }

  return { synth, MockUtterance };
}

const SAMPLE_VOICES = [
  { name: 'Microsoft David - English (United States)', lang: 'en-US', localService: true, default: true },
  { name: 'Microsoft Heera - English (India)', lang: 'en-IN', localService: true },
  { name: 'Google हिन्दी', lang: 'hi-IN', localService: false },
  { name: 'Microsoft Swara Online (Natural) - Hindi (India)', lang: 'hi-IN', localService: false },
  { name: 'Google Urdu (Pakistan)', lang: 'ur-PK', localService: false },
  { name: 'Microsoft Gul Online (Natural) - Urdu (Pakistan)', lang: 'ur-PK', localService: false },
  { name: 'Google ਪੰਜਾਬੀ', lang: 'pa-IN', localService: false },
  // Misnamed voice whose lang is English must NEVER match Hindi/Urdu/Punjabi
  { name: 'Hindi Urdu Punjabi Narrator', lang: 'en-US', localService: true },
];

test('Phase 8.8.70 Web TTS — Async voiceschanged loading & strict BCP-47 selection across all 4 languages', async () => {
  const { synth } = createMockWebSynth([], SAMPLE_VOICES);
  const voices = await loadWebVoices(synth, 400);
  assert.equal(voices.length, SAMPLE_VOICES.length, 'loadWebVoices waits for voiceschanged');

  const enMatch = selectBestWebVoice(voices, 'en-IN');
  assert.equal(enMatch?.voice.lang, 'en-IN', 'Prefers en-IN over default en-US');

  const hiMatch = selectBestWebVoice(voices, 'hi-IN');
  assert.equal(hiMatch?.voice.lang, 'hi-IN');
  assert.match(hiMatch?.voice.name, /Natural/i, 'Ranks natural hi-IN voice highest');

  const urMatch = selectBestWebVoice(voices, 'ur-IN');
  assert.equal(urMatch?.voice.lang, 'ur-PK', 'Accepts ur-PK when ur-IN is absent');
  assert.match(urMatch?.voice.name, /Natural/i);

  const paMatch = selectBestWebVoice(voices, 'pa-IN');
  assert.equal(paMatch?.voice.lang, 'pa-IN');

  // Ensure misnamed English voice never matches non-English languages when real voices are absent
  const onlyEnglish = [
    { name: 'English Default', lang: 'en-US', localService: true },
    { name: 'Hindi Urdu Punjabi Narrator', lang: 'en-US', localService: true },
  ];
  assert.equal(selectBestWebVoice(onlyEnglish, 'hi-IN'), null);
  assert.equal(selectBestWebVoice(onlyEnglish, 'ur-IN'), null);
  assert.equal(selectBestWebVoice(onlyEnglish, 'pa-IN'), null);
  assert.equal(
    selectBestWebVoice([{ name: 'Punjabi Shahmukhi', lang: 'pa-Arab-PK' }], 'pa-IN'),
    null,
    'Rejects Shahmukhi pa-Arab voice for Gurmukhi Punjabi'
  );
});

test('Phase 8.8.70 Web TTS — Native-script speech playback, explicit voice, prosody, mixed-language & URL cleanup', async () => {
  const cases = [
    {
      locale: 'en-IN',
      text: 'Jai Mata Di! 🙏 Check [Official Portal](https://www.maavaishnodevi.org) for **RFID Parchi** timings.',
      expectedLangPrefix: 'en',
      mustContain: 'Official Portal',
      mustNotContain: 'https://',
    },
    {
      locale: 'hi-IN',
      text: 'जय माता दी। कटरा रेलवे स्टेशन से भवन तक यात्रा के लिए आरएफआईडी पर्ची आवश्यक है।',
      expectedLangPrefix: 'hi',
      mustContain: 'जय माता दी',
      mustNotContain: 'https://',
    },
    {
      locale: 'ur-IN',
      text: 'جے ماتا دی۔ کٹرا سے بھون تک یاترا کے لیے آر ایف آئی ڈی پرچی ضروری ہے۔',
      expectedLangPrefix: 'ur',
      mustContain: 'جے ماتا دی',
      mustNotContain: 'https://',
    },
    {
      locale: 'pa-IN',
      text: 'ਜੈ ਮਾਤਾ ਦੀ। ਕਟਰਾ ਤੋਂ ਭਵਨ ਤੱਕ ਯਾਤਰਾ ਲਈ ਆਰਐਫਆਈਡੀ ਪਰਚੀ ਲਾਜ਼ਮੀ ਹੈ।',
      expectedLangPrefix: 'pa',
      mustContain: 'ਜੈ ਮਾਤਾ ਦੀ',
      mustNotContain: 'https://',
    },
  ];

  for (const c of cases) {
    const { synth, MockUtterance } = createMockWebSynth(SAMPLE_VOICES);
    const res = await speakWebText(
      c.text,
      {
        ownerId: `msg-${c.locale}`,
        metadata: { tts_locale: c.locale, response_language: c.locale.slice(0, 2) },
      },
      { synth, UtteranceCtor: MockUtterance }
    );

    assert.equal(res.ok, true, `${c.locale} playback must succeed`);
    const spoken = synth._getSpoken();
    assert.ok(spoken.length >= 1);
    const utter = spoken[0];
    assert.ok(utter.voice, `${c.locale} utterance must explicitly assign utter.voice`);
    assert.ok(
      utter.lang.toLowerCase().startsWith(c.expectedLangPrefix),
      `Expected lang starting with ${c.expectedLangPrefix}, got ${utter.lang}`
    );
    assert.equal(utter.rate, TTS_PROSODY[c.locale].rate);
    assert.equal(utter.pitch, TTS_PROSODY[c.locale].pitch);
    assert.ok(utter.text.includes(c.mustContain), 'Preserves native script without translation/transliteration');
    assert.ok(!utter.text.includes(c.mustNotContain), 'Strips raw URLs before speaking');
    stopWebSpeech({ synth });
  }

  // Mixed-language sentence segmentation keeps native script and English clauses on matching voices
  const mixedPrepared = prepareSpeechText(
    'जय माता दी। आपका स्वागत है।\nTrain 22439 Vande Bharat Express departs New Delhi at 06:00 AM.'
  );
  const segs = splitSpeechSegments(mixedPrepared, 'hi-IN');
  assert.equal(segs.length, 2);
  assert.equal(segs[0].locale, 'hi-IN');
  assert.equal(segs[1].locale, 'en-IN');

  // Respects backend metadata while correcting stale metadata on pure foreign script
  assert.equal(resolveMessageTtsLocale('कटरा का मौसम सुहावना है।', { tts_locale: 'en-IN' }), 'hi-IN');
  assert.equal(resolveMessageTtsLocale('12,500 INR total', { response_language: 'ur' }), 'ur-IN');
});

test('Phase 8.8.70 Web TTS — Stop cancels multi-chunk speech & missing language blocks English fallback', async () => {
  // Missing voice check (only English available, requesting Urdu/Hindi/Punjabi)
  const englishOnlySynth = createMockWebSynth([{ name: 'English (India)', lang: 'en-IN' }]);
  for (const lang of ['hi-IN', 'ur-IN', 'pa-IN']) {
    let errPayload = null;
    const res = await speakWebText(
      TTS_PREVIEW_SAMPLES[lang],
      {
        ownerId: `missing-${lang}`,
        metadata: { tts_locale: lang },
        onError: (e) => {
          errPayload = e;
        },
      },
      { synth: englishOnlySynth.synth, UtteranceCtor: englishOnlySynth.MockUtterance }
    );
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'voice_unavailable');
    assert.equal(errPayload?.reason, 'voice_unavailable');
    assert.equal(englishOnlySynth.synth._getSpoken().length, 0, `Must NEVER fall back to English for ${lang}`);
  }

  // Stop cancels remaining multi-chunk utterances & resets active owner
  const longHindi = Array(8).fill('जय माता दी। कटरा से माता वैष्णो देवी भवन तक मार्ग खुला है।').join(' ');
  const { synth, MockUtterance } = createMockWebSynth(SAMPLE_VOICES);
  const events = [];
  const unsub = subscribeWebTts((s) => events.push(s));

  await speakWebText(longHindi, { ownerId: 'long-1', metadata: { tts_locale: 'hi-IN' } }, { synth, UtteranceCtor: MockUtterance });
  assert.equal(synth._getSpoken().length, 1, 'Starts chunk 1 first');
  assert.equal(getWebTtsSnapshot().isSpeaking, true);
  assert.equal(getWebTtsSnapshot().ownerId, 'long-1');

  stopWebSpeech({ synth });
  assert.ok(synth._getCancelCount() >= 2);
  assert.equal(getWebTtsSnapshot().isSpeaking, false);
  // Simulate late onend after stop: chunk 2 must NOT be queued
  synth._getSpoken()[0].onend?.();
  assert.equal(synth._getSpoken().length, 1, 'Stopped speech must not enqueue next chunk');
  unsub();

  // Preview + voice support inspection
  const supportUr = await inspectWebVoiceSupport('ur-IN', { synth });
  assert.equal(supportUr.available, true);
  assert.equal(supportUr.selectedVoice.lang, 'ur-PK');
  const previewRes = await previewWebLanguageVoice('pa-IN', {}, { synth, UtteranceCtor: MockUtterance });
  assert.equal(previewRes.ok, true);
  assert.equal(previewRes.locale, 'pa-IN');
  stopWebSpeech({ synth });
  assert.ok(events.length > 0);
});

test('Phase 8.8.70 Web UI Wiring — Settings voice preview, MessageItem notice & AIChat history metadata', () => {
  const settingsCode = fs.readFileSync(path.join(SRC_DIR, 'components', 'SettingsView.jsx'), 'utf8');
  const msgItemCode = fs.readFileSync(path.join(SRC_DIR, 'components', 'chat', 'MessageItem.jsx'), 'utf8');
  const aiChatCode = fs.readFileSync(path.join(SRC_DIR, 'components', 'AIChat.jsx'), 'utf8');
  const appCode = fs.readFileSync(path.join(SRC_DIR, 'App.jsx'), 'utf8');

  assert.ok(settingsCode.includes('settings-tts-preview-btn') && settingsCode.includes('previewWebLanguageVoice'));
  assert.ok(settingsCode.includes('inspectWebVoiceSupport') && settingsCode.includes('stopWebSpeech'));
  assert.ok(msgItemCode.includes('chat-tts-notice') && msgItemCode.includes('stopWebSpeech'));
  assert.ok(
    aiChatCode.includes('m.tts_locale || meta.tts_locale') &&
      aiChatCode.includes('m.response_language || meta.response_language') &&
      aiChatCode.includes('m.detected_language || meta.detected_language') &&
      aiChatCode.includes('stopWebSpeech()'),
    'AIChat preserves all language metadata across restored history and loadedConversation'
  );
  assert.ok(
    appCode.includes('syncWebTtsOnTabChange') && appCode.includes('stopWebSpeech()'),
    'App.jsx stops active TTS on tab navigation and chat switching'
  );
});

test('Phase 8.8.72 Web H1 — English dominance prevents false Indic/Urdu misclassification across 7 scenarios', () => {
  // 1. English response with one Hindi word (with & without metadata)
  const enOneHi = 'Show your पर्ची (Parchi) at Banganga before proceeding.';
  assert.equal(resolveMessageTtsLocale(enOneHi, { tts_locale: 'en-IN', response_language: 'en' }), 'en-IN');
  assert.equal(resolveMessageTtsLocale(enOneHi, {}), 'en-IN');

  // 2. English response with several Hindi words
  const enManyHi = 'In Katra, check पर्ची (Parchi), आरती (Aarti), and भवन (Bhawan) schedule before dinner.';
  assert.equal(resolveMessageTtsLocale(enManyHi, { tts_locale: 'en-IN', response_language: 'en' }), 'en-IN');
  assert.equal(resolveMessageTtsLocale(enManyHi, {}), 'en-IN');

  // 3. English response containing an Urdu destination name
  const enWithUr = 'Take a cab to شری ماتا ویشنو دیوی Shrine from Jammu station.';
  assert.equal(resolveMessageTtsLocale(enWithUr, { tts_locale: 'en-IN', response_language: 'en' }), 'en-IN');
  assert.equal(resolveMessageTtsLocale(enWithUr, {}), 'en-IN');

  // 4. English response containing a Punjabi place name
  const enWithPa = 'Travel from ਅੰਮ੍ਰਿਤਸਰ (Amritsar) towards Katra and Jammu railway station.';
  assert.equal(resolveMessageTtsLocale(enWithPa, { tts_locale: 'en-IN', response_language: 'en' }), 'en-IN');
  assert.equal(resolveMessageTtsLocale(enWithPa, {}), 'en-IN');

  // 5. Primarily Hindi response with embedded English words
  const hiWithEn = 'आज Train 22439 Vande Bharat Express समय पर कटरा पहुंच रही है और यात्रा सामान्य है।';
  assert.equal(resolveMessageTtsLocale(hiWithEn, { tts_locale: 'hi-IN', response_language: 'hi' }), 'hi-IN');
  assert.equal(resolveMessageTtsLocale(hiWithEn, {}), 'hi-IN');

  // 6. Primarily Urdu response with embedded English words
  const urWithEn = 'آج Train 22439 Vande Bharat Express وقت پر کٹرا پہنچ رہی ہے اور سفر جاری ہے۔';
  assert.equal(resolveMessageTtsLocale(urWithEn, { tts_locale: 'ur-IN', response_language: 'ur' }), 'ur-IN');
  assert.equal(resolveMessageTtsLocale(urWithEn, {}), 'ur-IN');

  // 7. Primarily Punjabi response with embedded English words
  const paWithEn = 'ਅੱਜ Train 22439 Vande Bharat Express ਸਮੇਂ ਸਿਰ ਕਟਰਾ ਪਹੁੰਚ ਰਹੀ ਹੈ ਅਤੇ ਦਰਸ਼ਨ ਖੁੱਲ੍ਹੇ ਹਨ।';
  assert.equal(resolveMessageTtsLocale(paWithEn, { tts_locale: 'pa-IN', response_language: 'pa' }), 'pa-IN');
  assert.equal(resolveMessageTtsLocale(paWithEn, {}), 'pa-IN');
});

test('Phase 8.8.72 Web H2 & M3 — Tab navigation stops speech & numbered English lists stay attached across hi/ur/pa', async () => {
  // H2: Tab switch stops queued playback and blocks stale async voiceschanged restarts
  const { synth, MockUtterance } = createMockWebSynth(SAMPLE_VOICES);
  const longText = Array(6).fill('Jai Mata Di. Reach Katra railway station and collect RFID Yatra Parchi.').join(' ');
  await speakWebText(longText, { ownerId: 'tab-msg-1', metadata: { tts_locale: 'en-IN' } }, { synth, UtteranceCtor: MockUtterance });
  assert.equal(getWebTtsSnapshot().isSpeaking, true);

  // Staying on assistant tab does not stop speech
  assert.equal(syncWebTtsOnTabChange('assistant', 'assistant', true, { synth }), false);
  assert.equal(getWebTtsSnapshot().isSpeaking, true);

  // Switching to settings/booking stops speech immediately and prevents return restart
  assert.equal(syncWebTtsOnTabChange('assistant', 'settings', true, { synth }), true);
  assert.equal(getWebTtsSnapshot().isSpeaking, false);
  synth._getSpoken()[0].onend?.();
  assert.equal(synth._getSpoken().length, 1, 'No further chunks queued after tab change');
  assert.equal(syncWebTtsOnTabChange('settings', 'assistant', true, { synth }), true);
  assert.equal(getWebTtsSnapshot().isSpeaking, false);

  // Pending async voiceschanged request cancelled if user switches tabs mid-discovery
  const asyncMock = createMockWebSynth([]);
  const pendingPromise = speakWebText(
    'Welcome to Katra.',
    { ownerId: 'async-tab', metadata: { tts_locale: 'en-IN' } },
    { synth: asyncMock.synth, UtteranceCtor: asyncMock.MockUtterance, timeoutMs: 300 }
  );
  syncWebTtsOnTabChange('assistant', 'booking', true, { synth: asyncMock.synth });
  asyncMock.synth._emitVoicesChanged(SAMPLE_VOICES);
  const asyncRes = await pendingPromise;
  assert.equal(asyncRes.ok, false);
  assert.equal(asyncRes.reason, 'cancelled');
  assert.equal(asyncMock.synth._getSpoken().length, 0);

  // M3: Numbered English lists inside Hindi, Urdu, and Punjabi keep prefixes attached
  const numberedSamples = [
    {
      locale: 'hi-IN',
      text: 'यात्रा के मुख्य चरण:\n1. Book Yatra Parchi online.\n2. Collect RFID card at Katra.',
    },
    {
      locale: 'ur-IN',
      text: 'سفر کے اہم مراحل:\n1. Book Yatra Parchi online.\n2. Collect RFID card at Katra.',
    },
    {
      locale: 'pa-IN',
      text: 'ਯਾਤਰਾ ਦੇ ਮੁੱਖ ਕਦਮ:\n1. Book Yatra Parchi online.\n2. Collect RFID card at Katra.',
    },
  ];

  for (const sample of numberedSamples) {
    const prep = prepareSpeechText(sample.text);
    const segs = splitSpeechSegments(prep, sample.locale);
    assert.ok(!segs.some((s) => /^\d+\.$/.test(s.text.trim())), 'Standalone number prefix must never split into its own chunk');
    const englishSeg = segs.find((s) => s.text.includes('Book Yatra Parchi online.'));
    assert.ok(englishSeg, 'Numbered list sentence preserved');
    assert.equal(englishSeg.locale, 'en-IN', 'Numbered English item keeps en-IN voice with its number prefix');
    assert.ok(englishSeg.text.includes('1. Book Yatra Parchi online.'));
    assert.ok(englishSeg.text.includes('2. Collect RFID card at Katra.'));
  }
});


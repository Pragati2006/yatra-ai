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
import {
  CANONICAL_SELECTOR_LANGUAGES,
  buildLanguageSelectorOptions,
  resolveSelectedLanguageOption,
} from '../i18n/languageSelectorModel.js';
import {
  TTS_PROSODY,
  TTS_PREVIEW_SAMPLES,
  selectBestWebVoice,
  resolveMessageTtsLocale,
  splitSpeechSegments,
} from '../utils/tts.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FRONTEND_SRC = path.resolve(__dirname, '..');

test('Phase 8.8.148 Web (1): 8 chat / 7 UI options include Assamese, Tamil, Telugu with native scripts and exact LTR/RTL rules', () => {
  const chatOpts = buildLanguageSelectorOptions({ mode: 'chat', includeAuto: true });
  const uiOpts = buildLanguageSelectorOptions({ mode: 'ui', includeAuto: false });
  const voiceOpts = buildLanguageSelectorOptions({ mode: 'voice', includeAuto: false });

  assert.equal(chatOpts.length, 8);
  assert.equal(uiOpts.length, 7);
  assert.equal(voiceOpts.length, 7);

  assert.deepEqual(
    chatOpts.map((o) => o.value),
    ['auto', 'en', 'hi', 'ur', 'pa', 'as', 'ta', 'te']
  );
  assert.deepEqual(
    uiOpts.map((o) => o.value),
    ['en-IN', 'hi-IN', 'ur-IN', 'pa-IN', 'as-IN', 'ta-IN', 'te-IN']
  );

  // Urdu is strictly the ONLY RTL language
  assert.equal(SUPPORTED_UI_LANGUAGES.find((l) => l.code === 'ur-IN')?.dir, 'rtl');
  for (const code of ['en-IN', 'hi-IN', 'pa-IN', 'as-IN', 'ta-IN', 'te-IN']) {
    assert.equal(SUPPORTED_UI_LANGUAGES.find((l) => l.code === code)?.dir, 'ltr', code);
  }

  assert.equal(resolveSelectedLanguageOption(chatOpts, 'as-IN')?.value, 'as');
  assert.equal(resolveSelectedLanguageOption(chatOpts, 'ta-IN')?.value, 'ta');
  assert.equal(resolveSelectedLanguageOption(chatOpts, 'te-IN')?.value, 'te');
  assert.equal(normalizeUiLangCode('as-IN'), 'as-IN');
  assert.equal(normalizeUiLangCode('assamese'), 'as-IN');
  assert.equal(normalizeUiLangCode('ta-IN'), 'ta-IN');
  assert.equal(normalizeUiLangCode('te-IN'), 'te-IN');
  assert.equal(getShortLang('as-IN'), 'as');
  assert.equal(getShortLang('ta-IN'), 'ta');
  assert.equal(getShortLang('te-IN'), 'te');
});

test('Phase 8.8.148 Web (2): 100% UI dictionary key parity across en, hi, ur, pa, as, ta, te', () => {
  const enKeys = Object.keys(TRANSLATIONS.en);
  assert.ok(enKeys.length >= 245, `Expected full UI keyset, found ${enKeys.length}`);

  for (const short of ['hi', 'ur', 'pa', 'as', 'ta', 'te']) {
    const dict = TRANSLATIONS[short];
    assert.ok(dict, `Missing TRANSLATIONS.${short}`);
    for (const k of enKeys) {
      assert.ok(
        typeof dict[k] === 'string' && dict[k].trim().length > 0,
        `Missing or empty translation for ${short}['${k}']`
      );
    }
    const t = createTranslator(`${short}-IN`);
    assert.notEqual(t('welcome.title'), TRANSLATIONS.en['welcome.title'], `${short} welcome.title should be localized`);
  }
});

test('Phase 8.8.148 Web (3): Web TTS & ASR handle Assamese, Tamil, Telugu strictly without English fallback', () => {
  for (const locale of ['as-IN', 'ta-IN', 'te-IN']) {
    assert.ok(TTS_PROSODY[locale], `Missing TTS_PROSODY for ${locale}`);
    assert.ok(TTS_PREVIEW_SAMPLES[locale]?.length > 20, `Missing TTS_PREVIEW_SAMPLES for ${locale}`);
  }

  assert.equal(detectTextTtsLocale('নমস্কাৰ কাটৰা বতৰ'), 'as-IN');
  assert.equal(detectTextTtsLocale('வணக்கம் கட்ரா வானிலை'), 'ta-IN');
  assert.equal(detectTextTtsLocale('నమస్కారం కట్రా వాతావరణం'), 'te-IN');

  // Strict BCP-47 voice selection never picks English when native voice is missing
  const englishOnlyVoices = [{ name: 'Google US English', lang: 'en-US' }];
  assert.equal(selectBestWebVoice(englishOnlyVoices, 'as-IN'), null);
  assert.equal(selectBestWebVoice(englishOnlyVoices, 'ta-IN'), null);
  assert.equal(selectBestWebVoice(englishOnlyVoices, 'te-IN'), null);

  const regionalVoices = [
    { name: 'Google தமிழ்', lang: 'ta-IN' },
    { name: 'Google తెలుగు', lang: 'te-IN' },
    { name: 'Assamese Voice', lang: 'as-IN' },
  ];
  assert.equal(selectBestWebVoice(regionalVoices, 'ta-IN')?.matchedLocale, 'ta-in');
  assert.equal(selectBestWebVoice(regionalVoices, 'te-IN')?.matchedLocale, 'te-in');
  assert.equal(selectBestWebVoice(regionalVoices, 'as-IN')?.matchedLocale, 'as-in');

  assert.equal(
    resolveMessageTtsLocale('வணக்கம், கட்ராவில் வானிலை நன்றாக உள்ளது.', { response_language: 'ta' }),
    'ta-IN'
  );
  const segs = splitSpeechSegments('నమస్కారం. కట్రా వాతావరణం బాగుంది.', 'te-IN');
  assert.ok(segs.every((s) => s.locale === 'te-IN'));
});

test('Phase 8.8.148 Web (4): LanguageContext, AIChat errors, and MessageComposer wire all 7 languages', () => {
  const ctxSrc = fs.readFileSync(path.join(FRONTEND_SRC, 'i18n/LanguageContext.jsx'), 'utf8');
  const chatSrc = fs.readFileSync(path.join(FRONTEND_SRC, 'components/AIChat.jsx'), 'utf8');
  const composerSrc = fs.readFileSync(path.join(FRONTEND_SRC, 'components/chat/MessageComposer.jsx'), 'utf8');

  assert.ok(ctxSrc.includes("'as', 'ta', 'te'"));
  assert.ok(chatSrc.includes("if (pref.startsWith('ta')) return 'ta';"));
  assert.ok(chatSrc.includes("if (pref.startsWith('te')) return 'te';"));
  assert.ok(composerSrc.includes("'as-IN', 'ta-IN', 'te-IN'"));
  assert.ok(composerSrc.includes('language-not-supported'));
  assert.equal(AI_CHAT_LANGUAGES.length, 8);
  assert.equal(CANONICAL_SELECTOR_LANGUAGES.length, 7);
});

test('Phase 8.8.150 Web (5): Strict locale normalization rejects false positives and FIND-03 updates hi/ur/pa voice descriptions', () => {
  for (const neg of ['pashto', 'tamilian', 'fast', 'caste', 'indian', 'xx-YY', 'auto', '', null, undefined]) {
    assert.equal(normalizeUiLangCode(neg), 'en-IN', `Expected en-IN fallback for ${String(neg)}`);
    assert.equal(getShortLang(neg), 'en');
  }
  for (const [inp, exp] of [
    ['pa', 'pa-IN'],
    ['pa-IN', 'pa-IN'],
    ['pa_IN', 'pa-IN'],
    ['Punjabi', 'pa-IN'],
    ['ta', 'ta-IN'],
    ['ta-IN', 'ta-IN'],
    ['Tamil', 'ta-IN'],
    ['தமிழ்', 'ta-IN'],
    ['as', 'as-IN'],
    ['as-IN', 'as-IN'],
    ['Assamese', 'as-IN'],
    ['te', 'te-IN'],
    ['te-IN', 'te-IN'],
    ['Telugu', 'te-IN'],
    ['  hi-IN ', 'hi-IN'],
    ['ur-PK', 'ur-IN'],
  ]) {
    assert.equal(normalizeUiLangCode(inp), exp, inp);
  }

  for (const short of ['hi', 'ur', 'pa']) {
    const desc = TRANSLATIONS[short]['settings.voiceDesc'];
    for (const loc of ['en-IN', 'hi-IN', 'ur-IN', 'pa-IN', 'as-IN', 'ta-IN', 'te-IN']) {
      assert.ok(desc.includes(loc), `Missing ${loc} in Web ${short} settings.voiceDesc`);
    }
  }
});


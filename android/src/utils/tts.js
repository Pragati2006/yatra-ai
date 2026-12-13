import { detectTextTtsLocale, getShortLang, normalizeUiLangCode } from '../i18n/translations.js';

export const TTS_PROSODY = {
  'en-IN': { rate: 0.96, pitch: 1.0 },
  'hi-IN': { rate: 0.92, pitch: 1.02 },
  'ur-IN': { rate: 0.9, pitch: 1.0 },
  'pa-IN': { rate: 0.92, pitch: 1.02 },
  'as-IN': { rate: 0.92, pitch: 1.02 },
  'ta-IN': { rate: 0.92, pitch: 1.02 },
  'te-IN': { rate: 0.92, pitch: 1.02 },
};

export const TTS_PREVIEW_SAMPLES = {
  'en-IN': 'Jai Mata Di. Welcome to Yatra AI, your trusted guide for the sacred Shri Mata Vaishno Devi pilgrimage.',
  'hi-IN': 'जय माता दी। यात्रा एआई में आपका स्वागत है। श्री माता वैष्णो देवी यात्रा की जानकारी के लिए मैं आपकी सहायता के लिए तैयार हूँ।',
  'ur-IN': 'جے ماتا دی۔ یاترا اے آئی میں خوش آمدید۔ شری ماتا ویشنو دیوی یاترا کی رہنمائی کے لیے میں آپ کی مدد کے لیے حاضر ہوں۔',
  'pa-IN': 'ਜੈ ਮਾਤਾ ਦੀ। ਯਾਤਰਾ ਏਆਈ ਵਿੱਚ ਤੁਹਾਡਾ ਸਵਾਗਤ ਹੈ। ਸ਼੍ਰੀ ਮਾਤਾ ਵੈਸ਼ਨੋ ਦੇਵੀ ਯਾਤਰਾ ਦੀ ਜਾਣਕਾਰੀ ਲਈ ਮੈਂ ਤੁਹਾਡੀ ਮਦਦ ਲਈ ਤਿਆਰ ਹਾਂ।',
  'as-IN': 'জয় মাতা দি। যাত্ৰা এআই-লৈ স্বাগতম। শ্ৰী মাতা বৈষ্ণো দেৱী যাত্ৰাৰ তথ্যৰে মই আপোনাক সহায় কৰিবলৈ সাজু আছোঁ।',
  'ta-IN': 'ஜெய் மாதா தி. யாத்ரா ஏஐ-க்கு நல்வரவு. ஸ்ரீ மாதா வைஷ்ணோ தேவி யாத்திரைக்கான தகவல்களுடன் உங்களுக்கு உதவ நான் தயாராக உள்ளேன்.',
  'te-IN': 'జై మాతా ది. యాత్ర ఏఐ కి స్వాగతం. శ్రీ మాతా వైష్ణో దేవి యాత్ర సమాచారంతో మీకు సహాయం చేయడానికి నేను సిద్ధంగా ఉన్నాను.',
};

const DEVANAGARI_RE = /[\u0900-\u0963\u0966-\u097F]/g;
const URDU_ARABIC_RE = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/g;
const GURMUKHI_RE = /[\u0A00-\u0A7F]/g;
const ASSAMESE_RE = /[\u0980-\u09FF]/g;
const TAMIL_RE = /[\u0B80-\u0BFF]/g;
const TELUGU_RE = /[\u0C00-\u0C7F]/g;
const LATIN_WORD_RE = /\b[A-Za-z]{2,}\b/g;
const LATIN_CHAR_RE = /[A-Za-z]/g;
const NATIVE_WORD_RE = /[\u0900-\u097F\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF\u0A00-\u0A7F\u0980-\u09FF\u0B80-\u0BFF\u0C00-\u0C7F]+/g;

let registeredSpeechEngine = null;
const listeners = new Set();
let activeState = {
  ownerId: null,
  isSpeaking: false,
  locale: null,
  voiceName: null,
  voiceIdentifier: null,
  errorReason: null,
};
let activeSessionToken = 0;

export function registerSpeechEngine(engine) {
  if (engine && typeof engine.speak === 'function') {
    registeredSpeechEngine = engine;
  }
}

async function resolveSpeechEngine(deps = {}) {
  if (deps.speech) return deps.speech;
  if (registeredSpeechEngine) return registeredSpeechEngine;
  try {
    const mod = await import('expo-speech');
    registeredSpeechEngine = mod;
    return mod;
  } catch {
    return null;
  }
}

function notifyListeners() {
  const snapshot = { ...activeState };
  for (const listener of listeners) {
    try {
      listener(snapshot);
    } catch {
      // ignore subscriber errors
    }
  }
}

export function getAndroidTtsSnapshot() {
  return { ...activeState };
}

export function subscribeAndroidTts(listener) {
  if (typeof listener !== 'function') return () => {};
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function normalizeBcp47Tag(tag) {
  if (!tag || typeof tag !== 'string') return '';
  return tag.trim().replace(/_/g, '-').toLowerCase();
}

export const SPEECH_SPEED_OPTIONS = [
  { id: 'slow', value: 0.75, label: '0.75x' },
  { id: 'calm', value: 0.9, label: '0.9x' },
  { id: 'normal', value: 1.0, label: '1.0x' },
  { id: 'brisk', value: 1.15, label: '1.15x' },
  { id: 'fast', value: 1.25, label: '1.25x' },
];

export function normalizeSpeechSpeed(raw) {
  const num = Number(raw);
  if (!Number.isFinite(num)) return 1.0;
  return Math.min(1.35, Math.max(0.65, Number(num.toFixed(2))));
}

export function getProsodyForLocale(locale, speechSpeed = 1.0) {
  const normalized = normalizeUiLangCode(locale);
  const base = TTS_PROSODY[normalized] || TTS_PROSODY['en-IN'];
  const speed = normalizeSpeechSpeed(speechSpeed);
  const effectiveRate = Math.min(1.5, Math.max(0.6, Number((base.rate * speed).toFixed(2))));
  return { rate: effectiveRate, pitch: base.pitch };
}

function getLocaleMatchRank(voiceTag, targetLocale) {
  const tag = normalizeBcp47Tag(voiceTag);
  if (!tag) return -1;

  const target = normalizeUiLangCode(targetLocale);
  const base = getShortLang(target);

  if (base === 'en') {
    if (tag === 'en-in') return 1000;
    if (tag === 'en-gb' || tag === 'en-au') return 720;
    if (tag === 'en-us') return 660;
    if (tag === 'en' || tag.startsWith('en-')) return 600;
    return -1;
  }

  if (base === 'hi') {
    if (tag === 'hi-in') return 1000;
    if (tag === 'hi') return 860;
    if (tag.startsWith('hi-')) return 780;
    return -1;
  }

  if (base === 'ur') {
    if (tag === 'ur-in') return 1000;
    if (tag === 'ur-pk') return 940;
    if (tag === 'ur') return 860;
    if (tag.startsWith('ur-')) return 780;
    return -1;
  }

  if (base === 'pa') {
    if (tag === 'pa-in' || tag === 'pa-guru-in') return 1000;
    if (tag === 'pa-guru' || tag === 'pa') return 880;
    if (tag.startsWith('pa-arab')) return -1;
    if (tag.startsWith('pa-')) return 780;
    return -1;
  }

  if (base === 'as') {
    if (tag === 'as-in') return 1000;
    if (tag === 'as') return 880;
    if (tag.startsWith('as-')) return 780;
    return -1;
  }

  if (base === 'ta') {
    if (tag === 'ta-in') return 1000;
    if (tag === 'ta-sg' || tag === 'ta-lk' || tag === 'ta-my') return 880;
    if (tag === 'ta') return 860;
    if (tag.startsWith('ta-')) return 780;
    return -1;
  }

  if (base === 'te') {
    if (tag === 'te-in') return 1000;
    if (tag === 'te') return 860;
    if (tag.startsWith('te-')) return 780;
    return -1;
  }

  return -1;
}

function scoreNativeVoiceQuality(voice) {
  let bonus = 0;
  const quality = String(voice?.quality || '').toLowerCase();
  const ident = String(voice?.identifier || voice?.name || '').toLowerCase();

  if (quality === 'enhanced') {
    bonus += 200;
  }
  if (ident.includes('network') || ident.includes('neural') || ident.includes('natural') || ident.includes('wavenet')) {
    bonus += 60;
  }
  if (ident.includes('espeak') || ident.includes('festival')) {
    bonus -= 50;
  }
  return bonus;
}

/**
 * Selects the best Android/Expo voice strictly by BCP-47 `voice.language`.
 * Avoids selecting voices based merely on a keyword in `voice.name`,
 * and never falls back to English for Hindi, Urdu, or Punjabi.
 */
export function selectBestNativeVoice(voices, targetLocale) {
  if (!Array.isArray(voices) || voices.length === 0) return null;
  const target = normalizeUiLangCode(targetLocale);

  const ranked = [];
  for (const voice of voices) {
    if (!voice || !voice.language) continue;
    const rank = getLocaleMatchRank(voice.language, target);
    if (rank < 0) continue;
    const score = rank + scoreNativeVoiceQuality(voice);
    ranked.push({
      voice,
      matchedLocale: normalizeBcp47Tag(voice.language),
      rank,
      score,
    });
  }

  if (ranked.length === 0) return null;
  ranked.sort((a, b) => b.score - a.score);
  return ranked[0];
}

export function resolveMessageTtsLocale(text, metadata = {}) {
  const clean = String(text || '').trim();
  const hint = metadata?.tts_locale || metadata?.response_language || null;
  const hiCount = (clean.match(DEVANAGARI_RE) || []).length;
  const urCount = (clean.match(URDU_ARABIC_RE) || []).length;
  const paCount = (clean.match(GURMUKHI_RE) || []).length;
  const asCount = (clean.match(ASSAMESE_RE) || []).length;
  const taCount = (clean.match(TAMIL_RE) || []).length;
  const teCount = (clean.match(TELUGU_RE) || []).length;
  const latinWords = (clean.match(LATIN_WORD_RE) || []).length;
  const latinChars = (clean.match(LATIN_CHAR_RE) || []).length;
  const nativeWords = (clean.match(NATIVE_WORD_RE) || []).length;
  const nativeCounts = { hi: hiCount, ur: urCount, pa: paCount, as: asCount, ta: taCount, te: teCount };
  const nativeMax = Math.max(hiCount, urCount, paCount, asCount, taCount, teCount);

  const isEnglishDominantWithIsolatedTerms =
    nativeMax > 0 && latinWords >= 4 && latinChars > nativeMax * 1.5 && latinWords > nativeWords;

  const normalizedHint = hint && /^(en|hi|ur|pa|as|ta|te)(-[A-Za-z]{2})?$/i.test(String(hint).trim())
    ? normalizeUiLangCode(hint)
    : null;

  if (normalizedHint) {
    const hintShort = getShortLang(normalizedHint);
    if (hintShort === 'en') {
      const isPureNative = latinWords <= 1 && nativeMax >= 4;
      const isNativeDominant =
        nativeMax >= 12 && nativeMax > latinChars * 1.35 && nativeWords >= latinWords;
      if (isPureNative || isNativeDominant) {
        return detectTextTtsLocale(clean);
      }
      return normalizedHint;
    }
    const hintScriptCount = nativeCounts[hintShort] || 0;
    if (hintScriptCount === 0 && (nativeMax >= 3 || (latinWords >= 4 && latinChars > nativeMax))) {
      return detectTextTtsLocale(clean);
    }
    return normalizedHint;
  }

  if (isEnglishDominantWithIsolatedTerms) {
    return 'en-IN';
  }

  return detectTextTtsLocale(clean);
}

export function prepareSpeechText(rawText) {
  if (!rawText || typeof rawText !== 'string') return '';

  let text = rawText
    .replace(/<[^>]+>/g, ' ')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/gi, '$1')
    .replace(/https?:\/\/[^\s)]+/gi, '')
    .replace(/```[\s\S]*?```/g, (block) => block.replace(/```[a-zA-Z]*\n?/g, '').replace(/```/g, ''))
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^\s*\|?(?:\s*:?-+:?\s*\|)+\s*:?-+:?\s*\|?\s*$/gm, '')
    .replace(/\|/g, ', ')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s{0,3}>\s?/gm, '')
    .replace(/^\s*([-*_]){3,}\s*$/gm, '')
    .replace(/[*_~]/g, '')
    .replace(/^\s*[•●▪▫‣◦-]\s+/gm, '')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0E\uFE0F]/gu, '');

  const lines = text
    .split(/\r?\n+/)
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .filter(Boolean)
    .map((line) => (/[.!?।۔,:;…]$/.test(line) ? line : `${line}.`));

  text = lines
    .join(' ')
    .replace(/\s+[—–-]{1,2}\s+/g, ', ')
    .replace(/([A-Za-z\u0900-\u097F\u0600-\u06FF\u0A00-\u0A7F\u0980-\u09FF\u0B80-\u0BFF\u0C00-\u0C7F])\/([A-Za-z\u0900-\u097F\u0600-\u06FF\u0A00-\u0A7F\u0980-\u09FF\u0B80-\u0BFF\u0C00-\u0C7F])/g, '$1, $2')
    .replace(/\s+([,.;!?।۔])/g, '$1')
    .replace(/,{2,}/g, ',')
    .replace(/\.\s*\./g, '.')
    .replace(/\s{2,}/g, ' ')
    .trim();

  return text;
}

function classifySentenceLocale(sentence, primaryLocale) {
  const s = String(sentence || '');
  const hi = (s.match(DEVANAGARI_RE) || []).length;
  const ur = (s.match(URDU_ARABIC_RE) || []).length;
  const pa = (s.match(GURMUKHI_RE) || []).length;
  const as = (s.match(ASSAMESE_RE) || []).length;
  const ta = (s.match(TAMIL_RE) || []).length;
  const te = (s.match(TELUGU_RE) || []).length;
  const scores = [
    ['hi-IN', hi],
    ['ur-IN', ur],
    ['pa-IN', pa],
    ['as-IN', as],
    ['ta-IN', ta],
    ['te-IN', te],
  ].sort((a, b) => b[1] - a[1]);

  if (scores[0][1] > 0) {
    return scores[0][0];
  }

  const latinWords = (s.match(LATIN_WORD_RE) || []).length;
  if (latinWords >= 3) {
    return 'en-IN';
  }

  return normalizeUiLangCode(primaryLocale);
}

export function splitSpeechSegments(preparedText, primaryLocale = 'en-IN', maxChunkChars = 360) {
  const text = String(preparedText || '').trim();
  if (!text) return [];

  const primary = normalizeUiLangCode(primaryLocale);
  const protectedText = text
    .replace(/(\d)\.(\d)/g, '$1\u0000$2')
    .replace(/\b(Dr|Mr|Mrs|Ms|St|Rs|No|P\.M|A\.M|e\.g|i\.e)\./gi, '$1\u0000')
    .replace(/(^|[:;.!?।۔]\s+)(\d{1,3})\.(?=\s+\S)/g, '$1$2\u0000');

  const rawSentences = protectedText
    .split(/(?<=[.!?।۔;])\s+|(?<=:)\s+(?=\d{1,3}\u0000\s)/)
    .map((part) => part.replace(/\u0000/g, '.').trim())
    .filter(Boolean);

  const classified = rawSentences.map((sentence) => ({
    text: sentence,
    locale: classifySentenceLocale(sentence, primary),
  }));

  const merged = [];
  for (const item of classified) {
    if (item.text.length > maxChunkChars) {
      const subParts = item.text.split(/(?<=,)\s+/);
      let buffer = '';
      for (const sub of subParts) {
        if (!buffer) {
          buffer = sub;
        } else if (buffer.length + 1 + sub.length <= maxChunkChars) {
          buffer = `${buffer} ${sub}`;
        } else {
          merged.push({ text: buffer, locale: item.locale });
          buffer = sub;
        }
      }
      if (buffer) merged.push({ text: buffer, locale: item.locale });
      continue;
    }

    const prev = merged[merged.length - 1];
    if (prev && prev.locale === item.locale && prev.text.length + 1 + item.text.length <= maxChunkChars) {
      prev.text = `${prev.text} ${item.text}`;
    } else {
      merged.push({ text: item.text, locale: item.locale });
    }
  }

  return merged;
}

export async function loadAndroidVoices(speechEngine, retryDelayMs = 150) {
  if (!speechEngine || typeof speechEngine.getAvailableVoicesAsync !== 'function') {
    return { ok: false, voices: [] };
  }

  try {
    let voices = await speechEngine.getAvailableVoicesAsync();
    if ((!Array.isArray(voices) || voices.length === 0) && retryDelayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
      voices = await speechEngine.getAvailableVoicesAsync();
    }
    return {
      ok: true,
      voices: Array.isArray(voices) ? voices : [],
    };
  } catch {
    return { ok: false, voices: [] };
  }
}

const inFlightVoiceInspections = new Map();

export async function inspectAndroidVoiceSupport(targetLocale = 'en-IN', deps = {}) {
  const speech = await resolveSpeechEngine(deps);
  const normalized = normalizeUiLangCode(targetLocale);
  if (!speech || typeof speech.getAvailableVoicesAsync !== 'function') {
    return {
      supported: false,
      available: false,
      targetLocale: normalized,
      voicesCount: 0,
      selectedVoice: null,
    };
  }

  // Avoid duplicate parallel getAvailableVoicesAsync() discovery requests for the same locale
  const canDedup = !deps.speech;
  if (canDedup && inFlightVoiceInspections.has(normalized)) {
    return inFlightVoiceInspections.get(normalized);
  }

  const runInspection = async () => {
    const discovery = await loadAndroidVoices(speech, deps.retryDelayMs ?? 150);
    const matched = selectBestNativeVoice(discovery.voices, normalized);

    return {
      supported: discovery.ok,
      available: Boolean(matched),
      targetLocale: normalized,
      voicesCount: discovery.voices.length,
      selectedVoice: matched
        ? {
            identifier: matched.voice.identifier,
            name: matched.voice.name || matched.voice.identifier,
            language: matched.voice.language,
            quality: matched.voice.quality || 'Default',
          }
        : null,
    };
  };

  if (!canDedup) {
    return runInspection();
  }

  const pending = runInspection().finally(() => {
    inFlightVoiceInspections.delete(normalized);
  });
  inFlightVoiceInspections.set(normalized, pending);
  return pending;
}

export async function stopAndroidSpeech(deps = {}) {
  activeSessionToken += 1;
  const speech = await resolveSpeechEngine(deps);
  if (speech && typeof speech.stop === 'function') {
    try {
      await speech.stop();
    } catch {
      // ignore
    }
  }
  activeState = {
    ownerId: null,
    isSpeaking: false,
    locale: null,
    voiceName: null,
    voiceIdentifier: null,
    errorReason: null,
  };
  notifyListeners();
}

export async function speakAndroidText(
  rawText,
  { ownerId = 'default', metadata = {}, speechSpeed = 1.0, onError = null } = {},
  deps = {}
) {
  const speech = await resolveSpeechEngine(deps);
  if (!speech || typeof speech.speak !== 'function') {
    await stopAndroidSpeech(deps);
    const result = { ok: false, reason: 'unsupported', locale: 'en-IN', shortLang: 'en' };
    activeState = { ...activeState, errorReason: 'unsupported' };
    notifyListeners();
    if (onError) onError(result);
    return result;
  }

  await stopAndroidSpeech(deps);
  const sessionToken = activeSessionToken;

  const prepared = prepareSpeechText(rawText);
  if (!prepared) {
    return { ok: false, reason: 'empty', locale: 'en-IN', shortLang: 'en' };
  }

  const primaryLocale = resolveMessageTtsLocale(prepared, metadata);
  const discovery = await loadAndroidVoices(speech, deps.retryDelayMs ?? 150);
  if (sessionToken !== activeSessionToken) {
    return { ok: false, reason: 'cancelled', locale: primaryLocale, shortLang: getShortLang(primaryLocale) };
  }

  const primaryMatch = selectBestNativeVoice(discovery.voices, primaryLocale);
  if (!primaryMatch) {
    const result = {
      ok: false,
      reason: 'voice_unavailable',
      locale: primaryLocale,
      shortLang: getShortLang(primaryLocale),
      voicesCount: discovery.voices.length,
    };
    activeState = {
      ownerId: null,
      isSpeaking: false,
      locale: primaryLocale,
      voiceName: null,
      voiceIdentifier: null,
      errorReason: 'voice_unavailable',
    };
    notifyListeners();
    if (onError) onError(result);
    return result;
  }

  const segments = splitSpeechSegments(prepared, primaryLocale);
  if (segments.length === 0) {
    return { ok: false, reason: 'empty', locale: primaryLocale, shortLang: getShortLang(primaryLocale) };
  }

  const resolvedSegments = segments.map((seg) => {
    const segMatch =
      seg.locale === primaryLocale ? primaryMatch : selectBestNativeVoice(discovery.voices, seg.locale);
    const chosen = segMatch || primaryMatch;
    const effectiveLocale = segMatch ? seg.locale : primaryLocale;
    const prosody = getProsodyForLocale(effectiveLocale, speechSpeed);
    return {
      text: seg.text,
      locale: chosen.voice.language || effectiveLocale,
      voice: chosen.voice,
      rate: prosody.rate,
      pitch: prosody.pitch,
    };
  });

  activeState = {
    ownerId,
    isSpeaking: true,
    locale: primaryLocale,
    voiceName: primaryMatch.voice.name || primaryMatch.voice.identifier || null,
    voiceIdentifier: primaryMatch.voice.identifier || null,
    errorReason: null,
  };
  notifyListeners();

  const playChunk = (index) => {
    if (sessionToken !== activeSessionToken) return;
    if (index >= resolvedSegments.length) {
      activeState = {
        ownerId: null,
        isSpeaking: false,
        locale: null,
        voiceName: null,
        voiceIdentifier: null,
        errorReason: null,
      };
      notifyListeners();
      return;
    }

    const seg = resolvedSegments[index];
    const speakOptions = {
      language: seg.locale,
      rate: seg.rate,
      pitch: seg.pitch,
      onStart: () => {
        if (sessionToken !== activeSessionToken) return;
        activeState = {
          ownerId,
          isSpeaking: true,
          locale: seg.locale,
          voiceName: seg.voice?.name || seg.voice?.identifier || null,
          voiceIdentifier: seg.voice?.identifier || null,
          errorReason: null,
        };
        notifyListeners();
      },
      onDone: () => {
        if (sessionToken !== activeSessionToken) return;
        playChunk(index + 1);
      },
      onStopped: () => {
        if (sessionToken !== activeSessionToken) return;
        activeState = {
          ownerId: null,
          isSpeaking: false,
          locale: null,
          voiceName: null,
          voiceIdentifier: null,
          errorReason: null,
        };
        notifyListeners();
      },
      onError: () => {
        if (sessionToken !== activeSessionToken) return;
        activeState = {
          ownerId: null,
          isSpeaking: false,
          locale: null,
          voiceName: null,
          voiceIdentifier: null,
          errorReason: 'playback_error',
        };
        notifyListeners();
        if (onError) {
          onError({
            ok: false,
            reason: 'playback_error',
            locale: seg.locale,
            shortLang: getShortLang(seg.locale),
          });
        }
      },
    };

    if (seg.voice?.identifier) {
      speakOptions.voice = seg.voice.identifier;
    }

    speech.speak(seg.text, speakOptions);
  };

  playChunk(0);

  return {
    ok: true,
    locale: primaryLocale,
    shortLang: getShortLang(primaryLocale),
    voiceIdentifier: primaryMatch.voice.identifier || null,
    voiceName: primaryMatch.voice.name || primaryMatch.voice.identifier || null,
    voiceLanguage: primaryMatch.voice.language || primaryLocale,
    voiceQuality: primaryMatch.voice.quality || 'Default',
    segmentsCount: resolvedSegments.length,
    segments: resolvedSegments.map((s) => ({
      text: s.text,
      locale: s.locale,
      voiceIdentifier: s.voice?.identifier || null,
      rate: s.rate,
      pitch: s.pitch,
    })),
  };
}

export async function previewAndroidLanguageVoice(locale, options = {}, deps = {}) {
  const normalized = normalizeUiLangCode(locale);
  const sample = TTS_PREVIEW_SAMPLES[normalized] || TTS_PREVIEW_SAMPLES['en-IN'];
  return speakAndroidText(
    sample,
    {
      ownerId: options.ownerId || `preview-${normalized}`,
      metadata: { tts_locale: normalized, response_language: getShortLang(normalized) },
      speechSpeed: options.speechSpeed ?? 1.0,
      onError: options.onError,
    },
    deps
  );
}

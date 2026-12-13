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

// Active Web playback singleton state so only one utterance plays at a time.
const listeners = new Set();
let activeState = {
  ownerId: null,
  isSpeaking: false,
  locale: null,
  voiceName: null,
  errorReason: null,
};
let activeSessionToken = 0;
let activeUtteranceRef = null;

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

export function getWebTtsSnapshot() {
  return { ...activeState };
}

export function subscribeWebTts(listener) {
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
    // Shahmukhi (Perso-Arabic) Punjabi voices cannot read Gurmukhi script reliably.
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

function scoreWebVoiceQuality(voice) {
  const name = String(voice?.name || '').toLowerCase();
  const uri = String(voice?.voiceURI || '').toLowerCase();
  let bonus = 0;

  if (name.includes('natural') || name.includes('neural') || name.includes('online')) {
    bonus += 140;
  } else if (voice?.localService === false) {
    bonus += 70;
  }

  if (name.includes('google') || uri.includes('google') || name.includes('wavenet')) {
    bonus += 90;
  }

  if (
    /(swara|madhur|neerja|prabhat|heera|ravi|aditi|kajal|gul|uzma|asad|salman|vaani|ojas|gurpreet)/i.test(
      name
    )
  ) {
    bonus += 45;
  }

  if (voice?.default) {
    bonus += 5;
  }

  if (name.includes('espeak') || name.includes('festival')) {
    bonus -= 60;
  }

  return bonus;
}

/**
 * Selects the best matching Web SpeechSynthesisVoice strictly by BCP-47 locale.
 * Never falls back across languages (e.g., never selects English for Hindi/Urdu/Punjabi).
 */
export function selectBestWebVoice(voices, targetLocale) {
  if (!Array.isArray(voices) || voices.length === 0) return null;
  const target = normalizeUiLangCode(targetLocale);

  const ranked = [];
  for (const voice of voices) {
    if (!voice || !voice.lang) continue;
    const rank = getLocaleMatchRank(voice.lang, target);
    if (rank < 0) continue;
    const score = rank + scoreWebVoiceQuality(voice);
    ranked.push({
      voice,
      matchedLocale: normalizeBcp47Tag(voice.lang),
      rank,
      score,
    });
  }

  if (ranked.length === 0) return null;
  ranked.sort((a, b) => b.score - a.score);
  return ranked[0];
}

/**
 * Resolves the primary TTS locale using backend metadata (tts_locale / response_language)
 * while guarding against stale metadata if the message text is predominantly another script.
 */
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
      // Only override an English response when native script clearly dominates (never for isolated quoted terms)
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

/**
 * Prepares AI response text for natural speech synthesis without altering language or script.
 * Strips Markdown tokens, raw URLs, emoji pictographs, and normalizes pause boundaries.
 */
export function prepareSpeechText(rawText) {
  if (!rawText || typeof rawText !== 'string') return '';

  let text = rawText
    // Strip HTML tags
    .replace(/<[^>]+>/g, ' ')
    // Preserve readable label of Markdown links [label](url)
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/gi, '$1')
    // Remove bare URLs that TTS would spell character-by-character
    .replace(/https?:\/\/[^\s)]+/gi, '')
    // Remove fenced code backticks and inline backticks
    .replace(/```[\s\S]*?```/g, (block) => block.replace(/```[a-zA-Z]*\n?/g, '').replace(/```/g, ''))
    .replace(/`([^`]+)`/g, '$1')
    // Remove Markdown table divider rows like |---|---|
    .replace(/^\s*\|?(?:\s*:?-+:?\s*\|)+\s*:?-+:?\s*\|?\s*$/gm, '')
    // Replace Markdown table pipes with spoken pause commas
    .replace(/\|/g, ', ')
    // Remove Markdown heading prefixes, blockquotes, horizontal rules, emphasis markers
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s{0,3}>\s?/gm, '')
    .replace(/^\s*([-*_]){3,}\s*$/gm, '')
    .replace(/[*_~]/g, '')
    // Remove decorative bullets at line start
    .replace(/^\s*[•●▪▫‣◦-]\s+/gm, '')
    // Remove emojis and variation selectors that TTS reads awkwardly mid-sentence
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0E\uFE0F]/gu, '');

  // Ensure line breaks introduce clean natural pauses if a line doesn't already end with punctuation
  const lines = text
    .split(/\r?\n+/)
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .filter(Boolean)
    .map((line) => (/[.!?।۔,:;…]$/.test(line) ? line : `${line}.`));

  text = lines
    .join(' ')
    // Replace spaced em/en dashes and word slashes with brief pause commas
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

/**
 * Splits cleaned text into sentence-respecting chunks with per-segment language tags
 * for safe mixed-language handling and reliable browser playback.
 */
export function splitSpeechSegments(preparedText, primaryLocale = 'en-IN', maxChunkChars = 240) {
  const text = String(preparedText || '').trim();
  if (!text) return [];

  const primary = normalizeUiLangCode(primaryLocale);
  // Protect decimal numbers, abbreviations, and numbered list prefixes (e.g. "1. Book...") from premature breaks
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
      // Sub-split overly long clauses on commas/spaces cleanly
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

/**
 * Loads SpeechSynthesis voices reliably, waiting for async `voiceschanged` if needed.
 */
export function loadWebVoices(synthArg, timeoutMs = 700) {
  const synth = synthArg || (typeof window !== 'undefined' ? window.speechSynthesis : null);
  if (!synth || typeof synth.getVoices !== 'function') {
    return Promise.resolve([]);
  }

  const initial = synth.getVoices() || [];
  if (initial.length > 0) {
    return Promise.resolve(initial);
  }

  return new Promise((resolve) => {
    let settled = false;
    let timer = null;

    const finish = () => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      if (typeof synth.removeEventListener === 'function') {
        try {
          synth.removeEventListener('voiceschanged', onVoicesChanged);
        } catch {
          // ignore
        }
      }
      if ('onvoiceschanged' in synth && synth.onvoiceschanged === onVoicesChanged) {
        try {
          synth.onvoiceschanged = null;
        } catch {
          // ignore
        }
      }
      try {
        resolve(synth.getVoices() || []);
      } catch {
        resolve([]);
      }
    };

    const onVoicesChanged = () => {
      const current = synth.getVoices ? synth.getVoices() : [];
      if (current && current.length > 0) {
        finish();
      }
    };

    if (typeof synth.addEventListener === 'function') {
      synth.addEventListener('voiceschanged', onVoicesChanged);
    } else if ('onvoiceschanged' in synth) {
      synth.onvoiceschanged = onVoicesChanged;
    }

    timer = setTimeout(finish, timeoutMs);
  });
}

export async function inspectWebVoiceSupport(targetLocale = 'en-IN', deps = {}) {
  const synth = deps.synth || (typeof window !== 'undefined' ? window.speechSynthesis : null);
  if (!synth || typeof synth.getVoices !== 'function') {
    return {
      supported: false,
      available: false,
      targetLocale: normalizeUiLangCode(targetLocale),
      voicesCount: 0,
      selectedVoice: null,
    };
  }

  const voices = await loadWebVoices(synth, deps.timeoutMs);
  const normalized = normalizeUiLangCode(targetLocale);
  const matched = selectBestWebVoice(voices, normalized);

  return {
    supported: true,
    available: Boolean(matched),
    targetLocale: normalized,
    voicesCount: voices.length,
    selectedVoice: matched
      ? {
          name: matched.voice.name,
          lang: matched.voice.lang,
          voiceURI: matched.voice.voiceURI || matched.voice.name,
          localService: Boolean(matched.voice.localService),
        }
      : null,
  };
}

export function stopWebSpeech(deps = {}) {
  activeSessionToken += 1;
  activeUtteranceRef = null;
  const synth = deps.synth || (typeof window !== 'undefined' ? window.speechSynthesis : null);
  if (synth && typeof synth.cancel === 'function') {
    try {
      synth.cancel();
    } catch {
      // ignore
    }
  }
  activeState = {
    ownerId: null,
    isSpeaking: false,
    locale: null,
    voiceName: null,
    errorReason: null,
  };
  notifyListeners();
}

export function syncWebTtsOnTabChange(prevTab, nextTab, hasStartedJourney = true, deps = {}) {
  if (!hasStartedJourney || prevTab !== nextTab) {
    stopWebSpeech(deps);
    return true;
  }
  return false;
}

export async function speakWebText(
  rawText,
  { ownerId = 'default', metadata = {}, speechSpeed = 1.0, onError = null } = {},
  deps = {}
) {
  const synth = deps.synth || (typeof window !== 'undefined' ? window.speechSynthesis : null);
  const UtteranceCtor =
    deps.UtteranceCtor || (typeof window !== 'undefined' ? window.SpeechSynthesisUtterance : null);

  if (!synth || !UtteranceCtor) {
    stopWebSpeech(deps);
    const result = { ok: false, reason: 'unsupported', locale: 'en-IN', shortLang: 'en' };
    activeState = { ...activeState, errorReason: 'unsupported' };
    notifyListeners();
    if (onError) onError(result);
    return result;
  }

  // Stop any existing session immediately so two utterances never overlap.
  stopWebSpeech(deps);
  const sessionToken = activeSessionToken;

  const prepared = prepareSpeechText(rawText);
  if (!prepared) {
    return { ok: false, reason: 'empty', locale: 'en-IN', shortLang: 'en' };
  }

  const primaryLocale = resolveMessageTtsLocale(prepared, metadata);
  const voices = await loadWebVoices(synth, deps.timeoutMs);
  if (sessionToken !== activeSessionToken) {
    return { ok: false, reason: 'cancelled', locale: primaryLocale, shortLang: getShortLang(primaryLocale) };
  }

  const primaryMatch = selectBestWebVoice(voices, primaryLocale);
  if (!primaryMatch) {
    const result = {
      ok: false,
      reason: 'voice_unavailable',
      locale: primaryLocale,
      shortLang: getShortLang(primaryLocale),
      voicesCount: voices.length,
    };
    activeState = {
      ownerId: null,
      isSpeaking: false,
      locale: primaryLocale,
      voiceName: null,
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
    const segMatch = seg.locale === primaryLocale ? primaryMatch : selectBestWebVoice(voices, seg.locale);
    // Keep words intact using the verified primary voice if a minor foreign clause lacks its own voice.
    const chosen = segMatch || primaryMatch;
    const effectiveLocale = segMatch ? seg.locale : primaryLocale;
    const prosody = getProsodyForLocale(effectiveLocale, speechSpeed);
    return {
      text: seg.text,
      locale: chosen.voice.lang || effectiveLocale,
      voice: chosen.voice,
      rate: prosody.rate,
      pitch: prosody.pitch,
    };
  });

  activeState = {
    ownerId,
    isSpeaking: true,
    locale: primaryLocale,
    voiceName: primaryMatch.voice.name || null,
    errorReason: null,
  };
  notifyListeners();

  const playChunk = (index) => {
    if (sessionToken !== activeSessionToken) return;
    if (index >= resolvedSegments.length) {
      activeUtteranceRef = null;
      activeState = {
        ownerId: null,
        isSpeaking: false,
        locale: null,
        voiceName: null,
        errorReason: null,
      };
      notifyListeners();
      return;
    }

    const seg = resolvedSegments[index];
    const utter = new UtteranceCtor(seg.text);
    utter.voice = seg.voice;
    utter.lang = seg.locale;
    utter.rate = seg.rate;
    utter.pitch = seg.pitch;
    activeUtteranceRef = utter;

    utter.onstart = () => {
      if (sessionToken !== activeSessionToken) return;
      activeState = {
        ownerId,
        isSpeaking: true,
        locale: seg.locale,
        voiceName: seg.voice?.name || null,
        errorReason: null,
      };
      notifyListeners();
    };

    utter.onend = () => {
      if (sessionToken !== activeSessionToken) return;
      playChunk(index + 1);
    };

    utter.onerror = () => {
      if (sessionToken !== activeSessionToken) return;
      activeUtteranceRef = null;
      activeState = {
        ownerId: null,
        isSpeaking: false,
        locale: null,
        voiceName: null,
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
    };

    synth.speak(utter);
  };

  playChunk(0);

  return {
    ok: true,
    locale: primaryLocale,
    shortLang: getShortLang(primaryLocale),
    voiceName: primaryMatch.voice.name || null,
    voiceLang: primaryMatch.voice.lang || primaryLocale,
    segmentsCount: resolvedSegments.length,
    segments: resolvedSegments.map((s) => ({
      text: s.text,
      locale: s.locale,
      voiceName: s.voice?.name || null,
      rate: s.rate,
      pitch: s.pitch,
    })),
  };
}

export async function previewWebLanguageVoice(locale, options = {}, deps = {}) {
  const normalized = normalizeUiLangCode(locale);
  const sample = TTS_PREVIEW_SAMPLES[normalized] || TTS_PREVIEW_SAMPLES['en-IN'];
  return speakWebText(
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

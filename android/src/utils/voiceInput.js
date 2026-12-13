/**
 * Direct In-App Speech Recognition Controller for Yatra AI Android & Web.
 *
 * Uses Android's native OS SpeechRecognizer via `expo-speech-recognition` when compiled
 * into a native/EAS build, without persisting raw microphone audio (`recordingOptions: { persist: false }`),
 * without opening the soft keyboard, and without ever auto-submitting recognized text.
 *
 * Safely degrades to explicit unavailability notices + optional user-triggered keyboard fallback
 * if run in Expo Go or an older APK lacking the native `ExpoSpeechRecognition` module.
 */

export const SUPPORTED_VOICE_LANGUAGES = [
  { code: 'en-IN', label: 'English (IN)', shortLabel: 'EN', engineNote: 'Standard OS voice & speech recognition' },
  { code: 'hi-IN', label: 'हिन्दी (hi-IN)', shortLabel: 'HI', engineNote: 'Standard OS voice & speech recognition' },
  { code: 'ur-IN', label: 'اردو (ur-IN)', shortLabel: 'UR', engineNote: 'Requires OS voice/speech pack where available' },
  { code: 'pa-IN', label: 'ਪੰਜਾਬੀ (pa-IN)', shortLabel: 'PA', engineNote: 'Requires OS voice/speech pack where available' },
  { code: 'as-IN', label: 'অসমীয়া (as-IN)', shortLabel: 'AS', engineNote: 'Depends on OS speech/TTS pack; keyboard & chat fully supported' },
  { code: 'ta-IN', label: 'தமிழ் (ta-IN)', shortLabel: 'TA', engineNote: 'Supported when device Google speech/TTS pack is installed' },
  { code: 'te-IN', label: 'తెలుగు (te-IN)', shortLabel: 'TE', engineNote: 'Supported when device Google speech/TTS pack is installed' },
];

export const VOICE_STATES = {
  IDLE: 'idle',
  REQUESTING_PERMISSION: 'requesting_permission',
  LISTENING: 'listening',
  PROCESSING: 'processing',
  COMPLETED: 'completed',
  ERROR: 'error',
};

function matchesVoiceLocale(v, shortCode, aliases) {
  if (v === shortCode || v.startsWith(`${shortCode}-`)) return true;
  for (const alias of aliases) {
    if (v === alias) return true;
    const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`(?:^|[\\s(\\[/,])${escaped}(?:$|[\\s)\\]/,])`).test(v)) {
      return true;
    }
  }
  return false;
}

/**
 * Normalizes a requested voice locale strictly to one of the supported Indian locales.
 */
export function normalizeVoiceLocale(rawLang) {
  if (!rawLang || typeof rawLang !== 'string') return 'en-IN';
  const cleaned = rawLang.trim().replace(/_/g, '-').toLowerCase();
  if (!cleaned || cleaned === 'auto' || cleaned === 'default') return 'en-IN';
  if (matchesVoiceLocale(cleaned, 'hi', ['hindi', 'हिन्दी', 'हिंदी'])) return 'hi-IN';
  if (matchesVoiceLocale(cleaned, 'ur', ['urdu', 'اردو'])) return 'ur-IN';
  if (matchesVoiceLocale(cleaned, 'pa', ['punjabi', 'ਪੰਜਾਬੀ'])) return 'pa-IN';
  if (matchesVoiceLocale(cleaned, 'as', ['assamese', 'অসমীয়া', 'असमिया'])) return 'as-IN';
  if (matchesVoiceLocale(cleaned, 'ta', ['tamil', 'தமிழ்', 'तमिल'])) return 'ta-IN';
  if (matchesVoiceLocale(cleaned, 'te', ['telugu', 'తెలుగు', 'तेलुगु'])) return 'te-IN';
  return 'en-IN';
}

export function getVoicePlatformCapabilityNote(langCode) {
  return getVoiceLanguageMeta(langCode).engineNote || '';
}

export function getVoiceLanguageMeta(langCode) {
  const normalized = normalizeVoiceLocale(langCode);
  return SUPPORTED_VOICE_LANGUAGES.find((item) => item.code === normalized) || SUPPORTED_VOICE_LANGUAGES[0];
}

/**
 * Merges a streaming partial or final utterance against the draft text captured
 * before recognition started, preventing duplicated words on repeated partial events.
 */
export function mergeTranscriptWithDraft(baseDraft, utterance) {
  const draft = String(baseDraft || '').trim();
  const spoken = String(utterance || '').trim();
  if (!spoken) return String(baseDraft || '');
  if (!draft) return spoken;
  return `${draft} ${spoken}`;
}

/**
 * Maps Web Speech API / ExpoSpeechRecognition error codes to user-friendly,
 * non-technical states distinguishing permissions, hardware, network, locale, and timeout.
 */
export function mapVoiceRecognitionError(errorCode, rawMessage = '', langCode = 'en-IN') {
  const code = String(errorCode || '').trim().toLowerCase();
  const langMeta = getVoiceLanguageMeta(langCode);

  switch (code) {
    case 'aborted':
      return {
        category: 'CANCELLED',
        isFatal: false,
        canRetry: false,
        suggestKeyboardFallback: false,
        message: '',
      };

    case 'not-allowed':
    case 'permission-denied':
      return {
        category: 'PERMISSION_DENIED',
        isFatal: false,
        canRetry: true,
        suggestKeyboardFallback: true,
        message: 'Microphone permission was denied. Allow Microphone access in Android Settings or tap Retry.',
      };

    case 'native-module-unavailable':
      return {
        category: 'REBUILD_REQUIRED',
        isFatal: false,
        canRetry: false,
        suggestKeyboardFallback: true,
        message: 'Direct native mic requires an EAS APK / development build. Use keyboard input below or rebuild with expo-speech-recognition.',
      };

    case 'service-not-allowed':
    case 'recognizer-unavailable':
      return {
        category: 'MICROPHONE_UNAVAILABLE',
        isFatal: false,
        canRetry: true,
        suggestKeyboardFallback: true,
        message: 'On-device speech service is unavailable. Ensure Google Speech Services is enabled or use keyboard input.',
      };

    case 'audio-capture':
    case 'busy':
      return {
        category: 'MIC_HARDWARE_ERROR',
        isFatal: false,
        canRetry: true,
        suggestKeyboardFallback: true,
        message: 'Microphone is unavailable or busy with another app. Close other audio apps and tap Retry.',
      };

    case 'network':
      return {
        category: 'NETWORK_ERROR',
        isFatal: false,
        canRetry: true,
        suggestKeyboardFallback: true,
        message: 'Speech recognition needs a network connection or an offline Google voice pack. Check connectivity and tap Retry.',
      };

    case 'language-not-supported':
      return {
        category: 'LANGUAGE_UNAVAILABLE',
        isFatal: false,
        canRetry: false,
        suggestKeyboardFallback: true,
        message: `${langMeta.label} speech recognition is not available on this device yet. Try another voice language or keyboard input.`,
      };

    case 'no-speech':
    case 'speech-timeout':
    case 'nomatch':
      return {
        category: 'NO_SPEECH',
        isFatal: false,
        canRetry: true,
        suggestKeyboardFallback: false,
        message: 'No clear speech was heard. Tap Retry and speak closer to the microphone.',
      };

    case 'too-many-requests':
      return {
        category: 'RATE_LIMITED',
        isFatal: false,
        canRetry: true,
        suggestKeyboardFallback: true,
        message: 'Speech service is temporarily busy. Wait a moment and tap Retry.',
      };

    default: {
      const detail = String(rawMessage || '').trim();
      return {
        category: 'UNKNOWN_ERROR',
        isFatal: false,
        canRetry: true,
        suggestKeyboardFallback: true,
        message: detail
          ? `Voice input paused (${detail}). Tap Retry or type directly.`
          : 'Could not recognize speech. Tap Retry or type directly.',
      };
    }
  }
}

/**
 * Safely resolves the native speech-recognition module without crashing when absent
 * (e.g., Expo Go, Jest/Node unit tests, or older pre-rebuild APK containers).
 */
export function loadNativeSpeechRecognitionModule(deps = {}) {
  if (deps.speechModule) {
    return deps.speechModule;
  }
  if (typeof globalThis !== 'undefined' && globalThis.__YATRA_SPEECH_RECOGNITION__) {
    return globalThis.__YATRA_SPEECH_RECOGNITION__;
  }
  try {
    // Dynamic require prevents requireNativeModule() crash at bundle load time in Expo Go
    const mod = require('expo-speech-recognition');
    return mod?.ExpoSpeechRecognitionModule || null;
  } catch {
    return null;
  }
}

/**
 * Checks whether a normalized BCP-47 voice locale (or its primary subtag) matches
 * the device's reported speech locales when `getSupportedLocales()` returns a non-empty list.
 */
export function isLocaleSupportedByDeviceList(langCode, localeReport) {
  if (!localeReport || typeof localeReport !== 'object') return true;
  const combined = [
    ...(Array.isArray(localeReport.locales) ? localeReport.locales : []),
    ...(Array.isArray(localeReport.installedLocales) ? localeReport.installedLocales : []),
  ]
    .map((entry) => String(entry || '').trim().toLowerCase().replace(/_/g, '-'))
    .filter(Boolean);

  if (combined.length === 0) return true;

  const target = normalizeVoiceLocale(langCode).toLowerCase();
  const baseSubtag = target.split('-')[0];
  return combined.some((item) => item === target || item.startsWith(`${baseSubtag}-`) || item === baseSubtag);
}

/**
 * Starts a direct in-app native speech recognition session (`expo-speech-recognition`).
 * Never opens the soft keyboard, never records/persists audio files, and never auto-submits text.
 */
export async function startDirectNativeVoiceSession({
  lang = 'en-IN',
  baseDraft = '',
  speechModule: injectedModule = null,
  onStateChange = () => {},
  onTranscriptChange = () => {},
  onFinalTranscript = () => {},
  onVolumeChange = () => {},
  onError = () => {},
  onCancel = () => {},
} = {}) {
  const normalizedLang = normalizeVoiceLocale(lang);
  const speechModule = loadNativeSpeechRecognitionModule({ speechModule: injectedModule });

  if (!speechModule || typeof speechModule.start !== 'function') {
    const mapped = mapVoiceRecognitionError('native-module-unavailable', '', normalizedLang);
    onStateChange(VOICE_STATES.ERROR, mapped);
    onError(mapped);
    return null;
  }

  if (typeof speechModule.isRecognitionAvailable === 'function') {
    try {
      const available = speechModule.isRecognitionAvailable();
      if (!available) {
        const mapped = mapVoiceRecognitionError('service-not-allowed', '', normalizedLang);
        onStateChange(VOICE_STATES.ERROR, mapped);
        onError(mapped);
        return null;
      }
    } catch {
      const mapped = mapVoiceRecognitionError('service-not-allowed', '', normalizedLang);
      onStateChange(VOICE_STATES.ERROR, mapped);
      onError(mapped);
      return null;
    }
  }

  onStateChange(VOICE_STATES.REQUESTING_PERMISSION, { lang: normalizedLang });

  try {
    let perm = typeof speechModule.getPermissionsAsync === 'function'
      ? await speechModule.getPermissionsAsync()
      : { granted: false };

    if (!perm?.granted && typeof speechModule.requestPermissionsAsync === 'function') {
      perm = await speechModule.requestPermissionsAsync();
    }

    if (!perm?.granted) {
      const mapped = mapVoiceRecognitionError('not-allowed', '', normalizedLang);
      onStateChange(VOICE_STATES.ERROR, mapped);
      onError(mapped);
      return null;
    }
  } catch (err) {
    const mapped = mapVoiceRecognitionError('not-allowed', err?.message || '', normalizedLang);
    onStateChange(VOICE_STATES.ERROR, mapped);
    onError(mapped);
    return null;
  }

  if (typeof speechModule.getSupportedLocales === 'function') {
    try {
      const localeReport = await speechModule.getSupportedLocales();
      if (!isLocaleSupportedByDeviceList(normalizedLang, localeReport)) {
        const mapped = mapVoiceRecognitionError('language-not-supported', '', normalizedLang);
        onStateChange(VOICE_STATES.ERROR, mapped);
        onError(mapped);
        return null;
      }
    } catch {
      // Ignore locale enumeration failure; proceed and let native recognizer report language errors if any
    }
  }

  const subscriptions = [];
  let disposed = false;
  let cancelled = false;
  let finalized = false;
  let lastTranscript = '';
  let currentState = VOICE_STATES.LISTENING;

  const cleanupListeners = () => {
    if (disposed) return;
    disposed = true;
    for (const sub of subscriptions) {
      try {
        sub?.remove?.();
      } catch {
        // ignore listener cleanup error
      }
    }
    subscriptions.length = 0;
  };

  const subscribe = (eventName, handler) => {
    if (typeof speechModule.addListener === 'function') {
      const handle = speechModule.addListener(eventName, handler);
      if (handle) subscriptions.push(handle);
    }
  };

  subscribe('start', () => {
    if (disposed || cancelled) return;
    currentState = VOICE_STATES.LISTENING;
    onStateChange(VOICE_STATES.LISTENING, { lang: normalizedLang });
  });

  subscribe('result', (event) => {
    if (disposed || cancelled) return;
    const transcript = String(event?.results?.[0]?.transcript || '').trim();
    if (transcript) {
      lastTranscript = transcript;
      onTranscriptChange(mergeTranscriptWithDraft(baseDraft, transcript), {
        transcript,
        isFinal: Boolean(event?.isFinal),
      });
    }
    if (event?.isFinal) {
      finalized = true;
      currentState = VOICE_STATES.COMPLETED;
      cleanupListeners();
      const merged = mergeTranscriptWithDraft(baseDraft, transcript || lastTranscript);
      onStateChange(VOICE_STATES.COMPLETED, { lang: normalizedLang, transcript: transcript || lastTranscript });
      onFinalTranscript(merged, { transcript: transcript || lastTranscript });
    }
  });

  subscribe('volumechange', (event) => {
    if (disposed || cancelled) return;
    const rawVol = Number(event?.value);
    if (Number.isFinite(rawVol)) {
      // Map [-2, 10] native range into normalized [0, 1] meter
      const normalized = Math.min(1, Math.max(0, (rawVol + 2) / 12));
      onVolumeChange(normalized);
    }
  });

  subscribe('nomatch', () => {
    if (disposed || cancelled || finalized) return;
    currentState = VOICE_STATES.ERROR;
    cleanupListeners();
    const mapped = mapVoiceRecognitionError('nomatch', '', normalizedLang);
    onStateChange(VOICE_STATES.ERROR, mapped);
    onError(mapped);
  });

  subscribe('error', (event) => {
    if (disposed) return;
    if (cancelled || event?.error === 'aborted') {
      cleanupListeners();
      onStateChange(VOICE_STATES.IDLE, { lang: normalizedLang });
      return;
    }
    currentState = VOICE_STATES.ERROR;
    cleanupListeners();
    const mapped = mapVoiceRecognitionError(event?.error, event?.message || '', normalizedLang);
    onStateChange(VOICE_STATES.ERROR, mapped);
    onError(mapped);
  });

  subscribe('end', () => {
    if (disposed || cancelled) {
      cleanupListeners();
      return;
    }
    if (!finalized && currentState !== VOICE_STATES.ERROR) {
      cleanupListeners();
      if (lastTranscript) {
        finalized = true;
        currentState = VOICE_STATES.COMPLETED;
        const merged = mergeTranscriptWithDraft(baseDraft, lastTranscript);
        onStateChange(VOICE_STATES.COMPLETED, { lang: normalizedLang, transcript: lastTranscript });
        onFinalTranscript(merged, { transcript: lastTranscript });
      } else {
        currentState = VOICE_STATES.IDLE;
        onStateChange(VOICE_STATES.IDLE, { lang: normalizedLang });
      }
    }
  });

  onStateChange(VOICE_STATES.LISTENING, { lang: normalizedLang });

  try {
    speechModule.start({
      lang: normalizedLang,
      interimResults: true,
      maxAlternatives: 1,
      continuous: false,
      addsPunctuation: true,
      recordingOptions: { persist: false },
      volumeChangeEventOptions: { enabled: true, intervalMillis: 150 },
    });
  } catch (err) {
    cleanupListeners();
    const mapped = mapVoiceRecognitionError('audio-capture', err?.message || '', normalizedLang);
    onStateChange(VOICE_STATES.ERROR, mapped);
    onError(mapped);
    return null;
  }

  return {
    lang: normalizedLang,
    stop: () => {
      if (disposed || cancelled) return;
      currentState = VOICE_STATES.PROCESSING;
      onStateChange(VOICE_STATES.PROCESSING, { lang: normalizedLang });
      try {
        speechModule.stop();
      } catch {
        // ignore stop errors
      }
    },
    cancel: () => {
      if (cancelled) return;
      cancelled = true;
      currentState = VOICE_STATES.IDLE;
      cleanupListeners();
      try {
        speechModule.abort();
      } catch {
        // ignore abort errors
      }
      onCancel(String(baseDraft || ''));
      onStateChange(VOICE_STATES.IDLE, { lang: normalizedLang });
    },
    dispose: () => {
      cancelled = true;
      cleanupListeners();
      try {
        speechModule.abort();
      } catch {
        // ignore dispose abort errors
      }
    },
  };
}


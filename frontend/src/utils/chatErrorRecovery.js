/**
 * frontend/src/utils/chatErrorRecovery.js
 *
 * Pure error-propagation and localized chat recovery helpers for Web AIChat.
 * Keeps SSE stream error handling, fallback eligibility, and 7-language
 * localized recovery messages deterministic and testable outside JSX.
 */

export const TIMEOUT_ERROR_MESSAGES = {
  en: '**Request Timed Out:** The pilgrimage coordinator took longer than expected to respond. Please check your connection and try again.',
  hi: '**समय समाप्त:** यात्रा समन्वयक से उत्तर मिलने में अपेक्षा से अधिक समय लगा। कृपया इंटरनेट जांचें और पुनः प्रयास करें।',
  ur: '**وقت ختم ہو گیا:** یاترا کوآرڈینیٹر سے جواب موصول ہونے میں زیادہ وقت لگا۔ براہ کرم اپنا انٹرنیٹ چیک کریں اور دوبارہ کوشش کریں۔',
  pa: '**ਸਮਾਂ ਸਮਾਪਤ:** ਯਾਤਰਾ ਕੋਆਰਡੀਨੇਟਰ ਤੋਂ ਜਵਾਬ ਮਿਲਣ ਵਿੱਚ ਜ਼ਿਆਦਾ ਸਮਾਂ ਲੱਗਾ। ਕਿਰਪਾ ਕਰਕੇ ਆਪਣਾ ਕੁਨੈਕਸ਼ਨ ਚੈੱਕ ਕਰੋ ਅਤੇ ਦੁਬਾਰਾ ਕੋਸ਼ਿਸ਼ ਕਰੋ।',
  as: '**সময় উকলিল:** যাত্ৰা সমন্বয়কৰ পৰা উত্তৰ পোৱাত আশাতকৈ বেছি সময় লাগিল। অনুগ্ৰহ কৰি সংযোগ পৰীক্ষা কৰি পুনৰ চেষ্টা কৰক।',
  ta: '**நேரம் முடிந்தது:** யாத்திரை ஒருங்கிணைப்பாளரிடம் இருந்து பதில் வர அதிக நேரம் ஆனது. இணைய இணைப்பைச் சரிபார்த்து மீண்டும் முயற்சிக்கவும்.',
  te: '**సమయం ముగిసింది:** యాత్ర సమన్వయకర్త నుండి సమాధానం రావడానికి ఎక్కువ సమయం పట్టింది. దయచేసి ఇంటర్నెట్ తనిఖీ చేసి మళ్లీ ప్రయత్నించండి.',
};

export const CONNECTION_ERROR_MESSAGES = {
  en: '**Connection Issue:** Unable to reach the pilgrimage service. Please verify the backend is running and try again.',
  hi: '**कनेक्शन समस्या:** यात्रा सेवा से संपर्क नहीं हो सका। कृपया अपना इंटरनेट कनेक्शन जांचें और पुनः प्रयास करें।',
  ur: '**کنکشن کا مسئلہ:** یاترا سروس سے رابطہ نہیں ہو سکا۔ براہ کرم اپنا انٹرنیٹ کنکشن چیک کریں اور دوبارہ کوشش کریں۔',
  pa: '**ਕੁਨੈਕਸ਼ਨ ਸਮੱਸਿਆ:** ਯਾਤਰਾ ਸੇਵਾ ਨਾਲ ਸੰਪਰਕ ਨਹੀਂ ਹੋ ਸਕਿਆ। ਕਿਰਪਾ ਕਰਕੇ ਆਪਣਾ ਇੰਟਰਨੈੱਟ ਚੈੱਕ ਕਰੋ ਅਤੇ ਦੁਬਾਰਾ ਕੋਸ਼ਿਸ਼ ਕਰੋ।',
  as: '**সংযোগৰ সমস্যা:** যাত্ৰা সেৱাৰ সৈতে সংযোগ স্থাপন কৰিব পৰা নগ’ল। অনুগ্ৰহ কৰি ইণ্টাৰনেট পৰীক্ষা কৰি পুনৰ চেষ্টা কৰক।',
  ta: '**இணைப்புச் சிக்கல்:** யாத்திரை சேவையைத் தொடர்பு கொள்ள முடியவில்லை. இணைய இணைப்பைச் சரிபார்த்து மீண்டும் முயற்சிக்கவும்.',
  te: '**కనెక్షన్ సమస్య:** యాత్ర సేవతో అనుసంధానం కాలేకపోయింది. దయచేసి ఇంటర్నెట్ తనిఖీ చేసి మళ్లీ ప్రయత్నించండి.',
};

export const STREAM_FALLBACK_ERROR_MESSAGES = {
  en: 'An error occurred while streaming the response. Please try again.',
  hi: 'क्षमा करें, उत्तर स्ट्रीम करते समय अस्थायी समस्या आई। कृपया पुनः प्रयास करें।',
  ur: 'معذرت، جواب موصول کرتے وقت عارضی خرابی پیش آگئی۔ براہ کرم دوبارہ کوشش کریں۔',
  pa: 'ਮਾਫ਼ ਕਰਨਾ, ਜਵਾਬ ਪ੍ਰਾਪਤ ਕਰਦੇ ਸਮੇਂ ਅਸਥਾਈ ਸਮੱਸਿਆ ਆਈ। ਕਿਰਪਾ ਕਰਕੇ ਦੁਬਾਰਾ ਕੋਸ਼ਿਸ਼ ਕਰੋ।',
  as: 'ক্ষমা কৰিব, উত্তৰ প্ৰাপ্ত কৰোঁতে অস্থায়ী সমস্যা হৈছে। অনুগ্ৰহ কৰি পুনৰ চেষ্টা কৰক।',
  ta: 'மன்னிக்கவும், பதிலைப் பெறும்போது தற்காலிகப் பிழை ஏற்பட்டது. தயவுசெய்து மீண்டும் முயற்சிக்கவும்.',
  te: 'క్షమించండి, సమాధానాన్ని పొందుతున్నప్పుడు తాత్కాలిక అంతరాయం ఏర్పడింది. దయచేసి మళ్లీ ప్రయత్నించండి.',
};

/**
 * Resolves error language cleanly from explicit chat preference or message script.
 */
export function resolveErrorLangForChat(chatLanguagePref = '', userText = '') {
  const pref = String(chatLanguagePref || '').trim().toLowerCase().replace(/_/g, '-');
  if (pref === 'hi' || pref.startsWith('hi-')) return 'hi';
  if (pref === 'ur' || pref.startsWith('ur-')) return 'ur';
  if (pref === 'pa' || pref.startsWith('pa-')) return 'pa';
  if (pref === 'as' || pref.startsWith('as-')) return 'as';
  if (pref === 'ta' || pref.startsWith('ta-')) return 'ta';
  if (pref === 'te' || pref.startsWith('te-')) return 'te';
  if (pref === 'en' || pref.startsWith('en-')) return 'en';

  const txt = String(userText || '');
  if (/[\u0900-\u0963\u0966-\u097F]/.test(txt)) return 'hi';
  if (/[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/.test(txt)) return 'ur';
  if (/[\u0A00-\u0A7F]/.test(txt)) return 'pa';
  if (/[\u0980-\u09FF]/.test(txt)) return 'as';
  if (/[\u0B80-\u0BFF]/.test(txt)) return 'ta';
  if (/[\u0C00-\u0C7F]/.test(txt)) return 'te';
  return 'en';
}

/**
 * Extracts structured AI disclosure consent error metadata from Fetch or Axios HTTP errors.
 */
export function extractAiConsentRequiredError(err) {
  if (!err || typeof err !== 'object') return null;
  const status = err.status ?? err.response?.status ?? null;
  const detail = err.detail ?? err.response?.data?.detail ?? err.data?.detail ?? null;
  const errorCode =
    err.errorCode ||
    (detail && typeof detail === 'object' ? detail.error_code : null) ||
    err.response?.data?.error_code ||
    null;

  if (status !== 403 || errorCode !== 'AI_DISCLOSURE_CONSENT_REQUIRED') {
    return null;
  }
  const message =
    (detail && typeof detail === 'object' && typeof detail.message === 'string' && detail.message.trim()) ||
    (typeof err.message === 'string' && err.message.trim() && !err.message.trim().startsWith('{') ? err.message.trim() : '') ||
    'External AI processing disclosure (Groq) must be accepted before using AI-backed features.';
  const requiredVersion =
    (detail && typeof detail === 'object' && detail.required_version) || null;
  return {
    status: 403,
    errorCode: 'AI_DISCLOSURE_CONSENT_REQUIRED',
    requiredVersion,
    message,
    detail,
  };
}

/**
 * Determines whether a streamChat() rejection should fall back to POST /api/chat.
 * Terminal backend SSE errors, user AbortController cancellations, and authorization/policy
 * rejections (HTTP 401/403 or AI_DISCLOSURE_CONSENT_REQUIRED) do NOT trigger fallback.
 */
export function shouldFallbackToNonStreamingChat(streamErr) {
  if (!streamErr) return false;
  if (streamErr.name === 'AbortError') return false;
  if (streamErr.isBackendStreamError) return false;
  if (extractAiConsentRequiredError(streamErr)) return false;
  const status = streamErr.status ?? streamErr.response?.status ?? null;
  if (status === 401 || status === 403) return false;
  return true;
}

/**
 * Builds a user-safe localized error message for AIChat recovery UI without leaking stack traces.
 */
export function buildChatRecoveryMessage({ err, chatLanguagePref = 'auto', userText = '' } = {}) {
  const errLang = resolveErrorLangForChat(
    err?.responseLanguage || chatLanguagePref,
    userText
  );

  const consentErr = extractAiConsentRequiredError(err);
  if (consentErr) {
    return consentErr.message;
  }

  const errMsg = typeof err?.message === 'string' ? err.message : '';
  const isTimeout = err?.code === 'ECONNABORTED' || errMsg.toLowerCase().includes('timeout');
  const isMisconfigured =
    errMsg.includes('Production API URL') ||
    errMsg.includes('Insecure backend URL') ||
    errMsg.includes('Malformed API URL');

  if (isMisconfigured) {
    return `**Backend Not Connected:** ${errMsg}`;
  }

  if (err?.isBackendStreamError) {
    if (err.hasLocalizedMessage && errMsg.trim()) {
      return errMsg.trim();
    }
    return STREAM_FALLBACK_ERROR_MESSAGES[errLang] || STREAM_FALLBACK_ERROR_MESSAGES.en;
  }

  const backendDetail = err?.detail ?? err?.response?.data?.detail;
  const backendDetailMsg =
    typeof backendDetail === 'string'
      ? backendDetail
      : backendDetail?.message;
  if (typeof backendDetailMsg === 'string' && backendDetailMsg.trim()) {
    return backendDetailMsg.trim();
  }

  if (isTimeout) {
    return TIMEOUT_ERROR_MESSAGES[errLang] || TIMEOUT_ERROR_MESSAGES.en;
  }

  return CONNECTION_ERROR_MESSAGES[errLang] || CONNECTION_ERROR_MESSAGES.en;
}


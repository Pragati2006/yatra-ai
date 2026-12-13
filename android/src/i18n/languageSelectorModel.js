/**
 * Pure language selector option metadata & lookup helpers for Yatra AI (Android).
 * Mirrors frontend/src/i18n/languageSelectorModel.js so Web and Android share
 * identical 8 options (Auto + English, Hindi, Urdu, Punjabi, Assamese, Tamil, Telugu),
 * native-script labels, Auto description, and state semantics.
 */

export const AUTO_OPTION_DESCRIPTION = 'Automatically detect the language of your message.';

export const CANONICAL_SELECTOR_LANGUAGES = [
  {
    code: 'en-IN',
    chatCode: 'en',
    nativeName: 'English',
    englishName: 'English',
    dir: 'ltr',
  },
  {
    code: 'hi-IN',
    chatCode: 'hi',
    nativeName: 'हिन्दी',
    englishName: 'Hindi',
    dir: 'ltr',
  },
  {
    code: 'ur-IN',
    chatCode: 'ur',
    nativeName: 'اردو',
    englishName: 'Urdu',
    dir: 'rtl',
  },
  {
    code: 'pa-IN',
    chatCode: 'pa',
    nativeName: 'ਪੰਜਾਬੀ',
    englishName: 'Punjabi',
    dir: 'ltr',
  },
  {
    code: 'as-IN',
    chatCode: 'as',
    nativeName: 'অসমীয়া',
    englishName: 'Assamese',
    dir: 'ltr',
  },
  {
    code: 'ta-IN',
    chatCode: 'ta',
    nativeName: 'தமிழ்',
    englishName: 'Tamil',
    dir: 'ltr',
  },
  {
    code: 'te-IN',
    chatCode: 'te',
    nativeName: 'తెలుగు',
    englishName: 'Telugu',
    dir: 'ltr',
  },
];

export function buildLanguageSelectorOptions({ mode = 'ui', includeAuto = false } = {}) {
  const useChatCodes = mode === 'chat' || includeAuto;
  const options = [];

  if (includeAuto) {
    options.push({
      value: 'auto',
      primaryLabel: 'Auto',
      secondaryLabel: 'Detect automatically',
      description: AUTO_OPTION_DESCRIPTION,
      modeBadge: 'Auto',
      isAuto: true,
      dir: 'ltr',
    });
  }

  for (const lang of CANONICAL_SELECTOR_LANGUAGES) {
    options.push({
      value: useChatCodes ? lang.chatCode : lang.code,
      locale: lang.code,
      primaryLabel: lang.nativeName,
      secondaryLabel: lang.englishName !== lang.nativeName ? lang.englishName : '',
      description: '',
      modeBadge: 'Manual',
      isAuto: false,
      dir: lang.dir,
    });
  }

  return options;
}

export function resolveSelectedLanguageOption(options = [], rawValue = '') {
  const list = Array.isArray(options) ? options : [];
  if (list.length === 0) return null;
  const cleaned = String(rawValue || '').trim().toLowerCase();
  if (cleaned === 'auto' || cleaned === 'default') {
    const autoOpt = list.find((o) => o.isAuto || o.value === 'auto');
    if (autoOpt) return autoOpt;
  }
  const short = cleaned.split('-')[0];
  return (
    list.find((o) => String(o.value).toLowerCase() === cleaned) ||
    list.find((o) => o.locale && String(o.locale).toLowerCase() === cleaned) ||
    list.find((o) => short && String(o.value).toLowerCase().split('-')[0] === short) ||
    list[0]
  );
}


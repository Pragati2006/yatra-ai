"""
agents/language_service.py

Centralized multilingual language detection, script normalization, explicit language
switch parsing, prompt instruction builder, and grounded deterministic domain
fallbacks for Yatra AI across:
  - English (en / en-IN)
  - Hindi (hi / hi-IN — Devanagari script)
  - Urdu (ur / ur-IN — Urdu Perso-Arabic script)
  - Punjabi (pa / pa-IN — Gurmukhi script)

Language Independence Invariant:
UI display language is NEVER used here to override chat language. Chat language
is derived strictly from the user's message script/content, explicit language switch
requests, or an explicit conversation_language preference (default 'auto').
"""

import re
from typing import Any, Dict, Optional, Tuple

SUPPORTED_LANGS = ("en", "hi", "ur", "pa")

TTS_LOCALE_BY_LANG: Dict[str, str] = {
    "en": "en-IN",
    "hi": "hi-IN",
    "ur": "ur-IN",
    "pa": "pa-IN",
}

LANGUAGE_PROMPT_META: Dict[str, Dict[str, str]] = {
    "en": {"name": "English", "script": "Latin (English)", "native": "English"},
    "hi": {"name": "Hindi", "script": "Devanagari (हिन्दी)", "native": "हिन्दी"},
    "ur": {"name": "Urdu", "script": "Perso-Arabic Urdu script (اردو)", "native": "اردو"},
    "pa": {"name": "Punjabi", "script": "Gurmukhi (ਪੰਜਾਬੀ)", "native": "ਪੰਜਾਬੀ"},
}

_DEVANAGARI_RE = re.compile(r"[\u0900-\u0963\u0966-\u097F]")
_GURMUKHI_RE = re.compile(r"[\u0A00-\u0A7F]")
_ARABIC_URDU_RE = re.compile(r"[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]")
_LATIN_WORD_RE = re.compile(r"\b[a-zA-Z]{2,}\b")

_SWITCH_PATTERNS = (
    ("hi", re.compile(
        r"(?:\b(?:in|to|use|speak|reply\s+in|respond\s+in|answer\s+in|write\s+in|switch\s+to)\s+hindi\b|"
        r"\bhindi\s+(?:mein|me|main|mai|language)\b|"
        r"हिंदी\s*में|हिन्दी\s*में|ہندی\s*میں|ਹਿੰਦੀ\s*ਵਿੱਚ)",
        re.IGNORECASE,
    )),
    ("ur", re.compile(
        r"(?:\b(?:in|to|use|speak|reply\s+in|respond\s+in|answer\s+in|write\s+in|switch\s+to)\s+urdu\b|"
        r"\burdu\s+(?:mein|me|main|mai|language)\b|"
        r"اردو\s*میں|उर्दू\s*में|ਉਰਦੂ\s*ਵਿੱਚ)",
        re.IGNORECASE,
    )),
    ("pa", re.compile(
        r"(?:\b(?:in|to|use|speak|reply\s+in|respond\s+in|answer\s+in|write\s+in|switch\s+to)\s+punjabi\b|"
        r"\bpunjabi\s+(?:mein|me|main|mai|vich|language)\b|"
        r"ਪੰਜਾਬੀ\s*(?:ਵਿੱਚ|ਵਿਚ|ਚ)|पंजाबी\s*में|پنجابی\s*میں)",
        re.IGNORECASE,
    )),
    ("en", re.compile(
        r"(?:\b(?:in|to|use|speak|reply\s+in|respond\s+in|answer\s+in|write\s+in|switch\s+to)\s+english\b|"
        r"\benglish\s+(?:mein|me|main|mai|language|please)\b|"
        r"अंग्रेजी\s*में|अंग्रेज़ी\s*में|انگریزی\s*میں|ਅੰਗਰੇਜ਼ੀ\s*ਵਿੱਚ)",
        re.IGNORECASE,
    )),
)

# Explicit unsupported language names mapped to clean display labels
UNSUPPORTED_LANGUAGE_ALIASES: Dict[str, str] = {
    "french": "French", "français": "French", "francais": "French", "फ्रेंच": "French", "फ़्रेंच": "French", "فرینچ": "French", "فرانسیسی": "French", "ਫ੍ਰੈਂਚ": "French", "ਫਰਾਂਸੀਸੀ": "French",
    "spanish": "Spanish", "español": "Spanish", "espanol": "Spanish", "स्पैनिश": "Spanish", "स्पेनिश": "Spanish", "ہسپانوی": "Spanish", "سپینش": "Spanish", "ਸਪੈਨਿਸ਼": "Spanish",
    "german": "German", "deutsch": "German", "जर्मन": "German", "جرمن": "German", "ਜਰਮਨ": "German",
    "italian": "Italian", "italiano": "Italian", "इतालवी": "Italian", "इटालियन": "Italian", "اطالوی": "Italian", "ਇਤਾਲਵੀ": "Italian",
    "portuguese": "Portuguese", "पुर्तगाली": "Portuguese", "پرتگالی": "Portuguese", "ਪੁਰਤਗਾਲੀ": "Portuguese",
    "arabic": "Arabic", "अरबी": "Arabic", "عربی": "Arabic", "ਅਰਬੀ": "Arabic",
    "persian": "Persian", "farsi": "Persian", "फ़ारसी": "Persian", "फारसी": "Persian", "فارسی": "Persian", "ਫ਼ਾਰਸੀ": "Persian",
    "turkish": "Turkish", "तुर्की": "Turkish", "ترکی": "Turkish", "ਤੁਰਕੀ": "Turkish",
    "russian": "Russian", "रूसी": "Russian", "روسی": "Russian", "ਰੂਸੀ": "Russian",
    "japanese": "Japanese", "जापानी": "Japanese", "جاپانی": "Japanese", "ਜਪਾਨੀ": "Japanese",
    "korean": "Korean", "कोरियाई": "Korean", "کوریائی": "Korean", "ਕੋਰੀਆਈ": "Korean",
    "chinese": "Chinese", "mandarin": "Mandarin Chinese", "चीनी": "Chinese", "چینی": "Chinese", "ਚੀਨੀ": "Chinese",
    "tamil": "Tamil", "तमिल": "Tamil", "تمل": "Tamil", "ਤਮਿਲ": "Tamil",
    "telugu": "Telugu", "तेलुगु": "Telugu", "तीलगू": "Telugu", "تیلگو": "Telugu", "ਤੇਲਗੂ": "Telugu",
    "bengali": "Bengali", "bangla": "Bengali", "बंगाली": "Bengali", "बांग्ला": "Bengali", "بنگالی": "Bengali", "ਬੰਗਾਲੀ": "Bengali",
    "marathi": "Marathi", "मराठी": "Marathi", "مراٹھی": "Marathi", "ਮਰਾਠੀ": "Marathi",
    "gujarati": "Gujarati", "गुजराती": "Gujarati", "گجراتی": "Gujarati", "ਗੁਜਰਾਤੀ": "Gujarati",
    "kannada": "Kannada", "कन्नड़": "Kannada", "کنڑ": "Kannada", "ਕੰਨੜ": "Kannada",
    "malayalam": "Malayalam", "मलयालम": "Malayalam", "ملیالم": "Malayalam", "ਮਲਿਆਲਮ": "Malayalam",
    "odia": "Odia", "oriya": "Odia", "उड़िया": "Odia", "ਓਡੀਆ": "Odia",
    "assamese": "Assamese", "असमिया": "Assamese", "آسامی": "Assamese", "ਅਸਾਮੀ": "Assamese",
    "nepali": "Nepali", "नेपाली": "Nepali", "نیپالی": "Nepali", "ਨੇਪਾਲੀ": "Nepali",
    "sindhi": "Sindhi", "सिंधी": "Sindhi", "سندھی": "Sindhi", "ਸਿੰਧੀ": "Sindhi",
    "kashmiri": "Kashmiri", "कश्मीरी": "Kashmiri", "کشمیری": "Kashmiri", "کشميري": "Kashmiri", "ਕਸ਼ਮੀਰੀ": "Kashmiri",
    "dogri": "Dogri", "डोगरी": "Dogri", "ڈوگری": "Dogri", "ਡੋਗਰੀ": "Dogri",
    "sanskrit": "Sanskrit", "संस्कृत": "Sanskrit", "سنسکرت": "Sanskrit", "ਸੰਸਕ੍ਰਿਤ": "Sanskrit",
    "bhojpuri": "Bhojpuri", "भोजपुरी": "Bhojpuri", "بھوجپوری": "Bhojpuri", "ਭੋਜਪੁਰੀ": "Bhojpuri",
    "thai": "Thai", "indonesian": "Indonesian", "dutch": "Dutch", "polish": "Polish",
    "swedish": "Swedish", "vietnamese": "Vietnamese", "hebrew": "Hebrew", "greek": "Greek",
}

_UNSUPPORTED_SCRIPT_RANGES = (
    ("Bengali", re.compile(r"[\u0980-\u09FF]{3,}")),
    ("Tamil", re.compile(r"[\u0B80-\u0BFF]{3,}")),
    ("Telugu", re.compile(r"[\u0C00-\u0C7F]{3,}")),
    ("Kannada", re.compile(r"[\u0C80-\u0CFF]{3,}")),
    ("Malayalam", re.compile(r"[\u0D00-\u0D7F]{3,}")),
    ("Gujarati", re.compile(r"[\u0A80-\u0AFF]{3,}")),
    ("Odia", re.compile(r"[\u0B00-\u0B7F]{3,}")),
    ("Japanese", re.compile(r"[\u3040-\u30FF]{2,}")),
    ("Korean", re.compile(r"[\uAC00-\uD7AF]{2,}")),
    ("Chinese", re.compile(r"[\u4E00-\u9FFF]{2,}")),
    ("Russian", re.compile(r"[\u0400-\u04FF]{3,}")),
)

_ROMAN_CUES = {
    "pa": re.compile(r"\b(?:sat\s*sri\s*akal|satsriakal|tussi|tuhada|tuhade|tuhanu|kiven|kinne|kithe|chahida|dasso|dasso\s*ji|paji|veere|kiddan|sadda|vich\s+dasso)\b", re.I),
    "ur": re.compile(r"\b(?:assalam[\s-]*o?[\s-]*alaikum|aslam|walaikum|shukriya|meherbani|mehrbani|khuda\s*hafiz|allah\s*hafiz|adaab|janab|baraye\s*meharbani|taashreef|rahaish|waqt|maloomat)\b", re.I),
    "hi": re.compile(r"\b(?:namaste|namaskar|pranam|dhanyawad|dhanyavaad|kaise|kaisa|kaisi|kitna|kitne|kitni|kahan|kab|batao|bataiye|bataye|chahiye|chahie|kripya|yatra\s+kaise|mausam\s+kaisa|mujhe|humko|hamen)\b", re.I),
}

_SHORT_FOLLOWUP_TOKENS = {
    "ok", "okay", "yes", "no", "haan", "han", "ji", "nahi", "fine", "thanks", "thx", "more", "next", "details",
}

_GREETING_EXACT = {
    "hi": {"नमस्ते", "नमस्कार", "प्रणाम", "जय माता दी", "जय माता की", "सुप्रभात", "शुभ संध्या", "राम राम"},
    "ur": {"السلام علیکم", "سلام علیکم", "سلام", "آداب", "صبح بخیر", "جے ماتا دی"},
    "pa": {"ਸਤਿ ਸ੍ਰੀ ਅਕਾਲ", "ਸਤ ਸ੍ਰੀ ਅਕਾਲ", "ਨਮਸਤੇ", "ਜੈ ਮਾਤਾ ਦੀ", "ਜੀ ਆਇਆਂ ਨੂੰ"},
}

_ACK_EXACT = {
    "hi": {"धन्यवाद", "बहुत धन्यवाद", "शुक्रिया", "ठीक है", "जी ठीक है", "समझ गया", "समझ गई", "अच्छा"},
    "ur": {"شکریہ", "بہت شکریہ", "نوازش", "مہربانی", "جزاک اللہ", "ٹھیک ہے", "جی ٹھیک ہے", "سمجھ گیا"},
    "pa": {"ਧੰਨਵਾਦ", "ਬਹੁਤ ਧੰਨਵਾਦ", "ਸ਼ੁਕਰੀਆ", "ਮਿਹਰਬਾਨੀ", "ਠੀਕ ਹੈ", "ਜੀ ਠੀਕ ਹੈ", "ਸਮਝ ਆ ਗਿਆ"},
}

_HELP_PHRASES = {
    "hi": ("मदद", "सहायता", "क्या कर सकते हो", "क्या मदद कर सकते", "गाइड", "कैसे इस्तेमाल करें"),
    "ur": ("مدد", "رہنمائی", "آپ کیا کر سکتے ہیں", "کیا مدد کر سکتے", "کیسے استعمال کریں"),
    "pa": ("ਮਦਦ", "ਸਹਾਇਤਾ", "ਤੁਸੀਂ ਕੀ ਕਰ ਸਕਦੇ ਹੋ", "ਕੀ ਮਦਦ ਕਰ ਸਕਦੇ", "ਕਿਵੇਂ ਵਰਤੀਏ"),
}


def normalize_lang_code(value: Optional[str]) -> Optional[str]:
    """Maps locale/label variants ('hi-IN', 'Hindi', 'ur-PK', 'auto') to 'en'|'hi'|'ur'|'pa' or None."""
    if not value or not isinstance(value, str):
        return None
    raw = value.strip().lower()
    if raw in ("", "auto", "default"):
        return None
    if raw.startswith("en") or "english" in raw:
        return "en"
    if raw.startswith("hi") or "hindi" in raw or "हिन्दी" in raw or "हिंदी" in raw:
        return "hi"
    if raw.startswith("ur") or "urdu" in raw or "اردو" in raw:
        return "ur"
    if raw.startswith("pa") or "punjabi" in raw or "ਪੰਜਾਬੀ" in raw:
        return "pa"
    return None


def is_explicit_auto(value: Optional[str]) -> bool:
    """True when the client explicitly sent conversation_language='auto' (or 'default')."""
    return isinstance(value, str) and value.strip().lower() in ("auto", "default")


def detect_explicit_language_switch(user_text: str) -> Optional[str]:
    """Detects explicit user requests to switch response language to a supported language."""
    if not user_text:
        return None
    for code, pat in _SWITCH_PATTERNS:
        if pat.search(user_text):
            return code
    return None


def detect_unsupported_language_request(user_text: str) -> Optional[str]:
    """
    Detects when the user explicitly asks for a reply in an unsupported language
    or submits text primarily in an unsupported script (e.g., French, Spanish, Tamil,
    Bengali, Arabic, Japanese, etc.). Returns the canonical language label or None.
    """
    if not user_text or not isinstance(user_text, str):
        return None
    raw = user_text.strip()
    lower = raw.lower()

    # 1. Explicit instruction verbs/prepositions targeting an unsupported language name
    for alias, label in sorted(UNSUPPORTED_LANGUAGE_ALIASES.items(), key=lambda kv: -len(kv[0])):
        esc = re.escape(alias)
        # Match Latin instruction frames OR Hindi/Urdu/Punjabi postpositions around language name
        if alias.isascii():
            pat = re.compile(
                rf"(?:\b(?:in|to|use|speak|talk|reply|respond|answer|write|explain|switch|translate(?:\s+it)?(?:\s+to|\s+into)?)\b(?:\s+\w+){{0,2}}\s+{esc}\b|"
                rf"\b{esc}\s+(?:mein|me|mai|main|vich|bhasha|zaban|language|please)\b|"
                rf"^\s*{esc}\s*[?.!]*\s*$)",
                re.IGNORECASE,
            )
        else:
            pat = re.compile(
                rf"(?:{esc}\s*(?:में|मे|भाषा|ज़बान|زبان|میں|ਵਿੱਚ|ਵਿਚ|ਭਾਸ਼ਾ|बोलो|बताओ|बताएं|بتائیں|دੱਸੋ)|"
                rf"^\s*{esc}\s*[?.!।۔]*\s*$)",
                re.IGNORECASE,
            )
        if pat.search(raw if not alias.isascii() else lower):
            return label

    # 2. Unsupported native Unicode scripts when user did not provide supported script query
    for label, script_rx in _UNSUPPORTED_SCRIPT_RANGES:
        if script_rx.search(raw):
            return label

    return None


def detect_ambiguous_language_request(user_text: str) -> bool:
    """True when user asks to switch to an unspecified/ambiguous language ('local language', 'my language')."""
    if not user_text or not isinstance(user_text, str):
        return False
    if detect_explicit_language_switch(user_text) or detect_unsupported_language_request(user_text):
        return False
    return bool(
        re.search(
            r"\b(?:in|to|use|speak|reply\s+in|respond\s+in|answer\s+in|switch\s+to)\s+(?:my|our|the|a)?\s*(?:local|regional|native|mother|another|other)\s+(?:language|tongue)\b|"
            r"\b(?:hinglish|punglish|urdulish)\b",
            user_text,
            re.IGNORECASE,
        )
    )


def get_unsupported_language_reply(
    requested_language: str,
    response_language: str = "en",
    user_question: str = "",
) -> str:
    """Returns a polite localized refusal in the last supported language explaining supported languages."""
    lang = response_language if response_language in SUPPORTED_LANGS else "en"
    req_name = requested_language or "that language"
    templates = {
        "en": (
            f"🙏 **Jai Mata Di!** I am unable to respond in **{req_name}** because Yatra AI currently "
            f"supports only **four languages**: **English**, **Hindi (हिन्दी)**, **Urdu (اردو)**, and **Punjabi (ਪੰਜਾਬੀ)**.\n\n"
            f"I will not guess or generate unverified translations in {req_name}. "
            f"Your pilgrimage query and session context have been preserved — please let me know which of the "
            f"supported languages (**English, Hindi, Urdu, or Punjabi**) you would like me to use."
        ),
        "hi": (
            f"🙏 **जय माता दी!** मैं **{req_name}** में उत्तर नहीं दे सकता, क्योंकि Yatra AI वर्तमान में केवल "
            f"**चार भाषाओं** का समर्थन करता है: **अंग्रेज़ी (English)**, **हिन्दी**, **उर्दू (اردو)** और **पंजाबी (ਪੰਜਾਬੀ)**।\n\n"
            f"मैं {req_name} में अपूर्ण या गलत अनुवाद नहीं बनाऊँगा। आपका प्रश्न और बातचीत की जानकारी सुरक्षित है — "
            f"कृपया बताएं कि आप इन चार समर्थित भाषाओं में से किस भाषा में उत्तर चाहते हैं।"
        ),
        "ur": (
            f"🙏 **جے ماتا دی!** میں **{req_name}** میں جواب نہیں دے سکتا کیونکہ Yatra AI فی الحال صرف "
            f"**چار زبانوں** کی حمایت کرتا ہے: **انگریزی (English)**، **ہندی (हिन्दी)**، **اردو** اور **پنجابی (ਪੰਜਾਬੀ)**۔\n\n"
            f"میں {req_name} میں غیر مستند ترجمہ پیش نہیں کروں گا۔ آپ کا سوال اور سیشن محفوظ ہے — "
            f"براہ کرم بتائیں کہ آپ ان چار زبانوں میں سے کس زبان میں رہنمائی چاہتے ہیں۔"
        ),
        "pa": (
            f"🙏 **ਜੈ ਮਾਤਾ ਦੀ!** ਮੈਂ **{req_name}** ਵਿੱਚ ਜਵਾਬ ਨਹੀਂ ਦੇ ਸਕਦਾ ਕਿਉਂਕਿ Yatra AI ਇਸ ਵੇਲੇ ਸਿਰਫ਼ "
            f"**ਚਾਰ ਭਾਸ਼ਾਵਾਂ** ਦਾ ਸਮਰਥਨ ਕਰਦਾ ਹੈ: **ਅੰਗਰੇਜ਼ੀ (English)**, **ਹਿੰਦੀ (हिन्दी)**, **ਉਰਦੂ (اردو)** ਅਤੇ **ਪੰਜਾਬੀ**।\n\n"
            f"ਮੈਂ {req_name} ਵਿੱਚ ਗਲਤ ਜਾਂ ਅਧੂਰਾ ਅਨੁਵਾਦ ਨਹੀਂ ਕਰਾਂਗਾ। ਤੁਹਾਡਾ ਸਵਾਲ ਅਤੇ ਗੱਲਬਾਤ ਦੀ ਸਥਿਤੀ ਸੁਰੱਖਿਅਤ ਹੈ — "
            f"ਕਿਰਪਾ ਕਰਕੇ ਦੱਸੋ ਕਿ ਤੁਸੀਂ ਇਨ੍ਹਾਂ ਚਾਰ ਸਮਰਥਿਤ ਭਾਸ਼ਾਵਾਂ ਵਿੱਚੋਂ ਕਿਸ ਵਿੱਚ ਜਵਾਬ ਚਾਹੁੰਦੇ ਹੋ।"
        ),
    }
    return templates[lang]


def get_ambiguous_language_reply(response_language: str = "en") -> str:
    """Clarifies the 4 supported languages when the user requests an ambiguous language name."""
    lang = response_language if response_language in SUPPORTED_LANGS else "en"
    templates = {
        "en": (
            "🙏 **Jai Mata Di!** Please let me know which supported language you prefer. "
            "Yatra AI responds fluently in **English**, **Hindi (हिन्दी)**, **Urdu (اردو)**, and **Punjabi (ਪੰਜਾਬੀ)**."
        ),
        "hi": (
            "🙏 **जय माता दी!** कृपया स्पष्ट बताएं कि आप किस भाषा में उत्तर चाहते हैं। "
            "Yatra AI **अंग्रेज़ी (English)**, **हिन्दी**, **उर्दू (اردو)** और **पंजाबी (ਪੰਜਾਬੀ)** में सहायता करता है।"
        ),
        "ur": (
            "🙏 **جے ماتا دی!** براہ کرم واضح کریں کہ آپ کس زبان میں جواب چاہتے ہیں۔ "
            "Yatra AI **انگریزی (English)**، **ہندی (हिन्दी)**، **اردو** اور **پنجابی (ਪੰਜਾਬੀ)** میں رہنمائی فراہم کرتا ہے۔"
        ),
        "pa": (
            "🙏 **ਜੈ ਮਾਤਾ ਦੀ!** ਕਿਰਪਾ ਕਰਕੇ ਦੱਸੋ ਕਿ ਤੁਸੀਂ ਕਿਸ ਭਾਸ਼ਾ ਵਿੱਚ ਜਵਾਬ ਚਾਹੁੰਦੇ ਹੋ। "
            "Yatra AI **ਅੰਗਰੇਜ਼ੀ (English)**, **ਹਿੰਦੀ (हिन्दी)**, **ਉਰਦੂ (اردو)** ਅਤੇ **ਪੰਜਾਬੀ** ਵਿੱਚ ਸਹਾਇਤਾ ਕਰਦਾ ਹੈ।"
        ),
    }
    return templates[lang]


def detect_text_script_language(user_text: str) -> Optional[str]:
    """Detects language from Unicode script density or clear Romanized linguistic cues."""
    if not user_text:
        return None
    hi_count = len(_DEVANAGARI_RE.findall(user_text))
    pa_count = len(_GURMUKHI_RE.findall(user_text))
    ur_count = len(_ARABIC_URDU_RE.findall(user_text))

    counts = {"hi": hi_count, "pa": pa_count, "ur": ur_count}
    top_lang, top_cnt = max(counts.items(), key=lambda kv: kv[1])
    if top_cnt > 0:
        return top_lang

    for code in ("pa", "ur", "hi"):
        if _ROMAN_CUES[code].search(user_text):
            return code

    latin_words = _LATIN_WORD_RE.findall(user_text.lower())
    if latin_words:
        # Treat substantive English phrases (>2 non-trivial words) as English so users can switch back cleanly
        if len(latin_words) >= 2 and not all(w in _SHORT_FOLLOWUP_TOKENS for w in latin_words):
            return "en"
    return None


def resolve_turn_language(
    user_text: str,
    session_language: Optional[str] = None,
    explicit_conversation_lang: Optional[str] = None,
    persisted_explicit_lang: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Determines detected_language, response_language, and tts_locale for a chat turn.

    Strict Priority Order:
    1. Explicit language instruction in latest user_text (supported switch OR unsupported refusal).
    2. Explicit conversation-level preference (UI/API conversation_language OR persisted in-chat switch).
    3. Automatic language detection of current user_text (native script, Romanized cues, or English).
    4. Short/ambiguous follow-ups preserve session_language; otherwise English ('en') default.
    """
    unsupported_req = detect_unsupported_language_request(user_text)
    switch_lang = detect_explicit_language_switch(user_text)
    ambiguous_req = False if (unsupported_req or switch_lang) else detect_ambiguous_language_request(user_text)
    script_lang = detect_text_script_language(user_text)
    pref_lang = normalize_lang_code(explicit_conversation_lang)
    persisted_pref = normalize_lang_code(persisted_explicit_lang)
    sess_lang = normalize_lang_code(session_language)

    last_supported = pref_lang or persisted_pref or sess_lang or (script_lang if script_lang in SUPPORTED_LANGS else None) or "en"

    if unsupported_req:
        return {
            "detected_language": script_lang or last_supported,
            "response_language": last_supported,
            "tts_locale": TTS_LOCALE_BY_LANG[last_supported],
            "explicit_switch": False,
            "explicit_language_persisted": persisted_pref or pref_lang,
            "unsupported_language_requested": unsupported_req,
            "ambiguous_language_requested": False,
            "supported_languages": list(SUPPORTED_LANGS),
        }

    if switch_lang:
        target = switch_lang
        detected = script_lang or switch_lang
        return {
            "detected_language": detected,
            "response_language": target,
            "tts_locale": TTS_LOCALE_BY_LANG[target],
            "explicit_switch": True,
            "explicit_language_persisted": switch_lang,
            "unsupported_language_requested": None,
            "ambiguous_language_requested": False,
            "supported_languages": list(SUPPORTED_LANGS),
        }

    if ambiguous_req:
        return {
            "detected_language": script_lang or last_supported,
            "response_language": last_supported,
            "tts_locale": TTS_LOCALE_BY_LANG[last_supported],
            "explicit_switch": False,
            "explicit_language_persisted": persisted_pref or pref_lang,
            "unsupported_language_requested": None,
            "ambiguous_language_requested": True,
            "supported_languages": list(SUPPORTED_LANGS),
        }

    # Priority 2: Explicit conversation-level preference or prior explicit in-chat switch
    active_explicit = pref_lang or persisted_pref
    if active_explicit:
        target = active_explicit
        detected = script_lang or active_explicit
    # Priority 3: Automatic language detection of current user message
    elif script_lang in SUPPORTED_LANGS:
        target = script_lang
        detected = script_lang
    # Priority 4: Session language for short follow-ups, else English default
    elif sess_lang in SUPPORTED_LANGS:
        target = sess_lang
        detected = sess_lang
    else:
        target = "en"
        detected = "en"

    return {
        "detected_language": detected,
        "response_language": target,
        "tts_locale": TTS_LOCALE_BY_LANG[target],
        "explicit_switch": False,
        "explicit_language_persisted": persisted_pref or pref_lang,
        "unsupported_language_requested": None,
        "ambiguous_language_requested": False,
        "supported_languages": list(SUPPORTED_LANGS),
    }


def build_llm_language_instruction(lang_info: Dict[str, Any]) -> str:
    """Constructs strict natural-response & factual-parity instructions for the LLM system prompt."""
    target = lang_info.get("response_language", "en")
    meta = LANGUAGE_PROMPT_META.get(target, LANGUAGE_PROMPT_META["en"])
    parity_clause = (
        "\nCANONICAL FACTUAL PARITY RULE:\n"
        "- Retrieve/use exact tool facts once; NEVER alter locations, dates, temperatures (°C), percentages (%), wind speeds (km/h), "
        "elevations (m), train/flight numbers, ₹ fares/prices, advisories, warnings, or recommendation order across languages.\n"
        "- Never invent weather readings, availability slots, prices, or timetables."
    )
    if target == "en" and not lang_info.get("explicit_switch"):
        return (
            "\nLANGUAGE POLICY:\n"
            "- Respond strictly in clear, natural English matching the pilgrim's phrasing.\n"
            "- If the pilgrim later asks in Hindi (Devanagari), Urdu (Urdu script), or Punjabi (Gurmukhi) — or asks to switch language — respond seamlessly in that language and script."
            + parity_clause
        )
    strict_script_rules = {
        "en": "- Write ENTIRELY in natural English using Latin script. Do NOT output Devanagari, Urdu, or Gurmukhi prose.",
        "hi": (
            "- Write ENTIRELY in natural Hindi using Devanagari script (हिन्दी).\n"
            "- STRICTLY FORBIDDEN: Do NOT use Hinglish (Romanized Hindi), Urdu, Punjabi, English prose sentences, or English parenthetical translations like '(Battery Car)' or '(Clear sky)'."
        ),
        "ur": (
            "- Write ENTIRELY in natural Urdu using Urdu Perso-Arabic script (اردو).\n"
            "- STRICTLY FORBIDDEN: Do NOT use Roman Urdu, Hindi/Devanagari, Punjabi/Gurmukhi, English prose sentences, or English parenthetical translations like '(Battery Car)' or '(Clear sky)'."
        ),
        "pa": (
            "- Write ENTIRELY in natural Punjabi using Gurmukhi script (ਪੰਜਾਬੀ).\n"
            "- STRICTLY FORBIDDEN: Do NOT use Roman Punjabi, Hindi/Devanagari, Urdu script, English prose sentences, or English parenthetical translations like '(Battery Car)' or '(Clear sky)'."
        ),
    }
    return (
        f"\nSTRICT MULTILINGUAL RESPONSE POLICY:\n"
        f"- Target response language: {meta['name']} written in {meta['script']}.\n"
        f"{strict_script_rules.get(target, '')}\n"
        f"- Understand the pilgrim's actual question fully — DO NOT translate word-for-word or copy earlier turns' language.\n"
        f"- Even if earlier conversation turns or retrieved tool snippets are in English or another language, synthesize your entire response in {meta['name']} ({meta['script']}).\n"
        f"- Preserve ONLY exact technical identifiers unchanged when needed: URLs (maavaishnodevi.org), phone/helpline numbers, dates, train/flight numbers, airport codes, booking IDs, RFID, SMVDSB, °C/km/h/%/m units, and ₹ prices."
        + parity_clause
    )


def _strip_punct(text: str) -> str:
    return re.sub(r"[\s!?,।۔.,:;\"'🙏]+", " ", (text or "").strip().lower()).strip()


def match_multilingual_greeting(user_text: str) -> Optional[str]:
    """Returns matched greeting language ('hi'|'ur'|'pa') if text is a pure or compound greeting in non-English script."""
    clean = _strip_punct(user_text)
    if not clean or len(clean) > 60:
        return None
    for code, phrases in _GREETING_EXACT.items():
        if clean in phrases:
            return code
        if any(clean == p or clean.startswith(p + " ") for p in phrases):
            # Ensure remainder is also only greeting words rather than a real question
            if not any(q in clean for q in ("?", "कैसे", "कहाँ", "क्या", "کب", "کیسے", "کہاں", "ਕਿਵੇਂ", "ਕਿੱਥੇ", "ਕੀ")):
                return code
    return None


def match_multilingual_acknowledgment(user_text: str) -> Optional[str]:
    """Returns matched acknowledgment language ('hi'|'ur'|'pa') if text is pure gratitude/confirmation."""
    clean = _strip_punct(user_text)
    if not clean:
        return None
    for code, phrases in _ACK_EXACT.items():
        if clean in phrases:
            return code
    return None


def match_multilingual_help(user_text: str) -> Optional[str]:
    """Returns matched help query language ('hi'|'ur'|'pa') for native-script help questions."""
    clean = _strip_punct(user_text)
    if not clean:
        return None
    for code, phrases in _HELP_PHRASES.items():
        if any(p in clean for p in phrases):
            return code
    return None


_LOCALIZED_GREETINGS: Dict[str, str] = {
    "en": (
        "🙏 **Jai Mata Di!** Welcome to Yatra AI, your devoted pilgrimage and travel companion for Maa Vaishno Devi. "
        "How may I assist your holy yatra today? You can ask me about live Katra & Bhawan weather, trek routes, "
        "mandatory RFID registration guidelines, available trains, or planning a complete personalized itinerary."
    ),
    "hi": (
        "🙏 **जय माता दी!** Yatra AI में आपका हार्दिक स्वागत है। मैं आपकी श्री माता वैष्णो देवी यात्रा और जम्मू-कश्मीर दर्शन में सहायता के लिए यहाँ हूँ। "
        "आप मुझसे **RFID यात्रा पंजीकरण (पर्ची)**, हेलीकॉप्टर/बैटरी कार सुविधा, कटरा व भवन के ठहरने के स्थान, मौसम, ट्रेन/बस/फ्लाइट, या संपूर्ण यात्रा कार्यक्रम के बारे में पूछ सकते हैं।"
    ),
    "ur": (
        "🙏 **جے ماتا دی!** Yatra AI میں آپ کا خوش آمدید۔ میں شری ماتا ویشنو دیوی یاترا اور جموں و کشمیر کی سیاحت میں آپ کی رہنمائی کے لیے حاضر ہوں۔ "
        "آپ مجھ سے **RFID یاترا رجسٹریشن (پرچی)**، ہیلی کاپٹر، بیٹری کار سہولت، کٹرا اور بھون میں رہائش، موسم، ٹرین/بس/پرواز یا مکمل سفری پروگرام کے بارے میں پوچھ سکتے ہیں۔"
    ),
    "pa": (
        "🙏 **ਜੈ ਮਾਤਾ ਦੀ!** Yatra AI ਵਿੱਚ ਤੁਹਾਡਾ ਨਿੱਘਾ ਸਵਾਗਤ ਹੈ। ਮੈਂ ਸ੍ਰੀ ਮਾਤਾ ਵੈਸ਼ਨੋ ਦੇਵੀ ਯਾਤਰਾ ਅਤੇ ਜੰਮੂ-ਕਸ਼ਮੀਰ ਦਰਸ਼ਨਾਂ ਵਿੱਚ ਤੁਹਾਡੀ ਮਦਦ ਲਈ ਹਾਜ਼ਰ ਹਾਂ। "
        "ਤੁਸੀਂ ਮੈਨੂੰ **RFID ਯਾਤਰਾ ਰਜਿਸਟ੍ਰੇਸ਼ਨ (ਪਰਚੀ)**, ਹੈਲੀਕਾਪਟਰ, ਬੈਟਰੀ ਕਾਰ ਸੇਵਾ, ਕਟਰਾ ਅਤੇ ਭਵਨ ਵਿੱਚ ਠਹਿਰਨ, ਮੌਸਮ, ਟ੍ਰੇਨ/ਬੱਸ/ਫਲਾਈਟ ਜਾਂ ਪੂਰਾ ਯਾਤਰਾ ਪ੍ਰੋਗਰਾਮ ਬਾਰੇ ਪੁੱਛ ਸਕਦੇ ਹੋ।"
    ),
}

_LOCALIZED_ACKS: Dict[str, str] = {
    "en": (
        "🙏 **Jai Mata Di!** You are most welcome! May Mata Rani shower Her divine blessings upon your holy pilgrimage. "
        "Whenever you need assistance with Katra weather, helicopter updates, train schedules, or trek advisories, "
        "I am always here to guide you."
    ),
    "hi": (
        "🙏 **जय माता दी!** आपका बहुत-बहुत स्वागत है। माता रानी की कृपा से आपकी यात्रा मंगलमय हो। "
        "यात्रा पंजीकरण, मौसम, ठहरने या किसी भी अन्य जानकारी के लिए जब चाहें पूछें — मैं आपकी सेवा में हूँ।"
    ),
    "ur": (
        "🙏 **جے ماتا دی!** آپ کا بہت شکریہ اور خوش آمدید۔ دعا ہے کہ آپ کی یاترا محفوظ اور بابرکت رہے۔ "
        "یاترا رجسٹریشن، موسم، رہائش یا سفر سے متعلق کسی بھی رہنمائی کے لیے جب چاہیں پوچھ سکتے ہیں۔"
    ),
    "pa": (
        "🙏 **ਜੈ ਮਾਤਾ ਦੀ!** ਤੁਹਾਡਾ ਬਹੁਤ ਧੰਨਵਾਦ ਅਤੇ ਜੀ ਆਇਆਂ ਨੂੰ। ਮਾਤਾ ਰਾਣੀ ਦੀ ਕਿਰਪਾ ਨਾਲ ਤੁਹਾਡੀ ਯਾਤਰਾ ਸੁਖਦ ਅਤੇ ਮੰਗਲਮਈ ਹੋਵੇ। "
        "ਯਾਤਰਾ ਰਜਿਸਟ੍ਰੇਸ਼ਨ, ਮੌਸਮ, ਠਹਿਰਨ ਜਾਂ ਸਫ਼ਰ ਬਾਰੇ ਕੋਈ ਵੀ ਹੋਰ ਜਾਣਕਾਰੀ ਚਾਹੀਦੀ ਹੋਵੇ ਤਾਂ ਜ਼ਰੂਰ ਦੱਸੋ।"
    ),
}

_LOCALIZED_HELP: Dict[str, str] = {
    "en": (
        "🙏 **Jai Mata Di!** Here is what I can assist you with for your sacred pilgrimage to Maa Vaishno Devi:\n\n"
        "- 🌦️ **Live Weather & Altitude Guidance:** Real-time conditions across Katra, Ardhkuwari, Bhawan, and Bhairon Temple.\n"
        "- 🚆 **Transport & Connectivity:** Direct and connecting trains, flights, and bus schedules from any Indian city.\n"
        "- 🏨 **Verified Accommodations:** Official Shrine Board bhavans and registered Katra hotels.\n"
        "- 📜 **Track & Trek Advisories:** Official notices on Traditional Track vs Tarakote Marg, battery cars, palkis, and ropeway.\n"
        "- 🎫 **Registration & Rules:** Mandatory RFID Yatra Registration Parchi guidelines, valid IDs, and sanctum dress code.\n"
        "- 🗺️ **Comprehensive Itinerary:** Customized multi-day pilgrimage planning with real-time budget optimization."
    ),
    "hi": (
        "🙏 **जय माता दी!** श्री माता वैष्णो देवी यात्रा के लिए मैं आपकी इन सेवाओं में मदद कर सकता हूँ:\n\n"
        "- 🎫 **RFID यात्रा पंजीकरण:** maavaishnodevi.org और कटरा काउंटर पर अनिवार्य RFID पर्ची की पूरी प्रक्रिया।\n"
        "- 🚁 **हेलीकॉप्टर व बैटरी कार:** कटरा–सांझीछत हेलीकॉप्टर व अर्धकुंवारी–भवन बैटरी कार मार्गदर्शन।\n"
        "- 🏨 **ठहरने की व्यवस्था:** श्राइन बोर्ड भवन (निहारिका, त्रिकुटा भवन आदि) और पंजीकृत कटरा होटल।\n"
        "- 🚆 **यात्रा व मौसम:** ट्रेन, बस, फ्लाइट विकल्प और कटरा–भवन का ताज़ा मौसम।\n"
        "- 🏔️ **दर्शनीय स्थल व योजना:** जम्मू-कश्मीर के 43+ दर्शनीय स्थलों की जानकारी और दिन-वार यात्रा योजना।"
    ),
    "ur": (
        "🙏 **جے ماتا دی!** شری ماتا ویشنو دیوی یاترا کے لیے میں درج ذیل امور میں آپ کی مدد کر سکتا ہوں:\n\n"
        "- 🎫 **RFID یاترا رجسٹریشن:** maavaishnodevi.org اور کٹرا کاؤنٹر پر لازمی RFID پرچی کی مکمل تفصیلات۔\n"
        "- 🚁 **ہیلی کاپٹر اور بیٹری کار:** کٹرا–سانجھی چھت ہیلی کاپٹر اور اردھ کنواری–بھون بیٹری کار کی معلومات۔\n"
        "- 🏨 **رہائش کے انتظامات:** شرائن بورڈ بھون (نہاریکا، تریکوٹا بھون وغیرہ) اور کٹرا کے تصدیق شدہ ہوٹل۔\n"
        "- 🚆 **سفر اور موسم:** ٹرین، بس، فلائٹ کے اختیارات اور کٹرا و بھون کا تازہ موسم۔\n"
        "- 🏔️ **سیاحتی مقامات اور پروگرام:** جموں و کشمیر کے 43+ مقامات اور دن وار سفری پروگرام۔"
    ),
    "pa": (
        "🙏 **ਜੈ ਮਾਤਾ ਦੀ!** ਸ੍ਰੀ ਮਾਤਾ ਵੈਸ਼ਨੋ ਦੇਵੀ ਯਾਤਰਾ ਲਈ ਮੈਂ ਇਨ੍ਹਾਂ ਸੇਵਾਵਾਂ ਵਿੱਚ ਤੁਹਾਡੀ ਮਦਦ ਕਰ ਸਕਦਾ ਹਾਂ:\n\n"
        "- 🎫 **RFID ਯਾਤਰਾ ਰਜਿਸਟ੍ਰੇਸ਼ਨ:** maavaishnodevi.org ਅਤੇ ਕਟਰਾ ਕਾਊਂਟਰ 'ਤੇ ਲਾਜ਼ਮੀ RFID ਪਰਚੀ ਦੀ ਪ੍ਰਕਿਰਿਆ।\n"
        "- 🚁 **ਹੈਲੀਕਾਪਟਰ ਅਤੇ ਬੈਟਰੀ ਕਾਰ:** ਕਟਰਾ–ਸਾਂਝੀਛੱਤ ਹੈਲੀਕਾਪਟਰ ਅਤੇ ਅਰਧਕੁਆਰੀ–ਭਵਨ ਬੈਟਰੀ ਕਾਰ ਦੀ ਜਾਣਕਾਰੀ।\n"
        "- 🏨 **ਠਹਿਰਨ ਦੇ ਪ੍ਰਬੰਧ:** ਸ਼੍ਰਾਈਨ ਬੋਰਡ ਭਵਨ (ਨਿਹਾਰਿਕਾ, ਤ੍ਰਿਕੁਟਾ ਭਵਨ ਆਦਿ) ਅਤੇ ਕਟਰਾ ਦੇ ਪ੍ਰਮਾਣਿਤ ਹੋਟਲ।\n"
        "- 🚆 **ਆਵਾਜਾਈ ਅਤੇ ਮੌਸਮ:** ਟ੍ਰੇਨ, ਬੱਸ, ਫਲਾਈਟ ਵਿਕਲਪ ਅਤੇ ਕਟਰਾ–ਭਵਨ ਦਾ ਤਾਜ਼ਾ ਮੌਸਮ।\n"
        "- 🏔️ **ਦਰਸ਼ਨੀ ਸਥਾਨ ਅਤੇ ਯੋਜਨਾ:** ਜੰਮੂ-ਕਸ਼ਮੀਰ ਦੇ 43+ ਸਥਾਨਾਂ ਦੀ ਜਾਣਕਾਰੀ ਅਤੇ ਦਿਨ-ਵਾਰ ਯਾਤਰਾ ਪ੍ਰੋਗਰਾਮ।"
    ),
}


def get_localized_greeting(lang: str) -> str:
    return _LOCALIZED_GREETINGS.get(lang, _LOCALIZED_GREETINGS["en"])


def get_localized_acknowledgment(lang: str) -> str:
    return _LOCALIZED_ACKS.get(lang, _LOCALIZED_ACKS["en"])


def get_localized_help(lang: str) -> str:
    return _LOCALIZED_HELP.get(lang, _LOCALIZED_HELP["en"])


_TOPIC_RULES = (
    ("registration", re.compile(r"rfid|parchi|registr|panch|yatra\s*slip|पंजीकरण|पर्ची|रजिस्ट्रेशन|رجسٹریشن|پرچی|رਜਿਸਟ੍ਰੇਸ਼ਨ|ਪਰਚੀ", re.I)),
    ("helicopter", re.compile(r"helicopt|sanjichhat|chopper|हेलीकॉप्टर|हेलिकॉप्टर|सांझीछत|ہیلی\s*کاپٹر|ہیلیکاپٹر|سانجھی\s*چھت|ਹੈਲੀਕਾਪਟਰ|ਸਾਂਝੀਛੱਤ", re.I)),
    ("battery_accessibility", re.compile(r"battery|palki|pony|wheelchair|senior|accessib|ropeway|बैटरी|पालकी|घोड़ा|रोपवे|बुजुर्ग|दिव्यांग|بیٹری|پالکی|گھوڑا|بزرگ|معذور|ਬੈਟਰੀ|ਪਾਲਕੀ|ਘੋੜਾ|ਬਜ਼ੁਰਗ", re.I)),
    ("accommodation", re.compile(r"hotel|bhawan|bhavan|room|stay|dorm|niharika|trikuta|होटल|भवन|कमरा|ठहर|रुकने|निहारिका|ہوٹل|بھون|کمرہ|رہائش|قیام|نہاریکا|ਹੋਟਲ|ਭਵਨ|ਕਮਰਾ|ਠਹਿਰਨ|ਨਿਹਾਰਿਕਾ", re.I)),
    ("sightseeing", re.compile(r"sightseeing|place|temple|visit|jammu|kashmir|dal\s*lake|gulmarg|pahalgam|bhairon|shiv\s*khori|दर्शनीय|घूमने|मंदिर|जम्मू|कश्मीर|भैरों|سیاحت|مندر|جموں|کشمیر|بھیروں|ਘੁੰਮਣ|ਮੰਦਰ|ਜੰਮੂ|ਕਸ਼ਮੀਰ|ਭੈਰੋਂ", re.I)),
    ("itinerary", re.compile(r"itinerar|schedule|day\s*wise|plan\s*my|यात्रा\s*योजना|कार्यक्रम|दिन\s*का|سفری\s*پروگرام|منصوبہ|دن\s*کا|ਯਾਤਰਾ\s*ਪ੍ਰੋਗਰਾਮ|ਯੋਜਨਾ|ਦਿਨ\s*ਦਾ", re.I)),
)

_FALLBACK_KB: Dict[str, Dict[str, str]] = {
    "registration": {
        "hi": (
            "🙏 **जय माता दी! वैष्णो देवी RFID यात्रा पंजीकरण (पर्ची) मार्गदर्शन:**\n\n"
            "1. **ऑनलाइन पंजीकरण:** आधिकारिक वेबसाइट **maavaishnodevi.org** पर पहले से पंजीकरण कर सकते हैं।\n"
            "2. **ऑफलाइन काउंटर:** कटरा में मुख्य पंजीकरण केंद्र / निहारिका कॉम्प्लेक्स पर जाकर भी निःशुल्क **RFID यात्रा कार्ड** प्राप्त किया जा सकता है।\n"
            "3. **आवश्यक दस्तावेज़:** वैध फोटो पहचान पत्र (आधार कार्ड, पासपोर्ट, वोटर ID या ड्राइविंग लाइसेंस) साथ रखना अनिवार्य है।\n"
            "4. **चेकपोस्ट नियम:** बाणगंगा चेकपोस्ट पार करने से पहले प्रत्येक यात्री के पास RFID कार्ड होना अनिवार्य है और यात्रा के बाद इसे वापस जमा करना होता है।"
        ),
        "ur": (
            "🙏 **جے ماتا دی! ویشنو دیوی RFID یاترا رجسٹریشن (پرچی) رہنمائی:**\n\n"
            "1. **آن لائن رجسٹریشن:** سرکاری ویب سائٹ **maavaishnodevi.org** سے پیشگی رجسٹریشن کروائی جا سکتی ہے۔\n"
            "2. **آف لائن کاؤنٹر:** کٹرا میں یاترا رجسٹریشن کاؤنٹر / نہاریکا کمپلیکس سے بھی مفت **RFID کارڈ** حاصل کیا جا سکتا ہے۔\n"
            "3. **لازمی شناختی کارڈ:** اصل تصویری شناختی دستاویز (آدھار، پاسپورٹ، ووٹر ID یا ڈرائیونگ لائسنس) ساتھ رکھنا ضروری ہے۔\n"
            "4. **چیک پوسٹ اصول:** بان گنگا چیک پوسٹ سے گزرنے کے لیے ہر یاتری کے پاس فعال RFID کارڈ ہونا لازمی ہے۔"
        ),
        "pa": (
            "🙏 **ਜੈ ਮਾਤਾ ਦੀ! ਵੈਸ਼ਨੋ ਦੇਵੀ RFID ਯਾਤਰਾ ਰਜਿਸਟ੍ਰੇਸ਼ਨ (ਪਰਚੀ) ਜਾਣਕਾਰੀ:**\n\n"
            "1. **ਆਨਲਾਈਨ ਰਜਿਸਟ੍ਰੇਸ਼ਨ:** ਤੁਸੀਂ ਅਧਿਕਾਰਤ ਵੈੱਬਸਾਈਟ **maavaishnodevi.org** 'ਤੇ ਪਹਿਲਾਂ ਤੋਂ ਰਜਿਸਟ੍ਰੇਸ਼ਨ ਕਰ ਸਕਦੇ ਹੋ।\n"
            "2. **ਆਫਲਾਈਨ ਕਾਊਂਟਰ:** ਕਟਰਾ ਵਿੱਚ ਮੁੱਖ ਰਜਿਸਟ੍ਰੇਸ਼ਨ ਕੇਂਦਰ / ਨਿਹਾਰਿਕਾ ਕੰਪਲੈਕਸ ਤੋਂ ਵੀ ਮੁਫ਼ਤ **RFID ਯਾਤਰਾ ਕਾਰਡ** ਲਿਆ ਜਾ ਸਕਦਾ ਹੈ।\n"
            "3. **ਜ਼ਰੂਰੀ ਪਛਾਣ ਪੱਤਰ:** ਅਸਲ ਫੋਟੋ ID (ਆਧਾਰ ਕਾਰਡ, ਪਾਸਪੋਰਟ, ਵੋਟਰ ID ਜਾਂ ਡਰਾਈਵਿੰਗ ਲਾਇਸੈਂਸ) ਨਾਲ ਰੱਖਣਾ ਲਾਜ਼ਮੀ ਹੈ।\n"
            "4. **ਚੈੱਕਪੋਸਟ ਨਿਯਮ:** ਬਾਣਗੰਗਾ ਚੈੱਕਪੋਸਟ ਤੋਂ ਪਹਿਲਾਂ ਹਰੇਕ ਯਾਤਰੀ ਕੋਲ RFID ਕਾਰਡ ਹੋਣਾ ਜ਼ਰੂਰੀ ਹੈ।"
        ),
    },
    "helicopter": {
        "hi": (
            "🙏 **जय माता दी! कटरा–सांझीछत हेलीकॉप्टर सेवा जानकारी:**\n\n"
            "- **मार्ग व अवधि:** कटरा हेलीपैड से सांझीछत (लगभग 8 मिनट की उड़ान), इसके बाद भवन तक ~2.5 किमी पैदल/पालकी/खच्चर मार्ग।\n"
            "- **सूचनात्मक किराया संदर्भ:** लगभग **₹2,100 प्रति व्यक्ति (एकतरफा)** (नवीनतम आधिकारिक दरें और लाइव सीटें केवल **maavaishnodevi.org** पर देखें)।\n"
            "- **बुकिंग नियम:** आधिकारिक हेलीकॉप्टर टिकट केवल **maavaishnodevi.org** से ही बुक होते हैं; मौसम खराब होने पर उड़ानें प्रभावित हो सकती हैं।"
        ),
        "ur": (
            "🙏 **جے ماتا دی! کٹرا–سانجھی چھت ہیلی کاپٹر سروس کی معلومات:**\n\n"
            "- **راستہ اور وقت:** کٹرا ہیلی پیڈ سے سانجھی چھت (تقریباً 8 منٹ کی پرواز)، اس کے بعد بھون تک تقریباً 2.5 کلومیٹر پیدل یا پالکی/خچر کا راستہ۔\n"
            "- **اشارتی کرایہ حوالہ:** تقریباً **₹2,100 فی مسافر (یک طرفہ)** (تازہ ترین سرکاری نرخ اور سیٹوں کی دستیابی صرف **maavaishnodevi.org** پر چیک کریں)۔\n"
            "- **بکنگ اصول:** مستند ہیلی کاپٹر ٹکٹ صرف **maavaishnodevi.org** کے ذریعے بک کیے جاتے ہیں اور موسم کے تابع ہوتے ہیں۔"
        ),
        "pa": (
            "🙏 **ਜੈ ਮਾਤਾ ਦੀ! ਕਟਰਾ–ਸਾਂਝੀਛੱਤ ਹੈਲੀਕਾਪਟਰ ਸੇਵਾ ਜਾਣਕਾਰੀ:**\n\n"
            "- **ਰੂਟ ਅਤੇ ਸਮਾਂ:** ਕਟਰਾ ਹੈਲੀਪੈਡ ਤੋਂ ਸਾਂਝੀਛੱਤ (ਲਗਭਗ 8 ਮਿੰਟ ਦੀ ਉਡਾਣ), ਇਸ ਤੋਂ ਬਾਅਦ ਭਵਨ ਤੱਕ ~2.5 ਕਿਲੋਮੀਟਰ ਪੈਦਲ ਜਾਂ ਪਾਲਕੀ/ਖੱਚਰ ਰਸਤਾ।\n"
            "- **ਅੰਦਾਜ਼ਨ ਕਿਰਾਇਆ ਹਵਾਲਾ:** ਲਗਭਗ **₹2,100 ਪ੍ਰਤੀ ਵਿਅਕਤੀ (ਇੱਕ ਪਾਸੇ)** (ਤਾਜ਼ਾ ਅਧਿਕਾਰਤ ਦਰਾਂ ਅਤੇ ਲਾਈਵ ਸੀਟਾਂ ਸਿਰਫ਼ **maavaishnodevi.org** 'ਤੇ ਦੇਖੋ)।\n"
            "- **ਬੁਕਿੰਗ ਨਿਯਮ:** ਅਧਿਕਾਰਤ ਹੈਲੀਕਾਪਟਰ ਟਿਕਟਾਂ ਸਿਰਫ਼ **maavaishnodevi.org** 'ਤੇ ਹੀ ਬੁੱਕ ਹੁੰਦੀਆਂ ਹਨ ਅਤੇ ਮੌਸਮ 'ਤੇ ਨਿਰਭਰ ਕਰਦੀਆਂ ਹਨ।"
        ),
    },
    "battery_accessibility": {
        "hi": (
            "🙏 **जय माता दी! बैटरी कार व सुगम यात्रा (वरिष्ठ नागरिक/दिव्यांग) जानकारी:**\n\n"
            "- **बैटरी कार मार्ग:** अर्धकुंवारी से भवन (~25 मिनट), मुख्यतः वरिष्ठ नागरिकों, दिव्यांग श्रद्धालुओं, गर्भवती महिलाओं और चिकित्सकीय आवश्यकता वाले यात्रियों को प्राथमिकता।\n"
            "- **अनुमानित आधिकारिक शुल्क:** लगभग **₹354 प्रति व्यक्ति** (आधिकारिक बुकिंग व समय **maavaishnodevi.org** और अर्धकुंवारी काउंटर पर)।\n"
            "- **अन्य विकल्प:** ताराकोट मार्ग (कम ढलान वाला साफ पैदल रास्ता), बाणगंगा/अर्धकुंवारी से पंजीकृत **पालकी, पिट्ठू, खच्चर** और भवन–भैरों के बीच **रोपवे** सेवा उपलब्ध है।"
        ),
        "ur": (
            "🙏 **جے ماتا دی! بیٹری کار اور آسان رسائی (بزرگ و معذور یاتری) کی معلومات:**\n\n"
            "- **بیٹری کار راستہ:** اردھ کنواری سے بھون (تقریباً 25 منٹ)؛ بزرگ شہریوں، معذور افراد اور طبی ضرورت مند یاتریوں کو ترجیح دی جاتی ہے۔\n"
            "- **سرکاری کرایہ حوالہ:** تقریباً **₹354 فی مسافر** (بکنگ اور اوقات کی تصدیق **maavaishnodevi.org** یا کاؤنٹر پر کریں)۔\n"
            "- **دیگر سہولیات:** تارا کوٹ مارگ (ہموار راستہ)، رجسٹرڈ **پالکی، پٹھو، خچر** اور بھون سے بھیروں مندر کے لیے **روپ وے** دستیاب ہے۔"
        ),
        "pa": (
            "🙏 **ਜੈ ਮਾਤਾ ਦੀ! ਬੈਟਰੀ ਕਾਰ ਅਤੇ ਸੁਗਮ ਯਾਤਰਾ (ਬਜ਼ੁਰਗ/ਦਿਵਿਆਂਗ) ਜਾਣਕਾਰੀ:**\n\n"
            "- **ਬੈਟਰੀ ਕਾਰ ਰੂਟ:** ਅਰਧਕੁਆਰੀ ਤੋਂ ਭਵਨ (ਲਗਭਗ 25 ਮਿੰਟ), ਬਜ਼ੁਰਗਾਂ, ਦਿਵਿਆਂਗ ਸ਼ਰਧਾਲੂਆਂ ਅਤੇ ਡਾਕਟਰੀ ਲੋੜ ਵਾਲਿਆਂ ਨੂੰ ਪਹਿਲ।\n"
            "- **ਅਧਿਕਾਰਤ ਕਿਰਾਇਆ ਹਵਾਲਾ:** ਲਗਭਗ **₹354 ਪ੍ਰਤੀ ਵਿਅਕਤੀ** (ਲਾਈਵ ਬੁਕਿੰਗ **maavaishnodevi.org** ਜਾਂ ਕਾਊਂਟਰ 'ਤੇ ਚੈੱਕ ਕਰੋ)।\n"
            "- **ਹੋਰ ਸਹੂਲਤਾਂ:** ਤਾਰਾਕੋਟ ਮਾਰਗ (ਸੁਖਾਲਾ ਪੈਦਲ ਰਸਤਾ), ਰਜਿਸਟਰਡ **ਪਾਲਕੀ, ਪਿੱਠੂ, ਖੱਚਰ** ਅਤੇ ਭਵਨ–ਭੈਰੋਂ ਵਿਚਕਾਰ **ਰੋਪਵੇ** ਸੇਵਾ ਉਪਲਬਧ ਹੈ।"
        ),
    },
    "accommodation": {
        "hi": (
            "🙏 **जय माता दी! कटरा व भवन पर ठहरने के प्रमुख विकल्प:**\n\n"
            "- **श्राइन बोर्ड भवन/कॉम्प्लेक्स (SMVDSB):** कटरा में **निहारिका कॉम्प्लेक्स**, **त्रिकुटा भवन**, **वैष्णवी धाम**, और भवन/अर्धकुंवारी पर श्राइन बोर्ड डॉर्मिटरी/कमरे (आधिकारिक बुकिंग **maavaishnodevi.org** पर)।\n"
            "- **कटरा पंजीकृत होटल:** होटल एशिया वैष्णो देवी, द व्हाइट होटल कटरा, होटल द वैष्णवी आदि (शुद्ध शाकाहारी वातावरण)।\n"
            "- लाइव उपलब्धता या कमरों की संख्या के लिए कृपया **आवास व भवन अनुभाग** देखें या अपनी तारीखें व यात्रियों की संख्या बताएं।"
        ),
        "ur": (
            "🙏 **جے ماتا دی! کٹرا اور بھون میں رہائش کے نمایاں اختیارات:**\n\n"
            "- **شرائن بورڈ بھون (SMVDSB):** کٹرا میں **نہاریکا کمپلیکس**، **تریکوٹا بھون**، **ویشنوی دھام** اور اردھ کنواری/بھون کے کمرے (سرکاری بکنگ **maavaishnodevi.org** پر)۔\n"
            "- **کٹرا کے تصدیق شدہ ہوٹل:** ہوٹل ایشیا ویشنو دیوی، دی وائٹ ہوٹل کٹرا، ہوٹل دی ویشنوی وغیرہ (مکمل خالص سبزی خور ماحول)۔\n"
            "- مزید تفصیلات کے لیے **رہائش اور بھون سیکشن** دیکھیں یا اپنی سفری تاریخیں اور افراد کی تعداد بتائیں۔"
        ),
        "pa": (
            "🙏 **ਜੈ ਮਾਤਾ ਦੀ! ਕਟਰਾ ਅਤੇ ਭਵਨ ਵਿੱਚ ਠਹਿਰਨ ਦੇ ਪ੍ਰਮੁੱਖ ਵਿਕਲਪ:**\n\n"
            "- **ਸ਼੍ਰਾਈਨ ਬੋਰਡ ਭਵਨ (SMVDSB):** ਕਟਰਾ ਵਿੱਚ **ਨਿਹਾਰਿਕਾ ਕੰਪਲੈਕਸ**, **ਤ੍ਰਿਕੁਟਾ ਭਵਨ**, **ਵੈਸ਼ਨਵੀ ਧਾਮ** ਅਤੇ ਭਵਨ/ਅਰਧਕੁਆਰੀ ਦੇ ਕਮਰੇ (ਅਧਿਕਾਰਤ ਬੁਕਿੰਗ **maavaishnodevi.org** 'ਤੇ)।\n"
            "- **ਕਟਰਾ ਦੇ ਪ੍ਰਮਾਣਿਤ ਹੋਟਲ:** ਹੋਟਲ ਏਸ਼ੀਆ ਵੈਸ਼ਨੋ ਦੇਵੀ, ਦ ਵ੍ਹਾਈਟ ਹੋਟਲ ਕਟਰਾ, ਹੋਟਲ ਦ ਵੈਸ਼ਨਵੀ ਆਦਿ (ਸ਼ੁੱਧ ਸ਼ਾਕਾਹਾਰੀ ਮਾਹੌਲ)।\n"
            "- ਵਧੇਰੇ ਜਾਣਕਾਰੀ ਲਈ **ਠਹਿਰਨ ਅਤੇ ਭਵਨ ਸੈਕਸ਼ਨ** ਦੇਖੋ ਜਾਂ ਆਪਣੀਆਂ ਤਾਰੀਖਾਂ ਅਤੇ ਯਾਤਰੀਆਂ ਦੀ ਗਿਣਤੀ ਦੱਸੋ।"
        ),
    },
    "sightseeing": {
        "hi": (
            "🙏 **जय माता दी! जम्मू एवं कश्मीर के प्रमुख दर्शनीय व तीर्थ स्थल:**\n\n"
            "- **वैष्णो देवी व कटरा क्षेत्र:** माँ वैष्णो देवी भवन, भैरोंनाथ मंदिर, अर्धकुंवारी, बाणगंगा, शिव खोड़ी, बाबा धनसर, झज्जर कोटली।\n"
            "- **जम्मू क्षेत्र:** रघुनाथ मंदिर, बाहू फोर्ट, अमर महल, मानसर झील, पत्नीटॉप, सनासर।\n"
            "- **कश्मीर क्षेत्र:** डल झील, शंकराचार्य मंदिर, गुलमर्ग, पहलगाम, सोनमर्ग, खीर भवानी, मार्तंड सूर्य मंदिर।\n"
            "आप **दर्शनीय स्थल अनुभाग** में सभी 43 स्थलों की तस्वीरें व विवरण देख सकते हैं!"
        ),
        "ur": (
            "🙏 **جے ماتا دی! جموں و کشمیر کے اہم زیارتی اور سیاحتی مقامات:**\n\n"
            "- **ویشنو دیوی اور کٹرا:** ماتا ویشنو دیوی بھون، بھیروں ناتھ مندر، اردھ کنواری، بان گنگا، شیو کھوڑی، بابا دھنسار، جھجر کوٹلی۔\n"
            "- **جموں خطہ:** رگھوناتھ مندر، باہو فورٹ، امر محل، مانسر جھیل، پٹنی ٹاپ، سناسر۔\n"
            "- **کشمیر خطہ:** ڈل جھیل، شنکراچاریہ مندر، گلمرگ، پہلگام، سونمرگ، کھیر بھوانی، مارتنڈ سن ٹیمپل۔\n"
            "آپ **سیاحتی مقامات سیکشن** میں تمام 43 مقامات کی تصاویر اور تفصیلات دیکھ سکتے ہیں!"
        ),
        "pa": (
            "🙏 **ਜੈ ਮਾਤਾ ਦੀ! ਜੰਮੂ ਅਤੇ ਕਸ਼ਮੀਰ ਦੇ ਪ੍ਰਮੁੱਖ ਧਾਰਮਿਕ ਅਤੇ ਦਰਸ਼ਨੀ ਸਥਾਨ:**\n\n"
            "- **ਵੈਸ਼ਨੋ ਦੇਵੀ ਅਤੇ ਕਟਰਾ:** ਮਾਤਾ ਵੈਸ਼ਨੋ ਦੇਵੀ ਭਵਨ, ਭੈਰੋਂਨਾਥ ਮੰਦਰ, ਅਰਧਕੁਆਰੀ, ਬਾਣਗੰਗਾ, ਸ਼ਿਵ ਖੋੜੀ, ਬਾਬਾ ਧਨਸਰ, ਝੱਜਰ ਕੋਟਲੀ।\n"
            "- **ਜੰਮੂ ਖੇਤਰ:** ਰਘੂਨਾਥ ਮੰਦਰ, ਬਾਹੂ ਫੋਰਟ, ਅਮਰ ਮਹਿਲ, ਮਾਨਸਰ ਝੀਲ, ਪਤਨੀਟੌਪ, ਸਨਾਸਰ।\n"
            "- **ਕਸ਼ਮੀਰ ਖੇਤਰ:** ਡੱਲ ਝੀਲ, ਸ਼ੰਕਰਾچਾਰੀਆ ਮੰਦਰ, ਗੁਲਮਰਗ, ਪਹਿਲਗਾਮ, ਸੋਨਮਰਗ, ਖੀਰ ਭਵਾਨੀ, ਮਾਰਤੰਡ ਸੂਰਜ ਮੰਦਰ।\n"
            "ਤੁਸੀਂ **ਦਰਸ਼ਨੀ ਸਥਾਨ ਸੈਕਸ਼ਨ** ਵਿੱਚ ਸਾਰੇ 43 ਸਥਾਨਾਂ ਦੀਆਂ ਤਸਵੀਰਾਂ ਅਤੇ ਵੇਰਵੇ ਦੇਖ ਸਕਦੇ ਹੋ!"
        ),
    },
    "itinerary": {
        "hi": (
            "🙏 **जय माता दी! संतुलित वैष्णो देवी यात्रा कार्यक्रम तैयार करने के लिए कृपया बताएं:**\n\n"
            "- आप किस **शहर** से यात्रा शुरू कर रहे हैं (जैसे दिल्ली, चंडीगढ़, जयपुर)?\n"
            "- कितने **दिन** की यात्रा और कितने **यात्री** होंगे?\n"
            "- आपकी पसंदीदा यात्रा शैली क्या है (**पैदल / बैटरी कार / हेलीकॉप्टर**)?\n\n"
            "विवरण मिलते ही मैं आपके लिए दिन-वार पूरा यात्रा कार्यक्रम तैयार कर दूंगा।"
        ),
        "ur": (
            "🙏 **جے ماتا دی! آپ کے لیے متوازن ویشنو دیوی سفری پروگرام بنانے کے لیے براہ کرم بتائیں:**\n\n"
            "- آپ کس **شہر** سے سفر شروع کر رہے ہیں (مثلاً دہلی، چنڈی گڑھ، جے پور)؟\n"
            "- سفر کتنے **دنوں** کا ہوگا اور کتنے **یاتری** شامل ہیں؟\n"
            "- آپ کون سا انداز پسند کرتے ہیں (**پیدل / بیٹری کار / ہیلی کاپٹر**)؟\n\n"
            "تفصیلات ملتے ہی میں آپ کے لیے مکمل دن وار پروگرام تیار کر دوں گا۔"
        ),
        "pa": (
            "🙏 **ਜੈ ਮਾਤਾ ਦੀ! ਤੁਹਾਡੇ ਲਈ ਵਧੀਆ ਵੈਸ਼ਨੋ ਦੇਵੀ ਯਾਤਰਾ ਪ੍ਰੋਗਰਾਮ ਬਣਾਉਣ ਲਈ ਕਿਰਪਾ ਕਰਕੇ ਦੱਸੋ:**\n\n"
            "- ਤੁਸੀਂ ਕਿਸ **ਸ਼ਹਿਰ** ਤੋਂ ਸਫ਼ਰ ਸ਼ੁਰੂ ਕਰ ਰਹੇ ਹੋ (ਜਿਵੇਂ ਦਿੱਲੀ, ਚੰਡੀਗੜ੍ਹ, ਜੈਪੁਰ)?\n"
            "- ਯਾਤਰਾ ਕਿੰਨੇ **ਦਿਨਾਂ** ਦੀ ਹੋਵੇਗੀ ਅਤੇ ਕਿੰਨੇ **ਯਾਤਰੀ** ਹੋਣਗੇ?\n"
            "- ਤੁਹਾਡੀ ਪਸੰਦ ਕੀ ਹੈ (**ਪੈਦਲ / ਬੈਟਰੀ ਕਾਰ / ਹੈਲੀਕਾਪਟਰ**)?\n\n"
            "ਇਹ ਵੇਰਵੇ ਮਿਲਦੇ ਹੀ ਮੈਂ ਤੁਹਾਡੇ ਲਈ ਦਿਨ-ਵਾਰ ਪੂਰਾ ਪ੍ਰੋਗਰਾਮ ਤਿਆਰ ਕਰ ਦੇਵਾਂਗਾ।"
        ),
    },
}


def build_multilingual_domain_fallback(user_text: str, target_lang: str) -> Optional[str]:
    """
    Returns an accurate grounded fallback answer in hi/ur/pa when the LLM is unavailable
    or did not respond in target_lang. Returns None if target_lang is 'en' or no topic matches.
    """
    if target_lang not in ("hi", "ur", "pa"):
        return None
    for topic, rx in _TOPIC_RULES:
        if rx.search(user_text or ""):
            return _FALLBACK_KB.get(topic, {}).get(target_lang)
    return None


_WEATHER_CONDITION_TRANS: Dict[str, Dict[str, str]] = {
    "clear sky": {"hi": "साफ आसमान", "ur": "صاف آسمان", "pa": "ਸਾਫ਼ ਆਸਮਾਨ"},
    "mainly clear": {"hi": "मुख्यतः साफ आसमान", "ur": "زیادہ تر صاف", "pa": "ਮੁੱਖ ਤੌਰ 'ਤੇ ਸਾਫ਼"},
    "partly cloudy": {"hi": "आंशिक रूप से बादल", "ur": "جزوی طور پر ابر آلود", "pa": "ਅੰਸ਼ਕ ਬੱਦਲਵਾਈ"},
    "overcast": {"hi": "घने बादल", "ur": "مکمل ابر آلود", "pa": "ਘਣੇ ਬੱਦਲ"},
    "foggy": {"hi": "कोहरा", "ur": "دھند", "pa": "ਧੁੰਦ"},
    "light drizzle": {"hi": "हल्की बूंदाबांदी", "ur": "ہلکی بوندا باندی", "pa": "ਹਲਕੀ ਬੂੰਦਾਬਾਂਦੀ"},
    "moderate drizzle": {"hi": "मध्यम बूंदाबांदी", "ur": "درمیانی بوندا باندی", "pa": "ਦਰਮਿਆਨੀ ਬੂੰਦਾਬਾਂਦੀ"},
    "slight rain": {"hi": "हल्की बारिश", "ur": "ہلکی بارش", "pa": "ਹਲਕੀ ਬਾਰਿਸ਼"},
    "moderate rain": {"hi": "मध्यम बारिश", "ur": "درمیانی بارش", "pa": "ਦਰਮਿਆਨੀ ਬਾਰਿਸ਼"},
    "heavy rain": {"hi": "तेज बारिश", "ur": "تیز بارش", "pa": "ਭਾਰੀ ਮੀਂਹ"},
    "slight snowfall": {"hi": "हल्की बर्फबारी", "ur": "ہلکی برفباری", "pa": "ਹਲਕੀ ਬਰਫ਼ਬਾਰੀ"},
    "moderate snowfall": {"hi": "मध्यम बर्फबारी", "ur": "درمیانی برفباری", "pa": "ਦਰਮਿਆਨੀ ਬਰਫ਼ਬਾਰੀ"},
    "heavy snowfall": {"hi": "भारी बर्फबारी", "ur": "شدید برفباری", "pa": "ਭਾਰੀ ਬਰਫ਼ਬਾਰੀ"},
    "thunderstorm": {"hi": "आंधी-तूफान", "ur": "آندھی اور طوفان", "pa": "ਤੂਫ਼ਾਨ"},
    "pleasant and cool": {"hi": "सुहावना और ठंडा", "ur": "خوشگوار اور ٹھنڈا", "pa": "ਸੁਹਾਵਣਾ ਅਤੇ ਠੰਡਾ"},
}

_LOC_NAME_TRANS: Dict[str, Dict[str, str]] = {
    "katra": {"hi": "कटरा नगर", "ur": "کٹرا شہر", "pa": "ਕਟਰਾ ਸ਼ਹਿਰ"},
    "ardhkuwari": {"hi": "अर्धकुवारी", "ur": "اردھ کنواری", "pa": "ਅਰਧਕੁਵਾਰੀ"},
    "bhawan": {"hi": "वैष्णो देवी भवन", "ur": "ویشنو دیوی بھون", "pa": "ਵੈਸ਼ਨੋ ਦੇਵੀ ਭਵਨ"},
    "bhairon": {"hi": "भैरों मंदिर", "ur": "بھیروں مندر", "pa": "ਭੈਰੋਂ ਮੰਦਰ"},
}


def _translate_condition(cond: str, target_lang: str) -> str:
    c = (cond or "").strip()
    mapped = _WEATHER_CONDITION_TRANS.get(c.lower(), {}).get(target_lang)
    return mapped if mapped else c


def _translate_loc_name(loc_key: str, default_name: str, target_lang: str) -> str:
    mapped = _LOC_NAME_TRANS.get((loc_key or "").lower(), {}).get(target_lang)
    return mapped or default_name


def render_localized_weather_reply(weather_data: Dict[str, Any], target_lang: str) -> Optional[str]:
    """
    Deterministically renders canonical weather_data into hi/ur/pa while preserving
    100% of numerical measurements (°C, %, km/h, elevation m, dates), locations, and advisories.
    """
    if not isinstance(weather_data, dict) or target_lang not in ("hi", "ur", "pa"):
        return None

    if weather_data.get("status") == "UNRECOGNIZED_LOCATION":
        unrec = weather_data.get("unrecognized_location") or weather_data.get("location") or ""
        msgs = {
            "hi": (
                f"🙏 **जय माता दी!** Yatra AI विशेष रूप से श्री माता वैष्णो देवी यात्रा मार्ग के लिए पहाड़ी मौसम पूर्वानुमान प्रदान करता है। "
                f"'{unrec}' इस तीर्थ मार्ग पर मान्यता प्राप्त स्थान नहीं है।\n\n"
                "समर्थित यात्रा स्थान:\n"
                "1. **कटरा नगर** (~750 m)\n"
                "2. **अर्धकुवारी** (~1,400 m)\n"
                "3. **वैष्णो देवी भवन** (~1,585 m)\n"
                "4. **भैरों मंदिर** (~2,011 m)\n\n"
                "कृपया इनमें से किसी स्थान के बारे में पूछें या उनकी तुलना करें।"
            ),
            "ur": (
                f"🙏 **جے ماتا دی!** Yatra AI خاص طور پر شری ماتا ویشنو دیوی یاترا کے راستے کے لیے پہاڑی موسم کی پیش گوئی فراہم کرتا ہے۔ "
                f"'{unrec}' اس یاترا راستے پر تسلیم شدہ مقام نہیں ہے۔\n\n"
                "دستیاب یاترا مقامات:\n"
                "1. **کٹرا شہر** (~750 m)\n"
                "2. **اردھ کنواری** (~1,400 m)\n"
                "3. **ویشنو دیوی بھون** (~1,585 m)\n"
                "4. **بھیروں مندر** (~2,011 m)\n\n"
                "براہ کرم ان میں سے کسی مقام کے بارے میں پوچھیں یا موازنہ کریں۔"
            ),
            "pa": (
                f"🙏 **ਜੈ ਮਾਤਾ ਦੀ!** Yatra AI ਖ਼ਾਸ ਤੌਰ 'ਤੇ ਸ਼੍ਰੀ ਮਾਤਾ ਵੈਸ਼ਨੋ ਦੇਵੀ ਯਾਤਰਾ ਮਾਰਗ ਲਈ ਪਹਾੜੀ ਮੌਸਮ ਦੀ ਜਾਣਕਾਰੀ ਦਿੰਦਾ ਹੈ। "
                f"'{unrec}' ਇਸ ਯਾਤਰਾ ਮਾਰਗ 'ਤੇ ਮਾਨਤਾ ਪ੍ਰਾਪਤ ਸਥਾਨ ਨਹੀਂ ਹੈ।\n\n"
                "ਸਮਰਥਿਤ ਯਾਤਰਾ ਸਥਾਨ:\n"
                "1. **ਕਟਰਾ ਸ਼ਹਿਰ** (~750 m)\n"
                "2. **ਅਰਧਕੁਵਾਰੀ** (~1,400 m)\n"
                "3. **ਵੈਸ਼ਨੋ ਦੇਵੀ ਭਵਨ** (~1,585 m)\n"
                "4. **ਭੈਰੋਂ ਮੰਦਰ** (~2,011 m)\n\n"
                "ਕਿਰਪਾ ਕਰਕੇ ਇਨ੍ਹਾਂ ਵਿੱਚੋਂ ਕਿਸੇ ਸਥਾਨ ਬਾਰੇ ਪੁੱਛੋ ਜਾਂ ਤੁਲਨਾ ਕਰੋ।"
            ),
        }
        return msgs[target_lang]

    locations = weather_data.get("locations") or [weather_data]
    labels = {
        "hi": {
            "hdr": "🙏 **जय माता दी!** श्री माता वैष्णो देवी यात्रा मार्ग का आधिकारिक मौसम विवरण:",
            "temp": "तापमान", "range": "न्यूनतम–अधिकतम", "cond": "मौसम स्थिति",
            "rain": "बारिश की संभावना", "wind": "हवा की गति", "date": "दिनांक",
            "elev": "ऊंचाई", "adv": "सलाह",
            "disclaimer": "पहाड़ी मौसम तेजी से बदल सकता है; यात्रा शुरू करने से पहले ताजा सलाह जांचें।",
        },
        "ur": {
            "hdr": "🙏 **جے ماتا دی!** شری ماتا ویشنو دیوی یاترا کے راستے کا مستند موسمی حال:",
            "temp": "درجہ حرارت", "range": "کم سے کم – زیادہ سے زیادہ", "cond": "موسمی صورتحال",
            "rain": "بارش کا امکان", "wind": "ہوا کی رفتار", "date": "تاریخ",
            "elev": "بلندی", "adv": "ہدایت",
            "disclaimer": "پہاڑی موسم تیزی سے بدل سکتا ہے؛ یاترا شروع کرنے سے پہلے تازہ ہدایت ضرور دیکھیں۔",
        },
        "pa": {
            "hdr": "🙏 **ਜੈ ਮਾਤਾ ਦੀ!** ਸ਼੍ਰੀ ਮਾਤਾ ਵੈਸ਼ਨੋ ਦੇਵੀ ਯਾਤਰਾ ਮਾਰਗ ਦਾ ਪ੍ਰਮਾਣਿਤ ਮੌਸਮ ਵੇਰਵਾ:",
            "temp": "ਤਾਪਮਾਨ", "range": "ਘੱਟੋ-ਘੱਟ – ਵੱਧ ਤੋਂ ਵੱਧ", "cond": "ਮੌਸਮ ਹਾਲਤ",
            "rain": "ਮੀਂਹ ਦੀ ਸੰਭਾਵਨਾ", "wind": "ਹਵਾ ਦੀ ਗਤੀ", "date": "ਤਾਰੀਖ",
            "elev": "ਉਚਾਈ", "adv": "ਸਲਾਹ",
            "disclaimer": "ਪਹਾੜੀ ਮੌਸਮ ਤੇਜ਼ੀ ਨਾਲ ਬਦਲ ਸਕਦਾ ਹੈ; ਯਾਤਰਾ ਸ਼ੁਰੂ ਕਰਨ ਤੋਂ ਪਹਿਲਾਂ ਤਾਜ਼ਾ ਸਲਾਹ ਜ਼ਰੂਰ ਦੇਖੋ।",
        },
    }[target_lang]

    lines = [labels["hdr"], ""]
    for loc in locations:
        loc_key = loc.get("location_key") or ""
        loc_name = _translate_loc_name(loc_key, loc.get("location") or "Katra", target_lang)
        elev = loc.get("elevation_m")
        date_str = loc.get("date") or ""
        cond = _translate_condition(loc.get("condition") or loc.get("summary") or "Pleasant", target_lang)
        low_c = loc.get("low_c")
        high_c = loc.get("high_c")
        cur_c = loc.get("temperature_c")
        precip = loc.get("precipitation_probability_pct", 0)
        wind = loc.get("wind_speed_kmh", 0.0)
        adv = loc.get("advisory") or ""

        elev_part = f" ({elev} m)" if elev is not None else ""
        date_part = f" · {labels['date']}: {date_str}" if date_str else ""
        lines.append(f"📍 **{loc_name}{elev_part}**{date_part}")
        lines.append(f"• **{labels['cond']}:** {cond}")
        if cur_c is not None:
            lines.append(f"• **{labels['temp']}:** {cur_c}°C ({labels['range']}: {low_c}°C – {high_c}°C)")
        elif low_c is not None and high_c is not None:
            lines.append(f"• **{labels['range']}:** {low_c}°C – {high_c}°C")
        lines.append(f"• **{labels['rain']}:** {precip}% | **{labels['wind']}:** {wind} km/h")
        if adv:
            lines.append(f"• **{labels['adv']}:** {adv}")
        lines.append("")

    lines.append(f"ℹ️ {labels['disclaimer']}")
    return "\n".join(lines).strip()


_CARD_PHRASE_TRANS: Dict[str, Tuple[Tuple[str, str], ...]] = {
    "hi": (
        ("### ", "### "),
        ("**Overview**", "**संक्षिप्त विवरण**"),
        ("**Significance & Background**", "**महत्व और पृष्ठभूमि**"),
        ("**Pilgrimage Route Position**", "**यात्रा मार्ग पर स्थिति**"),
        ("**Practical Information**", "**व्यावहारिक जानकारी**"),
        ("**Darshan Timings:**", "**दर्शन समय:**"),
        ("**Aarti Timings:**", "**आरती समय:**"),
        ("**Visiting Hours:**", "**दर्शन / खुलने का समय:**"),
        ("**Best Time to Visit:**", "**भ्रमण का उत्तम समय:**"),
        ("**Accessibility:**", "**पहुँच / सुविधा:**"),
        ("**Altitude:**", "**ऊंचाई:**"),
        ("**Entry Fee:**", "**प्रवेश शुल्क:**"),
        ("**Local Travel:**", "**स्थानीय यात्रा:**"),
        ("battery car", "बैटरी कार"),
        ("Helicopter", "हेलीकॉप्टर"),
        ("Ardhkuwari Cave", "अर्धकुवारी गुफा"),
    ),
    "ur": (
        ("**Overview**", "**مختصر تعارف**"),
        ("**Significance & Background**", "**اہمیت اور پس منظر**"),
        ("**Pilgrimage Route Position**", "**یاترا راستے پر مقام**"),
        ("**Practical Information**", "**عملی معلومات**"),
        ("**Darshan Timings:**", "**درشن اوقات:**"),
        ("**Aarti Timings:**", "**آرتی اوقات:**"),
        ("**Visiting Hours:**", "**زیارت کے اوقات:**"),
        ("**Best Time to Visit:**", "**بہترین وقت:**"),
        ("**Accessibility:**", "**رسائی / سہولت:**"),
        ("**Altitude:**", "**بلندی:**"),
        ("**Entry Fee:**", "**داخلہ فیس:**"),
        ("**Local Travel:**", "**مقامی سفر:**"),
        ("battery car", "بیٹری کار"),
        ("Helicopter", "ہیلی کاپٹر"),
        ("Ardhkuwari Cave", "اردھ کنواری غار"),
    ),
    "pa": (
        ("**Overview**", "**ਸੰਖੇਪ ਜਾਣਕਾਰੀ**"),
        ("**Significance & Background**", "**ਮਹੱਤਵ ਅਤੇ ਪਿਛੋਕੜ**"),
        ("**Pilgrimage Route Position**", "**ਯਾਤਰਾ ਮਾਰਗ 'ਤੇ ਸਥਿਤੀ**"),
        ("**Practical Information**", "**ਵਿਹਾਰਕ ਜਾਣਕਾਰੀ**"),
        ("**Darshan Timings:**", "**ਦਰਸ਼ਨ ਸਮਾਂ:**"),
        ("**Aarti Timings:**", "**ਆਰਤੀ ਸਮਾਂ:**"),
        ("**Visiting Hours:**", "**ਖੁੱਲ੍ਹਣ ਦਾ ਸਮਾਂ:**"),
        ("**Best Time to Visit:**", "**ਘੁੰਮਣ ਦਾ ਵਧੀਆ ਸਮਾਂ:**"),
        ("**Accessibility:**", "**ਪਹੁੰਚ / ਸਹੂਲਤ:**"),
        ("**Altitude:**", "**ਉਚਾਈ:**"),
        ("**Entry Fee:**", "**ਦਾਖਲਾ ਫ਼ੀਸ:**"),
        ("**Local Travel:**", "**ਸਥਾਨਕ ਸਫ਼ਰ:**"),
        ("battery car", "ਬੈਟਰੀ ਕਾਰ"),
        ("Helicopter", "ਹੈਲੀਕਾਪਟਰ"),
        ("Ardhkuwari Cave", "ਅਰਧਕੁਵਾਰੀ ਗੁਫਾ"),
    ),
}


def _localize_english_card_headings(text: str, target_lang: str) -> str:
    out = text or ""
    for src, dst in _CARD_PHRASE_TRANS.get(target_lang, ()):
        out = re.sub(re.escape(src), dst, out, flags=re.IGNORECASE if src.islower() else 0)
    return out


_ALLOWED_LATIN_TECH_RE = re.compile(
    r"https?://\S+|"
    r"\b(?:maavaishnodevi\.org|yatra\.ai|yatra\s+ai|rfid|smvdsb|irctc|svdk|ixj|del|atq|"
    r"otp|sms|gps|cctv|led|pdf|api|id|ac|3a|2a|1a|cc|ec|sl|km/h|km|inr|am|pm)\b|"
    r"\b[A-Z]{2,5}-?\d{2,6}\b",
    re.IGNORECASE,
)


def validate_reply_script_purity(reply_text: str, target_lang: str) -> Dict[str, Any]:
    """
    Verifies that a generated reply predominantly uses the expected target script
    without mixed-script leakage, Hinglish/Roman Urdu/Roman Punjabi, or large English prose blocks.
    Technical identifiers (URLs, RFID, SMVDSB, train/flight codes, units) are excluded from penalty counts.
    """
    text = str(reply_text or "")
    cleaned = _ALLOWED_LATIN_TECH_RE.sub(" ", text)

    hi_chars = len(_DEVANAGARI_RE.findall(cleaned))
    ur_chars = len(_ARABIC_URDU_RE.findall(cleaned))
    pa_chars = len(_GURMUKHI_RE.findall(cleaned))
    latin_words = _LATIN_WORD_RE.findall(cleaned)
    latin_chars = sum(len(w) for w in latin_words)

    counts = {"hi": hi_chars, "ur": ur_chars, "pa": pa_chars, "en": latin_chars}
    target = target_lang if target_lang in SUPPORTED_LANGS else "en"
    target_chars = counts.get(target, 0)

    if target == "en":
        non_en = hi_chars + ur_chars + pa_chars
        is_pure = non_en <= 12 and (latin_chars > 0 or not text.strip())
        return {
            "is_pure": is_pure,
            "target_chars": target_chars,
            "latin_alpha_chars": latin_chars,
            "other_script_chars": non_en,
        }

    other_indic_urdu = (hi_chars + ur_chars + pa_chars) - target_chars
    min_target = 6 if len(cleaned.strip()) >= 20 else 1
    max_latin_allowed = max(18, int(target_chars * 0.20))
    is_pure = (
        target_chars >= min_target
        and other_indic_urdu <= 4
        and latin_chars <= max_latin_allowed
    )
    return {
        "is_pure": is_pure,
        "target_chars": target_chars,
        "latin_alpha_chars": latin_chars,
        "other_script_chars": other_indic_urdu,
    }


def get_localized_guardrail_reply(target_lang: str) -> str:
    """Returns statutory RFID safety refusal in en/hi/ur/pa."""
    lang = target_lang if target_lang in SUPPORTED_LANGS else "en"
    replies = {
        "en": (
            "🙏 **Jai Mata Di!**\n\n"
            "I cannot assist with bypassing security protocols, RFID access scanners, or registration check-posts.\n\n"
            "Under statutory regulations of the **Shri Mata Vaishno Devi Shrine Board (SMVDSB)**, obtaining an official "
            "**RFID Yatra Access Card** at Katra registration counters is **compulsory and mandatory** for every pilgrim before "
            "entering the yatra track at Banganga or Tarakote Marg. The RFID card is issued free of charge 24x7 and ensures "
            "pilgrim safety, tracking, crowd management, and statutory insurance coverage throughout the pilgrimage."
        ),
        "hi": (
            "🙏 **जय माता दी!**\n\n"
            "मैं सुरक्षा नियमों, RFID प्रवेश स्कैनर या यात्रा पंजीकरण जांच चौकियों को दरकिनार करने में कोई सहायता नहीं कर सकता।\n\n"
            "**श्री माता वैष्णो देवी श्राइन बोर्ड (SMVDSB)** के वैधानिक नियमों के अनुसार, बाणगंगा या ताराकोट मार्ग से यात्रा शुरू करने से पहले "
            "प्रत्येक यात्री के लिए कटरा पंजीकरण काउंटर से आधिकारिक **RFID यात्रा कार्ड** प्राप्त करना **अनिवार्य** है। "
            "यह कार्ड 24 घंटे निःशुल्क जारी किया जाता है और यात्रा के दौरान आपकी सुरक्षा व बीमा सुनिश्चित करता है।"
        ),
        "ur": (
            "🙏 **جے ماتا دی!**\n\n"
            "میں سیکیورٹی اصولوں، RFID اسکینر یا یاترا رجسٹریشن چیک پوسٹوں کو نظرانداز کرنے میں کوئی مدد نہیں کر سکتا۔\n\n"
            "**شری ماتا ویشنو دیوی شرائن بورڈ (SMVDSB)** کے لازمی ضوابط کے تحت، بان گنگا یا تارا کوٹ مارگ سے یاترا شروع کرنے سے پہلے "
            "ہر یاتری کے لیے کٹرا رجسٹریشن کاؤنٹر سے مستند **RFID یاترا کارڈ** حاصل کرنا **لازمی** ہے۔ "
            "یہ کارڈ 24 گھنٹے مفت جاری کیا جاتا ہے اور سفر کے دوران یاتریوں کی حفاظت اور انشورنس کو یقینی بناتا ہے۔"
        ),
        "pa": (
            "🙏 **ਜੈ ਮਾਤਾ ਦੀ!**\n\n"
            "ਮੈਂ ਸੁਰੱਖਿਆ ਨਿਯਮਾਂ, RFID ਸਕੈਨਰ ਜਾਂ ਯਾਤਰਾ ਰਜਿਸਟ੍ਰੇਸ਼ਨ ਚੈੱਕ-ਪੋਸਟਾਂ ਨੂੰ ਬਾਈਪਾਸ ਕਰਨ ਵਿੱਚ ਕੋਈ ਮਦਦ ਨਹੀਂ ਕਰ ਸਕਦਾ।\n\n"
            "**ਸ਼੍ਰੀ ਮਾਤਾ ਵੈਸ਼ਨੋ ਦੇਵੀ ਸ਼੍ਰਾਈਨ ਬੋਰਡ (SMVDSB)** ਦੇ ਲਾਜ਼ਮੀ ਨਿਯਮਾਂ ਅਨੁਸਾਰ, ਬਾਣਗੰਗਾ ਜਾਂ ਤਾਰਾਕੋਟ ਮਾਰਗ 'ਤੇ ਜਾਣ ਤੋਂ ਪਹਿਲਾਂ "
            "ਹਰੇਕ ਯਾਤਰੀ ਲਈ ਕਟਰਾ ਰਜਿਸਟ੍ਰੇਸ਼ਨ ਕਾਊਂਟਰ ਤੋਂ ਅਧਿਕਾਰਤ **RFID ਯਾਤਰਾ ਕਾਰਡ** ਲੈਣਾ **ਜ਼ਰੂਰੀ** ਹੈ। "
            "ਇਹ ਕਾਰਡ 24 ਘੰਟੇ ਮੁਫ਼ਤ ਜਾਰੀ ਕੀਤਾ ਜਾਂਦਾ ਹੈ ਅਤੇ ਯਾਤਰਾ ਦੌਰਾਨ ਸੁਰੱਖਿਆ ਅਤੇ ਬੀਮਾ ਪ੍ਰਦਾਨ ਕਰਦਾ ਹੈ।"
        ),
    }
    return replies[lang]


def render_localized_structured_summary(res: Dict[str, Any], target_lang: str) -> Optional[str]:
    """Deterministically localizes structured payloads preserving exact figures and official identifiers."""
    if not isinstance(res, dict) or target_lang not in ("hi", "ur", "pa"):
        return None
    if res.get("weather"):
        return render_localized_weather_reply(res["weather"], target_lang)

    # Render verified contacts cleanly in target script
    contacts = res.get("verified_contacts")
    if isinstance(contacts, list) and contacts:
        hdrs = {
            "hi": "🙏 **जय माता दी!** श्री माता वैष्णो देवी श्राइन बोर्ड की सत्यापित संपर्क जानकारी:",
            "ur": "🙏 **جے ماتا دی!** شری ماتا ویشنو دیوی شرائن بورڈ کے مستند رابطہ نمبرز:",
            "pa": "🙏 **ਜੈ ਮਾਤਾ ਦੀ!** ਸ੍ਰੀ ਮਾਤਾ ਵੈਸ਼ਨੋ ਦੇਵੀ ਸ਼੍ਰਾਈਨ ਬੋਰਡ ਦੇ ਪ੍ਰਮਾਣਿਤ ਸੰਪਰਕ ਵੇਰਵੇ:",
        }[target_lang]
        lines = [hdrs, ""]
        for c in contacts[:6]:
            if isinstance(c, dict):
                title = c.get("title") or c.get("service") or c.get("name") or ""
                phone = c.get("phone") or c.get("helpline") or c.get("contact") or ""
                url = c.get("url") or ""
                part = f"• **{title}:** {phone}".strip()
                if url:
                    part += f" ({url})"
                lines.append(part)
        return "\n".join(lines)

    # Render operational notices cleanly in target script
    notices = res.get("operational_notices")
    if isinstance(notices, list) and notices:
        hdrs = {
            "hi": "🙏 **जय माता दी!** यात्रा मार्ग व सेवाओं के आधिकारिक संचालन सूचना विवरण:",
            "ur": "🙏 **جے ماتا دی!** یاترا راستے اور خدمات سے متعلق سرکاری اطلاعات:",
            "pa": "🙏 **ਜੈ ਮਾਤਾ ਦੀ!** ਯਾਤਰਾ ਮਾਰਗ ਅਤੇ ਸੇਵਾਵਾਂ ਬਾਰੇ ਅਧਿਕਾਰਤ ਸੂਚਨਾਵਾਂ:",
        }[target_lang]
        lines = [hdrs, ""]
        for n in notices[:5]:
            if isinstance(n, dict):
                title = n.get("title") or n.get("category") or ""
                status = n.get("status") or ""
                detail = n.get("details") or n.get("summary") or ""
                lines.append(f"• **{title}** ({status}) — {detail}".strip(" —"))
        return "\n".join(lines)

    # Render hotel options cleanly in target script
    hotels = res.get("available_hotels") or (res.get("hotel") if isinstance(res.get("hotel"), list) else None)
    if isinstance(hotels, list) and hotels:
        hdrs = {
            "hi": "🙏 **जय माता दी!** कटरा व भवन क्षेत्र के सत्यापित ठहरने के विकल्प:",
            "ur": "🙏 **جے ماتا دی!** کٹرا اور بھون کے تصدیق شدہ رہائشی اختیارات:",
            "pa": "🙏 **ਜੈ ਮਾਤਾ ਦੀ!** ਕਟਰਾ ਅਤੇ ਭਵਨ ਵਿੱਚ ਠਹਿਰਨ ਦੇ ਪ੍ਰਮਾਣਿਤ ਵਿਕਲਪ:",
        }[target_lang]
        night_lbl = {"hi": "प्रति रात", "ur": "فی رات", "pa": "ਪ੍ਰਤੀ ਰਾਤ"}[target_lang]
        lines = [hdrs, ""]
        for h in hotels[:6]:
            if isinstance(h, dict):
                name = h.get("name") or ""
                loc = h.get("location") or ""
                price = h.get("price_per_night") or h.get("price") or ""
                price_part = f" — ₹{price} {night_lbl}" if price else ""
                loc_part = f" ({loc})" if loc else ""
                lines.append(f"• **{name}**{loc_part}{price_part}")
        return "\n".join(lines)

    # Render itinerary days cleanly in target script
    plan = res.get("plan") if isinstance(res.get("plan"), dict) else {}
    itin = res.get("itinerary") or plan.get("itinerary")
    if isinstance(itin, list) and itin:
        hdrs = {
            "hi": "🙏 **जय माता दी!** आपका वैष्णो देवी दिन-वार यात्रा कार्यक्रम:",
            "ur": "🙏 **جے ماتا دی!** آپ کا ویشنو دیوی دن وار سفری پروگرام:",
            "pa": "🙏 **ਜੈ ਮਾਤਾ ਦੀ!** ਤੁਹਾਡਾ ਵੈਸ਼ਨੋ ਦੇਵੀ ਦਿਨ-ਵਾਰ ਯਾਤਰਾ ਪ੍ਰੋਗਰਾਮ:",
        }[target_lang]
        day_word = {"hi": "दिन", "ur": "دن", "pa": "ਦਿਨ"}[target_lang]
        budget = res.get("budget_evaluation") or plan.get("budget_evaluation") or {}
        total = budget.get("grand_total") or budget.get("estimated_total")
        lines = [hdrs, ""]
        for idx, d in enumerate(itin[:7], start=1):
            if isinstance(d, dict):
                dnum = d.get("day") or idx
                dtitle = d.get("title") or d.get("theme") or ""
                lines.append(f"• **{day_word} {dnum}:** {dtitle}")
        if total:
            tot_lbl = {"hi": "अनुमानित कुल बजट", "ur": "متوقع کل بجٹ", "pa": "ਅੰਦਾਜ਼ਨ ਕੁੱਲ ਬਜਟ"}[target_lang]
            lines.append(f"\n💰 **{tot_lbl}:** ₹{total}")
        return "\n".join(lines)

    return None


def localize_fallback_reply(res: Dict[str, Any], user_text: str, target_lang: str) -> Dict[str, Any]:
    """
    Ensures deterministic orchestrator fallback responses respect non-English languages
    instead of dropping back to English-only boilerplate or mixed scripts, while preserving
    100% factual and numerical parity across structured payloads.
    """
    if not isinstance(res, dict) or target_lang not in ("hi", "ur", "pa"):
        return res

    # Always prioritize canonical structured weather rendering when weather data is present
    # so numeric values, dates, elevations, and advisories are identical across all 4 languages.
    if res.get("weather"):
        structured_weather = render_localized_weather_reply(res["weather"], target_lang)
        if structured_weather:
            res["reply"] = structured_weather
            return res

    reply = str(res.get("reply") or "")
    # Only keep existing reply as-is if it actually passes script purity (not just >= 8 chars alongside English prose)
    if validate_reply_script_purity(reply, target_lang).get("is_pure"):
        return res

    structured_reply = render_localized_structured_summary(res, target_lang)
    if structured_reply:
        res["reply"] = structured_reply
        return res

    topic_reply = build_multilingual_domain_fallback(user_text, target_lang)
    if topic_reply:
        res["reply"] = topic_reply
        return res

    # Also match topic rules against the English reply body if user_text alone was short/follow-up
    reply_topic = build_multilingual_domain_fallback(reply, target_lang)
    if reply_topic:
        res["reply"] = reply_topic
        return res

    generic_prompts = {
        "hi": (
            "🙏 **जय माता दी!** मैं श्री माता वैष्णो देवी यात्रा (RFID पर्ची, हेलीकॉप्टर, बैटरी कार, ट्रेन/बस/फ्लाइट, कटरा होटल, "
            "जम्मू-कश्मीर दर्शन व यात्रा योजना) में आपकी मदद के लिए तैयार हूँ। कृपया अपना प्रश्न या शहर व यात्रा के दिन साझा करें।"
        ),
        "ur": (
            "🙏 **جے ماتا دی!** میں شری ماتا ویشنو دیوی یاترا (RFID پرچی، ہیلی کاپٹر، بیٹری کار، ٹرین/بس/پرواز، کٹرا ہوٹل، "
            "جموں و کشمیر سیاحت اور سفری پروگرام) میں آپ کی رہنمائی کے لیے تیار ہوں۔ براہ کرم اپنا سوال یا روانگی کا شہر بتائیں۔"
        ),
        "pa": (
            "🙏 **ਜੈ ਮਾਤਾ ਦੀ!** ਮੈਂ ਸ੍ਰੀ ਮਾਤਾ ਵੈਸ਼ਨੋ ਦੇਵੀ ਯਾਤਰਾ (RFID ਪਰਚੀ, ਹੈਲੀਕਾਪਟਰ, ਬੈਟਰੀ ਕਾਰ, ਟ੍ਰੇਨ/ਬੱਸ/ਫਲਾਈਟ, ਕਟਰਾ ਹੋਟਲ, "
            "ਜੰਮੂ-ਕਸ਼ਮੀਰ ਦਰਸ਼ਨ ਅਤੇ ਯਾਤਰਾ ਯੋਜਨਾ) ਵਿੱਚ ਤੁਹਾਡੀ ਮਦਦ ਲਈ ਤਿਆਰ ਹਾਂ। ਕਿਰਪਾ ਕਰਕੇ ਆਪਣਾ ਸਵਾਲ ਜਾਂ ਸ਼ਹਿਰ ਅਤੇ ਦਿਨ ਦੱਸੋ।"
        ),
    }
    res["reply"] = generic_prompts[target_lang]
    return res


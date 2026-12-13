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

SUPPORTED_LANGS = ("en", "hi", "ur", "pa", "as", "ta", "te")

TTS_LOCALE_BY_LANG: Dict[str, str] = {
    "en": "en-IN",
    "hi": "hi-IN",
    "ur": "ur-IN",
    "pa": "pa-IN",
    "as": "as-IN",
    "ta": "ta-IN",
    "te": "te-IN",
}

LANGUAGE_PROMPT_META: Dict[str, Dict[str, str]] = {
    "en": {"name": "English", "script": "Latin (English)", "native": "English"},
    "hi": {"name": "Hindi", "script": "Devanagari (हिन्दी)", "native": "हिन्दी"},
    "ur": {"name": "Urdu", "script": "Perso-Arabic Urdu script (اردو)", "native": "اردو"},
    "pa": {"name": "Punjabi", "script": "Gurmukhi (ਪੰਜਾਬੀ)", "native": "ਪੰਜਾਬੀ"},
    "as": {"name": "Assamese", "script": "Assamese script (অসমীয়া)", "native": "অসমীয়া"},
    "ta": {"name": "Tamil", "script": "Tamil script (தமிழ்)", "native": "தமிழ்"},
    "te": {"name": "Telugu", "script": "Telugu script (తెలుగు)", "native": "తెలుగు"},
}

_DEVANAGARI_RE = re.compile(r"[\u0900-\u0963\u0966-\u097F]")
_GURMUKHI_RE = re.compile(r"[\u0A00-\u0A7F]")
_ARABIC_URDU_RE = re.compile(r"[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]")
_ASSAMESE_SCRIPT_RE = re.compile(r"[\u0980-\u09FF]")
_ASSAMESE_DISTINCTIVE_RE = re.compile(r"[\u09F0\u09F1]")
_TAMIL_RE = re.compile(r"[\u0B80-\u0BFF]")
_TELUGU_RE = re.compile(r"[\u0C00-\u0C7F]")
_LATIN_WORD_RE = re.compile(r"\b[a-zA-Z]{2,}\b")

_ASSAMESE_CUES_RE = re.compile(
    r"(?:\u09F0|\u09F1|মই|আপুনি|অসমীয়া|কেনেকুৱা|বতৰ|ভাড়া|কৰক|কৰিব|নমস্কাৰ|অনুগ্ৰহ|সহায়\s+(?:কৰক|লাগে)|যাত্ৰা|ট্ৰেইন|দৰ্শন|মন্দিৰ|ভ্ৰমণ|আছে\s*নেকি|ক'ত|কেতিয়া|কিমান|ঠাই|ক'ব|জনাওক|দিয়ক)"
)
_BENGALI_EXCLUSIVES_RE = re.compile(
    r"(?:আমি|আপনি|বাংলায়?|করুন|করতে|কোথায়|কেমন|আবহাওয়া|বলুন|কীভাবে|দয়া\s*করে|ভালো|নমস্কার|ট্রেন)"
)


def _classify_eastern_nagari_text(raw: str) -> Optional[str]:
    """
    Distinguishes Assamese ('as') from Bengali ('bn') across shared U+0980..U+09FF script:
    - 'ৰ' (U+09F0) and 'ৱ' (U+09F1) belong exclusively to Assamese.
    - Unambiguous Bengali vocabulary without Assamese cues maps to 'bn'.
    - Unambiguous Assamese vocabulary/letters without Bengali exclusives map to 'as'.
    - Neutral shared Eastern Nagari text returns 'ambiguous' instead of inventing certainty.
    """
    if not raw or len(_ASSAMESE_SCRIPT_RE.findall(raw)) < 2:
        return None
    has_as_distinctive = bool(_ASSAMESE_DISTINCTIVE_RE.search(raw))
    has_as = bool(_ASSAMESE_CUES_RE.search(raw))
    has_bn = bool(_BENGALI_EXCLUSIVES_RE.search(raw))
    if has_bn and not has_as and not has_as_distinctive:
        return "bn"
    if has_as_distinctive and not has_bn:
        return "as"
    if has_as and not has_bn:
        return "as"
    if has_as_distinctive:
        return "as"
    return "ambiguous"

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
    ("as", re.compile(
        r"(?:\b(?:in|to|use|speak|reply\s+in|respond\s+in|answer\s+in|write\s+in|switch\s+to)\s+assamese\b|"
        r"\bassamese\s+(?:mein|me|main|mai|language|please)\b|"
        r"অসমীয়াত|অসমীয়া\s*ভাষাত|असमिया\s*में|آسامی\s*میں|ਅਸਾਮੀ\s*ਵਿੱਚ)",
        re.IGNORECASE,
    )),
    ("ta", re.compile(
        r"(?:\b(?:in|to|use|speak|reply\s+in|respond\s+in|answer\s+in|write\s+in|switch\s+to)\s+tamil\b|"
        r"\btamil\s+(?:mein|me|main|mai|language|please)\b|"
        r"தமிழில்|தமிழ்\s*மொழியில்|तमिल\s*में|تمل\s*میں|ਤਮਿਲ\s*ਵਿੱਚ)",
        re.IGNORECASE,
    )),
    ("te", re.compile(
        r"(?:\b(?:in|to|use|speak|reply\s+in|respond\s+in|answer\s+in|write\s+in|switch\s+to)\s+telugu\b|"
        r"\btelugu\s+(?:mein|me|main|mai|language|please)\b|"
        r"తెలుగులో|తెలుగు\s*భాషలో|तेलुगु\s*में|तीलगू\s*में|تیلگو\s*میں|ਤੇਲਗੂ\s*ਵਿੱਚ)",
        re.IGNORECASE,
    )),
    ("en", re.compile(
        r"(?:\b(?:in|to|use|speak|reply\s+in|respond\s+in|answer\s+in|write\s+in|switch\s+to)\s+english\b|"
        r"\benglish\s+(?:mein|me|main|mai|language|please)\b|"
        r"अंग्रेजी\s*में|अंग्रेज़ी\s*में|انگریزی\s*میں|ਅੰਗਰੇਜ਼ੀ\s*ਵਿੱਚ|ইংৰাজীত|ஆங்கிலத்தில்|ఇంగ్లీషులో)",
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
    "bengali": "Bengali", "bangla": "Bengali", "बंगाली": "Bengali", "बांग्ला": "Bengali", "بنگالی": "Bengali", "ਬੰਗਾਲੀ": "Bengali",
    "marathi": "Marathi", "मराठी": "Marathi", "مراٹھی": "Marathi", "ਮਰਾਠੀ": "Marathi",
    "gujarati": "Gujarati", "गुजराती": "Gujarati", "گجراتی": "Gujarati", "ਗੁਜਰਾਤੀ": "Gujarati",
    "kannada": "Kannada", "कन्नड़": "Kannada", "کنڑ": "Kannada", "ਕੰਨੜ": "Kannada",
    "malayalam": "Malayalam", "मलयालम": "Malayalam", "ملیالم": "Malayalam", "ਮਲਿਆਲਮ": "Malayalam",
    "odia": "Odia", "oriya": "Odia", "उड़िया": "Odia", "ਓਡੀਆ": "Odia",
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
    "as": re.compile(r"\b(?:nomoskar|kenekua|kene\s*kua|moi\s+bhale|dhonyobad|bhal\s*ne|kiman|kot\s*ase|asomiya)\b", re.I),
    "ta": re.compile(r"\b(?:vanakkam|nandri|eppidi|epdi|irukinga|sollunga|venum|evvalavu)\b", re.I),
    "te": re.compile(r"\b(?:namaskaram|dhanyavadalu|ela\s+unnaru|bagunnara|cheppandi|ekkada|kavali|entha)\b", re.I),
}

_SHORT_FOLLOWUP_TOKENS = {
    "ok", "okay", "yes", "no", "haan", "han", "ji", "nahi", "fine", "thanks", "thx", "more", "next", "details",
}

_GREETING_EXACT = {
    "hi": {"नमस्ते", "नमस्कार", "प्रणाम", "जय माता दी", "जय माता की", "सुप्रभात", "शुभ संध्या", "राम राम"},
    "ur": {"السلام علیکم", "سلام علیکم", "سلام", "آداب", "صبح بخیر", "جے ماتا دی"},
    "pa": {"ਸਤਿ ਸ੍ਰੀ ਅਕਾਲ", "ਸਤ ਸ੍ਰੀ ਅਕਾਲ", "ਨਮਸਤੇ", "ਜੈ ਮਾਤਾ ਦੀ", "ਜੀ ਆਇਆਂ ਨੂੰ"},
    "as": {"নমস্কাৰ", "নমস্তে", "জয় মাতা দি", "জয় মাতা কী", "সুপ্ৰভাত", "শুভ সন্ধিয়া"},
    "ta": {"வணக்கம்", "நமஸ்தே", "ஜெய் மாதா தி", "ஜெய் மாதா தீ", "காலை வணக்கம்", "மாலை வணக்கம்"},
    "te": {"నమస్కారం", "నమస్తే", "జై మాతా ది", "జై మాతా దీ", "శుభోదయం", "శుభ సాయంత్రం"},
}

_ACK_EXACT = {
    "hi": {"धन्यवाद", "बहुत धन्यवाद", "शुक्रिया", "ठीक है", "जी ठीक है", "समझ गया", "समझ गई", "अच्छा"},
    "ur": {"شکریہ", "بہت شکریہ", "نوازش", "مہربانی", "جزاک اللہ", "ٹھیک ہے", "جی ٹھیک ہے", "سمجھ گیا"},
    "pa": {"ਧੰਨਵਾਦ", "ਬਹੁਤ ਧੰਨਵਾਦ", "ਸ਼ੁਕਰੀਆ", "ਮਿਹਰਬਾਨੀ", "ਠੀਕ ਹੈ", "ਜੀ ਠੀਕ ਹੈ", "ਸਮਝ ਆ ਗਿਆ"},
    "as": {"ধন্যবাদ", "বহুত ধন্যবাদ", "ঠিক আছে", "বুজিলোঁ"},
    "ta": {"நன்றி", "மிக்க நன்றி", "சரி", "நல்லது", "புரிந்தது"},
    "te": {"ధన్యవాదాలు", "చాలా ధన్యవాదాలు", "సరే", "బాగుంది", "అర్థమైంది"},
}

_HELP_PHRASES = {
    "hi": ("मदद", "सहायता", "क्या कर सकते हो", "क्या मदद कर सकते", "गाइड", "कैसे इस्तेमाल करें"),
    "ur": ("مدد", "رہنمائی", "آپ کیا کر سکتے ہیں", "کیا مدد کر سکتے", "کیسے استعمال کریں"),
    "pa": ("ਮਦਦ", "ਸਹਾਇਤਾ", "ਤੁਸੀਂ ਕੀ ਕਰ ਸਕਦੇ ਹੋ", "ਕੀ ਮਦਦ ਕਰ ਸਕਦੇ", "ਕਿਵੇਂ ਵਰਤੀਏ"),
    "as": ("সহায়", "কি কৰিব পাৰে", "কেনেকৈ ব্যৱহাৰ", "তথ্য দিয়ক", "গাইড"),
    "ta": ("உதவி", "என்ன செய்ய முடியும்", "எப்படி பயன்படுத்துவது", "வழிகாட்டி"),
    "te": ("సహాయం", "ఏమి చేయగలరు", "ఎలా ఉపయోగించాలి", "మార్గదర్శి"),
}


def _matches_lang_input(raw: str, code: str, aliases: Tuple[str, ...]) -> bool:
    norm = raw.replace("_", "-")
    if norm == code or norm.startswith(f"{code}-"):
        return True
    for alias in aliases:
        if norm == alias:
            return True
        if re.search(rf"(?:^|[\s(\[/,]){re.escape(alias)}(?:$|[\s)\]/,])", norm):
            return True
    return False


def normalize_lang_code(value: Optional[str]) -> Optional[str]:
    """Maps locale/label variants ('hi-IN', 'Hindi', 'ur-PK', 'as-IN', 'ta-IN', 'te-IN', 'auto') to supported short codes or None."""
    if not value or not isinstance(value, str):
        return None
    raw = value.strip().lower()
    if raw in ("", "auto", "default"):
        return None
    if _matches_lang_input(raw, "en", ("english",)):
        return "en"
    if _matches_lang_input(raw, "hi", ("hindi", "हिन्दी", "हिंदी")):
        return "hi"
    if _matches_lang_input(raw, "ur", ("urdu", "اردو")):
        return "ur"
    if _matches_lang_input(raw, "pa", ("punjabi", "ਪੰਜਾਬੀ")):
        return "pa"
    if _matches_lang_input(raw, "as", ("assamese", "অসমীয়া", "असमिया")):
        return "as"
    if _matches_lang_input(raw, "ta", ("tamil", "தமிழ்", "तमिल")):
        return "ta"
    if _matches_lang_input(raw, "te", ("telugu", "తెలుగు", "तेलुगु")):
        return "te"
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
    if _classify_eastern_nagari_text(raw) == "bn":
        return "Bengali"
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
            f"supports **seven languages**: **English**, **Hindi (हिन्दी)**, **Urdu (اردو)**, **Punjabi (ਪੰਜਾਬੀ)**, "
            f"**Assamese (অসমীয়া)**, **Tamil (தமிழ்)**, and **Telugu (తెలుగు)**.\n\n"
            f"I will not guess or generate unverified translations in {req_name}. "
            f"Your pilgrimage query and session context have been preserved — please let me know which of the "
            f"supported languages (**English, Hindi, Urdu, Punjabi, Assamese, Tamil, or Telugu**) you would like me to use."
        ),
        "hi": (
            f"🙏 **जय माता दी!** मैं **{req_name}** में उत्तर नहीं दे सकता, क्योंकि Yatra AI वर्तमान में केवल "
            f"**सात भाषाओं** का समर्थन करता है: **अंग्रेज़ी (English)**, **हिन्दी**, **उर्दू (اردو)**, **पंजाबी (ਪੰਜਾਬੀ)**, "
            f"**असमिया (অসমীয়া)**, **तमिल (தமிழ்)** और **तेलुगु (తెలుగు)**।\n\n"
            f"मैं {req_name} में अपूर्ण या गलत अनुवाद नहीं बनाऊँगा। आपका प्रश्न और बातचीत की जानकारी सुरक्षित है — "
            f"कृपया बताएं कि आप इन सात समर्थित भाषाओं में से किस भाषा में उत्तर चाहते हैं।"
        ),
        "ur": (
            f"🙏 **جے ماتا دی!** میں **{req_name}** میں جواب نہیں دے سکتا کیونکہ Yatra AI فی الحال صرف "
            f"**سات زبانوں** کی حمایت کرتا ہے: **انگریزی (English)**، **ہندی (हिन्दी)**، **اردو**، **پنجابی (ਪੰਜਾਬੀ)**، "
            f"**آسامی (অসমীয়া)**، **تمل (தமிழ்)** اور **تیلگو (తెలుగు)**۔\n\n"
            f"میں {req_name} میں غیر مستند ترجمہ پیش نہیں کروں گا۔ آپ کا سوال اور سیشن محفوظ ہے — "
            f"براہ کرم بتائیں کہ آپ ان سات زبانوں میں سے کس زبان میں رہنمائی چاہتے ہیں۔"
        ),
        "pa": (
            f"🙏 **ਜੈ ਮਾਤਾ ਦੀ!** ਮੈਂ **{req_name}** ਵਿੱਚ ਜਵਾਬ ਨਹੀਂ ਦੇ ਸਕਦਾ ਕਿਉਂਕਿ Yatra AI ਇਸ ਵੇਲੇ "
            f"**ਸੱਤ ਭਾਸ਼ਾਵਾਂ** ਦਾ ਸਮਰਥਨ ਕਰਦਾ ਹੈ: **ਅੰਗਰੇਜ਼ੀ (English)**, **ਹਿੰਦੀ (हिन्दी)**, **ਉਰਦੂ (اردو)**, **ਪੰਜਾਬੀ**, "
            f"**ਅਸਾਮੀ (অসমীয়া)**, **ਤਮਿਲ (தமிழ்)** ਅਤੇ **ਤੇਲਗੂ (తెలుగు)**।\n\n"
            f"ਮੈਂ {req_name} ਵਿੱਚ ਗਲਤ ਜਾਂ ਅਧੂਰਾ ਅਨੁਵਾਦ ਨਹੀਂ ਕਰਾਂਗਾ। ਤੁਹਾਡਾ ਸਵਾਲ ਅਤੇ ਗੱਲਬਾਤ ਦੀ ਸਥਿਤੀ ਸੁਰੱਖਿਅਤ ਹੈ — "
            f"ਕਿਰਪਾ ਕਰਕੇ ਦੱਸੋ ਕਿ ਤੁਸੀਂ ਇਨ੍ਹਾਂ ਸੱਤ ਸਮਰਥਿਤ ਭਾਸ਼ਾਵਾਂ ਵਿੱਚੋਂ ਕਿਸ ਵਿੱਚ ਜਵਾਬ ਚਾਹੁੰਦੇ ਹੋ।"
        ),
        "as": (
            f"🙏 **জয় মাতা দি!** মই **{req_name}** ভাষাত উত্তৰ দিব নোৱাৰোঁ কাৰণ Yatra AI বৰ্তমান কেৱল "
            f"**সাতটা ভাষা** সমৰ্থন কৰে: **ইংৰাজী (English)**, **হিন্দী (हिन्दी)**, **উৰ্দু (اردو)**, **পঞ্জাবী (ਪੰਜਾਬੀ)**, "
            f"**অসমীয়া**, **তামিল (தமிழ்)** আৰু **তেলুগু (తెలుగు)**।\n\n"
            f"মই {req_name} ভাষাত অসম্পূৰ্ণ অনুবাদ তৈয়াৰ নকৰোঁ। আপোনাৰ প্ৰশ্ন আৰু বাৰ্তালাপ সংৰক্ষিত হৈ আছে — "
            f"অনুগ্ৰহ কৰি এই সাতটা সমৰ্থিত ভাষাৰ কোনটোত উত্তৰ বিচাৰে জনাওক।"
        ),
        "ta": (
            f"🙏 **ஜெய் மாதா தி!** என்னால் **{req_name}** மொழியில் பதிலளிக்க முடியவில்லை, ஏனெனில் Yatra AI தற்போது "
            f"**ஏழு மொழிகளை** மட்டுமே ஆதரிக்கிறது: **ஆங்கிலம் (English)**, **இந்தி (हिन्दी)**, **உருது (اردو)**, **பஞ்சாபி (ਪੰਜਾਬੀ)**, "
            f"**அசாமி (অসমীয়া)**, **தமிழ்** மற்றும் **தெலுங்கு (తెలుగు)**.\n\n"
            f"{req_name} மொழியில் சரிபார்க்கப்படாத மொழிபெயர்ப்பை நான் வழங்க மாட்டேன். உங்கள் கேள்வி பாதுகாக்கப்பட்டுள்ளது — "
            f"இந்த ஏழு மொழிகளில் எதைப் பயன்படுத்த வேண்டும் எனத் தெரிவிக்கவும்."
        ),
        "te": (
            f"🙏 **జై మాతా ది!** నేను **{req_name}** భాషలో సమాధానం ఇవ్వలేను, ఎందుకంటే Yatra AI ప్రస్తుతం "
            f"**ఏడు భాషలకు** మాత్రమే మద్దతు ఇస్తుంది: **ఇంగ్లీష్ (English)**, **హిందీ (हिन्दी)**, **ఉర్దూ (اردو)**, **పంజాబీ (ਪੰਜਾਬੀ)**, "
            f"**అస్సామీ (অসমীয়া)**, **తమిళం (தமிழ்)** మరియు **తెలుగు**.\n\n"
            f"నేను {req_name} లో ధృవీకరించని అనువాదాలు ఇవ్వను. మీ ప్రశ్న భద్రపరచబడింది — "
            f"ఈ ఏడు భాషల్లో ఏ భాషలో సమాధానం కావాలో దయచేసి తెలియజేయండి."
        ),
    }
    return templates[lang]


def get_ambiguous_language_reply(response_language: str = "en") -> str:
    """Clarifies the 7 supported languages when the user requests an ambiguous language name."""
    lang = response_language if response_language in SUPPORTED_LANGS else "en"
    templates = {
        "en": (
            "🙏 **Jai Mata Di!** Please let me know which supported language you prefer. "
            "Yatra AI responds fluently in **English**, **Hindi (हिन्दी)**, **Urdu (اردو)**, **Punjabi (ਪੰਜਾਬੀ)**, "
            "**Assamese (অসমীয়া)**, **Tamil (தமிழ்)**, and **Telugu (తెలుగు)**."
        ),
        "hi": (
            "🙏 **जय माता दी!** कृपया स्पष्ट बताएं कि आप किस भाषा में उत्तर चाहते हैं। "
            "Yatra AI **अंग्रेज़ी (English)**, **हिन्दी**, **उर्दू (اردو)**, **पंजाबी (ਪੰਜਾਬੀ)**, "
            "**असमिया (অসমীয়া)**, **तमिल (தமிழ்)** और **तेलुगु (తెలుగు)** में सहायता करता है।"
        ),
        "ur": (
            "🙏 **جے ماتا دی!** براہ کرم واضح کریں کہ آپ کس زبان میں جواب چاہتے ہیں۔ "
            "Yatra AI **انگریزی (English)**، **ہندی (हिन्दी)**، **اردو**، **پنجابی (ਪنجابی)**، "
            "**آسامی (অসমীয়া)**، **تمل (தமிழ்)** اور **تیلگو (తెలుగు)** میں رہنمائی فراہم کرتا ہے۔"
        ),
        "pa": (
            "🙏 **ਜੈ ਮਾਤਾ ਦੀ!** ਕਿਰਪਾ ਕਰਕੇ ਦੱਸੋ ਕਿ ਤੁਸੀਂ ਕਿਸ ਭਾਸ਼ਾ ਵਿੱਚ ਜਵਾਬ ਚਾਹੁੰਦੇ ਹੋ। "
            "Yatra AI **ਅੰਗਰੇਜ਼ੀ (English)**, **ਹਿੰਦੀ (हिन्दी)**, **ਉਰਦੂ (اردو)**, **ਪੰਜਾਬੀ**, "
            "**ਅਸਾਮੀ (অসমীয়া)**, **ਤਮਿਲ (தமிழ்)** ਅਤੇ **ਤੇਲਗੂ (తెలుగు)** ਵਿੱਚ ਸਹਾਇਤਾ ਕਰਦਾ ਹੈ।"
        ),
        "as": (
            "🙏 **জয় মাতা দি!** অনুগ্ৰহ কৰি কোনটো ভাষাত উত্তৰ বিচাৰে স্পষ্টকৈ জনাওক। "
            "Yatra AI **ইংৰাজী (English)**, **হিন্দী (हिन्दी)**, **উৰ্দু (اردو)**, **পঞ্জাবী (ਪੰਜਾਬੀ)**, "
            "**অসমীয়া**, **তামিল (தமிழ்)** আৰু **তেলুগু (తెలుగు)** ত সহায় আগবঢ়ায়।"
        ),
        "ta": (
            "🙏 **ஜெய் மாதா தி!** எந்த மொழியில் பதில் வேண்டும் என்பதைத் தெளிவுபடுத்தவும். "
            "Yatra AI **ஆங்கிலம் (English)**, **இந்தி (हिन्दी)**, **உருது (اردو)**, **பஞ்சாபி (ਪੰਜਾਬੀ)**, "
            "**அசாமி (অসমীয়া)**, **தமிழ்** மற்றும் **தெలుగు (తెలుగు)** ஆகிய மொழிகளில் உதவுகிறது."
        ),
        "te": (
            "🙏 **జై మాతా ది!** మీరు ఏ భాషలో సమాధానం కోరుకుంటున్నారో దయచేసి తెలియజేయండి. "
            "Yatra AI **ఇంగ్లీష్ (English)**, **హిందీ (हिन्दी)**, **ఉర్దూ (اردو)**, **పంజాబీ (ਪੰਜਾਬੀ)**, "
            "**అస్సామీ (অসমীয়া)**, **తమిళం (தமிழ்)** మరియు **తెలుగు** భాషల్లో సహాయం చేస్తుంది."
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
    ta_count = len(_TAMIL_RE.findall(user_text))
    te_count = len(_TELUGU_RE.findall(user_text))
    en_nagari_class = _classify_eastern_nagari_text(user_text)
    as_count = len(_ASSAMESE_SCRIPT_RE.findall(user_text)) if en_nagari_class == "as" else 0

    counts = {
        "hi": hi_count,
        "pa": pa_count,
        "ur": ur_count,
        "as": as_count,
        "ta": ta_count,
        "te": te_count,
    }
    top_lang, top_cnt = max(counts.items(), key=lambda kv: kv[1])
    if top_cnt > 0:
        return top_lang
    if en_nagari_class == "bn":
        return None

    for code in ("pa", "ur", "hi", "as", "ta", "te"):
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
    en_nagari_class = _classify_eastern_nagari_text(user_text)
    script_lang = detect_text_script_language(user_text)
    pref_lang = normalize_lang_code(explicit_conversation_lang)
    persisted_pref = normalize_lang_code(persisted_explicit_lang)
    sess_lang = normalize_lang_code(session_language)
    is_neutral_eastern_nagari_ambiguous = (
        en_nagari_class == "ambiguous"
        and not (pref_lang or persisted_pref)
        and sess_lang != "as"
    )
    ambiguous_req = (
        False
        if (unsupported_req or switch_lang)
        else (detect_ambiguous_language_request(user_text) or is_neutral_eastern_nagari_ambiguous)
    )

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
            "- If the pilgrim later asks in Hindi (Devanagari), Urdu (Urdu script), Punjabi (Gurmukhi), Assamese (অসমীয়া), Tamil (தமிழ்), or Telugu (తెలుగు) — or asks to switch language — respond seamlessly in that language and script."
            + parity_clause
        )
    strict_script_rules = {
        "en": "- Write ENTIRELY in natural English using Latin script. Do NOT output Devanagari, Urdu, Gurmukhi, Assamese, Tamil, or Telugu prose.",
        "hi": (
            "- Write ENTIRELY in natural Hindi using Devanagari script (हिन्दी).\n"
            "- STRICTLY FORBIDDEN: Do NOT use Hinglish (Romanized Hindi), Urdu, Punjabi, Assamese, Tamil, Telugu, English section headings (like 'Overview:', 'Timings:', 'Departure:', 'Note:', 'Day 1:'), English sentences, or English parenthetical translations like '(Battery Car)' or '(Clear sky)'."
        ),
        "ur": (
            "- Write ENTIRELY in natural Urdu using Urdu Perso-Arabic script (اردو).\n"
            "- STRICTLY FORBIDDEN: Do NOT use Roman Urdu, Hindi/Devanagari, Punjabi/Gurmukhi, Assamese, Tamil, Telugu, English section headings (like 'Overview:', 'Timings:', 'Departure:', 'Note:', 'Day 1:'), English sentences, or English parenthetical translations like '(Battery Car)' or '(Clear sky)'."
        ),
        "pa": (
            "- Write ENTIRELY in natural Punjabi using Gurmukhi script (ਪੰਜਾਬੀ).\n"
            "- STRICTLY FORBIDDEN: Do NOT use Roman Punjabi, Hindi/Devanagari, Urdu script, Assamese, Tamil, Telugu, English section headings (like 'Overview:', 'Timings:', 'Departure:', 'Note:', 'Day 1:'), English sentences, or English parenthetical translations like '(Battery Car)' or '(Clear sky)'."
        ),
        "as": (
            "- Write ENTIRELY in natural Assamese using Assamese script (অসমীয়া) including distinctive Assamese letters (ৰ, ৱ) where natural.\n"
            "- STRICTLY FORBIDDEN: Do NOT use Bengali vocabulary, Romanized Assamese, Hindi, Urdu, Punjabi, Tamil, Telugu, English section headings (like 'Overview:', 'Timings:', 'Departure:', 'Note:', 'Day 1:'), English sentences, or English parenthetical translations like '(Battery Car)' or '(Clear sky)'."
        ),
        "ta": (
            "- Write ENTIRELY in natural Tamil using Tamil script (தமிழ்).\n"
            "- STRICTLY FORBIDDEN: Do NOT use Thanglish (Romanized Tamil), Hindi, Urdu, Punjabi, Assamese, Telugu, English section headings (like 'Overview:', 'Timings:', 'Departure:', 'Note:', 'Day 1:'), English sentences, or English parenthetical translations like '(Battery Car)' or '(Clear sky)'."
        ),
        "te": (
            "- Write ENTIRELY in natural Telugu using Telugu script (తెలుగు).\n"
            "- STRICTLY FORBIDDEN: Do NOT use Tenglish (Romanized Telugu), Hindi, Urdu, Punjabi, Assamese, Tamil, English section headings (like 'Overview:', 'Timings:', 'Departure:', 'Note:', 'Day 1:'), English sentences, or English parenthetical translations like '(Battery Car)' or '(Clear sky)'."
        ),
    }
    return (
        f"\nSTRICT MULTILINGUAL RESPONSE POLICY:\n"
        f"- Target response language: {meta['name']} written in {meta['script']}.\n"
        f"{strict_script_rules.get(target, '')}\n"
        f"- Understand the pilgrim's actual question fully — DO NOT translate word-for-word or copy earlier turns' language.\n"
        f"- Even if earlier conversation turns or retrieved tool snippets/JSON values are in English or another language, synthesize 100% of headings, explanations, advisories, statuses, and summaries in {meta['name']} ({meta['script']}).\n"
        f"- Preserve ONLY exact technical identifiers unchanged when needed: URLs (maavaishnodevi.org, irctc.co.in), phone/helpline numbers, dates, train/flight numbers, official train/airline/hotel proper names, station/airport codes (SVDK, IXJ, DEL, SXR, NDLS, JAT), booking IDs, RFID, SMVDSB, IRCTC, °C/km/h/%/m units, and ₹ prices."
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
            if not any(q in clean for q in (
                "?", "कैसे", "कहाँ", "क्या", "کب", "کیسے", "کہاں", "ਕਿਵੇਂ", "ਕਿੱਥੇ", "ਕੀ",
                "কেনেকুৱা", "ক'ত", "কিমান", "কেতিয়া",
                "எப்படி", "எங்கே", "என்ன", "எப்போது",
                "ఎలా", "ఎక్కడ", "ఏమిటి", "ఎప్పుడు",
            )):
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
    "as": (
        "🙏 **জয় মাতা দি!** Yatra AI-লৈ আপোনাক আন্তৰিক স্বাগতম জনাইছোঁ। মই শ্ৰী মাতা বৈষ্ণো দেৱী যাত্ৰা আৰু জম্মু-কাশ্মীৰ ভ্ৰমণত আপোনাক সহায় কৰিবলৈ সাজু আছোঁ। "
        "আপুনি মোক **RFID যাত্ৰা পঞ্জীয়ন (পৰ্চি)**, হেলিকপ্টাৰ/বেটাৰী কাৰ সেৱা, কাটৰা আৰু ভৱনত থকাৰ ব্যৱস্থা, বতৰ, ট্ৰেইন/বাছ/ফ্লাইট বা সম্পূৰ্ণ ভ্ৰমণ সূচীৰ বিষয়ে সুধিব পাৰে।"
    ),
    "ta": (
        "🙏 **ஜெய் மாதா தி!** Yatra AI-க்கு உங்களை அன்புடன் வரவேற்கிறோம். ஸ்ரீ மாதா வைஷ்ணோ தேவி யாத்திரை மற்றும் ஜம்மு-காஷ்மீர் தரிசனத்திற்கு உங்களுக்கு உதவ நான் தயாராக உள்ளேன். "
        "நீங்கள் என்னிடம் **RFID யாத்திரை பதிவு (பர்சி)**, ஹெலிகாப்டர்/பேட்டரி கார் சேவை, கட்ரா மற்றும் பவன் தங்குமிடங்கள், வானிலை, ரயில்/பேருந்து/விமானம் அல்லது முழுமையான பயணத் திட்டம் குறித்து கேட்கலாம்."
    ),
    "te": (
        "🙏 **జై మాతా ది!** Yatra AI కి మీకు సాదర స్వాగతం. శ్రీ మాతా వైష్ణో దేవి యాత్ర మరియు జమ్మూ-కశ్మీర్ దర్శనంలో మీకు సహాయం చేయడానికి నేను సిద్ధంగా ఉన్నాను. "
        "మీరు నన్ను **RFID యాత్ర నమోదు (పర్చి)**, హెలికాప్టర్/బ్యాటరీ కారు సేవలు, కట్రా మరియు భవన్ వసతి, వాతావరణం, రైలు/బస్సు/విమాన వివరాలు లేదా పూర్తి యాత్ర ప్రణాళిక గురించి అడగవచ్చు."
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
    "as": (
        "🙏 **জয় মাতা দি!** আপোনাক অশেষ ধন্যবাদ আৰু স্বাগতম। মাতা ৰাণীৰ কৃপাত আপোনাৰ পবিত্ৰ যাত্ৰা সুখদায়ক আৰু মংগলময় হওক। "
        "যাত্ৰা পঞ্জীয়ন, বতৰ, থকাৰ ব্যৱস্থা বা ভ্ৰমণৰ যিকোনো সহায়ৰ বাবে যেতিয়াই বিচাৰে সুধিব পাৰে।"
    ),
    "ta": (
        "🙏 **ஜெய் மாதா தி!** மிக்க நன்றி மற்றும் நல்வரவு! அன்னையின் அருளால் உங்கள் புனித யாத்திரை பாதுகாப்பாகவும் இனிமையாகவும் அமைய வாழ்த்துகிறேன். "
        "யாத்திரை பதிவு, வானிலை, தங்குமிடம் அல்லது பயண விவரங்களுக்கு எப்போது வேண்டுமானாலும் என்னிடம் கேட்கலாம்."
    ),
    "te": (
        "🙏 **జై మాతా ది!** మీకు హృదయపూర్వక ధన్యవాదాలు మరియు స్వాగతం. మాతా రాణి ఆశీస్సులతో మీ పుణ్యయాత్ర సుఖమయంగా మరియు శుభప్రదంగా జరగాలని కోరుకుంటున్నాను. "
        "యాత్ర నమోదు, వాతావరణం, వసతి లేదా ప్రయాణ సమాచారం కోసం ఎప్పుడైనా నన్ను అడగవచ్చు."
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
    "as": (
        "🙏 **জয় মাতা দি!** শ্ৰী মাতা বৈষ্ণো দেৱী যাত্ৰাৰ বাবে মই আপোনাক তলৰ সেৱাসমূহত সহায় কৰিব পাৰোঁ:\n\n"
        "- 🎫 **RFID যাত্ৰা পঞ্জীয়ন:** maavaishnodevi.org আৰু কাটৰা কাউণ্টাৰত বাধ্যতামূলক RFID পৰ্চিৰ নিয়ম।\n"
        "- 🚁 **হেলিকপ্টাৰ আৰু বেটাৰী কাৰ:** কাটৰা–সাঞ্ঝীছত হেলিকপ্টাৰ আৰু অৰ্ধকুৱাঁৰী–ভৱন বেটাৰী কাৰৰ তথ্য।\n"
        "- 🏨 **থকাৰ ব্যৱস্থা:** শ্ৰাইন ব'ৰ্ড ভৱন (নিহাৰিকা, ত্ৰিকুটা ভৱন আদি) আৰু কাটৰাৰ পঞ্জীয়নভুক্ত হোটেল।\n"
        "- 🚆 **যাতায়ত আৰু বতৰ:** ট্ৰেইন, বাছ, ফ্লাইটৰ বিকল্প আৰু কাটৰা–ভৱনৰ বতৰৰ পূৰ্বানুমান।\n"
        "- 🏔️ **দৰ্শনীয় স্থান আৰু সূচী:** জম্মু-কাশ্মীৰৰ ৪৩+ দৰ্শনীয় স্থান আৰু দিন অনুসাৰে যাত্ৰা সূচী।"
    ),
    "ta": (
        "🙏 **ஜெய் மாதா தி!** ஸ்ரீ மாதா வைஷ்ணோ தேவி யாத்திரைக்கு நான் உதவக்கூடிய முக்கிய சேவைகள்:\n\n"
        "- 🎫 **RFID யாத்திரை பதிவு:** maavaishnodevi.org மற்றும் கட்ரா கவுண்டரில் கட்டாய RFID பர்சி விதிமுறைகள்.\n"
        "- 🚁 **ஹெலிகாப்டர் & பேட்டரி கார்:** கட்ரா–சஞ்சிச்சத் ஹெலிகாப்டர் மற்றும் அர்த்குவாரி–பவன் பேட்டரி கார் வழிகாட்டுதல்.\n"
        "- 🏨 **தங்கும் வசதி:** ஷிரைன் போர்டு பவன்கள் (நிஹாரிகா, திரிகூட பவன் முதலியன) மற்றும் கட்ரா ஹோட்டல்கள்.\n"
        "- 🚆 **போக்குவரத்து & வானிலை:** ரயில், பேருந்து, விமான அட்டவணை மற்றும் கட்ரா–பவன் நேரடி வானிலை.\n"
        "- 🏔️ **சுற்றுலா தலங்கள் & பயணத் திட்டம்:** ஜம்மு-காஷ்மீரின் 43+ தலங்கள் மற்றும் நாள் வாரியான யாத்திரை திட்டம்."
    ),
    "te": (
        "🙏 **జై మాతా ది!** శ్రీ మాతా వైష్ణో దేవి యాత్ర కోసం నేను ఈ క్రింది సేవల్లో మీకు సహాయం చేయగలను:\n\n"
        "- 🎫 **RFID యాత్ర నమోదు:** maavaishnodevi.org మరియు కట్రా కౌంటర్‌లో తప్పనిసరి RFID పర్చి విధానం.\n"
        "- 🚁 **హెలికాప్టర్ & బ్యాటరీ కారు:** కట్రా–సాంజీఛత్ హెలికాప్టర్ మరియు అర్ధకువారీ–భవన్ బ్యాటరీ కారు వివరాలు.\n"
        "- 🏨 **వసతి ఏర్పాట్లు:** ష్రైన్ బోర్డు భవన్లు (నిహారిక, త్రికూట భవన్ మొదలైనవి) మరియు కట్రా హోటళ్లు.\n"
        "- 🚆 **ప్రయాణం & వాతావరణం:** రైలు, బస్సు, విమాన సమాచారం మరియు కట్రా–భవన్ తాజా వాతావరణం.\n"
        "- 🏔️ **దర్శనీయ స్థలాలు & ప్రణాళిక:** జమ్మూ-కశ్మీర్ లోని 43+ ప్రదేశాల సమాచారం మరియు రోజువారీ యాత్ర ప్రణాళిక."
    ),
}


def get_localized_greeting(lang: str) -> str:
    return _LOCALIZED_GREETINGS.get(lang, _LOCALIZED_GREETINGS["en"])


def get_localized_acknowledgment(lang: str) -> str:
    return _LOCALIZED_ACKS.get(lang, _LOCALIZED_ACKS["en"])


def get_localized_help(lang: str) -> str:
    return _LOCALIZED_HELP.get(lang, _LOCALIZED_HELP["en"])


_TOPIC_RULES = (
    ("registration", re.compile(r"rfid|parchi|registr|panch|yatra\s*slip|पंजीकरण|पर्ची|रजिस्ट्रेशन|رجسٹریشن|پرچی|رਜਿਸਟ੍ਰੇਸ਼ਨ|ਪਰਚੀ|পঞ্জীয়ন|পৰ্চি|பதிவு|பர்சி|నమోదు|పర్చి", re.I)),
    ("helicopter", re.compile(r"helicopt|sanjichhat|chopper|हेलीकॉप्टर|हेलिकॉप्टर|सांझीछत|ہیلی\s*کاپٹر|ہیلیکاپٹر|سانجھی\s*چھت|ਹੈਲੀਕਾਪਟਰ|ਸਾਂਝੀਛੱਤ|হেলিকপ্টাৰ|সাঞ্ঝীছত|ஹெலிகாப்டர்|சஞ்சிச்சத்|హెలికాప్టర్|సాంజీఛత్", re.I)),
    ("battery_accessibility", re.compile(r"battery|palki|pony|wheelchair|senior|accessib|ropeway|बैटरी|पालकी|घोड़ा|रोपवे|बुजुर्ग|दिव्यांग|بیٹری|پالکی|گھوڑا|بزرگ|معذور|ਬੈਟਰੀ|ਪਾਲਕੀ|ਘੋੜਾ|ਬਜ਼ੁਰਗ|বেটাৰী|পাল্কী|ঘোঁৰা|ৰোপৱে|জ্যেষ্ঠ|பேட்டரி|பல்லக்கு|ரோப்வே|மூத்த|బ్యాటరీ|పల్లకి|రోప్‌వే|వృద్ధులు", re.I)),
    ("accommodation", re.compile(r"hotel|bhawan|bhavan|room|stay|dorm|niharika|trikuta|होटल|भवन|कमरा|ठहर|रुकने|निहारिका|ہوٹل|بھون|کمرہ|رہائش|قیام|نہاریکا|ਹੋਟਲ|ਭਵਨ|ਕਮਰਾ|ਠਹਿਰਨ|ਨਿਹਾਰਿਕਾ|হোটেল|ভৱন|কোঠা|থকা|নিহাৰিকা|ஹோட்டல்|பவன்|அறை|தங்கும்|விடுதி|நிஹாரிகா|హోటల్|భవన్|గది|వసతి|నిహారిక", re.I)),
    ("sightseeing", re.compile(r"sightseeing|place|temple|visit|jammu|kashmir|dal\s*lake|gulmarg|pahalgam|bhairon|shiv\s*khori|दर्शनीय|घूमने|मंदिर|जम्मू|कश्मीर|भैरों|سیاحت|مندر|جموں|کشمیر|بھیروں|ਘੁੰਮਣ|ਮੰਦਰ|ਜੰਮੂ|ਕਸ਼ਮੀਰ|ਭੈਰੋਂ|দৰ্শনীয়|মন্দিৰ|জম্মু|কাশ্মীৰ|ভৈৰৱ|சுற்றுலா|கோவில்|ஜம்மு|காஷ்மீர்|பைரவர்|దర్శనీయ|ఆలయం|జమ్మూ|కశ్మీర్|భైరవ", re.I)),
    ("itinerary", re.compile(r"itinerar|schedule|day\s*wise|plan\s*my|यात्रा\s*योजना|कार्यक्रम|दिन\s*का|سفری\s*پروگرام|منصوبہ|دن\s*کا|ਯਾਤਰਾ\s*ਪ੍ਰੋਗਰਾਮ|ਯੋਜਨਾ|ਦਿਨ\s*ਦਾ|ভ্ৰমণ\s*সূচী|পৰিকল্পনা|பயணத்\s*திட்டம்|திட்டம்|యాత్ర\s*ప్రణాళిక|ప్రణాళిక", re.I)),
    ("transport", re.compile(r"train|flight|bus|airport|railway|irctc|svdk|ixj|ट्रेन|रेल|फ्लाइट|हवाई|बस|स्टेशन|ٹرین|ریل|پرواز|فلائٹ|بس|اسٹیشن|ਟ੍ਰੇਨ|ਰੇਲ|ਫਲਾਈਟ|ਹਵਾਈ|ਬੱਸ|ਸਟੇਸ਼ਨ|ট্ৰেইন|ৰেল|ফ্লাইট|বাছ|ষ্টেচন|ரயில்|விமானம்|பேருந்து|நிலையம்|రైలు|విమానం|బస్సు|స్టేషన్", re.I)),
    ("booking", re.compile(r"book|booking|ticket|reserve|बुक|बुकिंग|टिकट|आरक्षण|بکنگ|بک|ٹکٹ|ਬੁਕਿੰਗ|ਬੁੱਕ|ਟਿਕਟ|বুকিং|টিকট|முன்பதிவு|டிக்கெட்|బుకింగ్|టికెట్", re.I)),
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
        "as": (
            "🙏 **জয় মাতা দি! বৈষ্ণো দেৱী RFID যাত্ৰা পঞ্জীয়ন (পৰ্চি) নিৰ্দেশনা:**\n\n"
            "১. **অনলাইন পঞ্জীয়ন:** আপুনি চৰকাৰী ৱেবছাইট **maavaishnodevi.org** ত আগতীয়াকৈ পঞ্জীয়ন কৰিব পাৰে।\n"
            "২. **অফলাইন কাউণ্টাৰ:** কাটৰাৰ মূল পঞ্জীয়ন কেন্দ্ৰ বা নিহাৰিকা কমপ্লেক্সৰ পৰা বিনামূলীয়াকৈ **RFID যাত্ৰা কাৰ্ড** লাভ কৰিব পাৰি।\n"
            "৩. **প্ৰয়োজনীয় নথিপত্ৰ:** মূল ফটো পৰিচয়পত্ৰ (আধাৰ কাৰ্ড, পাছপ'ৰ্ট, ভোটাৰ ID বা ড্ৰাইভিং লাইচেন্স) লগত ৰখা বাধ্যতামূলক।\n"
            "৪. **চেকপ'ষ্ট নিয়ম:** বাণগংগা চেকপ'ষ্ট পাৰ হোৱাৰ আগতে প্ৰতিজন যাত্ৰীৰ হাতত RFID কাৰ্ড থকাটো বাধ্যতামূলক।"
        ),
        "ta": (
            "🙏 **ஜெய் மாதா தி! வைஷ்ணோ தேவி RFID யாத்திரை பதிவு (பர்சி) வழிகாட்டுதல்:**\n\n"
            "1. **ஆன்லைன் பதிவு:** அதிகாரப்பூர்வ இணையதளமான **maavaishnodevi.org** மூலம் முன்கூட்டியே பதிவு செய்யலாம்.\n"
            "2. **நேரடி கவுண்டர்:** கட்ரா முதன்மை பதிவு மையம் / நிஹாரிகா வளாகத்தில் இலவச **RFID யாத்திரை அட்டை** பெறலாம்.\n"
            "3. **தேவையான ஆவணம்:** அசல் புகைப்பட அடையாள அட்டை (ஆதார், பாஸ்போர்ட், வாக்காளர் ID அல்லது ஓட்டுநர் உரிமம்) கட்டாயம்.\n"
            "4. **சோதனைச் சாவடி விதி:** பாங்கங்கா சோதனைச் சாவடியைக் கடப்பதற்கு முன் ஒவ்வொரு யாத்திரிகருக்கும் RFID அட்டை அவசியம்."
        ),
        "te": (
            "🙏 **జై మాతా ది! వైష్ణో దేవి RFID యాత్ర నమోదు (పర్చి) మార్గదర్శకాలు:**\n\n"
            "1. **ఆన్‌లైన్ నమోదు:** అధికారిక వెబ్‌సైట్ **maavaishnodevi.org** ద్వారా ముందుగానే నమోదు చేసుకోవచ్చు.\n"
            "2. **కౌంటర్ నమోదు:** కట్రా ప్రధాన నమోదు కేంద్రం / నిహారిక కాంప్లెక్స్ వద్ద ఉచిత **RFID యాత్ర కార్డు** పొందవచ్చు.\n"
            "3. **అవసరమైన గుర్తింపు పత్రం:** అసలు ఫోటో ID (ఆధార్, పాస్‌పోర్ట్, ఓటర్ ID లేదా డ్రైవింగ్ లైసెన్స్) వెంట ఉంచుకోవడం తప్పనిసరి.\n"
            "4. **చెక్‌పోస్ట్ నియమం:** బాణగంగా చెక్‌పోస్ట్ దాటే ముందు ప్రతి యాత్రికుని వద్ద RFID కార్డు తప్పనిసరిగా ఉండాలి."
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
        "as": (
            "🙏 **জয় মাতা দি! কাটৰা–সাঞ্ঝীছত হেলিকপ্টাৰ সেৱাৰ তথ্য:**\n\n"
            "- **পথ আৰু সময়:** কাটৰা হেলিপেডৰ পৰা সাঞ্ঝীছত (প্ৰায় ৮ মিনিটৰ উৰণ), তাৰ পাছত ভৱনলৈ ~২.৫ কিমি খোজকাঢ়ি বা পাল্কী/ঘোঁৰা পথ।\n"
            "- **আনুমানিক ভাড়া:** প্ৰায় **₹2,100 প্ৰতিজন (এমুখীয়া)** (সৰ্বশেষ চৰকাৰী দৰ আৰু আসনৰ তথ্য কেৱল **maavaishnodevi.org** ত চাওক)।\n"
            "- **বুকিং নিয়ম:** চৰকাৰী হেলিকপ্টাৰ টিকট কেৱল **maavaishnodevi.org** ৰ জৰিয়তেহে বুক হয় আৰু বতৰৰ ওপৰত নিৰ্ভৰশীল।"
        ),
        "ta": (
            "🙏 **ஜெய் மாதா தி! கட்ரா–சஞ்சிச்சத் ஹெலிகாப்டர் சேவை விவரங்கள்:**\n\n"
            "- **வழித்தடம் & நேரம்:** கட்ரா ஹெலிபேடில் இருந்து சஞ்சிச்சத் (சுமார் 8 நிமிடப் பயணம்), அதன்பின் பவன் வரை சுமார் 2.5 கி.மீ நடை அல்லது பல்லக்கு/குதிரை வழி.\n"
            "- **தோராயமான கட்டணம்:** ஒருவருக்கு சுமார் **₹2,100 (ஒருவழி)** (சமீபத்திய அதிகாரப்பூர்வ கட்டணம் மற்றும் இருக்கை விவரங்களை **maavaishnodevi.org** தளத்தில் சரிபார்க்கவும்).\n"
            "- **முன்பதிவு விதி:** அதிகாரப்பூர்வ ஹெலிகாப்டர் டிக்கெட்டுகள் **maavaishnodevi.org** வழியாக மட்டுமே வழங்கப்படுகின்றன; வானிலையைப் பொறுத்து இயக்கப்படும்."
        ),
        "te": (
            "🙏 **జై మాతా ది! కట్రా–సాంజీఛత్ హెలికాప్టర్ సేవ సమాచారం:**\n\n"
            "- **మార్గం & సమయం:** కట్రా హెలిప్యాడ్ నుండి సాంజీఛత్ వరకు (సుమారు 8 నిమిషాల ప్రయాణం), ఆపై భవన్ వరకు సుమారు 2.5 కి.మీ నడక లేదా పల్లకి/గుర్రం మార్గం.\n"
            "- **సూచనాత్మక ఛార్జీ:** ఒక్కొక్కరికి సుమారు **₹2,100 (ఒక వైపు)** (తాజా అధికారిక ధరలు మరియు సీట్ల కోసం కేవలం **maavaishnodevi.org** చూడండి).\n"
            "- **బుకింగ్ నియమం:** అధికారిక హెలికాప్టర్ టికెట్లు కేవలం **maavaishnodevi.org** ద్వారా మాత్రమే అందుబాటులో ఉంటాయి మరియు వాతావరణంపై ఆధారపడతాయి."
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
        "as": (
            "🙏 **জয় মাতা দি! বেটাৰী কাৰ আৰু সুগম যাত্ৰা (জ্যেষ্ঠ নাগৰিক/দিব্যাংগ) তথ্য:**\n\n"
            "- **বেটাৰী কাৰ পথ:** অৰ্ধকুৱাঁৰীৰ পৰা ভৱন (প্ৰায় ২৫ মিনিট), জ্যেষ্ঠ নাগৰিক, দিব্যাংগ ভক্ত আৰু চিকিৎসাৰ প্ৰয়োজন থকাসকলক অগ্ৰাধিকাৰ দিয়া হয়।\n"
            "- **আনুমানিক চৰকাৰী মাচুল:** প্ৰায় **₹354 প্ৰতিজন** (সঠিক সূচী আৰু বুকিং **maavaishnodevi.org** বা অৰ্ধকুৱাঁৰী কাউণ্টাৰত)।\n"
            "- **অন্যান্য বিকল্প:** তাৰাকোট মাৰ্গ (কম ঢালৰ পৰিষ্কাৰ খোজকাঢ়া পথ), পঞ্জীয়নভুক্ত **পাল্কী, পিঠু, ঘোঁৰা** আৰু ভৱন–ভৈৰৱৰ মাজত **ৰোপৱে** উপলব্ধ।"
        ),
        "ta": (
            "🙏 **ஜெய் மாதா தி! பேட்டரி கார் & எளிதான யாத்திரை (மூத்த குடிமக்கள்/மாற்றுத்திறனாளிகள்):**\n\n"
            "- **பேட்டரி கார் வழித்தடம்:** அர்த்குவாரியில் இருந்து பவன் வரை (சுமார் 25 நிமிடங்கள்); மூத்த குடிமக்கள், மாற்றுத்திறனாளிகள் மற்றும் மருத்துவத் தேவை உள்ளவர்களுக்கு முன்னுரிமை.\n"
            "- **அதிகாரப்பூர்வ கட்டண வழிகாட்டி:** ஒருவருக்கு சுமார் **₹354** (**maavaishnodevi.org** அல்லது கவுண்டரில் சரிபார்க்கவும்).\n"
            "- **மற்ற வசதிகள்:** தாராகோட் மார்க் (சமமான நடைபாதை), பதிவுசெய்யப்பட்ட **பல்லக்கு, பித்து, குதிரை** மற்றும் பவன்–பைரவர் இடையே **ரோப்வே** சேவை உள்ளது."
        ),
        "te": (
            "🙏 **జై మాతా ది! బ్యాటరీ కారు & సుగమ యాత్ర (వృద్ధులు/దివ్యాంగుల) వివరాలు:**\n\n"
            "- **బ్యాటరీ కారు మార్గం:** అర్ధకువారీ నుండి భవన్ వరకు (సుమారు 25 నిమిషాలు); వృద్ధులు, దివ్యాంగులు మరియు వైద్య అవసరం ఉన్న యాత్రికులకు ప్రాధాన్యత ఉంటుంది.\n"
            "- **అధికారిక ఛార్జీ సూచన:** ఒక్కొక్కరికి సుమారు **₹354** (సమయాలు మరియు నమోదు కోసం **maavaishnodevi.org** చూడండి).\n"
            "- **ఇతర సదుపాయాలు:** తారాకోట్ మార్గ్ (సులువైన నడక మార్గం), నమోదైన **పల్లకి, పిఠూ, గుర్రం** మరియు భవన్–భైరవ మందిరాల మధ్య **రోప్‌వే** సేవ అందుబాటులో ఉంది."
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
        "as": (
            "🙏 **জয় মাতা দি! কাটৰা আৰু ভৱনত থকাৰ প্ৰধান ব্যৱস্থাসমূহ:**\n\n"
            "- **শ্ৰাইন ব'ৰ্ড ভৱন (SMVDSB):** কাটৰাত **নিহাৰিকা কমপ্লেক্স**, **ত্ৰিকুটা ভৱন**, **বৈষ্ণৱী ধাম** আৰু ভৱন/অৰ্ধকুৱাঁৰীৰ কোঠা (চৰকাৰী বুকিং **maavaishnodevi.org** ত)।\n"
            "- **কাটৰাৰ পঞ্জীয়নভুক্ত হোটেল:** হোটেল এছিয়া বৈষ্ণো দেৱী, দ্য হোৱাইট হোটেল কাটৰা, হোটেল দ্য বৈষ্ণৱী আদি (সম্পূৰ্ণ নিৰামিষ পৰিৱেশ)।\n"
            "- অধিক তথ্যৰ বাবে **আবাস আৰু ভৱন শাখা** চাওক অথবা আপোনাৰ তাৰিখ আৰু যাত্ৰীৰ সংখ্যা জনাওক।"
        ),
        "ta": (
            "🙏 **ஜெய் மாதா தி! கட்ரா மற்றும் பவனில் தங்கும் முக்கிய வசதிகள்:**\n\n"
            "- **ஷிரைன் போர்டு பவன்கள் (SMVDSB):** கட்ராவில் **நிஹாரிகா வளாகம்**, **திரிகூட பவன்**, **வைஷ்ணவி தாம்** மற்றும் பவன்/அர்த்குவாரி அறைகள் (அதிகாரப்பூர்வ முன்பதிவு **maavaishnodevi.org**).\n"
            "- **கட்ரா பதிவுபெற்ற விடுதிகள்:** ஹோட்டல் ஏசியா வைஷ்ணோ தேவி, தி வைட் ஹோட்டல் கட்ரா, ஹோட்டல் தி வைஷ்ணவி முதலியன (தூய சைவ சூழல்).\n"
            "- மேலும் விவரங்களுக்கு **தங்குமிடப் பிரிவைப்** பார்க்கவும் அல்லது உங்கள் பயணத் தேதியையும் நபர்களின் எண்ணிக்கையையும் கூறவும்."
        ),
        "te": (
            "🙏 **జై మాతా ది! కట్రా మరియు భవన్‌లో ప్రధాన వసతి ఎంపికలు:**\n\n"
            "- **ష్రైన్ బోర్డు భవన్లు (SMVDSB):** కట్రాలో **నిహారిక కాంప్లెక్స్**, **త్రికూట భవన్**, **వైష్ణవీ ధామ్** మరియు భవన్/అర్ధకువారీ గదులు (అధికారిక బుకింగ్ **maavaishnodevi.org** లో).\n"
            "- **కట్రా హోటళ్లు:** హోటల్ ఏషియా వైష్ణో దేవి, ది వైట్ హోటల్ కట్రా, హోటల్ ది వైష్ణవి మొదలైనవి (పూర్తి శాకాహార వాతావరణం).\n"
            "- మరిన్ని వివరాల కోసం **వసతి విభాగాన్ని** చూడండి లేదా మీ తేదీలు మరియు యాత్రికుల సంఖ్యను తెలియజేండి."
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
        "as": (
            "🙏 **জয় মাতা দি! জম্মু আৰু কাশ্মীৰৰ প্ৰধান পবিত্ৰ আৰু দৰ্শনীয় স্থানসমূহ:**\n\n"
            "- **বৈষ্ণো দেৱী আৰু কাটৰা:** মাতা বৈষ্ণো দেৱী ভৱন, ভৈৰৱনাথ মন্দিৰ, অৰ্ধকুৱাঁৰী, বাণগংগা, শিৱ খোৰী, বাবা ধনসৰ, ঝজ্জাৰ কোটলী।\n"
            "- **জম্মু অঞ্চল:** ৰঘুনাথ মন্দিৰ, বাহু দুৰ্গ, অমৰ মহল, মানসৰ হ্ৰদ, পাটনীটপ, ছানাছৰ।\n"
            "- **কাশ্মীৰ অঞ্চল:** ডাল হ্ৰদ, শংকৰাচাৰ্য মন্দিৰ, গুলমৰ্গ, পহলগাম, সোণামৰ্গ, ক্ষীৰ ভৱানী, মাৰ্তণ্ড সূৰ্য মন্দিৰ।\n"
            "আপুনি **দৰ্শনীয় স্থান শাখাত** আটাইবোৰ ৪৩ টা স্থানৰ ফটো আৰু বিৱৰণ চাব পাৰে!"
        ),
        "ta": (
            "🙏 **ஜெய் மாதா தி! ஜம்மு மற்றும் காஷ்மீரின் முக்கிய புனித மற்றும் சுற்றுலாத் தலங்கள்:**\n\n"
            "- **வைஷ்ணோ தேவி & கட்ரா:** மாதா வைஷ்ணோ தேவி பவன், பைரவநாதர் கோவில், அர்த்குவாரி, பாங்கங்கா, சிவ கோரி, பாபா தன்சார், ஜஜ்ஜர் கோட்லி.\n"
            "- **ஜம்மு பகுதி:** ரகுநாத் கோவில், பாஹு கோட்டை, அமர் மஹால், மானசர் ஏரி, பட்னிடாப், சனாசர்.\n"
            "- **காஷ்மீர் பகுதி:** தால் ஏரி, சங்கராச்சாரியார் கோவில், குல்மார்க், பஹல்காம், சோன்மார்க், கீர் பவானி, மார்த்தாண்ட சூரிய கோவில்.\n"
            "நீங்கள் **சுற்றுலாத் தலங்கள் பிரிவில்** அனைத்து 43 இடங்களின் படங்களையும் விவரங்களையும் பார்க்கலாம்!"
        ),
        "te": (
            "🙏 **జై మాతా ది! జమ్మూ మరియు కశ్మీర్‌లోని ముఖ్య పుణ్య మరియు దర్శనీయ క్షేత్రాలు:**\n\n"
            "- **వైష్ణో దేవి & కట్రా:** మాతా వైష్ణో దేవి భవన్, భైరవనాథ్ ఆలయం, అర్ధకువారీ, బాణగంగా, శివ ఖోరీ, బాబా ధన్‌సార్, ఝజ్జర్ కోట్లీ.\n"
            "- **జమ్మూ ప్రాంతం:** రఘునాథ్ ఆలయం, బాహు కోట, అమర్ మహల్, మానసర్ సరస్సు, పట్నీటాప్, సనాసర్.\n"
            "- **కశ్మీర్ ప్రాంతం:** దాల్ సరస్సు, శంకరాచార్య ఆలయం, గుల్‌మార్గ్, పహల్గామ్, సోన్‌మార్గ్, ఖీర్ భవానీ, మార్తాండ సూర్య దేవాలయం.\n"
            "మీరు **దర్శనీయ స్థలాలు విభాగంలో** మొత్తం 43 ప్రదేశాల ఫోటోలు మరియు వివరాలను చూడవచ్చు!"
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
        "as": (
            "🙏 **জয় মাতা দি! আপোনাৰ বাবে উপযুক্ত বৈষ্ণো দেৱী যাত্ৰা সূচী তৈয়াৰ কৰিবলৈ অনুগ্ৰহ কৰি জনাওক:**\n\n"
            "- আপুনি কোন **চহৰৰ** পৰা যাত্ৰা আৰম্ভ কৰিব (যেনে দিল্লী, চণ্ডীগড়, জয়পুৰ)?\n"
            "- কিমান **দিনৰ** ভ্ৰমণ আৰু কিমানজন **যাত্ৰী** থাকিব?\n"
            "- আপোনাৰ পছন্দৰ যাত্ৰা পদ্ধতি কি (**খোজকাঢ়ি / বেটাৰী কাৰ / হেলিকপ্টাৰ**)?\n\n"
            "এই তথ্যসমূহ পালেই মই আপোনাৰ বাবে দিন অনুসাৰে সম্পূৰ্ণ সূচী সাজু কৰি দিম।"
        ),
        "ta": (
            "🙏 **ஜெய் மாதா தி! உங்களுக்கான வைஷ்ணோ தேவி பயணத் திட்டத்தை உருவாக்க தயவுசெய்து தெரிவிக்கவும்:**\n\n"
            "- எந்த **நகரத்தில்** இருந்து பயணத்தைத் தொடங்குகிறீர்கள் (எ.கா. டெல்லி, சண்டிகர், ஜெய்ப்பூர்)?\n"
            "- எத்தனை **நாட்கள்** பயணம் மற்றும் எத்தனை **யாத்திரிகர்கள்**?\n"
            "- உங்கள் விருப்பமான பயண முறை எது (**நடைபயணம் / பேட்டரி கார் / ஹெலிகாப்டர்**)?\n\n"
            "விவரங்கள் கிடைத்ததும் உங்களுக்கான நாள் வாரியான திட்டத்தைத் தயார் செய்கிறேன்."
        ),
        "te": (
            "🙏 **జై మాతా ది! మీ కోసం సమగ్ర వైష్ణో దేవి యాత్ర ప్రణాళిక రూపొందించడానికి దయచేసి తెలియజేయండి:**\n\n"
            "- మీరు ఏ **నగరం** నుండి ప్రయాణం ప్రారంభిస్తున్నారు (ఉదా. ఢిల్లీ, చండీగఢ్, జైపూర్)?\n"
            "- ఎన్ని **రోజుల** యాత్ర మరియు ఎంత మంది **యాత్రికులు**?\n"
            "- మీకు ఇష్టమైన మార్గం ఏది (**నడక / బ్యాటరీ కారు / హెలికాప్టర్**)?\n\n"
            "ఈ వివరాలు చెప్పిన వెంటనే మీ కోసం రోజువారీ పూర్తి ప్రణాళికను సిద్ధం చేస్తాను."
        ),
    },
    "transport": {
        "hi": (
            "🙏 **जय माता दी! कटरा व वैष्णो देवी यात्रा के प्रमुख परिवहन विकल्प:**\n\n"
            "- **रेल मार्ग (SVDK):** दिल्ली, चंडीगढ़, अमृतसर आदि से **Vande Bharat Express (22439/22440)** व **Shri Shakti Express (22461/22462)** सीधे श्री माता वैष्णो देवी कटरा (SVDK) जाती हैं (**irctc.co.in** पर बुकिंग)।\n"
            "- **हवाई मार्ग (IXJ):** निकटतम हवाई अड्डा **जम्मू (IXJ)** है (~50 किमी दूर), जहाँ से कटरा के लिए टैक्सी व बस आसानी से मिलती हैं।\n"
            "- **सड़क/बस मार्ग:** दिल्ली, चंडीगढ़, जम्मू व अमृतसर से JKRTC, HRTC व डीलक्स बसें कटरा बस स्टैंड तक चलती हैं।\n"
            "कृपया अपना प्रस्थान शहर बताएं ताकि मैं सटीक समय व विकल्प दिखा सकूँ।"
        ),
        "ur": (
            "🙏 **جے ماتا دی! کٹرا اور ویشنو دیوی یاترا کے لیے اہم سفری ذرائع:**\n\n"
            "- **ریل سفر (SVDK):** نئی دہلی اور دیگر بڑے شہروں سے **Vande Bharat Express (22439/22440)** اور **Shri Shakti Express (22461/22462)** براہ راست کٹرا (SVDK) جاتی ہیں (**irctc.co.in** پر بکنگ)۔\n"
            "- **ہوائی سفر (IXJ):** قریب ترین ایئرپورٹ **جموں (IXJ)** ہے (~50 کلومیٹر)، جہاں سے کٹرا کے لیے ٹیکسی اور بس دستیاب ہیں۔\n"
            "- **بس سفر:** دہلی، جموں، چنڈی گڑھ اور امرتسر سے JKRTC اور HRTC بسیں کٹرا تک چلتی ہیں۔\n"
            "براہ کرم اپنی روانگی کا شہر بتائیں تاکہ میں موزوں ٹرین، پرواز یا بس کے اوقات بتا سکوں۔"
        ),
        "pa": (
            "🙏 **ਜੈ ਮਾਤਾ ਦੀ! ਕਟਰਾ ਅਤੇ ਵੈਸ਼ਨੋ ਦੇਵੀ ਯਾਤਰਾ ਲਈ ਪ੍ਰਮੁੱਖ ਆਵਾਜਾਈ ਵਿਕਲਪ:**\n\n"
            "- **ਰੇਲ ਸਫ਼ਰ (SVDK):** ਨਵੀਂ ਦਿੱਲੀ ਅਤੇ ਹੋਰ ਸ਼ਹਿਰਾਂ ਤੋਂ **Vande Bharat Express (22439/22440)** ਅਤੇ **Shri Shakti Express (22461/22462)** ਸਿੱਧੀਆਂ ਕਟਰਾ (SVDK) ਜਾਂਦੀਆਂ ਹਨ (**irctc.co.in** 'ਤੇ ਬੁਕਿੰਗ)।\n"
            "- **ਹਵਾਈ ਸਫ਼ਰ (IXJ):** ਸਭ ਤੋਂ ਨੇੜਲਾ ਹਵਾਈ ਅੱਡਾ **ਜੰਮੂ (IXJ)** ਹੈ (~50 ਕਿਲੋਮੀਟਰ), ਜਿੱਥੋਂ ਕਟਰਾ ਲਈ ਟੈਕਸੀ ਅਤੇ ਬੱਸ ਮਿਲਦੀਆਂ ਹਨ।\n"
            "- **ਬੱਸ ਸਫ਼ਰ:** ਦਿੱਲੀ, ਜੰਮੂ, ਚੰਡੀਗੜ੍ਹ ਅਤੇ ਅੰਮ੍ਰਿਤਸਰ ਤੋਂ JKRTC ਅਤੇ HRTC ਬੱਸਾਂ ਕਟਰਾ ਤੱਕ ਚੱਲਦੀਆਂ ਹਨ।\n"
            "ਕਿਰਪਾ ਕਰਕੇ ਆਪਣਾ ਰਵਾਨਗੀ ਸ਼ਹਿਰ ਦੱਸੋ ਤਾਂ ਜੋ ਮੈਂ ਸਹੀ ਸਮਾਂ ਅਤੇ ਵਿਕਲਪ ਦਿਖਾ ਸਕਾਂ।"
        ),
        "as": (
            "🙏 **জয় মাতা দি! কাটৰা আৰু বৈষ্ণো দেৱী যাত্ৰাৰ বাবে প্ৰধান যাতায়ত ব্যৱস্থা:**\n\n"
            "- **ৰেলপথ (SVDK):** নতুন দিল্লী আদি চহৰৰ পৰা **Vande Bharat Express (22439/22440)** আৰু **Shri Shakti Express (22461/22462)** পোনপটীয়াকৈ কাটৰা (SVDK) লৈ যায় (**irctc.co.in** ত বুকিং)।\n"
            "- **বিমানপথ (IXJ):** আটাইতকৈ ওচৰৰ বিমানবন্দৰ হৈছে **জম্মু (IXJ)** (~৫০ কিমি), য'ৰ পৰা কাটৰালৈ টেক্সি আৰু বাছ সহজলভ্য।\n"
            "- **বাছপথ:** দিল্লী, চণ্ডীগড়, জম্মু আৰু অমৃতসৰৰ পৰা JKRTC, HRTC আৰু ডিলাক্স বাছ কাটৰা বাছ আস্থানলৈ চলে।\n"
            "অনুগ্ৰহ কৰি আপোনাৰ যাত্ৰা আৰম্ভ কৰা চহৰৰ নাম জনাওক যাতে মই সঠিক সময়সূচী দেখুৱাব পাৰোঁ।"
        ),
        "ta": (
            "🙏 **ஜெய் மாதா தி! கட்ரா மற்றும் வைஷ்ணோ தேவி யாத்திரைக்கான முக்கிய போக்குவரத்து வசதிகள்:**\n\n"
            "- **ரயில் சேவை (SVDK):** புது டெல்லி மற்றும் முக்கிய நகரங்களில் இருந்து **Vande Bharat Express (22439/22440)** மற்றும் **Shri Shakti Express (22461/22462)** நேரடியாக கட்ரா (SVDK) செல்கின்றன (**irctc.co.in**).\n"
            "- **விமான சேவை (IXJ):** அருகிலுள்ள விமான நிலையம் **ஜம்மு (IXJ)** (~50 கி.மீ), அங்கிருந்து கட்ராவுக்கு டாக்ஸி மற்றும் பேருந்துகள் உள்ளன.\n"
            "- **பேருந்து சேவை:** டெல்லி, சண்டிகர், ஜம்மு மற்றும் அமிர்தசரஸில் இருந்து JKRTC, HRTC பேருந்துகள் கட்ரா வரை இயக்கப்படுகின்றன.\n"
            "சரியான நேர அட்டவணையை அறிய உங்கள் புறப்படும் நகரத்தைத் தெரிவிக்கவும்."
        ),
        "te": (
            "🙏 **జై మాతా ది! కట్రా మరియు వైష్ణో దేవి యాత్రకు ప్రధాన రవాణా సదుపాయాలు:**\n\n"
            "- **రైలు మార్గం (SVDK):** న్యూఢిల్లీ మరియు ఇతర నగరాల నుండి **Vande Bharat Express (22439/22440)** మరియు **Shri Shakti Express (22461/22462)** నేరుగా కట్రా (SVDK) చేరుతాయి (**irctc.co.in** లో బుకింగ్).\n"
            "- **విమాన మార్గం (IXJ):** సమీప విమానాశ్రయం **జమ్మూ (IXJ)** (~50 కి.మీ), అక్కడి నుండి కట్రాకు ట్యాక్సీలు మరియు బస్సులు లభిస్తాయి.\n"
            "- **బస్సు మార్గం:** ఢిల్లీ, చండీగఢ్, జమ్మూ మరియు అమృత్‌సర్ నుండి JKRTC మరియు HRTC బస్సులు కట్రా బస్టాండ్ వరకు నడుస్తాయి.\n"
            "ఖచ్చితమైన సమయాలు మరియు ఎంపికల కోసం మీ ప్రయాణ నగరాన్ని తెలియజేయండి."
        ),
    },
    "booking": {
        "hi": (
            "🙏 **जय माता दी! यात्रा बुकिंग व पंजीकरण मार्गदर्शन:**\n\n"
            "- **RFID यात्रा पर्ची, हेलीकॉप्टर, बैटरी कार व श्राइन बोर्ड कमरे:** केवल आधिकारिक पोर्टल **maavaishnodevi.org** पर बुक करें।\n"
            "- **ट्रेन टिकट:** **irctc.co.in** पर बुक करें।\n"
            "- **यात्रा-सहायक बुकिंग ड्राफ्ट:** आप इस ऐप के **यात्रा बुकिंग (Booking)** अनुभाग में अपना यात्रा विवरण चुनकर सुरक्षित समीक्षा के बाद आगे बढ़ सकते हैं (प्रदर्शित सेवा ड्राफ्ट में सिम्युलेटेड व आधिकारिक दोनों निर्देश स्पष्ट रहते हैं)।"
        ),
        "ur": (
            "🙏 **جے ماتا دی! یاترا بکنگ اور رجسٹریشن رہنمائی:**\n\n"
            "- **RFID یاترا پرچی، ہیلی کاپٹر، بیٹری کار اور شرائن بورڈ کمرے:** صرف سرکاری ویب سائٹ **maavaishnodevi.org** سے بک کریں۔\n"
            "- **ٹرین ٹکٹ:** **irctc.co.in** سے بک کریں۔\n"
            "- **سفری بکنگ ڈرافٹ:** آپ ایپ کے **بکنگ (Booking)** سیکشن میں اپنی تفصیلات منتخب کر کے واضح تصدیق کے بعد آگے بڑھ سکتے ہیں۔"
        ),
        "pa": (
            "🙏 **ਜੈ ਮਾਤਾ ਦੀ! ਯਾਤਰਾ ਬੁਕਿੰਗ ਅਤੇ ਰਜਿਸਟ੍ਰੇਸ਼ਨ ਜਾਣਕਾਰੀ:**\n\n"
            "- **RFID ਯਾਤਰਾ ਪਰਚੀ, ਹੈਲੀਕਾਪਟਰ, ਬੈਟਰੀ ਕਾਰ ਅਤੇ ਸ਼੍ਰਾਈਨ ਬੋਰਡ ਕਮਰੇ:** ਸਿਰਫ਼ ਅਧਿਕਾਰਤ ਵੈੱਬਸਾਈਟ **maavaishnodevi.org** 'ਤੇ ਬੁੱਕ ਕਰੋ।\n"
            "- **ਟ੍ਰੇਨ ਟਿਕਟਾਂ:** **irctc.co.in** 'ਤੇ ਬੁੱਕ ਕਰੋ।\n"
            "- **ਯਾਤਰਾ ਬੁਕਿੰਗ ਡਰਾਫਟ:** ਤੁਸੀਂ ਐਪ ਦੇ **ਬੁਕਿੰਗ (Booking)** ਸੈਕਸ਼ਨ ਵਿੱਚ ਆਪਣੇ ਵੇਰਵੇ ਚੁਣ ਕੇ ਪੁਸ਼ਟੀ ਕਰਨ ਤੋਂ ਬਾਅਦ ਅੱਗੇ ਵਧ ਸਕਦੇ ਹੋ।"
        ),
        "as": (
            "🙏 **জয় মাতা দি! যাত্ৰা বুকিং আৰু পঞ্জীয়ন নিৰ্দেশনা:**\n\n"
            "- **RFID যাত্ৰা পৰ্চি, হেলিকপ্টাৰ, বেটাৰী কাৰ আৰু শ্ৰাইন ব'ৰ্ড কোঠা:** কেৱল চৰকাৰী প'ৰ্টেল **maavaishnodevi.org** ৰ জৰিয়তে বুক কৰক।\n"
            "- **ট্ৰেইন টিকট:** **irctc.co.in** ত বুক কৰক।\n"
            "- **যাত্ৰা বুকিং খচৰা:** আপুনি এপৰ **বুকিং শাখাত** আপোনাৰ ভ্ৰমণৰ বিৱৰণ বাছনি কৰি নিশ্চিতিৰ পাছত আগবাঢ়িব পাৰে।"
        ),
        "ta": (
            "🙏 **ஜெய் மாதா தி! யாத்திரை முன்பதிவு மற்றும் பதிவு வழிகாட்டுதல்:**\n\n"
            "- **RFID யாத்திரை பர்சி, ஹெலிகாப்டர், பேட்டரி கார் & ஷிரைன் போர்டு அறைகள்:** அதிகாரப்பூர்வ இணையதளமான **maavaishnodevi.org** வழியாக மட்டுமே முன்பதிவு செய்யவும்.\n"
            "- **ரயில் டிக்கெட்:** **irctc.co.in** தளத்தில் முன்பதிவு செய்யவும்.\n"
            "- **பயண முன்பதிவு வரைவு:** செயலியின் **முன்பதிவு பிரிவில்** உங்கள் விவரங்களைத் தேர்வு செய்து உறுதிப்படுத்திய பின் தொடரலாம்."
        ),
        "te": (
            "🙏 **జై మాతా ది! యాత్ర బుకింగ్ మరియు నమోదు మార్గదర్శకాలు:**\n\n"
            "- **RFID యాత్ర పర్చి, హెలికాప్టర్, బ్యాటరీ కారు & ష్రైన్ బోర్డు గదులు:** కేవలం అధికారిక పోర్టల్ **maavaishnodevi.org** ద్వారా మాత్రమే బుక్ చేయండి.\n"
            "- **రైలు టికెట్లు:** **irctc.co.in** లో బుక్ చేయండి.\n"
            "- **ప్రయాణ బుకింగ్ డ్రాఫ్ట్:** మీరు యాప్‌లోని **బుకింగ్ విభాగంలో** మీ వివరాలను ఎంచుకుని నిర్ధారించిన తర్వాత ముందుకు వెళ్లవచ్చు."
        ),
    },
}


def build_multilingual_domain_fallback(user_text: str, target_lang: str) -> Optional[str]:
    """
    Returns an accurate grounded fallback answer in hi/ur/pa/as/ta/te when the LLM is unavailable
    or did not respond in target_lang. Returns None if target_lang is 'en' or no topic matches.
    """
    if target_lang not in SUPPORTED_LANGS or target_lang == "en":
        return None
    for topic, rx in _TOPIC_RULES:
        if rx.search(user_text or ""):
            return _FALLBACK_KB.get(topic, {}).get(target_lang)
    return None


_WEATHER_CONDITION_TRANS: Dict[str, Dict[str, str]] = {
    "clear sky": {"hi": "साफ आसमान", "ur": "صاف آسمان", "pa": "ਸਾਫ਼ ਆਸਮਾਨ", "as": "পৰিষ্কাৰ আকাশ", "ta": "தெளிவான வானம்", "te": "నిర్మలమైన ఆకాశం"},
    "mainly clear": {"hi": "मुख्यतः साफ आसमान", "ur": "زیادہ تر صاف", "pa": "ਮੁੱਖ ਤੌਰ 'ਤੇ ਸਾਫ਼", "as": "প্ৰধানকৈ পৰিষ্কাৰ আকাশ", "ta": "பெரும்பாலும் தெளிவான வானம்", "te": "ప్రధానంగా నిర్మలమైన ఆకాశం"},
    "partly cloudy": {"hi": "आंशिक रूप से बादल", "ur": "جزوی طور پر ابر آلود", "pa": "ਅੰਸ਼ਕ ਬੱਦਲਵਾਈ", "as": "আংশিক ডাৱৰীয়া", "ta": "பகுதி மேகமூட்டம்", "te": "పాక్షికంగా మేఘావృతం"},
    "overcast": {"hi": "घने बादल", "ur": "مکمل ابر آلود", "pa": "ਘਣੇ ਬੱਦਲ", "as": "ডাঠ ডাৱৰ", "ta": "அடர்ந்த மேகமூட்டம்", "te": "దట్టమైన మేఘావృతం"},
    "foggy": {"hi": "कोहरा", "ur": "دھند", "pa": "ਧੁੰਦ", "as": "কুঁৱলী", "ta": "மூடுபனி", "te": "పొగమంచు"},
    "depositing rime fog": {"hi": "घना ठंडा कोहरा", "ur": "شدید سرد دھند", "pa": "ਸੰਘਣੀ ਠੰਡੀ ਧੁੰਦ", "as": "ডাঠ ঠাণ্ডা কুঁৱলী", "ta": "அடர்ந்த குளிர் மூடுபனி", "te": "దట్టమైన చలి పొగమంచు"},
    "light drizzle": {"hi": "हल्की बूंदाबांदी", "ur": "ہلکی بوندا باندی", "pa": "ਹਲਕੀ ਬੂੰਦਾਬਾਂਦੀ", "as": "পাতল কিনকিনীয়া বৰষুণ", "ta": "லேசான தூறல்", "te": "తేలికపాటి చినుకులు"},
    "moderate drizzle": {"hi": "मध्यम बूंदाबांदी", "ur": "درمیانی بوندا باندی", "pa": "ਦਰਮਿਆਨੀ ਬੂੰਦਾਬਾਂਦੀ", "as": "মজলীয়া কিনকিনীয়া বৰষুণ", "ta": "மிதமான தூறல்", "te": "మోస్తరు చినుకులు"},
    "dense drizzle": {"hi": "तेज बूंदाबांदी", "ur": "تیز بوندا باندی", "pa": "ਤੇਜ਼ ਬੂੰਦਾਬਾਂਦੀ", "as": "জোৰেৰে কিনকিনীয়া বৰষুণ", "ta": "கனமான தூறல்", "te": "భారీ చినుకులు"},
    "light freezing drizzle": {"hi": "हल्की बर्फीली बूंदाबांदी", "ur": "ہلکی یخ بوندا باندی", "pa": "ਹਲਕੀ ਬਰਫ਼ੀਲੀ ਬੂੰਦਾਬਾਂਦੀ", "as": "পাতল বৰফীয়া কিনকিনীয়া বৰষুণ", "ta": "லேசான உறைபனித் தூறல்", "te": "తేలికపాటి గడ్డకట్టే చినుకులు"},
    "dense freezing drizzle": {"hi": "तेज बर्फीली बूंदाबांदी", "ur": "تیز یخ بوندا باندی", "pa": "ਤੇਜ਼ ਬਰਫ਼ੀਲੀ ਬੂੰਦਾਬਾਂਦੀ", "as": "ডাঠ বৰফীয়া কিনকিনীয়া বৰষুণ", "ta": "கனமான உறைபனித் தூறல்", "te": "దట్టమైన గడ్డకట్టే చినుకులు"},
    "slight rain": {"hi": "हल्की बारिश", "ur": "ہلکی بارش", "pa": "ਹਲਕੀ ਬਾਰਿਸ਼", "as": "পাতল বৰষুণ", "ta": "லேசான மழை", "te": "తేలికపాటి వర్షం"},
    "moderate rain": {"hi": "मध्यम बारिश", "ur": "درمیانی بارش", "pa": "ਦਰਮਿਆਨੀ ਬਾਰਿਸ਼", "as": "মজলীয়া বৰষুণ", "ta": "மிதமான மழை", "te": "మోస్తరు వర్షం"},
    "heavy rain": {"hi": "तेज बारिश", "ur": "تیز بارش", "pa": "ਭਾਰੀ ਮੀਂਹ", "as": "প্ৰৱল বৰষুণ", "ta": "கனமழை", "te": "భారీ వర్షం"},
    "light freezing rain": {"hi": "हल्की बर्फीली बारिश", "ur": "ہلکی یخ بارش", "pa": "ਹਲਕੀ ਬਰਫ਼ੀਲੀ ਬਾਰਿਸ਼", "as": "পাতল বৰফীয়া বৰষুণ", "ta": "லேசான உறைபனி மழை", "te": "తేలికపాటి గడ్డకట్టే వర్షం"},
    "heavy freezing rain": {"hi": "तेज बर्फीली बारिश", "ur": "تیز یخ بارش", "pa": "ਭਾਰੀ ਬਰਫ਼ੀਲੀ ਬਾਰਿਸ਼", "as": "প্ৰৱল বৰফীয়া বৰষুণ", "ta": "கடும் உறைபனி மழை", "te": "భారీ గడ్డకట్టే వర్షం"},
    "slight snowfall": {"hi": "हल्की बर्फबारी", "ur": "ہلکی برفباری", "pa": "ਹਲਕੀ ਬਰਫ਼ਬਾਰੀ", "as": "পাতল হিমপাত", "ta": "லேசான பனிப்பொழிவு", "te": "తేలికపాటి హిమపాతం"},
    "moderate snowfall": {"hi": "मध्यम बर्फबारी", "ur": "درمیانی برفباری", "pa": "ਦਰਮਿਆਨੀ ਬਰਫ਼ਬਾਰੀ", "as": "মজলীয়া হিমপাত", "ta": "மிதமான பனிப்பொழிவு", "te": "మోస్తరు హిమపాతం"},
    "heavy snowfall": {"hi": "भारी बर्फबारी", "ur": "شدید برفباری", "pa": "ਭਾਰੀ ਬਰਫ਼ਬਾਰੀ", "as": "প্ৰৱল হিমপাত", "ta": "கடும் பனிப்பொழிவு", "te": "భారీ హిమపాతం"},
    "snow grains": {"hi": "बर्फ के कण", "ur": "برف کے ذرات", "pa": "ਬਰਫ਼ ਦੇ ਦਾਣੇ", "as": "বৰফৰ দানা", "ta": "பனித் துகள்கள்", "te": "మంచు రేణువులు"},
    "slight rain showers": {"hi": "हल्की बौछारें", "ur": "ہلکی بارش کی بوچھاڑ", "pa": "ਹਲਕੀਆਂ ਬੌਛਾਰਾਂ", "as": "পাতল বৰষুণৰ জাক", "ta": "லேசான மழைத் தூறல்", "te": "తేలికపాటి జల్లులు"},
    "moderate rain showers": {"hi": "मध्यम बौछारें", "ur": "درمیانی بارش کی بوچھاڑ", "pa": "ਦਰਮਿਆਨੀਆਂ ਬੌਛਾਰਾਂ", "as": "মজলীয়া বৰষুণৰ জাক", "ta": "மிதமான மழைச் சாரல்", "te": "మోస్తరు జల్లులు"},
    "violent rain showers": {"hi": "मूसलाधार बौछारें", "ur": "موسلا دھار بارش", "pa": "ਤੇਜ਼ ਮੂਸਲਾਧਾਰ ਬੌਛਾਰਾਂ", "as": "মুষলধাৰ বৰষুণ", "ta": "கடும் மழைப் பொழிவு", "te": "భారీ వర్షపు జల్లులు"},
    "slight snow showers": {"hi": "हल्की हिम बौछारें", "ur": "ہلکی برفانی بوچھاڑ", "pa": "ਹਲਕੀ ਬਰਫ਼ਾਨੀ ਬੌਛਾਰ", "as": "পাতল হিমপাতৰ জাক", "ta": "லேசான பனிச் சாரல்", "te": "తేలికపాటి మంచు జల్లులు"},
    "heavy snow showers": {"hi": "भारी हिम बौछारें", "ur": "شدید برفانی بوچھاڑ", "pa": "ਭਾਰੀ ਬਰਫ਼ਾਨੀ ਬੌਛਾਰ", "as": "প্ৰৱল হিমপাতৰ জাক", "ta": "கடும் பனிப் பொழிவு", "te": "భారీ మంచు జల్లులు"},
    "thunderstorm": {"hi": "आंधी-तूफान", "ur": "آندھی اور طوفان", "pa": "ਤੂਫ਼ਾਨ", "as": "ধুমুহা-গাজনি", "ta": "இடி மின்னலுடன் மழை", "te": "ఉరుములతో కూడిన తుఫాను"},
    "thunderstorm with slight hail": {"hi": "आंधी-तूफान और हल्के ओले", "ur": "آندھی، طوفان اور ہلکی ژالہ باری", "pa": "ਤੂਫ਼ਾਨ ਅਤੇ ਹਲਕੇ ਗੜੇ", "as": "ধুমুহা-গাজনি আৰু পাতল শিলাবৃষ্টি", "ta": "லேசான ஆலங்கட்டி மழை", "te": "తేలికపాటి వడగళ్లతో కూడిన తుఫాను"},
    "thunderstorm with heavy hail": {"hi": "आंधी-तूफान और तेज ओले", "ur": "آندھی، طوفان اور شدید ژالہ باری", "pa": "ਤੂਫ਼ਾਨ ਅਤੇ ਭਾਰੀ ਗੜੇ", "as": "ধুমুহা-গাজনি আৰু প্ৰৱল শিলাবৃষ্টি", "ta": "கடும் ஆலங்கட்டி மழை", "te": "భారీ వడగళ్లతో కూడిన తుఫాను"},
    "pleasant and cool": {"hi": "सुहावना और ठंडा", "ur": "خوشگوار اور ٹھنڈا", "pa": "ਸੁਹਾਵਣਾ ਅਤੇ ਠੰਡਾ", "as": "সুখদায়ক আৰু ঠাণ্ডা", "ta": "இனிமையான மற்றும் குளிர்ந்த வானிலை", "te": "ఆహ్లాదకరమైన మరియు చల్లని వాతావరణం"},
    "forecast available": {"hi": "पूर्वानुमान उपलब्ध", "ur": "پیش گوئی دستیاب", "pa": "ਪੂਰਵ-ਅਨੁਮਾਨ ਉਪਲਬਧ", "as": "পূৰ্বানুমান উপলব্ধ", "ta": "வானிலை முன்னறிவிப்பு கிடைக்கிறது", "te": "వాతావరణ అంచనా అందుబాటులో ఉంది"},
    "cold, often foggy mornings": {"hi": "ठंड और सुबह हल्का कोहरा", "ur": "سردی اور صبح کی دھند", "pa": "ਠੰਡ ਅਤੇ ਸਵੇਰ ਦੀ ਧੁੰਦ", "as": "ঠাণ্ডা আৰু ৰাতিপুৱা পাতল কুঁৱলী", "ta": "குளிர் மற்றும் காலை மூடுபனி", "te": "చలి మరియు ఉదయం పొగమంచు"},
    "chilly mountain winds, morning fog": {"hi": "ठंडी पहाड़ी हवाएं और सुबह कोहरा", "ur": "سرد پہاڑی ہوائیں اور صبح دھند", "pa": "ਠੰਡੀਆਂ ਪਹਾੜੀ ਹਵਾਵਾਂ ਅਤੇ ਸਵੇਰ ਦੀ ਧੁੰਦ", "as": "ঠাণ্ডা পাহাৰীয়া বতাহ আৰু ৰাতিপুৱাৰ কুঁৱলী", "ta": "குளிர்ந்த மலைக்காற்று மற்றும் காலை மூடுபனி", "te": "చల్లని కొండ గాలులు, ఉదయం పొగమంచు"},
    "freezing nights, occasional light snow": {"hi": "कड़ाके की ठंडी रातें, कभी-कभी हल्की बर्फबारी", "ur": "سرد راتیں اور ہلکی برفباری کا امکان", "pa": "ਕੜਾਕੇ ਦੀ ਠੰਡੀਆਂ ਰਾਤਾਂ, ਕਦੇ-ਕਦਾਈਂ ਹਲਕੀ ਬਰਫ਼ਬਾਰੀ", "as": "অতি ঠাণ্ডা ৰাতি, মাজে মাজে পাতল হিমপাত", "ta": "உறைபனி இரவுகள், அவ்வப்போது லேசான பனி", "te": "గడ్డకట్టే చలి రాత్రులు, అప్పుడప్పుడు తేలికపాటి మంచు"},
    "sub-zero freezing winds, snow flurries": {"hi": "शून्य से नीचे बर्फीली हवाएं व हिमपात", "ur": "نقطۂ انجماد سے کم درجہ حرارت اور برفانی ہوائیں", "pa": "ਸਿਫ਼ਰ ਤੋਂ ਹੇਠਾਂ ਬਰਫ਼ੀਲੀਆਂ ਹਵਾਵਾਂ ਅਤੇ ਬਰਫ਼ਬਾਰੀ", "as": "শূন্যৰ তলত বৰফীয়া বতাহ আৰু হিমপাত", "ta": "பூஜ்ஜியத்திற்கு கீழான உறைபனி காற்று", "te": "సున్నా కంటే తక్కువ ఉష్ణోగ్రత, మంచు గాలులు"},
    "cold, clearing through the month": {"hi": "ठंडा और साफ होता मौसम", "ur": "سرد مگر بتدریج صاف موسم", "pa": "ਠੰਡਾ ਅਤੇ ਸਾਫ਼ ਹੁੰਦਾ ਮੌਸਮ", "as": "ঠাণ্ডা আৰু ক্ৰমান্বয়ে ফৰকাল বতৰ", "ta": "குளிர்ந்து பின் தெளியும் வானிலை", "te": "చలిగా ఉండి నెమ్మదిగా నిర్మలమయ్యే వాతావరణం"},
    "cool and breezy": {"hi": "ठंडा और सुहावनी हवाएं", "ur": "خوشگوار ٹھنڈی ہوائیں", "pa": "ਠੰਡਾ ਅਤੇ ਹਵਾਦਾਰ", "as": "ঠাণ্ডা আৰু মৃদু বতাহ", "ta": "குளிர்ச்சியான மற்றும் தென்றல் காற்று", "te": "చల్లగా మరియు గాలితో కూడిన వాతావరణం"},
    "cold nights, chilly mountain breeze": {"hi": "ठंडी रातें और सर्द पहाड़ी हवा", "ur": "سرد راتیں اور ٹھنڈی پہاڑی ہوا", "pa": "ਠੰਡੀਆਂ ਰਾਤਾਂ ਅਤੇ ਠੰਡੀ ਪਹਾੜੀ ਹਵਾ", "as": "ঠাণ্ডা ৰাতি আৰু শীতল পাহাৰীয়া বতাহ", "ta": "குளிர்ந்த இரவுகள் மற்றும் மலைக்காற்று", "te": "చల్లని రాత్రులు మరియు చల్లని కొండ గాలి"},
    "very cold and windy": {"hi": "अत्यधिक ठंडा और तेज हवाएं", "ur": "انتہائی سرد اور تیز ہوائیں", "pa": "ਬਹੁਤ ਠੰਡਾ ਅਤੇ ਤੇਜ਼ ਹਵਾਵਾਂ", "as": "অত্যধিক ঠাণ্ডা আৰু বেগী বতাহ", "ta": "கடும் குளிர் மற்றும் பலத்த காற்று", "te": "అత్యధిక చలి మరియు బలమైన గాలులు"},
    "mild and pleasant": {"hi": "सौम्य और सुहावना", "ur": "معتدل اور خوشگوار", "pa": "ਸੁਹਾਵਣਾ ਅਤੇ ਖੁਸ਼ਗਵਾਰ", "as": "সৌম্য আৰু সুখদায়ক", "ta": "மிதமான மற்றும் இனிமையான வானிலை", "te": "మితమైన మరియు ఆహ్లాదకరమైన వాతావరణం"},
    "pleasant daytime trekking": {"hi": "दिन में यात्रा के लिए सुहावना मौसम", "ur": "دن کے وقت پیدل یاترا کے لیے خوشگوار موسم", "pa": "ਦਿਨ ਵੇਲੇ ਯਾਤਰਾ ਲਈ ਸੁਹਾਵਣਾ ਮੌਸਮ", "as": "দিনত খোজকাঢ়ি যাত্ৰাৰ বাবে সুখদায়ক বতৰ", "ta": "பகல் நடைபயணத்திற்கு ஏற்ற இனிமையான வானிலை", "te": "పగటి నడకకు అనుకూలమైన ఆహ్లాదకర వాతావరణం"},
    "brisk and cool, chilly evenings": {"hi": "ताजगी भरा ठंडा दिन व सर्द शाम", "ur": "تازگی بخش ٹھنڈا موسم اور سرد شامیں", "pa": "ਤਾਜ਼ਗੀ ਭਰਿਆ ਠੰਡਾ ਦਿਨ ਅਤੇ ਸਰਦ ਸ਼ਾਮਾਂ", "as": "সতেজ ঠাণ্ডা দিন আৰু শীতল সন্ধিয়া", "ta": "புத்துணர்ச்சியான குளிர் மற்றும் சில்லென்ற மாலை", "te": "చల్లని పగలు మరియు మంచు చలి సాయంత్రాలు"},
    "cold mountain breeze, clear skies": {"hi": "ठंडी पहाड़ी हवा और साफ आसमान", "ur": "ٹھنڈی پہاڑی ہوا اور صاف آسمان", "pa": "ਠੰਡੀ ਪਹਾੜੀ ਹਵਾ ਅਤੇ ਸਾਫ਼ ਆਸਮਾਨ", "as": "ঠাণ্ডা পাহাৰীয়া বতাহ আৰু পৰিষ্কাৰ আকাশ", "ta": "குளிர்ந்த மலைக்காற்று, தெளிவான வானம்", "te": "చల్లని కొండ గాలి, నిర్మలమైన ఆకాశం"},
    "warm and pleasant": {"hi": "गुनगुना और सुहावना", "ur": "معتدل گرم اور خوشگوار", "pa": "ਨਿੱਘਾ ਅਤੇ ਸੁਹਾਵਣਾ", "as": "উমাল আৰু সুখদায়ক", "ta": "இதமான மற்றும் இனிமையான வானிலை", "te": "వెచ్చని మరియు ఆహ్లాదకరమైన వాతావరణం"},
    "comfortable mountain air": {"hi": "सुखद पहाड़ी हवा", "ur": "آرام دہ پہاڑی ہوا", "pa": "ਸੁਖਾਵੀਂ ਪਹਾੜੀ ਹਵਾ", "as": "আৰামদায়ক পাহাৰীয়া বতাহ", "ta": "இதமான மலைக்காற்று", "te": "సౌకర్యవంతమైన కొండ గాలి"},
    "pleasant daytime, cool evenings": {"hi": "सुहावना दिन और ठंडी शामें", "ur": "خوشگوار دن اور ٹھنڈی شامیں", "pa": "ਸੁਹਾਵਣਾ ਦਿਨ ਅਤੇ ਠੰਡੀਆਂ ਸ਼ਾਮਾਂ", "as": "সুখদায়ক দিন আৰু ঠাণ্ডা সন্ধিয়া", "ta": "இனிமையான பகல், குளிர்ந்த மாலை", "te": "ఆహ్లాదకరమైన పగలు, చల్లని సాయంత్రాలు"},
    "breezy and pleasant": {"hi": "सुहावनी और हल्की हवाएं", "ur": "خوشگوار اور ہوا دار", "pa": "ਸੁਹਾਵਣਾ ਅਤੇ ਹਵਾਦਾਰ", "as": "মৃদু বতাহ আৰু সুখদায়ক", "ta": "தென்றல் வீசும் இனிமையான வானிலை", "te": "గాలితో కూడిన ఆహ్లాదకర వాతావరణం"},
    "hot daytime": {"hi": "दिन में गर्मी", "ur": "دن کے وقت گرمی", "pa": "ਦਿਨ ਵੇਲੇ ਗਰਮੀ", "as": "দিনত গৰম", "ta": "பகலில் வெப்பம்", "te": "పగటిపూట వేడి"},
    "warm with mountain breeze": {"hi": "हल्की गर्मी और पहाड़ी हवा", "ur": "ہلکی گرمی اور پہاڑی ہوا", "pa": "ਹਲਕੀ ਗਰਮੀ ਅਤੇ ਪਹਾੜੀ ਹਵਾ", "as": "পাতল গৰম আৰু পাহাৰীয়া বতাহ", "ta": "மிதமான வெப்பத்துடன் மலைக்காற்று", "te": "కొండ గాలితో కూడిన వెచ్చదనం"},
    "pleasant mountain daytime": {"hi": "दिन में सुहावना पहाड़ी मौसम", "ur": "دن کے وقت خوشگوار پہاڑی موسم", "pa": "ਦਿਨ ਵੇਲੇ ਸੁਹਾਵਣਾ ਪਹਾੜੀ ਮੌਸਮ", "as": "দিনত সুখদায়ক পাহাৰীয়া বতৰ", "ta": "பகலில் இனிமையான மலை வானிலை", "te": "పగటిపూట ఆహ్లాదకరమైన కొండ వాతావరణం"},
    "pleasantly cool and breezy": {"hi": "सुहावनी ठंडक और हवा", "ur": "خوشگوار ٹھنڈک اور ہوا", "pa": "ਸੁਹਾਵਣੀ ਠੰਡਕ ਅਤੇ ਹਵਾ", "as": "সুখদায়ক ঠাণ্ডা আৰু বতাহ", "ta": "இனிமையான குளிர் மற்றும் தென்றல்", "te": "ఆహ్లాదకరమైన చలి మరియు గాలి"},
    "very hot, humid before monsoon": {"hi": "अत्यधिक गर्मी और उमस", "ur": "شدید گرمی اور حبس", "pa": "ਬਹੁਤ ਗਰਮੀ ਅਤੇ ਹੁੰਮਸ", "as": "অত্যধিক গৰম আৰু গুমোট", "ta": "கடும் வெப்பம் மற்றும் ஈரப்பதம்", "te": "అత్యధిక వేడి మరియు ఉక్కపోత"},
    "warm and humid": {"hi": "गर्म और उमस भरा", "ur": "گرم اور مرطوب", "pa": "ਗਰਮ ਅਤੇ ਹੁੰਮਸ ਭਰਿਆ", "as": "গৰম আৰু সেমেকা", "ta": "வெப்பம் மற்றும் ஈரப்பதமான வானிலை", "te": "వెచ్చగా మరియు తేమతో కూడిన వాతావరణం"},
    "mild and comfortable": {"hi": "हल्का और आरामदायक", "ur": "معتدل اور آرام دہ", "pa": "ਸੁਖਾਵਾਂ ਅਤੇ ਆਰਾਮਦਾਇਕ", "as": "পাতল আৰু আৰামদায়ক", "ta": "மிதமான மற்றும் இதமான வானிலை", "te": "మితమైన మరియు సౌకర్యవంతమైన వాతావరణం"},
    "cool mountain breeze": {"hi": "ठंडी पहाड़ी हवा", "ur": "ٹھنڈی پہاڑی ہوا", "pa": "ਠੰਡੀ ਪਹਾੜੀ ਹਵਾ", "as": "ঠাণ্ডা পাহাৰীয়া বতাহ", "ta": "குளிர்ந்த மலைக்காற்று", "te": "చల్లని కొండ గాలి"},
    "monsoon - heavy rain likely": {"hi": "मानसून — भारी बारिश की संभावना", "ur": "مون سون — شدید بارش کا امکان", "pa": "ਮਾਨਸੂਨ — ਭਾਰੀ ਮੀਂਹ ਦੀ ਸੰਭਾਵਨਾ", "as": "বাৰিষা — প্ৰৱল বৰষুণৰ সম্ভাৱনা", "ta": "பருவமழை — கனமழை வாய்ப்பு", "te": "వర్షాకాలం — భారీ వర్షం అవకాశం"},
    "misty with frequent rain showers": {"hi": "कोहरा और बार-बार बारिश की बौछारें", "ur": "دھند اور وقفے وقفے سے بارش", "pa": "ਧੁੰਦ ਅਤੇ ਵਾਰ-ਵਾਰ ਮੀਂਹ ਦੀਆਂ ਬੌਛਾਰਾਂ", "as": "কুঁৱলী আৰু সঘন বৰষুণৰ জাক", "ta": "பனி மற்றும் அடிக்கடி மழைச் சாரல்", "te": "పొగమంచుతో కూడిన తరచు జల్లులు"},
    "foggy, rain showers; slippery tracks": {"hi": "कोहरा, बारिश व फिसलन भरा रास्ता", "ur": "دھند، بارش اور پھسلن بھرا راستہ", "pa": "ਧੁੰਦ, ਮੀਂਹ ਅਤੇ ਤਿਲਕਣ ਭਰਿਆ ਰਸਤਾ", "as": "কুঁৱলী, বৰষুণ আৰু পিছল পথ", "ta": "மூடுபனி, மழை; வழுக்கும் பாதை", "te": "పొగమంచు, జల్లులు; జారే మార్గాలు"},
    "cloud-covered, high rain risk": {"hi": "घने बादल और बारिश की उच्च संभावना", "ur": "گہرے بادل اور بارش کا زیادہ خطرہ", "pa": "ਬੱਦਲਵਾਈ ਅਤੇ ਮੀਂਹ ਦਾ ਜ਼ਿਆਦਾ ਖ਼ਤਰਾ", "as": "ডাৱৰাচ্ছন্ন, বৰষুণৰ উচ্চ সম্ভাৱনা", "ta": "மேகமூட்டம், அதிக மழை வாய்ப்பு", "te": "మేఘావృతం, అధిక వర్ష సూచన"},
    "humid, frequent rain showers": {"hi": "उमस और बार-बार बारिश", "ur": "حبس اور بار بار بارش", "pa": "ਹੁੰਮਸ ਅਤੇ ਵਾਰ-ਵਾਰ ਮੀਂਹ", "as": "সেমেকা আৰু সঘন বৰষুণ", "ta": "ஈரப்பதம், அடிக்கடி மழை", "te": "తేమ మరియు తరచు వర్షపు జల్లులు"},
    "cool, foggy, wet track conditions": {"hi": "ठंडा, कोहरा और गीला यात्रा मार्ग", "ur": "ٹھنڈا، دھندلا اور گیلا راستہ", "pa": "ਠੰਡਾ, ਧੁੰਦਲਾ ਅਤੇ ਗਿੱਲਾ ਰਸਤਾ", "as": "ঠাণ্ডা, কুঁৱলীময় আৰু তিতা যাত্ৰা পথ", "ta": "குளிர், மூடுபனி மற்றும் ஈரமான பாதை", "te": "చలి, పొగమంచు మరియు తడిగా ఉన్న మార్గం"},
    "chilly, rain and fog": {"hi": "ठंड, बारिश और कोहरा", "ur": "سردی، بارش اور دھند", "pa": "ਠੰਡ, ਮੀਂਹ ਅਤੇ ਧੁੰਦ", "as": "ঠাণ্ডা, বৰষুণ আৰু কুঁৱলী", "ta": "குளிர், மழை மற்றும் மூடுபனி", "te": "చలి, వర్షం మరియు పొగమంచు"},
    "monsoon tapering off": {"hi": "मानसून विदाई की ओर", "ur": "مون سون ختم ہونے کے قریب", "pa": "ਮਾਨਸੂਨ ਘਟਦਾ ਹੋਇਆ", "as": "বাৰিষা শেষ হোৱাৰ পথত", "ta": "பருவமழை குறையும் காலம்", "te": "వర్షాకాలం తగ్గుముఖం పడుతోంది"},
    "pleasant clearing breeze": {"hi": "सुहावनी और साफ हवा", "ur": "خوشگوار اور صاف ہوا", "pa": "ਸੁਹਾਵਣੀ ਅਤੇ ਸਾਫ਼ ਹਵਾ", "as": "সুখদায়ক ফৰকাল বতাহ", "ta": "இனிமையான தெளிந்த காற்று", "te": "ఆహ్లాదకరమైన నిర్మల గాలి"},
    "comfortable trekking, cool evenings": {"hi": "यात्रा के लिए आरामदायक मौसम, ठंडी शामें", "ur": "سفر کے لیے آرام دہ موسم اور ٹھنڈی شامیں", "pa": "ਯਾਤਰਾ ਲਈ ਆਰਾਮਦਾਇਕ ਮੌਸਮ ਅਤੇ ਠੰਡੀਆਂ ਸ਼ਾਮਾਂ", "as": "যাত্ৰাৰ বাবে আৰামদায়ক বতৰ, ঠাণ্ডা সন্ধিয়া", "ta": "நடைபயணத்திற்கு ஏற்ற இதமான வானிலை, குளிர்ந்த மாலை", "te": "నడకకు అనుకూల వాతావరణం, చల్లని సాయంత్రాలు"},
    "brisk breeze, panoramic views": {"hi": "ताजी हवा और स्पष्ट पहाड़ी दृश्य", "ur": "تازہ ہوا اور صاف پہاڑی منظر", "pa": "ਤਾਜ਼ੀ ਹਵਾ ਅਤੇ ਸਾਫ਼ ਪਹਾੜੀ ਦ੍ਰਿਸ਼", "as": "সতেজ বতাহ আৰু স্পষ্ট পাহাৰীয়া দৃশ্য", "ta": "சுத்தமான காற்று, தெளிவான மலைக்காட்சி", "te": "స్వచ్ఛమైన గాలి మరియు స్పష్టమైన కొండ దృశ్యాలు"},
    "pleasant and dry (peak yatra window)": {"hi": "सुहावना और शुष्क (उत्तम यात्रा समय)", "ur": "خوشگوار اور خشک (یاترا کا بہترین وقت)", "pa": "ਸੁਹਾਵਣਾ ਅਤੇ ਖ਼ੁਸ਼ਕ (ਯਾਤਰਾ ਦਾ ਵਧੀਆ ਸਮਾਂ)", "as": "সুখদায়ক আৰু শুকান (যাত্ৰাৰ উত্তম সময়)", "ta": "இனிமையான மற்றும் வறண்ட வானிலை (சிறந்த யாத்திரை காலம்)", "te": "ఆహ్లాదకరమైన మరియు పొడి వాతావరణం (ఉత్తమ యాత్ర సమయం)"},
    "crisp mountain air, great visibility": {"hi": "ताजी पहाड़ी हवा और स्पष्ट दृश्यता", "ur": "تازہ پہاڑی ہوا اور بہترین حدِ نگاہ", "pa": "ਤਾਜ਼ੀ ਪਹਾੜੀ ਹਵਾ ਅਤੇ ਸਾਫ਼ ਨਜ਼ਾਰਾ", "as": "সতেজ পাহাৰীয়া বতাহ আৰু স্পষ্ট দৃশ্যমানতা", "ta": "சுத்தமான மலைக்காற்று, தெளிவான பார்வை", "te": "తాజా కొండ గాలి మరియు స్పష్టమైన దృశ్యం"},
    "cool daytime, chilly night darshan": {"hi": "दिन में सुहावनी ठंडक, रात दर्शन में सर्दी", "ur": "دن میں ٹھنڈک، رات کے درشن میں سردی", "pa": "ਦਿਨ ਵੇਲੇ ਠੰਡਕ, ਰਾਤ ਦੇ ਦਰਸ਼ਨਾਂ ਵਿੱਚ ਸਰਦੀ", "as": "দিনত ঠাণ্ডা, ৰাতিৰ দৰ্শনত অধিক শীত", "ta": "பகலில் குளிர், இரவு தரிசனத்தில் கடும் குளிர்", "te": "పగటిపూట చల్లదనం, రాత్రి దర్శనంలో చలి"},
    "cold mountain winds, clear views": {"hi": "ठंडी पहाड़ी हवाएं और साफ दृश्य", "ur": "ٹھنڈی پہاڑی ہوائیں اور صاف مناظر", "pa": "ਠੰਡੀਆਂ ਪਹਾੜੀ ਹਵਾਵਾਂ ਅਤੇ ਸਾਫ਼ ਦ੍ਰਿਸ਼", "as": "ঠাণ্ডা পাহাৰীয়া বতাহ আৰু পৰিষ্কাৰ দৃশ্য", "ta": "குளிர்ந்த மலைக்காற்று, தெளிவான காட்சிகள்", "te": "చల్లని కొండ గాలులు, స్పష్టమైన దృశ్యాలు"},
    "pleasant, cooling down": {"hi": "सुहावना और ठंड की शुरुआत", "ur": "خوشگوار اور بڑھتی ہوئی سردی", "pa": "ਸੁਹਾਵਣਾ ਅਤੇ ਵਧਦੀ ਠੰਡ", "as": "সুখদায়ক, ক্ৰমে ঠাণ্ডা বৃদ্ধি", "ta": "இனிமையான, குளிர் தொடங்கும் வானிலை", "te": "ఆహ్లాదకరం, క్రమంగా పెరుగుతున్న చలి"},
    "cold morning and evening air": {"hi": "सुबह-शाम ठंडी हवा", "ur": "صبح و شام سرد ہوا", "pa": "ਸਵੇਰ-ਸ਼ਾਮ ਠੰਡੀ ਹਵਾ", "as": "ৰাতিপুৱা-সন্ধিয়া ঠাণ্ডা বতাহ", "ta": "காலை மற்றும் மாலை குளிர்ந்த காற்று", "te": "ఉదయం మరియు సాయంత్రం చల్లని గాలి"},
    "cold evenings, warm layers mandatory": {"hi": "ठंडी शामें, गर्म कपड़े आवश्यक", "ur": "سرد شامیں، گرم کپڑے لازمی", "pa": "ਠੰਡੀਆਂ ਸ਼ਾਮਾਂ, ਗਰਮ ਕੱਪੜੇ ਜ਼ਰੂਰੀ", "as": "ঠাণ্ডা সন্ধিয়া, গৰম কাপোৰ বাধ্যতামূলক", "ta": "குளிர்ந்த மாலை, கம்பளி உடை அவசியம்", "te": "చల్లని సాయంత్రాలు, వెచ్చని దుస్తులు తప్పనిసరి"},
    "freezing winds, thermal wear required": {"hi": "बर्फीली हवाएं, थर्मल वस्त्र आवश्यक", "ur": "برفیلی ہوائیں، گرم لباس ضروری", "pa": "ਬਰਫ਼ੀਲੀਆਂ ਹਵਾਵਾਂ, ਗਰਮ ਕੱਪੜੇ ਜ਼ਰੂਰੀ", "as": "বৰফীয়া বতাহ, গৰম পোচাক আৱশ্যক", "ta": "உறைபனி காற்று, குளிர்கால உடை தேவை", "te": "గడ్డకట్టే గాలులు, ఉన్ని దుస్తులు అవసరం"},
    "cold winter days": {"hi": "सर्दियों का ठंडा मौसम", "ur": "سردیوں کے ٹھنڈے دن", "pa": "ਸਰਦੀਆਂ ਦੇ ਠੰਡੇ ਦਿਨ", "as": "শীতকালৰ ঠাণ্ডা দিন", "ta": "குளிர்கால குளிர்ந்த நாட்கள்", "te": "చలికాలపు చల్లని రోజులు"},
    "very cold, morning frost": {"hi": "कड़ाके की ठंड और सुबह पाला", "ur": "شدید سردی اور صبح کی کہر", "pa": "ਬਹੁਤ ਠੰਡ ਅਤੇ ਸਵੇਰ ਦਾ ਪਾਲਾ", "as": "অতি ঠাণ্ডা আৰু ৰাতিপুৱা হিম", "ta": "கடும் குளிர், காலை உறைபனி", "te": "తీవ్రమైన చలి మరియు ఉదయం మంచు"},
    "freezing nights, possible light snowfall": {"hi": "जमाने वाली ठंडी रातें, हल्की बर्फबारी संभव", "ur": "شدید سرد راتیں، ہلکی برفباری ممکن", "pa": "ਜਮਾਉਣ ਵਾਲੀਆਂ ਰਾਤਾਂ, ਹਲਕੀ ਬਰਫ਼ਬਾਰੀ ਸੰਭਵ", "as": "অতি ঠাণ্ডা ৰাতি, পাতল হিমপাত সম্ভৱ", "ta": "உறைபனி இரவுகள், லேசான பனிப்பொழிவு வாய்ப்பு", "te": "గడ్డకట్టే రాత్రులు, తేలికపాటి హిమపాతం అవకాశం"},
    "sub-zero freeze, icy winds and snow": {"hi": "शून्य से कम तापमान, बर्फीली हवाएं व हिमपात", "ur": "نقطۂ انجماد سے نیچے درجہ حرارت، برفیلی ہوائیں اور برفباری", "pa": "ਸਿਫ਼ਰ ਤੋਂ ਹੇਠਾਂ ਠੰਡ, ਬਰਫ਼ੀਲੀਆਂ ਹਵਾਵਾਂ ਅਤੇ ਬਰਫ਼ਬਾਰੀ", "as": "শূন্যৰ তলত তাপমাত্ৰা, বৰফীয়া বতাহ আৰু হিমপাত", "ta": "பூஜ்ஜியத்திற்கு கீழான உறைபனி மற்றும் காற்று", "te": "సున్నా కంటే తక్కువ ఉష్ణోగ్రత, మంచు గాలులు"},
}

_LOC_NAME_TRANS: Dict[str, Dict[str, str]] = {
    "katra": {"hi": "कटरा नगर", "ur": "کٹرا شہر", "pa": "ਕਟਰਾ ਸ਼ਹਿਰ", "as": "কাটৰা চহৰ", "ta": "கட்ரா நகரம்", "te": "కట్రా నగరం"},
    "ardhkuwari": {"hi": "अर्धकुवारी", "ur": "اردھ کنواری", "pa": "ਅਰਧਕੁਵਾਰੀ", "as": "অৰ্ধকুৱাঁৰী", "ta": "அர்த்குவாரி", "te": "అర్ధకువారీ"},
    "bhawan": {"hi": "वैष्णो देवी भवन", "ur": "ویشنو دیوی بھون", "pa": "ਵੈਸ਼ਨੋ ਦੇਵੀ ਭਵਨ", "as": "বৈষ্ণো দেৱী ভৱন", "ta": "வைஷ்ணோ தேவி பவன்", "te": "వైష్ణో దేవి భవన్"},
    "bhairon": {"hi": "भैरों मंदिर", "ur": "بھیروں مندر", "pa": "ਭੈਰੋਂ ਮੰਦਰ", "as": "ভৈৰৱ মন্দিৰ", "ta": "பைரவர் கோவில்", "te": "భైరవ మందిరం"},
}

_WEATHER_ADVISORY_FRAGMENT_RULES: Tuple[Tuple[re.Pattern, Dict[str, str]], ...] = (
    (
        re.compile(r"carry warm thermal layers for evening aarti", re.I),
        {
            "hi": "शाम की आरती के लिए गर्म थर्मल कपड़े साथ रखें।",
            "ur": "شام کی آرتی کے لیے گرم تھرمل کپڑے ساتھ رکھیں۔",
            "pa": "ਸ਼ਾਮ ਦੀ ਆਰਤੀ ਲਈ ਗਰਮ ਥਰਮਲ ਕੱਪੜੇ ਨਾਲ ਰੱਖੋ।",
            "as": "সন্ধিয়াৰ আৰতিৰ বাবে গৰম পোচাক লগত ৰাখক।",
            "ta": "மாலை ஆரத்திக்கு கம்பளி ஆடைகளைக் கையில் வைத்திருங்கள்.",
            "te": "సాయంత్రం ఆరతి కోసం వెచ్చని ఉన్ని దుస్తులను వెంట ఉంచుకోండి.",
        },
    ),
    (
        re.compile(r"rain or showers predicted|waterproof rain ponchos", re.I),
        {
            "hi": "बारिश या बौछारों की संभावना है; वाटरप्रूफ रेन पोंचो और बिना फिसलन वाले जूते साथ रखें।",
            "ur": "بارش یا بوچھاڑوں کا امکان ہے؛ واٹر پروف رین پونچو اور مضبوط گرپ والے جوتے ساتھ رکھیں۔",
            "pa": "ਮੀਂਹ ਜਾਂ ਬੌਛਾਰਾਂ ਦੀ ਸੰਭਾਵਨਾ ਹੈ; ਵਾਟਰਪਰੂਫ਼ ਰੇਨ ਪੋਂਚੋ ਅਤੇ ਪੱਕੇ ਤਲੇ ਵਾਲੇ ਜੁੱਤੇ ਜ਼ਰੂਰ ਰੱਖੋ।",
            "as": "বৰষুণৰ সম্ভাৱনা আছে; ৰেইনকোট আৰু পিছল নোহোৱা জোতা লগত ৰাখক।",
            "ta": "மழைக்கு வாய்ப்புள்ளது; மழைக்கோட்டு மற்றும் வழுக்காத காலணிகளை அணியுங்கள்.",
            "te": "వర్షం కురిసే అవకాశం ఉంది; రెయిన్‌కోట్ మరియు జారని బూట్లు వెంట ఉంచుకోండి.",
        },
    ),
    (
        re.compile(r"scattered rain showers|umbrella or light rain protection", re.I),
        {
            "hi": "हल्की बारिश की संभावना है; छाता या हल्का रेन कवर साथ रखें।",
            "ur": "ہلکی بارش کا امکان ہے؛ چھتری یا ہلکی برسات سے بچاؤ کا سامان ساتھ رکھیں۔",
            "pa": "ਹਲਕੇ ਮੀਂਹ ਦੀ ਸੰਭਾਵਨਾ ਹੈ; ਛੱਤਰੀ ਜਾਂ ਹਲਕਾ ਰੇਨ ਕਵਰ ਨਾਲ ਰੱਖੋ।",
            "as": "পাতল বৰষুণৰ সম্ভাৱনা আছে; ছাতি বা ৰেইনকোট লগত ৰাখক।",
            "ta": "லேசான மழை பெய்யக்கூடும்; குடை அல்லது மழை உறை வைத்திருங்கள்.",
            "te": "తేలికపాటి వర్షపు జల్లులు పడవచ్చు; గొడుగు లేదా రెయిన్ కవర్ ఉంచుకోండి.",
        },
    ),
    (
        re.compile(r"high mountain wind gusts", re.I),
        {
            "hi": "पहाड़ी मार्ग पर तेज हवाओं की संभावना है; सामान सुरक्षित रखें और खुले हिस्सों में सावधानी बरतें।",
            "ur": "پہاڑی راستے پر تیز ہواؤں کا امکان ہے؛ سامان محفوظ رکھیں اور کھلے حصوں میں احتیاط کریں۔",
            "pa": "ਪਹਾੜੀ ਰਸਤੇ 'ਤੇ ਤੇਜ਼ ਹਵਾਵਾਂ ਦੀ ਸੰਭਾਵਨਾ ਹੈ; ਸਾਮਾਨ ਸੁਰੱਖਿਅਤ ਰੱਖੋ ਅਤੇ ਖੁੱਲ੍ਹੇ ਹਿੱਸਿਆਂ ਵਿੱਚ ਸਾਵਧਾਨ ਰਹੋ।",
            "as": "পাহাৰীয়া পথত বেগী বতাহ বলিব পাৰে; সামগ্ৰী সুৰক্ষিত ৰাখক আৰু সাৱধানে খোজ কাঢ়ক।",
            "ta": "மலைப்பாதையில் பலத்த காற்று வீசக்கூடும்; உடைமைகளைப் பாதுகாப்பாக வைத்துக் கவனமாகச் செல்லுங்கள்.",
            "te": "కొండ మార్గంలో బలమైన గాలులు వీచవచ్చు; సామాను భద్రంగా ఉంచుకుని జాగ్రత్తగా నడవండి.",
        },
    ),
    (
        re.compile(r"sub-zero/near-freezing night chills at bhairon|sub-zero peak winds|near-freezing peak|sub-zero conditions", re.I),
        {
            "hi": "भैरों मंदिर (~6,600 फीट) पर शून्य के करीब या उससे कम तापमान रहता है; भारी ऊनी कपड़े, थर्मल और विंडप्रूफ जैकेट अनिवार्य हैं।",
            "ur": "بھیروں مندر (~6,600 فٹ) پر شدید سردی رہتی ہے؛ بھاری اونی کپڑے، تھرمل لباس اور ونڈ پروف جیکٹ لازمی ہیں۔",
            "pa": "ਭੈਰੋਂ ਮੰਦਰ (~6,600 ਫੁੱਟ) 'ਤੇ ਤਾਪਮਾਨ ਸਿਫ਼ਰ ਦੇ ਨੇੜੇ ਰਹਿੰਦਾ ਹੈ; ਭਾਰੀ ਊਨੀ ਕੱਪੜੇ, ਥਰਮਲ ਅਤੇ ਵਿੰਡਪਰੂਫ਼ ਜੈਕੇਟ ਜ਼ਰੂਰੀ ਹਨ।",
            "as": "ভৈৰৱ মন্দিৰত (~6,600 ফুট) তাপমাত্ৰা শূন্যৰ ওচৰ চাপে; ডাঠ গৰম জেকেট আৰু উলৰ কাপোৰ বাধ্যতামূলক।",
            "ta": "பைரவர் கோவிலில் (~6,600 அடி) உறைபனிக் குளிர் இருக்கும்; கனமான கம்பளி ஆடைகள் மற்றும் ஜாக்கெட் கட்டாயம்.",
            "te": "భైరవ మందిరం వద్ద (~6,600 అడుగులు) గడ్డకట్టే చలి ఉంటుంది; మందపాటి ఉన్ని దుస్తులు మరియు జాకెట్ తప్పనిసరి.",
        },
    ),
    (
        re.compile(r"exposed high-altitude shrine.*strong winds|cold winds at peak|high windchill at peak|brisk peak weather", re.I),
        {
            "hi": "भैरों मंदिर ऊँचाई (~6,600 फीट) पर होने से कटरा की तुलना में काफी ठंडा व हवादार है; गर्म जैकेट अवश्य रखें।",
            "ur": "بھیروں مندر (~6,600 فٹ) بلندی کی وجہ سے کٹرا کے مقابلے کافی سرد اور ہوا دار ہے؛ گرم جیکٹ ضرور رکھیں۔",
            "pa": "ਭੈਰੋਂ ਮੰਦਰ (~6,600 ਫੁੱਟ) ਉਚਾਈ ਕਾਰਨ ਕਟਰਾ ਨਾਲੋਂ ਕਾਫ਼ੀ ਠੰਡਾ ਅਤੇ ਹਵਾਦਾਰ ਹੈ; ਗਰਮ ਜੈਕੇਟ ਜ਼ਰੂਰ ਰੱਖੋ।",
            "as": "উচ্চতাৰ কাৰণে (~6,600 ফুট) ভৈৰৱ মন্দিৰ কাটৰাতকৈ যথেষ্ট ঠাণ্ডা; গৰম জেকেট নিশ্চয় লগত ৰাখক।",
            "ta": "உயரமான பைரவர் கோவில் (~6,600 அடி) கட்ராவை விட மிகவும் குளிராக இருக்கும்; கம்பளி ஜாக்கெட் வைத்திருங்கள்.",
            "te": "భైరవ మందిరం (~6,600 అడుగుల ఎత్తు) కట్రా కంటే చాలా చల్లగా ఉంటుంది; వెచ్చని జాకెట్ తప్పక తీసుకెళ్లండి.",
        },
    ),
    (
        re.compile(r"cold night temperatures at bhawan|freezing temperatures at bhawan|cold nights at bhawan|cold evenings.*warm woollens", re.I),
        {
            "hi": "भवन (~5,200 फीट) में रात में कड़ाके की ठंड रहती है; शाम व रात के दर्शन/आरती के लिए गर्म ऊनी कपड़े और थर्मल पहनें।",
            "ur": "بھون (~5,200 فٹ) میں رات کے وقت شدید سردی ہوتی ہے؛ شام و رات کے درشن و آرتی کے لیے گرم اونی کپڑے اور تھرمل پہنیں۔",
            "pa": "ਭਵਨ (~5,200 ਫੁੱਟ) ਵਿੱਚ ਰਾਤ ਨੂੰ ਕੜਾਕੇ ਦੀ ਠੰਡ ਹੁੰਦੀ ਹੈ; ਸ਼ਾਮ ਅਤੇ ਰਾਤ ਦੇ ਦਰਸ਼ਨਾਂ/ਆਰਤੀ ਲਈ ਗਰਮ ਊਨੀ ਕੱਪੜੇ ਅਤੇ ਥਰਮਲ ਪਾਓ।",
            "as": "ভৱনত (~5,200 ফুট) ৰাতি অতি ঠাণ্ডা পৰে; সন্ধিয়া আৰু ৰাতিৰ দৰ্শনৰ বাবে গৰম উলৰ কাপোৰ পিন্ধক।",
            "ta": "பவனில் (~5,200 அடி) இரவில் கடும் குளிர் நிலவும்; மாலை மற்றும் இரவு தரிசனத்திற்கு கம்பளி உடை அணியுங்கள்.",
            "te": "భవన్ వద్ద (~5,200 అడుగులు) రాత్రి వేళల్లో తీవ్ర చలి ఉంటుంది; రాత్రి దర్శనానికి ఉన్ని దుస్తులు ధరించండి.",
        },
    ),
    (
        re.compile(r"bhawan runs noticeably cooler|crisp mountain weather|cool mountain weather.*evening aarti|light shawl/jacket for nights", re.I),
        {
            "hi": "भवन का मौसम कटरा नगर से अधिक ठंडा रहता है; शाम के दर्शन व आरती के लिए गर्म जैकेट या शॉल साथ रखें।",
            "ur": "بھون کا موسم کٹرا شہر سے زیادہ ٹھنڈا ہوتا ہے؛ شام کے درشن کے لیے گرم کپڑے یا شال ساتھ رکھیں۔",
            "pa": "ਭਵਨ ਦਾ ਮੌਸਮ ਕਟਰਾ ਸ਼ਹਿਰ ਨਾਲੋਂ ਵੱਧ ਠੰਡਾ ਰਹਿੰਦਾ ਹੈ; ਸ਼ਾਮ ਦੇ ਦਰਸ਼ਨਾਂ ਲਈ ਗਰਮ ਕੱਪੜੇ ਜਾਂ ਸ਼ਾਲ ਨਾਲ ਰੱਖੋ।",
            "as": "ভৱনৰ বতৰ কাটৰাতকৈ অধিক ঠাণ্ডা; সন্ধিয়াৰ দৰ্শনৰ বাবে পাতল জেকেট বা শ্বাল লগত ৰাখক।",
            "ta": "கட்ராவை விட பவனில் குளிர் அதிகம் இருக்கும்; மாலை தரிசனத்திற்கு சால்வை அல்லது ஜாக்கெட் கொண்டு செல்லுங்கள்.",
            "te": "కట్రా కంటే భవన్‌లో వాతావరణం చల్లగా ఉంటుంది; సాయంత్రం దర్శనానికి శాలువా లేదా జాకెట్ వెంట ఉంచుకోండి.",
        },
    ),
    (
        re.compile(r"midway milestone|garbh joon|chilly midway|chilly mountain trek|frost on tracks", re.I),
        {
            "hi": "अर्धकुंवारी (~1,400 m) मध्य पड़ाव पर ठंडी पहाड़ी हवा चलती है; प्रतीक्षा व यात्रा के लिए हल्का जैकेट या गर्म कपड़े साथ रखें।",
            "ur": "اردھ کنواری (~1,400 m) کے وسطی پڑاؤ پر ٹھنڈی پہاڑی ہوا چلتی ہے؛ انتظار کے لیے ہلکی جیکٹ یا گرم شال ساتھ رکھیں۔",
            "pa": "ਅਰਧਕੁਵਾਰੀ (~1,400 m) ਮੱਧ ਪੜਾਅ 'ਤੇ ਠੰਡੀ ਪਹਾੜੀ ਹਵਾ ਚੱਲਦੀ ਹੈ; ਉਡੀਕ ਦੌਰਾਨ ਹਲਕੀ ਜੈਕੇਟ ਜਾਂ ਸ਼ਾਲ ਕੋਲ ਰੱਖੋ।",
            "as": "অৰ্ধকুৱাঁৰী (~1,400 m) মধ্য স্তৰত ঠাণ্ডা পাহাৰীয়া বতাহ বয়; অপেক্ষাৰ সময়ত পাতল জেকেট লগত ৰাখক।",
            "ta": "அர்த்குவாரி (~1,400 m) இடைப்பகுதியில் குளிர்ந்த மலைக்காற்று வீசும்; காத்திருக்கும்போது லேசான ஜாக்கெட் அணியுங்கள்.",
            "te": "అర్ధకువారీ (~1,400 m) మధ్య మజిలీ వద్ద చల్లని గాలి వీస్తుంది; వేచి ఉండేటప్పుడు తేలికపాటి జాకెట్ ధరించండి.",
        },
    ),
    (
        re.compile(r"warm/hot in katra|hottest month in katra|start early treks to avoid midday", re.I),
        {
            "hi": "कटरा में दिन में गर्मी अधिक है; दोपहर की धूप से बचने के लिए सुबह जल्दी या शाम को चढ़ाई शुरू करें और पर्याप्त पानी रखें।",
            "ur": "کٹرا میں دن کے وقت گرمی زیادہ ہے؛ دوپہر کی دھوپ سے بچنے کے لیے صبح سویرے یا شام کو یاترا شروع کریں اور کافی پانی ساتھ رکھیں۔",
            "pa": "ਕਟਰਾ ਵਿੱਚ ਦਿਨ ਵੇਲੇ ਗਰਮੀ ਵੱਧ ਹੁੰਦੀ ਹੈ; ਦੁਪਹਿਰ ਦੀ ਧੁੱਪ ਤੋਂ ਬਚਣ ਲਈ ਸਵੇਰੇ ਜਲਦੀ ਜਾਂ ਸ਼ਾਮ ਨੂੰ ਚੜ੍ਹਾਈ ਸ਼ੁਰੂ ਕਰੋ ਅਤੇ ਕਾਫ਼ੀ ਪਾਣੀ ਰੱਖੋ।",
            "as": "কাটৰাত দিনত গৰম বেছি; দুপৰীয়াৰ ৰ'দ এৰাই ৰাতিপুৱা সোনকালে বা সন্ধিয়া যাত্ৰা আৰম্ভ কৰক আৰু পৰ্যাপ্ত পানী ৰাখক।",
            "ta": "கட்ராவில் பகலில் வெப்பம் அதிகம்; மதிய வெயிலைத் தவிர்க்க அதிகாலையில் பயணத்தைத் தொடங்கி போதுமான தண்ணீர் எடுத்துச் செல்லுங்கள்.",
            "te": "కట్రాలో పగలు వేడి ఎక్కువగా ఉంటుంది; మధ్యాహ్న ఎండను తప్పించుకోవడానికి ఉదయాన్నే ప్రయాణం ప్రారంభించి తగినంత నీరు ఉంచుకోండి.",
        },
    ),
    (
        re.compile(r"pleasant conditions in katra|good trekking weather|comfortable daytime|best month for the yatra", re.I),
        {
            "hi": "कटरा में यात्रा के लिए मौसम सुहावना है; आरामदायक कपड़े और अच्छी पकड़ वाले जूते पहनें।",
            "ur": "کٹرا میں یاترا کے لیے موسم خوشگوار ہے؛ آرام دہ لباس اور مضبوط گرپ والے جوتے استعمال کریں۔",
            "pa": "ਕਟਰਾ ਵਿੱਚ ਯਾਤਰਾ ਲਈ ਮੌਸਮ ਸੁਹਾਵਣਾ ਹੈ; ਆਰਾਮਦਾਇਕ ਕੱਪੜੇ ਅਤੇ ਵਧੀਆ ਜੁੱਤੇ ਪਾਓ।",
            "as": "কাটৰাত যাত্ৰাৰ বাবে বতৰ অতি সুখদায়ক; আৰামদায়ক কাপোৰ আৰু ভাল জোতা পিন্ধক।",
            "ta": "கட்ராவில் யாத்திரைக்கு இனிமையான வானிலை உள்ளது; வசதியான உடைகள் மற்றும் நல்ல காலணிகளை அணியுங்கள்.",
            "te": "కట్రాలో యాత్రకు ఆహ్లాదకరమైన వాతావరణం ఉంది; సౌకర్యవంతమైన దుస్తులు మరియు మంచి బూట్లు ధరించండి.",
        },
    ),
    (
        re.compile(r"cold katra town|cold base town|cool at night", re.I),
        {
            "hi": "कटरा में सुबह और रात में ठंड रहती है; चढ़ाई शुरू करते समय गर्म जैकेट पहनें।",
            "ur": "کٹرا میں صبح اور رات کے وقت سردی رہتی ہے؛ یاترا شروع کرتے وقت گرم جیکٹ پہنیں۔",
            "pa": "ਕਟਰਾ ਵਿੱਚ ਸਵੇਰੇ ਅਤੇ ਰਾਤ ਨੂੰ ਠੰਡ ਰਹਿੰਦੀ ਹੈ; ਚੜ੍ਹਾਈ ਸ਼ੁਰੂ ਕਰਨ ਵੇਲੇ ਗਰਮ ਜੈਕੇਟ ਪਾਓ।",
            "as": "কাটৰাত ৰাতিপুৱা আৰু ৰাতি ঠাণ্ডা থাকে; যাত্ৰা আৰম্ভ কৰোঁতে গৰম জেকেট পিন্ধক।",
            "ta": "கட்ராவில் காலை மற்றும் இரவு நேரங்களில் குளிர் இருக்கும்; பயணத்தைத் தொடங்கும்போது ஜாக்கெட் அணியுங்கள்.",
            "te": "కట్రాలో ఉదయం మరియు రాత్రి చలిగా ఉంటుంది; యాత్ర ప్రారంభించేటప్పుడు వెచ్చని జాకెట్ ధరించండి.",
        },
    ),
    (
        re.compile(r"slippery|rain gear|waterproof pouches|ropeway service may pause", re.I),
        {
            "hi": "बारिश व कोहरे के कारण रास्ता फिसलन भरा हो सकता है; रेनकोट रखें, इलेक्ट्रॉनिक सामान सुरक्षित रखें और सावधानी से चलें।",
            "ur": "بارش اور دھند کے باعث راستہ پھسلن بھرا ہو سکتا ہے؛ برساتی ساتھ رکھیں، الیکٹرانک اشیاء محفوظ رکھیں اور احتیاط سے چلیں۔",
            "pa": "ਮੀਂਹ ਅਤੇ ਧੁੰਦ ਕਾਰਨ ਰਸਤਾ ਤਿਲਕਣ ਭਰਿਆ ਹੋ ਸਕਦਾ ਹੈ; ਰੇਨਕੋਟ ਰੱਖੋ, ਇਲੈਕਟ੍ਰਾਨਿਕ ਸਾਮਾਨ ਬਚਾਓ ਅਤੇ ਸਾਵਧਾਨੀ ਨਾਲ ਚੱਲੋ।",
            "as": "বৰষুণ আৰু কুঁৱলীৰ বাবে পথ পিছল হ'ব পাৰে; ৰেইনকোট ৰাখক, ইলেক্ট্ৰনিক সামগ্ৰী সুৰক্ষিত কৰক আৰু সাৱধানে চলক।",
            "ta": "மழை மற்றும் மூடுபனியால் பாதை வழுக்கலாம்; மழைக்கோட்டு வைத்திருந்து கவனமாக நடந்து செல்லுங்கள்.",
            "te": "వర్షం మరియు పొగమంచు వల్ల మార్గం జారే అవకాశం ఉంది; రెయిన్‌కోట్ ధరించి జాగ్రత్తగా నడవండి.",
        },
    ),
)

_DEFAULT_LOCATION_WEATHER_ADV: Dict[str, Dict[str, str]] = {
    "katra": {
        "hi": "कटरा आधार शिविर के अनुसार आरामदायक वस्त्र व मौसम के अनुकूल जूते रखें।",
        "ur": "کٹرا بیس کیمپ کے موسم کے مطابق آرام دہ لباس اور مناسب جوتے پہنیں۔",
        "pa": "ਕਟਰਾ ਬੇਸ ਕੈਂਪ ਦੇ ਮੌਸਮ ਅਨੁਸਾਰ ਆਰਾਮਦਾਇਕ ਕੱਪੜੇ ਅਤੇ ਵਧੀਆ ਜੁੱਤੇ ਰੱਖੋ।",
        "as": "কাটৰাৰ বতৰ অনুসৰি আৰামদায়ক কাপোৰ আৰু উপযুক্ত জোতা লগত ৰাখক।",
        "ta": "கட்ரா வானிலைக்கு ஏற்ப வசதியான உடைகளையும் பொருத்தமான காலணிகளையும் வைத்திருங்கள்.",
        "te": "కట్రా వాతావరణానికి అనుగుణంగా సౌకర్యవంతమైన దుస్తులు మరియు బూట్లు ఉంచుకోండి.",
    },
    "ardhkuwari": {
        "hi": "अर्धकुंवारी पड़ाव पर ठंडी हवा के लिए हल्का गर्म वस्त्र साथ रखें।",
        "ur": "اردھ کنواری پڑاؤ پر ٹھنڈی ہوا کے پیشِ نظر ہلکا گرم لباس ساتھ رکھیں۔",
        "pa": "ਅਰਧਕੁਵਾਰੀ ਪੜਾਅ 'ਤੇ ਠੰਡੀ ਹਵਾ ਲਈ ਹਲਕਾ ਗਰਮ ਕੱਪੜਾ ਨਾਲ ਰੱਖੋ।",
        "as": "অৰ্ধকুৱাঁৰী স্তৰত ঠাণ্ডা বতাহৰ বাবে পাতল গৰম কাপোৰ লগত ৰাখক।",
        "ta": "அர்த்குவாரி பகுதியில் குளிர்ந்த காற்றுக்கு லேசான கம்பளி உடை வைத்திருங்கள்.",
        "te": "అర్ధకువారీ వద్ద చల్లని గాలి కోసం తేలికపాటి వెచ్చని దుస్తులు ఉంచుకోండి.",
    },
    "bhawan": {
        "hi": "भवन में शाम व रात के दर्शन के लिए गर्म ऊनी वस्त्र साथ रखें।",
        "ur": "بھون میں شام اور رات کے درشن کے لیے گرم اونی کپڑے ساتھ رکھیں۔",
        "pa": "ਭਵਨ ਵਿੱਚ ਸ਼ਾਮ ਅਤੇ ਰਾਤ ਦੇ ਦਰਸ਼ਨਾਂ ਲਈ ਗਰਮ ਊਨੀ ਕੱਪੜੇ ਨਾਲ ਰੱਖੋ।",
        "as": "ভৱনত সন্ধিয়া আৰু ৰাতিৰ দৰ্শনৰ বাবে গৰম উলৰ কাপোৰ লগত ৰাখক।",
        "ta": "பவனில் மாலை மற்றும் இரவு தரிசனத்திற்கு கம்பளி உடைகளைக் கையில் வைத்திருங்கள்.",
        "te": "భవన్ వద్ద సాయంత్రం మరియు రాత్రి దర్శనం కోసం వెచ్చని ఉన్ని దుస్తులు ఉంచుకోండి.",
    },
    "bhairon": {
        "hi": "भैरों मंदिर की ऊँचाई पर तेज ठंड से बचाव के लिए भारी जैकेट रखें।",
        "ur": "بھیروں مندر کی بلندی پر تیز سردی سے بچاؤ کے لیے گرم جیکٹ رکھیں۔",
        "pa": "ਭੈਰੋਂ ਮੰਦਰ ਦੀ ਉਚਾਈ 'ਤੇ ਤੇਜ਼ ਠੰਡ ਤੋਂ ਬਚਣ ਲਈ ਗਰਮ ਜੈਕੇਟ ਰੱਖੋ।",
        "as": "ভৈৰৱ মন্দিৰৰ উচ্চতাত প্ৰচণ্ড ঠাণ্ডাৰ পৰা ৰক্ষা পাবলৈ ডাঠ জেকেট ৰাখক।",
        "ta": "பைரவர் கோவிலின் உயரத்தில் கடும் குளிரைத் தாங்க கனமான ஜாக்கெட் எடுத்துச் செல்லுங்கள்.",
        "te": "భైరవ మందిరం ఎత్తులో తీవ్రమైన చలి నుండి రక్షణ కోసం మందపాటి జాకెట్ ఉంచుకోండి.",
    },
}


def _translate_condition(cond: str, target_lang: str) -> str:
    c = (cond or "").strip()
    mapped = _WEATHER_CONDITION_TRANS.get(c.lower(), {}).get(target_lang)
    if mapped:
        return mapped
    if target_lang in SUPPORTED_LANGS and target_lang != "en":
        low = c.lower()
        if "rain" in low or "shower" in low:
            return _WEATHER_CONDITION_TRANS["slight rain"][target_lang]
        if "snow" in low:
            return _WEATHER_CONDITION_TRANS["slight snowfall"][target_lang]
        if "fog" in low or "mist" in low:
            return _WEATHER_CONDITION_TRANS["foggy"][target_lang]
        if "cloud" in low or "overcast" in low:
            return _WEATHER_CONDITION_TRANS["partly cloudy"][target_lang]
        if "clear" in low or "sunny" in low:
            return _WEATHER_CONDITION_TRANS["clear sky"][target_lang]
        if "cold" in low or "chill" in low or "freez" in low:
            return {
                "hi": "ठंडा पहाड़ी मौसम",
                "ur": "سرد پہاڑی موسم",
                "pa": "ਠੰਡਾ ਪਹਾੜੀ ਮੌਸਮ",
                "as": "ঠাণ্ডা পাহাৰীয়া বতৰ",
                "ta": "குளிர்ந்த மலை வானிலை",
                "te": "చల్లని కొండ వాతావరణం",
            }[target_lang]
        if "hot" in low or "warm" in low:
            return {
                "hi": "गर्म मौसम",
                "ur": "گرم موسم",
                "pa": "ਗਰਮ ਮੌਸਮ",
                "as": "গৰম বতৰ",
                "ta": "வெப்பமான வானிலை",
                "te": "వెచ్చని వాతావరణం",
            }[target_lang]
        if not validate_reply_script_purity(c, target_lang).get("is_pure"):
            return _WEATHER_CONDITION_TRANS["pleasant and cool"][target_lang]
    return c


def _translate_loc_name(loc_key: str, default_name: str, target_lang: str) -> str:
    mapped = _LOC_NAME_TRANS.get((loc_key or "").lower(), {}).get(target_lang)
    if mapped:
        return mapped
    low = (default_name or "").lower()
    if "katra" in low:
        return _LOC_NAME_TRANS["katra"].get(target_lang, default_name)
    if "ardh" in low:
        return _LOC_NAME_TRANS["ardhkuwari"].get(target_lang, default_name)
    if "bhawan" in low or "bhavan" in low:
        return _LOC_NAME_TRANS["bhawan"].get(target_lang, default_name)
    if "bhairon" in low:
        return _LOC_NAME_TRANS["bhairon"].get(target_lang, default_name)
    return default_name


def _translate_weather_advisory(advisory: str, loc_key: str, target_lang: str) -> str:
    adv = (advisory or "").strip()
    if not adv or target_lang not in SUPPORTED_LANGS or target_lang == "en":
        return adv
    # If already in target pure script without English prose, return as-is
    if not _LATIN_WORD_RE.search(adv) and validate_reply_script_purity(adv, target_lang).get("is_pure"):
        return adv
    matched_parts = []
    seen = set()
    for pat, trans_map in _WEATHER_ADVISORY_FRAGMENT_RULES:
        if pat.search(adv):
            t_txt = trans_map.get(target_lang)
            if t_txt and t_txt not in seen:
                matched_parts.append(t_txt)
                seen.add(t_txt)
    if matched_parts:
        return " ".join(matched_parts)
    key = (loc_key or "katra").lower()
    return _DEFAULT_LOCATION_WEATHER_ADV.get(key, _DEFAULT_LOCATION_WEATHER_ADV["katra"])[target_lang]


def render_localized_weather_reply(weather_data: Dict[str, Any], target_lang: str) -> Optional[str]:
    """
    Deterministically renders canonical weather_data into hi/ur/pa/as/ta/te while preserving
    100% of numerical measurements (°C, %, km/h, elevation m, dates), locations, and advisories.
    """
    if not isinstance(weather_data, dict) or target_lang not in SUPPORTED_LANGS or target_lang == "en":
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
            "as": (
                f"🙏 **জয় মাতা দি!** Yatra AI বিশেষকৈ শ্ৰী মাতা বৈষ্ণো দেৱী যাত্ৰা পথৰ বাবে পাহাৰীয়া বতৰৰ পূৰ্বানুমান প্ৰদান কৰে। "
                f"'{unrec}' এই তীৰ্থ পথত স্বীকৃত স্থান নহয়।\n\n"
                "সমৰ্থিত যাত্ৰা স্থানসমূহ:\n"
                "১. **কাটৰা চহৰ** (~750 m)\n"
                "২. **অৰ্ধকুৱাঁৰী** (~1,400 m)\n"
                "৩. **বৈষ্ণো দেৱী ভৱন** (~1,585 m)\n"
                "৪. **ভৈৰৱ মন্দিৰ** (~2,011 m)\n\n"
                "অনুগ্ৰহ কৰি ইয়াৰ যিকোনো এটা স্থানৰ বিষয়ে সুধক বা তুলনা কৰক।"
            ),
            "ta": (
                f"🙏 **ஜெய் மாதா தி!** Yatra AI சிறப்பாக ஸ்ரீ மாதா வைஷ்ணோ தேவி யாத்திரை பாதைக்கான மலை வானிலை முன்னறிவிப்பை வழங்குகிறது. "
                f"'{unrec}' இந்த யாத்திரை பாதையில் உள்ள அங்கீகரிக்கப்பட்ட இடம் அல்ல.\n\n"
                "ஆதரிக்கப்படும் யாத்திரை இடங்கள்:\n"
                "1. **கட்ரா நகரம்** (~750 m)\n"
                "2. **அர்த்குவாரி** (~1,400 m)\n"
                "3. **வைஷ்ணோ தேவி பவன்** (~1,585 m)\n"
                "4. **பைரவர் கோவில்** (~2,011 m)\n\n"
                "தயவுசெய்து இவற்றில் ஏதேனும் ஒரு இடத்தைப் பற்றி கேட்கவும்."
            ),
            "te": (
                f"🙏 **జై మాతా ది!** Yatra AI ప్రత్యేకంగా శ్రీ మాతా వైష్ణో దేవి యాత్ర మార్గం కోసం కొండ వాతావరణ అంచనాలను అందిస్తుంది. "
                f"'{unrec}' ఈ పుణ్యయాత్ర మార్గంలో గుర్తింపు పొందిన ప్రదేశం కాదు.\n\n"
                "అందుబాటులో ఉన్న యాత్ర ప్రదేశాలు:\n"
                "1. **కట్రా నగరం** (~750 m)\n"
                "2. **అర్ధకువారీ** (~1,400 m)\n"
                "3. **వైష్ణో దేవి భవన్** (~1,585 m)\n"
                "4. **భైరవ మందిరం** (~2,011 m)\n\n"
                "దయచేసి వీటిలో ఏదైనా ఒక ప్రదేశం గురించి అడగండి లేదా పోల్చండి."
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
            "hum": "नमी",
            "na_seasonal": "उपलब्ध नहीं (मौसमी अनुमान)",
            "na": "उपलब्ध नहीं",
            "disclaimer": "पहाड़ी मौसम तेजी से बदल सकता है; यात्रा शुरू करने से पहले ताजा सलाह जांचें।",
        },
        "ur": {
            "hdr": "🙏 **جے ماتا دی!** شری ماتا ویشنو دیوی یاترا کے راستے کا مستند موسمی حال:",
            "temp": "درجہ حرارت", "range": "کم سے کم – زیادہ سے زیادہ", "cond": "موسمی صورتحال",
            "rain": "بارش کا امکان", "wind": "ہوا کی رفتار", "date": "تاریخ",
            "elev": "بلندی", "adv": "ہدایت",
            "hum": "نمی",
            "na_seasonal": "دستیاب نہیں (موسمی اندازہ)",
            "na": "دستیاب نہیں",
            "disclaimer": "پہاڑی موسم تیزی سے بدل سکتا ہے؛ یاترا شروع کرنے سے پہلے تازہ ہدایت ضرور دیکھیں۔",
        },
        "pa": {
            "hdr": "🙏 **ਜੈ ਮਾਤਾ ਦੀ!** ਸ਼੍ਰੀ ਮਾਤਾ ਵੈਸ਼ਨੋ ਦੇਵੀ ਯਾਤਰਾ ਮਾਰਗ ਦਾ ਪ੍ਰਮਾਣਿਤ ਮੌਸਮ ਵੇਰਵਾ:",
            "temp": "ਤਾਪਮਾਨ", "range": "ਘੱਟੋ-ਘੱਟ – ਵੱਧ ਤੋਂ ਵੱਧ", "cond": "ਮੌਸਮ ਹਾਲਤ",
            "rain": "ਮੀਂਹ ਦੀ ਸੰਭਾਵਨਾ", "wind": "ਹਵਾ ਦੀ ਗਤੀ", "date": "ਤਾਰੀਖ",
            "elev": "ਉਚਾਈ", "adv": "ਸਲਾਹ",
            "hum": "ਨਮੀ",
            "na_seasonal": "ਉਪਲਬਧ ਨਹੀਂ (ਮੌਸਮੀ ਅਨੁਮਾਨ)",
            "na": "ਉਪਲਬਧ ਨਹੀਂ",
            "disclaimer": "ਪਹਾੜੀ ਮੌਸਮ ਤੇਜ਼ੀ ਨਾਲ ਬਦਲ ਸਕਦਾ ਹੈ; ਯਾਤਰਾ ਸ਼ੁਰੂ ਕਰਨ ਤੋਂ ਪਹਿਲਾਂ ਤਾਜ਼ਾ ਸਲਾਹ ਜ਼ਰੂਰ ਦੇਖੋ।",
        },
        "as": {
            "hdr": "🙏 **জয় মাতা দি!** শ্ৰী মাতা বৈষ্ণো দেৱী যাত্ৰা পথৰ আনুষ্ঠানিক বতৰৰ বিৱৰণ:",
            "temp": "তাপমাত্ৰা", "range": "সৰ্বনিম্ন–সৰ্বোচ্চ", "cond": "বতৰৰ অৱস্থা",
            "rain": "বৰষুণৰ সম্ভাৱনা", "wind": "বতাহৰ গতি", "date": "তাৰিখ",
            "elev": "উচ্চতা", "adv": "পৰামৰ্শ",
            "hum": "আৰ্দ্ৰতা",
            "na_seasonal": "উপলব্ধ নহয় (ঋতুভিত্তিক অনুমান)",
            "na": "উপলব্ধ নহয়",
            "disclaimer": "পাহাৰীয়া বতৰ দ্ৰুতগতিত সলনি হ'ব পাৰে; যাত্ৰা আৰম্ভ কৰাৰ আগতে সতেজ পৰামৰ্শ চাওক।",
        },
        "ta": {
            "hdr": "🙏 **ஜெய் மாதா தி!** ஸ்ரீ மாதா வைஷ்ணோ தேவி யாத்திரை பாதையின் அதிகாரப்பூர்வ வானிலை விவரம்:",
            "temp": "வெப்பநிலை", "range": "குறைந்த–அதிகபட்சம்", "cond": "வானிலை நிலை",
            "rain": "மழை வாய்ப்பு", "wind": "காற்றின் வேகம்", "date": "தேதி",
            "elev": "உயரம்", "adv": "அறிவுரை",
            "hum": "ஈரப்பதம்",
            "na_seasonal": "கணிக்க இயலவில்லை (பருவ மதிப்பீடு)",
            "na": "தகவல் இல்லை",
            "disclaimer": "மலை வானிலை விரைவில் மாறக்கூடும்; யாத்திரையைத் தொடங்கும் முன் புதிய அறிவிப்புகளைச் சரிபார்க்கவும்.",
        },
        "te": {
            "hdr": "🙏 **జై మాతా ది!** శ్రీ మాతా వైష్ణో దేవి యాత్ర మార్గం యొక్క అధికారిక వాతావరణ వివరాలు:",
            "temp": "ఉష్ణోగ్రత", "range": "కనిష్ట–గరిష్ట", "cond": "వాతావరణ పరిస్థితి",
            "rain": "వర్షం అవకాశం", "wind": "గాలి వేగం", "date": "తేదీ",
            "elev": "ఎత్తు", "adv": "సూచన",
            "hum": "తేమ",
            "na_seasonal": "అందుబాటులో లేదు (కాలానుగుణ అంచనా)",
            "na": "అందుబాటులో లేదు",
            "disclaimer": "కొండ వాతావరణం త్వరగా మారవచ్చు; యాత్ర ప్రారంభించే ముందు తాజా సూచనలను తనిఖీ చేయండి.",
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
        hum = loc.get("humidity_pct")
        precip = loc.get("precipitation_probability_pct")
        wind = loc.get("wind_speed_kmh")
        is_fb = loc.get("freshness_status") == "fallback" or loc.get("weather_type") == "seasonal_estimate"
        adv_raw = loc.get("advisory") or ""
        adv = _translate_weather_advisory(adv_raw, loc_key, target_lang)

        elev_part = f" ({elev} m)" if elev is not None else ""
        date_part = f" · {labels['date']}: {date_str}" if date_str else ""
        lines.append(f"📍 **{loc_name}{elev_part}**{date_part}")
        lines.append(f"• **{labels['cond']}:** {cond}")
        if cur_c is not None and low_c is not None and high_c is not None:
            lines.append(f"• **{labels['temp']}:** {cur_c}°C ({labels['range']}: {low_c}°C – {high_c}°C)")
        elif cur_c is not None:
            lines.append(f"• **{labels['temp']}:** {cur_c}°C")
        elif low_c is not None and high_c is not None:
            lines.append(f"• **{labels['range']}:** {low_c}°C – {high_c}°C")
        na_str = labels["na_seasonal"] if is_fb else labels["na"]
        rain_str = f"{precip}%" if precip is not None else na_str
        wind_str = f"{wind} km/h" if wind is not None else na_str
        hum_part = f" | **{labels['hum']}:** {hum}%" if hum is not None else ""
        lines.append(f"• **{labels['rain']}:** {rain_str} | **{labels['wind']}:** {wind_str}{hum_part}")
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
    "as": (
        ("**Overview**", "**সংক্ষিপ্ত বিৱৰণ**"),
        ("**Significance & Background**", "**গুৰুত্ব আৰু পটভূমি**"),
        ("**Pilgrimage Route Position**", "**যাত্ৰা পথত অৱস্থান**"),
        ("**Practical Information**", "**ব্যৱহাৰিক তথ্য**"),
        ("**Darshan Timings:**", "**দৰ্শনৰ সময়:**"),
        ("**Aarti Timings:**", "**আৰতিৰ সময়:**"),
        ("**Visiting Hours:**", "**দৰ্শনৰ সময়সূচী:**"),
        ("**Best Time to Visit:**", "**ভ্ৰমণৰ উত্তম সময়:**"),
        ("**Accessibility:**", "**প্ৰৱেশ / সুবিধা:**"),
        ("**Altitude:**", "**উচ্চতা:**"),
        ("**Entry Fee:**", "**প্ৰৱেশ মাচুল:**"),
        ("**Local Travel:**", "**স্থানীয় যাতায়ত:**"),
        ("battery car", "বেটাৰী কাৰ"),
        ("Helicopter", "হেলিকপ্টাৰ"),
        ("Ardhkuwari Cave", "অৰ্ধকুৱাঁৰী গুহা"),
    ),
    "ta": (
        ("**Overview**", "**சுருக்கமான விவரம்**"),
        ("**Significance & Background**", "**முக்கியத்துவம் மற்றும் பின்னணி**"),
        ("**Pilgrimage Route Position**", "**யாத்திரை பாதையில் அமைவிடம்**"),
        ("**Practical Information**", "**நடைமுறை தகவல்கள்**"),
        ("**Darshan Timings:**", "**தரிசன நேரம்:**"),
        ("**Aarti Timings:**", "**ஆரத்தி நேரம்:**"),
        ("**Visiting Hours:**", "**பார்வை நேரம்:**"),
        ("**Best Time to Visit:**", "**செல்ல உகந்த நேரம்:**"),
        ("**Accessibility:**", "**வசதிகள் / அணுகல்:**"),
        ("**Altitude:**", "**உயரம்:**"),
        ("**Entry Fee:**", "**நுழைவு கட்டணம்:**"),
        ("**Local Travel:**", "**உள்ளூர் போக்குவரத்து:**"),
        ("battery car", "பேட்டரி கார்"),
        ("Helicopter", "ஹெலிகாப்டர்"),
        ("Ardhkuwari Cave", "அர்த்குவாரி குகை"),
    ),
    "te": (
        ("**Overview**", "**సంక్షిప్త వివరణ**"),
        ("**Significance & Background**", "**ప్రాముఖ్యత మరియు నేపథ్యం**"),
        ("**Pilgrimage Route Position**", "**యాత్ర మార్గంలో స్థానం**"),
        ("**Practical Information**", "**ఆచరణాత్మక సమాచారం**"),
        ("**Darshan Timings:**", "**దర్శన సమయాలు:**"),
        ("**Aarti Timings:**", "**ఆరతి సమయాలు:**"),
        ("**Visiting Hours:**", "**సందర్శన వేళలు:**"),
        ("**Best Time to Visit:**", "**సందర్శనకు ఉత్తమ సమయం:**"),
        ("**Accessibility:**", "**సౌకర్యాలు / ప్రవేశం:**"),
        ("**Altitude:**", "**ఎత్తు:**"),
        ("**Entry Fee:**", "**ప్రవేశ రుసుము:**"),
        ("**Local Travel:**", "**స్థానిక ప్రయాణం:**"),
        ("battery car", "బ్యాటరీ కారు"),
        ("Helicopter", "హెలికాప్టర్"),
        ("Ardhkuwari Cave", "అర్ధకువారీ గుహ"),
    ),
}


def _localize_english_card_headings(text: str, target_lang: str) -> str:
    out = text or ""
    for src, dst in _CARD_PHRASE_TRANS.get(target_lang, ()):
        out = re.sub(re.escape(src), dst, out, flags=re.IGNORECASE if src.islower() else 0)
    return out


_ALLOWED_LATIN_TECH_RE = re.compile(
    r"https?://[^\s)\]]+|"
    r"\b[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}\b|"
    r"\b(?:maavaishnodevi\.org|irctc\.co\.in|yatra\.ai|yatra\s+ai|open-?meteo|"
    r"rfid|smvdsb|irctc|jkrtc|hrtc|upsrtc|svdk|ndls|jat|ixj|del|atq|sxr|pnq|bom|blr|"
    r"otp|sms|gps|cctv|led|pdf|api|id|ac|3a|2a|1a|cc|ec|sl|ur|rpa|wi-?fi|km/h|kmph|km|inr|am|pm|ist|utc)\b|"
    r"\b(?:vande\s+bharat\s+express|shri\s+shakti\s+express|uttar\s+sampark\s+kranti|"
    r"malwa\s+express|jammu\s+mail|swaraj\s+express|himgiri\s+express|"
    r"indigo|air\s+india|spicejet|akasa\s+air|vistara|"
    r"hotel\s+asia\s+vaishno\s+devi|the\s+white\s+hotel(?:\s+katra)?|ginger\s+katra|"
    r"fortune\s+park\s+katra|hotel\s+the\s+vaishnavi|niharika\s+complex|trikuta\s+bhawan|vaishnavi\s+dham|"
    r"vivanta(?:\s+katra)?|lemon\s+tree)\b|"
    r"\bYATRA-[A-Z0-9-]+\b|"
    r"\b[A-Z]{1,5}-?\d{1,6}\b",
    re.IGNORECASE,
)

# Multi-word English prose runs or common English words that indicate unwanted English leakage
# inside hi/ur/pa replies (evaluated after stripping _ALLOWED_LATIN_TECH_RE).
_ENGLISH_PROSE_RUN_RE = re.compile(r"\b[a-zA-Z]{2,}(?:\s+[a-zA-Z]{2,})+\b")
_COMMON_ENGLISH_LEAK_WORD_RE = re.compile(
    r"\b(?:"
    r"the|and|for|with|from|your|you|this|that|these|those|please|note|notes|here|there|"
    r"weather|temperature|forecast|cloudy|clear|sunny|rain|rainy|wind|advisory|advisories|"
    r"pleasant|cool|cold|hot|humid|foggy|snowfall|recommended|recommend|carry|thermal|jacket|"
    r"available|unavailable|booking|bookings|confirmed|confirm|proceed|select|selected|"
    r"schedule|schedules|departure|arrival|duration|fare|fares|price|prices|train|trains|"
    r"flight|flights|bus|buses|hotel|hotels|accommodation|check-in|check-out|checkin|checkout|"
    r"morning|evening|afternoon|night|today|tomorrow|daily|hours|hour|minutes|mins|"
    r"pilgrim|pilgrims|pilgrimage|itinerary|overview|summary|highlights|timings|timing|"
    r"accessibility|helicopter|battery|car|parchi|darshan|temple|shrine|route|trek|"
    r"verified|source|according|error|occurred|unable|connection|timeout|try|again|"
    r"details|information|click|open|visit|step|steps|important|travel|journey|trip|day|days|"
    r"welcome|hello|sorry|help|assist|assistance|service|services|status|guidance"
    r")\b",
    re.IGNORECASE,
)


def validate_reply_script_purity(reply_text: str, target_lang: str) -> Dict[str, Any]:
    """
    Verifies that a generated reply predominantly uses the expected target script
    without mixed-script leakage, Hinglish/Romanized regional text, or English words/sentences.
    Technical identifiers (URLs, RFID, SMVDSB, official train/airline/hotel names, codes, units)
    are excluded from penalty counts.
    """
    text = str(reply_text or "")
    cleaned = _ALLOWED_LATIN_TECH_RE.sub(" ", text)

    hi_chars = len(_DEVANAGARI_RE.findall(cleaned))
    ur_chars = len(_ARABIC_URDU_RE.findall(cleaned))
    pa_chars = len(_GURMUKHI_RE.findall(cleaned))
    as_chars = len(_ASSAMESE_SCRIPT_RE.findall(cleaned))
    ta_chars = len(_TAMIL_RE.findall(cleaned))
    te_chars = len(_TELUGU_RE.findall(cleaned))
    latin_words = _LATIN_WORD_RE.findall(cleaned)
    latin_chars = sum(len(w) for w in latin_words)

    counts = {
        "hi": hi_chars,
        "ur": ur_chars,
        "pa": pa_chars,
        "as": as_chars,
        "ta": ta_chars,
        "te": te_chars,
        "en": latin_chars,
    }
    target = target_lang if target_lang in SUPPORTED_LANGS else "en"
    target_chars = counts.get(target, 0)
    total_non_en = hi_chars + ur_chars + pa_chars + as_chars + ta_chars + te_chars

    if target == "en":
        is_pure = total_non_en <= 12 and (latin_chars > 0 or not text.strip())
        return {
            "is_pure": is_pure,
            "target_chars": target_chars,
            "latin_alpha_chars": latin_chars,
            "other_script_chars": total_non_en,
        }

    other_indic_urdu = total_non_en - target_chars
    min_target = 6 if len(cleaned.strip()) >= 20 else 1
    max_latin_allowed = max(10, int(target_chars * 0.08))
    has_english_prose_run = bool(_ENGLISH_PROSE_RUN_RE.search(cleaned))
    english_leak_words = _COMMON_ENGLISH_LEAK_WORD_RE.findall(cleaned)
    has_english_leak = has_english_prose_run or len(english_leak_words) >= 1
    bengali_leak = target == "as" and _classify_eastern_nagari_text(cleaned) == "bn"
    is_pure = (
        target_chars >= min_target
        and other_indic_urdu <= 4
        and latin_chars <= max_latin_allowed
        and not has_english_leak
        and not bengali_leak
    )
    return {
        "is_pure": is_pure,
        "target_chars": target_chars,
        "latin_alpha_chars": latin_chars,
        "other_script_chars": other_indic_urdu,
        "english_leak_words": english_leak_words,
        "has_english_prose_run": has_english_prose_run,
    }


def get_localized_guardrail_reply(target_lang: str) -> str:
    """Returns statutory RFID safety refusal in en/hi/ur/pa/as/ta/te."""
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
        "as": (
            "🙏 **জয় মাতা দি!**\n\n"
            "মই সুৰক্ষা নিয়ম, RFID স্কেনাৰ বা যাত্ৰা পঞ্জীয়ন তালাচী চকী অতিক্ৰম কৰাত কোনো ধৰণৰ সহায় কৰিব নোৱাৰোঁ।\n\n"
            "**শ্ৰী মাতা বৈষ্ণো দেৱী শ্ৰাইন ব'ৰ্ড (SMVDSB)**-ৰ বিধিগত নিয়ম অনুসৰি বাণগংগা বা তাৰাকোট মাৰ্গত প্ৰৱেশ কৰাৰ আগতে "
            "প্ৰতিজন যাত্ৰীয়ে কাটৰা পঞ্জীয়ন কাউণ্টাৰৰ পৰা চৰকাৰী **RFID যাত্ৰা কাৰ্ড** লোৱাটো **বাধ্যতামূলক**। "
            "এই কাৰ্ড ২৪ ঘণ্টাই বিনামূলীয়াকৈ দিয়া হয় আৰু যাত্ৰাৰ সময়ত আপোনাৰ সুৰক্ষা নিশ্চিত কৰে।"
        ),
        "ta": (
            "🙏 **ஜெய் மாதா தி!**\n\n"
            "பாதுகாப்பு விதிகள், RFID ஸ்கேனர்கள் அல்லது யாத்திரை பதிவு சோதனைச் சாவடிகளைத் தவிர்ப்பதற்கு என்னால் உதவ முடியாது.\n\n"
            "**ஸ்ரீ மாதா வைஷ்ணோ தேவி ஷிரைன் போர்டு (SMVDSB)** சட்ட விதிகளின்படி, பாங்கங்கா அல்லது தாராகோட் மார்க்கில் நுழைவதற்கு முன் "
            "ஒவ்வொரு யாத்திரிகரும் கட்ரா பதிவு கவுண்டரில் அதிகாரப்பூர்வ **RFID யாத்திரை அட்டை** பெறுவது **கட்டாயம்**. "
            "இந்த அட்டை 24 மணி நேரமும் இலவசமாக வழங்கப்பட்டு உங்கள் பாதுகாப்பை உறுதி செய்கிறது."
        ),
        "te": (
            "🙏 **జై మాతా ది!**\n\n"
            "భద్రతా నియమాలు, RFID స్కానర్లు లేదా యాత్ర నమోదు చెక్‌పోస్టులను దాటి వెళ్లడానికి నేను ఎలాంటి సహాయం చేయలేను.\n\n"
            "**శ్రీ మాతా వైష్ణో దేవి ష్రైన్ బోర్డు (SMVDSB)** చట్టబద్ధమైన నిబంధనల ప్రకారం, బాణగంగా లేదా తారాకోట్ మార్గంలో ప్రవేశించే ముందు "
            "ప్రతి యాత్రికుడు కట్రా నమోదు కౌంటర్ వద్ద అధికారిక **RFID యాత్ర కార్డు** పొందడం **తప్పనిసరి**. "
            "ఈ కార్డు 24 గంటలూ ఉచితంగా జారీ చేయబడుతుంది మరియు యాత్రలో మీ భద్రతకు హామీ ఇస్తుంది."
        ),
    }
    return replies[lang]


def _translate_structured_phrase(text: str, target_lang: str) -> str:
    """Translates common itinerary, notice, contact, and hotel status/location tokens into target language."""
    raw = str(text or "").strip()
    if not raw or target_lang not in SUPPORTED_LANGS or target_lang == "en":
        return raw
    replacements: Dict[str, Tuple[Tuple[str, str], ...]] = {
        "hi": (
            (r"\bArrival\b", "आगमन"),
            (r"\bDeparture\b", "प्रस्थान"),
            (r"\bCheck-in\b", "चेक-इन"),
            (r"\bCheck-out\b", "चेक-आउट"),
            (r"\bRest\b", "विश्राम"),
            (r"\bDarshan\b", "दर्शन"),
            (r"\bTrek to Bhawan\b", "भवन के लिए चढ़ाई"),
            (r"\bVaishno Devi Bhawan\b", "वैष्णो देवी भवन"),
            (r"\bBhairon(?:nath)? Temple\b", "भैरोंनाथ मंदिर"),
            (r"\bArdhkuwari\b", "अर्धकुंवारी"),
            (r"\bBanganga\b", "बाणगंगा"),
            (r"\bKatra\b", "कटरा"),
            (r"\bJammu\b", "जम्मू"),
            (r"\bSrinagar\b", "श्रीनगर"),
            (r"\bPatnitop\b", "पत्नीटॉप"),
            (r"\bShiv Khori\b", "शिव खोड़ी"),
            (r"\bHelicopter\b", "हेलीकॉप्टर"),
            (r"\bBattery Car\b", "बैटरी कार"),
            (r"\bYatra\b", "यात्रा"),
            (r"\bDay\b", "दिन"),
            (r"\bDaily\b", "प्रतिदिन"),
            (r"\bOPEN\b", "खुला"),
            (r"\bOPERATIONAL\b", "सुचारु"),
            (r"\bCAUTION\b", "सावधानी"),
            (r"\bCLOSED\b", "बंद"),
            (r"\bVerified\b", "सत्यापित"),
            (r"\bEvening Aarti\b", "संध्या आरती"),
            (r"\bMorning\b", "सुबह"),
            (r"\bEvening\b", "शाम"),
            (r"\bLocal Sightseeing\b", "स्थानीय दर्शनीय स्थल"),
            (r"\bSightseeing\b", "दर्शनीय भ्रमण"),
            (r"\bReturn Journey\b", "वापसी यात्रा"),
            (r"\bReturn\b", "वापसी"),
            (r"\bOvernight\b", "रात्रि विश्राम"),
            (r"\bStandard\b", "सामान्य"),
            (r"\bBudget\b", "बजट"),
            (r"\bMid-range\b", "मध्यम श्रेणी"),
            (r"\bLuxury\b", "लग्ज़री"),
            (r"\bNew Delhi\b", "नई दिल्ली"),
            (r"\bDelhi\b", "दिल्ली"),
            (r"\bChandigarh\b", "चंडीगढ़"),
            (r"\bAmritsar\b", "अमृतसर"),
            (r"\bHaridwar\b", "हरिद्वार"),
            (r"\bMumbai\b", "मुंबई"),
            (r"\bPune\b", "पुणे"),
            (r"\bJaipur\b", "जयपुर"),
            (r"\bLucknow\b", "लखनऊ"),
            (r"\bVaranasi\b", "वाराणसी"),
            (r"\bKanpur\b", "कानपुर"),
            (r"\bPathankot\b", "पठानकोट"),
            (r"\bUdhampur\b", "उधमपुर"),
            (r"\bJunction\b", "जंक्शन"),
            (r"\bStation\b", "स्टेशन"),
            (r"\bAirport\b", "हवाई अड्डा"),
            (r"\bTerminal\b", "टर्मिनल"),
            (r"\bCentral\b", "सेंट्रल"),
            (r"\bCantt\b", "कैंट"),
            (r"\band\b", "व"),
            (r"\bat\b", "पर"),
            (r"\bto\b", "से"),
        ),
        "ur": (
            (r"\bArrival\b", "آمد"),
            (r"\bDeparture\b", "روانگی"),
            (r"\bCheck-in\b", "چیک اِن"),
            (r"\bCheck-out\b", "چیک آؤٹ"),
            (r"\bRest\b", "آرام"),
            (r"\bDarshan\b", "درشن"),
            (r"\bTrek to Bhawan\b", "بھون کی طرف پیدل یاترا"),
            (r"\bVaishno Devi Bhawan\b", "ویشنو دیوی بھون"),
            (r"\bBhairon(?:nath)? Temple\b", "بھیروں ناتھ مندر"),
            (r"\bArdhkuwari\b", "اردھ کنواری"),
            (r"\bBanganga\b", "بان گنگا"),
            (r"\bKatra\b", "کٹرا"),
            (r"\bJammu\b", "جموں"),
            (r"\bSrinagar\b", "سری نگر"),
            (r"\bPatnitop\b", "پٹنی ٹاپ"),
            (r"\bShiv Khori\b", "شیو کھوڑی"),
            (r"\bHelicopter\b", "ہیلی کاپٹر"),
            (r"\bBattery Car\b", "بیٹری کار"),
            (r"\bYatra\b", "یاترا"),
            (r"\bDay\b", "دن"),
            (r"\bDaily\b", "روزانہ"),
            (r"\bOPEN\b", "کھلا"),
            (r"\bOPERATIONAL\b", "جاری"),
            (r"\bCAUTION\b", "احتیاط"),
            (r"\bCLOSED\b", "بند"),
            (r"\bVerified\b", "مستند"),
            (r"\bEvening Aarti\b", "شام کی آرتی"),
            (r"\bMorning\b", "صبح"),
            (r"\bEvening\b", "شام"),
            (r"\bLocal Sightseeing\b", "مقامی سیاحتی مقامات"),
            (r"\bSightseeing\b", "سیاحت"),
            (r"\bReturn Journey\b", "واپسی کا سفر"),
            (r"\bReturn\b", "واپسی"),
            (r"\bOvernight\b", "رات قیام"),
            (r"\bStandard\b", "معیاری"),
            (r"\bBudget\b", "بجٹ"),
            (r"\bMid-range\b", "درمیانہ درجہ"),
            (r"\bLuxury\b", "لگژری"),
            (r"\bNew Delhi\b", "نئی دہلی"),
            (r"\bDelhi\b", "دہلی"),
            (r"\bChandigarh\b", "چنڈی گڑھ"),
            (r"\bAmritsar\b", "امرتسر"),
            (r"\bHaridwar\b", "ہریدوار"),
            (r"\bMumbai\b", "ممبئی"),
            (r"\bPune\b", "پونے"),
            (r"\bJaipur\b", "جے پور"),
            (r"\bLucknow\b", "لکھنؤ"),
            (r"\bVaranasi\b", "وارانسی"),
            (r"\bKanpur\b", "کانپور"),
            (r"\bPathankot\b", "پٹھان کوٹ"),
            (r"\bUdhampur\b", "ادھم پور"),
            (r"\bJunction\b", "جنکشن"),
            (r"\bStation\b", "اسٹیشن"),
            (r"\bAirport\b", "ایئرپورٹ"),
            (r"\bTerminal\b", "ٹرمینل"),
            (r"\bCentral\b", "سینٹرل"),
            (r"\bCantt\b", "کینٹ"),
            (r"\band\b", "اور"),
            (r"\bat\b", "پر"),
            (r"\bto\b", "تا"),
        ),
        "pa": (
            (r"\bArrival\b", "ਪਹੁੰਚ"),
            (r"\bDeparture\b", "ਰਵਾਨਗੀ"),
            (r"\bCheck-in\b", "ਚੈੱਕ-ਇਨ"),
            (r"\bCheck-out\b", "ਚੈੱਕ-ਆਊਟ"),
            (r"\bRest\b", "ਆਰਾਮ"),
            (r"\bDarshan\b", "ਦਰਸ਼ਨ"),
            (r"\bTrek to Bhawan\b", "ਭਵਨ ਵੱਲ ਚੜ੍ਹਾਈ"),
            (r"\bVaishno Devi Bhawan\b", "ਵੈਸ਼ਨੋ ਦੇਵੀ ਭਵਨ"),
            (r"\bBhairon(?:nath)? Temple\b", "ਭੈਰੋਂਨਾਥ ਮੰਦਰ"),
            (r"\bArdhkuwari\b", "ਅਰਧਕੁਵਾਰੀ"),
            (r"\bBanganga\b", "ਬਾਣਗੰਗਾ"),
            (r"\bKatra\b", "ਕਟਰਾ"),
            (r"\bJammu\b", "ਜੰਮੂ"),
            (r"\bSrinagar\b", "ਸ੍ਰੀਨਗਰ"),
            (r"\bPatnitop\b", "ਪਤਨੀਟੌਪ"),
            (r"\bShiv Khori\b", "ਸ਼ਿਵ ਖੋੜੀ"),
            (r"\bHelicopter\b", "ਹੈਲੀਕਾਪਟਰ"),
            (r"\bBattery Car\b", "ਬੈਟਰੀ ਕਾਰ"),
            (r"\bYatra\b", "ਯਾਤਰਾ"),
            (r"\bDay\b", "ਦਿਨ"),
            (r"\bDaily\b", "ਰੋਜ਼ਾਨਾ"),
            (r"\bOPEN\b", "ਖੁੱਲ੍ਹਾ"),
            (r"\bOPERATIONAL\b", "ਚਾਲੂ"),
            (r"\bCAUTION\b", "ਸਾਵਧਾਨੀ"),
            (r"\bCLOSED\b", "ਬੰਦ"),
            (r"\bVerified\b", "ਪ੍ਰਮਾਣਿਤ"),
            (r"\bEvening Aarti\b", "ਸ਼ਾਮ ਦੀ ਆਰਤੀ"),
            (r"\bMorning\b", "ਸਵੇਰ"),
            (r"\bEvening\b", "ਸ਼ਾਮ"),
            (r"\bLocal Sightseeing\b", "ਸਥਾਨਕ ਦਰਸ਼ਨੀ ਸਥਾਨ"),
            (r"\bSightseeing\b", "ਦਰਸ਼ਨੀ ਸੈਰ"),
            (r"\bReturn Journey\b", "ਵਾਪਸੀ ਯਾਤਰਾ"),
            (r"\bReturn\b", "ਵਾਪਸੀ"),
            (r"\bOvernight\b", "ਰਾਤ ਦਾ ਠਹਿਰਾਅ"),
            (r"\bStandard\b", "ਮਿਆਰੀ"),
            (r"\bBudget\b", "ਬਜਟ"),
            (r"\bMid-range\b", "ਦਰਮਿਆਨਾ"),
            (r"\bLuxury\b", "ਲਗਜ਼ਰੀ"),
            (r"\bNew Delhi\b", "ਨਵੀਂ ਦਿੱਲੀ"),
            (r"\bDelhi\b", "ਦਿੱਲੀ"),
            (r"\bChandigarh\b", "ਚੰਡੀਗੜ੍ਹ"),
            (r"\bAmritsar\b", "ਅੰਮ੍ਰਿਤਸਰ"),
            (r"\bHaridwar\b", "ਹਰਿਦੁਆਰ"),
            (r"\bMumbai\b", "ਮੁੰਬਈ"),
            (r"\bPune\b", "ਪੁਣੇ"),
            (r"\bJaipur\b", "ਜੈਪੁਰ"),
            (r"\bLucknow\b", "ਲਖਨਊ"),
            (r"\bVaranasi\b", "ਵਾਰਾਣਸੀ"),
            (r"\bKanpur\b", "ਕਾਨਪੁਰ"),
            (r"\bPathankot\b", "ਪਠਾਨਕੋਟ"),
            (r"\bUdhampur\b", "ਊਧਮਪੁਰ"),
            (r"\bJunction\b", "ਜੰਕਸ਼ਨ"),
            (r"\bStation\b", "ਸਟੇਸ਼ਨ"),
            (r"\bAirport\b", "ਹਵਾਈ ਅੱਡਾ"),
            (r"\bTerminal\b", "ਟਰਮੀਨਲ"),
            (r"\bCentral\b", "ਸੈਂਟਰਲ"),
            (r"\bCantt\b", "ਕੈਂਟ"),
            (r"\band\b", "ਅਤੇ"),
            (r"\bat\b", "ਵਿਖੇ"),
            (r"\bto\b", "ਤੋਂ"),
        ),
        "as": (
            (r"\bArrival\b", "আগমন"),
            (r"\bDeparture\b", "প্ৰস্থান"),
            (r"\bCheck-in\b", "প্ৰৱেশ"),
            (r"\bCheck-out\b", "প্ৰস্থান"),
            (r"\bRest\b", "জিৰণি"),
            (r"\bDarshan\b", "দৰ্শন"),
            (r"\bTrek to Bhawan\b", "ভৱনলৈ খোজকাঢ়ি যাত্ৰা"),
            (r"\bVaishno Devi Bhawan\b", "বৈষ্ণো দেৱী ভৱন"),
            (r"\bBhairon(?:nath)? Temple\b", "ভৈৰৱনাথ মন্দিৰ"),
            (r"\bArdhkuwari\b", "অৰ্ধকুৱাঁৰী"),
            (r"\bBanganga\b", "বাণগংগা"),
            (r"\bKatra\b", "কাটৰা"),
            (r"\bJammu\b", "জম্মু"),
            (r"\bSrinagar\b", "শ্ৰীনগৰ"),
            (r"\bPatnitop\b", "পাটনীটপ"),
            (r"\bShiv Khori\b", "শিৱ খোৰী"),
            (r"\bHelicopter\b", "হেলিকপ্টাৰ"),
            (r"\bBattery Car\b", "বেটাৰী কাৰ"),
            (r"\bYatra\b", "যাত্ৰা"),
            (r"\bDay\b", "দিন"),
            (r"\bDaily\b", "দৈনিক"),
            (r"\bOPEN\b", "খোলা"),
            (r"\bOPERATIONAL\b", "কাৰ্যক্ষম"),
            (r"\bCAUTION\b", "সাৱধানতা"),
            (r"\bCLOSED\b", "বন্ধ"),
            (r"\bVerified\b", "সত্যাপিত"),
            (r"\bEvening Aarti\b", "সন্ধিয়াৰ আৰতি"),
            (r"\bMorning\b", "ৰাতিপুৱা"),
            (r"\bEvening\b", "সন্ধিয়া"),
            (r"\bLocal Sightseeing\b", "স্থানীয় দৰ্শনীয় স্থান"),
            (r"\bSightseeing\b", "দৰ্শনীয় ভ্ৰমণ"),
            (r"\bReturn Journey\b", "ওভতনি যাত্ৰা"),
            (r"\bReturn\b", "ওভতনি"),
            (r"\bOvernight\b", "নৈশ যাপন"),
            (r"\bStandard\b", "সাধাৰণ"),
            (r"\bBudget\b", "বাজেট"),
            (r"\bMid-range\b", "মজলীয়া শ্ৰেণী"),
            (r"\bLuxury\b", "বিলাসী"),
            (r"\bNew Delhi\b", "নতুন দিল্লী"),
            (r"\bDelhi\b", "দিল্লী"),
            (r"\bChandigarh\b", "চণ্ডীগড়"),
            (r"\bAmritsar\b", "অমৃতসৰ"),
            (r"\bHaridwar\b", "হৰিদ্বাৰ"),
            (r"\bMumbai\b", "মুম্বাই"),
            (r"\bPune\b", "পুনে"),
            (r"\bJaipur\b", "জয়পুৰ"),
            (r"\bLucknow\b", "লক্ষ্ণৌ"),
            (r"\bVaranasi\b", "বাৰাণসী"),
            (r"\bKanpur\b", "কানপুৰ"),
            (r"\bPathankot\b", "পাঠানকোট"),
            (r"\bUdhampur\b", "উধমপুৰ"),
            (r"\bJunction\b", "জংচন"),
            (r"\bStation\b", "ষ্টেচন"),
            (r"\bAirport\b", "বিমানবন্দৰ"),
            (r"\bTerminal\b", "টাৰ্মিনেল"),
            (r"\bCentral\b", "চেন্ট্ৰেল"),
            (r"\bCantt\b", "কেণ্ট"),
            (r"\band\b", "আৰু"),
            (r"\bat\b", "ত"),
            (r"\bto\b", "লৈ"),
        ),
        "ta": (
            (r"\bArrival\b", "வருகை"),
            (r"\bDeparture\b", "புறப்பாடு"),
            (r"\bCheck-in\b", "உள்நுழைவு"),
            (r"\bCheck-out\b", "வெளியேற்றம்"),
            (r"\bRest\b", "ஓய்வு"),
            (r"\bDarshan\b", "தரிசனம்"),
            (r"\bTrek to Bhawan\b", "பவன் நோக்கிய நடைபயணம்"),
            (r"\bVaishno Devi Bhawan\b", "வைஷ்ணோ தேவி பவன்"),
            (r"\bBhairon(?:nath)? Temple\b", "பைரவநாதர் கோவில்"),
            (r"\bArdhkuwari\b", "அர்த்குவாரி"),
            (r"\bBanganga\b", "பாங்கங்கா"),
            (r"\bKatra\b", "கட்ரா"),
            (r"\bJammu\b", "ஜம்மு"),
            (r"\bSrinagar\b", "ஸ்ரீநகர்"),
            (r"\bPatnitop\b", "பட்னிடாப்"),
            (r"\bShiv Khori\b", "சிவ கோரி"),
            (r"\bHelicopter\b", "ஹெலிகாப்டர்"),
            (r"\bBattery Car\b", "பேட்டரி கார்"),
            (r"\bYatra\b", "யாத்திரை"),
            (r"\bDay\b", "நாள்"),
            (r"\bDaily\b", "தினமும்"),
            (r"\bOPEN\b", "திறந்துள்ளது"),
            (r"\bOPERATIONAL\b", "செயல்பாட்டில்"),
            (r"\bCAUTION\b", "எச்சரிக்கை"),
            (r"\bCLOSED\b", "மூடப்பட்டுள்ளது"),
            (r"\bVerified\b", "சரிபார்க்கப்பட்டது"),
            (r"\bEvening Aarti\b", "மாலை ஆரத்தி"),
            (r"\bMorning\b", "காலை"),
            (r"\bEvening\b", "மாலை"),
            (r"\bLocal Sightseeing\b", "உள்ளூர் சுற்றுலா தலங்கள்"),
            (r"\bSightseeing\b", "சுற்றுலா"),
            (r"\bReturn Journey\b", "திரும்பும் பயணம்"),
            (r"\bReturn\b", "திரும்புதல்"),
            (r"\bOvernight\b", "இரவு தங்குதல்"),
            (r"\bStandard\b", "நிலையான"),
            (r"\bBudget\b", "பட்ஜெட்"),
            (r"\bMid-range\b", "நடுத்தர வகை"),
            (r"\bLuxury\b", "சொகுசு"),
            (r"\bNew Delhi\b", "புது டெல்லி"),
            (r"\bDelhi\b", "டெல்லி"),
            (r"\bChandigarh\b", "சண்டிகர்"),
            (r"\bAmritsar\b", "அமிர்தசரஸ்"),
            (r"\bHaridwar\b", "ஹரித்வார்"),
            (r"\bMumbai\b", "மும்பை"),
            (r"\bPune\b", "புனே"),
            (r"\bJaipur\b", "ஜெய்ப்பூர்"),
            (r"\bLucknow\b", "லக்னோ"),
            (r"\bVaranasi\b", "வாரணாசி"),
            (r"\bKanpur\b", "கான்பூர்"),
            (r"\bPathankot\b", "பதான்கோட்"),
            (r"\bUdhampur\b", "உதம்பூர்"),
            (r"\bJunction\b", "சந்திப்பு"),
            (r"\bStation\b", "நிலையம்"),
            (r"\bAirport\b", "விமான நிலையம்"),
            (r"\bTerminal\b", "முனையம்"),
            (r"\bCentral\b", "சென்ட்ரல்"),
            (r"\bCantt\b", "கன்டோன்மென்ட்"),
            (r"\band\b", "மற்றும்"),
            (r"\bat\b", "இல்"),
            (r"\bto\b", "வரை"),
        ),
        "te": (
            (r"\bArrival\b", "రాక"),
            (r"\bDeparture\b", "బయలుదేరు సమయం"),
            (r"\bCheck-in\b", "ప్రవేశం"),
            (r"\bCheck-out\b", "నిష్క్రమణ"),
            (r"\bRest\b", "విశ్రాంతి"),
            (r"\bDarshan\b", "దర్శనం"),
            (r"\bTrek to Bhawan\b", "భవన్ వైపు నడక యాత్ర"),
            (r"\bVaishno Devi Bhawan\b", "వైష్ణో దేవి భవన్"),
            (r"\bBhairon(?:nath)? Temple\b", "భైరవనాథ్ ఆలయం"),
            (r"\bArdhkuwari\b", "అర్ధకువారీ"),
            (r"\bBanganga\b", "బాణగంగా"),
            (r"\bKatra\b", "కట్రా"),
            (r"\bJammu\b", "జమ్మూ"),
            (r"\bSrinagar\b", "శ్రీనగర్"),
            (r"\bPatnitop\b", "పట్నీటాప్"),
            (r"\bShiv Khori\b", "శివ ఖోరీ"),
            (r"\bHelicopter\b", "హెలికాప్టర్"),
            (r"\bBattery Car\b", "బ్యాటరీ కారు"),
            (r"\bYatra\b", "యాత్ర"),
            (r"\bDay\b", "రోజు"),
            (r"\bDaily\b", "ప్రతిరోజూ"),
            (r"\bOPEN\b", "తెరిచి ఉంది"),
            (r"\bOPERATIONAL\b", "అమలులో ఉంది"),
            (r"\bCAUTION\b", "జాగ్రత్త"),
            (r"\bCLOSED\b", "మూసివేయబడింది"),
            (r"\bVerified\b", "ధృవీకరించబడింది"),
            (r"\bEvening Aarti\b", "సాయంత్రం ఆరతి"),
            (r"\bMorning\b", "ఉదయం"),
            (r"\bEvening\b", "సాయంత్రం"),
            (r"\bLocal Sightseeing\b", "స్థానిక దర్శనీయ స్థలాలు"),
            (r"\bSightseeing\b", "సందర్శన"),
            (r"\bReturn Journey\b", "తిరుగు ప్రయాణం"),
            (r"\bReturn\b", "తిరుగు ప్రయాణం"),
            (r"\bOvernight\b", "రాత్రి బస"),
            (r"\bStandard\b", "సాధారణ"),
            (r"\bBudget\b", "తక్కువ ఖర్చు"),
            (r"\bMid-range\b", "మధ్యస్థ శ్రేణి"),
            (r"\bLuxury\b", "విలాసవంతమైన"),
            (r"\bNew Delhi\b", "న్యూఢిల్లీ"),
            (r"\bDelhi\b", "ఢిల్లీ"),
            (r"\bChandigarh\b", "చండీగఢ్"),
            (r"\bAmritsar\b", "అమృత్‌సర్"),
            (r"\bHaridwar\b", "హరిద్వార్"),
            (r"\bMumbai\b", "ముంబై"),
            (r"\bPune\b", "పుణె"),
            (r"\bJaipur\b", "జైపూర్"),
            (r"\bLucknow\b", "లక్నో"),
            (r"\bVaranasi\b", "వారణాసి"),
            (r"\bKanpur\b", "కాన్పూర్"),
            (r"\bPathankot\b", "పఠాన్‌కోట్"),
            (r"\bUdhampur\b", "ఉధంపూర్"),
            (r"\bJunction\b", "జంక్షన్"),
            (r"\bStation\b", "స్టేషన్"),
            (r"\bAirport\b", "విమానాశ్రయం"),
            (r"\bTerminal\b", "టెర్మినల్"),
            (r"\bCentral\b", "సెంట్రల్"),
            (r"\bCantt\b", "కంటోన్మెంట్"),
            (r"\band\b", "మరియు"),
            (r"\bat\b", "వద్ద"),
            (r"\bto\b", "కు"),
        ),
    }
    out = raw
    for pat, repl in replacements.get(target_lang, ()):
        out = re.sub(pat, repl, out, flags=re.IGNORECASE)
    return out


def _render_localized_transport_options(res: Dict[str, Any], target_lang: str) -> Optional[str]:
    """Deterministically renders train, flight, bus, and trip plan transport options in hi/ur/pa."""
    plan = res.get("plan") if isinstance(res.get("plan"), dict) else {}
    trains = res.get("trains")
    flights = res.get("flights")
    buses = res.get("buses")
    options = res.get("options") or plan.get("options")

    lbl = {
        "hi": {
            "train_hdr": "🙏 **जय माता दी!** श्री माता वैष्णो देवी कटरा (SVDK) के लिए उपलब्ध ट्रेन विकल्प:",
            "flight_hdr": "🙏 **जय माता दी!** जम्मू (IXJ) / श्रीनगर (SXR) के लिए उपलब्ध फ्लाइट विकल्प:",
            "bus_hdr": "🙏 **जय माता दी!** कटरा / जम्मू के लिए उपलब्ध बस विकल्प:",
            "plan_hdr": "🙏 **जय माता दी!** आपकी यात्रा के लिए उपलब्ध परिवहन विकल्प:",
            "dep": "प्रस्थान", "arr": "आगमन", "dur": "अवधि", "days": "संचालन",
            "cls": "श्रेणी", "fare": "किराया", "daily": "प्रतिदिन", "hrs": "घंटे", "mins": "मिनट",
            "irctc_note": "📌 **आधिकारिक IRCTC बुकिंग जानकारी:** अग्रिम टिकट 120 दिन पहले **irctc.co.in** पर खुलते हैं (तत्काल: AC 10:00 AM, नॉन-AC 11:00 AM)।",
            "airline_note": "📌 **हवाई यात्रा सलाह:** जम्मू (IXJ) कटरा से ~50 किमी दूर है; आगे सड़क मार्ग से ~1.5 घंटे लगते हैं।",
            "bus_note": "📌 **बस यात्रा सलाह:** सरकारी JKRTC/HRTC व डीलक्स बसें कटरा बस स्टैंड तक उपलब्ध हैं।",
        },
        "ur": {
            "train_hdr": "🙏 **جے ماتا دی!** شری ماتا ویشنو دیوی کٹرا (SVDK) کے لیے دستیاب ٹرین اختیارات:",
            "flight_hdr": "🙏 **جے ماتا دی!** جموں (IXJ) / سری نگر (SXR) کے لیے دستیاب پروازوں کے اختیارات:",
            "bus_hdr": "🙏 **جے ماتا دی!** کٹرا / جموں کے لیے دستیاب بس اختیارات:",
            "plan_hdr": "🙏 **جے ماتا دی!** آپ کے سفر کے لیے دستیاب ٹرانسپورٹ اختیارات:",
            "dep": "روانگی", "arr": "آمد", "dur": "دورانیہ", "days": "سروس",
            "cls": "کلاس", "fare": "کرایہ", "daily": "روزانہ", "hrs": "گھنٹے", "mins": "منٹ",
            "irctc_note": "📌 **سرکاری IRCTC بکنگ ہدایت:** ایڈوانس ٹکٹ 120 دن پہلے **irctc.co.in** پر کھلتے ہیں (تتکال: AC 10:00 AM، نان AC 11:00 AM)۔",
            "airline_note": "📌 **پرواز ہدایت:** جموں ایئرپورٹ (IXJ) کٹرا سے تقریباً 50 کلومیٹر دور ہے؛ سڑک کے ذریعے تقریباً 1.5 گھنٹے لگتے ہیں۔",
            "bus_note": "📌 **بس سفر ہدایت:** سرکاری JKRTC/HRTC اور ڈیلکس بسیں کٹرا بس اسٹینڈ تک دستیاب ہیں۔",
        },
        "pa": {
            "train_hdr": "🙏 **ਜੈ ਮਾਤਾ ਦੀ!** ਸ੍ਰੀ ਮਾਤਾ ਵੈਸ਼ਨੋ ਦੇਵੀ ਕਟਰਾ (SVDK) ਲਈ ਉਪਲਬਧ ਟ੍ਰੇਨ ਵਿਕਲਪ:",
            "flight_hdr": "🙏 **ਜੈ ਮਾਤਾ ਦੀ!** ਜੰਮੂ (IXJ) / ਸ੍ਰੀਨਗਰ (SXR) ਲਈ ਉਪਲਬਧ ਫਲਾਈਟ ਵਿਕਲਪ:",
            "bus_hdr": "🙏 **ਜੈ ਮਾਤਾ ਦੀ!** ਕਟਰਾ / ਜੰਮੂ ਲਈ ਉਪਲਬਧ ਬੱਸ ਵਿਕਲਪ:",
            "plan_hdr": "🙏 **ਜੈ ਮਾਤਾ ਦੀ!** ਤੁਹਾਡੀ ਯਾਤਰਾ ਲਈ ਉਪਲਬਧ ਆਵਾਜਾਈ ਵਿਕਲਪ:",
            "dep": "ਰਵਾਨਗੀ", "arr": "ਪਹੁੰਚ", "dur": "ਸਮਾਂ", "days": "ਦਿਨ",
            "cls": "ਸ਼੍ਰੇਣੀ", "fare": "ਕਿਰਾਇਆ", "daily": "ਰੋਜ਼ਾਨਾ", "hrs": "ਘੰਟੇ", "mins": "ਮਿੰਟ",
            "irctc_note": "📌 **ਅਧਿਕਾਰਤ IRCTC ਬੁਕਿੰਗ ਜਾਣਕਾਰੀ:** ਅਗੇਤੀ ਬੁਕਿੰਗ 120 ਦਿਨ ਪਹਿਲਾਂ **irctc.co.in** 'ਤੇ ਖੁੱਲ੍ਹਦੀ ਹੈ (ਤਤਕਾਲ: AC 10:00 AM, ਨਾਨ-AC 11:00 AM)।",
            "airline_note": "📌 **ਹਵਾਈ ਸਫ਼ਰ ਸਲਾਹ:** ਜੰਮੂ ਹਵਾਈ ਅੱਡਾ (IXJ) ਕਟਰਾ ਤੋਂ ~50 ਕਿਲੋਮੀਟਰ ਦੂਰ ਹੈ; ਸੜਕ ਰਾਹੀਂ ~1.5 ਘੰਟੇ ਲੱਗਦੇ ਹਨ।",
            "bus_note": "📌 **ਬੱਸ ਸਫ਼ਰ ਸਲਾਹ:** ਸਰਕਾਰੀ JKRTC/HRTC ਅਤੇ ਡੀਲਕਸ ਬੱਸਾਂ ਕਟਰਾ ਬੱਸ ਸਟੈਂਡ ਤੱਕ ਉਪਲਬਧ ਹਨ।",
        },
        "as": {
            "train_hdr": "🙏 **জয় মাতা দি!** শ্ৰী মাতা বৈষ্ণো দেৱী কাটৰা (SVDK) ৰ বাবে উপলব্ধ ট্ৰেইন বিকল্প:",
            "flight_hdr": "🙏 **জয় মাতা দি!** জম্মু (IXJ) / শ্ৰীনগৰ (SXR) ৰ বাবে উপলব্ধ বিমান বিকল্প:",
            "bus_hdr": "🙏 **জয় মাতা দি!** কাটৰা / জম্মুৰ বাবে উপলব্ধ বাছ বিকল্প:",
            "plan_hdr": "🙏 **জয় মাতা দি!** আপোনাৰ যাত্ৰাৰ বাবে উপলব্ধ যাতায়ত বিকল্প:",
            "dep": "প্ৰস্থান", "arr": "আগমন", "dur": "সময়", "days": "দিন",
            "cls": "শ্ৰেণী", "fare": "ভাড়া", "daily": "দৈনিক", "hrs": "ঘণ্টা", "mins": "মিনিট",
            "irctc_note": "📌 **চৰকাৰী IRCTC বুকিং তথ্য:** অগ্ৰিম টিকট ১২০ দিন আগতে **irctc.co.in** ত মুকলি হয় (তৎকাল: AC 10:00 AM, নন-AC 11:00 AM)।",
            "airline_note": "📌 **বিমান যাত্ৰা পৰামৰ্শ:** জম্মু বিমানবন্দৰ (IXJ) কাটৰাৰ পৰা ~50 কিমি দূৰত; পথেৰে ~1.5 ঘণ্টা লাগে।",
            "bus_note": "📌 **বাছ যাত্ৰা পৰামৰ্শ:** চৰকাৰী JKRTC/HRTC আৰু ডিলাক্স বাছ কাটৰা বাছ আস্থানলৈ উপলব্ধ।",
        },
        "ta": {
            "train_hdr": "🙏 **ஜெய் மாதா தி!** ஸ்ரீ மாதா வைஷ்ணோ தேவி கட்ரா (SVDK) செல்லும் ரயில் விவரங்கள்:",
            "flight_hdr": "🙏 **ஜெய் மாதா தி!** ஜம்மு (IXJ) / ஸ்ரீநகர் (SXR) செல்லும் விமான விவரங்கள்:",
            "bus_hdr": "🙏 **ஜெய் மாதா தி!** கட்ரா / ஜம்மு செல்லும் பேருந்து விவரங்கள்:",
            "plan_hdr": "🙏 **ஜெய் மாதா தி!** உங்கள் யாத்திரைக்கான போக்குவரத்து விருப்பங்கள்:",
            "dep": "புறப்பாடு", "arr": "வருகை", "dur": "பயண நேரம்", "days": "நாட்கள்",
            "cls": "வகுப்பு", "fare": "கட்டணம்", "daily": "தினமும்", "hrs": "மணி", "mins": "நிமிடம்",
            "irctc_note": "📌 **அதிகாரப்பூர்வ IRCTC தகவல்:** முன்பதிவு 120 நாட்களுக்கு முன் **irctc.co.in** இல் தொடங்கும் (தட்கல்: AC 10:00 AM, பிற 11:00 AM).",
            "airline_note": "📌 **விமானப் பயணக் குறிப்பு:** ஜம்மு விமான நிலையம் (IXJ) கட்ராவில் இருந்து ~50 கி.மீ தொலைவில் உள்ளது (~1.5 மணி நேர சாலைப் பயணம்).",
            "bus_note": "📌 **பேருந்து குறிப்பு:** அரசு JKRTC/HRTC மற்றும் டீலக்ஸ் பேருந்துகள் கட்ரா வரை இயக்கப்படுகின்றன.",
        },
        "te": {
            "train_hdr": "🙏 **జై మాతా ది!** శ్రీ మాతా వైష్ణో దేవి కట్రా (SVDK) కోసం అందుబాటులో ఉన్న రైలు ఎంపికలు:",
            "flight_hdr": "🙏 **జై మాతా ది!** జమ్మూ (IXJ) / శ్రీనగర్ (SXR) కోసం విమాన ఎంపికలు:",
            "bus_hdr": "🙏 **జై మాతా ది!** కట్రా / జమ్మూ కోసం బస్సు ఎంపికలు:",
            "plan_hdr": "🙏 **జై మాతా ది!** మీ యాత్ర కోసం అందుబాటులో ఉన్న రవాణా ఎంపికలు:",
            "dep": "బయలుదేరు సమయం", "arr": "చేరుకునే సమయం", "dur": "సమయం", "days": "రోజులు",
            "cls": "తరగతి", "fare": "ధర", "daily": "ప్రతిరోజూ", "hrs": "గంటలు", "mins": "నిమిషాలు",
            "irctc_note": "📌 **అధికారిక IRCTC బుకింగ్ సమాచారం:** అడ్వాన్స్ టికెట్లు 120 రోజుల ముందు **irctc.co.in** లో ప్రారంభమవుతాయి (తత్కాల్: AC 10:00 AM, నాన్-AC 11:00 AM).",
            "airline_note": "📌 **విమాన ప్రయాణ సూచన:** జమ్మూ విమానాశ్రయం (IXJ) కట్రా నుండి ~50 కి.మీ దూరంలో ఉంది (~1.5 గంటల ప్రయాణం).",
            "bus_note": "📌 **బస్సు ప్రయాణ సూచన:** ప్రభుత్వ JKRTC/HRTC మరియు డీలక్స్ బస్సులు కట్రా బస్టాండ్ వరకు అందుబాటులో ఉన్నాయి.",
        },
    }[target_lang]

    if isinstance(trains, list) and trains:
        lines = [lbl["train_hdr"], ""]
        for t in trains[:6]:
            if isinstance(t, dict):
                tno = t.get("train_number") or ""
                tname = t.get("train_name") or ""
                dep = t.get("departure_time") or "-"
                arr = t.get("arrival_time") or "-"
                dur_h = t.get("duration_hours")
                dur_m = t.get("duration_minutes")
                dur = f"{dur_h} {lbl['hrs']}" if dur_h else (f"{dur_m} {lbl['mins']}" if dur_m else "-")
                days = t.get("days_of_operation")
                days_str = ", ".join(days) if isinstance(days, list) and days else lbl["daily"]
                if isinstance(days, list) and "daily" in [str(x).lower() for x in days]:
                    days_str = lbl["daily"]
                classes = t.get("travel_classes")
                cls_str = "/".join(classes) if isinstance(classes, list) and classes else "-"
                orig_st = _translate_structured_phrase(t.get("origin_station_name") or "", target_lang)
                dest_st = t.get("destination_station_name") or "SVDK"
                lines.append(f"• **{tno} - {tname}**".strip(" -"))
                lines.append(f"  - **{lbl['dep']}:** {dep} ({orig_st}) → **{lbl['arr']}:** {arr} ({dest_st})")
                lines.append(f"  - **{lbl['dur']}:** {dur} | **{lbl['days']}:** {days_str} | **{lbl['cls']}:** {cls_str}")
        lines.append("")
        lines.append(lbl["irctc_note"])
        return "\n".join(lines)

    if isinstance(flights, list) and flights:
        lines = [lbl["flight_hdr"], ""]
        for f in flights[:5]:
            if isinstance(f, dict):
                fn = f.get("flight_no") or f.get("transport_no") or f.get("airline") or ""
                fare = f.get("price_inr") or (f"₹{f.get('price'):,}" if f.get("price") else (f"₹{f.get('indicative_fare_min'):,}" if f.get("indicative_fare_min") else "-"))
                dep = f.get("departure_time") or "-"
                arr = f.get("arrival_time") or "-"
                dur = f.get("duration_desc") or f.get("estimated_duration_desc") or ""
                dur_part = f" ({dur})" if dur else ""
                lines.append(f"• **{fn}** — **{lbl['fare']}:** {fare} | **{lbl['dep']}:** {dep} → **{lbl['arr']}:** {arr}{dur_part}")
        lines.append("")
        lines.append(lbl["airline_note"])
        return "\n".join(lines)

    if isinstance(buses, list) and buses:
        lines = [lbl["bus_hdr"], ""]
        for b in buses[:5]:
            if isinstance(b, dict):
                op = b.get("operator") or b.get("service_name") or "JKRTC"
                route = _translate_structured_phrase(b.get("route") or "", target_lang)
                fare = b.get("fare_inr") or (f"₹{b.get('fare')}" if b.get("fare") else "-")
                dep = b.get("departure_time") or b.get("departure") or "-"
                arr = b.get("arrival_time") or b.get("arrival") or "-"
                lines.append(f"• **{op}** ({route}) — **{lbl['fare']}:** {fare} | **{lbl['dep']}:** {dep} → **{lbl['arr']}:** {arr}")
        lines.append("")
        lines.append(lbl["bus_note"])
        return "\n".join(lines)

    if isinstance(options, list) and options:
        lines = [lbl["plan_hdr"], ""]
        for opt in options[:4]:
            if isinstance(opt, dict):
                tr = opt.get("transport") or opt.get("flight") or {}
                if not isinstance(tr, dict):
                    tr = {}
                op = tr.get("airline") or tr.get("operator") or tr.get("name") or opt.get("mode") or ""
                no = tr.get("flight_no") or tr.get("train_no") or tr.get("transport_no") or ""
                title = f"{op} {no}".strip() or _translate_structured_phrase(str(opt.get("mode") or "Option"), target_lang)
                dep = tr.get("departure") or tr.get("departure_time") or "-"
                arr = tr.get("arrival") or tr.get("arrival_time") or "-"
                total = opt.get("total_price") or tr.get("price") or tr.get("fare")
                price_part = f" — ₹{total:,}" if isinstance(total, (int, float)) else (f" — ₹{total}" if total else "")
                lines.append(f"• **{title}**{price_part} ({lbl['dep']}: {dep} → {lbl['arr']}: {arr})")
        return "\n".join(lines)

    return None


def _render_localized_booking_summary(res: Dict[str, Any], target_lang: str) -> Optional[str]:
    """Deterministically renders booking handoff / confirmation messages in hi/ur/pa."""
    action = res.get("action")
    intent = res.get("intent")
    status = res.get("status")
    is_booking = (
        action in ("NAVIGATE_TO_BOOKING", "BOOKING_CONFIRMATION_REQUIRED")
        or intent in ("BOOKING", "BOOKING_INTENT", "BOOKING_REVIEW")
        or status in ("NAVIGATE_TO_BOOKING", "CONFIRMATION_REQUIRED")
    )
    if not is_booking:
        return None
    req = res.get("request") if isinstance(res.get("request"), dict) else {}
    orig = _translate_structured_phrase(req.get("origin") or "", target_lang)
    dest = _translate_structured_phrase(req.get("destination") or "Katra", target_lang)
    pax = req.get("pax") or ""
    date_val = req.get("start_date") or ""
    bgt = res.get("budget_evaluation") or {}
    total = bgt.get("grand_total") if isinstance(bgt, dict) else None

    lbl_map = {
        "hi": {
            "hdr": "🙏 **जय माता दी!** आपकी यात्रा व दर्शन बुकिंग समीक्षा के लिए विवरण तैयार हैं।",
            "route": "मार्ग", "date": "यात्रा दिनांक", "pax": "यात्री संख्या", "budget": "अनुमानित कुल बजट",
            "note": "ℹ️ कोई भी बुकिंग आपकी स्पष्ट पुष्टि के बिना स्वतः पूरी नहीं होती। कृपया अगले चरण में विवरण जांचकर पुष्टि करें (सिम्युलेटेड / आधिकारिक पोर्टल सूचना सहित)।",
        },
        "ur": {
            "hdr": "🙏 **جے ماتا دی!** آپ کی یاترا اور درشن بکنگ کے جائزے کے لیے تفصیلات تیار ہیں۔",
            "route": "راستہ", "date": "سفر کی تاریخ", "pax": "یاتریوں کی تعداد", "budget": "متوقع کل بجٹ",
            "note": "ℹ️ کوئی بھی بکنگ آپ کی واضح تصدیق کے بغیر خودکار طور پر مکمل نہیں کی جاتی۔ براہ کرم اگلے مرحلے میں تفصیلات کی تصدیق کریں۔",
        },
        "pa": {
            "hdr": "🙏 **ਜੈ ਮਾਤਾ ਦੀ!** ਤੁਹਾਡੀ ਯਾਤਰਾ ਅਤੇ ਦਰਸ਼ਨ ਬੁਕਿੰਗ ਦੀ ਸਮੀਖਿਆ ਲਈ ਵੇਰਵੇ ਤਿਆਰ ਹਨ।",
            "route": "ਰਸਤਾ", "date": "ਯਾਤਰਾ ਤਾਰੀਖ", "pax": "ਯਾਤਰੀ ਗਿਣਤੀ", "budget": "ਅੰਦਾਜ਼ਨ ਕੁੱਲ ਬਜਟ",
            "note": "ℹ️ ਕੋਈ ਵੀ ਬੁਕਿੰਗ ਤੁਹਾਡੀ ਸਪੱਸ਼ਟ ਪੁਸ਼ਟੀ ਤੋਂ ਬਿਨਾਂ ਆਪਣੇ ਆਪ ਪੂਰੀ ਨਹੀਂ ਹੁੰਦੀ। ਕਿਰਪਾ ਕਰਕੇ ਅਗਲੇ ਕਦਮ ਵਿੱਚ ਵੇਰਵਿਆਂ ਦੀ ਜਾਂਚ ਕਰਕੇ ਪੁਸ਼ਟੀ ਕਰੋ।",
        },
        "as": {
            "hdr": "🙏 **জয় মাতা দি!** আপোনাৰ যাত্ৰা আৰু দৰ্শন বুকিং পৰ্যালোচনাৰ বাবে বিৱৰণ সাজু হৈছে।",
            "route": "পথ", "date": "যাত্ৰাৰ তাৰিখ", "pax": "যাত্ৰীৰ সংখ্যা", "budget": "আনুমানিক মুঠ বাজেট",
            "note": "ℹ️ আপোনাৰ স্পষ্ট অনুমোদন অবিহনে কোনো বুকিং স্বয়ংক্ৰিয়ভাৱে সম্পূৰ্ণ নহয়। অনুগ্ৰহ কৰি পৰৱৰ্তী স্তৰত বিৱৰণ পৰীক্ষা কৰি নিশ্চিত কৰক।",
        },
        "ta": {
            "hdr": "🙏 **ஜெய் மாதா தி!** உங்கள் யாத்திரை மற்றும் தரிசன முன்பதிவு சரிபார்ப்புக்கான விவரங்கள் தயாராக உள்ளன.",
            "route": "வழித்தடம்", "date": "பயணத் தேதி", "pax": "யாத்திரிகர்கள்", "budget": "மதிப்பிடப்பட்ட மொத்த பட்ஜெட்",
            "note": "ℹ️ உங்கள் வெளிப்படையான உறுதிப்படுத்தல் இன்றி எந்த முன்பதிவும் தானாக நிறைவடையாது. அடுத்த கட்டத்தில் விவரங்களைச் சரிபார்த்து உறுதிப்படுத்தவும்.",
        },
        "te": {
            "hdr": "🙏 **జై మాతా ది!** మీ యాత్ర మరియు దర్శన బుకింగ్ సమీక్ష కోసం వివరాలు సిద్ధంగా ఉన్నాయి.",
            "route": "మార్గం", "date": "ప్రయాణ తేదీ", "pax": "యాత్రికుల సంఖ్య", "budget": "అంచనా మొత్తం బడ్జెట్",
            "note": "ℹ️ మీ స్పష్టమైన నిర్ధారణ లేకుండా ఏ బుకింగ్ స్వయంచాలకంగా పూర్తి కాదు. దయచేసి తదుపరి దశలో వివరాలను పరిశీలించి నిర్ధారించండి.",
        },
    }
    if target_lang not in lbl_map:
        return None
    l = lbl_map[target_lang]
    lines = [l["hdr"], ""]
    if orig or dest:
        lines.append(f"• **{l['route']}:** {orig or '-'} → {dest}")
    if date_val:
        lines.append(f"• **{l['date']}:** {date_val}")
    if pax:
        lines.append(f"• **{l['pax']}:** {pax}")
    if total:
        lines.append(f"• **{l['budget']}:** ₹{total:,}" if isinstance(total, (int, float)) else f"• **{l['budget']}:** ₹{total}")
    lines.append("")
    lines.append(l["note"])
    return "\n".join(lines)


def _render_localized_needs_info(res: Dict[str, Any], target_lang: str) -> Optional[str]:
    """Localizes NEEDS_INFO / INVALID_DATE follow-up prompts into hi/ur/pa/as/ta/te."""
    status = res.get("status")
    intent = res.get("intent") or ""
    if status not in ("NEEDS_INFO", "INVALID_DATE"):
        return None
    if status == "INVALID_DATE":
        return {
            "hi": "🙏 **जय माता दी!** कृपया यात्रा की सही और आगामी दिनांक (जैसे DD-MM-YYYY) बताएं ताकि आगे की जानकारी निकाली जा सके।",
            "ur": "🙏 **جے ماتا دی!** براہ کرم سفر کی درست اور آئندہ تاریخ (مثلاً DD-MM-YYYY) بتائیں تاکہ درست معلومات فراہم کی جا سکیں۔",
            "pa": "🙏 **ਜੈ ਮਾਤਾ ਦੀ!** ਕਿਰਪਾ ਕਰਕੇ ਯਾਤਰਾ ਦੀ ਸਹੀ ਅਤੇ ਆਉਣ ਵਾਲੀ ਤਾਰੀਖ (ਜਿਵੇਂ DD-MM-YYYY) ਦੱਸੋ ਤਾਂ ਜੋ ਸਹੀ ਜਾਣਕਾਰੀ ਦਿੱਤੀ ਜਾ ਸਕੇ।",
            "as": "🙏 **জয় মাতা দি!** অনুগ্ৰহ কৰি সঠিক আৰু আগন্তুক যাত্ৰাৰ তাৰিখ (যেনে DD-MM-YYYY) জনাওক যাতে সঠিক তথ্য দিব পাৰোঁ।",
            "ta": "🙏 **ஜெய் மாதா தி!** சரியான வரவிருக்கும் பயணத் தேதியை (எ.கா. DD-MM-YYYY) வழங்கவும்.",
            "te": "🙏 **జై మాతా ది!** దయచేసి సరైన రాబోయే ప్రయాణ తేదీని (ఉదా. DD-MM-YYYY) తెలియజేయండి.",
        }.get(target_lang)
    if intent in ("TRAIN_SEARCH", "FLIGHT_SEARCH", "BUS_SEARCH", "TRIP_PLANNING"):
        return {
            "hi": "🙏 **जय माता दी!** कृपया बताएं कि आप किस **शहर** से यात्रा शुरू करना चाहते हैं (जैसे दिल्ली, चंडीगढ़, अमृतसर, मुंबई या पुणे)?",
            "ur": "🙏 **جے ماتا دی!** براہ کرم بتائیں کہ آپ کس **شہر** سے سفر شروع کرنا چاہتے ہیں (مثلاً دہلی، چنڈی گڑھ، امرتسر، ممبئی یا پونے)؟",
            "pa": "🙏 **ਜੈ ਮਾਤਾ ਦੀ!** ਕਿਰਪਾ ਕਰਕੇ ਦੱਸੋ ਕਿ ਤੁਸੀਂ ਕਿਸ **ਸ਼ਹਿਰ** ਤੋਂ ਸਫ਼ਰ ਸ਼ੁਰੂ ਕਰਨਾ ਚਾਹੁੰਦੇ ਹੋ (ਜਿਵੇਂ ਦਿੱਲੀ, ਚੰਡੀਗੜ੍ਹ, ਅੰਮ੍ਰਿਤਸਰ, ਮੁੰਬਈ ਜਾਂ ਪੁਣੇ)?",
            "as": "🙏 **জয় মাতা দি!** অনুগ্ৰহ কৰি জনাওক আপুনি কোন **চহৰৰ** পৰা যাত্ৰা আৰম্ভ কৰিব বিচাৰে (যেনে দিল্লী, চণ্ডীগড়, অমৃতসৰ, মুম্বাই বা পুনে)?",
            "ta": "🙏 **ஜெய் மாதா தி!** எந்த **நகரத்தில்** இருந்து பயணத்தைத் தொடங்க விரும்புகிறீர்கள் (எ.கா. டெல்லி, சண்டிகர், அமிர்தசரஸ், மும்பை அல்லது புனே)?",
            "te": "🙏 **జై మాతా ది!** మీరు ఏ **నగరం** నుండి ప్రయాణం ప్రారంభించాలనుకుంటున్నారో చెప్పండి (ఉదా. ఢిల్లీ, చండీగఢ్, అమృత్‌సర్, ముంబై లేదా పుణె)?",
        }.get(target_lang)
    # Generic safe NEEDS_INFO clarification when intent is absent or outside specialized allowlist
    return {
        "en": "🙏 **Jai Mata Di!** Could you please share a few more details about what travel information you need so I can help you accurately?",
        "hi": "🙏 **जय माता दी!** कृपया थोड़ा स्पष्ट बताएं कि आपको यात्रा से जुड़ी कौन-सी जानकारी चाहिए ताकि मैं आपकी सटीक सहायता कर सकूं?",
        "ur": "🙏 **جے ماتا دی!** براہ کرم تھوڑی وضاحت کریں کہ آپ کو سفر سے متعلق کون سی معلومات درکار ہیں تاکہ میں آپ کی درست رہنمائی کر سکوں؟",
        "pa": "🙏 **ਜੈ ਮਾਤਾ ਦੀ!** ਕਿਰਪਾ ਕਰਕੇ ਦੱਸੋ ਕਿ ਤੁਹਾਨੂੰ ਯਾਤਰਾ ਨਾਲ ਸਬੰਧਤ ਕਿਹੜੀ ਜਾਣਕਾਰੀ ਚਾਹੀਦੀ ਹੈ ਤਾਂ ਜੋ ਮੈਂ ਤੁਹਾਡੀ ਸਹੀ ਮਦਦ ਕਰ ਸਕਾਂ?",
        "as": "🙏 **জয় মাতা দি!** অনুগ্ৰহ কৰি আপোনাক যাত্ৰা সম্পৰ্কীয় কোনটো তথ্য লাগে অলপ স্পষ্টকৈ জনাওক যাতে মই আপোনাক সঠিকভাৱে সহায় কৰিব পাৰোঁ?",
        "ta": "🙏 **ஜெய் மாதா தி!** உங்களுக்குப் பயணம் தொடர்பான எந்தத் தகவல் தேவை என்பதைச் சற்றுத் தெளிவாகத் தெரிவிக்க முடியுமா, அதனால் நான் சரியாக உதவ முடியும்?",
        "te": "🙏 **జై మాతా ది!** మీకు ప్రయాణానికి సంబంధించి ఏ సమాచారం కావాలో కొంచెం వివరంగా తెలియజేస్తారా, తద్వారా నేను మీకు ఖచ్చితంగా సహాయం చేయగలను?",
    }.get(target_lang)


def get_localized_error_reply(target_lang: str, kind: str = "generic") -> str:
    """Returns localized API/streaming/tool error messages across all supported languages."""
    lang = target_lang if target_lang in SUPPORTED_LANGS else "en"
    table = {
        "generic": {
            "en": "An unexpected error occurred while processing the chat message.",
            "hi": "क्षमा करें, आपके संदेश को संसाधित करने में एक तकनीकी त्रुटि हुई। कृपया थोड़ी देर बाद पुनः प्रयास करें।",
            "ur": "معذرت، آپ کے پیغام پر کارروائی کرتے وقت ایک تکنیکی خرابی پیش آگئی۔ براہ کرم دوبارہ کوشش کریں۔",
            "pa": "ਮਾਫ਼ ਕਰਨਾ, ਤੁਹਾਡੇ ਸੁਨੇਹੇ ਨੂੰ ਪ੍ਰੋਸੈਸ ਕਰਨ ਵਿੱਚ ਤਕਨੀਕੀ ਗੜਬੜ ਆਈ ਹੈ। ਕਿਰਪਾ ਕਰਕੇ ਦੁਬਾਰਾ ਕੋਸ਼ਿਸ਼ ਕਰੋ।",
            "as": "ক্ষমা কৰিব, আপোনাৰ বাৰ্তা প্ৰক্ৰিয়াকৰণ কৰোঁতে কাৰিকৰী সমস্যা হৈছে। অনুগ্ৰহ কৰি কিছু সময়ৰ পাছত পুনৰ চেষ্টা কৰক।",
            "ta": "மன்னிக்கவும், உங்கள் செய்தியைச் செயலாக்கும்போது தொழில்நுட்ப பிழை ஏற்பட்டது. சிறிது நேரத்திற்குப் பிறகு மீண்டும் முயற்சிக்கவும்.",
            "te": "క్షమించండి, మీ సందేశాన్ని ప్రాసెస్ చేయడంలో సాంకేతిక లోపం ఏర్పడింది. దయచేసి కాసేపటి తర్వాత మళ్లీ ప్రయత్నించండి.",
        },
        "stream": {
            "en": "An error occurred while streaming the response.",
            "hi": "क्षमा करें, उत्तर स्ट्रीम करते समय अस्थायी समस्या आई। कृपया पुनः प्रयास करें।",
            "ur": "معذرت، جواب موصول کرتے وقت عارضی خرابی پیش آگئی۔ براہ کرم دوبارہ کوشش کریں۔",
            "pa": "ਮਾਫ਼ ਕਰਨਾ, ਜਵਾਬ ਪ੍ਰਾਪਤ ਕਰਦੇ ਸਮੇਂ ਅਸਥਾਈ ਸਮੱਸਿਆ ਆਈ। ਕਿਰਪਾ ਕਰਕੇ ਦੁਬਾਰਾ ਕੋਸ਼ਿਸ਼ ਕਰੋ।",
            "as": "ক্ষমা কৰিব, উত্তৰ প্ৰাপ্ত কৰোঁতে অস্থায়ী সমস্যা হৈছে। অনুগ্ৰহ কৰি পুনৰ চেষ্টা কৰক।",
            "ta": "மன்னிக்கவும், பதிலைப் பெறும்போது தற்காலிகப் பிழை ஏற்பட்டது. தயவுசெய்து மீண்டும் முயற்சிக்கவும்.",
            "te": "క్షమించండి, సమాధానాన్ని పొందుతున్నప్పుడు తాత్కాలిక అంతరాయం ఏర్పడింది. దయచేసి మళ్లీ ప్రయత్నించండి.",
        },
        "unavailable": {
            "en": "Pilgrimage services are temporarily unavailable. Please try again shortly or check maavaishnodevi.org.",
            "hi": "क्षमा करें, अभी यह यात्रा सेवा अस्थायी रूप से अनुपलब्ध है। कृपया थोड़ी देर बाद प्रयास करें या maavaishnodevi.org देखें।",
            "ur": "معذرت، یہ یاترا سروس فی الحال عارضی طور پر دستیاب نہیں ہے۔ براہ کرم کچھ دیر بعد کوشش کریں یا maavaishnodevi.org دیکھیں۔",
            "pa": "ਮਾਫ਼ ਕਰਨਾ, ਇਹ ਯਾਤਰਾ ਸੇਵਾ ਫਿਲਹਾਲ ਅਸਥਾਈ ਤੌਰ 'ਤੇ ਉਪਲਬਧ ਨਹੀਂ ਹੈ। ਕਿਰਪਾ ਕਰਕੇ ਥੋੜ੍ਹੀ ਦੇਰ ਬਾਅਦ ਕੋਸ਼ਿਸ਼ ਕਰੋ ਜਾਂ maavaishnodevi.org ਦੇਖੋ।",
            "as": "ক্ষমা কৰিব, এই যাত্ৰা সেৱা সাময়িকভাৱে উপলব্ধ নহয়। অনুগ্ৰহ কৰি অলপ পাছত পুনৰ চেষ্টা কৰক বা maavaishnodevi.org চাওক।",
            "ta": "மன்னிக்கவும், இந்த யாத்திரை சேவை தற்காலிகமாக கிடைக்கவில்லை. சிறிது நேரத்திற்குப் பிறகு முயற்சிக்கவும் அல்லது maavaishnodevi.org பார்க்கவும்.",
            "te": "క్షమించండి, ఈ యాత్ర సేవ తాత్కాలికంగా అందుబాటులో లేదు. కాసేపటి తర్వాత మళ్లీ ప్రయత్నించండి లేదా maavaishnodevi.org చూడండి.",
        },
    }
    return table.get(kind, table["generic"])[lang]


def render_localized_structured_summary(res: Dict[str, Any], target_lang: str) -> Optional[str]:
    """Deterministically localizes structured payloads preserving exact figures and official identifiers."""
    if not isinstance(res, dict) or target_lang not in SUPPORTED_LANGS or target_lang == "en":
        return None
    if res.get("weather"):
        return render_localized_weather_reply(res["weather"], target_lang)

    needs_info_msg = _render_localized_needs_info(res, target_lang)
    if needs_info_msg:
        return needs_info_msg

    # Render verified contacts cleanly in target script
    contacts = res.get("verified_contacts")
    if isinstance(contacts, list) and contacts:
        hdrs = {
            "hi": "🙏 **जय माता दी!** श्री माता वैष्णो देवी श्राइन बोर्ड की सत्यापित संपर्क जानकारी:",
            "ur": "🙏 **جے ماتا دی!** شری ماتا ویشنو دیوی شرائن بورڈ کے مستند رابطہ نمبرز:",
            "pa": "🙏 **ਜੈ ਮਾਤਾ ਦੀ!** ਸ੍ਰੀ ਮਾਤਾ ਵੈਸ਼ਨੋ ਦੇਵੀ ਸ਼੍ਰਾਈਨ ਬੋਰਡ ਦੇ ਪ੍ਰਮਾਣਿਤ ਸੰਪਰਕ ਵੇਰਵੇ:",
            "as": "🙏 **জয় মাতা দি!** শ্ৰী মাতা বৈষ্ণো দেৱী শ্ৰাইন ব'ৰ্ডৰ সত্যাপিত যোগাযোগ নম্বৰসমূহ:",
            "ta": "🙏 **ஜெய் மாதா தி!** ஸ்ரீ மாதா வைஷ்ணோ தேவி ஷிரைன் போர்டு சரிபார்க்கப்பட்ட தொடர்பு எண்கள்:",
            "te": "🙏 **జై మాతా ది!** శ్రీ మాతా వైష్ణో దేవి ష్రైన్ బోర్డు ధృవీకరించిన సంప్రదింపు వివరాలు:",
        }[target_lang]
        lines = [hdrs, ""]
        for c in contacts[:6]:
            if isinstance(c, dict):
                title = _translate_structured_phrase(c.get("title") or c.get("service") or c.get("name") or "", target_lang)
                phone = c.get("phone") or c.get("helpline") or c.get("contact") or ""
                url = c.get("url") or ""
                part = f"• **{title}:** {phone}".strip()
                if url:
                    part += f" ({url})"
                lines.append(part)
        rendered = "\n".join(lines)
        if validate_reply_script_purity(rendered, target_lang).get("is_pure"):
            return rendered

    # Render operational notices cleanly in target script
    notices = res.get("operational_notices")
    if isinstance(notices, list) and notices:
        hdrs = {
            "hi": "🙏 **जय माता दी!** यात्रा मार्ग व सेवाओं के आधिकारिक संचालन सूचना विवरण:",
            "ur": "🙏 **جے ماتا دی!** یاترا راستے اور خدمات سے متعلق سرکاری اطلاعات:",
            "pa": "🙏 **ਜੈ ਮਾਤਾ ਦੀ!** ਯਾਤਰਾ ਮਾਰਗ ਅਤੇ ਸੇਵਾਵਾਂ ਬਾਰੇ ਅਧਿਕਾਰਤ ਸੂਚਨਾਵਾਂ:",
            "as": "🙏 **জয় মাতা দি!** যাত্ৰা পথ আৰু সেৱাসমূহৰ আনুষ্ঠানিক জাননীসমূহ:",
            "ta": "🙏 **ஜெய் மாதா தி!** யாத்திரை பாதை மற்றும் சேவைகளுக்கான அதிகாரப்பூர்வ அறிவிப்புகள்:",
            "te": "🙏 **జై మాతా ది!** యాత్ర మార్గం మరియు సేవలకు సంబంధించిన అధికారిక ప్రకటనలు:",
        }[target_lang]
        lines = [hdrs, ""]
        for n in notices[:5]:
            if isinstance(n, dict):
                title = _translate_structured_phrase(n.get("title") or n.get("notice_title") or n.get("category") or "", target_lang)
                status = _translate_structured_phrase(n.get("status") or "", target_lang)
                detail = _translate_structured_phrase(n.get("translated_summary") or n.get("details") or n.get("summary") or n.get("notice_text") or "", target_lang)
                if not validate_reply_script_purity(detail, target_lang).get("is_pure"):
                    detail = status
                status_part = f" ({status})" if status else ""
                line = f"• **{title}**{status_part}"
                if detail and detail != status:
                    line += f" — {detail}"
                lines.append(line)
        return "\n".join(lines)

    # Render booking gate / handoff summary before transport/itinerary fallback
    booking_msg = _render_localized_booking_summary(res, target_lang)
    if booking_msg:
        return booking_msg

    # Render train / flight / bus / plan transport options cleanly in target script
    transport_msg = _render_localized_transport_options(res, target_lang)
    if transport_msg:
        return transport_msg

    # Render hotel options cleanly in target script
    plan = res.get("plan") if isinstance(res.get("plan"), dict) else {}
    hotels = res.get("available_hotels") or plan.get("available_hotels") or (res.get("hotel") if isinstance(res.get("hotel"), list) else None)
    if isinstance(hotels, list) and hotels:
        hdrs = {
            "hi": "🙏 **जय माता दी!** कटरा व भवन क्षेत्र के सत्यापित ठहरने के विकल्प:",
            "ur": "🙏 **جے ماتا دی!** کٹرا اور بھون کے تصدیق شدہ رہائشی اختیارات:",
            "pa": "🙏 **ਜੈ ਮਾਤਾ ਦੀ!** ਕਟਰਾ ਅਤੇ ਭਵਨ ਵਿੱਚ ਠਹਿਰਨ ਦੇ ਪ੍ਰਮਾਣਿਤ ਵਿਕਲਪ:",
            "as": "🙏 **জয় মাতা দি!** কাটৰা আৰু ভৱন অঞ্চলত থকাৰ সত্যাপিত ব্যৱস্থাসমূহ:",
            "ta": "🙏 **ஜெய் மாதா தி!** கட்ரா மற்றும் பவன் பகுதியில் சரிபார்க்கப்பட்ட தங்குமிடங்கள்:",
            "te": "🙏 **జై మాతా ది!** కట్రా మరియు భవన్ ప్రాంతంలో ధృవీకరించబడిన వసతి ఎంపికలు:",
        }[target_lang]
        night_lbl = {
            "hi": "प्रति रात", "ur": "فی رات", "pa": "ਪ੍ਰਤੀ ਰਾਤ",
            "as": "প্ৰতি নিশা", "ta": "ஒரு இரவுக்கு", "te": "రాత్రికి",
        }[target_lang]
        lines = [hdrs, ""]
        for h in hotels[:6]:
            if isinstance(h, dict):
                name = h.get("name") or ""
                loc = _translate_structured_phrase(h.get("location") or "", target_lang)
                price = h.get("price_per_night") or h.get("price") or ""
                price_part = f" — ₹{price} {night_lbl}" if price else ""
                loc_part = f" ({loc})" if loc else ""
                lines.append(f"• **{name}**{loc_part}{price_part}")
        return "\n".join(lines)

    # Render itinerary days cleanly in target script (translating common English day themes/locations)
    itin = res.get("itinerary") or plan.get("itinerary")
    if isinstance(itin, list) and itin:
        hdrs = {
            "hi": "🙏 **जय माता दी!** आपका वैष्णो देवी दिन-वार यात्रा कार्यक्रम:",
            "ur": "🙏 **جے ماتا دی!** آپ کا ویشنو دیوی دن وار سفری پروگرام:",
            "pa": "🙏 **ਜੈ ਮਾਤਾ ਦੀ!** ਤੁਹਾਡਾ ਵੈਸ਼ਨੋ ਦੇਵੀ ਦਿਨ-ਵਾਰ ਯਾਤਰਾ ਪ੍ਰੋਗਰਾਮ:",
            "as": "🙏 **জয় মাতা দি!** আপোনাৰ বৈষ্ণো দেৱী দিন অনুসাৰে যাত্ৰা সূচী:",
            "ta": "🙏 **ஜெய் மாதா தி!** உங்கள் வைஷ்ணோ தேவி நாள் வாரியான பயணத் திட்டம்:",
            "te": "🙏 **జై మాతా ది!** మీ వైష్ణో దేవి రోజువారీ యాత్ర ప్రణాళిక:",
        }[target_lang]
        day_word = {
            "hi": "दिन", "ur": "دن", "pa": "ਦਿਨ",
            "as": "দিন", "ta": "நாள்", "te": "రోజు",
        }[target_lang]
        budget = res.get("budget_evaluation") or plan.get("budget_evaluation") or {}
        total = budget.get("grand_total") or budget.get("estimated_total") if isinstance(budget, dict) else None
        lines = [hdrs, ""]
        for idx, d in enumerate(itin[:7], start=1):
            if isinstance(d, dict):
                dnum = d.get("day") or idx
                dtitle_raw = d.get("title") or d.get("theme") or ""
                dtitle = _translate_structured_phrase(dtitle_raw, target_lang)
                if dtitle and not validate_reply_script_purity(dtitle, target_lang).get("is_pure"):
                    dtitle = {
                        "hi": "यात्रा, दर्शन व विश्राम कार्यक्रम",
                        "ur": "یاترا، درشن اور آرام کا پروگرام",
                        "pa": "ਯਾਤਰਾ, ਦਰਸ਼ਨ ਅਤੇ ਆਰਾਮ ਪ੍ਰੋਗਰਾਮ",
                        "as": "যাত্ৰা, দৰ্শন আৰু জিৰণি কাৰ্যসূচী",
                        "ta": "பயணம், தரிசனம் மற்றும் ஓய்வுத் திட்டம்",
                        "te": "ప్రయాణం, దర్శనం మరియు విశ్రాంతి కార్యక్రమం",
                    }[target_lang]
                lines.append(f"• **{day_word} {dnum}:** {dtitle}")
        if total:
            tot_lbl = {
                "hi": "अनुमानित कुल बजट", "ur": "متوقع کل بجٹ", "pa": "ਅੰਦਾਜ਼ਨ ਕੁੱਲ ਬਜਟ",
                "as": "আনুমানিক মুঠ বাজেট", "ta": "மதிப்பிடப்பட்ட மொத்த செலவு", "te": "అంచనా మొత్తం బడ్జెట్",
            }[target_lang]
            lines.append(f"\n💰 **{tot_lbl}:** ₹{total}")
        return "\n".join(lines)

    return None


def localize_fallback_reply(res: Dict[str, Any], user_text: str, target_lang: str) -> Dict[str, Any]:
    """
    Ensures deterministic orchestrator fallback responses respect non-English languages
    instead of dropping back to English-only boilerplate or mixed scripts, while preserving
    100% factual and numerical parity across structured payloads.
    """
    if not isinstance(res, dict) or target_lang not in SUPPORTED_LANGS or target_lang == "en":
        return res

    # Always prioritize canonical structured weather rendering when weather data is present
    # so numeric values, dates, elevations, and advisories are identical across all supported languages.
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
        "as": (
            "🙏 **জয় মাতা দি!** মই শ্ৰী মাতা বৈষ্ণো দেৱী যাত্ৰা (RFID পৰ্চি, হেলিকপ্টাৰ, বেটাৰী কাৰ, ট্ৰেইন/বাছ/ফ্লাইট, কাটৰা হোটেল, "
            "জম্মু-কাশ্মীৰ দৰ্শন আৰু ভ্ৰমণ সূচী) ত আপোনাক সহায় কৰিবলৈ সাজু আছোঁ। অনুগ্ৰহ কৰি আপোনাৰ প্ৰশ্ন বা চহৰ জনাওক।"
        ),
        "ta": (
            "🙏 **ஜெய் மாதா தி!** ஸ்ரீ மாதா வைஷ்ணோ தேவி யாத்திரை (RFID பர்சி, ஹெலிகாப்டர், பேட்டரி கார், ரயில்/பேருந்து/விமானம், கட்ரா விடுதி, "
            "ஜம்மு-காஷ்மீர் தரிசனம் மற்றும் பயணத் திட்டம்) குறித்து உதவ நான் தயாராக உள்ளேன். தயவுசெய்து உங்கள் கேள்வி அல்லது நகரத்தைத் தெரிவிக்கவும்."
        ),
        "te": (
            "🙏 **జై మాతా ది!** శ్రీ మాతా వైష్ణో దేవి యాత్ర (RFID పర్చి, హెలికాప్టర్, బ్యాటరీ కారు, రైలు/బస్సు/విమానం, కట్రా హోటల్, "
            "జమ్మూ-కశ్మీర్ దర్శనం మరియు ప్రయాణ ప్రణాళిక) కోసం మీకు సహాయం చేయడానికి నేను సిద్ధంగా ఉన్నాను. దయచేసి మీ ప్రశ్న లేదా నగరం తెలియజేయండి."
        ),
    }
    res["reply"] = generic_prompts[target_lang]
    return res


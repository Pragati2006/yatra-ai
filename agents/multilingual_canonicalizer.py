"""
agents/multilingual_canonicalizer.py
Shared deterministic multilingual concept & location canonicalizer for Yatra AI.

Maps Hindi (Devanagari), Urdu (Perso-Arabic), Punjabi (Gurmukhi), and common
Romanized terms/places to canonical English concept tokens and pilgrimage location
keys so intent detection, RAG domain classification, tool selection, and weather
location resolution operate on ONE identical canonical representation regardless
of user language. Never alters the original user_text shown to the user or LLM.
"""

import re
from typing import Dict, List, Tuple

_UNICODE_DIGIT_TABLES = (
    ("०१२३४५६७८९", "0123456789"),  # Devanagari (hi)
    ("۰۱۲۳۴۵۶۷۸۹", "0123456789"),  # Perso-Arabic (ur)
    ("٠١٢٣٤٥٦٧٨٩", "0123456789"),  # Eastern Arabic
    ("੦੧੨੩੪੫੬੭੮੯", "0123456789"),  # Gurmukhi (pa)
    ("০১২৩৪৫৬৭৮৯", "0123456789"),  # Assamese / Bengali (as)
    ("௦௧௨௩௪௫௬௭௮௯", "0123456789"),  # Tamil (ta)
    ("౦౧౨౩౪౫౬౭౮౯", "0123456789"),  # Telugu (te)
)
_DIGIT_TRANSLATION = str.maketrans(
    "".join(src for src, _ in _UNICODE_DIGIT_TABLES),
    "".join(dst for _, dst in _UNICODE_DIGIT_TABLES),
)


def normalize_unicode_digits(text: str) -> str:
    """Normalizes Devanagari, Perso-Arabic, Gurmukhi, Assamese, Tamil, and Telugu numerals to ASCII."""
    if not text or not isinstance(text, str):
        return ""
    return text.translate(_DIGIT_TRANSLATION)


# Canonical pilgrimage locations & regional tourism destinations across hi, ur, pa, and Romanized variants.
MULTILINGUAL_PLACE_ALIASES: Tuple[Tuple[str, str], ...] = (
    # Core trek weather / pilgrimage stations
    ("कटरा", "katra"),
    ("कटड़ा", "katra"),
    ("کٹرا", "katra"),
    ("ਕਟਰਾ", "katra"),
    ("ਕੱਟੜਾ", "katra"),
    ("अर्धकुवारी", "ardhkuwari"),
    ("अर्धकुंवारी", "ardhkuwari"),
    ("अधकुवारी", "ardhkuwari"),
    ("गर्भ जून", "ardhkuwari garbh joon"),
    ("गर्भजून", "ardhkuwari garbh joon"),
    ("اردھ کنواری", "ardhkuwari"),
    ("اردھکواری", "ardhkuwari"),
    ("گربھ جون", "ardhkuwari garbh joon"),
    ("ਅਰਧਕੁਵਾਰੀ", "ardhkuwari"),
    ("ਅਰਧਕੁਵੰਰੀ", "ardhkuwari"),
    ("ਅਧਕੁਵਾਰੀ", "ardhkuwari"),
    ("ਗਰਭ ਜੂਨ", "ardhkuwari garbh joon"),
    ("भवन", "bhawan"),
    ("वैष्णो देवी भवन", "vaishno devi bhawan"),
    ("माता वैष्णो देवी", "vaishno devi"),
    ("वैष्णो देवी", "vaishno devi"),
    ("بھون", "bhawan"),
    ("ماتا ویشنو دیوی", "vaishno devi"),
    ("ویشنو دیوی", "vaishno devi"),
    ("ਭਵਨ", "bhawan"),
    ("ਵੈਸ਼ਨੋ ਦੇਵੀ", "vaishno devi"),
    ("ਮਾਤਾ ਵੈਸ਼ਨੋ ਦੇਵੀ", "vaishno devi"),
    ("भैरों", "bhairon"),
    ("भैरवनाथ", "bhairavnath bhairon"),
    ("भैरव", "bhairon"),
    ("بھیروں", "bhairon"),
    ("بھیروناتھ", "bhairavnath bhairon"),
    ("ਭੈਰੋਂ", "bhairon"),
    ("ਭੈਰਵਨਾਥ", "bhairavnath bhairon"),
    ("बाणगंगा", "banganga"),
    ("بان گنگا", "banganga"),
    ("ਬਾਨਗੰਗਾ", "banganga"),
    ("चरण पादुका", "charan paduka"),
    ("چرن پادکا", "charan paduka"),
    ("ਚਰਨ ਪਾਦੁਕਾ", "charan paduka"),
    ("सांझीछत", "sanjichhat"),
    ("सांझी छत", "sanjichhat"),
    ("سانجھی چھت", "sanjichhat"),
    ("ਸਾਂਝੀਛੱਤ", "sanjichhat"),
    ("ताराकोट", "tarakote marg"),
    ("تارا کوٹ", "tarakote marg"),
    ("ਤਾਰਾਕੋਟ", "tarakote marg"),
    ("ताराकोट मार्ग", "tarakote marg"),
    # Regional J&K destinations
    ("शिव खोरी", "shiv khori"),
    ("شیو کھوری", "shiv khori"),
    ("ਸ਼ਿਵ ਖੋਰੀ", "shiv khori"),
    ("पटनीटॉप", "patnitop"),
    ("پٹنی ٹاپ", "patnitop"),
    ("ਪਟਨੀਟੌਪ", "patnitop"),
    ("पत्नीटॉप", "patnitop"),
    ("जम्मू", "jammu"),
    ("جموں", "jammu"),
    ("ਜੰਮੂ", "jammu"),
    ("श्रीनगर", "srinagar"),
    ("سرینگر", "srinagar"),
    ("سری نگر", "srinagar"),
    ("ਸ਼੍ਰੀਨਗਰ", "srinagar"),
    ("ਸ੍ਰੀਨਗਰ", "srinagar"),
    ("गुलमर्ग", "gulmarg"),
    ("گلمرگ", "gulmarg"),
    ("ਗੁਲਮਰਗ", "gulmarg"),
    ("पहलगाम", "pahalgam"),
    ("پہلگام", "pahalgam"),
    ("ਪਹਿਲਗਾਮ", "pahalgam"),
    ("सोनमर्ग", "sonamarg"),
    ("سونمرگ", "sonamarg"),
    ("ਸੋਨਮਰਗ", "sonamarg"),
    ("डल झील", "dal lake"),
    ("ڈل جھیل", "dal lake"),
    ("ਡਲ ਝੀਲ", "dal lake"),
    ("मानसर", "mansar lake"),
    ("مانسر", "mansar lake"),
    ("ਮਾਨਸਰ", "mansar lake"),
    ("बाहु किला", "bahu fort"),
    ("باہو قلعہ", "bahu fort"),
    ("ਬਾਹੂ ਕਿਲ੍ਹਾ", "bahu fort"),
    ("रघुनाथ", "raghunath temple"),
    ("رگھوناتھ", "raghunath temple"),
    ("ਰਘੁਨਾਥ", "raghunath temple"),
    ("बाबा धनसार", "baba dhansar"),
    ("بابا دھنسار", "baba dhansar"),
    ("ਬਾਬਾ ਧਨਸਾਰ", "baba dhansar"),
    # Origin cities commonly queried
    ("दिल्ली", "delhi"),
    ("नई दिल्ली", "new delhi"),
    ("دہلی", "delhi"),
    ("نئی دہلی", "new delhi"),
    ("ਦਿੱਲੀ", "delhi"),
    ("ਨਵੀਂ ਦਿੱਲੀ", "new delhi"),
    ("चंडीगढ़", "chandigarh"),
    ("چنڈی گڑھ", "chandigarh"),
    ("ਚੰਡੀਗੜ੍ਹ", "chandigarh"),
    ("अमृतसर", "amritsar"),
    ("امرتسر", "amritsar"),
    ("ਅੰਮ੍ਰਿਤਸਰ", "amritsar"),
    ("जयपुर", "jaipur"),
    ("جے پور", "jaipur"),
    ("ਜੈਪੁਰ", "jaipur"),
    ("लखनऊ", "lucknow"),
    ("لکھنؤ", "lucknow"),
    ("ਲਖਨਊ", "lucknow"),
    ("मुंबई", "mumbai"),
    ("ممبئی", "mumbai"),
    ("ਮੁੰਬਈ", "mumbai"),
    ("पुणे", "pune"),
    ("बेंगलुरु", "bangalore"),
    ("बैंगलोर", "bangalore"),
    ("चेन्नई", "chennai"),
    ("हैदराबाद", "hyderabad"),
    ("कोलकाता", "kolkata"),
    ("पटना", "patna"),
    ("भोपाल", "bhopal"),
    ("हरिद्वार", "haridwar"),
    ("پونے", "pune"),
    ("بنگلور", "bangalore"),
    ("چنئی", "chennai"),
    ("حیدرآباد", "hyderabad"),
    ("کولکاتہ", "kolkata"),
    ("پٹنہ", "patna"),
    ("بھوپال", "bhopal"),
    ("ہریدوار", "haridwar"),
    ("ਪੁਣੇ", "pune"),
    ("ਬੰਗਲੌਰ", "bangalore"),
    ("ਚੇਨਈ", "chennai"),
    ("ਹੈਦਰਾਬਾਦ", "hyderabad"),
    ("ਕੋਲਕਾਤਾ", "kolkata"),
    ("ਪਟਨਾ", "patna"),
    ("ਹਰਿਦੁਆਰ", "haridwar"),
    ("ਜੈਪੁਰ", "jaipur"),
    ("ਲਖਨਊ", "lucknow"),
    # Assamese (অসমীয়া)
    ("কাটৰা", "katra"),
    ("গুৱাহাটী", "guwahati"),
    ("গুৱাহাটীৰ", "guwahati"),
    ("অসম", "assam"),
    ("জয়পুৰ", "jaipur"),
    ("লক্ষ্ণৌ", "lucknow"),
    ("কলকাতা", "kolkata"),
    ("চেন্নাই", "chennai"),
    ("হায়দৰাবাদ", "hyderabad"),
    ("বাংগালোৰ", "bangalore"),
    ("অৰ্ধকুৱাঁৰী", "ardhkuwari"),
    ("ভৱন", "bhawan"),
    ("বৈষ্ণো দেৱী", "vaishno devi"),
    ("ভৈৰৱ", "bhairon"),
    ("ভৈৰৱনাথ", "bhairavnath bhairon"),
    ("বাণগংগা", "banganga"),
    ("সাঞ্ঝীছত", "sanjichhat"),
    ("তাৰাকোট", "tarakote marg"),
    ("শিৱ খোৰী", "shiv khori"),
    ("পাটনীটপ", "patnitop"),
    ("জম্মু", "jammu"),
    ("শ্ৰীনগৰ", "srinagar"),
    ("গুলমৰ্গ", "gulmarg"),
    ("পহলগাম", "pahalgam"),
    ("সোণামৰ্গ", "sonamarg"),
    ("ডাল হ্ৰদ", "dal lake"),
    ("দিল্লী", "delhi"),
    ("নতুন দিল্লী", "new delhi"),
    ("চণ্ডীগড়", "chandigarh"),
    ("অমৃতসৰ", "amritsar"),
    ("মুম্বাই", "mumbai"),
    ("পুনে", "pune"),
    # Tamil (தமிழ்)
    ("கட்ரா", "katra"),
    ("அர்த்குவாரி", "ardhkuwari"),
    ("பவன்", "bhawan"),
    ("வைஷ்ணோ தேவி", "vaishno devi"),
    ("பைரவர்", "bhairon"),
    ("பைரவநாதர்", "bhairavnath bhairon"),
    ("பாங்கங்கா", "banganga"),
    ("சஞ்சிச்சத்", "sanjichhat"),
    ("தாராகோட்", "tarakote marg"),
    ("சிவ கோரி", "shiv khori"),
    ("பட்னிடாப்", "patnitop"),
    ("ஜம்மு", "jammu"),
    ("ஸ்ரீநகர்", "srinagar"),
    ("குல்மார்க்", "gulmarg"),
    ("பஹல்காம்", "pahalgam"),
    ("சோன்மார்க்", "sonamarg"),
    ("தால் ஏரி", "dal lake"),
    ("டெல்லி", "delhi"),
    ("புது டெல்லி", "new delhi"),
    ("சண்டிகர்", "chandigarh"),
    ("அமிர்தசரஸ்", "amritsar"),
    ("மும்பை", "mumbai"),
    ("புனே", "pune"),
    ("சென்னை", "chennai"),
    ("சென்னைய", "chennai"),
    ("ஹைதராபாத்", "hyderabad"),
    ("பெங்களூரு", "bangalore"),
    ("கொல்கத்தா", "kolkata"),
    ("ஜெய்ப்பூர்", "jaipur"),
    ("லக்னோ", "lucknow"),
    # Telugu (తెలుగు)
    ("కట్రా", "katra"),
    ("హైదరాబాద్", "hyderabad"),
    ("విజయవాడ", "vijayawada"),
    ("విశాఖపట్నం", "visakhapatnam"),
    ("చెన్నై", "chennai"),
    ("బెంగళూరు", "bangalore"),
    ("కోల్‌కతా", "kolkata"),
    ("జైపూర్", "jaipur"),
    ("లక్నో", "lucknow"),
    ("అర్ధకువారీ", "ardhkuwari"),
    ("భవన్", "bhawan"),
    ("వైష్ణో దేవి", "vaishno devi"),
    ("భైరవ", "bhairon"),
    ("భైరవనాథ్", "bhairavnath bhairon"),
    ("బాణగంగా", "banganga"),
    ("సాంజీఛత్", "sanjichhat"),
    ("తారాకోట్", "tarakote marg"),
    ("శివ ఖోరీ", "shiv khori"),
    ("పట్నీటాప్", "patnitop"),
    ("జమ్మూ", "jammu"),
    ("శ్రీనగర్", "srinagar"),
    ("గుల్‌మార్గ్", "gulmarg"),
    ("పహల్గామ్", "pahalgam"),
    ("సోన్‌మార్గ్", "sonamarg"),
    ("దాల్ సరస్సు", "dal lake"),
    ("ఢిల్లీ", "delhi"),
    ("న్యూఢిల్లీ", "new delhi"),
    ("చండీగఢ్", "chandigarh"),
    ("అమృత్‌సర్", "amritsar"),
    ("ముంబై", "mumbai"),
    ("పుణె", "pune"),
)

# Canonical domain / intent / date / action concepts across hi, ur, pa, and Romanized forms.
MULTILINGUAL_CONCEPT_ALIASES: Tuple[Tuple[str, str], ...] = (
    # Weather & relative dates
    ("मौसम", "weather forecast"),
    ("तापमान", "temperature"),
    ("बारिश", "rain"),
    ("वर्षा", "rain"),
    ("बर्फबारी", "snow"),
    ("बर्फ", "snow"),
    ("ठंड", "cold"),
    ("सर्दी", "cold winter"),
    ("जलवायु", "climate"),
    ("موسم", "weather forecast"),
    ("درجہ حرارت", "temperature"),
    ("بارش", "rain"),
    ("برفباری", "snow"),
    ("برف", "snow"),
    ("ٹھنڈ", "cold"),
    ("سردی", "cold winter"),
    ("پیش گوئی", "forecast"),
    ("ਮੌਸਮ", "weather forecast"),
    ("ਤਾਪਮਾਨ", "temperature"),
    ("ਮੀਂਹ", "rain"),
    ("ਬਰਫ਼ਬਾਰੀ", "snow"),
    ("ਬਰਫ਼", "snow"),
    ("ਠੰਡ", "cold"),
    ("ਸਰਦੀ", "cold winter"),
    ("ਭਵਿੱਖਬਾਣੀ", "forecast"),
    ("mausam", "weather forecast"),
    ("tapman", "temperature"),
    ("barish", "rain"),
    ("thand", "cold"),
    ("thandi", "cold"),
    ("परसों", "day after tomorrow"),
    ("پرسوں", "day after tomorrow"),
    ("ਪਰਸੋਂ", "day after tomorrow"),
    ("आज", "today"),
    ("آج", "today"),
    ("ਅੱਜ", "today"),
    ("कल", "tomorrow"),
    ("کل", "tomorrow"),
    ("ਕੱਲ੍ਹ", "tomorrow"),
    ("सभी स्थानों", "all locations"),
    ("सभी जगह", "all locations"),
    ("پورا راستہ", "entire route"),
    ("تمام مقامات", "all locations"),
    ("ਸਾਰੀਆਂ ਥਾਵਾਂ", "all locations"),
    ("ਪੂਰਾ ਰਸਤਾ", "entire route"),
    # Transport: trains, flights, buses, trek modes
    ("वंदे भारत", "vande bharat train"),
    ("وندے بھارت", "vande bharat train"),
    ("ਵੰਦੇ ਭਾਰਤ", "vande bharat train"),
    ("ट्रेन", "train railway"),
    ("रेलगाड़ी", "train railway"),
    ("रेल", "train railway"),
    ("ٹرین", "train railway"),
    ("ریل", "train railway"),
    ("ٹ੍ਰੇਨ", "train railway"),
    ("ਟ੍ਰੇਨ", "train railway"),
    ("ਟਰੇਨ", "train railway"),
    ("ਰੇਲ", "train railway"),
    ("ਗੱਡੀ", "train"),
    ("फ्लाइट", "flight airport"),
    ("उड़ान", "flight airport"),
    ("हवाई जहाज", "flight airport"),
    ("हवाई", "flight"),
    ("فلائٹ", "flight airport"),
    ("پرواز", "flight airport"),
    ("ہوائی", "flight airport"),
    ("ਫਲਾਈਟ", "flight airport"),
    ("ਉਡਾਣ", "flight airport"),
    ("ਹਵਾਈ", "flight airport"),
    ("बस", "bus"),
    ("بس", "bus"),
    ("ਬੱਸ", "bus"),
    ("हेलीकॉप्टर", "helicopter"),
    ("ہیلی کاپٹر", "helicopter"),
    ("ਹੈਲੀਕਾਪਟਰ", "helicopter"),
    ("बैटरी कार", "battery car"),
    ("बीटरी कार", "battery car"),
    ("بیٹری کار", "battery car"),
    ("ਬੈਟਰੀ ਕਾਰ", "battery car"),
    ("रोपवे", "ropeway cable car"),
    ("روپ وے", "ropeway cable car"),
    ("ਰੋਪਵੇ", "ropeway cable car"),
    ("पालकी", "palki palanquin"),
    ("پالکی", "palki palanquin"),
    ("ਪਾਲਕੀ", "palki palanquin"),
    ("पिट्ठू", "pithoo"),
    ("घोड़ा", "pony"),
    ("خچر", "pony"),
    ("ਘੋੜਾ", "pony"),
    ("कैसे जाएं", "how to reach travel transport"),
    ("कैसे पहुंचें", "how to reach travel transport"),
    ("کیسے جائیں", "how to reach travel transport"),
    ("کیسے پہنچیں", "how to reach travel transport"),
    ("ਕਿਵੇਂ ਜਾਈਏ", "how to reach travel transport"),
    ("ਕਿਵੇਂ ਪਹੁੰਚੀਏ", "how to reach travel transport"),
    ("समय सारणी", "schedule timings"),
    ("लाइव स्थिति", "live running status"),
    ("لائیو اسٹیٹس", "live running status"),
    ("ਲਾਈਵ ਸਥਿਤੀ", "live running status"),
    ("समय", "timings schedule"),
    ("وقت", "timings schedule"),
    ("اوقات", "timings schedule"),
    ("ਸਮਾਂ", "timings schedule"),
    ("किराया", "fare ticket price"),
    ("کرایہ", "fare ticket price"),
    ("ਕਿਰਾਇਆ", "fare ticket price"),
    ("टिकट", "ticket"),
    ("ٹکٹ", "ticket"),
    ("ਟਿਕਟ", "ticket"),
    # Accommodation
    ("होटल", "hotel stay accommodation"),
    ("धर्मशाला", "dharamshala stay accommodation"),
    ("ठहरने", "stay accommodation"),
    ("रुकने", "stay accommodation"),
    ("कमरा", "room stay accommodation"),
    ("कमरे", "room stay accommodation"),
    ("आवास", "accommodation stay"),
    ("निवास", "bhavan stay accommodation"),
    ("ہوٹل", "hotel stay accommodation"),
    ("رہائش", "accommodation stay hotel"),
    ("ٹھہرنے", "stay accommodation"),
    ("کمرہ", "room stay accommodation"),
    ("قیام", "stay accommodation"),
    ("ਹੋਟਲ", "hotel stay accommodation"),
    ("ਠਹਿਰਨ", "stay accommodation hotel"),
    ("ਰਿਹਾਇਸ਼", "accommodation stay hotel"),
    ("ਕਮਰਾ", "room stay accommodation"),
    ("ਧਰਮਸ਼ਾਲਾ", "dharamshala stay accommodation"),
    # Registration / yatra / facilities / prohibited / elderly / sightseeing
    ("पर्ची", "yatra parchi rfid registration slip"),
    ("यात्रा पर्ची", "yatra parchi rfid registration slip"),
    ("रजिस्ट्रेशन", "rfid registration"),
    ("पंजीकरण", "rfid registration"),
    ("پرچی", "yatra parchi rfid registration slip"),
    ("یاترا پرچی", "yatra parchi rfid registration slip"),
    ("رجسٹریشن", "rfid registration"),
    ("ਪਰਚੀ", "yatra parchi rfid registration slip"),
    ("ਯਾਤਰਾ ਪਰਚੀ", "yatra parchi rfid registration slip"),
    ("ਰਜਿਸਟ੍ਰੇਸ਼ਨ", "rfid registration"),
    ("दर्शन", "darshan"),
    ("درشن", "darshan"),
    ("ਦਰਸ਼ਨ", "darshan"),
    ("आरती", "aarti"),
    ("آرتی", "aarti"),
    ("ਆਰਤੀ", "aarti"),
    ("लंगर", "langar free meal"),
    ("لنگر", "langar free meal"),
    ("ਲੰਗਰ", "langar free meal"),
    ("लॉकर", "locker cloakroom"),
    ("لاکر", "locker cloakroom"),
    ("ਲਾਕਰ", "locker cloakroom"),
    ("बुजुर्ग", "elderly senior citizen"),
    ("वरिष्ठ नागरिक", "senior citizen elderly"),
    ("بزرگ", "elderly senior citizen"),
    ("ਬਜ਼ੁਰਗ", "elderly senior citizen"),
    ("व्हीलचेयर", "wheelchair"),
    ("وہیل چیئر", "wheelchair"),
    ("ਵ੍ਹੀਲਚੇਅਰ", "wheelchair"),
    ("प्रतिबंधित", "prohibited banned items"),
    ("निषेध", "prohibited banned items"),
    ("मना", "prohibited not allowed"),
    ("ممنوع", "prohibited banned items"),
    ("ਮਨਾਹੀ", "prohibited banned items"),
    ("ट्रैक", "trek track route"),
    ("रास्ता", "route trek track"),
    ("راستہ", "route trek track"),
    ("ٹریک", "trek track route"),
    ("ਰਸਤਾ", "route trek track"),
    ("ਟ੍ਰੈਕ", "trek track route"),
    ("दर्शनीय स्थल", "sightseeing attractions places to visit"),
    ("घूमने की जगहों", "places to visit sightseeing attractions"),
    ("घूमने की जगह", "places to visit sightseeing attractions"),
    ("आसपास की जगह", "nearby places sightseeing"),
    ("आसपास", "nearby around"),
    ("के पास", "near nearby"),
    ("سیاحتی مقامات", "sightseeing attractions places to visit"),
    ("دیکھنے کے مقامات", "places to visit sightseeing"),
    ("گھومنے کی جگہوں", "places to visit sightseeing attractions"),
    ("گھومنے کی جگہ", "places to visit sightseeing attractions"),
    ("آس پاس", "nearby around"),
    ("ਘੁੰਮਣ ਵਾਲੀਆਂ ਥਾਵਾਂ", "places to visit sightseeing attractions"),
    ("ਘੁੰਮਣ ਦੀਆਂ ਥਾਵਾਂ", "places to visit sightseeing attractions"),
    ("ਦੇ ਨੇੜੇ", "near nearby around"),
    ("ਆਸ-ਪਾਸ", "nearby around"),
    ("ਸੈਰ-ਸਪਾਟਾ", "sightseeing attractions"),
    ("ghoomne", "places to visit sightseeing"),
    ("aaspaas", "nearby around"),
    ("aas pass", "nearby around"),
    ("कहाँ", "where"),
    ("कैसे", "how"),
    ("क्या", "what"),
    ("कब", "when"),
    ("जानकारी", "info information"),
    ("बताएं", "tell me"),
    ("बताओ", "tell me"),
    ("کہاں", "where"),
    ("کیسے", "how"),
    ("کیا", "what"),
    ("کب", "when"),
    ("معلومات", "info information"),
    ("بتائیں", "tell me"),
    ("بتاؤ", "tell me"),
    ("ਕਿੱਥੇ", "where"),
    ("ਕਿਵੇਂ", "how"),
    ("ਕੀ", "what"),
    ("ਕਦੋਂ", "when"),
    ("ਜਾਣਕਾਰੀ", "info information"),
    ("ਦੱਸੋ", "tell me"),
    ("ਦਿਓ", "tell me"),
    # Contacts & Notices
    ("हेल्पलाइन", "helpline contact"),
    ("संपर्क", "contact helpline"),
    ("आपातकालीन", "emergency helpline contact"),
    ("सूचना", "notice advisory"),
    ("खुला है", "open status notice"),
    ("बंद है", "closed status notice"),
    ("ہیلپ لائن", "helpline contact"),
    ("رابطہ", "contact helpline"),
    ("ایمرجنسی", "emergency helpline"),
    ("نوٹس", "notice advisory"),
    ("کھلا ہے", "open status notice"),
    ("ਬੰਦ है", "closed status notice"),
    ("ਬੰਦ ਹੈ", "closed status notice"),
    ("ਹੈਲਪਲਾਈਨ", "helpline contact"),
    ("ਸੰਪਰਕ", "contact helpline"),
    ("ਐਮਰਜੈਂਸੀ", "emergency helpline"),
    ("ਨੋਟਿਸ", "notice advisory"),
    ("ਖੁੱਲ੍ਹਾ ਹੈ", "open status notice"),
    # Itinerary / planning / booking / availability / budget
    ("यात्रा योजना", "plan yatra itinerary"),
    ("योजना", "plan itinerary"),
    ("कार्यक्रम", "itinerary schedule"),
    ("दिन की यात्रा", "days trip plan yatra"),
    ("दिन", "days"),
    ("लोग", "people pilgrims"),
    ("यात्री", "pilgrims"),
    ("سفری پروگرام", "itinerary plan trip"),
    ("منصوبہ", "plan itinerary"),
    ("دن", "days"),
    ("افراد", "people pilgrims"),
    ("یاتری", "pilgrims"),
    ("ਯਾਤਰਾ ਯੋਜਨਾ", "plan yatra itinerary"),
    ("ਪ੍ਰੋਗਰਾਮ", "itinerary plan"),
    ("ਦਿਨ", "days"),
    ("ਲੋਕ", "people pilgrims"),
    ("ਸ਼ਰਧਾਲੂ", "pilgrims"),
    ("बुक", "book booking"),
    ("बुकिंग", "booking book"),
    ("बजट", "budget cost"),
    ("खर्च", "cost budget expense"),
    ("بکنگ", "booking book"),
    ("بجٹ", "budget cost"),
    ("خرچ", "cost budget expense"),
    ("ਬੁਕਿੰਗ", "booking book"),
    ("ਬਜਟ", "budget cost"),
    ("ਖਰਚ", "cost budget expense"),
    ("स्लॉट", "slot availability"),
    ("उपलब्धता", "availability slots"),
    ("دستیابی", "availability slots"),
    ("ਉਪਲਬਧਤਾ", "availability slots"),
    # Assamese (অসমীয়া) concepts
    ("বতৰ", "weather forecast"),
    ("তাপমাত্ৰা", "temperature"),
    ("বৰষুণ", "rain"),
    ("হিমপাত", "snow"),
    ("ঠাণ্ডা", "cold"),
    ("আজি", "today"),
    ("কাইলৈ", "tomorrow"),
    ("ট্ৰেইন", "train railway"),
    ("ৰেল", "train railway"),
    ("ফ্লাইট", "flight airport"),
    ("বিমান", "flight airport"),
    ("বাছ", "bus"),
    ("হেলিকপ্টাৰ", "helicopter"),
    ("বেটাৰী কাৰ", "battery car"),
    ("ৰোপৱে", "ropeway cable car"),
    ("পাল্কী", "palki palanquin"),
    ("হোটেল", "hotel stay accommodation"),
    ("ভৱন", "bhavan stay accommodation"),
    ("কোঠা", "room stay accommodation"),
    ("থকাৰ", "stay accommodation"),
    ("পৰ্চি", "yatra parchi rfid registration slip"),
    ("পঞ্জীয়ন", "rfid registration"),
    ("দৰ্শন", "darshan"),
    ("আৰতি", "aarti"),
    ("দৰ্শনীয়", "sightseeing attractions places to visit"),
    ("যাত্ৰা সূচী", "itinerary plan trip"),
    ("বুকিং", "booking book"),
    ("ভাড়া", "fare ticket price"),
    ("টিকট", "ticket"),
    ("সময়", "timings schedule"),
    ("সময়", "timings schedule"),
    # Tamil (தமிழ்) concepts
    ("வானிலை", "weather forecast"),
    ("வெப்பநிலை", "temperature"),
    ("மழை", "rain"),
    ("பனி", "snow"),
    ("குளிர்", "cold"),
    ("இன்று", "today"),
    ("நாளை", "tomorrow"),
    ("ரயிலில்", "by train railway"),
    ("ரயில்", "train railway"),
    ("விமானத்தில்", "by flight airport"),
    ("விமானம்", "flight airport"),
    ("பேருந்தில்", "by bus"),
    ("பேருந்து", "bus"),
    ("ஹெலிகாப்டரில்", "by helicopter"),
    ("ஹெலிகாப்டர்", "helicopter"),
    ("பேட்டரி கார்", "battery car"),
    ("ரோப்வே", "ropeway cable car"),
    ("பல்லக்கு", "palki palanquin"),
    ("ஹோட்டல்", "hotel stay accommodation"),
    ("விடுதி", "hotel stay accommodation"),
    ("அறை", "room stay accommodation"),
    ("தங்குமிடம்", "stay accommodation"),
    ("பர்சி", "yatra parchi rfid registration slip"),
    ("பதிவு", "rfid registration"),
    ("தரிசனம்", "darshan"),
    ("ஆரத்தி", "aarti"),
    ("சுற்றுலா", "sightseeing attractions places to visit"),
    ("பயணத் திட்டம்", "itinerary plan trip"),
    ("முன்பதிவு", "booking book"),
    ("கட்டணம்", "fare ticket price"),
    ("டிக்கெட்", "ticket"),
    ("நேரம்", "timings schedule"),
    # Telugu (తెలుగు) concepts
    ("వాతావరణం", "weather forecast"),
    ("ఉష్ణోగ్రత", "temperature"),
    ("వర్షం", "rain"),
    ("మంచు", "snow"),
    ("చలి", "cold"),
    ("ఈరోజు", "today"),
    ("రేపు", "tomorrow"),
    ("రైలు", "train railway"),
    ("విమానం", "flight airport"),
    ("బస్సు", "bus"),
    ("హెలికాప్టర్", "helicopter"),
    ("బ్యాటరీ కారు", "battery car"),
    ("రోప్‌వే", "ropeway cable car"),
    ("పల్లకి", "palki palanquin"),
    ("హోటల్", "hotel stay accommodation"),
    ("గది", "room stay accommodation"),
    ("వసతి", "stay accommodation"),
    ("పర్చి", "yatra parchi rfid registration slip"),
    ("నమోదు", "rfid registration"),
    ("దర్శనం", "darshan"),
    ("ఆరతి", "aarti"),
    ("దర్శనీయ", "sightseeing attractions places to visit"),
    ("యాత్ర ప్రణాళిక", "itinerary plan trip"),
    ("బుకింగ్", "booking book"),
    ("ధర", "fare ticket price"),
    ("టికెట్", "ticket"),
    ("సమయాలు", "timings schedule"),
)

# Localized terms safe to strip when deciding whether a weather query asks for an unsupported foreign city
MULTILINGUAL_GENERIC_WEATHER_WORDS = {
    "मौसम", "तापमान", "बारिश", "वर्षा", "बर्फबारी", "ठंड", "सर्दी", "जलवायु", "आज", "कल", "परसों",
    "कैसा", "कैसी", "कैसे", "क्या", "है", "हैं", "में", "का", "की", "के", "और", "बताओ", "बताएं", "बताइए",
    "जानकारी", "दें", "दीजिए", "कृपया", "अभी", "पूर्वानुमान",
    "موسم", "درجہ", "حرارت", "بارش", "برفباری", "سردی", "ٹھنڈ", "آج", "کل", "پرسوں",
    "کیسا", "کیسی", "کیا", "ہے", "ہیں", "میں", "کا", "کی", "کے", "اور", "بتائیں", "بتاؤ",
    "معلومات", "دیں", "براہ", "کرم", "پیش", "گوئی", "ابھی",
    "ਮੌਸਮ", "ਤਾਪਮਾਨ", "ਮੀਂਹ", "ਬਰਫ਼ਬਾਰੀ", "ਠੰਡ", "ਸਰਦੀ", "ਅੱਜ", "ਕੱਲ੍ਹ", "ਪਰਸੋਂ",
    "ਕਿਵੇਂ", "ਕਿਹੋ", "ਜਿਹਾ", "ਕੀ", "ਹੈ", "ਹਨ", "ਵਿੱਚ", "ਦਾ", "ਦੀ", "ਦੇ", "ਅਤੇ", "ਦੱਸੋ",
    "ਜਾਣਕਾਰੀ", "ਦਿਓ", "ਕਿਰਪਾ", "ਕਰਕੇ", "ਹੁਣ",
    # Assamese generic weather tokens
    "বতৰ", "তাপমাত্ৰা", "বৰষুণ", "হিমপাত", "ঠাণ্ডা", "আজি", "কাইলৈ", "কেনেকুৱা", "কি", "আছে", "ত", "আৰু", "জনাওক", "অনুগ্ৰহ", "কৰি", "এতিয়া", "তথ্য",
    # Tamil generic weather tokens
    "வானிலை", "வெப்பநிலை", "மழை", "குளிர்", "இன்று", "நாளை", "எப்படி", "உள்ளது", "இல்", "மற்றும்", "கூறுங்கள்", "தயவுசெய்து", "தற்போது", "தகவல்",
    # Telugu generic weather tokens
    "వాతావరణం", "ఉష్ణోగ్రత", "వర్షం", "చలి", "ఈరోజు", "రేపు", "ఎలా", "ఉంది", "లో", "మరియు", "చెప్పండి", "దయచేసి", "ఇప్పుడు", "సమాచారం",
}


def canonicalize_location_text(text: str) -> str:
    """Replaces known non-English place & route tokens with canonical ASCII names."""
    if not text or not isinstance(text, str):
        return ""
    out = text
    for src, target in sorted(MULTILINGUAL_PLACE_ALIASES, key=lambda item: len(item[0]), reverse=True):
        if src in out:
            out = out.replace(src, f" {target} ")
    return " ".join(out.split())


def extract_canonical_tokens(text: str) -> List[str]:
    """Extracts unique canonical ASCII concept and place tokens found in multilingual text."""
    if not text or not isinstance(text, str):
        return []
    lowered = text.lower()
    found: List[str] = []
    seen = set()

    for aliases in (MULTILINGUAL_PLACE_ALIASES, MULTILINGUAL_CONCEPT_ALIASES):
        for src, target in aliases:
            if src in text or src in lowered:
                for tok in target.split():
                    if tok not in seen:
                        seen.add(tok)
                        found.append(tok)
    return found


def augment_query_for_routing(text: str) -> str:
    """
    Returns text augmented with canonical ASCII concept & place tokens for
    language-invariant intent detection, RAG classification/retrieval, and tool selection.
    Original text is preserved verbatim at the start.
    """
    raw = (text or "").strip()
    if not raw:
        return ""
    tokens = extract_canonical_tokens(raw)
    if not tokens:
        return raw
    # Append canonical tokens separated cleanly so existing regexes and word boundaries match identically
    canonical_suffix = " ".join(tokens)
    return f"{raw} {canonical_suffix}"


_MULTILINGUAL_NUMBER_WORDS: Tuple[Tuple[str, str], ...] = (
    # Compound currency multipliers (longer phrases first)
    ("बीस हजार", "20000"), ("बीस हज़ार", "20000"), ("पंद्रह हजार", "15000"), ("दस हजार", "10000"),
    ("पच्चीस हजार", "25000"), ("तीस हजार", "30000"), ("चालीस हजार", "40000"), ("पचास हजार", "50000"),
    ("بیس ہزار", "20000"), ("پندرہ ہزار", "15000"), ("دس ہزار", "10000"), ("پچیس ہزار", "25000"), ("تیس ہزار", "30000"),
    ("ਵੀਹ ਹਜ਼ਾਰ", "20000"), ("ਪੰਦਰਾਂ ਹਜ਼ਾਰ", "15000"), ("ਦਸ ਹਜ਼ਾਰ", "10000"), ("ਪੱਚੀ ਹਜ਼ਾਰ", "25000"), ("ਤੀਹ ਹਜ਼ਾਰ", "30000"),
    ("বিশ হাজাৰ", "20000"), ("পোন্ধৰ হাজাৰ", "15000"), ("দহ হাজাৰ", "10000"), ("পঁচিশ হাজাৰ", "25000"), ("ত্ৰিশ হাজাৰ", "30000"),
    ("இருபதாயிரம்", "20000"), ("பதினைந்தாயிரம்", "15000"), ("பத்தாயிரம்", "10000"), ("முப்பதாயிரம்", "30000"),
    ("ఇరవై వేలు", "20000"), ("పదిహేను వేలు", "15000"), ("పది వేలు", "10000"), ("ముప్పై వేలు", "30000"),
    # Hindi number words
    ("एक", "1"), ("दो", "2"), ("तीन", "3"), ("चार", "4"), ("पांच", "5"), ("पाँच", "5"),
    ("छह", "6"), ("सात", "7"), ("आठ", "8"), ("नौ", "9"), ("दस", "10"),
    # Urdu number words
    ("ایک", "1"), ("دو", "2"), ("تین", "3"), ("چار", "4"), ("پانچ", "5"),
    ("چھ", "6"), ("سات", "7"), ("آٹھ", "8"), ("نو", "9"), ("دس", "10"),
    # Punjabi number words
    ("ਇੱਕ", "1"), ("ਦੋ", "2"), ("ਤਿੰਨ", "3"), ("ਚਾਰ", "4"), ("ਪੰਜ", "5"),
    ("ਛੇ", "6"), ("ਸੱਤ", "7"), ("ਅੱਠ", "8"), ("ਨੌਂ", "9"), ("ਦਸ", "10"),
    # Assamese number words
    ("এজন", "1"), ("দুজন", "2"), ("তিনিজন", "3"), ("চাৰিজন", "4"), ("পাঁচজন", "5"),
    ("এটা", "1"), ("দুই", "2"), ("তিনি", "3"), ("চাৰি", "4"), ("পাঁচ", "5"), ("ছয়", "6"),
    # Tamil number words
    ("ஒன்று", "1"), ("ஒரு", "1"), ("இரண்டு", "2"), ("இரு", "2"), ("மூன்று", "3"), ("நான்கு", "4"), ("ஐந்து", "5"), ("ஆறு", "6"),
    # Telugu number words
    ("ఒకటి", "1"), ("రెండు", "2"), ("మూడు", "3"), ("నాలుగు", "4"), ("అయిదు", "5"), ("ఐదు", "5"), ("ఆరు", "6"),
)

_MULTILINGUAL_MONTHS: Tuple[Tuple[str, str], ...] = (
    ("जनवरी", "january"), ("फरवरी", "february"), ("मार्च", "march"), ("अप्रैल", "april"),
    ("मई", "may"), ("जून", "june"), ("जुलाई", "july"), ("अगस्त", "august"),
    ("सितंबर", "september"), ("सितम्बर", "september"), ("अक्टूबर", "october"), ("नवंबर", "november"), ("नवम्बर", "november"),
    ("दिसंबर", "december"), ("दिसम्बर", "december"),
    ("جنوری", "january"), ("فروری", "february"), ("مارچ", "march"), ("اپریل", "april"),
    ("مئی", "may"), ("جون", "june"), ("جولائی", "july"), ("اگست", "august"),
    ("ستمبر", "september"), ("اکتوبر", "october"), ("نومبر", "november"), ("دسمبر", "december"),
    ("ਜਨਵਰੀ", "january"), ("ਫ਼ਰਵਰੀ", "february"), ("ਫਰਵਰੀ", "february"), ("ਮਾਰਚ", "march"), ("ਅਪ੍ਰੈਲ", "april"),
    ("ਮਈ", "may"), ("ਜੂਨ", "june"), ("ਜੁਲਾਈ", "july"), ("ਅਗਸਤ", "august"),
    ("ਸਤੰਬਰ", "september"), ("ਅਕਤੂਬਰ", "october"), ("ਨਵੰਬਰ", "november"), ("ਦਸੰਬਰ", "december"),
    ("জানুৱাৰী", "january"), ("ফেব্ৰুৱাৰী", "february"), ("মাৰ্চ", "march"), ("এপ্ৰিল", "april"),
    ("মে", "may"), ("জুন", "june"), ("জুলাই", "july"), ("আগষ্ট", "august"),
    ("ছেপ্টেম্বৰ", "september"), ("অক্টোবৰ", "october"), ("নৱেম্বৰ", "november"), ("ডিচেম্বৰ", "december"),
    ("ஜனவரி", "january"), ("பிப்ரவரி", "february"), ("மார்ச்", "march"), ("ஏப்ரல்", "april"),
    ("மே", "may"), ("ஜூன்", "june"), ("ஜூலை", "july"), ("ஆகஸ்ட்", "august"),
    ("செப்டம்பர்", "september"), ("அக்டோபர்", "october"), ("நவம்பர்", "november"), ("டிசம்பர்", "december"),
    ("జనవరి", "january"), ("ఫిబ్రవరి", "february"), ("మార్చి", "march"), ("ఏప్రిల్", "april"),
    ("మే", "may"), ("జూన్", "june"), ("జూలై", "july"), ("ఆగస్టు", "august"),
    ("సెప్టెంబర్", "september"), ("అక్టోబర్", "october"), ("నవంబర్", "november"), ("డిసెంబర్", "december"),
)

_MULTILINGUAL_BOOKING_PHRASES: Tuple[Tuple[str, str], ...] = (
    # Own vehicle / self-drive
    ("अपनी गाड़ी से", "own vehicle"), ("अपनी कार से", "own vehicle"), ("खुद की कार", "own vehicle"),
    ("اپنی گاڑی", "own vehicle"), ("ذاتی گاڑی", "own vehicle"), ("اپنی کار", "own vehicle"),
    ("ਆਪਣੀ ਗੱਡੀ", "own vehicle"), ("ਆਪਣੀ ਕਾਰ", "own vehicle"),
    ("নিজৰ গাড়ী", "own vehicle"), ("নিজৰ গাড়ীৰে", "own vehicle"),
    ("சொந்த காரில்", "own vehicle"), ("சொந்த கார்", "own vehicle"), ("சொந்த வாகனத்தில்", "own vehicle"), ("சொந்த வாகனம்", "own vehicle"),
    ("సొంత కారు", "own vehicle"), ("సొంత వాహనం", "own vehicle"),
    # No hotel / stay exclusions
    ("होटल नहीं चाहिए", "no hotel"), ("होटल नहीं", "no hotel"), ("बिना होटल", "no hotel"),
    ("ہوٹل نہیں چاہیے", "no hotel"), ("ہوٹل نہیں", "no hotel"), ("بغیر ہوٹل", "no hotel"),
    ("ਹੋਟਲ ਨਹੀਂ ਚਾਹੀਦਾ", "no hotel"), ("ਹੋਟਲ ਨਹੀਂ", "no hotel"), ("ਬਿਨਾਂ ਹੋਟਲ", "no hotel"),
    ("হোটেল নালাগে", "no hotel"), ("হোটেল অবিহনে", "no hotel"),
    ("ஹோட்டல் வேண்டாம்", "no hotel"),
    ("హోటల్ అవసరం లేదు", "no hotel"), ("హోటల్ వద్దు", "no hotel"),
    # Need hotel
    ("होटल चाहिए", "need hotel"), ("होटल बुक", "need hotel"),
    ("ہوٹل چاہیے", "need hotel"), ("ہوٹل بک", "need hotel"),
    ("ਹੋਟਲ ਚਾਹੀਦਾ", "need hotel"), ("ਹੋਟਲ ਬੁੱਕ", "need hotel"),
    ("হোটেল লাগে", "need hotel"), ("হোটেল বুক", "need hotel"),
    ("ஹோட்டல் வேண்டும்", "need hotel"),
    ("హోటల్ కావాలి", "need hotel"),
    # No transport
    ("परिवहन नहीं चाहिए", "no transport"), ("ट्रांसपोर्ट नहीं", "no transport"),
    ("ٹرانسپورٹ نہیں", "no transport"), ("ٹکٹ نہیں چاہیے", "no transport"),
    ("ਟਰਾਂਸਪੋਰਟ ਨਹੀਂ", "no transport"),
    ("পৰিবহণ নালাগে", "no transport"),
    ("போக்குவரத்து வேண்டாம்", "no transport"),
    ("రవాణా అవసరం లేదు", "no transport"),
    # Nights / Days / Pax / Budget
    ("रातों के लिए", "nights"), ("रात के लिए", "nights"), ("रातें", "nights"), ("रात", "nights"),
    ("راتوں کے لیے", "nights"), ("رات کے لیے", "nights"), ("راتیں", "nights"), ("رات", "nights"),
    ("ਰਾਤਾਂ ਲਈ", "nights"), ("ਰਾਤ ਲਈ", "nights"), ("ਰਾਤਾਂ", "nights"), ("ਰਾਤ", "nights"),
    ("ৰাতিৰ বাবে", "nights"), ("ৰাতি", "nights"),
    ("இரவுகளுக்கு", "nights"), ("இரவுகள்", "nights"), ("இரவு", "nights"),
    ("రాత్రులకు", "nights"), ("రాత్రులు", "nights"), ("రాత్రి", "nights"),
    ("दिनों", "days"), ("दिन", "days"),
    ("دنوں", "days"), ("دن", "days"),
    ("ਦਿਨਾਂ", "days"), ("ਦਿਨ", "days"),
    ("দিনৰ", "days"), ("দিন", "days"),
    ("நாட்கள்", "days"), ("நாள்", "days"),
    ("రోజులు", "days"), ("రోజు", "days"),
    ("यात्री", "pilgrims"), ("लोग", "people"), ("सदस्य", "members"),
    ("افراد", "people"), ("مسافر", "pilgrims"), ("یاتری", "pilgrims"),
    ("ਲੋਕ", "people"), ("ਸ਼ਰਧਾਲੂ", "pilgrims"), ("ਯਾਤਰੀ", "pilgrims"),
    ("লোক", "people"), ("জন লোক", "people"), ("যাত্ৰী", "pilgrims"),
    ("பேர்", "people"), ("பயணிகள்", "pilgrims"), ("ஆட்கள்", "people"),
    ("మంది", "people"), ("యాత్రికులు", "pilgrims"),
    ("बजट", "budget"), ("रुपये", "inr"), ("रुपए", "inr"),
    ("بجٹ", "budget"), ("روپے", "inr"),
    ("ਬਜਟ", "budget"), ("ਰੁਪਏ", "inr"),
    ("বাজেট", "budget"), ("টকা", "inr"),
    ("பட்ஜெட்", "budget"), ("ரூபாய்", "inr"),
    ("బడ్జెట్", "budget"), ("రూపాయలు", "inr"),
    # Booking triggers / hotel tiers
    ("बुकिंग शुरू करें", "proceed to booking"), ("बुक करें", "book now"), ("बुकिंग करें", "book now"),
    ("بکنگ شروع کریں", "proceed to booking"), ("بک کریں", "book now"),
    ("ਬੁਕਿੰਗ ਸ਼ੁਰੂ ਕਰੋ", "proceed to booking"), ("ਬੁੱਕ ਕਰੋ", "book now"),
    ("বুকিং আৰম্ভ কৰক", "proceed to booking"), ("বুক কৰক", "book now"),
    ("முன்பதிவு செய்யுங்கள்", "proceed to booking"),
    ("బుకింగ్ ప్రారంభించండి", "proceed to booking"), ("బుక్ చేయండి", "book now"),
    ("बजट होटल", "budget hotel"), ("लक्जरी होटल", "luxury hotel"), ("लक्ज़री होटल", "luxury hotel"),
    ("स्टैंडर्ड होटल", "standard hotel"), ("बदलो", "change"), ("बदलें", "change"),
    ("تبدیل کریں", "change"), ("بدلو", "change"),
    ("ਬਦਲੋ", "change"), ("সলনি কৰক", "change"), ("மாற்றுங்கள்", "change"), ("మార్చండి", "change"),
)


def canonicalize_booking_text(text: str) -> str:
    """
    Produces an ASCII-normalized canonical English projection alongside original ASCII tokens
    for deterministic intent classification & structured slot extraction across
    English, Hindi, Urdu, Punjabi, Assamese, Tamil, and Telugu.
    Never modifies the original user_text passed to UI or final reply generation.
    """
    if not text or not isinstance(text, str):
        return ""

    out = normalize_unicode_digits(text.strip())

    # Preserve compound place names before handling postpositions
    for src, target in sorted(MULTILINGUAL_PLACE_ALIASES, key=lambda item: len(item[0]), reverse=True):
        if src in out:
            out = out.replace(src, f" {target} ")

    # Convert postpositional origin/destination structures for known place names only
    # (prevents instrumental postpositions like "train से" from becoming "from ...").
    _PLACE_CAND_RE = (
        r"(?:new delhi|jammu|delhi|mumbai|pune|chandigarh|amritsar|hyderabad|"
        r"chennai|bangalore|guwahati|kolkata|jaipur|lucknow|patna|bhopal|haridwar|srinagar|katra|patnitop|shiv khori)"
    )
    out = re.sub(
        rf"\b({_PLACE_CAND_RE})\s*(?:से|سے|توں|ਤੋਂ|ৰ\s*পৰা|পৰা|விலிருந்து|இலிருந்து|யிலிருந்து|இருந்து|నుండి|నుంచి)(?=\s|$|[.,!?،])",
        r" from \1 ",
        out,
        flags=re.IGNORECASE,
    )
    out = re.sub(
        rf"\b({_PLACE_CAND_RE})\s*(?:के\s+लिए|को|تک|लई|ਲਈ|লৈ|வுக்கு|க்கு|కు|కి)(?=\s|$|[.,!?،])",
        r" to \1 ",
        out,
        flags=re.IGNORECASE,
    )

    # Localized months, number words, multipliers & booking phrases
    for src, target in sorted(_MULTILINGUAL_MONTHS, key=lambda item: len(item[0]), reverse=True):
        if src in out:
            out = out.replace(src, f" {target} ")

    for src, target in sorted(_MULTILINGUAL_NUMBER_WORDS, key=lambda item: len(item[0]), reverse=True):
        if src in out:
            out = out.replace(src, f" {target} ")

    # Normalize "<digits> thousand/hazar/hazaar" and "lakh" multipliers cleanly
    out = re.sub(
        r"\b(\d+(?:\.\d+)?)\s*(?:हजार|हज़ार|ہزار|ਹਜ਼ਾਰ|হাজাৰ|ஆயிரம்|వేలు|వేల)(?=\s|$|[.,!?،])",
        lambda m: str(int(float(m.group(1)) * 1000)),
        out,
    )
    out = re.sub(
        r"\b(\d+(?:\.\d+)?)\s*(?:लाख|لکھ|لاکھ|ਲੱਖ|লাখ|லட்சம்|లక్ష|లక్షలు)(?=\s|$|[.,!?،])",
        lambda m: str(int(float(m.group(1)) * 100000)),
        out,
    )

    for src, target in sorted(_MULTILINGUAL_BOOKING_PHRASES, key=lambda item: len(item[0]), reverse=True):
        if src in out:
            out = out.replace(src, f" {target} ")

    for src, target in sorted(MULTILINGUAL_CONCEPT_ALIASES, key=lambda item: len(item[0]), reverse=True):
        if src in out:
            out = out.replace(src, f" {target} ")

    # Clean up redundant Assamese/Tamil/Telugu suffix particles leftover after token mapping (e.g. "15 december-t" or "katra में")
    out = re.sub(r"\b(\d+)\s*(?:जन|জন)(?=\s|$|[.,!?،])", r"\1 people", out)
    return " ".join(out.split())

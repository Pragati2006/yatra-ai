"""
agents/conversation_state.py
============================
Unified Travel Planning Conversation State & Intelligent Context Retention Module.

This module provides deterministic, reliable, multi-turn conversation state
management for Yatra AI, addressing Phase 13.3 requirements:
1. Structured conversation state fields (origin, destination, pilgrim_count,
   travel_date, return_date, duration_days, journey_type, transport_preference,
   accommodation_preference, budget, darshan_requirements, accessibility).
2. Entity extraction covering natural language variations (e.g. "two adults", "3 pilgrims",
   "couple", "family of 4", "add one more pilgrim", "travel by train instead").
3. Nationwide Indian origin support with alias normalization and connecting transit guidance.
4. Intelligent missing-slot evaluation: asks ONLY for truly missing details and never
   repeats questions for already supplied information.
5. Strict conversation and user isolation.
6. Zero fabrication of fares, seat counts, or live schedules for unverified corridors.
"""

import re
import json
from datetime import date, datetime, timedelta
from typing import Dict, Any, Optional, List, Tuple

# -----------------------------------------------------------------------------
# 1. Indian Cities & Location Normalization Registry
# -----------------------------------------------------------------------------

CITY_ALIASES = {
    # Delhi & NCR
    "delhi": "Delhi",
    "new delhi": "Delhi",
    "ndls": "Delhi",
    "dli": "Delhi",
    "ncr": "Delhi",
    "noida": "Delhi",
    "gurgaon": "Delhi",
    "gurugram": "Delhi",
    "faridabad": "Delhi",
    "ghaziabad": "Delhi",

    # Maharashtra / West
    "mumbai": "Mumbai",
    "bombay": "Mumbai",
    "bom": "Mumbai",
    "cstm": "Mumbai",
    "csmt": "Mumbai",
    "bct": "Mumbai",
    "navi mumbai": "Mumbai",
    "thane": "Mumbai",
    "pune": "Pune",
    "pnq": "Pune",
    "nagpur": "Nagpur",
    "nashik": "Nashik",
    "aurangabad": "Aurangabad",
    "chhatrapati sambhajinagar": "Aurangabad",

    # Gujarat
    "ahmedabad": "Ahmedabad",
    "adi": "Ahmedabad",
    "surat": "Surat",
    "vadodara": "Vadodara",
    "baroda": "Vadodara",
    "rajkot": "Rajkot",

    # Jammu & Kashmir / Punjab / Northern Corridor
    "jammu": "Jammu",
    "jammu tawi": "Jammu",
    "jat": "Jammu",
    "udhampur": "Udhampur",
    "katra": "Katra",
    "svdk": "Katra",
    "srinagar": "Srinagar",
    "chandigarh": "Chandigarh",
    "cdg": "Chandigarh",
    "amritsar": "Amritsar",
    "asr": "Amritsar",
    "ludhiana": "Ludhiana",
    "jalandhar": "Jalandhar",
    "pathankot": "Pathankot",
    "bathinda": "Bathinda",
    "shimla": "Shimla",
    "dharamshala": "Dharamshala",
    "manali": "Manali",
    "mandi": "Mandi",
    "dehradun": "Dehradun",
    "haridwar": "Haridwar",
    "rishikesh": "Rishikesh",

    # Rajasthan
    "jaipur": "Jaipur",
    "jp": "Jaipur",
    "jodhpur": "Jodhpur",
    "udaipur": "Udaipur",
    "bikaner": "Bikaner",
    "ajmer": "Ajmer",
    "kota": "Kota",

    # Central & UP / Bihar
    "lucknow": "Lucknow",
    "lko": "Lucknow",
    "kanpur": "Kanpur",
    "varanasi": "Varanasi",
    "banaras": "Varanasi",
    "kashi": "Varanasi",
    "bsb": "Varanasi",
    "prayagraj": "Prayagraj",
    "allahabad": "Prayagraj",
    "ald": "Prayagraj",
    "agra": "Agra",
    "gorakhpur": "Gorakhpur",
    "mathura": "Mathura",
    "ayodhya": "Ayodhya",
    "bhopal": "Bhopal",
    "bpl": "Bhopal",
    "indore": "Indore",
    "idr": "Indore",
    "gwalior": "Gwalior",
    "jabalpur": "Jabalpur",
    "patna": "Patna",
    "pnbe": "Patna",
    "gaya": "Gaya",

    # East & North-East
    "kolkata": "Kolkata",
    "calcutta": "Kolkata",
    "ccu": "Kolkata",
    "hwh": "Kolkata",
    "howrah": "Kolkata",
    "bhubaneswar": "Bhubaneswar",
    "bbs": "Bhubaneswar",
    "cuttack": "Cuttack",
    "ranchi": "Ranchi",
    "jamshedpur": "Jamshedpur",
    "guwahati": "Guwahati",
    "ghy": "Guwahati",
    "shillong": "Shillong",
    "siliguri": "Siliguri",

    # South India
    "bangalore": "Bangalore",
    "bengaluru": "Bangalore",
    "blr": "Bangalore",
    "sbc": "Bangalore",
    "chennai": "Chennai",
    "madras": "Chennai",
    "mas": "Chennai",
    "hyderabad": "Hyderabad",
    "secunderabad": "Hyderabad",
    "hyd": "Hyderabad",
    "sc": "Hyderabad",
    "kochi": "Kochi",
    "cochin": "Kochi",
    "cok": "Kochi",
    "thiruvananthapuram": "Thiruvananthapuram",
    "trivandrum": "Thiruvananthapuram",
    "trv": "Thiruvananthapuram",
    "coimbatore": "Coimbatore",
    "madurai": "Madurai",
    "visakhapatnam": "Visakhapatnam",
    "vizag": "Visakhapatnam",
    "vijayawada": "Vijayawada",
}

# -----------------------------------------------------------------------------
# 1. Indian State Variants & Disambiguation Mapping
# -----------------------------------------------------------------------------

INDIAN_STATE_VARIANTS = {
    "himachal pradesh": "Himachal Pradesh",
    "himachal": "Himachal Pradesh",
    "hp": "Himachal Pradesh",
    "chhattisgarh": "Chhattisgarh",
    "cg": "Chhattisgarh",
    "punjab": "Punjab",
    "pb": "Punjab",
    "odisha": "Odisha",
    "orissa": "Odisha",
    "maharashtra": "Maharashtra",
    "mh": "Maharashtra",
    "bihar": "Bihar",
    "br": "Bihar",
    "uttar pradesh": "Uttar Pradesh",
    "up": "Uttar Pradesh",
    "rajasthan": "Rajasthan",
    "rj": "Rajasthan",
    "madhya pradesh": "Madhya Pradesh",
    "mp": "Madhya Pradesh",
    "haryana": "Haryana",
    "hr": "Haryana",
    "gujarat": "Gujarat",
    "gj": "Gujarat",
    "karnataka": "Karnataka",
    "tamil nadu": "Tamil Nadu",
    "tn": "Tamil Nadu",
    "kerala": "Kerala",
    "kl": "Kerala",
    "west bengal": "West Bengal",
    "wb": "West Bengal",
    "assam": "Assam",
    "jharkhand": "Jharkhand",
    "jh": "Jharkhand",
    "uttarakhand": "Uttarakhand",
    "uk": "Uttarakhand",
    "andhra pradesh": "Andhra Pradesh",
    "ap": "Andhra Pradesh",
    "telangana": "Telangana",
    "ts": "Telangana",
    "delhi": "Delhi",
    "goa": "Goa",
    "jammu and kashmir": "Jammu and Kashmir",
    "jammu & kashmir": "Jammu and Kashmir",
    "j&k": "Jammu and Kashmir",
    "jk": "Jammu and Kashmir",
}

# Stopwords that must not be mistaken for origin cities after "from"
DESTINATION_WORDS = {
    "katra", "vaishno", "devi", "vaishno devi", "mata vaishno devi", "bhawan", "sanjichhat",
    "adhkuwari", "ardhkuwari", "bhairon ghati", "bhairavnath", "banganga",
    "charan paduka", "himkoti", "tarakote", "patnitop", "shiv khori",
    "srinagar", "kashmir", "gulmarg", "pahalgam",
}

ORIGIN_STOPWORDS = {
    "the", "a", "an", "my", "our", "here", "there", "home", "next", "this",
    "that", "it", "them", "these", "those", "last", "for", "with", "by", "in",
    "during", "and", "to", "or", "on", "at", "around", "travelling", "traveling",
    "visiting", "going", "planning", "train", "flight", "bus", "is", "city",
    "starting", "from", "change", "make", "instead", "rather", "want", "prefer",
    "meant", "trip", "yatra", "day", "days", "duration", "time", "date", "dates",
    "cost", "price", "amount", "total", "people", "pax", "person", "persons",
    "pilgrim", "pilgrims", "members", "traveller", "travellers", "traveler",
    "travelers", "adult", "adults", "child", "children", "kids", "senior",
    "seniors", "relaxed", "budget", "family", "solo", "couple", "friends",
    "group", "pilgrimage", "now", "today", "tomorrow", "yesterday",
    "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday",
    "tonight", "morning", "evening", "night", "week", "month", "year",
    "weekend", "start", "leave", "depart",
}

# -----------------------------------------------------------------------------
# 2. Number Words Mapping
# -----------------------------------------------------------------------------

WORDS_TO_NUM = {
    "one": 1, "two": 2, "three": 3, "four": 4, "five": 5,
    "six": 6, "seven": 7, "eight": 8, "nine": 9, "ten": 10,
    "eleven": 11, "twelve": 12, "thirteen": 13, "fourteen": 14,
    "fifteen": 15, "sixteen": 16, "twenty": 20, "single": 1,
}

# -----------------------------------------------------------------------------
# 3. Deterministic Entity Extraction Functions
# -----------------------------------------------------------------------------

def extract_passenger_details(text: str, current_pax: Optional[int] = None) -> Dict[str, Any]:
    """
    Extracts pilgrim total, category breakdown (adults/children/seniors),
    contradictory range ambiguities ('3 or 4 people'), and breakdown/total conflicts.
    """
    result: Dict[str, Any] = {
        "pax": None,
        "is_explicit": False,
        "breakdown": {"adults": None, "children": None, "seniors": None},
        "is_ambiguous": False,
        "ambiguous_options": [],
        "has_conflict": False,
    }
    if not text or not isinstance(text, str):
        return result

    t = text.lower().strip()
    breakdown = extract_group_breakdown(text)
    result["breakdown"] = breakdown
    breakdown_vals = [v for v in breakdown.values() if v is not None]
    breakdown_sum = sum(breakdown_vals) if len(breakdown_vals) >= 2 else None

    # Detect explicit range ambiguity: "3 or 4 people", "2/3 travellers"
    num_pat = r"(\d+|one|two|three|four|five|six|seven|eight|nine|ten)"
    pax_nouns = r"(?:people|pax|persons?|members|pilgrims|travellers|travelers|adults?|children|kids?|seniors?)"
    ambig_m = re.search(rf"\b{num_pat}\s*(?:or|/)\s*{num_pat}\s*{pax_nouns}\b", t)
    if ambig_m:
        raw1, raw2 = ambig_m.group(1), ambig_m.group(2)
        n1 = WORDS_TO_NUM.get(raw1, int(raw1) if raw1.isdigit() else None)
        n2 = WORDS_TO_NUM.get(raw2, int(raw2) if raw2.isdigit() else None)
        if n1 is not None and n2 is not None and n1 != n2:
            result["is_ambiguous"] = True
            result["ambiguous_options"] = [n1, n2]
            return result

    # Also detect overarching group total (separate from single category noun): e.g. "4 people", "total of 5"
    overarching_total: Optional[int] = None
    ov_m = re.search(
        rf"\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s*(?:people|pax|persons?|members|pilgrims|travellers|travelers)\b",
        t,
    )
    if ov_m:
        raw_ov = ov_m.group(1)
        overarching_total = WORDS_TO_NUM.get(raw_ov, int(raw_ov) if raw_ov.isdigit() else None)
    else:
        ov_phrase = re.search(
            r"\b(?:total\s+of|group\s+of|family\s+of|we\s+are)\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\b(?!\s*(?:adults?|children|kids?|seniors?|days?|nights?))",
            t,
        )
        if ov_phrase:
            raw_ov = ov_phrase.group(1)
            overarching_total = WORDS_TO_NUM.get(raw_ov, int(raw_ov) if raw_ov.isdigit() else None)

    if breakdown_sum is not None and breakdown_sum > 0:
        if overarching_total is not None and overarching_total != breakdown_sum:
            result["is_ambiguous"] = True
            result["has_conflict"] = True
            result["ambiguous_options"] = [overarching_total, breakdown_sum]
            return result
        result["pax"] = overarching_total if overarching_total is not None else breakdown_sum
        result["is_explicit"] = True
        return result

    # 1. Incremental addition: "add one more pilgrim", "add 2 more people"
    add_match = re.search(r"\badd\s+(\d+|one|two|three|four|five)\s*(?:more\s+)?(?:pilgrim|person|people|pax|member|traveller|adult)?s?\b", t)
    if add_match:
        val_str = add_match.group(1)
        inc = WORDS_TO_NUM.get(val_str, int(val_str) if val_str.isdigit() else 1)
        base = current_pax if (current_pax and current_pax > 0) else 1
        result["pax"] = base + inc
        result["is_explicit"] = True
        return result

    # 2. Explicit replacement: "change to 3 pilgrims", "make it 4"
    # Never treat "make it four nights instead" / "change to 3 days" as passenger count.
    change_match = re.search(
        r"\b(?:change|update|set|make\s+it|make\s+that)\s+(?:pax|pilgrims|travellers|people|count\s+to|to)?\s*(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\b(?!\s*(?:nights?|night\s+stay|days?|day|hours?|weeks?|months?|km|rupees?|rs\.?|inr))",
        t,
    )
    if change_match:
        val_str = change_match.group(1)
        num = WORDS_TO_NUM.get(val_str, int(val_str) if val_str.isdigit() else None)
        if num and num > 0:
            result["pax"] = num
            result["is_explicit"] = True
            return result

    # 3. Single category or standard noun count (digits): "2 adults", "3 pilgrims", "4 people"
    digit_match = re.search(
        r"(\d+)\s*(?:people|pax|person|persons|members|pilgrims|travellers|travelers|adults|adult|seniors|children|kids)\b",
        t
    )
    if digit_match:
        result["pax"] = max(1, int(digit_match.group(1)))
        result["is_explicit"] = True
        return result

    # 4. Word numbers with noun: "two adults", "three pilgrims", "four people"
    for word, num in WORDS_TO_NUM.items():
        if re.search(r"\b" + word + r"\s*(?:people|pax|person|persons|members|pilgrims|travellers|travelers|adults|adult|seniors|children|kids)\b", t):
            result["pax"] = num
            result["is_explicit"] = True
            return result

    # 5. Specific phrasing: "we are 3", "5 of us", "group of 4", "family of 5"
    of_us_match = re.search(
        r"\b(?:there\s+will\s+be|there\s+are|we\s+are|it\s+is|it\s+will\s+be)?\s*(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+of\s+us\b",
        t
    )
    if of_us_match:
        val_str = of_us_match.group(1)
        num = WORDS_TO_NUM.get(val_str, int(val_str) if val_str.isdigit() else None)
        if num and num > 0:
            result["pax"] = num
            result["is_explicit"] = True
            return result

    phrase_match = re.search(
        r"\b(?:we\s+are|there\s+will\s+be|there\s+are|group\s+of|family\s+of|total\s+of)\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\b",
        t
    )
    if phrase_match:
        val_str = phrase_match.group(1)
        num = WORDS_TO_NUM.get(val_str, int(val_str) if val_str.isdigit() else None)
        if num and not re.search(r"\b" + str(val_str) + r"\s*days?\b", t):
            result["pax"] = num
            result["is_explicit"] = True
            return result

    # 6. Idiomatic group indicators
    if re.search(r"\b(?:couple|me\s+and\s+my\s+(?:wife|husband|spouse|partner))\b", t):
        result["pax"] = 2
        result["is_explicit"] = True
        return result
    if re.search(r"\b(?:solo|alone|just\s+me|just\s+myself|travelling\s+alone)\b", t):
        result["pax"] = 1
        result["is_explicit"] = True
        return result
    if re.search(r"\b(?:me\s+and\s+my\s+parents)\b", t):
        result["pax"] = 3
        result["is_explicit"] = True
        return result

    # 7. "for X" not followed by time/currency units
    for_match = re.search(
        r"\bfor\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\b(?!\s*(?:nights?|night\s+stay|days?|day|hours?|weeks?|months?|km|rupees?|rs\.?|inr))",
        t,
    )
    if for_match:
        val_str = for_match.group(1)
        num = WORDS_TO_NUM.get(val_str, int(val_str) if val_str.isdigit() else None)
        if num:
            result["pax"] = num
            result["is_explicit"] = True
            return result

    return result


def extract_pilgrim_count(text: str, current_pax: Optional[int] = None) -> Tuple[Optional[int], bool]:
    """
    Extracts number of pilgrims from text.
    Supports digits, word numbers, 'adults', 'children', 'seniors', 'couple', 'solo',
    and incremental adjustments ('add one more pilgrim').
    Returns (pax_count, is_explicit).
    """
    details = extract_passenger_details(text, current_pax=current_pax)
    if details.get("is_ambiguous"):
        return None, False
    return details.get("pax"), bool(details.get("is_explicit"))


def extract_group_breakdown(text: str) -> Dict[str, Optional[int]]:
    """Extracts explicit adult, child, and senior pilgrim counts when explicitly stated."""
    breakdown: Dict[str, Optional[int]] = {"adults": None, "children": None, "seniors": None}
    if not text:
        return breakdown
    t = text.lower()
    num_pat = r"(\d+|one|two|three|four|five|six|seven|eight|nine|ten)"
    for field, noun_pat in (
        ("adults", r"(?:adults?|grown-ups?)"),
        ("children", r"(?:children|child|kids?|minors?)"),
        ("seniors", r"(?:seniors?|senior\s+citizens?|elderly)"),
    ):
        m = re.search(rf"\b{num_pat}\s*{noun_pat}\b", t)
        if m:
            raw = m.group(1)
            val = WORDS_TO_NUM.get(raw, int(raw) if raw.isdigit() else None)
            if val is not None and val >= 0:
                breakdown[field] = val
    return breakdown


def extract_origin_city(text: str) -> Optional[str]:
    """
    Extracts and normalizes the departure/origin location from free text.
    Supports arbitrary Indian cities, towns, and transit hubs.
    Prevents Katra/Vaishno Devi destinations from being misclassified as origin.
    """
    if not text:
        return None

    t = text.strip()

    # 0. Check for sub-location / rural / village pattern via GeoResolver:
    try:
        from services.geo_resolver import get_geo_resolver
        geo = get_geo_resolver()
        if re.search(r"\b(?:village|hamlet|settlement|township|kasba|gram|remote|near)\b", t, re.IGNORECASE):
            resolved = geo.resolve_origin(t)
            if resolved and resolved.is_village_or_settlement:
                return resolved.clean_name
    except Exception:
        pass

    # Pattern 0A: Check for State-qualified origins (e.g. 'Bilaspur in Himachal Pradesh', 'Bilaspur, HP', 'Bilaspur CG', 'Anandpur in Punjab', 'Aurangabad, Bihar')
    for state_cand_raw, canon_state in sorted(INDIAN_STATE_VARIANTS.items(), key=lambda x: len(x[0]), reverse=True):
        state_match = re.search(
            r"(?:(?:from|out\s+of|leaving(?:\s+from)?|travelling\s+from|traveling\s+from|departing\s+from|starting\s+from|departure(?:\s+from)?|actually\s+from)\s+)?\b([A-Za-z]+)\b\s*(?:in|,|\s)\s*\b" + re.escape(state_cand_raw) + r"\b",
            t,
            re.IGNORECASE,
        )
        if state_match:
            city_cand = state_match.group(1).strip()
            if city_cand.lower() not in ORIGIN_STOPWORDS and city_cand.lower() not in DESTINATION_WORDS:
                if len(city_cand) >= 3:
                    return f"{city_cand.capitalize()}, {canon_state}"

    # Pattern A: Explicit origin markers (supports "From Jammu", "Starting from Jammu", "Our journey starts in Jammu")
    explicit_pat = (
        r"\b(?:from|out\s+of|leaving(?:\s+from)?|travelling\s+from|traveling\s+from|"
        r"departing\s+from|departing\s+in|starting\s+from|starting\s+in|starts?\s+in|starts?\s+from|"
        r"begin(?:ning)?\s+(?:in|from)|starting\s+city\s+(?:to|is)?|origin(?:\s+is)?|"
        r"we\s+are\s+from|i\s+am\s+from|coming\s+from|start\s+from|"
        r"departure\s+(?:city\s+)?(?:to|is|from)?|"
        r"(?:change|switch|make|set|update)\s+(?:the\s+|my\s+)?(?:departure\s+city|starting\s+city|departure|origin|city)\s*(?:to|as)?|"
        r"switch\s+(?:origin|city|departure)?\s*to|"
        r"flying\s+from|fly\s+from|train\s+from|bus\s+from|actually\s+from)\s+([A-Za-z\s]+)"
    )
    m = re.search(explicit_pat, t, re.IGNORECASE)
    if m:
        candidate_raw = m.group(1).strip()
        words = re.split(r"[\s,;]+", candidate_raw)
        clean_words = []
        for w in words:
            wl = w.lower()
            if wl in ORIGIN_STOPWORDS or wl in DESTINATION_WORDS:
                break
            if re.match(r"^[A-Za-z]+$", w):
                clean_words.append(w)
            if len(clean_words) >= 3:  # City names rarely exceed 3 words
                break

        if clean_words:
            candidate = " ".join(clean_words).strip()
            # Normalize candidate
            cand_lower = candidate.lower()
            if cand_lower in CITY_ALIASES:
                return CITY_ALIASES[cand_lower]
            if cand_lower not in DESTINATION_WORDS and len(candidate) >= 3:
                return " ".join([w.capitalize() for w in clean_words])

    # Pattern B: Direct city mentions if text is very short (e.g. user answering "Delhi" or "Pune")
    cleaned_short = re.sub(r"[^A-Za-z\s]", "", t).strip()
    words = cleaned_short.split()
    if 1 <= len(words) <= 3:
        cand_lower = cleaned_short.lower()
        if cand_lower in CITY_ALIASES:
            return CITY_ALIASES[cand_lower]
        if all(w.lower() not in ORIGIN_STOPWORDS and w.lower() not in DESTINATION_WORDS for w in words):
            if len(cleaned_short) >= 3:
                return " ".join([w.capitalize() for w in words])

    return None


def extract_destination_location(text: str) -> Optional[str]:
    """
    Extracts the destination location from text if mentioned.
    Returns None if no specific destination is mentioned.
    """
    if not text:
        return None

    t = text.lower()
    if "patnitop" in t:
        return "Patnitop"
    if "shiv khori" in t:
        return "Shiv Khori"
    if "srinagar" in t and "from srinagar" not in t:
        return "Srinagar"
    if "jammu" in t and "jammu tawi" not in t and "from jammu" not in t:
        if "to jammu" in t or "visit jammu" in t or "stay in jammu" in t:
            return "Jammu"
    if "katra" in t or "vaishno" in t or "bhawan" in t or "darshan" in t:
        return "Katra"

    return None


def extract_travel_mode(text: str) -> Optional[str]:
    """Extracts preferred mode of transport, returning None when user presents unresolved alternatives."""
    if not text:
        return None
    ambig, _ = extract_transport_ambiguity(text)
    if ambig:
        return None
    t = text.lower()
    if re.search(r"\b(train|rail|railway|vande\s+bharat|express)\b", t):
        return "train"
    if re.search(r"\b(flight|fly|flying|plane|air|airline)\b", t):
        return "flight"
    if re.search(r"\b(bus|volvo|coach)\b", t):
        return "bus"
    if re.search(r"\b(helicopter|heli)\b", t):
        return "helicopter"
    return None


def extract_transport_ambiguity(text: str) -> Tuple[bool, List[str]]:
    """
    Detects unresolved transport mode choices like 'train or flight, whichever is better'.
    Returns (is_ambiguous, modes_mentioned).
    """
    if not text:
        return False, []
    t = text.lower()
    modes = []
    if re.search(r"\b(train|rail|railway|vande\s+bharat)\b", t):
        modes.append("train")
    if re.search(r"\b(flight|fly|flying|plane|airline|air)\b", t):
        modes.append("flight")
    if re.search(r"\b(bus|volvo|coach)\b", t):
        modes.append("bus")
    if len(modes) >= 2 and re.search(
        r"\b(?:or|either|whichever|which\s+is\s+better|between|suggest|recommend|best)\b",
        t,
    ):
        return True, modes
    return False, modes


def extract_darshan_category(text: str) -> Optional[str]:
    """Extracts darshan category."""
    if not text:
        return None
    t = text.lower()
    if "helicopter" in t or "heli" in t:
        return "Helicopter Darshan"
    if "vip" in t or "special aarti" in t or "atka aarti" in t:
        return "VIP Darshan"
    if "normal" in t or "general" in t or "standard darshan" in t:
        return "Normal Darshan"
    return None


def extract_explicit_days_and_nights(text: str) -> Tuple[Optional[int], Optional[int], bool]:
    """
    Extracts explicit trip days and hotel nights separately, supporting both digits
    and word numbers, and detects explicit day/night conflicts (e.g. 2 days and 5 nights).
    Returns (explicit_days, explicit_nights, has_conflict).
    """
    if not text:
        return None, None, False
    t = text.lower()
    num_pat = r"(\d+|" + "|".join(WORDS_TO_NUM.keys()) + r")"

    explicit_days: Optional[int] = None
    explicit_nights: Optional[int] = None

    dm = re.search(rf"\b{num_pat}\s*[\s-]*days?\b", t)
    if dm:
        raw_d = dm.group(1)
        explicit_days = WORDS_TO_NUM.get(raw_d, int(raw_d) if raw_d.isdigit() else None)

    nm = re.search(rf"\b{num_pat}\s*[\s-]*(?:nights?|night\s+stay)\b", t)
    if nm:
        raw_n = nm.group(1)
        explicit_nights = WORDS_TO_NUM.get(raw_n, int(raw_n) if raw_n.isdigit() else None)

    has_conflict = bool(
        explicit_days is not None
        and explicit_nights is not None
        and explicit_nights > explicit_days
    )
    return explicit_days, explicit_nights, has_conflict


def extract_duration_days(text: str) -> Optional[int]:
    """Extracts duration of trip in days cleanly from digit or word-number day/night phrases."""
    days_val, nights_val, has_conflict = extract_explicit_days_and_nights(text)
    if has_conflict:
        return None
    if days_val is not None:
        return days_val
    if nights_val is not None:
        return nights_val + 1
    return None


def extract_budget_preference(text: str) -> Tuple[Optional[float], Optional[str]]:
    """Extracts budget value and style."""
    if not text:
        return None, None
    t = text.lower()
    bm = re.search(r"(?:₹|rs\.?|inr|budget\s*(?:of|is)?)\s*(\d+(?:,\d+)?(?:\s*k)?)", t)
    if bm:
        raw_val = bm.group(1).replace(",", "").strip()
        if raw_val.endswith("k"):
            val = float(raw_val[:-1]) * 1000
        else:
            val = float(raw_val)
        return val, "custom"

    if re.search(r"\b(luxury|premium|deluxe|5-star|five\s+star)\b", t):
        return None, "luxury"
    if re.search(r"\b(budget|economy|cheap|affordable|dharamshala)\b", t):
        return None, "budget"
    if re.search(r"\b(balanced|standard|moderate)\b", t):
        return None, "balanced"

    return None, None


def extract_accessibility_needs(text: str) -> List[str]:
    """Extracts accessibility and elderly pilgrim assistance requests."""
    if not text:
        return []
    t = text.lower()
    needs = []
    if re.search(r"\b(battery\s*car|electric\s*car)\b", t):
        needs.append("battery_car")
    if re.search(r"\b(wheelchair|physically\s*challenged|handicap|disabled)\b", t):
        needs.append("wheelchair")
    if re.search(r"\b(senior|elderly|parents|grandparents|old\s*age)\b", t):
        needs.append("senior_citizen")
    if re.search(r"\b(palki|palanquin)\b", t):
        needs.append("palki")
    if re.search(r"\b(pony|horse|ghodi)\b", t):
        needs.append("pony")
    return needs


MONTH_NAME_TO_NUM = {
    "jan": 1, "january": 1,
    "feb": 2, "february": 2,
    "mar": 3, "march": 3,
    "apr": 4, "april": 4,
    "may": 5,
    "jun": 6, "june": 6,
    "jul": 7, "july": 7,
    "aug": 8, "august": 8,
    "sep": 9, "sept": 9, "september": 9,
    "oct": 10, "october": 10,
    "nov": 11, "november": 11,
    "dec": 12, "december": 12,
}


def _infer_upcoming_year(month_num: int, day_num: int, ref_date: Optional[date] = None) -> int:
    """Chooses the valid current/upcoming calendar year when the user omits the year."""
    today = ref_date or date.today()
    candidate_year = today.year
    try:
        cand_date = date(candidate_year, month_num, day_num)
        if cand_date < today:
            return candidate_year + 1
    except ValueError:
        pass
    return candidate_year


def extract_travel_dates(text: str, ref_date: Optional[date] = None) -> Tuple[Optional[str], Optional[str], bool]:
    """
    Extracts start_date and return_date as YYYY-MM-DD.
    Returns (start_date, return_date, is_ambiguous).
    Detects:
      1. Ambiguous numerical slash/dot formats (e.g. 05/06/2026).
      2. Explicit alternative choices ('20 December or 25 December') without falsely treating
         the alternative option as a return date.
    """
    if not text:
        return None, None, False

    t = text.strip()
    tl = t.lower()
    is_ambiguous = False
    start_date = None
    return_date = None

    # Check for ambiguous numerical slash/dot date (e.g. 05/06/2026 or 06/05/2026)
    slash_match = re.search(r"\b(\d{1,2})[/\.](\d{1,2})[/\.](\d{4})\b", t)
    if slash_match:
        n1, n2, y = int(slash_match.group(1)), int(slash_match.group(2)), int(slash_match.group(3))
        if 1 <= n1 <= 12 and 1 <= n2 <= 12 and n1 != n2:
            is_ambiguous = True

    months_pat = "|".join(MONTH_NAME_TO_NUM.keys())
    dm_match = re.findall(
        rf"\b(\d{{1,2}})(?:st|nd|rd|th)?\s+({months_pat})\b(?:\s*,?\s*(\d{{4}}))?",
        t,
        re.I
    )
    md_match = re.findall(
        rf"\b({months_pat})\s+(\d{{1,2}})(?:st|nd|rd|th)?\b(?:\s*,?\s*(\d{{4}}))?",
        t,
        re.I
    )

    found_dates = []
    for day_str, m_str, y_str in dm_match:
        d = int(day_str)
        m = MONTH_NAME_TO_NUM[m_str.lower()]
        y = int(y_str) if y_str else _infer_upcoming_year(m, d, ref_date=ref_date)
        if 1 <= d <= 31:
            ds = f"{y:04d}-{m:02d}-{d:02d}"
            if ds not in found_dates:
                found_dates.append(ds)

    for m_str, day_str, y_str in md_match:
        d = int(day_str)
        m = MONTH_NAME_TO_NUM[m_str.lower()]
        y = int(y_str) if y_str else _infer_upcoming_year(m, d, ref_date=ref_date)
        if 1 <= d <= 31:
            ds = f"{y:04d}-{m:02d}-{d:02d}"
            if ds not in found_dates:
                found_dates.append(ds)

    iso_match = re.findall(r"\b(\d{4})-(\d{2})-(\d{2})\b", t)
    for y, m, d in iso_match:
        ds = f"{int(y):04d}-{int(m):02d}-{int(d):02d}"
        if ds not in found_dates:
            found_dates.append(ds)

    if len(found_dates) >= 2:
        date_atom_pat = (
            rf"(?:\d{{1,2}}(?:st|nd|rd|th)?\s+(?:{months_pat})(?:\s*,?\s*\d{{4}})?|"
            rf"(?:{months_pat})\s+\d{{1,2}}(?:st|nd|rd|th)?(?:\s*,?\s*\d{{4}})?|"
            rf"\d{{4}}-\d{{2}}-\d{{2}})"
        )
        # Explicitly joined alternatives: "20 December or 25 December", "either 20 Dec or 25 Dec"
        explicit_date_alt = bool(
            re.search(rf"{date_atom_pat}\s*(?:,?\s*\bor\b|\s*/\s*)\s*{date_atom_pat}", t, re.I)
        )
        # Only inspect local date range cues (not unrelated words like "from Pune to Katra")
        explicit_return_cue = bool(
            re.search(r"\b(?:return|returning|back)\b", tl)
            or re.search(rf"{date_atom_pat}\s*(?:\bto\b|\btill\b|\buntil\b|\bthrough\b|—|–|->|-)\s*{date_atom_pat}", t, re.I)
        )
        has_alt_cue = explicit_date_alt or bool(re.search(r"\b(?:or|either|whichever|instead\s+of)\b", tl))
        if explicit_date_alt or (has_alt_cue and not explicit_return_cue):
            # Two competing candidate dates (e.g. "20 December or 25 December") -> ask clarification
            return None, None, True
        start_date = found_dates[0]
        if explicit_return_cue or len(found_dates) == 2:
            return_date = found_dates[1]
    elif len(found_dates) == 1 and not is_ambiguous:
        start_date = found_dates[0]

    return start_date, return_date, is_ambiguous


def extract_own_vehicle(text: str) -> bool:
    """Extracts whether the user is travelling using their own vehicle/car."""
    if not text:
        return False
    t = text.lower()
    return bool(re.search(
        r"\b(own\s+vehicle|own\s+car|our\s+own\s+vehicle|our\s+own\s+car|my\s+own\s+car|my\s+own\s+vehicle|"
        r"personal\s+vehicle|personal\s+car|driving\s+down|driving\s+our\s+car|driving\s+by\s+car|"
        r"by\s+own\s+car|by\s+our\s+car|with\s+our\s+car|in\s+our\s+own\s+vehicle|in\s+my\s+own\s+car|"
        r"drive\s+down|driving\s+to\s+katra|by\s+road\s+in\s+my\s+car)\b",
        t
    ))


def extract_hotel_preference(text: str) -> Tuple[Optional[bool], Optional[str], Optional[int]]:
    """
    Extracts hotel booking selection, category, and night count.
    Returns (hotel_selected, category, nights).
    """
    if not text:
        return None, None, None
    t = text.lower()
    hotel_selected = None
    hotel_cat = None
    nights = None

    if re.search(r"\b(no\s+hotel|without\s+hotel|don't\s+need\s+(a\s+)?hotel|dont\s+need\s+(a\s+)?hotel|no\s+stay|own\s+stay|own\s+arrangement\s+for\s+stay|stay\s+with\s+(friends?|relatives?|family)|no\s+accommodation)\b", t):
        hotel_selected = False
    elif re.search(r"\b(need\s+(a\s+)?hotel|book\s+(a\s+)?hotel|hotel\s+booking|require\s+(a\s+)?hotel|with\s+hotel|hotel\s+in\s+katra|standard\s+hotel|budget\s+hotel|luxury\s+hotel|hotel\s+stay|need\s+accommodation)\b", t):
        hotel_selected = True

    num_pat = r"(\d+|" + "|".join(WORDS_TO_NUM.keys()) + r")"
    nm = re.search(rf"\b{num_pat}\s*(?:nights?|night\s+stay)\b", t)
    if nm:
        raw_n = nm.group(1)
        nights = WORDS_TO_NUM.get(raw_n, int(raw_n) if raw_n.isdigit() else None)
        if nights and hotel_selected is None:
            # Explicit night stay request ("hotel for two nights" / "stay to three nights") implies stay unless rejected
            if re.search(r"\b(?:hotel|stay|room|accommodation)\b", t):
                hotel_selected = True

    if re.search(r"\b(luxury|5\s*star|deluxe)\b", t):
        hotel_cat = "Luxury"
    elif re.search(r"\b(budget|dormitory|cheap)\b", t):
        hotel_cat = "Budget"
    elif re.search(r"\b(standard|moderate)\b", t):
        hotel_cat = "Standard"

    return hotel_selected, hotel_cat, nights


def extract_transport_preference(text: str) -> Tuple[Optional[bool], Optional[str]]:
    """
    Extracts transport booking selection and mode.
    Returns (transport_selected, mode). Never guesses a mode when user states unresolved alternatives.
    """
    if not text:
        return None, None
    t = text.lower()
    if extract_own_vehicle(text):
        return False, "own_vehicle"
    if re.search(r"\b(no\s+transport|without\s+transport|don't\s+need\s+transport|dont\s+need\s+transport)\b", t):
        return False, None
    ambig, _ = extract_transport_ambiguity(text)
    if ambig:
        return True, None
    if re.search(r"\b(train|flight|bus|cab|taxi|helicopter|transport\s+needed|book\s+transport|need\s+transport|travel\s+by\s+train|travel\s+by\s+flight|travel\s+by\s+bus)\b", t):
        mode = "train"
        if "flight" in t or "air" in t:
            mode = "flight"
        elif "bus" in t:
            mode = "bus"
        elif "cab" in t or "taxi" in t:
            mode = "cab"
        elif "helicopter" in t:
            mode = "helicopter"
        return True, mode
    return None, None


def extract_pilgrim_records(text: str, total_pax: Optional[int] = None) -> List[Dict[str, Any]]:
    """
    Extracts individual pilgrim records from conversation.
    Returns a list of dicts: [{'full_name': '...', 'age': ...}]
    """
    if not text:
        return []

    pilgrims = []

    # 1. Primary booker phrasing: "My name is X and I am Y" / "I am X, age Y"
    me_match = re.search(
        r"(?:my\s+name\s+is|i\s+am|myself)\s+([A-Za-z]+)(?:\s*,?\s*(?:and\s+)?(?:i\s+am\s+)?(?:age\s+)?(\d{1,3}))?",
        text,
        re.I
    )
    if me_match:
        p_name = me_match.group(1).strip().capitalize()
        p_age = int(me_match.group(2)) if me_match.group(2) else None
        if p_name.lower() not in ("planning", "travelling", "going", "looking", "interested", "from", "with"):
            pilgrims.append({"full_name": p_name, "age": p_age})

    # 2. Pattern for lists: "Name, age 20", "Name - 20", "Name (20)", "Name: 20", "Name is 20"
    list_items = re.findall(
        r"\b([A-Z][a-zA-Z]+)\s*(?:,|:|-|\()?\s*(?:age|aged|is)?\s*(\d{1,3})\s*(?:\)|years?\s*old)?\b",
        text
    )
    for name, age_str in list_items:
        clean_name = name.strip().capitalize()
        if clean_name.lower() in (
            "we", "are", "people", "person", "pilgrim", "pilgrims", "adult", "adults",
            "december", "january", "november", "october", "katra", "delhi", "jammu",
            "hotel", "yatra", "train", "flight", "bus", "car", "start", "travel"
        ):
            continue
        age = int(age_str)
        if 1 <= age <= 120:
            if not any(p["full_name"].lower() == clean_name.lower() for p in pilgrims):
                pilgrims.append({"full_name": clean_name, "age": age})

    return pilgrims


def extract_primary_contact(text: str, pilgrims: Optional[List[Dict[str, Any]]] = None) -> Dict[str, Any]:
    """Extracts primary contact booker information (name, phone, email)."""
    contact = {"name": "", "phone": "", "email": ""}
    if not text:
        return contact

    pm = re.search(r"\b(?:\+?91[\s-]?)?([6-9]\d{9})\b", text)
    if pm:
        contact["phone"] = pm.group(1)

    em = re.search(r"\b([a-zA-Z0-9_.+-]+@[a-zA-Z0-9-]+\.[a-zA-Z0-9-.]+)\b", text)
    if em:
        contact["email"] = em.group(1)

    nm = re.search(
        r"(?:my\s+name\s+is|i\s+am|contact(?:\s+person)?(?:\s+is)?|booker(?:\s+is)?)\s+([A-Za-z]+)",
        text,
        re.I
    )
    if nm:
        cand = nm.group(1).strip().capitalize()
        if cand.lower() not in ("planning", "travelling", "going", "looking", "interested", "from", "on", "with"):
            contact["name"] = cand
    elif pilgrims and len(pilgrims) > 0 and pilgrims[0].get("full_name"):
        contact["name"] = pilgrims[0]["full_name"]

    return contact


# -----------------------------------------------------------------------------
# 4. Nationwide Connecting Transit Guidance (Part D)
# -----------------------------------------------------------------------------

TRANSIT_HUBS_DIRECT = {
    "Delhi", "Jammu", "Udhampur", "Katra", "Amritsar", "Chandigarh",
    "Ludhiana", "Jalandhar", "Pathankot", "Jaipur", "Jodhpur", "Ahmedabad",
    "Bhopal", "Indore", "Lucknow", "Varanasi", "Patna", "Haridwar",
    "Rishikesh", "Pune", "Mumbai", "Kolkata", "Bangalore", "Bengaluru",
    "Chennai", "Hyderabad", "Srinagar", "Dharamshala", "Manali", "Mandi", "Shimla",
}

REGION_CONNECTING_GUIDANCE = {
    # Maharashtra / West
    "Pune": {
        "hub": "Mumbai / New Delhi",
        "guidance": "From Pune, pilgrims typically take an express train or short flight to Mumbai (CSMT/BCT) or New Delhi (NDLS), connecting directly to the Vande Bharat Express or direct trains to SVDK / Katra.",
    },
    "Nagpur": {
        "hub": "New Delhi",
        "guidance": "From Nagpur, express trains (e.g. Andaman Express / Grand Trunk connecting via NDLS) or flights connect to Jammu and Katra.",
    },
    # Gujarat
    "Surat": {
        "hub": "Ahmedabad / Mumbai",
        "guidance": "From Surat, direct superfast trains run via Ahmedabad (Sarvodaya Exp) to Katra, or pilgrims connect via Mumbai/Delhi.",
    },
    "Vadodara": {
        "hub": "Ahmedabad",
        "guidance": "From Vadodara, direct express trains (Sarvodaya Exp) connect via Ahmedabad to SVDK Katra.",
    },
    # Rajasthan
    "Jaipur": {
        "hub": "Delhi / Jammu",
        "guidance": "From Jaipur, daily trains (Pooja SF Express 12413 / Shalimar Exp) run directly to Jammu Tawi, or pilgrims connect via New Delhi.",
    },
    "Jodhpur": {
        "hub": "Delhi",
        "guidance": "From Jodhpur, overnight trains connect to New Delhi, followed by the morning Vande Bharat to Katra.",
    },
    # UP / Bihar / Central
    "Lucknow": {
        "hub": "Delhi / Jammu",
        "guidance": "From Lucknow, direct trains (Begampura Express 12237) run to Jammu Tawi, or pilgrims travel via New Delhi to Katra.",
    },
    "Varanasi": {
        "hub": "Delhi / Jammu",
        "guidance": "From Varanasi, direct trains (Begampura Express 12237) connect to Jammu Tawi, or pilgrims take direct flights to New Delhi / Jammu.",
    },
    "Kanpur": {
        "hub": "Delhi",
        "guidance": "From Kanpur, frequent Shatabdi and Vande Bharat trains reach New Delhi (4.5h), with seamless onward connections to SVDK Katra.",
    },
    "Patna": {
        "hub": "Delhi",
        "guidance": "From Patna, direct express trains (Archana Express 12355) run to Jammu Tawi twice weekly, or pilgrims connect via New Delhi.",
    },
    "Bhopal": {
        "hub": "Delhi",
        "guidance": "From Bhopal, direct trains (Malwa Express 12919) run directly to Shri Mata Vaishno Devi Katra (SVDK).",
    },
    "Indore": {
        "hub": "Delhi",
        "guidance": "From Indore, the Malwa Express (12919) connects directly to Shri Mata Vaishno Devi Katra (SVDK).",
    },
    # South India
    "Hyderabad": {
        "hub": "New Delhi / Jammu",
        "guidance": "From Hyderabad, daily flights connect to Jammu (IXJ with DEL layover) or direct express trains (e.g. Telangana Exp) reach New Delhi for the Vande Bharat to Katra.",
    },
    "Kochi": {
        "hub": "New Delhi / Bangalore",
        "guidance": "From Kochi, flights operate via New Delhi or Bengaluru to Jammu Civil Enclave (IXJ), or direct long-distance trains (Himsagar Express) connect to Katra.",
    },
    # North-East
    "Guwahati": {
        "hub": "New Delhi / Kolkata",
        "guidance": "From Guwahati, connecting flights operate via New Delhi to Jammu (IXJ), or the Lohit Express (15651) runs weekly to Jammu Tawi.",
    },
}


def get_transit_guidance_for_origin(origin: str) -> Dict[str, Any]:
    """
    Returns authentic route status for an origin city:
    - is_direct_curated: whether direct static timetable schedules are in local dataset
    - transit_hub: recommended connecting hub if not direct
    - guidance_text: truthful travel guidance without inventing fares or flight numbers
    """
    norm = CITY_ALIASES.get(origin.lower(), origin)
    if norm in TRANSIT_HUBS_DIRECT:
        return {
            "origin": norm,
            "has_verified_direct": True,
            "transit_hub": None,
            "guidance_text": f"Direct verified schedules from {norm} to Jammu / Katra are available in our curated registry.",
        }

    # Universal Origin & Connecting Journey Engine integration
    try:
        from services.connecting_journey_engine import get_connecting_journey_engine
        engine = get_connecting_journey_engine()
        conn_res = engine.plan_connecting_journey(origin)
        if conn_res and conn_res.get("status") == "CONNECTING_ROUTES_AVAILABLE":
            resolved = conn_res.get("resolved_location", {})
            gateway = resolved.get("primary_gateway_hub") or "New Delhi / Jammu"
            return {
                "origin": resolved.get("clean_name", origin),
                "has_verified_direct": False,
                "transit_hub": gateway,
                "guidance_text": conn_res.get("strategy_summary"),
                "connecting_options": conn_res.get("options", []),
                "fallback_level": conn_res.get("fallback_level"),
            }
        elif conn_res and conn_res.get("status") == "NEEDS_CLARIFICATION":
            return {
                "origin": origin,
                "has_verified_direct": False,
                "transit_hub": None,
                "guidance_text": conn_res.get("clarification_prompt"),
                "requires_clarification": True,
                "clarification_prompt": conn_res.get("clarification_prompt"),
                "fallback_level": "Level 5: Additional Clarification",
            }
        elif conn_res and conn_res.get("status") == "UNRESOLVED_LOCATION":
            return {
                "origin": origin,
                "has_verified_direct": False,
                "transit_hub": None,
                "guidance_text": conn_res.get("clarification_prompt"),
                "requires_clarification": True,
                "is_invalid": True,
                "clarification_prompt": conn_res.get("clarification_prompt"),
                "fallback_level": "Level 5: Unresolved Location",
            }
    except Exception:
        pass

    info = REGION_CONNECTING_GUIDANCE.get(norm)
    if info:
        return {
            "origin": norm,
            "has_verified_direct": False,
            "transit_hub": info["hub"],
            "guidance_text": info["guidance"],
        }

    return {
        "origin": norm,
        "has_verified_direct": False,
        "transit_hub": "New Delhi / Jammu",
        "guidance_text": (
            f"From {norm}, direct timetable telemetry to Katra/Jammu is not in our verified prototype dataset. "
            "Pilgrims generally connect via New Delhi (NDLS) or Jammu Tawi (JAT) by express train or flight. "
            "We can plan your Katra stay, yatra registration, and darshan itinerary seamlessly."
        ),
    }


# -----------------------------------------------------------------------------
# 5. Core State Merge & Slot Logic
# -----------------------------------------------------------------------------

def update_conversation_state(text: str, current_state: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """
    Extracts all travel planning entities from text and merges with existing conversation state.
    Supports Hindi, Urdu, Punjabi, Assamese, Tamil, Telugu, and English uniformly via
    multilingual canonicalization while keeping explicit vs inferred/default provenance intact.
    """
    raw_state = current_state or {}
    if "state" in raw_state and isinstance(raw_state["state"], dict):
        st = dict(raw_state["state"])
        is_full_session = True
    else:
        st = dict(raw_state)
        is_full_session = False
    req = dict(st.get("requirements") or {})
    explicit_fields = set(req.get("_explicit_fields") or [])

    from agents.multilingual_canonicalizer import canonicalize_booking_text
    canon = canonicalize_booking_text(text)

    # 1. Pax & Group Breakdown
    prev_pax_val = req.get("pax")
    pax_details = extract_passenger_details(canon, current_pax=prev_pax_val)
    if pax_details.get("is_ambiguous"):
        req["pending_pax_ambiguity"] = True
        st["pending_pax_ambiguity"] = True
        req["pax_options_mentioned"] = pax_details.get("ambiguous_options") or []
        req["_pax_explicit"] = False
        explicit_fields.discard("pax")
    elif pax_details.get("is_explicit") and pax_details.get("pax") is not None:
        pax_val = pax_details["pax"]
        req["pending_pax_ambiguity"] = False
        st["pending_pax_ambiguity"] = False
        req.pop("pax_options_mentioned", None)
        if prev_pax_val is not None and int(prev_pax_val) != int(pax_val) and req.get("_pax_explicit"):
            st["budget_evaluation"] = None
            req["budget_evaluation"] = None
            req["_invalidated_pax_pricing"] = True
        req["pax"] = pax_val
        req["pilgrim_count"] = pax_val
        req["_pax_explicit"] = True
        explicit_fields.add("pax")
    elif not req.get("pax"):
        req["pax"] = 1
        req["pilgrim_count"] = 1

    group_counts = pax_details.get("breakdown") or extract_group_breakdown(canon)
    for g_key, req_key in (("adults", "adult_count"), ("children", "child_count"), ("seniors", "senior_count")):
        if group_counts.get(g_key) is not None:
            req[req_key] = group_counts[g_key]
            explicit_fields.add(req_key)

    # 1.5 Pending Ambiguity Disambiguation (Follow-up Turn)
    pending_amb = st.get("pending_ambiguity") or req.get("pending_ambiguity")
    t_clean = canon.lower().strip()
    origin_val = extract_origin_city(canon)

    if pending_amb:
        p_lower = pending_amb.lower()
        disambiguated = None
        # Check if user provides state or district that resolves the pending ambiguous origin
        if p_lower == "bilaspur":
            if any(w in t_clean for w in ("himachal", "hp")):
                disambiguated = "Bilaspur, Himachal Pradesh"
            elif any(w in t_clean for w in ("chhattisgarh", "cg", "raipur")):
                disambiguated = "Bilaspur, Chhattisgarh"
        elif p_lower == "anandpur":
            if any(w in t_clean for w in ("punjab", "pb", "sahib", "rupnagar")):
                disambiguated = "Anandpur Sahib, Punjab"
            elif any(w in t_clean for w in ("odisha", "orissa", "kendujhar", "keonjhar")):
                disambiguated = "Anandpur, Odisha"
        elif p_lower == "aurangabad":
            if any(w in t_clean for w in ("maharashtra", "mh", "sambhaji")):
                disambiguated = "Aurangabad, Maharashtra"
            elif any(w in t_clean for w in ("bihar", "br")):
                disambiguated = "Aurangabad, Bihar"
        elif p_lower == "rampur":
            if any(w in t_clean for w in ("himachal", "hp", "bushahr", "shimla")):
                disambiguated = "Rampur, Himachal Pradesh"
            elif any(w in t_clean for w in ("uttar pradesh", "up", "moradabad")):
                disambiguated = "Rampur, Uttar Pradesh"
        elif p_lower == "pratapgarh":
            if any(w in t_clean for w in ("rajasthan", "rj")):
                disambiguated = "Pratapgarh, Rajasthan"
            elif any(w in t_clean for w in ("uttar pradesh", "up", "prayagraj", "allahabad")):
                disambiguated = "Pratapgarh, Uttar Pradesh"

        if disambiguated:
            req["origin"] = disambiguated
            explicit_fields.add("origin")
            st["pending_ambiguity"] = None
            req["pending_ambiguity"] = None
        elif origin_val and origin_val.lower() != p_lower:
            # User explicitly switched to a different origin
            req["origin"] = origin_val
            explicit_fields.add("origin")
            st["pending_ambiguity"] = None
            req["pending_ambiguity"] = None
    elif origin_val:
        if req.get("origin") and origin_val.lower() != str(req.get("origin")).lower():
            # Origin changed -> invalidate cached incompatible transport selection
            sel_opts = dict(st.get("selected_options") or {})
            if sel_opts.pop("transport", None) is not None:
                st["selected_options"] = sel_opts
                st["pending_options"] = []
                req["_invalidated_transport"] = True
        req["origin"] = origin_val
        explicit_fields.add("origin")

    # 3. Destination (Preserve established destination unless user explicitly names a new one)
    dest_val = extract_destination_location(canon)
    pilgrim_terms = (
        "vaishno", "devi", "katra", "bhawan", "darshan", "parchi", "yatra",
        "pilgrim", "pilgrims", "shrine", "temple", "ardhkuwari", "bhairon",
        "mata rani", "mata", "sanctum"
    )
    has_pilgrim_context = any(w in canon.lower() for w in pilgrim_terms)

    if dest_val:
        prev_dest = req.get("destination")
        if prev_dest and str(dest_val).strip().lower() != str(prev_dest).strip().lower():
            # Destination changed -> invalidate destination-bound hotels, transport/routes, itinerary & cost estimates
            st["selected_options"] = {}
            st["pending_options"] = []
            st["hotel"] = None
            st["itinerary"] = None
            st["last_itinerary_context"] = None
            st["feasible_places"] = None
            st["infeasible_places"] = None
            st["budget_evaluation"] = None
            for stale_k in ("selected_options", "pending_options", "hotel", "selected_hotel", "itinerary_data", "budget_evaluation"):
                req.pop(stale_k, None)
            req["_invalidated_destination"] = prev_dest
        req["destination"] = dest_val
        explicit_fields.add("destination")
    elif req.get("destination"):
        # Retain destination already established in conversation state (do not overwrite Patnitop with Katra)
        pass
    elif has_pilgrim_context:
        req["destination"] = "Katra"
        if any(w in canon.lower() for w in ("vaishno", "katra", "bhawan")):
            explicit_fields.add("destination")
    elif origin_val:
        req["destination"] = None
    else:
        req["destination"] = "Katra"

    # 4. Mode & Ambiguity / Stale Selection Resolution
    prev_mode = req.get("mode")
    prev_own_vehicle = bool(req.get("own_vehicle", False))
    mode_ambig, ambig_modes = extract_transport_ambiguity(canon)
    mode_val = extract_travel_mode(canon)

    if mode_ambig and not extract_own_vehicle(canon):
        req["pending_transport_ambiguity"] = True
        req["transport_options_mentioned"] = ambig_modes
        st["pending_transport_ambiguity"] = True
        req["mode"] = None
        req["transport_preference"] = None
        explicit_fields.discard("mode")
    elif mode_val:
        req["pending_transport_ambiguity"] = False
        req["transport_options_mentioned"] = []
        st["pending_transport_ambiguity"] = False
        req["own_vehicle"] = False
        req["transport_selected"] = True
        req["mode"] = mode_val
        req["transport_preference"] = mode_val
        explicit_fields.add("mode")
        if prev_mode and prev_mode != mode_val:
            sel_opts = dict(st.get("selected_options") or {})
            sel_opts.pop("transport", None)
            st["selected_options"] = sel_opts
            st["pending_options"] = []
            req["_invalidated_transport"] = True
            req["_previous_mode"] = prev_mode

    # 5. Darshan Category
    cat_val = extract_darshan_category(canon)
    if cat_val:
        req["category"] = cat_val
        req["darshan_preference"] = cat_val
        explicit_fields.add("category")

    # 6. Duration & Hotel Nights
    exp_days, exp_nights, day_night_conflict = extract_explicit_days_and_nights(canon)
    if day_night_conflict:
        req["pending_duration_conflict"] = True
        st["pending_duration_conflict"] = True
    else:
        if exp_days or exp_nights:
            req["pending_duration_conflict"] = False
            st["pending_duration_conflict"] = False
        if exp_days:
            req["duration_days"] = exp_days
            explicit_fields.add("duration_days")
        if exp_nights:
            req["hotel_nights"] = exp_nights
            explicit_fields.add("hotel_nights")
            if not exp_days:
                if not req.get("duration_days") or int(req.get("duration_days") or 0) <= exp_nights or "duration_days" not in explicit_fields:
                    req["duration_days"] = exp_nights + 1

    # 7. Budget
    budget_val, budget_style = extract_budget_preference(canon)
    if budget_val:
        req["total_budget"] = budget_val
        req["budget"] = budget_val
        explicit_fields.add("budget")
    if budget_style:
        req["travel_style"] = budget_style

    # 8. Accessibility
    acc_needs = extract_accessibility_needs(canon)
    if acc_needs:
        existing_acc = list(req.get("accessibility_requirements") or [])
        for n in acc_needs:
            if n not in existing_acc:
                existing_acc.append(n)
        req["accessibility_requirements"] = existing_acc
        explicit_fields.add("accessibility_requirements")

    # 9. Travel Dates (start_date, return_date, date ambiguity)
    prev_start_d = req.get("start_date")
    start_d, return_d, date_ambiguous = extract_travel_dates(canon)
    if date_ambiguous:
        st["pending_date_ambiguity"] = True
        req["pending_date_ambiguity"] = True
        # Clear only unconfirmed ambiguous date locks when user asks alternatives
        req.pop("return_date", None)
        if not req.get("_date_explicit"):
            req.pop("start_date", None)
            req.pop("travel_date", None)
    else:
        if start_d:
            if prev_start_d and str(prev_start_d)[:10] != str(start_d)[:10] and req.get("_date_explicit"):
                # Date changed -> invalidate date-dependent carrier/hotel selections and budget eval
                sel_opts = dict(st.get("selected_options") or {})
                sel_opts.pop("transport", None)
                sel_opts.pop("accommodation", None)
                st["selected_options"] = sel_opts
                st["pending_options"] = []
                st["budget_evaluation"] = None
                req["_invalidated_dates"] = True
            req["start_date"] = start_d
            req["travel_date"] = start_d
            req["_date_explicit"] = True
            explicit_fields.add("start_date")
            st["pending_date_ambiguity"] = False
            req["pending_date_ambiguity"] = False
        if return_d:
            req["return_date"] = return_d
            explicit_fields.add("return_date")
        elif req.get("start_date") and (exp_days or exp_nights) and not day_night_conflict:
            try:
                st_dt = date.fromisoformat(str(req["start_date"])[:10])
                nights_span = int(req.get("hotel_nights") or max(1, int(req.get("duration_days") or 4) - 1))
                req["return_date"] = (st_dt + timedelta(days=nights_span)).isoformat()
            except Exception:
                pass

    # 10. Own Vehicle Preference
    if extract_own_vehicle(canon):
        req["own_vehicle"] = True
        req["transport_selected"] = False
        req["mode"] = "own_vehicle"
        req["transport_preference"] = "own_vehicle"
        req["pending_transport_ambiguity"] = False
        st["pending_transport_ambiguity"] = False
        explicit_fields.add("own_vehicle")
        explicit_fields.add("transport_selected")
        if prev_mode and prev_mode != "own_vehicle" and not prev_own_vehicle:
            sel_opts = dict(st.get("selected_options") or {})
            sel_opts.pop("transport", None)
            st["selected_options"] = sel_opts
            st["pending_options"] = []
            req["_invalidated_transport"] = True

    # 11. Hotel Preference
    h_sel, h_cat, h_nights = extract_hotel_preference(canon)
    if h_sel is not None:
        req["hotel_selected"] = h_sel
        explicit_fields.add("hotel_selected")
        if h_sel is False:
            sel_opts = dict(st.get("selected_options") or {})
            sel_opts.pop("accommodation", None)
            st["selected_options"] = sel_opts
    if h_cat:
        req["hotel_category"] = h_cat
        req["accommodation_preference"] = h_cat
        explicit_fields.add("hotel_category")
    if h_nights and not day_night_conflict:
        req["hotel_nights"] = h_nights
        explicit_fields.add("hotel_nights")

    # 12. Transport Selection
    t_sel, t_mode = extract_transport_preference(canon)
    if t_sel is not None and not extract_own_vehicle(canon):
        req["transport_selected"] = t_sel
        explicit_fields.add("transport_selected")
        if t_sel is False:
            req["own_vehicle"] = False
            req["mode"] = None
            sel_opts = dict(st.get("selected_options") or {})
            sel_opts.pop("transport", None)
            st["selected_options"] = sel_opts
            req["_invalidated_transport"] = True
    if t_mode and not req.get("own_vehicle") and not mode_ambig:
        req["mode"] = t_mode
        req["transport_preference"] = t_mode
        explicit_fields.add("mode")

    # 13. Individual Pilgrim Records (preserve mixed-case raw text first, fallback to canon)
    extracted_pilgrims = extract_pilgrim_records(text, total_pax=req.get("pax")) or extract_pilgrim_records(canon, total_pax=req.get("pax"))
    if extracted_pilgrims:
        existing_pilgrims = list(req.get("pilgrims") or [])
        if len(extracted_pilgrims) >= len(existing_pilgrims):
            req["pilgrims"] = extracted_pilgrims
        else:
            merged = {p["full_name"].lower(): p for p in existing_pilgrims if p.get("full_name")}
            for p in extracted_pilgrims:
                merged[p["full_name"].lower()] = p
            req["pilgrims"] = list(merged.values())
        explicit_fields.add("pilgrims")

    # 14. Primary Contact / Booker Information
    contact = extract_primary_contact(text, pilgrims=req.get("pilgrims"))
    existing_contact = dict(req.get("primary_contact") or {})
    for k in ("name", "phone", "email"):
        if contact.get(k):
            existing_contact[k] = contact[k]
            explicit_fields.add(f"primary_contact_{k}")
    req["primary_contact"] = existing_contact

    req["_explicit_fields"] = list(explicit_fields)
    st["requirements"] = req
    if is_full_session:
        raw_state["state"] = st
        return raw_state
    return st


def evaluate_missing_slots(state: Dict[str, Any]) -> List[str]:
    """
    Evaluates what slots are genuinely missing and required for the next step.
    Never marks origin, destination, or pax as missing if they have already been provided.
    """
    req = state.get("requirements") or {}
    explicit = set(req.get("_explicit_fields") or [])
    missing = []

    # Date / duration / transport ambiguities take immediate clarification priority
    if state.get("pending_date_ambiguity") or req.get("pending_date_ambiguity"):
        missing.append("date_clarification")
        return missing

    if state.get("pending_duration_conflict") or req.get("pending_duration_conflict"):
        missing.append("duration_clarification")
        return missing

    if state.get("pending_transport_ambiguity") or req.get("pending_transport_ambiguity"):
        missing.append("transport_clarification")
        return missing

    if state.get("pending_pax_ambiguity") or req.get("pending_pax_ambiguity"):
        missing.append("pax_clarification")
        return missing

    # Destination: required if explicitly None or ambiguous in trip request
    if "destination" in req and req.get("destination") is None:
        missing.append("destination")

    # Origin is required only when transport booking is active (not hotel-only / own-vehicle)
    transport_needed = bool(req.get("transport_selected", True)) and not bool(req.get("own_vehicle", False))
    if transport_needed and not req.get("origin"):
        missing.append("origin")

    # Pax: required if not explicitly specified and not default (unless origin and duration are both already provided)
    if not req.get("_pax_explicit") and "pax" not in explicit and not req.get("group_type"):
        if "origin" not in missing and not req.get("duration_days") and not req.get("_date_explicit"):
            missing.append("pax")

    # Travel date or duration: required to query exact timetables
    if not req.get("duration_days") and not req.get("_date_explicit"):
        # Only ask if origin and pax are already established
        if "origin" not in missing and "pax" not in missing:
            missing.append("duration_or_dates")

    return missing


def normalize_city_name(city: Optional[str]) -> Optional[str]:
    """Normalizes an Indian city or station name to canonical casing and alias."""
    if not city or not isinstance(city, str):
        return None
    cleaned = city.strip()
    c_lower = cleaned.lower()
    if c_lower in CITY_ALIASES:
        return CITY_ALIASES[c_lower]
    # Title-case each word
    words = cleaned.split()
    return " ".join([w.capitalize() for w in words])


def is_connecting_route(origin: Optional[str]) -> bool:
    """Returns True if origin requires a connecting journey (not a direct curated hub)."""
    if not origin:
        return False
    norm = normalize_city_name(origin)
    return norm not in TRANSIT_HUBS_DIRECT


def format_state_summary(state: Dict[str, Any]) -> str:
    """Produces a clean markdown summary of currently agreed travel state."""
    req = state.get("requirements") or {}
    items = []
    if req.get("origin"):
        items.append(f"**Origin:** {req['origin']}")
    if req.get("destination"):
        items.append(f"**Destination:** {req['destination']}")
    if req.get("pax"):
        items.append(f"**Pilgrims:** {req['pax']}")
    if req.get("duration_days"):
        items.append(f"**Duration:** {req['duration_days']} Days")
    if req.get("mode"):
        items.append(f"**Transport:** {req['mode'].capitalize()}")
    if req.get("category"):
        items.append(f"**Darshan:** {req['category']}")
    if req.get("total_budget"):
        items.append(f"**Budget:** ₹{req['total_budget']:,.0f}")
    if req.get("accessibility_requirements"):
        items.append(f"**Assistance:** {', '.join(req['accessibility_requirements'])}")
    return " • ".join(items) if items else "Planning in progress"


def generate_smart_missing_prompt(missing_slots: List[str], state: Dict[str, Any]) -> str:
    """
    Generates a courteous, helpful response adhering strictly to the
    'Answer First, Question Later' principle (Phase 14).
    Frames practical travel guidance first, then asks at most ONE relevant follow-up question.
    """
    req = state.get("requirements") or {}
    origin = req.get("origin")
    pax = req.get("pax", 1)
    pax_str = f"{pax} pilgrims" if pax > 1 else "solo pilgrim"
    if pax == 2:
        pax_str = "two adults"

    if "date_clarification" in missing_slots:
        return (
            "🙏 **Jai Mata Di!** To ensure your travel dates are accurate, could you please clarify your exact travel date? "
            "(For example: '20 December 2026' or '25 December 2026')."
        )

    if "duration_clarification" in missing_slots:
        return (
            "🙏 **Jai Mata Di!** Your mentioned trip days and hotel nights seem to conflict. "
            "Could you please confirm how many total days and hotel nights you would like for your yatra?"
        )

    if "transport_clarification" in missing_slots:
        opts = req.get("transport_options_mentioned") or ["train", "flight"]
        opts_disp = " or ".join(opts)
        return (
            f"🙏 **Jai Mata Di!** Would you prefer **{opts_disp}** for your journey? "
            "Let me know your preference (or say 'recommend one') so I can lock in the right schedules and fares."
        )

    if "pax_clarification" in missing_slots:
        opts = req.get("pax_options_mentioned") or []
        opts_disp = " or ".join(str(x) for x in opts) if len(opts) >= 2 else "the exact number of"
        return (
            f"🙏 **Jai Mata Di!** Could you please confirm the exact number of travellers ({opts_disp} pilgrims) "
            "so I can compute accurate room requirements and fares?"
        )

    if "destination" in missing_slots:
        return (
            "🙏 **Jai Mata Di!** Which destination or pilgrimage circuit in Jammu & Kashmir would you like to visit? "
            "(For example: Maa Vaishno Devi / Katra, Srinagar & Kashmir Valley, Patnitop, or Shiv Khori)."
        )

    if "origin" in missing_slots:
        explicit_pax = req.get("_pax_explicit") or ("pax" in (req.get("_explicit_fields") or []))
        if not explicit_pax:
            return (
                "🙏 **Jai Mata Di!** Planning a pilgrimage to **Maa Vaishno Devi** is a sacred and memorable journey. "
                "The pilgrimage base is **Katra**, from where devotees undertake the holy 13 km trek up to **Bhawan** "
                "(via Banganga and Adhkuwari). Most pilgrims plan for **2 to 3 days** to comfortably complete the yatra, darshan, and return trek.\n\n"
                "I can help you coordinate connecting trains or flights, select verified hotels in Katra, and check darshan slot guidance.\n\n"
                "Which city or town will you be travelling from to begin your journey?"
            )
        else:
            return (
                f"Certainly! A pilgrimage for **{pax_str}** to **Maa Vaishno Devi** can be planned smoothly. "
                "The yatra begins at **Katra** base camp before proceeding on the holy 13 km trek up to Bhawan (typically a 2 to 3 days trip).\n\n"
                "Which city or town will you be travelling from so I can recommend the best connecting transport options?"
            )

    # Truth-in-data: If origin requires clarification or is invalid, address that BEFORE requesting passenger count
    if origin:
        guidance = get_transit_guidance_for_origin(origin)
        if guidance.get("requires_clarification") and guidance.get("clarification_prompt"):
            return guidance["clarification_prompt"]

    if "pax" in missing_slots:
        transit_note = ""
        if origin:
            guidance = get_transit_guidance_for_origin(origin)
            if guidance.get("has_verified_direct"):
                transit_note = f"\n\n*Travel tip:* Direct rail connectivity is available from **{origin}** to Shri Mata Vaishno Devi Katra (SVDK)."
            elif guidance.get("transit_hub") and guidance.get("transit_hub") != "Clarification Required":
                transit_note = f"\n\n*Travel tip:* Convenient connections from **{origin}** run via **{guidance['transit_hub']}** to Jammu/Katra."
        return (
            f"Got it — travelling from **{origin}** to Katra.{transit_note}\n\n"
            "How many pilgrims will be joining the journey?"
        )

    if "duration_or_dates" in missing_slots:
        origin_str = f" from **{origin}**" if origin else ""
        recommended_duration = "3 to 4 days" if origin and origin.lower() not in ("delhi", "chandigarh", "jammu") else "2 to 3 days"
        return (
            f"Certainly! I'm organizing your sacred Vaishno Devi pilgrimage{origin_str} for **{pax_str}**.\n\n"
            f"For a comfortable yatra{origin_str}, most pilgrims find a **{recommended_duration} trip** ideal to allow for travel, "
            "rest at Katra base, and the 13 km trek up to Bhawan.\n\n"
            "What travel dates or trip duration (number of days) do you prefer for checking transport schedules and darshan slots?"
        )

    return "Could you please share your preferred travel dates or duration to continue planning?"


# -----------------------------------------------------------------------------
# 6. Canonical Structured Booking Handoff Envelope (FIND-158-01 / FIND-158-10)
# -----------------------------------------------------------------------------

def build_canonical_booking_handoff(
    session_data: Optional[Dict[str, Any]] = None,
    req_override: Optional[Dict[str, Any]] = None,
    plan_data: Optional[Any] = None,
    selected_option: Optional[Dict[str, Any]] = None,
    selected_hotel: Optional[Dict[str, Any]] = None,
    itinerary: Optional[Any] = None,
    budget_evaluation: Optional[Dict[str, Any]] = None,
    user_profile: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """
    Constructs one canonical, strictly truthful structured booking handoff schema
    shared by central_agent, orchestrator, Web, and Android without fabricating
    missing names, ages, dates, budgets, or origin cities.
    """
    raw = session_data if isinstance(session_data, dict) else {}
    state = raw.get("state") if isinstance(raw.get("state"), dict) else raw
    sid = raw.get("session_id") or state.get("session_id")
    plan_version = raw.get("plan_version") or state.get("plan_version") or 1

    req = dict(state.get("requirements") or {})
    if isinstance(req_override, dict):
        for k, v in req_override.items():
            if v is not None:
                req[k] = v

    explicit_set = set(req.get("_explicit_fields") or [])
    profile = user_profile if isinstance(user_profile, dict) else {}

    origin_val = req.get("origin") or None
    if isinstance(origin_val, str) and origin_val.strip().lower() in ("pending origin", "unknown", ""):
        origin_val = None
    dest_val = req.get("destination") or None

    own_vehicle = bool(req.get("own_vehicle", False))
    transport_selected = req.get("transport_selected")
    if transport_selected is None:
        transport_selected = False if own_vehicle else True
    else:
        transport_selected = bool(transport_selected and not own_vehicle)

    hotel_selected = req.get("hotel_selected")
    if hotel_selected is None:
        hotel_selected = True
    else:
        hotel_selected = bool(hotel_selected)

    raw_start = req.get("start_date") or req.get("travel_date") or None
    has_explicit_date = bool(raw_start and (req.get("_date_explicit") or "start_date" in explicit_set))
    start_date_val = str(raw_start)[:10] if raw_start else None

    raw_dur = req.get("duration_days") or req.get("duration")
    dur_val = int(raw_dur) if raw_dur is not None and int(raw_dur) > 0 else None
    raw_nights = req.get("hotel_nights")
    nights_val = int(raw_nights) if raw_nights is not None and int(raw_nights) >= 0 else (
        max(1, dur_val - 1) if (hotel_selected and dur_val is not None) else None
    )

    return_date_val = req.get("return_date") or None
    if not return_date_val and start_date_val and dur_val:
        try:
            st_dt = date.fromisoformat(start_date_val)
            span = nights_val if (nights_val is not None and nights_val > 0) else max(1, dur_val - 1)
            return_date_val = (st_dt + timedelta(days=span)).isoformat()
        except Exception:
            return_date_val = None

    pax_explicit = bool(req.get("_pax_explicit") or "pax" in explicit_set)
    pax_val = int(req["pax"]) if (req.get("pax") and (pax_explicit or int(req["pax"]) > 1)) else None

    pilgrims = list(req.get("pilgrims") or [])
    raw_contact = dict(req.get("primary_contact") or {})
    contact_name = raw_contact.get("name") or profile.get("name") or ""
    contact_email = raw_contact.get("email") or profile.get("email") or ""
    contact_phone = raw_contact.get("phone") or profile.get("phone") or ""
    primary_contact = {"name": contact_name, "email": contact_email, "phone": contact_phone}

    explicit_budget = req.get("total_budget") if ("budget" in explicit_set or req.get("total_budget") is not None) else None
    currency = req.get("currency") or "INR"
    mode_val = "own_vehicle" if own_vehicle else (None if not transport_selected else req.get("mode"))
    hotel_cat = req.get("hotel_category") or req.get("accommodation_preference") or None
    acc_reqs = list(req.get("accessibility_requirements") or [])
    sightseeing_pref = req.get("sightseeing_choice") or None

    sel_opts = dict(state.get("selected_options") or {})
    eff_selected_opt = selected_option or (plan_data.get("selected_option") if isinstance(plan_data, dict) else None)
    if not eff_selected_opt and isinstance(plan_data, dict) and isinstance(plan_data.get("options"), list) and plan_data["options"]:
        eff_selected_opt = plan_data["options"][0]
    eff_transport = None
    if transport_selected and not own_vehicle and not req.get("pending_transport_ambiguity"):
        tr_cand = (eff_selected_opt or {}).get("transport") or (eff_selected_opt or {}).get("flight") or sel_opts.get("transport")
        if isinstance(tr_cand, dict) and tr_cand:
            tr_mode = str(tr_cand.get("mode") or "").lower()
            if not mode_val or not tr_mode or tr_mode == str(mode_val).lower():
                eff_transport = tr_cand
    eff_hotel = None
    if hotel_selected:
        h_cand = selected_hotel or (plan_data.get("hotel") if isinstance(plan_data, dict) else None) or sel_opts.get("accommodation") or state.get("hotel")
        if isinstance(h_cand, dict) and h_cand.get("name"):
            eff_hotel = h_cand

    eff_itinerary = itinerary if itinerary is not None else (
        plan_data.get("itinerary") if isinstance(plan_data, dict) else state.get("itinerary")
    )

    ambiguities = []
    if req.get("pending_ambiguity") or state.get("pending_ambiguity"):
        ambiguities.append("origin")
    if req.get("pending_date_ambiguity") or state.get("pending_date_ambiguity"):
        ambiguities.append("start_date")
    if req.get("pending_transport_ambiguity") or state.get("pending_transport_ambiguity"):
        ambiguities.append("mode")
    if req.get("pending_duration_conflict") or state.get("pending_duration_conflict"):
        ambiguities.append("duration")
    if req.get("pending_pax_ambiguity") or state.get("pending_pax_ambiguity"):
        ambiguities.append("pax")

    field_sources: Dict[str, str] = {}
    field_sources["origin"] = (
        "clarification" if "origin" in ambiguities
        else ("conversation" if origin_val and "origin" in explicit_set
        else ("inferred" if origin_val
        else ("not_needed" if (not transport_selected and not own_vehicle) else "missing")))
    )
    field_sources["destination"] = (
        "conversation" if dest_val and "destination" in explicit_set
        else ("default" if dest_val else "missing")
    )
    field_sources["start_date"] = (
        "clarification" if "start_date" in ambiguities
        else ("conversation" if has_explicit_date else ("inferred" if start_date_val else "missing"))
    )
    field_sources["duration"] = "conversation" if dur_val and ("duration_days" in explicit_set or "hotel_nights" in explicit_set) else ("inferred" if dur_val else "missing")
    field_sources["hotel_nights"] = "not_needed" if not hotel_selected else ("conversation" if nights_val and "hotel_nights" in explicit_set else ("inferred" if nights_val else "missing"))
    field_sources["pax"] = (
        "clarification" if "pax" in ambiguities
        else ("conversation" if pax_val is not None and pax_explicit else ("inferred" if pax_val is not None else "missing"))
    )
    field_sources["budget"] = "conversation" if explicit_budget is not None else "missing"
    field_sources["mode"] = (
        "clarification" if "mode" in ambiguities
        else ("not_needed" if (not transport_selected and not own_vehicle)
        else ("conversation" if (own_vehicle or "transport_selected" in explicit_set or "mode" in explicit_set)
        else ("inferred" if eff_transport else "missing")))
    )
    field_sources["hotel_selected"] = "conversation" if "hotel_selected" in explicit_set else "default"
    field_sources["transport_selected"] = "conversation" if ("transport_selected" in explicit_set or "own_vehicle" in explicit_set) else "default"
    field_sources["pilgrims"] = (
        "conversation" if pilgrims and any(p.get("full_name") and p.get("age") for p in pilgrims)
        else "missing"
    )
    field_sources["primary_contact"] = (
        "conversation" if any(k in explicit_set for k in ("primary_contact_name", "primary_contact_phone", "primary_contact_email"))
        else ("profile" if (profile.get("name") or profile.get("email") or profile.get("phone")) else "missing")
    )

    prefilled_fields: List[str] = []
    for f_key, src_tag in field_sources.items():
        if src_tag in ("conversation", "profile"):
            prefilled_fields.append(f_key)
    if eff_hotel:
        prefilled_fields.append("selected_hotel")
    if eff_transport:
        prefilled_fields.append("selected_transport")

    missing_fields: List[str] = []
    if not origin_val and transport_selected and not own_vehicle:
        missing_fields.append("origin")
    if not start_date_val or "start_date" in ambiguities:
        missing_fields.append("start_date")
    if "pax" in ambiguities or (pax_val is None and not pax_explicit):
        missing_fields.append("pax")
    if not pilgrims or len(pilgrims) < (pax_val or 1) or not all(p.get("full_name") and p.get("age") for p in pilgrims):
        missing_fields.append("pilgrims")
    if hotel_selected and nights_val is None and dur_val is None:
        missing_fields.append("hotel_nights")
    if transport_selected and not own_vehicle and "mode" in ambiguities:
        missing_fields.append("mode")

    return {
        "session_id": sid,
        "plan_version": plan_version,
        "origin": origin_val,
        "destination": dest_val,
        "start_date": start_date_val,
        "return_date": return_date_val,
        "duration": dur_val,
        "duration_days": dur_val,
        "hotel_nights": nights_val,
        "pax": pax_val,
        "adult_count": req.get("adult_count"),
        "child_count": req.get("child_count"),
        "senior_count": req.get("senior_count"),
        "pilgrims": pilgrims,
        "primary_contact": primary_contact,
        "budget": explicit_budget,
        "total_budget": explicit_budget,
        "currency": currency,
        "mode": mode_val,
        "transport_selected": transport_selected,
        "own_vehicle": own_vehicle,
        "hotel_selected": hotel_selected,
        "hotel_category": hotel_cat,
        "accessibility_requirements": acc_reqs,
        "sightseeing_choice": sightseeing_pref,
        "itinerary": eff_itinerary,
        "selected_option": eff_selected_opt if transport_selected and not own_vehicle else None,
        "selected_transport": eff_transport,
        "selected_hotel": eff_hotel,
        "budget_evaluation": budget_evaluation,
        "missing_fields": missing_fields,
        "prefilled_fields": prefilled_fields,
        "explicit_fields": sorted(explicit_set),
        "field_sources": field_sources,
        "ambiguities": ambiguities,
        "clarification_required": len(ambiguities) > 0,
    }

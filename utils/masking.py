"""
utils/masking.py
Week 10: Reusable Sensitive Data Masking Utility.

Provides uniform masking and redaction functions across backend routes,
agents, and logging handlers to prevent accidental exposure of personally
identifiable information (PII) and security credentials.
"""

import re
from typing import Any, Dict, List, Union, Optional

# Pre-compiled regular expressions for string scrubbing
EMAIL_REGEX = re.compile(r"(?<!\*)\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b")
GROQ_API_KEY_REGEX = re.compile(r"\bgsk_[A-Za-z0-9_]{8,}\b")
MONGO_URI_AUTH_REGEX = re.compile(r"mongodb(\+srv)?:\/\/[^:]+:[^@]+@")
BEARER_TOKEN_REGEX = re.compile(r"(?i)\bBearer\s+[A-Za-z0-9_\-\.]{16,}\b")
COOKIE_TOKEN_REGEX = re.compile(r"(?i)yatra_auth_session=[A-Za-z0-9_\-\.]{16,}")
LABELED_OTP_REGEX = re.compile(r"(?i)\b(otp|otp_code|code|verification_code)\s*[:=\s]\s*(['\"]?)(\d{6})\2\b")
PHONE_REGEX = re.compile(r"\b(?:\+91[\s-]?)?[6789]\d{9}\b")
SERPAPI_KEY_QUERY_PARAM_REGEX = re.compile(r"(?i)([?&](?:api_key|api-key|key|secret)=)[^&\s\"'\)]+")
RAILCORE_KEY_HEADER_REGEX = re.compile(r"(?i)\b(X-RailCore-Key|X-API-Key)\s*[:=]\s*['\"]?[A-Za-z0-9_\-\.]{8,}['\"]?")
LABELED_SECRET_REGEX = re.compile(r"(?i)\b(password|passwd|auth_hmac_secret|smtp_password|private_key)\s*[:=]\s*(['\"]?)([^\s'\",;]+)\2")
CARD_NUMBER_REGEX = re.compile(r"\b(?:\d{4}[-\s]?){3}\d{4}\b")
AADHAAR_REGEX = re.compile(r"\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b")
PAN_REGEX = re.compile(r"\b[A-Z]{5}\d{4}[A-Z]\b")
INTL_PHONE_REGEX = re.compile(r"\b(?:\+\d{1,3}[\s-]?)?(?:\(\d{3}\)[\s.-]?\d{3}[\s.-]?\d{4}|[6789]\d{9})\b")
# Unparenthesized US/North-American & international hyphen/dot/space phone patterns (avoids YYYY-MM-DD dates & budgets)
US_INTL_HYPHEN_PHONE_REGEX = re.compile(r"(?<!\d)(?:\+\d{1,3}[\s.-]?)?[2-9]\d{2}[\s.-]\d{3}[\s.-]\d{4}(?!\d)")
E164_INTL_PHONE_REGEX = re.compile(
    r"(?<!\w)\+(?:[1-9]\d{7,14}|[1-9]\d{0,2}[\s.-](?:\d{2,5}[\s.-]?){2,4}\d{2,4})\b"
)
# Contextual passport / national ID patterns (require at least one digit + label to avoid
# matching English prose like "passport safely" or flight/train numbers like 6E2134 / 22439)
LABELED_PASSPORT_REGEX = re.compile(
    r"(?i)\b((?:passport(?:\s+(?:no\.?|number|num|id|#))?|pp\s*(?:no\.?|#))(?:\s+is)?)\s*(?:[:=\-#]\s*|\s+)\s*(['\"]?)((?=[A-Z0-9-]{6,12}\b)(?=[A-Z0-9-]*\d)[A-Z0-9][A-Z0-9-]{5,11})\2\b"
)
IDD_00_PHONE_REGEX = re.compile(
    r"(?<!\d)00[1-9]\d{0,2}[\s.-]?\d{2,5}[\s.-]?\d{3,5}[\s.-]?\d{2,5}(?!\d)"
)
UK_MOBILE_PHONE_REGEX = re.compile(
    r"(?<!\d)07\d{3}[\s.-]?\d{6}(?!\d)"
)
SSN_REGEX = re.compile(r"(?<!\d)\d{3}([- ])\d{2}\1\d{4}(?!\d)")

# Keys classified as sensitive across payloads and dictionaries
SENSITIVE_KEY_PATTERNS = {
    "otp": ("otp", "otp_code", "verification_code", "sms_code", "pin"),
    "token": ("token", "session_token", "auth_token", "access_token", "jwt", "yatra_auth_session", "authorization"),
    "secret": ("password", "secret", "api_key", "groq_api_key", "smtp_password", "auth_hmac_secret", "mongo_uri", "credential"),
    "email": ("email", "to_email", "user_email", "recipient_email"),
    "phone": ("phone", "mobile", "contact_number", "phone_number"),
    "name": ("user_name", "pax_name", "traveler_name", "full_name", "name"),
}


def mask_email(email: Optional[str]) -> str:
    """
    Masks an email address to protect user identity while preserving domain context for diagnostics.
    Example: 'pragati@example.com' -> 'p*****i@example.com'
    """
    if not email or not isinstance(email, str):
        return ""
    email = email.strip()
    if "@" not in email:
        return "[INVALID_EMAIL]"

    parts = email.split("@", 1)
    local, domain = parts[0], parts[1]

    if len(local) <= 1:
        masked_local = "*"
    elif len(local) == 2:
        masked_local = f"{local[0]}*{local[1]}"
    else:
        num_asterisks = len(local) - 2
        masked_local = f"{local[0]}{'*' * num_asterisks}{local[-1]}"

    return f"{masked_local}@{domain}"


def mask_otp(otp: Any) -> str:
    """
    Redacts OTP verification codes completely.
    Example: '123456' -> '[REDACTED]'
    """
    if otp is None or otp == "":
        return ""
    return "[REDACTED]"


def mask_token(token: Any) -> str:
    """
    Redacts session tokens, bearer tokens, and credentials completely.
    Example: 'abc12345...' -> '[REDACTED]'
    """
    if token is None or token == "":
        return ""
    return "[REDACTED]"


def mask_api_key(key: Any) -> str:
    """
    Redacts external service API keys and secrets completely.
    Example: 'gsk_...' -> '[REDACTED]'
    """
    if key is None or key == "":
        return ""
    return "[REDACTED]"


def mask_phone(phone: Optional[str]) -> str:
    """
    Masks telephone/mobile numbers while keeping area prefixes and trailing digits.
    Example: '9876543210' -> '98*****210'
    """
    if not phone or not isinstance(phone, str):
        return ""
    digits = re.sub(r"\D", "", phone)
    if len(digits) < 7:
        return str(phone)
    prefix = phone[: len(phone) - 8] if len(phone) > 10 else phone[:2]
    suffix = phone[-3:]
    return f"{prefix}*****{suffix}"


def mask_name(name: Optional[str]) -> str:
    """
    Masks user personal names to protect pilgrim privacy in operational logs.
    Example: 'Pragati Sharma' -> 'P***** S*****'
    """
    if not name or not isinstance(name, str):
        return ""
    tokens = name.strip().split()
    masked_tokens = []
    for token in tokens:
        if len(token) <= 1:
            masked_tokens.append(token)
        else:
            masked_tokens.append(f"{token[0]}*****")
    return " ".join(masked_tokens)


def _matches_pattern(key: str, patterns: tuple) -> bool:
    key_lower = key.lower()
    return any(p in key_lower for p in patterns)


def mask_sensitive_data(data: Any, key_name: Optional[str] = None) -> Any:
    """
    Recursively scans and masks sensitive data within dictionaries, lists, or primitive values.
    Applies context-aware masking based on dictionary keys or content heuristics.
    """
    if data is None:
        return None

    # 1. Dictionary traversal (always preserve structure for nested objects)
    if isinstance(data, dict):
        masked_dict = {}
        for k, v in data.items():
            masked_dict[k] = mask_sensitive_data(v, key_name=str(k))
        return masked_dict

    # 2. List / Tuple / Set traversal
    if isinstance(data, (list, tuple, set)):
        masked_list = [mask_sensitive_data(item, key_name=key_name) for item in data]
        if isinstance(data, tuple):
            return tuple(masked_list)
        if isinstance(data, set):
            return set(masked_list)
        return masked_list

    # 3. Key-driven masking for primitive/scalar values
    if key_name:
        k = key_name.lower()
        if _matches_pattern(k, SENSITIVE_KEY_PATTERNS["otp"]):
            return mask_otp(data)
        if _matches_pattern(k, SENSITIVE_KEY_PATTERNS["token"]):
            return mask_token(data)
        if _matches_pattern(k, SENSITIVE_KEY_PATTERNS["secret"]):
            return mask_api_key(data)
        if _matches_pattern(k, SENSITIVE_KEY_PATTERNS["email"]):
            return mask_email(str(data))
        if _matches_pattern(k, SENSITIVE_KEY_PATTERNS["phone"]):
            return mask_phone(str(data))
        if _matches_pattern(k, SENSITIVE_KEY_PATTERNS["name"]):
            return mask_name(str(data))

    # 4. Freeform string scrubbing (if passed as scalar)
    if isinstance(data, str):
        return sanitize_log_message(data)

    return data


def sanitize_log_message(message: str) -> str:
    """
    Scrubs sensitive patterns (emails, API keys, OTPs, auth tokens) from freeform log strings.
    Ensures safe emission even if raw unmasked strings are passed to logging calls.
    """
    if not isinstance(message, str):
        message = str(message)

    # 1. Redact Groq API Keys
    scrubbed = GROQ_API_KEY_REGEX.sub("[REDACTED]", message)

    # 2. Redact MongoDB Credentials in URIs
    scrubbed = MONGO_URI_AUTH_REGEX.sub(r"mongodb\1://[REDACTED]:[REDACTED]@", scrubbed)

    # 3. Redact Bearer Tokens
    scrubbed = BEARER_TOKEN_REGEX.sub("Bearer [REDACTED]", scrubbed)

    # 4. Redact Cookie Session Tokens
    scrubbed = COOKIE_TOKEN_REGEX.sub("yatra_auth_session=[REDACTED]", scrubbed)

    # 5. Redact Labeled OTP codes (e.g. 'otp: 123456', 'code=654321', 'OTP 654321')
    scrubbed = LABELED_OTP_REGEX.sub(r"\1 [REDACTED]", scrubbed)

    # 6. Mask Plain Email Addresses
    def _email_replacer(match):
        return mask_email(match.group(0))

    scrubbed = EMAIL_REGEX.sub(_email_replacer, scrubbed)

    # 7. Redact SerpApi and query parameter API keys
    scrubbed = SERPAPI_KEY_QUERY_PARAM_REGEX.sub(r"\1[REDACTED]", scrubbed)

    # 8. Redact RailCore and provider API key headers
    scrubbed = RAILCORE_KEY_HEADER_REGEX.sub(r"\1: [REDACTED]", scrubbed)

    # 9. Redact labeled passwords / secrets and 16-digit payment card / Aadhaar / PAN / Passport / SSN numbers
    scrubbed = LABELED_SECRET_REGEX.sub(r"\1=[REDACTED]", scrubbed)
    scrubbed = LABELED_PASSPORT_REGEX.sub(r"\1 [REDACTED]", scrubbed)
    scrubbed = CARD_NUMBER_REGEX.sub("[REDACTED_CARD]", scrubbed)
    scrubbed = AADHAAR_REGEX.sub("[REDACTED_AADHAAR]", scrubbed)
    scrubbed = PAN_REGEX.sub("[REDACTED_PAN]", scrubbed)
    scrubbed = SSN_REGEX.sub("[REDACTED_ID]", scrubbed)

    # 10. Mask Indian & international phone numbers in freeform logs
    def _phone_replacer(match):
        return mask_phone(match.group(0))

    scrubbed = US_INTL_HYPHEN_PHONE_REGEX.sub(_phone_replacer, scrubbed)
    scrubbed = E164_INTL_PHONE_REGEX.sub(_phone_replacer, scrubbed)
    scrubbed = IDD_00_PHONE_REGEX.sub(_phone_replacer, scrubbed)
    scrubbed = UK_MOBILE_PHONE_REGEX.sub(_phone_replacer, scrubbed)
    scrubbed = INTL_PHONE_REGEX.sub(_phone_replacer, scrubbed)
    scrubbed = PHONE_REGEX.sub(_phone_replacer, scrubbed)

    return scrubbed


def sanitize_prompt_for_external_ai(
    text: Optional[str],
    extra_pii_terms: Optional[List[str]] = None,
) -> str:
    """
    Minimizes personal identifiers (emails, phones, Aadhaar-like 12-digit IDs,
    PAN numbers, labeled passports, SSNs, card numbers, OTPs, and credentials)
    before sending prompts to external AI providers (Groq) while keeping travel
    cities, dates, durations, and budgets intact. Never alters local user-visible
    chat history.

    NOTE: Arbitrary unstructured personal names inside natural-language prose
    cannot be reliably stripped with regex alone without false-positive corruption
    of pilgrimage shrine, city, and temple names; structured name fields and
    explicit `extra_pii_terms` handle known account/booking names.
    """
    if text is None:
        return ""
    if not isinstance(text, str):
        text = str(text)
    if not text:
        return ""

    out = text
    out = GROQ_API_KEY_REGEX.sub("[REDACTED_KEY]", out)
    out = MONGO_URI_AUTH_REGEX.sub(r"mongodb\1://[REDACTED]:[REDACTED]@", out)
    out = BEARER_TOKEN_REGEX.sub("Bearer [REDACTED]", out)
    out = COOKIE_TOKEN_REGEX.sub("yatra_auth_session=[REDACTED]", out)
    out = SERPAPI_KEY_QUERY_PARAM_REGEX.sub(r"\1[REDACTED]", out)
    out = RAILCORE_KEY_HEADER_REGEX.sub(r"\1: [REDACTED]", out)
    out = LABELED_SECRET_REGEX.sub(r"\1=[REDACTED]", out)
    out = LABELED_OTP_REGEX.sub(r"\1 [REDACTED]", out)
    out = LABELED_PASSPORT_REGEX.sub(r"\1 [REDACTED_PASSPORT]", out)
    out = CARD_NUMBER_REGEX.sub("[REDACTED_CARD]", out)
    out = AADHAAR_REGEX.sub("[REDACTED_AADHAAR]", out)
    out = PAN_REGEX.sub("[REDACTED_PAN]", out)
    out = SSN_REGEX.sub("[REDACTED_SSN]", out)
    out = EMAIL_REGEX.sub("[REDACTED_EMAIL]", out)
    out = E164_INTL_PHONE_REGEX.sub("[REDACTED_PHONE]", out)
    out = IDD_00_PHONE_REGEX.sub("[REDACTED_PHONE]", out)
    out = UK_MOBILE_PHONE_REGEX.sub("[REDACTED_PHONE]", out)
    out = US_INTL_HYPHEN_PHONE_REGEX.sub("[REDACTED_PHONE]", out)
    out = INTL_PHONE_REGEX.sub("[REDACTED_PHONE]", out)
    out = PHONE_REGEX.sub("[REDACTED_PHONE]", out)

    if extra_pii_terms:
        for term in extra_pii_terms:
            clean = str(term or "").strip()
            if len(clean) >= 3:
                out = re.sub(re.escape(clean), "[REDACTED_PII]", out, flags=re.IGNORECASE)

    return out


def sanitize_messages_for_external_ai(
    messages: List[Any],
    extra_pii_terms: Optional[List[str]] = None,
) -> List[Any]:
    """
    Returns shallow copies of LangChain messages or message dicts with PII scrubbed
    from string content before external LLM API transmission.
    """
    sanitized_list: List[Any] = []
    for msg in messages:
        if isinstance(msg, dict):
            copied = dict(msg)
            if isinstance(copied.get("content"), str):
                copied["content"] = sanitize_prompt_for_external_ai(copied["content"], extra_pii_terms)
            sanitized_list.append(copied)
            continue

        content = getattr(msg, "content", None)
        if isinstance(content, str):
            new_content = sanitize_prompt_for_external_ai(content, extra_pii_terms)
            if hasattr(msg, "model_copy"):
                sanitized_list.append(msg.model_copy(update={"content": new_content}))
            elif hasattr(msg, "copy"):
                sanitized_list.append(msg.copy(update={"content": new_content}))
            else:
                sanitized_list.append(msg.__class__(content=new_content))
        else:
            sanitized_list.append(msg)
    return sanitized_list

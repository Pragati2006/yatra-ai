"""
utils/http_security.py

Centralized HTTP security response headers, booking identifier allowlist
validation, and injection-safe Content-Disposition builder (AUD-010, AUD-013).
"""

from __future__ import annotations

import re
from typing import Dict

# Strict identifier allowlist: alphanumeric start, up to 64 ASCII [A-Za-z0-9_-] chars
BOOKING_ID_REGEX = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$")
SAFE_FILENAME_CHAR_REGEX = re.compile(r"[^A-Za-z0-9_-]+")
CONTROL_CHAR_REGEX = re.compile(r"[\x00-\x1f\x7f]")

BACKEND_API_CSP = "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
DEV_DOCS_PATHS = frozenset({"/docs", "/redoc", "/openapi.json"})


def is_https_request(scheme: str, headers: Dict[str, str], *, trust_forwarded_proto: bool = False) -> bool:
    """Determines whether the external client connection is HTTPS."""
    if (scheme or "").lower() == "https":
        return True
    if trust_forwarded_proto:
        proto = (headers.get("x-forwarded-proto") or "").split(",")[-1].strip().lower()
        return proto == "https"
    return False


def build_security_headers(
    *,
    is_prod: bool,
    is_https: bool,
    path: str = "/",
) -> Dict[str, str]:
    """
    Returns standard HTTP hardening headers for backend API responses (JSON, SSE, PDF, errors).
    """
    headers: Dict[str, str] = {
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "DENY",
        "Referrer-Policy": "strict-origin-when-cross-origin",
        "Permissions-Policy": "camera=(), geolocation=(), microphone=(), payment=(), usb=()",
    }

    # In non-production only, allow FastAPI Swagger UI (/docs, /redoc) to render
    if is_prod or path not in DEV_DOCS_PATHS:
        headers["Content-Security-Policy"] = BACKEND_API_CSP

    if is_prod and is_https:
        headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"

    return headers


_NO_STORE_EXACT_PATHS = frozenset({
    "/api/auth/me",
    "/api/auth/profile",
    "/api/auth/verify-otp",
    "/api/auth/logout",
    "/api/auth/consent",
    "/api/auth/account",
    "/api/auth/guest-session",
    "/api/auth/save-itinerary",
    "/api/auth/saved-itineraries",
    "/api/auth/save-conversation",
    "/api/auth/saved-conversations",
    "/api/auth/conversations",
    "/api/auth/save-booking",
    "/api/auth/saved-bookings",
    "/api/auth/transfer-conversation",
    "/api/auth/transfer-trip",
    "/api/auth/transfer-booking",
    "/api/chat",
    "/api/yatra/confirm",
    "/api/yatra/authorize",
    "/api/yatra/rpa",
    "/api/yatra/rpa/workflow/start",
    "/api/yatra/rpa/workflow/resume",
    "/api/yatra/rpa/workflow/cancel",
})

_NO_STORE_PREFIXES = (
    "/api/auth/saved-",
    "/api/auth/conversations/",
    "/api/chat/history/",
    "/api/itineraries",
    "/api/yatra/rpa/workflow/",
)


def should_apply_no_store(method: str, path: str) -> bool:
    """Returns True for sensitive authenticated/PII API endpoints requiring Cache-Control: no-store."""
    if not path:
        return False
    norm = path.split("?", 1)[0].rstrip("/") or "/"
    if norm in _NO_STORE_EXACT_PATHS:
        return True
    for prefix in _NO_STORE_PREFIXES:
        if norm.startswith(prefix):
            return True
    if norm.startswith("/api/yatra/booking/") and norm.endswith("/pdf"):
        return True
    return False


def validate_booking_id(booking_id: str) -> str:
    """
    Validates booking_id against a strict ASCII allowlist to prevent
    CRLF/header injection, path traversal, and parameter smuggling.
    Raises ValueError on malformed or unsafe identifiers.
    """
    if not isinstance(booking_id, str):
        raise ValueError("Booking identifier must be a string.")
    raw = booking_id.strip()
    if CONTROL_CHAR_REGEX.search(booking_id) or not BOOKING_ID_REGEX.fullmatch(raw):
        raise ValueError(
            "Invalid booking identifier format. Only 1-64 alphanumeric characters, hyphens, and underscores are permitted."
        )
    return raw


def sanitize_filename_component(value: str, fallback: str = "Document") -> str:
    """Sanitizes a dynamic filename component strictly to ASCII [A-Za-z0-9_-]."""
    if not isinstance(value, str):
        return fallback
    cleaned = CONTROL_CHAR_REGEX.sub("", value)
    cleaned = SAFE_FILENAME_CHAR_REGEX.sub("_", cleaned).strip("_-")
    if not cleaned:
        return fallback
    return cleaned[:64]


def build_safe_content_disposition(
    prefix: str,
    identifier: str,
    extension: str = "pdf",
) -> str:
    """
    Builds a strict, header-injection-proof Content-Disposition header
    with safe ASCII fallback filename and RFC 6266 UTF-8 filename* parameter.
    """
    safe_prefix = sanitize_filename_component(prefix, fallback="Document")
    safe_id = validate_booking_id(identifier)
    safe_ext = sanitize_filename_component(extension, fallback="bin").lower()

    ascii_filename = f"{safe_prefix}_{safe_id}.{safe_ext}"
    if CONTROL_CHAR_REGEX.search(ascii_filename) or '"' in ascii_filename or ";" in ascii_filename:
        raise ValueError("Unsafe characters detected in generated download filename.")

    return f'attachment; filename="{ascii_filename}"; filename*=UTF-8\'\'{ascii_filename}'


def resolve_optional_consent_caller(http_request, payload_session_id: str | None = None):
    """Extracts optional authenticated user and guest session_id for backend consent checks."""
    fallback_sid = payload_session_id.strip() if isinstance(payload_session_id, str) and payload_session_id.strip() else None
    if http_request is None:
        return None, fallback_sid
    from backend.routes.auth import extract_session_token
    from agents import auth_service as auth_mod

    hdrs = getattr(http_request, "headers", {}) or {}
    auth_hdr = hdrs.get("Authorization") or hdrs.get("authorization")
    cookie_tok = http_request.cookies.get("yatra_auth_session") if hasattr(http_request, "cookies") else None
    tok = extract_session_token(http_request, auth_hdr, cookie_tok)
    svc = auth_mod.auth_service
    user = svc.get_user_by_session_token(tok) if tok else None
    if user:
        return user, None
    hdr_sid = hdrs.get("X-Guest-Session-Id")
    header_sid = hdr_sid.strip() if isinstance(hdr_sid, str) and hdr_sid.strip() else None
    return None, header_sid or fallback_sid


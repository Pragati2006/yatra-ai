"""
backend/routes/auth.py
Week 9: Optional Passwordless Email Authentication and User Data REST API.

Endpoints:
- POST /api/auth/request-otp          : Requests a 6-digit OTP to user's email
- POST /api/auth/verify-otp           : Verifies OTP, sets HttpOnly cookie & creates session
- GET  /api/auth/me                   : Retrieves authenticated user state (or Guest Mode)
- POST /api/auth/logout               : Revokes server session and clears cookie
- POST /api/auth/save-itinerary       : Saves generated itinerary to user account
- GET  /api/auth/saved-itineraries    : Lists saved itineraries for authenticated user
- DELETE /api/auth/saved-itinerary/{id}: Deletes saved itinerary with ownership check
- POST /api/auth/save-conversation    : Saves chat conversation to user account
- GET  /api/auth/saved-conversations  : Lists saved conversations for authenticated user
- DELETE /api/auth/saved-conversation/{id}: Deletes saved conversation with ownership check
- GET  /api/auth/test/latest-otp      : Test-only inspection endpoint (mock provider only)
"""

import os
import re
import logging
from typing import Optional, List, Dict, Any
from fastapi import APIRouter, Request, Response, Header, Cookie, HTTPException
from pydantic import BaseModel, Field

from utils.masking import mask_email, mask_otp, mask_token, mask_sensitive_data
from utils.logger import log_event

logger = logging.getLogger(__name__)

from agents.auth_service import (
    auth_service,
    get_email_provider,
    MockEmailProvider,
)

router = APIRouter(
    prefix="/api/auth",
    tags=["Authentication"],
)

AUTH_COOKIE_NAME = "yatra_auth_session"
_SAFE_RESOURCE_ID_REGEX = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$")


def validate_resource_id(resource_id: str, label: str = "resource") -> str:
    """Validates path resource identifiers against empty, malformed, or path-traversal values."""
    if not isinstance(resource_id, str):
        raise HTTPException(status_code=400, detail=f"Invalid {label} identifier.")
    cleaned = resource_id.strip()
    if (
        not cleaned
        or cleaned != resource_id
        or ".." in cleaned
        or not _SAFE_RESOURCE_ID_REGEX.fullmatch(cleaned)
    ):
        raise HTTPException(status_code=400, detail=f"Invalid {label} identifier.")
    return cleaned


def is_dev_test_mode_enabled() -> bool:
    """
    Checks if development/test endpoints are explicitly permitted.
    Returns False in production or staging mode, or if explicitly disabled.
    """
    env = os.getenv("APP_ENV", os.getenv("ENV", "development")).strip().lower()
    if env in ("production", "prod", "live", "staging", "stage"):
        return False
    if os.getenv("ENABLE_DEV_TEST_ENDPOINTS", "true").lower() in ("false", "0", "no"):
        return False
    return True


def is_cookie_secure(request: Request) -> bool:
    """Determines if the session cookie should have the Secure flag set."""
    env = os.getenv("APP_ENV", os.getenv("ENV", "development")).strip().lower()
    if env in ("production", "prod", "live", "staging", "stage"):
        return True
    return request.url.scheme == "https" or os.getenv("COOKIE_SECURE", "false").lower() == "true"


def verify_csrf_protection(request: Request):
    """
    Guards state-changing endpoints (/save-itinerary, /saved-itinerary/{id}, /save-conversation, etc.)
    against Cross-Site Request Forgery (CSRF).
    - Requests bearing explicit Authorization headers (Bearer tokens) are immune to CSRF.
    - Cookie-authenticated requests must have a matching Origin or Referer from allowed hosts,
      or include custom headers (e.g. X-Requested-With or X-CSRF-Token).
    """
    if request.method in ("GET", "HEAD", "OPTIONS"):
        return

    # 1. Bearer token requests are immune to CSRF because browsers never automatically attach them
    auth_hdr = request.headers.get("Authorization")
    if auth_hdr and auth_hdr.lower().startswith("bearer "):
        return

    # 2. Check if authenticated via ambient cookie (must fail closed without valid CSRF proof)
    cookies = getattr(request, "cookies", None) or {}
    if AUTH_COOKIE_NAME in cookies:
        origin = (request.headers.get("Origin") or request.headers.get("Referer") or "").strip()
        custom_header = (request.headers.get("X-Requested-With") or request.headers.get("X-CSRF-Token") or "").strip()

        if origin:
            from urllib.parse import urlparse
            parsed = urlparse(origin)
            scheme = (parsed.scheme or "").lower()
            netloc = (parsed.netloc or "").lower()

            from agents.auth_service import is_strict_deployed_mode, is_staging_mode
            is_strict = is_strict_deployed_mode()
            is_staging = is_staging_mode()

            allowed_hosts = set() if is_staging else {"yatra-ai.pages.dev"}
            if not is_strict:
                allowed_hosts.update({
                    "localhost:5173", "127.0.0.1:5173",
                    "localhost:8000", "127.0.0.1:8000",
                    "localhost:3000", "127.0.0.1:3000",
                })
            try:
                from backend.main import resolve_cors_origins
                for co in resolve_cors_origins():
                    p = urlparse(co)
                    if p.netloc:
                        allowed_hosts.add(p.netloc.lower())
            except Exception:
                pass

            scheme_ok = (scheme == "https") if is_strict else (scheme in ("http", "https"))
            host_ok = bool(netloc) and (
                netloc in allowed_hosts
                or (not is_strict and (netloc.startswith("localhost:") or netloc.startswith("127.0.0.1:")))
            )
            if scheme_ok and host_ok:
                return

            log_event(
                logger,
                logging.WARNING,
                "AUTH_CSRF_BLOCK",
                f"CSRF check blocked request from origin: {origin}",
                error_category="CSRF_VIOLATION",
                details={"origin": origin},
            )
            raise HTTPException(
                status_code=403,
                detail="CSRF validation failed: cross-origin submission forbidden.",
            )

        # Missing Origin/Referer: fail closed unless an explicit anti-CSRF header is present
        if not custom_header:
            log_event(
                logger,
                logging.WARNING,
                "AUTH_CSRF_BLOCK",
                "CSRF check blocked cookie-authenticated request missing Origin/Referer and anti-CSRF header",
                error_category="CSRF_VIOLATION",
            )
            raise HTTPException(
                status_code=403,
                detail="CSRF validation failed: missing Origin/Referer or anti-CSRF header.",
            )


def extract_session_token(
    request: Request,
    authorization: Optional[str] = None,
    cookie_token: Optional[str] = None,
) -> Optional[str]:
    """
    Extracts session token from Authorization Bearer header or HttpOnly cookie.
    Prioritizes explicit Authorization header before ambient cookie.
    """
    # 1. Check explicit parameter or header
    if authorization and isinstance(authorization, str) and authorization.lower().startswith("bearer "):
        return authorization[7:].strip()
    auth_hdr = request.headers.get("Authorization") if request and hasattr(request, "headers") else None
    if auth_hdr and isinstance(auth_hdr, str) and auth_hdr.lower().startswith("bearer "):
        return auth_hdr[7:].strip()
    # 2. Check explicit cookie param or request cookies
    if cookie_token and isinstance(cookie_token, str):
        return cookie_token
    if request and hasattr(request, "cookies") and AUTH_COOKIE_NAME in request.cookies:
        return request.cookies[AUTH_COOKIE_NAME]
    return None


# -----------------------------------------------------------------------------
# Request & Response Models
# -----------------------------------------------------------------------------

class RequestOTPRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=254, description="User's email address")


class VerifyOTPRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=254, description="User's email address")
    otp_code: str = Field(..., min_length=1, max_length=32, description="6-digit verification code")
    declared_age: Optional[int] = Field(default=None, ge=0, le=130, description="Optional declared age for eligibility validation")
    is_adult_confirmed: Optional[bool] = Field(default=None, description="Explicit 18+ self-attestation")
    policy_accepted: Optional[bool] = Field(default=None, description="Explicit Privacy Policy & Terms acceptance")
    policy_version: Optional[str] = Field(default=None, max_length=64, description="Accepted Privacy Policy version")
    terms_version: Optional[str] = Field(default=None, max_length=64, description="Accepted Terms of Service version")


class RecordConsentRequest(BaseModel):
    policy_accepted: Optional[bool] = Field(default=None, description="Privacy Policy acceptance flag")
    terms_accepted: Optional[bool] = Field(default=None, description="Terms of Service acceptance flag")
    ai_disclosure_accepted: Optional[bool] = Field(default=None, description="External Groq AI processing acknowledgment")
    is_adult_confirmed: Optional[bool] = Field(default=None, description="18+ age confirmation")
    declared_age: Optional[int] = Field(default=None, ge=0, le=130, description="Optional declared age")
    policy_version: Optional[str] = Field(default=None, max_length=64, description="Privacy Policy version")
    terms_version: Optional[str] = Field(default=None, max_length=64, description="Terms version")
    ai_disclosure_version: Optional[str] = Field(default=None, max_length=64, description="External AI disclosure version")
    session_id: Optional[str] = Field(default=None, max_length=128, description="Active guest session ID when unauthenticated")
    subject_key: Optional[str] = Field(default=None, max_length=128, description="Deprecated guest hint; verified session_id is authoritative")
    scope: str = Field(default="privacy_and_ai", min_length=1, max_length=64, description="Consent scope identifier")


class GuestSessionInitRequest(BaseModel):
    session_id: Optional[str] = Field(default=None, max_length=128, description="Optional client-requested new guest session ID")


class DeleteAccountRequest(BaseModel):
    confirm_deletion: bool = Field(default=False, description="Explicit confirmation to permanently delete account")
    confirmation_phrase: Optional[str] = Field(default=None, max_length=64, description="Confirmation phrase (DELETE MY ACCOUNT)")
    retry_token: Optional[str] = Field(default=None, max_length=512, description="Retry token issued if an earlier deletion attempt partially failed")


class SaveItineraryRequest(BaseModel):
    title: str = Field(default="My Vaishno Devi Yatra", min_length=1, max_length=200, description="Title of saved itinerary")
    itinerary: Any = Field(..., description="Itinerary data payload")
    itinerary_id: Optional[str] = Field(default=None, max_length=128, description="Optional existing itinerary ID to update")
    source_key: Optional[str] = Field(default=None, max_length=128, description="Optional deduplication key")


class SaveConversationRequest(BaseModel):
    title: Optional[str] = Field(default=None, max_length=200, description="Title of chat thread")
    messages: List[Dict[str, Any]] = Field(..., max_length=500, description="List of chat messages")
    conversation_id: Optional[str] = Field(default=None, max_length=128, description="Optional conversation ID to update")
    trip_request: Optional[Dict[str, Any]] = Field(default=None, description="Optional trip request context")
    itinerary: Optional[Any] = Field(default=None, description="Optional itinerary context")


class SaveBookingRequest(BaseModel):
    booking_id: str = Field(..., min_length=1, max_length=128, description="Simulated booking reference")
    pax_count: int = Field(default=1, ge=1, le=50, description="Number of pilgrims")
    slot_date: str = Field(
        default_factory=lambda: __import__("datetime").date.today().isoformat(),
        min_length=1,
        max_length=64,
        description="Darshan slot date",
    )
    category: str = Field(default="Normal Darshan", min_length=1, max_length=128, description="Darshan category")
    slot_time: Optional[str] = Field(default=None, max_length=64, description="Darshan slot time")
    transport_mode: Optional[str] = Field(default="Train", max_length=64, description="Transport mode")
    transport_info: Optional[str] = Field(default=None, max_length=500, description="Transport particulars")
    hotel_name: Optional[str] = Field(default=None, max_length=200, description="Hotel name")
    total_price: float = Field(default=0.0, ge=0.0, le=10_000_000.0, description="Total price")
    session_id: Optional[str] = Field(default=None, max_length=128, description="Associated session ID")
    plan_version: Optional[int] = Field(default=1, ge=1, le=1_000_000, description="Associated plan version")
    receipt: Optional[Dict[str, Any]] = Field(default=None, description="Receipt payload")
    pilgrims: Optional[List[Dict[str, Any]]] = Field(default=None, max_length=50, description="Individual pilgrim records")
    primary_contact: Optional[Dict[str, Any]] = Field(default=None, description="Primary booker contact details")
    hotel_selected: Optional[bool] = Field(default=None, description="Whether hotel accommodation is booked")
    transport_selected: Optional[bool] = Field(default=None, description="Whether transport is booked")
    own_vehicle: Optional[bool] = Field(default=None, description="Whether travelling via own vehicle")
    start_date: Optional[str] = Field(default=None, max_length=32, description="Yatra start date")
    return_date: Optional[str] = Field(default=None, max_length=32, description="Yatra return date")
    duration: Optional[int] = Field(default=None, ge=1, le=60, description="Trip duration in days")
    origin: Optional[str] = Field(default=None, max_length=200, description="Departure city / origin")
    destination: Optional[str] = Field(default=None, max_length=200, description="Destination")
    status: Optional[str] = Field(default=None, max_length=64, description="Booking status")
    minor_guardian_acknowledged: Optional[bool] = Field(
        default=None,
        description="Explicit adult/guardian confirmation when booking includes pilgrims under 18",
    )


class TransferConversationRequest(BaseModel):
    session_id: str = Field(..., min_length=1, max_length=128, description="Active guest session ID to transfer")
    title: Optional[str] = Field(default=None, max_length=200, description="Optional title for saved chat")


class TransferTripRequest(BaseModel):
    session_id: str = Field(..., min_length=1, max_length=128, description="Active guest session ID containing itinerary")
    title: Optional[str] = Field(default=None, max_length=200, description="Optional title for saved trip")


class TransferBookingRequest(BaseModel):
    booking_id: str = Field(..., min_length=1, max_length=128, description="Simulated booking reference to transfer")
    session_id: Optional[str] = Field(default=None, max_length=128, description="Associated guest session ID")


# -----------------------------------------------------------------------------
# 1. Public Authentication Endpoints
# -----------------------------------------------------------------------------

@router.post("/request-otp")
def request_otp_endpoint(payload: RequestOTPRequest):
    """
    Requests a one-time verification code sent to user's email.
    Enforces 60-second cooldown and email format validation.
    """
    log_event(
        logger,
        logging.INFO,
        "API_AUTH_REQUEST_OTP",
        "Client submitted OTP request",
        details={"email": mask_email(payload.email)},
    )
    res = auth_service.request_otp(payload.email)
    if res.get("status") == "rate_limited":
        raise HTTPException(
            status_code=429,
            detail=res,
        )
    if res.get("status") == "error":
        err_code = res.get("error_code")
        status_code = 503 if err_code == "EMAIL_SERVICE_UNAVAILABLE" else 400
        raise HTTPException(
            status_code=status_code,
            detail=res,
        )
    return res


@router.get("/smtp-status")
@router.get("/email-status")
def smtp_status_endpoint():
    """Diagnostic endpoint reporting email provider readiness without exposing secrets."""
    from agents.auth_service import validate_email_configuration
    diag = validate_email_configuration()
    return {
        "status": "success",
        "email_provider": diag,
        "smtp": diag,
    }


@router.post("/verify-otp")
def verify_otp_endpoint(payload: VerifyOTPRequest, request: Request, response: Response):
    """
    Verifies 6-digit verification code.
    If valid, creates account (if new) or logs in existing user.
    Sets secure HttpOnly cookie and returns session token.
    """
    log_event(
        logger,
        logging.INFO,
        "API_AUTH_VERIFY_OTP",
        "Client submitted OTP verification code",
        details={"email": mask_email(payload.email), "otp_code": mask_otp(payload.otp_code)},
    )
    res = auth_service.verify_otp(
        payload.email,
        payload.otp_code,
        declared_age=payload.declared_age,
        is_adult_confirmed=payload.is_adult_confirmed,
        policy_accepted=payload.policy_accepted,
        policy_version=payload.policy_version,
        terms_version=payload.terms_version,
    )
    if res.get("status") == "error":
        err_code = res.get("error_code")
        status_code = 400
        if err_code in ("CODE_EXPIRED", "NO_ACTIVE_CHALLENGE", "MAX_ATTEMPTS_EXCEEDED"):
            status_code = 400
        elif err_code in (
            "MINOR_ACCOUNT_RESTRICTED",
            "POLICY_CONSENT_REQUIRED",
            "POLICY_VERSION_OUTDATED",
            "ACCOUNT_DELETION_IN_PROGRESS",
        ):
            status_code = 403
        elif err_code == "INCORRECT_CODE":
            status_code = 401
        raise HTTPException(
            status_code=status_code,
            detail=res,
        )

    # Set secure HttpOnly cookie for browser sessions (omit for native mobile Bearer clients)
    from agents.privacy_service import AI_DISCLOSURE_VERSION
    token = res.get("session_token")
    authed_user = res.get("user") if isinstance(res, dict) else None
    authed_uid = authed_user.get("user_id") if isinstance(authed_user, dict) else None
    if authed_uid and isinstance(res, dict):
        has_ai_consent = auth_service.user_has_current_ai_disclosure_consent(authed_uid, AI_DISCLOSURE_VERSION)
        res["ai_disclosure_consent"] = {
            "accepted": bool(has_ai_consent),
            "version": AI_DISCLOSURE_VERSION if has_ai_consent else None,
            "user_id": authed_uid,
        }
    client_platform = (request.headers.get("X-Client-Platform") or "").strip().lower()
    if token and client_platform != "android-react-native":
        is_sec = is_cookie_secure(request)
        response.set_cookie(
            key=AUTH_COOKIE_NAME,
            value=token,
            max_age=7 * 24 * 3600,
            httponly=True,
            samesite="none" if is_sec else "lax",
            secure=is_sec,
        )
    return res


@router.get("/me")
def get_current_user_endpoint(
    request: Request,
    authorization: Optional[str] = Header(None),
    yatra_auth_session: Optional[str] = Cookie(None),
):
    """
    Returns current authentication status.
    Default Guest Mode: If no session or invalid, returns status='guest' with user=None (200 OK).
    Never blocks unauthenticated guests from browsing.
    """
    token = extract_session_token(request, authorization, yatra_auth_session)
    if not token:
        return {
            "status": "guest",
            "authenticated": False,
            "user": None,
        }

    user = auth_service.get_user_by_session_token(token)
    if not user:
        return {
            "status": "guest",
            "authenticated": False,
            "user": None,
        }

    from agents.privacy_service import AI_DISCLOSURE_VERSION
    has_ai_consent = auth_service.user_has_current_ai_disclosure_consent(user.get("user_id"), AI_DISCLOSURE_VERSION)
    return {
        "status": "authenticated",
        "authenticated": True,
        "user": user,
        "ai_disclosure_consent": {
            "accepted": bool(has_ai_consent),
            "version": AI_DISCLOSURE_VERSION if has_ai_consent else None,
            "user_id": user.get("user_id"),
        },
    }


@router.post("/logout")
def logout_endpoint(
    request: Request,
    response: Response,
    authorization: Optional[str] = Header(None),
    yatra_auth_session: Optional[str] = Cookie(None),
):
    """
    Revokes server-side session and clears the HttpOnly cookie.
    Transitions interface back to Guest Mode.
    """
    verify_csrf_protection(request)
    log_event(
        logger,
        logging.INFO,
        "API_AUTH_LOGOUT",
        "Client submitted logout request",
    )
    token = extract_session_token(request, authorization, yatra_auth_session)
    if token:
        auth_service.logout_session(token)

    is_sec = is_cookie_secure(request)
    response.delete_cookie(
        key=AUTH_COOKIE_NAME,
        httponly=True,
        samesite="none" if is_sec else "lax",
        secure=is_sec,
    )
    return {
        "status": "success",
        "message": "Successfully logged out. Returned to Guest Mode.",
    }


# -----------------------------------------------------------------------------
# 2. Authenticated Personal Data Endpoints (Strict User Isolation)
# -----------------------------------------------------------------------------

def require_authenticated_user(request: Request) -> Dict[str, Any]:
    """Helper verifying that caller is an authenticated user; raises 401 otherwise."""
    verify_csrf_protection(request)

    token = extract_session_token(request)
    if not token:
        raise HTTPException(
            status_code=401,
            detail="Authentication required to access personal saved records. Please sign in.",
        )
    user = auth_service.get_user_by_session_token(token)
    if not user:
        raise HTTPException(
            status_code=401,
            detail="Session has expired or is invalid. Please sign in again.",
        )
    return user


@router.post("/save-itinerary")
def save_itinerary_endpoint(payload: SaveItineraryRequest, request: Request):
    """Saves generated itinerary for authenticated user."""
    user = require_authenticated_user(request)
    saved = auth_service.save_itinerary(
        user_id=user["user_id"],
        title=payload.title,
        itinerary_data=payload.itinerary,
        itinerary_id=payload.itinerary_id,
        source_key=payload.source_key,
    )
    return {
        "status": "success",
        "message": "Itinerary saved to your account.",
        "itinerary": saved,
    }


@router.get("/saved-itineraries")
def get_saved_itineraries_endpoint(request: Request):
    """Lists saved itineraries for authenticated user."""
    user = require_authenticated_user(request)
    itineraries = auth_service.get_saved_itineraries(user_id=user["user_id"])
    return {
        "status": "success",
        "count": len(itineraries),
        "itineraries": itineraries,
    }


@router.delete("/saved-itinerary/{itinerary_id}")
def delete_saved_itinerary_endpoint(itinerary_id: str, request: Request):
    """Deletes saved itinerary strictly verifying user ownership."""
    user = require_authenticated_user(request)
    clean_id = validate_resource_id(itinerary_id, "itinerary")
    deleted = auth_service.delete_saved_itinerary(
        user_id=user["user_id"],
        itinerary_id=clean_id,
    )
    if not deleted:
        raise HTTPException(
            status_code=404,
            detail="Itinerary not found or access denied.",
        )
    return {
        "status": "success",
        "message": "Saved itinerary deleted.",
        "itinerary_id": clean_id,
    }


@router.post("/save-conversation")
@router.post("/conversations")
def save_conversation_endpoint(payload: SaveConversationRequest, request: Request):
    """Saves conversation chat thread for authenticated user."""
    user = require_authenticated_user(request)
    saved = auth_service.save_conversation(
        user_id=user["user_id"],
        title=payload.title,
        messages=payload.messages,
        conversation_id=payload.conversation_id,
        trip_request=payload.trip_request,
        itinerary=payload.itinerary,
    )
    return {
        "status": "success",
        "message": "Conversation saved to your account.",
        "conversation": saved,
    }


@router.get("/saved-conversations")
@router.get("/conversations")
def get_saved_conversations_endpoint(request: Request):
    """Lists saved conversations for authenticated user."""
    user = require_authenticated_user(request)
    conversations = auth_service.get_saved_conversations(user_id=user["user_id"])
    return {
        "status": "success",
        "count": len(conversations),
        "conversations": conversations,
    }


@router.get("/saved-conversations/{conversation_id}")
@router.get("/saved-conversation/{conversation_id}")
@router.get("/conversations/{conversation_id}")
def get_saved_conversation_detail_endpoint(conversation_id: str, request: Request):
    """Retrieves specific saved conversation strictly verifying user ownership."""
    user = require_authenticated_user(request)
    conversation = auth_service.get_saved_conversation(
        user_id=user["user_id"],
        conversation_id=conversation_id,
    )
    if not conversation:
        raise HTTPException(
            status_code=404,
            detail="Conversation not found or access denied.",
        )
    return {
        "status": "success",
        "conversation": conversation,
    }


@router.delete("/saved-conversation/{conversation_id}")
@router.delete("/saved-conversations/{conversation_id}")
@router.delete("/conversations/{conversation_id}")
def delete_saved_conversation_endpoint(conversation_id: str, request: Request):
    """Deletes saved conversation and owned session messages strictly verifying user ownership."""
    user = require_authenticated_user(request)
    clean_id = validate_resource_id(conversation_id, "conversation")
    deleted = auth_service.delete_saved_conversation(
        user_id=user["user_id"],
        conversation_id=clean_id,
    )
    if not deleted:
        raise HTTPException(
            status_code=404,
            detail="Conversation not found or access denied.",
        )
    return {
        "status": "success",
        "message": "Saved conversation deleted.",
        "conversation_id": clean_id,
    }


# -----------------------------------------------------------------------------
# 3. Account-Linked Mock Bookings & Selective Transfers
# -----------------------------------------------------------------------------

@router.get("/saved-bookings")
def get_saved_bookings_endpoint(request: Request):
    """Lists verified simulated bookings for authenticated user."""
    user = require_authenticated_user(request)
    bookings = auth_service.get_user_bookings(user_id=user["user_id"])
    return {
        "status": "success",
        "count": len(bookings),
        "bookings": bookings,
    }


@router.get("/saved-bookings/{booking_id}")
def get_saved_booking_detail_endpoint(booking_id: str, request: Request):
    """Retrieves specific simulated booking strictly verifying ownership."""
    from utils.http_security import validate_booking_id
    try:
        safe_bid = validate_booking_id(booking_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    user = require_authenticated_user(request)
    booking = auth_service.get_user_booking(user_id=user["user_id"], booking_id=safe_bid)
    if not booking:
        raise HTTPException(
            status_code=404,
            detail="Booking record not found or access denied.",
        )
    return {
        "status": "success",
        "booking": booking,
    }


@router.post("/save-booking")
def save_booking_endpoint(payload: SaveBookingRequest, request: Request):
    """Explicitly associates/saves a verified simulated booking for authenticated user."""
    user = require_authenticated_user(request)
    try:
        from agents.privacy_service import validate_booking_pilgrims_eligibility

        b_dict = payload.model_dump() if hasattr(payload, "model_dump") else payload.dict()
        age_check = validate_booking_pilgrims_eligibility(
            payload.pilgrims,
            minor_guardian_acknowledged=payload.minor_guardian_acknowledged,
            require_pilgrims=True,
            expected_pax_count=payload.pax_count,
        )
        b_dict["pilgrims"] = age_check["sanitized_pilgrims"]
        b_dict["has_minors"] = age_check["has_minors"]
        saved = auth_service.save_booking(
            user_id=user["user_id"],
            booking_data=b_dict,
        )
        return {
            "status": "success",
            "message": "Simulated booking saved to your account.",
            "booking": saved,
        }
    except PermissionError as exc:
        raise HTTPException(
            status_code=403,
            detail=str(exc),
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=400,
            detail=str(exc),
        )
    except Exception:
        raise HTTPException(
            status_code=400,
            detail="Unable to process booking save request.",
        )


@router.post("/transfer-conversation")
def transfer_conversation_endpoint(payload: TransferConversationRequest, request: Request):
    """Selectively imports a guest conversational session to authenticated user's account."""
    user = require_authenticated_user(request)
    guest_token = request.headers.get("X-Guest-Session-Token")
    try:
        saved = auth_service.transfer_guest_conversation_to_user(
            user_id=user["user_id"],
            session_id=payload.session_id,
            title=payload.title,
            guest_token=guest_token,
        )
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc))
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    if not saved:
        raise HTTPException(
            status_code=404,
            detail="No messages found for specified session ID to transfer.",
        )
    return {
        "status": "success",
        "message": "Conversation successfully transferred to your account.",
        "conversation": saved,
    }


@router.post("/transfer-trip")
def transfer_trip_endpoint(payload: TransferTripRequest, request: Request):
    """Selectively imports a guest trip plan to authenticated user's account."""
    user = require_authenticated_user(request)
    guest_token = request.headers.get("X-Guest-Session-Token")
    try:
        saved = auth_service.transfer_guest_trip_to_user(
            user_id=user["user_id"],
            session_id=payload.session_id,
            title=payload.title,
            guest_token=guest_token,
        )
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc))
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    if not saved:
        raise HTTPException(
            status_code=404,
            detail="No trip plan found for specified session ID to transfer.",
        )
    return {
        "status": "success",
        "message": "Trip plan successfully transferred to your account.",
        "itinerary": saved,
    }


@router.post("/transfer-booking")
def transfer_booking_endpoint(payload: TransferBookingRequest, request: Request):
    """Selectively imports a guest simulated booking to authenticated user's account."""
    user = require_authenticated_user(request)
    guest_token = request.headers.get("X-Guest-Session-Token")
    try:
        saved = auth_service.transfer_guest_booking_to_user(
            user_id=user["user_id"],
            booking_id=payload.booking_id,
            session_id=payload.session_id,
            guest_token=guest_token,
        )
        if not saved:
            raise HTTPException(
                status_code=404,
                detail="Booking record not found for transfer or already belongs to another user.",
            )
        return {
            "status": "success",
            "message": "Simulated booking successfully transferred to your account.",
            "booking": saved,
        }
    except PermissionError as exc:
        raise HTTPException(
            status_code=403,
            detail=str(exc),
        )
    except LookupError as exc:
        raise HTTPException(
            status_code=404,
            detail=str(exc),
        )


@router.get("/profile")
def get_user_profile_endpoint(request: Request):
    """Retrieves user profile summary and saved counts."""
    user = require_authenticated_user(request)
    summary = auth_service.get_user_profile_summary(user_id=user["user_id"])
    return {
        "status": "success",
        "profile": summary,
    }


@router.get("/privacy-policy")
def get_privacy_policy_endpoint(
    request: Request,
    subject_key: Optional[str] = None,
    session_id: Optional[str] = None,
    authorization: Optional[str] = Header(None),
    yatra_auth_session: Optional[str] = Cookie(None),
):
    """
    Returns configurable Privacy Policy, Terms of Service, Grievance Desk contact
    (from environment configuration), External Groq AI disclosure metadata, and retention config.
    Authenticated callers receive only their own consent status.
    Unauthenticated guests receive consent status strictly for their own verified guest session
    (requiring a valid X-Guest-Session-Token) and can never enumerate arbitrary user IDs.
    """
    from agents.privacy_service import AI_DISCLOSURE_VERSION, get_privacy_policy_bundle
    from agents import session_store

    bundle = get_privacy_policy_bundle()
    token = extract_session_token(request, authorization, yatra_auth_session)
    user = auth_service.get_user_by_session_token(token) if token else None

    latest_consent = None
    ai_disclosure_consent = {"accepted": False, "version": None}
    guest_session_valid = None
    if user:
        latest_consent = auth_service.get_latest_policy_consent(user_id=user["user_id"])
        has_ai = auth_service.user_has_current_ai_disclosure_consent(user["user_id"], AI_DISCLOSURE_VERSION)
        ai_disclosure_consent = {
            "accepted": bool(has_ai),
            "version": AI_DISCLOSURE_VERSION if has_ai else None,
            "user_id": user["user_id"],
        }
    else:
        hdr_sid = (request.headers.get("X-Guest-Session-Id") or "").strip() if hasattr(request, "headers") else ""
        guest_tok = (request.headers.get("X-Guest-Session-Token") or "").strip() if hasattr(request, "headers") else ""
        candidate_sid = (session_id or hdr_sid or "").strip()
        if not candidate_sid and subject_key and str(subject_key).strip().startswith("guest_session:"):
            candidate_sid = str(subject_key).strip()[len("guest_session:"):].strip()
        if candidate_sid and guest_tok and session_store.verify_guest_session_token(candidate_sid, guest_tok):
            guest_session_valid = True
            latest_consent = auth_service.get_latest_policy_consent(
                user_id=None,
                subject_key=f"guest_session:{candidate_sid}",
            )
            has_guest_ai = auth_service.guest_has_current_ai_disclosure_consent(candidate_sid, AI_DISCLOSURE_VERSION)
            ai_disclosure_consent = {
                "accepted": bool(has_guest_ai),
                "version": AI_DISCLOSURE_VERSION if has_guest_ai else None,
                "session_id": candidate_sid,
            }
        elif candidate_sid:
            guest_session_valid = False

    out = {
        "status": "success",
        "privacy": bundle,
        "latest_consent": latest_consent,
        "ai_disclosure_consent": ai_disclosure_consent,
    }
    if guest_session_valid is not None:
        out["guest_session_valid"] = guest_session_valid
    return out


@router.post("/guest-session")
def create_guest_session_endpoint(
    request: Request,
    payload: Optional[GuestSessionInitRequest] = None,
):
    """
    Initializes a dedicated guest session and issues its server-bound X-Guest-Session-Token
    capability without creating any user account. Refuses to overwrite or claim existing sessions.
    """
    verify_csrf_protection(request)
    from agents import session_store
    from backend.main import get_session_owner_id, validate_chat_session_id_format

    requested_sid = validate_chat_session_id_format(payload.session_id if payload else None)
    if requested_sid:
        if session_store.get_session(requested_sid) is not None or get_session_owner_id(requested_sid) is not None:
            raise HTTPException(
                status_code=403,
                detail="Access denied: requested session identifier already exists.",
            )

    rec = session_store.create_session(session_id=requested_sid, user_id=None)
    return {
        "status": "success",
        "session_id": rec["session_id"],
        "guest_session_token": rec.get("guest_session_token"),
    }


@router.post("/consent")
def record_consent_endpoint(
    payload: RecordConsentRequest,
    request: Request,
    authorization: Optional[str] = Header(None),
    yatra_auth_session: Optional[str] = Cookie(None),
):
    """Records versioned Privacy Policy, Terms, or External AI Disclosure acceptance."""
    verify_csrf_protection(request)
    from agents.privacy_service import (
        POLICY_VERSION,
        TERMS_VERSION,
        AI_DISCLOSURE_VERSION,
        MINIMUM_ACCOUNT_AGE,
    )
    from agents import session_store
    from backend.main import validate_chat_session_id_format

    if payload.declared_age is not None and payload.declared_age < MINIMUM_ACCOUNT_AGE and payload.scope == "account_auth":
        raise HTTPException(
            status_code=403,
            detail={
                "error_code": "MINOR_ACCOUNT_RESTRICTED",
                "message": f"Independent accounts require age {MINIMUM_ACCOUNT_AGE}+.",
            },
        )
    if payload.is_adult_confirmed is False and payload.scope == "account_auth":
        raise HTTPException(
            status_code=403,
            detail={
                "error_code": "MINOR_ACCOUNT_RESTRICTED",
                "message": f"Independent accounts require confirming age {MINIMUM_ACCOUNT_AGE}+.",
            },
        )

    token = extract_session_token(request, authorization, yatra_auth_session)
    user = auth_service.get_user_by_session_token(token) if token else None

    if payload.policy_accepted is False or payload.terms_accepted is False:
        raise HTTPException(
            status_code=400,
            detail={"error_code": "POLICY_CONSENT_REQUIRED", "message": "Policy/Terms acceptance cannot be false when recording consent."},
        )
    if payload.ai_disclosure_accepted is False:
        raise HTTPException(
            status_code=400,
            detail={"error_code": "AI_DISCLOSURE_CONSENT_REQUIRED", "message": "External AI disclosure acceptance cannot be false."},
        )
    if payload.ai_disclosure_accepted and payload.ai_disclosure_version and payload.ai_disclosure_version != AI_DISCLOSURE_VERSION:
        raise HTTPException(
            status_code=400,
            detail={"error_code": "AI_DISCLOSURE_VERSION_OUTDATED", "message": "Submitted AI disclosure version is outdated."},
        )

    bound_guest_sid: Optional[str] = None
    if user is None and payload.ai_disclosure_accepted:
        raw_sid = (
            payload.session_id
            or request.headers.get("X-Guest-Session-Id")
            or (payload.subject_key if payload.subject_key and payload.subject_key.strip().lower() != "guest" else None)
        )
        bound_guest_sid = validate_chat_session_id_format(raw_sid.strip() if isinstance(raw_sid, str) else raw_sid)
        guest_tok = request.headers.get("X-Guest-Session-Token")
        if not bound_guest_sid or not session_store.verify_guest_session_token(bound_guest_sid, guest_tok):
            raise HTTPException(
                status_code=403,
                detail={
                    "error_code": "GUEST_SESSION_REQUIRED",
                    "message": "A valid active guest session and X-Guest-Session-Token capability are required before recording guest AI consent.",
                },
            )

    saved = auth_service.record_policy_consent(
        subject_key=(user["user_id"] if user else (f"guest_session:{bound_guest_sid}" if bound_guest_sid else "guest")),
        user_id=user["user_id"] if user else None,
        session_id=bound_guest_sid if user is None else None,
        policy_version=(payload.policy_version or POLICY_VERSION) if payload.policy_accepted is not False else None,
        terms_version=(payload.terms_version or TERMS_VERSION) if payload.terms_accepted is not False else None,
        ai_disclosure_version=(
            payload.ai_disclosure_version or AI_DISCLOSURE_VERSION
        ) if payload.ai_disclosure_accepted else None,
        is_adult_confirmed=bool(payload.is_adult_confirmed),
        scope=payload.scope,
    )
    return {
        "status": "success",
        "consent": saved,
    }


@router.delete("/account")
def delete_account_endpoint(
    request: Request,
    response: Response,
    payload: Optional[DeleteAccountRequest] = None,
    confirm_deletion: Optional[bool] = None,
    confirmation_phrase: Optional[str] = None,
):
    """
    Permanently deletes the authenticated user's account and associated personal data
    (sessions, OTP challenges, saved conversations, private saved itineraries, and simulated bookings)
    while preserving shared itineraries for remaining collaborators.
    Revokes sessions immediately; if any cleanup stage fails, returns HTTP 503 with `deleted=False`,
    `partial=True`, and a bounded-expiry `retry_token` so deletion can be retried cleanly
    via `X-Deletion-Retry-Token` header or JSON payload (never URL query parameters).
    """
    from fastapi.responses import JSONResponse
    from starlette.datastructures import QueryParams

    raw_qs = request.scope.get("query_string", b"") if isinstance(getattr(request, "scope", None), dict) else None
    q_params = QueryParams(raw_qs) if raw_qs is not None else getattr(request, "query_params", {})
    if q_params.get("retry_token") is not None:
        raise HTTPException(
            status_code=400,
            detail="Deletion retry tokens are not permitted in URL query parameters. Supply via X-Deletion-Retry-Token header or JSON body.",
        )

    supplied_retry_token = (
        request.headers.get("X-Deletion-Retry-Token")
        or (payload.retry_token if payload else None)
    )
    target_user_id: Optional[str] = None
    if supplied_retry_token:
        verify_csrf_protection(request)
        target_user_id = auth_service.resolve_user_id_from_deletion_retry_token(supplied_retry_token)
        if not target_user_id:
            raise HTTPException(
                status_code=401,
                detail="Deletion retry token is invalid, expired, or already completed.",
            )
    else:
        user = require_authenticated_user(request)
        target_user_id = user["user_id"]

    is_confirmed = bool((payload.confirm_deletion if payload else False) or confirm_deletion)
    phrase = (payload.confirmation_phrase if payload else None) or confirmation_phrase

    if not is_confirmed:
        raise HTTPException(
            status_code=400,
            detail={
                "error_code": "DELETION_CONFIRMATION_REQUIRED",
                "message": "Account deletion requires explicit confirmation ('DELETE MY ACCOUNT').",
            },
        )
    if phrase is None:
        raise HTTPException(
            status_code=400,
            detail={
                "error_code": "DELETION_PHRASE_REQUIRED",
                "message": "Please provide confirmation_phrase='DELETE MY ACCOUNT' to confirm permanent deletion.",
            },
        )

    try:
        res = auth_service.delete_user_account(
            target_user_id,
            confirmation=is_confirmed,
            confirmation_phrase=phrase,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=400,
            detail={"error_code": "INVALID_DELETION_CONFIRMATION", "message": str(exc)},
        )

    is_sec = is_cookie_secure(request)
    if not res.get("deleted"):
        err_resp = JSONResponse(
            status_code=503,
            content={
                "status": "error",
                "error_code": "ACCOUNT_DELETION_INCOMPLETE",
                "message": "Account access has been revoked, but personal data cleanup did not finish cleanly. Please retry deletion.",
                "deleted": False,
                "partial": True,
                "retryable": bool(res.get("retryable", True)),
                "failed_stages": res.get("failed_stages", []),
                "retry_token": res.get("retry_token"),
                "user_id": target_user_id,
                "counts": res.get("counts", {}),
            },
        )
        err_resp.delete_cookie(
            key=AUTH_COOKIE_NAME,
            httponly=True,
            samesite="none" if is_sec else "lax",
            secure=is_sec,
        )
        return err_resp

    response.delete_cookie(
        key=AUTH_COOKIE_NAME,
        httponly=True,
        samesite="none" if is_sec else "lax",
        secure=is_sec,
    )
    return {
        "status": "success",
        "message": "Your account and associated personal data have been deleted.",
        "deleted": True,
        "partial": False,
        "user_id": target_user_id,
        "counts": res.get("counts", {}),
    }


# -----------------------------------------------------------------------------
# 3. Test-Only Mock Inspection Endpoint
# -----------------------------------------------------------------------------

@router.get("/test/latest-otp")
def get_latest_test_otp_endpoint(email: str):
    """
    Test-only inspection endpoint: retrieves the latest OTP generated in MockEmailProvider.
    Strictly blocked in production (returns 404 Not Found to prevent route discovery or exposure).
    """
    if not is_dev_test_mode_enabled():
        raise HTTPException(
            status_code=404,
            detail="Not Found",
        )
    provider = get_email_provider()
    if not isinstance(provider, MockEmailProvider):
        raise HTTPException(
            status_code=404,
            detail="Not Found",
        )
    latest_otp = provider.get_latest_otp_for(email)
    if not latest_otp:
        raise HTTPException(
            status_code=404,
            detail="No verification code found in mock outbox for this email.",
        )
    return {
        "email": email,
        "latest_otp": latest_otp,
    }

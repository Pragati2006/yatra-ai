"""
backend/routes/itineraries.py

Phase 8.8.58 — Smart Itinerary Management, Partial Editing & Group Collaboration API.

Endpoints:
- GET    /api/itineraries
- POST   /api/itineraries
- GET    /api/itineraries/{itinerary_id}
- DELETE /api/itineraries/{itinerary_id}
- POST   /api/itineraries/{itinerary_id}/edit/preview
- POST   /api/itineraries/{itinerary_id}/edit/apply
- POST   /api/itineraries/{itinerary_id}/edit/undo
- POST   /api/itineraries/{itinerary_id}/shares
- GET    /api/itineraries/{itinerary_id}/shares
- PATCH  /api/itineraries/{itinerary_id}/shares/members/{member_user_id}
- DELETE /api/itineraries/{itinerary_id}/shares/members/{member_user_id}
- DELETE /api/itineraries/{itinerary_id}/shares/invites/{invite_id}
- POST   /api/itineraries/invites/{token}/accept
- POST   /api/itineraries/invites/accept
"""

import ipaddress
import logging
import os
from typing import Any, Dict, Optional
from urllib.parse import urlparse

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

from agents.itinerary_collab_service import (
    CollabServiceError,
    ItineraryConflictError,
    itinerary_collab_service,
)
from agents.itinerary_editor import (
    ItineraryEditValidationError,
    generate_guest_itinerary_payload,
    generate_structured_itinerary_payload,
    preview_itinerary_edit,
)
from backend.routes.auth import require_authenticated_user, validate_resource_id

logger = logging.getLogger(__name__)

router = APIRouter(
    prefix="/api/itineraries",
    tags=["Itineraries & Collaboration"],
)


class UpsertItineraryPayload(BaseModel):
    itinerary_id: Optional[str] = Field(default=None, max_length=128, description="Optional existing itinerary ID to update")
    title: str = Field(default="Vaishno Devi Yatra Itinerary", min_length=1, max_length=200, description="Display title")
    source_key: Optional[str] = Field(default=None, max_length=128, description="Optional deduplication key")
    expected_revision: Optional[int] = Field(default=None, ge=1, le=1_000_000, description="Expected revision for optimistic concurrency on updates")
    itinerary: Any = Field(..., description="Structured itinerary payload")


class ItineraryEditRequest(BaseModel):
    operation: str = Field(..., min_length=1, max_length=64, description="Partial edit operation identifier")
    day_number: Optional[int] = Field(default=None, ge=1, le=60)
    activity_index: Optional[int] = Field(default=None, ge=0, le=500)
    place: Optional[str] = Field(default=None, max_length=240)
    old_place: Optional[str] = Field(default=None, max_length=240)
    new_place: Optional[str] = Field(default=None, max_length=240)
    activity: Optional[str] = Field(default=None, max_length=300)
    time: Optional[str] = Field(default=None, max_length=64)
    duration: Optional[str] = Field(default=None, max_length=64)
    start_time: Optional[str] = Field(default=None, max_length=64)
    end_time: Optional[str] = Field(default=None, max_length=64)
    notes: Optional[str] = Field(default=None, max_length=4000)
    preferences: Optional[Dict[str, Any]] = Field(default=None)
    duration_days: Optional[int] = Field(default=None)
    instruction: Optional[str] = Field(default=None, max_length=4000)
    use_ai: bool = Field(default=True)
    require_ai: bool = Field(default=False)
    ai_response: Optional[Any] = Field(default=None)
    title: Optional[str] = Field(default=None, max_length=200)
    start_date: Optional[str] = Field(default=None, max_length=32)
    end_date: Optional[str] = Field(default=None, max_length=32)
    travellers_count: Optional[int] = Field(default=None, ge=1, le=50)
    confirm_impact: bool = Field(default=False)
    expected_revision: Optional[int] = Field(default=None, ge=1, le=1_000_000)


class UndoEditRequest(BaseModel):
    expected_revision: Optional[int] = Field(default=None, ge=1, le=1_000_000)


class CreateInviteRequest(BaseModel):
    role: str = Field(default="VIEWER", min_length=1, max_length=32, description="Collaborator role: VIEWER or EDITOR")
    expires_in_hours: int = Field(default=72, ge=1, le=720, description="Invite validity window in hours (1-720)")
    access_mode: str = Field(
        default="COLLAB_INVITE",
        min_length=1,
        max_length=32,
        description="Share link mode: COLLAB_INVITE (authenticated collaborator) or PUBLIC_READ (anonymous web view)",
    )


PRODUCTION_FRONTEND_HOST = "yatra-ai.pages.dev"


def _validate_staging_origin_candidate(raw_url: str, *, label: str = "PUBLIC_FRONTEND_URL") -> str:
    """
    Strictly validates an HTTPS web frontend origin in staging mode.
    Rejects empty, wildcard, placeholder, HTTP, localhost/private LAN, credential-bearing,
    malformed, non-443, and production frontend origins.
    """
    cleaned = str(raw_url or "").strip()
    lower = cleaned.lower()
    if (
        not cleaned
        or "*" in cleaned
        or "<" in cleaned
        or ">" in cleaned
        or "your-staging" in lower
        or "your_" in lower
        or "replace_with" in lower
        or any(ch.isspace() for ch in cleaned)
    ):
        raise RuntimeError(
            f"CRITICAL STAGING CONFIGURATION ERROR: {label} must be set to an explicit HTTPS staging frontend origin."
        )

    parsed = urlparse(cleaned)
    host = (parsed.hostname or "").strip().lower()
    if parsed.scheme.lower() != "https" or not host or host.endswith(".") or parsed.username or parsed.password:
        raise RuntimeError(
            f"CRITICAL STAGING CONFIGURATION ERROR: {label} must be a valid HTTPS origin without credentials."
        )
    if parsed.port is not None and parsed.port != 443:
        raise RuntimeError(
            f"CRITICAL STAGING CONFIGURATION ERROR: {label} must use standard HTTPS port 443."
        )
    if host == PRODUCTION_FRONTEND_HOST:
        raise RuntimeError(
            "CRITICAL STAGING CONFIGURATION ERROR: Staging PUBLIC_FRONTEND_URL cannot target production frontend yatra-ai.pages.dev."
        )
    if host in ("localhost", "127.0.0.1", "0.0.0.0", "::1"):
        raise RuntimeError(
            f"CRITICAL STAGING CONFIGURATION ERROR: Localhost origin forbidden for {label} in staging."
        )
    try:
        ip_obj = ipaddress.ip_address(host)
        if ip_obj.is_private or ip_obj.is_loopback or ip_obj.is_link_local or ip_obj.is_unspecified:
            raise RuntimeError(
                f"CRITICAL STAGING CONFIGURATION ERROR: Private/loopback IP forbidden for {label} in staging."
            )
    except ValueError:
        pass
    return f"https://{host}"


def validate_staging_public_frontend_url() -> str:
    """Validates mandatory staging PUBLIC_FRONTEND_URL on startup and share URL generation."""
    env_val = os.getenv("APP_ENV", os.getenv("ENV", "development")).strip().lower()
    raw_pub = str(os.getenv("PUBLIC_FRONTEND_URL") or "").strip()
    if env_val in ("staging", "stage"):
        return _validate_staging_origin_candidate(raw_pub, label="PUBLIC_FRONTEND_URL")
    return raw_pub.rstrip("/")


def _resolve_public_web_origin(request: Request) -> str:
    """
    Resolves the canonical web frontend origin for shareable URLs.
    In staging mode, strictly requires a validated staging PUBLIC_FRONTEND_URL and
    never falls back to production https://yatra-ai.pages.dev.
    """
    env_val = os.getenv("APP_ENV", os.getenv("ENV", "development")).strip().lower()
    if env_val in ("staging", "stage"):
        try:
            validated_pub = validate_staging_public_frontend_url()
        except RuntimeError as exc:
            raise HTTPException(status_code=500, detail=str(exc))
        origin = str(request.headers.get("Origin") or "").strip()
        if origin and origin.lower() != "null":
            try:
                cand_origin = _validate_staging_origin_candidate(origin, label="Origin")
                allowed_set = {validated_pub}
                for item in str(os.getenv("CORS_ALLOWED_ORIGINS") or "").split(","):
                    raw_item = item.strip()
                    if raw_item:
                        try:
                            allowed_set.add(_validate_staging_origin_candidate(raw_item, label="CORS_ALLOWED_ORIGINS"))
                        except RuntimeError:
                            continue
                if cand_origin in allowed_set:
                    return cand_origin
            except RuntimeError:
                pass
        return validated_pub

    origin = str(request.headers.get("Origin") or "").strip()
    if origin and origin.lower() != "null" and (origin.startswith("https://") or origin.startswith("http://")):
        return origin.rstrip("/")

    pub_url = str(os.getenv("PUBLIC_FRONTEND_URL") or "").strip()
    if pub_url and (pub_url.startswith("https://") or pub_url.startswith("http://")):
        return pub_url.rstrip("/")

    raw_cors = str(os.getenv("CORS_ALLOWED_ORIGINS") or "").strip()
    for item in raw_cors.split(","):
        cand = item.strip().rstrip("/")
        if cand and "*" not in cand and (cand.startswith("https://") or cand.startswith("http://")):
            return cand

    base_str = str(request.base_url).rstrip("/")
    if env_val in ("development", "dev", "local", "test") and (
        "127.0.0.1" in base_str or "localhost" in base_str
    ):
        return "http://127.0.0.1:5173"

    return f"https://{PRODUCTION_FRONTEND_HOST}"


class UpdateMemberRoleRequest(BaseModel):
    role: str = Field(..., min_length=1, max_length=32, description="Updated collaborator role: VIEWER or EDITOR")


class AcceptInviteBody(BaseModel):
    token: str = Field(..., min_length=1, max_length=512, description="Invitation token")


class GuestItineraryGenerateRequest(BaseModel):
    title: Optional[str] = Field(default=None, max_length=200)
    destination: str = Field(default="Shri Mata Vaishno Devi Shrine", min_length=1, max_length=200)
    origin: str = Field(default="New Delhi", min_length=1, max_length=200)
    start_date: Optional[str] = Field(default=None, max_length=32)
    duration_days: int = Field(default=4, ge=1, le=30)
    travellers_count: int = Field(default=2, ge=1, le=50)
    budget: Optional[float] = Field(default=None, ge=0, le=100_000_000)
    pace: str = Field(default="balanced", min_length=1, max_length=32)
    travel_style: Optional[str] = Field(default=None, max_length=64)
    mode: str = Field(default="train", min_length=1, max_length=32)
    category: str = Field(default="Normal Darshan", min_length=1, max_length=64)
    preferences: Optional[Dict[str, Any]] = Field(default=None)
    sightseeing_places: Optional[list] = Field(default=None, max_length=100)
    instruction: Optional[str] = Field(default=None, max_length=4000)
    use_ai: bool = Field(default=False)
    session_id: Optional[str] = Field(default=None, max_length=128)


def _itinerary_edit_uses_groq(payload: ItineraryEditRequest) -> bool:
    op = str(payload.operation or "").strip().lower()
    return op == "regenerate_day" and bool(payload.use_ai) and payload.ai_response is None


class GuestItineraryEditRequest(ItineraryEditRequest):
    itinerary: Any = Field(..., description="Session-scoped guest itinerary payload")
    destination: Optional[str] = Field(default=None, max_length=200)
    origin: Optional[str] = Field(default=None, max_length=200)
    session_id: Optional[str] = Field(default=None, max_length=128)


class AuthenticatedItineraryGenerateRequest(GuestItineraryGenerateRequest):
    save: bool = Field(default=True, description="Whether to persist the generated itinerary to the user's account")
    source_key: Optional[str] = Field(default=None, max_length=128)


def _raise_collab_http_error(exc: Exception):
    if isinstance(exc, ItineraryConflictError):
        raise HTTPException(
            status_code=409,
            detail={"message": str(exc), "current_revision": exc.current_revision},
        )
    if isinstance(exc, CollabServiceError):
        raise HTTPException(status_code=exc.status_code, detail=str(exc))
    if isinstance(exc, ItineraryEditValidationError):
        raise HTTPException(status_code=exc.status_code, detail={"message": str(exc), **exc.details})
    raise exc


@router.post("/guest/generate")
def generate_guest_itinerary(payload: GuestItineraryGenerateRequest, request: Request = None):
    """
    Guest-accessible stateless itinerary generation.
    Does NOT require login and performs zero database writes.
    """
    if request is not None:
        from backend.routes.auth import verify_csrf_protection
        verify_csrf_protection(request)
    if payload.use_ai:
        from agents.auth_service import auth_service
        hdr_sid = request.headers.get("X-Guest-Session-Id") if request and hasattr(request, "headers") else None
        guest_sid = (hdr_sid.strip() if isinstance(hdr_sid, str) and hdr_sid.strip() else None) or payload.session_id
        auth_service.verify_http_ai_disclosure_consent(request, user=None, session_id=guest_sid, groq_will_run=True)
    try:
        generated = generate_guest_itinerary_payload(payload.model_dump(exclude_none=True, exclude={"use_ai", "session_id"}))
        return {
            "status": "success",
            "is_guest": True,
            "itinerary": generated,
        }
    except (CollabServiceError, ItineraryEditValidationError) as exc:
        _raise_collab_http_error(exc)


@router.post("/generate")
def generate_authenticated_itinerary(payload: AuthenticatedItineraryGenerateRequest, request: Request):
    """
    Authenticated itinerary generation using the exact same shared generation pipeline
    as guest itineraries, optionally persisting the full detailed itinerary to the user's account.
    """
    user = require_authenticated_user(request)
    if payload.use_ai:
        from agents.auth_service import auth_service
        auth_service.verify_http_ai_disclosure_consent(request, user=user, groq_will_run=True)
    try:
        spec = payload.model_dump(exclude_none=True, exclude={"save", "source_key", "use_ai", "session_id"})
        generated = generate_structured_itinerary_payload(spec)
        if payload.save:
            saved = itinerary_collab_service.upsert_itinerary(
                user_id=user["user_id"],
                title=generated.get("title") or payload.title or "Vaishno Devi Yatra Itinerary",
                itinerary_data=generated,
                source_key=payload.source_key,
            )
            return {
                "status": "success",
                "is_guest": False,
                "saved": True,
                "itinerary": saved,
                "generated_data": generated,
            }
        return {
            "status": "success",
            "is_guest": False,
            "saved": False,
            "itinerary": generated,
        }
    except (CollabServiceError, ItineraryEditValidationError) as exc:
        _raise_collab_http_error(exc)


@router.post("/guest/edit/preview")
def preview_guest_itinerary_edit(payload: GuestItineraryEditRequest, request: Request = None):
    """
    Guest-accessible stateless Before/After edit & regeneration preview.
    Does NOT require login and performs zero database writes.
    """
    if request is not None:
        from backend.routes.auth import verify_csrf_protection
        verify_csrf_protection(request)
    if _itinerary_edit_uses_groq(payload):
        from agents.auth_service import auth_service
        hdr_sid = request.headers.get("X-Guest-Session-Id") if request and hasattr(request, "headers") else None
        guest_sid = (hdr_sid.strip() if isinstance(hdr_sid, str) and hdr_sid.strip() else None) or payload.session_id
        auth_service.verify_http_ai_disclosure_consent(request, user=None, session_id=guest_sid, groq_will_run=True)
    try:
        preview = preview_itinerary_edit(
            payload.itinerary,
            payload.model_dump(exclude_none=True, exclude={"itinerary", "session_id"}),
        )
        return {
            "status": "success",
            "is_guest": True,
            "preview": preview,
        }
    except (CollabServiceError, ItineraryEditValidationError) as exc:
        _raise_collab_http_error(exc)


@router.get("")
def list_itineraries(request: Request):
    user = require_authenticated_user(request)
    items = itinerary_collab_service.list_itineraries_for_user(user["user_id"])
    return {
        "status": "success",
        "count": len(items),
        "itineraries": items,
    }


@router.post("")
def create_or_upsert_itinerary(payload: UpsertItineraryPayload, request: Request):
    user = require_authenticated_user(request)
    try:
        saved = itinerary_collab_service.upsert_itinerary(
            user_id=user["user_id"],
            title=payload.title,
            itinerary_data=payload.itinerary,
            itinerary_id=payload.itinerary_id,
            source_key=payload.source_key,
            expected_revision=payload.expected_revision,
        )
        return {
            "status": "success",
            "message": "Itinerary saved.",
            "itinerary": saved,
        }
    except (CollabServiceError, ItineraryEditValidationError) as exc:
        _raise_collab_http_error(exc)


@router.get("/shared/{token}")
def get_public_shared_itinerary(token: str):
    """
    Public read-only itinerary resolver for shareable web links (/shared/{token}).
    Requires no authentication or Android app installation; enforces expiry, revocation,
    token type separation, and strict privacy sanitization.
    """
    from fastapi.responses import JSONResponse
    try:
        item = itinerary_collab_service.get_public_shared_itinerary(token)
        return JSONResponse(
            content={"status": "success", "itinerary": item},
            headers={"Cache-Control": "no-store, max-age=0"},
        )
    except (CollabServiceError, ItineraryEditValidationError) as exc:
        _raise_collab_http_error(exc)


@router.get("/{itinerary_id}")
def get_itinerary_detail(itinerary_id: str, request: Request):
    user = require_authenticated_user(request)
    try:
        item = itinerary_collab_service.get_itinerary_for_user(user["user_id"], itinerary_id)
        return {
            "status": "success",
            "itinerary": item,
        }
    except (CollabServiceError, ItineraryEditValidationError) as exc:
        _raise_collab_http_error(exc)


@router.delete("/{itinerary_id}")
def delete_itinerary(itinerary_id: str, request: Request):
    user = require_authenticated_user(request)
    clean_id = validate_resource_id(itinerary_id, "itinerary")
    try:
        deleted = itinerary_collab_service.delete_itinerary(user["user_id"], clean_id)
        if not deleted:
            raise HTTPException(status_code=404, detail="Itinerary not found.")
        return {
            "status": "success",
            "message": "Itinerary deleted.",
            "itinerary_id": clean_id,
        }
    except (CollabServiceError, ItineraryEditValidationError) as exc:
        _raise_collab_http_error(exc)


@router.post("/{itinerary_id}/edit/preview")
def preview_itinerary_change(itinerary_id: str, payload: ItineraryEditRequest, request: Request):
    user = require_authenticated_user(request)
    if _itinerary_edit_uses_groq(payload):
        from agents.auth_service import auth_service
        auth_service.verify_http_ai_disclosure_consent(request, user=user, groq_will_run=True)
    try:
        preview = itinerary_collab_service.preview_edit(
            user_id=user["user_id"],
            itinerary_id=itinerary_id,
            edit_payload=payload.model_dump(exclude_none=True),
        )
        return {
            "status": "success",
            "preview": preview,
        }
    except (CollabServiceError, ItineraryEditValidationError) as exc:
        _raise_collab_http_error(exc)


@router.post("/{itinerary_id}/edit/apply")
def apply_itinerary_change(itinerary_id: str, payload: ItineraryEditRequest, request: Request):
    user = require_authenticated_user(request)
    if _itinerary_edit_uses_groq(payload):
        from agents.auth_service import auth_service
        auth_service.verify_http_ai_disclosure_consent(request, user=user, groq_will_run=True)
    try:
        updated = itinerary_collab_service.apply_edit(
            user_id=user["user_id"],
            itinerary_id=itinerary_id,
            edit_payload=payload.model_dump(exclude_none=True),
            expected_revision=payload.expected_revision,
        )
        return {
            "status": "success",
            "message": "Itinerary updated cleanly.",
            "itinerary": updated,
        }
    except (CollabServiceError, ItineraryEditValidationError) as exc:
        _raise_collab_http_error(exc)


@router.post("/{itinerary_id}/edit/undo")
def undo_itinerary_change(itinerary_id: str, request: Request, payload: Optional[UndoEditRequest] = None):
    user = require_authenticated_user(request)
    try:
        reverted = itinerary_collab_service.undo_last_edit(
            user_id=user["user_id"],
            itinerary_id=itinerary_id,
            expected_revision=payload.expected_revision if payload else None,
        )
        return {
            "status": "success",
            "message": "Reverted to previous revision.",
            "itinerary": reverted,
        }
    except (CollabServiceError, ItineraryEditValidationError) as exc:
        _raise_collab_http_error(exc)


@router.post("/{itinerary_id}/shares")
def create_share_invite(itinerary_id: str, payload: CreateInviteRequest, request: Request):
    user = require_authenticated_user(request)
    try:
        invite = itinerary_collab_service.create_invite(
            owner_user_id=user["user_id"],
            itinerary_id=itinerary_id,
            role=payload.role,
            expires_in_hours=payload.expires_in_hours,
            access_mode=payload.access_mode,
        )
        origin = _resolve_public_web_origin(request)
        if invite.get("access_mode") == "PUBLIC_READ":
            share_url = f"{origin}/shared/{invite['invite_token']}"
            invite["share_url"] = share_url
            invite["invite_url"] = share_url
        else:
            invite["invite_url"] = f"{origin}/?invite={invite['invite_token']}"
        return {
            "status": "success",
            "share": invite,
        }
    except (CollabServiceError, ItineraryEditValidationError) as exc:
        _raise_collab_http_error(exc)


@router.get("/{itinerary_id}/shares")
def list_share_access(itinerary_id: str, request: Request):
    user = require_authenticated_user(request)
    try:
        shares = itinerary_collab_service.list_shares(user["user_id"], itinerary_id)
        return {
            "status": "success",
            **shares,
        }
    except (CollabServiceError, ItineraryEditValidationError) as exc:
        _raise_collab_http_error(exc)


@router.patch("/{itinerary_id}/shares/members/{member_user_id}")
def update_share_member_role(
    itinerary_id: str,
    member_user_id: str,
    payload: UpdateMemberRoleRequest,
    request: Request,
):
    user = require_authenticated_user(request)
    try:
        updated = itinerary_collab_service.update_member_role(
            owner_user_id=user["user_id"],
            itinerary_id=itinerary_id,
            target_user_id=member_user_id,
            new_role=payload.role,
        )
        return {
            "status": "success",
            "member": updated,
        }
    except (CollabServiceError, ItineraryEditValidationError) as exc:
        _raise_collab_http_error(exc)


@router.delete("/{itinerary_id}/shares/members/{member_user_id}")
def revoke_share_member(itinerary_id: str, member_user_id: str, request: Request):
    user = require_authenticated_user(request)
    try:
        ok = itinerary_collab_service.revoke_member(
            owner_user_id=user["user_id"],
            itinerary_id=itinerary_id,
            target_user_id=member_user_id,
        )
        if not ok:
            raise HTTPException(status_code=404, detail="Collaborator membership not found.")
        return {
            "status": "success",
            "message": "Collaborator access revoked.",
        }
    except (CollabServiceError, ItineraryEditValidationError) as exc:
        _raise_collab_http_error(exc)


@router.delete("/{itinerary_id}/shares/invites/{invite_id}")
def revoke_share_invite(itinerary_id: str, invite_id: str, request: Request):
    user = require_authenticated_user(request)
    try:
        ok = itinerary_collab_service.revoke_invite(
            owner_user_id=user["user_id"],
            itinerary_id=itinerary_id,
            invite_id=invite_id,
        )
        if not ok:
            raise HTTPException(status_code=404, detail="Invitation not found.")
        return {
            "status": "success",
            "message": "Invitation link revoked.",
        }
    except (CollabServiceError, ItineraryEditValidationError) as exc:
        _raise_collab_http_error(exc)


@router.post("/invites/{token}/accept")
def accept_share_invite_path(token: str, request: Request):
    user = require_authenticated_user(request)
    try:
        item = itinerary_collab_service.accept_invite(user["user_id"], token)
        return {
            "status": "success",
            "message": "Shared itinerary access granted.",
            "itinerary": item,
        }
    except (CollabServiceError, ItineraryEditValidationError) as exc:
        _raise_collab_http_error(exc)


@router.post("/invites/accept")
def accept_share_invite_body(payload: AcceptInviteBody, request: Request):
    user = require_authenticated_user(request)
    try:
        item = itinerary_collab_service.accept_invite(user["user_id"], payload.token)
        return {
            "status": "success",
            "message": "Shared itinerary access granted.",
            "itinerary": item,
        }
    except (CollabServiceError, ItineraryEditValidationError) as exc:
        _raise_collab_http_error(exc)


import logging
from datetime import datetime, timezone
from typing import Any
from fastapi import APIRouter, Request, HTTPException, Response
from pydantic import BaseModel, Field

import agents.coordinator as coordinator
import agents.session_store as session_store
from agents.auth_service import auth_service
from agents.itinerary_agent import validate_duration, validate_pax
from backend.routes.auth import extract_session_token, is_dev_test_mode_enabled, verify_csrf_protection


def _is_test_harness_bypass_allowed(
    http_request: Request = None,
    *,
    session_id: str = "",
    user_name: str = "",
    booking_id: str = "",
) -> bool:
    """
    Permits automated local/dev test harness shortcuts ONLY when dev test mode is enabled.
    In production (`APP_ENV` / `ENV` == 'production'/'prod'/'live' or `ENABLE_DEV_TEST_ENDPOINTS=false`),
    client-supplied test prefixes, headers, and Host values can NEVER bypass authentication.
    """
    if not is_dev_test_mode_enabled():
        return False

    sid = str(session_id or "")
    uname = str(user_name or "").lower()
    bid = str(booking_id or "")
    headers = http_request.headers if http_request is not None else {}

    return (
        sid.startswith("test-")
        or sid.startswith("test_")
        or uname.startswith("test-")
        or bid.startswith("test-")
        or bid.startswith("VD-TEST")
        or headers.get("X-Test-Harness") == "true"
        or headers.get("host") == "testserver"
    )
from utils.logger import log_event
from utils.masking import mask_name, mask_otp, mask_sensitive_data
from utils.pdf_generator import generate_pdf_pass_bytes


def _authorize_workflow_caller(
    session_id: str,
    http_request: Request = None,
    *,
    session_rec: dict | None = None,
    user_name: str = "",
    allow_guest_capability: bool = True,
    require_auth_when_prod_unowned: bool = False,
) -> tuple[dict | None, bool, bool]:
    """
    Centralizes authentication, CSRF, ownership, and guest-capability checks
    across booking authorization and RPA workflow routes.
    Returns (authenticated_user, guest_capability_valid, is_test_session).
    Raises HTTPException(401/403) when unauthorized.
    """
    if http_request is not None and http_request.method in ("POST", "PUT", "PATCH", "DELETE"):
        verify_csrf_protection(http_request)

    user = None
    if http_request is not None:
        token = extract_session_token(http_request)
        if token:
            user = auth_service.get_user_by_session_token(token)

    rec = session_rec if session_rec is not None else (session_store.get_session(session_id) if session_id else None)
    session_user_id = rec.get("user_id") if rec else None

    if session_user_id:
        if not user:
            raise HTTPException(
                status_code=401,
                detail="Authentication required to access this session workflow. Please sign in.",
            )
        if user.get("user_id") != session_user_id:
            log_event(
                logger,
                logging.WARNING,
                "API_WORKFLOW_CROSS_USER_BLOCK",
                f"User {user.get('user_id')} attempted to access workflow/session owned by {session_user_id}",
                error_category="SECURITY_VIOLATION",
                details={"session_id": session_id, "caller_user_id": user.get("user_id")},
            )
            raise HTTPException(
                status_code=403,
                detail="Access denied: workflow belongs to another user.",
            )
        return user, False, False

    conv_header = (
        http_request.headers.get("X-Guest-Conversation-Token")
        if http_request is not None
        else None
    )
    guest_header = (
        http_request.headers.get("X-Guest-Session-Token")
        if http_request is not None
        else None
    )
    capability_token = (
        conv_header.strip()
        if isinstance(conv_header, str) and conv_header.strip()
        else (guest_header.strip() if isinstance(guest_header, str) and guest_header.strip() else None)
    )
    guest_ok = bool(
        allow_guest_capability
        and session_id
        and capability_token
        and session_store.verify_guest_session_token(session_id, capability_token)
    )
    is_test_session = _is_test_harness_bypass_allowed(
        http_request,
        session_id=session_id,
        user_name=user_name,
    )

    if user:
        return user, guest_ok, is_test_session

    if guest_ok:
        return None, True, is_test_session

    if is_test_session and not require_auth_when_prod_unowned:
        return None, False, True

    raise HTTPException(
        status_code=401,
        detail="Authentication or valid guest session authorization required.",
    )

logger = logging.getLogger(__name__)

router = APIRouter(
    prefix="/api/yatra",
    tags=["Yatra"],
)


class YatraRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=16000)
    session_id: str | None = Field(default=None, max_length=256)
    current_request: dict | None = None
    current_itinerary: list | None = Field(default=None, max_length=60)
    last_itinerary_context: dict | None = None
    pending_options: list | None = Field(default=None, max_length=100)


class HotelRequest(BaseModel):
    check_in_date: str = Field(..., min_length=1, max_length=64)
    category: str | None = Field(default=None, max_length=64)
    min_rooms: int = Field(default=1, ge=1, le=50)


@router.post("/")
def yatra(request: YatraRequest, http_request: Request = None):
    if http_request is not None:
        verify_csrf_protection(http_request)
    from backend.main import finalize_chat_session_access, verify_chat_session_access

    current_user = verify_chat_session_access(request.session_id, http_request)
    auth_service.verify_http_ai_disclosure_consent(
        http_request,
        user=current_user,
        session_id=request.session_id,
    )
    calling_user_id = current_user.get("user_id") if current_user else None

    result = coordinator.route_message(
        user_text=request.message,
        session_id=request.session_id,
        current_request=request.current_request,
        current_itinerary=request.current_itinerary,
        last_itinerary_context=request.last_itinerary_context,
        pending_options=request.pending_options,
        user_id=calling_user_id,
    )
    finalize_chat_session_access(
        result,
        requested_session_id=request.session_id,
        current_user=current_user,
    )
    return result


@router.post("/accommodation")
def accommodation(request: HotelRequest, http_request: Request = None):
    if http_request is not None:
        verify_csrf_protection(http_request)
    try:
        from services.accommodation_catalog import get_catalog_load_error
        load_err = get_catalog_load_error()
        if load_err:
            return {
                "status": "catalog_unavailable",
                "catalog_status": "CATALOG_UNAVAILABLE",
                "check_in_date": request.check_in_date,
                "category": request.category,
                "hotels": [],
                "count": 0,
                "error": load_err,
            }
    except Exception:
        pass

    hotels = coordinator.get_hotel_options(
        check_in_date=request.check_in_date,
        category=request.category,
    )

    if not hotels:
        return {
            "status": "no_matching_properties",
            "catalog_status": "NO_MATCHING_PROPERTIES",
            "check_in_date": request.check_in_date,
            "category": request.category,
            "hotels": [],
            "count": 0,
        }

    for h in hotels:
        if "room_requirement_status" not in h:
            h["room_requirement_status"] = "UNVERIFIED"

    return {
        "status": "success",
        "catalog_status": "CATALOG_SUCCESS",
        "check_in_date": request.check_in_date,
        "category": request.category,
        "hotels": hotels,
        "count": len(hotels),
    }
class SightseeingRequest(BaseModel):
    category: str | None = Field(default=None, max_length=64)


@router.post("/sightseeing")
def sightseeing(request: SightseeingRequest, http_request: Request = None):
    if http_request is not None:
        verify_csrf_protection(http_request)
    places = coordinator.get_sightseeing_places(
        category=request.category
    )

    return {
        "status": "success",
        "category": request.category,
        "places": places,
        "count": len(places),
    }
class ItineraryRequest(BaseModel):
    option: dict | None = None
    hotel: dict | None = None
    hotel_nights: int = Field(default=0, ge=0, le=60)
    sightseeing_places: list[str] = Field(default=[], max_length=100)
    request: dict | None = None
    duration_days: Any = None
    pax: Any = None


@router.post("/itinerary")
def itinerary(request: ItineraryRequest, http_request: Request = None):
    if http_request is not None:
        verify_csrf_protection(http_request)
    opt = request.option or {}
    req = dict(request.request or {})
    if request.duration_days is not None and "duration_days" not in req:
        req["duration_days"] = request.duration_days
    if request.pax is not None and "pax" not in req:
        req["pax"] = request.pax
    try:
        days = coordinator.build_final_itinerary(
            option=opt,
            hotel=request.hotel,
            hotel_nights=request.hotel_nights,
            sightseeing_places=request.sightseeing_places,
            request=req,
        )
    except ValueError as val_err:
        raise HTTPException(status_code=400, detail=str(val_err))

    infeasible = getattr(days, "infeasible_places", [])
    feasible = getattr(days, "feasible_places", [])

    return {
        "status": "success",
        "itinerary": days,
        "days": len(days),
        "infeasible_places": infeasible,
        "feasible_places": feasible,
    }
from datetime import datetime
import agents.session_store as session_store

class ConfirmBookingRequest(BaseModel):
    option: dict
    pax: Any = None
    user_name: str = Field(..., min_length=1, max_length=200)
    hotel: dict | None = None
    hotel_nights: int = Field(default=0, ge=0, le=60)
    sightseeing_places: list[str] = Field(default=[], max_length=100)
    human_authorized: bool = False
    session_id: str | None = Field(default=None, max_length=256)
    plan_version: int | None = Field(default=None, ge=1, le=1_000_000)
    pilgrims: list[dict] | None = Field(default=None, max_length=50)
    primary_contact: dict | None = None
    hotel_selected: bool | None = None
    transport_selected: bool | None = None
    own_vehicle: bool | None = None
    start_date: str | None = Field(default=None, max_length=32)
    return_date: str | None = Field(default=None, max_length=32)
    duration: int | None = Field(default=None, ge=1, le=60)
    budget: float | None = Field(default=None, ge=0.0, le=100_000_000.0)
    origin: str | None = Field(default=None, max_length=200)
    destination: str | None = Field(default=None, max_length=200)
    ascent_mode: str | None = Field(default=None, max_length=64)
    itemized: dict | None = None
    accessibility_needs: list[str] | None = Field(default=None, max_length=30)
    minor_guardian_acknowledged: bool | None = None


class AuthorizePlanRequest(BaseModel):
    session_id: str = Field(..., min_length=1, max_length=128)
    plan_version: int = Field(..., ge=1, le=1_000_000)
    user_confirmation: str = Field(default="Confirm booking", min_length=1, max_length=200)


@router.post("/authorize")
def authorize_plan(request: AuthorizePlanRequest, http_request: Request = None):
    """Explicitly records human authorization on the server-side session state for a specific plan revision."""
    if not request.session_id:
        return {
            "status": "authorization_required",
            "message": "Missing session ID. Server-side authorization requires an active session."
        }

    session = session_store.get_session(request.session_id)
    if not session:
        return {
            "status": "authorization_required",
            "message": "Session not found or expired. Authorization failed closed."
        }

    caller_user, _, _ = _authorize_workflow_caller(
        request.session_id,
        http_request,
        session_rec=session,
        allow_guest_capability=True,
    )

    lock = session_store.get_session_lock(request.session_id)
    with lock:
        fresh_session = session_store.get_session(request.session_id)
        if not fresh_session:
            return {
                "status": "authorization_required",
                "message": "Session not found or expired. Authorization failed closed."
            }
        state = fresh_session.get("state", {})
        curr_version = state.get("plan_version", 1)

        if request.plan_version > curr_version:
            curr_version = request.plan_version
            session_store.update_session(
                session_id=request.session_id,
                updates={
                    "plan_version": curr_version,
                    "authorized_plan_version": None,
                    "authorization": {
                        "pending": False,
                        "granted": False,
                    }
                }
            )
        elif request.plan_version < curr_version:
            return {
                "status": "authorization_required",
                "message": f"Plan version mismatch. Current plan is Revision #{curr_version}. Cannot authorize outdated Revision #{request.plan_version}."
            }

        now_iso = datetime.now().isoformat()
        session_store.update_session(
            session_id=request.session_id,
            updates={
                "authorized_plan_version": curr_version,
                "authorization": {
                    "pending": False,
                    "granted": True,
                    "plan_version": curr_version,
                    "authorized_for_version": curr_version,
                    "authorized_at": now_iso,
                    "authorized_by_user_id": caller_user.get("user_id") if caller_user else None,
                    "revoked_reason": None,
                    "confirmed_via": "explicit_user_authorization",
                }
            },
            status="AUTHORIZED_PENDING_EXECUTION"
        )

        return {
            "status": "success",
            "plan_version": curr_version,
            "message": f"Server-side authorization recorded for Revision #{curr_version}."
        }


@router.post("/confirm")
def confirm_booking(request: ConfirmBookingRequest, http_request: Request = None):
    # 0. Strict pax validation
    if request.pax is not None:
        try:
            validated_pax = validate_pax(request.pax, allow_none=False)
        except ValueError as ve:
            raise HTTPException(status_code=400, detail=str(ve))
    else:
        validated_pax = 1

    # 0b. Strict individual pilgrim details & minor/guardian eligibility validation
    from agents.privacy_service import validate_booking_pilgrims_eligibility
    try:
        age_check = validate_booking_pilgrims_eligibility(
            request.pilgrims,
            minor_guardian_acknowledged=request.minor_guardian_acknowledged,
            require_pilgrims=True,
            expected_pax_count=validated_pax,
        )
        request.pilgrims = age_check["sanitized_pilgrims"]
    except PermissionError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    # 1. Require session_id - cannot bypass authorization by omitting session_id
    if not request.session_id:
        return {
            "status": "authorization_required",
            "message": "Missing session ID. Booking confirmation requires an active session with recorded authorization."
        }

    # 2. Require valid existing session
    session = session_store.get_session(request.session_id)
    if not session:
        return {
            "status": "authorization_required",
            "message": "Session not found or expired. Booking failed closed."
        }

    # 3. Thread-safe lock per session
    lock = session_store.get_session_lock(request.session_id)
    with lock:
        fresh_session = session_store.get_session(request.session_id)
        if not fresh_session:
            return {
                "status": "authorization_required",
                "message": "Session not found or expired. Booking failed closed."
            }
        state = fresh_session.get("state", {})
        curr_version = state.get("plan_version", 1)

        # 4. Plan version match check
        if request.plan_version is not None and request.plan_version != curr_version:
            return {
                "status": "authorization_required",
                "message": f"Plan has been updated to Revision #{curr_version}. Authorization for Revision #{request.plan_version} is no longer valid."
            }

        # 5. Check if already confirmed for this revision (Idempotency / Duplicate Prevention)
        existing_bid = state.get("rpa_execution", {}).get("booking_id")
        if existing_bid and state.get("authorized_plan_version") == curr_version and state.get("authorization", {}).get("granted"):
            return {
                "status": "success",
                "booking_id": existing_bid,
                "plan_version": curr_version,
                "message": "Booking already confirmed for this plan revision. No duplicate created.",
                "duplicate_prevented": True,
            }

        # 6. Server-side authorization check:
        # Client-provided human_authorized: true is NOT sufficient!
        auth = state.get("authorization", {})
        server_authorized = bool(auth.get("granted")) and (state.get("authorized_plan_version") == curr_version)
        if not server_authorized or not request.human_authorized:
            return {
                "status": "authorization_required",
                "message": f"Server-side human authorization has not been granted for Revision #{curr_version}. An API flag cannot authorize a booking."
            }

        # 6b. Compulsory Authentication & Ownership Check (Part 2 & Part 3)
        user, guest_ok, is_test_session = _authorize_workflow_caller(
            request.session_id,
            http_request,
            session_rec=fresh_session,
            user_name=request.user_name,
            allow_guest_capability=False,
        )
        effective_user_id = user["user_id"] if user else None

        if not effective_user_id and not is_test_session:
            raise HTTPException(
                status_code=401,
                detail="Authentication required before confirming Yatra booking. Please sign in.",
            )

        # 7. Execute booking
        booking_id, blessing = coordinator.confirm_booking(
            option=request.option,
            pax=validated_pax,
            user_name=request.user_name,
            hotel=request.hotel if request.hotel_selected is not False else None,
            hotel_nights=request.hotel_nights if request.hotel_selected is not False else 0,
            sightseeing_places=request.sightseeing_places,
            pilgrims=request.pilgrims,
            primary_contact=request.primary_contact,
            hotel_selected=request.hotel_selected,
            transport_selected=request.transport_selected,
            own_vehicle=request.own_vehicle,
        )

        booking_history = list(state.get("booking_history") or [])
        booking_history.append({
            "booking_id": booking_id,
            "plan_version": curr_version,
            "status": "CONFIRMED",
            "authorized_at": datetime.now().isoformat(),
        })

        # Link confirmed booking to authenticated user if signed in
        user = None
        if http_request is not None:
            token = extract_session_token(http_request)
            if token:
                user = auth_service.get_user_by_session_token(token)

        user_id = user["user_id"] if user else fresh_session.get("user_id")
        if user_id:
            try:
                auth_service.save_booking(
                    user_id=user_id,
                    booking_data={
                        "booking_id": booking_id,
                        "session_id": request.session_id,
                        "plan_version": curr_version,
                        "user_name": request.user_name,
                        "pax_count": validated_pax,
                        "slot_date": (request.option.get("slot") or {}).get("slot_date") or request.option.get("slot_date") or request.start_date or datetime.now().date().isoformat(),
                        "category": (request.option.get("slot") or {}).get("category") or request.option.get("category") or "Normal Darshan",
                        "slot_time": (request.option.get("slot") or {}).get("slot_time") or request.option.get("slot_time") or "Morning (06:00)",
                        "transport_mode": "Own Vehicle" if request.own_vehicle else ((request.option.get("transport") or {}).get("mode") or ("Train" if request.transport_selected is not False else "None")),
                        "transport_info": "Personal Vehicle (Drive Yourself)" if request.own_vehicle else str(request.option.get("transport") or "None" if request.transport_selected is False else "Train (Vande Bharat Express)"),
                        "hotel_name": (request.hotel or {}).get("name") if (request.hotel and request.hotel_selected is not False) else None,
                        "total_price": float(request.option.get("total_price") or 0.0),
                        "payment_status": "COMPLETED_SANDBOX",
                        "status": "SIMULATED_ISSUED",
                        "pilgrims": request.pilgrims or [],
                        "primary_contact": request.primary_contact or {"name": request.user_name},
                        "hotel_selected": request.hotel_selected,
                        "transport_selected": request.transport_selected,
                        "own_vehicle": request.own_vehicle,
                        "start_date": request.start_date,
                        "return_date": request.return_date,
                        "duration": request.duration,
                        "origin": request.origin or fresh_session.get("origin") or "",
                        "destination": request.destination or fresh_session.get("destination") or "Katra (Shri Mata Vaishno Devi)",
                        "receipt": {
                            "booking_id": booking_id,
                            "user_name": request.user_name,
                            "pax_count": validated_pax,
                            "origin": request.origin or fresh_session.get("origin") or "",
                            "destination": request.destination or fresh_session.get("destination") or "Katra (Shri Mata Vaishno Devi)",
                            "pilgrims": request.pilgrims or [],
                            "primary_contact": request.primary_contact or {"name": request.user_name},
                            "hotel_selected": request.hotel_selected,
                            "transport_selected": request.transport_selected,
                            "own_vehicle": request.own_vehicle,
                            "start_date": request.start_date,
                            "return_date": request.return_date,
                            "durationDays": request.duration,
                            "ascentMode": {"name": request.ascent_mode} if request.ascent_mode else None,
                            "itemized": request.itemized or {},
                            "slot_date": (request.option.get("slot") or {}).get("slot_date") or request.option.get("slot_date") or request.start_date or datetime.now().date().isoformat(),
                            "category": (request.option.get("slot") or {}).get("category") or request.option.get("category") or "Normal Darshan",
                            "total_price": float(request.option.get("total_price") or 0.0),
                            "confirmed_at": datetime.now(timezone.utc).isoformat(),
                            "portal_label": "LOCAL MOCK PORTAL / DEMO SIMULATION",
                            "title": "Simulated Yatra Itinerary Reference",
                            "pass_type": "Demo Simulation Reference (Not Valid For Entry)",
                            "disclaimer": "NOT AN OFFICIAL SHRINE BOARD BOOKING — DOES NOT GUARANTEE SERVICE OR ENTRY",
                        },
                    },
                )
            except Exception as exc:
                logger.warning("Failed to link confirmed booking %s to user %s: %s", booking_id, user_id, exc)

        session_store.update_session(
            session_id=request.session_id,
            updates={
                "authorized_plan_version": curr_version,
                "authorization": {
                    "pending": False,
                    "granted": True,
                    "plan_version": curr_version,
                    "authorized_for_version": curr_version,
                    "authorized_at": datetime.now().isoformat(),
                    "revoked_reason": None,
                },
                "rpa_execution": {
                    "status": "success",
                    "booking_id": booking_id,
                    "plan_version": curr_version,
                },
                "booking_history": booking_history,
                "user_id": user_id,
            },
            status="BOOKING_CONFIRMED",
            user_id=user_id,
        )

        return {
            "status": "success",
            "booking_id": booking_id,
            "plan_version": curr_version,
            "message": blessing,
        }


class RPARequest(BaseModel):
    user_name: str = Field(..., min_length=1, max_length=200)
    pax_count: int = Field(..., ge=1, le=50)
    transport_text: str = Field(..., min_length=1, max_length=500)
    slot_text: str = Field(..., min_length=1, max_length=500)
    total_price: float = Field(..., ge=0.0, le=10_000_000.0)
    headless: bool = True
    session_id: str | None = Field(default=None, max_length=256)
    plan_version: int | None = Field(default=None, ge=1, le=1_000_000)
    human_authorized: bool = False


@router.post("/rpa")
def run_rpa(request: RPARequest, http_request: Request = None):
    # 1. Require session_id - cannot bypass authorization by omitting session_id
    if not request.session_id:
        return {
            "status": "authorization_required",
            "message": "Missing session ID. Playwright RPA execution requires a valid session with recorded human authorization."
        }

    # 2. Require valid existing session
    session = session_store.get_session(request.session_id)
    if not session:
        return {
            "status": "authorization_required",
            "message": "Session not found or expired. RPA execution failed closed."
        }

    _authorize_workflow_caller(
        request.session_id,
        http_request,
        session_rec=session,
        user_name=request.user_name,
        allow_guest_capability=True,
    )

    # 3. Thread-safe lock per session
    lock = session_store.get_session_lock(request.session_id)
    with lock:
        fresh_session = session_store.get_session(request.session_id)
        if not fresh_session:
            return {
                "status": "authorization_required",
                "message": "Session not found or expired. RPA execution failed closed."
            }
        state = fresh_session.get("state", {})
        curr_version = state.get("plan_version", 1)

        # 4. Plan version match check
        if request.plan_version is not None and request.plan_version != curr_version:
            return {
                "status": "authorization_required",
                "message": f"Plan has been updated to Revision #{curr_version}. Authorization for Revision #{request.plan_version} is no longer valid."
            }

        # 5. Duplicate RPA execution check (Idempotency)
        existing_bid = state.get("rpa_execution", {}).get("booking_id")
        if existing_bid and state.get("authorized_plan_version") == curr_version and state.get("authorization", {}).get("granted"):
            return {
                "status": "success",
                "rpa": state.get("rpa_execution"),
                "plan_version": curr_version,
                "message": "Playwright RPA already executed for this plan revision. No duplicate execution performed.",
                "duplicate_prevented": True,
            }

        # 6. Server-side authorization check:
        auth = state.get("authorization", {})
        server_authorized = bool(auth.get("granted")) and (state.get("authorized_plan_version") == curr_version)
        if not server_authorized:
            return {
                "status": "authorization_required",
                "message": f"Server-side human authorization has not been granted for Revision #{curr_version}. Playwright RPA execution blocked."
            }

        # 7. Execute Playwright RPA demo
        result = coordinator.execute_rpa_demo(
            user_name=request.user_name,
            pax_count=request.pax_count,
            transport_text=request.transport_text,
            slot_text=request.slot_text,
            total_price=request.total_price,
            headless=request.headless,
        )

        rpa_info = dict(result)
        rpa_info["plan_version"] = curr_version

        session_store.update_session(
            session_id=request.session_id,
            updates={
                "rpa_execution": rpa_info,
            },
            status="RPA_EXECUTED",
        )

        return {
            "status": "success",
            "plan_version": curr_version,
            "rpa": rpa_info,
        }


class RPAAvailabilityRequest(BaseModel):
    date: str | None = Field(default_factory=lambda: datetime.now().date().isoformat(), max_length=32)
    category: str | None = Field(default=None, max_length=64)
    headless: bool = True
    max_attempts: int = Field(default=3, ge=1, le=10)


@router.post("/rpa/availability")
def check_rpa_availability(request: RPAAvailabilityRequest, http_request: Request = None):
    if http_request is not None:
        verify_csrf_protection(http_request)
    """
    Week 5 & 6 RPA Task: Automated Darshan Slot Availability Checking & Data Extraction with Error Handling.
    Navigates the local mock portal availability calendar using Playwright, validates DOM state,
    retries transient failures with backoff, and extracts structured slot data (status, seats, session, price).
    Triggers safe pause-and-handover if structural page changes or data integrity issues occur.
    Read-only audit: does NOT confirm bookings, mutate sessions, or bypass human authorization.
    """
    log_event(
        logging.INFO,
        "api.yatra",
        "API_RPA_AVAILABILITY",
        f"RPA availability check requested for date={request.date}, category={request.category}",
        details={"date": request.date, "category": request.category, "headless": request.headless}
    )
    result = coordinator.check_slot_availability_rpa(
        requested_date=request.date,
        category=request.category,
        headless=request.headless,
        max_attempts=request.max_attempts,
    )
    return result


# ==============================================================================
# WEEK 8: USER-CONTROLLED WORKFLOW & HUMAN-IN-THE-LOOP ENDPOINTS
# ==============================================================================

class StartWorkflowRequest(BaseModel):
    session_id: str = Field(..., min_length=1, max_length=128)
    user_name: str = Field(default="Guest-Pilgrim", min_length=1, max_length=200)
    pax_count: int = Field(default=1, ge=1, le=50)
    transport_text: str = Field(default="Train (Vande Bharat Express)", min_length=1, max_length=500)
    slot_text: str = Field(default="Morning Aarti & Darshan (06:00)", min_length=1, max_length=500)
    total_price: float = Field(default=0.0, ge=0.0, le=10_000_000.0)
    checkpoint_mode: str | None = Field(default=None, max_length=32)  # "OTP" or "CAPTCHA"
    headless: bool = True
    plan_version: int | None = Field(default=None, ge=1, le=1_000_000)
    human_authorized: bool = False


class ResumeWorkflowRequest(BaseModel):
    session_id: str = Field(..., min_length=1, max_length=128)
    workflow_id: str = Field(..., min_length=1, max_length=128)
    user_confirmed_action: bool = True
    manual_input_value: str | None = Field(default=None, max_length=256)
    simulate_manual_clearance: bool = False
    headless: bool = True


class CancelWorkflowRequest(BaseModel):
    session_id: str = Field(..., min_length=1, max_length=128)
    workflow_id: str = Field(..., min_length=1, max_length=128)
    reason: str = Field(default="Cancelled by user", max_length=500)


@router.post("/rpa/workflow/start")
def start_user_controlled_workflow_route(request: StartWorkflowRequest, http_request: Request = None):
    """
    Week 8: Initiates a user-controlled RPA booking workflow.
    Safely pauses execution when reaching security-sensitive checkpoints (OTP or CAPTCHA).
    Enforces server-side human authorization and plan-version invariants.
    """
    if not request.session_id:
        return {
            "status": "authorization_required",
            "message": "Missing session ID. User-controlled workflow requires a valid session.",
        }

    session = session_store.get_session(request.session_id)
    if not session:
        return {
            "status": "authorization_required",
            "message": "Session not found or expired. Workflow initiation failed closed.",
        }

    lock = session_store.get_session_lock(request.session_id)
    with lock:
        fresh_session = session_store.get_session(request.session_id)
        if not fresh_session:
            return {
                "status": "authorization_required",
                "message": "Session not found or expired.",
            }
        state = fresh_session.get("state", {})
        curr_version = state.get("plan_version", 1)

        # Plan version match check
        if request.plan_version is not None and request.plan_version != curr_version:
            return {
                "status": "authorization_required",
                "message": f"Plan has been updated to Revision #{curr_version}. Authorization for Revision #{request.plan_version} is no longer valid.",
            }

        # Server-side authorization check (client human_authorized flag can NEVER bypass):
        auth = state.get("authorization", {})
        server_authorized = bool(auth.get("granted")) and (state.get("authorized_plan_version") == curr_version)
        if not server_authorized:
            log_event(
                logging.WARNING,
                "api.yatra",
                "API_WORKFLOW_START_BLOCKED",
                f"Workflow initiation blocked for session {request.session_id}: human authorization required for revision {curr_version}",
                error_category="AUTHORIZATION_REQUIRED",
                details={"session_id": request.session_id, "plan_version": curr_version}
            )
            return {
                "status": "authorization_required",
                "message": f"Server-side human authorization has not been granted for Revision #{curr_version}. Workflow initiation blocked.",
            }

        # Compulsory Authentication, Ownership & Guest Capability Check
        try:
            user, guest_ok, is_test_session = _authorize_workflow_caller(
                request.session_id,
                http_request,
                session_rec=fresh_session,
                user_name=request.user_name,
                allow_guest_capability=True,
            )
        except HTTPException as exc:
            if exc.status_code == 401:
                log_event(
                    logger,
                    logging.WARNING,
                    "API_WORKFLOW_START_UNAUTHENTICATED",
                    f"Workflow initiation blocked: authentication required before booking for session {request.session_id}",
                    error_category="AUTHENTICATION_REQUIRED",
                    details={"session_id": request.session_id},
                )
            raise

        effective_user_id = user["user_id"] if user else None
        if not effective_user_id and not guest_ok and not is_test_session:
            raise HTTPException(
                status_code=401,
                detail="Authentication required before initiating Yatra booking. Please sign in.",
            )

        if effective_user_id:
            session_store.update_session_user(request.session_id, effective_user_id)

        log_event(
            logging.INFO,
            "api.yatra",
            "API_WORKFLOW_START",
            f"Starting user-controlled workflow for session {request.session_id}",
            details={
                "session_id": request.session_id,
                "user_name": mask_name(request.user_name),
                "pax_count": request.pax_count,
                "checkpoint_mode": request.checkpoint_mode,
            }
        )

        result = coordinator.start_user_controlled_workflow(
            session_id=request.session_id,
            user_name=request.user_name,
            pax_count=request.pax_count,
            transport_text=request.transport_text,
            slot_text=request.slot_text,
            total_price=request.total_price,
            checkpoint_mode=request.checkpoint_mode,
            headless=request.headless,
        )

        # Link confirmed simulated booking to authenticated user if completed immediately
        if isinstance(result, dict) and result.get("status") in ("SUCCESS", "success") and result.get("booking_id"):
            effective_uid = effective_user_id or (user["user_id"] if user else None)
            if effective_uid:
                try:
                    sess_state = (session_rec.get("state") or {}) if session_rec else {}
                    raw_opts = sess_state.get("pending_options") or session_rec.get("pending_options") or {}
                    sess_opt = raw_opts[0] if (isinstance(raw_opts, list) and raw_opts and isinstance(raw_opts[0], dict)) else (raw_opts if isinstance(raw_opts, dict) else {})
                    sess_reqs = sess_state.get("requirements") or session_rec.get("requirements") or {}
                    sess_hotel = sess_state.get("hotel") or session_rec.get("hotel") or {}

                    b_slot_date = (sess_opt.get("slot") or {}).get("slot_date") or sess_reqs.get("start_date") or datetime.now().date().isoformat()
                    b_category = (sess_opt.get("slot") or {}).get("category") or "Normal Darshan"
                    b_slot_time = (sess_opt.get("slot") or {}).get("slot_time") or "Morning (06:00)"
                    b_hotel_name = sess_hotel.get("name") or "Devi Darshan Hotel (Katra)"
                    b_origin = sess_reqs.get("origin") or (sess_opt.get("transport") or {}).get("origin") or ""

                    auth_service.save_booking(
                        user_id=effective_uid,
                        booking_data={
                            "booking_id": result["booking_id"],
                            "session_id": request.session_id,
                            "plan_version": request.plan_version or 1,
                            "user_name": request.user_name,
                            "pax_count": request.pax_count,
                            "slot_date": b_slot_date,
                            "category": b_category,
                            "slot_time": b_slot_time,
                            "transport_mode": "Train",
                            "transport_info": request.transport_text,
                            "hotel_name": b_hotel_name,
                            "total_price": float(request.total_price or 0.0),
                            "payment_status": "COMPLETED_SANDBOX",
                            "status": "SIMULATED_ISSUED",
                            "receipt": {
                                "booking_id": result["booking_id"],
                                "user_name": request.user_name,
                                "email": user.get("email") if user else None,
                                "pax_count": request.pax_count,
                                "origin": b_origin,
                                "destination": "Katra (Shri Mata Vaishno Devi)",
                                "slot_date": b_slot_date,
                                "category": b_category,
                                "slot_time": b_slot_time,
                                "transport_info": request.transport_text,
                                "hotel_name": b_hotel_name,
                                "total_price": float(request.total_price or 0.0),
                                "confirmed_at": datetime.now(timezone.utc).isoformat(),
                                "portal_label": "LOCAL MOCK PORTAL / DEMO",
                                "title": "Simulated Yatra Booking Confirmation",
                                "pass_type": "Demo Pilgrim Pass (Local Simulation)",
                                "disclaimer": "NOT AN OFFICIAL SHRINE BOARD BOOKING",
                            },
                        },
                    )
                except Exception as exc:
                    logger.warning("Failed to link start booking %s to user %s: %s", result["booking_id"], effective_uid, exc)

        return result


@router.get("/rpa/workflow/{workflow_id}")
def get_workflow_status_route(workflow_id: str, session_id: str, http_request: Request = None):
    """
    Week 8: Retrieves current status of a user-controlled workflow.
    Strictly enforces caller authentication, ownership, or verified guest session capability.
    """
    if not session_id or not workflow_id:
        return {
            "status": "error",
            "message": "session_id and workflow_id are both required.",
        }

    session_rec = session_store.get_session(session_id)
    if not session_rec:
        raise HTTPException(status_code=404, detail="Workflow session not found or expired.")

    _authorize_workflow_caller(
        session_id,
        http_request,
        session_rec=session_rec,
        allow_guest_capability=True,
    )

    wf = coordinator.get_user_controlled_workflow_status(
        session_id=session_id,
        workflow_id=workflow_id,
    )
    if not wf:
        return {
            "status": "error",
            "message": "Workflow not found or session access denied.",
            "workflow_id": workflow_id,
        }

    return {
        "status": "success",
        "workflow": wf,
    }


@router.post("/rpa/workflow/resume")
def resume_workflow_route(request: ResumeWorkflowRequest, http_request: Request = None):
    """
    Week 8: Resumes a paused user-controlled workflow.
    Strictly requires user_confirmed_action=True.
    Validates that the workflow is not expired, not cancelled, and belongs to session_id.
    Validates page state before continuing automation to booking confirmation.
    """
    if not request.session_id or not request.workflow_id:
        return {
            "status": "error",
            "message": "session_id and workflow_id are both required to resume workflow.",
        }

    if not request.user_confirmed_action:
        return {
            "status": "confirmation_required",
            "message": "Explicit user confirmation is strictly required to resume a paused workflow.",
            "workflow_id": request.workflow_id,
        }

    session_rec = session_store.get_session(request.session_id)
    if not session_rec:
        raise HTTPException(status_code=404, detail="Workflow session not found or expired.")

    # Cross-User Security, Authentication & Guest Capability Check
    user, _, _ = _authorize_workflow_caller(
        request.session_id,
        http_request,
        session_rec=session_rec,
        allow_guest_capability=True,
    )

    log_event(
        logging.INFO,
        "api.yatra",
        "API_WORKFLOW_RESUME",
        f"Resuming user-controlled workflow {request.workflow_id} for session {request.session_id}",
        details={
            "session_id": request.session_id,
            "workflow_id": request.workflow_id,
            "manual_input_provided": bool(request.manual_input_value),
        }
    )

    result = coordinator.resume_user_controlled_workflow(
        session_id=request.session_id,
        workflow_id=request.workflow_id,
        user_confirmed_action=request.user_confirmed_action,
        manual_input_value=request.manual_input_value,
        simulate_manual_clearance=request.simulate_manual_clearance,
        headless=request.headless,
    )

    # Link confirmed simulated booking to authenticated user if logged in
    if isinstance(result, dict) and result.get("status") == "SUCCESS" and result.get("booking_id"):
        user_id = user["user_id"] if user else (session_rec.get("user_id") if session_rec else None)
        if user_id:
            try:
                wf = coordinator.get_user_controlled_workflow_status(
                    session_id=request.session_id,
                    workflow_id=request.workflow_id,
                )
                cp_data = (wf.get("checkpoint_data") or {}) if wf else {}

                sess_state = (session_rec.get("state") or {}) if session_rec else {}
                raw_opts = sess_state.get("pending_options") or session_rec.get("pending_options") or {}
                sess_opt = raw_opts[0] if (isinstance(raw_opts, list) and raw_opts and isinstance(raw_opts[0], dict)) else (raw_opts if isinstance(raw_opts, dict) else {})
                sess_reqs = sess_state.get("requirements") or session_rec.get("requirements") or {}
                sess_hotel = sess_state.get("hotel") or session_rec.get("hotel") or {}

                b_user_name = (
                    result.get("user_name")
                    or cp_data.get("user_name")
                    or (user.get("name") if user else None)
                    or (user.get("email") if user else None)
                    or "Guest-Pilgrim"
                )
                b_pax_count = int(
                    result.get("pax_count")
                    or cp_data.get("pax_count")
                    or sess_reqs.get("pax")
                    or 1
                )
                b_slot_date = (
                    result.get("slot_date")
                    or cp_data.get("slot_date")
                    or (sess_opt.get("slot") or {}).get("slot_date")
                    or sess_reqs.get("start_date")
                    or datetime.now().date().isoformat()
                )
                b_category = (
                    result.get("category")
                    or cp_data.get("category")
                    or cp_data.get("slot_text")
                    or (sess_opt.get("slot") or {}).get("category")
                    or "Normal Darshan"
                )
                b_slot_time = (
                    result.get("slot_time")
                    or cp_data.get("slot_time")
                    or (sess_opt.get("slot") or {}).get("slot_time")
                    or "Morning (06:00)"
                )
                b_transport_info = (
                    result.get("transport_text")
                    or cp_data.get("transport_text")
                    or str(sess_opt.get("transport") or "Train (Vande Bharat Express)")
                )
                b_hotel_name = (
                    result.get("hotel_name")
                    or cp_data.get("hotel_name")
                    or sess_hotel.get("name")
                    or "Devi Darshan Hotel (Katra)"
                )
                b_total_price = float(
                    result.get("total_price")
                    or cp_data.get("total_price")
                    or sess_opt.get("total_price")
                    or 0.0
                )
                b_origin = sess_reqs.get("origin") or (sess_opt.get("transport") or {}).get("origin") or ""

                auth_service.save_booking(
                    user_id=user_id,
                    booking_data={
                        "booking_id": result["booking_id"],
                        "session_id": request.session_id,
                        "plan_version": result.get("plan_version") or 1,
                        "user_name": b_user_name,
                        "pax_count": b_pax_count,
                        "slot_date": b_slot_date,
                        "category": b_category,
                        "slot_time": b_slot_time,
                        "transport_mode": "Train",
                        "transport_info": b_transport_info,
                        "hotel_name": b_hotel_name,
                        "total_price": b_total_price,
                        "payment_status": "COMPLETED_SANDBOX",
                        "status": "SIMULATED_ISSUED",
                        "receipt": {
                            "booking_id": result["booking_id"],
                            "user_name": b_user_name,
                            "email": user.get("email") if user else None,
                            "pax_count": b_pax_count,
                            "origin": b_origin,
                            "destination": "Katra (Shri Mata Vaishno Devi)",
                            "slot_date": b_slot_date,
                            "category": b_category,
                            "slot_time": b_slot_time,
                            "transport_info": b_transport_info,
                            "hotel_name": b_hotel_name,
                            "total_price": b_total_price,
                            "confirmed_at": datetime.now(timezone.utc).isoformat(),
                            "portal_label": "LOCAL MOCK PORTAL / DEMO SIMULATION",
                            "title": "Simulated Yatra Itinerary Reference",
                            "pass_type": "Demo Simulation Reference (Not Valid For Entry)",
                            "disclaimer": "NOT AN OFFICIAL SHRINE BOARD BOOKING — DOES NOT GUARANTEE SERVICE OR ENTRY",
                        },
                    },
                )
                session_store.update_session_user(request.session_id, user_id)
            except Exception as exc:
                logger.warning("Failed to link resumed booking %s to user %s: %s", result["booking_id"], user_id, exc)

    return result


@router.get("/booking/{booking_id}/pdf")
def download_booking_pdf_endpoint(booking_id: str, request: Request):
    """
    Generates and returns an authentic, downloadable PDF pass for a confirmed booking.
    Strictly verifies authenticated user ownership (or test harness mode).
    Validates booking_id and builds injection-safe Content-Disposition (AUD-013).
    """
    from utils.http_security import build_safe_content_disposition, validate_booking_id

    try:
        safe_booking_id = validate_booking_id(booking_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    token = extract_session_token(request)
    user = auth_service.get_user_by_session_token(token) if token else None

    booking = None
    if user:
        booking = auth_service.get_user_booking(user_id=user["user_id"], booking_id=safe_booking_id)

    is_test = _is_test_harness_bypass_allowed(
        request,
        booking_id=safe_booking_id,
    )
    if not booking and is_test:
        booking = {
            "booking_id": safe_booking_id,
            "user_name": "Test Pilgrim",
            "pax_count": 2,
            "slot_date": datetime.now().date().isoformat(),
            "category": "Normal Darshan",
            "slot_time": "Morning (06:00)",
            "transport_mode": "Train",
            "transport_info": "Vande Bharat Express",
            "hotel_name": "Devi Darshan Hotel",
            "total_price": 16092,
        }

    if not booking:
        if not user:
            raise HTTPException(
                status_code=401,
                detail="Authentication required to download booking pass. Please sign in.",
            )
        raise HTTPException(
            status_code=404,
            detail="Booking record not found or access denied for this account.",
        )

    pdf_bytes = generate_pdf_pass_bytes(booking)
    content_disp = build_safe_content_disposition("Pilgrim_Pass", safe_booking_id, "pdf")
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={
            "Content-Disposition": content_disp,
            "Cache-Control": "no-store",
        },
    )


@router.post("/rpa/workflow/cancel")
def cancel_workflow_route(request: CancelWorkflowRequest, http_request: Request = None):
    """
    Week 8: Safely cancels a paused user-controlled workflow.
    Enforces caller authentication, ownership, or verified guest session capability.
    """
    if not request.session_id or not request.workflow_id:
        return {
            "status": "error",
            "message": "session_id and workflow_id are both required to cancel workflow.",
        }

    session_rec = session_store.get_session(request.session_id)
    if not session_rec:
        raise HTTPException(status_code=404, detail="Workflow session not found or expired.")

    _authorize_workflow_caller(
        request.session_id,
        http_request,
        session_rec=session_rec,
        allow_guest_capability=True,
    )

    log_event(
        logging.INFO,
        "api.yatra",
        "API_WORKFLOW_CANCEL",
        f"Cancelling user-controlled workflow {request.workflow_id} for session {request.session_id}",
        details={"session_id": request.session_id, "workflow_id": request.workflow_id, "reason": request.reason}
    )

    result = coordinator.cancel_user_controlled_workflow(
        session_id=request.session_id,
        workflow_id=request.workflow_id,
        reason=request.reason,
    )

    return result

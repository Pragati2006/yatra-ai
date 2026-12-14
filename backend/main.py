import os
import re
import json
import logging
from typing import Optional, Dict, Any
from dotenv import load_dotenv

# Load local environment variables from .env
load_dotenv()

from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from starlette.middleware.base import BaseHTTPMiddleware
from pydantic import BaseModel, Field
from backend.routes.weather import router as weather_router
import agents.coordinator as coordinator
import agents.session_store as session_store
from backend.routes.tourism import router as tourism_router
from backend.routes.yatra import router as yatra_router
from backend.routes.auth import router as auth_router
from backend.routes.itineraries import router as itineraries_router
from utils.logger import SanitizingFormatter, set_correlation_id, get_correlation_id, log_event

# Configure root logger with SanitizingFormatter
root_logger = logging.getLogger()
if not root_logger.handlers:
    _handler = logging.StreamHandler()
    _handler.setFormatter(SanitizingFormatter("[%(asctime)s] [%(levelname)s] [%(name)s] %(message)s"))
    root_logger.addHandler(_handler)
else:
    for _handler in root_logger.handlers:
        _handler.setFormatter(SanitizingFormatter("[%(asctime)s] [%(levelname)s] [%(name)s] %(message)s"))

logger = logging.getLogger(__name__)


def is_production_mode() -> bool:
    env = os.getenv("APP_ENV", os.getenv("ENV", "development")).strip().lower()
    return env in ("production", "prod", "live")


def is_staging_mode() -> bool:
    env = os.getenv("APP_ENV", os.getenv("ENV", "development")).strip().lower()
    return env in ("staging", "stage")


def is_strict_deployed_mode() -> bool:
    return is_production_mode() or is_staging_mode()


def is_local_or_lan_origin(origin: str) -> bool:
    """Checks if an origin points to localhost, loopback, or private RFC 1918 LAN."""
    from urllib.parse import urlparse
    try:
        parsed = urlparse(origin)
        host = (parsed.hostname or "").lower()
        if host in ("localhost", "127.0.0.1", "0.0.0.0", "::1"):
            return True
        if host.startswith("192.168.") or host.startswith("10."):
            return True
        if host.startswith("172."):
            parts = host.split(".")
            if len(parts) >= 2 and parts[1].isdigit() and 16 <= int(parts[1]) <= 31:
                return True
        return False
    except Exception:
        return False


def resolve_cors_origins() -> list[str]:
    """
    Dynamically resolves allowed CORS origins based on environment configuration.
    - Reads CORS_ALLOWED_ORIGINS from environment (comma-separated list).
    - Trims whitespace and excludes empty/malformed values.
    - Rejects wildcard '*' because allow_credentials=True requires explicit origins.
    - In development mode: includes standard localhost development origins and allows private LAN.
    - In production mode: strictly allows ONLY approved public HTTPS frontend origins.
      Localhost and private LAN origins are strictly forbidden in production.
    """
    is_prod = is_production_mode()
    is_staging = is_staging_mode()
    is_strict = is_prod or is_staging
    raw_env_origins = os.getenv("CORS_ALLOWED_ORIGINS", "")
    parsed_origins = [o.strip() for o in raw_env_origins.split(",") if o.strip()]

    dev_localhost_origins = [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:8000",
        "http://127.0.0.1:8000",
    ]

    allowed: list[str] = []
    if not is_strict:
        allowed.extend(dev_localhost_origins)

    for origin in parsed_origins:
        if origin == "*" or "*" in origin:
            logger.warning("Wildcard CORS origin '%s' is rejected because allow_credentials=True requires explicit origins.", origin)
            continue
        if origin.startswith("http://") or origin.startswith("https://"):
            clean_origin = origin.rstrip("/")
            if is_strict:
                mode_name = "staging" if is_staging and not is_prod else "production"
                if not clean_origin.startswith("https://"):
                    logger.warning("CORS security violation: Insecure HTTP origin '%s' rejected in %s mode.", clean_origin, mode_name)
                    continue
                if is_local_or_lan_origin(clean_origin):
                    logger.warning("CORS security violation: Localhost/private LAN origin '%s' rejected in %s mode.", clean_origin, mode_name)
                    continue
            if clean_origin not in allowed:
                allowed.append(clean_origin)
        else:
            logger.warning("Ignoring malformed CORS origin: '%s'", origin)

    # Always ensure the official Cloudflare Pages web frontend is permitted ONLY in non-staging (dev/production).
    # In staging mode, never silently grant production origin access unless explicitly configured.
    if not is_staging:
        official_prod_frontend = "https://yatra-ai.pages.dev"
        if official_prod_frontend not in allowed:
            allowed.append(official_prod_frontend)

    return allowed


is_prod = is_production_mode()
is_strict_deployed = is_strict_deployed_mode()


def validate_production_startup_config() -> None:
    """Validates mandatory production/staging secrets and staging DB isolation on startup; fails closed."""
    if is_strict_deployed_mode():
        from agents.auth_service import validate_and_get_auth_secret
        validate_and_get_auth_secret()
    if is_staging_mode():
        import mongo_db
        from backend.routes.itineraries import validate_staging_public_frontend_url
        mongo_db.validate_staging_database_config()
        validate_staging_public_frontend_url()


validate_production_startup_config()

from contextlib import asynccontextmanager


@asynccontextmanager
async def lifespan(_app: FastAPI):
    validate_production_startup_config()
    try:
        from agents.mongo_store import is_mongodb_mode, ensure_indexes
        if is_mongodb_mode():
            ensure_indexes()
    except Exception as exc:
        logger.debug("MongoDB index check skipped/deferred at startup: %s", exc)
    try:
        from agents.auth_service import auth_service
        auth_service.purge_expired_ephemeral_records()
    except Exception as exc:
        logger.debug("Retention cleanup deferred at startup: %s", exc)
    retention_sched = None
    try:
        from agents.privacy_service import get_retention_scheduler
        retention_sched = get_retention_scheduler()
        retention_sched.start()
    except Exception as exc:
        logger.debug("Periodic retention scheduler deferred at startup: %s", exc)
    try:
        yield
    finally:
        if retention_sched is not None:
            try:
                retention_sched.stop(timeout=2.0)
            except Exception:
                pass


app = FastAPI(
    title="Yatra AI — Unified Pilgrimage & Tourism Assistant API",
    description="AI-powered Vaishno Devi Yatra Planning and Booking API",
    version="1.0.0",
    docs_url=None if is_strict_deployed else "/docs",
    redoc_url=None if is_strict_deployed else "/redoc",
    openapi_url=None if is_strict_deployed else "/openapi.json",
    lifespan=lifespan,
)


class CorrelationIdMiddleware:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        headers = dict(scope.get("headers", []))
        cid = headers.get(b"x-correlation-id") or headers.get(b"x-request-id")
        cid_str = cid.decode("utf-8") if cid else None
        correlation_id = set_correlation_id(cid_str)

        async def send_wrapper(message):
            if message["type"] == "http.response.start":
                h_list = list(message.get("headers", []))
                h_list.append((b"x-correlation-id", correlation_id.encode("utf-8")))
                message["headers"] = h_list
            await send(message)

        await self.app(scope, receive, send_wrapper)


app.add_middleware(CorrelationIdMiddleware)


@app.exception_handler(Exception)
def unhandled_exception_handler(request: Request, exc: Exception):
    """Global fallback exception handler returning sanitized structured errors with correlation ID."""
    cid = get_correlation_id()
    log_event(
        logger,
        logging.ERROR,
        "UNHANDLED_API_EXCEPTION",
        f"Unhandled exception on {request.method} {request.url.path}",
        correlation_id=cid,
        error_category="INTERNAL_SERVER_ERROR",
        exc=exc,
    )
    return JSONResponse(
        status_code=500,
        content={
            "status": "error",
            "error_category": "INTERNAL_SERVER_ERROR",
            "detail": "An internal server error occurred.",
            "correlation_id": cid,
        },
        headers={"X-Correlation-ID": cid},
    )

CORS_ALLOWED_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]
CORS_ALLOWED_HEADERS = [
    "Authorization",
    "Content-Type",
    "Accept",
    "Origin",
    "X-Requested-With",
    "X-CSRF-Token",
    "X-Guest-Session-Token",
    "X-Guest-Conversation-Token",
    "X-Guest-Session-Id",
    "X-AI-Consent-Token",
    "X-AI-Consent-Enforce",
    "X-AI-Consent-Declined",
    "X-Deletion-Retry-Token",
    "X-Client-Platform",
    "X-Correlation-ID",
    "X-Request-ID",
    "Cache-Control",
]

# Dynamic CORS middleware (explicit methods & headers; no wildcard '*')
cors_allowed = resolve_cors_origins()
app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_allowed,
    allow_credentials=True,
    allow_methods=CORS_ALLOWED_METHODS,
    allow_headers=CORS_ALLOWED_HEADERS,
)
# Outermost security headers, request body size guard & route rate-limiter (AUD-010, AUD-011)
from utils.rate_limiter import RequestSecurityGuardMiddleware
app.add_middleware(RequestSecurityGuardMiddleware)
app.include_router(tourism_router)
app.include_router(weather_router)
app.include_router(yatra_router)
app.include_router(auth_router)
app.include_router(itineraries_router)

class ChatRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=16000)
    session_id: str | None = Field(default=None, max_length=256)
    current_request: dict | None = None
    current_itinerary: list | None = Field(default=None, max_length=60)
    last_tourism_place: str | None = Field(default=None, max_length=256)
    last_itinerary_context: dict | None = None
    pending_options: list | None = Field(default=None, max_length=100)
    conversation_language: str | None = Field(default=None, max_length=16)


@app.get("/")
def root():
    return {
        "message": "Yatra Booking Agent API is running",
        "status": "success"
    }


@app.get("/api/health")
def health():
    """Liveness probe: reports basic service process availability."""
    return {
        "status": "healthy",
        "service": "Yatra Booking Agent"
    }


@app.get("/api/health/ready")
def health_ready():
    """
    Readiness probe: reports whether mandatory local application dependencies are operational.
    Distinguishes liveness from readiness; discloses zero secrets, paths, or exception traces.
    """
    from datetime import datetime, timezone
    now_iso = datetime.now(timezone.utc).isoformat()

    is_ready = True
    deps: dict[str, str] = {}

    # 1. Mandatory database connectivity based on PERSISTENCE_BACKEND
    from agents.mongo_store import is_mongodb_mode
    if is_mongodb_mode():
        try:
            import mongo_db
            if mongo_db.is_available():
                deps["database"] = "ready_mongodb"
                deps["mongodb"] = "connected"
            else:
                logger.error("Readiness check: PERSISTENCE_BACKEND=mongodb requested, but MongoDB Atlas is unreachable.")
                deps["database"] = "unavailable_mongodb"
                deps["mongodb"] = "offline"
                is_ready = False
        except Exception as exc:
            logger.error("Readiness check: MongoDB check failed: %s", type(exc).__name__)
            deps["database"] = "unavailable_mongodb"
            deps["mongodb"] = "error"
            is_ready = False
    else:
        try:
            from config import SESSIONS_DB_PATH, AUTH_DB_PATH
            import sqlite3
            with sqlite3.connect(str(SESSIONS_DB_PATH), timeout=2.0) as conn:
                conn.execute("SELECT 1")
            with sqlite3.connect(str(AUTH_DB_PATH), timeout=2.0) as conn:
                conn.execute("SELECT 1")
            deps["database"] = "ready"
        except Exception as exc:
            logger.error("Readiness check: SQLite database check failed: %s", type(exc).__name__)
            deps["database"] = "unavailable"
            is_ready = False

        # Optional: MongoDB status in SQLite mode
        try:
            import mongo_db
            if mongo_db.is_available():
                deps["mongodb"] = "connected"
            elif not os.getenv("MONGO_URI"):
                deps["mongodb"] = "unconfigured_fallback_active"
            else:
                deps["mongodb"] = "offline_fallback_active"
        except Exception:
            deps["mongodb"] = "fallback_active"

    # 2. Mandatory: Production Auth Secret Check
    try:
        from agents.auth_service import validate_and_get_auth_secret
        validate_and_get_auth_secret()
        deps["auth_config"] = "ready"
    except Exception as exc:
        logger.error("Readiness check: Auth secret validation failed: %s", type(exc).__name__)
        deps["auth_config"] = "missing_or_invalid"
        is_ready = False

    # 3. Safe Email Provider Readiness Diagnostic
    try:
        from agents.auth_service import get_email_provider_readiness
        deps["email_provider"] = get_email_provider_readiness()
    except Exception:
        deps["email_provider"] = "unconfigured"

    # 4. Optional: LLM Inference API Configuration
    if os.environ.get("GROQ_API_KEY"):
        deps["llm_provider"] = "configured"
    else:
        deps["llm_provider"] = "unconfigured_rule_based_fallback"

    response_payload = {
        "status": "ready" if is_ready else "not_ready",
        "service": "Yatra AI",
        "timestamp": now_iso,
        "dependencies": deps,
    }

    if not is_ready:
        return JSONResponse(status_code=503, content=response_payload)
    return response_payload


def get_session_owner_id(session_id: str) -> Optional[str]:
    """Retrieves owner user_id for a session from in-memory RAM or persistent store."""
    if not session_id:
        return None
    session_obj = session_store.get_session(session_id)
    if session_obj and session_obj.get("user_id"):
        return session_obj.get("user_id")
    try:
        from agents.auth_service import auth_service
        if auth_service.is_mongodb():
            from agents import mongo_store
            conv_coll = mongo_store._get_coll("auth_saved_conversations")
            d = conv_coll.find_one(
                {"$or": [{"conversation_id": session_id.strip()}, {"_id": session_id.strip()}]},
                projection={"user_id": 1}
            )
            if d:
                return d.get("user_id")
        else:
            import sqlite3
            with sqlite3.connect(auth_service.db_path, timeout=5.0) as conn:
                row = conn.cursor().execute(
                    "SELECT user_id FROM saved_conversations WHERE conversation_id = ?",
                    (session_id.strip(),)
                ).fetchone()
                if row:
                    return row[0]
    except Exception:
        pass
    return None


_SESSION_ID_REGEX = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$")


def validate_chat_session_id_format(session_id: Optional[str]) -> Optional[str]:
    """Validates non-None session identifiers against a strict safe character allowlist."""
    if session_id is None:
        return None
    if not isinstance(session_id, str):
        raise HTTPException(status_code=400, detail="Malformed session identifier.")
    if session_id == "":
        return None
    cleaned = session_id.strip()
    if (
        not cleaned
        or cleaned != session_id
        or ".." in cleaned
        or not _SESSION_ID_REGEX.fullmatch(cleaned)
    ):
        raise HTTPException(
            status_code=400,
            detail="Malformed session identifier.",
        )
    return cleaned


def _extract_guest_token(http_request: Optional[Request]) -> Optional[str]:
    """Extracts guest session capability token strictly from HTTP request header (never URL query params)."""
    if http_request is None or not hasattr(http_request, "headers"):
        return None
    raw = http_request.headers.get("X-Guest-Session-Token")
    if isinstance(raw, str) and raw.strip():
        return raw.strip()
    return None


def _extract_guest_conversation_token(http_request: Optional[Request]) -> Optional[str]:
    """Extracts per-conversation guest capability token when distinct from primary guest identity."""
    if http_request is None or not hasattr(http_request, "headers"):
        return None
    raw = http_request.headers.get("X-Guest-Conversation-Token")
    if isinstance(raw, str) and raw.strip():
        return raw.strip()
    return None


def verify_chat_session_access(
    session_id: Optional[str],
    http_request: Optional[Request],
    *,
    allow_new_guest_session: bool = True,
) -> Optional[Dict[str, Any]]:
    """Enforces strict conversation ownership for chat, streaming, and history endpoints.
    - If session_id is owned by an authenticated user, caller must present a valid token for that user.
    - If session_id is an existing unowned guest session, caller over HTTP must present a valid
      server-issued X-Guest-Session-Token capability bound to that session_id.
    - Returns current authenticated user dict or None.
    """
    current_user = None
    if http_request is not None:
        try:
            from backend.routes.auth import extract_session_token
            from agents.auth_service import auth_service
            token = extract_session_token(http_request)
            if token:
                current_user = auth_service.get_user_by_session_token(token)
        except Exception:
            pass

    if http_request is not None:
        session_id = validate_chat_session_id_format(session_id)

    if not session_id:
        return current_user

    current_uid = current_user.get("user_id") if current_user else None
    owner_uid = get_session_owner_id(session_id)

    if owner_uid:
        if http_request is not None and (not current_uid or current_uid != owner_uid):
            logger.warning(
                "Access denied: caller %s attempted to access conversation %s owned by %s",
                current_uid or "anonymous_guest",
                session_id,
                owner_uid,
            )
            raise HTTPException(
                status_code=403,
                detail="Access denied to private conversation session.",
            )
        return current_user

    # Unowned session (guest or brand-new)
    if http_request is not None:
        existing_session = session_store.get_session(session_id)
        conv_token = _extract_guest_conversation_token(http_request)
        guest_token = _extract_guest_token(http_request)
        capability_token = conv_token if conv_token is not None else guest_token
        if existing_session is not None:
            if not session_store.verify_guest_session_token(session_id, capability_token):
                raise HTTPException(
                    status_code=403,
                    detail="Access denied: valid guest session capability token required.",
                )
        elif not allow_new_guest_session:
            if not current_user:
                raise HTTPException(
                    status_code=401,
                    detail="Authentication or valid guest session capability token required.",
                )
            raise HTTPException(
                status_code=403,
                detail="Conversation history not found or access denied.",
            )

    return current_user


def sanitize_for_json(data: Any) -> Any:
    """Recursively replaces non-JSON-compliant float values (inf, -inf, nan) with None,
    and ensures custom iterables/subclasses are converted to standard primitives."""
    import math
    if isinstance(data, dict):
        return {str(k): sanitize_for_json(v) for k, v in data.items() if k != "sort_price"}
    elif isinstance(data, (list, tuple, set)):
        return [sanitize_for_json(v) for v in data]
    elif isinstance(data, float):
        if math.isinf(data) or math.isnan(data):
            return None
        return data
    return data


@app.get("/api/privacy/policy")
def public_privacy_policy_alias():
    """Convenience alias returning Privacy Policy, Terms, Grievance Contact, AI Disclosure & Retention."""
    from agents.privacy_service import get_privacy_policy_bundle
    return {"status": "success", "privacy": get_privacy_policy_bundle()}


def finalize_chat_session_access(
    result: Any,
    *,
    requested_session_id: Optional[str],
    current_user: Optional[Dict[str, Any]],
) -> None:
    """
    Shared post-turn session persistence helper used by /api/chat and legacy /api/yatra/:
    links newly created/resumed sessions to authenticated users or attaches issued
    guest session capability tokens for unowned sessions.
    """
    sid = (result or {}).get("session_id") if isinstance(result, dict) else None
    sid = sid or requested_session_id
    if current_user is not None:
        try:
            from agents.auth_service import auth_service
            if sid:
                sess = session_store.get_session(sid)
                if not sess or not sess.get("user_id") or sess.get("user_id") == current_user["user_id"]:
                    session_store.update_session_user(sid, current_user["user_id"])
                    session_store.pop_pending_guest_token(sid)
                    auth_service.sync_saved_conversation_messages(current_user["user_id"], sid)
        except Exception as exc:
            logger.debug("Silently ignored session user update error: %s", exc)
    else:
        if sid and isinstance(result, dict):
            guest_tok = session_store.pop_pending_guest_token(sid)
            if not guest_tok:
                guest_tok = session_store.ensure_guest_session_token(sid)
            if guest_tok:
                result["guest_session_token"] = guest_tok


@app.post("/api/chat")
def chat(request: ChatRequest, response: Response = None, http_request: Request = None):
    if http_request is not None:
        from backend.routes.auth import verify_csrf_protection
        verify_csrf_protection(http_request)
    # Enforce session ownership & external AI disclosure consent
    current_user = verify_chat_session_access(request.session_id, http_request)
    from agents.auth_service import auth_service
    auth_service.verify_http_ai_disclosure_consent(
        http_request,
        user=current_user,
        session_id=request.session_id,
    )
    calling_user_id = current_user.get("user_id") if current_user else None

    try:
        result = coordinator.route_message(
            user_text=request.message,
            session_id=request.session_id,
            current_request=request.current_request,
            current_itinerary=request.current_itinerary,
            last_tourism_place=request.last_tourism_place,
            last_itinerary_context=request.last_itinerary_context,
            pending_options=request.pending_options,
            user_id=calling_user_id,
            conversation_language=request.conversation_language,
        )
    except HTTPException:
        raise
    except Exception as exc:
        cid = get_correlation_id()
        log_event(
            logger,
            logging.ERROR,
            "API_CHAT_ERROR",
            f"Unhandled exception in chat processing for session '{request.session_id}'",
            correlation_id=cid,
            error_category="CHAT_PROCESSING_ERROR",
            exc=exc,
        )
        from agents import language_service as _ls
        try:
            _err_lang = _ls.resolve_turn_language(
                user_text=request.message,
                explicit_conversation_lang=request.conversation_language,
            ).get("response_language", "en")
        except Exception:
            _err_lang = "en"
        raise HTTPException(
            status_code=500,
            detail={
                "message": _ls.get_localized_error_reply(_err_lang, kind="generic"),
                "error_category": "CHAT_PROCESSING_ERROR",
                "correlation_id": cid,
                "response_language": _err_lang,
            },
        )

    # Link session to authenticated user if signed in, or attach new guest capability token
    finalize_chat_session_access(
        result,
        requested_session_id=request.session_id,
        current_user=current_user,
    )

    if response is not None:
        timing = (result or {}).get("timing") or {}
        total_ms = timing.get("total_ms", 0.0)
        intent_ms = timing.get("intent_ms", 0.0)
        response.headers["Server-Timing"] = f"total;dur={total_ms}, intent;dur={intent_ms}"

    return sanitize_for_json(result)


@app.post("/api/chat/stream")
def chat_stream(request: ChatRequest, http_request: Request = None):
    from fastapi.responses import StreamingResponse
    import json

    if http_request is not None:
        from backend.routes.auth import verify_csrf_protection
        verify_csrf_protection(http_request)
    # Enforce session ownership & external AI disclosure consent
    stream_user = verify_chat_session_access(request.session_id, http_request)
    from agents.auth_service import auth_service
    auth_service.verify_http_ai_disclosure_consent(
        http_request,
        user=stream_user,
        session_id=request.session_id,
    )
    calling_user_id = stream_user.get("user_id") if stream_user else None

    # Link session to authenticated user if signed in before stream begins
    if stream_user and request.session_id:
        try:
            from agents.auth_service import auth_service
            sid = request.session_id
            sess = session_store.get_session(sid)
            if not sess or not sess.get("user_id") or sess.get("user_id") == stream_user["user_id"]:
                session_store.update_session_user(sid, stream_user["user_id"])
                auth_service.sync_saved_conversation_messages(stream_user["user_id"], sid)
        except Exception as exc:
            logger.debug("Silently ignored stream session user update error: %s", exc)

    def event_stream():
        stream_has_error = False
        try:
            stream_gen = coordinator.route_message_stream(
                user_text=request.message,
                session_id=request.session_id,
                current_request=request.current_request,
                current_itinerary=request.current_itinerary,
                last_tourism_place=request.last_tourism_place,
                last_itinerary_context=request.last_itinerary_context,
                pending_options=request.pending_options,
                user_id=calling_user_id,
                conversation_language=request.conversation_language,
            )
            for event in stream_gen:
                if (
                    stream_user is None
                    and isinstance(event, dict)
                    and event.get("type") == "done"
                    and isinstance(event.get("response"), dict)
                ):
                    done_sid = event["response"].get("session_id") or request.session_id
                    if done_sid:
                        g_tok = session_store.pop_pending_guest_token(done_sid) or session_store.ensure_guest_session_token(done_sid)
                        if g_tok:
                            event["response"]["guest_session_token"] = g_tok
                yield f"data: {json.dumps(event, ensure_ascii=False)}\n\n"
        except Exception as exc:
            stream_has_error = True
            cid = get_correlation_id()
            log_event(
                logger,
                logging.ERROR,
                "API_CHAT_STREAM_ERROR",
                f"Unhandled exception in chat stream for session '{request.session_id}'",
                correlation_id=cid,
                error_category="CHAT_STREAM_ERROR",
                exc=exc,
            )
            from agents import language_service as _ls
            try:
                _err_lang = _ls.resolve_turn_language(
                    user_text=request.message,
                    explicit_conversation_lang=request.conversation_language,
                ).get("response_language", "en")
            except Exception:
                _err_lang = "en"
            error_payload = {
                "type": "error",
                "error": _ls.get_localized_error_reply(_err_lang, kind="stream"),
                "error_category": "CHAT_STREAM_ERROR",
                "correlation_id": cid,
                "status": "ERROR",
                "response_language": _err_lang,
            }
            yield f"data: {json.dumps(error_payload, ensure_ascii=False)}\n\n"

        # Sync messages after stream finishes ONLY if no error occurred
        if not stream_has_error and stream_user and request.session_id:
            try:
                from agents.auth_service import auth_service
                sess = session_store.get_session(request.session_id)
                if not sess or not sess.get("user_id") or sess.get("user_id") == stream_user["user_id"]:
                    auth_service.sync_saved_conversation_messages(stream_user["user_id"], request.session_id)
            except Exception as exc:
                logger.debug("Silently ignored post-stream message sync error: %s", exc)

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@app.delete("/api/chat/history/{session_id}")
def delete_chat_history(session_id: str, http_request: Request):
    """
    Deletes an individual conversation session and its associated messages.
    Enforces CSRF protection, strict identifier validation, and user/guest ownership checks.
    Idempotent only when the server verifies the session is genuinely absent across both
    active sessions and saved conversations for a caller presenting valid auth or guest capability shape.
    Does not touch separate booking records or saved itineraries.
    """
    from backend.routes.auth import verify_csrf_protection, validate_resource_id, extract_session_token
    verify_csrf_protection(http_request)
    clean_sid = validate_resource_id(session_id, "session")

    from agents.auth_service import auth_service
    owner_uid = get_session_owner_id(clean_sid)
    existing_session = session_store.get_session(clean_sid)

    if owner_uid or existing_session is not None:
        current_user = verify_chat_session_access(
            clean_sid, http_request, allow_new_guest_session=False
        )
        if current_user:
            deleted = auth_service.delete_saved_conversation(
                user_id=current_user["user_id"],
                conversation_id=clean_sid,
            )
        else:
            deleted = session_store.delete_session(clean_sid)

        if not deleted:
            raise HTTPException(
                status_code=404,
                detail="Conversation not found or access denied.",
            )

        return {
            "status": "success",
            "already_absent": False,
            "message": "Conversation deleted.",
            "session_id": clean_sid,
        }

    # Session is genuinely absent from both active sessions and saved conversations.
    # Require either a valid authenticated session or a well-formed guest capability token
    # before acknowledging idempotent already-absent status (never permit anonymous/bad-bearer probes).
    token = extract_session_token(http_request)
    verified_user = auth_service.get_user_by_session_token(token) if token else None
    guest_token = _extract_guest_conversation_token(http_request) or _extract_guest_token(http_request)
    has_valid_guest_token_shape = bool(
        guest_token
        and len(guest_token) >= 16
        and not any(ch.isspace() for ch in guest_token)
    )

    if not verified_user and (token or not has_valid_guest_token_shape):
        raise HTTPException(
            status_code=401,
            detail="Authentication or valid guest session capability token required.",
        )

    return {
        "status": "success",
        "already_absent": True,
        "message": "Conversation session is already absent.",
        "session_id": clean_sid,
    }


@app.get("/api/chat/history/{session_id}")
def get_chat_history(session_id: str, http_request: Request = None):
    """
    Returns persistent chat history for a session in chronological order.
    Enforces per-user data isolation for authenticated sessions AND requires a valid
    server-issued X-Guest-Session-Token capability for guest history retrieval.
    Raises HTTPException 401/403 on unauthorized access, or 500 on database retrieval errors.
    """
    try:
        from agents.auth_service import auth_service
        verify_chat_session_access(session_id, http_request, allow_new_guest_session=False)

        messages = session_store.get_messages(session_id)
        if not messages:
            if auth_service.is_mongodb():
                try:
                    from agents import mongo_store
                    conv_coll = mongo_store._get_coll("auth_saved_conversations")
                    doc = conv_coll.find_one({"$or": [{"conversation_id": session_id}, {"_id": session_id}]})
                    if doc and doc.get("messages"):
                        messages = doc["messages"]
                except Exception as e:
                    logger.debug("MongoDB fallback check in get_chat_history error: %s", e)
            else:
                import sqlite3
                try:
                    with sqlite3.connect(auth_service.db_path, timeout=5.0) as conn:
                        row = conn.cursor().execute(
                            "SELECT messages_json FROM saved_conversations WHERE conversation_id = ?",
                            (session_id,),
                        ).fetchone()
                        if row and row[0]:
                            messages = json.loads(row[0])
                except Exception as e:
                    logger.debug("Fallback check in get_chat_history error: %s", e)

        normalized_messages = []
        for m in (messages or []):
            if not isinstance(m, dict):
                normalized_messages.append(m)
                continue
            item = dict(m)
            meta = item.get("metadata")
            if isinstance(meta, dict):
                for lang_key in ("detected_language", "response_language", "tts_locale"):
                    if not item.get(lang_key) and meta.get(lang_key):
                        item[lang_key] = meta[lang_key]
            normalized_messages.append(item)

        return {
            "session_id": session_id,
            "messages": normalized_messages,
        }
    except HTTPException:
        raise
    except Exception as exc:
        logger.error("Failed to retrieve chat history for session %s: %s", session_id, type(exc).__name__)
        raise HTTPException(
            status_code=500,
            detail="Failed to retrieve conversation history",
        )

if __name__ == "__main__":
    import uvicorn
    port = int(os.getenv("PORT", 8000))
    host = os.getenv("HOST", "0.0.0.0")
    uvicorn.run("backend.main:app", host=host, port=port, reload=False)

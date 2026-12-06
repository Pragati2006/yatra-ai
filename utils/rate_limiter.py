"""
utils/rate_limiter.py

In-memory sliding-window rate limiting and ASGI request-body size protection
designed for FastAPI behind Render / Cloudflare proxies without external paid
dependencies (AUD-011).

Key security properties:
1. Trusted reverse-proxy IP extraction:
   - Never naively reads X-Forwarded-For[0], which any caller can spoof.
   - Reads from the right boundary (-TRUSTED_PROXY_HOPS) ONLY when trusted
     proxy hops >= 1; otherwise strictly uses direct socket peer host.
2. Shared-NAT fairness:
   - Authenticated/session-scoped callers are keyed by hashed caller identity so
     one abusive actor on a shared campus/hotel Wi-Fi does not lock out other
     legitimate users (while a higher shared-IP safety cap still bounds floods).
   - OTP routes use composite (IP, email) + higher per-IP ceiling.
3. Configurable limits via environment variables with safe fallback.
4. Enforces max request body bytes on both Content-Length and chunked bodies.
"""

from __future__ import annotations

import hashlib
import ipaddress
import json
import logging
import os
import threading
import time
from abc import ABC, abstractmethod
from collections import deque
from dataclasses import dataclass
from typing import Any, Deque, Dict, Optional, Tuple

from utils.http_security import build_security_headers, should_apply_no_store
from utils.logger import get_correlation_id

logger = logging.getLogger(__name__)


def _env_bool(name: str, default: bool) -> bool:
    raw = os.getenv(name)
    if raw is None or raw.strip() == "":
        return default
    return raw.strip().lower() in ("1", "true", "yes", "on")


def _env_int(name: str, default: int, minimum: int = 1) -> int:
    raw = os.getenv(name)
    if raw is None or raw.strip() == "":
        return default
    try:
        return max(minimum, int(raw.strip()))
    except ValueError:
        return default


def _is_prod_mode() -> bool:
    env = os.getenv("APP_ENV", os.getenv("ENV", "development")).strip().lower()
    return env in ("production", "prod", "live", "staging", "stage")


def get_trusted_proxy_hops() -> int:
    """
    Returns how many reverse-proxy hops append to X-Forwarded-For.
    - Reads RATE_LIMIT_TRUSTED_PROXY_HOPS explicitly when configured.
    - Defaults to 1 on Render (RENDER=true) or production mode, and 0 locally.
    """
    raw = os.getenv("RATE_LIMIT_TRUSTED_PROXY_HOPS")
    if raw is None or raw.strip() == "":
        raw = os.getenv("TRUSTED_PROXY_HOPS")
    if raw is not None and raw.strip() != "":
        try:
            return max(0, int(raw.strip()))
        except ValueError:
            return 0
    if os.getenv("RENDER", "").strip().lower() == "true" or _is_prod_mode():
        return 1
    return 0


def _normalize_ip(candidate: Optional[str]) -> Optional[str]:
    if not candidate or not isinstance(candidate, str):
        return None
    cleaned = candidate.strip()
    if not cleaned:
        return None
    # Strip optional IPv4 :port or [IPv6]:port
    if cleaned.startswith("[") and "]" in cleaned:
        cleaned = cleaned[1:cleaned.index("]")]
    elif cleaned.count(":") == 1 and "." in cleaned:
        cleaned = cleaned.split(":", 1)[0]
    try:
        return str(ipaddress.ip_address(cleaned))
    except ValueError:
        return None


def extract_client_ip(
    headers: Dict[str, str],
    direct_client_host: Optional[str],
    *,
    trusted_proxy_hops: Optional[int] = None,
) -> str:
    """
    Extracts client IP safely without trusting client-spoofed X-Forwarded-For prefixes.
    When trusted_proxy_hops == N (>0), selects the Nth entry from the RIGHT of
    X-Forwarded-For (ignoring untrusted left-hand entries injected by the client).
    """
    hops = get_trusted_proxy_hops() if trusted_proxy_hops is None else max(0, trusted_proxy_hops)
    if hops > 0:
        xff = headers.get("x-forwarded-for") or ""
        if xff:
            parts = [p.strip() for p in xff.split(",") if p.strip()]
            if len(parts) >= hops:
                candidate = parts[-hops]
                norm = _normalize_ip(candidate)
                if norm:
                    return norm
    direct_norm = _normalize_ip(direct_client_host)
    if direct_norm:
        return direct_norm
    return (direct_client_host or "unknown").strip() or "unknown"


@dataclass(frozen=True)
class RateLimitRule:
    bucket: str
    max_requests: int
    window_seconds: int
    ip_ceiling_multiplier: int = 4


def get_rate_limit_config() -> Dict[str, RateLimitRule]:
    """Reads dynamic rate limit thresholds from environment variables."""
    window = _env_int("RATE_LIMIT_WINDOW_SECONDS", 60, minimum=5)
    return {
        "otp_request": RateLimitRule(
            "otp_request",
            _env_int("RATE_LIMIT_OTP_REQUEST_PER_MIN", 8),
            window,
            ip_ceiling_multiplier=5,
        ),
        "otp_verify": RateLimitRule(
            "otp_verify",
            _env_int("RATE_LIMIT_OTP_VERIFY_PER_MIN", 10),
            window,
            ip_ceiling_multiplier=4,
        ),
        "auth": RateLimitRule(
            "auth",
            _env_int("RATE_LIMIT_AUTH_PER_MIN", 60),
            window,
            ip_ceiling_multiplier=4,
        ),
        "chat": RateLimitRule(
            "chat",
            _env_int("RATE_LIMIT_CHAT_PER_MIN", 30),
            window,
            ip_ceiling_multiplier=4,
        ),
        "itinerary_ai": RateLimitRule(
            "itinerary_ai",
            _env_int("RATE_LIMIT_ITINERARY_AI_PER_MIN", 25),
            window,
            ip_ceiling_multiplier=4,
        ),
        "booking_rpa": RateLimitRule(
            "booking_rpa",
            _env_int("RATE_LIMIT_BOOKING_PER_MIN", 25),
            window,
            ip_ceiling_multiplier=4,
        ),
        "health": RateLimitRule(
            "health",
            _env_int("RATE_LIMIT_HEALTH_PER_MIN", 300),
            window,
            ip_ceiling_multiplier=3,
        ),
        "global": RateLimitRule(
            "global",
            _env_int("RATE_LIMIT_GLOBAL_PER_MIN", 120),
            window,
            ip_ceiling_multiplier=4,
        ),
    }


def classify_route_bucket(method: str, path: str) -> str:
    p = (path or "/").lower()
    m = (method or "GET").upper()

    if p in ("/", "/api/health", "/api/health/ready"):
        return "health"
    if p == "/api/auth/request-otp":
        return "otp_request"
    if p == "/api/auth/verify-otp":
        return "otp_verify"
    if p.startswith("/api/auth"):
        return "auth"
    if p.startswith("/api/chat"):
        return "chat" if m == "POST" else "global"
    if (
        p.startswith("/api/itineraries") and ("/edit/" in p or p.endswith("/generate"))
    ) or p == "/api/yatra/itinerary/generate":
        return "itinerary_ai"
    if p.startswith("/api/yatra/confirm") or p.startswith("/api/yatra/authorize") or p.startswith("/api/yatra/rpa"):
        return "booking_rpa"
    return "global"


def extract_caller_scope(headers: Dict[str, str], client_ip: str) -> Tuple[str, bool]:
    """
    Returns (scope_key, has_distinct_token_identity).
    Using a hashed session/guest token identity avoids penalizing innocent users
    who share a NAT / Wi-Fi / CGNAT IP.
    """
    auth_hdr = headers.get("authorization") or ""
    if auth_hdr.lower().startswith("bearer "):
        tok = auth_hdr[7:].strip()
        if tok:
            digest = hashlib.sha256(tok.encode("utf-8")).hexdigest()[:16]
            return f"auth:{digest}", True

    cookie_hdr = headers.get("cookie") or ""
    if "yatra_auth_session=" in cookie_hdr:
        for seg in cookie_hdr.split(";"):
            seg = seg.strip()
            if seg.startswith("yatra_auth_session="):
                tok = seg.split("=", 1)[1].strip()
                if tok:
                    digest = hashlib.sha256(tok.encode("utf-8")).hexdigest()[:16]
                    return f"auth:{digest}", True

    guest_tok = (headers.get("x-guest-session-token") or "").strip()
    if guest_tok:
        digest = hashlib.sha256(guest_tok.encode("utf-8")).hexdigest()[:16]
        return f"guest:{digest}", True

    return f"ip:{client_ip}", False


def _configured_worker_count() -> int:
    for var in ("WEB_CONCURRENCY", "UVICORN_WORKERS", "GUNICORN_WORKERS"):
        raw = (os.getenv(var) or "").strip()
        if raw:
            try:
                return max(1, int(raw))
            except ValueError:
                pass
    return 1


def _configured_redis_url() -> str:
    return (os.getenv("RATE_LIMIT_REDIS_URL") or os.getenv("REDIS_URL") or "").strip()


class RateLimitBackend(ABC):
    """Shared-store backend contract for single-process or distributed rate limiters."""

    is_distributed: bool = False
    backend_name: str = "unknown"

    @abstractmethod
    def consume(self, key: str, limit: int, window_seconds: int, now: float) -> Tuple[bool, int, int]:
        """Consumes one token in sliding window [now - window_seconds, now]."""

    @abstractmethod
    def reset(self) -> None:
        """Clears rate-limit counters (intended for isolated test cleanup)."""


class InMemorySlidingWindowBackend(RateLimitBackend):
    """Thread-safe single-process in-memory sliding-window backend."""

    is_distributed: bool = False
    backend_name: str = "in_memory"

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._events: Dict[str, Deque[float]] = {}
        self._last_gc: float = 0.0

    def reset(self) -> None:
        with self._lock:
            self._events.clear()
            self._last_gc = 0.0

    def consume(self, key: str, limit: int, window_seconds: int, now: float) -> Tuple[bool, int, int]:
        cutoff = now - window_seconds
        with self._lock:
            if now - self._last_gc > 300.0 or len(self._events) > 10000:
                stale_keys = [
                    k for k, dq in self._events.items()
                    if not dq or dq[-1] <= cutoff
                ]
                for sk in stale_keys:
                    self._events.pop(sk, None)
                self._last_gc = now

            dq = self._events.get(key)
            if dq is None:
                dq = deque()
                self._events[key] = dq
            while dq and dq[0] <= cutoff:
                dq.popleft()

            if len(dq) >= limit:
                oldest = dq[0]
                retry_after = max(1, int(window_seconds - (now - oldest)) + 1)
                return False, 0, retry_after

            dq.append(now)
            remaining = max(0, limit - len(dq))
            return True, remaining, 0


class RedisSlidingWindowBackend(RateLimitBackend):
    """
    Optional shared-store sliding-window backend using Redis sorted sets.
    Never introduces mandatory Redis infrastructure; falls back cleanly to process-local
    memory if unavailable or unconfigured.
    """

    is_distributed: bool = True
    backend_name: str = "redis"

    def __init__(self, redis_client: Any, key_prefix: str = "yatra:rl:") -> None:
        self._client = redis_client
        self._prefix = key_prefix

    def reset(self) -> None:
        # Never wipe shared production keys blindly outside explicit test fixtures
        pass

    def consume(self, key: str, limit: int, window_seconds: int, now: float) -> Tuple[bool, int, int]:
        full_key = f"{self._prefix}{key}"
        cutoff = now - window_seconds
        member = f"{now:.6f}:{os.getpid()}:{threading.get_ident()}"
        pipe = self._client.pipeline()
        pipe.zremrangebyscore(full_key, 0, cutoff)
        pipe.zcard(full_key)
        _, current_count = pipe.execute()[:2]
        if int(current_count) >= limit:
            oldest_items = self._client.zrange(full_key, 0, 0, withscores=True)
            oldest_ts = float(oldest_items[0][1]) if oldest_items else now
            retry_after = max(1, int(window_seconds - (now - oldest_ts)) + 1)
            return False, 0, retry_after
        pipe2 = self._client.pipeline()
        pipe2.zadd(full_key, {member: now})
        pipe2.expire(full_key, int(window_seconds) + 5)
        pipe2.execute()
        remaining = max(0, limit - (int(current_count) + 1))
        return True, remaining, 0


def build_rate_limit_backend(
    backend_mode: Optional[str] = None,
    redis_url: Optional[str] = None,
    redis_client: Any = None,
) -> Tuple[RateLimitBackend, Dict[str, Any]]:
    """
    Resolves effective rate-limit backend and reports truthful deployment scope.
    Never claims globally shared enforcement when backed by process-local memory.
    """
    mode = (backend_mode or os.getenv("RATE_LIMIT_BACKEND") or "auto").strip().lower()
    url = _configured_redis_url() if redis_url is None else str(redis_url).strip()
    workers = _configured_worker_count()

    if redis_client is not None:
        backend = RedisSlidingWindowBackend(redis_client)
        return backend, {
            "backend": "redis",
            "effective_scope": "distributed",
            "distributed_shared": True,
            "workers_configured": workers,
            "multi_worker_warning": None,
            "fallback_reason": None,
        }

    wants_redis = mode == "redis" or (mode == "auto" and bool(url))
    if wants_redis and url:
        try:
            import redis  # type: ignore
            client = redis.Redis.from_url(url, socket_connect_timeout=1.5, socket_timeout=1.5)
            client.ping()
            backend = RedisSlidingWindowBackend(client)
            return backend, {
                "backend": "redis",
                "effective_scope": "distributed",
                "distributed_shared": True,
                "workers_configured": workers,
                "multi_worker_warning": None,
                "fallback_reason": None,
            }
        except Exception as exc:
            reason = f"{type(exc).__name__}"
            logger.warning(
                "Distributed Redis rate-limit backend unavailable (%s); falling back to process-local memory (NOT globally shared).",
                reason,
            )
            return InMemorySlidingWindowBackend(), {
                "backend": "in_memory",
                "effective_scope": "process_local",
                "distributed_shared": False,
                "workers_configured": workers,
                "multi_worker_warning": (
                    f"Multi-worker ({workers} workers) running with process-local fallback: "
                    "rate limits are NOT globally shared across workers."
                ) if workers > 1 else None,
                "fallback_reason": reason,
            }

    if mode == "redis" and not url:
        logger.warning(
            "RATE_LIMIT_BACKEND=redis set without REDIS_URL; falling back safely to process-local in-memory rate limiting."
        )
        fallback_reason = "REDIS_URL_NOT_CONFIGURED"
    else:
        fallback_reason = None

    warning_msg = None
    if workers > 1:
        warning_msg = (
            f"Multi-worker deployment detected ({workers} workers) without a distributed Redis store: "
            "rate limits are enforced per worker process ONLY, not globally shared."
        )
        logger.warning(warning_msg)

    return InMemorySlidingWindowBackend(), {
        "backend": "in_memory",
        "effective_scope": "process_local",
        "distributed_shared": False,
        "workers_configured": workers,
        "multi_worker_warning": warning_msg,
        "fallback_reason": fallback_reason,
    }


class SlidingWindowRateLimiter:
    """Thread-safe sliding-window rate limiter with pluggable shared-store backend."""

    def __init__(self, backend: Optional[RateLimitBackend] = None, meta: Optional[Dict[str, Any]] = None) -> None:
        if backend is None:
            resolved_backend, resolved_meta = build_rate_limit_backend()
            self._backend = resolved_backend
            self._meta = resolved_meta
        else:
            self._backend = backend
            self._meta = meta or {
                "backend": getattr(backend, "backend_name", "custom"),
                "effective_scope": "distributed" if getattr(backend, "is_distributed", False) else "process_local",
                "distributed_shared": bool(getattr(backend, "is_distributed", False)),
                "workers_configured": _configured_worker_count(),
                "multi_worker_warning": None,
                "fallback_reason": None,
            }

    def get_deployment_status(self) -> Dict[str, Any]:
        return dict(self._meta)

    def reset(self) -> None:
        self._backend.reset()

    def _consume(self, key: str, limit: int, window: int, now: float) -> Tuple[bool, int, int]:
        try:
            return self._backend.consume(key, limit, window, now)
        except Exception as exc:
            if getattr(self._backend, "is_distributed", False):
                logger.warning("Distributed rate-limiter error (%s); failing safely to process-local memory.", type(exc).__name__)
                self._backend = InMemorySlidingWindowBackend()
                self._meta["backend"] = "in_memory"
                self._meta["effective_scope"] = "process_local"
                self._meta["distributed_shared"] = False
                self._meta["fallback_reason"] = type(exc).__name__
                return self._backend.consume(key, limit, window, now)
            raise

    def check_request(
        self,
        *,
        bucket: str,
        caller_scope: str,
        has_distinct_identity: bool,
        client_ip: str,
        target_email: Optional[str] = None,
        now: Optional[float] = None,
    ) -> Tuple[bool, Dict[str, str]]:
        rules = get_rate_limit_config()
        rule = rules.get(bucket, rules["global"])
        ts = time.monotonic() if now is None else now
        scope_label = self._meta.get("effective_scope", "process_local")

        # Primary key isolates callers behind shared NAT
        if bucket in ("otp_request", "otp_verify") and target_email:
            email_digest = hashlib.sha256(target_email.strip().lower().encode("utf-8")).hexdigest()[:16]
            primary_key = f"{rule.bucket}:ip_email:{client_ip}:{email_digest}"
        else:
            primary_key = f"{rule.bucket}:{caller_scope}"

        allowed, remaining, retry_after = self._consume(
            primary_key, rule.max_requests, rule.window_seconds, ts
        )
        if not allowed:
            return False, {
                "Retry-After": str(retry_after),
                "X-RateLimit-Limit": str(rule.max_requests),
                "X-RateLimit-Remaining": "0",
                "X-RateLimit-Bucket": rule.bucket,
                "X-RateLimit-Scope": scope_label,
            }

        # Secondary shared-IP flood guard (higher ceiling so NAT peers stay unblocked)
        ip_limit = rule.max_requests * rule.ip_ceiling_multiplier
        if has_distinct_identity or (bucket in ("otp_request", "otp_verify") and target_email):
            ip_ok, _, ip_retry = self._consume(
                f"{rule.bucket}:ip_guard:{client_ip}",
                ip_limit,
                rule.window_seconds,
                ts,
            )
            if not ip_ok:
                return False, {
                    "Retry-After": str(ip_retry),
                    "X-RateLimit-Limit": str(ip_limit),
                    "X-RateLimit-Remaining": "0",
                    "X-RateLimit-Bucket": f"{rule.bucket}:ip_guard",
                    "X-RateLimit-Scope": scope_label,
                }

        return True, {
            "X-RateLimit-Limit": str(rule.max_requests),
            "X-RateLimit-Remaining": str(remaining),
            "X-RateLimit-Bucket": rule.bucket,
            "X-RateLimit-Scope": scope_label,
        }


global_rate_limiter = SlidingWindowRateLimiter()


def get_rate_limit_deployment_status() -> Dict[str, Any]:
    return global_rate_limiter.get_deployment_status()


def get_max_request_body_bytes() -> int:
    return _env_int("MAX_REQUEST_BODY_BYTES", 1_048_576, minimum=1024)


def _extract_email_hint_from_body(body_bytes: bytes) -> Optional[str]:
    if not body_bytes or len(body_bytes) > 8192:
        return None
    try:
        parsed = json.loads(body_bytes.decode("utf-8"))
        if isinstance(parsed, dict) and isinstance(parsed.get("email"), str):
            return parsed["email"].strip().lower()
    except Exception:
        return None
    return None


class RequestSecurityGuardMiddleware:
    """
    Outermost pure-ASGI middleware enforcing:
    1. Request body size limit (HTTP 413 Payload Too Large) on Content-Length & streamed chunks.
    2. Sliding-window rate limiting (HTTP 429 Too Many Requests).
    3. Security response headers across normal, streamed, PDF, error, 413, and 429 responses.
    """

    def __init__(self, app) -> None:
        self.app = app

    @staticmethod
    def _headers_dict(scope) -> Dict[str, str]:
        out: Dict[str, str] = {}
        for k, v in scope.get("headers") or []:
            try:
                out[k.decode("latin-1").lower()] = v.decode("latin-1")
            except Exception:
                continue
        return out

    async def _send_json_error(
        self,
        send,
        status_code: int,
        payload: dict,
        sec_headers: Dict[str, str],
        extra_headers: Optional[Dict[str, str]] = None,
    ) -> None:
        body = json.dumps(payload).encode("utf-8")
        merged = {
            "content-type": "application/json",
            "content-length": str(len(body)),
        }
        for hk, hv in sec_headers.items():
            merged[hk.lower()] = hv
        for hk, hv in (extra_headers or {}).items():
            merged[hk.lower()] = hv
        raw_headers = [(k.encode("latin-1"), v.encode("latin-1")) for k, v in merged.items()]
        await send({"type": "http.response.start", "status": status_code, "headers": raw_headers})
        await send({"type": "http.response.body", "body": body})

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        req_headers = self._headers_dict(scope)
        path = scope.get("path") or "/"
        method = scope.get("method") or "GET"
        scheme = scope.get("scheme") or "http"
        is_prod = _is_prod_mode()
        is_https = (
            scheme.lower() == "https"
            or (
                get_trusted_proxy_hops() > 0
                and (req_headers.get("x-forwarded-proto") or "").split(",")[-1].strip().lower() == "https"
            )
        )
        sec_headers = build_security_headers(is_prod=is_prod, is_https=is_https, path=path)
        if should_apply_no_store(method, path):
            sec_headers.setdefault("Cache-Control", "no-store")
            sec_headers.setdefault("Pragma", "no-cache")
        cid = get_correlation_id()

        # 1. Early Content-Length check -> 413 Payload Too Large
        max_bytes = get_max_request_body_bytes()
        cl_raw = req_headers.get("content-length")
        if cl_raw is not None:
            try:
                cl_val = int(cl_raw.strip())
                if cl_val < 0 or cl_val > max_bytes:
                    await self._send_json_error(
                        send,
                        413,
                        {
                            "status": "error",
                            "error_category": "PAYLOAD_TOO_LARGE",
                            "detail": f"Request payload exceeds maximum allowed size ({max_bytes} bytes).",
                            "correlation_id": cid,
                        },
                        sec_headers,
                    )
                    return
            except ValueError:
                pass

        # 2. Enforce streaming / chunked size limit and optionally peek small OTP JSON email hint
        bucket = classify_route_bucket(method, path)
        need_email_hint = bucket in ("otp_request", "otp_verify") and method.upper() == "POST"
        buffered_chunks = []
        buffered_len = 0
        body_fully_buffered = False

        if need_email_hint:
            more = True
            while more:
                msg = await receive()
                if msg["type"] != "http.request":
                    buffered_chunks.append(msg)
                    break
                chunk = msg.get("body") or b""
                buffered_len += len(chunk)
                if buffered_len > max_bytes:
                    await self._send_json_error(
                        send,
                        413,
                        {
                            "status": "error",
                            "error_category": "PAYLOAD_TOO_LARGE",
                            "detail": f"Request payload exceeds maximum allowed size ({max_bytes} bytes).",
                            "correlation_id": cid,
                        },
                        sec_headers,
                    )
                    return
                buffered_chunks.append(msg)
                more = bool(msg.get("more_body"))
            body_fully_buffered = True
            raw_body = b"".join(m.get("body") or b"" for m in buffered_chunks if m.get("type") == "http.request")
            email_hint = _extract_email_hint_from_body(raw_body)
        else:
            email_hint = None

        # 3. Rate limit check (safe fail-open on unexpected internal error so outages don't brick API)
        rl_headers: Dict[str, str] = {}
        if _env_bool("RATE_LIMIT_ENABLED", True) and method.upper() != "OPTIONS":
            try:
                direct_host = scope.get("client")[0] if scope.get("client") else None
                client_ip = extract_client_ip(req_headers, direct_host)
                caller_scope, has_distinct = extract_caller_scope(req_headers, client_ip)
                allowed, rl_headers = global_rate_limiter.check_request(
                    bucket=bucket,
                    caller_scope=caller_scope,
                    has_distinct_identity=has_distinct,
                    client_ip=client_ip,
                    target_email=email_hint,
                )
                if not allowed:
                    logger.warning(
                        "Rate limit exceeded on %s %s bucket=%s",
                        method,
                        path,
                        bucket,
                    )
                    await self._send_json_error(
                        send,
                        429,
                        {
                            "status": "rate_limited",
                            "error_category": "RATE_LIMIT_EXCEEDED",
                            "detail": "Too many requests. Please wait briefly and try again.",
                            "correlation_id": cid,
                        },
                        sec_headers,
                        extra_headers=rl_headers,
                    )
                    return
            except Exception as rl_exc:
                logger.warning("Rate limiter notice (%s); continuing safely.", type(rl_exc).__name__)

        # 4. Wrap receive() for non-OTP routes to enforce chunked body ceiling seamlessly
        received_total = 0
        replay_idx = 0

        async def guarded_receive():
            nonlocal received_total, replay_idx
            if body_fully_buffered:
                if replay_idx < len(buffered_chunks):
                    item = buffered_chunks[replay_idx]
                    replay_idx += 1
                    return item
                return {"type": "http.request", "body": b"", "more_body": False}

            msg = await receive()
            if msg["type"] == "http.request":
                received_total += len(msg.get("body") or b"")
                if received_total > max_bytes:
                    raise _PayloadTooLargeInternal(max_bytes)
            return msg

        response_started = False

        async def header_injecting_send(message):
            nonlocal response_started
            if message["type"] == "http.response.start":
                response_started = True
                existing = list(message.get("headers") or [])
                existing_keys = {k.decode("latin-1").lower() for k, _ in existing}
                for hk, hv in sec_headers.items():
                    if hk.lower() not in existing_keys:
                        existing.append((hk.lower().encode("latin-1"), hv.encode("latin-1")))
                        existing_keys.add(hk.lower())
                for hk, hv in rl_headers.items():
                    if hk.lower() not in existing_keys:
                        existing.append((hk.lower().encode("latin-1"), hv.encode("latin-1")))
                        existing_keys.add(hk.lower())
                message["headers"] = existing
            await send(message)

        try:
            await self.app(scope, guarded_receive, header_injecting_send)
        except _PayloadTooLargeInternal:
            if not response_started:
                await self._send_json_error(
                    send,
                    413,
                    {
                        "status": "error",
                        "error_category": "PAYLOAD_TOO_LARGE",
                        "detail": f"Request payload exceeds maximum allowed size ({max_bytes} bytes).",
                        "correlation_id": cid,
                    },
                    sec_headers,
                )


class _PayloadTooLargeInternal(Exception):
    def __init__(self, limit: int) -> None:
        super().__init__(str(limit))
        self.limit = limit


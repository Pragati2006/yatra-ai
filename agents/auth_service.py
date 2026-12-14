"""
agents/auth_service.py
Week 9: Optional Passwordless Email Authentication and User Data Isolation Service.

Key Architecture & Security Invariants:
1. OPTIONAL: The core application works in default Guest Mode without registration.
2. PASSWORDLESS: Zero password creation, storage, or recovery. Authenticates via 6-digit email OTP.
3. CRYPTOGRAPHIC SECURITY:
   - OTPs generated using `secrets.choice(string.digits)`.
   - Hashed with SHA-256 + secret application salt before storage; plain OTPs are NEVER stored.
   - Strict 5-minute (300-second) expiration.
   - Max 5 failed verification attempts before invalidation.
   - Rate limiting: 60-second cooldown per email between OTP requests.
   - Single-use verification: challenge is invalidated immediately upon successful verification.
   - Zero OTP values or provider credentials emitted to application logs.
4. DUAL STORAGE & RESILIENCY:
   - Primary: MongoDB Atlas user collections (`users`, `saved_itineraries`, `saved_conversations`).
   - Resiliency Fallback: Local SQLite store (`data/auth_store.db`) when MongoDB Atlas is offline.
5. SESSION SECURITY:
   - Cryptographically random session tokens (`secrets.token_urlsafe(32)`).
   - Server-side session validation. Private APIs derive user identity strictly from server session.
"""

import os
import re
import json
import uuid
import secrets
import hashlib
import hmac
import logging
import sqlite3
import socket
import threading
from abc import ABC, abstractmethod
from datetime import datetime, timezone, timedelta
from typing import Optional, Dict, Any, List, Tuple

from utils.masking import mask_email, mask_otp, mask_token, mask_sensitive_data
from utils.logger import log_event

logger = logging.getLogger(__name__)

DEV_DEFAULT_AUTH_SECRET = "yatra_secure_hmac_secret_2026_vaishno_devi"
MIN_SECRET_LENGTH = 32

_SQLITE_DELETION_LOCKS: Dict[str, threading.Lock] = {}
_SQLITE_DELETION_LOCK_GUARD = threading.Lock()


def _get_sqlite_deletion_lock(user_id: str) -> threading.Lock:
    with _SQLITE_DELETION_LOCK_GUARD:
        lock = _SQLITE_DELETION_LOCKS.get(user_id)
        if lock is None:
            lock = threading.Lock()
            _SQLITE_DELETION_LOCKS[user_id] = lock
        return lock


def _get_deletion_retry_ttl_seconds() -> int:
    raw = os.getenv("ACCOUNT_DELETION_RETRY_TTL_SECONDS", "3600").strip()
    try:
        return max(60, int(raw))
    except ValueError:
        return 3600


def _get_ai_consent_ttl_hours() -> int:
    raw = os.getenv("AI_CONSENT_TTL_HOURS", "168").strip()
    try:
        return max(1, int(raw))
    except ValueError:
        return 168


PRODUCTION_ENV_NAMES = ("production", "prod", "live")
STAGING_ENV_NAMES = ("staging", "stage")
FORBIDDEN_DEPLOYED_SECRETS = {
    DEV_DEFAULT_AUTH_SECRET,
    "replace_with_high_entropy_secret_minimum_32_characters_long",
    "replace_with_unique_staging_secret_minimum_32_characters_long",
    "your_cryptographically_secure_256_bit_hex_secret_here",
    "your_staging_cryptographically_secure_256_bit_hex_secret_here",
}


def is_production_mode() -> bool:
    env = os.getenv("APP_ENV", os.getenv("ENV", "development")).strip().lower()
    return env in PRODUCTION_ENV_NAMES


def is_staging_mode() -> bool:
    env = os.getenv("APP_ENV", os.getenv("ENV", "development")).strip().lower()
    return env in STAGING_ENV_NAMES


def is_strict_deployed_mode() -> bool:
    return is_production_mode() or is_staging_mode()


def validate_and_get_auth_secret() -> str:
    """
    Validates and retrieves the server-side HMAC secret for OTP hashing and authentication.
    - In production or staging mode (APP_ENV in ('production', 'prod', 'live', 'staging', 'stage')):
      - Must be explicitly configured via AUTH_HMAC_SECRET or AUTH_SALT.
      - Must NOT use the development default fallback or template placeholders.
      - Must be at least 32 characters long.
      - Raises RuntimeError if missing, default, placeholder, or weak.
    - In development mode:
      - Uses configured secret if present, otherwise safely falls back to DEV_DEFAULT_AUTH_SECRET.
    - Never logs the secret value.
    """
    is_prod = is_production_mode()
    is_staging = is_staging_mode()
    is_strict = is_prod or is_staging
    mode_label = "staging" if is_staging and not is_prod else "production"
    secret = os.getenv("AUTH_HMAC_SECRET", os.getenv("AUTH_SALT", "")).strip()

    if is_strict:
        if not secret:
            raise RuntimeError(
                f"CRITICAL DEPLOYMENT ERROR: AUTH_HMAC_SECRET (or AUTH_SALT) must be explicitly "
                f"configured in {mode_label} mode. Refusing to start with missing authentication secret."
            )
        if secret in FORBIDDEN_DEPLOYED_SECRETS:
            raise RuntimeError(
                f"CRITICAL DEPLOYMENT ERROR: AUTH_HMAC_SECRET is using the insecure development default salt or template placeholder. "
                f"A unique, high-entropy {mode_label} secret (minimum 32 characters) must be configured."
            )
        if len(secret) < MIN_SECRET_LENGTH:
            raise RuntimeError(
                f"CRITICAL DEPLOYMENT ERROR: AUTH_HMAC_SECRET is too short ({len(secret)} chars). "
                f"{mode_label.capitalize()} requires a strong secret of at least {MIN_SECRET_LENGTH} characters."
            )
        return secret

    return secret if secret else DEV_DEFAULT_AUTH_SECRET


# Server-side HMAC secret retrieval (fail-closed in production/staging; dev fallback only in non-deployed environments)
def _get_active_auth_secret() -> str:
    """
    Returns the validated auth HMAC secret.
    In production and staging modes, missing/weak/default secrets ALWAYS fail closed via RuntimeError.
    Development fallback is strictly limited to local development/test environments.
    """
    return validate_and_get_auth_secret()


AUTH_HMAC_SECRET = _get_active_auth_secret()
AUTH_SALT = AUTH_HMAC_SECRET
OTP_EXPIRY_SECONDS = 300  # 5 minutes
RESEND_COOLDOWN_SECONDS = 60  # 1 minute
MAX_VERIFICATION_ATTEMPTS = 5
SESSION_TTL_DAYS = 7

from pathlib import Path

try:
    from config import AUTH_DB_PATH
    DEFAULT_AUTH_DB_PATH = str(AUTH_DB_PATH)
except ImportError:
    PROJECT_ROOT = Path(__file__).resolve().parent.parent
    DEFAULT_AUTH_DB_DIR = os.getenv("DATA_DIR", str(PROJECT_ROOT / "data"))
    DEFAULT_AUTH_DB_PATH = os.getenv("AUTH_DB_PATH", os.path.join(DEFAULT_AUTH_DB_DIR, "auth_store.db"))


# -----------------------------------------------------------------------------
# 1. Email Normalization & Validation
# -----------------------------------------------------------------------------

EMAIL_REGEX = re.compile(r"^[a-zA-Z0-9_.+-]+@[a-zA-Z0-9-]+\.[a-zA-Z0-9-.]+$")


def normalize_email(email: str) -> str:
    """Normalizes an email address to lowercase stripped form."""
    if not email:
        return ""
    return email.strip().lower()


def validate_email_format(email: str) -> bool:
    """Validates whether email satisfies basic standard format."""
    normalized = normalize_email(email)
    if not normalized or len(normalized) > 254:
        return False
    return bool(EMAIL_REGEX.match(normalized))


def generate_secure_otp(length: int = 6) -> str:
    """Generates a cryptographically random numeric OTP."""
    digits = "0123456789"
    return "".join(secrets.choice(digits) for _ in range(length))


def _encode_b64url(data: bytes) -> str:
    import base64
    return base64.urlsafe_b64encode(data).decode("ascii").rstrip("=")


def _decode_b64url(text: str) -> bytes:
    import base64
    pad = "=" * (-len(text) % 4)
    return base64.urlsafe_b64decode(text + pad)


def issue_ai_consent_token(
    consent_id: str,
    subject_key: str,
    ai_disclosure_version: str,
    *,
    user_id: Optional[str] = None,
    session_id: Optional[str] = None,
    expires_at: Optional[str] = None,
) -> str:
    """
    Issues a server-signed capability token bound to a persisted AI disclosure consent record,
    explicit subject identity (authenticated user_id OR bound guest session_id), version, and TTL.
    """
    exp_iso = expires_at or (
        datetime.now(timezone.utc) + timedelta(hours=_get_ai_consent_ttl_hours())
    ).isoformat()
    payload_obj: Dict[str, str] = {
        "cid": str(consent_id),
        "sub": str(subject_key),
        "ver": str(ai_disclosure_version),
        "exp": str(exp_iso),
    }
    if user_id:
        payload_obj["uid"] = str(user_id)
    if session_id:
        payload_obj["sid"] = str(session_id)

    payload_bytes = json.dumps(
        payload_obj,
        separators=(",", ":"),
        sort_keys=True,
    ).encode("utf-8")
    b64_payload = _encode_b64url(payload_bytes)
    secret = validate_and_get_auth_secret().encode("utf-8")
    sig = hmac.new(secret, f"ai-consent:{b64_payload}".encode("utf-8"), hashlib.sha256).hexdigest()
    return f"{b64_payload}.{sig}"


def parse_and_verify_ai_consent_token(token: str) -> Optional[Dict[str, Optional[str]]]:
    """Verifies HMAC signature and bounded expiration of an AI disclosure consent token."""
    if not token or not isinstance(token, str) or "." not in token:
        return None
    parts = token.strip().split(".", 1)
    if len(parts) != 2 or not parts[0] or not parts[1]:
        return None
    b64_payload, sig = parts
    try:
        secret = validate_and_get_auth_secret().encode("utf-8")
        expected = hmac.new(secret, f"ai-consent:{b64_payload}".encode("utf-8"), hashlib.sha256).hexdigest()
        if not hmac.compare_digest(expected, sig):
            return None
        parsed = json.loads(_decode_b64url(b64_payload).decode("utf-8"))
        if not isinstance(parsed, dict) or not parsed.get("cid") or not parsed.get("ver") or not parsed.get("exp"):
            return None
        if datetime.now(timezone.utc) > datetime.fromisoformat(str(parsed["exp"])):
            return None
        return {
            "consent_id": str(parsed["cid"]),
            "subject_key": str(parsed.get("sub") or ""),
            "ai_disclosure_version": str(parsed["ver"]),
            "user_id": str(parsed["uid"]) if parsed.get("uid") else None,
            "session_id": str(parsed["sid"]) if parsed.get("sid") else None,
            "expires_at": str(parsed["exp"]),
        }
    except Exception:
        return None


def compute_otp_hmac(plain_otp: str, normalized_email: str, created_at: str = "") -> str:
    """
    Computes a cryptographically secure HMAC-SHA256 signature for OTP verification.
    Uses server-side secret (AUTH_HMAC_SECRET), challenge-specific data (normalized email, creation timestamp, purpose),
    and constant-time comparison properties.
    """
    secret = validate_and_get_auth_secret().encode("utf-8")
    payload = f"purpose=otp-verification:email={normalized_email}:created_at={created_at}:otp={plain_otp}".encode("utf-8")
    return hmac.new(secret, payload, hashlib.sha256).hexdigest()


def hash_otp(plain_otp: str, normalized_email: str, created_at: str = "") -> str:
    """Backward-compatible wrapper routing to compute_otp_hmac."""
    return compute_otp_hmac(plain_otp, normalized_email, created_at)


def hash_session_token(raw_token: str) -> str:
    """
    Computes a cryptographic SHA-256 digest of a 256-bit bearer session token.
    Raw bearer tokens are never persisted to SQLite or MongoDB.
    """
    if not raw_token:
        return ""
    payload = f"purpose=session-token:{raw_token}".encode("utf-8")
    return hashlib.sha256(payload).hexdigest()


# -----------------------------------------------------------------------------
# 2. Email Provider Abstraction
# -----------------------------------------------------------------------------

class BaseEmailProvider(ABC):
    """Abstract base class for email delivery providers."""

    @abstractmethod
    def send_otp(self, to_email: str, otp_code: str) -> bool:
        """Sends verification code to recipient."""
        pass


class MockEmailProvider(BaseEmailProvider):
    """
    In-memory mock email provider for development and automated testing.
    Keeps sent messages in an internal list for test assertions without external SMTP dependencies.
    """

    def __init__(self):
        self.outbox: List[Dict[str, Any]] = []

    def send_otp(self, to_email: str, otp_code: str) -> bool:
        self.outbox.append({
            "to": to_email,
            "otp": otp_code,
            "timestamp": datetime.now(timezone.utc).isoformat(),
        })
        # Log delivery without leaking OTP in logs (with masked email)
        logger.info("MockEmailProvider: Dispatched verification code to %s (outbox count: %d)", mask_email(to_email), len(self.outbox))
        return True

    def get_latest_otp_for(self, to_email: str) -> Optional[str]:
        """Test inspection method: retrieves the most recent OTP sent to to_email."""
        normalized = normalize_email(to_email)
        for msg in reversed(self.outbox):
            if normalize_email(msg["to"]) == normalized:
                return msg["otp"]
        return None

    def clear(self):
        """Clears the mock outbox."""
        self.outbox.clear()


def _is_placeholder_config_value(val: Optional[str]) -> bool:
    """Returns True if an email host, credential, or address contains unreplaced template placeholders."""
    cleaned = str(val or "").strip()
    if not cleaned:
        return True
    lower = cleaned.lower()
    return any(
        marker in lower
        for marker in ("<", ">", "replace_with", "your_", "your-", "placeholder", "changeme")
    )


class UnconfiguredEmailProvider(BaseEmailProvider):
    """Fail-closed placeholder returned when staging lacks an explicit supported EMAIL_PROVIDER."""

    def __init__(self, reason: str = "Explicit EMAIL_PROVIDER is not configured for staging."):
        self.reason = reason

    @property
    def provider_name(self) -> str:
        return "unconfigured"

    def is_configured(self) -> bool:
        return False

    def get_diagnostics(self) -> Dict[str, Any]:
        return {
            "configured": False,
            "provider": "unconfigured",
            "reason": self.reason,
        }

    def send_otp(self, to_email: str, otp_code: str) -> bool:
        logger.warning("Email dispatch blocked: %s", self.reason)
        return False


class SMTPEmailProvider(BaseEmailProvider):
    """Production SMTP email provider reading credentials safely from environment."""

    def __init__(self):
        self.smtp_host = os.getenv("SMTP_HOST") or os.getenv("EMAIL_HOST") or os.getenv("MAIL_SERVER")
        raw_port = os.getenv("SMTP_PORT") or os.getenv("EMAIL_PORT") or os.getenv("MAIL_PORT") or "587"
        try:
            self.smtp_port = int(raw_port)
        except Exception:
            self.smtp_port = 587
        self.smtp_user = os.getenv("SMTP_USER") or os.getenv("SMTP_USERNAME") or os.getenv("EMAIL_HOST_USER") or os.getenv("MAIL_USERNAME")
        self.smtp_pass = os.getenv("SMTP_PASSWORD") or os.getenv("SMTP_PASS") or os.getenv("EMAIL_HOST_PASSWORD") or os.getenv("MAIL_PASSWORD")
        self.from_email = os.getenv("SMTP_FROM_EMAIL") or os.getenv("SMTP_FROM") or os.getenv("DEFAULT_FROM_EMAIL") or "noreply@yatra-ai.org"
        raw_secure = (os.getenv("SMTP_SECURE") or os.getenv("SMTP_SSL") or "").lower()
        self.use_ssl = (self.smtp_port == 465) or (raw_secure in ("ssl", "true", "1"))

    def is_configured(self) -> bool:
        """Returns True if required non-placeholder SMTP host and authentication credentials exist."""
        if _is_placeholder_config_value(self.smtp_host) or _is_placeholder_config_value(self.smtp_user) or _is_placeholder_config_value(self.smtp_pass):
            return False
        if _is_placeholder_config_value(self.from_email) or "@" not in str(self.from_email or ""):
            return False
        if str(self.smtp_host or "").strip().lower() == "sandbox.smtp.example.org":
            return False
        return True

    def get_diagnostics(self) -> Dict[str, Any]:
        """Safe diagnostics dictionary omitting any secrets/passwords."""
        return {
            "configured": self.is_configured(),
            "smtp_host": self.smtp_host or "(not configured)",
            "smtp_port": self.smtp_port,
            "has_user": bool(self.smtp_user),
            "has_password": bool(self.smtp_pass),
            "from_email": self.from_email,
            "use_ssl": self.use_ssl,
        }

    def send_otp(self, to_email: str, otp_code: str) -> bool:
        if not self.is_configured():
            logger.warning("SMTP credentials not configured in environment.")
            return False

        import smtplib
        from email.mime.text import MIMEText

        subject = "Your Vaishno Devi Yatra Verification Code"
        body = (
            f"Jai Mata Di!\n\n"
            f"Your one-time verification code is: {otp_code}\n\n"
            f"This code will expire in 5 minutes. Do not share this code with anyone.\n"
            f"If you did not request this code, you can safely ignore this email.\n"
        )
        msg = MIMEText(body)
        msg["Subject"] = subject
        msg["From"] = self.from_email
        msg["To"] = to_email

        try:
            if self.use_ssl:
                with smtplib.SMTP_SSL(self.smtp_host, self.smtp_port, timeout=5) as server:
                    server.login(self.smtp_user, self.smtp_pass)
                    server.send_message(msg)
            else:
                with smtplib.SMTP(self.smtp_host, self.smtp_port, timeout=5) as server:
                    server.starttls()
                    server.login(self.smtp_user, self.smtp_pass)
                    server.send_message(msg)
            logger.info("SMTPEmailProvider: Verification email delivered to %s", mask_email(to_email))
            return True
        except Exception as exc:
            logger.error("SMTPEmailProvider: Failed to send email to %s: %s", mask_email(to_email), type(exc).__name__)
            return False


class BrevoEmailProvider(BaseEmailProvider):
    """
    Production HTTPS Transactional Email Provider via Brevo API.
    Endpoint: POST https://api.brevo.com/v3/smtp/email
    Authentication: api-key header
    Bypasses cloud host outbound SMTP port restrictions (e.g. Render Free port 587/465 blocks).
    """

    DEFAULT_ENDPOINT = "https://api.brevo.com/v3/smtp/email"
    DEFAULT_TIMEOUT_SECONDS = 10.0

    def __init__(self):
        self.api_key = (os.getenv("BREVO_API_KEY") or "").strip()
        self.from_email = (
            os.getenv("BREVO_FROM_EMAIL")
            or os.getenv("BREVO_SENDER_EMAIL")
            or os.getenv("SMTP_FROM_EMAIL")
            or os.getenv("DEFAULT_FROM_EMAIL")
            or "noreply@yatra-ai.org"
        ).strip()
        self.from_name = (
            os.getenv("BREVO_FROM_NAME")
            or os.getenv("DEFAULT_FROM_NAME")
            or "Yatra AI — Vaishno Devi Assistant"
        ).strip()
        self.endpoint = os.getenv("BREVO_API_URL") or self.DEFAULT_ENDPOINT
        try:
            self.timeout = float(os.getenv("BREVO_TIMEOUT_SECONDS", str(self.DEFAULT_TIMEOUT_SECONDS)))
        except (ValueError, TypeError):
            self.timeout = self.DEFAULT_TIMEOUT_SECONDS

    @property
    def provider_name(self) -> str:
        return "brevo"

    def is_configured(self) -> bool:
        """Returns True if non-placeholder BREVO_API_KEY and valid from_email exist."""
        if _is_placeholder_config_value(self.api_key) or _is_placeholder_config_value(self.from_email):
            return False
        return bool(self.api_key and self.from_email and "@" in self.from_email)

    def get_diagnostics(self) -> Dict[str, Any]:
        """Safe diagnostics dictionary disclosing zero credentials or keys."""
        return {
            "configured": self.is_configured(),
            "provider": "brevo_https",
            "endpoint": self.endpoint,
            "has_api_key": bool(self.api_key),
            "from_email": self.from_email,
            "from_name": self.from_name,
            "timeout_seconds": self.timeout,
        }

    def send_otp(self, to_email: str, otp_code: str) -> bool:
        if not self.is_configured():
            logger.warning("Brevo credentials not configured in environment (BREVO_API_KEY missing).")
            return False

        import urllib.request
        import urllib.error

        subject = "Your Vaishno Devi Yatra Verification Code"
        text_content = (
            f"Jai Mata Di!\n\n"
            f"Your one-time verification code is: {otp_code}\n\n"
            f"This code will expire in 5 minutes. Do not share this code with anyone.\n"
            f"If you did not request this code, you can safely ignore this email.\n\n"
            f"— Yatra AI (Shri Mata Vaishno Devi Assistant)\n"
        )
        html_content = (
            f'<div style="font-family: -apple-system, BlinkMacSystemFont, \'Segoe UI\', Roboto, sans-serif; '
            f'max-width: 540px; margin: 0 auto; padding: 24px; border: 1px solid #E9DED6; '
            f'border-radius: 12px; background-color: #FFFCF9; color: #4A3B32;">\n'
            f'  <div style="text-align: center; margin-bottom: 20px;">\n'
            f'    <h2 style="color: #54152D; margin: 0 0 6px 0; font-size: 22px;">Jai Mata Di! 🙏</h2>\n'
            f'    <p style="color: #A3826C; font-size: 13px; margin: 0; font-weight: 500;">Yatra AI Devotee Sign In</p>\n'
            f'  </div>\n'
            f'  <p style="font-size: 15px; line-height: 1.5; margin: 0 0 16px 0;">'
            f'Your one-time verification code for Shri Mata Vaishno Devi Yatra AI is:</p>\n'
            f'  <div style="background-color: #F0E3E7; border: 1px solid #E9DED6; border-radius: 8px; '
            f'padding: 16px; text-align: center; margin: 20px 0;">\n'
            f'    <span style="font-size: 32px; font-weight: 700; letter-spacing: 6px; color: #54152D; font-family: monospace;">'
            f'{otp_code}</span>\n'
            f'  </div>\n'
            f'  <p style="font-size: 13px; color: #7D6B5D; line-height: 1.4; margin: 0 0 12px 0;">'
            f'⏳ This code will expire in <strong>5 minutes</strong>. For your security, do not share this code with anyone.</p>\n'
            f'  <p style="font-size: 12px; color: #A3826C; line-height: 1.4; margin: 16px 0 0 0; '
            f'border-top: 1px solid #E9DED6; padding-top: 12px;">'
            f'If you did not request this verification code, please ignore this email.</p>\n'
            f'</div>'
        )

        payload = {
            "sender": {
                "name": self.from_name,
                "email": self.from_email,
            },
            "to": [
                {
                    "email": to_email,
                }
            ],
            "subject": subject,
            "textContent": text_content,
            "htmlContent": html_content,
        }

        data_bytes = json.dumps(payload).encode("utf-8")
        headers = {
            "api-key": self.api_key,
            "Content-Type": "application/json",
            "Accept": "application/json",
            "User-Agent": "YatraAI-Backend/1.0",
        }

        req = urllib.request.Request(
            self.endpoint,
            data=data_bytes,
            headers=headers,
            method="POST",
        )

        try:
            with urllib.request.urlopen(req, timeout=self.timeout) as resp:
                resp_bytes = resp.read()
                try:
                    resp_json = json.loads(resp_bytes.decode("utf-8"))
                    message_id = resp_json.get("messageId", "ok")
                except Exception:
                    message_id = "accepted"

                logger.info(
                    "BrevoEmailProvider: Verification email accepted by Brevo for %s (status: %d, id: %s)",
                    mask_email(to_email),
                    resp.status,
                    message_id,
                )
                return True
        except urllib.error.HTTPError as http_err:
            err_body = ""
            try:
                raw_body = http_err.read().decode("utf-8", errors="replace")
                err_json = json.loads(raw_body)
                err_code = err_json.get("code", "")
                err_msg = err_json.get("message", "")
                err_body = f"[{err_code}] {err_msg}" if err_code else err_msg[:120]
            except Exception:
                pass

            logger.error(
                "BrevoEmailProvider: HTTP %d (%s) from Brevo API for %s: %s",
                http_err.code,
                http_err.reason,
                mask_email(to_email),
                err_body or "(no detail)",
            )
            return False
        except urllib.error.URLError as url_err:
            logger.error(
                "BrevoEmailProvider: Network error connecting to Brevo API for %s: %s",
                mask_email(to_email),
                type(url_err.reason).__name__,
            )
            return False
        except (TimeoutError, socket.timeout):
            logger.error(
                "BrevoEmailProvider: Request timed out after %.1fs for %s",
                self.timeout,
                mask_email(to_email),
            )
            return False
        except Exception as exc:
            logger.error(
                "BrevoEmailProvider: Unexpected error sending email to %s: %s",
                mask_email(to_email),
                type(exc).__name__,
            )
            return False


def validate_email_configuration() -> Dict[str, Any]:
    """Safe configuration helper inspecting whether email dispatch is ready in this environment."""
    provider = get_email_provider()
    if hasattr(provider, "get_diagnostics"):
        return provider.get_diagnostics()
    return {
        "configured": True,
        "provider": "mock_development",
    }


def validate_smtp_configuration() -> Dict[str, Any]:
    """Backward-compatible alias for validate_email_configuration."""
    return validate_email_configuration()


def get_email_provider_readiness() -> str:
    """Safe readiness string for health checks, disclosing zero secrets."""
    provider = get_email_provider()
    if hasattr(provider, "is_configured") and provider.is_configured():
        return f"ready_{getattr(provider, 'provider_name', 'email')}"
    if isinstance(provider, MockEmailProvider):
        return "ready_mock_dev"
    return "unconfigured"


# Global email provider singleton (defaults to None; dynamically resolves if unset)
_email_provider: Optional[BaseEmailProvider] = None


def get_email_provider() -> BaseEmailProvider:
    global _email_provider
    if _email_provider is not None:
        return _email_provider

    provider_choice = os.getenv("EMAIL_PROVIDER", "").strip().lower()
    if provider_choice == "brevo":
        _email_provider = BrevoEmailProvider()
    elif provider_choice == "smtp":
        _email_provider = SMTPEmailProvider()
    elif provider_choice == "mock":
        _email_provider = MockEmailProvider()
    elif is_staging_mode():
        # Staging requires an explicit supported EMAIL_PROVIDER ('brevo' or 'smtp');
        # never silently probe or fall back to an implicit production email config.
        reason = (
            f"Unsupported EMAIL_PROVIDER '{provider_choice}' for staging."
            if provider_choice
            else "Missing explicit EMAIL_PROVIDER in staging (expected 'brevo' or 'smtp')."
        )
        _email_provider = UnconfiguredEmailProvider(reason)
    elif is_strict_deployed_mode():
        # In production mode: Brevo HTTPS is the primary transactional email delivery mechanism
        # SMTPEmailProvider is retained strictly if SMTP_HOST is explicitly configured and BREVO_API_KEY is not
        if os.getenv("BREVO_API_KEY"):
            _email_provider = BrevoEmailProvider()
        elif os.getenv("SMTP_HOST"):
            _email_provider = SMTPEmailProvider()
        else:
            _email_provider = BrevoEmailProvider()
    else:
        # Development / test mode defaults to safe in-memory mock provider
        _email_provider = MockEmailProvider()
    return _email_provider


def set_email_provider(provider: Optional[BaseEmailProvider]):
    global _email_provider
    _email_provider = provider


# -----------------------------------------------------------------------------
# 3. Persistent Local Store & Schema Management
# -----------------------------------------------------------------------------

def _migrate_legacy_sqlite_sessions(cursor: sqlite3.Cursor) -> int:
    """
    Safely migrates legacy plaintext rows in auth_sessions to keyed HMAC-SHA256 hashes.
    Expired legacy sessions are deleted; active ones are replaced in-place with token_hash.
    """
    now = datetime.now(timezone.utc)
    cursor.execute("SELECT session_token, expires_at FROM auth_sessions WHERE token_hash IS NULL OR token_hash = ''")
    legacy_rows = cursor.fetchall()
    migrated = 0
    for raw_tok, exp_str in legacy_rows:
        try:
            is_expired = now > datetime.fromisoformat(exp_str)
        except Exception:
            is_expired = True
        if is_expired or not raw_tok:
            cursor.execute("DELETE FROM auth_sessions WHERE session_token = ?", (raw_tok,))
            continue
        t_hash = hash_session_token(raw_tok)
        cursor.execute(
            "UPDATE auth_sessions SET session_token = ?, token_hash = ? WHERE session_token = ?",
            (t_hash, t_hash, raw_tok),
        )
        migrated += 1
    return migrated


def init_auth_db(db_path: Optional[str] = None) -> None:
    """Initializes local SQLite tables for authentication challenges, sessions, and fallback user data."""
    actual_path = db_path or DEFAULT_AUTH_DB_PATH
    os.makedirs(os.path.dirname(actual_path), exist_ok=True)

    with sqlite3.connect(actual_path, timeout=10.0) as conn:
        cursor = conn.cursor()
        # 1. OTP Challenges Table (Hashed OTP storage only)
        cursor.execute(
            """
            CREATE TABLE IF NOT EXISTS otp_challenges (
                email TEXT PRIMARY KEY,
                otp_hash TEXT NOT NULL,
                attempts INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL,
                expires_at TEXT NOT NULL,
                last_requested_at TEXT NOT NULL
            );
            """
        )
        # 2. Server-side Authenticated Sessions (hashed tokens only)
        cursor.execute(
            """
            CREATE TABLE IF NOT EXISTS auth_sessions (
                session_token TEXT PRIMARY KEY,
                token_hash TEXT,
                user_id TEXT NOT NULL,
                email TEXT NOT NULL,
                created_at TEXT NOT NULL,
                expires_at TEXT NOT NULL
            );
            """
        )
        try:
            cursor.execute("ALTER TABLE auth_sessions ADD COLUMN token_hash TEXT")
        except Exception:
            pass
        cursor.execute(
            """
            CREATE INDEX IF NOT EXISTS idx_auth_sessions_user
            ON auth_sessions (user_id);
            """
        )
        cursor.execute(
            """
            CREATE UNIQUE INDEX IF NOT EXISTS idx_auth_sessions_token_hash
            ON auth_sessions (token_hash);
            """
        )
        # Safe startup migration for legacy plaintext session rows in SQLite
        _migrate_legacy_sqlite_sessions(cursor)
        # 3. Users Table (Local fallback and profile cache)
        cursor.execute(
            """
            CREATE TABLE IF NOT EXISTS users (
                user_id TEXT PRIMARY KEY,
                email TEXT UNIQUE NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                preferences_json TEXT
            );
            """
        )
        # 4. Saved Itineraries Table
        cursor.execute(
            """
            CREATE TABLE IF NOT EXISTS saved_itineraries (
                itinerary_id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL,
                title TEXT NOT NULL,
                created_at TEXT NOT NULL,
                data_json TEXT NOT NULL
            );
            """
        )
        cursor.execute(
            """
            CREATE INDEX IF NOT EXISTS idx_saved_itineraries_user
            ON saved_itineraries (user_id);
            """
        )
        for stmt in (
            "ALTER TABLE saved_itineraries ADD COLUMN updated_at TEXT",
            "ALTER TABLE saved_itineraries ADD COLUMN revision INTEGER NOT NULL DEFAULT 1",
            "ALTER TABLE saved_itineraries ADD COLUMN source_key TEXT",
            "ALTER TABLE saved_itineraries ADD COLUMN edit_history_json TEXT",
        ):
            try:
                cursor.execute(stmt)
            except Exception:
                pass
        cursor.execute(
            """
            CREATE TABLE IF NOT EXISTS itinerary_members (
                itinerary_id TEXT NOT NULL,
                user_id TEXT NOT NULL,
                role TEXT NOT NULL,
                added_by TEXT,
                created_at TEXT NOT NULL,
                revoked_at TEXT,
                PRIMARY KEY (itinerary_id, user_id)
            );
            """
        )
        cursor.execute(
            "CREATE INDEX IF NOT EXISTS idx_itin_members_user ON itinerary_members (user_id, revoked_at);"
        )
        cursor.execute(
            """
            CREATE TABLE IF NOT EXISTS itinerary_invites (
                invite_id TEXT PRIMARY KEY,
                itinerary_id TEXT NOT NULL,
                token_hash TEXT UNIQUE NOT NULL,
                role TEXT NOT NULL,
                created_by TEXT NOT NULL,
                created_at TEXT NOT NULL,
                expires_at TEXT NOT NULL,
                revoked_at TEXT,
                use_count INTEGER NOT NULL DEFAULT 0
            );
            """
        )
        cursor.execute(
            "CREATE INDEX IF NOT EXISTS idx_itin_invites_itin ON itinerary_invites (itinerary_id, revoked_at);"
        )
        # 5. Saved Conversations Table
        cursor.execute(
            """
            CREATE TABLE IF NOT EXISTS saved_conversations (
                conversation_id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL,
                title TEXT NOT NULL,
                created_at TEXT NOT NULL,
                messages_json TEXT NOT NULL
            );
            """
        )
        cursor.execute(
            """
            CREATE INDEX IF NOT EXISTS idx_saved_conversations_user
            ON saved_conversations (user_id);
            """
        )
        try:
            cursor.execute("ALTER TABLE saved_conversations ADD COLUMN updated_at TEXT")
        except Exception:
            pass
        try:
            cursor.execute("ALTER TABLE saved_conversations ADD COLUMN metadata_json TEXT")
        except Exception:
            pass
        # 6. User Bookings Table (Persistent simulated booking records associated with user_id)
        cursor.execute(
            """
            CREATE TABLE IF NOT EXISTS user_bookings (
                booking_id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL,
                session_id TEXT,
                plan_version INTEGER DEFAULT 1,
                user_name TEXT NOT NULL,
                pax_count INTEGER NOT NULL DEFAULT 1,
                slot_date TEXT NOT NULL,
                category TEXT NOT NULL,
                slot_time TEXT,
                transport_mode TEXT,
                transport_info TEXT,
                hotel_name TEXT,
                total_price REAL NOT NULL DEFAULT 0.0,
                payment_status TEXT NOT NULL DEFAULT 'COMPLETED_SANDBOX',
                status TEXT NOT NULL DEFAULT 'SIMULATED_ISSUED',
                created_at TEXT NOT NULL,
                receipt_json TEXT
            );
            """
        )
        cursor.execute(
            """
            CREATE INDEX IF NOT EXISTS idx_user_bookings_user
            ON user_bookings (user_id);
            """
        )
        cursor.execute(
            """
            CREATE INDEX IF NOT EXISTS idx_user_bookings_created
            ON user_bookings (created_at DESC);
            """
        )
        # 7. Privacy Policy / Terms / AI Disclosure Consents Table (AUD-006 / AUD-015)
        cursor.execute(
            """
            CREATE TABLE IF NOT EXISTS policy_consents (
                consent_id TEXT PRIMARY KEY,
                subject_key TEXT NOT NULL,
                user_id TEXT,
                policy_version TEXT,
                terms_version TEXT,
                ai_disclosure_version TEXT,
                is_adult_confirmed INTEGER NOT NULL DEFAULT 0,
                scope TEXT NOT NULL,
                accepted_at TEXT NOT NULL
            );
            """
        )
        cursor.execute(
            """
            CREATE INDEX IF NOT EXISTS idx_policy_consents_user
            ON policy_consents (user_id, accepted_at DESC);
            """
        )
        cursor.execute(
            """
            CREATE INDEX IF NOT EXISTS idx_otp_challenges_expires
            ON otp_challenges (expires_at);
            """
        )
        cursor.execute(
            """
            CREATE INDEX IF NOT EXISTS idx_auth_sessions_expires
            ON auth_sessions (expires_at);
            """
        )
        # 8. Failure-Safe Account Deletion Tombstones (supports bounded retry after partial failure)
        cursor.execute(
            """
            CREATE TABLE IF NOT EXISTS account_deletions (
                user_id TEXT PRIMARY KEY,
                status TEXT NOT NULL,
                retry_token_hash TEXT,
                retry_token_expires_at TEXT,
                failed_stages_json TEXT,
                last_error TEXT,
                extra_sids_json TEXT,
                requested_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            """
        )
        cursor.execute("PRAGMA table_info(account_deletions)")
        del_cols = [c[1] for c in cursor.fetchall()]
        if "retry_token_expires_at" not in del_cols:
            cursor.execute("ALTER TABLE account_deletions ADD COLUMN retry_token_expires_at TEXT")
        cursor.execute(
            """
            CREATE INDEX IF NOT EXISTS idx_account_deletions_retry
            ON account_deletions (retry_token_hash);
            """
        )
        # 9. Multi-worker coordination lease for periodic retention purge (AUD-017)
        cursor.execute(
            """
            CREATE TABLE IF NOT EXISTS retention_purge_lease (
                lease_name TEXT PRIMARY KEY,
                owner_worker TEXT NOT NULL,
                last_run_at TEXT NOT NULL
            );
            """
        )
        conn.commit()


# -----------------------------------------------------------------------------
# 4. Authentication Service Implementation
# -----------------------------------------------------------------------------

_LANG_META_KEYS = ("detected_language", "response_language", "tts_locale")


def _preserve_lang_metadata(msg: Dict[str, Any], base_meta: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """Preserves detected_language, response_language, and tts_locale without overwriting non-empty keys."""
    raw_meta = msg.get("metadata")
    if isinstance(raw_meta, dict):
        meta = dict(raw_meta)
    elif base_meta is not None:
        meta = dict(base_meta)
    else:
        meta = {}
    for key in _LANG_META_KEYS:
        if meta.get(key):
            continue
        val = msg.get(key)
        if val is not None and val != "":
            meta[key] = val
    return meta


def derive_conversation_title(messages: List[Dict[str, Any]], fallback: str = "Yatra Consultation Chat") -> str:
    """Derives a concise, meaningful title from the first user prompt or intent."""
    if not messages:
        return fallback
    for m in messages:
        if m.get("role") == "user" and m.get("content"):
            content = str(m.get("content", "")).strip()
            first_line = content.split("\n")[0].strip()
            if first_line:
                if len(first_line) > 50:
                    return first_line[:47].rstrip() + "..."
                return first_line
    return fallback


def _derive_user_display_name(email: Optional[str], prefs: Optional[Dict[str, Any]] = None) -> str:
    if isinstance(prefs, dict):
        explicit = prefs.get("name") or prefs.get("full_name")
        if explicit and str(explicit).strip():
            return str(explicit).strip()
    raw = str(email or "").strip()
    if "@" in raw:
        local = raw.split("@", 1)[0].replace(".", " ").replace("_", " ").replace("-", " ").strip()
        if local:
            return " ".join(w.capitalize() for w in local.split())
    return "Pilgrim Devotee"


class AuthService:
    """Core service managing passwordless email OTP authentication and user data."""

    def __init__(self, db_path: Optional[str] = None):
        self.db_path = db_path or DEFAULT_AUTH_DB_PATH
        if is_strict_deployed_mode():
            validate_and_get_auth_secret()
        if self.is_mongodb():
            try:
                from agents import mongo_store
                mongo_store.ensure_indexes()
            except Exception as exc:
                logger.warning("MongoDB index initialization notice: %s", exc)
        else:
            init_auth_db(self.db_path)

    def is_mongodb(self) -> bool:
        """Checks if MongoDB persistence backend is active."""
        try:
            from agents import mongo_store
            return mongo_store.is_mongodb_mode()
        except Exception:
            return False

    # -------------------------------------------------------------------------
    # A. Request OTP
    # -------------------------------------------------------------------------
    def request_otp(self, email: str) -> Dict[str, Any]:
        """
        Validates email, enforces 60s cooldown, generates 6-digit OTP,
        stores SHA-256 hash with 5-minute expiry, and dispatches via email provider.
        """
        normalized = normalize_email(email)
        if not validate_email_format(normalized):
            return {
                "status": "error",
                "error_code": "INVALID_EMAIL",
                "message": "Please enter a valid email address.",
            }

        now = datetime.now(timezone.utc)
        now_iso = now.isoformat()
        expires_at = (now + timedelta(seconds=OTP_EXPIRY_SECONDS)).isoformat()

        if self.is_mongodb():
            from agents import mongo_store
            existing = mongo_store.get_otp_challenge(normalized)
            if existing and existing.get("last_requested_at"):
                last_req = datetime.fromisoformat(existing["last_requested_at"])
                elapsed_sec = (now - last_req).total_seconds()
                if elapsed_sec < RESEND_COOLDOWN_SECONDS:
                    wait_sec = int(RESEND_COOLDOWN_SECONDS - elapsed_sec)
                    log_event(
                        logger,
                        logging.WARNING,
                        "AUTH_OTP_REQUEST",
                        "OTP request rate limited by cooldown",
                        error_category="RATE_LIMIT",
                        details={"email": mask_email(normalized), "wait_sec": wait_sec},
                    )
                    return {
                        "status": "rate_limited",
                        "error_code": "RATE_LIMITED",
                        "retry_after_seconds": wait_sec,
                        "message": f"Please wait {wait_sec} seconds before requesting a new code.",
                    }

            plain_otp = generate_secure_otp(length=6)
            hashed_val = compute_otp_hmac(plain_otp, normalized, created_at=now_iso)
            mongo_store.save_otp_challenge(normalized, hashed_val, now_iso, expires_at)
        else:
            with sqlite3.connect(self.db_path, timeout=10.0) as conn:
                cursor = conn.cursor()
                cursor.execute(
                    "SELECT last_requested_at FROM otp_challenges WHERE email = ?",
                    (normalized,),
                )
                row = cursor.fetchone()
                if row:
                    last_req = datetime.fromisoformat(row[0])
                    elapsed_sec = (now - last_req).total_seconds()
                    if elapsed_sec < RESEND_COOLDOWN_SECONDS:
                        wait_sec = int(RESEND_COOLDOWN_SECONDS - elapsed_sec)
                        log_event(
                            logger,
                            logging.WARNING,
                            "AUTH_OTP_REQUEST",
                            "OTP request rate limited by cooldown",
                            error_category="RATE_LIMIT",
                            details={"email": mask_email(normalized), "wait_sec": wait_sec},
                        )
                        return {
                            "status": "rate_limited",
                            "error_code": "RATE_LIMITED",
                            "retry_after_seconds": wait_sec,
                            "message": f"Please wait {wait_sec} seconds before requesting a new code.",
                        }

                # Generate cryptographically secure OTP
                plain_otp = generate_secure_otp(length=6)
                hashed_val = compute_otp_hmac(plain_otp, normalized, created_at=now_iso)

                # Store hashed challenge (replace existing)
                cursor.execute(
                    """
                    INSERT OR REPLACE INTO otp_challenges
                    (email, otp_hash, attempts, created_at, expires_at, last_requested_at)
                    VALUES (?, ?, 0, ?, ?, ?)
                    """,
                    (normalized, hashed_val, now_iso, expires_at, now_iso),
                )
                conn.commit()

        # Send via configured email provider
        provider = get_email_provider()

        # In production/staging mode: enforce that mock provider is NEVER silently used to leak OTPs
        if is_strict_deployed_mode():
            if isinstance(provider, MockEmailProvider) or (hasattr(provider, "is_configured") and not provider.is_configured()):
                logger.warning("Production email dispatch blocked: Email provider is not configured.")
                return {
                    "status": "error",
                    "error_code": "EMAIL_SERVICE_UNAVAILABLE",
                    "message": "Email verification service is currently offline. You can continue using Yatra AI seamlessly as a guest.",
                }
            delivered = provider.send_otp(normalized, plain_otp)
            if not delivered:
                logger.error("Production email dispatch failed for %s", mask_email(normalized))
                return {
                    "status": "error",
                    "error_code": "EMAIL_SERVICE_UNAVAILABLE",
                    "message": "Failed to deliver verification email. Please try again later or continue using Yatra AI seamlessly as a guest.",
                }
        else:
            delivered = provider.send_otp(normalized, plain_otp)

        log_event(
            logger,
            logging.INFO,
            "AUTH_OTP_REQUEST",
            "Verification code requested and challenge created",
            details={"email": mask_email(normalized), "expires_in_seconds": OTP_EXPIRY_SECONDS},
        )

        return {
            "status": "success",
            "message": "A 6-digit verification code has been sent to your email.",
            "email": normalized,
            "expires_in_seconds": OTP_EXPIRY_SECONDS,
            "cooldown_seconds": RESEND_COOLDOWN_SECONDS,
            "delivered": delivered,
        }

    # -------------------------------------------------------------------------
    # B. Verify OTP
    # -------------------------------------------------------------------------
    def verify_otp(
        self,
        email: str,
        otp_code: str,
        *,
        declared_age: Optional[int] = None,
        is_adult_confirmed: Optional[bool] = None,
        policy_accepted: Optional[bool] = None,
        policy_version: Optional[str] = None,
        terms_version: Optional[str] = None,
        strict_missing: Optional[bool] = None,
    ) -> Dict[str, Any]:
        """
        Verifies the user-entered OTP against the stored HMAC-SHA256 signature.
        Enforces challenge-bound context, single-use, 5-minute expiry, and max 5 attempts.
        Validates 18+ eligibility and policy consent for independent accounts (AUD-006/AUD-007).
        Creates user account if new, creates authenticated session token.
        """
        from agents.privacy_service import (
            POLICY_VERSION,
            TERMS_VERSION,
            validate_registration_eligibility,
        )
        normalized = normalize_email(email)
        code = (otp_code or "").strip()

        if not normalized or not code or len(code) != 6 or not code.isdigit():
            return {
                "status": "error",
                "error_code": "INVALID_FORMAT",
                "message": "Please enter a valid 6-digit verification code.",
            }

        now = datetime.now(timezone.utc)

        if self.is_mongodb():
            from agents import mongo_store
            challenge = mongo_store.get_otp_challenge(normalized)
            if not challenge:
                return {
                    "status": "error",
                    "error_code": "NO_ACTIVE_CHALLENGE",
                    "message": "No verification code was requested for this email, or it has expired.",
                }
            stored_hash = challenge["otp_hash"]
            attempts = challenge.get("attempts", 0)
            expires_at = datetime.fromisoformat(challenge["expires_at"])
            created_at_str = challenge["created_at"]
            entered_hash = compute_otp_hmac(code, normalized, created_at=created_at_str)

            if now > expires_at:
                mongo_store.delete_otp_challenge(normalized)
                log_event(
                    logger,
                    logging.WARNING,
                    "AUTH_OTP_VERIFY",
                    "Verification code expired",
                    error_category="AUTHENTICATION_ERROR",
                    details={"email": mask_email(normalized), "error_code": "CODE_EXPIRED"},
                    final_outcome="FAILED",
                )
                return {
                    "status": "error",
                    "error_code": "CODE_EXPIRED",
                    "message": "Verification code has expired. Please request a new code.",
                }

            if attempts >= MAX_VERIFICATION_ATTEMPTS:
                mongo_store.delete_otp_challenge(normalized)
                log_event(
                    logger,
                    logging.WARNING,
                    "AUTH_OTP_VERIFY",
                    "Maximum OTP verification attempts exceeded",
                    error_category="AUTHENTICATION_ERROR",
                    details={"email": mask_email(normalized), "error_code": "MAX_ATTEMPTS_EXCEEDED"},
                    final_outcome="FAILED",
                )
                return {
                    "status": "error",
                    "error_code": "MAX_ATTEMPTS_EXCEEDED",
                    "message": "Maximum verification attempts exceeded. Please request a new code.",
                }

            if not hmac.compare_digest(stored_hash, entered_hash):
                new_attempts = attempts + 1
                if new_attempts >= MAX_VERIFICATION_ATTEMPTS:
                    mongo_store.delete_otp_challenge(normalized)
                    log_event(
                        logger,
                        logging.WARNING,
                        "AUTH_OTP_VERIFY",
                        "Maximum OTP verification attempts exceeded on incorrect code",
                        error_category="AUTHENTICATION_ERROR",
                        details={"email": mask_email(normalized), "error_code": "MAX_ATTEMPTS_EXCEEDED"},
                        final_outcome="FAILED",
                    )
                    return {
                        "status": "error",
                        "error_code": "MAX_ATTEMPTS_EXCEEDED",
                        "message": "Maximum verification attempts exceeded. Please request a new code.",
                    }
                else:
                    mongo_store.update_otp_attempts(normalized, new_attempts)
                    remaining = MAX_VERIFICATION_ATTEMPTS - new_attempts
                    log_event(
                        logger,
                        logging.WARNING,
                        "AUTH_OTP_VERIFY",
                        "Incorrect OTP verification code entered",
                        error_category="AUTHENTICATION_ERROR",
                        details={"email": mask_email(normalized), "error_code": "INCORRECT_CODE", "remaining_attempts": remaining},
                        final_outcome="FAILED",
                    )
                    return {
                        "status": "error",
                        "error_code": "INCORRECT_CODE",
                        "remaining_attempts": remaining,
                        "message": f"Incorrect verification code. {remaining} attempt(s) remaining.",
                    }

            existing_user = mongo_store.get_user_by_email(normalized)
            if existing_user and self.has_pending_account_deletion(existing_user.get("user_id")):
                mongo_store.delete_otp_challenge(normalized)
                return {
                    "status": "error",
                    "error_code": "ACCOUNT_DELETION_IN_PROGRESS",
                    "message": "This account has a deletion in progress and cannot sign in.",
                }
            has_current_consent = (
                self._user_has_current_policy_consent(existing_user["user_id"])
                if existing_user
                else False
            )
            allowed, err_code, err_msg = validate_registration_eligibility(
                is_new_user=(existing_user is None),
                declared_age=declared_age,
                is_adult_confirmed=is_adult_confirmed,
                policy_accepted=policy_accepted,
                strict_missing=strict_missing,
                has_current_policy_consent=has_current_consent,
                policy_version=policy_version,
                terms_version=terms_version,
            )
            if not allowed:
                mongo_store.delete_otp_challenge(normalized)
                log_event(
                    logger,
                    logging.WARNING,
                    "AUTH_OTP_VERIFY",
                    "Account registration/login blocked by age or consent check",
                    error_category="AUTHORIZATION_ERROR",
                    details={"email": mask_email(normalized), "error_code": err_code},
                    final_outcome="BLOCKED",
                )
                return {
                    "status": "error",
                    "error_code": err_code,
                    "message": err_msg,
                }

            mongo_store.delete_otp_challenge(normalized)
            user = existing_user
            is_new_user = False
            if not user:
                user_id = f"usr_{uuid.uuid4().hex[:12]}"
                user = mongo_store.create_user(user_id, normalized, {}, now.isoformat())
                is_new_user = True

            if policy_accepted or is_adult_confirmed:
                try:
                    mongo_store.record_policy_consent(
                        consent_id=f"cns_{uuid.uuid4().hex[:12]}",
                        subject_key=user["user_id"],
                        user_id=user["user_id"],
                        policy_version=policy_version or POLICY_VERSION,
                        terms_version=terms_version or TERMS_VERSION,
                        ai_disclosure_version=None,
                        is_adult_confirmed=bool(is_adult_confirmed or (declared_age is not None and int(declared_age) >= 18)),
                        scope="account_auth",
                        accepted_at=now.isoformat(),
                    )
                except Exception as exc:
                    logger.warning("Failed to store consent log in MongoDB: %s", exc)

            session_token = secrets.token_urlsafe(32)
            token_hash = hash_session_token(session_token)
            session_expiry = (now + timedelta(days=SESSION_TTL_DAYS)).isoformat()
            mongo_store.create_auth_session(token_hash, user["user_id"], normalized, now.isoformat(), session_expiry)

            log_event(
                logger,
                logging.INFO,
                "AUTH_OTP_VERIFY",
                "User authenticated successfully via OTP",
                details={"email": mask_email(normalized), "user_id": user["user_id"], "is_new_user": is_new_user},
                final_outcome="SUCCESS",
            )
        else:
            with sqlite3.connect(self.db_path, timeout=10.0) as conn:
                cursor = conn.cursor()
                cursor.execute(
                    "SELECT otp_hash, attempts, expires_at, created_at FROM otp_challenges WHERE email = ?",
                    (normalized,),
                )
                row = cursor.fetchone()
                if not row:
                    return {
                        "status": "error",
                        "error_code": "NO_ACTIVE_CHALLENGE",
                        "message": "No verification code was requested for this email, or it has expired.",
                    }

                stored_hash, attempts, expires_at_str, created_at_str = row
                expires_at = datetime.fromisoformat(expires_at_str)

                # Compute HMAC for entered code using challenge timestamp
                entered_hash = compute_otp_hmac(code, normalized, created_at=created_at_str)

                # 1. Check expiration
                if now > expires_at:
                    cursor.execute("DELETE FROM otp_challenges WHERE email = ?", (normalized,))
                    conn.commit()
                    log_event(
                        logger,
                        logging.WARNING,
                        "AUTH_OTP_VERIFY",
                        "Verification code expired",
                        error_category="AUTHENTICATION_ERROR",
                        details={"email": mask_email(normalized), "error_code": "CODE_EXPIRED"},
                        final_outcome="FAILED",
                    )
                    return {
                        "status": "error",
                        "error_code": "CODE_EXPIRED",
                        "message": "Verification code has expired. Please request a new code.",
                    }

                # 2. Check max attempts
                if attempts >= MAX_VERIFICATION_ATTEMPTS:
                    cursor.execute("DELETE FROM otp_challenges WHERE email = ?", (normalized,))
                    conn.commit()
                    log_event(
                        logger,
                        logging.WARNING,
                        "AUTH_OTP_VERIFY",
                        "Maximum OTP verification attempts exceeded",
                        error_category="AUTHENTICATION_ERROR",
                        details={"email": mask_email(normalized), "error_code": "MAX_ATTEMPTS_EXCEEDED"},
                        final_outcome="FAILED",
                    )
                    return {
                        "status": "error",
                        "error_code": "MAX_ATTEMPTS_EXCEEDED",
                        "message": "Maximum verification attempts exceeded. Please request a new code.",
                    }

                # 3. Verify HMAC match using constant-time comparison
                if not hmac.compare_digest(stored_hash, entered_hash):
                    new_attempts = attempts + 1
                    if new_attempts >= MAX_VERIFICATION_ATTEMPTS:
                        cursor.execute("DELETE FROM otp_challenges WHERE email = ?", (normalized,))
                        conn.commit()
                        log_event(
                            logger,
                            logging.WARNING,
                            "AUTH_OTP_VERIFY",
                            "Maximum OTP verification attempts exceeded on incorrect code",
                            error_category="AUTHENTICATION_ERROR",
                            details={"email": mask_email(normalized), "error_code": "MAX_ATTEMPTS_EXCEEDED"},
                            final_outcome="FAILED",
                        )
                        return {
                            "status": "error",
                            "error_code": "MAX_ATTEMPTS_EXCEEDED",
                            "message": "Maximum verification attempts exceeded. Please request a new code.",
                        }
                    else:
                        cursor.execute(
                            "UPDATE otp_challenges SET attempts = ? WHERE email = ?",
                            (new_attempts, normalized),
                        )
                        conn.commit()
                        remaining = MAX_VERIFICATION_ATTEMPTS - new_attempts
                        log_event(
                            logger,
                            logging.WARNING,
                            "AUTH_OTP_VERIFY",
                            "Incorrect OTP verification code entered",
                            error_category="AUTHENTICATION_ERROR",
                            details={"email": mask_email(normalized), "error_code": "INCORRECT_CODE", "remaining_attempts": remaining},
                            final_outcome="FAILED",
                        )
                        return {
                            "status": "error",
                            "error_code": "INCORRECT_CODE",
                            "remaining_attempts": remaining,
                            "message": f"Incorrect verification code. {remaining} attempt(s) remaining.",
                        }

                # 4. Successful match -> Check existing account & age/consent rules before creating account
                cursor.execute("SELECT user_id FROM users WHERE email = ?", (normalized,))
                existing_row = cursor.fetchone()
                if existing_row and self.has_pending_account_deletion(existing_row[0]):
                    cursor.execute("DELETE FROM otp_challenges WHERE email = ?", (normalized,))
                    conn.commit()
                    return {
                        "status": "error",
                        "error_code": "ACCOUNT_DELETION_IN_PROGRESS",
                        "message": "This account has a deletion in progress and cannot sign in.",
                    }
                has_current_consent = (
                    self._user_has_current_policy_consent(existing_row[0], cursor=cursor)
                    if existing_row
                    else False
                )
                allowed, err_code, err_msg = validate_registration_eligibility(
                    is_new_user=(existing_row is None),
                    declared_age=declared_age,
                    is_adult_confirmed=is_adult_confirmed,
                    policy_accepted=policy_accepted,
                    strict_missing=strict_missing,
                    has_current_policy_consent=has_current_consent,
                    policy_version=policy_version,
                    terms_version=terms_version,
                )
                if not allowed:
                    cursor.execute("DELETE FROM otp_challenges WHERE email = ?", (normalized,))
                    conn.commit()
                    log_event(
                        logger,
                        logging.WARNING,
                        "AUTH_OTP_VERIFY",
                        "Account registration/login blocked by age or consent check",
                        error_category="AUTHORIZATION_ERROR",
                        details={"email": mask_email(normalized), "error_code": err_code},
                        final_outcome="BLOCKED",
                    )
                    return {
                        "status": "error",
                        "error_code": err_code,
                        "message": err_msg,
                    }

                # Invalidate single-use OTP challenge
                cursor.execute("DELETE FROM otp_challenges WHERE email = ?", (normalized,))

                # 5. Find or create user account
                user, is_new_user = self._get_or_create_user(normalized, cursor)

                if policy_accepted or is_adult_confirmed:
                    cursor.execute(
                        """
                        INSERT INTO policy_consents (
                            consent_id, subject_key, user_id, policy_version, terms_version,
                            ai_disclosure_version, is_adult_confirmed, scope, accepted_at
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                        """,
                        (
                            f"cns_{uuid.uuid4().hex[:12]}",
                            user["user_id"],
                            user["user_id"],
                            policy_version or POLICY_VERSION,
                            terms_version or TERMS_VERSION,
                            None,
                            1 if (is_adult_confirmed or (declared_age is not None and int(declared_age) >= 18)) else 0,
                            "account_auth",
                            now.isoformat(),
                        ),
                    )

                # 6. Create authenticated server session
                session_token = secrets.token_urlsafe(32)
                session_expiry = (now + timedelta(days=SESSION_TTL_DAYS)).isoformat()

                log_event(
                    logger,
                    logging.INFO,
                    "AUTH_OTP_VERIFY",
                    "User authenticated successfully via OTP",
                    details={"email": mask_email(normalized), "user_id": user["user_id"], "is_new_user": is_new_user},
                    final_outcome="SUCCESS",
                )
                cursor.execute(
                    """
                    INSERT INTO auth_sessions (session_token, token_hash, user_id, email, created_at, expires_at)
                    VALUES (?, ?, ?, ?, ?, ?)
                    """,
                    (hash_session_token(session_token), hash_session_token(session_token), user["user_id"], normalized, now.isoformat(), session_expiry),
                )
                conn.commit()

        return {
            "status": "success",
            "message": "Successfully authenticated." if not is_new_user else "Account created and authenticated.",
            "is_new_user": is_new_user,
            "session_token": session_token,
            "user": user,
            "expires_at": session_expiry,
        }

    # -------------------------------------------------------------------------
    # C. User Retrieval & Management
    # -------------------------------------------------------------------------
    def _get_or_create_user(self, normalized_email: str, cursor: sqlite3.Cursor) -> Tuple[Dict[str, Any], bool]:
        """Looks up user by normalized email or creates a new persistent record."""
        cursor.execute(
            "SELECT user_id, email, created_at, updated_at, preferences_json FROM users WHERE email = ?",
            (normalized_email,),
        )
        row = cursor.fetchone()
        now_iso = datetime.now(timezone.utc).isoformat()

        if row:
            uid, em, cat, uat, prefs_json = row
            prefs = json.loads(prefs_json) if prefs_json else {}
            return {
                "user_id": uid,
                "email": em,
                "name": _derive_user_display_name(em, prefs),
                "created_at": cat,
                "updated_at": uat,
                "preferences": prefs,
            }, False

        # Create new user
        new_uid = f"usr_{uuid.uuid4().hex[:12]}"
        default_prefs = {"travel_style": "Standard", "preferred_darshan": "Normal Darshan"}
        cursor.execute(
            """
            INSERT INTO users (user_id, email, created_at, updated_at, preferences_json)
            VALUES (?, ?, ?, ?, ?)
            """,
            (new_uid, normalized_email, now_iso, now_iso, json.dumps(default_prefs)),
        )
        return {
            "user_id": new_uid,
            "email": normalized_email,
            "name": _derive_user_display_name(normalized_email, default_prefs),
            "created_at": now_iso,
            "updated_at": now_iso,
            "preferences": default_prefs,
        }, True

    def get_user_by_session_token(self, token: str) -> Optional[Dict[str, Any]]:
        """Validates server session token (hashed lookup) and returns authenticated user record."""
        if not token:
            return None

        token_hash = hash_session_token(token)
        now = datetime.now(timezone.utc)
        if self.is_mongodb():
            from agents import mongo_store
            sess = mongo_store.get_auth_session(token_hash, legacy_raw_token=token)
            if not sess:
                return None
            if now > datetime.fromisoformat(sess["expires_at"]):
                mongo_store.delete_auth_session(token_hash, legacy_raw_token=token)
                return None
            sess_uid = sess.get("user_id")
            if self.has_pending_account_deletion(sess_uid):
                return None
            return mongo_store.get_user_by_id(sess_uid)

        with sqlite3.connect(self.db_path, timeout=10.0) as conn:
            cursor = conn.cursor()
            cursor.execute(
                "SELECT session_token, user_id, email, expires_at FROM auth_sessions WHERE token_hash = ? OR session_token = ?",
                (token_hash, token_hash),
            )
            row = cursor.fetchone()
            matched_by_legacy = False
            if not row:
                # Safe migration check for pre-upgrade plaintext row not yet migrated
                cursor.execute(
                    "SELECT session_token, user_id, email, expires_at FROM auth_sessions WHERE session_token = ? AND (token_hash IS NULL OR token_hash = '')",
                    (token,),
                )
                row = cursor.fetchone()
                matched_by_legacy = bool(row)

            if not row:
                return None

            stored_key, uid, email, expires_at_str = row
            if now > datetime.fromisoformat(expires_at_str):
                # Clean expired session
                cursor.execute("DELETE FROM auth_sessions WHERE session_token = ?", (stored_key,))
                conn.commit()
                return None

            if matched_by_legacy:
                # Upgrade legacy plaintext row in-place so raw token never remains persisted
                cursor.execute(
                    "UPDATE auth_sessions SET session_token = ?, token_hash = ? WHERE session_token = ?",
                    (token_hash, token_hash, stored_key),
                )
                conn.commit()

            if self.has_pending_account_deletion(uid):
                return None

            cursor.execute(
                "SELECT user_id, email, created_at, updated_at, preferences_json FROM users WHERE user_id = ?",
                (uid,),
            )
            user_row = cursor.fetchone()
            if not user_row:
                return None

            u_id, u_em, c_at, u_at, p_json = user_row
            prefs = json.loads(p_json) if p_json else {}
            return {
                "user_id": u_id,
                "email": u_em,
                "name": _derive_user_display_name(u_em, prefs),
                "created_at": c_at,
                "updated_at": u_at,
                "preferences": prefs,
            }

    def logout_session(self, token: str) -> bool:
        """Revokes authenticated session token server-side."""
        if not token:
            return False
        token_hash = hash_session_token(token)
        if self.is_mongodb():
            from agents import mongo_store
            revoked = mongo_store.delete_auth_session(token_hash, legacy_raw_token=token)
            if revoked:
                log_event(
                    logger,
                    logging.INFO,
                    "AUTH_LOGOUT",
                    "User session token revoked successfully",
                    details={"token": mask_token(token)},
                    final_outcome="SUCCESS",
                )
            return revoked

        with sqlite3.connect(self.db_path, timeout=10.0) as conn:
            cursor = conn.cursor()
            cursor.execute(
                "DELETE FROM auth_sessions WHERE token_hash = ? OR session_token = ? OR session_token = ?",
                (token_hash, token_hash, token),
            )
            conn.commit()
            revoked = cursor.rowcount > 0
            if revoked:
                log_event(
                    logger,
                    logging.INFO,
                    "AUTH_LOGOUT",
                    "User session token revoked successfully",
                    details={"token": mask_token(token)},
                    final_outcome="SUCCESS",
                )
            return revoked

    # -------------------------------------------------------------------------
    # D. User Associated Data (Itineraries & Conversations)
    # -------------------------------------------------------------------------
    def save_itinerary(
        self,
        user_id: str,
        title: str,
        itinerary_data: Any,
        itinerary_id: Optional[str] = None,
        source_key: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Saves or upserts generated itinerary for authenticated user without duplication."""
        from agents.itinerary_collab_service import itinerary_collab_service
        saved = itinerary_collab_service.upsert_itinerary(
            user_id=user_id,
            title=title,
            itinerary_data=itinerary_data,
            itinerary_id=itinerary_id,
            source_key=source_key,
        )
        saved.setdefault("user_id", user_id)
        return saved

    def get_saved_itineraries(self, user_id: str) -> List[Dict[str, Any]]:
        """Retrieves all owned and shared itineraries accessible to user_id."""
        from agents.itinerary_collab_service import itinerary_collab_service
        return itinerary_collab_service.list_itineraries_for_user(user_id)

    def delete_saved_itinerary(self, user_id: str, itinerary_id: str) -> bool:
        """Deletes a saved itinerary strictly verifying owner permission."""
        from agents.itinerary_collab_service import itinerary_collab_service, CollabServiceError
        try:
            return itinerary_collab_service.delete_itinerary(user_id, itinerary_id)
        except CollabServiceError:
            return False

    def save_conversation(
        self,
        user_id: str,
        title: Optional[str] = None,
        messages: Optional[List[Dict[str, Any]]] = None,
        conversation_id: Optional[str] = None,
        trip_request: Optional[Dict[str, Any]] = None,
        itinerary: Optional[Any] = None,
    ) -> Dict[str, Any]:
        """Saves or updates a conversational chat thread for authenticated user."""
        conv_id = (conversation_id.strip() if conversation_id and conversation_id.strip() else f"conv_{uuid.uuid4().hex[:12]}")
        now_iso = datetime.now(timezone.utc).isoformat()
        msgs = messages or []
        t_clean = (title or "").strip()
        if not t_clean or t_clean in ("Yatra Consultation Chat", "New Chat", "Pilgrimage Consultation"):
            t_clean = derive_conversation_title(msgs, fallback=t_clean or "Yatra Consultation Chat")

        if self.is_mongodb():
            from agents import mongo_store
            res = mongo_store.save_conversation(
                conversation_id=conv_id,
                user_id=user_id,
                title=t_clean,
                now_iso=now_iso,
                messages=msgs,
                trip_request=trip_request,
                itinerary=itinerary,
            )
            try:
                from agents import session_store
                session_rec = session_store.get_session(conv_id)
                if not session_rec:
                    session_store.create_session(session_id=conv_id, user_id=user_id)
                existing_msgs = session_store.get_messages(conv_id)
                if not existing_msgs and msgs:
                    for m in msgs:
                        session_store.add_message(
                            session_id=conv_id,
                            role=m.get("role", "user"),
                            content=m.get("content", ""),
                            metadata=_preserve_lang_metadata(
                                m,
                                {
                                    "recommendation": m.get("recommendation"),
                                    "plan": m.get("plan"),
                                    "request": m.get("request"),
                                    "itinerary": m.get("itinerary"),
                                },
                            ),
                        )
            except Exception as exc:
                logger.debug("Silently ignored session_store sync in save_conversation: %s", exc)
            return res

        meta_dict = {}
        if trip_request:
            meta_dict["trip_request"] = trip_request
        if itinerary:
            meta_dict["itinerary"] = itinerary
        meta_json = json.dumps(meta_dict) if meta_dict else None

        with sqlite3.connect(self.db_path, timeout=10.0) as conn:
            cursor = conn.cursor()
            cursor.execute(
                "SELECT created_at, metadata_json FROM saved_conversations WHERE conversation_id = ? AND user_id = ?",
                (conv_id, user_id),
            )
            existing_row = cursor.fetchone()
            if existing_row:
                created_at = existing_row[0]
                existing_meta_str = existing_row[1]
                if not meta_json and existing_meta_str:
                    meta_json = existing_meta_str
                cursor.execute(
                    """
                    UPDATE saved_conversations
                    SET title = ?, messages_json = ?, updated_at = ?, metadata_json = ?
                    WHERE conversation_id = ? AND user_id = ?
                    """,
                    (t_clean, json.dumps(msgs), now_iso, meta_json, conv_id, user_id),
                )
            else:
                created_at = now_iso
                cursor.execute(
                    """
                    INSERT INTO saved_conversations (conversation_id, user_id, title, created_at, updated_at, messages_json, metadata_json)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                    """,
                    (conv_id, user_id, t_clean, created_at, now_iso, json.dumps(msgs), meta_json),
                )
            conn.commit()

        # Synchronize into session_store so AI orchestrator can continue chat under this ID
        try:
            from agents import session_store
            session_rec = session_store.get_session(conv_id)
            if not session_rec:
                session_store.create_session(session_id=conv_id, user_id=user_id)
            existing_msgs = session_store.get_messages(conv_id)
            if not existing_msgs and msgs:
                for m in msgs:
                    session_store.add_message(
                        session_id=conv_id,
                        role=m.get("role", "user"),
                        content=m.get("content", ""),
                        metadata=_preserve_lang_metadata(
                            m,
                            {
                                "recommendation": m.get("recommendation"),
                                "plan": m.get("plan"),
                                "request": m.get("request"),
                                "itinerary": m.get("itinerary"),
                            },
                        ),
                    )
        except Exception as exc:
            logger.debug("Silently ignored session_store sync in save_conversation: %s", exc)

        return {
            "conversation_id": conv_id,
            "user_id": user_id,
            "title": t_clean,
            "created_at": created_at,
            "updated_at": now_iso,
            "messages": msgs,
            "trip_request": trip_request,
            "itinerary": itinerary,
        }

    def get_saved_conversations(self, user_id: str) -> List[Dict[str, Any]]:
        """Retrieves all saved conversations belonging strictly to user_id."""
        if self.is_mongodb():
            from agents import mongo_store
            return mongo_store.get_saved_conversations(user_id)

        with sqlite3.connect(self.db_path, timeout=10.0) as conn:
            cursor = conn.cursor()
            cursor.execute(
                """
                SELECT conversation_id, title, created_at, updated_at, messages_json, metadata_json
                FROM saved_conversations
                WHERE user_id = ?
                ORDER BY COALESCE(updated_at, created_at) DESC
                """,
                (user_id,),
            )
            rows = cursor.fetchall()
            results = []
            for r in rows:
                meta = {}
                if len(r) > 5 and r[5]:
                    try:
                        meta = json.loads(r[5])
                    except Exception:
                        meta = {}
                results.append({
                    "conversation_id": r[0],
                    "title": r[1],
                    "created_at": r[2],
                    "updated_at": r[3] or r[2],
                    "messages": json.loads(r[4]) if r[4] else [],
                    "trip_request": meta.get("trip_request"),
                    "itinerary": meta.get("itinerary"),
                })
            return results

    def get_saved_conversation(self, user_id: str, conversation_id: str) -> Optional[Dict[str, Any]]:
        """Retrieves a single saved conversation strictly verifying user ownership."""
        if not conversation_id or not user_id:
            return None
        if self.is_mongodb():
            from agents import mongo_store
            return mongo_store.get_saved_conversation(user_id, conversation_id)

        with sqlite3.connect(self.db_path, timeout=10.0) as conn:
            cursor = conn.cursor()
            cursor.execute(
                """
                SELECT conversation_id, title, created_at, updated_at, messages_json, metadata_json
                FROM saved_conversations
                WHERE conversation_id = ? AND user_id = ?
                """,
                (conversation_id.strip(), user_id.strip()),
            )
            row = cursor.fetchone()
            if not row:
                return None

            cid, title, created_at, updated_at, msgs_raw, meta_raw = row
            try:
                parsed_msgs = json.loads(msgs_raw)
            except Exception:
                parsed_msgs = []

            meta = {}
            if meta_raw:
                try:
                    meta = json.loads(meta_raw)
                except Exception:
                    meta = {}

        # Ensure session_store has this session record and messages synchronized for continuation
        try:
            from agents import session_store
            session_rec = session_store.get_session(cid)
            if not session_rec:
                session_store.create_session(session_id=cid, user_id=user_id)
            existing_msgs = session_store.get_messages(cid)
            if not existing_msgs and parsed_msgs:
                for m in parsed_msgs:
                    session_store.add_message(
                        session_id=cid,
                        role=m.get("role", "user"),
                        content=m.get("content", ""),
                        metadata=m.get("metadata") or {
                            "recommendation": m.get("recommendation"),
                            "plan": m.get("plan"),
                            "request": m.get("request"),
                            "itinerary": m.get("itinerary"),
                        },
                    )
        except Exception as exc:
            logger.debug("Silently ignored session_store sync in get_saved_conversation: %s", exc)

        return {
            "conversation_id": cid,
            "user_id": user_id,
            "title": title,
            "created_at": created_at,
            "updated_at": updated_at or created_at,
            "messages": parsed_msgs,
            "trip_request": meta.get("trip_request"),
            "itinerary": meta.get("itinerary"),
        }

    def sync_saved_conversation_messages(self, user_id: str, conversation_id: str) -> bool:
        """Syncs newly added messages from session_store back into saved_conversations, auto-saving if not existing."""
        if not user_id or not conversation_id:
            return False
        from agents import session_store
        latest_msgs = session_store.get_messages(conversation_id.strip())
        if not latest_msgs:
            return False

        cleaned = []
        for m in latest_msgs:
            meta = (
                _preserve_lang_metadata(m)
                if (m.get("metadata") is not None or any(m.get(k) for k in _LANG_META_KEYS))
                else m.get("metadata")
            )
            entry = {
                "id": m.get("id"),
                "role": m.get("role"),
                "content": m.get("content"),
                "created_at": m.get("created_at"),
                "metadata": meta,
            }
            if isinstance(meta, dict):
                for key in _LANG_META_KEYS:
                    if meta.get(key):
                        entry[key] = meta[key]
            cleaned.append(entry)

        trip_req = None
        itin = None
        for m in reversed(cleaned):
            meta = m.get("metadata") or {}
            if not trip_req and meta.get("request"):
                trip_req = meta.get("request")
            if not itin and (meta.get("itinerary") or meta.get("plan")):
                itin = meta.get("itinerary") or meta.get("plan")

        if self.is_mongodb():
            from agents import mongo_store
            conv = mongo_store.get_saved_conversation(user_id, conversation_id)
            if not conv:
                auto_title = derive_conversation_title(cleaned)
                mongo_store.save_conversation(
                    conversation_id=conversation_id.strip(),
                    user_id=user_id.strip(),
                    title=auto_title,
                    now_iso=datetime.now(timezone.utc).isoformat(),
                    messages=cleaned,
                    trip_request=trip_req,
                    itinerary=itin,
                )
                return True
            return mongo_store.sync_saved_conversation_messages(user_id, conversation_id, cleaned)

        with sqlite3.connect(self.db_path, timeout=10.0) as conn:
            cursor = conn.cursor()
            cursor.execute(
                "SELECT 1 FROM saved_conversations WHERE conversation_id = ? AND user_id = ?",
                (conversation_id.strip(), user_id.strip()),
            )
            exists = cursor.fetchone()
            now_iso = datetime.now(timezone.utc).isoformat()
            if not exists:
                auto_title = derive_conversation_title(cleaned)
                meta_json = json.dumps({"trip_request": trip_req, "itinerary": itin}) if (trip_req or itin) else None
                cursor.execute(
                    """
                    INSERT INTO saved_conversations (conversation_id, user_id, title, created_at, updated_at, messages_json, metadata_json)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                    """,
                    (conversation_id.strip(), user_id.strip(), auto_title, now_iso, now_iso, json.dumps(cleaned), meta_json),
                )
            else:
                cursor.execute(
                    "UPDATE saved_conversations SET messages_json = ?, updated_at = ? WHERE conversation_id = ? AND user_id = ?",
                    (json.dumps(cleaned), now_iso, conversation_id.strip(), user_id.strip()),
                )
            conn.commit()
            return True

    def delete_saved_conversation(
        self,
        user_id: str,
        conversation_id: str,
        delete_session_history: bool = True,
    ) -> bool:
        """Deletes a saved conversation strictly verifying ownership, optionally removing owned session history."""
        clean_uid = str(user_id or "").strip()
        clean_cid = str(conversation_id or "").strip()
        if not clean_uid or not clean_cid:
            return False

        if self.is_mongodb():
            from agents import mongo_store
            deleted = mongo_store.delete_saved_conversation(clean_uid, clean_cid)
        else:
            with sqlite3.connect(self.db_path, timeout=10.0) as conn:
                cursor = conn.cursor()
                cursor.execute(
                    "DELETE FROM saved_conversations WHERE conversation_id = ? AND user_id = ?",
                    (clean_cid, clean_uid),
                )
                conn.commit()
                deleted = cursor.rowcount > 0

        if not delete_session_history:
            return deleted

        # Also delete the associated active chat session + messages if strictly owned by this user
        # (or unowned after verified saved-conversation deletion), never touching bookings/other users.
        try:
            from agents import session_store
            sess = session_store.get_session(clean_cid)
            sess_owner = sess.get("user_id") if isinstance(sess, dict) else None
            if sess_owner == clean_uid or (deleted and not sess_owner):
                if session_store.delete_session(clean_cid):
                    deleted = True
        except Exception as exc:
            logger.debug("Optional session cleanup after conversation delete skipped: %s", exc)

        return deleted

    # -------------------------------------------------------------------------
    # E. Account-Linked Mock Bookings
    # -------------------------------------------------------------------------
    def save_booking(self, user_id: str, booking_data: Dict[str, Any]) -> Dict[str, Any]:
        """
        Persists a verified simulated booking record associated with an authenticated user.
        Idempotent: Re-saving an existing booking_id updates the record without creating duplicates.
        Enforces that booking status is SIMULATED_ISSUED (or legacy SIMULATED_CONFIRMED) and masks/excludes sensitive tokens.
        """
        if not user_id:
            raise ValueError("user_id is strictly required to save a booking")

        bid = booking_data.get("booking_id")
        if not bid or not isinstance(bid, str) or not bid.strip():
            raise ValueError("booking_id is strictly required to save a booking")
        bid = bid.strip()

        now_iso = datetime.now(timezone.utc).isoformat()
        created_at = booking_data.get("created_at") or now_iso
        user_name = booking_data.get("user_name") or "Guest-Pilgrim"
        pax_count = int(booking_data.get("pax_count") or 1)
        slot_date = str(booking_data.get("slot_date") or datetime.now().date().isoformat())
        category = str(booking_data.get("category") or "Normal Darshan")
        slot_time = booking_data.get("slot_time") or "Morning (06:00)"
        transport_mode = booking_data.get("transport_mode") or "Train"
        transport_info = booking_data.get("transport_info") or "Vande Bharat Express"
        hotel_name = booking_data.get("hotel_name")
        total_price = float(booking_data.get("total_price") or 0.0)
        payment_status = booking_data.get("payment_status") or "COMPLETED_SANDBOX"
        status = str(booking_data.get("status") or "SIMULATED_ISSUED")
        session_id = booking_data.get("session_id")
        plan_version = int(booking_data.get("plan_version") or 1)
        receipt = booking_data.get("receipt") or booking_data.get("receipt_data") or {}

        # Ensure receipt has explicit simulated confirmation and local mock labels
        if isinstance(receipt, dict):
            receipt.setdefault("portal_label", "LOCAL MOCK PORTAL / DEMO")
            receipt.setdefault("title", "Simulated Yatra Booking Confirmation")
            receipt.setdefault("pass_type", "Demo Pilgrim Pass (Local Simulation)")
            receipt.setdefault("booking_id", bid)
            if booking_data.get("pilgrims"):
                receipt.setdefault("pilgrims", booking_data["pilgrims"])
            if booking_data.get("primary_contact"):
                receipt.setdefault("primary_contact", booking_data["primary_contact"])
            if booking_data.get("hotel_selected") is not None:
                receipt.setdefault("hotel_selected", booking_data["hotel_selected"])
            if booking_data.get("transport_selected") is not None:
                receipt.setdefault("transport_selected", booking_data["transport_selected"])
            if booking_data.get("own_vehicle") is not None:
                receipt.setdefault("own_vehicle", booking_data["own_vehicle"])
            if booking_data.get("start_date"):
                receipt.setdefault("start_date", booking_data["start_date"])
            if booking_data.get("return_date"):
                receipt.setdefault("return_date", booking_data["return_date"])
            if booking_data.get("duration") is not None:
                receipt.setdefault("duration", booking_data["duration"])
            if booking_data.get("origin"):
                receipt.setdefault("origin", booking_data["origin"])
            if booking_data.get("destination"):
                receipt.setdefault("destination", booking_data["destination"])

        if self.is_mongodb():
            from agents import mongo_store
            b_payload = dict(booking_data)
            b_payload.update({
                "booking_id": bid,
                "created_at": created_at,
                "user_name": user_name,
                "pax_count": pax_count,
                "slot_date": slot_date,
                "category": category,
                "slot_time": slot_time,
                "transport_mode": transport_mode,
                "transport_info": transport_info,
                "hotel_name": hotel_name,
                "total_price": total_price,
                "payment_status": payment_status,
                "status": status,
                "session_id": session_id,
                "plan_version": plan_version,
                "receipt": receipt,
            })
            return mongo_store.save_booking(user_id, b_payload)

        with sqlite3.connect(self.db_path, timeout=10.0) as conn:
            cursor = conn.cursor()
            # Verify ownership if booking_id already exists
            cursor.execute(
                "SELECT user_id, created_at FROM user_bookings WHERE booking_id = ?",
                (bid,),
            )
            existing = cursor.fetchone()
            if existing and existing[0] != user_id:
                logger.warning(
                    "Ownership conflict: booking %s already belongs to user %s, cannot assign to user %s",
                    bid, existing[0], user_id,
                )
                raise PermissionError(f"Booking {bid} belongs to another user account.")
            if existing and existing[1]:
                created_at = existing[1]

            cursor.execute(
                """
                INSERT OR REPLACE INTO user_bookings (
                    booking_id, user_id, session_id, plan_version, user_name, pax_count,
                    slot_date, category, slot_time, transport_mode, transport_info,
                    hotel_name, total_price, payment_status, status, created_at, receipt_json
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    bid, user_id, session_id, plan_version, user_name, pax_count,
                    slot_date, category, slot_time, transport_mode, transport_info,
                    hotel_name, total_price, payment_status, status, created_at,
                    json.dumps(receipt, ensure_ascii=False),
                ),
            )
            conn.commit()

        return {
            "booking_id": bid,
            "user_id": user_id,
            "session_id": session_id,
            "plan_version": plan_version,
            "user_name": user_name,
            "pax_count": pax_count,
            "slot_date": slot_date,
            "category": category,
            "slot_time": slot_time,
            "transport_mode": transport_mode,
            "transport_info": transport_info,
            "hotel_name": hotel_name,
            "total_price": total_price,
            "payment_status": payment_status,
            "status": status,
            "created_at": created_at,
            "receipt": receipt,
        }

    def get_user_bookings(self, user_id: str) -> List[Dict[str, Any]]:
        """Retrieves all confirmed simulated bookings belonging strictly to user_id."""
        if self.is_mongodb():
            from agents import mongo_store
            return mongo_store.get_user_bookings(user_id)

        with sqlite3.connect(self.db_path, timeout=10.0) as conn:
            cursor = conn.cursor()
            cursor.execute(
                """
                SELECT booking_id, user_id, session_id, plan_version, user_name, pax_count,
                       slot_date, category, slot_time, transport_mode, transport_info,
                       hotel_name, total_price, payment_status, status, created_at, receipt_json
                FROM user_bookings
                WHERE user_id = ?
                ORDER BY created_at DESC
                """,
                (user_id,),
            )
            rows = cursor.fetchall()
            out = []
            for r in rows:
                receipt = json.loads(r[16]) if r[16] else {}
                out.append({
                    "booking_id": r[0],
                    "user_id": r[1],
                    "session_id": r[2],
                    "plan_version": r[3],
                    "user_name": r[4],
                    "pax_count": r[5],
                    "slot_date": r[6],
                    "category": r[7],
                    "slot_time": r[8],
                    "transport_mode": r[9],
                    "transport_info": r[10],
                    "hotel_name": r[11],
                    "total_price": r[12],
                    "payment_status": r[13],
                    "status": r[14],
                    "created_at": r[15],
                    "receipt": receipt,
                    "pilgrims": receipt.get("pilgrims") or [],
                    "primary_contact": receipt.get("primary_contact") or {},
                    "hotel_selected": receipt.get("hotel_selected"),
                    "transport_selected": receipt.get("transport_selected"),
                    "own_vehicle": receipt.get("own_vehicle"),
                    "start_date": receipt.get("start_date") or r[6],
                    "return_date": receipt.get("return_date"),
                    "duration": receipt.get("duration"),
                    "origin": receipt.get("origin"),
                    "destination": receipt.get("destination"),
                })
            return out

    def get_user_booking(self, user_id: str, booking_id: str) -> Optional[Dict[str, Any]]:
        """Retrieves a single booking record strictly verifying user ownership."""
        if not user_id or not booking_id:
            return None
        if self.is_mongodb():
            from agents import mongo_store
            return mongo_store.get_user_booking(user_id, booking_id)

        with sqlite3.connect(self.db_path, timeout=10.0) as conn:
            cursor = conn.cursor()
            cursor.execute(
                """
                SELECT booking_id, user_id, session_id, plan_version, user_name, pax_count,
                       slot_date, category, slot_time, transport_mode, transport_info,
                       hotel_name, total_price, payment_status, status, created_at, receipt_json
                FROM user_bookings
                WHERE user_id = ? AND booking_id = ?
                """,
                (user_id, booking_id.strip()),
            )
            r = cursor.fetchone()
            if not r:
                return None
            receipt = json.loads(r[16]) if r[16] else {}
            return {
                "booking_id": r[0],
                "user_id": r[1],
                "session_id": r[2],
                "plan_version": r[3],
                "user_name": r[4],
                "pax_count": r[5],
                "slot_date": r[6],
                "category": r[7],
                "slot_time": r[8],
                "transport_mode": r[9],
                "transport_info": r[10],
                "hotel_name": r[11],
                "total_price": r[12],
                "payment_status": r[13],
                "status": r[14],
                "created_at": r[15],
                "receipt": receipt,
                "pilgrims": receipt.get("pilgrims") or [],
                "primary_contact": receipt.get("primary_contact") or {},
                "hotel_selected": receipt.get("hotel_selected"),
                "transport_selected": receipt.get("transport_selected"),
                "own_vehicle": receipt.get("own_vehicle"),
                "start_date": receipt.get("start_date") or r[6],
                "return_date": receipt.get("return_date"),
                "duration": receipt.get("duration"),
                "origin": receipt.get("origin"),
                "destination": receipt.get("destination"),
            }

    def delete_user_booking(self, user_id: str, booking_id: str) -> bool:
        """Deletes a simulated booking record strictly verifying user ownership."""
        if not user_id or not booking_id:
            return False
        if self.is_mongodb():
            from agents import mongo_store
            return mongo_store.delete_user_booking(user_id, booking_id.strip())
        with sqlite3.connect(self.db_path, timeout=10.0) as conn:
            cursor = conn.cursor()
            cursor.execute(
                "DELETE FROM user_bookings WHERE user_id = ? AND booking_id = ?",
                (user_id, booking_id.strip()),
            )
            conn.commit()
            return cursor.rowcount > 0

    def _find_user_itinerary_id_by_source_key(self, user_id: str, source_key: str) -> Optional[str]:
        if not user_id or not source_key:
            return None
        if self.is_mongodb():
            from agents import mongo_store
            doc = mongo_store._get_coll("auth_saved_itineraries").find_one(
                {"user_id": user_id, "source_key": source_key}
            )
            return (doc.get("itinerary_id") or str(doc.get("_id"))) if doc else None
        with sqlite3.connect(self.db_path, timeout=10.0) as conn:
            row = conn.cursor().execute(
                "SELECT itinerary_id FROM saved_itineraries WHERE user_id = ? AND source_key = ?",
                (user_id, source_key),
            ).fetchone()
            return row[0] if row else None

    # -------------------------------------------------------------------------
    # F. Selective Guest-to-Account Transfers
    # -------------------------------------------------------------------------
    def get_booking_owner_user_id(self, booking_id: str) -> Optional[str]:
        bid = (booking_id or "").strip()
        if not bid:
            return None
        if self.is_mongodb():
            from agents import mongo_store
            return mongo_store.get_booking_owner_user_id(bid)
        with sqlite3.connect(self.db_path, timeout=10.0) as conn:
            row = conn.cursor().execute(
                "SELECT user_id FROM user_bookings WHERE booking_id = ?",
                (bid,),
            ).fetchone()
            return row[0] if row else None

    def _authorize_transfer_source_session(
        self,
        user_id: str,
        session_id: Optional[str],
        *,
        guest_token: Optional[str] = None,
        sessions_db_path: Optional[str] = None,
    ) -> Tuple[Dict[str, Any], bool]:
        """
        Verifies existence, ownership, or valid guest capability before adopting a session.
        Returns (session_record, already_owned_by_caller).
        Raises LookupError (404) if missing/empty, or PermissionError (403) if unauthorized.
        """
        from agents import session_store

        sid = (session_id or "").strip() if isinstance(session_id, str) else ""
        if not sid:
            raise LookupError("Source session_id is required.")

        session = session_store.get_session(sid, db_path=sessions_db_path)
        if not session:
            # Guard against adopting orphaned saved conversations owned by someone else
            saved_owner = None
            try:
                if self.is_mongodb():
                    from agents import mongo_store
                    conv = mongo_store._get_coll("auth_saved_conversations").find_one(
                        {"$or": [{"conversation_id": sid}, {"_id": sid}]}
                    )
                    if conv:
                        saved_owner = conv.get("user_id")
                else:
                    with sqlite3.connect(self.db_path, timeout=10.0) as conn:
                        row = conn.cursor().execute(
                            "SELECT user_id FROM saved_conversations WHERE conversation_id = ?",
                            (sid,),
                        ).fetchone()
                        if row:
                            saved_owner = row[0]
            except Exception:
                pass
            if saved_owner and saved_owner != user_id:
                raise PermissionError("Access denied: session belongs to another user.")
            raise LookupError("Source session not found or expired.")

        owner_uid = session.get("user_id")
        if owner_uid:
            if owner_uid != user_id:
                raise PermissionError("Access denied: session belongs to another user.")
            return session, True

        if not session_store.verify_guest_session_token(sid, guest_token, db_path=sessions_db_path):
            raise PermissionError("Access denied: valid guest session capability token required.")

        return session, False

    def transfer_guest_conversation_to_user(
        self,
        user_id: str,
        session_id: str,
        title: Optional[str] = None,
        guest_token: Optional[str] = None,
        sessions_db_path: Optional[str] = None,
    ) -> Optional[Dict[str, Any]]:
        """
        Selectively imports/transfers a guest conversational session from sessions.db/Mongo
        into the authenticated user's saved conversations with per-session locking,
        atomic conditional ownership claiming, and failure-safe compensation.
        NOTE: session_store.get_session_lock serializes in-process concurrency; cross-process
        exclusivity is guaranteed by atomic conditional SQL/Mongo claim + PK/owner checks.
        """
        from agents import session_store

        sid = (session_id or "").strip() if isinstance(session_id, str) else ""
        if not sid:
            raise LookupError("Source session_id is required.")

        with session_store.get_session_lock(sid):
            _, already_owned = self._authorize_transfer_source_session(
                user_id,
                sid,
                guest_token=guest_token,
                sessions_db_path=sessions_db_path,
            )

            messages = session_store.get_messages(sid, db_path=sessions_db_path)
            if not messages:
                if already_owned:
                    existing = self.get_saved_conversation(user_id=user_id, conversation_id=sid)
                    if existing:
                        return existing
                return None

            existing_dest = self.get_saved_conversation(user_id=user_id, conversation_id=sid)
            existed_before = existing_dest is not None

            claimed_ok, conflict_owner = session_store.claim_guest_session_for_transfer(
                sid, user_id, db_path=sessions_db_path
            )
            if not claimed_ok:
                if conflict_owner and conflict_owner != user_id:
                    raise PermissionError("Access denied: session belongs to another user.")
                raise LookupError("Source session not found or expired.")

            cleaned_msgs = [
                {
                    "id": m.get("id"),
                    "role": m.get("role"),
                    "content": m.get("content"),
                    "metadata": m.get("metadata"),
                    "created_at": m.get("created_at"),
                }
                for m in messages
            ]

            t_clean = (title or "").strip()
            if not t_clean or t_clean.startswith("Yatra Consultation ("):
                t_clean = derive_conversation_title(cleaned_msgs, fallback=f"Yatra Consultation ({sid[:8]})")

            trip_req = None
            itin = None
            for m in reversed(cleaned_msgs):
                meta = m.get("metadata") or {}
                if not trip_req and meta.get("request"):
                    trip_req = meta.get("request")
                if not itin and (meta.get("itinerary") or meta.get("plan")):
                    itin = meta.get("itinerary") or meta.get("plan")

            try:
                saved = self.save_conversation(
                    user_id=user_id,
                    title=t_clean,
                    messages=cleaned_msgs,
                    conversation_id=sid,
                    trip_request=trip_req,
                    itinerary=itin,
                )
                bound = session_store.update_session_user(sid, user_id, db_path=sessions_db_path)
                if not bound:
                    raise RuntimeError("Failed to bind transferred session ownership.")
                return saved
            except sqlite3.IntegrityError as exc:
                if not existed_before:
                    try:
                        self.delete_saved_conversation(user_id, sid, delete_session_history=False)
                    except Exception:
                        pass
                raise PermissionError("Access denied: conversation already belongs to another user.") from exc
            except Exception:
                if not existed_before:
                    try:
                        self.delete_saved_conversation(user_id, sid, delete_session_history=False)
                    except Exception:
                        pass
                raise

    def transfer_guest_trip_to_user(
        self,
        user_id: str,
        session_id: str,
        title: Optional[str] = None,
        guest_token: Optional[str] = None,
        sessions_db_path: Optional[str] = None,
    ) -> Optional[Dict[str, Any]]:
        """
        Selectively imports/transfers a verified guest trip plan into the authenticated
        user's saved itineraries with per-session locking, atomic conditional ownership
        claiming, and failure-safe compensation.
        """
        from agents import session_store

        sid = (session_id or "").strip() if isinstance(session_id, str) else ""
        if not sid:
            raise LookupError("Source session_id is required.")

        src_key = f"guest_transfer:{sid}"
        with session_store.get_session_lock(sid):
            session, _ = self._authorize_transfer_source_session(
                user_id,
                sid,
                guest_token=guest_token,
                sessions_db_path=sessions_db_path,
            )

            existing_itin_id = self._find_user_itinerary_id_by_source_key(user_id, src_key)
            existed_before = existing_itin_id is not None

            claimed_ok, conflict_owner = session_store.claim_guest_session_for_transfer(
                sid, user_id, db_path=sessions_db_path
            )
            if not claimed_ok:
                if conflict_owner and conflict_owner != user_id:
                    raise PermissionError("Access denied: session belongs to another user.")
                raise LookupError("Source session not found or expired.")

            state = session.get("state", {})
            req = state.get("requirements", {})
            itinerary = state.get("itinerary")
            options = state.get("selected_options", {})
            budget = state.get("budget_evaluation", {})
            plan_ver = state.get("plan_version", 1)

            origin_title = f" from {req.get('origin')}" if req.get('origin') else ""
            t_clean = (title or f"Yatra Trip{origin_title} to Katra").strip()
            trip_data = {
                "origin": req.get("origin"),
                "destination": req.get("destination", "Katra"),
                "pax": req.get("pax", 1),
                "start_date": req.get("start_date"),
                "end_date": req.get("end_date"),
                "darshan_category": req.get("darshan_preference") or (options.get("darshan_slot") or {}).get("category") or "Normal Darshan",
                "transport_preference": req.get("mode_preference"),
                "accommodation_preference": req.get("accommodation_preference"),
                "total_budget": req.get("total_budget"),
                "budget_evaluation": budget,
                "selected_options": options,
                "itinerary": itinerary,
                "plan_version": plan_ver,
                "session_id": sid,
            }
            saved = None
            try:
                saved = self.save_itinerary(
                    user_id=user_id,
                    title=t_clean,
                    itinerary_data=trip_data,
                    source_key=src_key,
                )
                bound = session_store.update_session_user(sid, user_id, db_path=sessions_db_path)
                if not bound:
                    raise RuntimeError("Failed to bind transferred trip session ownership.")
                return saved
            except Exception:
                if not existed_before and isinstance(saved, dict) and saved.get("itinerary_id"):
                    try:
                        self.delete_saved_itinerary(user_id, saved["itinerary_id"])
                    except Exception:
                        pass
                raise

    def transfer_guest_booking_to_user(
        self,
        user_id: str,
        booking_id: str,
        session_id: Optional[str] = None,
        guest_token: Optional[str] = None,
        sessions_db_path: Optional[str] = None,
    ) -> Optional[Dict[str, Any]]:
        """
        Transfers/claims a simulated booking created during a verified guest session
        with per-session locking, atomic conditional claim, and failure-safe compensation.
        """
        from agents import session_store
        bid = (booking_id or "").strip()
        if not bid:
            return None

        sid = (session_id or "").strip() if isinstance(session_id, str) else ""
        if not sid:
            existing_owner = self.get_booking_owner_user_id(bid)
            if existing_owner and existing_owner != user_id:
                raise PermissionError("Access denied: booking belongs to another user.")
            if existing_owner == user_id:
                return self.get_user_booking(user_id=user_id, booking_id=bid)
            raise LookupError("Source session_id is required to transfer a guest booking.")

        with session_store.get_session_lock(sid):
            existing_owner = self.get_booking_owner_user_id(bid)
            if existing_owner and existing_owner != user_id:
                raise PermissionError("Access denied: booking belongs to another user.")

            if existing_owner == user_id:
                self._authorize_transfer_source_session(
                    user_id,
                    sid,
                    guest_token=guest_token,
                    sessions_db_path=sessions_db_path,
                )
                return self.get_user_booking(user_id=user_id, booking_id=bid)

            session, _ = self._authorize_transfer_source_session(
                user_id,
                sid,
                guest_token=guest_token,
                sessions_db_path=sessions_db_path,
            )

            booking_info = None
            state = session.get("state", {})
            rpa_ex = state.get("rpa_execution", {})
            b_hist = state.get("booking_history", [])
            matched = [b for b in b_hist if b.get("booking_id") == bid]
            if rpa_ex.get("booking_id") == bid or matched:
                booking_info = {
                    "booking_id": bid,
                    "session_id": sid,
                    "plan_version": state.get("plan_version", 1),
                    "user_name": state.get("authorization", {}).get("user_name") or "Guest-Pilgrim",
                    "pax_count": state.get("requirements", {}).get("pax", 1),
                    "slot_date": (state.get("selected_options", {}).get("darshan_slot") or {}).get("slot_date", datetime.now().date().isoformat()),
                    "category": (state.get("selected_options", {}).get("darshan_slot") or {}).get("category", "Normal Darshan"),
                    "total_price": float((state.get("selected_options", {}).get("transport") or {}).get("price", 0.0)),
                    "receipt": rpa_ex,
                }

            if not booking_info:
                return None

            claimed_ok, conflict_owner = session_store.claim_guest_session_for_transfer(
                sid, user_id, db_path=sessions_db_path
            )
            if not claimed_ok:
                if conflict_owner and conflict_owner != user_id:
                    raise PermissionError("Access denied: session belongs to another user.")
                raise LookupError("Source session not found or expired.")

            try:
                saved = self.save_booking(user_id=user_id, booking_data=booking_info)
                bound = session_store.update_session_user(sid, user_id, db_path=sessions_db_path)
                if not bound:
                    raise RuntimeError("Failed to bind transferred booking session ownership.")
                return saved
            except Exception:
                try:
                    self.delete_user_booking(user_id, bid)
                except Exception:
                    pass
                raise

    def get_user_profile_summary(self, user_id: str) -> Optional[Dict[str, Any]]:
        """Retrieves user profile along with summary counts of saved trips, chats, and bookings."""
        if not user_id:
            return None
        if self.is_mongodb():
            from agents import mongo_store
            return mongo_store.get_user_profile_summary(user_id)

        with sqlite3.connect(self.db_path, timeout=10.0) as conn:
            cursor = conn.cursor()
            cursor.execute(
                "SELECT user_id, email, created_at, updated_at, preferences_json FROM users WHERE user_id = ?",
                (user_id,),
            )
            row = cursor.fetchone()
            if not row:
                return None
            uid, email, cat, uat, p_json = row

            cursor.execute("SELECT count(1) FROM saved_itineraries WHERE user_id = ?", (user_id,))
            itin_count = cursor.fetchone()[0]

            cursor.execute("SELECT count(1) FROM saved_conversations WHERE user_id = ?", (user_id,))
            conv_count = cursor.fetchone()[0]

            cursor.execute("SELECT count(1) FROM user_bookings WHERE user_id = ?", (user_id,))
            booking_count = cursor.fetchone()[0]

            return {
                "user_id": uid,
                "email": email,
                "created_at": cat,
                "updated_at": uat,
                "preferences": json.loads(p_json) if p_json else {},
                "stats": {
                    "saved_itineraries_count": itin_count,
                    "saved_conversations_count": conv_count,
                    "confirmed_bookings_count": booking_count,
                },
            }

    # -------------------------------------------------------------------------
    # G. Privacy Consent, Full Account Deletion & Retention Purge (AUD-006/015)
    # -------------------------------------------------------------------------
    def _user_has_current_policy_consent(
        self,
        user_id: Optional[str],
        *,
        cursor: Optional[sqlite3.Cursor] = None,
    ) -> bool:
        if not user_id:
            return False
        from agents.privacy_service import POLICY_VERSION, TERMS_VERSION
        if self.is_mongodb():
            from agents import mongo_store
            coll = mongo_store._get_coll("policy_consents")
            docs = list(coll.find({"user_id": user_id}).sort("accepted_at", -1))
            for d in docs:
                if d.get("policy_version") or d.get("terms_version"):
                    return (
                        d.get("policy_version") == POLICY_VERSION
                        and d.get("terms_version") == TERMS_VERSION
                        and bool(d.get("is_adult_confirmed"))
                    )
            return False

        def _query(cur: sqlite3.Cursor) -> bool:
            cur.execute(
                """
                SELECT policy_version, terms_version, is_adult_confirmed
                FROM policy_consents
                WHERE user_id = ? AND (policy_version IS NOT NULL OR terms_version IS NOT NULL)
                ORDER BY accepted_at DESC
                LIMIT 1
                """,
                (user_id,),
            )
            row = cur.fetchone()
            if not row:
                return False
            return row[0] == POLICY_VERSION and row[1] == TERMS_VERSION and bool(row[2])

        if cursor is not None:
            return _query(cursor)
        with sqlite3.connect(self.db_path, timeout=10.0) as conn:
            return _query(conn.cursor())

    def user_has_current_ai_disclosure_consent(
        self,
        user_id: Optional[str],
        expected_version: Optional[str] = None,
    ) -> bool:
        if not user_id:
            return False
        from agents.privacy_service import AI_DISCLOSURE_VERSION
        target_ver = expected_version or AI_DISCLOSURE_VERSION
        if self.is_mongodb():
            from agents import mongo_store
            coll = mongo_store._get_coll("policy_consents")
            for d in coll.find({"user_id": user_id}).sort("accepted_at", -1):
                if d.get("ai_disclosure_version"):
                    return d.get("ai_disclosure_version") == target_ver
            return False
        with sqlite3.connect(self.db_path, timeout=10.0) as conn:
            row = conn.cursor().execute(
                """
                SELECT ai_disclosure_version
                FROM policy_consents
                WHERE user_id = ? AND ai_disclosure_version IS NOT NULL
                ORDER BY accepted_at DESC
                LIMIT 1
                """,
                (user_id,),
            ).fetchone()
            return bool(row and row[0] == target_ver)

    def guest_has_current_ai_disclosure_consent(
        self,
        session_id: Optional[str],
        expected_version: Optional[str] = None,
    ) -> bool:
        clean_sid = (session_id or "").strip() if isinstance(session_id, str) else ""
        if not clean_sid:
            return False
        from agents.privacy_service import AI_DISCLOSURE_VERSION
        target_ver = expected_version or AI_DISCLOSURE_VERSION
        guest_sub = f"guest_session:{clean_sid}"
        if self.is_mongodb():
            from agents import mongo_store
            coll = mongo_store._get_coll("policy_consents")
            for d in coll.find({"subject_key": guest_sub, "user_id": None}).sort("accepted_at", -1):
                if d.get("ai_disclosure_version"):
                    return d.get("ai_disclosure_version") == target_ver
            return False
        with sqlite3.connect(self.db_path, timeout=10.0) as conn:
            row = conn.cursor().execute(
                """
                SELECT ai_disclosure_version
                FROM policy_consents
                WHERE subject_key = ? AND user_id IS NULL AND ai_disclosure_version IS NOT NULL
                ORDER BY accepted_at DESC
                LIMIT 1
                """,
                (guest_sub,),
            ).fetchone()
            return bool(row and row[0] == target_ver)

    def _persisted_consent_matches(
        self,
        consent_id: str,
        subject_key: str,
        expected_version: str,
        expected_user_id: Optional[str] = None,
        expected_session_id: Optional[str] = None,
    ) -> bool:
        expected_guest_sub = f"guest_session:{expected_session_id}" if expected_session_id else None

        if self.is_mongodb():
            from agents import mongo_store
            doc = mongo_store._get_coll("policy_consents").find_one(
                {"$or": [{"consent_id": consent_id}, {"_id": consent_id}]}
            )
            if not doc:
                return False
            if doc.get("ai_disclosure_version") != expected_version:
                return False
            if doc.get("subject_key") != subject_key:
                return False
            db_uid = (doc.get("user_id") or "").strip() if doc.get("user_id") else ""
            if expected_user_id:
                # Authenticated caller MUST own an authenticated consent record; never accept guest/empty user_id
                if not db_uid or db_uid != expected_user_id or doc.get("subject_key") != expected_user_id:
                    return False
                return True
            # Guest caller MUST NEVER reuse an authenticated user's record and MUST match exact guest session
            if db_uid or not expected_guest_sub or doc.get("subject_key") != expected_guest_sub:
                return False
            return True

        with sqlite3.connect(self.db_path, timeout=10.0) as conn:
            row = conn.cursor().execute(
                """
                SELECT subject_key, user_id, ai_disclosure_version
                FROM policy_consents
                WHERE consent_id = ?
                """,
                (consent_id,),
            ).fetchone()
            if not row:
                return False
            db_sub, db_uid_raw, db_ver = row
            db_uid = (db_uid_raw or "").strip() if db_uid_raw else ""
            if db_ver != expected_version or db_sub != subject_key:
                return False
            if expected_user_id:
                if not db_uid or db_uid != expected_user_id or db_sub != expected_user_id:
                    return False
                return True
            if db_uid or not expected_guest_sub or db_sub != expected_guest_sub:
                return False
            return True

    def verify_http_ai_disclosure_consent(
        self,
        http_request: Any = None,
        *,
        user: Optional[Dict[str, Any]] = None,
        session_id: Optional[str] = None,
        groq_will_run: bool = True,
        require_when_client_present: bool = True,
    ) -> None:
        """
        Enforces server-side AI disclosure acknowledgment before external Groq calls.
        Never blocks deterministic/local operations when groq_will_run is False or GROQ_API_KEY is unset.
        Enforces strict subject isolation:
        - Authenticated requests require an account-bound consent record/token (guest tokens NEVER satisfy).
        - Guest requests require a session-bound consent token AND matching valid X-Guest-Session-Token.
        Raises fastapi.HTTPException(403, AI_DISCLOSURE_CONSENT_REQUIRED) when consent is missing/invalid.
        """
        from fastapi import HTTPException
        from agents.privacy_service import AI_DISCLOSURE_VERSION
        from agents import session_store

        if not groq_will_run:
            return
        if not os.environ.get("GROQ_API_KEY", "").strip():
            return

        headers = http_request.headers if http_request is not None and hasattr(http_request, "headers") else {}
        declined = (headers.get("X-AI-Consent-Declined") or "").strip().lower() in ("1", "true", "yes")
        presented_tok = (headers.get("X-AI-Consent-Token") or "").strip()

        if declined:
            raise HTTPException(
                status_code=403,
                detail={
                    "error_code": "AI_DISCLOSURE_CONSENT_REQUIRED",
                    "required_version": AI_DISCLOSURE_VERSION,
                    "message": "External AI processing disclosure must be accepted before submitting to Groq.",
                },
            )

        uid = user.get("user_id") if user else None
        # Prioritize explicit X-Guest-Session-Id identity header over chat conversation session_id
        # so one stable guest identity can own multiple conversations/New Chats safely.
        header_guest_sid = (
            (headers.get("X-Guest-Session-Id") or "").strip()
            if hasattr(headers, "get")
            else ""
        )
        arg_sid = (session_id or "").strip() if isinstance(session_id, str) else ""
        effective_sid = (header_guest_sid or arg_sid) or None
        guest_tok = (headers.get("X-Guest-Session-Token") or "").strip() or None

        if presented_tok:
            parsed = parse_and_verify_ai_consent_token(presented_tok)
            if not parsed or parsed.get("ai_disclosure_version") != AI_DISCLOSURE_VERSION:
                raise HTTPException(
                    status_code=403,
                    detail={
                        "error_code": "AI_DISCLOSURE_CONSENT_REQUIRED",
                        "required_version": AI_DISCLOSURE_VERSION,
                        "message": "Your External AI processing disclosure consent is invalid, expired, or outdated.",
                    },
                )

            if uid:
                # Strictly reject guest/session tokens or other users' tokens for authenticated accounts
                if (
                    parsed.get("session_id")
                    or parsed.get("user_id") != uid
                    or not self._persisted_consent_matches(
                        parsed["consent_id"],
                        parsed["subject_key"],
                        AI_DISCLOSURE_VERSION,
                        expected_user_id=uid,
                    )
                ):
                    raise HTTPException(
                        status_code=403,
                        detail={
                            "error_code": "AI_DISCLOSURE_CONSENT_REQUIRED",
                            "required_version": AI_DISCLOSURE_VERSION,
                            "message": "Account-bound External AI disclosure consent is required for signed-in users.",
                        },
                    )
                return

            # Guest flow: token MUST match active request guest session + valid X-Guest-Session-Token capability
            if (
                not effective_sid
                or not parsed.get("session_id")
                or parsed.get("user_id")
                or parsed.get("session_id") != effective_sid
                or not session_store.verify_guest_session_token(effective_sid, guest_tok)
                or not self._persisted_consent_matches(
                    parsed["consent_id"],
                    parsed["subject_key"],
                    AI_DISCLOSURE_VERSION,
                    expected_user_id=None,
                    expected_session_id=effective_sid,
                )
            ):
                raise HTTPException(
                    status_code=403,
                    detail={
                        "error_code": "AI_DISCLOSURE_CONSENT_REQUIRED",
                        "required_version": AI_DISCLOSURE_VERSION,
                        "message": "Valid session-bound External AI disclosure consent is required.",
                    },
                )
            return

        env_enforce = os.getenv("ENFORCE_AI_DISCLOSURE_SERVER", "").strip().lower() in ("1", "true", "yes")
        explicit_enforce = (headers.get("X-AI-Consent-Enforce") or "").strip().lower() in ("1", "true", "required")
        client_header = bool(
            require_when_client_present
            and (headers.get("Origin") or headers.get("X-Client-Platform"))
        )
        should_enforce = is_strict_deployed_mode() or env_enforce or explicit_enforce or client_header
        if not should_enforce:
            return

        if uid and self.user_has_current_ai_disclosure_consent(uid, AI_DISCLOSURE_VERSION):
            return

        raise HTTPException(
            status_code=403,
            detail={
                "error_code": "AI_DISCLOSURE_CONSENT_REQUIRED",
                "required_version": AI_DISCLOSURE_VERSION,
                "message": "External AI processing disclosure (Groq) must be accepted before using AI-backed features.",
            },
        )

    def record_policy_consent(
        self,
        *,
        subject_key: str,
        user_id: Optional[str] = None,
        session_id: Optional[str] = None,
        policy_version: Optional[str] = None,
        terms_version: Optional[str] = None,
        ai_disclosure_version: Optional[str] = None,
        is_adult_confirmed: bool = False,
        scope: str = "general",
    ) -> Dict[str, Any]:
        """Persists a versioned consent / AI-disclosure acceptance record bound to user_id or guest session."""
        cid = f"cns_{uuid.uuid4().hex[:12]}"
        now_dt = datetime.now(timezone.utc)
        accepted_at = now_dt.isoformat()
        clean_uid = (user_id or "").strip() or None
        clean_sid = None if clean_uid else ((session_id or "").strip() or None)
        if clean_uid:
            clean_subject = clean_uid[:120]
        elif clean_sid:
            clean_subject = f"guest_session:{clean_sid}"[:120]
        else:
            clean_subject = (subject_key or "guest").strip()[:120]

        exp_iso = (now_dt + timedelta(hours=_get_ai_consent_ttl_hours())).isoformat()
        ai_tok = (
            issue_ai_consent_token(
                cid,
                clean_subject,
                ai_disclosure_version,
                user_id=clean_uid,
                session_id=clean_sid,
                expires_at=exp_iso,
            )
            if ai_disclosure_version
            else None
        )

        if self.is_mongodb():
            from agents import mongo_store
            saved = mongo_store.record_policy_consent(
                consent_id=cid,
                subject_key=clean_subject,
                user_id=clean_uid,
                policy_version=policy_version,
                terms_version=terms_version,
                ai_disclosure_version=ai_disclosure_version,
                is_adult_confirmed=bool(is_adult_confirmed),
                scope=scope,
                accepted_at=accepted_at,
            )
            if ai_tok:
                saved["ai_consent_token"] = ai_tok
                saved["expires_at"] = exp_iso
            if clean_sid:
                saved["session_id"] = clean_sid
            return saved

        with sqlite3.connect(self.db_path, timeout=10.0) as conn:
            cursor = conn.cursor()
            cursor.execute(
                """
                INSERT INTO policy_consents (
                    consent_id, subject_key, user_id, policy_version, terms_version,
                    ai_disclosure_version, is_adult_confirmed, scope, accepted_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    cid,
                    clean_subject,
                    clean_uid,
                    policy_version,
                    terms_version,
                    ai_disclosure_version,
                    1 if is_adult_confirmed else 0,
                    scope,
                    accepted_at,
                ),
            )
            conn.commit()

        out = {
            "consent_id": cid,
            "subject_key": clean_subject,
            "user_id": clean_uid,
            "policy_version": policy_version,
            "terms_version": terms_version,
            "ai_disclosure_version": ai_disclosure_version,
            "is_adult_confirmed": bool(is_adult_confirmed),
            "scope": scope,
            "accepted_at": accepted_at,
        }
        if clean_sid:
            out["session_id"] = clean_sid
        if ai_tok:
            out["ai_consent_token"] = ai_tok
            out["expires_at"] = exp_iso
        return out

    def get_latest_policy_consent(
        self,
        *,
        user_id: Optional[str] = None,
        subject_key: Optional[str] = None,
    ) -> Optional[Dict[str, Any]]:
        if not user_id and not subject_key:
            return None
        if self.is_mongodb():
            from agents import mongo_store
            return mongo_store.get_latest_policy_consent(user_id=user_id, subject_key=subject_key)

        with sqlite3.connect(self.db_path, timeout=10.0) as conn:
            cursor = conn.cursor()
            if user_id:
                cursor.execute(
                    """
                    SELECT consent_id, user_id, policy_version, terms_version,
                           ai_disclosure_version, is_adult_confirmed, scope, accepted_at
                    FROM policy_consents
                    WHERE user_id = ?
                    ORDER BY accepted_at DESC
                    LIMIT 1
                    """,
                    (user_id,),
                )
            else:
                cursor.execute(
                    """
                    SELECT consent_id, user_id, policy_version, terms_version,
                           ai_disclosure_version, is_adult_confirmed, scope, accepted_at
                    FROM policy_consents
                    WHERE subject_key = ? AND user_id IS NULL
                    ORDER BY accepted_at DESC
                    LIMIT 1
                    """,
                    (subject_key,),
                )
            row = cursor.fetchone()
            if not row:
                return None
            return {
                "consent_id": row[0],
                "user_id": row[1],
                "policy_version": row[2],
                "terms_version": row[3],
                "ai_disclosure_version": row[4],
                "is_adult_confirmed": bool(row[5]),
                "scope": row[6],
                "accepted_at": row[7],
            }

    def resolve_user_id_from_deletion_retry_token(self, retry_token: Optional[str]) -> Optional[str]:
        """Resolves user_id for a non-completed, non-expired deletion tombstone using constant-time verification."""
        if not retry_token or not isinstance(retry_token, str):
            return None
        clean = retry_token.strip()
        if not clean:
            return None
        if self.is_mongodb():
            from agents import mongo_store
            return mongo_store.resolve_mongodb_deletion_retry_user_id(clean)
        r_hash = hash_session_token(f"deletion-retry:{clean}")
        try:
            with sqlite3.connect(self.db_path, timeout=10.0) as conn:
                row = conn.cursor().execute(
                    """
                    SELECT user_id, status, retry_token_hash, retry_token_expires_at
                    FROM account_deletions
                    WHERE retry_token_hash = ?
                    """,
                    (r_hash,),
                ).fetchone()
        except Exception:
            return None
        if not row or row[1] not in ("IN_PROGRESS", "PARTIAL_FAILURE"):
            return None
        stored_hash, exp_str = row[2] or "", row[3]
        if not stored_hash or not hmac.compare_digest(str(stored_hash), r_hash):
            return None
        if not exp_str:
            return None
        try:
            if datetime.now(timezone.utc) > datetime.fromisoformat(str(exp_str)):
                return None
        except Exception:
            return None
        return row[0]

    def has_pending_account_deletion(self, user_id: Optional[str]) -> bool:
        if not user_id:
            return False
        if self.is_mongodb():
            from agents import mongo_store
            return mongo_store.has_pending_mongodb_account_deletion(user_id)
        try:
            with sqlite3.connect(self.db_path, timeout=10.0) as conn:
                row = conn.cursor().execute(
                    "SELECT status FROM account_deletions WHERE user_id = ?",
                    (user_id,),
                ).fetchone()
                return bool(row and row[0] in ("IN_PROGRESS", "PARTIAL_FAILURE"))
        except Exception:
            # Fail closed in production/staging if tombstone state cannot be verified
            return is_strict_deployed_mode()

    def delete_user_account(
        self,
        user_id: str,
        *,
        confirmation: bool = False,
        confirmation_phrase: Optional[str] = None,
        sessions_db_path: Optional[str] = None,
    ) -> Dict[str, Any]:
        """
        Permanently deletes an authenticated user's account, active auth sessions,
        saved conversations, private itineraries, and simulated booking records.
        Preserves shared itineraries that have other active collaborators by
        promoting an active collaborator and anonymizing deleted user attribution.

        NOTE ON CROSS-STORE CONSISTENCY:
        Because SQLite (auth_store.db vs sessions.db) and MongoDB collections do not share
        a single cross-database ACID transaction, deletion executes in explicit stages:
        1. Immediately revokes active sessions/OTPs and records an `IN_PROGRESS` tombstone
           with a hashed `retry_token` so stale tokens can never access surviving records.
        2. Cleans chat sessions/messages/workflows (`sessions.db` / Mongo chat & workflow collections).
        3. Cleans user-owned itineraries/conversations/bookings/consents/user row ONLY when
           prior stages succeed, otherwise persists `PARTIAL_FAILURE`, returns `deleted=False`,
           `partial=True`, `retryable=True`, `failed_stages`, and `retry_token`.
        Safe and idempotent to retry with `retry_token` or `user_id`.
        """
        from agents.privacy_service import ACCOUNT_DELETION_CONFIRM_PHRASE

        if not confirmation:
            raise ValueError("Explicit deletion confirmation flag is required.")
        if confirmation_phrase is not None:
            if str(confirmation_phrase).strip().upper() != ACCOUNT_DELETION_CONFIRM_PHRASE:
                raise ValueError(
                    f"Confirmation phrase must match '{ACCOUNT_DELETION_CONFIRM_PHRASE}'."
                )

        uid = (user_id or "").strip()
        if not uid:
            raise ValueError("user_id is required to delete an account.")

        if self.is_mongodb():
            from agents import mongo_store
            res = mongo_store.delete_user_account_data(uid)
            if res.get("deleted"):
                log_event(
                    logger,
                    logging.INFO,
                    "AUTH_ACCOUNT_DELETED",
                    "User account and associated personal records deleted cleanly (MongoDB)",
                    details={"user_id": uid, "counts": res.get("counts", {})},
                    final_outcome="SUCCESS",
                )
            else:
                log_event(
                    logger,
                    logging.ERROR,
                    "AUTH_ACCOUNT_DELETE_PARTIAL",
                    "Account deletion failed partially during MongoDB cleanup; retry required",
                    error_category="INTERNAL_SERVER_ERROR",
                    details={"user_id": uid, "failed_stages": res.get("failed_stages", [])},
                    final_outcome="FAILED",
                )
            return res

        with _get_sqlite_deletion_lock(uid):
            now_dt = datetime.now(timezone.utc)
            now_iso = now_dt.isoformat()
            retry_ttl_sec = _get_deletion_retry_ttl_seconds()
            retry_exp_iso = (now_dt + timedelta(seconds=retry_ttl_sec)).isoformat()
            retry_token = secrets.token_urlsafe(32)
            retry_token_hash = hash_session_token(f"deletion-retry:{retry_token}")
            counts: Dict[str, int] = {}
            failed_stages: List[str] = []
            stage_errors: Dict[str, str] = {}
            candidate_sids = set()
            resolved_email = None

            # Stage 1: Immediate revocation + bounded tombstone persistence in auth_store.db
            with sqlite3.connect(self.db_path, timeout=10.0) as conn:
                cursor = conn.cursor()
                cursor.execute("SELECT email FROM users WHERE user_id = ?", (uid,))
                urow = cursor.fetchone()
                resolved_email = urow[0] if urow else None

                cursor.execute("SELECT extra_sids_json, requested_at FROM account_deletions WHERE user_id = ?", (uid,))
                prev_row = cursor.fetchone()
                requested_at = prev_row[1] if prev_row and prev_row[1] else now_iso
                if prev_row and prev_row[0]:
                    try:
                        for psid in json.loads(prev_row[0]):
                            if psid:
                                candidate_sids.add(str(psid))
                    except Exception:
                        pass

                cursor.execute("SELECT conversation_id FROM saved_conversations WHERE user_id = ?", (uid,))
                for (cid,) in cursor.fetchall():
                    if cid:
                        candidate_sids.add(str(cid))

                cursor.execute("SELECT session_id FROM user_bookings WHERE user_id = ?", (uid,))
                for (bsid,) in cursor.fetchall():
                    if bsid:
                        candidate_sids.add(str(bsid))

                cursor.execute(
                    """
                    INSERT INTO account_deletions (
                        user_id, status, retry_token_hash, retry_token_expires_at,
                        failed_stages_json, last_error, extra_sids_json, requested_at, updated_at
                    ) VALUES (?, 'IN_PROGRESS', ?, ?, '[]', NULL, ?, ?, ?)
                    ON CONFLICT(user_id) DO UPDATE SET
                        status = 'IN_PROGRESS',
                        retry_token_hash = excluded.retry_token_hash,
                        retry_token_expires_at = excluded.retry_token_expires_at,
                        extra_sids_json = excluded.extra_sids_json,
                        updated_at = excluded.updated_at
                    """,
                    (uid, retry_token_hash, retry_exp_iso, json.dumps(sorted(candidate_sids)), requested_at, now_iso),
                )

                cursor.execute("DELETE FROM auth_sessions WHERE user_id = ?", (uid,))
                counts["auth_sessions"] = cursor.rowcount
                if resolved_email:
                    cursor.execute("DELETE FROM otp_challenges WHERE email = ?", (resolved_email,))
                    counts["otp_challenges"] = cursor.rowcount
                else:
                    counts["otp_challenges"] = 0
                conn.commit()

            # Stage 2: Clean sessions.db (chat sessions, messages, workflows) BEFORE destructive Stage 3
            try:
                from agents import session_store
                sess_counts = session_store.delete_user_sessions(
                    uid,
                    extra_session_ids=sorted(candidate_sids),
                    db_path=sessions_db_path,
                )
                counts.update(sess_counts)
            except Exception as exc:
                failed_stages.append("sessions_db")
                stage_errors["sessions_db"] = f"{type(exc).__name__}: {exc}"
                logger.error("Account deletion failed cleaning SQLite sessions.db for %s: %s", uid, type(exc).__name__)

            # Stage 3: Avoid destructive auth_store.db user wipes if prerequisite sessions.db failed
            if not failed_stages:
                try:
                    with sqlite3.connect(self.db_path, timeout=10.0) as conn:
                        cursor = conn.cursor()
                        cursor.execute(
                            "DELETE FROM policy_consents WHERE user_id = ? OR subject_key = ?",
                            (uid, uid),
                        )
                        counts["policy_consents"] = cursor.rowcount

                        cursor.execute("DELETE FROM saved_conversations WHERE user_id = ?", (uid,))
                        counts["saved_conversations"] = cursor.rowcount

                        cursor.execute("DELETE FROM user_bookings WHERE user_id = ?", (uid,))
                        counts["user_bookings"] = cursor.rowcount

                        # Handle owned itineraries cleanly without harming other collaborators' shared trips
                        cursor.execute(
                            "SELECT itinerary_id, edit_history_json FROM saved_itineraries WHERE user_id = ?",
                            (uid,),
                        )
                        owned_itins = cursor.fetchall()
                        deleted_itins = 0
                        transferred_itins = 0

                        for iid, edit_hist_json in owned_itins:
                            cursor.execute(
                                """
                                SELECT user_id, role
                                FROM itinerary_members
                                WHERE itinerary_id = ? AND user_id != ? AND revoked_at IS NULL
                                ORDER BY CASE WHEN UPPER(role) = 'EDITOR' THEN 0 ELSE 1 END, created_at ASC
                                """,
                                (iid, uid),
                            )
                            other_members = cursor.fetchall()
                            if other_members:
                                new_owner_id = other_members[0][0]
                                cleaned_hist_json = edit_hist_json
                                if edit_hist_json:
                                    try:
                                        hist = json.loads(edit_hist_json)
                                        if isinstance(hist, list):
                                            for entry in hist:
                                                if isinstance(entry, dict) and entry.get("edited_by") == uid:
                                                    entry["edited_by"] = "deleted_account"
                                            cleaned_hist_json = json.dumps(hist, ensure_ascii=False)
                                    except Exception:
                                        pass
                                cursor.execute(
                                    """
                                    UPDATE saved_itineraries
                                    SET user_id = ?, updated_at = ?, edit_history_json = ?
                                    WHERE itinerary_id = ?
                                    """,
                                    (new_owner_id, now_iso, cleaned_hist_json, iid),
                                )
                                cursor.execute(
                                    "UPDATE itinerary_members SET role = 'OWNER' WHERE itinerary_id = ? AND user_id = ?",
                                    (iid, new_owner_id),
                                )
                                transferred_itins += 1
                            else:
                                cursor.execute("DELETE FROM saved_itineraries WHERE itinerary_id = ?", (iid,))
                                deleted_itins += cursor.rowcount
                                cursor.execute("DELETE FROM itinerary_members WHERE itinerary_id = ?", (iid,))
                                cursor.execute("DELETE FROM itinerary_invites WHERE itinerary_id = ?", (iid,))

                        cursor.execute("DELETE FROM itinerary_members WHERE user_id = ?", (uid,))
                        counts["itinerary_memberships_removed"] = cursor.rowcount
                        cursor.execute("DELETE FROM itinerary_invites WHERE created_by = ?", (uid,))
                        counts["itinerary_invites_removed"] = cursor.rowcount
                        counts["saved_itineraries_deleted"] = deleted_itins
                        counts["saved_itineraries_transferred"] = transferred_itins

                        cursor.execute("DELETE FROM users WHERE user_id = ?", (uid,))
                        counts["users"] = cursor.rowcount
                        cursor.execute(
                            """
                            UPDATE account_deletions
                            SET status = 'COMPLETED',
                                retry_token_hash = NULL,
                                retry_token_expires_at = NULL,
                                failed_stages_json = '[]',
                                last_error = NULL,
                                extra_sids_json = '[]',
                                updated_at = ?
                            WHERE user_id = ?
                            """,
                            (datetime.now(timezone.utc).isoformat(), uid),
                        )
                        conn.commit()
                except Exception as exc:
                    failed_stages.append("auth_store_db")
                    stage_errors["auth_store_db"] = f"{type(exc).__name__}: {exc}"
                    logger.error("Account deletion failed cleaning SQLite auth_store.db for %s: %s", uid, type(exc).__name__)

            if failed_stages:
                try:
                    with sqlite3.connect(self.db_path, timeout=10.0) as conn:
                        conn.execute(
                            """
                            UPDATE account_deletions
                            SET status = 'PARTIAL_FAILURE',
                                retry_token_hash = ?,
                                retry_token_expires_at = ?,
                                failed_stages_json = ?,
                                last_error = ?,
                                updated_at = ?
                            WHERE user_id = ?
                            """,
                            (
                                retry_token_hash,
                                retry_exp_iso,
                                json.dumps(failed_stages),
                                json.dumps(stage_errors),
                                datetime.now(timezone.utc).isoformat(),
                                uid,
                            ),
                        )
                        conn.commit()
                except Exception:
                    pass
                log_event(
                    logger,
                    logging.ERROR,
                    "AUTH_ACCOUNT_DELETE_PARTIAL",
                    "User account deletion did not complete across all stores; retry required",
                    error_category="INTERNAL_SERVER_ERROR",
                    details={"user_id": uid, "failed_stages": failed_stages},
                    final_outcome="FAILED",
                )
                return {
                    "deleted": False,
                    "partial": True,
                    "retryable": True,
                    "user_id": uid,
                    "failed_stages": failed_stages,
                    "error": "; ".join(f"{k}: {v}" for k, v in stage_errors.items()),
                    "retry_token": retry_token,
                    "retry_token_expires_at": retry_exp_iso,
                    "counts": counts,
                }

            log_event(
                logger,
                logging.INFO,
                "AUTH_ACCOUNT_DELETED",
                "User account and associated personal records deleted cleanly (SQLite)",
                details={"user_id": uid, "counts": counts},
                final_outcome="SUCCESS",
            )
            return {"deleted": True, "partial": False, "user_id": uid, "counts": counts}

    def purge_expired_ephemeral_records(
        self,
        *,
        now_dt: Optional[datetime] = None,
        sessions_db_path: Optional[str] = None,
    ) -> Dict[str, int]:
        """
        Purges expired OTP challenges, expired auth sessions, and expired guest
        capability tokens / workflow checkpoints per configured retention settings.
        Never deletes active bookings, saved itineraries, or saved conversations.
        """
        from agents.privacy_service import get_retention_policy_config

        cfg = get_retention_policy_config()
        ref = now_dt or datetime.now(timezone.utc)

        if self.is_mongodb():
            from agents import mongo_store
            return mongo_store.purge_expired_ephemeral_records(
                now_dt=ref,
                otp_grace_seconds=int(cfg["otp_purge_grace_seconds"]),
                workflow_grace_hours=int(cfg["workflow_purge_grace_hours"]),
            )

        now_iso = ref.isoformat()
        otp_cutoff_iso = (ref - timedelta(seconds=int(cfg["otp_purge_grace_seconds"]))).isoformat()
        with sqlite3.connect(self.db_path, timeout=10.0) as conn:
            cursor = conn.cursor()
            cursor.execute("DELETE FROM otp_challenges WHERE expires_at <= ?", (otp_cutoff_iso,))
            otp_purged = cursor.rowcount
            cursor.execute("DELETE FROM auth_sessions WHERE expires_at <= ?", (now_iso,))
            sess_purged = cursor.rowcount
            conn.commit()

        from agents import session_store
        sess_res = session_store.purge_expired_ephemeral_records(
            now_dt=ref,
            workflow_grace_hours=int(cfg["workflow_purge_grace_hours"]),
            db_path=sessions_db_path,
        )
        return {
            "otp_challenges_purged": otp_purged,
            "auth_sessions_purged": sess_purged,
            **sess_res,
        }

    def try_acquire_retention_purge_lease(
        self,
        *,
        worker_id: str,
        min_interval_seconds: int = 300,
        now_dt: Optional[datetime] = None,
    ) -> bool:
        """
        Atomically acquires a cross-worker SQLite lease before executing periodic retention
        cleanup so multi-worker deployments do not execute redundant overlapping purges.
        """
        ref = now_dt or datetime.now(timezone.utc)
        now_iso = ref.isoformat()
        cutoff_iso = (ref - timedelta(seconds=max(1, int(min_interval_seconds)))).isoformat()
        with sqlite3.connect(self.db_path, timeout=10.0) as conn:
            cursor = conn.cursor()
            cursor.execute(
                """
                INSERT INTO retention_purge_lease (lease_name, owner_worker, last_run_at)
                VALUES ('global_retention_purge', ?, ?)
                ON CONFLICT(lease_name) DO UPDATE SET
                    owner_worker = excluded.owner_worker,
                    last_run_at = excluded.last_run_at
                WHERE retention_purge_lease.last_run_at <= ?
                """,
                (worker_id, now_iso, cutoff_iso),
            )
            conn.commit()
            return cursor.rowcount > 0


# Global singleton instance
auth_service = AuthService()

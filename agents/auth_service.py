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
from abc import ABC, abstractmethod
from datetime import datetime, timezone, timedelta
from typing import Optional, Dict, Any, List, Tuple

from utils.masking import mask_email, mask_otp, mask_token, mask_sensitive_data
from utils.logger import log_event

logger = logging.getLogger(__name__)

DEV_DEFAULT_AUTH_SECRET = "yatra_secure_hmac_secret_2026_vaishno_devi"
MIN_SECRET_LENGTH = 32


def is_production_mode() -> bool:
    env = os.getenv("APP_ENV", os.getenv("ENV", "development")).lower()
    return env in ("production", "prod", "live")


def validate_and_get_auth_secret() -> str:
    """
    Validates and retrieves the server-side HMAC secret for OTP hashing and authentication.
    - In production mode (APP_ENV in ('production', 'prod', 'live')):
      - Must be explicitly configured via AUTH_HMAC_SECRET or AUTH_SALT.
      - Must NOT use the development default fallback.
      - Must be at least 32 characters long.
      - Raises RuntimeError if missing, default, or weak.
    - In development mode:
      - Uses configured secret if present, otherwise safely falls back to DEV_DEFAULT_AUTH_SECRET.
    - Never logs the secret value.
    """
    is_prod = is_production_mode()
    secret = os.getenv("AUTH_HMAC_SECRET", os.getenv("AUTH_SALT", "")).strip()

    if is_prod:
        if not secret:
            raise RuntimeError(
                "CRITICAL DEPLOYMENT ERROR: AUTH_HMAC_SECRET (or AUTH_SALT) must be explicitly "
                "configured in production mode. Refusing to start with missing authentication secret."
            )
        if secret == DEV_DEFAULT_AUTH_SECRET:
            raise RuntimeError(
                "CRITICAL DEPLOYMENT ERROR: AUTH_HMAC_SECRET is using the insecure development default salt. "
                "A unique, high-entropy production secret (minimum 32 characters) must be configured."
            )
        if len(secret) < MIN_SECRET_LENGTH:
            raise RuntimeError(
                f"CRITICAL DEPLOYMENT ERROR: AUTH_HMAC_SECRET is too short ({len(secret)} chars). "
                f"Production requires a strong secret of at least {MIN_SECRET_LENGTH} characters."
            )
        return secret

    return secret if secret else DEV_DEFAULT_AUTH_SECRET


# Server-side HMAC secret for OTP signature (dynamic fallback wrapper)
def _get_active_auth_secret() -> str:
    try:
        return validate_and_get_auth_secret()
    except RuntimeError:
        return DEV_DEFAULT_AUTH_SECRET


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
        """Returns True if required SMTP host and authentication credentials exist."""
        return bool(self.smtp_host and self.smtp_user and self.smtp_pass)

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
        """Returns True if BREVO_API_KEY and valid from_email exist."""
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
    elif is_production_mode():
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
        # 2. Server-side Authenticated Sessions
        cursor.execute(
            """
            CREATE TABLE IF NOT EXISTS auth_sessions (
                session_token TEXT PRIMARY KEY,
                user_id TEXT NOT NULL,
                email TEXT NOT NULL,
                created_at TEXT NOT NULL,
                expires_at TEXT NOT NULL
            );
            """
        )
        cursor.execute(
            """
            CREATE INDEX IF NOT EXISTS idx_auth_sessions_user
            ON auth_sessions (user_id);
            """
        )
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


class AuthService:
    """Core service managing passwordless email OTP authentication and user data."""

    def __init__(self, db_path: Optional[str] = None):
        self.db_path = db_path or DEFAULT_AUTH_DB_PATH
        if is_production_mode():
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

        # In production mode: enforce that mock provider is NEVER silently used to leak OTPs
        if is_production_mode():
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
    def verify_otp(self, email: str, otp_code: str) -> Dict[str, Any]:
        """
        Verifies the user-entered OTP against the stored HMAC-SHA256 signature.
        Enforces challenge-bound context, single-use, 5-minute expiry, and max 5 attempts.
        Uses constant-time comparison via hmac.compare_digest.
        Creates user account if new, creates authenticated session token.
        """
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

            mongo_store.delete_otp_challenge(normalized)
            user = mongo_store.get_user_by_email(normalized)
            is_new_user = False
            if not user:
                user_id = f"usr_{uuid.uuid4().hex[:12]}"
                user = mongo_store.create_user(user_id, normalized, {}, now.isoformat())
                is_new_user = True

            session_token = secrets.token_urlsafe(32)
            session_expiry = (now + timedelta(days=SESSION_TTL_DAYS)).isoformat()
            mongo_store.create_auth_session(session_token, user["user_id"], normalized, now.isoformat(), session_expiry)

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

                # 4. Successful match -> Invalidate challenge (Single-use invariant)
                cursor.execute("DELETE FROM otp_challenges WHERE email = ?", (normalized,))

                # 5. Find or create user account
                user, is_new_user = self._get_or_create_user(normalized, cursor)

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
                    INSERT INTO auth_sessions (session_token, user_id, email, created_at, expires_at)
                    VALUES (?, ?, ?, ?, ?)
                    """,
                    (session_token, user["user_id"], normalized, now.isoformat(), session_expiry),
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
            "created_at": now_iso,
            "updated_at": now_iso,
            "preferences": default_prefs,
        }, True

    def get_user_by_session_token(self, token: str) -> Optional[Dict[str, Any]]:
        """Validates server session token and returns authenticated user record. Returns None if invalid or expired."""
        if not token:
            return None

        now = datetime.now(timezone.utc)
        if self.is_mongodb():
            from agents import mongo_store
            sess = mongo_store.get_auth_session(token)
            if not sess:
                return None
            if now > datetime.fromisoformat(sess["expires_at"]):
                mongo_store.delete_auth_session(token)
                return None
            return mongo_store.get_user_by_id(sess["user_id"])

        with sqlite3.connect(self.db_path, timeout=10.0) as conn:
            cursor = conn.cursor()
            cursor.execute(
                "SELECT user_id, email, expires_at FROM auth_sessions WHERE session_token = ?",
                (token,),
            )
            row = cursor.fetchone()
            if not row:
                return None

            uid, email, expires_at_str = row
            if now > datetime.fromisoformat(expires_at_str):
                # Clean expired session
                cursor.execute("DELETE FROM auth_sessions WHERE session_token = ?", (token,))
                conn.commit()
                return None

            cursor.execute(
                "SELECT user_id, email, created_at, updated_at, preferences_json FROM users WHERE user_id = ?",
                (uid,),
            )
            user_row = cursor.fetchone()
            if not user_row:
                return None

            u_id, u_em, c_at, u_at, p_json = user_row
            return {
                "user_id": u_id,
                "email": u_em,
                "created_at": c_at,
                "updated_at": u_at,
                "preferences": json.loads(p_json) if p_json else {},
            }

    def logout_session(self, token: str) -> bool:
        """Revokes authenticated session token server-side."""
        if not token:
            return False
        if self.is_mongodb():
            from agents import mongo_store
            revoked = mongo_store.delete_auth_session(token)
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
            cursor.execute("DELETE FROM auth_sessions WHERE session_token = ?", (token,))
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

    def delete_saved_conversation(self, user_id: str, conversation_id: str) -> bool:
        """Deletes a saved conversation strictly verifying user ownership."""
        if self.is_mongodb():
            from agents import mongo_store
            return mongo_store.delete_saved_conversation(user_id, conversation_id)

        with sqlite3.connect(self.db_path, timeout=10.0) as conn:
            cursor = conn.cursor()
            cursor.execute(
                "DELETE FROM saved_conversations WHERE conversation_id = ? AND user_id = ?",
                (conversation_id, user_id),
            )
            conn.commit()
            return cursor.rowcount > 0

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
        slot_date = str(booking_data.get("slot_date") or "2026-10-20")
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
            }

    # -------------------------------------------------------------------------
    # F. Selective Guest-to-Account Transfers
    # -------------------------------------------------------------------------
    def transfer_guest_conversation_to_user(
        self,
        user_id: str,
        session_id: str,
        title: Optional[str] = None,
        sessions_db_path: Optional[str] = None,
    ) -> Optional[Dict[str, Any]]:
        """
        Selectively imports/transfers a guest conversational session from sessions.db
        into the authenticated user's saved conversations in auth_store.db.
        """
        from agents import session_store
        messages = session_store.get_messages(session_id, db_path=sessions_db_path)
        if not messages:
            return None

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
            t_clean = derive_conversation_title(cleaned_msgs, fallback=f"Yatra Consultation ({session_id[:8]})")

        trip_req = None
        itin = None
        for m in reversed(cleaned_msgs):
            meta = m.get("metadata") or {}
            if not trip_req and meta.get("request"):
                trip_req = meta.get("request")
            if not itin and (meta.get("itinerary") or meta.get("plan")):
                itin = meta.get("itinerary") or meta.get("plan")

        saved = self.save_conversation(
            user_id=user_id,
            title=t_clean,
            messages=cleaned_msgs,
            conversation_id=session_id,
            trip_request=trip_req,
            itinerary=itin,
        )
        # Tag session with user_id in sessions.db
        session_store.update_session_user(session_id, user_id, db_path=sessions_db_path)
        return saved

    def transfer_guest_trip_to_user(
        self,
        user_id: str,
        session_id: str,
        title: Optional[str] = None,
        sessions_db_path: Optional[str] = None,
    ) -> Optional[Dict[str, Any]]:
        """
        Selectively imports/transfers a guest trip plan from sessions.db
        into the authenticated user's saved itineraries in auth_store.db.
        """
        from agents import session_store
        session = session_store.get_session(session_id, db_path=sessions_db_path)
        if not session:
            return None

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
            "session_id": session_id,
        }
        saved = self.save_itinerary(user_id=user_id, title=t_clean, itinerary_data=trip_data)
        session_store.update_session_user(session_id, user_id, db_path=sessions_db_path)
        return saved

    def transfer_guest_booking_to_user(
        self,
        user_id: str,
        booking_id: str,
        session_id: Optional[str] = None,
        sessions_db_path: Optional[str] = None,
    ) -> Optional[Dict[str, Any]]:
        """
        Transfers/claims a simulated booking created during a guest session.
        Verifies that the booking exists in sessions.db or user_workflows before associating.
        """
        from agents import session_store
        bid = (booking_id or "").strip()
        if not bid:
            return None

        booking_info = None
        if session_id:
            session = session_store.get_session(session_id, db_path=sessions_db_path)
            if session:
                state = session.get("state", {})
                rpa_ex = state.get("rpa_execution", {})
                b_hist = state.get("booking_history", [])
                matched = [b for b in b_hist if b.get("booking_id") == bid]
                if rpa_ex.get("booking_id") == bid or matched:
                    booking_info = {
                        "booking_id": bid,
                        "session_id": session_id,
                        "plan_version": state.get("plan_version", 1),
                        "user_name": state.get("authorization", {}).get("user_name") or "Guest-Pilgrim",
                        "pax_count": state.get("requirements", {}).get("pax", 1),
                        "slot_date": (state.get("selected_options", {}).get("darshan_slot") or {}).get("slot_date", "2026-10-20"),
                        "category": (state.get("selected_options", {}).get("darshan_slot") or {}).get("category", "Normal Darshan"),
                        "total_price": float((state.get("selected_options", {}).get("transport") or {}).get("price", 0.0)),
                        "receipt": rpa_ex,
                    }

        if not booking_info:
            # Check if it already exists in user_bookings for this user
            existing = self.get_user_booking(user_id=user_id, booking_id=bid)
            if existing:
                return existing
            return None

        return self.save_booking(user_id=user_id, booking_data=booking_info)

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


# Global singleton instance
auth_service = AuthService()

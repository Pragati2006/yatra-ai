"""
agents/privacy_service.py

Centralized privacy policy configuration, Terms of Service metadata, consent
versioning, configurable grievance contact details, under-18 eligibility checks,
external AI disclosure metadata, and data retention configuration for Yatra AI.

IMPORTANT NOTICE:
Policy and Terms texts served by this module are draft technical implementations
requiring formal legal / DPO review prior to public release. Do NOT hardcode
invented personal contact details or claim statutory legal compliance.
"""

from __future__ import annotations

import logging
import os
import threading
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple


# -----------------------------------------------------------------------------
# Version Constants (Bump when material terms, data flows, or AI vendors change)
# -----------------------------------------------------------------------------
POLICY_VERSION = os.getenv("PRIVACY_POLICY_VERSION", "2026-12-05-v1").strip() or "2026-12-05-v1"
TERMS_VERSION = os.getenv("TERMS_OF_SERVICE_VERSION", "2026-12-05-v1").strip() or "2026-12-05-v1"
AI_DISCLOSURE_VERSION = os.getenv("AI_DISCLOSURE_VERSION", "2026-12-05-v1").strip() or "2026-12-05-v1"

MINIMUM_ACCOUNT_AGE = 18
ACCOUNT_DELETION_CONFIRM_PHRASE = "DELETE MY ACCOUNT"


# -----------------------------------------------------------------------------
# Retention Configuration Helpers (Non-statutory operational defaults)
# -----------------------------------------------------------------------------
def _env_int(name: str, default: int, minimum: int = 0) -> int:
    raw = os.getenv(name, "").strip()
    if not raw:
        return default
    try:
        val = int(raw)
        return max(minimum, val)
    except ValueError:
        return default


def get_retention_policy_config() -> Dict[str, Any]:
    """
    Returns configurable retention rules for ephemeral and user-owned records.
    All numeric TTLs are operational defaults configurable via environment
    variables — not asserted as statutory minimums or legal advice.
    """
    otp_expiry_seconds = _env_int("RETENTION_OTP_EXPIRY_SECONDS", 600, minimum=60)
    otp_purge_grace_seconds = _env_int("RETENTION_OTP_PURGE_GRACE_SECONDS", 300, minimum=0)
    auth_session_days = _env_int("RETENTION_AUTH_SESSION_DAYS", 30, minimum=1)
    guest_session_days = _env_int("RETENTION_GUEST_SESSION_DAYS", 7, minimum=1)
    workflow_purge_grace_hours = _env_int("RETENTION_WORKFLOW_PURGE_GRACE_HOURS", 24, minimum=1)
    invite_expiry_grace_days = _env_int("RETENTION_INVITE_EXPIRY_GRACE_DAYS", 30, minimum=1)

    return {
        "otp_expiry_seconds": otp_expiry_seconds,
        "otp_purge_grace_seconds": otp_purge_grace_seconds,
        "auth_session_days": auth_session_days,
        "guest_session_days": guest_session_days,
        "workflow_purge_grace_hours": workflow_purge_grace_hours,
        "invite_expiry_grace_days": invite_expiry_grace_days,
        "saved_records_policy": os.getenv(
            "RETENTION_SAVED_RECORDS_POLICY",
            "Retained until deleted by the user, revoked during collaboration, or removed via full account deletion.",
        ).strip(),
        "legal_review_note": (
            "Operational technical defaults configurable by environment variable. "
            "Formal legal / Data Protection Officer review is required before public deployment."
        ),
    }


def get_grievance_contact_config() -> Dict[str, Any]:
    """
    Reads grievance contact settings strictly from environment variables.
    Never fabricates personal names, phone numbers, or synthetic mailboxes.
    """
    email = os.getenv("PRIVACY_GRIEVANCE_CONTACT_EMAIL", "").strip()
    phone = os.getenv("PRIVACY_GRIEVANCE_CONTACT_PHONE", "").strip()
    officer_title = os.getenv(
        "PRIVACY_GRIEVANCE_OFFICER_TITLE",
        "Privacy & Grievance Desk",
    ).strip() or "Privacy & Grievance Desk"
    operator_name = os.getenv(
        "PRIVACY_APP_OPERATOR",
        "Yatra AI Prototype Project",
    ).strip() or "Yatra AI Prototype Project"
    response_target = os.getenv(
        "PRIVACY_GRIEVANCE_RESPONSE_TARGET",
        "Configurable operational response window (must be set before public release)",
    ).strip()

    configured = bool(email)
    return {
        "configured": configured,
        "operator_name": operator_name,
        "officer_title": officer_title,
        "contact_email": email or None,
        "contact_phone": phone or None,
        "response_target": response_target,
        "status_notice": (
            f"Contact {officer_title} at {email}."
            if configured
            else (
                "Grievance contact details are NOT configured in this environment "
                "(set PRIVACY_GRIEVANCE_CONTACT_EMAIL before any public release)."
            )
        ),
    }


def get_ai_disclosure_metadata() -> Dict[str, Any]:
    """
    Returns clear third-party AI disclosure metadata for Groq LLM usage.
    """
    return {
        "ai_disclosure_version": AI_DISCLOSURE_VERSION,
        "provider_name": "Groq Cloud Inference API",
        "provider_domain": "api.groq.com",
        "title": "External AI Processing Disclosure (Groq)",
        "summary": (
            "Chat prompts, itinerary edit instructions, and relevant travel context may be "
            "sent to an external AI provider (Groq) to generate responses and planning suggestions."
        ),
        "what_is_sent": [
            "Your current prompt, recent conversational turn context, and requested travel/itinerary details (cities, dates, durations, preferences).",
            "Automated pre-transmission redaction masks detected emails, phone numbers, Aadhaar-like 12-digit IDs, PAN identifiers, card numbers, OTPs, and API tokens before sending to Groq, while keeping your local chat history readable to you.",
        ],
        "user_guidance": [
            "Do not enter Aadhaar/passport numbers, bank/card details, passwords, or sensitive medical/personal identifiers in AI chat.",
            "External AI responses are informational planning suggestions only and do not verify official shrine quotas or bookings.",
        ],
        "acknowledgment_label": (
            "I understand my AI prompts and trip planning text are sent to external AI provider Groq "
            "(with automated PII masking) and I should avoid sharing sensitive IDs or payment details."
        ),
    }


def get_privacy_policy_bundle() -> Dict[str, Any]:
    """
    Returns the complete, consistent Privacy Policy, Terms of Service,
    External AI Disclosure, Retention Schedule, and Age Policy bundle.
    """
    grievance = get_grievance_contact_config()
    retention = get_retention_policy_config()
    ai_info = get_ai_disclosure_metadata()

    return {
        "policy_version": POLICY_VERSION,
        "terms_version": TERMS_VERSION,
        "ai_disclosure_version": AI_DISCLOSURE_VERSION,
        "legal_review_status": "DRAFT_REQUIRING_FORMAL_LEGAL_REVIEW",
        "legal_review_banner": (
            "Notice: This Privacy Policy and Terms text is a technical transparency draft "
            "requiring formal legal review before public launch. It does not certify statutory compliance."
        ),
        "minimum_account_age": MINIMUM_ACCOUNT_AGE,
        "grievance_contact": grievance,
        "retention": retention,
        "ai_disclosure": ai_info,
        "simulation_notice": (
            "Yatra AI is a pilgrimage planning and simulated booking prototype. Generated passes, "
            "booking IDs, and PDF documents are demonstration references only — they are NOT official "
            "Shri Mata Vaishno Devi Shrine Board (SMVDSB), IRCTC, JKRTC, or helicopter bookings and do NOT "
            "grant darshan, RFID card, trek, hotel, or transport entry."
        ),
        "privacy_sections": [
            {
                "id": "data_collected",
                "heading": "1. Information Collected & Processed",
                "bullets": [
                    "Account & OTP Authentication: Your email address and hashed session/OTP verification tokens.",
                    "Trip & Pilgrim Inputs: Travel origins, destinations, dates, budgets, optional saved itineraries, chat messages, and pilgrim names/ages entered during simulated booking workflows.",
                    "Technical Session Data: Guest capability tokens (stored hashed server-side) and language/UI preferences.",
                ],
            },
            {
                "id": "purpose",
                "heading": "2. How Your Data Is Used",
                "bullets": [
                    "To authenticate passwordless OTP sessions and keep saved trips, conversations, and simulated receipts isolated to your account.",
                    "To compute itineraries, weather/accommodation estimates, and collaborative trip edits.",
                    "To protect security, prevent unauthorized session access, and enforce ownership permissions.",
                ],
            },
            {
                "id": "third_parties",
                "heading": "3. Third-Party Processors & Transmissions",
                "bullets": [
                    "Groq Cloud (External AI): Receives AI chat and itinerary-assistance prompts after automated masking of emails, phones, card numbers, Aadhaar/PAN patterns, and credentials.",
                    "Transactional Email Provider (Brevo, when configured in production): Receives your email address to deliver one-time sign-in codes.",
                    "Database Hosting (MongoDB Atlas / local SQLite): Stores persistent user accounts, sessions, saved itineraries, conversations, and simulated booking records.",
                ],
            },
            {
                "id": "minors",
                "heading": "4. Under-18 Eligibility & Family Pilgrims",
                "bullets": [
                    "Independent Yatra AI accounts are restricted to users aged 18 and above because no verifiable parental/guardian consent system is implemented.",
                    "An adult organizer (18+) may include minor family pilgrims (under 18) inside a simulated group/family booking alongside adult supervision confirmation. Unnecessary child contact fields are not collected.",
                ],
            },
            {
                "id": "retention",
                "heading": "5. Configurable Retention & Cleanup",
                "bullets": [
                    f"OTP Challenges: Expire after ~{retention['otp_expiry_seconds']} seconds and are eligible for automated cleanup after a ~{retention['otp_purge_grace_seconds']} second grace window.",
                    f"Guest Sessions & Tokens: Guest capability tokens expire after {retention['guest_session_days']} days (configurable).",
                    f"Authenticated Sessions: Session tokens expire after {retention['auth_session_days']} days unless logged out or revoked earlier.",
                    f"Saved Trips, Conversations & Simulated Bookings: {retention['saved_records_policy']}",
                ],
            },
            {
                "id": "rights_deletion",
                "heading": "6. Your Choices & Account Deletion",
                "bullets": [
                    "Guest Mode: You may browse trip planning tools without creating an account.",
                    "Self-Service Account Deletion: Signed-in users can permanently delete their account, active sessions, saved conversations, private saved itineraries, and simulated booking records via Settings -> Delete Account & Data (DELETE /api/auth/account).",
                    "Shared Itineraries: If you shared an itinerary with active collaborators, your personal ownership link and personal history attribution are removed/anonymized without destroying another collaborator's active shared access.",
                ],
            },
        ],
        "terms_sections": [
            {
                "id": "eligibility",
                "heading": "1. Eligibility (18+ Account Rule)",
                "text": (
                    "To register and maintain an independent Yatra AI account, you confirm that you are at least 18 years old "
                    "and accept this Privacy Policy and Terms of Service."
                ),
            },
            {
                "id": "non_official",
                "heading": "2. Non-Official Planning & Simulation Prototype",
                "text": (
                    "Yatra AI is not affiliated with Shri Mata Vaishno Devi Shrine Board (SMVDSB), IRCTC, or any government entity. "
                    "Simulated booking confirmations and PDF passes have zero validity at physical counters or portals."
                ),
            },
            {
                "id": "ai_limitations",
                "heading": "3. AI Output Limitations",
                "text": (
                    "AI-generated answers may contain inaccuracies or outdated schedules. Always verify darshan quotas, "
                    "helicopter availability, weather advisories, and train/hotel tariffs on official portals."
                ),
            },
        ],
    }


# -----------------------------------------------------------------------------
# Age & Consent Validation Helpers (AUD-006 / AUD-007)
# -----------------------------------------------------------------------------
def is_production_env() -> bool:
    env = os.getenv("APP_ENV", os.getenv("ENV", "development")).strip().lower()
    return env in ("production", "prod", "live", "staging", "stage")


def validate_registration_eligibility(
    *,
    is_new_user: bool,
    declared_age: Optional[int] = None,
    is_adult_confirmed: Optional[bool] = None,
    policy_accepted: Optional[bool] = None,
    strict_missing: Optional[bool] = None,
    has_current_policy_consent: Optional[bool] = None,
    policy_version: Optional[str] = None,
    terms_version: Optional[str] = None,
    expected_policy_version: str = POLICY_VERSION,
    expected_terms_version: str = TERMS_VERSION,
) -> Tuple[bool, Optional[str], Optional[str]]:
    """
    Validates under-18 restriction & policy/terms acceptance for both new and existing accounts.

    Returns (allowed, error_code, human_message).
    """
    # Always reject explicit under-18 declarations regardless of environment or user status
    if declared_age is not None:
        try:
            age_int = int(declared_age)
        except (TypeError, ValueError):
            return (
                False,
                "INVALID_AGE",
                "Declared age must be a valid whole number.",
            )
        if age_int < MINIMUM_ACCOUNT_AGE:
            return (
                False,
                "MINOR_ACCOUNT_RESTRICTED",
                (
                    f"Independent Yatra AI accounts are restricted to users aged {MINIMUM_ACCOUNT_AGE}+ "
                    "because verifiable guardian consent is not implemented. An adult organizer (18+) "
                    "may plan or include minor pilgrims in a family trip instead."
                ),
            )

    if is_adult_confirmed is False:
        return (
            False,
            "MINOR_ACCOUNT_RESTRICTED",
            (
                f"You must confirm that you are {MINIMUM_ACCOUNT_AGE} years or older to hold an "
                "independent Yatra AI account."
            ),
        )

    if policy_accepted is False:
        return (
            False,
            "POLICY_CONSENT_REQUIRED",
            "Acceptance of the Privacy Policy and Terms of Service is required.",
        )

    # Reject explicitly outdated policy/terms version assertions regardless of is_new_user
    if policy_version is not None and str(policy_version).strip() != expected_policy_version:
        return (
            False,
            "POLICY_VERSION_OUTDATED",
            "Your accepted Privacy Policy version is outdated. Please review and accept the current Privacy Policy.",
        )
    if terms_version is not None and str(terms_version).strip() != expected_terms_version:
        return (
            False,
            "POLICY_VERSION_OUTDATED",
            "Your accepted Terms of Service version is outdated. Please review and accept the current Terms of Service.",
        )

    # In strict / production mode, BOTH new accounts AND returning accounts lacking current consent
    # must explicitly confirm 18+ age eligibility and current policy/terms acceptance.
    enforce_missing = is_production_env() if strict_missing is None else bool(strict_missing)
    if enforce_missing:
        needs_current_consent = is_new_user or not bool(has_current_policy_consent)
        if needs_current_consent:
            if is_adult_confirmed is not True and (declared_age is None or int(declared_age) < MINIMUM_ACCOUNT_AGE):
                return (
                    False,
                    "MINOR_ACCOUNT_RESTRICTED",
                    f"Account access requires explicit {MINIMUM_ACCOUNT_AGE}+ age confirmation.",
                )
            if policy_accepted is not True:
                return (
                    False,
                    "POLICY_CONSENT_REQUIRED",
                    "Account access requires accepting the current Privacy Policy and Terms of Service.",
                )

    return True, None, None


def validate_booking_pilgrims_eligibility(
    pilgrims: Optional[List[Dict[str, Any]]],
    *,
    minor_guardian_acknowledged: Optional[bool] = None,
    require_pilgrims: bool = False,
    expected_pax_count: Optional[int] = None,
) -> Dict[str, Any]:
    """
    Validates pilgrim ages for simulated bookings.
    - When require_pilgrims=True (enforced on direct booking endpoints), omitting pilgrims
      or passing an empty list fails closed so age validation cannot be bypassed.
    - Every pilgrim must have integer age in [1, 125].
    - Adult accounts/bookings MAY include minor family pilgrims (1..17).
    - Solo unaccompanied minor parties (all pilgrims < 18 with no 18+ adult pilgrim)
      and minor parties with minor_guardian_acknowledged=False are rejected.
    """
    if not pilgrims:
        if require_pilgrims:
            raise ValueError(
                "Pilgrim details (full name and age for every pilgrim) are required to verify booking age eligibility."
            )
        return {"has_minors": False, "minor_count": 0, "adult_count": 0, "sanitized_pilgrims": []}

    if not isinstance(pilgrims, list):
        raise ValueError("Pilgrims must be a list of individual devotee records.")

    if expected_pax_count is not None and int(expected_pax_count) > 0 and len(pilgrims) != int(expected_pax_count):
        raise ValueError(
            f"Pilgrim records count ({len(pilgrims)}) must match pilgrim count ({int(expected_pax_count)})."
        )

    adult_count = 0
    minor_count = 0
    sanitized: List[Dict[str, Any]] = []

    for idx, p in enumerate(pilgrims):
        if not isinstance(p, dict):
            raise ValueError(f"Invalid record structure for Pilgrim #{idx + 1}.")
        p_name = str(p.get("full_name") or p.get("name") or "").strip()
        p_age_raw = p.get("age")
        if p_age_raw is None or str(p_age_raw).strip() == "":
            raise ValueError(f"Missing age for Pilgrim #{idx + 1}. Age is required for every pilgrim.")
        try:
            p_age = int(str(p_age_raw).strip())
        except Exception as exc:
            raise ValueError(
                f"Invalid age ('{p_age_raw}') for Pilgrim #{idx + 1}. Age must be a whole number between 1 and 125."
            ) from exc
        if p_age <= 0 or p_age > 125:
            raise ValueError(
                f"Invalid age ('{p_age_raw}') for Pilgrim #{idx + 1}. Age must be between 1 and 125."
            )

        if p_age < MINIMUM_ACCOUNT_AGE:
            minor_count += 1
        else:
            adult_count += 1

        # Data minimization: keep only needed simulation booking fields; do NOT store extraneous child PII
        cleaned_entry: Dict[str, Any] = {
            "full_name": p_name or f"Pilgrim {idx + 1}",
            "age": p_age,
        }
        if p.get("id"):
            cleaned_entry["id"] = str(p["id"])
        if p.get("gender"):
            cleaned_entry["gender"] = str(p["gender"]).strip()
        sanitized.append(cleaned_entry)

    if minor_count > 0:
        if minor_guardian_acknowledged is False:
            raise PermissionError(
                "Adult/guardian acknowledgment is required when a booking includes pilgrims under 18."
            )
        if adult_count == 0 and minor_guardian_acknowledged is not True:
            raise PermissionError(
                "Unaccompanied under-18 bookings are restricted. Please include at least one adult "
                "pilgrim (18+) or confirm adult/guardian supervision."
            )

    return {
        "has_minors": minor_count > 0,
        "minor_count": minor_count,
        "adult_count": adult_count,
        "sanitized_pilgrims": sanitized,
    }


def now_utc_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def get_retention_purge_interval_seconds() -> int:
    return _env_int("RETENTION_PURGE_INTERVAL_SECONDS", 3600, minimum=1)


class RetentionPurgeScheduler:
    """
    Non-blocking periodic retention cleanup scheduler.
    - Prevents duplicate scheduler instances cleanly.
    - Uses multi-worker lease coordination so concurrent worker startups do not thrash DBs.
    - Handles transient DB errors gracefully without crashing or blocking startup.
    """

    def __init__(self, interval_seconds: Optional[int] = None) -> None:
        self._lock = threading.Lock()
        self._stop_event = threading.Event()
        self._thread: Optional[threading.Thread] = None
        self._interval_override = interval_seconds
        self.worker_id = f"worker-{os.getpid()}-{id(self)}"
        self.cycles_attempted = 0
        self.cycles_succeeded = 0
        self.cycles_skipped_lease = 0
        self.last_error: Optional[str] = None
        self.last_purged_counts: Dict[str, int] = {}

    @property
    def interval_seconds(self) -> int:
        if self._interval_override is not None:
            return max(1, int(self._interval_override))
        return get_retention_purge_interval_seconds()

    def is_running(self) -> bool:
        with self._lock:
            return bool(self._thread is not None and self._thread.is_alive() and not self._stop_event.is_set())

    def run_once(self, *, force: bool = False) -> Dict[str, Any]:
        """Executes a single idempotent retention cleanup cycle with transient failure handling."""
        from agents.auth_service import auth_service
        interval = self.interval_seconds
        self.cycles_attempted += 1
        try:
            if not force and not auth_service.is_mongodb():
                min_gap = max(1, int(interval * 0.8)) if interval >= 5 else 1
                if not auth_service.try_acquire_retention_purge_lease(
                    worker_id=self.worker_id,
                    min_interval_seconds=min_gap,
                ):
                    self.cycles_skipped_lease += 1
                    return {"status": "skipped_lease"}
            counts = auth_service.purge_expired_ephemeral_records()
            self.last_purged_counts = dict(counts)
            self.last_error = None
            self.cycles_succeeded += 1
            return {"status": "purged", "counts": counts}
        except Exception as exc:
            self.last_error = f"{type(exc).__name__}: {exc}"
            logging.getLogger(__name__).warning(
                "Periodic retention cleanup failed transiently (%s); will retry next cycle.",
                type(exc).__name__,
            )
            return {"status": "error", "error": self.last_error}

    def _loop(self) -> None:
        while not self._stop_event.is_set():
            if self._stop_event.wait(timeout=float(self.interval_seconds)):
                break
            self.run_once()

    def start(self) -> bool:
        with self._lock:
            if self._thread is not None and self._thread.is_alive():
                return False
            self._stop_event.clear()
            self._thread = threading.Thread(
                target=self._loop,
                name="YatraRetentionPurgeScheduler",
                daemon=True,
            )
            self._thread.start()
            return True

    def stop(self, timeout: float = 2.0) -> None:
        with self._lock:
            self._stop_event.set()
            t = self._thread
        if t is not None and t.is_alive():
            t.join(timeout=timeout)
        with self._lock:
            if self._thread is t and (t is None or not t.is_alive()):
                self._thread = None


_RETENTION_SCHEDULER_LOCK = threading.Lock()
_GLOBAL_RETENTION_SCHEDULER: Optional[RetentionPurgeScheduler] = None


def get_retention_scheduler() -> RetentionPurgeScheduler:
    global _GLOBAL_RETENTION_SCHEDULER
    with _RETENTION_SCHEDULER_LOCK:
        if _GLOBAL_RETENTION_SCHEDULER is None:
            _GLOBAL_RETENTION_SCHEDULER = RetentionPurgeScheduler()
        return _GLOBAL_RETENTION_SCHEDULER



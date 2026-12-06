"""
agents/session_store.py
Persistent trip-planning session state store backed by local SQLite.

Provides ACID transactional persistence for multi-turn conversational yatra planning.
Survives application and process restarts on a single host.

Architecture Note:
Local SQLite persistence provides reliable single-node persistence across server restarts.
It is NOT, by itself, a distributed multi-server session solution (such as Redis or a
managed database cluster). For single-node deployment (FastAPI / Streamlit), it ensures
session state is never lost when the backend server restarts.
"""

import hashlib
import hmac
import json
import logging
import os
import secrets
import sqlite3
import threading
import uuid
from datetime import datetime, timezone, timedelta
from typing import Any, Dict, List, Optional, Tuple

def _resolve_guest_session_ttl_days() -> int:
    try:
        from agents.privacy_service import get_retention_policy_config
        return int(get_retention_policy_config()["guest_session_days"])
    except Exception:
        return 7


GUEST_SESSION_TTL_DAYS = _resolve_guest_session_ttl_days()

logger = logging.getLogger(__name__)

from pathlib import Path

try:
    from config import SESSIONS_DB_PATH, DATA_DIR
    DEFAULT_DB_DIR = str(DATA_DIR)
    DEFAULT_DB_NAME = "sessions.db"
    DEFAULT_DB_PATH = str(SESSIONS_DB_PATH)
except ImportError:
    PROJECT_ROOT = Path(__file__).resolve().parent.parent
    DEFAULT_DB_DIR = os.getenv("DATA_DIR", str(PROJECT_ROOT / "data"))
    DEFAULT_DB_NAME = "sessions.db"
    DEFAULT_DB_PATH = os.getenv("SESSIONS_DB_PATH", os.path.join(DEFAULT_DB_DIR, DEFAULT_DB_NAME))


_session_locks: Dict[str, threading.Lock] = {}
_session_locks_guard = threading.Lock()
_pending_guest_tokens: Dict[str, str] = {}
_pending_guest_tokens_lock = threading.Lock()


def _store_pending_guest_token(session_id: str, raw_token: str) -> None:
    if not session_id or not raw_token:
        return
    with _pending_guest_tokens_lock:
        if len(_pending_guest_tokens) >= 2000:
            oldest_key = next(iter(_pending_guest_tokens))
            _pending_guest_tokens.pop(oldest_key, None)
        _pending_guest_tokens[session_id.strip()] = raw_token


def pop_pending_guest_token(session_id: Optional[str]) -> Optional[str]:
    """Retrieves and clears a newly issued guest capability token once after session creation."""
    if not session_id or not isinstance(session_id, str):
        return None
    with _pending_guest_tokens_lock:
        return _pending_guest_tokens.pop(session_id.strip(), None)


def get_session_lock(session_id: str) -> threading.Lock:
    """Returns a process-wide mutual exclusion lock for a session_id to guarantee idempotency and serial execution under concurrent requests."""
    with _session_locks_guard:
        if session_id not in _session_locks:
            _session_locks[session_id] = threading.Lock()
        return _session_locks[session_id]

# Default session state template
DEFAULT_STATE_TEMPLATE: Dict[str, Any] = {
    "requirements": {
        "origin": None,
        "destination": None,
        "start_date": None,
        "end_date": None,
        "duration_days": None,
        "pax": 1,
        "total_budget": None,
        "currency": "INR",
        "mode_preference": None,
        "darshan_preference": None,
        "accommodation_preference": None,
        "sightseeing_requested": None,
        "group_type": None,
        "travel_style": None,
        "trip_focus": None,
    },
    "missing_fields": [],
    "selected_options": {
        "transport": None,
        "darshan_slot": None,
        "accommodation": None,
        "sightseeing": [],
    },
    "budget_evaluation": None,
    "itinerary": None,
    "plan_version": 1,
    "authorized_plan_version": None,
    "authorization": {
        "pending": False,
        "granted": False,
        "authorized_at": None,
        "authorized_for_version": None,
        "revoked_reason": None,
        "user_name": None,
    },
    "rpa_execution": {
        "status": "NOT_TRIGGERED",
        "booking_id": None,
        "screenshot_path": None,
        "logs": [],
    },
    "booking_history": [],
    "last_tourism_place": None,
    "last_itinerary_context": None,
    "pending_options": None,
}


def _get_utc_now_iso() -> str:
    """Returns current UTC timestamp in ISO 8601 format."""
    return datetime.now(timezone.utc).isoformat()


def _get_db_connection(db_path=None):
    """Creates a fast SQLite connection configured with WAL journal mode and NORMAL synchrony."""
    actual_path = db_path or DEFAULT_DB_PATH
    conn = sqlite3.connect(actual_path, timeout=10.0)
    try:
        conn.execute("PRAGMA journal_mode = WAL")
        conn.execute("PRAGMA synchronous = NORMAL")
        conn.execute("PRAGMA busy_timeout = 5000")
    except Exception:
        pass
    return conn


def init_db(db_path: Optional[str] = None) -> None:
    """Initializes the SQLite session table if it does not already exist."""
    actual_db_path = db_path or DEFAULT_DB_PATH
    db_dir = os.path.dirname(actual_db_path)
    if db_dir:
        os.makedirs(db_dir, exist_ok=True)

    with _get_db_connection(actual_db_path) as conn:
        cursor = conn.cursor()
        cursor.execute(
            """
            CREATE TABLE IF NOT EXISTS sessions (
                session_id TEXT PRIMARY KEY,
                status TEXT NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                state_json TEXT NOT NULL,
                user_id TEXT
            );
            """
        )
        # Safe migration: ensure user_id and guest capability columns exist
        cursor.execute("PRAGMA table_info(sessions)")
        col_names = [col[1] for col in cursor.fetchall()]
        if "user_id" not in col_names:
            cursor.execute("ALTER TABLE sessions ADD COLUMN user_id TEXT")
        if "guest_token_hash" not in col_names:
            cursor.execute("ALTER TABLE sessions ADD COLUMN guest_token_hash TEXT")
        if "guest_token_expires_at" not in col_names:
            cursor.execute("ALTER TABLE sessions ADD COLUMN guest_token_expires_at TEXT")

        cursor.execute(
            """
            CREATE INDEX IF NOT EXISTS idx_sessions_updated_at 
            ON sessions (updated_at);
            """
        )
        cursor.execute(
            """
            CREATE INDEX IF NOT EXISTS idx_sessions_user_id 
            ON sessions (user_id);
            """
        )
        cursor.execute(
            """
            CREATE TABLE IF NOT EXISTS messages (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                session_id TEXT NOT NULL,
                role TEXT NOT NULL,
                content TEXT NOT NULL,
                metadata_json TEXT,
                created_at TEXT NOT NULL
            );
            """
        )
        cursor.execute(
            """
            CREATE INDEX IF NOT EXISTS idx_messages_session_id_id 
            ON messages (session_id, id ASC);
            """
        )
        cursor.execute(
            """
            CREATE TABLE IF NOT EXISTS user_workflows (
                workflow_id TEXT PRIMARY KEY,
                session_id TEXT NOT NULL,
                state TEXT NOT NULL,
                step TEXT NOT NULL,
                operation TEXT NOT NULL,
                pending_action TEXT NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                expires_at TEXT NOT NULL,
                checkpoint_data_json TEXT,
                resume_token TEXT
            );
            """
        )
        cursor.execute(
            """
            CREATE INDEX IF NOT EXISTS idx_user_workflows_session_wf 
            ON user_workflows (session_id, workflow_id);
            """
        )
        cursor.execute(
            """
            CREATE INDEX IF NOT EXISTS idx_user_workflows_expires 
            ON user_workflows (expires_at);
            """
        )
        conn.commit()


def hash_guest_session_token(session_id: str, raw_token: str) -> str:
    """Computes a cryptographic SHA-256 digest binding a guest capability token to its session_id."""
    if not session_id or not raw_token:
        return ""
    payload = f"purpose=guest-session:sid={session_id.strip()}:tok={raw_token}".encode("utf-8")
    return hashlib.sha256(payload).hexdigest()


def create_session(
    session_id: Optional[str] = None,
    initial_state: Optional[Dict[str, Any]] = None,
    status: str = "INIT",
    user_id: Optional[str] = None,
    db_path: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Creates and stores a new persistent session record.
    Generates a UUIDv4 session identifier if none is provided.
    For unowned guest sessions, issues a high-entropy server capability token stored hashed with TTL.
    """
    actual_db_path = db_path or DEFAULT_DB_PATH
    init_db(actual_db_path)
    sid = session_id.strip() if session_id and session_id.strip() else str(uuid.uuid4())
    uid = user_id.strip() if user_id and user_id.strip() else None
    now = datetime.now(timezone.utc)
    now_iso = now.isoformat()

    raw_guest_token: Optional[str] = None
    guest_token_hash: Optional[str] = None
    guest_token_expires_at: Optional[str] = None
    if not uid:
        raw_guest_token = secrets.token_urlsafe(32)
        guest_token_hash = hash_guest_session_token(sid, raw_guest_token)
        guest_token_expires_at = (now + timedelta(days=GUEST_SESSION_TTL_DAYS)).isoformat()

    # Build initial state dictionary
    state = json.loads(json.dumps(DEFAULT_STATE_TEMPLATE))
    if initial_state:
        # Merge top-level keys
        for k, v in initial_state.items():
            if isinstance(v, dict) and isinstance(state.get(k), dict):
                state[k].update(v)
            else:
                state[k] = v

    # Attach core envelope metadata
    session_record = {
        "session_id": sid,
        "status": status,
        "created_at": now_iso,
        "updated_at": now_iso,
        "user_id": uid,
        "guest_token_hash": guest_token_hash,
        "guest_token_expires_at": guest_token_expires_at,
        "state": state,
    }
    if raw_guest_token:
        # Transient capability token returned ONLY at creation time (never stored plaintext in DB/state)
        session_record["guest_session_token"] = raw_guest_token
        _store_pending_guest_token(sid, raw_guest_token)

    from agents.mongo_store import is_mongodb_mode
    if is_mongodb_mode():
        from agents import mongo_store
        mongo_store.create_chat_session(
            sid,
            uid,
            state,
            now_iso,
            guest_token_hash=guest_token_hash,
            guest_token_expires_at=guest_token_expires_at,
        )
        return session_record

    state_json = json.dumps(state, ensure_ascii=False)

    with _get_db_connection(actual_db_path) as conn:
        cursor = conn.cursor()
        cursor.execute(
            """
            INSERT INTO sessions (session_id, status, created_at, updated_at, state_json, user_id, guest_token_hash, guest_token_expires_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (sid, status, now_iso, now_iso, state_json, uid, guest_token_hash, guest_token_expires_at),
        )
        conn.commit()

    return session_record


def get_session(
    session_id: str,
    db_path: Optional[str] = None,
) -> Optional[Dict[str, Any]]:
    """
    Retrieves a session by identifier.
    Returns None if session does not exist or if corrupted.
    """
    if not session_id or not isinstance(session_id, str):
        return None

    from agents.mongo_store import is_mongodb_mode
    if is_mongodb_mode():
        from agents import mongo_store
        return mongo_store.get_chat_session(session_id.strip())

    actual_db_path = db_path or DEFAULT_DB_PATH
    init_db(actual_db_path)

    with _get_db_connection(actual_db_path) as conn:
        cursor = conn.cursor()
        cursor.execute(
            """
            SELECT session_id, status, created_at, updated_at, state_json, user_id, guest_token_hash, guest_token_expires_at
            FROM sessions
            WHERE session_id = ?
            """,
            (session_id.strip(),),
        )
        row = cursor.fetchone()

    if not row:
        return None

    sid, status, created_at, updated_at, state_json, user_id, guest_token_hash, guest_token_expires_at = row

    try:
        state = json.loads(state_json)
    except (json.JSONDecodeError, TypeError):
        # Malformed JSON handling: return safe degraded representation without raising
        return {
            "session_id": sid,
            "status": "CORRUPTED",
            "created_at": created_at,
            "updated_at": updated_at,
            "user_id": user_id,
            "guest_token_hash": guest_token_hash,
            "guest_token_expires_at": guest_token_expires_at,
            "state": json.loads(json.dumps(DEFAULT_STATE_TEMPLATE)),
            "_corrupted": True,
        }

    return {
        "session_id": sid,
        "status": status,
        "created_at": created_at,
        "updated_at": updated_at,
        "user_id": user_id,
        "guest_token_hash": guest_token_hash,
        "guest_token_expires_at": guest_token_expires_at,
        "state": state,
    }


def update_session(
    session_id: str,
    updates: Optional[Dict[str, Any]] = None,
    status: Optional[str] = None,
    user_id: Optional[str] = None,
    db_path: Optional[str] = None,
) -> Optional[Dict[str, Any]]:
    """
    Updates an existing session record by merging updates into its state.
    Preserves all existing unmentioned fields.
    Transactionally commits changes to SQLite.
    Returns the updated session dict or None if session does not exist.
    """
    if not session_id or not isinstance(session_id, str):
        return None

    from agents.mongo_store import is_mongodb_mode
    if is_mongodb_mode():
        from agents import mongo_store
        return mongo_store.update_chat_session(
            session_id=session_id.strip(),
            updates=updates,
            status=status,
            user_id=user_id,
        )

    actual_db_path = db_path or DEFAULT_DB_PATH
    existing = get_session(session_id, db_path=actual_db_path)
    if not existing:
        return None

    state = existing.get("state", {})
    now_iso = _get_utc_now_iso()
    new_status = status if status is not None else existing.get("status", "ACTIVE")
    new_user_id = user_id if user_id is not None else existing.get("user_id")

    if updates:
        for k, v in updates.items():
            if k == "user_id" and v is not None:
                new_user_id = str(v).strip()
            elif isinstance(v, dict) and isinstance(state.get(k), dict):
                # Deep merge for dictionary sub-trees (e.g. requirements, selected_options)
                state[k].update(v)
            else:
                state[k] = v

    state_json = json.dumps(state, ensure_ascii=False)

    with _get_db_connection(actual_db_path) as conn:
        cursor = conn.cursor()
        cursor.execute(
            """
            UPDATE sessions
            SET status = ?, updated_at = ?, state_json = ?, user_id = ?
            WHERE session_id = ?
            """,
            (new_status, now_iso, state_json, new_user_id, session_id.strip()),
        )
        conn.commit()

    return {
        "session_id": session_id.strip(),
        "status": new_status,
        "created_at": existing["created_at"],
        "updated_at": now_iso,
        "user_id": new_user_id,
        "state": state,
    }


def update_session_user(
    session_id: str,
    user_id: str,
    db_path: Optional[str] = None,
) -> bool:
    """Associates an active session with a server-verified user_id and invalidates any guest capability."""
    if not session_id or not user_id:
        return False

    from agents.mongo_store import is_mongodb_mode
    if is_mongodb_mode():
        from agents import mongo_store
        return mongo_store.update_session_user(session_id.strip(), user_id.strip())

    actual_db_path = db_path or DEFAULT_DB_PATH
    init_db(actual_db_path)
    with _get_db_connection(actual_db_path) as conn:
        cursor = conn.cursor()
        cursor.execute(
            "UPDATE sessions SET user_id = ?, guest_token_hash = NULL, guest_token_expires_at = NULL WHERE session_id = ?",
            (user_id.strip(), session_id.strip()),
        )
        conn.commit()
        return cursor.rowcount > 0


def claim_guest_session_for_transfer(
    session_id: str,
    user_id: str,
    db_path: Optional[str] = None,
) -> Tuple[bool, Optional[str]]:
    """
    Atomically claims an unowned guest session (or idempotently confirms one already
    owned by user_id) AND clears guest_token_hash/expiry in the same database statement
    so neither another process nor a replayed guest token can hijack it.
    Returns (claimed_ok, current_owner_or_none).
    """
    sid = (session_id or "").strip() if isinstance(session_id, str) else ""
    uid = (user_id or "").strip() if isinstance(user_id, str) else ""
    if not sid or not uid:
        return False, None

    from agents.mongo_store import is_mongodb_mode
    if is_mongodb_mode():
        from agents import mongo_store
        return mongo_store.claim_guest_session_for_transfer(sid, uid)

    actual_db_path = db_path or DEFAULT_DB_PATH
    init_db(actual_db_path)
    now_iso = datetime.now(timezone.utc).isoformat()
    with _get_db_connection(actual_db_path) as conn:
        cursor = conn.cursor()
        cursor.execute(
            """
            UPDATE sessions
            SET user_id = ?, guest_token_hash = NULL, guest_token_expires_at = NULL, updated_at = ?
            WHERE session_id = ? AND (user_id IS NULL OR user_id = '' OR user_id = ?)
            """,
            (uid, now_iso, sid, uid),
        )
        conn.commit()
        if cursor.rowcount > 0:
            return True, uid
        cursor.execute("SELECT user_id FROM sessions WHERE session_id = ?", (sid,))
        row = cursor.fetchone()
        return False, (row[0] if row else None)


def ensure_guest_session_token(
    session_id: str,
    ttl_days: int = GUEST_SESSION_TTL_DAYS,
    db_path: Optional[str] = None,
) -> Optional[str]:
    """
    Issues a guest capability token ONLY if the guest session exists, has no user_id,
    and does not already have an active token hash. Never overwrites existing guest capability.
    """
    if not session_id or not isinstance(session_id, str):
        return None
    sid = session_id.strip()
    sess = get_session(sid, db_path=db_path)
    if not sess or sess.get("user_id") or sess.get("guest_token_hash"):
        return None

    raw_token = secrets.token_urlsafe(32)
    tok_hash = hash_guest_session_token(sid, raw_token)
    exp_iso = (datetime.now(timezone.utc) + timedelta(days=ttl_days)).isoformat()

    from agents.mongo_store import is_mongodb_mode
    if is_mongodb_mode():
        from agents import mongo_store
        if mongo_store.set_guest_session_token_if_unset(sid, tok_hash, exp_iso):
            return raw_token
        return None

    actual_db_path = db_path or DEFAULT_DB_PATH
    init_db(actual_db_path)
    with _get_db_connection(actual_db_path) as conn:
        cursor = conn.cursor()
        cursor.execute(
            """
            UPDATE sessions
            SET guest_token_hash = ?, guest_token_expires_at = ?
            WHERE session_id = ? AND (user_id IS NULL OR user_id = '') AND (guest_token_hash IS NULL OR guest_token_hash = '')
            """,
            (tok_hash, exp_iso, sid),
        )
        conn.commit()
        return raw_token if cursor.rowcount > 0 else None


def verify_guest_session_token(
    session_id: str,
    raw_token: Optional[str],
    db_path: Optional[str] = None,
) -> bool:
    """
    Verifies a guest session capability token against stored hashed capability and expiry.
    Rejects owned user sessions, missing/expired tokens, and cross-session tokens.
    """
    if not session_id or not raw_token or not isinstance(raw_token, str):
        return False
    sid = session_id.strip()
    sess = get_session(sid, db_path=db_path)
    if not sess or sess.get("user_id"):
        return False
    stored_hash = sess.get("guest_token_hash")
    exp_str = sess.get("guest_token_expires_at")
    if not stored_hash or not exp_str:
        return False
    try:
        if datetime.now(timezone.utc) > datetime.fromisoformat(str(exp_str)):
            invalidate_guest_session_token(sid, db_path=db_path)
            return False
    except Exception:
        return False
    candidate_hash = hash_guest_session_token(sid, raw_token.strip())
    return bool(candidate_hash) and hmac.compare_digest(str(stored_hash), candidate_hash)


def invalidate_guest_session_token(
    session_id: str,
    db_path: Optional[str] = None,
) -> bool:
    """Invalidates any stored guest capability token for a session."""
    if not session_id or not isinstance(session_id, str):
        return False
    sid = session_id.strip()
    from agents.mongo_store import is_mongodb_mode
    if is_mongodb_mode():
        from agents import mongo_store
        return mongo_store.clear_guest_session_token(sid)

    actual_db_path = db_path or DEFAULT_DB_PATH
    init_db(actual_db_path)
    with _get_db_connection(actual_db_path) as conn:
        cursor = conn.cursor()
        cursor.execute(
            "UPDATE sessions SET guest_token_hash = NULL, guest_token_expires_at = NULL WHERE session_id = ?",
            (sid,),
        )
        conn.commit()
        return cursor.rowcount > 0


def get_sessions_by_user(
    user_id: str,
    limit: int = 50,
    db_path: Optional[str] = None,
) -> List[Dict[str, Any]]:
    """Retrieves all sessions tagged with user_id ordered by last update time."""
    if not user_id:
        return []

    from agents.mongo_store import is_mongodb_mode
    if is_mongodb_mode():
        from agents import mongo_store
        return mongo_store.get_sessions_by_user(user_id.strip())

    actual_db_path = db_path or DEFAULT_DB_PATH
    init_db(actual_db_path)
    with _get_db_connection(actual_db_path) as conn:
        cursor = conn.cursor()
        cursor.execute(
            """
            SELECT session_id, status, created_at, updated_at, user_id
            FROM sessions
            WHERE user_id = ?
            ORDER BY updated_at DESC
            LIMIT ?
            """,
            (user_id.strip(), limit),
        )
        rows = cursor.fetchall()
        return [
            {
                "session_id": r[0],
                "status": r[1],
                "created_at": r[2],
                "updated_at": r[3],
                "user_id": r[4],
            }
            for r in rows
        ]


def delete_session(
    session_id: str,
    db_path: Optional[str] = None,
) -> bool:
    """Deletes a session record. Returns True if deleted, False if not found."""
    if not session_id or not isinstance(session_id, str):
        return False

    from agents.mongo_store import is_mongodb_mode
    if is_mongodb_mode():
        from agents import mongo_store
        return mongo_store.delete_chat_session(session_id.strip())

    actual_db_path = db_path or DEFAULT_DB_PATH
    init_db(actual_db_path)

    with _get_db_connection(actual_db_path) as conn:
        cursor = conn.cursor()
        cursor.execute(
            "DELETE FROM sessions WHERE session_id = ?",
            (session_id.strip(),),
        )
        sessions_deleted = cursor.rowcount > 0
        cursor.execute(
            "DELETE FROM messages WHERE session_id = ?",
            (session_id.strip(),),
        )
        conn.commit()
        return sessions_deleted


def list_sessions(
    limit: int = 50,
    db_path: Optional[str] = None,
) -> List[Dict[str, Any]]:
    """Lists recent session summaries ordered by last update time."""
    from agents.mongo_store import is_mongodb_mode
    if is_mongodb_mode():
        from agents import mongo_store
        return mongo_store.list_chat_sessions(limit=limit)

    actual_db_path = db_path or DEFAULT_DB_PATH
    init_db(actual_db_path)

    with _get_db_connection(actual_db_path) as conn:
        cursor = conn.cursor()
        cursor.execute(
            """
            SELECT session_id, status, created_at, updated_at
            FROM sessions
            ORDER BY updated_at DESC
            LIMIT ?
            """,
            (limit,),
        )
        rows = cursor.fetchall()

    return [
        {
            "session_id": r[0],
            "status": r[1],
            "created_at": r[2],
            "updated_at": r[3],
        }
        for r in rows
    ]


def add_message(
    session_id: str,
    role: str,
    content: str,
    metadata: Optional[Dict[str, Any]] = None,
    db_path: Optional[str] = None,
) -> Optional[int]:
    """
    Persists a dialogue message (user, assistant, or system) for a session.
    Returns the auto-incremented message ID, or None if session_id/content is invalid.
    """
    if not session_id or not isinstance(session_id, str) or not session_id.strip():
        return None
    if not content or not isinstance(content, str):
        return None
    if role not in ("user", "assistant", "system"):
        role = "user"

    actual_db_path = db_path or DEFAULT_DB_PATH
    init_db(actual_db_path)
    sid = session_id.strip()
    now_iso = _get_utc_now_iso()

    from agents.mongo_store import is_mongodb_mode
    if is_mongodb_mode():
        from agents import mongo_store
        msg_doc = mongo_store.add_chat_message(sid, role, content, metadata=metadata, now_iso=now_iso)
        return msg_doc.get("id")

    meta_json = json.dumps(metadata, ensure_ascii=False) if metadata is not None else None

    lock = get_session_lock(sid)
    with lock:
        with _get_db_connection(actual_db_path) as conn:
            cursor = conn.cursor()
            cursor.execute(
                """
                INSERT INTO messages (session_id, role, content, metadata_json, created_at)
                VALUES (?, ?, ?, ?, ?)
                """,
                (sid, role, content, meta_json, now_iso),
            )
            msg_id = cursor.lastrowid
            conn.commit()
            return msg_id


def get_messages(
    session_id: str,
    limit: int = 100,
    db_path: Optional[str] = None,
) -> List[Dict[str, Any]]:
    """
    Retrieves chronological messages for a given session_id.
    Returns empty list if session_id is invalid or no messages exist.
    """
    if not session_id or not isinstance(session_id, str) or not session_id.strip():
        return []

    from agents.mongo_store import is_mongodb_mode
    if is_mongodb_mode():
        from agents import mongo_store
        return mongo_store.get_chat_messages(session_id.strip(), limit=limit)

    actual_db_path = db_path or DEFAULT_DB_PATH
    init_db(actual_db_path)
    sid = session_id.strip()

    with _get_db_connection(actual_db_path) as conn:
        cursor = conn.cursor()
        cursor.execute(
            """
            SELECT id, session_id, role, content, metadata_json, created_at
            FROM messages
            WHERE session_id = ?
            ORDER BY id ASC
            LIMIT ?
            """,
            (sid, limit),
        )
        rows = cursor.fetchall()

    messages = []
    for r in rows:
        meta = None
        if r[4]:
            try:
                meta = json.loads(r[4])
            except (json.JSONDecodeError, TypeError):
                meta = {}
        messages.append({
            "id": r[0],
            "session_id": r[1],
            "role": r[2],
            "content": r[3],
            "metadata": meta,
            "created_at": r[5],
        })
    return messages


def merge_latest_assistant_metadata(
    session_id: str,
    extra_metadata: Dict[str, Any],
    db_path: Optional[str] = None,
) -> bool:
    """
    Merges non-empty metadata fields onto the latest assistant message of a session
    without overwriting any existing non-empty keys.
    """
    if not session_id or not isinstance(session_id, str) or not session_id.strip():
        return False
    if not isinstance(extra_metadata, dict) or not extra_metadata:
        return False

    clean_extra = {k: v for k, v in extra_metadata.items() if v is not None and v != ""}
    if not clean_extra:
        return False

    sid = session_id.strip()

    from agents.mongo_store import is_mongodb_mode
    if is_mongodb_mode():
        from agents import mongo_store
        coll = mongo_store._get_coll("chat_messages")
        latest = coll.find_one({"session_id": sid, "role": "assistant"}, sort=[("created_at", -1)])
        if not latest:
            return False
        existing_meta = dict(latest.get("metadata") or {})
        updated = False
        for k, v in clean_extra.items():
            if not existing_meta.get(k):
                existing_meta[k] = v
                updated = True
        if not updated:
            return True
        coll.update_one({"_id": latest["_id"]}, {"$set": {"metadata": existing_meta}})
        return True

    actual_db_path = db_path or DEFAULT_DB_PATH
    init_db(actual_db_path)

    lock = get_session_lock(sid)
    with lock:
        with _get_db_connection(actual_db_path) as conn:
            cursor = conn.cursor()
            cursor.execute(
                """
                SELECT id, metadata_json
                FROM messages
                WHERE session_id = ? AND role = 'assistant'
                ORDER BY id DESC
                LIMIT 1
                """,
                (sid,),
            )
            row = cursor.fetchone()
            if not row:
                return False
            msg_id, raw_meta = row
            try:
                existing_meta = json.loads(raw_meta) if raw_meta else {}
                if not isinstance(existing_meta, dict):
                    existing_meta = {}
            except (json.JSONDecodeError, TypeError):
                existing_meta = {}
            updated = False
            for k, v in clean_extra.items():
                if not existing_meta.get(k):
                    existing_meta[k] = v
                    updated = True
            if not updated:
                return True
            cursor.execute(
                "UPDATE messages SET metadata_json = ? WHERE id = ?",
                (json.dumps(existing_meta, ensure_ascii=False), msg_id),
            )
            conn.commit()
            return True


def update_latest_assistant_content(
    session_id: str,
    new_content: str,
    extra_metadata: Optional[Dict[str, Any]] = None,
    db_path: Optional[str] = None,
) -> bool:
    """
    Updates the latest assistant message's text content (and optionally merges metadata)
    so saved transcripts and multi-turn history match the final localized reply.
    """
    if not session_id or not isinstance(session_id, str) or not session_id.strip():
        return False
    if not new_content or not isinstance(new_content, str):
        return False

    sid = session_id.strip()
    clean_extra = (
        {k: v for k, v in extra_metadata.items() if v is not None and v != ""}
        if isinstance(extra_metadata, dict)
        else {}
    )

    from agents.mongo_store import is_mongodb_mode
    if is_mongodb_mode():
        from agents import mongo_store
        coll = mongo_store._get_coll("chat_messages")
        latest = coll.find_one({"session_id": sid, "role": "assistant"}, sort=[("created_at", -1)])
        if not latest:
            return False
        existing_meta = dict(latest.get("metadata") or {})
        for k, v in clean_extra.items():
            existing_meta[k] = v
        coll.update_one(
            {"_id": latest["_id"]},
            {"$set": {"content": new_content, "metadata": existing_meta}},
        )
        return True

    actual_db_path = db_path or DEFAULT_DB_PATH
    init_db(actual_db_path)

    lock = get_session_lock(sid)
    with lock:
        with _get_db_connection(actual_db_path) as conn:
            cursor = conn.cursor()
            cursor.execute(
                """
                SELECT id, metadata_json
                FROM messages
                WHERE session_id = ? AND role = 'assistant'
                ORDER BY id DESC
                LIMIT 1
                """,
                (sid,),
            )
            row = cursor.fetchone()
            if not row:
                return False
            msg_id, raw_meta = row
            try:
                existing_meta = json.loads(raw_meta) if raw_meta else {}
                if not isinstance(existing_meta, dict):
                    existing_meta = {}
            except (json.JSONDecodeError, TypeError):
                existing_meta = {}
            for k, v in clean_extra.items():
                existing_meta[k] = v
            cursor.execute(
                "UPDATE messages SET content = ?, metadata_json = ? WHERE id = ?",
                (new_content, json.dumps(existing_meta, ensure_ascii=False), msg_id),
            )
            conn.commit()
            return True


def clear_messages(
    session_id: str,
    db_path: Optional[str] = None,
) -> bool:
    """Clears message history for a session."""
    if not session_id or not isinstance(session_id, str) or not session_id.strip():
        return False

    from agents.mongo_store import is_mongodb_mode
    if is_mongodb_mode():
        from agents import mongo_store
        return mongo_store.clear_chat_messages(session_id.strip()) >= 0

    actual_db_path = db_path or DEFAULT_DB_PATH
    init_db(actual_db_path)
    sid = session_id.strip()

    lock = get_session_lock(sid)
    with lock:
        with _get_db_connection(actual_db_path) as conn:
            cursor = conn.cursor()
            cursor.execute(
                "DELETE FROM messages WHERE session_id = ?",
                (sid,),
            )
            conn.commit()
            return cursor.rowcount >= 0


def delete_message(
    message_id: Any,
    db_path: Optional[str] = None,
) -> bool:
    """
    Deletes a single message by ID.
    Used for rolling back uncompleted conversational turns when downstream processing fails.
    """
    if not message_id:
        return False

    from agents.mongo_store import is_mongodb_mode
    if is_mongodb_mode():
        from agents import mongo_store
        return mongo_store.delete_chat_message("", str(message_id))

    if not isinstance(message_id, int):
        return False

    actual_db_path = db_path or DEFAULT_DB_PATH
    init_db(actual_db_path)

    with _get_db_connection(actual_db_path) as conn:
        cursor = conn.cursor()
        cursor.execute("DELETE FROM messages WHERE id = ?", (message_id,))
        conn.commit()
        return cursor.rowcount > 0


# ==============================================================================
# WEEK 8: USER-CONTROLLED WORKFLOW PERSISTENCE & HUMAN-IN-THE-LOOP STATE MACHINE
# ==============================================================================

WORKFLOW_STATE_WAITING_FOR_USER = "WAITING_FOR_USER"
WORKFLOW_STATE_OTP_REQUIRED = "OTP_REQUIRED"
WORKFLOW_STATE_CAPTCHA_REQUIRED = "CAPTCHA_REQUIRED"
WORKFLOW_STATE_MANUAL_CONFIRMATION_REQUIRED = "MANUAL_CONFIRMATION_REQUIRED"
WORKFLOW_STATE_USER_ACTION_COMPLETED = "USER_ACTION_COMPLETED"
WORKFLOW_STATE_RESUME_ALLOWED = "RESUME_ALLOWED"
WORKFLOW_STATE_HANDOVER_REQUIRED = "HANDOVER_REQUIRED"
WORKFLOW_STATE_CANCELLED = "CANCELLED"
WORKFLOW_STATE_EXPIRED = "EXPIRED"
WORKFLOW_STATE_COMPLETED = "COMPLETED"

ACTIVE_INTERVENTION_STATES = {
    WORKFLOW_STATE_WAITING_FOR_USER,
    WORKFLOW_STATE_OTP_REQUIRED,
    WORKFLOW_STATE_CAPTCHA_REQUIRED,
    WORKFLOW_STATE_MANUAL_CONFIRMATION_REQUIRED,
    WORKFLOW_STATE_USER_ACTION_COMPLETED,
    WORKFLOW_STATE_RESUME_ALLOWED,
}

RESUMABLE_STATES = {
    WORKFLOW_STATE_WAITING_FOR_USER,
    WORKFLOW_STATE_OTP_REQUIRED,
    WORKFLOW_STATE_CAPTCHA_REQUIRED,
    WORKFLOW_STATE_MANUAL_CONFIRMATION_REQUIRED,
    WORKFLOW_STATE_USER_ACTION_COMPLETED,
    WORKFLOW_STATE_RESUME_ALLOWED,
}

SENSITIVE_KEY_PATTERNS = {
    "otp", "password", "passcode", "pin", "cvv", "captcha", "secret", "card_number",
    "credit_card", "debit_card", "auth_token", "private_key", "payment_token"
}


def sanitize_checkpoint_data(data: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    """
    Strict security filter: removes any sensitive security attributes from checkpoint metadata.
    Guarantees OTPs, passwords, CAPTCHA solutions, or payment cards are NEVER stored in SQLite.
    """
    if not data or not isinstance(data, dict):
        return {}
    sanitized: Dict[str, Any] = {}
    for k, v in data.items():
        k_lower = str(k).lower()
        if any(p in k_lower for p in SENSITIVE_KEY_PATTERNS):
            continue
        if isinstance(v, dict):
            sanitized[k] = sanitize_checkpoint_data(v)
        elif isinstance(v, list):
            cleaned_list = []
            for item in v:
                if isinstance(item, dict):
                    cleaned_list.append(sanitize_checkpoint_data(item))
                elif isinstance(item, (str, int, float, bool)):
                    cleaned_list.append(item)
            sanitized[k] = cleaned_list
        elif isinstance(v, (str, int, float, bool)) or v is None:
            sanitized[k] = v
    return sanitized


def create_user_workflow(
    session_id: str,
    state: str,
    step: str,
    operation: str,
    pending_action: str,
    expires_in_seconds: int = 300,
    checkpoint_data: Optional[Dict[str, Any]] = None,
    db_path: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Creates and persists a new user-controlled workflow record in SQLite.
    Guarantees that sensitive credentials (OTP, password, CAPTCHA solution) are stripped.
    Bounded expiration is enforced via expires_at.
    """
    if not session_id or not isinstance(session_id, str) or not session_id.strip():
        raise ValueError("session_id is required to create a workflow")

    actual_db_path = db_path or DEFAULT_DB_PATH
    init_db(actual_db_path)

    workflow_id = f"wf-{uuid.uuid4().hex[:12]}"
    now_dt = datetime.now(timezone.utc)
    now_iso = now_dt.isoformat()
    expires_dt = now_dt + timedelta(seconds=max(30, int(expires_in_seconds)))
    expires_iso = expires_dt.isoformat()

    sanitized_cp = sanitize_checkpoint_data(checkpoint_data)
    cp_json = json.dumps(sanitized_cp, ensure_ascii=False)
    resume_token = str(uuid.uuid4())

    from agents.mongo_store import is_mongodb_mode
    if is_mongodb_mode():
        from agents import mongo_store
        mongo_store.create_workflow(
            workflow_id=workflow_id,
            session_id=session_id.strip(),
            state=state,
            step=step,
            operation=operation,
            pending_action=pending_action,
            checkpoint_data=sanitized_cp,
            resume_token=resume_token,
            created_at=now_iso,
            expires_at=expires_iso,
        )
        return {
            "workflow_id": workflow_id,
            "session_id": session_id.strip(),
            "state": state,
            "step": step,
            "operation": operation,
            "pending_action": pending_action,
            "created_at": now_iso,
            "updated_at": now_iso,
            "expires_at": expires_iso,
            "checkpoint_data": sanitized_cp,
            "resume_token": resume_token,
        }

    with _get_db_connection(actual_db_path) as conn:
        cursor = conn.cursor()
        cursor.execute(
            """
            INSERT INTO user_workflows (
                workflow_id, session_id, state, step, operation,
                pending_action, created_at, updated_at, expires_at,
                checkpoint_data_json, resume_token
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                workflow_id,
                session_id.strip(),
                state,
                step,
                operation,
                pending_action,
                now_iso,
                now_iso,
                expires_iso,
                cp_json,
                resume_token,
            ),
        )
        conn.commit()

    return {
        "workflow_id": workflow_id,
        "session_id": session_id.strip(),
        "state": state,
        "step": step,
        "operation": operation,
        "pending_action": pending_action,
        "created_at": now_iso,
        "updated_at": now_iso,
        "expires_at": expires_iso,
        "checkpoint_data": sanitized_cp,
        "resume_token": resume_token,
    }


def get_user_workflow(
    workflow_id: str,
    session_id: Optional[str] = None,
    db_path: Optional[str] = None,
) -> Optional[Dict[str, Any]]:
    """
    Retrieves a persistent workflow record by workflow_id.
    Enforces cross-session isolation: if session_id is provided and does not match, returns None.
    Automatically checks and enforces expiration: transitions active workflows to EXPIRED if past expires_at.
    """
    if not workflow_id or not isinstance(workflow_id, str) or not workflow_id.strip():
        return None

    from agents.mongo_store import is_mongodb_mode
    if is_mongodb_mode():
        from agents import mongo_store
        return mongo_store.get_workflow(workflow_id.strip(), session_id=session_id)

    actual_db_path = db_path or DEFAULT_DB_PATH
    init_db(actual_db_path)

    with _get_db_connection(actual_db_path) as conn:
        cursor = conn.cursor()
        cursor.execute(
            """
            SELECT workflow_id, session_id, state, step, operation,
                   pending_action, created_at, updated_at, expires_at,
                   checkpoint_data_json, resume_token
            FROM user_workflows
            WHERE workflow_id = ?
            """,
            (workflow_id.strip(),),
        )
        row = cursor.fetchone()

        if not row:
            return None

        (
            wf_id,
            s_id,
            state,
            step,
            operation,
            pending_action,
            created_at,
            updated_at,
            expires_at,
            cp_json,
            resume_token,
        ) = row

        # Cross-session isolation check
        if session_id and session_id.strip() != s_id:
            logger.warning(
                "Cross-session access rejected: workflow %s belongs to session %s, not %s",
                wf_id,
                s_id,
                session_id,
            )
            return None

        # Expiration check
        now_dt = datetime.now(timezone.utc)
        try:
            exp_dt = datetime.fromisoformat(expires_at.replace("Z", "+00:00"))
            if exp_dt.tzinfo is None:
                exp_dt = exp_dt.replace(tzinfo=timezone.utc)
        except Exception:
            exp_dt = now_dt

        if now_dt > exp_dt and state in ACTIVE_INTERVENTION_STATES:
            # Mark expired in DB
            new_updated_at = _get_utc_now_iso()
            cursor.execute(
                """
                UPDATE user_workflows
                SET state = ?, updated_at = ?, pending_action = ?
                WHERE workflow_id = ?
                """,
                (
                    WORKFLOW_STATE_EXPIRED,
                    new_updated_at,
                    "Workflow expired due to inactivity",
                    wf_id,
                ),
            )
            conn.commit()
            state = WORKFLOW_STATE_EXPIRED
            updated_at = new_updated_at
            pending_action = "Workflow expired due to inactivity"

    try:
        cp_data = json.loads(cp_json) if cp_json else {}
    except Exception:
        cp_data = {}

    return {
        "workflow_id": wf_id,
        "session_id": s_id,
        "state": state,
        "step": step,
        "operation": operation,
        "pending_action": pending_action,
        "created_at": created_at,
        "updated_at": updated_at,
        "expires_at": expires_at,
        "checkpoint_data": cp_data,
        "resume_token": resume_token,
    }


def update_user_workflow(
    workflow_id: str,
    session_id: Optional[str] = None,
    state: Optional[str] = None,
    step: Optional[str] = None,
    pending_action: Optional[str] = None,
    checkpoint_data: Optional[Dict[str, Any]] = None,
    db_path: Optional[str] = None,
) -> Optional[Dict[str, Any]]:
    """
    Updates a user-controlled workflow record transactionally.
    Guarantees:
    1. Cross-session isolation if session_id is provided.
    2. Cancelled and expired workflows cannot be modified or resumed.
    3. Checkpoint data is sanitized to prevent sensitive data persistence.
    """
    actual_db_path = db_path or DEFAULT_DB_PATH
    current = get_user_workflow(workflow_id, session_id=session_id, db_path=actual_db_path)
    if not current:
        return None

    # Cancelled or expired workflows must NOT resume or be updated to active
    if current["state"] in (WORKFLOW_STATE_CANCELLED, WORKFLOW_STATE_EXPIRED):
        raise ValueError(f"Cannot update or resume workflow in terminal state: {current['state']}")

    new_state = state if state is not None else current["state"]
    new_step = step if step is not None else current["step"]
    new_pending = pending_action if pending_action is not None else current["pending_action"]

    merged_cp = dict(current.get("checkpoint_data", {}))
    if checkpoint_data:
        merged_cp.update(sanitize_checkpoint_data(checkpoint_data))
    new_cp_json = json.dumps(merged_cp, ensure_ascii=False)
    now_iso = _get_utc_now_iso()

    from agents.mongo_store import is_mongodb_mode
    if is_mongodb_mode():
        from agents import mongo_store
        mongo_store.update_workflow(
            workflow_id=workflow_id.strip(),
            updates={
                "state": new_state,
                "step": new_step,
                "pending_action": new_pending,
                "checkpoint_data": merged_cp,
            },
        )
        current["state"] = new_state
        current["step"] = new_step
        current["pending_action"] = new_pending
        current["checkpoint_data"] = merged_cp
        current["updated_at"] = now_iso
        return current

    with _get_db_connection(actual_db_path) as conn:
        cursor = conn.cursor()
        cursor.execute(
            """
            UPDATE user_workflows
            SET state = ?, step = ?, pending_action = ?, checkpoint_data_json = ?, updated_at = ?
            WHERE workflow_id = ?
            """,
            (new_state, new_step, new_pending, new_cp_json, now_iso, workflow_id.strip()),
        )
        conn.commit()

    current["state"] = new_state
    current["step"] = new_step
    current["pending_action"] = new_pending
    current["checkpoint_data"] = merged_cp
    current["updated_at"] = now_iso
    return current


def cancel_user_workflow(
    workflow_id: str,
    session_id: str,
    reason: str = "User cancelled workflow",
    db_path: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Safely transitions a workflow to CANCELLED state.
    Enforces cross-session security.
    """
    actual_db_path = db_path or DEFAULT_DB_PATH
    current = get_user_workflow(workflow_id, session_id=session_id, db_path=actual_db_path)
    if not current:
        return {
            "status": "error",
            "message": "Workflow not found or session mismatch.",
            "workflow_id": workflow_id,
        }

    now_iso = _get_utc_now_iso()
    from agents.mongo_store import is_mongodb_mode
    if is_mongodb_mode():
        from agents import mongo_store
        mongo_store.cancel_workflow(workflow_id.strip(), reason=reason)
        return {
            "status": "success",
            "workflow_id": workflow_id,
            "state": WORKFLOW_STATE_CANCELLED,
            "message": f"Workflow successfully cancelled: {reason}",
        }

    with _get_db_connection(actual_db_path) as conn:
        cursor = conn.cursor()
        cursor.execute(
            """
            UPDATE user_workflows
            SET state = ?, pending_action = ?, updated_at = ?
            WHERE workflow_id = ?
            """,
            (
                WORKFLOW_STATE_CANCELLED,
                f"CANCELLED: {reason}",
                now_iso,
                workflow_id.strip(),
            ),
        )
        conn.commit()

    return {
        "status": "success",
        "workflow_id": workflow_id,
        "state": WORKFLOW_STATE_CANCELLED,
        "message": f"Workflow successfully cancelled: {reason}",
    }


def list_user_workflows(
    session_id: str,
    active_only: bool = False,
    db_path: Optional[str] = None,
) -> List[Dict[str, Any]]:
    """Lists persistent workflows associated with a specific session_id."""
    if not session_id or not isinstance(session_id, str):
        return []

    from agents.mongo_store import is_mongodb_mode
    if is_mongodb_mode():
        from agents import mongo_store
        wfs = mongo_store.list_workflows(session_id=session_id.strip())
        if active_only:
            wfs = [w for w in wfs if w["state"] in ACTIVE_INTERVENTION_STATES]
        return wfs

    actual_db_path = db_path or DEFAULT_DB_PATH
    init_db(actual_db_path)

    with _get_db_connection(actual_db_path) as conn:
        cursor = conn.cursor()
        cursor.execute(
            """
            SELECT workflow_id, session_id, state, step, operation,
                   pending_action, created_at, updated_at, expires_at,
                   checkpoint_data_json, resume_token
            FROM user_workflows
            WHERE session_id = ?
            ORDER BY created_at DESC
            """,
            (session_id.strip(),),
        )
        rows = cursor.fetchall()

    results = []
    for r in rows:
        wf = {
            "workflow_id": r[0],
            "session_id": r[1],
            "state": r[2],
            "step": r[3],
            "operation": r[4],
            "pending_action": r[5],
            "created_at": r[6],
            "updated_at": r[7],
            "expires_at": r[8],
            "checkpoint_data": json.loads(r[9]) if r[9] else {},
            "resume_token": r[10],
        }
        if active_only and wf["state"] not in ACTIVE_INTERVENTION_STATES:
            continue
        results.append(wf)
    return results


def delete_user_sessions(
    user_id: str,
    extra_session_ids: Optional[List[str]] = None,
    db_path: Optional[str] = None,
) -> Dict[str, int]:
    """
    Deletes all chat sessions, messages, and workflow checkpoints (including orphaned rows
    referenced by extra_session_ids) owned by user_id from SQLite session_store.
    """
    uid = (user_id or "").strip()
    extra_clean = {str(s).strip() for s in (extra_session_ids or []) if s and str(s).strip()}
    if not uid and not extra_clean:
        return {"sessions_deleted": 0, "messages_deleted": 0, "workflows_deleted": 0}

    actual_db_path = db_path or DEFAULT_DB_PATH
    init_db(actual_db_path)

    with _get_db_connection(actual_db_path) as conn:
        cursor = conn.cursor()
        sids = set(extra_clean)
        if uid:
            cursor.execute("SELECT session_id FROM sessions WHERE user_id = ?", (uid,))
            for r in cursor.fetchall():
                if r[0]:
                    sids.add(r[0])

        msg_del = 0
        wf_del = 0
        for sid in sids:
            # Verify any extra_session_id does not belong to a DIFFERENT active user
            if uid and sid in extra_clean:
                cursor.execute("SELECT user_id FROM sessions WHERE session_id = ?", (sid,))
                owner_row = cursor.fetchone()
                if owner_row and owner_row[0] and owner_row[0] != uid:
                    continue
            cursor.execute("DELETE FROM messages WHERE session_id = ?", (sid,))
            msg_del += cursor.rowcount
            cursor.execute("DELETE FROM user_workflows WHERE session_id = ?", (sid,))
            wf_del += cursor.rowcount
        sess_del = 0
        if uid:
            cursor.execute("DELETE FROM sessions WHERE user_id = ?", (uid,))
            sess_del = cursor.rowcount
        conn.commit()
    return {
        "sessions_deleted": sess_del,
        "messages_deleted": msg_del,
        "workflows_deleted": wf_del,
    }


def purge_expired_ephemeral_records(
    now_dt: Optional[datetime] = None,
    workflow_grace_hours: Optional[int] = None,
    db_path: Optional[str] = None,
) -> Dict[str, int]:
    """
    Safely invalidates expired guest capability tokens and purges expired workflow checkpoints
    in SQLite without removing active user sessions or user-saved bookings.
    """
    if workflow_grace_hours is None:
        try:
            from agents.privacy_service import get_retention_policy_config
            workflow_grace_hours = int(get_retention_policy_config()["workflow_purge_grace_hours"])
        except Exception:
            workflow_grace_hours = 24

    ref = now_dt or datetime.now(timezone.utc)
    now_iso = ref.isoformat()
    wf_cutoff_iso = (ref - timedelta(hours=max(1, workflow_grace_hours))).isoformat()

    actual_db_path = db_path or DEFAULT_DB_PATH
    init_db(actual_db_path)
    with _get_db_connection(actual_db_path) as conn:
        cursor = conn.cursor()
        cursor.execute(
            """
            UPDATE sessions
            SET guest_token_hash = NULL, guest_token_expires_at = NULL
            WHERE user_id IS NULL
              AND guest_token_expires_at IS NOT NULL
              AND guest_token_expires_at <= ?
            """,
            (now_iso,),
        )
        guest_expired = cursor.rowcount
        cursor.execute(
            "DELETE FROM user_workflows WHERE expires_at <= ?",
            (wf_cutoff_iso,),
        )
        wf_purged = cursor.rowcount
        conn.commit()
    return {
        "guest_tokens_expired": guest_expired,
        "workflows_purged": wf_purged,
    }




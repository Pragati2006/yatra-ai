"""
agents/mongo_store.py
Persistent storage adapter for MongoDB Atlas in Yatra AI.

Provides full remote persistence for all user-specific categories:
1. User accounts (auth_users)
2. Authentication sessions & OTP challenges (auth_sessions, auth_otp_challenges)
3. Conversation history & saved conversations (chat_sessions, chat_messages, auth_saved_conversations)
4. Saved itineraries (auth_saved_itineraries)
5. Simulated booking records & receipts (auth_user_bookings)
6. User workflows & RPA checkpoints (user_workflows)

Invariants:
- Activated strictly when PERSISTENCE_BACKEND=mongodb.
- Refuses silent fallback to ephemeral SQLite when in cloud mode.
- Sanitizes and prevents logging of any credentials or secrets.
- Enforces strict user-id and session-id isolation across all operations.
"""

import os
import json
import uuid
import hmac
import hashlib
import logging
import threading
from datetime import datetime, timezone, timedelta
from typing import Any, Dict, List, Optional, Tuple

logger = logging.getLogger(__name__)


def is_mongodb_mode() -> bool:
    """Returns True if MongoDB persistence is explicitly configured or running in production/staging with MONGO_URI."""
    explicit = os.getenv("PERSISTENCE_BACKEND", "").strip().lower()
    env = os.getenv("APP_ENV", os.getenv("ENV", "")).strip().lower()
    is_staging = env in ("staging", "stage")
    if is_staging:
        if explicit == "sqlite":
            raise RuntimeError(
                "CRITICAL STAGING CONFIGURATION ERROR: PERSISTENCE_BACKEND=sqlite is forbidden in staging mode."
            )
        return True
    if explicit == "mongodb":
        return True
    if explicit == "sqlite":
        return False
    is_prod = env in ("production", "prod", "live")
    return bool(is_prod and os.getenv("MONGO_URI"))


def _get_coll(name: str):
    """
    Retrieves collection from mongo_db module.
    Raises RuntimeError if MongoDB is unavailable in cloud persistence mode.
    """
    try:
        import mongo_db
        if not mongo_db.is_available():
            raise RuntimeError(
                f"CRITICAL PERSISTENCE FAILURE: Persistence backend 'mongodb' requested, "
                f"but MongoDB Atlas is unreachable. Refusing silent fallback to ephemeral storage."
            )
        coll = mongo_db.get_collection(name)
        if coll is None:
            raise RuntimeError(
                f"CRITICAL PERSISTENCE FAILURE: Collection '{name}' unavailable in MongoDB Atlas."
            )
        return coll
    except Exception as exc:
        if "CRITICAL PERSISTENCE FAILURE" in str(exc):
            raise
        raise RuntimeError(
            f"CRITICAL PERSISTENCE FAILURE: MongoDB Atlas connection error: {exc}. "
            f"Refusing silent fallback to ephemeral storage."
        ) from exc


def ensure_indexes():
    """Idempotently ensures all required indexes and unique constraints exist."""
    if not is_mongodb_mode():
        return
    try:
        # 1. User accounts: unique email
        users_coll = _get_coll("auth_users")
        users_coll.create_index("email", unique=True)
        users_coll.create_index("user_id", unique=True)

        # 2. Auth sessions: index on token_hash, user_id, and expires_at
        sessions_coll = _get_coll("auth_sessions")
        sessions_coll.create_index("token_hash", unique=True, sparse=True)
        sessions_coll.create_index("user_id")
        sessions_coll.create_index("expires_at")

        # 3. OTP challenges: index on email
        otp_coll = _get_coll("auth_otp_challenges")
        otp_coll.create_index("email", unique=True)

        # 4. Saved itineraries: compound user_id + created_at + updated_at
        itin_coll = _get_coll("auth_saved_itineraries")
        itin_coll.create_index([("user_id", 1), ("created_at", -1)])
        itin_coll.create_index([("user_id", 1), ("source_key", 1)])

        # 4b. Itinerary collaboration members & invites
        members_coll = _get_coll("itinerary_members")
        members_coll.create_index([("itinerary_id", 1), ("user_id", 1)], unique=True)
        members_coll.create_index([("user_id", 1), ("revoked_at", 1)])

        invites_coll = _get_coll("itinerary_invites")
        invites_coll.create_index("token_hash", unique=True)
        invites_coll.create_index([("itinerary_id", 1), ("revoked_at", 1)])

        # 5. Saved conversations: compound user_id + created_at
        conv_coll = _get_coll("auth_saved_conversations")
        conv_coll.create_index([("user_id", 1), ("created_at", -1)])

        # 6. User bookings: unique booking_id, compound user_id + created_at
        bookings_coll = _get_coll("auth_user_bookings")
        bookings_coll.create_index("booking_id", unique=True)
        bookings_coll.create_index([("user_id", 1), ("created_at", -1)])

        # 7. Chat sessions & messages
        chat_sess = _get_coll("chat_sessions")
        chat_sess.create_index("session_id", unique=True)
        chat_sess.create_index("user_id")

        chat_msg = _get_coll("chat_messages")
        chat_msg.create_index([("session_id", 1), ("created_at", 1)])

        # 8. Workflows
        wf_coll = _get_coll("user_workflows")
        wf_coll.create_index("workflow_id", unique=True)
        wf_coll.create_index("session_id")
        wf_coll.create_index("expires_at")

        # 9. Policy & AI Disclosure Consents + Expiry & Native MongoDB TTL Indexes (AUD-017)
        # Note: TTL expireAfterSeconds=0 applies ONLY to ephemeral OTP challenges, expired
        # auth_sessions, and expired user_workflows via BSON Date field `ttl_expire_at`.
        # User accounts, bookings, saved conversations, saved/shared itineraries NEVER get TTL.
        consent_coll = _get_coll("policy_consents")
        consent_coll.create_index([("user_id", 1), ("accepted_at", -1)])
        consent_coll.create_index("subject_key")
        otp_coll.create_index("expires_at")
        otp_coll.create_index("ttl_expire_at", expireAfterSeconds=0)
        sessions_coll.create_index("ttl_expire_at", expireAfterSeconds=0)
        wf_coll.create_index("ttl_expire_at", expireAfterSeconds=0)
        chat_sess.create_index("guest_token_expires_at")
    except Exception as exc:
        logger.warning("MongoDB index initialization notice: %s", exc)


# =============================================================================
# 1. User Accounts (auth_users)
# =============================================================================

def get_user_by_email(email: str) -> Optional[Dict[str, Any]]:
    coll = _get_coll("auth_users")
    doc = coll.find_one({"email": email})
    if not doc:
        return None
    prefs = doc.get("preferences") or {}
    email = doc.get("email")
    explicit_name = doc.get("name") or (prefs.get("name") if isinstance(prefs, dict) else None)
    if not explicit_name and email and "@" in str(email):
        local = str(email).split("@", 1)[0].replace(".", " ").replace("_", " ").replace("-", " ").strip()
        explicit_name = " ".join(w.capitalize() for w in local.split()) if local else "Pilgrim Devotee"
    return {
        "user_id": doc.get("user_id") or str(doc.get("_id")),
        "email": email,
        "name": explicit_name or "Pilgrim Devotee",
        "created_at": doc.get("created_at"),
        "updated_at": doc.get("updated_at"),
        "preferences": prefs,
    }


def get_user_by_id(user_id: str) -> Optional[Dict[str, Any]]:
    coll = _get_coll("auth_users")
    doc = coll.find_one({"$or": [{"user_id": user_id}, {"_id": user_id}]})
    if not doc:
        return None
    prefs = doc.get("preferences") or {}
    email = doc.get("email")
    explicit_name = doc.get("name") or (prefs.get("name") if isinstance(prefs, dict) else None)
    if not explicit_name and email and "@" in str(email):
        local = str(email).split("@", 1)[0].replace(".", " ").replace("_", " ").replace("-", " ").strip()
        explicit_name = " ".join(w.capitalize() for w in local.split()) if local else "Pilgrim Devotee"
    return {
        "user_id": doc.get("user_id") or str(doc.get("_id")),
        "email": email,
        "name": explicit_name or "Pilgrim Devotee",
        "created_at": doc.get("created_at"),
        "updated_at": doc.get("updated_at"),
        "preferences": prefs,
    }


def create_user(user_id: str, email: str, preferences: Dict[str, Any], now_iso: str) -> Dict[str, Any]:
    coll = _get_coll("auth_users")
    doc = {
        "_id": user_id,
        "user_id": user_id,
        "email": email,
        "created_at": now_iso,
        "updated_at": now_iso,
        "preferences": preferences,
    }
    coll.insert_one(doc)
    return {
        "user_id": user_id,
        "email": email,
        "created_at": now_iso,
        "updated_at": now_iso,
        "preferences": preferences,
    }


def get_user_profile_summary(user_id: str) -> Optional[Dict[str, Any]]:
    user = get_user_by_id(user_id)
    if not user:
        return None
    itin_coll = _get_coll("auth_saved_itineraries")
    conv_coll = _get_coll("auth_saved_conversations")
    book_coll = _get_coll("auth_user_bookings")

    itin_count = itin_coll.count_documents({"user_id": user_id})
    conv_count = conv_coll.count_documents({"user_id": user_id})
    book_count = book_coll.count_documents({"user_id": user_id})

    return {
        "user_id": user["user_id"],
        "email": user["email"],
        "created_at": user["created_at"],
        "updated_at": user["updated_at"],
        "preferences": user.get("preferences") or {},
        "stats": {
            "saved_itineraries_count": itin_count,
            "saved_conversations_count": conv_count,
            "confirmed_bookings_count": book_count,
        },
    }


# =============================================================================
# 2. OTP Challenges & Auth Sessions
# =============================================================================

def _parse_utc_dt(iso_str: str) -> datetime:
    try:
        dt = datetime.fromisoformat(str(iso_str))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc)
    except Exception:
        return datetime.now(timezone.utc)


def save_otp_challenge(email: str, otp_hash: str, now_iso: str, expires_at: str) -> bool:
    coll = _get_coll("auth_otp_challenges")
    try:
        from agents.privacy_service import get_retention_policy_config
        otp_grace = int(get_retention_policy_config()["otp_purge_grace_seconds"])
    except Exception:
        otp_grace = 300
    ttl_dt = _parse_utc_dt(expires_at) + timedelta(seconds=max(0, otp_grace))
    coll.update_one(
        {"email": email},
        {
            "$set": {
                "_id": email,
                "email": email,
                "otp_hash": otp_hash,
                "attempts": 0,
                "created_at": now_iso,
                "expires_at": expires_at,
                "ttl_expire_at": ttl_dt,
                "last_requested_at": now_iso,
            }
        },
        upsert=True,
    )
    return True


def get_otp_challenge(email: str) -> Optional[Dict[str, Any]]:
    coll = _get_coll("auth_otp_challenges")
    doc = coll.find_one({"email": email})
    if not doc:
        return None
    return {
        "email": doc.get("email"),
        "otp_hash": doc.get("otp_hash"),
        "attempts": doc.get("attempts", 0),
        "created_at": doc.get("created_at"),
        "expires_at": doc.get("expires_at"),
        "last_requested_at": doc.get("last_requested_at"),
    }


def update_otp_attempts(email: str, attempts: int) -> bool:
    coll = _get_coll("auth_otp_challenges")
    res = coll.update_one({"email": email}, {"$set": {"attempts": attempts}})
    return res.modified_count > 0


def delete_otp_challenge(email: str) -> bool:
    coll = _get_coll("auth_otp_challenges")
    res = coll.delete_one({"email": email})
    return res.deleted_count > 0


def create_auth_session(token_hash: str, user_id: str, email: str, now_iso: str, expires_at: str) -> bool:
    coll = _get_coll("auth_sessions")
    doc = {
        "_id": token_hash,
        "token_hash": token_hash,
        "user_id": user_id,
        "email": email,
        "created_at": now_iso,
        "expires_at": expires_at,
        "ttl_expire_at": _parse_utc_dt(expires_at),
    }
    coll.insert_one(doc)
    return True


def get_auth_session(token_hash: str, legacy_raw_token: Optional[str] = None) -> Optional[Dict[str, Any]]:
    coll = _get_coll("auth_sessions")
    doc = coll.find_one({"$or": [{"token_hash": token_hash}, {"_id": token_hash}]})
    if not doc and legacy_raw_token:
        legacy_doc = coll.find_one({"session_token": legacy_raw_token, "token_hash": {"$exists": False}})
        if legacy_doc:
            now = datetime.now(timezone.utc)
            try:
                is_expired = now > datetime.fromisoformat(str(legacy_doc.get("expires_at") or ""))
            except Exception:
                is_expired = True
            coll.delete_one({"_id": legacy_doc["_id"]})
            if is_expired:
                return None
            upgraded = {
                "_id": token_hash,
                "token_hash": token_hash,
                "user_id": legacy_doc.get("user_id"),
                "email": legacy_doc.get("email"),
                "created_at": legacy_doc.get("created_at"),
                "expires_at": legacy_doc.get("expires_at"),
            }
            coll.insert_one(upgraded)
            doc = upgraded
    if not doc:
        return None
    return {
        "token_hash": doc.get("token_hash") or str(doc.get("_id")),
        "user_id": doc.get("user_id"),
        "email": doc.get("email"),
        "created_at": doc.get("created_at"),
        "expires_at": doc.get("expires_at"),
    }


def delete_auth_session(token_hash: str, legacy_raw_token: Optional[str] = None) -> bool:
    coll = _get_coll("auth_sessions")
    clauses = [{"token_hash": token_hash}, {"_id": token_hash}]
    if legacy_raw_token:
        clauses.append({"session_token": legacy_raw_token})
    res = coll.delete_one({"$or": clauses})
    return res.deleted_count > 0


# =============================================================================
# 3. User Saved Itineraries
# =============================================================================

def save_itinerary(itinerary_id: str, user_id: str, title: str, now_iso: str, data: Any) -> Dict[str, Any]:
    coll = _get_coll("auth_saved_itineraries")
    doc = {
        "_id": itinerary_id,
        "itinerary_id": itinerary_id,
        "user_id": user_id,
        "title": title,
        "created_at": now_iso,
        "data": data,
    }
    coll.insert_one(doc)
    return {
        "itinerary_id": itinerary_id,
        "user_id": user_id,
        "title": title,
        "created_at": now_iso,
        "data": data,
    }


def get_saved_itineraries(user_id: str) -> List[Dict[str, Any]]:
    coll = _get_coll("auth_saved_itineraries")
    docs = coll.find({"user_id": user_id}).sort("created_at", -1)
    results = []
    for d in docs:
        results.append({
            "itinerary_id": d.get("itinerary_id") or str(d.get("_id")),
            "title": d.get("title"),
            "created_at": d.get("created_at"),
            "data": d.get("data"),
        })
    return results


def delete_saved_itinerary(user_id: str, itinerary_id: str) -> bool:
    coll = _get_coll("auth_saved_itineraries")
    res = coll.delete_one({"user_id": user_id, "$or": [{"itinerary_id": itinerary_id}, {"_id": itinerary_id}]})
    return res.deleted_count > 0


# =============================================================================
# 4. User Saved Conversations
# =============================================================================

def save_conversation(
    conversation_id: str,
    user_id: str,
    title: str,
    now_iso: str,
    messages: List[Dict[str, Any]],
    trip_request: Optional[Dict[str, Any]] = None,
    itinerary: Optional[Any] = None,
) -> Dict[str, Any]:
    coll = _get_coll("auth_saved_conversations")
    existing = coll.find_one({"conversation_id": conversation_id, "user_id": user_id})
    created_at = existing.get("created_at") if existing else now_iso

    set_doc = {
        "_id": conversation_id,
        "conversation_id": conversation_id,
        "user_id": user_id,
        "title": title,
        "created_at": created_at,
        "updated_at": now_iso,
        "messages": messages,
    }
    if trip_request is not None:
        set_doc["trip_request"] = trip_request
    elif existing and existing.get("trip_request"):
        set_doc["trip_request"] = existing.get("trip_request")

    if itinerary is not None:
        set_doc["itinerary"] = itinerary
    elif existing and existing.get("itinerary"):
        set_doc["itinerary"] = existing.get("itinerary")

    coll.update_one(
        {"conversation_id": conversation_id, "user_id": user_id},
        {"$set": set_doc},
        upsert=True,
    )
    return {
        "conversation_id": conversation_id,
        "user_id": user_id,
        "title": title,
        "created_at": created_at,
        "updated_at": now_iso,
        "messages": messages,
        "trip_request": set_doc.get("trip_request"),
        "itinerary": set_doc.get("itinerary"),
    }


def get_saved_conversations(user_id: str) -> List[Dict[str, Any]]:
    coll = _get_coll("auth_saved_conversations")
    docs = coll.find({"user_id": user_id}).sort([("updated_at", -1), ("created_at", -1)])
    results = []
    for d in docs:
        results.append({
            "conversation_id": d.get("conversation_id") or str(d.get("_id")),
            "title": d.get("title"),
            "created_at": d.get("created_at"),
            "updated_at": d.get("updated_at") or d.get("created_at"),
            "messages": d.get("messages") or [],
            "trip_request": d.get("trip_request"),
            "itinerary": d.get("itinerary"),
        })
    return results


def get_saved_conversation(user_id: str, conversation_id: str) -> Optional[Dict[str, Any]]:
    coll = _get_coll("auth_saved_conversations")
    doc = coll.find_one({"user_id": user_id, "$or": [{"conversation_id": conversation_id}, {"_id": conversation_id}]})
    if not doc:
        return None
    return {
        "conversation_id": doc.get("conversation_id") or str(doc.get("_id")),
        "title": doc.get("title"),
        "created_at": doc.get("created_at"),
        "updated_at": doc.get("updated_at") or doc.get("created_at"),
        "messages": doc.get("messages") or [],
        "trip_request": doc.get("trip_request"),
        "itinerary": doc.get("itinerary"),
    }


def sync_saved_conversation_messages(user_id: str, conversation_id: str, messages: List[Dict[str, Any]]) -> bool:
    coll = _get_coll("auth_saved_conversations")
    now_iso = datetime.now(timezone.utc).isoformat()
    res = coll.update_one(
        {"user_id": user_id, "$or": [{"conversation_id": conversation_id}, {"_id": conversation_id}]},
        {"$set": {"messages": messages, "updated_at": now_iso}},
    )
    return res.matched_count > 0


def delete_saved_conversation(user_id: str, conversation_id: str) -> bool:
    coll = _get_coll("auth_saved_conversations")
    res = coll.delete_one({"user_id": user_id, "$or": [{"conversation_id": conversation_id}, {"_id": conversation_id}]})
    return res.deleted_count > 0


# =============================================================================
# 5. User Bookings (auth_user_bookings)
# =============================================================================

def save_booking(user_id: str, booking_data: Dict[str, Any]) -> Dict[str, Any]:
    coll = _get_coll("auth_user_bookings")
    bid = str(booking_data.get("booking_id")).strip()

    # Ownership check if booking already exists
    existing = coll.find_one({"$or": [{"booking_id": bid}, {"_id": bid}]})
    if existing and existing.get("user_id") != user_id:
        raise PermissionError(f"Booking {bid} does not belong to user {user_id}")

    now_iso = datetime.now(timezone.utc).isoformat()
    created_at = (existing.get("created_at") if existing else None) or booking_data.get("created_at") or now_iso
    doc = {
        "_id": bid,
        "booking_id": bid,
        "user_id": user_id,
        "session_id": booking_data.get("session_id"),
        "plan_version": int(booking_data.get("plan_version") or 1),
        "user_name": booking_data.get("user_name") or "Pilgrim",
        "pax_count": int(booking_data.get("pax_count") or 1),
        "slot_date": str(booking_data.get("slot_date") or ""),
        "category": str(booking_data.get("category") or "Normal Darshan"),
        "slot_time": str(booking_data.get("slot_time") or ""),
        "transport_mode": str(booking_data.get("transport_mode") or "Train"),
        "transport_info": str(booking_data.get("transport_info") or ""),
        "hotel_name": booking_data.get("hotel_name"),
        "total_price": float(booking_data.get("total_price") or 0.0),
        "payment_status": str(booking_data.get("payment_status") or "COMPLETED_SANDBOX"),
        "status": str(booking_data.get("status") or "SIMULATED_ISSUED"),
        "created_at": created_at,
        "updated_at": now_iso,
        "receipt": booking_data.get("receipt") or {},
        "pilgrims": booking_data.get("pilgrims") or [],
        "primary_contact": booking_data.get("primary_contact") or {},
        "hotel_selected": booking_data.get("hotel_selected"),
        "transport_selected": booking_data.get("transport_selected"),
        "own_vehicle": booking_data.get("own_vehicle"),
        "start_date": booking_data.get("start_date") or str(booking_data.get("slot_date") or ""),
        "return_date": booking_data.get("return_date"),
        "duration": booking_data.get("duration"),
    }

    coll.update_one({"booking_id": bid}, {"$set": doc}, upsert=True)
    return doc


def get_user_bookings(user_id: str) -> List[Dict[str, Any]]:
    coll = _get_coll("auth_user_bookings")
    docs = coll.find({"user_id": user_id}).sort("created_at", -1)
    results = []
    for d in docs:
        results.append({
            "booking_id": d.get("booking_id") or str(d.get("_id")),
            "user_id": d.get("user_id"),
            "session_id": d.get("session_id"),
            "plan_version": d.get("plan_version", 1),
            "user_name": d.get("user_name"),
            "pax_count": d.get("pax_count"),
            "slot_date": d.get("slot_date"),
            "category": d.get("category"),
            "slot_time": d.get("slot_time"),
            "transport_mode": d.get("transport_mode"),
            "transport_info": d.get("transport_info"),
            "hotel_name": d.get("hotel_name"),
            "total_price": d.get("total_price"),
            "payment_status": d.get("payment_status"),
            "status": d.get("status"),
            "created_at": d.get("created_at"),
            "receipt": d.get("receipt") or {},
            "pilgrims": d.get("pilgrims") or (d.get("receipt") or {}).get("pilgrims") or [],
            "primary_contact": d.get("primary_contact") or (d.get("receipt") or {}).get("primary_contact") or {},
            "hotel_selected": d.get("hotel_selected"),
            "transport_selected": d.get("transport_selected"),
            "own_vehicle": d.get("own_vehicle"),
            "start_date": d.get("start_date"),
            "return_date": d.get("return_date"),
            "duration": d.get("duration"),
        })
    return results


def delete_user_booking(user_id: str, booking_id: str) -> bool:
    coll = _get_coll("auth_user_bookings")
    res = coll.delete_one({"user_id": user_id, "$or": [{"booking_id": booking_id}, {"_id": booking_id}]})
    return res.deleted_count > 0


def get_booking_owner_user_id(booking_id: str) -> Optional[str]:
    coll = _get_coll("auth_user_bookings")
    d = coll.find_one({"$or": [{"booking_id": booking_id}, {"_id": booking_id}]})
    return d.get("user_id") if d else None


def get_user_booking(user_id: str, booking_id: str) -> Optional[Dict[str, Any]]:
    coll = _get_coll("auth_user_bookings")
    d = coll.find_one({"user_id": user_id, "$or": [{"booking_id": booking_id}, {"_id": booking_id}]})
    if not d:
        return None
    return {
        "booking_id": d.get("booking_id") or str(d.get("_id")),
        "user_id": d.get("user_id"),
        "session_id": d.get("session_id"),
        "plan_version": d.get("plan_version", 1),
        "user_name": d.get("user_name"),
        "pax_count": d.get("pax_count"),
        "slot_date": d.get("slot_date"),
        "category": d.get("category"),
        "slot_time": d.get("slot_time"),
        "transport_mode": d.get("transport_mode"),
        "transport_info": d.get("transport_info"),
        "hotel_name": d.get("hotel_name"),
        "total_price": d.get("total_price"),
        "payment_status": d.get("payment_status"),
        "status": d.get("status"),
        "created_at": d.get("created_at"),
        "receipt": d.get("receipt") or {},
        "pilgrims": d.get("pilgrims") or (d.get("receipt") or {}).get("pilgrims") or [],
        "primary_contact": d.get("primary_contact") or (d.get("receipt") or {}).get("primary_contact") or {},
        "hotel_selected": d.get("hotel_selected"),
        "transport_selected": d.get("transport_selected"),
        "own_vehicle": d.get("own_vehicle"),
        "start_date": d.get("start_date"),
        "return_date": d.get("return_date"),
        "duration": d.get("duration"),
    }


# =============================================================================
# 6. Multi-Turn Sessions & Messages (chat_sessions, chat_messages)
# =============================================================================

def create_chat_session(
    session_id: str,
    user_id: Optional[str],
    initial_state: Dict[str, Any],
    now_iso: str,
    guest_token_hash: Optional[str] = None,
    guest_token_expires_at: Optional[str] = None,
) -> Dict[str, Any]:
    coll = _get_coll("chat_sessions")
    doc = {
        "_id": session_id,
        "session_id": session_id,
        "status": "INITIALIZED",
        "created_at": now_iso,
        "updated_at": now_iso,
        "state": initial_state,
        "user_id": user_id,
        "guest_token_hash": guest_token_hash,
        "guest_token_expires_at": guest_token_expires_at,
    }
    coll.insert_one(doc)
    return doc


def get_chat_session(session_id: str) -> Optional[Dict[str, Any]]:
    coll = _get_coll("chat_sessions")
    doc = coll.find_one({"$or": [{"session_id": session_id}, {"_id": session_id}]})
    if not doc:
        return None
    return {
        "session_id": doc.get("session_id") or str(doc.get("_id")),
        "status": doc.get("status"),
        "created_at": doc.get("created_at"),
        "updated_at": doc.get("updated_at"),
        "state": doc.get("state") or {},
        "user_id": doc.get("user_id"),
        "guest_token_hash": doc.get("guest_token_hash"),
        "guest_token_expires_at": doc.get("guest_token_expires_at"),
    }


def update_chat_session(
    session_id: str,
    updates: Optional[Dict[str, Any]] = None,
    status: Optional[str] = None,
    user_id: Optional[str] = None,
    now_iso: Optional[str] = None,
) -> Optional[Dict[str, Any]]:
    coll = _get_coll("chat_sessions")
    existing = get_chat_session(session_id)
    if not existing:
        return None

    state = existing.get("state", {})
    now = now_iso or datetime.now(timezone.utc).isoformat()
    new_status = status if status is not None else existing.get("status", "ACTIVE")
    new_user_id = user_id if user_id is not None else existing.get("user_id")

    if updates:
        for k, v in updates.items():
            if k == "user_id" and v is not None:
                new_user_id = str(v).strip()
            elif isinstance(v, dict) and isinstance(state.get(k), dict):
                state[k].update(v)
            else:
                state[k] = v

    coll.update_one(
        {"$or": [{"session_id": session_id}, {"_id": session_id}]},
        {
            "$set": {
                "state": state,
                "status": new_status,
                "user_id": new_user_id,
                "updated_at": now,
            }
        },
    )
    return {
        "session_id": session_id,
        "status": new_status,
        "created_at": existing.get("created_at"),
        "updated_at": now,
        "user_id": new_user_id,
        "state": state,
    }


def update_session_user(session_id: str, user_id: str) -> bool:
    coll = _get_coll("chat_sessions")
    now_iso = datetime.now(timezone.utc).isoformat()
    res = coll.update_one(
        {"$or": [{"session_id": session_id}, {"_id": session_id}]},
        {"$set": {"user_id": user_id, "guest_token_hash": None, "guest_token_expires_at": None, "updated_at": now_iso}},
    )
    return res.matched_count > 0


def claim_guest_session_for_transfer(session_id: str, user_id: str) -> Tuple[bool, Optional[str]]:
    coll = _get_coll("chat_sessions")
    now_iso = datetime.now(timezone.utc).isoformat()
    session_match = {"$or": [{"session_id": session_id}, {"_id": session_id}]}
    unowned_match = {"$or": [{"user_id": None}, {"user_id": {"$exists": False}}, {"user_id": ""}]}
    res = coll.update_one(
        {"$and": [session_match, unowned_match]},
        {"$set": {"user_id": user_id, "guest_token_hash": None, "guest_token_expires_at": None, "updated_at": now_iso}},
    )
    if res.matched_count > 0:
        return True, user_id
    res_own = coll.update_one(
        {"$and": [session_match, {"user_id": user_id}]},
        {"$set": {"guest_token_hash": None, "guest_token_expires_at": None, "updated_at": now_iso}},
    )
    if res_own.matched_count > 0:
        return True, user_id
    doc = get_chat_session(session_id)
    return False, (doc.get("user_id") if doc else None)


def set_guest_session_token_if_unset(session_id: str, token_hash: str, expires_at: str) -> bool:
    coll = _get_coll("chat_sessions")
    now_iso = datetime.now(timezone.utc).isoformat()
    res = coll.update_one(
        {
            "$and": [
                {"$or": [{"session_id": session_id}, {"_id": session_id}]},
                {"$or": [{"user_id": None}, {"user_id": {"$exists": False}}]},
                {"$or": [{"guest_token_hash": None}, {"guest_token_hash": {"$exists": False}}]},
            ]
        },
        {"$set": {"guest_token_hash": token_hash, "guest_token_expires_at": expires_at, "updated_at": now_iso}},
    )
    return res.matched_count > 0


def clear_guest_session_token(session_id: str) -> bool:
    coll = _get_coll("chat_sessions")
    now_iso = datetime.now(timezone.utc).isoformat()
    res = coll.update_one(
        {"$or": [{"session_id": session_id}, {"_id": session_id}]},
        {"$set": {"guest_token_hash": None, "guest_token_expires_at": None, "updated_at": now_iso}},
    )
    return res.matched_count > 0


def get_sessions_by_user(user_id: str) -> List[Dict[str, Any]]:
    coll = _get_coll("chat_sessions")
    docs = coll.find({"user_id": user_id}).sort("updated_at", -1)
    results = []
    for doc in docs:
        results.append({
            "session_id": doc.get("session_id") or str(doc.get("_id")),
            "status": doc.get("status"),
            "created_at": doc.get("created_at"),
            "updated_at": doc.get("updated_at"),
            "state": doc.get("state") or {},
            "user_id": doc.get("user_id"),
        })
    return results


def delete_chat_session(session_id: str) -> bool:
    chat_coll = _get_coll("chat_sessions")
    msg_coll = _get_coll("chat_messages")
    chat_res = chat_coll.delete_one({"$or": [{"session_id": session_id}, {"_id": session_id}]})
    msg_coll.delete_many({"session_id": session_id})
    return chat_res.deleted_count > 0


def list_chat_sessions(limit: int = 50) -> List[Dict[str, Any]]:
    coll = _get_coll("chat_sessions")
    docs = coll.find().sort("updated_at", -1).limit(limit)
    results = []
    for doc in docs:
        results.append({
            "session_id": doc.get("session_id") or str(doc.get("_id")),
            "status": doc.get("status"),
            "created_at": doc.get("created_at"),
            "updated_at": doc.get("updated_at"),
            "user_id": doc.get("user_id"),
        })
    return results


def add_chat_message(session_id: str, role: str, content: str, metadata: Optional[Dict[str, Any]], now_iso: str) -> Dict[str, Any]:
    coll = _get_coll("chat_messages")
    msg_id = f"msg_{uuid.uuid4().hex[:12]}"
    doc = {
        "_id": msg_id,
        "message_id": msg_id,
        "session_id": session_id,
        "role": role,
        "content": content,
        "metadata": metadata or {},
        "created_at": now_iso,
    }
    coll.insert_one(doc)
    doc["id"] = msg_id
    return doc


def get_chat_messages(session_id: str, limit: Optional[int] = None) -> List[Dict[str, Any]]:
    coll = _get_coll("chat_messages")
    cursor = coll.find({"session_id": session_id}).sort("created_at", 1)
    if limit:
        cursor = cursor.limit(limit)
    messages = []
    for d in cursor:
        messages.append({
            "id": d.get("message_id") or str(d.get("_id")),
            "role": d.get("role"),
            "content": d.get("content"),
            "metadata": d.get("metadata") or {},
            "created_at": d.get("created_at"),
        })
    return messages


def clear_chat_messages(session_id: str) -> int:
    coll = _get_coll("chat_messages")
    res = coll.delete_many({"session_id": session_id})
    return res.deleted_count


def delete_chat_message(session_id: str, message_id: str) -> bool:
    coll = _get_coll("chat_messages")
    res = coll.delete_one({"session_id": session_id, "$or": [{"message_id": message_id}, {"_id": message_id}]})
    return res.deleted_count > 0


# =============================================================================
# 7. Workflows (user_workflows)
# =============================================================================

def create_workflow(
    workflow_id: str,
    session_id: str,
    state: str,
    step: str,
    operation: str,
    pending_action: str,
    checkpoint_data: Dict[str, Any],
    resume_token: Optional[str],
    created_at: str,
    expires_at: str,
) -> bool:
    coll = _get_coll("user_workflows")
    try:
        from agents.privacy_service import get_retention_policy_config
        wf_grace_hrs = int(get_retention_policy_config()["workflow_purge_grace_hours"])
    except Exception:
        wf_grace_hrs = 24
    ttl_dt = _parse_utc_dt(expires_at) + timedelta(hours=max(1, wf_grace_hrs))
    doc = {
        "_id": workflow_id,
        "workflow_id": workflow_id,
        "session_id": session_id,
        "state": state,
        "step": step,
        "operation": operation,
        "pending_action": pending_action,
        "created_at": created_at,
        "updated_at": created_at,
        "expires_at": expires_at,
        "ttl_expire_at": ttl_dt,
        "checkpoint_data": checkpoint_data,
        "resume_token": resume_token,
    }
    coll.insert_one(doc)
    return True


def get_workflow(workflow_id: str, session_id: Optional[str] = None) -> Optional[Dict[str, Any]]:
    coll = _get_coll("user_workflows")
    doc = coll.find_one({"$or": [{"workflow_id": workflow_id}, {"_id": workflow_id}]})
    if not doc:
        return None
    if session_id and doc.get("session_id") != session_id:
        return None
    return {
        "workflow_id": doc.get("workflow_id") or str(doc.get("_id")),
        "session_id": doc.get("session_id"),
        "state": doc.get("state"),
        "step": doc.get("step"),
        "operation": doc.get("operation"),
        "pending_action": doc.get("pending_action"),
        "created_at": doc.get("created_at"),
        "updated_at": doc.get("updated_at"),
        "expires_at": doc.get("expires_at"),
        "checkpoint_data": doc.get("checkpoint_data") or {},
        "resume_token": doc.get("resume_token"),
    }


def update_workflow(workflow_id: str, updates: Dict[str, Any]) -> bool:
    coll = _get_coll("user_workflows")
    now_iso = datetime.now(timezone.utc).isoformat()
    updates["updated_at"] = now_iso
    res = coll.update_one({"$or": [{"workflow_id": workflow_id}, {"_id": workflow_id}]}, {"$set": updates})
    return res.matched_count > 0


def cancel_workflow(workflow_id: str, reason: str = "User cancelled") -> bool:
    coll = _get_coll("user_workflows")
    now_iso = datetime.now(timezone.utc).isoformat()
    wf = get_workflow(workflow_id)
    if not wf or wf.get("state") in ("COMPLETED", "CANCELLED", "FAILED"):
        return False
    chk = wf.get("checkpoint_data") or {}
    chk["cancelled_reason"] = reason
    res = coll.update_one(
        {"$or": [{"workflow_id": workflow_id}, {"_id": workflow_id}]},
        {
            "$set": {
                "state": "CANCELLED",
                "pending_action": "NONE",
                "updated_at": now_iso,
                "checkpoint_data": chk,
            }
        },
    )
    return res.matched_count > 0


def list_workflows(
    session_id: Optional[str] = None,
    state: Optional[str] = None,
    limit: int = 50,
) -> List[Dict[str, Any]]:
    coll = _get_coll("user_workflows")
    query: Dict[str, Any] = {}
    if session_id:
        query["session_id"] = session_id
    if state:
        query["state"] = state
    docs = coll.find(query).sort("created_at", -1).limit(limit)
    results = []
    for doc in docs:
        results.append({
            "workflow_id": doc.get("workflow_id") or str(doc.get("_id")),
            "session_id": doc.get("session_id"),
            "state": doc.get("state"),
            "step": doc.get("step"),
            "operation": doc.get("operation"),
            "pending_action": doc.get("pending_action"),
            "created_at": doc.get("created_at"),
            "updated_at": doc.get("updated_at"),
            "expires_at": doc.get("expires_at"),
            "checkpoint_data": doc.get("checkpoint_data") or {},
            "resume_token": doc.get("resume_token"),
        })
    return results


# =============================================================================
# 9. Collaborative Itinerary Management (Phase 8.8.58)
# =============================================================================

def _format_mongo_itin(doc: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "itinerary_id": doc.get("itinerary_id") or str(doc.get("_id")),
        "owner_user_id": doc.get("user_id"),
        "title": doc.get("title"),
        "created_at": doc.get("created_at"),
        "updated_at": doc.get("updated_at") or doc.get("created_at"),
        "revision": int(doc.get("revision") or 1),
        "source_key": doc.get("source_key"),
        "data": doc.get("data"),
        "edit_history": doc.get("edit_history") or [],
    }


def _mongo_member_count(itinerary_id: str) -> int:
    m_coll = _get_coll("itinerary_members")
    count = m_coll.count_documents({"itinerary_id": itinerary_id, "revoked_at": None})
    return max(1, int(count or 1))


def upsert_itinerary_collab(
    user_id: str,
    title: str,
    now_iso: str,
    data: Any,
    itinerary_id: Optional[str] = None,
    source_key: Optional[str] = None,
    expected_revision: Optional[int] = None,
):
    import copy as _copy
    import uuid as _uuid
    coll = _get_coll("auth_saved_itineraries")
    members_coll = _get_coll("itinerary_members")

    doc = None
    role = "OWNER"
    if itinerary_id:
        doc = coll.find_one({"$or": [{"itinerary_id": itinerary_id}, {"_id": itinerary_id}]})
        if doc:
            if doc.get("user_id") != user_id:
                mem = members_coll.find_one({"itinerary_id": itinerary_id, "user_id": user_id, "revoked_at": None})
                if not mem or mem.get("role") not in ("OWNER", "EDITOR"):
                    from agents.itinerary_collab_service import ItineraryPermissionError
                    raise ItineraryPermissionError("You do not have edit permission for this itinerary.")
                role = mem.get("role")
    elif source_key:
        doc = coll.find_one({"user_id": user_id, "source_key": source_key})

    if doc:
        from agents.itinerary_collab_service import ItineraryConflictError
        from agents.itinerary_editor import ItineraryEditValidationError

        iid = doc.get("itinerary_id") or str(doc.get("_id"))
        cur_rev = int(doc.get("revision") or 1)
        old_data = doc.get("data")

        if role != "OWNER":
            if expected_revision is None:
                raise ItineraryEditValidationError(
                    "expected_revision is required when updating a shared itinerary.",
                    status_code=400,
                )
            if int(expected_revision) != cur_rev:
                raise ItineraryConflictError(current_revision=cur_rev)
            if isinstance(data, dict):
                old_bookings = old_data.get("booking_refs") if isinstance(old_data, dict) else []
                data["booking_refs"] = _copy.deepcopy(old_bookings if isinstance(old_bookings, list) else [])
        elif expected_revision is not None and int(expected_revision) != cur_rev:
            raise ItineraryConflictError(current_revision=cur_rev)

        history = list(doc.get("edit_history") or [])
        history.append({
            "revision": cur_rev,
            "timestamp": now_iso,
            "edited_by": user_id,
            "summary": "Saved updated itinerary snapshot",
            "title": doc.get("title"),
            "data": old_data,
        })
        history = history[-25:]
        new_rev = cur_rev + 1
        res = coll.update_one(
            {
                "$and": [
                    {"$or": [{"itinerary_id": iid}, {"_id": iid}]},
                    {"$or": [{"revision": cur_rev}, {"revision": {"$exists": False}}]},
                ]
            },
            {
                "$set": {
                    "title": title,
                    "updated_at": now_iso,
                    "revision": new_rev,
                    "source_key": source_key or doc.get("source_key"),
                    "data": data,
                    "edit_history": history,
                }
            },
        )
        if res.matched_count == 0:
            raise ItineraryConflictError(current_revision=cur_rev)
        updated_doc = coll.find_one({"$or": [{"itinerary_id": iid}, {"_id": iid}]})
        rec = _format_mongo_itin(updated_doc)
        rec["_caller_role"] = role
        rec["_member_count"] = _mongo_member_count(iid)
        return rec, False

    iid = itinerary_id or f"itin_{_uuid.uuid4().hex[:12]}"
    new_doc = {
        "_id": iid,
        "itinerary_id": iid,
        "user_id": user_id,
        "title": title,
        "created_at": now_iso,
        "updated_at": now_iso,
        "revision": 1,
        "source_key": source_key,
        "data": data,
        "edit_history": [],
    }
    coll.insert_one(new_doc)
    members_coll.update_one(
        {"itinerary_id": iid, "user_id": user_id},
        {"$set": {"itinerary_id": iid, "user_id": user_id, "role": "OWNER", "added_by": user_id, "created_at": now_iso, "revoked_at": None}},
        upsert=True,
    )
    rec = _format_mongo_itin(new_doc)
    rec["_caller_role"] = "OWNER"
    rec["_member_count"] = 1
    return rec, True


def list_itineraries_for_user(user_id: str) -> List[Dict[str, Any]]:
    coll = _get_coll("auth_saved_itineraries")
    members_coll = _get_coll("itinerary_members")

    shared_memberships = list(members_coll.find({"user_id": user_id, "revoked_at": None}))
    role_map = {m["itinerary_id"]: m.get("role", "VIEWER") for m in shared_memberships if m.get("itinerary_id")}
    shared_ids = list(role_map.keys())

    query: Dict[str, Any] = {"$or": [{"user_id": user_id}, {"itinerary_id": {"$in": shared_ids}}]} if shared_ids else {"user_id": user_id}
    docs = list(coll.find(query))
    docs.sort(key=lambda d: d.get("updated_at") or d.get("created_at") or "", reverse=True)

    out = []
    for d in docs:
        iid = d.get("itinerary_id") or str(d.get("_id"))
        rec = _format_mongo_itin(d)
        rec["_caller_role"] = "OWNER" if d.get("user_id") == user_id else role_map.get(iid, "VIEWER")
        rec["_member_count"] = _mongo_member_count(iid)
        out.append(rec)
    return out


def get_itinerary_collab(user_id: str, itinerary_id: str):
    coll = _get_coll("auth_saved_itineraries")
    members_coll = _get_coll("itinerary_members")
    doc = coll.find_one({"$or": [{"itinerary_id": itinerary_id}, {"_id": itinerary_id}]})
    if not doc:
        return None, None, 0
    if doc.get("user_id") == user_id:
        role = "OWNER"
    else:
        mem = members_coll.find_one({"itinerary_id": itinerary_id, "user_id": user_id, "revoked_at": None})
        role = mem.get("role") if mem else None
    return _format_mongo_itin(doc), role, _mongo_member_count(itinerary_id)


def delete_itinerary_collab(user_id: str, itinerary_id: str) -> bool:
    coll = _get_coll("auth_saved_itineraries")
    members_coll = _get_coll("itinerary_members")
    invites_coll = _get_coll("itinerary_invites")
    res = coll.delete_one({"user_id": user_id, "$or": [{"itinerary_id": itinerary_id}, {"_id": itinerary_id}]})
    if res.deleted_count > 0:
        members_coll.delete_many({"itinerary_id": itinerary_id})
        invites_coll.delete_many({"itinerary_id": itinerary_id})
        return True
    return False


def commit_itinerary_edit_collab(
    itinerary_id: str,
    expected_revision: int,
    new_title: str,
    new_data: Any,
    edited_by: str,
    now_iso: str,
    diff_summary: str,
    old_snapshot: Dict[str, Any],
) -> Optional[Dict[str, Any]]:
    coll = _get_coll("auth_saved_itineraries")
    doc = coll.find_one({"$or": [{"itinerary_id": itinerary_id}, {"_id": itinerary_id}]})
    if not doc or int(doc.get("revision") or 1) != expected_revision:
        return None
    history = list(doc.get("edit_history") or [])
    history.append(old_snapshot)
    history = history[-25:]
    res = coll.update_one(
        {
            "$and": [
                {"$or": [{"itinerary_id": itinerary_id}, {"_id": itinerary_id}]},
                {"$or": [{"revision": expected_revision}, {"revision": {"$exists": False}}]},
            ]
        },
        {"$set": {"title": new_title, "updated_at": now_iso, "revision": expected_revision + 1, "data": new_data, "edit_history": history}},
    )
    if res.matched_count == 0:
        return None
    updated_doc = coll.find_one({"$or": [{"itinerary_id": itinerary_id}, {"_id": itinerary_id}]})
    return _format_mongo_itin(updated_doc)


def commit_undo_itinerary_collab(
    itinerary_id: str,
    expected_revision: int,
    restored_title: str,
    restored_data: Any,
    remaining_history: List[Dict[str, Any]],
    now_iso: str,
) -> Optional[Dict[str, Any]]:
    coll = _get_coll("auth_saved_itineraries")
    res = coll.update_one(
        {
            "$and": [
                {"$or": [{"itinerary_id": itinerary_id}, {"_id": itinerary_id}]},
                {"$or": [{"revision": expected_revision}, {"revision": {"$exists": False}}]},
            ]
        },
        {"$set": {"title": restored_title, "updated_at": now_iso, "revision": expected_revision + 1, "data": restored_data, "edit_history": remaining_history}},
    )
    if res.matched_count == 0:
        return None
    updated_doc = coll.find_one({"$or": [{"itinerary_id": itinerary_id}, {"_id": itinerary_id}]})
    return _format_mongo_itin(updated_doc)


def create_itinerary_invite(
    invite_id: str,
    itinerary_id: str,
    token_hash: str,
    role: str,
    created_by: str,
    created_at: str,
    expires_at: str,
    access_mode: str = "COLLAB_INVITE",
) -> None:
    coll = _get_coll("itinerary_invites")
    coll.insert_one({
        "_id": invite_id,
        "invite_id": invite_id,
        "itinerary_id": itinerary_id,
        "token_hash": token_hash,
        "role": role,
        "access_mode": str(access_mode or "COLLAB_INVITE").strip().upper(),
        "created_by": created_by,
        "created_at": created_at,
        "expires_at": expires_at,
        "revoked_at": None,
        "use_count": 0,
    })


def list_itinerary_shares(itinerary_id: str, owner_user_id: str) -> Dict[str, Any]:
    members_coll = _get_coll("itinerary_members")
    invites_coll = _get_coll("itinerary_invites")
    now_iso = datetime.now(timezone.utc).isoformat()
    m_docs = list(members_coll.find({"itinerary_id": itinerary_id, "revoked_at": None}))
    members = [{"user_id": d["user_id"], "role": d["role"], "added_at": d.get("created_at")} for d in m_docs]
    if owner_user_id and not any(m["user_id"] == owner_user_id for m in members):
        members.insert(0, {"user_id": owner_user_id, "role": "OWNER", "added_at": None})

    i_docs = list(invites_coll.find({"itinerary_id": itinerary_id}).sort("created_at", -1))
    invites = []
    for d in i_docs:
        rev_at = d.get("revoked_at")
        exp_at = d.get("expires_at", "")
        status = "REVOKED" if rev_at else ("EXPIRED" if exp_at <= now_iso else "ACTIVE")
        invites.append({
            "invite_id": d.get("invite_id"),
            "role": d.get("role"),
            "access_mode": d.get("access_mode") or "COLLAB_INVITE",
            "created_at": d.get("created_at"),
            "expires_at": exp_at,
            "revoked_at": rev_at,
            "use_count": int(d.get("use_count") or 0),
            "status": status,
        })
    return {"itinerary_id": itinerary_id, "members": members, "invites": invites}


def update_itinerary_member_role(itinerary_id: str, target_user_id: str, new_role: str) -> bool:
    members_coll = _get_coll("itinerary_members")
    res = members_coll.update_one(
        {"itinerary_id": itinerary_id, "user_id": target_user_id, "revoked_at": None},
        {"$set": {"role": new_role}},
    )
    return res.matched_count > 0


def revoke_itinerary_member(itinerary_id: str, target_user_id: str, now_iso: str) -> bool:
    members_coll = _get_coll("itinerary_members")
    res = members_coll.update_one(
        {"itinerary_id": itinerary_id, "user_id": target_user_id},
        {"$set": {"revoked_at": now_iso}},
    )
    return res.matched_count > 0


def revoke_itinerary_invite(itinerary_id: str, invite_id: str, now_iso: str) -> bool:
    invites_coll = _get_coll("itinerary_invites")
    res = invites_coll.update_one(
        {"itinerary_id": itinerary_id, "invite_id": invite_id},
        {"$set": {"revoked_at": now_iso}},
    )
    return res.matched_count > 0


def accept_itinerary_invite(user_id: str, token_hash: str, now_iso: str) -> str:
    from agents.itinerary_collab_service import ItineraryInviteError
    invites_coll = _get_coll("itinerary_invites")
    coll = _get_coll("auth_saved_itineraries")
    members_coll = _get_coll("itinerary_members")

    inv = invites_coll.find_one({"token_hash": token_hash})
    if not inv:
        raise ItineraryInviteError("Invitation token is invalid or unrecognized.", status_code=403)
    if str(inv.get("access_mode") or "COLLAB_INVITE").strip().upper() == "PUBLIC_READ":
        raise ItineraryInviteError("This link is a read-only public share link, not a collaborator invitation.", status_code=403)
    if inv.get("revoked_at") is not None:
        raise ItineraryInviteError("This invitation link has been revoked.", status_code=410)
    if str(inv.get("expires_at", "")) <= now_iso:
        raise ItineraryInviteError("This invitation link has expired.", status_code=410)

    iid = inv["itinerary_id"]
    doc = coll.find_one({"$or": [{"itinerary_id": iid}, {"_id": iid}]})
    if not doc:
        raise ItineraryInviteError("Invitation target no longer exists.", status_code=404)

    if doc.get("user_id") != user_id:
        members_coll.update_one(
            {"itinerary_id": iid, "user_id": user_id},
            {"$set": {"itinerary_id": iid, "user_id": user_id, "role": inv["role"], "added_by": inv.get("created_by"), "created_at": now_iso, "revoked_at": None}},
            upsert=True,
        )
    invites_coll.update_one({"invite_id": inv["invite_id"]}, {"$inc": {"use_count": 1}})
    return iid


def resolve_public_itinerary_share(token_hash: str, now_iso: str) -> Tuple[Dict[str, Any], Dict[str, Any]]:
    """Resolves a cryptographic PUBLIC_READ share token and enforces expiry & revocation."""
    from agents.itinerary_collab_service import ItineraryInviteError
    invites_coll = _get_coll("itinerary_invites")
    coll = _get_coll("auth_saved_itineraries")

    inv = invites_coll.find_one({"token_hash": token_hash})
    if not inv:
        raise ItineraryInviteError("Shared itinerary link is invalid or unrecognized.", status_code=403)
    if str(inv.get("access_mode") or "COLLAB_INVITE").strip().upper() != "PUBLIC_READ":
        raise ItineraryInviteError("This link requires sign-in as an invited collaborator.", status_code=403)
    if inv.get("revoked_at") is not None:
        raise ItineraryInviteError("This shared itinerary link has been revoked.", status_code=410)
    if str(inv.get("expires_at", "")) <= now_iso:
        raise ItineraryInviteError("This shared itinerary link has expired.", status_code=410)

    iid = inv["itinerary_id"]
    doc = coll.find_one({"$or": [{"itinerary_id": iid}, {"_id": iid}]})
    if not doc:
        raise ItineraryInviteError("Shared itinerary is no longer available.", status_code=404)

    invites_coll.update_one({"invite_id": inv["invite_id"]}, {"$inc": {"use_count": 1}})
    return doc, {
        "role": inv.get("role") or "VIEWER",
        "access_mode": "PUBLIC_READ",
        "expires_at": inv.get("expires_at"),
        "created_at": inv.get("created_at"),
    }


# =============================================================================
# 9. Privacy Consents, Account Deletion Cascade & Retention Purge (AUD-006)
# =============================================================================

def record_policy_consent(
    *,
    consent_id: str,
    subject_key: str,
    user_id: Optional[str],
    policy_version: Optional[str],
    terms_version: Optional[str],
    ai_disclosure_version: Optional[str],
    is_adult_confirmed: bool,
    scope: str,
    accepted_at: str,
) -> Dict[str, Any]:
    coll = _get_coll("policy_consents")
    doc = {
        "_id": consent_id,
        "consent_id": consent_id,
        "subject_key": subject_key,
        "user_id": user_id,
        "policy_version": policy_version,
        "terms_version": terms_version,
        "ai_disclosure_version": ai_disclosure_version,
        "is_adult_confirmed": bool(is_adult_confirmed),
        "scope": scope,
        "accepted_at": accepted_at,
    }
    coll.insert_one(doc)
    return {k: v for k, v in doc.items() if k != "_id"}


def get_latest_policy_consent(
    user_id: Optional[str] = None,
    subject_key: Optional[str] = None,
) -> Optional[Dict[str, Any]]:
    coll = _get_coll("policy_consents")
    query: Dict[str, Any] = {}
    if user_id:
        query = {"user_id": user_id}
    elif subject_key:
        query = {"subject_key": subject_key, "user_id": None}
    else:
        return None
    docs = list(coll.find(query).sort("accepted_at", -1).limit(1))
    if not docs:
        return None
    doc = docs[0]
    return {
        "consent_id": doc.get("consent_id") or str(doc.get("_id")),
        "user_id": doc.get("user_id"),
        "policy_version": doc.get("policy_version"),
        "terms_version": doc.get("terms_version"),
        "ai_disclosure_version": doc.get("ai_disclosure_version"),
        "is_adult_confirmed": bool(doc.get("is_adult_confirmed")),
        "scope": doc.get("scope"),
        "accepted_at": doc.get("accepted_at"),
    }


_MONGO_DELETION_LOCKS: Dict[str, threading.Lock] = {}
_MONGO_DELETION_LOCK_GUARD = threading.Lock()


def _get_mongo_deletion_lock(user_id: str) -> threading.Lock:
    with _MONGO_DELETION_LOCK_GUARD:
        lock = _MONGO_DELETION_LOCKS.get(user_id)
        if lock is None:
            lock = threading.Lock()
            _MONGO_DELETION_LOCKS[user_id] = lock
        return lock


def _get_deletion_retry_ttl_seconds() -> int:
    raw = os.getenv("ACCOUNT_DELETION_RETRY_TTL_SECONDS", "3600").strip()
    try:
        return max(60, int(raw))
    except ValueError:
        return 3600


def _hash_deletion_retry_token(raw_token: str) -> str:
    return hashlib.sha256(f"purpose=deletion-retry:{raw_token}".encode("utf-8")).hexdigest()


def _get_account_deletions_coll_optional():
    try:
        return _get_coll("account_deletions")
    except KeyError:
        env = os.getenv("APP_ENV", os.getenv("ENV", "development")).lower()
        if env in ("production", "prod", "live", "staging", "stage"):
            raise
        return None


def resolve_mongodb_deletion_retry_user_id(retry_token: str) -> Optional[str]:
    if not retry_token or not isinstance(retry_token, str):
        return None
    try:
        coll = _get_account_deletions_coll_optional()
    except Exception:
        return None
    if coll is None:
        return None
    r_hash = _hash_deletion_retry_token(retry_token.strip())
    doc = coll.find_one({"retry_token_hash": r_hash})
    if not doc or doc.get("status") not in ("IN_PROGRESS", "PARTIAL_FAILURE"):
        return None
    stored_hash = doc.get("retry_token_hash") or ""
    if not hmac.compare_digest(str(stored_hash), r_hash):
        return None
    exp_str = doc.get("retry_token_expires_at")
    if not exp_str:
        return None
    try:
        if datetime.now(timezone.utc) > datetime.fromisoformat(str(exp_str)):
            return None
    except Exception:
        return None
    return doc.get("user_id")


def has_pending_mongodb_account_deletion(user_id: str) -> bool:
    if not user_id:
        return False
    try:
        coll = _get_account_deletions_coll_optional()
    except Exception:
        # Fail closed when deletion tombstone verification fails in production
        return True
    if coll is None:
        return False
    try:
        doc = coll.find_one({"user_id": user_id})
        return bool(doc and doc.get("status") in ("IN_PROGRESS", "PARTIAL_FAILURE"))
    except Exception:
        return True


def delete_user_account_data(user_id: str, email: Optional[str] = None) -> Dict[str, Any]:
    """
    Cascades deletion of a user's personal records across MongoDB collections while
    preserving active shared itineraries for remaining collaborators (transferring
    ownership cleanly and anonymizing deleted user attribution).
    Immediately revokes active sessions and records bounded-expiry retry tombstones
    rather than reporting deleted=True if any required cleanup step fails.
    """
    uid = (user_id or "").strip()
    if not uid:
        return {"deleted": False, "counts": {}, "failed_stages": ["invalid_user_id"]}

    import secrets as _secrets

    with _get_mongo_deletion_lock(uid):
        now_dt = datetime.now(timezone.utc)
        now_iso = now_dt.isoformat()
        retry_ttl_sec = _get_deletion_retry_ttl_seconds()
        retry_exp_iso = (now_dt + timedelta(seconds=retry_ttl_sec)).isoformat()
        retry_token = _secrets.token_urlsafe(32)
        retry_token_hash = _hash_deletion_retry_token(retry_token)
        try:
            del_coll = _get_account_deletions_coll_optional()
        except Exception:
            del_coll = None
        prior_tombstone = del_coll.find_one({"user_id": uid}) if del_coll is not None else None
        extra_sids = set(prior_tombstone.get("candidate_sids") or []) if prior_tombstone else set()

        counts: Dict[str, int] = {}
        failed_stages: List[str] = []
        stage_errors: Dict[str, str] = {}
        resolved_email = (email or (prior_tombstone or {}).get("email") or "").strip().lower()

        def _run_stage(stage_name: str, fn):
            try:
                return fn()
            except Exception as exc:
                failed_stages.append(stage_name)
                stage_errors[stage_name] = f"{type(exc).__name__}: {exc}"
                logger.error("MongoDB account deletion stage '%s' failed for %s: %s", stage_name, uid, type(exc).__name__)
                return None

        # Gather referenced session IDs BEFORE deleting source collections so orphaned
        # user_workflows / chat_messages remain cleanable on partial-failure retry.
        try:
            existing_user = get_user_by_id(uid)
            if existing_user and existing_user.get("email"):
                resolved_email = existing_user["email"].strip().lower()
        except Exception:
            pass

        for cname, q, field in (
            ("chat_sessions", {"user_id": uid}, "session_id"),
            ("auth_saved_conversations", {"user_id": uid}, "conversation_id"),
            ("auth_user_bookings", {"user_id": uid}, "session_id"),
        ):
            try:
                for d in _get_coll(cname).find(q):
                    val = d.get(field) or (d.get("_id") if cname == "chat_sessions" else None)
                    if val:
                        extra_sids.add(str(val))
            except Exception:
                pass

        if del_coll is not None:
            try:
                del_coll.update_one(
                    {"user_id": uid},
                    {
                        "$set": {
                            "_id": uid,
                            "user_id": uid,
                            "email": resolved_email or None,
                            "status": "IN_PROGRESS",
                            "retry_token_hash": retry_token_hash,
                            "retry_token_expires_at": retry_exp_iso,
                            "candidate_sids": sorted(extra_sids),
                            "updated_at": now_iso,
                        }
                    },
                    upsert=True,
                )
            except Exception as exc:
                failed_stages.append("account_deletions_tombstone")
                stage_errors["account_deletions_tombstone"] = f"{type(exc).__name__}: {exc}"

        # Stage 1: Immediate session & OTP access revocation
        def _revoke_auth():
            sessions_coll = _get_coll("auth_sessions")
            otp_coll = _get_coll("auth_otp_challenges")
            counts["auth_sessions"] = sessions_coll.delete_many({"user_id": uid}).deleted_count
            counts["otp_challenges"] = otp_coll.delete_many({"email": resolved_email}).deleted_count if resolved_email else 0

        _run_stage("auth_sessions", _revoke_auth)

        # Stage 2: Chat sessions, messages, and orphaned user_workflows
        def _delete_chat_and_workflows():
            chat_sess = _get_coll("chat_sessions")
            chat_msg = _get_coll("chat_messages")
            wf_coll = _get_coll("user_workflows")

            msg_del = 0
            wf_del = 0
            for sid in extra_sids:
                # Never remove a session now owned by a different user
                owner_doc = chat_sess.find_one({"$or": [{"session_id": sid}, {"_id": sid}]})
                if owner_doc and owner_doc.get("user_id") and owner_doc.get("user_id") != uid:
                    continue
                msg_del += chat_msg.delete_many({"session_id": sid}).deleted_count
                wf_del += wf_coll.delete_many({"session_id": sid}).deleted_count

            # Direct orphan sweep for workflows/messages keyed by user_id even if chat_sessions doc is absent
            msg_del += chat_msg.delete_many({"user_id": uid}).deleted_count
            wf_del += wf_coll.delete_many({"user_id": uid}).deleted_count
            wf_del += wf_coll.delete_many({"checkpoint_data.user_id": uid}).deleted_count

            counts["chat_messages"] = msg_del
            counts["user_workflows"] = wf_del
            counts["chat_sessions"] = chat_sess.delete_many({"user_id": uid}).deleted_count

        _run_stage("chat_sessions_and_workflows", _delete_chat_and_workflows)

        # Avoid destructive downstream work after prerequisite failures
        if not failed_stages:
            # Stage 3: Policy consents, saved conversations, and user bookings
            def _delete_user_records():
                counts["policy_consents"] = _get_coll("policy_consents").delete_many(
                    {"$or": [{"user_id": uid}, {"subject_key": uid}]}
                ).deleted_count
                counts["saved_conversations"] = _get_coll("auth_saved_conversations").delete_many({"user_id": uid}).deleted_count
                counts["user_bookings"] = _get_coll("auth_user_bookings").delete_many({"user_id": uid}).deleted_count

            _run_stage("user_records", _delete_user_records)

        if not failed_stages:
            # Stage 4: Saved itineraries (transfer shared ones with active collaborators)
            def _handle_itineraries():
                itin_coll = _get_coll("auth_saved_itineraries")
                members_coll = _get_coll("itinerary_members")
                invites_coll = _get_coll("itinerary_invites")
                owned_itins = list(itin_coll.find({"user_id": uid}))
                deleted_itins = 0
                transferred_itins = 0
                for doc in owned_itins:
                    iid = doc.get("itinerary_id") or str(doc.get("_id"))
                    active_members = list(members_coll.find({"itinerary_id": iid, "revoked_at": None}))
                    other_members = [m for m in active_members if m.get("user_id") and m.get("user_id") != uid]
                    if other_members:
                        editors = [m for m in other_members if str(m.get("role", "")).upper() == "EDITOR"]
                        successor = editors[0] if editors else other_members[0]
                        new_owner_id = successor["user_id"]
                        raw_hist = doc.get("edit_history") or []
                        cleaned_hist = []
                        if isinstance(raw_hist, list):
                            for entry in raw_hist:
                                if isinstance(entry, dict):
                                    e_copy = dict(entry)
                                    if e_copy.get("edited_by") == uid:
                                        e_copy["edited_by"] = "deleted_account"
                                    cleaned_hist.append(e_copy)
                        itin_coll.update_one(
                            {"$or": [{"itinerary_id": iid}, {"_id": iid}]},
                            {"$set": {"user_id": new_owner_id, "updated_at": now_iso, "edit_history": cleaned_hist}},
                        )
                        members_coll.update_one(
                            {"itinerary_id": iid, "user_id": new_owner_id},
                            {"$set": {"role": "OWNER"}},
                        )
                        transferred_itins += 1
                    else:
                        res = itin_coll.delete_one({"$or": [{"itinerary_id": iid}, {"_id": iid}]})
                        members_coll.delete_many({"itinerary_id": iid})
                        invites_coll.delete_many({"itinerary_id": iid})
                        deleted_itins += res.deleted_count

                counts["itinerary_memberships_removed"] = members_coll.delete_many({"user_id": uid}).deleted_count
                counts["itinerary_invites_removed"] = invites_coll.delete_many({"created_by": uid}).deleted_count
                counts["saved_itineraries_deleted"] = deleted_itins
                counts["saved_itineraries_transferred"] = transferred_itins

            _run_stage("saved_itineraries", _handle_itineraries)

        # Stage 5: Primary user record (keep failure tombstone if any earlier stage failed)
        if not failed_stages:
            def _delete_primary_user():
                counts["users"] = _get_coll("auth_users").delete_many({"$or": [{"user_id": uid}, {"_id": uid}]}).deleted_count

            _run_stage("auth_users", _delete_primary_user)

        if failed_stages:
            if del_coll is not None:
                try:
                    del_coll.update_one(
                        {"user_id": uid},
                        {
                            "$set": {
                                "status": "PARTIAL_FAILURE",
                                "retry_token_hash": retry_token_hash,
                                "retry_token_expires_at": retry_exp_iso,
                                "failed_stages": failed_stages,
                                "last_error": json.dumps(stage_errors),
                                "updated_at": datetime.now(timezone.utc).isoformat(),
                            }
                        },
                        upsert=True,
                    )
                except Exception:
                    pass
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

        if del_coll is not None:
            del_coll.update_one(
                {"user_id": uid},
                {
                    "$set": {
                        "status": "COMPLETED",
                        "retry_token_hash": None,
                        "retry_token_expires_at": None,
                        "failed_stages": [],
                        "last_error": None,
                        "candidate_sids": [],
                        "updated_at": datetime.now(timezone.utc).isoformat(),
                    }
                },
                upsert=True,
            )

        return {"deleted": True, "partial": False, "user_id": uid, "counts": counts}


def purge_expired_ephemeral_records(
    *,
    now_dt: Optional[datetime] = None,
    otp_grace_seconds: int = 300,
    workflow_grace_hours: int = 24,
) -> Dict[str, int]:
    """
    Safely purges expired OTP challenges, expired auth sessions, expired workflow
    checkpoints, and expired guest capability tokens without touching active bookings,
    saved itineraries, or saved conversations.
    """
    ref = now_dt or datetime.now(timezone.utc)
    now_iso = ref.isoformat()
    otp_cutoff_iso = (ref - timedelta(seconds=max(0, otp_grace_seconds))).isoformat()
    wf_cutoff_iso = (ref - timedelta(hours=max(1, workflow_grace_hours))).isoformat()

    otp_deleted = _get_coll("auth_otp_challenges").delete_many({"expires_at": {"$lte": otp_cutoff_iso}}).deleted_count
    sess_deleted = _get_coll("auth_sessions").delete_many({"expires_at": {"$lte": now_iso}}).deleted_count
    wf_deleted = _get_coll("user_workflows").delete_many({"expires_at": {"$lte": wf_cutoff_iso}}).deleted_count
    guest_tok_res = _get_coll("chat_sessions").update_many(
        {"user_id": None, "guest_token_expires_at": {"$lte": now_iso}},
        {"$set": {"guest_token_hash": None, "guest_token_expires_at": None}},
    )
    return {
        "otp_challenges_purged": otp_deleted,
        "auth_sessions_purged": sess_deleted,
        "workflows_purged": wf_deleted,
        "guest_tokens_expired": guest_tok_res.modified_count,
    }

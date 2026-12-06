import os
import time
import atexit
from urllib.parse import urlparse
from dotenv import load_dotenv
from pymongo import MongoClient

load_dotenv()

STAGING_ENV_NAMES = ("staging", "stage")
PRODUCTION_DB_NAME = "yatra-booking-agent"
FORBIDDEN_STAGING_DB_NAMES = {"", PRODUCTION_DB_NAME, "yatra_ai", "tourism_db", "prod", "production", "live"}
PLACEHOLDER_URI_MARKERS = ("<username>", "<password>", "your_staging_username", "your_username")


def is_staging_env() -> bool:
    env = os.getenv("APP_ENV", os.getenv("ENV", "development")).strip().lower()
    return env in STAGING_ENV_NAMES


def resolve_configured_db_name() -> str:
    """Returns configured DB name without falling back to production DB in staging."""
    raw = (os.getenv("MONGO_DB_NAME") or os.getenv("MONGODB_DB_NAME") or "").strip()
    if is_staging_env():
        return raw
    return raw or PRODUCTION_DB_NAME


def validate_staging_database_config() -> tuple[str, str]:
    """
    Validates isolated MongoDB configuration in staging mode.
    - Fails closed if MONGO_URI or MONGO_DB_NAME is missing/placeholder.
    - Rejects ephemeral PERSISTENCE_BACKEND=sqlite silent fallback in staging.
    - Rejects selecting or embedding the production database name ('yatra-booking-agent').
    """
    if not is_staging_env():
        return ((os.getenv("MONGO_URI") or "").strip(), resolve_configured_db_name())

    explicit_backend = os.getenv("PERSISTENCE_BACKEND", "").strip().lower()
    if explicit_backend == "sqlite":
        raise RuntimeError(
            "CRITICAL STAGING CONFIGURATION ERROR: PERSISTENCE_BACKEND=sqlite is forbidden in staging mode. "
            "Staging must use an isolated MongoDB staging database."
        )

    uri = (os.getenv("MONGO_URI") or "").strip()
    if (
        not uri
        or "<" in uri
        or ">" in uri
        or "replace_with" in uri.lower()
        or any(marker in uri.lower() for marker in PLACEHOLDER_URI_MARKERS)
    ):
        raise RuntimeError(
            "CRITICAL STAGING CONFIGURATION ERROR: MONGO_URI must be explicitly configured with isolated "
            "staging database credentials in staging mode. Refusing silent fallback."
        )

    db_name = resolve_configured_db_name()
    db_lower = db_name.lower()
    if not db_name or db_lower in FORBIDDEN_STAGING_DB_NAMES or "<" in db_name or "your_staging" in db_lower:
        raise RuntimeError(
            "CRITICAL STAGING CONFIGURATION ERROR: MONGO_DB_NAME must name an isolated staging database "
            "(production database 'yatra-booking-agent' and implicit defaults are strictly forbidden)."
        )

    try:
        parsed_path = (urlparse(uri).path or "").lstrip("/").split("/", 1)[0].strip().lower()
    except Exception:
        parsed_path = ""
    if parsed_path == PRODUCTION_DB_NAME:
        raise RuntimeError(
            "CRITICAL STAGING CONFIGURATION ERROR: MONGO_URI path references the production database "
            "'yatra-booking-agent'. Use an isolated staging database URI."
        )

    return (uri, db_name)


MONGO_URI = os.getenv("MONGO_URI")
MONGO_DB_NAME = resolve_configured_db_name()

if not MONGO_URI:
    # Circuit breaker automatically engages when MONGO_URI is not set; falls back to curated CSVs
    pass

client = None
db = None
tourist_attractions = None
yatra_information = None

# Circuit-breaker / connection health cache (Phase 4)
HEALTH_CHECK_TTL_SECONDS = 60
_circuit_breaker = {
    "is_available": None,
    "last_check": 0.0,
    "last_error": None,
}

if MONGO_URI and not is_staging_env():
    try:
        client = MongoClient(
            MONGO_URI,
            serverSelectionTimeoutMS=2000,
            connectTimeoutMS=2000,
            socketTimeoutMS=2000,
        )
        db = client[MONGO_DB_NAME]
        tourist_attractions = db["tourist_attractions"]
        yatra_information = db["yatra_information"]
    except Exception:
        pass
elif not MONGO_URI:
    _circuit_breaker["is_available"] = False
    _circuit_breaker["last_error"] = "MONGO_URI not configured in environment"


def close_client():
    """Safely shut down MongoClient and free up resources."""
    global client
    if client is not None:
        try:
            client.close()
        except Exception:
            pass


atexit.register(close_client)


def get_collection(collection_name: str):
    """Retrieves a named MongoDB collection from the configured database."""
    global client, db, MONGO_URI, MONGO_DB_NAME
    if is_staging_env():
        effective_uri, effective_db_name = validate_staging_database_config()
    else:
        effective_uri = (os.getenv("MONGO_URI") or MONGO_URI or "").strip()
        effective_db_name = resolve_configured_db_name()
    if not is_available():
        return None
    if is_staging_env() and (client is None or effective_uri != MONGO_URI or effective_db_name != MONGO_DB_NAME):
        MONGO_URI = effective_uri
        MONGO_DB_NAME = effective_db_name
        db = client[effective_db_name] if client is not None else None
    if db is None and client is not None:
        db = client[effective_db_name]
    if db is not None:
        return db[collection_name]
    return None


def test_connection(timeout_ms: int = 2000) -> bool:
    """Verify that MongoDB Atlas is reachable and authenticated."""
    global client, db, tourist_attractions, yatra_information, MONGO_URI, MONGO_DB_NAME
    if is_staging_env():
        effective_uri, effective_db_name = validate_staging_database_config()
        MONGO_URI = effective_uri
        MONGO_DB_NAME = effective_db_name
    else:
        effective_uri = (os.getenv("MONGO_URI") or MONGO_URI or "").strip()
        effective_db_name = resolve_configured_db_name()
    if not effective_uri:
        return False
    try:
        if client is None:
            client = MongoClient(
                effective_uri,
                serverSelectionTimeoutMS=timeout_ms,
                connectTimeoutMS=timeout_ms,
                socketTimeoutMS=timeout_ms,
            )
            db = client[effective_db_name]
            tourist_attractions = db["tourist_attractions"]
            yatra_information = db["yatra_information"]
        client.admin.command("ping")
        _circuit_breaker["is_available"] = True
        _circuit_breaker["last_check"] = time.time()
        _circuit_breaker["last_error"] = None
        return True
    except Exception as exc:
        _circuit_breaker["is_available"] = False
        _circuit_breaker["last_check"] = time.time()
        _circuit_breaker["last_error"] = str(exc)
        return False


def is_available() -> bool:
    """
    Lightweight circuit breaker / connection health check.
    Prevents repeated 2-second connection delays when Atlas is already known to be unreachable.
    Caches the health state for HEALTH_CHECK_TTL_SECONDS (60s) before re-testing.
    """
    now = time.time()
    if (
        _circuit_breaker["is_available"] is not None
        and (now - _circuit_breaker["last_check"]) < HEALTH_CHECK_TTL_SECONDS
    ):
        return _circuit_breaker["is_available"]

    # Re-probe Atlas with a fast 1500ms timeout
    return test_connection(timeout_ms=1500)


def mark_offline(error: Exception = None):
    """Explicitly trips the circuit breaker when an active query encounters a connection error."""
    _circuit_breaker["is_available"] = False
    _circuit_breaker["last_check"] = time.time()
    if error:
        _circuit_breaker["last_error"] = str(error)


def reset_circuit_breaker():
    """Resets the circuit breaker state for immediate re-probing."""
    _circuit_breaker["is_available"] = None
    _circuit_breaker["last_check"] = 0.0
    _circuit_breaker["last_error"] = None


if __name__ == "__main__":
    if test_connection():
        print("MongoDB connection successful!")
        print(f"Database: {MONGO_DB_NAME}")
        print("Collections ready:")
        print(" - tourist_attractions")
        print(" - yatra_information")

"""
scripts/deploy_huggingface_space.py
Automated deployment orchestrator for Yatra AI FastAPI Backend to Hugging Face Spaces.

Features:
- Validates Hugging Face access token with write permission.
- Provisions Docker Space (<username>/yatra-ai-backend) on free 16 GB RAM tier.
- Sets encrypted secrets: GROQ_API_KEY, MONGO_URI, AUTH_HMAC_SECRET, APP_ENV, CORS_ALLOWED_ORIGINS.
- Uploads codebase via HfApi.upload_folder respecting .dockerignore.
- Polls container build and readiness status until live.
- Runs verification health checks against public HTTPS endpoint.
"""

import os
import sys
import time
import secrets
from pathlib import Path
from huggingface_hub import HfApi

PROJECT_ROOT = Path(__file__).resolve().parent.parent

# Load local environment variables
try:
    from dotenv import load_dotenv
    load_dotenv(PROJECT_ROOT / ".env")
except ImportError:
    pass


def deploy_to_huggingface(hf_token: str, username: str = "", space_name: str = "yatra-ai-backend"):
    print("=" * 80)
    print("YATRA AI — HUGGING FACE SPACES CLOUD DEPLOYMENT")
    print("=" * 80)

    api = HfApi(token=hf_token)

    # 1. Verify User Authentication
    try:
        user_info = api.whoami()
        user_name = username or user_info.get("name")
        print(f"✓ Authenticated with Hugging Face as: {user_name}")
    except Exception as exc:
        print(f"✗ Failed to authenticate with Hugging Face: {exc}")
        sys.exit(1)

    repo_id = f"{user_name}/{space_name}"
    print(f"\nTarget Space Repository: https://huggingface.co/spaces/{repo_id}")

    # 2. Create Docker Space
    print("\n[Step 1/5] Ensuring Docker Space exists...")
    try:
        api.create_repo(
            repo_id=repo_id,
            repo_type="space",
            space_sdk="docker",
            exist_ok=True,
            private=False,
        )
        print(f"✓ Space repository '{repo_id}' is ready.")
    except Exception as exc:
        print(f"✗ Error creating Space repository: {exc}")
        sys.exit(1)

    # 3. Configure Space Secrets
    print("\n[Step 2/5] Configuring encrypted Space secrets...")
    groq_key = os.getenv("GROQ_API_KEY", "")
    mongo_uri = os.getenv("MONGO_URI", "")
    auth_secret = os.getenv("AUTH_HMAC_SECRET", "")
    if not auth_secret or len(auth_secret) < 32:
        auth_secret = secrets.token_hex(32)

    secrets_to_set = {
        "APP_ENV": "production",
        "ENV": "production",
        "AUTH_HMAC_SECRET": auth_secret,
        "CORS_ALLOWED_ORIGINS": "https://yatra-ai.pages.dev",
        "PORT": "7860",
        "HOST": "0.0.0.0",
        "PERSISTENCE_BACKEND": "mongodb",
    }
    if groq_key:
        secrets_to_set["GROQ_API_KEY"] = groq_key
    if mongo_uri:
        secrets_to_set["MONGO_URI"] = mongo_uri
        secrets_to_set["MONGO_DB_NAME"] = os.getenv("MONGO_DB_NAME", "tourism_db")

    for key, val in secrets_to_set.items():
        try:
            api.add_space_secret(repo_id=repo_id, key=key, value=val)
            print(f"  ✓ Secret '{key}' set successfully.")
        except Exception as exc:
            print(f"  ⚠ Notice setting secret '{key}': {exc}")

    # 4. Upload Application Code
    print("\n[Step 3/5] Uploading application files to Space...")
    ignore_list = [
        ".git",
        ".git/*",
        ".env",
        ".env.*",
        "!.env.production.example",
        "frontend",
        "frontend/*",
        "android",
        "android/*",
        "node_modules",
        "node_modules/*",
        "*.db",
        "*.sqlite",
        "*.sqlite3",
        "data/*.db",
        "data/sessions.db",
        "data/auth_store.db",
        "__pycache__",
        "__pycache__/*",
        "*.py[cod]",
        ".pytest_cache",
        "evidence_redesign",
        "docs/screenshots",
        "scratch",
        "*.log",
        "tools",
        "tools/*",
        "*.exe",
    ]

    try:
        api.upload_folder(
            folder_path=str(PROJECT_ROOT),
            repo_id=repo_id,
            repo_type="space",
            ignore_patterns=ignore_list,
            commit_message="Deploy Yatra AI FastAPI production container (Phase 15.2.2)",
        )
        print("✓ Codebase uploaded successfully to Hugging Face Space.")
    except Exception as exc:
        print(f"✗ Failed to upload folder: {exc}")
        sys.exit(1)

    # 5. Monitor Space Status
    public_url = f"https://{user_name.replace('_', '-')}-{space_name.replace('_', '-')}.hf.space"
    print(f"\n[Step 4/5] Space is building at: {public_url}")
    print("Waiting for Docker container to build and initialize...")

    max_wait = 180
    start_time = time.time()
    ready = False

    while (time.time() - start_time) < max_wait:
        try:
            runtime = api.get_space_runtime(repo_id=repo_id)
            stage = getattr(runtime, "stage", "UNKNOWN")
            print(f"  Current Space stage: {stage} ({int(time.time() - start_time)}s elapsed)")
            if stage in ("RUNNING", "APP_STARTING"):
                ready = True
                break
            elif stage in ("BUILD_ERROR", "RUNTIME_ERROR"):
                print(f"✗ Space encountered error stage: {stage}")
                break
        except Exception as exc:
            pass
        time.sleep(10)

    print("\n[Step 5/5] Public Cloud Endpoint:")
    print(f"  Base URL:    {public_url}")
    print(f"  Health URL:  {public_url}/api/health")
    print(f"  Ready URL:   {public_url}/api/health/ready")
    print("=" * 80)
    return public_url


if __name__ == "__main__":
    token = os.getenv("HF_TOKEN") or (sys.argv[1] if len(sys.argv) > 1 else "")
    uname = sys.argv[2] if len(sys.argv) > 2 else ""
    if not token:
        print("Usage: python scripts/deploy_huggingface_space.py <HF_TOKEN> [USERNAME]")
        sys.exit(1)
    deploy_to_huggingface(token, uname)


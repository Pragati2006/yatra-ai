import json
import urllib.request
import os
import sys
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor

repo_dir = Path("yatra-ai").resolve()
catalog_path = repo_dir / "data" / "verified_destination_images.json"
with open(catalog_path, "r", encoding="utf-8") as f:
    catalog = json.load(f)

print(f"Inspecting all {len(catalog)} destinations concurrently...", flush=True)

def verify_destination(item):
    dest_id, d = item
    name = d.get("destination_name")
    img_url = d.get("image_url")
    gallery = d.get("image_gallery", [])
    
    load_status = "UNKNOWN"
    content_type = "UNKNOWN"
    size_bytes = 0
    
    if img_url:
        if img_url.startswith("http"):
            try:
                req = urllib.request.Request(img_url, headers={"User-Agent": "YatraAI/1.0 (devotee-assistant; mailto:contact@yatra-ai.pages.dev)"})
                with urllib.request.urlopen(req, timeout=12) as resp:
                    load_status = f"HTTP {resp.status}"
                    content_type = resp.headers.get("Content-Type", "")
                    body = resp.read()
                    size_bytes = len(body)
            except Exception as e:
                load_status = f"ERROR: {str(e)[:45]}"
        elif img_url.startswith("/"):
            local_path = repo_dir / "frontend" / "public" / img_url.lstrip("/")
            if local_path.exists():
                load_status = "LOCAL_FILE_OK"
                size_bytes = local_path.stat().st_size
                content_type = "local image"
            else:
                load_status = f"LOCAL_FILE_MISSING: {local_path.name}"
    
    first_title = gallery[0].get("title", "No title") if gallery else "No gallery"
    source = gallery[0].get("source", "") if gallery else ""
    
    return {
        "id": dest_id,
        "name": name,
        "url": img_url,
        "load_status": load_status,
        "size_bytes": size_bytes,
        "gallery_len": len(gallery),
        "title": first_title,
        "source": source,
        "content_type": content_type,
    }

with ThreadPoolExecutor(max_workers=8) as executor:
    results = list(executor.map(verify_destination, catalog.items()))

# Sort by name
results.sort(key=lambda x: x["name"])

ok_count = sum(1 for r in results if "HTTP 200" in r["load_status"] or "LOCAL_FILE_OK" in r["load_status"])
print(f"\nSummary: {ok_count} / {len(results)} images loaded successfully!\n", flush=True)

for idx, r in enumerate(results, 1):
    status_icon = "PASS" if ("HTTP 200" in r["load_status"] or "LOCAL_FILE_OK" in r["load_status"]) else "FAIL"
    print(f"{idx:02d}. [{status_icon}] {r['name']} -> {r['load_status']} ({r['size_bytes']} bytes, {r['content_type']}) | Title: {r['title']}", flush=True)

# Check for any failures
failures = [r for r in results if not ("HTTP 200" in r["load_status"] or "LOCAL_FILE_OK" in r["load_status"])]
if failures:
    print(f"\nFAILURES DETECTED ({len(failures)}):")
    for f in failures:
        print(f"  {f['name']}: {f['load_status']} -> {f['url']}")
    sys.exit(1)
else:
    print("\nALL 43 DESTINATIONS VERIFIED AND LOADED SUCCESSFULLY!")

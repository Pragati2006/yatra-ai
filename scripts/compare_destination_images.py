import json
import re
from pathlib import Path

repo_root = Path("yatra-ai").resolve()
canon_path = repo_root / "data" / "verified_destination_images.json"
js_path = repo_root / "android" / "src" / "utils" / "destinationImages.js"

with open(canon_path, encoding="utf-8") as f:
    canon_data = json.load(f)

with open(js_path, encoding="utf-8") as f:
    js_content = f.read()

# Extract keys in VERIFIED_DESTINATION_GALLERIES
matches = re.findall(r'^\s*"([^"]+)":\s*\{', js_content, re.MULTILINE)
print(f"Total keys in destinationImages.js: {len(matches)}")

canon_names = [d["destination_name"] for d in canon_data.values()]
print(f"Total destinations in verified_destination_images.json: {len(canon_names)}")

missing = [name for name in canon_names if name not in matches]
print(f"Canon destinations missing in JS gallery keys: {len(missing)}")
for m in missing:
    print(f" - Missing: {m}")


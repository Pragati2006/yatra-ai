import json
from pathlib import Path

repo_root = Path("yatra-ai").resolve()
canon_path = repo_root / "data" / "verified_destination_images.json"

with open(canon_path, encoding="utf-8") as f:
    canon_data = json.load(f)

print(f"Total destinations: {len(canon_data)}")
for k, v in canon_data.items():
    name = v.get("destination_name")
    img_list = v.get("image_gallery", [])
    print(f"  {k} -> {name} ({len(img_list)} images)")


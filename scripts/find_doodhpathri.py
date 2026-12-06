import os

for root, dirs, files in os.walk("yatra-ai"):
    if any(x in root for x in ["node_modules", ".git", "venv", ".expo", "dist", "build"]):
        continue
    for f in files:
        if f.endswith((".py", ".js", ".jsx", ".mjs", ".json")) and not f.endswith("verified_destination_images.json"):
            p = os.path.join(root, f)
            try:
                content = open(p, encoding="utf-8", errors="ignore").read()
                if "doodhpathri" in content.lower():
                    print("Found in:", p)
            except Exception:
                pass


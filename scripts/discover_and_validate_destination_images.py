"""
Yatra AI — Phase 8.3: Tourist Destination Image Discovery and Validation Engine
Searches Wikimedia Commons API for genuine photographs of all 43 J&K destinations,
validates licensing, accessibility, dimensions, author attribution, and relevance.
Saves verified results to data/verified_destination_images.json and produces validation report.
"""

import os
import re
import sys
import json
import html
import time
import requests
from datetime import datetime, timezone
from dotenv import load_dotenv

load_dotenv(r"C:\Users\praga\OneDrive\Documents\Minor Project\yatra-ai\.env")
sys.path.insert(0, r"C:\Users\praga\OneDrive\Documents\Minor Project\yatra-ai")

import mongo_db
from scripts.destination_search_map import DESTINATION_SEARCH_MAP

HEADERS = {
    "User-Agent": "YatraAI-Bot/1.0 (academic pilgrimage tourism assistant; contact@yatra-ai.internal)"
}

COMMONS_API = "https://commons.wikimedia.org/w/api.php"

# Allowed license identifiers (standard Creative Commons and Public Domain)
ALLOWED_LICENSES = {
    "CC0", "CC-ZERO", "PUBLIC DOMAIN", "PD", "PD-SELF", "PD-OLD", "PD-USER",
    "CC BY 2.0", "CC BY 2.5", "CC BY 3.0", "CC BY 4.0",
    "CC BY-SA 1.0", "CC BY-SA 2.0", "CC BY-SA 2.5", "CC BY-SA 3.0", "CC BY-SA 4.0",
    "CC-BY-SA-4.0", "CC-BY-SA-3.0", "CC-BY-4.0", "CC-BY-3.0", "CC-BY-2.5", "CC-BY-2.0",
    "FAL", "GFDL"
}

# Negative keywords in title or description to reject non-photographs
REJECT_TITLE_PATTERNS = [
    r"\bmap\b", r"\blocator\b", r"\bdiagram\b", r"\blogo\b", r"\bicon\b",
    r"\bflag\b", r"\bcoat of arms\b", r"\bseal\b", r"\bgraph\b", r"\bchart\b",
    r"\bstamp\b", r"\bposter\b", r"\bvector\b", r"\bsymbol\b", r"\binsignia\b",
    r"\.svg$", r"\.pdf$", r"\.ogg$", r"\.mp4$", r"\.webm$", r"\.tif$", r"\.tiff$"
]


def strip_html(raw_html: str) -> str:
    """Removes HTML markup from artist and credit strings."""
    if not raw_html:
        return ""
    clean = re.sub(r"<[^>]+>", " ", raw_html)
    clean = html.unescape(clean)
    clean = re.sub(r"\s+", " ", clean).strip()
    return clean


def is_allowed_license(license_str: str) -> bool:
    """Checks if the license is a recognized open license."""
    if not license_str:
        return False
    norm = license_str.strip().upper()
    for allowed in ALLOWED_LICENSES:
        if allowed in norm:
            return True
    return False


def validate_image_url(url: str) -> tuple[bool, str]:
    """Tests HTTP reachability and content type of the image URL."""
    try:
        resp = requests.head(url, headers=HEADERS, timeout=8, allow_redirects=True)
        if resp.status_code == 200:
            ctype = resp.headers.get("Content-Type", "").lower()
            if "image" in ctype:
                return True, "Valid image"
            return False, f"Invalid content type: {ctype}"
        elif resp.status_code == 403:
            # Try GET range for Wikimedia thumbs if HEAD is restricted
            get_resp = requests.get(url, headers={**HEADERS, "Range": "bytes=0-1024"}, timeout=8)
            if get_resp.status_code in (200, 206):
                ctype = get_resp.headers.get("Content-Type", "").lower()
                if "image" in ctype:
                    return True, "Valid image (range get)"
            return False, f"HTTP {resp.status_code}"
        return False, f"HTTP {resp.status_code}"
    except Exception as exc:
        return False, f"Connection error: {type(exc).__name__}"


def search_commons_candidates(query: str, limit: int = 8) -> list:
    """Searches Wikimedia Commons for candidate files."""
    params = {
        "action": "query",
        "format": "json",
        "generator": "search",
        "gsrsearch": query,
        "gsrnamespace": 6,  # File namespace
        "gsrlimit": limit,
        "prop": "imageinfo",
        "iiprop": "url|size|extmetadata|mime",
        "iiurlwidth": 960,  # crisp 960px web thumbnail
    }
    try:
        resp = requests.get(COMMONS_API, params=params, headers=HEADERS, timeout=12)
        if resp.status_code != 200:
            return []
        data = resp.json()
        pages = data.get("query", {}).get("pages", {})
        candidates = []
        for pid, page in pages.items():
            imageinfo = page.get("imageinfo", [{}])[0]
            candidates.append({
                "page_id": pid,
                "title": page.get("title", ""),
                "imageinfo": imageinfo
            })
        return candidates
    except Exception as exc:
        print(f"Commons search error for query '{query}': {exc}")
        return []


def inspect_and_filter_candidates(dest_name: str, config: dict, candidates: list, seen_urls: set) -> list:
    """Filters candidate images against license, dimension, relevance, and negative patterns."""
    approved = []
    reject_reasons = []

    keywords = [k.lower() for k in config.get("keywords", [])]
    excludes = [e.lower() for e in config.get("exclude", [])]

    for cand in candidates:
        title = cand["title"]
        info = cand["imageinfo"]
        ext = info.get("extmetadata", {})

        # 1. Reject non-photos and diagrams by title
        title_lower = title.lower()
        is_rejected_title = any(re.search(pat, title_lower) for pat in REJECT_TITLE_PATTERNS)
        if is_rejected_title:
            reject_reasons.append((title, "Title matches map/logo/diagram pattern"))
            continue

        # 2. Check exclusions
        if any(exc in title_lower for exc in excludes):
            reject_reasons.append((title, "Matches exclusion keyword"))
            continue

        # 3. Check dimensions
        width = info.get("width") or 0
        height = info.get("height") or 0
        if width < 400 or height < 300:
            reject_reasons.append((title, f"Too small: {width}x{height}"))
            continue

        # 4. Check MIME type
        mime = info.get("mime", "").lower()
        if mime not in ("image/jpeg", "image/png", "image/webp"):
            reject_reasons.append((title, f"Unsupported MIME: {mime}"))
            continue

        # 5. Check License
        raw_lic = ext.get("LicenseShortName", {}).get("value", "") or ext.get("UsageTerms", {}).get("value", "")
        if not is_allowed_license(raw_lic):
            reject_reasons.append((title, f"Unverified license: '{raw_lic}'"))
            continue

        # 6. Check URLs
        orig_url = info.get("url")
        thumb_url = info.get("thumburl") or orig_url
        desc_url = info.get("descriptionurl") or f"https://commons.wikimedia.org/wiki/{title.replace(' ', '_')}"

        if not orig_url or orig_url in seen_urls:
            continue

        # 7. Check relevance: Title or Description should mention destination keywords
        desc_text = strip_html(ext.get("ImageDescription", {}).get("value", "")).lower()
        full_text = f"{title_lower} {desc_text}"
        if keywords and not any(kw in full_text for kw in keywords):
            reject_reasons.append((title, "Does not match destination keywords"))
            continue

        # 8. Clean attribution
        artist = strip_html(ext.get("Artist", {}).get("value", ""))
        if not artist or len(artist) > 60 or "unknown" in artist.lower():
            credit = strip_html(ext.get("Credit", {}).get("value", ""))
            if credit and len(credit) <= 60 and "unknown" not in credit.lower():
                artist = credit
            else:
                artist = "Wikimedia Commons contributor"

        license_clean = raw_lic.strip()
        license_url = ext.get("LicenseUrl", {}).get("value", "")
        if not license_url and "CC" in license_clean:
            # Common canonical license URLs
            if "4.0" in license_clean:
                license_url = "https://creativecommons.org/licenses/by-sa/4.0"
            elif "3.0" in license_clean:
                license_url = "https://creativecommons.org/licenses/by-sa/3.0"

        attribution_str = f"Photo by {artist} / Wikimedia Commons / {license_clean}"

        # Clean title for display: remove "File:" prefix and file extension
        clean_title = re.sub(r"^File:", "", title, flags=re.IGNORECASE)
        clean_title = re.sub(r"\.[a-zA-Z0-9]+$", "", clean_title)
        clean_title = clean_title.replace("_", " ").strip()

        # Passed all filters!
        approved.append({
            "image_url": orig_url,
            "thumbnail_url": thumb_url,
            "title": clean_title,
            "source": "Wikimedia Commons",
            "source_page_url": desc_url,
            "photographer": artist,
            "license": license_clean,
            "license_url": license_url or "https://creativecommons.org/licenses/",
            "attribution": attribution_str,
            "verified": True,
            "verified_at": datetime.now(timezone.utc).isoformat(),
            "width": width,
            "height": height,
            "mime": mime
        })
        seen_urls.add(orig_url)

        if len(approved) >= 3:
            break

    return approved, reject_reasons


def process_all_destinations():
    """Main discovery workflow across all 43 destinations."""
    print("Connecting to MongoDB Atlas to load 43 destinations...")
    if not mongo_db.is_available():
        raise RuntimeError("MongoDB Atlas is not available! Must run with network access.")

    docs = list(mongo_db.tourist_attractions.find({}))
    print(f"Loaded {len(docs)} destination documents from Atlas.")
    if len(docs) != 43:
        raise RuntimeError(f"Expected 43 documents, found {len(docs)}")

    dest_results = {}
    total_verified_images = 0
    all_reject_reasons = []

    for idx, doc in enumerate(docs):
        dest_name = doc.get("name")
        dest_id = doc.get("id") or str(doc.get("_id"))
        config = DESTINATION_SEARCH_MAP.get(dest_name, {
            "queries": [f"{dest_name} Jammu Kashmir", dest_name],
            "keywords": [dest_name.lower()],
            "exclude": []
        })

        print(f"\n[{idx+1}/43] Discovering images for: '{dest_name}' (ID: {dest_id})...")
        seen_urls = set()
        approved_gallery = []

        for q in config["queries"]:
            if len(approved_gallery) >= 3:
                break
            time.sleep(0.4)  # Rate limiting for Wikimedia API
            candidates = search_commons_candidates(q, limit=6)
            approved, rejections = inspect_and_filter_candidates(dest_name, config, candidates, seen_urls)
            approved_gallery.extend(approved)
            all_reject_reasons.extend([(dest_name, r[0], r[1]) for r in rejections])

        # Validate HTTP reachability for approved images
        final_gallery = []
        for img in approved_gallery[:3]:
            reachable, reason = validate_image_url(img["thumbnail_url"])
            if reachable:
                final_gallery.append(img)
            else:
                print(f"   [REJECT] Image failed reachability check: {img['thumbnail_url']} ({reason})")
                all_reject_reasons.append((dest_name, img["title"], f"Failed HTTP reachability: {reason}"))

        primary_url = final_gallery[0]["thumbnail_url"] if final_gallery else None

        dest_results[dest_id] = {
            "destination_id": dest_id,
            "destination_name": dest_name,
            "is_curated": doc.get("provenance") is None,
            "existing_image": doc.get("image"),
            "image_url": primary_url,
            "image_gallery": final_gallery,
            "photo_count": len(final_gallery),
            "status": "VERIFIED_IMAGES" if final_gallery else "FALLBACK_PRESERVED"
        }

        total_verified_images += len(final_gallery)
        print(f"   -> Found {len(final_gallery)} verified images (Status: {dest_results[dest_id]['status']})")
        if final_gallery:
            print(f"      Primary: {final_gallery[0]['title']} ({final_gallery[0]['license']} by {final_gallery[0]['photographer']})")

    # Save to disk
    out_path = r"C:\Users\praga\OneDrive\Documents\Minor Project\yatra-ai\data\verified_destination_images.json"
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(dest_results, f, indent=2, ensure_ascii=False)
    print(f"\n[DONE] Saved verified images to {out_path}")

    # Summary statistics
    with_images = sum(1 for d in dest_results.values() if d["photo_count"] > 0)
    multiple_images = sum(1 for d in dest_results.values() if d["photo_count"] > 1)
    without_images = sum(1 for d in dest_results.values() if d["photo_count"] == 0)

    print("\n================ SUMMARY ================")
    print(f"Destinations Evaluated: {len(dest_results)}")
    print(f"Destinations with Verified Photos: {with_images}")
    print(f"Destinations with Multiple Photos: {multiple_images}")
    print(f"Destinations using Fallback (0 photos): {without_images}")
    print(f"Total Verified Photographs: {total_verified_images}")
    print(f"Total Candidate Rejections Logged: {len(all_reject_reasons)}")
    print("=========================================\n")

    # Save rejection log
    rej_path = r"C:\Users\praga\OneDrive\Documents\Minor Project\yatra-ai\data\image_discovery_rejections.json"
    with open(rej_path, "w", encoding="utf-8") as f:
        json.dump(all_reject_reasons, f, indent=2)

    return dest_results


if __name__ == "__main__":
    process_all_destinations()


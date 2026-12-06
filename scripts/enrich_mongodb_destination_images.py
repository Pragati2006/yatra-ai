"""
Yatra AI — Phase 8.3: Safe Idempotent MongoDB Image Enrichment
Enriches the existing 43 documents in yatra-booking-agent.tourist_attractions
with verified image URLs and image galleries.
Supports dry-run and live execution with strict zero-destruction guarantees.
"""

import os
import sys
import json
import argparse
from datetime import datetime, timezone
from dotenv import load_dotenv

load_dotenv(r"C:\Users\praga\OneDrive\Documents\Minor Project\yatra-ai\.env")
sys.path.insert(0, r"C:\Users\praga\OneDrive\Documents\Minor Project\yatra-ai")

import mongo_db

DATA_PATH = r"C:\Users\praga\OneDrive\Documents\Minor Project\yatra-ai\data\verified_destination_images.json"


def enrich_destinations(dry_run: bool = True):
    print(f"\n{'='*25} MONGODB DESTINATION IMAGE ENRICHMENT {'='*25}")
    print(f"Mode: {'DRY RUN (No database writes)' if dry_run else 'LIVE EXECUTION (Safe in-place updates)'}")
    
    if not mongo_db.is_available():
        raise RuntimeError("MongoDB Atlas connection unavailable! Must run with network access.")
        
    coll = mongo_db.tourist_attractions
    total_docs = coll.count_documents({})
    print(f"Existing documents in collection: {total_docs}")
    if total_docs != 43:
        raise RuntimeError(f"Safety constraint violated: Expected exactly 43 documents, found {total_docs}")

    with open(DATA_PATH, encoding="utf-8") as f:
        verified_images = json.load(f)

    docs = list(coll.find({}))
    
    updated_count = 0
    skipped_count = 0
    unchanged_count = 0
    dry_run_log = []

    for doc in docs:
        dest_name = doc.get("name")
        dest_id = doc.get("id") or str(doc.get("_id"))
        
        # Match by ID or Name
        matched_data = verified_images.get(dest_id)
        if not matched_data:
            # Fallback match by destination name
            for v_id, v_val in verified_images.items():
                if v_val.get("destination_name") == dest_name:
                    matched_data = v_val
                    break

        if not matched_data:
            print(f"[SKIP] No verified image data for '{dest_name}' ({dest_id})")
            skipped_count += 1
            continue

        gallery = matched_data.get("image_gallery", [])
        primary_url = matched_data.get("image_url")
        photo_count = len(gallery)

        if photo_count == 0:
            # Destination has no verified Commons photograph; keep existing fallback intact
            unchanged_count += 1
            dry_run_log.append({
                "destination_id": dest_id,
                "name": dest_name,
                "action": "PRESERVE_FALLBACK",
                "photo_count": 0,
                "proposed_fields": {"image_gallery": [], "image_url": None}
            })
            if not dry_run:
                # Idempotently ensure empty gallery is recorded
                coll.update_one(
                    {"_id": doc["_id"]},
                    {"$set": {
                        "image_gallery": [],
                        "image_verified": False,
                        "image_last_updated": datetime.now(timezone.utc).isoformat()
                    }}
                )
            continue

        # Prepare update payload: strictly image-related fields ONLY
        update_fields = {
            "image_url": primary_url,
            "image_gallery": gallery,
            "image_verified": True,
            "image_count": photo_count,
            "image_last_updated": datetime.now(timezone.utc).isoformat()
        }

        # Safety verification: ensure none of the core fields are in update_fields
        forbidden_keys = {"name", "description", "category", "district", "region", "state", "latitude", "longitude", "coordinates", "entry_fee", "timings", "provenance"}
        overlap = forbidden_keys.intersection(update_fields.keys())
        if overlap:
            raise RuntimeError(f"Safety violation: Attempted to modify core fields: {overlap}")

        dry_run_log.append({
            "destination_id": dest_id,
            "name": dest_name,
            "action": "ENRICH_IMAGES",
            "photo_count": photo_count,
            "primary_url": primary_url,
            "photographer": gallery[0].get("photographer") if gallery else None,
            "license": gallery[0].get("license") if gallery else None
        })

        if not dry_run:
            res = coll.update_one(
                {"_id": doc["_id"]},
                {"$set": update_fields}
            )
            if res.modified_count > 0 or res.matched_count > 0:
                updated_count += 1
        else:
            updated_count += 1

    # Post-check validation
    final_count = coll.count_documents({})
    print(f"\nFinal document count in collection: {final_count}")
    assert final_count == 43, f"Document count changed! Expected 43, got {final_count}"

    print("\n---------------- ENRICHMENT REPORT ----------------")
    print(f"Total Destinations: {len(docs)}")
    print(f"Destinations Enriched with Verified Photos: {updated_count}")
    print(f"Destinations Preserving Visual Fallback: {unchanged_count}")
    print(f"Destinations Skipped (unmatched): {skipped_count}")
    print("---------------------------------------------------\n")

    report_path = r"C:\Users\praga\OneDrive\Documents\Minor Project\yatra-ai\data\image_enrichment_dryrun_report.json"
    with open(report_path, "w", encoding="utf-8") as f:
        json.dump(dry_run_log, f, indent=2, ensure_ascii=False)
    print(f"Dry-run report saved to {report_path}")

    return {
        "total": len(docs),
        "enriched": updated_count,
        "fallback_preserved": unchanged_count,
        "skipped": skipped_count,
        "final_count": final_count
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Enrich MongoDB tourist_attractions with verified images")
    parser.add_argument("--execute", action="store_true", help="Perform live update (default is dry-run)")
    args = parser.parse_args()

    enrich_destinations(dry_run=not args.execute)


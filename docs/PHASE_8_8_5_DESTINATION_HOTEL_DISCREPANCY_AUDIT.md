# Phase 8.8.5 — Production Destination & Hotel Data Discrepancy Audit Report

**Project:** Yatra AI — Unified Pilgrimage & Tourism Assistant  
**Active Repository:** `C:\Users\praga\OneDrive\Documents\Minor Project\yatra-ai`  
**Reference Repository:** `C:\Users\praga\OneDrive\Documents\Minor Project\yatra-booking-agent` (*Strictly Read-Only / Untouched*)  
**Production Backend:** `https://yatra-ai-smap.onrender.com`  
**Production Frontend (Cloudflare Pages):** `https://yatra-ai.pages.dev`  
**Current HEAD / Production Deployed Commit:** `33ae755597c42868d91dfec44c3d9dfd98ebd9a8`  
**Audit Status:** Complete — Strict Read-Only Mode Maintained (Zero Code Changes, Migrations, or Deployments)  

---

## Executive Summary

Phase 8.8.5 investigated two distinct operational discrepancies observed on the live production deployment of Yatra AI:
1. **Destination Count Discrepancy:** The production website (`https://yatra-ai.pages.dev`) displays only **29 destinations**, despite recent web scraping and ingestion efforts intended to expand the catalog to **43 destinations**.
2. **Hotel Display Discrepancy:** Hotel searches in the conversational interface display only **four hotels**, accompanied by an advisory note regarding a missing API key (`SERPAPI_API_KEY` or `HOTEL_API_KEY`).

### Root Cause Highlights
- **Destinations:** The newly scraped 14 destinations **do exist in production MongoDB Atlas** (`tourist_attractions` contains 43 documents). However, the backend Python service package that bridges MongoDB to the API (`services/destination_ingestion/`) was **never committed to Git**. When the Render backend boots from commit `33ae755`, importing this missing package fails silently, causing the backend to fall back to the static `explore_data.PLACES` list which contains only 29 items.
- **Hotels:** 
  1. The API key note is triggered because `SERPAPI_API_KEY` (and alias `HOTEL_API_KEY`) is **not configured in the Render Dashboard environment**. The system safely fails closed to curated data.
  2. The limitation to **four hotels** is caused by an explicit frontend truncation in `frontend/src/components/chat/MessageItem.jsx` line 225 (`message.available_hotels.slice(0, 4)`), despite the backend returning all available matching properties from the 15-property Katra catalog.

---

## 1. Destination Audit (Investigation A)

### 1.1 Document & Record Counts Across Environments

| Environment / Store | Scope | Count | Status / Notes |
| :--- | :--- | :---: | :--- |
| **Local Codebase** (`explore_data.py`) | Baseline curated places | **29** | Static baseline checked into repository. |
| **Local Ingestion File** (`data/ingested_destinations.json`) | Scraped government portal records | **20** | 6 match existing curated places; 14 are new non-curated destinations. |
| **Local Unified Catalog** (`get_all_places_enriched()`) | Combined catalog with ingestion service | **43** | 29 baseline + 14 unique ingested places. |
| **Production MongoDB Atlas** (`tourist_attractions`) | Live cloud database collection | **43** | 29 baseline (no `is_curated` flag) + 14 newly scraped (`is_curated: False`). |
| **Production MongoDB Atlas** (`enriched_destinations`) | Auxiliary collection | **1** | Retained from early ingestion dry runs. |
| **Production API Endpoint** (`POST /api/yatra/sightseeing`) | Render backend HTTP response | **29** | **DISCREPANCY CONFIRMED**: Returns only 29 destinations. |

### 1.2 Exact Reason for the 29-Destination Discrepancy

Tracing the API execution path from frontend request to database query:

1. **Frontend Call:** `frontend/src/components/SightseeingBrowser.jsx` invokes `getSightseeing()` from `frontend/src/services/api.js`, which sends an HTTP POST to `/api/yatra/sightseeing`.
2. **Backend Route:** In `backend/routes/yatra.py` (lines 98–109):
   ```python
   @router.post("/sightseeing")
   def sightseeing(request: SightseeingRequest):
       places = coordinator.get_sightseeing_places(category=request.category)
       return {"status": "success", "category": request.category, "places": places, "count": len(places)}
   ```
3. **Coordinator Orchestration:** `coordinator.get_sightseeing_places()` in `agents/coordinator.py` line 760 delegates directly to `content_agent.get_all_places_enriched(category)`.
4. **Content Agent Dynamic Loader:** In `agents/content_agent.py` lines 11–15 & 45–51:
   ```python
   try:
       from services.destination_ingestion.manager import get_destination_manager
       _dest_manager = get_destination_manager()
   except Exception:
       _dest_manager = None

   def get_all_places_enriched(category=None):
       if _dest_manager:
           try:
               return _dest_manager.get_unified_places_catalog(category)
           except Exception:
               pass
       return explore_data.get_places(category)
   ```
5. **Git Inspection:** An inspection of the deployed commit (`33ae755597c42868d91dfec44c3d9dfd98ebd9a8`) via `git ls-tree 33ae755 services/destination_ingestion` revealed that **the `services/destination_ingestion` directory does not exist in the Git repository**. It exists locally only as untracked files (`?? services/destination_ingestion/`).
6. **Execution on Render:**
   - On the Render Linux container, `import services.destination_ingestion.manager` fails with `ModuleNotFoundError`.
   - The exception is caught silently, setting `_dest_manager = None`.
   - `get_all_places_enriched()` checks `if _dest_manager:`, evaluates to `False`, and falls back to `explore_data.get_places(category)`.
   - `explore_data.PLACES` contains exactly **29 places**.
   - Result: Render returns `count: 29`, completely bypassing the 43 documents stored in MongoDB Atlas.

### 1.3 Newly Scraped Destinations in Production Atlas
The following 14 newly scraped destinations **already exist** in the production MongoDB Atlas database under `tourist_attractions`:
1. `Akhnoor Fort` (Historic Fort)
2. `Mubarak Mandi Palace` (Heritage Palace)
3. `Badamwari` (Historic Garden)
4. `Botanical Garden` (Botanical Garden)
5. `Chashma Shahi` (Mughal Garden)
6. `Dachigam National Park` (National Park)
7. `Hari Parbat Fort` (Historic Fort)
8. `Harwan Garden` (Ancient Heritage & Garden)
9. `Nigeen Lake` (Lake & Waterways)
10. `Pari Mahal` (Heritage Garden)
11. `Tulip Garden` (Botanical Garden)
12. `Chowgan` (Highland Meadow)
13. `Kishtwar National Park` (National Park)
14. `Machail Mata` (Pilgrimage / Temple)

---

## 2. Hotel & Accommodation Audit (Investigation B)

### 2.1 Trace: Frontend to Backend to Provider Adapter

```mermaid
flowchart TD
    UI[Frontend / Chat / TravelSearch] -->|POST /api/chat or /accommodation| API[FastAPI backend/routes/yatra.py]
    API --> COORD[agents/coordinator.py: get_hotel_options]
    COORD --> MGR[services/live_data/manager.py: UnifiedLiveDataManager]
    MGR -->|Priority 1| LIVE[LiveAccommodationAdapter]
    LIVE -->|Check SERPAPI_API_KEY / HOTEL_API_KEY| KEY{Key Present?}
    KEY -->|Yes| SERP[SerpApi Google Hotels Upstream Gateway]
    KEY -->|No| FAIL[Fails Closed: Error 'API Key Missing']
    MGR -->|Priority 100 Fallback| CURATED[CuratedAccommodationAdapter]
    CURATED --> CATALOG[data/katra_accommodation_catalog.json (15 Properties)]
    CATALOG --> RES[Return Verified Hotel Records]
    RES --> FE_RENDER[MessageItem.jsx: .slice 0, 4]
    FE_RENDER --> SCREEN[Displays Only 4 Hotels in Chat]
```

### 2.2 Provider Key Presence & Status
- **Environment Inspection (Local):** `SERPAPI_API_KEY` and `HOTEL_API_KEY` are present and populated in the local `.env` file.
- **Environment Inspection (Production Render):** `SERPAPI_API_KEY` and `HOTEL_API_KEY` are **absent** from the Render service environment configuration.
- **Supported Aliases:** `LiveAccommodationAdapter` checks:
  1. `SERPAPI_API_KEY`
  2. `HOTEL_API_KEY`
  3. `MAKCORPS_API_KEY`
- **Error Note Provenance:** In `agents/orchestrator.py` lines 2627–2641, when live hotel querying fails or credentials are unconfigured, the agent explicitly appends:
  > *"ℹ️ Note: Live dynamic room rates and real-time inventory queries require a provider key (`SERPAPI_API_KEY` or `HOTEL_API_KEY`). Displaying verified Katra properties & official Shrine Board Bhawans above."*

### 2.3 Why Only Four Hotels Appear
1. **Frontend Array Truncation:** In `frontend/src/components/chat/MessageItem.jsx` line 225:
   ```javascript
   {message.available_hotels.slice(0, 4).map((h, idx) => (
   ```
   The conversational UI explicitly clamps the list of hotel cards to **4 items**, regardless of how many hotels the backend returned.
2. **Catalog Scope:** When queried directly with check-in parameters (`POST /api/yatra/accommodation` with `{"check_in_date": "2026-10-20"}`), the production backend successfully returns **all 15 verified Katra properties** (`catalog_status: "CATALOG_SUCCESS"`).
3. **Hardcoded Component Fallbacks:**
   - In `frontend/src/components/RecommendedYatra.jsx` (lines 59–69), `verifiedHotelsCatalog` defines a fallback array of 5 hotels.
   - On Android `android/src/screens/AccommodationScreen.jsx` (lines 18–79), `CURATED_ACCOMMODATIONS` defines another fallback array of 5 hotels.

### 2.4 Live versus Fallback Hotel Status
- **Live Status:** Unconfigured on Render. No external calls to Google Hotels/SerpApi are executing.
- **Fallback Status:** Fully operational. The 15 verified Katra properties in `data/katra_accommodation_catalog.json` (SMVDSB Bhawans: Niharika, Trikuta, Ardhkuwari, Main Bhawan; luxury chains: Vivanta, ITC Welcomhotel, Lemon Tree, Ramada, Sarovar Portico; and verified independent hotels) are delivered reliably.

---

## 3. Deployment & Repository Alignment (Investigation C)

### 3.1 Git Commit Alignment
- **Local HEAD:** `33ae755597c42868d91dfec44c3d9dfd98ebd9a8`
- **Render Backend Deployment:** `33ae755597c42868d91dfec44c3d9dfd98ebd9a8`
- **Alignment:** The deployed commit on Render matches the local repository HEAD.

### 3.2 Uncommitted / Untracked Changes Affecting Production
The working tree contains critical uncommitted files that were never pushed to GitHub:
- `services/destination_ingestion/`: Untracked directory containing 7 essential Python modules (`manager.py`, `storage.py`, `models.py`, `deduplicator.py`, `scraper.py`, `mongo_migration.py`, `__init__.py`).
- `data/ingested_destinations.json`: Untracked destination dataset (20 scraped records).
- `data/verified_destination_images.json`: Untracked verified destination image metadata.
- `explore_data.py`: Modified locally with enriched destination metadata and canonical coordinates, but not committed.
- `frontend/src/components/chat/MessageItem.jsx`: Contains the `.slice(0, 4)` truncation limit.

### 3.3 Production Atlas Ingestion Verification
- **Did ingestion scripts run against production Atlas?** **YES.**
  - `services/destination_ingestion/mongo_migration.py` executed against MongoDB Atlas using the configured connection string.
  - The `tourist_attractions` collection in Atlas contains **43 documents** (29 baseline + 14 new records with `is_curated: False`).

### 3.4 Cloudflare Frontend Target Verification
- An empirical inspection of the Cloudflare Pages bundle at `https://yatra-ai.pages.dev` confirmed:
  - Asset: `/assets/index-C3GVY1RD.js`
  - Target Backend: `https://yatra-ai-smap.onrender.com`
  - Alignment: Cloudflare Pages correctly routes API requests to the production Render backend.

---

## 4. Missing Environment Variables Summary

| Environment Variable | Status on Render | Impact |
| :--- | :---: | :--- |
| `MONGO_URI` | **Configured** | Connected to Atlas (`ready_mongodb`, 43 attractions verified). |
| `GROQ_API_KEY` | **Configured** | Operational for LLM central conversational routing. |
| `SERPAPI_API_KEY` / `HOTEL_API_KEY` | **Missing** | Causes live dynamic hotel search to fall back to curated catalog with informational disclaimer. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` | **Missing** *(Audit 8.8.4)* | Causes email OTP delivery to report `EMAIL_SERVICE_UNAVAILABLE`. |

---

## 5. Corrective Action Plan (Execution Order for Subsequent Phases)

> [!IMPORTANT]
> Per the strict rules of Phase 8.8.5, **no code modifications, commits, or deployments were performed during this audit**. The following plan outlines the exact corrective steps to be executed in subsequent phases.

1. **Stage and Commit the Destination Ingestion Service:**
   - Stage the untracked package `services/destination_ingestion/` (`git add services/destination_ingestion/`).
   - Stage `data/ingested_destinations.json` and `data/verified_destination_images.json`.
   - Stage the updated `explore_data.py`.
   - Create a clean Git commit (e.g. `feat(destinations): integrate unified 43-destination ingestion catalog`) and push to `origin/main`.
   - This enables Render to import `services.destination_ingestion.manager`, immediately unlocking all 43 destinations from MongoDB Atlas on the live API.

2. **Remove the Frontend Hotel Card Truncation:**
   - In `frontend/src/components/chat/MessageItem.jsx`, replace `message.available_hotels.slice(0, 4)` with a full render or an expandable *"View all matching accommodations"* list.

3. **Configure Render Environment Variables (Optional for Live Data):**
   - In Render Dashboard > `yatra-ai-smap` > **Environment**, add:
     - `SERPAPI_API_KEY` (if live Google Hotels rates are desired).
     - SMTP credentials (as documented in Phase 8.8.4 for production email OTP login).

4. **Redeploy and Validate:**
   - Confirm Render builds commit with `services/destination_ingestion`.
   - Verify `POST https://yatra-ai-smap.onrender.com/api/yatra/sightseeing` returns `count: 43`.
   - Verify `https://yatra-ai.pages.dev` displays all 43 destination cards across Katra, Jammu, and Kashmir.


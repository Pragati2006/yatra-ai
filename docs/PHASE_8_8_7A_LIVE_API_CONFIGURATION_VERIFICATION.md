# Phase 8.8.7A — Existing API Configuration & Live Provider Verification Report

**Project:** Yatra AI — Unified Pilgrimage & Tourism Assistant  
**Date:** November 21, 2026  
**Status:** COMPLETE (Verification Only — Zero Code/Config Changes, Zero Secret Exposure)  
**Active Repository:** `C:\Users\praga\OneDrive\Documents\Minor Project\yatra-ai`  
**Production Backend:** `https://yatra-ai-smap.onrender.com`  

---

## 1. Executive Summary & Four-Tier Status Matrix

This audit evaluated the registered API credentials for **RailCore** and **SerpApi**, inspected the adapter variable naming conventions in code, verified production Render responses, and tested real outbound authenticated requests against the upstream APIs.

### Definitive Four-Tier Status Matrix

| Transport Domain | 1. User Key Registration | 2. Render Cloud Configuration | 3. Upstream Provider Authentication | 4. Successful Live Data Integration | Actual Operating Mode |
|---|---|---|---|---|---|
| **Railways (RailCore)** | **REGISTERED & PRESENT** in `.env` (40 chars) | **NOT INJECTED ON RENDER** (Render returns NTES telemetry fallback) | **100% SUCCESSFUL** (Direct outbound test to `ir.railcore.tech`) | **VERIFIED LIVE** (Returns real-time delay: `0m`, on-time: `True`, Train `22439`) | Local: **LIVE TELEMETRY**<br>Render: **Curated Timetable** |
| **Hotels (SerpApi)** | **REGISTERED & PRESENT** in `.env` (64 chars) | **NOT INJECTED ON RENDER** (Render returns Katra catalog fallback) | **100% SUCCESSFUL** (Direct outbound test to `serpapi.com/google_hotels`) | **VERIFIED LIVE** (Returns 10 live hotels with real-time rates, e.g. `₹1,093/night`) | Local: **LIVE INVENTORY**<br>Render: **15-Property Catalog** |
| **Flights (SerpApi)** | **REGISTERED & PRESENT** in `.env` (64 chars) | **NOT INJECTED ON RENDER** (Render returns DGCA fallback) | **100% SUCCESSFUL** (Direct outbound test to `serpapi.com/google_flights`) | **VERIFIED LIVE** (Returns 8 live flights with real airfares, e.g. `₹7,158`, SG 160) | Local: **LIVE AIRFARES**<br>Render: **Curated Schedules** |
| **Buses (JKRTC & STA)** | **N/A** (No public GPS in J&K) | **DEPLOYED & ACTIVE** (`curated_bus_schedules.json` in `33ae755`) | **N/A** (No public API) | **OFFICIALLY VERIFIED** (Statutory per-km fare slabs, departure windows) | Both: **Curated Statutory Registry** |

---

## 2. Task 1 — Backend Variable Naming & Aliases Inspection

The backend adapters implement multi-key fallback priority chains, allowing either domain-specific keys or shared gateway keys:

### 1. RailCore Railway Adapter ([live_railway_adapter.py](file:///c:/Users/praga/OneDrive/Documents/Minor%20Project/yatra-ai/services/live_data/adapters/live_railway_adapter.py#L57-L77))
* **Primary Key**: `RAILCORE_API_KEY`
* **Supported Aliases** (checked in priority order):
  1. `RAILCORE_API_KEY` (Used for `https://ir.railcore.tech/v1` with header `X-RailCore-Key`)
  2. `RAILWAY_API_KEY` (Generic railway key alias)
  3. `IRCTC_DEV_API_KEY` (Used for `https://api.irctc.dev/api/v1`)
  4. `RAPIDAPI_KEY` (Used for RapidAPI Indian Railways gateway)
* **URL Override**: `RAILWAY_API_URL`
* **Local `.env` Status**: `RAILCORE_API_KEY` is **PRESENT** (length: 40 characters).

### 2. SerpApi Hotel Adapter ([live_accommodation_adapter.py](file:///c:/Users/praga/OneDrive/Documents/Minor%20Project/yatra-ai/services/live_data/adapters/live_accommodation_adapter.py#L58-L68))
* **Primary Key**: `SERPAPI_API_KEY`
* **Supported Aliases** (checked in priority order):
  1. `SERPAPI_API_KEY` (Shared SerpApi Google Hotels engine key)
  2. `HOTEL_API_KEY` (Dedicated hotel key alias)
  3. `MAKCORPS_API_KEY` (Alternative hotel booking API)
* **URL Override**: `HOTEL_API_URL` (defaults to `https://serpapi.com/search.json?engine=google_hotels`)
* **Local `.env` Status**: Both `SERPAPI_API_KEY` and `HOTEL_API_KEY` are **PRESENT** (length: 64 characters).

### 3. SerpApi Flight Adapter ([live_flight_adapter.py](file:///c:/Users/praga/OneDrive/Documents/Minor%20Project/yatra-ai/services/live_data/adapters/live_flight_adapter.py#L50-L60))
* **Primary Key**: `SERPAPI_API_KEY`
* **Supported Aliases** (checked in priority order):
  1. `SERPAPI_API_KEY` (Shared SerpApi Google Flights engine key)
  2. `FLIGHT_API_KEY` (Dedicated flight key alias)
  3. `AVIATIONSTACK_API_KEY` (Alternative aviation telemetry API)
* **URL Override**: `FLIGHT_API_URL` (defaults to `https://serpapi.com/search.json?engine=google_flights`)
* **Local `.env` Status**: Both `SERPAPI_API_KEY` and `FLIGHT_API_KEY` are **PRESENT** (length: 64 characters).

---

## 3. Task 2 — Verify Existing Render Cloud Configuration

We probed the deployed Render production instance (`https://yatra-ai-smap.onrender.com`) across multiple endpoints:

1. **System Readiness Check (`GET /api/health/ready`)**:
   ```json
   {
     "status": "ready",
     "service": "Yatra AI",
     "dependencies": {
       "database": "ready_mongodb",
       "mongodb": "connected",
       "auth_config": "ready",
       "llm_provider": "configured"
     }
   }
   ```
   * *Finding*: MongoDB Atlas and Groq LLM are recognized and operational on Render.

2. **Accommodation API (`POST /api/yatra/accommodation`)**:
   * Returned `catalog_status: CATALOG_SUCCESS`, `count: 15`.
   * Sample hotel: `Niharika Complex`, `is_live: None`, `source_provenance: SMVDSB_OFFICIAL_PORTAL`.
   * *Finding*: The Render instance operates in authentic catalog mode, indicating `SERPAPI_API_KEY` / `HOTEL_API_KEY` is not active in the deployed container.

3. **Train Live Telemetry Enquiry via Chat (`POST /api/chat`)**:
   * Query: `"live status of train 22439"`
   * Response:
     > `⚠️ Live GPS Telemetry Notice: Real-time GPS running telemetry and live delay tracking require an active connection to the National Train Enquiry System (NTES) gateway via RAILCORE_API_KEY or RAILWAY_API_KEY. Currently operating in verified scheduled timetable mode.`
   * *Finding*: The Render instance operates in verified timetable fallback mode, indicating `RAILCORE_API_KEY` is not active in the deployed container.

4. **Flight Search via Chat (`POST /api/chat`)**:
   * Query: `"search flights from Delhi to Jammu on 2026-12-10"`
   * Response:
     > `✈️ 📋 Verified Curated Flight Schedules: Delhi → Jammu | Data Source: Verified Airline Schedules`
   * *Finding*: The Render instance operates in verified DGCA timetable mode, indicating `SERPAPI_API_KEY` / `FLIGHT_API_KEY` is not active in the deployed container.

### Explanation: Why Render Differs from Local
The user's `.env` file contains all the authentic keys. However, `.env` is (correctly!) excluded by `.gitignore` and is never committed to GitHub. On Render, environment variables must be separately set in the **Render Dashboard** $\rightarrow$ **Environment** tab. Because they have not yet been copied to Render (or Render has not redeployed since), Render is serving curated fallbacks.

---

## 4. Task 3 & 4 — Real Authenticated Provider Connectivity & Provenance Tests

Using the registered credentials present in the local `.env`, we executed live authenticated HTTP requests to the upstream provider APIs without mocking. Zero secrets were logged.

### Test 1: RailCore Railway Provider (`https://ir.railcore.tech/v1`)
* **Endpoint Called**: `https://ir.railcore.tech/v1/live_train_status`
* **Target Service**: Train `22439` (New Delhi – SMVD Katra Vande Bharat Express)
* **HTTP Result**: `SUCCESS (HTTP 200)`
* **Authentication**: **VERIFIED** (Request accepted with header `X-RailCore-Key`)
* **Live Telemetry Returned**:
  * `train_number`: `"22439"`
  * `train_name`: `"Shri Mata Vaishno Devi Katra Vande Bharat Express"`
  * `live_status_available`: `True`
  * `delay_minutes`: `0`
  * `is_on_time`: `True`
* **Attached Provenance**:
  * `source_name`: `"RailCore Indian Railways API"`
  * `source_type`: `"live_api"`
  * `freshness_status`: `"live"`
  * `verification_status`: `"verified_official_source"`
  * `source_url`: `"https://enquiry.indianrail.gov.in/mntes/q?opt=TrainRunningStatus&trainNo=22439"`
* **Status**: **LIVE & FULLY OPERATIONAL**.

### Test 2: SerpApi Google Hotels Provider (`https://serpapi.com/search.json?engine=google_hotels`)
* **Endpoint Called**: `https://serpapi.com/search.json` with engine `google_hotels`
* **Query**: `Katra, Vaishno Devi` (Check-in: 2026-12-10, Check-out: 2026-12-12)
* **HTTP Result**: `SUCCESS (HTTP 200)`
* **Authentication**: **VERIFIED** (Request accepted with `api_key`)
* **Live Inventory Returned**:
  * Properties Found: **10 live hotels**
  * Sample Hotel: `"The Vaishno Devi Hills Katra"`
  * Live Real-Time Rate: `"₹1,093/night"`
* **Attached Provenance**:
  * `source_name`: `"SerpApi Google Hotels Provider"`
  * `source_type`: `"live_api"`
  * `freshness_status`: `"live"`
  * `verification_status`: `"verified_external_api"`
  * `source_url`: `"https://www.google.com/travel/hotels"`
* **Status**: **LIVE & FULLY OPERATIONAL**.

### Test 3: SerpApi Google Flights Provider (`https://serpapi.com/search.json?engine=google_flights`)
* **Endpoint Called**: `https://serpapi.com/search.json` with engine `google_flights`
* **Corridor**: `DEL` (Delhi IGI) $\rightarrow$ `IXJ` (Jammu Satwari) for `2026-12-10`
* **HTTP Result**: `SUCCESS (HTTP 200)`
* **Authentication**: **VERIFIED** (Request accepted with `api_key`)
* **Live Flights Returned**:
  * Flights Found: **8 live commercial flights**
  * Sample Service: `SpiceJet SG 160`
  * Live Departure / Arrival: `12:30` $\rightarrow$ `13:55` (Duration: `1h 25m`, Direct)
  * Real-Time Airfare: `"₹7,158"`
  * Live Telemetry Flag: `is_live_status: True`
* **Attached Provenance**:
  * `source_name`: `"SerpApi Google Flights Gateway"`
  * `source_type`: `"live_api"`
  * `freshness_status`: `"live"`
  * `verification_status`: `"verified_external_api"`
  * `source_url`: `"https://www.google.com/travel/flights"`
* **Status**: **LIVE & FULLY OPERATIONAL**.

---

## 5. Task 5 — Bus Implementation Audit

We audited [bus_data_adapter.py](file:///c:/Users/praga/OneDrive/Documents/Minor%20Project/yatra-ai/services/live_data/adapters/bus_data_adapter.py) and [bus_schedules.py](file:///c:/Users/praga/OneDrive/Documents/Minor%20Project/yatra-ai/services/bus_schedules.py):
* **Implementation Nature**: **Curated Statutory & Public Operating Registry** (`data/curated_bus_schedules.json`).
* **Does a Live Bus API Exist?**: **NO**. In Jammu & Kashmir, neither the Government (JKRTC), nor the State Transport Authority (STA), nor private bus syndicates provide a public real-time GPS telemetry feed, GTFS-RT feed, or live ticketing API.
* **Truth-in-Data Enforcement**: The adapter does **not** invent or synthesize a fake live API:
  * Telemetry is explicitly labeled: `Live Tracking: Not Connected (No public GPS telemetry or GTFS feed in J&K)`.
  * Fares are statutory notified per-km slabs: Governed by *J&K STA Notification No. 01-P-MVD of 2026* (`₹75–₹110` for Jammu–Katra; `₹800–₹1,800` for Delhi–Katra).
  * Departure timings preserve operating windows (`18:00 to 21:00`) rather than fabricating fake point departures.
  * Ticketing is unreserved at terminal counters (`Jammu General Bus Stand`, `Delhi ISBT Kashmiri Gate`, `Katra Central Bus Stand`).

---

## 6. Synthesis: Distinguishing the Four Stages

To provide absolute clarity:

1. **Key Registration**:
   * **COMPLETE**. The user has registered valid accounts with RailCore and SerpApi.
   * Keys are stored securely in local `.env` (`RAILCORE_API_KEY`, `SERPAPI_API_KEY`, `HOTEL_API_KEY`, `FLIGHT_API_KEY`).
2. **Upstream Provider Authentication**:
   * **100% VERIFIED**. Outbound calls to `ir.railcore.tech` and `serpapi.com` succeeded with HTTP 200. Keys are active and quotas are valid.
3. **Local Live Integration**:
   * **100% OPERATIONAL**. When the application runs locally with `.env`, it retrieves genuine live trains, live hotel rates, and live flight fares with complete provenance.
4. **Render Cloud Configuration**:
   * **CURRENTLY IN CURATED FALLBACK**. Because `.env` is git-ignored, Render requires these keys to be saved in the Render Dashboard (**yatra-ai-smap** $\rightarrow$ **Environment**). Until saved in Render and redeployed, Render honestly displays verified timetables and catalog properties.

### One-Step Bridge to Enable Live Telemetry on Render
To replicate the local live status on Render, add these two environment variable names in the Render Dashboard (the user already has the exact values in their local `.env`):
* `RAILCORE_API_KEY`
* `SERPAPI_API_KEY` (This single key powers **both** Hotels and Flights automatically).


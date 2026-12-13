/**
 * Verified Katra & Vaishno Devi Accommodation Catalog (15 Distinct Properties)
 * Generated deterministically from data/katra_accommodation_catalog.json.
 *
 * Truth-in-data guarantees:
 * - Preserves authentic property names, addresses, official websites, phones/emails (null when absent),
 *   and official SMVDSB / published indicative tariff ranges.
 * - Never fabricates ratings, amenities, photographs, or live room counts (availability stays NOT_CHECKED).
 */

export const ACCOMMODATION_CATEGORIES = ['All', 'Shrine Board', 'Budget', 'Mid-Range', 'Luxury / Star'];

export function normalizeAccommodationCategory(item) {
  if (!item) return 'Budget';
  if (item.type && ACCOMMODATION_CATEGORIES.includes(item.type)) return item.type;
  if (item.operator_type === 'SMVDSB' || item.category === 'Dharamshala') return 'Shrine Board';
  if (item.category === 'Premium' || String(item.property_type || '').includes('LUXURY')) return 'Luxury / Star';
  if (item.category === 'Mid-Range' || String(item.property_type || '').includes('MIDRANGE')) return 'Mid-Range';
  if (String(item.property_type || '').includes('CHAIN') && Number(item.price_per_night || item.pricePerNight || 0) >= 4500) {
    return 'Luxury / Star';
  }
  return 'Budget';
}

export function normalizeRemoteHotelRecord(raw, idx = 0) {
  if (!raw || typeof raw !== 'object') return null;
  const tariffs = Array.isArray(raw.tariffs) ? raw.tariffs : [];
  const prices = tariffs.map((t) => Number(t.tariff_min_inr)).filter((n) => Number.isFinite(n) && n > 0);
  const maxPrices = tariffs.map((t) => Number(t.tariff_max_inr)).filter((n) => Number.isFinite(n) && n > 0);
  const minP = prices.length ? Math.min(...prices) : (Number(raw.price_per_night) || Number(raw.pricePerNight) || 0);
  const maxP = maxPrices.length ? Math.max(...maxPrices) : minP;

  const tariffDisplay =
    raw.tariff ||
    (minP > 0 && maxP > minP
      ? `₹${Math.round(minP).toLocaleString('en-IN')} - ₹${Math.round(maxP).toLocaleString('en-IN')} / night`
      : minP > 0
        ? `₹${Math.round(minP).toLocaleString('en-IN')} / night`
        : 'Confirm with Property');

  const type = normalizeAccommodationCategory(raw);
  const distKm = raw.distance_to_banganga_km;
  const distance =
    raw.distance ||
    (distKm != null && raw.landmark
      ? `${raw.landmark} · ~${distKm} km to Banganga`
      : distKm != null
        ? `~${distKm} km to Banganga Trek Gate`
        : raw.landmark || 'Katra Pilgrimage Area');

  return {
    ...raw,
    id: raw.property_id || raw.id || `katra-prop-${idx}`,
    property_id: raw.property_id || raw.id || `katra-prop-${idx}`,
    name: raw.name || raw.property_name || 'Katra Accommodation',
    type,
    location: raw.landmark || raw.location || 'Katra, Reasi District',
    address: raw.address || raw.location || '',
    distance,
    tariff: tariffDisplay,
    pricePerNight: Math.round(minP),
    rooms_available: raw.rooms_available ?? null,
    availability_status: raw.availability_status || 'NOT_CHECKED',
    officialLink: raw.official_website || raw.officialLink || null,
    inventoryNote:
      raw.room_requirement_note ||
      raw.tariff_disclaimer ||
      raw.inventoryNote ||
      'Live room availability is not verified; confirm directly with property or official portal.',
  };
}

export function mergeAccommodationsCatalog(remoteHotels = [], curatedList = CURATED_KATRA_ACCOMMODATIONS) {
  const byKey = new Map();
  const keyFor = (item) =>
    String(item?.property_id || item?.id || item?.name || '')
      .trim()
      .toLowerCase();

  for (const base of curatedList) {
    const k = keyFor(base);
    if (k) byKey.set(k, base);
  }

  if (Array.isArray(remoteHotels) && remoteHotels.length > 0) {
    remoteHotels.forEach((raw, idx) => {
      const normalized = normalizeRemoteHotelRecord(raw, idx);
      if (!normalized) return;
      const pid = String(normalized.property_id || '').trim().toLowerCase();
      const nameKey = String(normalized.name || '').trim().toLowerCase();
      const existing = byKey.get(pid) || byKey.get(nameKey) || {};
      const merged = {
        ...existing,
        ...normalized,
        tariffs: normalized.tariffs?.length ? normalized.tariffs : existing.tariffs || [],
        official_website: normalized.official_website || existing.official_website || null,
        officialLink: normalized.officialLink || existing.officialLink || null,
      };
      byKey.set(pid || nameKey, merged);
    });
  }

  return Array.from(byKey.values());
}

export const CURATED_KATRA_ACCOMMODATIONS = [
  {
    "id": "SMVDSB_NIHARIKA_COMPLEX",
    "property_id": "SMVDSB_NIHARIKA_COMPLEX",
    "name": "Niharika Complex (Yatri Niwas, Shakti Bhawan & Ashirwad)",
    "type": "Shrine Board",
    "category": "Dharamshala",
    "operator_type": "SMVDSB",
    "property_type": "SHRINE_BOARD_DHARAMSHALA",
    "location": "Near Main Bus Stand",
    "address": "Shakti Bhawan, Niharika Complex, Near Main Bus Stand, Katra, Reasi District, Jammu and Kashmir - 182301",
    "landmark": "Near Main Bus Stand",
    "distance": "Near Main Bus Stand · ~1.8 km to Banganga",
    "distance_to_banganga_km": 1.8,
    "tariff": "₹150 - ₹2,500 / night",
    "price_per_night": 150.0,
    "pricePerNight": 150,
    "rooms_available": null,
    "availability_status": "NOT_CHECKED",
    "phone": "01991-234053",
    "email": "dm_enquiry@maavaishnodevi.net",
    "official_website": "https://www.maavaishnodevi.org/rented-accommodation.aspx",
    "officialLink": "https://www.maavaishnodevi.org/rented-accommodation.aspx",
    "booking_channel": "SMVDSB_ONLINE_AND_COUNTER",
    "source_provenance": "SMVDSB_OFFICIAL_PORTAL",
    "source_urls": [
      "https://www.maavaishnodevi.org/rented-accommodation.aspx",
      "https://online.maavaishnodevi.org/"
    ],
    "last_verified_at": "2026-11-07T13:50:00+05:30",
    "tariffs": [
      {
        "room_category": "Non-AC Dormitory Bed",
        "occupancy_pax": 1,
        "tariff_min_inr": 150.0,
        "tariff_max_inr": 150.0,
        "currency": "INR",
        "tax_status": "SUBSIDIZED_TAX_EXEMPT",
        "cancellation_policy": "NON_REFUNDABLE",
        "tariff_classification": "OFFICIAL_PUBLISHED_TARIFF",
        "source_url": "https://www.maavaishnodevi.org/rented-accommodation.aspx",
        "retrieval_timestamp": "2026-11-07T13:50:00+05:30",
        "validity_notes": "Statutory subsidized pilgrim rate schedule"
      },
      {
        "room_category": "Standard Non-AC Room",
        "occupancy_pax": 2,
        "tariff_min_inr": 800.0,
        "tariff_max_inr": 1200.0,
        "currency": "INR",
        "tax_status": "SUBSIDIZED_TAX_EXEMPT",
        "cancellation_policy": "REFUNDABLE_AS_PER_SMVDSB_RULES",
        "tariff_classification": "OFFICIAL_PUBLISHED_TARIFF",
        "source_url": "https://www.maavaishnodevi.org/rented-accommodation.aspx",
        "retrieval_timestamp": "2026-11-07T13:50:00+05:30",
        "validity_notes": "Subsidized room schedule"
      },
      {
        "room_category": "AC Double Room / Suite",
        "occupancy_pax": 2,
        "tariff_min_inr": 1500.0,
        "tariff_max_inr": 2500.0,
        "currency": "INR",
        "tax_status": "GST_APPLICABLE",
        "cancellation_policy": "REFUNDABLE_AS_PER_SMVDSB_RULES",
        "tariff_classification": "OFFICIAL_PUBLISHED_TARIFF",
        "source_url": "https://www.maavaishnodevi.org/rented-accommodation.aspx",
        "retrieval_timestamp": "2026-11-07T13:50:00+05:30",
        "validity_notes": "Subsidized suite schedule"
      }
    ],
    "tariff_disclaimer": "Official SMVDSB Subsidized Tariff Schedule — confirm live allotment at maavaishnodevi.org.",
    "inventoryNote": "Official SMVDSB Subsidized Tariff Schedule — confirm live allotment at maavaishnodevi.org.",
    "image_gallery": [],
    "image_url": null
  },
  {
    "id": "SMVDSB_TRIKUTA_BHAWAN",
    "property_id": "SMVDSB_TRIKUTA_BHAWAN",
    "name": "Trikuta Bhawan",
    "type": "Shrine Board",
    "category": "Dharamshala",
    "operator_type": "SMVDSB",
    "property_type": "SHRINE_BOARD_DHARAMSHALA",
    "location": "Near Yatra Registration Counter II (YRC-II)",
    "address": "Near Yatra Registration Counter II (YRC-II), New Bus Stand Area, Katra, Reasi District, Jammu and Kashmir - 182301",
    "landmark": "Near Yatra Registration Counter II (YRC-II)",
    "distance": "Near Yatra Registration Counter II (YRC-II) · ~2.1 km to Banganga",
    "distance_to_banganga_km": 2.1,
    "tariff": "₹150 / night",
    "price_per_night": 150.0,
    "pricePerNight": 150,
    "rooms_available": null,
    "availability_status": "NOT_CHECKED",
    "phone": "01991-234053",
    "email": "dm_enquiry@maavaishnodevi.net",
    "official_website": "https://www.maavaishnodevi.org/rented-accommodation.aspx",
    "officialLink": "https://www.maavaishnodevi.org/rented-accommodation.aspx",
    "booking_channel": "SMVDSB_COUNTER_AND_ONLINE",
    "source_provenance": "SMVDSB_OFFICIAL_PORTAL",
    "source_urls": [
      "https://www.maavaishnodevi.org/rented-accommodation.aspx"
    ],
    "last_verified_at": "2026-11-07T13:50:00+05:30",
    "tariffs": [
      {
        "room_category": "Dormitory Bed",
        "occupancy_pax": 1,
        "tariff_min_inr": 150.0,
        "tariff_max_inr": 150.0,
        "currency": "INR",
        "tax_status": "SUBSIDIZED_TAX_EXEMPT",
        "cancellation_policy": "NON_REFUNDABLE",
        "tariff_classification": "OFFICIAL_PUBLISHED_TARIFF",
        "source_url": "https://www.maavaishnodevi.org/rented-accommodation.aspx",
        "retrieval_timestamp": "2026-11-07T13:50:00+05:30",
        "validity_notes": "On-spot counter token allotment"
      }
    ],
    "tariff_disclaimer": "Official SMVDSB Subsidized Tariff Schedule — confirm live allotment at maavaishnodevi.org.",
    "inventoryNote": "Official SMVDSB Subsidized Tariff Schedule — confirm live allotment at maavaishnodevi.org.",
    "image_gallery": [],
    "image_url": null
  },
  {
    "id": "SMVDSB_ARDHKUWARI_COMPLEX",
    "property_id": "SMVDSB_ARDHKUWARI_COMPLEX",
    "name": "Ardhkuwari Complex (Shailputri Bhawan & Rest Halls)",
    "type": "Shrine Board",
    "category": "Dharamshala",
    "operator_type": "SMVDSB",
    "property_type": "SHRINE_BOARD_DHARAMSHALA",
    "location": "Ardhkuwari Temple Complex (6 km mark)",
    "address": "Midway Temple Complex (6 km mark), Trikuta Hills, Katra, Jammu and Kashmir - 182301",
    "landmark": "Ardhkuwari Temple Complex (6 km mark)",
    "distance": "Ardhkuwari Temple Complex (6 km mark) · ~4.5 km to Banganga",
    "distance_to_banganga_km": 4.5,
    "tariff": "₹150 / night",
    "price_per_night": 150.0,
    "pricePerNight": 150,
    "rooms_available": null,
    "availability_status": "NOT_CHECKED",
    "phone": "01991-234053",
    "email": "dm_enquiry@maavaishnodevi.net",
    "official_website": "https://www.maavaishnodevi.org/rented-accommodation.aspx",
    "officialLink": "https://www.maavaishnodevi.org/rented-accommodation.aspx",
    "booking_channel": "SMVDSB_COUNTER_AND_ONLINE",
    "source_provenance": "SMVDSB_OFFICIAL_PORTAL",
    "source_urls": [
      "https://www.maavaishnodevi.org/rented-accommodation.aspx"
    ],
    "last_verified_at": "2026-11-07T13:50:00+05:30",
    "tariffs": [
      {
        "room_category": "Mid-Trek Dormitory Bed",
        "occupancy_pax": 1,
        "tariff_min_inr": 150.0,
        "tariff_max_inr": 150.0,
        "currency": "INR",
        "tax_status": "SUBSIDIZED_TAX_EXEMPT",
        "cancellation_policy": "NON_REFUNDABLE",
        "tariff_classification": "OFFICIAL_PUBLISHED_TARIFF",
        "source_url": "https://www.maavaishnodevi.org/rented-accommodation.aspx",
        "retrieval_timestamp": "2026-11-07T13:50:00+05:30",
        "validity_notes": "Mid-trek yatra rest allotment"
      }
    ],
    "tariff_disclaimer": "Official SMVDSB Subsidized Tariff Schedule — confirm live allotment at maavaishnodevi.org.",
    "inventoryNote": "Official SMVDSB Subsidized Tariff Schedule — confirm live allotment at maavaishnodevi.org.",
    "image_gallery": [],
    "image_url": null
  },
  {
    "id": "SMVDSB_MAIN_BHAWAN_COMPLEX",
    "property_id": "SMVDSB_MAIN_BHAWAN_COMPLEX",
    "name": "Main Bhawan Complex (Manokamana, Vaishnavi & Gauri Bhawans)",
    "type": "Shrine Board",
    "category": "Dharamshala",
    "operator_type": "SMVDSB",
    "property_type": "SHRINE_BOARD_DHARAMSHALA",
    "location": "Holy Bhawan Shrine Area (13 km peak)",
    "address": "Holy Bhawan Shrine Area (13 km mountain peak), Trikuta Hills, Katra, Jammu and Kashmir - 182301",
    "landmark": "Holy Bhawan Shrine Area (13 km peak)",
    "distance": "Holy Bhawan Shrine Area (13 km peak) · ~13.0 km to Banganga",
    "distance_to_banganga_km": 13.0,
    "tariff": "₹150 - ₹2,500 / night",
    "price_per_night": 150.0,
    "pricePerNight": 150,
    "rooms_available": null,
    "availability_status": "NOT_CHECKED",
    "phone": "01991-234053",
    "email": "dm_enquiry@maavaishnodevi.net",
    "official_website": "https://www.maavaishnodevi.org/rented-accommodation.aspx",
    "officialLink": "https://www.maavaishnodevi.org/rented-accommodation.aspx",
    "booking_channel": "SMVDSB_ONLINE_AND_COUNTER",
    "source_provenance": "SMVDSB_OFFICIAL_PORTAL",
    "source_urls": [
      "https://www.maavaishnodevi.org/rented-accommodation.aspx",
      "https://online.maavaishnodevi.org/"
    ],
    "last_verified_at": "2026-11-07T13:50:00+05:30",
    "tariffs": [
      {
        "room_category": "Bhawan Dormitory Bed",
        "occupancy_pax": 1,
        "tariff_min_inr": 150.0,
        "tariff_max_inr": 150.0,
        "currency": "INR",
        "tax_status": "SUBSIDIZED_TAX_EXEMPT",
        "cancellation_policy": "NON_REFUNDABLE",
        "tariff_classification": "OFFICIAL_PUBLISHED_TARIFF",
        "source_url": "https://www.maavaishnodevi.org/rented-accommodation.aspx",
        "retrieval_timestamp": "2026-11-07T13:50:00+05:30",
        "validity_notes": "Holy Cave accommodation"
      },
      {
        "room_category": "Bhawan 2-Bed / 4-Bed Room",
        "occupancy_pax": 2,
        "tariff_min_inr": 900.0,
        "tariff_max_inr": 2500.0,
        "currency": "INR",
        "tax_status": "SUBSIDIZED_TAX_EXEMPT",
        "cancellation_policy": "REFUNDABLE_AS_PER_SMVDSB_RULES",
        "tariff_classification": "OFFICIAL_PUBLISHED_TARIFF",
        "source_url": "https://www.maavaishnodevi.org/rented-accommodation.aspx",
        "retrieval_timestamp": "2026-11-07T13:50:00+05:30",
        "validity_notes": "Advance online booking 60 days prior"
      }
    ],
    "tariff_disclaimer": "Official SMVDSB Subsidized Tariff Schedule — confirm live allotment at maavaishnodevi.org.",
    "inventoryNote": "Official SMVDSB Subsidized Tariff Schedule — confirm live allotment at maavaishnodevi.org.",
    "image_gallery": [],
    "image_url": null
  },
  {
    "id": "HTL_VIVANTA_KATRA",
    "property_id": "HTL_VIVANTA_KATRA",
    "name": "Vivanta Katra, Vaishno Devi",
    "type": "Luxury / Star",
    "category": "Premium",
    "operator_type": "IHCL_TAJ",
    "property_type": "COMMERCIAL_CHAIN",
    "location": "Jammu-Katra Highway",
    "address": "Jammu-Katra Highway, Katra, Vaishno Devi, Reasi District, Jammu and Kashmir - 182301",
    "landmark": "Jammu-Katra Highway",
    "distance": "Jammu-Katra Highway · ~3.5 km to Banganga",
    "distance_to_banganga_km": 3.5,
    "tariff": "₹6,000 - ₹16,000 / night",
    "price_per_night": 6000.0,
    "pricePerNight": 6000,
    "rooms_available": null,
    "availability_status": "NOT_CHECKED",
    "phone": "+91 1991 350200",
    "email": "bookvivanta.katra@tajhotels.com",
    "official_website": "https://www.vivantahotels.com/en-in/hotels/vivanta-katra/",
    "officialLink": "https://www.vivantahotels.com/en-in/hotels/vivanta-katra/",
    "booking_channel": "DIRECT_WEB_AND_PHONE",
    "source_provenance": "IHCL_CORPORATE_PORTAL",
    "source_urls": [
      "https://www.vivantahotels.com/en-in/hotels/vivanta-katra/",
      "https://www.tajhotels.com/en-in/vivanta/hotels/vivanta-katra-vaishno-devi/"
    ],
    "last_verified_at": "2026-11-07T13:50:00+05:30",
    "tariffs": [
      {
        "room_category": "Superior Room",
        "occupancy_pax": 2,
        "tariff_min_inr": 6000.0,
        "tariff_max_inr": 16000.0,
        "currency": "INR",
        "tax_status": "GST_18_PERCENT_ADDITIONAL",
        "cancellation_policy": "REFUNDABLE_48_HRS_PRIOR",
        "tariff_classification": "SECONDARY_DIRECTORY_ESTIMATE",
        "source_url": "https://www.vivantahotels.com/en-in/hotels/vivanta-katra/",
        "retrieval_timestamp": "2026-11-07T13:50:00+05:30",
        "validity_notes": "Seasonal commercial rate bracket"
      }
    ],
    "tariff_disclaimer": "Published Indicative Rate — live room availability is NOT_CHECKED; confirm directly with property.",
    "inventoryNote": "Published Indicative Rate — live room availability is NOT_CHECKED; confirm directly with property.",
    "image_gallery": [],
    "image_url": null
  },
  {
    "id": "HTL_WELCOMHOTEL_KATRA",
    "property_id": "HTL_WELCOMHOTEL_KATRA",
    "name": "Welcomhotel by ITC Hotels, Katra",
    "type": "Luxury / Star",
    "category": "Premium",
    "operator_type": "ITC_HOTELS",
    "property_type": "COMMERCIAL_CHAIN",
    "location": "SMVD Chowk",
    "address": "9, Shrine View, SMVD Chowk, Katra, Reasi District, Jammu and Kashmir - 182301",
    "landmark": "SMVD Chowk",
    "distance": "SMVD Chowk · ~2.5 km to Banganga",
    "distance_to_banganga_km": 2.5,
    "tariff": "₹6,500 - ₹18,000 / night",
    "price_per_night": 6500.0,
    "pricePerNight": 6500,
    "rooms_available": null,
    "availability_status": "NOT_CHECKED",
    "phone": "+91 1991 351 000",
    "email": "reservations@itchotels.com",
    "official_website": "https://www.itchotels.com/in/en/welcomhotelkatra",
    "officialLink": "https://www.itchotels.com/in/en/welcomhotelkatra",
    "booking_channel": "DIRECT_WEB_AND_PHONE",
    "source_provenance": "ITC_HOTELS_PORTAL",
    "source_urls": [
      "https://www.itchotels.com/in/en/welcomhotelkatra"
    ],
    "last_verified_at": "2026-11-07T13:50:00+05:30",
    "tariffs": [
      {
        "room_category": "Deluxe Room",
        "occupancy_pax": 2,
        "tariff_min_inr": 6500.0,
        "tariff_max_inr": 18000.0,
        "currency": "INR",
        "tax_status": "GST_18_PERCENT_ADDITIONAL",
        "cancellation_policy": "REFUNDABLE_AS_PER_POLICY",
        "tariff_classification": "SECONDARY_DIRECTORY_ESTIMATE",
        "source_url": "https://www.itchotels.com/in/en/welcomhotelkatra",
        "retrieval_timestamp": "2026-11-07T13:50:00+05:30",
        "validity_notes": "Seasonal corporate rate bracket"
      }
    ],
    "tariff_disclaimer": "Published Indicative Rate — live room availability is NOT_CHECKED; confirm directly with property.",
    "inventoryNote": "Published Indicative Rate — live room availability is NOT_CHECKED; confirm directly with property.",
    "image_gallery": [],
    "image_url": null
  },
  {
    "id": "HTL_LEMON_TREE_KATRA",
    "property_id": "HTL_LEMON_TREE_KATRA",
    "name": "Lemon Tree Hotel, Katra",
    "type": "Mid-Range",
    "category": "Mid-Range",
    "operator_type": "LEMON_TREE_HOTELS",
    "property_type": "COMMERCIAL_CHAIN",
    "location": "Near Railway Station",
    "address": "Near Railway Station, Katra, Jammu & Kashmir - 182301",
    "landmark": "Near Railway Station",
    "distance": "Near Railway Station · ~2.8 km to Banganga",
    "distance_to_banganga_km": 2.8,
    "tariff": "₹3,200 - ₹7,500 / night",
    "price_per_night": 3200.0,
    "pricePerNight": 3200,
    "rooms_available": null,
    "availability_status": "NOT_CHECKED",
    "phone": "+91 7298524450",
    "email": "hi.kt@lemontreehotels.com",
    "official_website": "https://www.lemontreehotels.com/jammu/katra/hotel-lemon-tree-katra",
    "officialLink": "https://www.lemontreehotels.com/jammu/katra/hotel-lemon-tree-katra",
    "booking_channel": "DIRECT_WEB_AND_PHONE",
    "source_provenance": "LEMON_TREE_PORTAL",
    "source_urls": [
      "https://www.lemontreehotels.com/jammu/katra/hotel-lemon-tree-katra"
    ],
    "last_verified_at": "2026-11-07T13:50:00+05:30",
    "tariffs": [
      {
        "room_category": "Superior Room",
        "occupancy_pax": 2,
        "tariff_min_inr": 3200.0,
        "tariff_max_inr": 7500.0,
        "currency": "INR",
        "tax_status": "GST_12_PERCENT_ADDITIONAL",
        "cancellation_policy": "FLEXIBLE_OR_NON_REFUNDABLE",
        "tariff_classification": "SECONDARY_DIRECTORY_ESTIMATE",
        "source_url": "https://www.lemontreehotels.com/jammu/katra/hotel-lemon-tree-katra",
        "retrieval_timestamp": "2026-11-07T13:50:00+05:30",
        "validity_notes": "Corporate rate bracket"
      }
    ],
    "tariff_disclaimer": "Published Indicative Rate — live room availability is NOT_CHECKED; confirm directly with property.",
    "inventoryNote": "Published Indicative Rate — live room availability is NOT_CHECKED; confirm directly with property.",
    "image_gallery": [],
    "image_url": null
  },
  {
    "id": "HTL_RAMADA_WYNDHAM_KATRA",
    "property_id": "HTL_RAMADA_WYNDHAM_KATRA",
    "name": "Ramada by Wyndham Katra Station Road",
    "type": "Mid-Range",
    "category": "Mid-Range",
    "operator_type": "WYNDHAM_HOTELS",
    "property_type": "COMMERCIAL_CHAIN",
    "location": "Station Road",
    "address": "Station Road, Katra, Reasi District, Jammu & Kashmir - 182301",
    "landmark": "Station Road",
    "distance": "Station Road · ~2.9 km to Banganga",
    "distance_to_banganga_km": 2.9,
    "tariff": "₹3,500 - ₹7,500 / night",
    "price_per_night": 3500.0,
    "pricePerNight": 3500,
    "rooms_available": null,
    "availability_status": "NOT_CHECKED",
    "phone": "+91 1991 350 300",
    "email": "reservations@ramadakatra.com",
    "official_website": "https://www.wyndhamhotels.com/ramada/katra-india/ramada-by-wyndham-katra-station-road/overview",
    "officialLink": "https://www.wyndhamhotels.com/ramada/katra-india/ramada-by-wyndham-katra-station-road/overview",
    "booking_channel": "DIRECT_WEB_AND_PHONE",
    "source_provenance": "WYNDHAM_HOTELS_PORTAL",
    "source_urls": [
      "https://www.wyndhamhotels.com/ramada/katra-india/ramada-by-wyndham-katra-station-road/overview",
      "https://www.ramadakatra.com"
    ],
    "last_verified_at": "2026-11-07T13:50:00+05:30",
    "tariffs": [
      {
        "room_category": "Deluxe Room",
        "occupancy_pax": 2,
        "tariff_min_inr": 3500.0,
        "tariff_max_inr": 7500.0,
        "currency": "INR",
        "tax_status": "GST_12_PERCENT_ADDITIONAL",
        "cancellation_policy": "WYNDHAM_POLICY",
        "tariff_classification": "SECONDARY_DIRECTORY_ESTIMATE",
        "source_url": "https://www.wyndhamhotels.com/ramada/katra-india/ramada-by-wyndham-katra-station-road/overview",
        "retrieval_timestamp": "2026-11-07T13:50:00+05:30",
        "validity_notes": "Wyndham brand rate bracket"
      }
    ],
    "tariff_disclaimer": "Published Indicative Rate — live room availability is NOT_CHECKED; confirm directly with property.",
    "inventoryNote": "Published Indicative Rate — live room availability is NOT_CHECKED; confirm directly with property.",
    "image_gallery": [],
    "image_url": null
  },
  {
    "id": "HTL_SAROVAR_PORTICO_KATRA",
    "property_id": "HTL_SAROVAR_PORTICO_KATRA",
    "name": "The Vaishnodevi Sarovar Portico, Katra",
    "type": "Mid-Range",
    "category": "Mid-Range",
    "operator_type": "SAROVAR_HOTELS",
    "property_type": "COMMERCIAL_CHAIN",
    "location": "Jammu Road",
    "address": "Jammu Road, Vaishno Devi Hills, Katra, Jammu and Kashmir - 182301",
    "landmark": "Jammu Road",
    "distance": "Jammu Road · ~3.0 km to Banganga",
    "distance_to_banganga_km": 3.0,
    "tariff": "₹3,500 - ₹8,000 / night",
    "price_per_night": 3500.0,
    "pricePerNight": 3500,
    "rooms_available": null,
    "availability_status": "NOT_CHECKED",
    "phone": "+91 1991-233301",
    "email": "tvspk@sarovarhotels.com",
    "official_website": "https://www.sarovarhotels.com/vaishnodevi-portico-katra/",
    "officialLink": "https://www.sarovarhotels.com/vaishnodevi-portico-katra/",
    "booking_channel": "DIRECT_WEB_AND_PHONE",
    "source_provenance": "SAROVAR_HOTELS_PORTAL",
    "source_urls": [
      "https://www.sarovarhotels.com/vaishnodevi-portico-katra/"
    ],
    "last_verified_at": "2026-11-07T13:50:00+05:30",
    "tariffs": [
      {
        "room_category": "Superior Room",
        "occupancy_pax": 2,
        "tariff_min_inr": 3500.0,
        "tariff_max_inr": 8000.0,
        "currency": "INR",
        "tax_status": "GST_12_PERCENT_ADDITIONAL",
        "cancellation_policy": "SAROVAR_POLICY",
        "tariff_classification": "SECONDARY_DIRECTORY_ESTIMATE",
        "source_url": "https://www.sarovarhotels.com/vaishnodevi-portico-katra/",
        "retrieval_timestamp": "2026-11-07T13:50:00+05:30",
        "validity_notes": "Sarovar Hotels brand rate bracket"
      }
    ],
    "tariff_disclaimer": "Published Indicative Rate — live room availability is NOT_CHECKED; confirm directly with property.",
    "inventoryNote": "Published Indicative Rate — live room availability is NOT_CHECKED; confirm directly with property.",
    "image_gallery": [],
    "image_url": null
  },
  {
    "id": "HTL_WHITE_HOTEL_KATRA",
    "property_id": "HTL_WHITE_HOTEL_KATRA",
    "name": "The White Hotel, Katra",
    "type": "Mid-Range",
    "category": "Mid-Range",
    "operator_type": "INDEPENDENT",
    "property_type": "COMMERCIAL_PREMIUM_INDEPENDENT",
    "location": "Off Katra-Reasi Road",
    "address": "Off Katra-Reasi Road, Distt. Reasi, Katra, Jammu and Kashmir - 182301",
    "landmark": "Off Katra-Reasi Road",
    "distance": "Off Katra-Reasi Road · ~2.2 km to Banganga",
    "distance_to_banganga_km": 2.2,
    "tariff": "₹4,200 - ₹10,500 / night",
    "price_per_night": 4200.0,
    "pricePerNight": 4200,
    "rooms_available": null,
    "availability_status": "NOT_CHECKED",
    "phone": "+91 1991 350100",
    "email": "resv@whitehotels.in",
    "official_website": "https://www.whitehotel.in",
    "officialLink": "https://www.whitehotel.in",
    "booking_channel": "DIRECT_WEB_AND_PHONE",
    "source_provenance": "INDEPENDENT_HOTEL_PORTAL",
    "source_urls": [
      "https://www.whitehotel.in",
      "https://www.whitehotels.in"
    ],
    "last_verified_at": "2026-11-07T13:50:00+05:30",
    "tariffs": [
      {
        "room_category": "Deluxe Valley View Room",
        "occupancy_pax": 2,
        "tariff_min_inr": 4200.0,
        "tariff_max_inr": 10500.0,
        "currency": "INR",
        "tax_status": "GST_18_PERCENT_ADDITIONAL",
        "cancellation_policy": "PROPERTY_POLICY",
        "tariff_classification": "PROPERTY_CONFIRMED_INDICATIVE_RATE",
        "source_url": "https://www.whitehotel.in",
        "retrieval_timestamp": "2026-11-07T13:50:00+05:30",
        "validity_notes": "Published rack rate overview"
      }
    ],
    "tariff_disclaimer": "Published Indicative Rate — live room availability is NOT_CHECKED; confirm directly with property.",
    "inventoryNote": "Published Indicative Rate — live room availability is NOT_CHECKED; confirm directly with property.",
    "image_gallery": [],
    "image_url": null
  },
  {
    "id": "HTL_ASIA_VAISHNODEVI_KATRA",
    "property_id": "HTL_ASIA_VAISHNODEVI_KATRA",
    "name": "Hotel Asia Vaishno Devi",
    "type": "Mid-Range",
    "category": "Mid-Range",
    "operator_type": "INDEPENDENT",
    "property_type": "COMMERCIAL_MIDRANGE_INDEPENDENT",
    "location": "Jammu Road",
    "address": "Jammu Road, Katra, Jammu and Kashmir - 182301",
    "landmark": "Jammu Road",
    "distance": "Jammu Road · ~2.7 km to Banganga",
    "distance_to_banganga_km": 2.7,
    "tariff": "₹2,200 - ₹5,000 / night",
    "price_per_night": 2200.0,
    "pricePerNight": 2200,
    "rooms_available": null,
    "availability_status": "NOT_CHECKED",
    "phone": "+91 9070433364",
    "email": "hotelasiakatra@gmail.com",
    "official_website": "https://www.hotelasiavaishnodevi.in",
    "officialLink": "https://www.hotelasiavaishnodevi.in",
    "booking_channel": "DIRECT_WEB_AND_PHONE",
    "source_provenance": "INDEPENDENT_HOTEL_PORTAL",
    "source_urls": [
      "https://www.hotelasiavaishnodevi.in"
    ],
    "last_verified_at": "2026-11-07T13:50:00+05:30",
    "tariffs": [
      {
        "room_category": "AC Deluxe Room",
        "occupancy_pax": 2,
        "tariff_min_inr": 2200.0,
        "tariff_max_inr": 5000.0,
        "currency": "INR",
        "tax_status": "GST_12_PERCENT_ADDITIONAL",
        "cancellation_policy": "PROPERTY_POLICY",
        "tariff_classification": "PROPERTY_CONFIRMED_INDICATIVE_RATE",
        "source_url": "https://www.hotelasiavaishnodevi.in",
        "retrieval_timestamp": "2026-11-07T13:50:00+05:30",
        "validity_notes": "Published seasonal tariff card"
      }
    ],
    "tariff_disclaimer": "Published Indicative Rate — live room availability is NOT_CHECKED; confirm directly with property.",
    "inventoryNote": "Published Indicative Rate — live room availability is NOT_CHECKED; confirm directly with property.",
    "image_gallery": [],
    "image_url": null
  },
  {
    "id": "HTL_SUBASH_INTERNATIONAL_KATRA",
    "property_id": "HTL_SUBASH_INTERNATIONAL_KATRA",
    "name": "Hotel Subash International",
    "type": "Budget",
    "category": "Budget",
    "operator_type": "INDEPENDENT",
    "property_type": "COMMERCIAL_BUDGET_INDEPENDENT",
    "location": "Banganga Road, Main Bazaar",
    "address": "Banganga Road, Main Bazaar, Katra, Jammu & Kashmir - 182301",
    "landmark": "Banganga Road, Main Bazaar",
    "distance": "Banganga Road, Main Bazaar · ~1.2 km to Banganga",
    "distance_to_banganga_km": 1.2,
    "tariff": "₹1,200 - ₹2,800 / night",
    "price_per_night": 1200.0,
    "pricePerNight": 1200,
    "rooms_available": null,
    "availability_status": "NOT_CHECKED",
    "phone": "01991-232100",
    "email": "info@hotelsubashinternational.com",
    "official_website": "https://www.hotelsubashinternational.com",
    "officialLink": "https://www.hotelsubashinternational.com",
    "booking_channel": "DIRECT_WEB_AND_PHONE",
    "source_provenance": "INDEPENDENT_HOTEL_PORTAL",
    "source_urls": [
      "https://www.hotelsubashinternational.com"
    ],
    "last_verified_at": "2026-11-07T13:50:00+05:30",
    "tariffs": [
      {
        "room_category": "AC Double Room",
        "occupancy_pax": 2,
        "tariff_min_inr": 1200.0,
        "tariff_max_inr": 2800.0,
        "currency": "INR",
        "tax_status": "GST_12_PERCENT_ADDITIONAL",
        "cancellation_policy": "PROPERTY_POLICY",
        "tariff_classification": "PROPERTY_CONFIRMED_INDICATIVE_RATE",
        "source_url": "https://www.hotelsubashinternational.com",
        "retrieval_timestamp": "2026-11-07T13:50:00+05:30",
        "validity_notes": "Published room rate card"
      }
    ],
    "tariff_disclaimer": "Published Indicative Rate — live room availability is NOT_CHECKED; confirm directly with property.",
    "inventoryNote": "Published Indicative Rate — live room availability is NOT_CHECKED; confirm directly with property.",
    "image_gallery": [],
    "image_url": null
  },
  {
    "id": "HTL_SHREE_HARI_NIWAS_KATRA",
    "property_id": "HTL_SHREE_HARI_NIWAS_KATRA",
    "name": "Hotel Shree Hari Niwas",
    "type": "Budget",
    "category": "Budget",
    "operator_type": "INDEPENDENT",
    "property_type": "COMMERCIAL_BUDGET_INDEPENDENT",
    "location": "Opposite ICICI Bank, Jammu Road",
    "address": "Opposite ICICI Bank, Jammu Road, Katra, Jammu and Kashmir - 182301",
    "landmark": "Opposite ICICI Bank, Jammu Road",
    "distance": "Opposite ICICI Bank, Jammu Road · ~2.5 km to Banganga",
    "distance_to_banganga_km": 2.5,
    "tariff": "₹1,200 - ₹2,400 / night",
    "price_per_night": 1200.0,
    "pricePerNight": 1200,
    "rooms_available": null,
    "availability_status": "NOT_CHECKED",
    "phone": "+91 1991-233601",
    "email": "info@shreeharihotels.com",
    "official_website": "https://www.shreeharihotels.com",
    "officialLink": "https://www.shreeharihotels.com",
    "booking_channel": "DIRECT_WEB_AND_PHONE",
    "source_provenance": "INDEPENDENT_HOTEL_PORTAL",
    "source_urls": [
      "https://www.shreeharihotels.com"
    ],
    "last_verified_at": "2026-11-07T13:50:00+05:30",
    "tariffs": [
      {
        "room_category": "Standard AC Room",
        "occupancy_pax": 2,
        "tariff_min_inr": 1200.0,
        "tariff_max_inr": 2400.0,
        "currency": "INR",
        "tax_status": "GST_12_PERCENT_ADDITIONAL",
        "cancellation_policy": "PROPERTY_POLICY",
        "tariff_classification": "PROPERTY_CONFIRMED_INDICATIVE_RATE",
        "source_url": "https://www.shreeharihotels.com",
        "retrieval_timestamp": "2026-11-07T13:50:00+05:30",
        "validity_notes": "Published tariff card"
      }
    ],
    "tariff_disclaimer": "Published Indicative Rate — live room availability is NOT_CHECKED; confirm directly with property.",
    "inventoryNote": "Published Indicative Rate — live room availability is NOT_CHECKED; confirm directly with property.",
    "image_gallery": [],
    "image_url": null
  },
  {
    "id": "HTL_ZONE_CONNECT_KATRA",
    "property_id": "HTL_ZONE_CONNECT_KATRA",
    "name": "Zone Connect by The Park, Katra (formerly Rama Trident)",
    "type": "Mid-Range",
    "category": "Mid-Range",
    "operator_type": "THE_PARK_HOTELS",
    "property_type": "COMMERCIAL_CHAIN",
    "location": "Railway Road, Near Ambika Chowk",
    "address": "Railway Road, Near Ambika Chowk, Katra, Jammu and Kashmir - 182301",
    "landmark": "Railway Road, Near Ambika Chowk",
    "distance": "Railway Road, Near Ambika Chowk · ~2.4 km to Banganga",
    "distance_to_banganga_km": 2.4,
    "tariff": "₹2,800 - ₹6,000 / night",
    "price_per_night": 2800.0,
    "pricePerNight": 2800,
    "rooms_available": null,
    "availability_status": "NOT_CHECKED",
    "phone": null,
    "email": null,
    "official_website": "https://www.zonebythepark.com",
    "officialLink": "https://www.zonebythepark.com",
    "booking_channel": "DIRECT_WEB",
    "source_provenance": "CHAIN_SECONDARY_PORTAL",
    "source_urls": [
      "https://www.zonebythepark.com"
    ],
    "last_verified_at": "2026-11-07T13:50:00+05:30",
    "tariffs": [
      {
        "room_category": "Standard Room",
        "occupancy_pax": 2,
        "tariff_min_inr": 2800.0,
        "tariff_max_inr": 6000.0,
        "currency": "INR",
        "tax_status": "GST_12_PERCENT_ADDITIONAL",
        "cancellation_policy": null,
        "tariff_classification": "SECONDARY_DIRECTORY_ESTIMATE",
        "source_url": "https://www.zonebythepark.com",
        "retrieval_timestamp": "2026-11-07T13:50:00+05:30",
        "validity_notes": "Estimated bracket following recent brand transition"
      }
    ],
    "tariff_disclaimer": "Published Indicative Rate — live room availability is NOT_CHECKED; confirm directly with property.",
    "inventoryNote": "Published Indicative Rate — live room availability is NOT_CHECKED; confirm directly with property.",
    "image_gallery": [],
    "image_url": null
  },
  {
    "id": "HTL_VAISHNAVI_BUDGET_KATRA",
    "property_id": "HTL_VAISHNAVI_BUDGET_KATRA",
    "name": "Hotel The Vaishnavi",
    "type": "Budget",
    "category": "Budget",
    "operator_type": "INDEPENDENT",
    "property_type": "COMMERCIAL_BUDGET_INDEPENDENT",
    "location": "Near Post Office, Jammu Road",
    "address": "Near Post Office, Jammu Road, Katra, Vaishno Devi, Jammu and Kashmir - 182301",
    "landmark": "Near Post Office, Jammu Road",
    "distance": "Near Post Office, Jammu Road · ~2.6 km to Banganga",
    "distance_to_banganga_km": 2.6,
    "tariff": "₹1,000 - ₹2,200 / night",
    "price_per_night": 1000.0,
    "pricePerNight": 1000,
    "rooms_available": null,
    "availability_status": "NOT_CHECKED",
    "phone": "+91 1991-233499",
    "email": "hotelvaishnavi@gmail.com",
    "official_website": null,
    "officialLink": null,
    "booking_channel": "DIRECT_PHONE_ONLY",
    "source_provenance": "MUNICIPAL_DIRECTORY_SECONDARY",
    "source_urls": [
      "https://jkut.in"
    ],
    "last_verified_at": "2026-11-07T13:50:00+05:30",
    "tariffs": [
      {
        "room_category": "Budget AC / Non-AC Room",
        "occupancy_pax": 2,
        "tariff_min_inr": 1000.0,
        "tariff_max_inr": 2200.0,
        "currency": "INR",
        "tax_status": "GST_INCLUDED_OR_EXEMPT",
        "cancellation_policy": null,
        "tariff_classification": "SECONDARY_DIRECTORY_ESTIMATE",
        "source_url": "https://jkut.in",
        "retrieval_timestamp": "2026-11-07T13:50:00+05:30",
        "validity_notes": "Phone quotation estimate"
      }
    ],
    "tariff_disclaimer": "Published Indicative Rate — live room availability is NOT_CHECKED; confirm directly with property.",
    "inventoryNote": "Published Indicative Rate — live room availability is NOT_CHECKED; confirm directly with property.",
    "image_gallery": [],
    "image_url": null
  }
];

export const WEB_BOOKING_HOTEL_CATEGORIES = ['All', 'Budget', 'Dharamshala', 'Mid-Range', 'Premium'];

export function normalizeBookingHotelCategory(item) {
  if (!item) return 'Budget';
  const raw = String(item.category || '').trim().toLowerCase();
  if (raw) {
    if (raw.includes('dharamshala') || raw.includes('shrine') || raw.includes('smvdsb')) return 'Dharamshala';
    if (raw.includes('premium') || raw.includes('luxury') || raw.includes('deluxe') || raw.includes('heritage')) return 'Premium';
    if (raw.includes('mid-range') || raw.includes('mid range') || raw.includes('midrange') || raw.includes('standard')) return 'Mid-Range';
    if (raw.includes('budget') || raw.includes('economy') || raw.includes('affordable')) return 'Budget';
  }
  const type = String(item.type || '').trim().toLowerCase();
  if (type.includes('shrine') || type.includes('dharamshala') || String(item.operator_type || '').toUpperCase() === 'SMVDSB') {
    return 'Dharamshala';
  }
  if (type.includes('luxury') || type.includes('premium')) return 'Premium';
  if (type.includes('mid')) return 'Mid-Range';
  const price = Number(item.price_per_night ?? item.pricePerNight ?? item.price ?? 0);
  if (price >= 5000) return 'Premium';
  if (price >= 2000) return 'Mid-Range';
  return 'Budget';
}

export function filterBookingHotelsByCategory(hotels = [], category = 'All') {
  const list = Array.isArray(hotels) ? hotels : [];
  const normFilter = String(category || 'All').trim().toLowerCase();
  if (!normFilter || normFilter === 'all') {
    return list;
  }
  return list.filter((h) => normalizeBookingHotelCategory(h).toLowerCase() === normFilter);
}


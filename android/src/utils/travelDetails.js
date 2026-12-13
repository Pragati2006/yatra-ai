/**
 * android/src/utils/travelDetails.js
 *
 * Truthful, crash-safe view models for Hotel, Sightseeing, and Unified Travel Item detail views.
 * Strictly renders only fields actually present in the item or verified catalog;
 * missing optional values are cleanly omitted or marked as unavailable.
 */

import { buildJourneyDetailsViewModel } from './transportCatalog.js';

export function buildHotelDetailsViewModel(hotel) {
  if (!hotel) return null;

  const title = hotel.name || hotel.property_name || 'Pilgrim Accommodation';
  const category = hotel.category || hotel.type || (hotel.operator_type === 'SMVDSB' ? 'Shrine Board' : 'Accommodation');
  const fullAddress = hotel.address || hotel.location || null;
  const landmark = hotel.landmark || null;
  const distance =
    hotel.distance ||
    (hotel.distance_to_banganga_km != null
      ? `~${hotel.distance_to_banganga_km} km from Banganga Trek Starting Gate`
      : null);

  const ratingText =
    typeof hotel.rating === 'number' && hotel.rating > 0
      ? `${hotel.rating} / 5${typeof hotel.reviewCount === 'number' ? ` (${hotel.reviewCount} reviews)` : ''}`
      : null;

  const tariffs = Array.isArray(hotel.tariffs)
    ? hotel.tariffs.map((t) => ({
        roomCategory: t.room_category || 'Room',
        occupancyPax: t.occupancy_pax || null,
        priceRange:
          typeof t.tariff_min_inr === 'number' && typeof t.tariff_max_inr === 'number'
            ? t.tariff_min_inr === t.tariff_max_inr
              ? `₹${Math.round(t.tariff_min_inr)}`
              : `₹${Math.round(t.tariff_min_inr)} - ₹${Math.round(t.tariff_max_inr)}`
            : 'Check property',
        taxStatus: t.tax_status || null,
        cancellationPolicy: t.cancellation_policy || null,
        validityNotes: t.validity_notes || null,
      }))
    : [];

  const roomTypesSummary =
    tariffs.length > 0
      ? tariffs.map((t) => t.roomCategory).join(', ')
      : hotel.roomType || null;

  const basePriceDisplay =
    hotel.tariff ||
    (typeof hotel.pricePerNight === 'number' && hotel.pricePerNight > 0
      ? `₹${hotel.pricePerNight} / night`
      : typeof hotel.price_per_night === 'number' && hotel.price_per_night > 0
        ? `₹${hotel.price_per_night} / night`
        : 'Confirm tariff with property');

  const amenities = Array.isArray(hotel.amenities)
    ? hotel.amenities
    : Array.isArray(hotel.facilities)
      ? hotel.facilities
      : typeof hotel.amenities === 'string' && hotel.amenities.trim()
        ? hotel.amenities.split(',').map((s) => s.trim()).filter(Boolean)
        : [];

  const photos = Array.isArray(hotel.image_gallery)
    ? hotel.image_gallery
    : Array.isArray(hotel.photos)
      ? hotel.photos
      : hotel.image_url
        ? [{ url: hotel.image_url, title }]
        : [];

  const rows = [
    { label: 'Category', value: category },
    ...(fullAddress ? [{ label: 'Address / Location', value: fullAddress }] : []),
    ...(landmark ? [{ label: 'Landmark', value: landmark }] : []),
    ...(distance ? [{ label: 'Distance to Key Points', value: distance }] : []),
    { label: 'Indicative Tariff', value: basePriceDisplay },
    ...(roomTypesSummary ? [{ label: 'Available Room Types', value: roomTypesSummary }] : []),
    ...(ratingText ? [{ label: 'Guest Rating', value: ratingText }] : []),
    ...(hotel.checkInOut || hotel.check_in_out
      ? [{ label: 'Check-In / Check-Out', value: hotel.checkInOut || hotel.check_in_out }]
      : []),
    ...(hotel.phone ? [{ label: 'Contact Phone', value: hotel.phone }] : []),
    ...(hotel.email ? [{ label: 'Contact Email', value: hotel.email }] : []),
    ...(hotel.official_website || hotel.officialLink
      ? [{ label: 'Official Portal / Channel', value: hotel.official_website || hotel.officialLink }]
      : []),
    {
      label: 'Live Room Availability',
      value:
        hotel.rooms_available != null
          ? `${hotel.rooms_available} room(s)`
          : hotel.availability_status === 'NOT_CHECKED'
            ? 'Not Checked (Confirm directly on official portal or desk)'
            : 'Confirm availability with property',
    },
  ];

  return {
    title,
    subtitle: fullAddress || 'Katra, Jammu & Kashmir',
    category,
    ratingText,
    description: hotel.description || null,
    rows,
    tariffs,
    amenities,
    photos,
    disclaimer:
      hotel.inventoryNote ||
      hotel.room_requirement_note ||
      hotel.restrictions ||
      hotel.tariff_disclaimer ||
      'Real-time room inventory is not connected; confirm availability directly on official property channels or maavaishnodevi.org.',
  };
}

export function buildSightseeingDetailsViewModel(place, validPhotos = []) {
  if (!place) return null;

  const title = place.name || 'Pilgrimage / Heritage Site';
  const categoryType = place.category_type || null;
  const isReligious =
    categoryType === 'religious_site' ||
    (!categoryType &&
      ![
        'Nature',
        'Hill station',
        'Hill station / adventure',
        'Kashmir',
        'nature_destination',
        'historical_site',
        'tourist_attraction',
        'trekking_destination',
      ].includes(place.category));

  const category = place.category || (isReligious ? 'Holy Shrine' : 'Tourist Attraction');
  const locationParts = [place.district, place.region, place.state].filter(Boolean);
  const subtitle = locationParts.length > 0 ? locationParts.join(', ') : (place.altitude || 'Jammu & Kashmir');

  const timings = isReligious
    ? place.darshan_timings || place.timings || null
    : place.visiting_hours || (place.visiting_hours_verified ? place.timings : place.timings || null);

  const altitudeText = place.altitude_m ? `~${place.altitude_m} m` : place.altitude || place.elevation || null;
  const gpsText =
    typeof place.latitude === 'number' && typeof place.longitude === 'number'
      ? `${place.latitude.toFixed(4)}° N, ${place.longitude.toFixed(4)}° E`
      : null;

  const rows = [
    ...(locationParts.length > 0 ? [{ label: 'Location', value: locationParts.join(', ') }] : []),
    ...(place.distance ? [{ label: 'Distance / Access', value: place.distance }] : []),
    ...(altitudeText ? [{ label: 'Elevation / Altitude', value: altitudeText }] : []),
    ...(timings ? [{ label: isReligious ? 'Darshan / Visiting Timings' : 'Opening & Visiting Hours', value: timings }] : []),
    ...(place.aarti_timings ? [{ label: 'Aarti Timings', value: place.aarti_timings }] : []),
    ...(place.entry_fee ? [{ label: 'Entry Fee', value: place.entry_fee }] : []),
    ...(place.estimated_duration || place.visit_duration
      ? [{ label: 'Estimated Duration', value: place.estimated_duration || place.visit_duration }]
      : []),
    ...(place.best_time_to_visit ? [{ label: 'Best Time to Visit', value: place.best_time_to_visit }] : []),
    ...(place.accessibility ? [{ label: 'Accessibility', value: place.accessibility }] : []),
    ...(place.seasonal_restrictions ? [{ label: 'Seasonal Advisory', value: place.seasonal_restrictions }] : []),
    ...(place.location_route ? [{ label: 'Route Guide', value: place.location_route }] : []),
    ...(gpsText ? [{ label: 'GPS Coordinates', value: gpsText }] : []),
  ];

  const significanceText = isReligious
    ? place.religious_information || place.historical_background || place.significance || null
    : place.historical_background || place.religious_information || place.significance || null;

  return {
    title,
    subtitle,
    category,
    isReligious,
    description: place.description || null,
    significanceLabel: isReligious ? 'Sacred & Historical Significance' : 'Historical & Cultural Background',
    significanceText,
    rows,
    highlights: Array.isArray(place.highlights) ? place.highlights : [],
    facilities: Array.isArray(place.facilities) ? place.facilities : [],
    nearbyAttractions: Array.isArray(place.nearby_attractions) ? place.nearby_attractions : [],
    tips: place.travel_tips || place.darshanTips || null,
    photos: Array.isArray(validPhotos) ? validPhotos : [],
  };
}

export function buildUnifiedTravelDetails(kind, item, extras = {}) {
  if (!item) return null;
  const k = String(kind || item.mode || '').toLowerCase();
  if (k === 'hotel' || k === 'accommodation') {
    return { kind: 'hotel', ...buildHotelDetailsViewModel(item) };
  }
  if (k === 'sightseeing' || k === 'tourism' || k === 'place') {
    return { kind: 'sightseeing', ...buildSightseeingDetailsViewModel(item, extras.validPhotos) };
  }
  return { kind: k || 'transport', ...buildJourneyDetailsViewModel(item) };
}


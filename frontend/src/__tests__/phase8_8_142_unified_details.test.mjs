import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FRONTEND_SRC = path.resolve(__dirname, '..');

test('Web Unified Details: AccommodationView, HotelCard, TransportView, TransportCard & SightseeingCard expose interactive detail views', () => {
  const accomView = fs.readFileSync(path.join(FRONTEND_SRC, 'components/AccommodationView.jsx'), 'utf8');
  const hotelCard = fs.readFileSync(path.join(FRONTEND_SRC, 'components/HotelCard.jsx'), 'utf8');
  const transportView = fs.readFileSync(path.join(FRONTEND_SRC, 'components/TransportView.jsx'), 'utf8');
  const transportCard = fs.readFileSync(path.join(FRONTEND_SRC, 'components/TransportCard.jsx'), 'utf8');
  const sightseeingCard = fs.readFileSync(path.join(FRONTEND_SRC, 'components/SightseeingCard.jsx'), 'utf8');

  // Hotels
  assert.ok(accomView.includes('hotel-details-modal'));
  assert.ok(accomView.includes('setDetailHotel'));
  assert.ok(hotelCard.includes('detailsOpen'));
  assert.ok(hotelCard.includes('Room Categories'));

  // Transport (Flights, Trains, Buses)
  assert.ok(transportView.includes('transport-details-modal'));
  assert.ok(transportView.includes('setDetailTransport'));
  assert.ok(transportCard.includes('detailsOpen'));
  assert.ok(transportCard.includes('Close transport details'));

  // Sightseeing card surface toggles details cleanly
  assert.ok(sightseeingCard.includes('setShowDetails((prev) => !prev)'));
  assert.ok(sightseeingCard.includes('toggle-details-'));
});


import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ANDROID_SRC = path.resolve(__dirname, '..');

test('Phase 8.8.162 M1/M2/M3/M5 (Android): Progressive disclosure, hotel-only origin allowance, explicit hotel_nights, Step 3 pilgrim verification & dest invalidation', () => {
  const bookingSrc = fs.readFileSync(path.join(ANDROID_SRC, 'screens/BookingScreen.jsx'), 'utf8');

  // M1 progressive disclosure & deferred Step 1 pilgrim cards
  assert.ok(bookingSrc.includes('showAdvancedPreferences'), 'BookingScreen Step 1 must support collapsed Advanced Preferences');
  assert.ok(bookingSrc.includes('showStep1Pilgrims'), 'BookingScreen Step 1 must support deferring devotee roster until Step 3');
  assert.ok(bookingSrc.includes('showStep3PilgrimEditor'), 'BookingScreen Step 3 must provide inline devotee completion before issuing pass');

  // M2 hotel-only origin rule & not_needed badge
  assert.ok(bookingSrc.includes('const needsIntercityOrigin = Boolean(includeTransport && !ownVehicle)'), 'Origin check must allow hotel-only & own-vehicle flows without departure city');
  assert.ok(bookingSrc.includes("origin: 'not_needed'"), 'BookingScreen Step 1 must label origin not_needed when transport excluded and blank');

  // M1 Step 3 strict verification preserves minor guardian rules
  assert.ok(bookingSrc.includes('validateCompletePilgrimsForAuthorization'), 'Step 3 confirmation must validate every devotee name, age, and minor guardian');
  assert.ok(bookingSrc.includes('Under-18 unaccompanied bookings are restricted'), 'Minor guardian restriction must remain enforced');

  // M5 destination change invalidates stale cached hotel/transport/itinerary
  assert.ok(bookingSrc.includes('if (destChanged)'), 'BookingScreen must invalidate old destination selections when destination changes');
});


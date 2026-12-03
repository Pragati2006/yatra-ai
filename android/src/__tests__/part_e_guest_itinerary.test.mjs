import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SRC_DIR = path.resolve(__dirname, '..');

test('Part E Android — API exposes stateless guest endpoints and session-only draft helpers', () => {
  const apiCode = fs.readFileSync(path.join(SRC_DIR, 'services', 'api.js'), 'utf8');
  assert.ok(apiCode.includes('export const generateGuestItinerary'));
  assert.ok(apiCode.includes('/api/itineraries/guest/generate'));
  assert.ok(apiCode.includes('export const previewGuestItineraryEdit'));
  assert.ok(apiCode.includes('/api/itineraries/guest/edit/preview'));
  assert.ok(apiCode.includes('getGuestItinerarySession') && apiCode.includes('setGuestItinerarySession') && apiCode.includes('clearGuestItinerarySession'));
});

test('Part E Android — ItinerariesScreen, ItineraryScreen, and AuthScreen implement guest flow & post-login handoff', () => {
  const listCode = fs.readFileSync(path.join(SRC_DIR, 'screens', 'ItinerariesScreen.jsx'), 'utf8');
  const detailCode = fs.readFileSync(path.join(SRC_DIR, 'screens', 'ItineraryScreen.jsx'), 'utf8');
  const authCode = fs.readFileSync(path.join(SRC_DIR, 'screens', 'AuthScreen.jsx'), 'utf8');

  // Guest generator & active draft access on ItinerariesScreen
  assert.ok(listCode.includes('Guest Itinerary Generator'));
  assert.ok(listCode.includes('Generate Itinerary'));
  assert.ok(listCode.includes('handleOpenGuestDraft'));

  // Guest Smart Edit, Regenerate All, Undo, and Save/Share login gates on ItineraryScreen
  assert.ok(detailCode.includes('GUEST SESSION'));
  assert.ok(detailCode.includes('regenerate_itinerary'));
  assert.ok(detailCode.includes('previewGuestItineraryEdit'));
  assert.ok(detailCode.includes('guestUndoStack'));
  assert.ok(detailCode.includes("returnAction: 'save'") && detailCode.includes("returnAction: 'share'"));
  assert.ok(detailCode.includes('completedAuthAction'));

  // AuthScreen returns completedAuthAction cleanly without discarding on back/cancel
  assert.ok(authCode.includes('completedAuthAction'));
});


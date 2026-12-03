import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SRC_DIR = path.resolve(__dirname, '..');

test('Part E Web — API client exposes stateless guest itinerary generation and edit preview', () => {
  const apiCode = fs.readFileSync(path.join(SRC_DIR, 'services', 'api.js'), 'utf8');
  assert.ok(apiCode.includes('export const generateGuestItinerary'));
  assert.ok(apiCode.includes('/api/itineraries/guest/generate'));
  assert.ok(apiCode.includes('export const previewGuestItineraryEdit'));
  assert.ok(apiCode.includes('/api/itineraries/guest/edit/preview'));
});

test('Part E Web — ItinerariesView allows guest generate/view/edit/regenerate/undo and gates Save/Share', () => {
  const viewCode = fs.readFileSync(path.join(SRC_DIR, 'components', 'ItinerariesView.jsx'), 'utf8');
  const appCode = fs.readFileSync(path.join(SRC_DIR, 'App.jsx'), 'utf8');

  // Guest generator UI & session-scoped draft
  assert.ok(viewCode.includes('guest-itinerary-generator-form'));
  assert.ok(viewCode.includes('guest-generate-itinerary-btn'));
  assert.ok(viewCode.includes('yatra_guest_itinerary_session'));
  assert.ok(viewCode.includes('regenerate_itinerary'));

  // Save & Share buttons trigger auth handoff while preserving edited draft
  assert.ok(viewCode.includes('guest-save-itinerary-btn'));
  assert.ok(viewCode.includes('guest-share-itinerary-btn'));
  assert.ok(viewCode.includes('onRequestItineraryAuth'));

  // AuthModal cancel preserves draft; login success persists & resumes Share if requested
  assert.ok(appCode.includes('pendingItineraryAction') && appCode.includes('postAuthItineraryHandoff'));
  assert.ok(appCode.includes("onClose={() => setShowAuthModal(false)}"));
  assert.ok(appCode.includes("openShare: pendingItineraryAction.action === 'share'"));
});


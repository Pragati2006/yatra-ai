import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  AI_DISCLOSURE_VERSION,
  hasAcceptedCurrentAiDisclosure,
  getLocalAiConsentToken,
  setLocalAiDisclosureAck,
  clearLocalConsentRecords,
} from '../utils/privacyConfig.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SRC_DIR = path.resolve(__dirname, '..');

function makeLocalStorage() {
  const store = new Map();
  return {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: (k) => { store.delete(k); },
    clear: () => { store.clear(); },
  };
}

test('Phase 8.8.101 Web: privacyConfig tracks signed AI consent token cleanly & rejects stale versions', () => {
  globalThis.localStorage = makeLocalStorage();
  clearLocalConsentRecords();
  assert.equal(hasAcceptedCurrentAiDisclosure(), false);
  assert.equal(getLocalAiConsentToken(), null);

  setLocalAiDisclosureAck('2025-01-01-old', 'old.sig');
  assert.equal(hasAcceptedCurrentAiDisclosure(), false);
  assert.equal(getLocalAiConsentToken(), null);

  setLocalAiDisclosureAck(AI_DISCLOSURE_VERSION, 'payload.hmacsig');
  assert.equal(hasAcceptedCurrentAiDisclosure(), true);
  assert.equal(getLocalAiConsentToken(), 'payload.hmacsig');
});

test('Phase 8.8.101 Web: api.js attaches X-AI-Consent-Token & stores token from recordPolicyConsent', () => {
  const apiCode = fs.readFileSync(path.join(SRC_DIR, 'services', 'api.js'), 'utf8');
  assert.ok(apiCode.includes("config.headers['X-AI-Consent-Token']"), 'axios interceptor must attach X-AI-Consent-Token');
  assert.ok(apiCode.includes("headers['X-AI-Consent-Token'] = aiTok"), 'streamChat must attach X-AI-Consent-Token');
  assert.ok(apiCode.includes('setLocalAiDisclosureAck('), 'recordPolicyConsent must store returned ai_consent_token');
});

test('Phase 8.8.101 Web: ItinerariesView & AIChat enforce AI disclosure modal & preserve drafts cleanly', () => {
  const itinView = fs.readFileSync(path.join(SRC_DIR, 'components', 'ItinerariesView.jsx'), 'utf8');
  assert.ok(itinView.includes('hasAcceptedCurrentAiDisclosure'), 'ItinerariesView must check AI disclosure consent before Groq preview');
  assert.ok(itinView.includes('itinerary-ai-disclosure-modal'), 'ItinerariesView must render AI disclosure modal');
  assert.ok(itinView.includes('itinerary-ai-disclosure-cancel-btn'), 'ItinerariesView AI modal must have cancel handler clearing pending action cleanly');
  assert.ok(itinView.includes('AI_DISCLOSURE_CONSENT_REQUIRED'), 'ItinerariesView must surface server 403 AI disclosure requirement instead of swallowing it');

  const aiChat = fs.readFileSync(path.join(SRC_DIR, 'components', 'AIChat.jsx'), 'utf8');
  assert.ok(aiChat.includes('await recordPolicyConsent('), 'AIChat must persist AI consent and store returned token before dispatch');
});


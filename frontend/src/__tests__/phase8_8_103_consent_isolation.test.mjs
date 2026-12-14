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
  clearGuestAiConsentRecord,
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

test('Phase 8.8.103 Web: scope_key isolates guest vs auth AI consent tokens & clearGuestAiConsentRecord preserves auth', () => {
  globalThis.localStorage = makeLocalStorage();
  clearLocalConsentRecords();

  setLocalAiDisclosureAck(AI_DISCLOSURE_VERSION, 'guest-tok-1', { scopeKey: 'guest:sess-1' });
  assert.equal(hasAcceptedCurrentAiDisclosure('guest:sess-1'), true);
  assert.equal(getLocalAiConsentToken('guest:sess-1'), 'guest-tok-1');

  // Guest token must NEVER satisfy a different guest session or an authenticated scope
  assert.equal(hasAcceptedCurrentAiDisclosure('guest:sess-2'), false);
  assert.equal(getLocalAiConsentToken('guest:sess-2'), null);
  assert.equal(hasAcceptedCurrentAiDisclosure('auth'), false);
  assert.equal(getLocalAiConsentToken('auth'), null);

  clearGuestAiConsentRecord();
  assert.equal(getLocalAiConsentToken('guest:sess-1'), null);

  // Authenticated token is isolated to 'auth' and preserved by clearGuestAiConsentRecord
  setLocalAiDisclosureAck(AI_DISCLOSURE_VERSION, 'auth-tok-1', { scopeKey: 'auth' });
  clearGuestAiConsentRecord();
  assert.equal(hasAcceptedCurrentAiDisclosure('auth'), true);
  assert.equal(getLocalAiConsentToken('auth'), 'auth-tok-1');
  assert.equal(getLocalAiConsentToken('guest:sess-1'), null);
});

test('Phase 8.8.103 Web: api.js binds guest AI consent to ensureGuestSession and clears guest consent on auth change', () => {
  const apiCode = fs.readFileSync(path.join(SRC_DIR, 'services', 'api.js'), 'utf8');
  assert.ok(apiCode.includes('export const ensureGuestSession ='), 'api.js must export ensureGuestSession');
  assert.ok(apiCode.includes("'/api/auth/guest-session'"), 'ensureGuestSession must call POST /api/auth/guest-session');
  assert.ok(apiCode.includes('clearGuestAiConsentRecord('), 'api.js must clear guest AI consent record on login');
  assert.ok(
    apiCode.includes('const isAuthenticatedCaller = Boolean(currentToken || activeAuthUserId)') &&
      apiCode.includes('? (activeAuthUserId ? `auth:${activeAuthUserId}`'),
    'api.js must separate auth vs guest AI consent token scopes'
  );
  assert.ok(!apiCode.includes("subject_key: 'guest'"), 'api.js / components must not rely on global subject_key guest consent');
});

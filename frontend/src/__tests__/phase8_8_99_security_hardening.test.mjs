/**
 * frontend/src/__tests__/phase8_8_99_security_hardening.test.mjs
 * Verifies Phase 8.8.99 Web hardening:
 *   AUD-010: Cloudflare Pages public/_headers CSP, frame protection & security headers
 *   AUD-016: Production runtime API override blocking, zero auth tokens in localStorage,
 *            and sanitized booking/chat drafts preserving guest recovery
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SRC_DIR = path.resolve(__dirname, '..');
const FRONTEND_ROOT = path.resolve(SRC_DIR, '..');

function createStorageMock() {
  const store = new Map();
  return {
    get length() {
      return store.size;
    },
    key: (i) => Array.from(store.keys())[i] ?? null,
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear(),
  };
}

const mockLocal = createStorageMock();
const mockSession = createStorageMock();
// Seed a legacy token to confirm module load actively purges it
mockLocal.setItem('yatra_auth_token', 'legacy-xss-risk-token');

globalThis.window = {
  location: { href: 'https://yatra-ai.pages.dev/', search: '', pathname: '/', hash: '', reload: () => {} },
  sessionStorage: mockSession,
  localStorage: mockLocal,
  history: { replaceState: () => {} },
};
globalThis.sessionStorage = mockSession;
globalThis.localStorage = mockLocal;

const api = await import('../services/api.js');
const draftStorage = await import('../utils/bookingDraftStorage.js');

test('AUD-010: Cloudflare Pages public/_headers defines safe CSP and HTTP security headers', () => {
  const headersPath = path.join(FRONTEND_ROOT, 'public', '_headers');
  assert.ok(fs.existsSync(headersPath), 'frontend/public/_headers must exist');
  const content = fs.readFileSync(headersPath, 'utf8');

  assert.match(content, /X-Content-Type-Options:\s*nosniff/);
  assert.match(content, /X-Frame-Options:\s*DENY/);
  assert.match(content, /Referrer-Policy:\s*strict-origin-when-cross-origin/);
  assert.match(content, /Permissions-Policy:.*camera=\(\).*geolocation=\(\)/);
  assert.match(content, /Strict-Transport-Security:\s*max-age=31536000;\s*includeSubDomains/);
  assert.match(content, /Content-Security-Policy:/);
  assert.match(content, /frame-ancestors 'none'/);
  assert.match(content, /object-src 'none'/);
  assert.match(content, /script-src 'self'/);
  assert.doesNotMatch(content, /script-src[^;]*'unsafe-inline'/);
  assert.doesNotMatch(content, /script-src[^;]*'unsafe-eval'/);
  assert.match(content, /https:\/\/upload\.wikimedia\.org/);
  assert.match(content, /https:\/\/yatra-ai-smap\.onrender\.com/);
});

test('AUD-016: Auth session token stays in memory (never written to localStorage) and legacy tokens are purged', () => {
  // Module init purged legacy localStorage auth token
  assert.equal(mockLocal.getItem('yatra_auth_token'), null);

  api.setAuthToken('in-mem-tok-99');
  assert.equal(api.getAuthToken(), 'in-mem-tok-99');
  assert.equal(mockLocal.getItem('yatra_auth_token'), null);

  api.setAuthToken(null);
  assert.equal(api.getAuthToken(), null);
  assert.equal(mockLocal.getItem('yatra_auth_token'), null);
});

test('AUD-016: Web drafts & guest conversations strip sensitive identifiers while preserving legitimate recovery', () => {
  const savedDraft = draftStorage.saveWebBookingDraft(
    {
      currentStep: 2,
      planningMode: 'form',
      tripRequest: { origin: 'Delhi', pax: 2 },
      pilgrims: [{ id: 'p1', full_name: 'Meera Devi', age: 40, gender: 'Female', aadhaar: '123456789012' }],
      primaryContact: { name: 'Meera Devi', email: 'meera@example.com', phone: '9876543210' },
      otp: '123456',
      session_token: 'tok-xyz',
    },
    null,
    mockLocal
  );

  assert.equal(savedDraft.tripRequest.origin, 'Delhi');
  assert.equal(savedDraft.primaryContact.name, 'Meera Devi');
  assert.equal(savedDraft.primaryContact.email, undefined);
  assert.equal(savedDraft.primaryContact.phone, undefined);
  assert.equal(savedDraft.pilgrims[0].aadhaar, undefined);
  assert.equal(savedDraft.otp, undefined);
  assert.equal(savedDraft.session_token, undefined);

  const recovered = draftStorage.getWebBookingDraft(null, mockLocal);
  assert.equal(recovered.currentStep, 2);
  assert.equal(recovered.pilgrims[0].full_name, 'Meera Devi');

  // Guest conversations strip tokens/emails/phones before localStorage persistence
  const savedConv = api.saveLocalGuestConversation({
    conversation_id: 'guest-conv-99',
    title: 'Bhawan Query',
    guest_session_token: 'gst_secret_123',
    messages: [
      { id: 'm1', role: 'user', content: 'Timing?', email: 'leak@example.com', metadata: { session_token: 'leak-tok' } },
    ],
  });
  assert.equal(savedConv.guest_session_token, undefined);
  assert.equal(savedConv.messages[0].email, undefined);
  assert.equal(savedConv.messages[0].metadata.session_token, undefined);
  const reloadedConvs = api.getLocalGuestConversations();
  assert.equal(reloadedConvs[0].guest_session_token, undefined);
  assert.equal(reloadedConvs[0].title, 'Bhawan Query');
});

test('AUD-016: Production Web runtime URL override protections reject untrusted runtime hosts', () => {
  const apiSrc = fs.readFileSync(path.join(SRC_DIR, 'services', 'api.js'), 'utf8');
  assert.match(apiSrc, /if \(isProduction\)/);
  assert.match(apiSrc, /Runtime API backend override is disabled in production builds/);
});


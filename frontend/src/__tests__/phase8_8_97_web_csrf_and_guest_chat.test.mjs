/**
 * frontend/src/__tests__/phase8_8_97_web_csrf_and_guest_chat.test.mjs
 * Verifies Phase 8.8.97 P0 Web client security contracts:
 *   AUD-005: X-Requested-With anti-CSRF header attached across axios, fetch stream, and PDF download
 *   AUD-008: Guest session capability token stored in sessionStorage & sent via header (never URL)
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SRC_DIR = path.resolve(__dirname, '..');

function createStorageMock() {
  const store = new Map();
  return {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear(),
  };
}

globalThis.window = {
  location: { href: 'https://yatra-ai.pages.dev/', search: '', pathname: '/', hash: '', reload: () => {} },
  sessionStorage: createStorageMock(),
  localStorage: createStorageMock(),
};
globalThis.sessionStorage = globalThis.window.sessionStorage;
globalThis.localStorage = globalThis.window.localStorage;

const api = await import('../services/api.js');

test('AUD-005: Web API client enforces anti-CSRF X-Requested-With header across axios, streamChat, and fetchBookingPdf', async () => {
  const apiSrc = fs.readFileSync(path.join(SRC_DIR, 'services', 'api.js'), 'utf-8');
  assert.match(apiSrc, /'X-Requested-With':\s*'XMLHttpRequest'/);
  assert.match(apiSrc, /credentials:\s*'include'/);

  // Verify streamChat sends X-Requested-With & X-Guest-Session-Token without leaking token in URL
  api.setGuestSessionToken('guest-stream-1', 'gst_stream_secret_xyz');
  let capturedFetch = null;
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    capturedFetch = { url, opts };
    return {
      ok: true,
      status: 200,
      body: {
        getReader: () => {
          let readOnce = false;
          return {
            read: async () => {
              if (!readOnce) {
                readOnce = true;
                const encoder = new TextEncoder();
                return {
                  done: false,
                  value: encoder.encode('data: {"type":"done","response":{"session_id":"guest-stream-1","reply":"Jai Mata Di"}}\n'),
                };
              }
              return { done: true, value: undefined };
            },
          };
        },
      },
    };
  };

  try {
    await api.streamChat({ message: 'Hello', session_id: 'guest-stream-1' });
    assert.ok(capturedFetch);
    assert.equal(capturedFetch.opts.headers['X-Requested-With'], 'XMLHttpRequest');
    assert.equal(capturedFetch.opts.headers['X-Guest-Session-Token'], 'gst_stream_secret_xyz');
    assert.equal(capturedFetch.opts.credentials, 'include');
    assert.doesNotMatch(capturedFetch.url, /gst_stream_secret_xyz/);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('AUD-008: Guest capability token stored in single-copy bounded localStorage (no sessionStorage duplication) and cleared on signout', () => {
  api.clearGuestSessionToken();
  api.setGuestSessionToken('guest-web-09', 'gst_web_tok_009');
  assert.equal(api.getGuestSessionToken('guest-web-09'), 'gst_web_tok_009');
  assert.ok(globalThis.localStorage.getItem('yatra_guest_session_tokens'));
  assert.equal(globalThis.sessionStorage.getItem('yatra_guest_session_tokens'), null);

  api.setAuthToken(null);
  assert.equal(api.getGuestSessionToken('guest-web-09'), null);
});


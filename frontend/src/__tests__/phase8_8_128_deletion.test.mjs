/**
 * frontend/src/__tests__/phase8_8_128_deletion.test.mjs
 *
 * Regression verification for Phase 8.8.128 — Individual Conversation & Itinerary Deletion (Web).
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

import axios from 'axios';

const mockAxiosState = {
  handler: null,
};
const origGlobalAdapter = axios.defaults.adapter;
axios.defaults.adapter = async (config) => {
  if (typeof mockAxiosState.handler === 'function') {
    return mockAxiosState.handler(config);
  }
  return origGlobalAdapter(config);
};

const api = await import('../services/api.js');

test('Guest local deletion deletes only targeted conversation while preserving others', () => {
  localStorage.clear();
  sessionStorage.clear();

  api.saveLocalGuestConversation({
    conversation_id: 'guest-conv-1',
    title: 'Vaishno Devi Query',
    messages: [{ role: 'user', content: 'Aarti timings?' }],
  });
  api.saveLocalGuestConversation({
    conversation_id: 'guest-conv-2',
    title: 'Patnitop Weather',
    messages: [{ role: 'user', content: 'Weather in December?' }],
  });

  const removed = api.deleteLocalGuestConversation('guest-conv-1');
  assert.equal(removed, true);

  const remaining = api.getLocalGuestConversations();
  assert.equal(remaining.length, 1);
  assert.equal(remaining[0].conversation_id, 'guest-conv-2');
});

test('deleteGuestChatHistory sends CSRF + guest capability header and clears token on success', async () => {
  localStorage.clear();
  sessionStorage.clear();

  api.setGuestSessionToken('guest-sid-1', 'gst_token_abc123');
  api.setGuestSessionToken('guest-sid-2', 'gst_token_keep456');

  // Local-only draft with no server guest token succeeds cleanly without hitting network
  const localOnly = await api.deleteGuestChatHistory('guest-local-only');
  assert.equal(localOnly.status, 'local_only');

  let capturedCall = null;
  mockAxiosState.handler = async (config) => {
    capturedCall = config;
    return {
      data: { status: 'success', session_id: 'guest-sid-1' },
      status: 200,
      statusText: 'OK',
      headers: {},
      config,
    };
  };

  try {
    const res = await api.deleteGuestChatHistory('guest-sid-1');
    assert.equal(res.status, 'success');
    assert.ok(capturedCall, 'Expected axios delete call');
    assert.match(capturedCall.url, /\/api\/chat\/history\/guest-sid-1/);
    assert.equal(capturedCall.headers['X-Guest-Session-Token'], 'gst_token_abc123');
    assert.equal(capturedCall.headers['X-Requested-With'], 'XMLHttpRequest');
    assert.equal(api.getGuestSessionToken('guest-sid-1'), null);
    assert.equal(api.getGuestSessionToken('guest-sid-2'), 'gst_token_keep456');
  } finally {
    mockAxiosState.handler = null;
  }
});

test('Web HistoryDrawer, SavedTripsModal, ItinerariesView, and App enforce safe individual deletion UX', () => {
  const drawerSrc = fs.readFileSync(path.join(SRC_DIR, 'components', 'chat', 'HistoryDrawer.jsx'), 'utf-8');
  const modalSrc = fs.readFileSync(path.join(SRC_DIR, 'components', 'SavedTripsModal.jsx'), 'utf-8');
  const itinSrc = fs.readFileSync(path.join(SRC_DIR, 'components', 'ItinerariesView.jsx'), 'utf-8');
  const appSrc = fs.readFileSync(path.join(SRC_DIR, 'App.jsx'), 'utf-8');

  // 1. Confirmation dialog before deletion & cancel safety (no bare window.confirm/alert in drawer/modal)
  assert.match(drawerSrc, /delete-conversation-confirm-modal/);
  assert.match(drawerSrc, /confirm-delete-conversation-btn/);
  assert.match(drawerSrc, /cancel-delete-conversation-btn/);
  assert.doesNotMatch(drawerSrc, /window\.confirm/);
  assert.match(modalSrc, /saved-trips-delete-confirm-modal/);
  assert.match(modalSrc, /saved-trips-confirm-delete-btn/);
  assert.match(modalSrc, /saved-trips-cancel-delete-btn/);
  assert.match(itinSrc, /delete-itinerary-confirm-modal/);
  assert.match(itinSrc, /confirm-delete-itinerary-btn/);

  // 2. Pending lock prevents duplicate repeated deletion
  assert.match(drawerSrc, /disabled=\{deletingConvId === c\.conversation_id\}/);
  assert.match(modalSrc, /disabled=\{Boolean\(deletingItemKey\)\}/);
  assert.match(itinSrc, /disabled=\{Boolean\(deletingItineraryId\)\}/);

  // 3. Active conversation reset returns user to empty/new chat
  assert.match(drawerSrc, /activeSessionId === convId && typeof onStartNewChat === 'function'/);
  assert.match(appSrc, /activeSessionId=\{activeConversation\?\.conversation_id \|\| activeChatSessionId\}/);
  assert.match(appSrc, /onConversationDeleted=\{\(deletedId\) =>/);

  // 4. Error handling preserves list item & surfaces feedback banner
  assert.match(drawerSrc, /history-delete-notice/);
  assert.match(modalSrc, /saved-trips-status-notice/);
  assert.match(itinSrc, /itineraries-status-banner/);

  // 5. Explicit disclosure that separate booking records stay intact when deleting itineraries
  assert.match(itinSrc, /separate booking records remain intact/i);
  assert.match(modalSrc, /without deleting separate booking records/i);
});

test('Phase 8.8.130 Web: deleteGuestChatHistory accepts already_absent=true idempotently while rejecting 401/403/plain-404', async () => {
  localStorage.clear();
  sessionStorage.clear();

  api.setGuestSessionToken('guest-absent-1', 'gst_absent_tok_123456');
  api.setGuestSessionToken('guest-authfail-1', 'gst_fail_tok_123456');
  api.setGuestSessionToken('guest-sibling-keep', 'gst_sibling_keep_123456');

  // 1. Server returns verified idempotent already_absent: true -> clears ONLY guest-absent-1 token
  mockAxiosState.handler = async (config) => ({
    data: { status: 'success', already_absent: true, session_id: 'guest-absent-1' },
    status: 200,
    statusText: 'OK',
    headers: {},
    config,
  });
  try {
    const res = await api.deleteGuestChatHistory('guest-absent-1');
    assert.equal(res.status, 'success');
    assert.equal(res.already_absent, true);
    assert.equal(api.getGuestSessionToken('guest-absent-1'), null);
    assert.equal(api.getGuestSessionToken('guest-sibling-keep'), 'gst_sibling_keep_123456');
  } finally {
    mockAxiosState.handler = null;
  }

  // 2. Server returns 401 / 403 / generic 404 (without already_absent) -> rejects AND preserves local token
  for (const status of [401, 403, 404]) {
    mockAxiosState.handler = async (config) => {
      const err = new Error(`HTTP ${status}`);
      err.response = { status, data: { detail: 'Denied' } };
      err.config = config;
      throw err;
    };
    try {
      await assert.rejects(() => api.deleteGuestChatHistory('guest-authfail-1'));
      assert.equal(api.getGuestSessionToken('guest-authfail-1'), 'gst_fail_tok_123456');
      assert.equal(api.getGuestSessionToken('guest-sibling-keep'), 'gst_sibling_keep_123456');
    } finally {
      mockAxiosState.handler = null;
    }
  }
});

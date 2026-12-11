/**
 * android/src/__tests__/phase8_8_128_deletion.test.mjs
 *
 * Regression verification for Phase 8.8.128 — Individual Conversation & Itinerary Deletion (Android).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { registerHooks } from 'node:module';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SRC_DIR = path.resolve(__dirname, '..');

const mockEnv = {
  asyncStorage: new Map(),
  secureStore: new Map(),
  fetchCalls: [],
  nextStatus: 200,
  nextJson: { status: 'success' },
};

globalThis.__YATRA_88128_MOCK__ = mockEnv;

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'expo-constants') return { shortCircuit: true, url: 'mock88128://expo-constants' };
    if (specifier === '@react-native-async-storage/async-storage') return { shortCircuit: true, url: 'mock88128://async-storage' };
    if (specifier === 'expo-secure-store') return { shortCircuit: true, url: 'mock88128://secure-store' };
    if (specifier === '../utils/storage' && context.parentURL?.includes('/services/api.js')) {
      return { shortCircuit: true, url: new URL('../utils/storage.js', import.meta.url).href };
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url === 'mock88128://expo-constants') {
      return { shortCircuit: true, format: 'module', source: 'export default { expoConfig: { extra: {} } };' };
    }
    if (url === 'mock88128://async-storage') {
      return {
        shortCircuit: true,
        format: 'module',
        source: `
          const env = () => globalThis.__YATRA_88128_MOCK__;
          export default {
            async getItem(k) { return env().asyncStorage.has(k) ? env().asyncStorage.get(k) : null; },
            async setItem(k, v) { env().asyncStorage.set(k, String(v)); },
            async removeItem(k) { env().asyncStorage.delete(k); },
            async getAllKeys() { return Array.from(env().asyncStorage.keys()); },
            async multiRemove(keys) { for (const k of keys) env().asyncStorage.delete(k); },
          };
        `,
      };
    }
    if (url === 'mock88128://secure-store') {
      return {
        shortCircuit: true,
        format: 'module',
        source: `
          const env = () => globalThis.__YATRA_88128_MOCK__;
          export const AFTER_FIRST_UNLOCK = 'AFTER_FIRST_UNLOCK';
          export async function isAvailableAsync() { return true; }
          export async function getItemAsync(k) { return env().secureStore.has(k) ? env().secureStore.get(k) : null; }
          export async function setItemAsync(k, v) { env().secureStore.set(k, String(v)); }
          export async function deleteItemAsync(k) { env().secureStore.delete(k); }
        `,
      };
    }
    return nextLoad(url, context);
  },
});

globalThis.fetch = async (url, options = {}) => {
  mockEnv.fetchCalls.push({ url, options });
  return {
    ok: mockEnv.nextStatus >= 200 && mockEnv.nextStatus < 300,
    status: mockEnv.nextStatus,
    headers: {
      get: (h) => (String(h).toLowerCase() === 'content-type' ? 'application/json' : null),
    },
    async json() {
      return mockEnv.nextJson;
    },
    async text() {
      return JSON.stringify(mockEnv.nextJson);
    },
  };
};

const storage = await import('../utils/storage.js');
const api = await import('../services/api.js');
const { default: chatManager, INITIAL_WELCOME_MESSAGE } = await import('../services/chatManager.js');

test('Android deleteLocalGuestConversation deletes only target session & token while preserving others', async () => {
  mockEnv.asyncStorage.clear();
  mockEnv.secureStore.clear();

  await storage.saveLocalGuestConversation({
    conversation_id: 'and-guest-1',
    title: 'Bhawan Weather',
    messages: [{ role: 'user', content: 'Weather at Bhawan?' }],
  });
  await storage.saveLocalGuestConversation({
    conversation_id: 'and-guest-2',
    title: 'Helicopter Guide',
    messages: [{ role: 'user', content: 'Helicopter timings?' }],
  });
  await storage.saveGuestSessionToken('and-guest-1', 'gst_1');
  await storage.saveGuestSessionToken('and-guest-2', 'gst_2');

  const ok = await storage.deleteLocalGuestConversation('and-guest-1');
  assert.equal(ok, true);

  const list = await storage.getLocalGuestConversations();
  assert.equal(list.length, 1);
  assert.equal(list[0].conversation_id, 'and-guest-2');
  assert.equal(await storage.getGuestSessionToken('and-guest-1'), null);
  assert.equal(await storage.getGuestSessionToken('and-guest-2'), 'gst_2');
});

test('Android deleteSavedConversation & deleteGuestChatHistory enforce CSRF, Bearer/Guest tokens, and failure preservation', async () => {
  mockEnv.asyncStorage.clear();
  mockEnv.secureStore.clear();
  mockEnv.fetchCalls = [];
  mockEnv.nextStatus = 200;
  mockEnv.nextJson = { status: 'success' };

  await storage.saveAuthToken('auth_tok_mobile_128');
  await api.deleteSavedConversation('conv-auth-99');
  assert.equal(mockEnv.fetchCalls.length, 1);
  const authCall = mockEnv.fetchCalls[0];
  assert.match(authCall.url, /\/api\/auth\/saved-conversation\/conv-auth-99$/);
  assert.equal(authCall.options.method, 'DELETE');
  assert.equal(authCall.options.credentials, 'omit');
  assert.equal(authCall.options.headers['X-Requested-With'], 'XMLHttpRequest');
  assert.equal(authCall.options.headers['X-Client-Platform'], 'android-react-native');
  assert.equal(authCall.options.headers['Authorization'], 'Bearer auth_tok_mobile_128');

  // Guest delete with stored guest token
  await storage.clearAuthToken();
  await storage.saveGuestSessionToken('guest-and-77', 'gst_and_77');
  mockEnv.fetchCalls = [];
  await api.deleteGuestChatHistory('guest-and-77');
  assert.equal(mockEnv.fetchCalls.length, 1);
  const guestCall = mockEnv.fetchCalls[0];
  assert.match(guestCall.url, /\/api\/chat\/history\/guest-and-77$/);
  assert.equal(guestCall.options.method, 'DELETE');
  assert.equal(guestCall.options.headers['X-Guest-Session-Token'], 'gst_and_77');
  assert.equal(guestCall.options.headers['X-Requested-With'], 'XMLHttpRequest');
  assert.equal(await storage.getGuestSessionToken('guest-and-77'), null);

  // Server failure preserves guest token and throws so UI keeps conversation intact
  await storage.saveGuestSessionToken('guest-and-fail', 'gst_and_fail');
  mockEnv.nextStatus = 500;
  mockEnv.nextJson = { detail: 'Server error' };
  await assert.rejects(() => api.deleteGuestChatHistory('guest-and-fail'));
  assert.equal(await storage.getGuestSessionToken('guest-and-fail'), 'gst_and_fail');
});

test('chatManager.handleConversationDeleted resets only when active conversation is deleted', async () => {
  chatManager.setActiveSessionId('session-active-1');
  chatManager.messages = [
    INITIAL_WELCOME_MESSAGE,
    { id: 'm1', role: 'user', content: 'Hello Katra' },
  ];

  // Deleting a different session must NOT clear active chat
  const unrelatedReset = await chatManager.handleConversationDeleted('session-other-99');
  assert.equal(unrelatedReset, false);
  assert.equal(chatManager.activeSessionId, 'session-active-1');
  assert.equal(chatManager.messages.length, 2);

  // Deleting the active session resets cleanly to fresh empty/welcome state
  const activeReset = await chatManager.handleConversationDeleted('session-active-1');
  assert.equal(activeReset, true);
  assert.notEqual(chatManager.activeSessionId, 'session-active-1');
  assert.equal(chatManager.messages.length, 1);
  assert.equal(chatManager.messages[0].id, INITIAL_WELCOME_MESSAGE.id);
});

test('Android UI components implement individual delete actions, confirmation, pending guards & booking safety', () => {
  const sidebarSrc = fs.readFileSync(path.join(SRC_DIR, 'components', 'SidebarDrawer.jsx'), 'utf-8');
  const historySrc = fs.readFileSync(path.join(SRC_DIR, 'screens', 'HistoryScreen.jsx'), 'utf-8');
  const itinSrc = fs.readFileSync(path.join(SRC_DIR, 'screens', 'ItinerariesScreen.jsx'), 'utf-8');
  const chatSrc = fs.readFileSync(path.join(SRC_DIR, 'screens', 'ChatScreen.jsx'), 'utf-8');

  assert.match(sidebarSrc, /TrashIcon/);
  assert.match(sidebarSrc, /Alert\.alert\(/);
  assert.match(sidebarSrc, /deletingConvId/);
  assert.match(sidebarSrc, /handleDeleteConversation/);
  assert.match(chatSrc, /onDeleteConversation=/);

  assert.match(historySrc, /TrashIcon/);
  assert.match(historySrc, /Alert\.alert\(/);
  assert.match(historySrc, /deletingConvId/);
  assert.match(historySrc, /chatManager\.handleConversationDeleted/);
  assert.match(historySrc, /item\.conversation_id \|\| item\.session_id \|\| String\(idx\)/);

  assert.match(itinSrc, /deletingId/);
  assert.match(itinSrc, /separate booking records remain intact/i);
  assert.match(itinSrc, /statusBanner/);
});

test('Phase 8.8.130 Android: orphaned guest deletion accepts already_absent=true while rejecting arbitrary 401/403/404', async () => {
  mockEnv.asyncStorage.clear();
  mockEnv.secureStore.clear();
  mockEnv.fetchCalls = [];

  await storage.saveGuestSessionToken('and-absent-1', 'gst_and_absent_1');
  await storage.saveGuestSessionToken('and-unauth-1', 'gst_and_unauth_1');
  await storage.saveGuestSessionToken('and-keep-sibling', 'gst_and_keep_sibling');

  // 1. Confirmed server idempotent already_absent: true clears only targeted token
  mockEnv.nextStatus = 200;
  mockEnv.nextJson = { status: 'success', already_absent: true, session_id: 'and-absent-1' };
  const absentRes = await api.deleteGuestChatHistory('and-absent-1');
  assert.equal(absentRes.status, 'success');
  assert.equal(absentRes.already_absent, true);
  assert.equal(await storage.getGuestSessionToken('and-absent-1'), null);
  assert.equal(await storage.getGuestSessionToken('and-keep-sibling'), 'gst_and_keep_sibling');

  // 2. Arbitrary 401 / 403 / generic 404 (without already_absent: true) must reject and preserve token
  for (const status of [401, 403, 404]) {
    mockEnv.nextStatus = status;
    mockEnv.nextJson = { detail: `HTTP ${status}` };
    await assert.rejects(() => api.deleteGuestChatHistory('and-unauth-1'));
    assert.equal(await storage.getGuestSessionToken('and-unauth-1'), 'gst_and_unauth_1');
    assert.equal(await storage.getGuestSessionToken('and-keep-sibling'), 'gst_and_keep_sibling');
  }
});

test('Phase 8.8.130 Android: HistoryScreen & SidebarDrawer decouple card resume & delete touchables (no nested TouchableOpacity)', () => {
  const historySrc = fs.readFileSync(path.join(SRC_DIR, 'screens', 'HistoryScreen.jsx'), 'utf-8');
  const sidebarSrc = fs.readFileSync(path.join(SRC_DIR, 'components', 'SidebarDrawer.jsx'), 'utf-8');

  // HistoryScreen outer container must be View with sibling TouchableOpacity targets (cardTapArea + deleteIconBtn)
  assert.match(historySrc, /<View style=\{\[styles\.historyCard, styles\.historyCardRow\]\}>/);
  assert.match(historySrc, /<TouchableOpacity[\s\S]*?style=\{styles\.cardTapArea\}[\s\S]*?onPress=\{\(\) => handleResumeConversation\(item\)\}[\s\S]*?disabled=\{isDeleting\}/);
  assert.match(historySrc, /<TouchableOpacity[\s\S]*?style=\{\[styles\.deleteIconBtn, isDeleting && \{ opacity: 0\.45 \}\]\}/);

  // Extract renderItem body and verify there is no TouchableOpacity nested inside another TouchableOpacity
  const renderBlockMatch = historySrc.match(/const renderItem = \(\{ item \}\) => \{([\s\S]*?)\n  \};/);
  assert.ok(renderBlockMatch, 'Expected renderItem in HistoryScreen.jsx');
  const renderBlock = renderBlockMatch[1];
  const openMatches = [...renderBlock.matchAll(/<TouchableOpacity\b/g)];
  const closeMatches = [...renderBlock.matchAll(/<\/TouchableOpacity>/g)];
  assert.equal(openMatches.length, 2);
  assert.equal(closeMatches.length, 2);
  // First TouchableOpacity closes before second TouchableOpacity opens
  assert.ok(closeMatches[0].index < openMatches[1].index, 'Delete TouchableOpacity must be a sibling, never nested inside card TouchableOpacity');

  // Verify SidebarDrawer also keeps conversationTapArea & conversationDeleteBtn as siblings inside View
  assert.match(sidebarSrc, /<View[\s\S]*?styles\.conversationItem[\s\S]*?<TouchableOpacity[\s\S]*?styles\.conversationTapArea[\s\S]*?<\/TouchableOpacity>[\s\S]*?<TouchableOpacity[\s\S]*?styles\.conversationDeleteBtn[\s\S]*?<\/TouchableOpacity>[\s\S]*?<\/View>/);

  // Explicit boundary note: Node harness verifies structural decoupling; physical Android APK required for native gesture responder dispatch.
});


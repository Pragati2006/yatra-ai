import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

// Register ESM loader to mock React Native / Expo native bindings
const loaderCode = `
export async function resolve(specifier, context, nextResolve) {
  if (specifier === 'expo-constants') {
    return {
      url: 'data:text/javascript,export default { expoConfig: { extra: { apiUrl: "http://127.0.0.1:8000" } } };',
      shortCircuit: true,
    };
  }
  if (specifier === '../utils/storage' || specifier.endsWith('/storage') || specifier.endsWith('/storage.js') || specifier === '@react-native-async-storage/async-storage' || specifier === 'expo-secure-store') {
    return {
      url: 'data:text/javascript,let _url = "http://127.0.0.1:8000"; let _token = null; export const getAuthToken = async () => _token; export const saveAuthToken = async (t) => { _token = t; }; export const clearAuthToken = async () => { _token = null; }; export const getStoredBackendUrl = async () => _url; export const setStoredBackendUrl = async (u) => { _url = u; }; export const saveLocalChatMessages = async () => {}; export const saveLocalGuestConversation = async () => {}; export const getStoredUser = async () => null; export default {};',
      shortCircuit: true,
    };
  }
  return nextResolve(specifier, context);
}
`;

register(`data:text/javascript,${encodeURIComponent(loaderCode)}`);

const {
  setBackendUrl,
  sendChatMessage,
  getChatHistory,
  fetchWeather,
  fetchAccommodations,
  getTourism,
} = await import('../services/api.js');

// Configure Android client to communicate with the local running FastAPI backend
setBackendUrl('http://127.0.0.1:8000');

let sharedSessionId = `android-test-session-${Date.now()}`;

// ==============================================================================
// TEST 2: ANDROID APPLICATION LIVE QUERIES (VIA ANDROID CLIENT ARCHITECTURE)
// ==============================================================================

test('Android Client - Query 1: Where is train 22439 right now?', async () => {
  const q = 'Where is train 22439 right now?';
  const res = await sendChatMessage(q, sharedSessionId);

  assert.ok(res, 'Response must be received from Android client');
  assert.ok(res.response, 'Response body must contain assistant message text');
  assert.equal(typeof res.response, 'string');
  assert.ok(
    res.response.includes('22439') || res.response.includes('Vande Bharat'),
    'Response must reference train 22439 or Vande Bharat'
  );
  assert.ok(
    res.response.toLowerCase().includes('telemetry') ||
      res.response.toLowerCase().includes('railcore') ||
      res.response.toLowerCase().includes('station') ||
      res.response.toLowerCase().includes('delay') ||
      res.response.toLowerCase().includes('schedule') ||
      res.response.toLowerCase().includes('timetable'),
    'Response must contain live running telemetry or official timetable notice'
  );
  if (res.session_id) sharedSessionId = res.session_id;
});

test('Android Client - Query 2: Find trains from Delhi to Katra.', async () => {
  const q = 'Find trains from Delhi to Katra.';
  const res = await sendChatMessage(q, sharedSessionId);

  assert.ok(res && res.response);
  assert.ok(
    res.response.includes('22439') ||
      res.response.includes('Vande Bharat') ||
      res.response.includes('Malwa') ||
      res.response.includes('Swaraj') ||
      res.response.includes('Shri Shakti'),
    'Response must list trains operating on the Delhi-Katra route'
  );
  // Timings must be formatted (HH:MM)
  assert.match(res.response, /\b\d{1,2}:\d{2}\b/, 'Timings must be formatted correctly');
  if (res.session_id) sharedSessionId = res.session_id;
});

test('Android Client - Query 3: Find hotels in Katra for two adults.', async () => {
  const q = 'Find hotels in Katra for two adults.';
  const res = await sendChatMessage(q, sharedSessionId);

  assert.ok(res && res.response);
  assert.ok(
    res.response.toLowerCase().includes('hotel') ||
      res.response.toLowerCase().includes('bhawan') ||
      res.response.toLowerCase().includes('accommodation'),
    'Response must present Katra hotels / shrine board bhawans'
  );
  assert.ok(
    res.response.includes('₹') ||
      res.response.toLowerCase().includes('inr') ||
      res.response.toLowerCase().includes('rate'),
    'Response must provide rates in INR'
  );
  if (res.session_id) sharedSessionId = res.session_id;
});

test('Android Client - Query 4: Find flights from Delhi to Jammu.', async () => {
  const q = 'Find flights from Delhi to Jammu.';
  const res = await sendChatMessage(q, sharedSessionId);

  assert.ok(res && res.response);
  assert.ok(
    res.response.toLowerCase().includes('flight') ||
      res.response.toLowerCase().includes('jammu') ||
      res.response.toLowerCase().includes('ixj'),
    'Response must present flight options to Jammu'
  );
  assert.ok(
    res.response.includes('₹') ||
      res.response.toLowerCase().includes('indigo') ||
      res.response.toLowerCase().includes('express') ||
      res.response.toLowerCase().includes('taxi'),
    'Response must present airline fares or Katra ground transfer guidance'
  );
  if (res.session_id) sharedSessionId = res.session_id;
});

test('Android Client - Query 5: Find flights from Delhi to Srinagar.', async () => {
  const q = 'Find flights from Delhi to Srinagar.';
  const res = await sendChatMessage(q, sharedSessionId);

  assert.ok(res && res.response);
  assert.ok(
    res.response.toLowerCase().includes('srinagar') ||
      res.response.toLowerCase().includes('sxr') ||
      res.response.toLowerCase().includes('flight'),
    'Response must present flights to Srinagar'
  );
  assert.ok(
    res.response.includes('₹') ||
      res.response.toLowerCase().includes('akasa') ||
      res.response.toLowerCase().includes('indigo') ||
      res.response.toLowerCase().includes('airline'),
    'Response must present flight fares or airline details'
  );
  if (res.session_id) sharedSessionId = res.session_id;
});

// ==============================================================================
// TEST 3: SESSION PERSISTENCE & CHAT HISTORY
// ==============================================================================

test('Android Client - Chat history reflects sent messages across the session', async () => {
  const history = await getChatHistory(sharedSessionId);
  assert.ok(history, 'Chat history object must be returned');
  assert.ok(Array.isArray(history.messages), 'History must contain messages array');
  assert.ok(history.messages.length >= 2, 'History must contain at least 2 messages for multi-turn session');
});

// ==============================================================================
// TEST 5: REGRESSION OF ANCILLARY ANDROID SERVICES
// ==============================================================================

test('Android Client - Weather service retrieves Katra elevation weather', async () => {
  const weather = await fetchWeather('Katra');
  assert.ok(weather, 'Weather payload must be returned');
  assert.ok(weather.status === 'SUCCESS' || weather.reply, 'Weather must contain status SUCCESS or reply');
  assert.ok(weather.reply && weather.reply.toLowerCase().includes('katra'), 'Weather reply must mention Katra');
});

test('Android Client - Tourism service retrieves J&K sightseeing destinations', async () => {
  const tourism = await getTourism('Sinthan Top');
  assert.ok(tourism, 'Tourism payload must be returned');
  assert.ok(tourism.status === 'SUCCESS' || tourism.reply, 'Tourism must return SUCCESS or reply');
  assert.ok(tourism.reply && tourism.reply.toLowerCase().includes('sinthan'), 'Tourism reply must mention Sinthan');
});

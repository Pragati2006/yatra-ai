/**
 * frontend/src/__tests__/phase8_8_98_privacy_consent_ai.test.mjs
 * Verifies Phase 8.8.98 Web remediation:
 *   AUD-006: Privacy Policy & Grievance view, consent APIs, and Delete Account UI
 *   AUD-007: 18+ account eligibility gate + family minor booking acknowledgment
 *   AUD-012: Removal of misleading official/verified booking & RFID counter copy
 *   AUD-015: Groq External AI disclosure acceptance tracking before first AI prompt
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
const privacyCfg = await import('../utils/privacyConfig.js');

test('AUD-015: Web AI disclosure acknowledgment tracks version cleanly and clears on deletion', () => {
  privacyCfg.clearLocalConsentRecords();
  assert.equal(privacyCfg.hasAcceptedCurrentAiDisclosure(), false);

  privacyCfg.setLocalAiDisclosureAck(privacyCfg.AI_DISCLOSURE_VERSION);
  assert.equal(privacyCfg.hasAcceptedCurrentAiDisclosure(), true);

  privacyCfg.clearLocalConsentRecords();
  assert.equal(privacyCfg.hasAcceptedCurrentAiDisclosure(), false);
});

test('AUD-006: Web API exports privacy policy, consent recording, account deletion, and consent-aware verifyOtp', () => {
  assert.equal(typeof api.fetchPrivacyPolicy, 'function');
  assert.equal(typeof api.recordPolicyConsent, 'function');
  assert.equal(typeof api.deleteUserAccount, 'function');
  assert.equal(typeof api.verifyOtp, 'function');

  const apiSrc = fs.readFileSync(path.join(SRC_DIR, 'services', 'api.js'), 'utf8');
  assert.match(apiSrc, /\/api\/auth\/privacy-policy/);
  assert.match(apiSrc, /\/api\/auth\/consent/);
  assert.match(apiSrc, /\/api\/auth\/account/);
  assert.match(apiSrc, /confirmation_phrase:\s*confirmationPhrase/);
});

test('AUD-012: Web BookingConfirmation & pdfGenerator remove misleading official/verified/RFID counter claims', () => {
  const bcSrc = fs.readFileSync(path.join(SRC_DIR, 'components', 'BookingConfirmation.jsx'), 'utf8');
  assert.ok(!bcSrc.includes('Official Booking Reference ID'));
  assert.ok(!bcSrc.includes('officially confirmed via automated mock RPA'));
  assert.ok(bcSrc.includes('Simulated Reference ID'));
  assert.ok(bcSrc.includes('not valid for entry'));

  const pdfSrc = fs.readFileSync(path.join(SRC_DIR, 'utils', 'pdfGenerator.js'), 'utf8');
  assert.ok(pdfSrc.includes('SIMULATED BOOKING REFERENCE:'));
  assert.ok(pdfSrc.includes('NOT VALID FOR ENTRY'));
  assert.ok(!pdfSrc.includes('Present this reference at Katra Main Registration Counter to collect RFID Access Cards'));
});

test('AUD-006/007/015: Web UI surfaces 18+ policy checkbox, Privacy Policy modal, AI disclosure & Delete Account', () => {
  const authModalSrc = fs.readFileSync(path.join(SRC_DIR, 'components', 'AuthModal.jsx'), 'utf8');
  assert.match(authModalSrc, /auth-adult-policy-checkbox/);
  assert.match(authModalSrc, /isAdultConfirmed:\s*true/);
  assert.match(authModalSrc, /PrivacyPolicyView/);

  const settingsSrc = fs.readFileSync(path.join(SRC_DIR, 'components', 'SettingsView.jsx'), 'utf8');
  assert.match(settingsSrc, /settings-open-delete-account-btn/);
  assert.match(settingsSrc, /settings-confirm-delete-account-btn/);
  assert.match(settingsSrc, /settings-privacy-policy-btn/);
  assert.match(settingsSrc, /deleteUserAccount/);

  const chatSrc = fs.readFileSync(path.join(SRC_DIR, 'components', 'AIChat.jsx'), 'utf8');
  assert.match(chatSrc, /ai-disclosure-modal/);
  assert.match(chatSrc, /hasAcceptedCurrentAiDisclosure/);

  const bookingSrc = fs.readFileSync(path.join(SRC_DIR, 'pages', 'YatraBooking.jsx'), 'utf8');
  assert.match(bookingSrc, /minor_guardian_acknowledged/);
});


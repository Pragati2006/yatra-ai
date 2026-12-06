/**
 * android/src/__tests__/phase8_8_98_privacy_consent_ai.test.mjs
 * Verifies Phase 8.8.98 Android remediation:
 *   AUD-006: PrivacyPolicyScreen, configurable grievance contact, consent & Delete Account UI
 *   AUD-007: 18+ account eligibility gate + accompanying adult guard for minor pilgrims
 *   AUD-012: Removal of misleading Verified/Official booking pass copy
 *   AUD-015: Groq External AI disclosure modal in ChatScreen & versioned AsyncStorage tracking
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SRC_DIR = path.resolve(__dirname, '..');

test('AUD-006/015: Android API client & privacyConfig expose privacy, consent, deletion & AI ack helpers', () => {
  const apiSrc = fs.readFileSync(path.join(SRC_DIR, 'services', 'api.js'), 'utf8');
  assert.match(apiSrc, /export const fetchPrivacyPolicy/);
  assert.match(apiSrc, /export const recordPolicyConsent/);
  assert.match(apiSrc, /export const deleteUserAccount/);
  assert.match(apiSrc, /is_adult_confirmed/);

  const privCfgSrc = fs.readFileSync(path.join(SRC_DIR, 'utils', 'privacyConfig.js'), 'utf8');
  assert.match(privCfgSrc, /DRAFT_REQUIRING_FORMAL_LEGAL_REVIEW/);
  assert.match(privCfgSrc, /hasAcceptedCurrentAiDisclosure/);
  assert.match(privCfgSrc, /setMobileAiDisclosureAck/);
  assert.match(privCfgSrc, /clearMobileConsentRecords/);
  assert.match(privCfgSrc, /api\.groq\.com/);
});

test('AUD-012: Android BookingScreen removes misleading Verified Booking / pass copy', () => {
  const bookingSrc = fs.readFileSync(path.join(SRC_DIR, 'screens', 'BookingScreen.jsx'), 'utf8');
  assert.ok(!bookingSrc.includes('Your Verified Yatra Bookings'));
  assert.ok(!bookingSrc.includes('verified proof-of-concept RPA reservation pass'));
  assert.ok(!bookingSrc.includes('verified demonstration pilgrimage pass'));
  assert.ok(bookingSrc.includes('Your Simulated Yatra Bookings'));
  assert.ok(bookingSrc.includes('SIMULATED BOOKING NOTICE (NOT VALID FOR ENTRY)'));
  assert.match(bookingSrc, /minor_guardian_acknowledged/);
  assert.match(bookingSrc, /Accompanying Adult Required/);
});

test('AUD-006/007/015: Android navigation, AuthScreen, SettingsScreen, SidebarDrawer & ChatScreen wire privacy/consent/deletion', () => {
  const navSrc = fs.readFileSync(path.join(SRC_DIR, 'navigation', 'AppNavigator.jsx'), 'utf8');
  assert.match(navSrc, /name="PrivacyPolicy"/);

  const authSrc = fs.readFileSync(path.join(SRC_DIR, 'screens', 'AuthScreen.jsx'), 'utf8');
  assert.match(authSrc, /android-auth-adult-policy-checkbox/);
  assert.match(authSrc, /navigation\.navigate\('PrivacyPolicy'\)/);
  assert.match(authSrc, /isAdultConfirmed:\s*true/);

  const settingsSrc = fs.readFileSync(path.join(SRC_DIR, 'screens', 'SettingsScreen.jsx'), 'utf8');
  assert.match(settingsSrc, /android-settings-delete-account-btn/);
  assert.match(settingsSrc, /android-settings-confirm-delete-btn/);
  assert.match(settingsSrc, /android-settings-privacy-policy-btn/);
  assert.match(settingsSrc, /deleteUserAccount/);

  const chatSrc = fs.readFileSync(path.join(SRC_DIR, 'screens', 'ChatScreen.jsx'), 'utf8');
  assert.match(chatSrc, /android-ai-disclosure-checkbox/);
  assert.match(chatSrc, /android-ai-disclosure-accept-btn/);
  assert.match(chatSrc, /hasAcceptedCurrentAiDisclosure/);

  const drawerSrc = fs.readFileSync(path.join(SRC_DIR, 'components', 'SidebarDrawer.jsx'), 'utf8');
  assert.match(drawerSrc, /'PrivacyPolicy'/);
});


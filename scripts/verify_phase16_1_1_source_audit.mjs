/**
 * scripts/verify_phase16_1_1_source_audit.mjs
 * Comprehensive Functional & Source Acceptance Audit for Phase 16.1.1.
 * Tests Web and Android codebases against all Phase 16.1 requirements.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

// File paths
const webLandingPath = path.join(rootDir, 'frontend', 'src', 'components', 'LandingScreen.jsx');
const androidSplashPath = path.join(rootDir, 'android', 'src', 'screens', 'SplashScreen.jsx');
const webAppPath = path.join(rootDir, 'frontend', 'src', 'App.jsx');
const webHeaderPath = path.join(rootDir, 'frontend', 'src', 'components', 'chat', 'ChatHeader.jsx');
const webComposerPath = path.join(rootDir, 'frontend', 'src', 'components', 'chat', 'MessageComposer.jsx');
const androidComposerPath = path.join(rootDir, 'android', 'src', 'components', 'MessageComposer.jsx');
const androidChatPath = path.join(rootDir, 'android', 'src', 'screens', 'ChatScreen.jsx');
const webSettingsPath = path.join(rootDir, 'frontend', 'src', 'components', 'SettingsView.jsx');
const androidSettingsPath = path.join(rootDir, 'android', 'src', 'screens', 'SettingsScreen.jsx');
const androidNavigatorPath = path.join(rootDir, 'android', 'src', 'navigation', 'AppNavigator.jsx');

// Read contents
const webLanding = fs.readFileSync(webLandingPath, 'utf8');
const androidSplash = fs.readFileSync(androidSplashPath, 'utf8');
const webApp = fs.readFileSync(webAppPath, 'utf8');
const webHeader = fs.readFileSync(webHeaderPath, 'utf8');
const webComposer = fs.readFileSync(webComposerPath, 'utf8');
const androidComposer = fs.readFileSync(androidComposerPath, 'utf8');
const androidChat = fs.readFileSync(androidChatPath, 'utf8');
const webSettings = fs.readFileSync(webSettingsPath, 'utf8');
const androidSettings = fs.readFileSync(androidSettingsPath, 'utf8');
const androidNavigator = fs.readFileSync(androidNavigatorPath, 'utf8');

// =========================================================================
// 1. LANDING SCREEN VERIFICATION
// =========================================================================
test('1. Landing Screen: Web LandingScreen.jsx contains all required elements', () => {
  assert.ok(webLanding.includes('YatraLogo'), 'Web landing must display YatraLogo');
  assert.ok(webLanding.includes('Yatra AI'), 'Web landing must display app title Yatra AI');
  assert.ok(webLanding.includes('Unified Pilgrimage & Tourism Assistant') || webLanding.includes('Unified Pilgrimage &amp; Tourism Assistant'), 'Web landing must display subtitle');
  assert.ok(webLanding.includes('MAA VAISHNO DEVI YATRA EDITION'), 'Web landing must display edition badge');
  assert.ok(webLanding.includes('Your intelligent companion for a smoother pilgrimage journey.'), 'Web landing must display intro text');
  assert.ok(webLanding.includes('landing-begin-journey-btn'), 'Web landing must provide Begin Your Journey button');
  assert.ok(webLanding.includes('landing-signin-btn'), 'Web landing must provide Sign In / Devotee Login button');
  assert.ok(webLanding.includes('maavaishnodevi.org'), 'Web landing must display official booking disclaimer');
  
  // Verify 4-box feature description is completely absent
  assert.ok(!webLanding.includes('AI Darshan Guide'), 'Web landing must NOT contain AI Darshan Guide box');
  assert.ok(!webLanding.includes('Elevation-Aware Weather'), 'Web landing must NOT contain Elevation-Aware Weather box');
  assert.ok(!webLanding.includes('Multimodal Transport'), 'Web landing must NOT contain Multimodal Transport box');
  assert.ok(!webLanding.includes('Sandboxed Mock Booking'), 'Web landing must NOT contain Sandboxed Mock Booking box');
});

test('1. Landing Screen: Android SplashScreen.jsx contains all required elements', () => {
  assert.ok(androidSplash.includes('YatraLogo'), 'Android splash must display YatraLogo');
  assert.ok(androidSplash.includes('Yatra AI'), 'Android splash must display app title');
  assert.ok(androidSplash.includes('Unified Pilgrimage & Tourism Assistant'), 'Android splash must display subtitle');
  assert.ok(androidSplash.includes('MAA VAISHNO DEVI YATRA EDITION'), 'Android splash must display edition badge');
  assert.ok(androidSplash.includes('Your intelligent companion for a smoother pilgrimage journey.'), 'Android splash must display intro text');
  assert.ok(androidSplash.includes('Begin Your Journey'), 'Android splash must provide Begin Your Journey button');
  assert.ok(androidSplash.includes('Sign In / Devotee Login'), 'Android splash must provide Sign In / Devotee Login button');
  assert.ok(androidSplash.includes('maavaishnodevi.org'), 'Android splash must display official booking disclaimer');
  
  // Verify 4-box feature description is completely absent
  assert.ok(!androidSplash.includes('AI Darshan Guide'), 'Android splash must NOT contain AI Darshan Guide box');
  assert.ok(!androidSplash.includes('Elevation-Aware Weather'), 'Android splash must NOT contain Elevation-Aware Weather box');
  assert.ok(!androidSplash.includes('Multimodal Transport'), 'Android splash must NOT contain Multimodal Transport box');
  assert.ok(!androidSplash.includes('Sandboxed Mock Booking'), 'Android splash must NOT contain Sandboxed Mock Booking box');
});

test('1. Landing Screen: Web App.jsx mounts LandingScreen and routes to features', () => {
  assert.ok(webApp.includes('import LandingScreen from'), 'App.jsx must import LandingScreen');
  assert.ok(webApp.includes('<LandingScreen'), 'App.jsx must render LandingScreen');
  assert.ok(webApp.includes('hasStartedJourney'), 'App.jsx must manage journey start state');
  assert.ok(webApp.includes('sessionStorage.setItem(\'yatra_has_started\''), 'App.jsx must persist journey start in session');
});

test('1. Landing Screen: Underlying features remain accessible after entry', () => {
  // Web features
  assert.ok(webApp.includes('<AIChat'), 'AIChat must remain accessible');
  assert.ok(webApp.includes('<YatraBooking'), 'YatraBooking must remain accessible');
  assert.ok(webApp.includes('<SightseeingBrowser'), 'SightseeingBrowser must remain accessible');
  assert.ok(webApp.includes('<SettingsView'), 'SettingsView must remain accessible');
  
  // Android features in Navigator
  assert.ok(androidNavigator.includes('ChatScreen'), 'ChatScreen must remain in Android navigator');
  assert.ok(androidNavigator.includes('WeatherScreen'), 'WeatherScreen must remain in Android navigator');
  assert.ok(androidNavigator.includes('TransportScreen'), 'TransportScreen must remain in Android navigator');
  assert.ok(androidNavigator.includes('BookingScreen'), 'BookingScreen must remain in Android navigator');
  assert.ok(androidNavigator.includes('SettingsScreen'), 'SettingsScreen must remain in Android navigator');
});

// =========================================================================
// 2. CHAT INPUT TESTING
// =========================================================================
test('3. Chat Input: Web MessageComposer.jsx visibility, contrast & cursor', () => {
  assert.ok(webComposer.includes('data-testid="chat-user-input"'), 'Web composer must provide chat-user-input data-testid');
  assert.ok(webComposer.includes('color: \'#1A0407\'') || webComposer.includes('color: "#1A0407"'), 'Web composer must enforce high-contrast font color');
  assert.ok(webComposer.includes('caretColor:'), 'Web composer must enforce visible caret');
  assert.ok(webComposer.includes('textarea'), 'Web composer must use multiline textarea');
  assert.ok(webComposer.includes('chat-send-btn'), 'Web composer must provide send button');
});

test('3. Chat Input: Android MessageComposer.jsx visibility, cursor & keyboard avoiding', () => {
  assert.ok(androidComposer.includes('cursorColor="#58111A"') || androidComposer.includes('cursorColor="#B8860B"'), 'Android composer must set explicit cursorColor');
  assert.ok(androidComposer.includes('selectionColor='), 'Android composer must set explicit selectionColor');
  assert.ok(androidComposer.includes('multiline'), 'Android composer must support multiline input');
  assert.ok(androidChat.includes('KeyboardAvoidingView'), 'Android ChatScreen must wrap with KeyboardAvoidingView');
  assert.ok(androidChat.includes('keyboardVerticalOffset'), 'Android ChatScreen must set keyboardVerticalOffset');
});

// =========================================================================
// 3. VOICE INPUT TESTING
// =========================================================================
test('4. Voice Input: Web 5-state lifecycle and review-before-sending', () => {
  assert.ok(webComposer.includes('composer-mic-btn'), 'Web composer must render mic button');
  assert.ok(webComposer.includes("'idle'"), 'Web composer must support idle state');
  assert.ok(webComposer.includes("'listening'"), 'Web composer must support listening state');
  assert.ok(webComposer.includes("'processing'"), 'Web composer must support processing state');
  assert.ok(webComposer.includes("'completed'"), 'Web composer must support completed state');
  assert.ok(webComposer.includes("'error'"), 'Web composer must support error state');
  assert.ok(webComposer.includes('composer-mic-status'), 'Web composer must render visible status banner');
  
  // Verify speech is populated in input without auto-submission
  assert.ok(webComposer.includes('setInputValue((prev) =>'), 'Web composer must populate text into composer for user review');
  
  // Verify 4 languages
  for (const lang of ['en-IN', 'hi-IN', 'pa-IN', 'ur-IN']) {
    assert.ok(webComposer.includes(lang), `Web composer must support language ${lang}`);
  }
});

test('4. Voice Input: Android transparent keyboard voice typing guidance', () => {
  assert.ok(androidComposer.includes('Gboard / Samsung Voice Typing'), 'Android composer must explain keyboard voice typing');
  assert.ok(androidComposer.includes('Devotee Voice Input'), 'Android composer must show guidance dialog');
  assert.ok(androidComposer.includes('inputRef.current?.focus()'), 'Android composer must focus input to raise keyboard');
  
  // Verify 4 languages
  for (const lang of ['en-IN', 'hi-IN', 'pa-IN', 'ur-IN']) {
    assert.ok(androidComposer.includes(lang), `Android composer must support language ${lang}`);
  }
});

// =========================================================================
// 4. SETTINGS FUNCTIONAL TESTING
// =========================================================================
test('5. Settings: Web SettingsView.jsx implements Sections A through G', () => {
  // A & B: Account & Authentication
  assert.ok(webSettings.includes('Account & Authentication') || webSettings.includes('Account &amp; Authentication'), 'Section A/B must be present');
  assert.ok(webSettings.includes('settings-logout-btn'), 'Settings must provide Sign Out button for authenticated devotees');
  assert.ok(webSettings.includes('settings-signin-btn'), 'Settings must provide Sign In button for guests');
  
  // C & D: Preferences & Display
  assert.ok(webSettings.includes('Language & Display Preferences') || webSettings.includes('Language &amp; Display Preferences'), 'Section C/D must be present');
  assert.ok(webSettings.includes('localStorage.setItem(\'yatra_app_lang\''), 'App language must persist to localStorage across restarts');
  assert.ok(webSettings.includes('Sacred Burgundy'), 'Theme preference must indicate Sacred Burgundy & Warm Ivory');
  
  // E: Voice Settings
  assert.ok(webSettings.includes('Voice Input & Speech Recognition') || webSettings.includes('Voice Input &amp; Speech Recognition'), 'Section E must be present');
  assert.ok(webSettings.includes('localStorage.setItem(\'yatra_voice_lang\''), 'Voice language must persist to localStorage across restarts');
  assert.ok(webSettings.includes('SpeechRecognition'), 'Speech recognition must detect browser capabilities');
  
  // F: Privacy & Security
  assert.ok(webSettings.includes('Privacy, Security & Storage') || webSettings.includes('Privacy, Security &amp; Storage'), 'Section F must be present');
  assert.ok(webSettings.includes('Clear Local Cache'), 'Privacy section must provide cache reset');
  
  // G: About Yatra AI
  assert.ok(webSettings.includes('About Yatra AI'), 'Section G must be present');
  assert.ok(webSettings.includes('Version:'), 'Settings must display version');
  assert.ok(webSettings.includes('maavaishnodevi.org'), 'About must display official shrine board disclaimer');
});

test('5. Settings: Android SettingsScreen.jsx implements Sections A through G and persists preferences', () => {
  // A & B: Account & Authentication
  assert.ok(androidSettings.includes('Account & Authentication'), 'Section A/B must be present in Android');
  assert.ok(androidSettings.includes('logoutUser'), 'Android settings must wire logoutUser');
  assert.ok(androidSettings.includes('Sign In with Mobile OTP'), 'Android settings must provide sign-in navigation');
  
  // C & D: Preferences & Display
  assert.ok(androidSettings.includes('Language & Display'), 'Section C/D must be present in Android');
  assert.ok(androidSettings.includes('AsyncStorage.setItem(\'yatra_app_lang\''), 'Android app language must persist to AsyncStorage across restarts');
  
  // E: Voice Settings
  assert.ok(androidSettings.includes('Voice Input Settings'), 'Section E must be present in Android');
  assert.ok(androidSettings.includes('AsyncStorage.setItem(\'yatra_voice_lang\''), 'Android voice language must persist to AsyncStorage across restarts');
  
  // F: Privacy & Security
  assert.ok(androidSettings.includes('Privacy & Storage'), 'Section F must be present in Android');
  assert.ok(androidSettings.includes('Expo.SecureStore (Encrypted)'), 'Android must indicate SecureStore hardware token encryption');
  assert.ok(androidSettings.includes('clearAllStorage'), 'Android must provide storage reset');
  
  // G: About Yatra AI
  assert.ok(androidSettings.includes('About Yatra AI'), 'Section G must be present in Android');
  assert.ok(androidSettings.includes('maavaishnodevi.org'), 'Android must display official shrine board disclaimer');
});

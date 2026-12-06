/**
 * android/src/__tests__/phase8_8_99_security_hardening.test.mjs
 * Verifies Phase 8.8.99 Android hardening:
 *   AUD-014: External URL scheme validation in externalLinks.js, ChatBubble.jsx & MarkdownView.jsx
 *   AUD-016: Production host override prevention & pre-dispatch validation in api.js & urlValidator.js
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

import { validateBackendUrl, isApprovedHost } from '../utils/urlValidator.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SRC_DIR = path.resolve(__dirname, '..');
const ANDROID_ROOT = path.resolve(SRC_DIR, '..');
const require = createRequire(path.join(ANDROID_ROOT, 'package.json'));
const babel = require('@babel/core');

function loadExternalLinksModule() {
  const targetPath = path.join(SRC_DIR, 'utils', 'externalLinks.js');
  const compiled = babel.transformSync(fs.readFileSync(targetPath, 'utf8'), {
    filename: targetPath,
    plugins: [
      [require.resolve('@babel/plugin-transform-modules-commonjs')],
    ],
  });
  const mod = { exports: {} };
  const alerts = [];
  const fn = new Function('require', 'module', 'exports', compiled.code);
  fn(
    (id) => {
      if (id === 'react-native') {
        return {
          Alert: { alert: (title, msg) => alerts.push({ title, msg }) },
          Linking: {
            canOpenURL: async () => true,
            openURL: async () => true,
          },
        };
      }
      return require(id);
    },
    mod,
    mod.exports
  );
  return { mod: mod.exports, alerts };
}

test('AUD-014: Android externalLinks rejects unsafe schemes, control chars & handles Linking failures safely', async () => {
  const { mod } = loadExternalLinksModule();

  // Approved HTTPS and HTTP schemes
  assert.equal(mod.isSafeExternalUrl('https://www.maavaishnodevi.org'), true);
  assert.equal(mod.isSafeExternalUrl('http://indianrail.gov.in/info'), true);

  // Disallowed / dangerous schemes
  const dangerous = [
    'javascript:alert(1)',
    'JAVASCRIPT:fetch("evil")',
    'file:///data/data/com.yatraai/files/secret',
    'content://settings/secure',
    'data:text/html,<script>alert(1)</script>',
    'intent://scan/#Intent;scheme=zxing;end',
    'mailto:user@example.com',
    'tel:+919876543210',
    'customapp://deeplink/override',
    'https://user:pass@maavaishnodevi.org',
    'https://maavaishnodevi.org\r\nEvil: 1',
    'not-a-valid-url',
    '',
  ];

  for (const url of dangerous) {
    assert.equal(mod.isSafeExternalUrl(url), false, `Must reject dangerous/malformed URL: ${url}`);
    let openCalled = false;
    const res = await mod.openExternalUrlSafely(url, {
      LinkingModule: {
        canOpenURL: async () => true,
        openURL: async () => { openCalled = true; },
      },
      silent: true,
    });
    assert.equal(res.ok, false);
    assert.equal(res.blocked, true);
    assert.equal(openCalled, false, `Linking.openURL must never run for blocked URL: ${url}`);
  }

  // Safely catches Linking.openURL rejection without throwing unhandled errors
  const errRes = await mod.openExternalUrlSafely('https://www.maavaishnodevi.org', {
    LinkingModule: {
      canOpenURL: async () => true,
      openURL: async () => { throw new Error('ActivityNotFoundException'); },
    },
    silent: true,
  });
  assert.equal(errRes.ok, false);
  assert.equal(errRes.blocked, false);
});

test('AUD-014: ChatBubble.jsx & MarkdownView.jsx wire openExternalUrlSafely and avoid raw Linking.openURL', () => {
  const chatBubbleSrc = fs.readFileSync(path.join(SRC_DIR, 'components', 'ChatBubble.jsx'), 'utf8');
  assert.match(chatBubbleSrc, /openExternalUrlSafely/);
  assert.doesNotMatch(chatBubbleSrc, /Linking\.openURL/);

  const markdownSrc = fs.readFileSync(path.join(SRC_DIR, 'components', 'MarkdownView.jsx'), 'utf8');
  assert.match(markdownSrc, /isSafeExternalUrl/);
  assert.match(markdownSrc, /openExternalUrlSafely/);
  assert.doesNotMatch(markdownSrc, /Linking\.openURL/);
});

test('AUD-016: Production Android URL validator blocks dev LAN, unapproved Render/tunnel overrides & allows approved production host', () => {
  assert.equal(isApprovedHost('yatra-ai-smap.onrender.com', { isProd: true }), true);
  assert.equal(isApprovedHost('10.0.2.2', { isProd: true }), false);
  assert.equal(isApprovedHost('192.168.1.50', { isProd: true }), false);
  assert.equal(isApprovedHost('rogue-app.onrender.com', { isProd: true }), false);
  assert.equal(isApprovedHost('phishing.trycloudflare.com', { isProd: true }), false);
  assert.equal(isApprovedHost('evil.example.com', { isProd: true }), false);

  const lanProd = validateBackendUrl('http://10.0.2.2:8000', { isProd: true });
  assert.equal(lanProd.isValid, false);

  const prodOk = validateBackendUrl('https://yatra-ai-smap.onrender.com', { isProd: true });
  assert.equal(prodOk.isValid, true);
  assert.equal(prodOk.baseUrl, 'https://yatra-ai-smap.onrender.com');
});

test('AUD-016: Android API client rejects production host overrides at init/setter/request and never leaks tokens', async () => {
  const prevDev = globalThis.__DEV__;
  globalThis.__DEV__ = false;

  const storeMap = new Map();
  storeMap.set('@yatra_ai_backend_url_v1', 'https://attacker-rogue.onrender.com');
  const secureMap = new Map();
  secureMap.set('yatra_auth_token_v1', 'secret-bearer-token-99');

  const apiPath = path.join(SRC_DIR, 'services', 'api.js');
  const compiled = babel.transformSync(fs.readFileSync(apiPath, 'utf8'), {
    filename: apiPath,
    plugins: [[require.resolve('@babel/plugin-transform-modules-commonjs')]],
  });

  const fetchCalls = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    fetchCalls.push({ url, opts });
    return {
      ok: true,
      status: 200,
      headers: { get: () => 'application/json' },
      json: async () => ({ status: 'healthy' }),
      text: async () => '{}',
    };
  };

  try {
    const mod = { exports: {} };
    const fn = new Function('require', 'module', 'exports', compiled.code);
    fn(
      (id) => {
        if (id === 'expo-constants') return { default: { expoConfig: { extra: {} } }, __esModule: true };
        if (id === 'expo-secure-store') {
          return {
            isAvailableAsync: async () => true,
            getItemAsync: async (k) => secureMap.get(k) || null,
            setItemAsync: async (k, v) => secureMap.set(k, v),
            deleteItemAsync: async (k) => secureMap.delete(k),
          };
        }
        if (id === '@react-native-async-storage/async-storage') {
          const a = {
            getItem: async (k) => storeMap.get(k) || null,
            setItem: async (k, v) => storeMap.set(k, v),
            removeItem: async (k) => storeMap.delete(k),
            getAllKeys: async () => Array.from(storeMap.keys()),
            multiRemove: async (keys) => keys.forEach((k) => storeMap.delete(k)),
          };
          return { default: a, __esModule: true };
        }
        if (id === '../utils/urlValidator.js') {
          const uvPath = path.join(SRC_DIR, 'utils', 'urlValidator.js');
          const uvCode = babel.transformSync(fs.readFileSync(uvPath, 'utf8'), {
            filename: uvPath,
            plugins: [[require.resolve('@babel/plugin-transform-modules-commonjs')]],
          }).code;
          const uvMod = { exports: {} };
          new Function('require', 'module', 'exports', uvCode)(require, uvMod, uvMod.exports);
          return uvMod.exports;
        }
        if (id === '../utils/storage') {
          const stPath = path.join(SRC_DIR, 'utils', 'storage.js');
          const stCode = babel.transformSync(fs.readFileSync(stPath, 'utf8'), {
            filename: stPath,
            plugins: [[require.resolve('@babel/plugin-transform-modules-commonjs')]],
          }).code;
          const stMod = { exports: {} };
          new Function('require', 'module', 'exports', stCode)(
            (sub) => {
              if (sub === 'expo-secure-store') {
                return {
                  isAvailableAsync: async () => true,
                  getItemAsync: async (k) => secureMap.get(k) || null,
                  setItemAsync: async (k, v) => secureMap.set(k, v),
                  deleteItemAsync: async (k) => secureMap.delete(k),
                };
              }
              if (sub === '@react-native-async-storage/async-storage') {
                const a = {
                  getItem: async (k) => storeMap.get(k) || null,
                  setItem: async (k, v) => storeMap.set(k, v),
                  removeItem: async (k) => storeMap.delete(k),
                  getAllKeys: async () => Array.from(storeMap.keys()),
                  multiRemove: async (keys) => keys.forEach((k) => storeMap.delete(k)),
                };
                return { default: a, __esModule: true };
              }
              return require(sub);
            },
            stMod,
            stMod.exports
          );
          return stMod.exports;
        }
        if (id === '../utils/flightCatalog.js') {
          return { CURATED_FLIGHTS: [], filterAndSortFlights: () => [] };
        }
        if (id === '../utils/privacyConfig.js') {
          return {
            AI_DISCLOSURE_VERSION: '2026-04-04',
            getMobileAiConsentToken: async () => null,
            setMobileAiDisclosureAck: async () => ({}),
          };
        }
        return require(id);
      },
      mod,
      mod.exports
    );

    const apiMod = mod.exports;
    const initRes = await apiMod.initApiConfig({ force: true });
    assert.equal(initRes.baseUrl, 'https://yatra-ai-smap.onrender.com');
    assert.equal(apiMod.getBackendUrl(), 'https://yatra-ai-smap.onrender.com');

    // Attempted runtime override in production is rejected
    const setRes = await apiMod.setBackendUrl('https://attacker.trycloudflare.com');
    assert.equal(setRes.ok, false);
    assert.equal(apiMod.getBackendUrl(), 'https://yatra-ai-smap.onrender.com');

    // Direct request to unapproved overrideBaseUrl is aborted BEFORE fetch
    await assert.rejects(
      () => apiMod.checkHealth('https://evil.attacker.example'),
      (err) => err?.code === 'UNTRUSTED_BACKEND_URL' || /Untrusted/i.test(err?.message || '')
    );
    const hb = await apiMod.checkBackendHealth('https://evil.attacker.example');
    assert.equal(hb.ok, false);
    assert.equal(fetchCalls.length, 0, 'Must never dispatch fetch or credentials to untrusted host');
  } finally {
    globalThis.fetch = origFetch;
    globalThis.__DEV__ = prevDev;
  }
});

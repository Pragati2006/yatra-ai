import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SRC_DIR = path.resolve(__dirname, '..');
const FRONTEND_ROOT = path.resolve(SRC_DIR, '..');

function makeStore() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
    clear: () => m.clear(),
  };
}

globalThis.window = {
  location: { href: 'https://yatra-ai.pages.dev/', search: '', pathname: '/', hash: '', reload: () => {} },
  sessionStorage: makeStore(),
  localStorage: makeStore(),
  history: { replaceState: () => {} },
};
globalThis.sessionStorage = globalThis.window.sessionStorage;
globalThis.localStorage = globalThis.window.localStorage;

const api = await import('../services/api.js');

test('Phase 8.8.105 AUD-016 Web: production pins exact backend host & rejects wildcard/lookalike PaaS domains', () => {
  const prod = { isDev: false, isProd: true };

  // Approved exact production backend
  assert.equal(api.isApprovedHost('yatra-ai-smap.onrender.com', prod), true);
  assert.equal(api.resolveApiConfig('https://yatra-ai-smap.onrender.com', prod).isMisconfigured, false);

  // Rejected sibling PaaS wildcards, lookalikes, trailing dots, and local hosts in prod
  for (const badHost of [
    'other-app.onrender.com',
    'tunnel-123.trycloudflare.com',
    'demo-space.hf.space',
    'yatra-ai-smap.onrender.com.evil.com',
    'evil-yatra-ai-smap.onrender.com',
    'yatra-ai-smap.onrender.com.',
    'localhost',
    '127.0.0.1',
  ]) {
    assert.equal(api.isApprovedHost(badHost, prod), false, `${badHost} must be rejected in production`);
  }

  // Unexpected non-443 port rejected in production
  const badPort = api.resolveApiConfig('https://yatra-ai-smap.onrender.com:8443', prod);
  assert.equal(badPort.isMisconfigured, true);

  // Development preserves loopback and dev preview tunnels cleanly
  const dev = { isDev: true, isProd: false };
  assert.equal(api.isApprovedHost('localhost', dev), true);
  assert.equal(api.isApprovedHost('127.0.0.1', dev), true);
  assert.equal(api.isApprovedHost('dev-preview.trycloudflare.com', dev), true);
  assert.equal(api.isApprovedHost('staging-preview.onrender.com', dev), true);
});

test('Phase 8.8.105 AUD-016/019 Web: CSP _headers removes wildcards, package-lock.json exists & privacy client avoids subject_key oracle', () => {
  const headersTxt = fs.readFileSync(path.join(FRONTEND_ROOT, 'public', '_headers'), 'utf8');
  assert.ok(!headersTxt.includes('*.onrender.com'));
  assert.ok(!headersTxt.includes('*.trycloudflare.com'));
  assert.ok(!headersTxt.includes('*.hf.space'));
  assert.ok(headersTxt.includes('https://yatra-ai-smap.onrender.com'));
  assert.ok(headersTxt.includes('https://upload.wikimedia.org'));
  assert.ok(headersTxt.includes('microphone=(self)'));

  const lockPath = path.join(FRONTEND_ROOT, 'package-lock.json');
  assert.ok(fs.existsSync(lockPath), 'frontend/package-lock.json must exist');
  const lockJson = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
  assert.equal(lockJson.lockfileVersion, 3);
  assert.ok(lockJson.packages?.['node_modules/axios'], 'axios must be locked');

  const apiCode = fs.readFileSync(path.join(SRC_DIR, 'services', 'api.js'), 'utf8');
  assert.ok(!apiCode.includes('{ subject_key: subjectKey }'), 'fetchPrivacyPolicy must not query arbitrary subject_key');
});


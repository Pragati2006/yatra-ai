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
  location: { href: 'https://yatra-ai-staging.pages.dev/', search: '', pathname: '/', hash: '', reload: () => {} },
  sessionStorage: makeStore(),
  localStorage: makeStore(),
  history: { replaceState: () => {} },
};
globalThis.sessionStorage = globalThis.window.sessionStorage;
globalThis.localStorage = globalThis.window.localStorage;

const api = await import('../services/api.js');

test('Phase 8.8.107 Web: staging fails closed on unset URL and strictly rejects production backend fallback', () => {
  const stagingOpts = {
    isDev: false,
    isProd: false,
    isStaging: true,
    allowedHosts: ['yatra-ai-staging.onrender.com'],
  };

  // Unset URL MUST fail closed in staging rather than returning DEFAULT_PRODUCTION_BACKEND
  const unsetCfg = api.resolveApiConfig('', stagingOpts);
  assert.equal(unsetCfg.isMisconfigured, true);
  assert.equal(unsetCfg.baseUrl, '');

  // Production backend host MUST be rejected in staging even if listed in allowedHosts
  const prodHostInStaging = api.resolveApiConfig('https://yatra-ai-smap.onrender.com', {
    ...stagingOpts,
    allowedHosts: ['yatra-ai-staging.onrender.com', 'yatra-ai-smap.onrender.com'],
  });
  assert.equal(prodHostInStaging.isMisconfigured, true);
  assert.equal(prodHostInStaging.baseUrl, '');
  assert.equal(api.isApprovedHost('yatra-ai-smap.onrender.com', stagingOpts), false);

  // Explicit HTTPS staging host succeeds cleanly
  const validStaging = api.resolveApiConfig('https://yatra-ai-staging.onrender.com/', stagingOpts);
  assert.equal(validStaging.isMisconfigured, false);
  assert.equal(validStaging.baseUrl, 'https://yatra-ai-staging.onrender.com');

  // Unknown hosts, wildcards, HTTP, localhost, and non-443 ports fail closed
  for (const badUrl of [
    'http://yatra-ai-staging.onrender.com',
    'https://unknown-host.onrender.com',
    'https://tunnel-1.trycloudflare.com',
    'https://localhost:8000',
    'https://yatra-ai-staging.onrender.com:8443',
  ]) {
    const res = api.resolveApiConfig(badUrl, stagingOpts);
    assert.equal(res.isMisconfigured, true, `${badUrl} must be rejected in staging`);
  }
  assert.equal(api.isApprovedHost('*.onrender.com', stagingOpts), false);
});

test('Phase 8.8.107 Web: production pinning & strict CSP headers remain intact and staging template has no wildcards', () => {
  const prodOpts = { isDev: false, isProd: true, isStaging: false };
  assert.equal(api.isApprovedHost('yatra-ai-smap.onrender.com', prodOpts), true);
  assert.equal(api.isApprovedHost('yatra-ai-staging.onrender.com', prodOpts), false);

  const prodHeaders = fs.readFileSync(path.join(FRONTEND_ROOT, 'public', '_headers'), 'utf8');
  assert.ok(prodHeaders.includes("frame-ancestors 'none'"));
  assert.ok(prodHeaders.includes('https://yatra-ai-smap.onrender.com'));
  assert.ok(!prodHeaders.includes('*.onrender.com'));

  const stagingHeaders = fs.readFileSync(path.join(FRONTEND_ROOT, 'public', '_headers.staging.example'), 'utf8');
  assert.ok(stagingHeaders.includes("frame-ancestors 'none'"));
  assert.ok(!stagingHeaders.includes('yatra-ai-smap.onrender.com'));
  assert.ok(!stagingHeaders.includes('*.onrender.com'));
  assert.ok(!stagingHeaders.includes('*.trycloudflare.com'));
});


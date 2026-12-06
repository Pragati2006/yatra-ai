import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  DEFAULT_PRODUCTION_BACKEND_HOST,
  isApprovedHost,
  validateBackendUrl,
} from '../utils/urlValidator.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SRC_DIR = path.resolve(__dirname, '..');
const ANDROID_ROOT = path.resolve(SRC_DIR, '..');

test('Phase 8.8.105 AUD-016 Android: production validates exact Render host and rejects sibling PaaS/trailing dots/ports', () => {
  const prod = { isDev: false, isProd: true };

  assert.equal(isApprovedHost(DEFAULT_PRODUCTION_BACKEND_HOST, prod), true);
  assert.equal(validateBackendUrl('https://yatra-ai-smap.onrender.com', prod).isValid, true);

  for (const badUrl of [
    'https://other-service.onrender.com',
    'https://tunnel-xyz.trycloudflare.com',
    'https://space.hf.space',
    'https://yatra-ai-smap.onrender.com.attacker.com',
    'https://yatra-ai-smap.onrender.com.',
    'https://yatra-ai-smap.onrender.com:8443',
    'http://yatra-ai-smap.onrender.com',
    'http://192.168.1.50:8000',
  ]) {
    assert.equal(validateBackendUrl(badUrl, prod).isValid, false, `${badUrl} must be rejected in prod`);
  }

  // Dev preserves LAN, emulator, and dev tunnels cleanly
  const dev = { isDev: true, isProd: false };
  assert.equal(validateBackendUrl('http://10.0.2.2:8000', dev).isValid, true);
  assert.equal(validateBackendUrl('https://dev-tunnel.trycloudflare.com', dev).isValid, true);
});

test('Phase 8.8.105 AUD-019 Android: package.json declares compatible expo-file-system and privacy client avoids enumeration query', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ANDROID_ROOT, 'package.json'), 'utf8'));
  assert.ok(pkg.dependencies['expo-file-system'], 'android/package.json must directly declare expo-file-system');
  assert.match(pkg.dependencies['expo-file-system'], /^~?58\./);

  const pdfPassCode = fs.readFileSync(path.join(SRC_DIR, 'utils', 'pdfPass.js'), 'utf8');
  assert.ok(pdfPassCode.includes("expo-file-system/legacy"), 'pdfPass.js legacy import must remain intact');

  const apiCode = fs.readFileSync(path.join(SRC_DIR, 'services', 'api.js'), 'utf8');
  assert.ok(!apiCode.includes('?subject_key=${encodeURIComponent(subjectKey)}'), 'Android fetchPrivacyPolicy must not query arbitrary subject_key');
});


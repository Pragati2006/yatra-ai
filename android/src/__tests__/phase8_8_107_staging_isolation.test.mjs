


import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { registerHooks } from 'node:module';

const asyncStore = new Map();
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      specifier === '@react-native-async-storage/async-storage' ||
      specifier === 'expo-constants' ||
      specifier === 'expo-secure-store'
    ) {
      return { shortCircuit: true, url: `mock://${specifier.replace(/[^a-z0-9]/gi, '_')}` };
    }
    if (specifier.startsWith('.') && !path.extname(specifier) && context.parentURL?.startsWith('file:')) {
      const parentDir = path.dirname(fileURLToPath(context.parentURL));
      const candidate = path.resolve(parentDir, `${specifier}.js`);
      if (fs.existsSync(candidate)) {
        return { shortCircuit: true, url: new URL(`file:///${candidate.replace(/\\/g, '/')}`).href };
      }
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url === 'mock://_react_native_async_storage_async_storage') {
      globalThis.__MOCK_ASYNC_107__ = asyncStore;
      return {
        shortCircuit: true,
        format: 'module',
        source: `
          const m = () => globalThis.__MOCK_ASYNC_107__;
          export default {
            getItem: async (k) => (m().has(k) ? m().get(k) : null),
            setItem: async (k, v) => { m().set(k, String(v)); },
            removeItem: async (k) => { m().delete(k); },
            multiRemove: async (ks) => { ks.forEach((k) => m().delete(k)); },
          };
        `,
      };
    }
    if (url === 'mock://expo_constants') {
      return {
        shortCircuit: true,
        format: 'module',
        source: `export default { expoConfig: { extra: { apiUrl: 'https://yatra-ai-smap.onrender.com' } } };`,
      };
    }
    if (url === 'mock://expo_secure_store') {
      return {
        shortCircuit: true,
        format: 'module',
        source: `export const getItemAsync = async () => null; export const setItemAsync = async () => {}; export const deleteItemAsync = async () => {};`,
      };
    }
    return nextLoad(url, context);
  },
});

const {
  DEFAULT_PRODUCTION_BACKEND_HOST,
  isApprovedHost,
  validateBackendUrl,
} = await import('../utils/urlValidator.js');
const {
  DEFAULT_PRODUCTION_BACKEND,
  getAllowedProductionHosts,
  getInitialDefaultBackend,
} = await import('../services/api.js');

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SRC_DIR = path.resolve(__dirname, '..');
const ANDROID_ROOT = path.resolve(SRC_DIR, '..');

test('Phase 8.8.107 Android: staging validator rejects production backend, localhost, HTTP & wildcards', () => {
  const stagingOpts = {
    isDev: false,
    isProd: false,
    isStaging: true,
    allowedHosts: ['yatra-ai-staging.onrender.com'],
  };

  assert.equal(validateBackendUrl('', stagingOpts).isValid, false);
  assert.equal(isApprovedHost(DEFAULT_PRODUCTION_BACKEND_HOST, stagingOpts), false);
  assert.equal(validateBackendUrl('https://yatra-ai-smap.onrender.com', stagingOpts).isValid, false);
  assert.equal(validateBackendUrl('https://other-app.onrender.com', stagingOpts).isValid, false);
  assert.equal(validateBackendUrl('http://yatra-ai-staging.onrender.com', stagingOpts).isValid, false);
  assert.equal(validateBackendUrl('http://10.0.2.2:8000', stagingOpts).isValid, false);
  assert.equal(validateBackendUrl('https://yatra-ai-staging.onrender.com:8443', stagingOpts).isValid, false);
  assert.equal(validateBackendUrl('https://*.onrender.com', stagingOpts).isValid, false);
  assert.equal(validateBackendUrl('https://user:pass@yatra-ai-staging.onrender.com', stagingOpts).isValid, false);
  assert.equal(validateBackendUrl('https://<your-yatra-ai-staging-backend>.onrender.com', stagingOpts).isValid, false);
  assert.equal(validateBackendUrl('not-a-valid-url', stagingOpts).isValid, false);

  const valid = validateBackendUrl('https://yatra-ai-staging.onrender.com/', stagingOpts);
  assert.equal(valid.isValid, true);
  assert.equal(valid.baseUrl, 'https://yatra-ai-staging.onrender.com');
});

test('Phase 8.8.107 Android: getInitialDefaultBackend fails closed in staging & preserves production default', () => {
  assert.equal(
    getInitialDefaultBackend({ isStaging: true, isProd: false, envApiUrl: '' }),
    '',
    'Unset staging URL must not fall back to production backend'
  );
  assert.equal(
    getInitialDefaultBackend({ isStaging: true, isProd: false, envApiUrl: 'https://yatra-ai-smap.onrender.com' }),
    '',
    'Staging build must reject production backend URL'
  );
  assert.deepEqual(
    getAllowedProductionHosts({ isStaging: true, envApiUrl: 'https://yatra-ai-smap.onrender.com' }),
    [],
    'Staging allowed hosts must never include yatra-ai-smap.onrender.com'
  );
  assert.equal(
    getInitialDefaultBackend({ isStaging: true, isProd: false, envApiUrl: 'https://yatra-ai-staging.onrender.com' }),
    'https://yatra-ai-staging.onrender.com'
  );

  // Production fallback remains strictly intact
  assert.equal(
    getInitialDefaultBackend({ isStaging: false, isProd: true, envApiUrl: '' }),
    DEFAULT_PRODUCTION_BACKEND
  );
});

test('Phase 8.8.107 Android: eas.json defines isolated staging profile & preserves package identity', () => {
  const eas = JSON.parse(fs.readFileSync(path.join(ANDROID_ROOT, 'eas.json'), 'utf8'));
  const appJson = JSON.parse(fs.readFileSync(path.join(ANDROID_ROOT, 'app.json'), 'utf8'));

  assert.equal(appJson.expo.android.package, 'com.yatra.ai');
  assert.ok(eas.build.staging, 'eas.json must define build.staging profile');
  assert.equal(eas.build.staging.env.EXPO_PUBLIC_APP_ENV, 'staging');
  assert.notEqual(
    eas.build.staging.env.EXPO_PUBLIC_API_URL,
    'https://yatra-ai-smap.onrender.com',
    'eas.json staging profile must not default to production URL'
  );
  assert.equal(eas.build.production.env.EXPO_PUBLIC_API_URL, 'https://yatra-ai-smap.onrender.com');
});

test('Phase 8.8.116 Android: dynamic app.config.js strips production API URL in staging while preserving prod & dev', async () => {
  const appJson = JSON.parse(fs.readFileSync(path.join(ANDROID_ROOT, 'app.json'), 'utf8'));
  const mod = await import(`file:///${path.join(ANDROID_ROOT, 'app.config.js').replace(/\\/g, '/')}?t=${Date.now()}`);
  const resolveConfig = mod.default || mod;

  const origEnv = process.env.EXPO_PUBLIC_APP_ENV;
  const origUrl = process.env.EXPO_PUBLIC_API_URL;
  try {
    // 1. Staging with unset EXPO_PUBLIC_API_URL -> zero prod URL anywhere in resolved JSON
    process.env.EXPO_PUBLIC_APP_ENV = 'staging';
    process.env.EXPO_PUBLIC_API_URL = '';
    const stgUnset = resolveConfig({ config: appJson.expo });
    assert.equal(stgUnset.android.package, 'com.yatra.ai');
    assert.equal(stgUnset.extra.appEnv, 'staging');
    assert.equal(stgUnset.extra.apiUrl, undefined);
    assert.equal(JSON.stringify(stgUnset).includes('yatra-ai-smap.onrender.com'), false);

    // 2. Staging with accidental prod URL -> prod URL stripped cleanly
    process.env.EXPO_PUBLIC_API_URL = 'https://yatra-ai-smap.onrender.com';
    const stgProdAttempt = resolveConfig({ config: appJson.expo });
    assert.equal(stgProdAttempt.extra.apiUrl, undefined);
    assert.equal(JSON.stringify(stgProdAttempt).includes('yatra-ai-smap.onrender.com'), false);

    // 3. Staging with valid HTTPS staging URL -> preserved in extra.apiUrl
    process.env.EXPO_PUBLIC_API_URL = 'https://yatra-ai-staging.onrender.com/';
    const stgValid = resolveConfig({ config: appJson.expo });
    assert.equal(stgValid.extra.appEnv, 'staging');
    assert.equal(stgValid.extra.apiUrl, 'https://yatra-ai-staging.onrender.com');

    // 4. Production preserves production API URL & identity
    process.env.EXPO_PUBLIC_APP_ENV = 'production';
    process.env.EXPO_PUBLIC_API_URL = '';
    const prodCfg = resolveConfig({ config: appJson.expo });
    assert.equal(prodCfg.extra.appEnv, 'production');
    assert.equal(prodCfg.extra.apiUrl, 'https://yatra-ai-smap.onrender.com');

    // 5. Development preserves local URL cleanly
    process.env.EXPO_PUBLIC_APP_ENV = 'development';
    process.env.EXPO_PUBLIC_API_URL = 'http://10.0.2.2:8000';
    const devCfg = resolveConfig({ config: appJson.expo });
    assert.equal(devCfg.extra.appEnv, 'development');
    assert.equal(devCfg.extra.apiUrl, 'http://10.0.2.2:8000');
  } finally {
    if (origEnv === undefined) delete process.env.EXPO_PUBLIC_APP_ENV;
    else process.env.EXPO_PUBLIC_APP_ENV = origEnv;
    if (origUrl === undefined) delete process.env.EXPO_PUBLIC_API_URL;
    else process.env.EXPO_PUBLIC_API_URL = origUrl;
  }
});
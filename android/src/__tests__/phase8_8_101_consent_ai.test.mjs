import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { registerHooks } from 'node:module';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SRC_DIR = path.resolve(__dirname, '..');

const asyncStore = new Map();
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '@react-native-async-storage/async-storage') {
      return { shortCircuit: true, url: 'mock://async-storage-88101' };
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url === 'mock://async-storage-88101') {
      globalThis.__MOCK_ASYNC_88101__ = asyncStore;
      return {
        shortCircuit: true,
        format: 'module',
        source: `
          const m = () => globalThis.__MOCK_ASYNC_88101__;
          export default {
            getItem: async (k) => (m().has(k) ? m().get(k) : null),
            setItem: async (k, v) => { m().set(k, String(v)); },
            removeItem: async (k) => { m().delete(k); },
            multiRemove: async (ks) => { ks.forEach((k) => m().delete(k)); },
          };
        `,
      };
    }
    return nextLoad(url, context);
  },
});

const {
  AI_DISCLOSURE_VERSION,
  hasAcceptedCurrentAiDisclosure,
  getMobileAiConsentToken,
  setMobileAiDisclosureAck,
  clearMobileConsentRecords,
} = await import('../utils/privacyConfig.js');

test('Phase 8.8.101 Android: privacyConfig tracks signed AI consent token & re-prompts on version mismatch', async () => {
  await clearMobileConsentRecords();
  assert.equal(await hasAcceptedCurrentAiDisclosure(), false);
  assert.equal(await getMobileAiConsentToken(), null);

  await setMobileAiDisclosureAck('2025-01-01-stale', 'stale.tok');
  assert.equal(await hasAcceptedCurrentAiDisclosure(), false);
  assert.equal(await getMobileAiConsentToken(), null);

  await setMobileAiDisclosureAck(AI_DISCLOSURE_VERSION, 'valid.ai.tok');
  assert.equal(await hasAcceptedCurrentAiDisclosure(), true);
  assert.equal(await getMobileAiConsentToken(), 'valid.ai.tok');
});

test('Phase 8.8.101 Android: api.js attaches X-AI-Consent-Token & itinerary screens gate Groq calls', () => {
  const apiCode = fs.readFileSync(path.join(SRC_DIR, 'services', 'api.js'), 'utf8');
  assert.ok(apiCode.includes("requestHeaders['X-AI-Consent-Token'] = aiTok"), 'Android api.js must attach X-AI-Consent-Token');
  assert.ok(apiCode.includes('setMobileAiDisclosureAck('), 'Android recordPolicyConsent must persist returned ai_consent_token');

  const itinScreen = fs.readFileSync(path.join(SRC_DIR, 'screens', 'ItineraryScreen.jsx'), 'utf8');
  assert.ok(itinScreen.includes('hasAcceptedCurrentAiDisclosure'), 'ItineraryScreen must gate Groq edit preview on AI disclosure consent');
  assert.ok(itinScreen.includes('android-itin-ai-disclosure-accept-btn'), 'ItineraryScreen must render AI disclosure modal');

  const itinsScreen = fs.readFileSync(path.join(SRC_DIR, 'screens', 'ItinerariesScreen.jsx'), 'utf8');
  assert.ok(itinsScreen.includes('hasAcceptedCurrentAiDisclosure'), 'ItinerariesScreen must support AI disclosure gating for AI-backed generation');
});


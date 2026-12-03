/**
 * frontend/src/__tests__/phase8_8_81_pdf_wording.test.mjs
 * Verifies Phase 8.8.81 PDF wording compliance (RISK-80-02):
 * "OFFICIAL BOOKING REFERENCE:" replaced with "SIMULATED BOOKING REFERENCE:"
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

describe('Phase 8.8.81: Web PDF Wording Compliance', () => {
  it('pdfGenerator.js uses SIMULATED BOOKING REFERENCE and removes OFFICIAL BOOKING REFERENCE', () => {
    const srcPath = path.resolve(__dirname, '..', 'utils', 'pdfGenerator.js');
    const code = fs.readFileSync(srcPath, 'utf8');
    assert.ok(code.includes('SIMULATED BOOKING REFERENCE:'), 'Missing SIMULATED BOOKING REFERENCE wording');
    assert.ok(!code.includes('OFFICIAL BOOKING REFERENCE:'), 'Legacy OFFICIAL BOOKING REFERENCE wording must not exist');
    assert.ok(code.includes('NOT AN OFFICIAL SHRINE BOARD BOOKING'), 'Existing demo disclaimer must remain intact');
  });
});


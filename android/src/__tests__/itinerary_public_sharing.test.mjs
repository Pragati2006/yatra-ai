import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SRC_DIR = path.resolve(__dirname, '..');

describe('Android Public Itinerary Sharing & Preservation', () => {
  it('1. Android api.js sends access_mode and locks PUBLIC_READ links to VIEWER', () => {
    const apiSrc = fs.readFileSync(path.join(SRC_DIR, 'services', 'api.js'), 'utf8');
    assert.ok(apiSrc.includes("accessMode = 'COLLAB_INVITE'"), 'createItineraryInvite must accept accessMode');
    assert.ok(apiSrc.includes("accessMode === 'PUBLIC_READ' ? 'VIEWER' : role"), 'PUBLIC_READ shares must lock role to VIEWER');
    assert.ok(apiSrc.includes('access_mode: accessMode'), 'Request body must send access_mode');
  });

  it('2. ItineraryScreen.jsx supports generating & sharing browser-openable PUBLIC_READ URLs without exposing raw tokens', () => {
    const screenSrc = fs.readFileSync(path.join(SRC_DIR, 'screens', 'ItineraryScreen.jsx'), 'utf8');
    assert.ok(screenSrc.includes('Public Web Link (No App Needed)'), 'Must offer Public Web Link toggle');
    assert.ok(screenSrc.includes('Collaborator Invite'), 'Must preserve Collaborator Invite option');
    assert.ok(screenSrc.includes('latestInvite.share_url || latestInvite.invite_url'), 'Must prefer browser share_url');
    assert.ok(!screenSrc.includes('Token (${latestInvite.role}): ${latestInvite.invite_token}'), 'Must not dump raw secret token label');
    assert.ok(!screenSrc.includes('Join my Vaishno Devi Yatra itinerary:'), 'Must not hardcode Vaishno Devi in share sheet text');
    assert.ok(screenSrc.includes('View my ${tripName} itinerary in any browser:'), 'Public share message should point recipients to any browser');
    assert.ok(screenSrc.includes('revokeItineraryInvite') && screenSrc.includes('Revoke'), 'Must keep Revoke button');
  });
});


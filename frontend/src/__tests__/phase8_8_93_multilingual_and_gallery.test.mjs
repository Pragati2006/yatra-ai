import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import {
  buildDestinationPhotoList,
  filterWorkingPhotos,
  clampPhotoIndex,
  getStepPhotoIndex,
  formatPhotoCounter,
} from '../utils/destinationGallery.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FRONTEND_ROOT = path.resolve(__dirname, '..', '..');
const REPO_ROOT = path.resolve(FRONTEND_ROOT, '..');

test('Phase 8.8.93 Web Gallery: supports multi-photo lists, relative asset encoding, Next/Prev stepping, and error filtering', () => {
  const place = {
    name: 'Ardhkuwari Cave',
    image: 'assets/images/places/ardhkuwari cave.jpg',
    image_gallery: [
      { image_url: 'https://upload.wikimedia.org/a1.jpg', attribution: 'Author A' },
      { image_url: 'https://upload.wikimedia.org/a2.jpg', attribution: 'Author B' },
    ],
  };

  const photos = buildDestinationPhotoList(place);
  assert.equal(photos.length, 3);
  assert.equal(photos[2].url, '/assets/images/places/ardhkuwari%20cave.jpg');
  assert.equal(formatPhotoCounter(0, photos.length), '1 / 3');
  assert.equal(formatPhotoCounter(getStepPhotoIndex(0, 1, photos.length), photos.length), '2 / 3');

  const working = filterWorkingPhotos(photos, ['https://upload.wikimedia.org/a2.jpg']);
  assert.equal(working.length, 2);
  assert.equal(clampPhotoIndex(2, working.length), 1);
  assert.equal(formatPhotoCounter(clampPhotoIndex(2, working.length), working.length), '2 / 2');
});

test('Phase 8.8.93 Web: SightseeingCard & Home detail modal expose swipe/keyboard/Prev-Next gallery and AIChat forwards auto', () => {
  const cardCode = fs.readFileSync(path.join(FRONTEND_ROOT, 'src', 'components', 'SightseeingCard.jsx'), 'utf8');
  assert.ok(cardCode.includes('lightbox-prev-btn') && cardCode.includes('lightbox-next-btn') && cardCode.includes('lightbox-counter'), 'SightseeingCard lightbox includes counter and navigation buttons');
  assert.ok(cardCode.includes('onTouchStart') && cardCode.includes('onPointerDown') && cardCode.includes("ev.key === 'ArrowRight'"), 'SightseeingCard supports touch, pointer swipe, and keyboard arrows');
  assert.equal((cardCode.match(/onClick=\{/g) || []).length > 0 && !cardCode.includes('onClick={onToggleSelect}'), true, 'SightseeingCard removes duplicate onClick attribute');

  const homeCode = fs.readFileSync(path.join(FRONTEND_ROOT, 'src', 'pages', 'Home.jsx'), 'utf8');
  assert.ok(homeCode.includes('home-modal-photo-counter') && homeCode.includes('home-modal-prev-photo') && homeCode.includes('home-modal-next-photo'), 'Home detail modal supports multi-photo navigation');

  const aiChatCode = fs.readFileSync(path.join(FRONTEND_ROOT, 'src', 'components', 'AIChat.jsx'), 'utf8');
  assert.ok(aiChatCode.includes("conversation_language: chatLanguagePref || 'auto'"), 'Web AIChat sends explicit auto language when Auto-Detect is chosen');
});

test('Phase 8.8.93 Strict Exclusion: chat photo files MessageItem.jsx and DestinationGalleryCard.jsx are untouched', () => {
  const diffOut = execSync('git diff --name-only', { cwd: REPO_ROOT, encoding: 'utf8' });
  const changed = diffOut.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  assert.ok(!changed.some((f) => f.endsWith('MessageItem.jsx') || f.endsWith('DestinationGalleryCard.jsx')), `Chat photo files must remain untouched! Modified: ${changed.join(', ')}`);
});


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
const ANDROID_ROOT = path.resolve(__dirname, '..', '..');
const REPO_ROOT = path.resolve(ANDROID_ROOT, '..');

test('Phase 8.8.93 Android Gallery: builds, deduplicates, steps, and formats position indicator across multiple photos', () => {
  const spot = {
    id: 'patnitop',
    name: 'Patnitop',
    image_url: 'https://cdn.example.com/patnitop-1.jpg',
    image_gallery: [
      { id: 'p1', image_url: 'https://cdn.example.com/patnitop-1.jpg', thumbnail_url: 'https://cdn.example.com/patnitop-1-t.jpg', attribution: 'Photo One' },
      { id: 'p2', image_url: 'https://cdn.example.com/patnitop-2.jpg', thumbnail_url: 'https://cdn.example.com/patnitop-2-t.jpg', attribution: 'Photo Two' },
      { id: 'p3', image_url: 'https://cdn.example.com/patnitop-3.jpg', thumbnail_url: 'https://cdn.example.com/patnitop-3-t.jpg', attribution: 'Photo Three' },
    ],
  };

  const photos = buildDestinationPhotoList(spot);
  assert.equal(photos.length, 3);
  assert.equal(formatPhotoCounter(0, photos.length), '1 / 3');

  const idx1 = getStepPhotoIndex(0, 1, photos.length);
  assert.equal(idx1, 1);
  assert.equal(formatPhotoCounter(idx1, photos.length), '2 / 3');

  const idx2 = getStepPhotoIndex(idx1, 1, photos.length);
  assert.equal(formatPhotoCounter(idx2, photos.length), '3 / 3');

  const wrapNext = getStepPhotoIndex(idx2, 1, photos.length);
  assert.equal(wrapNext, 0);

  const wrapPrev = getStepPhotoIndex(0, -1, photos.length);
  assert.equal(wrapPrev, 2);
});

test('Phase 8.8.93 Android Gallery: excludes broken/unavailable photos from active count and clamps index cleanly', () => {
  const photos = buildDestinationPhotoList({
    name: 'Charan Paduka',
    image_gallery: [
      { image_url: 'https://cdn.example.com/ok-1.jpg' },
      { image_url: 'https://cdn.example.com/broken-2.jpg' },
      { image_url: 'https://cdn.example.com/ok-3.jpg' },
    ],
  });
  const working = filterWorkingPhotos(photos, ['https://cdn.example.com/broken-2.jpg']);
  assert.equal(working.length, 2);
  assert.equal(clampPhotoIndex(2, working.length), 1);
  assert.equal(formatPhotoCounter(clampPhotoIndex(2, working.length), working.length), '2 / 2');

  const single = buildDestinationPhotoList({
    name: 'Single Site',
    image_gallery: [{ image_url: 'https://cdn.example.com/single.jpg' }],
  });
  assert.equal(single.length, 1);
  assert.equal(getStepPhotoIndex(0, 1, single.length), 0);
  assert.equal(formatPhotoCounter(0, single.length), '1 / 1');
});

test('Phase 8.8.93 Android: TourismCard wires swipeable pager, Prev/Next, counter, error pruning, and api.js preserves auto switch', () => {
  const cardCode = fs.readFileSync(path.join(ANDROID_ROOT, 'src', 'components', 'TourismCard.jsx'), 'utf8');
  assert.ok(cardCode.includes('ScrollView') && cardCode.includes('pagingEnabled'), 'TourismCard enables horizontal swipe paging');
  assert.ok(cardCode.includes('tourism-gallery-counter') && cardCode.includes('tourism-gallery-prev') && cardCode.includes('tourism-gallery-next'), 'TourismCard exposes counter and Prev/Next buttons');
  assert.ok(cardCode.includes('resizeMode="contain"'), 'TourismCard preserves contain aspect ratio inside lightbox');
  assert.ok(cardCode.includes('markGalleryPhotoFailed'), 'TourismCard excludes failed photos from active gallery');

  const apiCode = fs.readFileSync(path.join(ANDROID_ROOT, 'src', 'services', 'api.js'), 'utf8');
  assert.ok(apiCode.includes("conversation_language: messageData.conversation_language || 'auto'"), 'Android sendChat preserves auto override');
  assert.ok(!apiCode.includes("messageData.conversation_language !== 'auto'"), 'Android sendChat no longer strips auto language');
});

test('Phase 8.8.93 Strict Exclusion: chat photo rendering in ChatBubble.jsx remains untouched outside AUD-014 link validation', () => {
  const diffOut = execSync('git diff -U0 -- android/src/components/ChatBubble.jsx', { cwd: REPO_ROOT, encoding: 'utf8' });
  const changedLines = diffOut
    .split(/\r?\n/)
    .filter((line) => (line.startsWith('+') || line.startsWith('-')) && !line.startsWith('+++') && !line.startsWith('---'));
  for (const line of changedLines) {
    assert.ok(
      line.includes('openExternalUrlSafely') || line.includes('Linking') || line.includes("from 'react-native'"),
      `Only AUD-014 external link validation may change in ChatBubble.jsx! Unexpected diff line: ${line}`
    );
  }
});


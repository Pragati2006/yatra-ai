/**
 * Shared destination photo gallery helpers for Web destination cards & detail modals.
 * Strictly used for non-chat destination catalogues (never chat message photos).
 */

export function formatWebImagePath(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) return trimmed;
  const clean = trimmed.startsWith('/') ? trimmed.slice(1) : trimmed;
  return '/' + encodeURI(clean);
}

export function buildDestinationPhotoList(place, formatFn = formatWebImagePath) {
  if (!place || typeof place !== 'object') return [];
  const rawGallery = Array.isArray(place.image_gallery) ? place.image_gallery : [];
  const items = [];
  const seenUrls = new Set();

  const pushPhoto = (rawUrl, meta = {}) => {
    const resolved = formatFn(rawUrl);
    if (!resolved) return;
    if (seenUrls.has(resolved)) return;
    seenUrls.add(resolved);
    items.push({
      id: meta.id || `photo-${items.length}`,
      url: resolved,
      thumbnailUrl: formatFn(meta.thumbnail_url || rawUrl) || resolved,
      title: meta.title || place.name || 'Destination Photo',
      attribution: meta.attribution || 'Verified Tourism Photograph',
      sourcePageUrl: meta.source_page_url || null,
    });
  };

  for (const g of rawGallery) {
    if (!g) continue;
    if (typeof g === 'string') {
      pushPhoto(g);
    } else if (typeof g === 'object') {
      const candidate = g.image_url || g.thumbnail_url || g.url;
      pushPhoto(candidate, g);
    }
  }

  if (place.image_url) {
    pushPhoto(place.image_url, {
      title: place.name,
      attribution: rawGallery[0]?.attribution || 'Verified Tourism Photograph',
      source_page_url: rawGallery[0]?.source_page_url || null,
    });
  }

  if (place.image) {
    pushPhoto(place.image, {
      title: place.name,
      attribution: rawGallery[0]?.attribution || 'Verified Tourism Photograph',
    });
  }

  return items;
}

export function filterWorkingPhotos(photos = [], failedUrls = []) {
  const list = Array.isArray(photos) ? photos : [];
  const failed = failedUrls instanceof Set ? failedUrls : new Set(Array.isArray(failedUrls) ? failedUrls : []);
  return list.filter((p) => p && p.url && !failed.has(p.url));
}

export function clampPhotoIndex(index, total) {
  if (!Number.isFinite(total) || total <= 0) return 0;
  const n = Number.isFinite(index) ? Math.trunc(index) : 0;
  if (n < 0) return 0;
  if (n >= total) return total - 1;
  return n;
}

export function getStepPhotoIndex(currentIndex, delta, total) {
  if (!Number.isFinite(total) || total <= 1) return 0;
  const cur = clampPhotoIndex(currentIndex, total);
  return (cur + delta + total) % total;
}

export function formatPhotoCounter(index, total) {
  if (!Number.isFinite(total) || total <= 0) return '0 / 0';
  return `${clampPhotoIndex(index, total) + 1} / ${total}`;
}

/**
 * Parse public shared itinerary token from a browser location object.
 * Supports both clean path URLs (`/shared/<token>`) and query fallbacks (`/?share=<token>`).
 */
export function parseSharedTokenFromLocation(locationLike) {
  if (!locationLike) return null;
  try {
    const pathname = String(locationLike.pathname || '');
    const pathMatch = pathname.match(/^\/shared\/([^/?#]+)\/?$/i);
    if (pathMatch && pathMatch[1]) {
      const decoded = decodeURIComponent(pathMatch[1]).trim();
      return decoded || null;
    }
    const search = String(locationLike.search || '');
    if (search) {
      const qTok = new URLSearchParams(search).get('share');
      if (qTok && String(qTok).trim()) {
        return String(qTok).trim();
      }
    }
  } catch {
    return null;
  }
  return null;
}

export function buildAppHomeUrl(locationLike) {
  try {
    const url = new URL(locationLike?.href || 'http://localhost/');
    if (/^\/shared\/[^/]+\/?$/i.test(url.pathname)) {
      url.pathname = '/';
    }
    url.searchParams.delete('share');
    const qs = url.searchParams.toString();
    return `${url.pathname}${qs ? `?${qs}` : ''}`;
  } catch {
    return '/';
  }
}


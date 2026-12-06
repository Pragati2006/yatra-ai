import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildAppHomeUrl, parseSharedTokenFromLocation } from '../utils/shareLink.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SRC_DIR = path.resolve(__dirname, '..');

describe('Web Public Itinerary Sharing & Route Parsing', () => {
  it('1. parseSharedTokenFromLocation handles /shared/<token>, trailing slash, ?share=<token>, and ignores normal routes', () => {
    assert.equal(
      parseSharedTokenFromLocation({ pathname: '/shared/abc123_XYZ-token', search: '' }),
      'abc123_XYZ-token'
    );
    assert.equal(
      parseSharedTokenFromLocation({ pathname: '/shared/encoded%20tok/', search: '' }),
      'encoded tok'
    );
    assert.equal(
      parseSharedTokenFromLocation({ pathname: '/', search: '?share=queryTok99&foo=bar' }),
      'queryTok99'
    );
    assert.equal(parseSharedTokenFromLocation({ pathname: '/', search: '?invite=collab123' }), null);
    assert.equal(parseSharedTokenFromLocation({ pathname: '/shared/', search: '' }), null);

    assert.equal(
      buildAppHomeUrl({ href: 'https://yatra-ai.pages.dev/shared/tok123?share=tok123' }),
      '/'
    );
  });

  it('2. api.js supports accessMode in createItineraryInvite and credential-isolated fetchPublicSharedItinerary', () => {
    const apiSrc = fs.readFileSync(path.join(SRC_DIR, 'services', 'api.js'), 'utf8');
    assert.ok(apiSrc.includes('export const fetchPublicSharedItinerary'), 'Must export fetchPublicSharedItinerary');
    assert.ok(apiSrc.includes('/api/itineraries/shared/'), 'Must call GET /api/itineraries/shared/{token}');
    assert.ok(apiSrc.includes('withCredentials: false'), 'Public fetch must not send cookies/credentials');
    assert.ok(apiSrc.includes("accessMode = 'COLLAB_INVITE'") && apiSrc.includes('access_mode: accessMode'));
  });

  it('3. App.jsx renders SharedItineraryView for public share URLs without forcing AuthModal or clearing guest drafts', () => {
    const appSrc = fs.readFileSync(path.join(SRC_DIR, 'App.jsx'), 'utf8');
    assert.ok(appSrc.includes('SharedItineraryView'), 'App.jsx must import SharedItineraryView');
    assert.ok(appSrc.includes('parseSharedTokenFromLocation'), 'App.jsx must parse /shared/<token> links');
    assert.ok(appSrc.includes('if (publicShareToken)'), 'App.jsx must short-circuit into public viewer when shared token exists');
    assert.ok(appSrc.includes('pendingInviteToken'), 'Authenticated collaborator invite handling must remain intact');
  });

  it('4. SharedItineraryView.jsx displays permitted trip info, error states, and privacy notice without app requirement', () => {
    const viewSrc = fs.readFileSync(path.join(SRC_DIR, 'components', 'SharedItineraryView.jsx'), 'utf8');
    for (const marker of [
      'fetchPublicSharedItinerary',
      'shared-itinerary-view',
      'shared-itinerary-title',
      'shared-itinerary-destinations',
      'shared-itinerary-dates',
      'shared-itinerary-duration',
      'shared-travel-summary',
      'shared-sightseeing-list',
      'shared-day-schedule',
      'shared-itinerary-error',
      'Privacy-protected public link',
    ]) {
      assert.ok(viewSrc.includes(marker), `SharedItineraryView must include ${marker}`);
    }
    assert.ok(!viewSrc.includes('Download Android') && !viewSrc.includes('Play Store'), 'Must not require Android app installation');
  });

  it('5. ItinerariesView.jsx Share modal lets owners choose PUBLIC_READ or COLLAB_INVITE and revoke links', () => {
    const itinSrc = fs.readFileSync(path.join(SRC_DIR, 'components', 'ItinerariesView.jsx'), 'utf8');
    assert.ok(itinSrc.includes('share-mode-select'), 'Share modal must include share mode selector');
    assert.ok(itinSrc.includes('PUBLIC_READ') && itinSrc.includes('COLLAB_INVITE'));
    assert.ok(itinSrc.includes('latestInvite.share_url || latestInvite.invite_url'));
    assert.ok(itinSrc.includes('Revoke Link'));
  });
});


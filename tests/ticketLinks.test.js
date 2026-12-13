import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  scoreTitleMatch,
  parseDistrictMovieLinks,
  parsePvrCatalog,
  extractBookMyShowCandidates,
  resolveAllTicketLinks,
  _resetTicketLinkCachesForTests,
} from '../lib/ticketLinks.js';
import ticketLinksHandler from '../api/ticket-links.js';

function createMockRes() {
  const headers = new Map();
  let statusCode = 200;
  let body = null;
  const res = {
    setHeader(k, v) { headers.set(String(k).toLowerCase(), v); },
    getHeader(k) { return headers.get(String(k).toLowerCase()); },
    removeHeader(k) { headers.delete(String(k).toLowerCase()); },
    status(c) { statusCode = c; return res; },
    json(b) { body = b; return res; },
    end(b) { body = b; return res; },
    _get() { return { statusCode, headers: Object.fromEntries(headers), body }; },
  };
  return res;
}

describe('Movie-specific ticket deep-linking (lib/ticketLinks + api/ticket-links)', () => {
  const origFetch = globalThis.fetch;

  beforeEach(() => {
    _resetTicketLinkCachesForTests();
  });

  afterEach(() => {
    globalThis.fetch = origFetch;
    vi.restoreAllMocks();
  });

  it('scores exact, subtitle, and language-suffixed matches accurately while rejecting sequel mismatches', () => {
    expect(scoreTitleMatch('Maatrubhumi: May War Rest in Peace', 'MAATRUBHUMI MAY WAR REST IN PEACE (HINDI)')).toBe(1);
    expect(scoreTitleMatch('Dune: Part Three', 'dune part three')).toBe(1);
    expect(scoreTitleMatch('Maatrubhumi: May War Rest in Peace', 'Maatrubhumi')).toBeGreaterThanOrEqual(0.84);
    expect(scoreTitleMatch('Drishyam 3', 'Drishyam 2')).toBe(0);
    expect(scoreTitleMatch('Avengers: Doomsday', 'Hubballi Hunters')).toBe(0);
  });

  it('parses District, PVR INOX, and BookMyShow direct movie URLs', () => {
    const district = parseDistrictMovieLinks(
      '<a href="/movies/maatrubhumi-may-war-rest-in-peace-movie-tickets-in-bengaluru-MV224797">Book</a>',
      'bengaluru'
    );
    expect(district).toHaveLength(1);
    expect(district[0].url).toBe('https://www.district.in/movies/maatrubhumi-may-war-rest-in-peace-movie-tickets-in-bengaluru-MV224797');

    const pvr = parsePvrCatalog(
      { output: { mv: [{ id: '36141', n: 'MAATRUBHUMI MAY WAR REST IN PEACE', filmName: 'MAATRUBHUMI MAY WAR REST IN PEACE (HINDI)' }] } },
      'Bengaluru'
    );
    expect(pvr).toHaveLength(1);
    expect(pvr[0].url).toBe('https://www.pvrcinemas.com/moviesessions/Bengaluru/MAATRUBHUMI-MAY-WAR-REST-IN-PEACE/36141');

    const bms = extractBookMyShowCandidates(
      '<a href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fin.bookmyshow.com%2Fmovies%2Fkanker%2Fmaatrubhumi-may-war-rest-in-peace%2FET00452351">BMS</a>'
    );
    expect(bms).toHaveLength(1);
    expect(bms[0]).toMatchObject({ slug: 'maatrubhumi-may-war-rest-in-peace', code: 'ET00452351' });
  });

  it('resolves all three platforms into city-scoped direct movie URLs and falls back cleanly on failures', async () => {
    globalThis.fetch = vi.fn(async (url) => {
      const s = String(url);
      if (s.includes('district.in')) {
        return new Response('<a href="/movies/dune-part-three-movie-tickets-in-mumbai-MV176700">Dune</a>', { status: 200 });
      }
      if (s.includes('pvrcinemas.com')) {
        return new Response(JSON.stringify({ output: { mv: [{ id: '35313', n: 'DUNE PART THREE' }] } }), { status: 200 });
      }
      if (s.includes('duckduckgo.com')) {
        return new Response('https://in.bookmyshow.com/movies/jaipur/dune-part-three/ET00499999', { status: 200 });
      }
      return new Response('', { status: 404 });
    });

    const resolved = await resolveAllTicketLinks({ title: 'Dune: Part Three', city: 'mumbai', year: '2026' });
    expect(resolved.city).toBe('mumbai');
    expect(resolved.platforms).toEqual([
      {
        id: 'bms',
        name: 'BookMyShow',
        badge: 'BMS',
        url: 'https://in.bookmyshow.com/movies/mumbai/dune-part-three/ET00499999',
        direct: true,
      },
      {
        id: 'district',
        name: 'District by Zomato',
        badge: 'DST',
        url: 'https://www.district.in/movies/dune-part-three-movie-tickets-in-mumbai-MV176700',
        direct: true,
      },
      {
        id: 'pvr',
        name: 'PVR INOX',
        badge: 'PVR',
        url: 'https://www.pvrcinemas.com/moviesessions/Mumbai/DUNE-PART-THREE/35313',
        direct: true,
      },
    ]);

    // Verify clean fallback when all upstreams reject
    _resetTicketLinkCachesForTests();
    globalThis.fetch = vi.fn(async () => { throw new Error('network down'); });
    const fallback = await resolveAllTicketLinks({ title: 'Unknown Film', city: 'chennai' });
    expect(fallback.platforms.every((p) => !p.direct)).toBe(true);
    expect(fallback.platforms[0].url).toBe('https://in.bookmyshow.com/explore/movies-chennai');
    expect(fallback.platforms[1].url).toBe('https://www.district.in/movies/chennai-movie-tickets');
  });

  it('api/ticket-links validates method/title and sets CDN Cache-Control', async () => {
    const badMethodRes = createMockRes();
    await ticketLinksHandler({ method: 'POST', headers: { host: 'localhost:3000' }, query: {} }, badMethodRes);
    expect(badMethodRes._get().statusCode).toBe(405);

    const missingTitleRes = createMockRes();
    await ticketLinksHandler({ method: 'GET', headers: { host: 'localhost:3000' }, query: {} }, missingTitleRes);
    expect(missingTitleRes._get().statusCode).toBe(400);

    globalThis.fetch = vi.fn(async (url) => {
      const s = String(url);
      if (s.includes('district.in')) {
        return new Response('<a href="/movies/eetha-movie-tickets-in-bengaluru-MV224797">Eetha</a>', { status: 200 });
      }
      if (s.includes('pvrcinemas.com')) {
        return new Response(JSON.stringify({ output: { mv: [{ id: '37685', n: 'EETHA' }] } }), { status: 200 });
      }
      return new Response('', { status: 200 });
    });

    const okRes = createMockRes();
    await ticketLinksHandler(
      { method: 'GET', headers: { host: 'localhost:3000', 'x-vercel-forwarded-for': '10.0.0.5' }, query: { title: 'Eetha', city: 'bengaluru' } },
      okRes
    );
    const out = okRes._get();
    expect(out.statusCode).toBe(200);
    expect(out.headers['cache-control']).toContain('s-maxage=1800');
    expect(out.body.ok).toBe(true);
    expect(out.body.platforms.find((p) => p.id === 'district').direct).toBe(true);
    expect(out.body.platforms.find((p) => p.id === 'pvr').direct).toBe(true);
  });
});

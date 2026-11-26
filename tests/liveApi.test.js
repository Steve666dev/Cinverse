import { describe, it, expect, vi, afterEach } from 'vitest';
import { getReleaseStatus } from '../server/verifyMovie.js';
import { formatImdbVotes } from '../server/imdbDataset.js';
import moviesHandler from '../api/movies.js';
import imdbRatingHandler from '../api/imdb-rating.js';
import tmdbProxyHandler from '../api/tmdb.js';
import omdbProxyHandler from '../api/omdb.js';

describe('Live TMDB / OMDb Serverless Endpoints & Fallback Behavior', () => {
  const origTmdb = process.env.TMDB_KEY;
  const origViteTmdb = process.env.VITE_TMDB_API_KEY;
  const origOmdb = process.env.OMDB_API_KEY;
  const origViteOmdb = process.env.VITE_OMDB_API_KEY;

  afterEach(() => {
    vi.unstubAllGlobals();
    process.env.TMDB_KEY = origTmdb;
    process.env.VITE_TMDB_API_KEY = origViteTmdb;
    process.env.OMDB_API_KEY = origOmdb;
    process.env.VITE_OMDB_API_KEY = origViteOmdb;
  });

  const invokeHandler = async (handler, query) => {
    let statusCode = 0;
    let body = null;
    await handler(
      { method: 'GET', query },
      {
        setHeader: () => {},
        status: (c) => {
          statusCode = c;
          return {
            json: (d) => { body = d; },
            end: () => {}
          };
        }
      }
    );
    return { statusCode, body };
  };

  it('formatImdbVotes formats counts cleanly', () => {
    expect(formatImdbVotes(39324)).toBe('39K votes');
    expect(formatImdbVotes(5243)).toBe('5.2K votes');
    expect(formatImdbVotes(690)).toBe('690 votes');
    expect(formatImdbVotes(1200000)).toBe('1.2M votes');
  });

  it('api/movies fetches live TMDB and tolerates OMDb lookup failure', async () => {
    process.env.TMDB_KEY = 'test_tmdb_key';
    process.env.OMDB_API_KEY = 'test_omdb_key';

    vi.stubGlobal('fetch', vi.fn(async (url) => {
      const u = String(url);
      if (u.includes('/discover/movie')) {
        return new Response(JSON.stringify({
          total_pages: 1,
          results: [{ id: 8801, title: 'Live Test Film', poster_path: '/p.jpg' }]
        }), { status: 200 });
      }
      if (u.includes('/movie/8801')) {
        return new Response(JSON.stringify({
          id: 8801,
          title: 'Live Test Film',
          poster_path: '/p.jpg',
          original_language: 'hi',
          release_date: '2026-11-20',
          external_ids: { imdb_id: 'tt9988001' },
          release_dates: {
            results: [{ iso_3166_1: 'IN', release_dates: [{ type: 3, release_date: '2026-11-20' }] }]
          }
        }), { status: 200 });
      }
      if (u.includes('omdbapi.com')) {
        throw new Error('OMDb timeout');
      }
      return new Response('{}', { status: 404 });
    }));

    const { statusCode, body } = await invokeHandler(moviesHandler, { today: '2026-11-24', region: 'IN' });
    expect(statusCode).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.fallback).toBe(false);
    expect(body.movies.length).toBe(1);
    expect(body.movies[0].status).toBe('Released 4 days ago • Now in Theaters');
  });

  it('api/movies falls back to snapshot with recomputed dates when live TMDB fails', async () => {
    process.env.TMDB_KEY = 'test_tmdb_key';
    vi.stubGlobal('fetch', vi.fn(async () => new Response('Upstream error', { status: 500 })));

    const { statusCode, body } = await invokeHandler(moviesHandler, { today: '2026-11-25', region: 'IN' });
    expect(statusCode).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.fallback).toBe(true);
    expect(body.today).toBe('2026-11-25');
    expect(body.movies.length).toBeGreaterThan(0);
    for (const m of body.movies) {
      const expected = getReleaseStatus(m.releaseDate, '2026-11-25').status;
      expect(m.status).toBe(expected);
      expect(m.releaseStatus).toBe(expected);
    }
  });

  it('api/imdb-rating queries OMDb live first and falls back cleanly on OMDb failure', async () => {
    process.env.OMDB_API_KEY = 'test_omdb_key';

    // 1. Live OMDb succeeds first
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      Response: 'True',
      imdbID: 'tt27988879',
      imdbRating: '8.7',
      imdbVotes: '50,120'
    }), { status: 200 })));

    const liveRes = await invokeHandler(imdbRatingHandler, { id: 'tt27988879' });
    expect(liveRes.statusCode).toBe(200);
    expect(liveRes.body.rating).toBe('8.7');
    expect(liveRes.body.votes).toBe('50K votes');
    expect(liveRes.body.source).toBe('omdb-live');

    // 2. OMDb fails -> falls back to static cache
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('Network error'); }));
    const fbRes = await invokeHandler(imdbRatingHandler, { id: 'tt27988879' });
    expect(fbRes.statusCode).toBe(200);
    expect(fbRes.body.ok).toBe(true);
    expect(fbRes.body.fallback).toBe(true);
    expect(parseFloat(fbRes.body.rating)).toBeGreaterThan(0);
  });

  it('api/tmdb enforces path allowlist, rejects non-GET, and strips client api_key', async () => {
    process.env.TMDB_KEY = 'server_secret_tmdb';
    let capturedUrl = '';
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      capturedUrl = String(url);
      return new Response(JSON.stringify({ results: [] }), { status: 200 });
    }));

    const badPath = await invokeHandler(tmdbProxyHandler, { path: 'account/details' });
    expect(badPath.statusCode).toBe(400);

    const traversal = await invokeHandler(tmdbProxyHandler, { path: 'movie/123/../account' });
    expect(traversal.statusCode).toBe(400);

    let postStatus = 0;
    await tmdbProxyHandler(
      { method: 'POST', query: { path: 'discover/movie' } },
      { setHeader: () => {}, status: (c) => { postStatus = c; return { json: () => {}, end: () => {} }; } }
    );
    expect(postStatus).toBe(405);

    const okRes = await invokeHandler(tmdbProxyHandler, {
      path: 'discover/movie',
      api_key: 'CLIENT_EVIL_KEY',
      page: '1'
    });
    expect(okRes.statusCode).toBe(200);
    expect(capturedUrl).toContain('api_key=server_secret_tmdb');
    expect(capturedUrl).not.toContain('CLIENT_EVIL_KEY');
  });

  it('api/omdb enforces i=/t=/y= allowlist and injects server OMDB_API_KEY', async () => {
    process.env.OMDB_API_KEY = 'server_secret_omdb';
    let capturedUrl = '';
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      capturedUrl = String(url);
      return new Response(JSON.stringify({ Response: 'True', Title: 'Test' }), { status: 200 });
    }));

    const rejectSearch = await invokeHandler(omdbProxyHandler, { s: 'batman' });
    expect(rejectSearch.statusCode).toBe(400);

    const rejectBadId = await invokeHandler(omdbProxyHandler, { i: 'notanid' });
    expect(rejectBadId.statusCode).toBe(400);

    const okByTitle = await invokeHandler(omdbProxyHandler, {
      t: 'Interstellar',
      y: '2014',
      apikey: 'CLIENT_EVIL_OMDB'
    });
    expect(okByTitle.statusCode).toBe(200);
    expect(capturedUrl).toContain('apikey=server_secret_omdb');
    expect(capturedUrl).not.toContain('CLIENT_EVIL_OMDB');
  });
});

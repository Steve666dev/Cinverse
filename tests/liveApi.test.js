import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { getReleaseStatus } from '../server/verifyMovie.js';
import { formatImdbVotes } from '../server/imdbDataset.js';
import moviesHandler, { _resetMoviesCacheForTests } from '../api/movies.js';
import imdbRatingHandler from '../api/imdb-rating.js';
import tmdbProxyHandler from '../api/tmdb.js';
import omdbProxyHandler from '../api/omdb.js';
import feedbackHandler from '../api/feedback.js';
import trailerHandler from '../api/trailer.js';
import posterProxyHandler from '../api/poster-proxy.js';
import { _resetRateLimitForTests } from '../lib/rateLimit.js';

describe('Live TMDB / OMDb Serverless Endpoints & Fallback Behavior', () => {
  const origTmdb = process.env.TMDB_KEY;
  const origOmdb = process.env.OMDB_API_KEY;
  const origWebhook = process.env.FEEDBACK_WEBHOOK_URL;
  const origKvUrl = process.env.KV_REST_API_URL;
  const origKvToken = process.env.KV_REST_API_TOKEN;

  beforeEach(() => {
    _resetRateLimitForTests();
    _resetMoviesCacheForTests();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    process.env.TMDB_KEY = origTmdb;
    process.env.OMDB_API_KEY = origOmdb;
    process.env.FEEDBACK_WEBHOOK_URL = origWebhook;
    process.env.KV_REST_API_URL = origKvUrl;
    process.env.KV_REST_API_TOKEN = origKvToken;
  });

  const invokeHandler = async (handler, opts = {}) => {
    const isQueryOnly = !('method' in opts) && !('body' in opts) && !('headers' in opts) && !('query' in opts);
    const req = isQueryOnly
      ? { method: 'GET', query: opts, headers: { 'x-real-ip': '203.0.113.10' } }
      : {
          method: opts.method || 'GET',
          query: opts.query || {},
          body: opts.body,
          headers: opts.headers || { 'x-real-ip': '203.0.113.10' }
        };

    let statusCode = 0;
    let body = null;
    const headers = {};
    await handler(req, {
      setHeader: (k, v) => { headers[String(k).toLowerCase()] = v; },
      status: (c) => {
        statusCode = c;
        return {
          json: (d) => { body = d; },
          send: (d) => { body = d; },
          end: () => {}
        };
      }
    });
    return { statusCode, body, headers };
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
    expect(body.movies[0].status).toBeUndefined();
    expect(body.movies[0].releaseStatus).toBeUndefined();
    expect(getReleaseStatus(body.movies[0].releaseDate, '2026-11-24').status).toBe('Released 4 days ago • Now in Theaters');
  });

  it('api/movies deduplicates 10 concurrent junk-query requests into 1 TMDB discover run', async () => {
    process.env.TMDB_KEY = 'test_tmdb_key';
    process.env.OMDB_API_KEY = '';
    let discoverCalls = 0;

    vi.stubGlobal('fetch', vi.fn(async (url) => {
      const u = String(url);
      if (u.includes('/discover/movie')) {
        discoverCalls += 1;
        await new Promise((r) => setTimeout(r, 20));
        return new Response(JSON.stringify({
          total_pages: 1,
          results: [{ id: 8802, title: 'Dedupe Test Film', poster_path: '/p2.jpg' }]
        }), { status: 200 });
      }
      if (u.includes('/movie/8802')) {
        return new Response(JSON.stringify({
          id: 8802,
          title: 'Dedupe Test Film',
          poster_path: '/p2.jpg',
          original_language: 'hi',
          release_date: '2026-11-24',
          external_ids: { imdb_id: 'tt9988002' },
          release_dates: {
            results: [{ iso_3166_1: 'IN', release_dates: [{ type: 3, release_date: '2026-11-24' }] }]
          }
        }), { status: 200 });
      }
      return new Response('{}', { status: 404 });
    }));

    const calls = Array.from({ length: 10 }, (_, idx) =>
      invokeHandler(moviesHandler, {
        today: '2026-11-24',
        cb: String(Math.random()),
        t: String(Date.now() + idx),
        junk: `val_${idx}`
      })
    );
    const results = await Promise.all(calls);
    expect(discoverCalls).toBe(1);
    for (const r of results) {
      expect(r.statusCode).toBe(200);
      expect(r.body.movies[0].title).toBe('Dedupe Test Film');
    }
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
      expect(m.status).toBeUndefined();
      expect(m.releaseStatus).toBeUndefined();
      const expected = getReleaseStatus(m.releaseDate, '2026-11-25').status;
      expect(expected).not.toBe('');
    }
  });

  it('api/imdb-rating queries OMDb live first and falls back cleanly on OMDb failure', async () => {
    process.env.OMDB_API_KEY = 'test_omdb_key';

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

    expect((await invokeHandler(tmdbProxyHandler, { path: 'account/details' })).statusCode).toBe(400);
    expect((await invokeHandler(tmdbProxyHandler, { path: 'movie/123/../account' })).statusCode).toBe(400);
    expect((await invokeHandler(tmdbProxyHandler, { method: 'POST', query: { path: 'discover/movie' } })).statusCode).toBe(405);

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

    expect((await invokeHandler(omdbProxyHandler, { s: 'batman' })).statusCode).toBe(400);
    expect((await invokeHandler(omdbProxyHandler, { i: 'notanid' })).statusCode).toBe(400);

    const okByTitle = await invokeHandler(omdbProxyHandler, {
      t: 'Interstellar',
      y: '2014',
      apikey: 'CLIENT_EVIL_OMDB'
    });
    expect(okByTitle.statusCode).toBe(200);
    expect(capturedUrl).toContain('apikey=server_secret_omdb');
    expect(capturedUrl).not.toContain('CLIENT_EVIL_OMDB');
  });

  it('api/feedback validates payload, enforces 503 when unconfigured, same-origin CORS, and 429 on 6th request', async () => {
    delete process.env.FEEDBACK_WEBHOOK_URL;
    delete process.env.KV_REST_API_URL;
    delete process.env.KV_REST_API_TOKEN;

    expect((await invokeHandler(feedbackHandler, { method: 'GET' })).statusCode).toBe(405);
    // POST #1: invalid email -> 400
    expect((await invokeHandler(feedbackHandler, {
      method: 'POST',
      body: { email: 'bad-email', subject: 'Hi', description: 'Body' }
    })).statusCode).toBe(400);

    // POST #2: unknown field -> 400
    expect((await invokeHandler(feedbackHandler, {
      method: 'POST',
      body: { email: 'a@b.com', subject: 'Hi', description: 'Body', id: 999 }
    })).statusCode).toBe(400);

    // POST #3: no sink configured -> 503
    const noSink = await invokeHandler(feedbackHandler, {
      method: 'POST',
      body: { email: 'a@b.com', subject: 'Hi', description: 'Valid feedback' }
    });
    expect(noSink.statusCode).toBe(503);
    expect(noSink.headers['access-control-allow-origin']).toBeUndefined();

    process.env.FEEDBACK_WEBHOOK_URL = 'https://hooks.example.com/feedback';
    vi.stubGlobal('fetch', vi.fn(async () => new Response('ok', { status: 200 })));

    // POST #4 and POST #5 succeed (5/min limit)
    expect((await invokeHandler(feedbackHandler, {
      method: 'POST',
      body: { email: 'a@b.com', subject: 'Works 4', description: 'Valid body' }
    })).statusCode).toBe(200);

    const fifth = await invokeHandler(feedbackHandler, {
      method: 'POST',
      body: { email: 'a@b.com', subject: 'Works 5', description: 'Valid body' }
    });
    expect(fifth.statusCode).toBe(200);
    expect(fifth.body.ok).toBe(true);

    // POST #6 hits per-IP rate limit -> 429 with Retry-After, ignoring spoofable headers
    const sixth = await invokeHandler(feedbackHandler, {
      method: 'POST',
      headers: {
        'x-real-ip': '203.0.113.10',
        'x-forwarded-for': '198.51.100.77',
        'cf-connecting-ip': '198.51.100.88'
      },
      body: { email: 'a@b.com', subject: 'Spam', description: 'Limit test' }
    });
    expect(sixth.statusCode).toBe(429);
    expect(Number(sixth.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('api/trailer validates params and resolves via TMDB without scraping YouTube', async () => {
    process.env.TMDB_KEY = 'server_secret_tmdb';
    expect((await invokeHandler(trailerHandler, { method: 'POST', query: { title: 'Dune' } })).statusCode).toBe(405);
    expect((await invokeHandler(trailerHandler, { method: 'GET', query: { tmdbId: 'abc' } })).statusCode).toBe(400);

    const fetchMock = vi.fn(async () => new Response(JSON.stringify({
      results: [{ site: 'YouTube', type: 'Trailer', official: true, key: 'n9xhJrPXop4' }]
    }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const res = await invokeHandler(trailerHandler, { method: 'GET', query: { tmdbId: '438631' } });
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ ok: true, videoId: 'n9xhJrPXop4' });
    expect(String(fetchMock.mock.calls[0][0])).toContain('api.themoviedb.org/3/movie/438631/videos');
  });

  it('api/poster-proxy enforces HTTPS image.tmdb.org allowlist, image/* MIME check, and 2 MB cap', async () => {
    expect((await invokeHandler(posterProxyHandler, { method: 'POST', query: { url: 'https://image.tmdb.org/t/p/w500/a.jpg' } })).statusCode).toBe(405);
    expect((await invokeHandler(posterProxyHandler, { query: { url: 'http://image.tmdb.org/t/p/w500/a.jpg' } })).statusCode).toBe(403);
    expect((await invokeHandler(posterProxyHandler, { query: { url: 'https://evil.example/a.jpg' } })).statusCode).toBe(403);

    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>bad</html>', {
      status: 200,
      headers: { 'content-type': 'text/html' }
    })));
    expect((await invokeHandler(posterProxyHandler, { query: { url: 'https://image.tmdb.org/t/p/w500/a.jpg' } })).statusCode).toBe(502);

    const oversized = new Uint8Array(2 * 1024 * 1024 + 10);
    vi.stubGlobal('fetch', vi.fn(async () => new Response(oversized, {
      status: 200,
      headers: { 'content-type': 'image/jpeg' }
    })));
    expect((await invokeHandler(posterProxyHandler, { query: { url: 'https://image.tmdb.org/t/p/w500/a.jpg' } })).statusCode).toBe(413);

    vi.stubGlobal('fetch', vi.fn(async () => new Response(new Uint8Array([1, 2, 3]), {
      status: 200,
      headers: { 'content-type': 'image/webp' }
    })));
    const okImg = await invokeHandler(posterProxyHandler, { query: { url: 'https://image.tmdb.org/t/p/w500/a.webp' } });
    expect(okImg.statusCode).toBe(200);
    expect(okImg.headers['cache-control']).toBe('public, max-age=604800, immutable');
  });
});

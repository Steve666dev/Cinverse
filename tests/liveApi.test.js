import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { getReleaseStatus } from '../server/verifyMovie.js';
import { formatImdbVotes } from '../server/imdbDataset.js';
import moviesHandler, { _resetMoviesCacheForTests } from '../api/movies.js';
import imdbRatingHandler, { _resetImdbRatingCacheForTests } from '../api/imdb-rating.js';
import tmdbProxyHandler, { _resetTmdbCacheForTests } from '../api/tmdb/[...path].js';
import omdbProxyHandler, { _resetOmdbCacheForTests } from '../api/omdb.js';
import feedbackHandler from '../api/feedback.js';
import trailerHandler, { _resetTrailerCacheForTests } from '../api/trailer.js';
import posterProxyHandler from '../api/poster-proxy.js';
import { _resetRateLimitForTests } from '../lib/rateLimit.js';

describe('Live TMDB / OMDb Serverless Endpoints & Hardening', () => {
  const origTmdb = process.env.TMDB_KEY;
  const origOmdb = process.env.OMDB_API_KEY;
  const origWebhook = process.env.FEEDBACK_WEBHOOK_URL;
  const origKvUrl = process.env.KV_REST_API_URL;
  const origKvToken = process.env.KV_REST_API_TOKEN;

  beforeEach(() => {
    delete process.env.KV_REST_API_URL;
    delete process.env.KV_REST_API_TOKEN;
    delete process.env.FEEDBACK_WEBHOOK_URL;
    _resetRateLimitForTests();
    _resetMoviesCacheForTests();
    _resetImdbRatingCacheForTests();
    _resetTmdbCacheForTests();
    _resetOmdbCacheForTests();
    _resetTrailerCacheForTests();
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

  it('api/movies fetches live TMDB, rejects malformed ?today=, and tolerates OMDb failure', async () => {
    process.env.TMDB_KEY = 'test_tmdb_key';
    process.env.OMDB_API_KEY = 'test_omdb_key';

    expect((await invokeHandler(moviesHandler, { today: '2026-02-31' })).statusCode).toBe(400);
    expect((await invokeHandler(moviesHandler, { today: '' })).statusCode).toBe(400);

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

  it('api/imdb-rating enforces method/client-key guards, deduplicates cache-busters, and falls back on OMDb failure', async () => {
    process.env.OMDB_API_KEY = 'test_omdb_key';

    expect((await invokeHandler(imdbRatingHandler, { method: 'POST', query: { id: 'tt27988879' } })).statusCode).toBe(405);
    expect((await invokeHandler(imdbRatingHandler, { id: 'tt27988879', apikey: 'CLIENT_EVIL' })).statusCode).toBe(400);

    let omdbCalls = 0;
    vi.stubGlobal('fetch', vi.fn(async () => {
      omdbCalls += 1;
      await new Promise((r) => setTimeout(r, 15));
      return new Response(JSON.stringify({
        Response: 'True',
        imdbID: 'tt27988879',
        imdbRating: '8.7',
        imdbVotes: '50,120'
      }), { status: 200 });
    }));

    const [r1, r2, r3] = await Promise.all([
      invokeHandler(imdbRatingHandler, { id: 'tt27988879', _: '1', t: '111' }),
      invokeHandler(imdbRatingHandler, { id: 'tt27988879', cb: '2', timestamp: '222' }),
      invokeHandler(imdbRatingHandler, { id: 'tt27988879', rand: '3' })
    ]);
    expect(omdbCalls).toBe(1);
    expect(r1.statusCode).toBe(200);
    expect(r2.statusCode).toBe(200);
    expect(r3.statusCode).toBe(200);
    expect(r1.body.rating).toBe('8.7');
    expect(r1.body.votes).toBe('50K votes');
    expect(r1.body.source).toBe('omdb-live');

    // Simulate cache expiry + OMDb outage -> falls back to static cache
    _resetImdbRatingCacheForTests();
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('Network error'); }));
    const fbRes = await invokeHandler(imdbRatingHandler, { id: 'tt27988879' });
    expect(fbRes.statusCode).toBe(200);
    expect(fbRes.body.ok).toBe(true);
    expect(fbRes.body.fallback).toBe(true);
    expect(parseFloat(fbRes.body.rating)).toBeGreaterThan(0);
  });

  it('api/tmdb enforces path allowlist, rejects non-GET and client api_key, and deduplicates cache-busters', async () => {
    process.env.TMDB_KEY = 'server_secret_tmdb';
    let capturedUrl = '';
    let fetchCount = 0;
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      fetchCount += 1;
      capturedUrl = String(url);
      return new Response(JSON.stringify({ results: [] }), { status: 200 });
    }));

    expect((await invokeHandler(tmdbProxyHandler, { path: 'account/details' })).statusCode).toBe(400);
    expect((await invokeHandler(tmdbProxyHandler, { path: 'movie/123/../account' })).statusCode).toBe(400);
    expect((await invokeHandler(tmdbProxyHandler, { method: 'POST', query: { path: 'discover/movie' } })).statusCode).toBe(405);
    expect((await invokeHandler(tmdbProxyHandler, {
      path: 'discover/movie',
      api_key: 'CLIENT_EVIL_KEY',
      page: '1'
    })).statusCode).toBe(400);

    const ok1 = await invokeHandler(tmdbProxyHandler, { path: 'discover/movie', page: '1', _: '101', cb: 'x' });
    const ok2 = await invokeHandler(tmdbProxyHandler, { path: 'discover/movie', page: '1', timestamp: '202', rand: 'y' });
    expect(ok1.statusCode).toBe(200);
    expect(ok2.statusCode).toBe(200);
    expect(fetchCount).toBe(1);
    expect(capturedUrl).toContain('api_key=server_secret_tmdb');
    expect(capturedUrl).not.toContain('CLIENT_EVIL_KEY');
  });

  it('api/omdb enforces i=/t=/y= allowlist, rejects client apikey, and injects server OMDB_API_KEY', async () => {
    process.env.OMDB_API_KEY = 'server_secret_omdb';
    let capturedUrl = '';
    let fetchCount = 0;
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      fetchCount += 1;
      capturedUrl = String(url);
      return new Response(JSON.stringify({ Response: 'True', Title: 'Test' }), { status: 200 });
    }));

    expect((await invokeHandler(omdbProxyHandler, { s: 'batman' })).statusCode).toBe(400);
    expect((await invokeHandler(omdbProxyHandler, { i: 'notanid' })).statusCode).toBe(400);
    expect((await invokeHandler(omdbProxyHandler, {
      t: 'Interstellar',
      apikey: 'CLIENT_EVIL_OMDB'
    })).statusCode).toBe(400);

    const okByTitle = await invokeHandler(omdbProxyHandler, {
      t: 'Interstellar',
      y: '2014',
      cb: '42',
      rand: '99'
    });
    const okRepeat = await invokeHandler(omdbProxyHandler, {
      t: 'Interstellar',
      y: '2014',
      timestamp: '88'
    });
    expect(okByTitle.statusCode).toBe(200);
    expect(okRepeat.statusCode).toBe(200);
    expect(fetchCount).toBe(1);
    expect(capturedUrl).toContain('apikey=server_secret_omdb');
    expect(capturedUrl).not.toContain('CLIENT_EVIL_OMDB');
  });

  it('rate limiter enforces distributed KV pipeline limits with 429 and Retry-After', async () => {
    process.env.KV_REST_API_URL = 'https://kv.example.upstash.io';
    process.env.KV_REST_API_TOKEN = 'kv_test_token';
    process.env.TMDB_KEY = 'server_secret_tmdb';

    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (String(url).endsWith('/pipeline')) {
        return new Response(JSON.stringify([{ result: 601 }, { result: 1 }]), { status: 200 });
      }
      return new Response('{}', { status: 200 });
    }));

    const limited = await invokeHandler(tmdbProxyHandler, { path: 'discover/movie', page: '1' });
    expect(limited.statusCode).toBe(429);
    expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
    expect(limited.headers['x-ratelimit-remaining']).toBe('0');
  });

  it('api/feedback supports KV delivery, 413 payload limits, 502 upstream errors, 503 unconfigured, and 429 rate limit', async () => {
    expect((await invokeHandler(feedbackHandler, { method: 'GET' })).statusCode).toBe(405);
    expect((await invokeHandler(feedbackHandler, {
      method: 'POST',
      body: { email: 'bad-email', subject: 'Hi', description: 'Body' }
    })).statusCode).toBe(400);

    expect((await invokeHandler(feedbackHandler, {
      method: 'POST',
      body: { email: 'a@b.com', subject: 'Hi', description: 'Body', id: 999 }
    })).statusCode).toBe(400);

    expect((await invokeHandler(feedbackHandler, {
      method: 'POST',
      body: 'x'.repeat(17_000)
    })).statusCode).toBe(413);

    const noSink = await invokeHandler(feedbackHandler, {
      method: 'POST',
      body: { email: 'a@b.com', subject: 'Hi', description: 'Valid feedback' }
    });
    expect(noSink.statusCode).toBe(503);
    expect(noSink.headers['access-control-allow-origin']).toBeUndefined();

    // KV sink path
    process.env.KV_REST_API_URL = 'https://kv.example.upstash.io';
    process.env.KV_REST_API_TOKEN = 'kv_test_token';
    let kvCount = 0;
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (String(url).endsWith('/pipeline')) {
        kvCount += 1;
        return new Response(JSON.stringify([{ result: kvCount }, { result: 1 }]), { status: 200 });
      }
      if (String(url).includes('/lpush/cineverse:feedback')) {
        return new Response(JSON.stringify({ result: 1 }), { status: 200 });
      }
      return new Response('err', { status: 500 });
    }));

    const kvOk = await invokeHandler(feedbackHandler, {
      method: 'POST',
      body: { email: 'a@b.com', subject: 'KV works', description: 'Stored cleanly' }
    });
    expect(kvOk.statusCode).toBe(200);
    expect(kvOk.body.ok).toBe(true);

    // Webhook 502 + rate limit check
    delete process.env.KV_REST_API_URL;
    delete process.env.KV_REST_API_TOKEN;
    _resetRateLimitForTests();
    process.env.FEEDBACK_WEBHOOK_URL = 'https://hooks.example.com/feedback';

    vi.stubGlobal('fetch', vi.fn(async () => new Response('Bad gateway', { status: 502 })));
    const whFail = await invokeHandler(feedbackHandler, {
      method: 'POST',
      body: { email: 'a@b.com', subject: 'Fail', description: 'Upstream 502' }
    });
    expect(whFail.statusCode).toBe(502);

    vi.stubGlobal('fetch', vi.fn(async () => new Response('ok', { status: 200 })));
    for (let i = 0; i < 4; i++) {
      expect((await invokeHandler(feedbackHandler, {
        method: 'POST',
        body: { email: 'a@b.com', subject: `Works ${i}`, description: 'Valid body' }
      })).statusCode).toBe(200);
    }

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

  it('api/trailer validates params and resolves via tmdbId or imdbId without scraping YouTube', async () => {
    process.env.TMDB_KEY = 'server_secret_tmdb';
    expect((await invokeHandler(trailerHandler, { method: 'POST', query: { title: 'Dune' } })).statusCode).toBe(405);
    expect((await invokeHandler(trailerHandler, { method: 'GET', query: { tmdbId: 'abc' } })).statusCode).toBe(400);
    expect((await invokeHandler(trailerHandler, { method: 'GET', query: { imdbId: 'invalid' } })).statusCode).toBe(400);

    const fetchMock = vi.fn(async (url) => {
      const u = String(url);
      if (u.includes('/find/tt27988879')) {
        return new Response(JSON.stringify({ movie_results: [{ id: 656908 }] }), { status: 200 });
      }
      return new Response(JSON.stringify({
        results: [{ site: 'YouTube', type: 'Trailer', official: true, key: 'n9xhJrPXop4' }]
      }), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const res = await invokeHandler(trailerHandler, { method: 'GET', query: { tmdbId: '438631' } });
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ ok: true, videoId: 'n9xhJrPXop4' });
    expect(String(fetchMock.mock.calls[0][0])).toContain('api.themoviedb.org/3/movie/438631/videos');

    const byImdb = await invokeHandler(trailerHandler, { method: 'GET', query: { imdbId: 'tt27988879' } });
    expect(byImdb.statusCode).toBe(200);
    expect(byImdb.body).toEqual({ ok: true, videoId: 'n9xhJrPXop4' });
    expect(fetchMock.mock.calls.some((c) => String(c[0]).includes('/find/tt27988879'))).toBe(true);
    expect(fetchMock.mock.calls.some((c) => String(c[0]).includes('/movie/656908/videos'))).toBe(true);
  });

  it('api/poster-proxy enforces HTTPS image.tmdb.org allowlist, no URL credentials, image/* MIME check, and 2 MB cap', async () => {
    expect((await invokeHandler(posterProxyHandler, { method: 'POST', query: { url: 'https://image.tmdb.org/t/p/w500/a.jpg' } })).statusCode).toBe(405);
    expect((await invokeHandler(posterProxyHandler, { query: { url: 'http://image.tmdb.org/t/p/w500/a.jpg' } })).statusCode).toBe(403);
    expect((await invokeHandler(posterProxyHandler, { query: { url: 'https://evil.example/a.jpg' } })).statusCode).toBe(403);
    expect((await invokeHandler(posterProxyHandler, { query: { url: 'https://user:pass@image.tmdb.org/t/p/w500/a.jpg' } })).statusCode).toBe(403);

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

  it('vercel.json enforces strict CSP, security headers, and safe rewrite ordering', () => {
    const raw = fs.readFileSync(path.join(process.cwd(), 'vercel.json'), 'utf8');
    const cfg = JSON.parse(raw);
    const globalHeaders = cfg.headers?.[0]?.headers || [];
    const headerMap = Object.fromEntries(globalHeaders.map((h) => [h.key, h.value]));

    expect(headerMap['Strict-Transport-Security']).toContain('max-age=31536000');
    expect(headerMap['X-Content-Type-Options']).toBe('nosniff');
    expect(headerMap['X-Frame-Options']).toBe('SAMEORIGIN');
    expect(headerMap['Referrer-Policy']).toBe('strict-origin-when-cross-origin');
    expect(headerMap['Permissions-Policy']).toContain('camera=()');

    const csp = headerMap['Content-Security-Policy'] || '';
    expect(csp).toContain("script-src 'self'");
    expect(csp).not.toContain("'unsafe-eval'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("connect-src 'self'");
    expect(csp).toContain('https://i.ytimg.com');

    const rewrites = cfg.rewrites || [];
    expect(rewrites[0].source).toBe('/api/(.*)');
    expect(rewrites[rewrites.length - 1].source).toBe('/(.*)');
  });
});

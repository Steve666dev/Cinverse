import { extractImdbJsonLdFromHtml, parseIsoDurationMinutes } from '../lib/imdbLiveFallback.js';
import { clearProxyCache } from '../lib/upstreamProxy.js';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { getReleaseStatus } from '../server/verifyMovie.js';
import { formatImdbVotes } from '../server/imdbDataset.js';
import { fetchLiveMoviesFromTmdbAndOmdb } from '../lib/moviesPipeline.js';
import { getTmdbApiKey, getOmdbApiKey } from '../lib/serverKeys.js';
import { sanitizeUrlForLog } from '../server/circuitBreaker.js';
import moviesHandler, { _resetMoviesCacheForTests } from '../api/movies.js';
import imdbRatingHandler, { _resetImdbRatingCacheForTests } from '../api/imdb-rating.js';
import tmdbProxyHandler, { _resetTmdbCacheForTests } from '../api/tmdb.js';
import omdbProxyHandler, { _resetOmdbCacheForTests } from '../api/omdb.js';
import feedbackHandler from '../api/feedback.js';
import trailerHandler, { _resetTrailerCacheForTests } from '../api/trailer.js';
import posterProxyHandler from '../api/poster-proxy.js';
import healthHandler from '../api/health.js';
import { _resetRateLimitForTests } from '../lib/rateLimit.js';

describe('Live TMDB / OMDb Serverless Endpoints & Hardening', () => {
  const origTmdb = process.env.TMDB_KEY;
  const origOmdb = process.env.OMDB_API_KEY;
  const origWebhook = process.env.FEEDBACK_WEBHOOK_URL;
  const origKvUrl = process.env.KV_REST_API_URL;
  const origKvToken = process.env.KV_REST_API_TOKEN;
  const origScrape = process.env.ENABLE_YOUTUBE_SCRAPE;

  beforeEach(() => {
    delete process.env.KV_REST_API_URL;
    delete process.env.KV_REST_API_TOKEN;
    delete process.env.FEEDBACK_WEBHOOK_URL;
    delete process.env.ENABLE_YOUTUBE_SCRAPE;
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
    if (origScrape === undefined) delete process.env.ENABLE_YOUTUBE_SCRAPE;
    else process.env.ENABLE_YOUTUBE_SCRAPE = origScrape;
  });

  const invokeHandler = async (handler, opts = {}) => {
    const isQueryOnly = !('method' in opts) && !('body' in opts) && !('headers' in opts) && !('query' in opts) && !('url' in opts);
    const req = isQueryOnly
      ? { method: 'GET', query: opts, headers: { 'x-real-ip': '203.0.113.10' } }
      : {
          method: opts.method || 'GET',
          query: opts.query || {},
          body: opts.body,
          url: opts.url || '',
          headers: opts.headers || { 'x-real-ip': '203.0.113.10' }
        };

    let statusCode = 0;
    let body = null;
    const headers = {};
    await handler(req, {
      setHeader: (k, v) => { headers[String(k).toLowerCase()] = v; },
      removeHeader: (k) => { delete headers[String(k).toLowerCase()]; },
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

  it('api/movies fetches live TMDB, sets clean Cache-Control (no-store on 400/500, s-maxage=300 on live), and tolerates OMDb failure', async () => {
    process.env.TMDB_KEY = 'test_tmdb_key';
    process.env.OMDB_API_KEY = 'test_omdb_key';

    const bad1 = await invokeHandler(moviesHandler, { today: '2026-02-31' });
    expect(bad1.statusCode).toBe(400);
    expect(bad1.headers['cache-control']).toBe('no-store');
    expect(bad1.headers['pragma']).toBeUndefined();

    const bad2 = await invokeHandler(moviesHandler, { today: '' });
    expect(bad2.statusCode).toBe(400);
    expect(bad2.headers['cache-control']).toBe('no-store');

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

    const { statusCode, body, headers } = await invokeHandler(moviesHandler, { today: '2026-11-24', region: 'IN' });
    expect(statusCode).toBe(200);
    expect(headers['cache-control']).toBe('public, max-age=60, s-maxage=300, stale-while-revalidate=600');
    expect(headers['pragma']).toBeUndefined();
    expect(body.ok).toBe(true);
    expect(body.fallback).toBe(false);
    expect(body.movies.length).toBe(1);
    expect(body.movies[0].status).toBeUndefined();
    expect(body.movies[0].releaseStatus).toBeUndefined();
    expect(getReleaseStatus(body.movies[0].releaseDate, '2026-11-24').status).toBe('Released 4 days ago • Now in Theaters');
  });

  it('api/movies returns no-store on 500 when both live TMDB and snapshot are unavailable', async () => {
    process.env.TMDB_KEY = '';
    const res = await invokeHandler(moviesHandler, { today: '1999-01-01' });
    expect(res.statusCode).toBe(500);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body.error).toBe('Theatrical movies unavailable');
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

  it('api/movies falls back to snapshot with s-maxage=30, hides meta.liveError, and skips TMDB for 45s cooldown', async () => {
    process.env.TMDB_KEY = 'test_tmdb_key';
    let tmdbAttempts = 0;
    vi.stubGlobal('fetch', vi.fn(async () => {
      tmdbAttempts += 1;
      throw new Error('Simulated TMDB timeout');
    }));

    const first = await invokeHandler(moviesHandler, { today: '2026-11-25', region: 'IN' });
    expect(first.statusCode).toBe(200);
    expect(first.headers['cache-control']).toBe('public, s-maxage=30');
    expect(first.body.fallback).toBe(true);
    expect(first.body.meta.liveError).toBeUndefined();
    expect(first.body.movies.length).toBeGreaterThan(0);
    expect(tmdbAttempts).toBe(1);

    // Second request within 45s cooldown must NOT call TMDB again
    const second = await invokeHandler(moviesHandler, { today: '2026-11-25', region: 'IN' });
    expect(second.statusCode).toBe(200);
    expect(second.body.fallback).toBe(true);
    expect(tmdbAttempts).toBe(1);
  });

  it('moviesPipeline caches discover, TMDB detail, and OMDb so a second run performs 0 extra upstream calls', async () => {
    let discoverCalls = 0;
    let detailCalls = 0;
    let omdbCalls = 0;

    vi.stubGlobal('fetch', vi.fn(async (url) => {
      const u = String(url);
      if (u.includes('/discover/movie')) {
        discoverCalls += 1;
        return new Response(JSON.stringify({
          total_pages: 1,
          results: [{ id: 8899, title: 'Quota Test Film', poster_path: '/q.jpg' }]
        }), { status: 200 });
      }
      if (u.includes('/movie/8899')) {
        detailCalls += 1;
        return new Response(JSON.stringify({
          id: 8899,
          title: 'Quota Test Film',
          poster_path: '/q.jpg',
          original_language: 'hi',
          release_date: '2026-11-24',
          external_ids: { imdb_id: 'tt8899001' },
          release_dates: {
            results: [{ iso_3166_1: 'IN', release_dates: [{ type: 3, release_date: '2026-11-24' }] }]
          }
        }), { status: 200 });
      }
      if (u.includes('omdbapi.com')) {
        omdbCalls += 1;
        return new Response(JSON.stringify({
          Response: 'True',
          imdbID: 'tt8899001',
          Title: 'Quota Test Film',
          Type: 'movie',
          Year: '2026',
          Released: '24 Nov 2026',
          imdbRating: '8.1',
          imdbVotes: '10,000'
        }), { status: 200 });
      }
      return new Response('{}', { status: 404 });
    }));

    const r1 = await fetchLiveMoviesFromTmdbAndOmdb('2026-11-24', 'IN', 'k_tmdb', 'k_omdb');
    const r2 = await fetchLiveMoviesFromTmdbAndOmdb('2026-11-24', 'IN', 'k_tmdb', 'k_omdb');
    expect(r1.length).toBe(1);
    expect(r2.length).toBe(1);
    expect(discoverCalls).toBe(1);
    expect(detailCalls).toBe(1);
    expect(omdbCalls).toBe(1);
  });

  it('api/imdb-rating caches via OMDb + static JSON with zero dataset scans on unknown IDs and rejects fresh=', async () => {
    process.env.OMDB_API_KEY = 'test_omdb_key';

    expect((await invokeHandler(imdbRatingHandler, { method: 'POST', query: { id: 'tt27988879' } })).statusCode).toBe(405);
    expect((await invokeHandler(imdbRatingHandler, { id: 'tt27988879', apikey: 'CLIENT_EVIL' })).statusCode).toBe(400);
    expect((await invokeHandler(imdbRatingHandler, { id: 'tt27988879', fresh: '1' })).statusCode).toBe(400);

    let omdbCalls = 0;
    let imdbGqlCalls = 0;
    const requestedUrls = [];
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      const u = String(url);
      requestedUrls.push(u);
      await new Promise((r) => setTimeout(r, 15));
      if (u.includes('caching.graphql.imdb.com')) {
        imdbGqlCalls += 1;
        return new Response(JSON.stringify({ data: { title: null } }), { status: 200 });
      }
      if (u.includes('omdbapi.com')) {
        omdbCalls += 1;
        if (u.includes('tt27988879')) {
          return new Response(JSON.stringify({
            Response: 'True',
            imdbID: 'tt27988879',
            imdbRating: '8.7',
            imdbVotes: '50,120'
          }), { status: 200 });
        }
        return new Response(JSON.stringify({ Response: 'False', Error: 'Movie not found!' }), { status: 200 });
      }
      return new Response('Not found', { status: 404 });
    }));

    const [r1, r2, r3] = await Promise.all([
      invokeHandler(imdbRatingHandler, { id: 'tt27988879', _: '1', t: '111' }),
      invokeHandler(imdbRatingHandler, { id: 'tt27988879', cb: '2', timestamp: '222' }),
      invokeHandler(imdbRatingHandler, { id: 'tt27988879', rand: '3' })
    ]);
    expect(imdbGqlCalls).toBe(1);
    expect(omdbCalls).toBe(1);
    expect(r1.statusCode).toBe(200);
    expect(r2.statusCode).toBe(200);
    expect(r3.statusCode).toBe(200);
    expect(r1.headers['cache-control']).toBe('public, s-maxage=21600, stale-while-revalidate=86400');
    expect(r1.body.rating).toBe('8.7');
    expect(r1.body.source).toBe('omdb-live');

    // 5 random unknown IDs must cause ZERO calls to datasets.imdbws.com and cache 404 for 30m
    for (const unknownId of ['tt9011111', 'tt9011112', 'tt9011113', 'tt9011114', 'tt9011115']) {
      const notFound = await invokeHandler(imdbRatingHandler, { id: unknownId });
      expect(notFound.statusCode).toBe(404);
      expect(notFound.headers['cache-control']).toBe('public, s-maxage=1800');
    }
    expect(requestedUrls.some((u) => u.includes('datasets.imdbws.com'))).toBe(false);

    // OMDb outage falls back to static imdb_ratings_live.json
    _resetImdbRatingCacheForTests();
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('Network error'); }));
    const fbRes = await invokeHandler(imdbRatingHandler, { id: 'tt27988879' });
    expect(fbRes.statusCode).toBe(200);
    expect(fbRes.body.ok).toBe(true);
    expect(fbRes.body.fallback).toBe(true);
    expect(parseFloat(fbRes.body.rating)).toBeGreaterThan(0);
  });

  it('api/tmdb enforces path & param allowlists, uses local limiter (0 KV calls), and deduplicates cache-busters', async () => {
    process.env.TMDB_KEY = 'server_secret_tmdb';
    process.env.KV_REST_API_URL = 'https://kv.example.upstash.io';
    process.env.KV_REST_API_TOKEN = 'kv_test_token';

    let capturedUrl = '';
    let fetchCount = 0;
    const allUrls = [];
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      fetchCount += 1;
      capturedUrl = String(url);
      allUrls.push(capturedUrl);
      return new Response(JSON.stringify({ results: [] }), { status: 200 });
    }));

    expect((await invokeHandler(tmdbProxyHandler, { path: 'account/details' })).statusCode).toBe(400);
    expect((await invokeHandler(tmdbProxyHandler, { path: 'movie/123/../account' })).statusCode).toBe(400);
    expect((await invokeHandler(tmdbProxyHandler, { method: 'POST', query: { path: 'discover/movie' } })).statusCode).toBe(405);
    expect((await invokeHandler(tmdbProxyHandler, { path: 'discover/movie', api_key: 'CLIENT_EVIL_KEY', page: '1' })).statusCode).toBe(400);
    expect((await invokeHandler(tmdbProxyHandler, { path: 'discover/movie', random_junk_param: 'abc' })).statusCode).toBe(400);

    const ok1 = await invokeHandler(tmdbProxyHandler, { path: 'discover/movie', page: '1', _: '101', cb: 'x' });
    const ok2 = await invokeHandler(tmdbProxyHandler, { path: 'discover/movie', page: '1', timestamp: '202', rand: 'y' });
    expect(ok1.statusCode).toBe(200);
    expect(ok2.statusCode).toBe(200);
    expect(fetchCount).toBe(1);
    expect(capturedUrl).toContain('api_key=server_secret_tmdb');
    expect(allUrls.some((u) => u.includes('kv.example.upstash.io'))).toBe(false);
  });

  it('api/omdb enforces i=/t=/y= allowlist, rejects client apikey, and allows titles with ellipses', async () => {
    process.env.OMDB_API_KEY = 'server_secret_omdb';
    let capturedUrl = '';
    let fetchCount = 0;
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      fetchCount += 1;
      capturedUrl = String(url);
      return new Response(JSON.stringify({ Response: 'True', Title: 'What If...?' }), { status: 200 });
    }));

    expect((await invokeHandler(omdbProxyHandler, { s: 'batman' })).statusCode).toBe(400);
    expect((await invokeHandler(omdbProxyHandler, { i: 'notanid' })).statusCode).toBe(400);
    expect((await invokeHandler(omdbProxyHandler, { t: 'Interstellar', apikey: 'CLIENT_EVIL_OMDB' })).statusCode).toBe(400);

    const okByTitle = await invokeHandler(omdbProxyHandler, {
      url: '/api/omdb?t=What%20If...%3F&y=2021',
      query: { t: 'What If...?', y: '2021', cb: '42', rand: '99' }
    });
    const okRepeat = await invokeHandler(omdbProxyHandler, {
      url: '/api/omdb?t=What%20If...%3F&y=2021',
      query: { t: 'What If...?', y: '2021', timestamp: '88' }
    });
    expect(okByTitle.statusCode).toBe(200);
    expect(okRepeat.statusCode).toBe(200);
    expect(fetchCount).toBe(1);
    expect(capturedUrl).toContain('apikey=server_secret_omdb');
  });

  it('rate limiter enforces distributed KV pipeline limits on trailer with 429 and Retry-After', async () => {
    process.env.KV_REST_API_URL = 'https://kv.example.upstash.io';
    process.env.KV_REST_API_TOKEN = 'kv_test_token';
    process.env.TMDB_KEY = 'server_secret_tmdb';

    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (String(url).endsWith('/pipeline')) {
        return new Response(JSON.stringify([{ result: 31 }, { result: 1 }]), { status: 200 });
      }
      return new Response('{}', { status: 200 });
    }));

    const limited = await invokeHandler(trailerHandler, { query: { tmdbId: '438631' } });
    expect(limited.statusCode).toBe(429);
    expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
    expect(limited.headers['x-ratelimit-remaining']).toBe('0');
  });

  it('api/feedback supports KV LPUSH+LTRIM pipeline, honeypot rejection, 413 limits, 502/503, and 429', async () => {
    expect((await invokeHandler(feedbackHandler, { method: 'GET' })).statusCode).toBe(405);
    expect((await invokeHandler(feedbackHandler, {
      method: 'POST',
      body: { email: 'bad-email', subject: 'Hi', description: 'Body' }
    })).statusCode).toBe(400);

    // Honeypot populated -> rejected
    expect((await invokeHandler(feedbackHandler, {
      method: 'POST',
      body: { email: 'a@b.com', subject: 'Hi', description: 'Body', website: 'https://spam.example' }
    })).statusCode).toBe(400);

    expect((await invokeHandler(feedbackHandler, {
      method: 'POST',
      body: 'x'.repeat(17_000)
    })).statusCode).toBe(413);

    const noSink = await invokeHandler(feedbackHandler, {
      method: 'POST',
      body: { email: 'a@b.com', subject: 'Hi', description: 'Valid feedback', website: '' }
    });
    expect(noSink.statusCode).toBe(503);

    // KV sink path verifies LPUSH + LTRIM 0 999
    process.env.KV_REST_API_URL = 'https://kv.example.upstash.io';
    process.env.KV_REST_API_TOKEN = 'kv_test_token';
    const pipelineBodies = [];
    vi.stubGlobal('fetch', vi.fn(async (url, init) => {
      if (String(url).endsWith('/pipeline')) {
        const parsed = JSON.parse(String(init?.body || '[]'));
        pipelineBodies.push(parsed);
        if (parsed[0]?.[0] === 'INCR') {
          return new Response(JSON.stringify([{ result: 1 }, { result: 1 }]), { status: 200 });
        }
        return new Response(JSON.stringify([{ result: 1 }, { result: 'OK' }]), { status: 200 });
      }
      return new Response('err', { status: 500 });
    }));

    const kvOk = await invokeHandler(feedbackHandler, {
      method: 'POST',
      body: { email: 'a@b.com', subject: 'KV works', description: 'Stored cleanly' }
    });
    expect(kvOk.statusCode).toBe(200);
    expect(kvOk.body.ok).toBe(true);
    const lpushBatch = pipelineBodies.find((b) => b[0]?.[0] === 'LPUSH');
    expect(lpushBatch).toBeDefined();
    expect(lpushBatch[1]).toEqual(['LTRIM', 'cineverse:feedback', 0, 999]);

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
      headers: { 'x-real-ip': '203.0.113.10', 'x-forwarded-for': '198.51.100.77' },
      body: { email: 'a@b.com', subject: 'Spam', description: 'Limit test' }
    });
    expect(sixth.statusCode).toBe(429);
    expect(Number(sixth.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('api/trailer requests Indian languages, disables YouTube scraping by default, and splits cache headers for null vs found', async () => {
    process.env.TMDB_KEY = 'server_secret_tmdb';
    expect((await invokeHandler(trailerHandler, { method: 'POST', query: { title: 'Dune' } })).statusCode).toBe(405);
    expect((await invokeHandler(trailerHandler, { method: 'GET', query: { tmdbId: 'abc' } })).statusCode).toBe(400);
    expect((await invokeHandler(trailerHandler, { method: 'GET', query: { imdbId: 'invalid' } })).statusCode).toBe(400);

    const fetchMock = vi.fn(async (url) => {
      const u = String(url);
      if (u.includes('/movie/438631/videos')) {
        return new Response(JSON.stringify({
          results: [{ site: 'YouTube', type: 'Trailer', official: true, key: 'n9xhJrPXop4' }]
        }), { status: 200 });
      }
      if (u.includes('/movie/999000/videos')) {
        return new Response(JSON.stringify({ results: [] }), { status: 200 });
      }
      return new Response(JSON.stringify({ results: [] }), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const found = await invokeHandler(trailerHandler, { method: 'GET', query: { tmdbId: '438631' } });
    expect(found.statusCode).toBe(200);
    expect(found.body).toEqual({ ok: true, videoId: 'n9xhJrPXop4' });
    expect(found.headers['cache-control']).toContain('s-maxage=86400');
    expect(String(fetchMock.mock.calls[0][0])).toContain('include_video_language=en,hi,ta,te,ml,kn,null');

    // Empty videos -> returns null with s-maxage=300 and does NOT scrape youtube.com
    const missing = await invokeHandler(trailerHandler, {
      method: 'GET',
      url: '/api/trailer?tmdbId=999000&title=What%20If...%3F',
      query: { tmdbId: '999000', title: 'What If...?' }
    });
    expect(missing.statusCode).toBe(200);
    expect(missing.body).toEqual({ ok: true, videoId: null });
    expect(missing.headers['cache-control']).toBe('public, s-maxage=300');
    expect(fetchMock.mock.calls.some((c) => String(c[0]).includes('youtube.com/results'))).toBe(false);
  });

  it('api/poster-proxy enforces HTTPS image.tmdb.org allowlist, no URL credentials, image/* MIME check, and streamed 2 MB cap', async () => {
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

  it('api/health, serverKeys (no VITE_* fallback), and circuitBreaker URL sanitization work cleanly', async () => {
    const health = await invokeHandler(healthHandler, { method: 'GET' });
    expect(health.statusCode).toBe(200);
    expect(health.body).toEqual({ status: 'ok' });
    expect(health.headers['cache-control']).toBe('no-store');

    const prevTmdb = process.env.TMDB_KEY;
    const prevTmdbApi = process.env.TMDB_API_KEY;
    const prevOmdb = process.env.OMDB_API_KEY;
    const prevOmdbAlt = process.env.OMDB_KEY;
    delete process.env.TMDB_KEY;
    delete process.env.TMDB_API_KEY;
    delete process.env.OMDB_API_KEY;
    delete process.env.OMDB_KEY;
    process.env.VITE_TMDB_API_KEY = 'SHOULD_NOT_BE_READ';
    process.env.VITE_OMDB_API_KEY = 'SHOULD_NOT_BE_READ';
    expect(getTmdbApiKey()).toBe('');
    expect(getOmdbApiKey()).toBe('');
    delete process.env.VITE_TMDB_API_KEY;
    delete process.env.VITE_OMDB_API_KEY;
    if (prevTmdb !== undefined) process.env.TMDB_KEY = prevTmdb;
    if (prevTmdbApi !== undefined) process.env.TMDB_API_KEY = prevTmdbApi;
    if (prevOmdb !== undefined) process.env.OMDB_API_KEY = prevOmdb;
    if (prevOmdbAlt !== undefined) process.env.OMDB_KEY = prevOmdbAlt;

    expect(sanitizeUrlForLog('https://api.themoviedb.org/3/movie/123?api_key=SECRET_KEY')).toBe('api.themoviedb.org/3/movie/123');
  });

  it('vercel.json pins Vite build, routes /api/tmdb/:path*, 404s missing assets/src, and enforces CSP + immutable assets', () => {
    const raw = fs.readFileSync(path.join(process.cwd(), 'vercel.json'), 'utf8');
    const cfg = JSON.parse(raw);

    expect(cfg.framework).toBe('vite');
    expect(cfg.buildCommand).toBe('npm run build');
    expect(cfg.outputDirectory).toBe('dist');

    const assetsHeaderBlock = (cfg.headers || []).find((h) => h.source === '/assets/(.*)');
    expect(assetsHeaderBlock?.headers?.[0]).toEqual({
      key: 'Cache-Control',
      value: 'public, max-age=31536000, immutable'
    });

    const globalHeaderBlock = (cfg.headers || []).find((h) => h.source === '/(.*)');
    const headerMap = Object.fromEntries((globalHeaderBlock?.headers || []).map((h) => [h.key, h.value]));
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
    expect(csp).toContain('https://img.youtube.com');

    const rewrites = cfg.rewrites || [];
    expect(rewrites).toEqual([
      { source: '/api/tmdb/:path*', destination: '/api/tmdb?path=:path*' },
      { source: '/((?!api/|assets/|data/|src/)[^.]*)', destination: '/index.html' }
    ]);

    // Emulate SPA rewrite matching: /watchlist matches, /assets/x.css and /src/index.css do NOT
    const spaRe = new RegExp(`^${rewrites[1].source}$`);
    expect(spaRe.test('/watchlist')).toBe(true);
    expect(spaRe.test('/assets/x.css')).toBe(false);
    expect(spaRe.test('/src/index.css')).toBe(false);
    expect(spaRe.test('/api/tmdb/discover/movie')).toBe(false);
  });
  it('api/movies does not poison global cooldown when a non-current historical date returns zero movies', async () => {
    _resetMoviesCacheForTests();
    clearProxyCache();
    process.env.TMDB_KEY = 'server_tmdb_key';
    delete process.env.OMDB_API_KEY;

    let discoverCalls = 0;
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      const u = String(url);
      if (u.includes('discover/movie')) {
        discoverCalls += 1;
        if (u.includes('1998-') || u.includes('1999-')) {
          return new Response(JSON.stringify({ results: [], total_pages: 1 }), { status: 200 });
        }
        return new Response(JSON.stringify({
          results: [{ id: 555, title: 'Live Release', popularity: 90, poster_path: '/live.jpg', release_date: '2026-12-08' }],
          total_pages: 1
        }), { status: 200 });
      }
      if (u.includes('/movie/555')) {
        return new Response(JSON.stringify({
          id: 555,
          title: 'Live Release',
          poster_path: '/live.jpg',
          overview: 'Verified theatrical release.',
          release_date: '2026-12-08',
          original_language: 'en',
          popularity: 90,
          genres: [{ id: 18, name: 'Drama' }],
          external_ids: { imdb_id: 'tt1234567' },
          credits: { crew: [{ job: 'Director', name: 'Test Dir' }], cast: [{ name: 'Lead Actor' }] },
          videos: { results: [] },
          release_dates: {
            results: [{ iso_3166_1: 'IN', release_dates: [{ type: 3, release_date: '2026-12-08T00:00:00.000Z' }] }]
          }
        }), { status: 200 });
      }
      return new Response(JSON.stringify({}), { status: 404 });
    }));

    // Historical date with 0 movies must NOT trip global 45s cooldown
    await invokeHandler(moviesHandler, { method: 'GET', query: { today: '1999-01-01' } });
    const callsAfterHistorical = discoverCalls;
    expect(callsAfterHistorical).toBeGreaterThan(0);

    // Subsequent request for an active date must still hit TMDB live (not blocked by cooldown)
    const activeRes = await invokeHandler(moviesHandler, { method: 'GET', query: { today: '2026-12-09' } });
    expect(discoverCalls).toBeGreaterThan(callsAfterHistorical);
    expect(activeRes.statusCode).toBe(200);
    expect(activeRes.body.fallback).toBe(false);
    expect(activeRes.body.movies.length).toBe(1);
  });
  it('api/imdb-rating falls back to live IMDb JSON-LD when OMDb returns N/A and extracts rating, votes, runtime, and plot', async () => {
    _resetImdbRatingCacheForTests();
    process.env.OMDB_API_KEY = 'test_omdb_key';

    expect(parseIsoDurationMinutes('PT2H50M')).toBe(170);
    expect(parseIsoDurationMinutes('PT45M')).toBe(45);
    expect(parseIsoDurationMinutes('invalid')).toBe(0);

    const sampleHtml = `<html><head><script type="application/ld+json">{"@type":"Movie","name":"Vrushakarma","aggregateRating":{"ratingValue":6.4,"ratingCount":434},"duration":"PT2H50M","description":"An ancient prophecy &amp; treasure quest.","genre":["Action","Adventure"],"director":[{"name":"Karthik Varma Dandu"}]}</script></head></html>`;
    const parsed = extractImdbJsonLdFromHtml(sampleHtml, 'tt28666886');
    expect(parsed?.rating).toBe('6.4');
    expect(parsed?.votes).toBe('434 votes');
    expect(parsed?.runtime).toBe(170);
    expect(parsed?.plot).toBe('An ancient prophecy & treasure quest.');
    expect(parsed?.director).toBe('Karthik Varma Dandu');

    vi.stubGlobal('fetch', vi.fn(async (url) => {
      const u = String(url);
      if (u.includes('omdbapi.com')) {
        return new Response(JSON.stringify({ Response: 'True', imdbID: 'tt28666886', imdbRating: 'N/A', imdbVotes: 'N/A' }), { status: 200 });
      }
      if (u.includes('www.imdb.com/title/tt28666886/')) {
        return new Response(sampleHtml, { status: 200, headers: { 'content-type': 'text/html' } });
      }
      return new Response('Not found', { status: 404 });
    }));

    const res = await invokeHandler(imdbRatingHandler, { id: 'tt28666886' });
    expect(res.statusCode).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.rating).toBe('6.4');
    expect(res.body.votes).toBe('434 votes');
    expect(res.body.runtime).toBe(170);
    expect(res.body.source).toBe('imdb-live');
  });
});

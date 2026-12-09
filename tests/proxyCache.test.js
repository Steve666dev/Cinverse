import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import tmdbHandler from '../api/tmdb.js';
import omdbHandler from '../api/omdb.js';
import {
  clearProxyCache,
  fetchUpstreamWithCache
} from '../lib/upstreamProxy.js';
import { _resetRateLimitForTests } from '../lib/rateLimit.js';

function invoke(handler, { method = 'GET', query = {}, headers = { 'x-real-ip': '203.0.113.55' }, url = '' } = {}) {
  let statusCode = 0;
  let body = null;
  const resHeaders = {};
  return handler(
    { method, query, headers, url, originalUrl: url },
    {
      setHeader: (k, v) => { resHeaders[String(k).toLowerCase()] = v; },
      status: (c) => {
        statusCode = c;
        return {
          json: (d) => { body = d; },
          send: (d) => { body = d; },
          end: () => {}
        };
      }
    }
  ).then(() => ({ statusCode, body, headers: resHeaders }));
}

describe('lib/upstreamProxy caching, coalescing, headers, and upstream status mapping', () => {
  const origTmdb = process.env.TMDB_KEY;
  const origOmdb = process.env.OMDB_API_KEY;

  beforeEach(() => {
    clearProxyCache();
    _resetRateLimitForTests();
    delete process.env.KV_REST_API_URL;
    delete process.env.KV_REST_API_TOKEN;
    process.env.TMDB_KEY = 'server_tmdb_key';
    process.env.OMDB_API_KEY = 'server_omdb_key';
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    process.env.TMDB_KEY = origTmdb;
    process.env.OMDB_API_KEY = origOmdb;
  });

  it('deduplicates two identical TMDB calls (path as array vs string, ignoring api_key in cache key) into 1 upstream fetch', async () => {
    let upstreamCount = 0;
    vi.stubGlobal('fetch', vi.fn(async () => {
      upstreamCount += 1;
      return new Response(JSON.stringify({ results: [{ id: 1 }] }), { status: 200 });
    }));

    const p1 = await fetchUpstreamWithCache({
      kind: 'tmdb',
      path: ['discover', 'movie'].join('/'),
      queryParams: { page: '1', api_key: 'KEY_A' },
      buildUpstreamUrl: () => 'https://api.themoviedb.org/3/discover/movie?page=1&api_key=server_tmdb_key'
    });
    const p2 = await fetchUpstreamWithCache({
      kind: 'tmdb',
      path: 'discover/movie',
      queryParams: { api_key: 'KEY_B', page: '1' },
      buildUpstreamUrl: () => 'https://api.themoviedb.org/3/discover/movie?page=1&api_key=server_tmdb_key'
    });
    expect(p1.status).toBe(200);
    expect(p2.status).toBe(200);
    expect(upstreamCount).toBe(1);

    clearProxyCache();
    upstreamCount = 0;
    const h1 = await invoke(tmdbHandler, { query: { path: ['discover', 'movie'], page: '2' } });
    const h2 = await invoke(tmdbHandler, { query: { path: 'discover/movie', page: '2' } });
    expect(h1.statusCode).toBe(200);
    expect(h2.statusCode).toBe(200);
    expect(upstreamCount).toBe(1);
    expect(h1.headers['cache-control']).toBe('public, max-age=300, s-maxage=900, stale-while-revalidate=1800');
  });

  it('coalesces 20 concurrent identical OMDb lookups into 1 upstream fetch with 12h/1h Cache-Control', async () => {
    let upstreamCalls = 0;
    vi.stubGlobal('fetch', vi.fn(async () => {
      upstreamCalls += 1;
      await new Promise((r) => setTimeout(r, 20));
      return new Response(JSON.stringify({ Response: 'True', imdbID: 'tt27988879', imdbRating: '8.2' }), { status: 200 });
    }));

    const responses = await Promise.all(
      Array.from({ length: 20 }, () => invoke(omdbHandler, { query: { i: 'tt27988879' } }))
    );

    expect(upstreamCalls).toBe(1);
    for (const r of responses) {
      expect(r.statusCode).toBe(200);
      expect(r.body.imdbRating).toBe('8.2');
      expect(r.headers['cache-control']).toBe('public, max-age=3600, s-maxage=43200, stale-while-revalidate=86400');
    }
  });

  it('maps upstream 401/403 to 502 without caching and retries cleanly on the next call', async () => {
    let callNum = 0;
    vi.stubGlobal('fetch', vi.fn(async () => {
      callNum += 1;
      if (callNum === 1) {
        return new Response(JSON.stringify({ Response: 'False', Error: 'Request limit reached!' }), { status: 401 });
      }
      return new Response(JSON.stringify({ Response: 'True', imdbRating: '8.2' }), { status: 200 });
    }));

    const first = await invoke(omdbHandler, { query: { i: 'tt27988879' } });
    expect(first.statusCode).toBe(502);
    expect(first.headers['cache-control']).toBe('no-store');

    const second = await invoke(omdbHandler, { query: { i: 'tt27988879' } });
    expect(second.statusCode).toBe(200);
    expect(second.body.imdbRating).toBe('8.2');
    expect(callNum).toBe(2);
  });

  it('caches upstream 404 for 5 minutes and negative OMDb "Movie not found!" for 30 minutes', async () => {
    let tmdb404Calls = 0;
    let omdbNegCalls = 0;
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      const u = String(url);
      if (u.includes('themoviedb.org')) {
        tmdb404Calls += 1;
        return new Response(JSON.stringify({ status_message: 'Not found' }), { status: 404 });
      }
      omdbNegCalls += 1;
      return new Response(JSON.stringify({ Response: 'False', Error: 'Movie not found!' }), { status: 200 });
    }));

    const t1 = await invoke(tmdbHandler, { query: { path: 'movie/99999999' } });
    const t2 = await invoke(tmdbHandler, { query: { path: 'movie/99999999' } });
    expect(t1.statusCode).toBe(404);
    expect(t2.statusCode).toBe(404);
    expect(tmdb404Calls).toBe(1);

    const o1 = await invoke(omdbHandler, { query: { i: 'tt0000099' } });
    const o2 = await invoke(omdbHandler, { query: { i: 'tt0000099' } });
    expect(o1.statusCode).toBe(200);
    expect(o2.statusCode).toBe(200);
    expect(omdbNegCalls).toBe(1);
  });

  it('allows 150 sequential OMDb calls from one IP without returning 429', async () => {
    vi.stubGlobal('fetch', vi.fn(async () =>
      new Response(JSON.stringify({ Response: 'True', imdbRating: '8.0' }), { status: 200 })
    ));

    for (let i = 0; i < 150; i++) {
      const res = await invoke(omdbHandler, { query: { i: 'tt27988879' } });
      expect(res.statusCode).toBe(200);
    }
  });
  it('re-inserts staleFallback with a 60s grace TTL on upstream 5xx/network error so subsequent calls stay 200', async () => {
    let calls = 0;
    vi.stubGlobal('fetch', vi.fn(async () => {
      calls += 1;
      if (calls === 1) {
        return new Response(JSON.stringify({ results: [{ id: 77 }] }), { status: 200 });
      }
      return new Response('Upstream error', { status: 503 });
    }));

    const first = await fetchUpstreamWithCache({
      kind: 'tmdb',
      path: 'movie/77',
      ttlMs: 10,
      buildUpstreamUrl: () => 'https://api.themoviedb.org/3/movie/77?api_key=server_tmdb_key'
    });
    expect(first.status).toBe(200);
    expect(first.payload.results[0].id).toBe(77);

    await new Promise((r) => setTimeout(r, 25));

    // Expired -> upstream 503 -> serves stale & re-inserts into cache for 60s
    const second = await fetchUpstreamWithCache({
      kind: 'tmdb',
      path: 'movie/77',
      ttlMs: 10,
      buildUpstreamUrl: () => 'https://api.themoviedb.org/3/movie/77?api_key=server_tmdb_key'
    });
    expect(second.status).toBe(200);
    expect(second.stale).toBe(true);
    expect(second.payload.results[0].id).toBe(77);
    expect(calls).toBe(2);

    // Subsequent request hits re-inserted cache without calling failing upstream again
    const third = await fetchUpstreamWithCache({
      kind: 'tmdb',
      path: 'movie/77',
      ttlMs: 10,
      buildUpstreamUrl: () => 'https://api.themoviedb.org/3/movie/77?api_key=server_tmdb_key'
    });
    expect(third.status).toBe(200);
    expect(third.cacheHit).toBe(true);
    expect(third.payload.results[0].id).toBe(77);
    expect(calls).toBe(2);
  });
});

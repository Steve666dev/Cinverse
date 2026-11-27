import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import tmdbHandler from '../api/tmdb/[...path].js';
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

describe('lib/upstreamProxy caching, coalescing, headers, and rate limits (Step 6)', () => {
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

    // 1. Direct lib/upstreamProxy check with different api_key values in queryParams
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

    // 2. Handler path array vs path string coalescing & Cache-Control check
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

  it('does NOT cache OMDb HTTP 401 "Request limit reached" and retries upstream cleanly on the next call', async () => {
    let callNum = 0;
    vi.stubGlobal('fetch', vi.fn(async () => {
      callNum += 1;
      if (callNum === 1) {
        return new Response(JSON.stringify({ Response: 'False', Error: 'Request limit reached!' }), { status: 401 });
      }
      return new Response(JSON.stringify({ Response: 'True', imdbRating: '8.2' }), { status: 200 });
    }));

    const first = await invoke(omdbHandler, { query: { i: 'tt27988879' } });
    expect(first.statusCode).toBe(401);

    const second = await invoke(omdbHandler, { query: { i: 'tt27988879' } });
    expect(second.statusCode).toBe(200);
    expect(second.body.imdbRating).toBe('8.2');
    expect(callNum).toBe(2);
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
});

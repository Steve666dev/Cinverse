import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { fetchUpstreamWithCache, clearProxyCache } from '../lib/upstreamProxy.js';
import { applyRateLimit, _resetRateLimitForTests } from '../lib/rateLimit.js';
import tmdbHandler, { _resetTmdbCacheForTests } from '../api/tmdb.js';
import posterProxyHandler from '../api/poster-proxy.js';

function createMockRes() {
  const headers = new Map();
  let statusCode = 200;
  let body = null;
  return {
    headers,
    get statusCode() { return statusCode; },
    get body() { return body; },
    setHeader(k, v) { headers.set(String(k).toLowerCase(), String(v)); },
    removeHeader(k) { headers.delete(String(k).toLowerCase()); },
    status(code) { statusCode = code; return this; },
    json(data) { body = data; return this; },
    send(data) { body = data; return this; },
    end() { return this; }
  };
}

describe('Backend hardening, observability, and resilience', () => {
  const originalFetch = globalThis.fetch;
  const originalTmdbKey = process.env.TMDB_KEY;

  beforeEach(() => {
    clearProxyCache();
    _resetTmdbCacheForTests();
    _resetRateLimitForTests();
    process.env.TMDB_KEY = 'test-tmdb-key';
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    if (originalTmdbKey === undefined) delete process.env.TMDB_KEY;
    else process.env.TMDB_KEY = originalTmdbKey;
    vi.restoreAllMocks();
  });

  it('serves staleFallback with STALE flag when upstream returns HTTP 429', async () => {
    let calls = 0;
    globalThis.fetch = vi.fn(async () => {
      calls++;
      if (calls === 1) {
        return new Response(JSON.stringify({ results: [{ id: 101 }] }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        });
      }
      return new Response(JSON.stringify({ status_message: 'Rate limited' }), {
        status: 429,
        headers: { 'content-type': 'application/json' }
      });
    });

    const first = await fetchUpstreamWithCache({
      kind: 'tmdb',
      path: 'discover/movie',
      queryParams: { page: '1' },
      ttlMs: 10,
      buildUpstreamUrl: () => 'https://api.themoviedb.org/3/discover/movie?page=1&api_key=test'
    });
    expect(first.status).toBe(200);
    expect(first.cacheHit).toBe(false);

    await new Promise((r) => setTimeout(r, 25));

    const second = await fetchUpstreamWithCache({
      kind: 'tmdb',
      path: 'discover/movie',
      queryParams: { page: '1' },
      ttlMs: 10,
      buildUpstreamUrl: () => 'https://api.themoviedb.org/3/discover/movie?page=1&api_key=test'
    });
    expect(second.status).toBe(200);
    expect(second.stale).toBe(true);
    expect(second.payload.results[0].id).toBe(101);
  });

  it('emits X-Cache, Server-Timing, and X-RateLimit-Reset headers on api/tmdb', async () => {
    globalThis.fetch = vi.fn(async () =>
      new Response(JSON.stringify({ genres: [{ id: 28, name: 'Action' }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      })
    );

    const req1 = { method: 'GET', url: '/api/tmdb?path=genre/movie/list', query: { path: 'genre/movie/list' }, headers: {} };
    const res1 = createMockRes();
    await tmdbHandler(req1, res1);
    expect(res1.statusCode).toBe(200);
    expect(res1.headers.get('x-cache')).toBe('MISS');
    expect(res1.headers.get('server-timing')).toMatch(/^total;dur=\d+$/);
    expect(Number(res1.headers.get('x-ratelimit-reset'))).toBeGreaterThan(Math.floor(Date.now() / 1000));

    const res2 = createMockRes();
    await tmdbHandler(req1, res2);
    expect(res2.statusCode).toBe(200);
    expect(res2.headers.get('x-cache')).toBe('HIT');
  });

  it('coalesces concurrent identical requests in api/poster-proxy into a single upstream fetch', async () => {
    let upstreamCount = 0;
    const sampleBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    globalThis.fetch = vi.fn(async () => {
      upstreamCount++;
      await new Promise((r) => setTimeout(r, 25));
      return new Response(sampleBytes, {
        status: 200,
        headers: { 'content-type': 'image/jpeg', 'content-length': String(sampleBytes.byteLength) }
      });
    });

    const url = 'https://image.tmdb.org/t/p/w500/testposter.jpg';
    const makeReq = () => ({ method: 'GET', url: `/api/poster-proxy?url=${encodeURIComponent(url)}`, query: { url }, headers: {} });
    const [r1, r2, r3] = [createMockRes(), createMockRes(), createMockRes()];

    await Promise.all([
      posterProxyHandler(makeReq(), r1),
      posterProxyHandler(makeReq(), r2),
      posterProxyHandler(makeReq(), r3)
    ]);

    expect(upstreamCount).toBe(1);
    expect(r1.statusCode).toBe(200);
    expect(r2.statusCode).toBe(200);
    expect(r3.statusCode).toBe(200);
    expect(r1.headers.get('cache-control')).toBe('public, max-age=604800, immutable');
  });

  it('sets X-RateLimit-Reset header directly via applyRateLimit', async () => {
    const req = { headers: { 'x-real-ip': '203.0.113.42' } };
    const res = createMockRes();
    const ok = await applyRateLimit(req, res, { name: 'unit-test', max: 5, windowMs: 60_000 });
    expect(ok).toBe(true);
    expect(res.headers.get('x-ratelimit-limit')).toBe('5');
    expect(res.headers.get('x-ratelimit-remaining')).toBe('4');
    expect(Number(res.headers.get('x-ratelimit-reset'))).toBeGreaterThan(Math.floor(Date.now() / 1000));
  });
});

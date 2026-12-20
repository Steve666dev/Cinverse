import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  resolveCanonicalReleaseDate,
  extractYearFromReleaseDate,
  formatReleaseDateDisplay,
  normalizeIsoDate,
} from '../src/utils/releaseDateResolver';
import { mergeCanonicalMovie } from '../src/utils/reelDedupe';
import { fetchTMDBMovieById, fetchVerifiedMoviesApi, _resetVerifiedMoviesApiCacheForTests, formatPosterUrl } from '../src/data/api';

describe('Frontend ↔ Backend canonical movie release-date & metadata sync', () => {
  afterEach(() => {
    _resetVerifiedMoviesApiCacheForTests();
    vi.unstubAllGlobals();
  });

  it('resolveCanonicalReleaseDate prioritizes India (IN) theatrical type 3, then type 2, then global release_date', () => {
    expect(resolveCanonicalReleaseDate({
      release_date: '2026-12-24',
      release_dates: {
        results: [
          { iso_3166_1: 'US', release_dates: [{ type: 3, release_date: '2026-12-24T00:00:00.000Z' }] },
          { iso_3166_1: 'IN', release_dates: [{ type: 3, release_date: '2026-12-25T00:00:00.000Z' }] },
        ],
      },
    })).toBe('2026-12-25');

    expect(resolveCanonicalReleaseDate({
      release_date: '2026-12-25',
      release_dates: {
        results: [
          { iso_3166_1: 'IN', release_dates: [{ type: 2, release_date: '2026-12-24T00:00:00.000Z' }] },
        ],
      },
    })).toBe('2026-12-24');

    expect(resolveCanonicalReleaseDate({ release_date: '2026-12-24' })).toBe('2026-12-24');
    expect(normalizeIsoDate('2026-12-24T18:30:00.000Z')).toBe('2026-12-24');
    expect(extractYearFromReleaseDate('2026-12-24', 2025)).toBe(2026);
    expect(formatReleaseDateDisplay('2026-12-24')).toBe('24 Dec 2026');
  });

  it('fetchTMDBMovieById resolves India (IN) theatrical release_date over global date and suppresses unreleased ratings', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      id: 99887766,
      title: 'Witch on the Holy Night',
      release_date: '2026-11-20',
      runtime: 120,
      vote_average: 8.1,
      overview: 'Upcoming India theatrical release.',
      genres: [{ id: 16, name: 'Animation' }],
      external_ids: { imdb_id: 'tt9988776' },
      release_dates: {
        results: [
          { iso_3166_1: 'JP', release_dates: [{ type: 3, release_date: '2026-11-20T00:00:00.000Z' }] },
          { iso_3166_1: 'IN', release_dates: [{ type: 3, release_date: '2099-01-29T00:00:00.000Z' }] },
        ],
      },
      credits: { crew: [{ job: 'Director', name: 'Test Director' }], cast: [] },
      videos: { results: [] },
      'watch/providers': { results: {} },
      reviews: { results: [] },
    }), { status: 200 })));

    const movie = await fetchTMDBMovieById(99887766, 0, { skipBackgroundImdb: true });
    expect(movie).not.toBeNull();
    expect(movie?.releaseDate).toBe('2099-01-29');
    expect(movie?.y).toBe(2099);
    expect(movie?.imdbRating).toBeUndefined();
    expect(movie?.r).toBe(0);
  });

  it('mergeCanonicalMovie keeps canonical ISO releaseDate, aligns year, and strips unreleased ratings', () => {
    const base = {
      id: 101, t: 'King', y: 2025, releaseDate: undefined, g: 'Action',
      r: 8.5, imdbRating: '8.5', runtime: 197, dir: 'Siddharth Anand',
      tagline: '', blurb: 'Test', mood: ['all'], motif: 'action', reviews: [],
    };
    const live = { ...base, y: 2026, releaseDate: '2099-12-25', imdbRating: undefined, r: 0 };
    const merged = mergeCanonicalMovie(base, live);
    expect(merged.releaseDate).toBe('2099-12-25');
    expect(merged.y).toBe(2099);
    expect(merged.imdbRating).toBeUndefined();
    expect(merged.r).toBe(0);
  });
  it('fetchVerifiedMoviesApi coalesces 3 concurrent boot callers into 1 network request on both 200 and 503', async () => {
    let calls = 0;
    vi.stubGlobal('fetch', vi.fn(async () => {
      calls += 1;
      await new Promise((r) => setTimeout(r, 10));
      return new Response(JSON.stringify({ ok: true, movies: [{ id: 'tt1', title: 'King' }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }));

    const [a, b, c] = await Promise.all([
      fetchVerifiedMoviesApi('2026-12-18'),
      fetchVerifiedMoviesApi('2026-12-18'),
      fetchVerifiedMoviesApi('2026-12-18'),
    ]);
    expect(calls).toBe(1);
    expect(a?.movies?.length).toBe(1);
    expect(b?.movies?.length).toBe(1);
    expect(c?.movies?.length).toBe(1);

    _resetVerifiedMoviesApiCacheForTests();
    calls = 0;
    vi.stubGlobal('fetch', vi.fn(async () => {
      calls += 1;
      return new Response('{"ok":false}', { status: 503 });
    }));
    const [f1, f2, f3] = await Promise.all([
      fetchVerifiedMoviesApi('2026-12-18'),
      fetchVerifiedMoviesApi('2026-12-18'),
      fetchVerifiedMoviesApi('2026-12-18'),
    ]);
    expect(calls).toBe(1);
    expect(f1).toBeNull();
    expect(f2).toBeNull();
    expect(f3).toBeNull();
  });

  it('formatPosterUrl upgrades insecure http:// poster URLs to https://', () => {
    expect(formatPosterUrl('http://image.tmdb.org/t/p/w300/abc.jpg', 'w500')).toBe('https://image.tmdb.org/t/p/w500/abc.jpg');
    expect(formatPosterUrl('http://m.media-amazon.com/images/M/sample.jpg')).toBe('https://m.media-amazon.com/images/M/sample.jpg');
  });
  it('fetchVerifiedMoviesApi recovers automatically from a transient network reset', async () => {
    let attempts = 0;
    vi.stubGlobal('fetch', vi.fn(async () => {
      attempts += 1;
      if (attempts === 1) throw new TypeError('ERR_CONNECTION_RESET');
      return new Response(JSON.stringify({ ok: true, movies: [{ id: 'tt1', title: 'King' }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }));

    const result = await fetchVerifiedMoviesApi('2026-12-18');
    expect(attempts).toBe(2);
    expect(result?.movies?.length).toBe(1);
  });
  it('enrichMoviesWithLiveImdb coalesces concurrent rails into sorted 25-ID /api/imdb-rating?tmdbIds= batches', async () => {
    const batchUrls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string | URL) => {
      const u = String(url);
      if (u.includes('/data/cache/imdb_ratings_live.json')) {
        return new Response(JSON.stringify({}), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (u.includes('/api/imdb-rating?tmdbIds=')) {
        batchUrls.push(u);
        const idsParam = decodeURIComponent(u.split('tmdbIds=')[1] || '');
        const ids = idsParam.split(',').filter(Boolean);
        const results: Record<string, unknown> = {};
        for (const id of ids) {
          results[id] = {
            tmdbId: Number(id),
            imdbId: `tt00${id}`,
            releaseDate: '2025-04-10',
            rating: '8.1',
            votes: '42K',
            numericRating: 8.1,
            unreleased: false,
          };
        }
        return new Response(JSON.stringify({ ok: true, results }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response('Not found', { status: 404 });
    }));

    const { enrichMoviesWithLiveImdb } = await import('../src/data/api');
    const makeMovie = (id: number) => ({
      id,
      tmdbId: id,
      t: `Film ${id}`,
      y: 2025,
      releaseDate: '2025-04-10',
      g: 'Action',
      r: 0,
      runtime: 120,
      dir: 'Director',
      tagline: '',
      blurb: 'Plot',
      mood: ['all'],
      motif: 'action',
      reviews: [],
    });

    const railA = [makeMovie(880005), makeMovie(880002), makeMovie(880009)];
    const railB = [makeMovie(880002), makeMovie(880001), makeMovie(880007)];
    const railC = [makeMovie(880009), makeMovie(880003)];

    await Promise.all([
      enrichMoviesWithLiveImdb(railA),
      enrichMoviesWithLiveImdb(railB),
      enrichMoviesWithLiveImdb(railC),
    ]);

    expect(batchUrls.length).toBe(1);
    expect(decodeURIComponent(batchUrls[0])).toContain('tmdbIds=880001,880002,880003,880005,880007,880009');
    expect(railA[0].imdbRating).toBe('8.1');
    expect(railB[1].imdbRating).toBe('8.1');
    expect(railC[1].imdbRating).toBe('8.1');
  });
  it('recovers from transient 503/network reset on /api/tmdb discover rails and parallelizes Romance/Drama fallback', async () => {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.clear();
    }

    const attempts = new Map<string, number>();
    const romanceOrder: string[] = [];

    vi.stubGlobal('fetch', vi.fn(async (url: string | URL) => {
      const u = String(url);
      if (u.includes('/data/cache/imdb_ratings_live.json')) {
        return new Response(JSON.stringify({}), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (u.includes('/api/imdb-rating')) {
        const results: Record<string, unknown> = {};
        if (u.includes('tmdbIds=')) {
          const idsParam = decodeURIComponent((u.split('tmdbIds=')[1] || '').split('&')[0] || '');
          for (const id of idsParam.split(',').filter(Boolean)) {
            results[id] = {
              tmdbId: Number(id),
              imdbId: `tt00${id}`,
              releaseDate: '2026-05-10',
              rating: '7.5',
              votes: '12K',
              numericRating: 7.5,
              unreleased: false,
            };
          }
        }
        return new Response(JSON.stringify({ ok: true, results, ratings: {} }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (u.includes('/api/tmdb') && u.includes('discover%2Fmovie')) {
        const count = (attempts.get(u) || 0) + 1;
        attempts.set(u, count);

        // India Trending: fail attempt 1 with network reset on page 1 and 503 on page 2
        if (u.includes('with_origin_country=IN')) {
          if (u.includes('page=1') && count === 1) {
            throw new Error('Simulated transient network reset');
          }
          if (u.includes('page=2') && count === 1) {
            return new Response(JSON.stringify({ ok: false, error: 'Upstream timeout' }), { status: 503 });
          }
          const pageNum = u.includes('page=2') ? 2 : 1;
          const results = Array.from({ length: 14 }, (_, idx) => ({
            id: pageNum * 10000 + idx + 1,
            title: `India Film ${pageNum}-${idx + 1}`,
            poster_path: `/poster-${pageNum}-${idx + 1}.jpg`,
            release_date: '2026-06-15',
            original_language: 'hi',
            genre_ids: [28],
            vote_average: 7.4,
            vote_count: 200,
            overview: 'Test plot',
          }));
          return new Response(JSON.stringify({ results }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }

        // Romance/Drama: verify year + fallback pages start in parallel and recover from 502 on attempt 1
        if (u.includes('with_genres=18%2C10749')) {
          const tag = u.includes('primary_release_year=')
            ? 'year'
            : (u.includes('page=1') ? 'pop1' : 'pop2');
          if (count === 1) romanceOrder.push(tag);
          if (tag === 'year' && count === 1) {
            return new Response(JSON.stringify({ ok: false }), { status: 502 });
          }
          const base = tag === 'year' ? 71000 : tag === 'pop1' ? 72000 : 73000;
          const total = tag === 'year' ? 4 : 15;
          const results = Array.from({ length: total }, (_, idx) => ({
            id: base + idx + 1,
            title: `Romance ${tag}-${idx + 1}`,
            poster_path: `/rom-${tag}-${idx + 1}.jpg`,
            release_date: tag === 'year' ? '2026-05-10' : '2024-05-10',
            original_language: 'en',
            genre_ids: [18, 10749],
            vote_average: 7.6,
            vote_count: 500,
            overview: 'Romance plot',
          }));
          return new Response(JSON.stringify({ results }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
      }
      return new Response('Not found', { status: 404 });
    }));

    const { fetchIndiaTrendingMovies, fetchRomanceDramaMovies } = await import('../src/data/api');

    const [india, romance] = await Promise.all([
      fetchIndiaTrendingMovies(),
      fetchRomanceDramaMovies(),
    ]);

    expect(india.length).toBeGreaterThanOrEqual(20);
    expect(romance.length).toBe(28);
    // Current-year items stay prioritized first even though fallback pages ran in parallel
    expect(romance[0].t).toBe('Romance year-1');
    expect(romance[4].t).toBe('Romance pop1-1');
    // All 3 Romance/Drama requests kicked off in parallel before the year retry finished
    expect(new Set(romanceOrder)).toEqual(new Set(['year', 'pop1', 'pop2']));

    // Let background enrichRailInBackground's 25ms micro-batch flush against the stubbed fetch before afterEach unstubs it
    await new Promise((r) => setTimeout(r, 60));
  });
});

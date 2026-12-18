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
});

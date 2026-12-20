import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isMovieUnreleased } from '../src/utils/imdb';
import { mergeCanonicalMovie } from '../src/utils/reelDedupe';
import { verifyMovie } from '../server/verifyMovie.js';
import { filterSnapshotMovies } from '../lib/moviesPipeline.js';
import imdbRatingHandler, { _resetImdbRatingCacheForTests } from '../api/imdb-rating.js';
import { _resetRateLimitForTests } from '../lib/rateLimit.js';

function createMockRes() {
  const headers: Record<string, string> = {};
  let statusCode = 200;
  let body: unknown = null;
  const res = {
    setHeader(k: string, v: string) { headers[k.toLowerCase()] = String(v); },
    getHeader(k: string) { return headers[k.toLowerCase()]; },
    status(code: number) { statusCode = code; return res; },
    json(payload: unknown) { body = payload; return res; },
    end() { return res; },
  };
  return { res, getResult: () => ({ statusCode, headers, body: body as Record<string, unknown> }) };
}

describe('IMDb live rating accuracy & unreleased movie rating suppression', () => {
  beforeEach(() => {
    _resetRateLimitForTests();
    _resetImdbRatingCacheForTests();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('isMovieUnreleased accurately flags future releases and allows released / today films', () => {
    expect(isMovieUnreleased('2026-12-18', 2026, undefined, '2026-12-16')).toBe(true);
    expect(isMovieUnreleased('2026-12-16', 2026, undefined, '2026-12-16')).toBe(false);
    expect(isMovieUnreleased('2026-12-04', 2026, undefined, '2026-12-16')).toBe(false);
    expect(isMovieUnreleased(undefined, 2027, undefined, '2026-12-16')).toBe(true);
    expect(isMovieUnreleased(undefined, 2026, 'upcoming', '2026-12-16')).toBe(true);
    expect(isMovieUnreleased(undefined, 2026, 'Releasing in 2 days • 18 Dec 2026', '2026-12-16')).toBe(true);
  });

  it('verifyMovie strips ratings from future-dated movies even when OMDb provides one', () => {
    const tier1 = {
      id: 999001,
      title: 'Dune: Part Three',
      poster_path: '/dune3.jpg',
      original_language: 'en',
      release_date: '2026-12-18',
      external_ids: { imdb_id: 'tt31378509' },
      release_dates: {
        results: [{ iso_3166_1: 'IN', release_dates: [{ type: 3, release_date: '2026-12-18' }] }],
      },
    };
    const omdb = {
      Response: 'True',
      Type: 'movie',
      Title: 'Dune: Part Three',
      Year: '2026',
      Released: '18 Dec 2026',
      imdbID: 'tt31378509',
      imdbRating: '8.0',
      imdbVotes: '1,200',
    };

    const futureRes = verifyMovie(tier1, omdb, '2026-12-16');
    expect(futureRes.ok).toBe(true);
    expect(futureRes.cleanedMovie?.imdbRating).toBeUndefined();
    expect(futureRes.cleanedMovie?.rating).toBeUndefined();
    expect(futureRes.cleanedMovie?.imdbVotes).toBeUndefined();

    const releasedRes = verifyMovie(tier1, omdb, '2026-12-18');
    expect(releasedRes.ok).toBe(true);
    expect(releasedRes.cleanedMovie?.imdbRating).toBe('8.0');
    expect(releasedRes.cleanedMovie?.rating).toBe(8.0);
  });

  it('filterSnapshotMovies strips ratings from unreleased snapshot entries while keeping released ones', () => {
    const snapshot = [
      { id: 'tt31378509', imdbId: 'tt31378509', title: 'Dune: Part Three', releaseDate: '2026-12-18', imdbRating: '8.0', rating: 8.0, imdbVotes: '1K' },
      { id: 'tt38840418', imdbId: 'tt38840418', title: 'Eetha', releaseDate: '2026-12-04', imdbRating: '9.0', rating: 9.0, imdbVotes: '5K' },
    ];
    const liveMap = {
      tt31378509: { rating: '8.0', numericRating: 8.0, votes: '1K', updatedAt: Date.now() },
      tt38840418: { rating: '9.0', numericRating: 9.0, votes: '5K', updatedAt: Date.now() },
    };
    const out = filterSnapshotMovies(snapshot, '2026-12-16', liveMap, 0);
    const dune = out.find((m: { imdbId: string }) => m.imdbId === 'tt31378509');
    const eetha = out.find((m: { imdbId: string }) => m.imdbId === 'tt38840418');
    expect(dune?.imdbRating).toBeUndefined();
    expect(dune?.rating).toBeUndefined();
    expect(eetha?.imdbRating).toBe('9.0');
    expect(eetha?.rating).toBe(9.0);
  });

  it('api/imdb-rating prefers LIVE IMDb GraphQL (6.6) over stale OMDb (7.0)', async () => {
    process.env.OMDB_API_KEY = 'test_omdb_key';
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      const u = String(url);
      if (u.includes('caching.graphql.imdb.com')) {
        return new Response(JSON.stringify({
          data: {
            title: {
              ratingsSummary: { aggregateRating: 6.6, voteCount: 4120 },
              runtime: { seconds: 8400 },
              plot: { plotText: { plainText: 'Live plot' } },
              genres: { genres: [{ text: 'Action' }] },
              certificate: { rating: 'UA' },
            },
          },
        }), { status: 200 });
      }
      if (u.includes('omdbapi.com')) {
        return new Response(JSON.stringify({
          Response: 'True',
          imdbID: 'tt33056753',
          imdbRating: '7.0',
          imdbVotes: '3,100',
        }), { status: 200 });
      }
      return new Response('Not found', { status: 404 });
    }));

    const { res, getResult } = createMockRes();
    await imdbRatingHandler(
      { method: 'GET', headers: {}, query: { id: 'tt33056753' }, socket: { remoteAddress: '127.0.0.1' } },
      res
    );
    const out = getResult();
    expect(out.statusCode).toBe(200);
    expect(out.body.rating).toBe('6.6');
    expect(out.body.source).toBe('imdb-graphql');
  });

  it('mergeCanonicalMovie strips ratings when merging records of an unreleased film', () => {
    const a = {
      id: 1, t: 'Future Epic', y: 2099, releaseDate: '2099-05-01', g: 'Sci-Fi',
      r: 8.5, imdbRating: '8.5', imdbVotes: '100', runtime: 140, dir: 'Director',
      tagline: '', blurb: 'Test', mood: ['all'], motif: 'scifi', reviews: [],
    };
    const b = { ...a, imdbRating: '8.7', r: 8.7 };
    const merged = mergeCanonicalMovie(a, b);
    expect(merged.imdbRating).toBeUndefined();
    expect(merged.imdbVotes).toBeUndefined();
    expect(merged.r).toBe(0);
  });
  it('api/imdb-rating tmdbIds batch mode resolves India date, returns live IMDb ratings, and suppresses unreleased ratings', async () => {
    process.env.TMDB_KEY = 'test_tmdb_key';
    process.env.OMDB_API_KEY = 'test_omdb_key';
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      const u = String(url);
      if (u.includes('/movie/101?')) {
        return new Response(JSON.stringify({
          id: 101,
          imdb_id: 'tt1010101',
          runtime: 142,
          release_date: '2025-05-01',
          release_dates: { results: [{ iso_3166_1: 'IN', release_dates: [{ type: 3, release_date: '2025-05-01' }] }] },
        }), { status: 200 });
      }
      if (u.includes('/movie/202?')) {
        return new Response(JSON.stringify({
          id: 202,
          imdb_id: 'tt2020202',
          runtime: 150,
          release_date: '2099-12-25',
          release_dates: { results: [{ iso_3166_1: 'IN', release_dates: [{ type: 3, release_date: '2099-12-25' }] }] },
        }), { status: 200 });
      }
      if (u.includes('caching.graphql.imdb.com')) {
        return new Response(JSON.stringify({
          data: {
            title: {
              ratingsSummary: { aggregateRating: 8.4, voteCount: 92000 },
              runtime: { seconds: 8520 },
            },
          },
        }), { status: 200 });
      }
      return new Response('Not found', { status: 404 });
    }));

    const { res, getResult } = createMockRes();
    await imdbRatingHandler(
      { method: 'GET', headers: {}, query: { tmdbIds: '101,202' }, socket: { remoteAddress: '127.0.0.1' } },
      res
    );
    const out = getResult();
    expect(out.statusCode).toBe(200);
    const results = out.body.results as Record<string, Record<string, unknown>>;
    expect(results['101']?.rating).toBe('8.4');
    expect(results['101']?.imdbId).toBe('tt1010101');
    expect(results['101']?.unreleased).toBe(false);
    expect(results['202']?.unreleased).toBe(true);
    expect(results['202']?.rating).toBeUndefined();
  });
});

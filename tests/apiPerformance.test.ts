import { describe, it, expect, vi, afterEach } from 'vitest';
import { enrichMoviesWithLiveImdb, fetchTMDBMovieById, fetchTrailerVideoId, loadStaticImdbCache } from '../src/data/api';
import type { Movie } from '../src/types';

function makeStubMovie(id: number, title: string, year = 2026): Movie {
  return {
    id,
    t: title,
    y: year,
    g: 'Drama',
    r: 7.4,
    runtime: 120,
    dir: 'Director',
    tagline: `Drama · ${year}`,
    blurb: 'Overview',
    mood: ['drama'],
    motif: 'drama',
    reviews: []
  };
}

describe('Client API latency, coalescing, and rating consistency', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('overrides stale fallback snapshot rating (8.3) with newer imdb_ratings_live.json (8.2) across title and ID lookups', async () => {
    vi.resetModules();
    vi.stubGlobal('fetch', vi.fn(async (url: string | URL | Request) => {
      const u = String(url);
      if (u.startsWith('/api/movies')) {
        return new Response(JSON.stringify({
          ok: true,
          fallback: true,
          meta: { fetchedAt: '2026-11-16T04:39:41.019Z' },
          movies: [{
            id: 'tt27988879',
            imdbId: 'tt27988879',
            title: 'Ramayana: Rise of a Legend',
            year: 2026,
            rating: 8.3,
            imdbRating: '8.3',
            imdbVotes: '39K votes'
          }]
        }), { status: 200 });
      }
      if (u.includes('imdb_ratings_live.json')) {
        return new Response(JSON.stringify({
          tt27988879: {
            imdbId: 'tt27988879',
            rating: '8.2',
            votes: '45K votes',
            numericRating: 8.2,
            updatedAt: 1795616951268
          }
        }), { status: 200 });
      }
      if (u.startsWith('/api/omdb')) {
        return new Response(JSON.stringify({ Response: 'False' }), { status: 200 });
      }
      return new Response('{}', { status: 404 });
    }));

    const freshApi = await import('../src/data/api');
    await freshApi.loadStaticImdbCache();
    const movie = makeStubMovie(656908, 'Ramayana: Rise of a Legend', 2026);
    await freshApi.enrichMoviesWithLiveImdb([movie]);
    expect(movie.imdbRating).toBe('8.2');
    expect(movie.r).toBe(8.2);
    expect(movie.imdbVotes).toBe('45K votes');
  });

  it('deduplicates static cache loads and coalesces duplicate title|year OMDb lookups across concurrent rails', async () => {
    vi.resetModules();
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      const u = String(url);
      if (u.startsWith('/api/movies')) {
        return new Response(JSON.stringify({ ok: true, movies: [] }), { status: 200 });
      }
      if (u.includes('imdb_ratings_live.json')) {
        return new Response(JSON.stringify({}), { status: 200 });
      }
      if (u.startsWith('/api/omdb')) {
        await new Promise((r) => setTimeout(r, 15));
        return new Response(JSON.stringify({
          Response: 'True',
          imdbID: 'tt7778889',
          imdbRating: '7.9',
          imdbVotes: '12,000'
        }), { status: 200 });
      }
      throw new Error(`Unexpected URL: ${u}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const freshApi = await import('../src/data/api');
    const sharedMovies = () => [makeStubMovie(101, 'Coalesce Target Film', 2026)];

    const results = await Promise.all([
      freshApi.enrichMoviesWithLiveImdb(sharedMovies()),
      freshApi.enrichMoviesWithLiveImdb(sharedMovies()),
      freshApi.enrichMoviesWithLiveImdb(sharedMovies()),
      freshApi.enrichMoviesWithLiveImdb(sharedMovies()),
      freshApi.enrichMoviesWithLiveImdb(sharedMovies())
    ]);

    const urls = fetchMock.mock.calls.map((c) => String(c[0]));
    expect(urls.filter((u) => u.startsWith('/api/movies')).length).toBe(1);
    expect(urls.filter((u) => u.includes('imdb_ratings_live.json')).length).toBe(1);
    expect(urls.filter((u) => u.startsWith('/api/omdb')).length).toBe(1);
    for (const [m] of results) {
      expect(m.imdbRating).toBe('7.9');
    }
  });

  it('fetchLiveImdbRatingForMovie obeys /api/imdb-rating -> /api/omdb -> memoryImdbIdMap order without extra static fetch', async () => {
    vi.resetModules();
    const urls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string | URL | Request) => {
      const u = String(url);
      urls.push(u);
      if (u.startsWith('/api/movies')) {
        return new Response(JSON.stringify({ ok: true, movies: [] }), { status: 200 });
      }
      if (u.includes('imdb_ratings_live.json')) {
        return new Response(JSON.stringify({
          tt9991112: { rating: '6.8', votes: '2K votes', numericRating: 6.8 }
        }), { status: 200 });
      }
      return new Response('{}', { status: 500 });
    }));

    const freshApi = await import('../src/data/api');
    const res = await freshApi.fetchLiveImdbRatingForMovie('tt9991112', false);
    expect(res?.rating).toBe('6.8');
    expect(urls.findIndex((u) => u.startsWith('/api/imdb-rating'))).toBe(0);
    expect(urls.findIndex((u) => u.startsWith('/api/omdb'))).toBe(1);
    expect(urls.filter((u) => u.includes('imdb_ratings_live.json')).length).toBe(1);
  });

  it('fetchTMDBMovieById deduplicates concurrent hover and modal-open requests', async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      await new Promise((r) => setTimeout(r, 15));
      expect(String(url)).toContain('/api/tmdb/movie/777123');
      return new Response(JSON.stringify({
        id: 777123,
        title: 'Concurrent Film',
        release_date: '2026-10-10',
        vote_average: 8.1,
        runtime: 135,
        overview: 'Plot summary',
        credits: {
          cast: [{ id: 10, name: 'Lead Actor', character: 'Hero' }],
          crew: [{ job: 'Director', name: 'Jane Doe' }]
        },
        videos: {
          results: [{ site: 'YouTube', type: 'Trailer', official: true, key: 'dQw4w9WgXcQ' }]
        }
      }), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const [a, b] = await Promise.all([
      fetchTMDBMovieById(777123, 0),
      fetchTMDBMovieById(777123, 0)
    ]);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(a?.t).toBe('Concurrent Film');
    expect(a?.tmdbId).toBe(777123);
    expect(b?.t).toBe('Concurrent Film');
  });

  it('fetchTrailerVideoId passes imdbId (never malformed tmdbId=tt...) and deduplicates callers', async () => {
    const fetchMock = vi.fn(async () => {
      await new Promise((r) => setTimeout(r, 15));
      return new Response(JSON.stringify({ ok: true, videoId: 'n9xhJrPXop4' }), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const [v1, v2] = await Promise.all([
      fetchTrailerVideoId({ title: 'Gallery Film', year: 2026, imdbId: 'tt1234567' }),
      fetchTrailerVideoId({ title: 'Gallery Film', year: 2026, tmdbId: 'tt1234567' })
    ]);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const reqUrl = String(fetchMock.mock.calls[0][0]);
    expect(reqUrl).toContain('imdbId=tt1234567');
    expect(reqUrl).not.toContain('tmdbId=');
    expect(v1).toBe('n9xhJrPXop4');
    expect(v2).toBe('n9xhJrPXop4');
  });
});

// Keep unused imports tree-shaken cleanly
void loadStaticImdbCache;
void enrichMoviesWithLiveImdb;

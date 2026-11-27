import { describe, it, expect, vi, afterEach } from 'vitest';
import { enrichMoviesWithLiveImdb, fetchTMDBMovieById, fetchTrailerVideoId, loadStaticImdbCache, parseTMDBDiscoverMovie, MOVIE_METADATA_UPDATED_EVENT } from '../src/data/api';
import { formatDisplayRating, getImdbUrl } from '../src/utils/imdb';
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
      expect(String(url)).toMatch(/\/api\/tmdb\?path=movie(%2F|\/)777123/);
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

  it('resolves IMDb rating and real runtime via TMDB external_ids + /api/imdb-rating batch when OMDb title lookup misses', async () => {
    vi.resetModules();
    vi.stubGlobal('fetch', vi.fn(async (url: string | URL | Request) => {
      const u = String(url);
      if (u.startsWith('/api/movies')) {
        return new Response(JSON.stringify({ ok: true, movies: [] }), { status: 200 });
      }
      if (u.includes('imdb_ratings_live.json')) {
        return new Response(JSON.stringify({}), { status: 200 });
      }
      if (u.startsWith('/api/omdb')) {
        return new Response(JSON.stringify({ Response: 'False', Error: 'Movie not found!' }), { status: 200 });
      }
      if (u.includes('/api/tmdb') && (u.includes('movie/991122') || u.includes('movie%2F991122'))) {
        return new Response(JSON.stringify({
          id: 991122,
          title: 'Ranabaali',
          release_date: '2026-09-18',
          vote_average: 5.7,
          runtime: 179,
          external_ids: { imdb_id: 'tt9911220' },
          credits: { crew: [{ job: 'Director', name: 'Rahul Sankrityayan' }], cast: [] },
          videos: { results: [] }
        }), { status: 200 });
      }
      if (u.startsWith('/api/imdb-rating?ids=tt9911220')) {
        return new Response(JSON.stringify({
          ok: true,
          ratings: {
            tt9911220: {
              imdbId: 'tt9911220',
              rating: '7.0',
              votes: '6.4K votes',
              numericRating: 7.0
            }
          }
        }), { status: 200 });
      }
      throw new Error(`Unexpected URL: ${u}`);
    }));

    const freshApi = await import('../src/data/api');
    const card = freshApi.parseTMDBDiscoverMovie({
      id: 991122,
      title: 'Ranabaali',
      release_date: '2026-09-18',
      vote_average: 5.7,
      genre_ids: [36],
      poster_path: '/ranabaali.jpg'
    }, 0);
    // Discover items must not invent a fake 120m runtime before real details resolve
    expect(card.runtime).toBe(0);
    expect(card.tmdbId).toBe(991122);

    await freshApi.enrichMoviesWithLiveImdb([card]);
    expect(card.imdbId).toBe('tt9911220');
    expect(card.imdbRating).toBe('7.0');
    expect(card.imdbVotes).toBe('6.4K votes');
    expect(card.r).toBe(7.0);
    expect(card.runtime).toBe(179);
  });

  it('builds safe IMDb platform URLs and formats card/modal ratings consistently', () => {
    expect(getImdbUrl('tt27988879', 'Ramayana', 2026)).toBe('https://www.imdb.com/title/tt27988879/');
    expect(getImdbUrl(undefined, 'Ranabaali', 2026)).toBe('https://www.imdb.com/find/?q=Ranabaali%202026&s=tt');
    expect(getImdbUrl(undefined, 'Unknown', 2026, 'https://www.imdb.com/title/undefined/')).toBe('https://www.imdb.com/find/?q=Unknown%202026&s=tt');
    expect(formatDisplayRating('7')).toBe('7.0');
    expect(formatDisplayRating('N/A', 5.7)).toBe('5.7');
    expect(formatDisplayRating('8.2', 5.7)).toBe('8.2');
  });
});

// Keep unused imports tree-shaken cleanly
void loadStaticImdbCache;
void enrichMoviesWithLiveImdb;
void parseTMDBDiscoverMovie;
void MOVIE_METADATA_UPDATED_EVENT;

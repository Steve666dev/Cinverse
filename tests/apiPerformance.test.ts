import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  enrichMoviesWithLiveImdb,
  fetchTMDBMovieById,
  fetchTrailerVideoId
} from '../src/data/api';
import type { Movie } from '../src/types';

function makeStubMovie(id: number, title: string): Movie {
  return {
    id,
    t: title,
    y: 2026,
    g: 'Drama',
    r: 7.4,
    runtime: 120,
    dir: 'Director',
    tagline: 'Drama · 2026',
    blurb: 'Overview',
    mood: ['drama'],
    motif: 'drama',
    reviews: []
  };
}

describe('Client API latency & waterfall elimination', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('deduplicates cache loading across 5 concurrent rails and fires zero OMDb requests', async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      const u = String(url);
      if (u.startsWith('/api/movies')) {
        return new Response(JSON.stringify({ ok: true, movies: [] }), { status: 200 });
      }
      if (u.startsWith('/data/cache/imdb_ratings_live.json')) {
        return new Response(JSON.stringify({}), { status: 200 });
      }
      throw new Error(`Unexpected request during rail enrichment: ${u}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    await Promise.all([
      enrichMoviesWithLiveImdb([makeStubMovie(1, 'Alpha')]),
      enrichMoviesWithLiveImdb([makeStubMovie(2, 'Beta')]),
      enrichMoviesWithLiveImdb([makeStubMovie(3, 'Gamma')]),
      enrichMoviesWithLiveImdb([makeStubMovie(4, 'Delta')]),
      enrichMoviesWithLiveImdb([makeStubMovie(5, 'Epsilon')])
    ]);

    const urls = fetchMock.mock.calls.map((c) => String(c[0]));
    expect(urls.filter((u) => u.startsWith('/api/movies')).length).toBe(1);
    expect(urls.filter((u) => u.includes('imdb_ratings_live.json')).length).toBe(1);
    expect(urls.some((u) => u.startsWith('/api/omdb'))).toBe(false);
  });

  it('fetchTMDBMovieById deduplicates concurrent hover and modal-open requests', async () => {
    const fetchMock = vi.fn(async () => {
      await new Promise((r) => setTimeout(r, 15));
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
    expect(a?.dir).toBe('Jane Doe');
    expect(a?.trailerUrl).toContain('dQw4w9WgXcQ');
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

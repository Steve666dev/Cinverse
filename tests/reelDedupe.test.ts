import { describe, expect, it } from 'vitest';
import type { Movie } from '../src/types';
import { dedupeHomepageReels, mergeCanonicalMovie } from '../src/utils/reelDedupe';

function makeMovie(overrides: Partial<Movie> & { id: number; t: string }): Movie {
  return {
    y: 2026,
    g: 'Drama',
    r: 7.2,
    runtime: 0,
    dir: 'Unknown',
    tagline: '',
    blurb: 'Short overview.',
    mood: ['all'],
    motif: 'drama',
    reviews: [],
    ...overrides,
  };
}

describe('dedupeHomepageReels & mergeCanonicalMovie', () => {
  it('never shows the same movie in more than one of the 5 homepage sections (by id, imdbId, or title+year)', () => {
    const sharedByIdUnenriched = makeMovie({ id: 101, t: 'Dune: Messiah', y: 2026, r: 7.4 });
    const sharedByIdEnriched = makeMovie({
      id: 101,
      tmdbId: 101,
      imdbId: 'tt1160419',
      imdbRating: '8.6',
      imdbVotes: '420,000',
      r: 8.6,
      runtime: 162,
      dir: 'Denis Villeneuve',
      blurb: 'Full rich verified synopsis for Dune: Messiah.',
      t: 'Dune: Messiah',
      y: 2026,
    });

    const sharedByTitleAndYearA = makeMovie({ id: 202, t: 'Kalki 2898 AD', y: 2026, r: 7.1 });
    const sharedByTitleAndYearB = makeMovie({ id: 999202, t: 'Kalki 2898-AD!', y: 2026, imdbRating: '8.1', r: 8.1, runtime: 175 });

    const sharedByImdbA = makeMovie({ id: 303, imdbId: 'tt9999303', t: 'Past Lives II', y: 2026 });
    const sharedByImdbB = makeMovie({ id: 888303, imdbId: 'TT9999303', t: 'Past Lives 2', y: 2026 });

    const result = dedupeHomepageReels({
      forYou: [sharedByIdUnenriched, makeMovie({ id: 1, t: 'ForYou Only' })],
      indiaTrending: [sharedByIdEnriched, sharedByTitleAndYearA, makeMovie({ id: 2, t: 'India Only' })],
      globalTrending: [sharedByIdEnriched, sharedByTitleAndYearB, sharedByImdbA, makeMovie({ id: 3, t: 'Global Only' })],
      scifi: [sharedByIdEnriched, sharedByTitleAndYearB, makeMovie({ id: 4, t: 'SciFi Only' })],
      romance: [sharedByImdbB, makeMovie({ id: 5, t: 'Romance Only' })],
    });

    // Priority order: For You keeps Dune: Messiah, and inherits enriched details from later rails
    expect(result.forYou.map((m) => m.id)).toEqual([101, 1]);
    expect(result.forYou[0].imdbRating).toBe('8.6');
    expect(result.forYou[0].runtime).toBe(162);
    expect(result.forYou[0].dir).toBe('Denis Villeneuve');

    // India's Trending excludes 101, keeps Kalki with merged metadata
    expect(result.indiaTrending.map((m) => m.id)).toEqual([202, 2]);
    expect(result.indiaTrending[0].imdbRating).toBe('8.1');
    expect(result.indiaTrending[0].runtime).toBe(175);

    // Global Trending excludes both Dune & Kalki, keeps Past Lives & Global Only
    expect(result.globalTrending.map((m) => m.id)).toEqual([303, 3]);

    // Sci-Fi excludes Dune & Kalki
    expect(result.scifi.map((m) => m.id)).toEqual([4]);

    // Heart & Soul excludes Past Lives (matched via case-insensitive IMDb ID)
    expect(result.romance.map((m) => m.id)).toEqual([5]);

    // Global uniqueness guarantee across all 5 rails
    const allShown = [
      ...result.forYou,
      ...result.indiaTrending,
      ...result.globalTrending,
      ...result.scifi,
      ...result.romance,
    ];
    expect(new Set(allShown.map((m) => m.id)).size).toBe(allShown.length);
  });

  it('caps each section cleanly at maxPerReel while backfilling from deeper pools', () => {
    const shared = Array.from({ length: 14 }, (_, i) => makeMovie({ id: i + 1, t: `Shared ${i + 1}` }));
    const extras = Array.from({ length: 14 }, (_, i) => makeMovie({ id: 100 + i, t: `Global Extra ${i + 1}` }));

    const result = dedupeHomepageReels(
      {
        forYou: shared,
        indiaTrending: [...shared, ...Array.from({ length: 14 }, (_, i) => makeMovie({ id: 200 + i, t: `India Extra ${i + 1}` }))],
        globalTrending: [...shared, ...extras],
        scifi: [],
        romance: [],
      },
      14
    );

    expect(result.forYou).toHaveLength(14);
    expect(result.indiaTrending).toHaveLength(14);
    expect(result.globalTrending).toHaveLength(14);
    const allIds = [...result.forYou, ...result.indiaTrending, ...result.globalTrending].map((m) => m.id);
    expect(new Set(allIds).size).toBe(42);
  });

  it('mergeCanonicalMovie never drops verified IMDb metadata when merged with an unenriched copy', () => {
    const stale = makeMovie({ id: 55, t: 'Arrival', y: 2016, r: 7.1, runtime: 0, dir: 'Unknown' });
    const rich = makeMovie({
      id: 55,
      t: 'Arrival',
      y: 2016,
      imdbId: 'tt2543164',
      imdbRating: '7.9',
      imdbVotes: '780,000',
      r: 7.9,
      runtime: 116,
      dir: 'Denis Villeneuve',
      trailerYoutubeId: 'tFMo3UJ4B4g',
    });

    const mergedA = mergeCanonicalMovie(stale, rich);
    const mergedB = mergeCanonicalMovie(rich, stale);

    for (const m of [mergedA, mergedB]) {
      expect(m.imdbId).toBe('tt2543164');
      expect(m.imdbRating).toBe('7.9');
      expect(m.imdbVotes).toBe('780,000');
      expect(m.r).toBe(7.9);
      expect(m.runtime).toBe(116);
      expect(m.dir).toBe('Denis Villeneuve');
      expect(m.trailerYoutubeId).toBe('tFMo3UJ4B4g');
    }
  });
});

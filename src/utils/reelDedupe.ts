import type { Movie } from '../types';
import { normalizeIsoDate, extractYearFromReleaseDate } from './releaseDateResolver';
import { isMovieUnreleased } from './imdb';

export interface HomepageReelsInput {
  forYou: Movie[];
  indiaTrending: Movie[];
  globalTrending: Movie[];
  scifi: Movie[];
  romance: Movie[];
}

export interface HomepageReelsOutput {
  forYou: Movie[];
  indiaTrending: Movie[];
  globalTrending: Movie[];
  scifi: Movie[];
  romance: Movie[];
}

function normalizeTitle(title?: string): string {
  if (!title) return '';
  return title
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '')
    .trim();
}

function hasValidImdbRating(rating?: string): boolean {
  if (!rating) return false;
  const trimmed = rating.trim();
  if (!trimmed || trimmed.toUpperCase() === 'N/A') return false;
  const num = parseFloat(trimmed);
  return Number.isFinite(num) && num > 0;
}

function isMeaningfulText(val?: string, placeholders: string[] = []): boolean {
  if (!val) return false;
  const trimmed = val.trim();
  if (!trimmed) return false;
  const lower = trimmed.toLowerCase();
  return !placeholders.includes(lower);
}

/**
 * Returns every canonical identity key for a Movie so duplicates are caught
 * whether matched by TMDB ID, IMDb ID, or normalized Title + Year.
 */
export function getMovieCanonicalKeys(movie: Movie): string[] {
  const keys: string[] = [];
  if (typeof movie.tmdbId === 'number' && Number.isFinite(movie.tmdbId) && movie.tmdbId > 0) {
    keys.push(`tmdb:${movie.tmdbId}`);
  }
  if (typeof movie.id === 'number' && Number.isFinite(movie.id) && movie.id > 0) {
    keys.push(`id:${movie.id}`);
    keys.push(`tmdb:${movie.id}`);
  }
  if (movie.imdbId && /^tt\d+$/i.test(movie.imdbId.trim())) {
    keys.push(`imdb:${movie.imdbId.trim().toLowerCase()}`);
  }
  const normTitle = normalizeTitle(movie.t);
  if (normTitle) {
    const year = typeof movie.y === 'number' && movie.y > 1800
      ? movie.y
      : (movie.releaseDate ? parseInt(movie.releaseDate.slice(0, 4), 10) || 0 : 0);
    keys.push(year > 1800 ? `title:${normTitle}|${year}` : `title:${normTitle}`);
  }
  return Array.from(new Set(keys));
}

/**
 * Deterministically merges two representations of the same Movie so that
 * live IMDb ratings, votes, runtime, cast, providers, trailers, and descriptions
 * are never lost or mismatched across sections.
 */
export function mergeCanonicalMovie(primary: Movie, secondary: Movie): Movie {
  const primaryHasImdb = hasValidImdbRating(primary.imdbRating);
  const secondaryHasImdb = hasValidImdbRating(secondary.imdbRating);

  let imdbRating = primary.imdbRating;
  let imdbVotes = primary.imdbVotes;
  let r = primary.r;

  if (!primaryHasImdb && secondaryHasImdb) {
    imdbRating = secondary.imdbRating;
    imdbVotes = secondary.imdbVotes || primary.imdbVotes;
    const secNum = parseFloat(String(secondary.imdbRating));
    r = Number.isFinite(secNum) && secNum > 0 ? secNum : (secondary.r > 0 ? secondary.r : primary.r);
  } else if (primaryHasImdb && secondaryHasImdb) {
    if (!imdbVotes && secondary.imdbVotes) imdbVotes = secondary.imdbVotes;
    if (!(r > 0) && secondary.r > 0) r = secondary.r;
  } else if (!(r > 0) && secondary.r > 0) {
    r = secondary.r;
  }

  const primaryBlurb = (primary.blurb || '').trim();
  const secondaryBlurb = (secondary.blurb || '').trim();
  const blurb = secondaryBlurb.length > primaryBlurb.length ? secondary.blurb : primary.blurb;

  const primaryDirGood = isMeaningfulText(primary.dir, ['unknown', 'n/a', 'tba']);
  const secondaryDirGood = isMeaningfulText(secondary.dir, ['unknown', 'n/a', 'tba']);
  const dir = primaryDirGood ? primary.dir : (secondaryDirGood ? secondary.dir : primary.dir);

  const primaryTaglineGood = isMeaningfulText(primary.tagline, ['n/a']);
  const secondaryTaglineGood = isMeaningfulText(secondary.tagline, ['n/a']);
  const tagline = primaryTaglineGood ? primary.tagline : (secondaryTaglineGood ? secondary.tagline : primary.tagline);

  const castMembers = (primary.castMembers && primary.castMembers.length >= (secondary.castMembers?.length || 0))
    ? primary.castMembers
    : secondary.castMembers;

  const watchProviders = (primary.watchProviders && primary.watchProviders.length >= (secondary.watchProviders?.length || 0))
    ? primary.watchProviders
    : secondary.watchProviders;

  const reviews = (primary.reviews && primary.reviews.length >= (secondary.reviews?.length || 0))
    ? primary.reviews
    : secondary.reviews;

  const mergedReleaseDate = normalizeIsoDate(primary.releaseDate) || normalizeIsoDate(secondary.releaseDate) || primary.releaseDate || secondary.releaseDate;
  const mergedYear = extractYearFromReleaseDate(mergedReleaseDate, primary.y > 0 ? primary.y : secondary.y);
  const unreleased = isMovieUnreleased(mergedReleaseDate, mergedYear);

  return {
    ...secondary,
    ...primary,
    id: primary.id || secondary.id,
    tmdbId: primary.tmdbId ?? secondary.tmdbId,
    imdbId: primary.imdbId || secondary.imdbId,
    releaseDate: mergedReleaseDate,
    y: mergedYear,
    imdbRating: unreleased ? undefined : imdbRating,
    imdbVotes: unreleased ? undefined : imdbVotes,
    r: unreleased ? 0 : r,
    runtime: primary.runtime > 0 ? primary.runtime : (secondary.runtime > 0 ? secondary.runtime : 0),
    g: isMeaningfulText(primary.g, ['theatrical', 'movie']) ? primary.g : (secondary.g || primary.g),
    dir,
    cast: (primary.cast && primary.cast.length >= (secondary.cast?.length || 0)) ? primary.cast : (secondary.cast || primary.cast),
    castMembers,
    tagline,
    blurb,
    lang: primary.lang || secondary.lang,
    img: primary.img || secondary.img,
    trailerYoutubeId: primary.trailerYoutubeId || secondary.trailerYoutubeId,
    trailerUrl: primary.trailerUrl || secondary.trailerUrl,
    watchProviders,
    watchUrl: primary.watchUrl || secondary.watchUrl,
    reviews: reviews || [],
  };
}

/**
 * Deduplicates movies globally across the 5 homepage sections in top-to-bottom
 * display priority order:
 *   1. For You
 *   2. India's Trending
 *   3. Global Trending
 *   4. Worlds Beyond Ours (Sci-Fi)
 *   5. Heart & Soul (Romance / Drama)
 *
 * Also unifies metadata across any duplicate copies before filtering so every
 * kept movie carries the most complete details available.
 */
export function dedupeHomepageReels(
  rails: HomepageReelsInput,
  maxPerReel = 14
): HomepageReelsOutput {
  const orderedLists: Array<keyof HomepageReelsInput> = [
    'forYou',
    'indiaTrending',
    'globalTrending',
    'scifi',
    'romance',
  ];

  // Pass 1: build canonical merged record per unique movie across all 5 rails
  const canonicalByKey = new Map<string, Movie>();
  for (const railKey of orderedLists) {
    for (const movie of rails[railKey]) {
      if (!movie) continue;
      const keys = getMovieCanonicalKeys(movie);
      let existing: Movie | undefined;
      for (const k of keys) {
        const hit = canonicalByKey.get(k);
        if (hit) {
          existing = hit;
          break;
        }
      }
      const unified = existing ? mergeCanonicalMovie(existing, movie) : movie;
      for (const k of getMovieCanonicalKeys(unified)) {
        canonicalByKey.set(k, unified);
      }
    }
  }

  // Pass 2: assign each unique movie to at most ONE homepage section
  const seenKeys = new Set<string>();
  const pickUniqueForRail = (list: Movie[]): Movie[] => {
    const out: Movie[] = [];
    for (const movie of list) {
      if (!movie) continue;
      const keys = getMovieCanonicalKeys(movie);
      if (keys.length === 0) continue;
      if (keys.some((k) => seenKeys.has(k))) continue;

      let canonical = movie;
      for (const k of keys) {
        const hit = canonicalByKey.get(k);
        if (hit) {
          canonical = hit;
          break;
        }
      }

      const finalKeys = getMovieCanonicalKeys(canonical);
      if (finalKeys.some((k) => seenKeys.has(k))) continue;
      finalKeys.forEach((k) => seenKeys.add(k));
      out.push(canonical);
      if (out.length >= maxPerReel) break;
    }
    return out;
  };

  return {
    forYou: pickUniqueForRail(rails.forYou),
    indiaTrending: pickUniqueForRail(rails.indiaTrending),
    globalTrending: pickUniqueForRail(rails.globalTrending),
    scifi: pickUniqueForRail(rails.scifi),
    romance: pickUniqueForRail(rails.romance),
  };
}

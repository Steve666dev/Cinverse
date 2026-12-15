const DEFAULT_TITLE = 'Cineverse — Find your next great film';
const DEFAULT_DESCRIPTION = "Cineverse reads the mood you're in and finds the perfect film for tonight.";
const SITE_ORIGIN = 'https://cinverse-six.vercel.app';

export interface SeoMovieSummary {
  id?: number | string;
  tmdbId?: number | string;
  imdbId?: string;
  title?: string;
  name?: string;
  Title?: string;
  year?: string | number;
  releaseYear?: string | number;
  plot?: string;
  overview?: string;
  synopsis?: string;
  desc?: string;
  description?: string;
  poster?: string;
  posterUrl?: string;
  img?: string;
}

export function getMovieIdFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  const val = new URLSearchParams(window.location.search).get('movie');
  return val && /^[a-zA-Z0-9_-]{1,24}$/.test(val.trim()) ? val.trim() : null;
}

export function syncMovieUrl(movieId: string | number | null | undefined, mode: 'push' | 'replace' = 'push'): void {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    const current = url.searchParams.get('movie');
    const next = movieId !== null && movieId !== undefined ? String(movieId) : null;
    if (current === next) return;
    if (next) {
      url.searchParams.set('movie', next);
    } else {
      url.searchParams.delete('movie');
    }
    const nextHref = url.pathname + url.search + url.hash;
    if (mode === 'push') {
      window.history.pushState({ movie: next }, '', nextHref);
    } else {
      window.history.replaceState({ movie: next }, '', nextHref);
    }
  } catch {
    // Ignore history restrictions in sandboxed environments
  }
}

function upsertMeta(attr: 'name' | 'property', key: string, content: string): void {
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function upsertCanonical(href: string): void {
  let el = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!el) {
    el = document.createElement('link');
    el.setAttribute('rel', 'canonical');
    document.head.appendChild(el);
  }
  el.setAttribute('href', href);
}

export function applyMovieSeoMetadata(movie: SeoMovieSummary | null): void {
  if (typeof document === 'undefined') return;

  const origin =
    typeof window !== 'undefined' && window.location.origin.startsWith('http')
      ? window.location.origin
      : SITE_ORIGIN;

  if (!movie) {
    document.title = DEFAULT_TITLE;
    upsertMeta('name', 'description', DEFAULT_DESCRIPTION);
    upsertMeta('property', 'og:title', DEFAULT_TITLE);
    upsertMeta('property', 'og:description', DEFAULT_DESCRIPTION);
    upsertMeta('property', 'og:image', `${origin}/movies-gallery-logo.png`);
    upsertCanonical(`${origin}/`);
    return;
  }

  const resolvedTitle = (movie.title || movie.name || movie.Title || '').trim() || 'Featured Film';
  const resolvedYear = movie.year ?? movie.releaseYear;
  const resolvedPlot = (movie.plot || movie.overview || movie.synopsis || movie.desc || movie.description || '').trim();
  const resolvedPoster = movie.poster || movie.posterUrl || movie.img;

  const yearSuffix = resolvedYear ? ` (${resolvedYear})` : '';
  const title = `${resolvedTitle}${yearSuffix} — Cineverse`;
  const description = resolvedPlot
    ? resolvedPlot.slice(0, 160)
    : `Explore ${resolvedTitle}${yearSuffix} ratings, trailer, cast, and streaming options on Cineverse.`;
  const movieKey = movie.tmdbId ?? movie.id;
  const canonicalUrl = movieKey !== undefined ? `${origin}/?movie=${encodeURIComponent(String(movieKey))}` : `${origin}/`;

  document.title = title;
  upsertMeta('name', 'description', description);
  upsertMeta('property', 'og:title', title);
  upsertMeta('property', 'og:description', description);
  if (resolvedPoster) {
    upsertMeta('property', 'og:image', resolvedPoster);
  }
  upsertCanonical(canonicalUrl);
}
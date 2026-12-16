import { getDeviceToday } from './deviceDate';
import { parseYMD, toDayNumber } from './releaseStatus';

const IMDB_ID_RE = /^tt\d{5,12}$/;
const UPCOMING_STATUS_RE = /^(?:upcoming|coming soon|releasing in\b|post production|in production|planned)/i;

/**
 * Returns true if a movie has not been released yet relative to the user's current local date.
 * Unreleased movies must NEVER display a rating badge or score anywhere in the UI.
 */
export function isMovieUnreleased(
  releaseDate?: string | null,
  year?: number | string | null,
  status?: string | null,
  todayIso?: string
): boolean {
  const refIso = todayIso || getDeviceToday().iso;
  const todayYMD = parseYMD(refIso);

  if (releaseDate && todayYMD) {
    const relYMD = parseYMD(releaseDate);
    if (relYMD) {
      return toDayNumber(relYMD.y, relYMD.m, relYMD.d) > toDayNumber(todayYMD.y, todayYMD.m, todayYMD.d);
    }
  }

  if (status && UPCOMING_STATUS_RE.test(String(status).trim())) {
    return true;
  }

  if (todayYMD && year !== undefined && year !== null) {
    const numYear = typeof year === 'number' ? year : parseInt(String(year).match(/\d{4}/)?.[0] || '0', 10);
    if (Number.isFinite(numYear) && numYear > todayYMD.y) {
      return true;
    }
  }

  return false;
}

/**
 * Formats an IMDb rating string or fallback numeric score to one decimal place (e.g. "7.0", "8.2").
 */
export function formatDisplayRating(imdbRating?: string, numericFallback?: number): string {
  if (imdbRating && imdbRating !== 'N/A') {
    const parsed = parseFloat(String(imdbRating));
    if (Number.isFinite(parsed) && parsed > 0) {
      return parsed.toFixed(1);
    }
    return String(imdbRating).trim();
  }
  if (typeof numericFallback === 'number' && Number.isFinite(numericFallback) && numericFallback > 0) {
    return numericFallback.toFixed(1);
  }
  return '';
}

/**
 * Resolves a safe external IMDb URL for a film, falling back to an IMDb title search if ID is missing.
 */
export function getImdbUrl(
  imdbId?: string,
  title?: string,
  year?: number | string,
  explicitUrl?: string
): string {
  const cleanId = (imdbId || '').trim();
  if (IMDB_ID_RE.test(cleanId)) {
    return `https://www.imdb.com/title/${cleanId}/`;
  }
  if (
    explicitUrl &&
    explicitUrl.startsWith('https://www.imdb.com/') &&
    !explicitUrl.includes('undefined')
  ) {
    return explicitUrl;
  }
  const q = `${(title || '').trim()} ${year ? String(year).trim() : ''}`.trim();
  return q
    ? `https://www.imdb.com/find/?q=${encodeURIComponent(q)}&s=tt`
    : 'https://www.imdb.com/';
}

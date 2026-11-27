const IMDB_ID_RE = /^tt\d{5,12}$/;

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

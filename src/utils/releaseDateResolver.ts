import { parseYMD } from './releaseStatus';

export interface TmdbReleaseDateEntry {
  type?: number;
  release_date?: string;
  note?: string;
}

export interface TmdbReleaseDatesRegion {
  iso_3166_1?: string;
  release_dates?: TmdbReleaseDateEntry[];
}

export interface TmdbReleaseDateLike {
  release_date?: string;
  first_air_date?: string;
  release_dates?: {
    results?: TmdbReleaseDatesRegion[];
  };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function normalizeIsoDate(raw?: string | null): string | undefined {
  if (!raw || typeof raw !== 'string') return undefined;
  const match = raw.trim().match(/^(\d{4}-\d{2}-\d{2})/);
  if (!match) return undefined;
  const parsed = parseYMD(match[1]);
  if (!parsed) return undefined;
  return `${String(parsed.y).padStart(4, '0')}-${String(parsed.m).padStart(2, '0')}-${String(parsed.d).padStart(2, '0')}`;
}

/**
 * Resolves the canonical release date matching backend server/verifyMovie.js:
 * 1. India (IN) Theatrical (type === 3)
 * 2. India (IN) Limited Theatrical (type === 2)
 * 3. TMDB top-level release_date / first_air_date
 */
export function resolveCanonicalReleaseDate(data?: TmdbReleaseDateLike | null): string | undefined {
  if (!data || typeof data !== 'object') return undefined;
  const regions = data.release_dates?.results;
  if (Array.isArray(regions)) {
    const inRegion = regions.find((r) => String(r?.iso_3166_1 || '').toUpperCase() === 'IN');
    const inDates = Array.isArray(inRegion?.release_dates) ? inRegion.release_dates : [];
    const theatrical = inDates
      .filter((d) => d?.type === 3)
      .map((d) => normalizeIsoDate(d?.release_date))
      .filter((d): d is string => Boolean(d))
      .sort();
    if (theatrical.length > 0) return theatrical[0];

    const limited = inDates
      .filter((d) => d?.type === 2)
      .map((d) => normalizeIsoDate(d?.release_date))
      .filter((d): d is string => Boolean(d))
      .sort();
    if (limited.length > 0) return limited[0];
  }
  return normalizeIsoDate(data.release_date) || normalizeIsoDate(data.first_air_date);
}

export function extractYearFromReleaseDate(releaseDate?: string | null, fallbackYear = 0): number {
  const iso = normalizeIsoDate(releaseDate);
  if (iso) {
    const y = parseInt(iso.slice(0, 4), 10);
    if (Number.isFinite(y) && y > 1800) return y;
  }
  return Number.isFinite(fallbackYear) && fallbackYear > 0 ? fallbackYear : 0;
}

export function formatReleaseDateDisplay(releaseDate?: string | null): string {
  const iso = normalizeIsoDate(releaseDate);
  if (!iso) return '';
  const parsed = parseYMD(iso);
  if (!parsed) return '';
  return `${String(parsed.d).padStart(2, '0')} ${MONTHS[parsed.m - 1]} ${parsed.y}`;
}

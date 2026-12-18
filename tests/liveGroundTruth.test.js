import { describe, it, expect } from 'vitest';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

dotenv.config({ path: path.join(ROOT_DIR, 'server', '.env') });
dotenv.config();

const TMDB_KEY = process.env.TMDB_KEY || process.env.VITE_TMDB_API_KEY || '';
const API_BASE = (process.env.LIVE_API_BASE || 'https://cinverse-six.vercel.app').replace(/\/+$/, '');
const hasLiveFlag = Boolean(process.env.LIVE_TESTS);

function getIndiaTodayIso() {
  const ist = new Date(Date.now() + 330 * 60 * 1000);
  return ist.toISOString().slice(0, 10);
}

function resolveAuthoritativeInDate(detail) {
  const regions = detail?.release_dates?.results;
  if (Array.isArray(regions)) {
    const inRegion = regions.find((r) => String(r?.iso_3166_1 || '').toUpperCase() === 'IN');
    const inDates = Array.isArray(inRegion?.release_dates) ? inRegion.release_dates : [];
    const t3 = inDates
      .filter((d) => d?.type === 3 && d?.release_date)
      .map((d) => d.release_date.slice(0, 10))
      .sort();
    if (t3.length > 0) return t3[0];

    const t2 = inDates
      .filter((d) => d?.type === 2 && d?.release_date)
      .map((d) => d.release_date.slice(0, 10))
      .sort();
    if (t2.length > 0) return t2[0];
  }
  return typeof detail?.release_date === 'string' ? detail.release_date.slice(0, 10) : '';
}

async function fetchTmdbMovieDetail(tmdbId) {
  const url = TMDB_KEY
    ? `https://api.themoviedb.org/3/movie/${tmdbId}?api_key=${TMDB_KEY}&append_to_response=release_dates`
    : `${API_BASE}/api/tmdb?path=movie/${tmdbId}&append_to_response=release_dates`;
  const res = await fetch(url, { signal: AbortSignal.timeout(12000) });
  expect(res.ok).toBe(true);
  return res.json();
}

describe.skipIf(!hasLiveFlag)('Live Ground-Truth Tests (Real APIs)', () => {
  it('1. Live TMDB check: India (IN) theatrical release_dates resolve cleanly for known release', async () => {
    // King (TMDB 1145110) has distinct global vs India (IN) theatrical dates
    const data = await fetchTmdbMovieDetail(1145110);
    const inDate = resolveAuthoritativeInDate(data);
    expect(inDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const inRegion = data.release_dates?.results?.find((r) => r.iso_3166_1 === 'IN');
    expect(inRegion).toBeDefined();
  }, 20000);

  it('2. Every movie returned by /api/movies strictly matches authoritative Tier 1 India date and hides unreleased ratings', async () => {
    const todayIso = getIndiaTodayIso();
    const res = await fetch(`${API_BASE}/api/movies?today=${todayIso}`, { signal: AbortSignal.timeout(20000) });
    expect(res.ok).toBe(true);
    const data = await res.json();
    expect(data.ok).toBe(true);
    expect(Array.isArray(data.movies)).toBe(true);
    expect(data.movies.length).toBeGreaterThan(0);

    for (const movie of data.movies) {
      if (movie.tmdbId) {
        const detail = await fetchTmdbMovieDetail(movie.tmdbId);
        const authoritativeDate = resolveAuthoritativeInDate(detail);
        if (authoritativeDate) {
          expect(movie.releaseDate).toBe(authoritativeDate);
        }
      }
      if (movie.releaseDate > todayIso) {
        expect(movie.imdbRating).toBeFalsy();
      }
    }
  }, 120000);
});

import { applyApiSecurity } from '../lib/apiSecurity.js';
import { applyRateLimit } from '../lib/rateLimit.js';
import { getTmdbApiKey, getOmdbApiKey } from '../lib/serverKeys.js';
import { parseYMD } from '../lib/releaseWindow.js';
import {
  resolveTodayStr,
  fetchLiveMoviesFromTmdbAndOmdb,
  loadLatestSnapshotMovies
} from '../lib/moviesPipeline.js';

const CACHE_TTL_MS = 120 * 1000;
const responseCacheByDay = new Map();
const inFlightByDay = new Map();

export function _resetMoviesCacheForTests() {
  responseCacheByDay.clear();
  inFlightByDay.clear();
}

export default async function handler(req, res) {
  if (!applyApiSecurity(req, res)) return;
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=300, stale-while-revalidate=1800');
  res.setHeader('Pragma', 'no-cache');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method && req.method !== 'GET') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  if (!(await applyRateLimit(req, res, { name: 'movies', max: 30, windowMs: 60_000 }))) {
    return;
  }

  const rawToday = req?.query?.today;
  if (rawToday !== undefined) {
    const trimmed = typeof rawToday === 'string' ? rawToday.trim() : '';
    if (!trimmed || !parseYMD(trimmed)) {
      return res.status(400).json({ ok: false, error: 'Invalid today parameter. Expected YYYY-MM-DD.' });
    }
  }

  // Ignore all query parameters except `today` so cache-buster params cannot bypass caching
  const region = 'IN';
  const todayStr = resolveTodayStr(req);
  const now = Date.now();

  const cached = responseCacheByDay.get(todayStr);
  if (cached && now < cached.expiresAt) {
    return res.status(200).json(cached.payload);
  }

  let runPromise = inFlightByDay.get(todayStr);
  if (!runPromise) {
    runPromise = (async () => {
      const TMDB_KEY = getTmdbApiKey();
      const OMDB_KEY = getOmdbApiKey();

      let liveError = null;

      if (TMDB_KEY) {
        try {
          const liveMovies = await fetchLiveMoviesFromTmdbAndOmdb(todayStr, region, TMDB_KEY, OMDB_KEY);
          if (liveMovies.length > 0) {
            const payload = {
              ok: true,
              today: todayStr,
              region,
              source: 'TMDB + OMDb (Live)',
              fallback: false,
              movies: liveMovies,
              meta: {
                fetchedAt: new Date().toISOString(),
                count: liveMovies.length
              }
            };
            if (responseCacheByDay.size >= 14) { responseCacheByDay.delete(responseCacheByDay.keys().next().value); }
            responseCacheByDay.set(todayStr, {
              payload,
              expiresAt: Date.now() + CACHE_TTL_MS
            });
            return { statusCode: 200, payload };
          }
          liveError = 'TMDB returned zero movies in active release window';
        } catch (err) {
          liveError = err?.message || 'Live TMDB fetch failed';
        }
      } else {
        liveError = 'TMDB_KEY environment variable not configured';
      }

      const fallbackSnap = loadLatestSnapshotMovies(todayStr, region);
      if (fallbackSnap) {
        return {
          statusCode: 200,
          payload: {
            ...fallbackSnap.data,
            ok: true,
            today: todayStr,
            region,
            source: 'Snapshot Fallback',
            fallback: true,
            movies: fallbackSnap.movies,
            meta: {
              ...(fallbackSnap.data.meta || {}),
              fallback: true,
              liveError,
              recomputedAt: new Date().toISOString()
            }
          }
        };
      }

      return { statusCode: 500, payload: { ok: false, error: liveError || 'Theatrical movies unavailable' } };
    })().finally(() => {
      inFlightByDay.delete(todayStr);
    });

    inFlightByDay.set(todayStr, runPromise);
  }

  const outcome = await runPromise;
  return res.status(outcome.statusCode).json(outcome.payload);
}

import { applyApiSecurity } from '../lib/apiSecurity.js';
import { applyRateLimit } from '../lib/rateLimit.js';
import { getTmdbApiKey, getOmdbApiKey } from '../lib/serverKeys.js';
import { parseYMD } from '../lib/releaseWindow.js';
import {
  resolveTodayStr,
  fetchLiveMoviesFromTmdbAndOmdb,
  loadLatestSnapshotMovies,
  getIndiaToday
} from '../lib/moviesPipeline.js';

const CACHE_TTL_MS = 120 * 1000;
const FAILURE_COOLDOWN_MS = 45 * 1000;
const LIVE_CACHE_CONTROL = 'public, max-age=60, s-maxage=300, stale-while-revalidate=600';
const FALLBACK_CACHE_CONTROL = 'public, s-maxage=30';

const responseCacheByDay = new Map();
const inFlightByDay = new Map();
let liveFailureUntil = 0;

export function _resetMoviesCacheForTests() {
  responseCacheByDay.clear();
  inFlightByDay.clear();
  liveFailureUntil = 0;
}

function sendJson(res, statusCode, payload, cacheControl) {
  res.setHeader('Cache-Control', cacheControl);
  return res.status(statusCode).json(payload);
}

function buildSnapshotOutcome(todayStr, region) {
  const fallbackSnap = loadLatestSnapshotMovies(todayStr, region);
  if (!fallbackSnap) {
    return {
      statusCode: 500,
      cacheControl: 'no-store',
      payload: { ok: false, error: 'Theatrical movies unavailable' }
    };
  }

  const { liveError: _le, ...cleanMeta } = fallbackSnap.data.meta || {};
  return {
    statusCode: 200,
    cacheControl: FALLBACK_CACHE_CONTROL,
    payload: {
      ...fallbackSnap.data,
      ok: true,
      today: todayStr,
      region,
      source: 'Snapshot Fallback',
      fallback: true,
      movies: fallbackSnap.movies,
      meta: {
        ...cleanMeta,
        fallback: true,
        recomputedAt: new Date().toISOString()
      }
    }
  };
}

export default async function handler(req, res) {
  const startedAt = Date.now();
  if (!applyApiSecurity(req, res)) return;
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Content-Type', 'application/json');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  if (req.method && req.method !== 'GET') {
    return sendJson(res, 405, { ok: false, error: 'Method not allowed' }, 'no-store');
  }

  if (!(await applyRateLimit(req, res, { name: 'movies', max: 30, windowMs: 60_000, distributed: false }))) {
    return;
  }

  const rawToday = req?.query?.today;
  if (rawToday !== undefined) {
    const trimmed = typeof rawToday === 'string' ? rawToday.trim() : '';
    if (!trimmed || !parseYMD(trimmed)) {
      return sendJson(res, 400, { ok: false, error: 'Invalid today parameter. Expected YYYY-MM-DD.' }, 'no-store');
    }
  }

  const region = 'IN';
  const todayStr = resolveTodayStr(req);
  const now = Date.now();

  const cached = responseCacheByDay.get(todayStr);
  if (cached && now < cached.expiresAt) {
    responseCacheByDay.delete(todayStr);
    responseCacheByDay.set(todayStr, cached);
    res.setHeader('X-Cache', 'HIT');
    res.setHeader('Server-Timing', `total;dur=${Date.now() - startedAt}`);
    return sendJson(res, 200, cached.payload, LIVE_CACHE_CONTROL);
  }

  // Cooldown guard: after a failed live attempt, serve snapshot immediately for 45 seconds
  if (now < liveFailureUntil) {
    const snapOutcome = buildSnapshotOutcome(todayStr, region);
    return sendJson(res, snapOutcome.statusCode, snapOutcome.payload, snapOutcome.cacheControl);
  }

  let runPromise = inFlightByDay.get(todayStr);
  if (!runPromise) {
    runPromise = (async () => {
      const TMDB_KEY = getTmdbApiKey();
      const OMDB_KEY = getOmdbApiKey();

      let liveError = null;
      let shouldTripCooldown = false;

      if (TMDB_KEY) {
        try {
          const liveMovies = await fetchLiveMoviesFromTmdbAndOmdb(todayStr, region, TMDB_KEY, OMDB_KEY, {
            deadlineMs: 8000
          });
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
            return { statusCode: 200, cacheControl: LIVE_CACHE_CONTROL, payload };
          }
          liveError = 'TMDB returned zero movies in active release window';
          if (todayStr === getIndiaToday().iso) {
            shouldTripCooldown = true;
          }
        } catch (err) {
          liveError = err?.message || 'Live TMDB fetch failed';
          shouldTripCooldown = true;
        }
      } else {
        liveError = 'TMDB_KEY environment variable not configured';
        shouldTripCooldown = true;
      }

      if (shouldTripCooldown) {
        liveFailureUntil = Date.now() + FAILURE_COOLDOWN_MS;
        console.warn('[api/movies] Live pipeline failed, activating 45s cooldown:', liveError);
      } else {
        console.warn('[api/movies] Zero live movies for non-current date, skipping global cooldown:', todayStr);
      }
      return buildSnapshotOutcome(todayStr, region);
    })().finally(() => {
      inFlightByDay.delete(todayStr);
    });

    inFlightByDay.set(todayStr, runPromise);
  }

  const outcome = await runPromise;
  res.setHeader('X-Cache', outcome.payload?.fallback ? 'STALE' : 'MISS');
  res.setHeader('Server-Timing', `total;dur=${Date.now() - startedAt}`);
  return sendJson(res, outcome.statusCode, outcome.payload, outcome.cacheControl);
}
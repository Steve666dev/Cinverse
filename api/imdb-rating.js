import fs from 'fs';
import path from 'path';
import { applyApiSecurity } from '../lib/apiSecurity.js';
import { applyRateLimit } from '../lib/rateLimit.js';
import { getOmdbApiKey, getTmdbApiKey } from '../lib/serverKeys.js';
import { clearProxyCache, fetchUpstreamWithCache } from '../lib/upstreamProxy.js';
import { formatImdbVotes } from '../server/imdbDataset.js';
import { fetchImdbLiveDetails, clearImdbLiveFallbackCache } from '../lib/imdbLiveFallback.js';

const RESPONSE_TTL_MS = 15 * 60 * 1000;
const PARTIAL_RESPONSE_TTL_MS = 120_000;
const ITEM_POSITIVE_TTL_MS = 30 * 60 * 1000;
const ITEM_NEGATIVE_TTL_MS = 3 * 60 * 1000;
const TMDB_META_TTL_MS = 6 * 60 * 60 * 1000;
const OMDB_TTL_MS = 24 * 60 * 60 * 1000;
const BATCH_CONCURRENCY = 30;
const OMDB_HEDGE_DELAY_MS = 500;
const ALLOWED_QUERY_KEYS = new Set(['id', 'ids', 'tmdbids', 'title', 'year']);
const CACHE_BUST_KEYS = new Set(['_', 'cb', 't', 'timestamp', 'rand']);
const IMDB_ID_RE = /^tt\d{7,10}$/;
const TMDB_ID_RE = /^\d{1,10}$/;

const SUCCESS_CACHE_CONTROL = 'public, s-maxage=21600, stale-while-revalidate=86400';
const TMDB_BATCH_CACHE_CONTROL = 'public, s-maxage=1800, stale-while-revalidate=7200';
const PARTIAL_CACHE_CONTROL = 'public, s-maxage=120';
const NOT_FOUND_CACHE_CONTROL = 'public, s-maxage=1800';

const responseCache = new Map();
const inFlight = new Map();
const itemCache = new Map();
const itemInFlight = new Map();
const tmdbMetaCache = new Map();
let staticRatingsMemo = null;

export function _resetImdbRatingCacheForTests() {
  responseCache.clear();
  inFlight.clear();
  itemCache.clear();
  itemInFlight.clear();
  tmdbMetaCache.clear();
  staticRatingsMemo = null;
  clearProxyCache();
  clearImdbLiveFallbackCache();
}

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
      .map((d) => String(d.release_date).slice(0, 10))
      .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
      .sort();
    if (t3.length > 0) return t3[0];

    const t2 = inDates
      .filter((d) => d?.type === 2 && d?.release_date)
      .map((d) => String(d.release_date).slice(0, 10))
      .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
      .sort();
    if (t2.length > 0) return t2[0];
  }
  const primary = typeof detail?.release_date === 'string' ? detail.release_date.slice(0, 10) : '';
  return /^\d{4}-\d{2}-\d{2}$/.test(primary) ? primary : '';
}

function loadStaticRatingsMap() {
  if (staticRatingsMemo !== null) {
    return staticRatingsMemo;
  }

  const possiblePaths = [
    new URL('../public/data/cache/imdb_ratings_live.json', import.meta.url),
    path.join(process.cwd(), 'public', 'data', 'cache', 'imdb_ratings_live.json')
  ];

  for (const filePath of possiblePaths) {
    try {
      if (typeof filePath === 'object' || fs.existsSync(filePath)) {
        const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        if (parsed && typeof parsed === 'object') {
          staticRatingsMemo = parsed;
          return staticRatingsMemo;
        }
      }
    } catch (err) {
      if (err?.code !== 'ENOENT') {
        console.warn('[imdb-rating] Failed reading static ratings cache:', err?.message || 'parse error');
      }
    }
  }
  staticRatingsMemo = {};
  return staticRatingsMemo;
}

function setLru(map, key, value, ttlMs, maxSize = 2000) {
  if (map.has(key)) {
    map.delete(key);
  } else if (map.size >= maxSize) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
  map.set(key, { value, expiresAt: Date.now() + ttlMs });
}

function getLru(map, key) {
  const entry = map.get(key);
  if (!entry) return undefined;
  if (Date.now() >= entry.expiresAt) {
    map.delete(key);
    return undefined;
  }
  return entry.value;
}

async function fetchOmdbCached(params, omdbKey) {
  if (!omdbKey) return null;
  const canonical = new URLSearchParams(params);
  const outcome = await fetchUpstreamWithCache({
    kind: 'omdb',
    path: '',
    queryParams: canonical,
    ttlMs: OMDB_TTL_MS,
    timeoutMs: 2200,
    buildUpstreamUrl: () => {
      const search = new URLSearchParams(canonical);
      search.set('apikey', omdbKey);
      return `https://www.omdbapi.com/?${search.toString()}`;
    }
  });

  if (outcome.status !== 200 || !outcome.payload || typeof outcome.payload !== 'object') {
    return null;
  }

  const oData = outcome.payload;
  if (oData.Response !== 'False' && oData.imdbRating && oData.imdbRating !== 'N/A') {
    const numRating = parseFloat(oData.imdbRating);
    if (numRating > 0) {
      const numVotes = oData.imdbVotes && oData.imdbVotes !== 'N/A'
        ? parseInt(String(oData.imdbVotes).replace(/,/g, ''), 10)
        : 0;
      const runtimeMatch = oData.Runtime && oData.Runtime !== 'N/A' ? String(oData.Runtime).match(/\d+/) : null;
      const runtimeMins = runtimeMatch ? parseInt(runtimeMatch[0], 10) : 0;
      return {
        imdbId: oData.imdbID,
        rating: numRating.toFixed(1),
        votes: numVotes > 0 ? formatImdbVotes(numVotes) : undefined,
        numericRating: numRating,
        numericVotes: numVotes,
        runtime: runtimeMins > 0 ? runtimeMins : undefined,
        plot: oData.Plot && oData.Plot !== 'N/A' ? oData.Plot : undefined,
        genre: oData.Genre && oData.Genre !== 'N/A' ? oData.Genre : undefined,
        director: oData.Director && oData.Director !== 'N/A' ? oData.Director : undefined,
        source: 'omdb-live',
        updatedAt: Date.now()
      };
    }
  }
  return null;
}

async function resolveSingleImdbLive(singleId, omdbKey, { imdbTimeoutMs = 2200 } = {}) {
  const cached = getLru(itemCache, singleId);
  if (cached !== undefined) return cached;

  let run = itemInFlight.get(singleId);
  if (!run) {
    run = (async () => {
      let omdbPromise = null;
      let hedgeTimer = null;

      if (omdbKey) {
        hedgeTimer = setTimeout(() => {
          omdbPromise = fetchOmdbCached({ i: singleId }, omdbKey).catch(() => null);
        }, OMDB_HEDGE_DELAY_MS);
      }

      const imdbLive = await fetchImdbLiveDetails(singleId, { timeoutMs: imdbTimeoutMs }).catch(() => null);
      if (hedgeTimer) clearTimeout(hedgeTimer);

      // Strictly prefer LIVE IMDb.com score whenever available
      if (imdbLive && imdbLive.numericRating > 0 && imdbLive.rating) {
        setLru(itemCache, singleId, imdbLive, ITEM_POSITIVE_TTL_MS);
        return imdbLive;
      }

      if (omdbKey) {
        const omdbLive = await (omdbPromise || fetchOmdbCached({ i: singleId }, omdbKey).catch(() => null));
        if (omdbLive) {
          setLru(itemCache, singleId, omdbLive, ITEM_POSITIVE_TTL_MS);
          return omdbLive;
        }
      }

      setLru(itemCache, singleId, null, ITEM_NEGATIVE_TTL_MS);
      return null;
    })().finally(() => {
      itemInFlight.delete(singleId);
    });
    itemInFlight.set(singleId, run);
  }

  return run;
}

async function fetchLightweightTmdbMeta(tmdbId, tmdbKey) {
  const cached = getLru(tmdbMetaCache, tmdbId);
  if (cached !== undefined) return cached;
  if (!tmdbKey) return null;

  const queryParams = new URLSearchParams({ append_to_response: 'external_ids,release_dates' });
  const outcome = await fetchUpstreamWithCache({
    kind: 'tmdb',
    path: `movie/${tmdbId}`,
    queryParams,
    ttlMs: TMDB_META_TTL_MS,
    timeoutMs: 3000,
    buildUpstreamUrl: () =>
      `https://api.themoviedb.org/3/movie/${tmdbId}?api_key=${encodeURIComponent(tmdbKey)}&append_to_response=external_ids,release_dates`
  });

  if (outcome.status !== 200 || !outcome.payload || typeof outcome.payload !== 'object') {
    return null;
  }

  const d = outcome.payload;
  const rawImdb = d.imdb_id || d.external_ids?.imdb_id || '';
  const imdbId = IMDB_ID_RE.test(String(rawImdb)) ? String(rawImdb) : undefined;
  const releaseDate = resolveAuthoritativeInDate(d);
  const runtime = typeof d.runtime === 'number' && d.runtime > 0 ? d.runtime : undefined;
  const meta = { tmdbId: Number(tmdbId), imdbId, releaseDate: releaseDate || undefined, runtime };
  setLru(tmdbMetaCache, tmdbId, meta, TMDB_META_TTL_MS, 2500);
  return meta;
}

async function mapWithConcurrency(items, concurrency, mapper) {
  const results = new Array(items.length);
  let nextIndex = 0;

  async function worker() {
    while (nextIndex < items.length) {
      const idx = nextIndex++;
      results[idx] = await mapper(items[idx], idx);
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, items.length) }, () => worker());
  await Promise.all(workers);
  return results;
}

function sendJson(res, status, payload, cacheControl) {
  res.setHeader('Cache-Control', cacheControl);
  return res.status(status).json(payload);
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

  if (!(await applyRateLimit(req, res, { name: 'imdb-rating', max: 180, windowMs: 60_000, distributed: false }))) {
    return;
  }

  const query = req.query && typeof req.query === 'object' ? req.query : {};
  for (const key of Object.keys(query)) {
    const lower = key.toLowerCase();
    if (lower === 'apikey' || lower === 'api_key') {
      return sendJson(res, 400, { ok: false, error: 'Client API keys are not permitted' }, 'no-store');
    }
    if (!ALLOWED_QUERY_KEYS.has(lower) && !CACHE_BUST_KEYS.has(lower)) {
      return sendJson(res, 400, { ok: false, error: 'Unsupported query parameter' }, 'no-store');
    }
  }

  const { id, ids, title, year } = query;
  const rawTmdbIds = query.tmdbIds ?? query.tmdbids;
  const OMDB_KEY = getOmdbApiKey();
  const TMDB_KEY = getTmdbApiKey();

  let mode = '';
  let uniqueIds = [];
  let uniqueTmdbIds = [];
  let cleanId = '';
  let cleanTitle = '';
  let cleanYear = '';
  let cacheKey = '';

  if (rawTmdbIds && typeof rawTmdbIds === 'string') {
    const parsed = Array.from(new Set(
      rawTmdbIds.split(',').map((s) => s.trim()).filter((s) => TMDB_ID_RE.test(s))
    )).slice(0, 30);
    if (parsed.length === 0) {
      return sendJson(res, 400, { ok: false, error: 'Missing valid TMDB IDs' }, 'no-store');
    }
    mode = 'tmdbBatch';
    uniqueTmdbIds = parsed;
    cacheKey = `tmdbIds:${getIndiaTodayIso()}:${[...parsed].sort().join(',')}`;
  } else if (ids && typeof ids === 'string') {
    const parsed = Array.from(new Set(
      ids.split(',').map((s) => s.trim()).filter((s) => IMDB_ID_RE.test(s))
    )).slice(0, 30);
    if (parsed.length === 0) {
      return sendJson(res, 400, { ok: false, error: 'Missing valid IMDb IDs' }, 'no-store');
    }
    mode = 'batch';
    uniqueIds = parsed;
    cacheKey = `ids:${[...parsed].sort().join(',')}`;
  } else if (id && typeof id === 'string') {
    cleanId = id.trim();
    if (!IMDB_ID_RE.test(cleanId)) {
      return sendJson(res, 400, { ok: false, error: 'Invalid IMDb ID format' }, 'no-store');
    }
    mode = 'single';
    cacheKey = `id:${cleanId}`;
  } else if (title && typeof title === 'string') {
    cleanTitle = title.trim();
    if (!cleanTitle || cleanTitle.length > 200) {
      return sendJson(res, 400, { ok: false, error: 'Invalid title parameter' }, 'no-store');
    }
    cleanYear = year !== undefined ? String(year).trim() : '';
    if (cleanYear && !/^\d{4}$/.test(cleanYear)) {
      return sendJson(res, 400, { ok: false, error: 'Invalid year parameter' }, 'no-store');
    }
    mode = 'title';
    cacheKey = `title:${cleanTitle.toLowerCase()}|y:${cleanYear}`;
  } else {
    return sendJson(res, 400, { ok: false, error: 'Missing id, ids, tmdbIds, or title parameter' }, 'no-store');
  }

  const cachedEntry = responseCache.get(cacheKey);
  if (cachedEntry && Date.now() < cachedEntry.expiresAt) {
    responseCache.delete(cacheKey);
    responseCache.set(cacheKey, cachedEntry);
    res.setHeader('X-Cache', 'HIT');
    res.setHeader('Server-Timing', `total;dur=${Date.now() - startedAt}`);
    return sendJson(res, 200, cachedEntry.payload, cachedEntry.cacheControl || SUCCESS_CACHE_CONTROL);
  }

  let runPromise = inFlight.get(cacheKey);
  if (!runPromise) {
    runPromise = (async () => {
      if (mode === 'tmdbBatch') {
        if (!TMDB_KEY) {
          return { status: 503, payload: { ok: false, error: 'TMDB service not configured' }, cacheControl: 'no-store' };
        }
        const todayIso = getIndiaTodayIso();
        const results = {};
        const fallbackEntries = [];

        await mapWithConcurrency(uniqueTmdbIds, BATCH_CONCURRENCY, async (tidStr) => {
          const meta = await fetchLightweightTmdbMeta(tidStr, TMDB_KEY);
          if (!meta) return;

          const isUnreleased = Boolean(meta.releaseDate && meta.releaseDate > todayIso);
          if (isUnreleased) {
            results[tidStr] = {
              tmdbId: meta.tmdbId,
              imdbId: meta.imdbId,
              releaseDate: meta.releaseDate,
              runtime: meta.runtime,
              unreleased: true
            };
            return;
          }

          if (!meta.imdbId) {
            results[tidStr] = {
              tmdbId: meta.tmdbId,
              releaseDate: meta.releaseDate,
              runtime: meta.runtime,
              unreleased: false
            };
            return;
          }

          const live = await resolveSingleImdbLive(meta.imdbId, OMDB_KEY, { imdbTimeoutMs: 1800 });
          if (live && live.numericRating > 0 && live.rating) {
            results[tidStr] = {
              tmdbId: meta.tmdbId,
              imdbId: meta.imdbId,
              releaseDate: meta.releaseDate,
              runtime: meta.runtime || live.runtime,
              rating: live.rating,
              votes: live.votes,
              numericRating: live.numericRating,
              director: live.director,
              source: live.source,
              unreleased: false
            };
            return;
          }

          fallbackEntries.push({ tidStr, meta });
        });

        if (fallbackEntries.length > 0) {
          const ratingsMap = loadStaticRatingsMap();
          for (const { tidStr, meta } of fallbackEntries) {
            const entry = ratingsMap[meta.imdbId];
            if (entry && entry.numericRating > 0 && entry.rating) {
              results[tidStr] = {
                tmdbId: meta.tmdbId,
                imdbId: meta.imdbId,
                releaseDate: meta.releaseDate,
                runtime: meta.runtime || entry.runtime,
                rating: entry.rating,
                votes: entry.votes,
                numericRating: entry.numericRating,
                fallback: true,
                unreleased: false
              };
            } else {
              results[tidStr] = {
                tmdbId: meta.tmdbId,
                imdbId: meta.imdbId,
                releaseDate: meta.releaseDate,
                runtime: meta.runtime,
                unreleased: false
              };
            }
          }
        }

        const payload = { ok: true, results };
        const hasFallback = fallbackEntries.length > 0;
        const batchTtl = hasFallback ? PARTIAL_RESPONSE_TTL_MS : RESPONSE_TTL_MS;
        const batchCacheControl = hasFallback ? PARTIAL_CACHE_CONTROL : TMDB_BATCH_CACHE_CONTROL;
        if (Object.keys(results).length > 0) {
          if (responseCache.size >= 500) { responseCache.delete(responseCache.keys().next().value); }
          responseCache.set(cacheKey, { payload, expiresAt: Date.now() + batchTtl, cacheControl: batchCacheControl });
        }
        return { status: 200, payload, cacheControl: batchCacheControl };
      }

      if (mode === 'batch') {
        const ratings = {};
        const fallbackIds = [];

        await mapWithConcurrency(uniqueIds, BATCH_CONCURRENCY, async (singleId) => {
          const live = await resolveSingleImdbLive(singleId, OMDB_KEY);
          if (live && live.numericRating > 0 && live.rating) {
            ratings[singleId] = live;
            return;
          }
          fallbackIds.push(singleId);
        });

        if (fallbackIds.length > 0) {
          const ratingsMap = loadStaticRatingsMap();
          for (const singleId of fallbackIds) {
            const entry = ratingsMap[singleId];
            if (entry && entry.numericRating > 0 && entry.rating) {
              ratings[singleId] = { ...entry, fallback: true };
            }
          }
        }

        const payload = { ok: true, ratings };
        const hasFallback = fallbackIds.length > 0;
        const batchTtl = hasFallback ? PARTIAL_RESPONSE_TTL_MS : RESPONSE_TTL_MS;
        const batchCacheControl = hasFallback ? PARTIAL_CACHE_CONTROL : SUCCESS_CACHE_CONTROL;
        if (fallbackIds.length < uniqueIds.length) {
          if (responseCache.size >= 500) { responseCache.delete(responseCache.keys().next().value); }
          responseCache.set(cacheKey, { payload, expiresAt: Date.now() + batchTtl, cacheControl: batchCacheControl });
        }
        return { status: 200, payload, cacheControl: batchCacheControl };
      }

      if (mode === 'single') {
        const live = await resolveSingleImdbLive(cleanId, OMDB_KEY);
        if (live && live.numericRating > 0 && live.rating) {
          const payload = { ok: true, ...live };
          if (responseCache.size >= 500) { responseCache.delete(responseCache.keys().next().value); }
          responseCache.set(cacheKey, { payload, expiresAt: Date.now() + RESPONSE_TTL_MS });
          return { status: 200, payload, cacheControl: SUCCESS_CACHE_CONTROL };
        }

        const ratingsMap = loadStaticRatingsMap();
        const entry = ratingsMap[cleanId];
        if (entry && entry.numericRating > 0 && entry.rating) {
          return {
            status: 200,
            payload: { ok: true, ...entry, fallback: true },
            cacheControl: SUCCESS_CACHE_CONTROL
          };
        }
        return {
          status: 404,
          payload: { ok: false, error: 'IMDb rating unavailable' },
          cacheControl: NOT_FOUND_CACHE_CONTROL
        };
      }

      if (OMDB_KEY) {
        const params = { t: cleanTitle };
        if (cleanYear) params.y = cleanYear;
        const live = await fetchOmdbCached(params, OMDB_KEY);
        if (live) {
          let best = live;
          if (live.imdbId && IMDB_ID_RE.test(live.imdbId)) {
            const imdbLive = await fetchImdbLiveDetails(live.imdbId, { timeoutMs: 2000 }).catch(() => null);
            if (imdbLive && imdbLive.numericRating > 0 && imdbLive.rating) {
              best = { ...live, ...imdbLive };
            }
          }
          const payload = { ok: true, ...best };
          if (responseCache.size >= 500) { responseCache.delete(responseCache.keys().next().value); }
          responseCache.set(cacheKey, { payload, expiresAt: Date.now() + RESPONSE_TTL_MS });
          return { status: 200, payload, cacheControl: SUCCESS_CACHE_CONTROL };
        }
      }
      return {
        status: 404,
        payload: { ok: false, error: 'Movie rating not available on IMDb/OMDb' },
        cacheControl: NOT_FOUND_CACHE_CONTROL
      };
    })().finally(() => {
      inFlight.delete(cacheKey);
    });

    inFlight.set(cacheKey, runPromise);
  }

  const outcome = await runPromise;
  res.setHeader('X-Cache', 'MISS');
  res.setHeader('Server-Timing', `total;dur=${Date.now() - startedAt}`);
  return sendJson(res, outcome.status, outcome.payload, outcome.cacheControl);
}

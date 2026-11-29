import { applyApiSecurity } from '../lib/apiSecurity.js';
import fs from 'fs';
import path from 'path';
import { applyRateLimit } from '../lib/rateLimit.js';
import { getOmdbApiKey } from '../lib/serverKeys.js';
import { formatImdbVotes, lookupImdbDatasetRatings } from '../server/imdbDataset.js';

const RESPONSE_TTL_MS = 30_000;
const BATCH_CONCURRENCY = 5;
const ALLOWED_QUERY_KEYS = new Set(['id', 'ids', 'title', 'year', 'fresh']);
const CACHE_BUST_KEYS = new Set(['_', 'cb', 't', 'timestamp', 'rand']);
const IMDB_ID_RE = /^tt\d{7,10}$/;

const responseCache = new Map();
const inFlight = new Map();

export function _resetImdbRatingCacheForTests() {
  responseCache.clear();
  inFlight.clear();
}

function loadStaticRatingsMap() {
  const possiblePaths = [
    new URL('../public/data/cache/imdb_ratings_live.json', import.meta.url),
    path.join(process.cwd(), 'public', 'data', 'cache', 'imdb_ratings_live.json')
  ];

  for (const filePath of possiblePaths) {
    try {
      if (typeof filePath === 'object' || fs.existsSync(filePath)) {
        const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch (err) {
      if (err?.code !== 'ENOENT') {
        console.warn('[imdb-rating] Failed reading static ratings cache:', err?.message || 'parse error');
      }
    }
  }
  return {};
}

async function fetchOmdbLive(params, omdbKey) {
  if (!omdbKey) return null;
  const search = new URLSearchParams(params);
  search.set('apikey', omdbKey);
  const url = `https://www.omdbapi.com/?${search.toString()}`;

  try {
    const res = await fetch(url, {
      method: 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(2500),
      headers: { Accept: 'application/json' }
    });
    if (!res.ok) {
      console.warn(`[imdb-rating] OMDb upstream HTTP ${res.status}`);
      return null;
    }

    const oData = await res.json();
    if (oData && oData.Response !== 'False' && oData.imdbRating && oData.imdbRating !== 'N/A') {
      const numRating = parseFloat(oData.imdbRating);
      if (numRating > 0) {
        const numVotes = oData.imdbVotes && oData.imdbVotes !== 'N/A'
          ? parseInt(String(oData.imdbVotes).replace(/,/g, ''), 10)
          : 0;
        return {
          imdbId: oData.imdbID,
          rating: numRating.toFixed(1),
          votes: numVotes > 0 ? formatImdbVotes(numVotes) : undefined,
          numericRating: numRating,
          numericVotes: numVotes,
          source: 'omdb-live',
          updatedAt: Date.now()
        };
      }
    }
  } catch (err) {
    console.warn('[imdb-rating] OMDb live lookup failed:', err?.message || 'network error');
  }
  return null;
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

function pickBestFallback(cached, ds) {
  const cachedValid = cached && cached.numericRating > 0 && cached.rating;
  const dsValid = ds && ds.numericRating > 0 && ds.rating;
  if (dsValid && cachedValid) {
    return (cached.updatedAt || 0) > (ds.updatedAt || 0) ? cached : ds;
  }
  if (dsValid) return ds;
  if (cachedValid) return cached;
  return null;
}

export default async function handler(req, res) {
  if (!applyApiSecurity(req, res)) return;
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
  res.setHeader('Pragma', 'no-cache');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method && req.method !== 'GET') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  if (!(await applyRateLimit(req, res, { name: 'imdb-rating', max: 120, windowMs: 60_000 }))) {
    return;
  }

  const query = req.query && typeof req.query === 'object' ? req.query : {};
  for (const key of Object.keys(query)) {
    const lower = key.toLowerCase();
    if (lower === 'apikey' || lower === 'api_key') {
      return res.status(400).json({ ok: false, error: 'Client API keys are not permitted' });
    }
    if (!ALLOWED_QUERY_KEYS.has(lower) && !CACHE_BUST_KEYS.has(lower)) {
      return res.status(400).json({ ok: false, error: 'Unsupported query parameter' });
    }
  }

  const { id, ids, title, year, fresh } = query;
  const isFresh = fresh === '1';
  const OMDB_KEY = getOmdbApiKey();

  // Validate and build normalized cache key ignoring cache-busters
  let mode = '';
  let uniqueIds = [];
  let cleanId = '';
  let cleanTitle = '';
  let cleanYear = '';
  let cacheKey = '';

  if (ids && typeof ids === 'string') {
    const parsed = Array.from(new Set(
      ids.split(',').map((s) => s.trim()).filter((s) => IMDB_ID_RE.test(s))
    )).slice(0, 30);
    if (parsed.length === 0) {
      return res.status(400).json({ ok: false, error: 'Missing valid IMDb IDs' });
    }
    mode = 'batch';
    uniqueIds = parsed;
    cacheKey = `ids:${[...parsed].sort().join(',')}`;
  } else if (id && typeof id === 'string') {
    cleanId = id.trim();
    if (!IMDB_ID_RE.test(cleanId)) {
      return res.status(400).json({ ok: false, error: 'Invalid IMDb ID format' });
    }
    mode = 'single';
    cacheKey = `id:${cleanId}`;
  } else if (title && typeof title === 'string') {
    cleanTitle = title.trim();
    if (!cleanTitle || cleanTitle.length > 200) {
      return res.status(400).json({ ok: false, error: 'Invalid title parameter' });
    }
    cleanYear = year !== undefined ? String(year).trim() : '';
    if (cleanYear && !/^\d{4}$/.test(cleanYear)) {
      return res.status(400).json({ ok: false, error: 'Invalid year parameter' });
    }
    mode = 'title';
    cacheKey = `title:${cleanTitle.toLowerCase()}|y:${cleanYear}`;
  } else {
    return res.status(400).json({ ok: false, error: 'Missing id, ids, or title parameter' });
  }

  const cachedEntry = responseCache.get(cacheKey);
  if (cachedEntry && Date.now() < cachedEntry.expiresAt) {
    return res.status(200).json(cachedEntry.payload);
  }

  let runPromise = inFlight.get(cacheKey);
  if (!runPromise) {
    runPromise = (async () => {
      if (mode === 'batch') {
        const ratings = {};
        const fallbackIds = [];

        if (OMDB_KEY) {
          await mapWithConcurrency(uniqueIds, BATCH_CONCURRENCY, async (singleId) => {
            const live = await fetchOmdbLive({ i: singleId }, OMDB_KEY);
            if (live) {
              ratings[singleId] = live;
            } else {
              fallbackIds.push(singleId);
            }
          });
        } else {
          fallbackIds.push(...uniqueIds);
        }

        if (fallbackIds.length > 0) {
          const ratingsMap = loadStaticRatingsMap();
          let datasetRatings = {};
          try {
            datasetRatings = await lookupImdbDatasetRatings(
              [...new Set([...Object.keys(ratingsMap), ...fallbackIds])],
              { forceRefresh: isFresh }
            );
          } catch (err) {
            console.warn('[imdb-rating] Batch dataset fallback failed:', err?.message || 'dataset error');
          }

          for (const singleId of fallbackIds) {
            const chosen = pickBestFallback(ratingsMap[singleId], datasetRatings[singleId]);
            if (chosen) {
              ratings[singleId] = { ...chosen, fallback: true };
            }
          }
        }

        const payload = { ok: true, ratings };
        if (OMDB_KEY && fallbackIds.length < uniqueIds.length) {
          if (responseCache.size >= 500) { responseCache.delete(responseCache.keys().next().value); }
          responseCache.set(cacheKey, { payload, expiresAt: Date.now() + RESPONSE_TTL_MS });
        }
        return { status: 200, payload };
      }

      if (mode === 'single') {
        if (OMDB_KEY) {
          const live = await fetchOmdbLive({ i: cleanId }, OMDB_KEY);
          if (live) {
            const payload = { ok: true, ...live };
            if (responseCache.size >= 500) { responseCache.delete(responseCache.keys().next().value); }
          responseCache.set(cacheKey, { payload, expiresAt: Date.now() + RESPONSE_TTL_MS });
            return { status: 200, payload };
          }
        }

        const ratingsMap = loadStaticRatingsMap();
        let ds = null;
        try {
          const dsMap = await lookupImdbDatasetRatings([cleanId], { forceRefresh: isFresh });
          ds = dsMap[cleanId] || null;
        } catch (err) {
          console.warn('[imdb-rating] Single dataset fallback failed:', err?.message || 'dataset error');
        }

        const chosen = pickBestFallback(ratingsMap[cleanId], ds);
        if (chosen) {
          return { status: 200, payload: { ok: true, ...chosen, fallback: true } };
        }
        return { status: 404, payload: { ok: false, error: 'IMDb rating unavailable' } };
      }

      // title lookup
      if (OMDB_KEY) {
        const params = { t: cleanTitle };
        if (cleanYear) params.y = cleanYear;
        const live = await fetchOmdbLive(params, OMDB_KEY);
        if (live) {
          const payload = { ok: true, ...live };
          if (responseCache.size >= 500) { responseCache.delete(responseCache.keys().next().value); }
          responseCache.set(cacheKey, { payload, expiresAt: Date.now() + RESPONSE_TTL_MS });
          return { status: 200, payload };
        }
      }
      return { status: 404, payload: { ok: false, error: 'Movie rating not available on IMDb/OMDb' } };
    })().finally(() => {
      inFlight.delete(cacheKey);
    });

    inFlight.set(cacheKey, runPromise);
  }

  const outcome = await runPromise;
  return res.status(outcome.status).json(outcome.payload);
}

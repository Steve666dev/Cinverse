import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { formatImdbVotes, lookupImdbDatasetRatings } from './imdbDataset.js';
import { getOmdbApiKey } from '../lib/serverKeys.js';
import { fetchImdbLiveDetails } from '../lib/imdbLiveFallback.js';

export { formatImdbVotes };

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const CACHE_FILE = path.join(ROOT_DIR, 'public', 'data', 'cache', 'imdb_ratings_live.json');

// In-memory cache
const ratingsCache = new Map();

function loadCache() {
  try {
    if (fs.existsSync(CACHE_FILE)) {
      const raw = fs.readFileSync(CACHE_FILE, 'utf8');
      const data = JSON.parse(raw);
      for (const [id, val] of Object.entries(data)) {
        ratingsCache.set(id, val);
      }
    }
  } catch (e) {
    console.warn('[IMDb Live Service] Failed to load cache:', e.message);
  }
}

function saveCache() {
  try {
    const dir = path.dirname(CACHE_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const obj = {};
    for (const [id, val] of ratingsCache.entries()) {
      obj[id] = val;
    }
    fs.writeFileSync(CACHE_FILE, JSON.stringify(obj, null, 2), 'utf8');
  } catch (e) {
    console.warn('[IMDb Live Service] Failed to save cache:', e.message);
  }
}

loadCache();

export async function fetchLiveImdbRating(imdbId, { forceLive = false } = {}) {
  if (!imdbId || !/^tt\d{7,10}$/.test(imdbId)) return null;

  // Check cache (TTL 5 minutes) unless forceLive is requested
  const cached = ratingsCache.get(imdbId);
  const now = Date.now();
  if (!forceLive && cached && cached.numericRating > 0) {
    const ttl = 5 * 60 * 1000;
    if ((now - (cached.updatedAt || 0)) < ttl) {
      return cached;
    }
  }

  // 1. Live IMDb.com GraphQL / Widget / JSON-LD lookup FIRST for exact IMDb.com score
  try {
    const imdbLive = await fetchImdbLiveDetails(imdbId, { timeoutMs: 2500 });
    if (imdbLive && imdbLive.numericRating > 0 && imdbLive.rating) {
      const entry = {
        imdbId,
        rating: imdbLive.rating,
        votes: imdbLive.votes,
        numericRating: imdbLive.numericRating,
        numericVotes: imdbLive.numericVotes || 0,
        source: imdbLive.source,
        updatedAt: now
      };
      ratingsCache.set(imdbId, entry);
      saveCache();
      return entry;
    }
  } catch {
    // Fall through to OMDb / dataset
  }

  // 2. Live OMDb API fallback (authenticated HTTPS only)
  const omdbKey = getOmdbApiKey();
  if (omdbKey) {
    try {
      const omdbRes = await fetch(
        `https://www.omdbapi.com/?apikey=${omdbKey}&i=${encodeURIComponent(imdbId)}`,
        { signal: AbortSignal.timeout(3000) }
      );
      if (omdbRes.ok) {
        const omdb = await omdbRes.json();
        if (omdb && omdb.Response !== 'False' && omdb.imdbRating && omdb.imdbRating !== 'N/A') {
          const numRating = parseFloat(omdb.imdbRating);
          let numVotes = 0;
          if (omdb.imdbVotes && omdb.imdbVotes !== 'N/A') {
            numVotes = parseInt(omdb.imdbVotes.replace(/,/g, ''), 10) || 0;
          }
          if (numRating > 0) {
            const entry = {
              imdbId,
              rating: numRating.toFixed(1),
              votes: numVotes > 0 ? formatImdbVotes(numVotes) : undefined,
              numericRating: numRating,
              numericVotes: numVotes,
              updatedAt: now
            };
            ratingsCache.set(imdbId, entry);
            saveCache();
            return entry;
          }
        }
      }
    } catch {
      // Fall through to official dataset / static cache
    }
  }

  // 2. Fallback to official IMDb daily dataset if OMDb unavailable/unrated
  try {
    const dsMap = await lookupImdbDatasetRatings([imdbId], { forceRefresh: forceLive });
    const ds = dsMap[imdbId];
    if (ds && ds.numericRating > 0) {
      if (!cached || (cached.updatedAt || 0) <= ds.updatedAt || cached.numericRating === 0) {
        ratingsCache.set(imdbId, ds);
        saveCache();
        return ds;
      }
    }
  } catch {
    // Fall back to cached value below
  }

  return cached || null;
}

async function runWithConcurrency(limit, items, worker) {
  const results = [];
  const executing = [];
  for (const item of items) {
    const p = Promise.resolve().then(() => worker(item));
    results.push(p);
    if (limit <= items.length) {
      const e = p.then(() => {
        const idx = executing.indexOf(e);
        if (idx >= 0) executing.splice(idx, 1);
      });
      executing.push(e);
      if (executing.length >= limit) {
        await Promise.race(executing);
      }
    }
  }
  return Promise.allSettled(results);
}

/**
 * Fast batch resolver: queries live OMDb in parallel (cap 5) when configured,
 * falling back to IMDb daily dataset and persistent cache.
 */
export async function fetchBatchLiveImdbRatings(ids, { forceLive = false } = {}) {
  const cleanIds = [...new Set(
    (Array.isArray(ids) ? ids : [])
      .map(s => String(s || '').trim())
      .filter(s => /^tt\d{7,10}$/.test(s))
  )];
  if (cleanIds.length === 0) return {};

  const out = {};
  const unresolvedIds = [];

  if (cleanIds.length > 0) {
    await runWithConcurrency(5, cleanIds, async (singleId) => {
      const live = await fetchLiveImdbRating(singleId, { forceLive });
      if (live && live.numericRating > 0 && live.rating) {
        out[singleId] = live;
      } else {
        unresolvedIds.push(singleId);
      }
    });
  } else {
    unresolvedIds.push(...cleanIds);
  }

  if (unresolvedIds.length === 0) {
    return out;
  }

  const seedIds = [...new Set([...ratingsCache.keys(), ...unresolvedIds])];
  const datasetRatings = await lookupImdbDatasetRatings(seedIds, { forceRefresh: forceLive });

  let cacheChanged = false;

  for (const id of unresolvedIds) {
    const cached = ratingsCache.get(id);
    const ds = datasetRatings[id];
    const cachedValid = cached && cached.numericRating > 0 && cached.rating;
    const dsValid = ds && ds.numericRating > 0 && ds.rating;

    let chosen = null;
    if (dsValid && cachedValid) {
      chosen = (cached.updatedAt || 0) > (ds.updatedAt || 0) ? cached : ds;
    } else if (dsValid) {
      chosen = ds;
    } else if (cachedValid) {
      chosen = cached;
    }

    if (chosen && chosen.numericRating > 0) {
      out[id] = chosen;
      if (chosen === ds && (!cached || cached.rating !== ds.rating || cached.numericVotes !== ds.numericVotes || (cached.updatedAt || 0) < ds.updatedAt)) {
        ratingsCache.set(id, ds);
        cacheChanged = true;
      }
    }
  }

  if (cacheChanged) saveCache();
  return out;
}

export async function enrichMoviesWithLiveImdb(movies, { allowBackground = true } = {}) {
  if (!Array.isArray(movies) || movies.length === 0) return movies;

  const allIds = movies
    .map(m => m.imdbId || (m.id && String(m.id).startsWith('tt') ? m.id : undefined))
    .filter(Boolean);

  if (allIds.length > 0 && !allowBackground) {
    await fetchBatchLiveImdbRatings(allIds).catch(() => {});
  } else if (allIds.length > 0) {
    fetchBatchLiveImdbRatings(allIds).catch(() => {});
  }

  const missingIds = [];

  for (const m of movies) {
    const imdbId = m.imdbId || (m.id && String(m.id).startsWith('tt') ? m.id : undefined);
    if (!imdbId) continue;

    const cached = ratingsCache.get(imdbId);
    if (cached) {
      if (cached.numericRating > 0) {
        m.imdbRating = cached.rating;
        m.rating = cached.numericRating;
        m.imdbVotes = cached.votes;
      } else {
        m.imdbRating = undefined;
        m.imdbVotes = undefined;
      }
    } else {
      missingIds.push(imdbId);
    }
  }

  if (missingIds.length > 0) {
    const resolveMissing = async () => {
      for (const id of missingIds) {
        try {
          const live = await fetchLiveImdbRating(id);
          if (live && live.numericRating > 0) {
            const film = movies.find(m => (m.imdbId === id || m.id === id));
            if (film) {
              film.imdbRating = live.rating;
              film.rating = live.numericRating;
              film.imdbVotes = live.votes;
            }
          }
        } catch {
          // Ignore individual background refresh failure
        }
      }
    };

    if (allowBackground) {
      resolveMissing().catch(() => {});
    } else {
      await resolveMissing();
    }
  }

  return movies;
}

export async function closeBrowser() {
  // No-op kept only for backwards script compatibility after Playwright removal
}

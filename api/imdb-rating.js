import fs from 'fs';
import path from 'path';
import { formatImdbVotes, lookupImdbDatasetRatings } from '../server/imdbDataset.js';

function loadStaticRatingsMap() {
  const possiblePaths = [
    new URL('../data/cache/imdb_ratings_live.json', import.meta.url),
    path.join(process.cwd(), 'data', 'cache', 'imdb_ratings_live.json'),
    path.join(process.cwd(), 'public', 'data', 'cache', 'imdb_ratings_live.json')
  ];

  for (const filePath of possiblePaths) {
    try {
      if (typeof filePath === 'object' || fs.existsSync(filePath)) {
        const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch {}
  }
  return {};
}

async function fetchOmdbLive(queryParam, apiKey) {
  if (!apiKey) return null;
  const urls = [
    `https://www.omdbapi.com/?apikey=${apiKey}&${queryParam}`,
    `http://www.omdbapi.com/?apikey=${apiKey}&${queryParam}`
  ];

  for (const url of urls) {
    try {
      const oRes = await fetch(url, { signal: AbortSignal.timeout(2500) });
      if (oRes.ok) {
        const oData = await oRes.json();
        if (oData && oData.Response !== 'False' && oData.imdbRating && oData.imdbRating !== 'N/A') {
          const numRating = parseFloat(oData.imdbRating) || 0;
          if (numRating > 0) {
            let numVotes = 0;
            if (oData.imdbVotes && oData.imdbVotes !== 'N/A') {
              numVotes = parseInt(String(oData.imdbVotes).replace(/,/g, ''), 10) || 0;
            }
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
      }
    } catch {}
  }
  return null;
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
  res.setHeader('Pragma', 'no-cache');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const { id, ids, title, year } = req.query || {};
  const OMDB_KEY = (process.env.OMDB_API_KEY || process.env.VITE_OMDB_API_KEY || '').trim();
  const isFresh = req.query?.fresh === '1';

  // Batch lookup: query OMDb live first, falling back to dataset / static cache per failed/unrated ID
  if (ids && typeof ids === 'string') {
    const list = ids.split(',').map(s => s.trim()).filter(s => /^tt\d{7,10}$/.test(s)).slice(0, 30);
    if (list.length === 0) {
      return res.status(400).json({ ok: false, error: 'Missing valid IMDb IDs' });
    }

    const ratings = {};
    const fallbackIds = [];

    if (OMDB_KEY) {
      const omdbResults = await Promise.allSettled(
        list.map(async (singleId) => {
          const live = await fetchOmdbLive(`i=${encodeURIComponent(singleId)}`, OMDB_KEY);
          return { singleId, live };
        })
      );
      for (const r of omdbResults) {
        if (r.status === 'fulfilled' && r.value.live) {
          ratings[r.value.singleId] = r.value.live;
        }
      }
    }

    for (const singleId of list) {
      if (!ratings[singleId]) fallbackIds.push(singleId);
    }

    if (fallbackIds.length > 0) {
      const ratingsMap = loadStaticRatingsMap();
      let datasetRatings = {};
      try {
        datasetRatings = await lookupImdbDatasetRatings(
          [...new Set([...Object.keys(ratingsMap), ...fallbackIds])],
          { forceRefresh: isFresh }
        );
      } catch {}

      for (const singleId of fallbackIds) {
        const cached = ratingsMap[singleId];
        const ds = datasetRatings[singleId];
        const cachedValid = cached && cached.numericRating > 0 && cached.rating;
        const dsValid = ds && ds.numericRating > 0 && ds.rating;

        if (dsValid && cachedValid) {
          ratings[singleId] = (cached.updatedAt || 0) > (ds.updatedAt || 0) ? cached : ds;
        } else if (dsValid) {
          ratings[singleId] = ds;
        } else if (cachedValid) {
          ratings[singleId] = cached;
        }
      }
    }

    return res.status(200).json({ ok: true, ratings });
  }

  // Single IMDb ID lookup: OMDb live first, fall back cleanly to dataset / static cache
  if (id && typeof id === 'string') {
    const cleanId = id.trim();
    if (!/^tt\d{7,10}$/.test(cleanId)) {
      return res.status(400).json({ ok: false, error: 'Invalid IMDb ID format' });
    }

    if (OMDB_KEY) {
      const live = await fetchOmdbLive(`i=${encodeURIComponent(cleanId)}`, OMDB_KEY);
      if (live) {
        return res.status(200).json({ ok: true, ...live });
      }
    }

    const ratingsMap = loadStaticRatingsMap();
    let ds = null;
    try {
      const dsMap = await lookupImdbDatasetRatings([cleanId], { forceRefresh: isFresh });
      ds = dsMap[cleanId] || null;
    } catch {}

    const cached = ratingsMap[cleanId];
    const cachedValid = cached && cached.numericRating > 0 && cached.rating;
    const dsValid = ds && ds.numericRating > 0 && ds.rating;

    if (dsValid && cachedValid) {
      const chosen = (cached.updatedAt || 0) > (ds.updatedAt || 0) ? cached : ds;
      return res.status(200).json({ ok: true, ...chosen, fallback: true });
    }
    if (dsValid) return res.status(200).json({ ok: true, ...ds, fallback: true });
    if (cachedValid) return res.status(200).json({ ok: true, ...cached, fallback: true });

    return res.status(404).json({ ok: false, error: 'IMDb rating unavailable' });
  }

  // Title lookup: OMDb live
  if (title && typeof title === 'string') {
    const cleanTitle = title.trim();
    if (OMDB_KEY) {
      const live = await fetchOmdbLive(
        `t=${encodeURIComponent(cleanTitle)}&y=${encodeURIComponent(String(year || ''))}`,
        OMDB_KEY
      );
      if (live) {
        return res.status(200).json({ ok: true, ...live });
      }
    }
    return res.status(404).json({ ok: false, error: 'Movie rating not available on IMDb/OMDb' });
  }

  return res.status(400).json({ ok: false, error: 'Missing id, ids, or title parameter' });
}

import fs from 'fs';
import path from 'path';
import { lookupImdbDatasetRatings } from '../server/imdbDataset.js';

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
  const OMDB_KEY = process.env.OMDB_API_KEY || process.env.VITE_OMDB_API_KEY || 'a7d0a9ca';
  const isFresh = req.query?.fresh === '1';

  const possiblePaths = [
    new URL('../data/cache/imdb_ratings_live.json', import.meta.url),
    path.join(process.cwd(), 'data', 'cache', 'imdb_ratings_live.json'),
    path.join(process.cwd(), 'public', 'data', 'cache', 'imdb_ratings_live.json')
  ];

  let ratingsMap = {};
  for (const filePath of possiblePaths) {
    try {
      if (typeof filePath === 'object' || fs.existsSync(filePath)) {
        ratingsMap = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        break;
      }
    } catch {}
  }

  async function fetchOmdbLive(imdbId, apiKey) {
    try {
      const urls = [
        `http://www.omdbapi.com/?apikey=${apiKey}&i=${encodeURIComponent(imdbId)}`,
        `https://www.omdbapi.com/?apikey=${apiKey}&i=${encodeURIComponent(imdbId)}`
      ];
      for (const url of urls) {
        try {
          const oRes = await fetch(url, { signal: AbortSignal.timeout(2500) });
          if (oRes.ok) {
            const oData = await oRes.json();
            if (oData && oData.Response !== 'False' && oData.imdbRating && oData.imdbRating !== 'N/A') {
              const numRating = parseFloat(oData.imdbRating) || 0;
              let numVotes = 0;
              if (oData.imdbVotes && oData.imdbVotes !== 'N/A') {
                numVotes = parseInt(oData.imdbVotes.replace(/,/g, ''), 10) || 0;
              }
              return {
                imdbId,
                rating: oData.imdbRating,
                votes: oData.imdbVotes && oData.imdbVotes !== 'N/A' ? `${oData.imdbVotes} votes` : undefined,
                numericRating: numRating,
                numericVotes: numVotes,
                updatedAt: Date.now()
              };
            }
          }
        } catch {}
      }
    } catch {}
    return null;
  }

  function pickNewestRating(cachedEntry, datasetEntry) {
    const cachedValid = cachedEntry && cachedEntry.numericRating > 0 && cachedEntry.rating;
    const datasetValid = datasetEntry && datasetEntry.numericRating > 0 && datasetEntry.rating;
    // Prefer whichever authoritative IMDb snapshot is newer
    if (datasetValid && cachedValid) {
      return (cachedEntry.updatedAt || 0) > (datasetEntry.updatedAt || 0) ? cachedEntry : datasetEntry;
    }
    if (datasetValid) return datasetEntry;
    if (cachedValid) return cachedEntry;
    return datasetEntry || cachedEntry || null;
  }

  if (ids && typeof ids === 'string') {
    const list = ids.split(',').map(s => s.trim()).filter(s => /^tt\d{7,10}$/.test(s));
    const seedIds = [...new Set([...Object.keys(ratingsMap), ...list])];
    const datasetRatings = await lookupImdbDatasetRatings(seedIds, { forceRefresh: isFresh });

    const ratings = {};
    const needsOmdbFallback = [];

    for (const singleId of list) {
      const best = pickNewestRating(ratingsMap[singleId], datasetRatings[singleId]);
      if (best && best.numericRating > 0 && best.rating) {
        ratings[singleId] = best;
      } else {
        if (best) ratings[singleId] = best;
        needsOmdbFallback.push(singleId);
      }
    }

    if (needsOmdbFallback.length > 0) {
      await Promise.allSettled(
        needsOmdbFallback.slice(0, 10).map(async (singleId) => {
          const live = await fetchOmdbLive(singleId, OMDB_KEY);
          if (live && live.numericRating > 0) {
            ratings[singleId] = live;
          }
        })
      );
    }

    return res.status(200).json({ ok: true, ratings });
  }

  if (id && typeof id === 'string') {
    const cleanId = id.trim();
    const datasetRatings = await lookupImdbDatasetRatings([cleanId], { forceRefresh: isFresh });
    const best = pickNewestRating(ratingsMap[cleanId], datasetRatings[cleanId]);

    if (best && best.numericRating > 0 && best.rating) {
      return res.status(200).json({ ok: true, ...best });
    }

    const live = await fetchOmdbLive(cleanId, OMDB_KEY);
    if (live) {
      return res.status(200).json({ ok: true, ...live });
    }
    if (best) {
      return res.status(200).json({ ok: true, ...best });
    }
    return res.status(404).json({ ok: false, error: 'IMDb rating not available' });
  }

  if (title && typeof title === 'string') {
    const cleanTitle = title.trim();
    try {
      const oRes = await fetch(`http://www.omdbapi.com/?apikey=${OMDB_KEY}&t=${encodeURIComponent(cleanTitle)}&y=${year || ''}`, { signal: AbortSignal.timeout(2500) });
      if (oRes.ok) {
        const oData = await oRes.json();
        if (oData && oData.Response !== 'False' && oData.imdbRating && oData.imdbRating !== 'N/A') {
          const numRating = parseFloat(oData.imdbRating) || 0;
          return res.status(200).json({
            ok: true,
            rating: oData.imdbRating,
            votes: oData.imdbVotes && oData.imdbVotes !== 'N/A' ? `${oData.imdbVotes} votes` : undefined,
            numericRating: numRating,
            imdbId: oData.imdbID
          });
        }
      }
    } catch {}
    return res.status(404).json({ ok: false, error: 'Movie not found on IMDb/OMDb' });
  }

  return res.status(400).json({ ok: false, error: 'Missing id, ids, or title parameter' });
}

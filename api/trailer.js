import { applyRateLimit } from '../lib/rateLimit.js';
import { getTmdbApiKey } from '../lib/serverKeys.js';
import { resolveTmdbTrailerId } from '../lib/trailer.js';

const TRAILER_TTL_MS = 300_000;
const trailerCache = new Map();
const inFlight = new Map();

export function _resetTrailerCacheForTests() {
  trailerCache.clear();
  inFlight.clear();
}

export default async function handler(req, res) {
  if (req.method && req.method !== 'GET') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  if (!(await applyRateLimit(req, res, { name: 'trailer', max: 30, windowMs: 60_000 }))) {
    return;
  }

  const query = req.query && typeof req.query === 'object' ? req.query : {};
  const title = typeof query.title === 'string' ? query.title.trim().slice(0, 100) : '';
  const year = query.year !== undefined ? String(query.year).trim() : '';
  const rawTmdbId = query.tmdbId !== undefined ? String(query.tmdbId).trim() : '';
  const rawImdbId = query.imdbId !== undefined ? String(query.imdbId).trim() : '';

  if (rawTmdbId && !/^\d{1,10}$/.test(rawTmdbId)) {
    return res.status(400).json({ ok: false, error: 'Invalid tmdbId parameter' });
  }
  if (rawImdbId && !/^tt\d{5,12}$/.test(rawImdbId)) {
    return res.status(400).json({ ok: false, error: 'Invalid imdbId parameter' });
  }
  if (year && !/^\d{4}$/.test(year)) {
    return res.status(400).json({ ok: false, error: 'Invalid year parameter' });
  }
  if (!title && !rawTmdbId && !rawImdbId) {
    return res.status(400).json({ ok: false, error: 'Title, tmdbId, or imdbId parameter is required' });
  }

  const tmdbKey = getTmdbApiKey();
  if (!tmdbKey) {
    return res.status(503).json({ ok: false, error: 'Trailer service unconfigured' });
  }

  const cacheKey = rawTmdbId
    ? `tmdb:${rawTmdbId}`
    : (rawImdbId ? `imdb:${rawImdbId}` : `title:${title.toLowerCase()}:${year}`);
  const cached = trailerCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) {
    res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=7200');
    return res.status(200).json({ ok: true, videoId: cached.videoId });
  }

  let run = inFlight.get(cacheKey);
  if (!run) {
    run = resolveTmdbTrailerId({ title, year, tmdbId: rawTmdbId, imdbId: rawImdbId, tmdbKey })
      .then((videoId) => {
        const cleanId = videoId || null;
        trailerCache.set(cacheKey, { videoId: cleanId, expiresAt: Date.now() + TRAILER_TTL_MS });
        return cleanId;
      })
      .finally(() => {
        inFlight.delete(cacheKey);
      });
    inFlight.set(cacheKey, run);
  }

  try {
    const videoId = await run;
    res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=7200');
    return res.status(200).json({ ok: true, videoId });
  } catch (err) {
    console.warn('[api/trailer] Resolution error:', err?.message || 'upstream error');
    return res.status(502).json({ ok: false, error: 'Failed to resolve trailer video' });
  }
}

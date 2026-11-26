import { applyRateLimit } from '../lib/rateLimit.js';
import { resolveTmdbTrailerId } from '../lib/trailer.js';

export default async function handler(req, res) {
  if (req.method && req.method !== 'GET') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  if (!applyRateLimit(req, res, { name: 'trailer', max: 30, windowMs: 60_000 })) {
    return;
  }

  const query = req.query && typeof req.query === 'object' ? req.query : {};
  const title = typeof query.title === 'string' ? query.title.trim().slice(0, 100) : '';
  const year = query.year !== undefined ? String(query.year).trim() : '';
  const tmdbId = query.tmdbId !== undefined ? String(query.tmdbId).trim() : '';

  if (tmdbId && !/^\d{1,10}$/.test(tmdbId)) {
    return res.status(400).json({ ok: false, error: 'Invalid tmdbId parameter' });
  }
  if (year && !/^\d{4}$/.test(year)) {
    return res.status(400).json({ ok: false, error: 'Invalid year parameter' });
  }
  if (!title && !tmdbId) {
    return res.status(400).json({ ok: false, error: 'Title or tmdbId parameter is required' });
  }

  const tmdbKey = (process.env.TMDB_KEY || '').trim();
  if (!tmdbKey) {
    return res.status(503).json({ ok: false, error: 'Trailer service unconfigured' });
  }

  try {
    const videoId = await resolveTmdbTrailerId({ title, year, tmdbId, tmdbKey });
    res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=7200');
    return res.status(200).json({ ok: true, videoId: videoId || null });
  } catch {
    return res.status(502).json({ ok: false, error: 'Failed to resolve trailer video' });
  }
}

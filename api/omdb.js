import { applyApiSecurity } from '../lib/apiSecurity.js';
import { applyRateLimit } from '../lib/rateLimit.js';
import { getOmdbApiKey } from '../lib/serverKeys.js';
import { clearProxyCache, fetchUpstreamWithCache } from '../lib/upstreamProxy.js';

const ALLOWED_QUERY_KEYS = new Set(['i', 't', 'y', 'plot']);
const CACHE_BUST_KEYS = new Set(['_', 'cb', 't_cb', 'timestamp', 'rand']);
const OMDB_CACHE_CONTROL = 'public, max-age=3600, s-maxage=43200, stale-while-revalidate=86400';

export function _resetOmdbCacheForTests() {
  clearProxyCache();
}

export default async function handler(req, res) {
  const startedAt = Date.now();
  if (!applyApiSecurity(req, res)) return;
  if (req.method && req.method !== 'GET') {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  if (!(await applyRateLimit(req, res, { name: 'omdb', max: 400, windowMs: 60_000, distributed: false }))) {
    return;
  }

  const query = req.query && typeof req.query === 'object' ? req.query : {};
  for (const key of Object.keys(query)) {
    const lower = key.toLowerCase();
    if (lower === 'apikey' || lower === 'api_key') {
      res.setHeader('Cache-Control', 'no-store');
      return res.status(400).json({ ok: false, error: 'Client API keys are not permitted' });
    }
    if (!ALLOWED_QUERY_KEYS.has(lower) && !CACHE_BUST_KEYS.has(lower)) {
      res.setHeader('Cache-Control', 'no-store');
      return res.status(400).json({ ok: false, error: 'Unsupported query parameter' });
    }
  }

  const imdbId = typeof query.i === 'string' ? query.i.trim() : '';
  const title = typeof query.t === 'string' ? query.t.trim() : '';
  const year = typeof query.y === 'string' ? query.y.trim() : '';
  const plot = typeof query.plot === 'string' ? query.plot.trim().toLowerCase() : '';

  if (imdbId) {
    if (!/^tt\d{5,12}$/.test(imdbId)) {
      res.setHeader('Cache-Control', 'no-store');
      return res.status(400).json({ ok: false, error: 'Invalid IMDb ID format' });
    }
  } else if (title) {
    if (title.length > 200) {
      res.setHeader('Cache-Control', 'no-store');
      return res.status(400).json({ ok: false, error: 'Title query too long' });
    }
  } else {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(400).json({ ok: false, error: 'Requires either i= or t= parameter' });
  }

  if (year && !/^\d{4}$/.test(year)) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(400).json({ ok: false, error: 'Invalid year parameter' });
  }
  if (plot && plot !== 'short' && plot !== 'full') {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(400).json({ ok: false, error: 'Invalid plot parameter' });
  }

  const omdbKey = getOmdbApiKey();
  if (!omdbKey) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(503).json({ ok: false, error: 'OMDb service unconfigured' });
  }

  const canonical = new URLSearchParams();
  if (imdbId) canonical.set('i', imdbId);
  else canonical.set('t', title);
  if (year) canonical.set('y', year);
  if (plot) canonical.set('plot', plot);

  const outcome = await fetchUpstreamWithCache({
    kind: 'omdb',
    path: '',
    queryParams: canonical,
    buildUpstreamUrl: () => {
      const params = new URLSearchParams(canonical);
      params.set('apikey', omdbKey);
      return `https://www.omdbapi.com/?${params.toString()}`;
    }
  });

  if (typeof res?.setHeader === 'function') {
    res.setHeader('X-Cache', outcome.stale ? 'STALE' : outcome.cacheHit ? 'HIT' : 'MISS');
    res.setHeader('Server-Timing', `total;dur=${Date.now() - startedAt}`);
  }
  if (outcome.status === 200) {
    res.setHeader('Cache-Control', OMDB_CACHE_CONTROL);
  } else if (outcome.status === 404) {
    res.setHeader('Cache-Control', 'public, s-maxage=300');
  } else {
    res.setHeader('Cache-Control', 'no-store');
  }
  return res.status(outcome.status).json(outcome.payload);
}
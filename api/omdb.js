import { applyRateLimit } from '../lib/rateLimit.js';

const UPSTREAM_TIMEOUT_MS = 6000;
const RESPONSE_TTL_MS = 60_000;
const ALLOWED_QUERY_KEYS = new Set(['i', 't', 'y', 'plot']);
const CACHE_BUST_KEYS = new Set(['_', 'cb', 't_cb', 'timestamp', 'rand']);

const responseCache = new Map();
const inFlight = new Map();

export function _resetOmdbCacheForTests() {
  responseCache.clear();
  inFlight.clear();
}

export default async function handler(req, res) {
  if (req.method && req.method !== 'GET') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  if (!(await applyRateLimit(req, res, { name: 'omdb', max: 60, windowMs: 60_000 }))) {
    return;
  }

  const omdbKey = (process.env.OMDB_API_KEY || '').trim();
  if (!omdbKey) {
    return res.status(503).json({ ok: false, error: 'OMDb service unconfigured' });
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

  const imdbId = typeof query.i === 'string' ? query.i.trim() : '';
  const title = typeof query.t === 'string' ? query.t.trim() : '';
  const year = typeof query.y === 'string' ? query.y.trim() : '';
  const plot = typeof query.plot === 'string' ? query.plot.trim().toLowerCase() : '';

  if (imdbId) {
    if (!/^tt\d{5,12}$/.test(imdbId)) {
      return res.status(400).json({ ok: false, error: 'Invalid IMDb ID format' });
    }
  } else if (title) {
    if (title.length > 200) {
      return res.status(400).json({ ok: false, error: 'Title query too long' });
    }
  } else {
    return res.status(400).json({ ok: false, error: 'Requires either i= or t= parameter' });
  }

  if (year && !/^\d{4}$/.test(year)) {
    return res.status(400).json({ ok: false, error: 'Invalid year parameter' });
  }
  if (plot && plot !== 'short' && plot !== 'full') {
    return res.status(400).json({ ok: false, error: 'Invalid plot parameter' });
  }

  const canonical = new URLSearchParams();
  if (imdbId) canonical.set('i', imdbId);
  else canonical.set('t', title);
  if (year) canonical.set('y', year);
  if (plot) canonical.set('plot', plot);
  const cacheKey = canonical.toString();

  const cached = responseCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) {
    res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600');
    return res.status(200).json(cached.payload);
  }

  let run = inFlight.get(cacheKey);
  if (!run) {
    run = (async () => {
      const params = new URLSearchParams(canonical);
      params.set('apikey', omdbKey);
      const upstreamUrl = `https://www.omdbapi.com/?${params.toString()}`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

      try {
        const upstreamRes = await fetch(upstreamUrl, {
          method: 'GET',
          redirect: 'error',
          signal: controller.signal,
          headers: { Accept: 'application/json' }
        });
        if (!upstreamRes.ok) {
          return {
            status: upstreamRes.status,
            payload: { ok: false, error: `OMDb upstream returned ${upstreamRes.status}` }
          };
        }
        const payload = await upstreamRes.json();
        responseCache.set(cacheKey, {
          payload,
          expiresAt: Date.now() + RESPONSE_TTL_MS
        });
        return { status: 200, payload };
      } catch (err) {
        const isAbort = err && err.name === 'AbortError';
        console.error('[api/omdb] Upstream error:', isAbort ? 'timeout' : err?.message || 'fetch failed');
        return {
          status: isAbort ? 504 : 502,
          payload: { ok: false, error: isAbort ? 'OMDb request timed out' : 'OMDb upstream request failed' }
        };
      } finally {
        clearTimeout(timer);
      }
    })().finally(() => {
      inFlight.delete(cacheKey);
    });

    inFlight.set(cacheKey, run);
  }

  const outcome = await run;
  if (outcome.status === 200) {
    res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600');
  }
  return res.status(outcome.status).json(outcome.payload);
}

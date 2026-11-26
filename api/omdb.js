const UPSTREAM_TIMEOUT_MS = 6000;
const ALLOWED_QUERY_KEYS = new Set(['i', 't', 'y', 'plot', 'apikey']);

export default async function handler(req, res) {
  if (req.method && req.method !== 'GET') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  const omdbKey = (process.env.OMDB_API_KEY || '').trim();
  if (!omdbKey) {
    return res.status(503).json({ ok: false, error: 'OMDb service unconfigured' });
  }

  const query = req.query && typeof req.query === 'object' ? req.query : {};
  for (const key of Object.keys(query)) {
    if (!ALLOWED_QUERY_KEYS.has(key.toLowerCase())) {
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

  const params = new URLSearchParams();
  if (imdbId) params.set('i', imdbId);
  else params.set('t', title);
  if (year) params.set('y', year);
  if (plot) params.set('plot', plot);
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
      return res.status(upstreamRes.status).json({
        ok: false,
        error: `OMDb upstream returned ${upstreamRes.status}`
      });
    }
    const payload = await upstreamRes.json();
    res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600');
    return res.status(200).json(payload);
  } catch (err) {
    const isAbort = err && err.name === 'AbortError';
    console.error('[api/omdb] Upstream error:', isAbort ? 'timeout' : err?.message || 'fetch failed');
    return res.status(isAbort ? 504 : 502).json({
      ok: false,
      error: isAbort ? 'OMDb request timed out' : 'OMDb upstream request failed'
    });
  } finally {
    clearTimeout(timer);
  }
}

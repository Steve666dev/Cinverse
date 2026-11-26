const ALLOWED_PATH_PATTERNS = [
  /^discover\/movie$/,
  /^search\/movie$/,
  /^search\/person$/,
  /^find\/tt\d{5,12}$/,
  /^movie\/\d{1,10}$/,
  /^movie\/\d{1,10}\/videos$/,
  /^movie\/\d{1,10}\/watch\/providers$/,
  /^movie\/\d{1,10}\/reviews$/,
  /^person\/\d{1,10}$/,
  /^person\/\d{1,10}\/movie_credits$/,
  /^genre\/movie\/list$/
];

const UPSTREAM_TIMEOUT_MS = 6000;

export function isAllowedTmdbPath(rawPath) {
  if (typeof rawPath !== 'string') return false;
  const cleaned = rawPath.trim().replace(/^\/+/, '').replace(/\/+$/, '');
  if (!cleaned || cleaned.includes('..') || cleaned.includes('?') || cleaned.includes('#') || cleaned.includes('@')) {
    return false;
  }
  return ALLOWED_PATH_PATTERNS.some((re) => re.test(cleaned));
}

export default async function handler(req, res) {
  if (req.method && req.method !== 'GET') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  const tmdbKey = (process.env.TMDB_KEY || '').trim();
  if (!tmdbKey) {
    return res.status(503).json({ ok: false, error: 'TMDB service unconfigured' });
  }

  const rawPath = String(req.query?.path || '').trim().replace(/^\/+/, '').replace(/\/+$/, '');
  if (!isAllowedTmdbPath(rawPath)) {
    return res.status(400).json({ ok: false, error: 'Invalid or unsupported TMDB path' });
  }

  const params = new URLSearchParams();
  if (req.query && typeof req.query === 'object') {
    for (const [key, val] of Object.entries(req.query)) {
      if (key === 'path' || key.toLowerCase() === 'api_key') continue;
      if (val === undefined || val === null) continue;
      const scalar = Array.isArray(val) ? String(val[0] ?? '') : String(val);
      if (scalar.length > 300) {
        return res.status(400).json({ ok: false, error: 'Query parameter too long' });
      }
      if (scalar !== '') {
        params.set(key, scalar);
      }
    }
  }
  params.set('api_key', tmdbKey);

  const upstreamUrl = `https://api.themoviedb.org/3/${rawPath}?${params.toString()}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

  try {
    const upstreamRes = await fetch(upstreamUrl, {
      method: 'GET',
      redirect: 'error',
      signal: controller.signal,
      headers: { Accept: 'application/json' }
    });
    const text = await upstreamRes.text();
    let payload = null;
    try {
      payload = JSON.parse(text);
    } catch {
      payload = null;
    }

    if (!upstreamRes.ok) {
      return res.status(upstreamRes.status).json({
        ok: false,
        error: `TMDB upstream returned ${upstreamRes.status}`
      });
    }

    res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600');
    return res.status(200).json(payload ?? {});
  } catch (err) {
    const isAbort = err && err.name === 'AbortError';
    console.error(`[api/tmdb] Upstream error for path=${rawPath}:`, isAbort ? 'timeout' : err?.message || 'fetch failed');
    return res.status(isAbort ? 504 : 502).json({
      ok: false,
      error: isAbort ? 'TMDB request timed out' : 'TMDB upstream request failed'
    });
  } finally {
    clearTimeout(timer);
  }
}

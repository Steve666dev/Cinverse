import { applyApiSecurity } from '../lib/apiSecurity.js';
import { applyRateLimit } from '../lib/rateLimit.js';
import { getTmdbApiKey } from '../lib/serverKeys.js';
import { clearProxyCache, fetchUpstreamWithCache } from '../lib/upstreamProxy.js';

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

const ALLOWED_TMDB_PARAMS = new Set([
  'query',
  'page',
  'language',
  'region',
  'year',
  'primary_release_year',
  'primary_release_date.gte',
  'primary_release_date.lte',
  'release_date.gte',
  'release_date.lte',
  'sort_by',
  'include_adult',
  'include_video',
  'include_video_language',
  'append_to_response',
  'external_source',
  'with_original_language',
  'with_origin_country',
  'with_genres',
  'without_genres',
  'with_keywords',
  'without_keywords',
  'with_cast',
  'with_companies',
  'with_release_type',
  'with_runtime.gte',
  'with_runtime.lte',
  'vote_count.gte',
  'vote_count.lte',
  'vote_average.gte',
  'vote_average.lte',
  'watch_region',
  'with_watch_providers',
  'with_watch_monetization_types',
  'certification_country',
  'certification',
  'certification.gte',
  'certification.lte'
]);

const CACHE_BUST_PARAMS = new Set(['_', 'cb', 't', 'timestamp', 'rand']);
const TMDB_CACHE_CONTROL = 'public, max-age=300, s-maxage=900, stale-while-revalidate=1800';

export function _resetTmdbCacheForTests() {
  clearProxyCache();
}

export function isAllowedTmdbPath(rawPath) {
  if (typeof rawPath !== 'string') return false;
  const cleaned = rawPath.trim().replace(/^\/+/, '').replace(/\/+$/, '');
  if (!cleaned || cleaned.includes('..') || cleaned.includes('?') || cleaned.includes('#') || cleaned.includes('@')) {
    return false;
  }
  return ALLOWED_PATH_PATTERNS.some((re) => re.test(cleaned));
}

function extractRawTmdbPath(req) {
  const qPath = req?.query?.path;
  if (Array.isArray(qPath)) {
    return qPath.map((seg) => String(seg || '').trim()).filter(Boolean).join('/');
  }
  if (typeof qPath === 'string' && qPath.trim()) {
    return qPath.trim().replace(/^\/+/, '').replace(/\/+$/, '');
  }
  if (typeof req?.originalUrl === 'string' || typeof req?.url === 'string') {
    const pathname = String(req.originalUrl || req.url).split('?')[0] || '';
    const match = pathname.match(/^\/api\/tmdb\/(.+)$/);
    if (match && match[1]) {
      return decodeURIComponent(match[1]).trim().replace(/^\/+/, '').replace(/\/+$/, '');
    }
  }
  return '';
}

export default async function handler(req, res) {
  const startedAt = Date.now();
  if (!applyApiSecurity(req, res)) return;
  if (req.method && req.method !== 'GET') {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  if (!(await applyRateLimit(req, res, { name: 'tmdb', max: 600, windowMs: 60_000, distributed: false }))) {
    return;
  }

  const rawPath = extractRawTmdbPath(req);
  if (!isAllowedTmdbPath(rawPath)) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(400).json({ ok: false, error: 'Invalid or unsupported TMDB path' });
  }

  const tmdbKey = getTmdbApiKey();
  if (!tmdbKey) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(503).json({ ok: false, error: 'TMDB service unconfigured' });
  }

  const forwardPairs = [];
  if (req.query && typeof req.query === 'object') {
    for (const [key, val] of Object.entries(req.query)) {
      const lower = key.toLowerCase();
      if (lower === 'api_key' || lower === 'apikey') {
        res.setHeader('Cache-Control', 'no-store');
        return res.status(400).json({ ok: false, error: 'Client API keys are not permitted' });
      }
      if (key === 'path' || CACHE_BUST_PARAMS.has(lower)) continue;
      if (!ALLOWED_TMDB_PARAMS.has(key)) {
        res.setHeader('Cache-Control', 'no-store');
        return res.status(400).json({ ok: false, error: 'Unsupported query parameter' });
      }
      if (val === undefined || val === null) continue;
      const scalar = Array.isArray(val) ? String(val[0] ?? '') : String(val);
      if (scalar.length > 300) {
        res.setHeader('Cache-Control', 'no-store');
        return res.status(400).json({ ok: false, error: 'Query parameter too long' });
      }
      if (scalar !== '') {
        forwardPairs.push([key, scalar]);
      }
    }
  }

  const canonicalParams = new URLSearchParams(forwardPairs);
  const outcome = await fetchUpstreamWithCache({
    kind: 'tmdb',
    path: rawPath,
    queryParams: canonicalParams,
    buildUpstreamUrl: () => {
      const upstreamParams = new URLSearchParams(canonicalParams);
      upstreamParams.set('api_key', tmdbKey);
      return `https://api.themoviedb.org/3/${rawPath}?${upstreamParams.toString()}`;
    }
  });

  if (typeof res?.setHeader === 'function') {
    res.setHeader('X-Cache', outcome.stale ? 'STALE' : outcome.cacheHit ? 'HIT' : 'MISS');
    res.setHeader('Server-Timing', `total;dur=${Date.now() - startedAt}`);
  }
  if (outcome.status === 200) {
    res.setHeader('Cache-Control', TMDB_CACHE_CONTROL);
  } else if (outcome.status === 404) {
    res.setHeader('Cache-Control', 'public, s-maxage=300');
  } else {
    res.setHeader('Cache-Control', 'no-store');
  }
  return res.status(outcome.status).json(outcome.payload);
}
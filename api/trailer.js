import { applyApiSecurity } from '../lib/apiSecurity.js';
import { applyRateLimit } from '../lib/rateLimit.js';
import { getTmdbApiKey, getOmdbApiKey } from '../lib/serverKeys.js';
import { resolveTmdbTrailerSources } from '../lib/trailer.js';
import { fetchUpstreamWithCache } from '../lib/upstreamProxy.js';

const TRAILER_FOUND_TTL_MS = 60 * 60 * 1000;
const TRAILER_NULL_TTL_MS = 300_000;
const FOUND_CACHE_CONTROL = 'public, s-maxage=86400, stale-while-revalidate=86400';
const NULL_CACHE_CONTROL = 'public, s-maxage=300';
const YT_ID_RE = /^[a-zA-Z0-9_-]{11}$/;
const VIMEO_ID_RE = /^\d{5,15}$/;
const DM_ID_RE = /^[a-zA-Z0-9]{5,12}$/;
const JUNK_TRAILER_RE = /(reaction|review|explained|breakdown|ending|fan[\s-]?made|concept|parody|full movie|audio|song|gameplay|interview)/i;
const trailerCache = new Map();
const inFlight = new Map();

export function _resetTrailerCacheForTests() {
  trailerCache.clear();
  inFlight.clear();
}

async function resolveImdbMetadata(imdbId, omdbKey) {
  if (!imdbId || !omdbKey) return null;
  try {
    const canonical = new URLSearchParams({ i: imdbId });
    const outcome = await fetchUpstreamWithCache({
      kind: 'omdb',
      path: '',
      queryParams: canonical,
      timeoutMs: 2500,
      buildUpstreamUrl: () =>
        `https://www.omdbapi.com/?i=${encodeURIComponent(imdbId)}&apikey=${encodeURIComponent(omdbKey)}`
    });
    const data = outcome.status === 200 ? outcome.payload : null;
    if (data && data.Response !== 'False' && data.Title) {
      return {
        title: String(data.Title).trim(),
        year: String(data.Year || '').match(/\d{4}/)?.[0] || ''
      };
    }
  } catch {
    return null;
  }
  return null;
}

async function resolveYouTubeTrailerId(title, year) {
  if (!title) return null;
  const query = `${title} ${year || ''} official trailer`.replace(/\s+/g, ' ').trim();
  try {
    const res = await fetch(
      `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`,
      {
        signal: AbortSignal.timeout(4500),
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          'Accept-Language': 'en-US,en;q=0.9'
        }
      }
    );
    if (!res?.ok || typeof res.text !== 'function') return null;
    const html = await res.text();
    if (!html || typeof html !== 'string') return null;

    const titleLower = title.toLowerCase();
    const candidates = [];
    const seen = new Set();
    const re = /"videoRenderer":\{"videoId":"([a-zA-Z0-9_-]{11})"[\s\S]{0,1200}?"title":\{"runs":\[\{"text":"([^"]+)"/g;
    let m;
    while ((m = re.exec(html)) !== null && candidates.length < 10) {
      const id = m[1];
      if (seen.has(id) || !YT_ID_RE.test(id)) continue;
      seen.add(id);
      const vTitle = m[2].toLowerCase();
      let score = 0;
      if (vTitle.includes('official trailer')) score += 60;
      else if (vTitle.includes('trailer')) score += 35;
      else if (vTitle.includes('teaser')) score += 15;
      if (vTitle.includes(titleLower)) score += 25;
      if (year && vTitle.includes(year)) score += 10;
      if (JUNK_TRAILER_RE.test(vTitle)) score -= 50;
      candidates.push({ id, score });
    }

    if (candidates.length > 0) {
      candidates.sort((a, b) => b.score - a.score);
      if (candidates[0].score > -20) return candidates[0].id;
    }

    const fallbackMatch = html.match(/"videoRenderer":\{"videoId":"([a-zA-Z0-9_-]{11})"/);
    return fallbackMatch?.[1] && YT_ID_RE.test(fallbackMatch[1]) ? fallbackMatch[1] : null;
  } catch {
    return null;
  }
}

async function resolveDailymotionTrailerId(title, year) {
  if (!title) return null;
  const query = `${title} ${year || ''} official trailer`.replace(/\s+/g, ' ').trim();
  try {
    const res = await fetch(
      `https://api.dailymotion.com/videos?search=${encodeURIComponent(query)}&fields=id,title,duration&limit=10`,
      {
        redirect: 'error',
        signal: AbortSignal.timeout(4000),
        headers: { Accept: 'application/json' }
      }
    );
    if (!res?.ok || typeof res.json !== 'function') return null;
    const data = await res.json();
    const list = Array.isArray(data?.list) ? data.list : [];
    if (list.length === 0) return null;

    const titleTokens = title
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length >= 2);
    const titleLower = title.toLowerCase();

    const scored = [];
    for (const item of list) {
      const id = typeof item?.id === 'string' ? item.id.trim() : '';
      const vTitle = typeof item?.title === 'string' ? item.title.toLowerCase() : '';
      const duration = Number(item?.duration || 0);
      if (!DM_ID_RE.test(id) || !vTitle) continue;
      if (duration > 0 && (duration < 25 || duration > 360)) continue;

      let score = 0;
      if (vTitle.includes('official trailer')) score += 60;
      else if (vTitle.includes('trailer')) score += 35;
      else if (vTitle.includes('teaser')) score += 15;
      else score -= 25;

      if (vTitle.includes(titleLower)) {
        score += 35;
      } else if (titleTokens.length > 0) {
        const matched = titleTokens.filter((tok) => vTitle.includes(tok)).length;
        if (matched === 0) continue;
        score += Math.round((matched / titleTokens.length) * 28);
      }

      if (year && vTitle.includes(year)) score += 12;
      if (JUNK_TRAILER_RE.test(vTitle)) score -= 55;
      if (duration >= 60 && duration <= 210) score += 8;

      scored.push({ id, score });
    }

    if (scored.length === 0) return null;
    scored.sort((a, b) => b.score - a.score);
    return scored[0].score >= 30 ? scored[0].id : null;
  } catch {
    return null;
  }
}

export default async function handler(req, res) {
  const startedAt = Date.now();
  if (!applyApiSecurity(req, res)) return;
  if (req.method && req.method !== 'GET') {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  if (!(await applyRateLimit(req, res, { name: 'trailer', max: 30, windowMs: 60_000, distributed: true }))) {
    return;
  }

  const query = req.query && typeof req.query === 'object' ? req.query : {};
  const title = typeof query.title === 'string' ? query.title.trim().slice(0, 100) : '';
  const year = query.year !== undefined ? String(query.year).trim() : '';
  const rawTmdbId = query.tmdbId !== undefined ? String(query.tmdbId).trim() : '';
  const rawImdbId = query.imdbId !== undefined ? String(query.imdbId).trim() : '';
  const includeFallback = String(query.fallback || '') === '1';

  if (rawTmdbId && !/^\d{1,10}$/.test(rawTmdbId)) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(400).json({ ok: false, error: 'Invalid tmdbId parameter' });
  }
  if (rawImdbId && !/^tt\d{5,12}$/.test(rawImdbId)) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(400).json({ ok: false, error: 'Invalid imdbId parameter' });
  }
  if (year && !/^\d{4}$/.test(year)) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(400).json({ ok: false, error: 'Invalid year parameter' });
  }
  if (!title && !rawTmdbId && !rawImdbId) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(400).json({ ok: false, error: 'Title, tmdbId, or imdbId parameter is required' });
  }

  const tmdbKey = getTmdbApiKey();
  const omdbKey = getOmdbApiKey();
  if (!tmdbKey && !omdbKey) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(503).json({ ok: false, error: 'Trailer service unconfigured' });
  }

  const baseKey = rawTmdbId
    ? `tmdb:${rawTmdbId}`
    : (rawImdbId ? `imdb:${rawImdbId}` : `title:${title.toLowerCase()}:${year}`);
  const cacheKey = includeFallback ? `fb:${baseKey}` : baseKey;
  const cached = trailerCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) {
    trailerCache.delete(cacheKey);
    trailerCache.set(cacheKey, cached);
    const hasHit = Boolean(cached.videoId || cached.vimeoId || cached.dailymotionId);
    res.setHeader('X-Cache', 'HIT');
    res.setHeader('Server-Timing', `total;dur=${Date.now() - startedAt}`);
    res.setHeader('Cache-Control', hasHit ? FOUND_CACHE_CONTROL : NULL_CACHE_CONTROL);
    return res.status(200).json(
      includeFallback
        ? { ok: true, videoId: cached.videoId, vimeoId: cached.vimeoId, dailymotionId: cached.dailymotionId }
        : { ok: true, videoId: cached.videoId }
    );
  }

  let run = inFlight.get(cacheKey);
  if (!run) {
    run = (async () => {
      // Run TMDB and Dailymotion fallback concurrently when title is already known
      const dmEarlyPromise = includeFallback && title
        ? resolveDailymotionTrailerId(title, year).catch(() => null)
        : null;

      const tmdbSources = tmdbKey
        ? await resolveTmdbTrailerSources({ title, year, tmdbId: rawTmdbId, imdbId: rawImdbId, tmdbKey }).catch(() => ({ videoId: null, vimeoId: null }))
        : { videoId: null, vimeoId: null };

      let videoId = tmdbSources.videoId;
      const vimeoId = tmdbSources.vimeoId && VIMEO_ID_RE.test(tmdbSources.vimeoId) ? tmdbSources.vimeoId : null;
      let dailymotionId = dmEarlyPromise ? await dmEarlyPromise : null;

      let resolvedTitle = title;
      let resolvedYear = year;
      if (!resolvedTitle && rawImdbId && omdbKey && (includeFallback || (!videoId && process.env.ENABLE_YOUTUBE_SCRAPE === '1'))) {
        const imdbMeta = await resolveImdbMetadata(rawImdbId, omdbKey);
        if (imdbMeta) {
          resolvedTitle = imdbMeta.title || resolvedTitle;
          resolvedYear = imdbMeta.year || resolvedYear;
        }
      }

      // Optional YouTube HTML scrape fallback is disabled by default unless ENABLE_YOUTUBE_SCRAPE=1
      if (!videoId && process.env.ENABLE_YOUTUBE_SCRAPE === '1' && resolvedTitle) {
        videoId = await resolveYouTubeTrailerId(resolvedTitle, resolvedYear);
      }

      if (includeFallback && !dailymotionId && !dmEarlyPromise && resolvedTitle) {
        dailymotionId = await resolveDailymotionTrailerId(resolvedTitle, resolvedYear);
      }

      const cleanId = videoId && YT_ID_RE.test(videoId) ? videoId : null;
      const cleanDm = dailymotionId && DM_ID_RE.test(dailymotionId) ? dailymotionId : null;
      const hasAny = Boolean(cleanId || vimeoId || cleanDm);
      const ttlMs = hasAny ? TRAILER_FOUND_TTL_MS : TRAILER_NULL_TTL_MS;
      const payload = { videoId: cleanId, vimeoId, dailymotionId: cleanDm, expiresAt: Date.now() + ttlMs };
      if (trailerCache.size >= 500) { trailerCache.delete(trailerCache.keys().next().value); }
      trailerCache.set(cacheKey, payload);
      return payload;
    })().finally(() => {
      inFlight.delete(cacheKey);
    });
    inFlight.set(cacheKey, run);
  }

  try {
    const result = await run;
    const hasHit = Boolean(result.videoId || result.vimeoId || result.dailymotionId);
    res.setHeader('X-Cache', 'MISS');
    res.setHeader('Server-Timing', `total;dur=${Date.now() - startedAt}`);
    res.setHeader('Cache-Control', hasHit ? FOUND_CACHE_CONTROL : NULL_CACHE_CONTROL);
    if (rawImdbId && typeof res?.setHeader === 'function') {
      res.setHeader('X-IMDb-Trailer-Url', 'https://www.imdb.com/title/' + encodeURIComponent(rawImdbId) + '/videogallery/');
    }
    return res.status(200).json(
      includeFallback
        ? { ok: true, videoId: result.videoId, vimeoId: result.vimeoId, dailymotionId: result.dailymotionId }
        : { ok: true, videoId: result.videoId }
    );
  } catch (err) {
    console.warn('[api/trailer] Resolution error:', err?.message || 'upstream error');
    res.setHeader('Cache-Control', 'no-store');
    return res.status(502).json({ ok: false, error: 'Failed to resolve trailer video' });
  }
}

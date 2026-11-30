import { applyApiSecurity } from '../lib/apiSecurity.js';
import { applyRateLimit } from '../lib/rateLimit.js';
import { getTmdbApiKey, getOmdbApiKey } from '../lib/serverKeys.js';
import { resolveTmdbTrailerId } from '../lib/trailer.js';

const TRAILER_TTL_MS = 300_000;
const YT_ID_RE = /^[a-zA-Z0-9_-]{11}$/;
const trailerCache = new Map();
const inFlight = new Map();

export function _resetTrailerCacheForTests() {
  trailerCache.clear();
  inFlight.clear();
}

async function isYouTubeEmbeddable(videoId) {
  if (!videoId || !YT_ID_RE.test(videoId)) return false;
  try {
    const res = await fetch(
      `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}&format=json`,
      { signal: AbortSignal.timeout(2000) }
    );
    // Only reject when YouTube explicitly blocks embedding (401/403/404)
    if (res && (res.status === 401 || res.status === 403 || res.status === 404)) {
      return false;
    }
    return true;
  } catch {
    return true;
  }
}

async function resolveImdbMetadata(imdbId, omdbKey) {
  if (!imdbId || !omdbKey) return null;
  try {
    const url = `https://www.omdbapi.com/?i=${encodeURIComponent(imdbId)}&apikey=${encodeURIComponent(omdbKey)}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(2500), headers: { Accept: 'application/json' } });
    if (!res?.ok || typeof res.json !== 'function') return null;
    const data = await res.json();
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
      if (/(reaction|review|explained|breakdown|ending|fan[\s-]?made|concept|parody|full movie|audio|song)/i.test(vTitle)) {
        score -= 50;
      }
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

export default async function handler(req, res) {
  if (!applyApiSecurity(req, res)) return;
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
  const omdbKey = getOmdbApiKey();
  if (!tmdbKey && !omdbKey) {
    return res.status(503).json({ ok: false, error: 'Trailer service unconfigured' });
  }

  const cacheKey = rawTmdbId
    ? `tmdb:${rawTmdbId}`
    : (rawImdbId ? `imdb:${rawImdbId}` : `title:${title.toLowerCase()}:${year}`);
  const cached = trailerCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) {
    res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=7200');
    const imdbTrailerUrl = rawImdbId ? `https://www.imdb.com/title/${rawImdbId}/videogallery/` : null;
    return res.status(200).json({ ok: true, videoId: cached.videoId, imdbTrailerUrl });
  }

  let run = inFlight.get(cacheKey);
  if (!run) {
    run = (async () => {
      // 1. Primary: TMDB official YouTube trailers (supports imdbId -> TMDB lookup too)
      let videoId = tmdbKey
        ? await resolveTmdbTrailerId({ title, year, tmdbId: rawTmdbId, imdbId: rawImdbId, tmdbKey }).catch(() => null)
        : null;

      // Verify primary YouTube video is actually embeddable
      if (videoId && !(await isYouTubeEmbeddable(videoId))) {
        videoId = null;
      }

      // 2. Fallback: verify exact movie title/year via IMDb/OMDb API, then resolve official YouTube trailer ID
      if (!videoId) {
        const imdbMeta = rawImdbId ? await resolveImdbMetadata(rawImdbId, omdbKey) : null;
        const resolvedTitle = imdbMeta?.title || title;
        const resolvedYear = imdbMeta?.year || year;
        if (resolvedTitle) {
          videoId = await resolveYouTubeTrailerId(resolvedTitle, resolvedYear);
        }
      }

      const cleanId = videoId && YT_ID_RE.test(videoId) ? videoId : null;
      if (trailerCache.size >= 500) { trailerCache.delete(trailerCache.keys().next().value); }
      trailerCache.set(cacheKey, { videoId: cleanId, expiresAt: Date.now() + TRAILER_TTL_MS });
      return cleanId;
    })().finally(() => {
      inFlight.delete(cacheKey);
    });
    inFlight.set(cacheKey, run);
  }

  try {
    const videoId = await run;
    res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=7200');
    const imdbTrailerUrl = rawImdbId ? `https://www.imdb.com/title/${rawImdbId}/videogallery/` : null;
    return res.status(200).json({ ok: true, videoId, imdbTrailerUrl });
  } catch (err) {
    console.warn('[api/trailer] Resolution error:', err?.message || 'upstream error');
    return res.status(502).json({ ok: false, error: 'Failed to resolve trailer video' });
  }
}
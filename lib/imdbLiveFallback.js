import { formatImdbVotes } from '../server/imdbDataset.js';

const IMDB_ID_RE = /^tt\d{7,10}$/;
const POSITIVE_TTL_MS = 6 * 60 * 60 * 1000;
const NEGATIVE_TTL_MS = 2 * 60 * 1000;
const MAX_CACHE_ENTRIES = 1000;

const cache = new Map();
const inFlight = new Map();

export function clearImdbLiveFallbackCache() {
  cache.clear();
  inFlight.clear();
}

function setCache(key, value, ttlMs) {
  if (cache.has(key)) {
    cache.delete(key);
  } else if (cache.size >= MAX_CACHE_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, { value, expiresAt: Date.now() + ttlMs });
}

export function decodeHtmlEntities(str) {
  if (!str || typeof str !== 'string') return '';
  return str
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;|&#x27;/gi, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_m, n) => {
      const code = Number(n);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : '';
    })
    .trim();
}

export function parseIsoDurationMinutes(iso) {
  if (!iso || typeof iso !== 'string') return 0;
  const match = iso.match(/^PT(?:(\d+)H)?(?:(\d+)M)?$/i);
  if (!match) return 0;
  const hours = match[1] ? parseInt(match[1], 10) : 0;
  const mins = match[2] ? parseInt(match[2], 10) : 0;
  const total = hours * 60 + mins;
  return Number.isFinite(total) && total > 0 ? total : 0;
}

export function extractImdbJsonLdFromHtml(html, imdbId) {
  if (!html || typeof html !== 'string') return null;
  const scriptRe = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match;
  while ((match = scriptRe.exec(html)) !== null) {
    const rawJson = (match[1] || '').trim();
    if (!rawJson) continue;
    let parsed;
    try {
      parsed = JSON.parse(rawJson);
    } catch {
      continue;
    }
    if (!parsed || typeof parsed !== 'object') continue;
    const agg = parsed.aggregateRating;
    const rawRating = agg?.ratingValue !== undefined ? parseFloat(String(agg.ratingValue)) : NaN;
    const rawVotes = agg?.ratingCount !== undefined ? parseInt(String(agg.ratingCount).replace(/,/g, ''), 10) : 0;
    const runtimeMinutes = parseIsoDurationMinutes(parsed.duration);
    const plot = decodeHtmlEntities(parsed.description || '');
    const genreList = Array.isArray(parsed.genre)
      ? parsed.genre.filter((g) => typeof g === 'string' && g.trim()).map((g) => g.trim())
      : (typeof parsed.genre === 'string' && parsed.genre.trim() ? [parsed.genre.trim()] : []);
    const directorList = Array.isArray(parsed.director)
      ? parsed.director.map((d) => (d && typeof d.name === 'string' ? decodeHtmlEntities(d.name) : '')).filter(Boolean)
      : (parsed.director?.name ? [decodeHtmlEntities(parsed.director.name)] : []);
    const actorList = Array.isArray(parsed.actor)
      ? parsed.actor.map((a) => (a && typeof a.name === 'string' ? decodeHtmlEntities(a.name) : '')).filter(Boolean).slice(0, 6)
      : [];

    const hasRating = Number.isFinite(rawRating) && rawRating > 0 && rawRating <= 10;
    if (!hasRating && !runtimeMinutes && !plot) continue;

    return {
      imdbId,
      rating: hasRating ? rawRating.toFixed(1) : undefined,
      numericRating: hasRating ? rawRating : 0,
      numericVotes: Number.isFinite(rawVotes) && rawVotes > 0 ? rawVotes : 0,
      votes: Number.isFinite(rawVotes) && rawVotes > 0 ? formatImdbVotes(rawVotes) : undefined,
      runtime: runtimeMinutes > 0 ? runtimeMinutes : undefined,
      runtimeText: runtimeMinutes > 0 ? `${runtimeMinutes} min` : undefined,
      plot: plot || undefined,
      genre: genreList.length > 0 ? genreList.join(', ') : undefined,
      director: directorList.length > 0 ? directorList.join(', ') : undefined,
      starring: actorList.length > 0 ? actorList : undefined,
      contentRating: typeof parsed.contentRating === 'string' && parsed.contentRating.trim()
        ? parsed.contentRating.trim()
        : undefined,
      source: 'imdb-live',
      updatedAt: Date.now()
    };
  }
  return null;
}

async function fetchImdbGraphql(imdbId, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(250, timeoutMs));
  try {
    const query = `query($id: ID!) {
      title(id: $id) {
        ratingsSummary { aggregateRating voteCount }
        runtime { seconds }
        plot { plotText { plainText } }
        genres { genres { text } }
        certificate { rating }
      }
    }`;
    const res = await fetch('https://caching.graphql.imdb.com/', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        'Origin': 'https://www.imdb.com',
        'Referer': 'https://www.imdb.com/',
        'x-imdb-client-name': 'imdb-web-next',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
      },
      body: JSON.stringify({ query, variables: { id: imdbId } })
    });
    if (!res.ok) return null;
    const json = await res.json().catch(() => null);
    const title = json?.data?.title;
    if (!title || typeof title !== 'object') return null;

    const rawRating = Number(title.ratingsSummary?.aggregateRating);
    const rawVotes = Number(title.ratingsSummary?.voteCount);
    const hasRating = Number.isFinite(rawRating) && rawRating > 0 && rawRating <= 10;
    const runtimeMinutes = Number.isFinite(title.runtime?.seconds) && title.runtime.seconds > 0
      ? Math.round(title.runtime.seconds / 60)
      : 0;
    const plot = typeof title.plot?.plotText?.plainText === 'string'
      ? title.plot.plotText.plainText.trim()
      : '';
    const genreList = Array.isArray(title.genres?.genres)
      ? title.genres.genres.map((g) => (typeof g?.text === 'string' ? g.text.trim() : '')).filter(Boolean)
      : [];

    if (!hasRating && !runtimeMinutes && !plot) return null;

    return {
      imdbId,
      rating: hasRating ? rawRating.toFixed(1) : undefined,
      numericRating: hasRating ? rawRating : 0,
      numericVotes: Number.isFinite(rawVotes) && rawVotes > 0 ? rawVotes : 0,
      votes: Number.isFinite(rawVotes) && rawVotes > 0 ? formatImdbVotes(rawVotes) : undefined,
      runtime: runtimeMinutes > 0 ? runtimeMinutes : undefined,
      runtimeText: runtimeMinutes > 0 ? `${runtimeMinutes} min` : undefined,
      plot: plot || undefined,
      genre: genreList.length > 0 ? genreList.join(', ') : undefined,
      contentRating: typeof title.certificate?.rating === 'string' && title.certificate.rating.trim()
        ? title.certificate.rating.trim()
        : undefined,
      source: 'imdb-graphql',
      updatedAt: Date.now()
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchImdbRatingsWidget(imdbId, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(250, timeoutMs));
  try {
    const url = `https://p.media-imdb.com/static-content/documents/v1/title/${encodeURIComponent(imdbId)}/ratings%3Fjsonp=imdb.rating.run:imdb.api.title.ratings/data.json`;
    const res = await fetch(url, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        'Referer': 'https://www.imdb.com/',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
      }
    });
    if (!res.ok) return null;
    const text = (await res.text()).trim();
    const match = text.match(/^[a-zA-Z0-9_$.]+\(([\s\S]+)\);?$/);
    if (!match) return null;
    const parsed = JSON.parse(match[1]);
    const resource = parsed?.resource;
    const rawRating = Number(resource?.rating);
    const rawVotes = Number(resource?.ratingCount);
    if (!Number.isFinite(rawRating) || rawRating <= 0 || rawRating > 10) return null;
    return {
      imdbId,
      rating: rawRating.toFixed(1),
      numericRating: rawRating,
      numericVotes: Number.isFinite(rawVotes) && rawVotes > 0 ? rawVotes : 0,
      votes: Number.isFinite(rawVotes) && rawVotes > 0 ? formatImdbVotes(rawVotes) : undefined,
      source: 'imdb-widget',
      updatedAt: Date.now()
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchImdbHtmlJsonLd(imdbId, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(250, timeoutMs));
  try {
    const res = await fetch(`https://www.imdb.com/title/${encodeURIComponent(imdbId)}/`, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9'
      }
    });
    if (!res.ok) return null;
    const html = await res.text();
    return extractImdbJsonLdFromHtml(html, imdbId);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchImdbLiveDetails(imdbId, { timeoutMs = 2500 } = {}) {
  const cleanId = String(imdbId || '').trim();
  if (!IMDB_ID_RE.test(cleanId)) return null;

  const cached = cache.get(cleanId);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.value;
  }

  let run = inFlight.get(cleanId);
  if (!run) {
    run = (async () => {
      const deadlineAt = Date.now() + Math.max(800, timeoutMs);
      const fastBudget = Math.max(400, Math.round(timeoutMs * 0.72));

      // Race lightweight JSON endpoints concurrently instead of waiting sequentially
      const [gqlRes, widgetRes] = await Promise.allSettled([
        fetchImdbGraphql(cleanId, fastBudget),
        fetchImdbRatingsWidget(cleanId, fastBudget)
      ]);

      const gql = gqlRes.status === 'fulfilled' ? gqlRes.value : null;
      const widget = widgetRes.status === 'fulfilled' ? widgetRes.value : null;

      if (gql && gql.numericRating > 0) {
        setCache(cleanId, gql, POSITIVE_TTL_MS);
        return gql;
      }

      if (widget && widget.numericRating > 0) {
        const merged = gql ? { ...gql, ...widget, source: 'imdb-widget' } : widget;
        setCache(cleanId, merged, POSITIVE_TTL_MS);
        return merged;
      }

      const remainingBudget = Math.max(600, deadlineAt - Date.now());
      const htmlExtracted = await fetchImdbHtmlJsonLd(cleanId, remainingBudget);
      if (htmlExtracted && htmlExtracted.numericRating > 0) {
        setCache(cleanId, htmlExtracted, POSITIVE_TTL_MS);
        return htmlExtracted;
      }

      const partial = gql || htmlExtracted || null;
      setCache(cleanId, partial, NEGATIVE_TTL_MS);
      return partial;
    })().finally(() => {
      inFlight.delete(cleanId);
    });
    inFlight.set(cleanId, run);
  }

  return run;
}

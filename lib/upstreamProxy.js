// NOTE: This in-memory cache is per serverless instance (or Node process) and resets on cold start.
// Paired with HTTP Cache-Control headers so browsers and the Vercel edge CDN retain warm responses across cold starts.

export const TMDB_CACHE_TTL_MS = 15 * 60 * 1000;
export const OMDB_CACHE_TTL_MS = 12 * 60 * 60 * 1000;
export const MAX_PROXY_CACHE_ENTRIES = 1500;
export const UPSTREAM_TIMEOUT_MS = 5000;

const proxyCache = new Map();
const inFlightRequests = new Map();

export function clearProxyCache() {
  proxyCache.clear();
  inFlightRequests.clear();
}

export function buildProxyCacheKey(kind, normalizedPath, queryParams = {}) {
  const entries = [];
  if (queryParams instanceof URLSearchParams) {
    for (const [k, v] of queryParams.entries()) {
      const lower = String(k).toLowerCase();
      if (lower === 'api_key' || lower === 'apikey') continue;
      entries.push([k, String(v)]);
    }
  } else if (queryParams && typeof queryParams === 'object') {
    for (const [k, v] of Object.entries(queryParams)) {
      if (v === undefined || v === null) continue;
      const lower = String(k).toLowerCase();
      if (lower === 'api_key' || lower === 'apikey') continue;
      const val = Array.isArray(v) ? String(v[0] ?? '') : String(v);
      entries.push([k, val]);
    }
  }

  entries.sort(([aKey, aVal], [bKey, bVal]) =>
    aKey === bKey ? aVal.localeCompare(bVal) : aKey.localeCompare(bKey)
  );
  const canonicalQuery = new URLSearchParams(entries).toString();
  const cleanPath = String(normalizedPath || '').replace(/^\/+/, '').replace(/\/+$/, '');
  return `${kind}:${cleanPath}?${canonicalQuery}`;
}

function setBoundedCache(cacheKey, payload, ttlMs) {
  if (proxyCache.has(cacheKey)) {
    proxyCache.delete(cacheKey);
  } else if (proxyCache.size >= MAX_PROXY_CACHE_ENTRIES) {
    const oldestKey = proxyCache.keys().next().value;
    if (oldestKey !== undefined) {
      proxyCache.delete(oldestKey);
    }
  }
  proxyCache.set(cacheKey, {
    payload,
    expiresAt: Date.now() + ttlMs
  });
}

function isCacheableSuccess(kind, status, payload) {
  if (status !== 200 || payload === null || typeof payload !== 'object') {
    return false;
  }
  if (
    kind === 'omdb' &&
    payload.Response === 'False' &&
    typeof payload.Error === 'string' &&
    /limit|invalid api key|blocked/i.test(payload.Error)
  ) {
    return false;
  }
  return true;
}

export async function fetchUpstreamWithCache({
  kind,
  path = '',
  queryParams = {},
  buildUpstreamUrl,
  ttlMs
}) {
  const effectiveTtl = ttlMs ?? (kind === 'omdb' ? OMDB_CACHE_TTL_MS : TMDB_CACHE_TTL_MS);
  const cacheKey = buildProxyCacheKey(kind, path, queryParams);

  const cached = proxyCache.get(cacheKey);
  const now = Date.now();
  const STALE_GRACE_MS = 6 * 60 * 60 * 1000;
  let staleFallback = null;
  if (cached) {
    if (now < cached.expiresAt) {
      // Refresh LRU recency
      proxyCache.delete(cacheKey);
      proxyCache.set(cacheKey, cached);
      return { status: 200, payload: cached.payload, cacheHit: true };
    }
    if (now < cached.expiresAt + STALE_GRACE_MS) {
      staleFallback = cached.payload;
    }
    proxyCache.delete(cacheKey);
  }

  let run = inFlightRequests.get(cacheKey);
  if (!run) {
    run = (async () => {
      const upstreamUrl = buildUpstreamUrl();
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

      try {
        const upstreamRes = await fetch(upstreamUrl, {
          method: 'GET',
          redirect: 'error',
          signal: controller.signal,
          headers: { Accept: 'application/json' }
        });

        const rawText = await upstreamRes.text();
        let payload = null;
        try {
          payload = JSON.parse(rawText);
        } catch (parseErr) {
          console.warn(`[upstreamProxy] Non-JSON ${kind} response:`, parseErr?.message || 'parse error');
          payload = null;
        }

        if (!upstreamRes.ok) {
          if (staleFallback && upstreamRes.status >= 500) {
            return { status: 200, payload: staleFallback, cacheHit: true, stale: true };
          }
          return {
            status: upstreamRes.status,
            payload: {
              ok: false,
              error: `${kind.toUpperCase()} upstream returned ${upstreamRes.status}`
            }
          };
        }

        if (!payload || typeof payload !== 'object') {
          return {
            status: 502,
            payload: { ok: false, error: `Invalid ${kind.toUpperCase()} upstream response` }
          };
        }

        if (isCacheableSuccess(kind, upstreamRes.status, payload)) {
          setBoundedCache(cacheKey, payload, effectiveTtl);
        }

        return { status: 200, payload, cacheHit: false };
      } catch (err) {
        const isAbort = err?.name === 'AbortError' || err?.name === 'TimeoutError';
        console.error(
          `[upstreamProxy] ${kind} request failed for ${path || 'root'}:`,
          isAbort ? 'timeout' : err?.message || 'fetch failed'
        );
        if (staleFallback) {
          return { status: 200, payload: staleFallback, cacheHit: true, stale: true };
        }
        return {
          status: isAbort ? 504 : 502,
          payload: {
            ok: false,
            error: isAbort
              ? `${kind.toUpperCase()} request timed out`
              : `Failed to reach ${kind.toUpperCase()} upstream`
          }
        };
      } finally {
        clearTimeout(timer);
      }
    })().finally(() => {
      inFlightRequests.delete(cacheKey);
    });

    inFlightRequests.set(cacheKey, run);
  }

  return run;
}

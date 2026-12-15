const MAX_BUCKETS = 5000;
const buckets = new Map();

export function getTrustedVercelIp(req) {
  const headers = req?.headers || {};
  const vercelIp = headers['x-vercel-forwarded-for'];
  if (vercelIp) {
    const first = Array.isArray(vercelIp) ? vercelIp[0] : String(vercelIp).split(',')[0];
    const trimmed = String(first || '').trim();
    if (trimmed) return trimmed;
  }

  const realIp = headers['x-real-ip'];
  if (realIp) {
    const val = Array.isArray(realIp) ? realIp[0] : String(realIp);
    const trimmed = String(val || '').trim();
    if (trimmed) return trimmed;
  }

  return req?.socket?.remoteAddress || req?.connection?.remoteAddress || 'unknown';
}

export function consumeToken(ip, { name = 'default', max = 30, windowMs = 60_000 } = {}) {
  const now = Date.now();
  const key = `${name}:${ip}`;
  let entry = buckets.get(key);

  if (!entry || now - entry.windowStart >= windowMs) {
    entry = { count: 1, windowStart: now };
    buckets.delete(key);
    buckets.set(key, entry);
  } else {
    entry.count += 1;
  }

  if (buckets.size > 2000) {
    for (const [k, v] of buckets.entries()) {
      if (now - v.windowStart >= windowMs * 2) buckets.delete(k);
    }
  }

  if (buckets.size > MAX_BUCKETS) {
    for (const k of buckets.keys()) {
      buckets.delete(k);
      if (buckets.size <= MAX_BUCKETS) break;
    }
  }

  const remaining = Math.max(0, max - entry.count);
  const retryAfterSeconds = Math.max(1, Math.ceil((entry.windowStart + windowMs - now) / 1000));
  return {
    allowed: entry.count <= max,
    remaining,
    limit: max,
    retryAfterSeconds
  };
}

async function consumeDistributedToken(ip, { name = 'default', max = 30, windowMs = 60_000 } = {}) {
  const kvUrl = (process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '').trim().replace(/\/+$/, '');
  const kvToken = (process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '').trim();
  if (!kvUrl || !kvToken) return null;

  const windowBucket = Math.floor(Date.now() / windowMs);
  const redisKey = `rl:${name}:${ip}:${windowBucket}`;
  const ttlSec = Math.max(1, Math.ceil(windowMs / 1000) + 2);

  try {
    const res = await fetch(`${kvUrl}/pipeline`, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(1200),
      headers: {
        Authorization: `Bearer ${kvToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify([
        ['INCR', redisKey],
        ['EXPIRE', redisKey, ttlSec, 'NX']
      ])
    });

    if (!res.ok) return null;
    const data = await res.json();
    const count = Number(Array.isArray(data) ? data[0]?.result : data?.[0]);
    if (!Number.isFinite(count) || count <= 0) return null;

    const remainingMs = (windowBucket + 1) * windowMs - Date.now();
    return {
      allowed: count <= max,
      remaining: Math.max(0, max - count),
      limit: max,
      retryAfterSeconds: Math.max(1, Math.ceil(remainingMs / 1000))
    };
  } catch (err) {
    console.warn('[rateLimit] Distributed KV unavailable, using memory fallback:', err?.message || 'kv error');
    return null;
  }
}

export async function applyRateLimit(req, res, options = {}) {
  const { distributed = false } = options;
  const ip = getTrustedVercelIp(req);
  const distributedResult = distributed ? await consumeDistributedToken(ip, options) : null;
  const result = distributedResult || consumeToken(ip, options);

  if (typeof res?.setHeader === 'function') {
    const resetEpochSec = Math.ceil(Date.now() / 1000) + result.retryAfterSeconds;
    res.setHeader('X-RateLimit-Limit', String(result.limit));
    res.setHeader('X-RateLimit-Remaining', String(result.remaining));
    res.setHeader('X-RateLimit-Reset', String(resetEpochSec));
  }

  if (!result.allowed) {
    if (typeof res?.setHeader === 'function') {
      res.setHeader('Retry-After', String(result.retryAfterSeconds));
      res.setHeader('Cache-Control', 'no-store');
    }
    res.status(429).json({
      ok: false,
      error: 'Too many requests, please try again shortly.',
      retryAfterSeconds: result.retryAfterSeconds
    });
    return false;
  }

  return true;
}

export function _resetRateLimitForTests() {
  buckets.clear();
}
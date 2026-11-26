const buckets = new Map();

/**
 * Extract client IP solely from trusted platform headers (Vercel / proxy),
 * ignoring spoofable client headers like x-forwarded-for or cf-connecting-ip.
 */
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
    buckets.set(key, entry);
  } else {
    entry.count += 1;
  }

  // Opportunistic cleanup when map grows
  if (buckets.size > 2000) {
    for (const [k, v] of buckets.entries()) {
      if (now - v.windowStart >= windowMs * 2) buckets.delete(k);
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

export function applyRateLimit(req, res, options = {}) {
  const ip = getTrustedVercelIp(req);
  const result = consumeToken(ip, options);

  if (typeof res?.setHeader === 'function') {
    res.setHeader('X-RateLimit-Limit', String(result.limit));
    res.setHeader('X-RateLimit-Remaining', String(result.remaining));
  }

  if (!result.allowed) {
    if (typeof res?.setHeader === 'function') {
      res.setHeader('Retry-After', String(result.retryAfterSeconds));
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

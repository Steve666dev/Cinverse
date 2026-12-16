import { applyApiSecurity } from '../lib/apiSecurity.js';
import { applyRateLimit } from '../lib/rateLimit.js';
import { resolveAllTicketLinks } from '../lib/ticketLinks.js';

const CACHE_MAX = 250;
const DIRECT_TTL_MS = 15 * 60 * 1000;
const FALLBACK_TTL_MS = 5 * 60 * 1000;
const ticketCache = new Map();
const inFlight = new Map();

function getCachedTicket(key) {
  const entry = ticketCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    ticketCache.delete(key);
    return null;
  }
  return entry;
}

function setCachedTicket(key, payload, hasDirect) {
  if (ticketCache.size >= CACHE_MAX) {
    const oldestKey = ticketCache.keys().next().value;
    if (oldestKey !== undefined) ticketCache.delete(oldestKey);
  }
  ticketCache.set(key, {
    payload,
    hasDirect,
    expiresAt: Date.now() + (hasDirect ? DIRECT_TTL_MS : FALLBACK_TTL_MS),
  });
}

export default async function handler(req, res) {
  const startedAt = Date.now();
  if (!applyApiSecurity(req, res)) return;
  if (req.method !== 'GET') {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Server-Timing', `total;dur=${Date.now() - startedAt}`);
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  if (!(await applyRateLimit(req, res, { name: 'ticket-links', max: 60, windowMs: 60_000 }))) {
    return;
  }

  const rawTitle = Array.isArray(req.query?.title) ? req.query.title[0] : req.query?.title;
  const rawCity = Array.isArray(req.query?.city) ? req.query.city[0] : req.query?.city;
  const rawYear = Array.isArray(req.query?.year) ? req.query.year[0] : req.query?.year;
  const rawReleaseDate = Array.isArray(req.query?.releaseDate) ? req.query.releaseDate[0] : req.query?.releaseDate;

  const title = String(rawTitle || '').trim();
  if (!title || title.length > 140) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Server-Timing', `total;dur=${Date.now() - startedAt}`);
    return res.status(400).json({ ok: false, error: 'A valid movie title query parameter is required.' });
  }

  const city = String(rawCity || '').trim().slice(0, 40);
  const year = String(rawYear || '').match(/\d{4}/)?.[0] || '';
  const releaseDate = String(rawReleaseDate || '').match(/^\d{4}-\d{2}-\d{2}$/)?.[0] || '';
  const cacheKey = `${title.toLowerCase()}|${city.toLowerCase()}|${year}|${releaseDate}`;

  const cached = getCachedTicket(cacheKey);
  if (cached) {
    res.setHeader('X-Cache', 'HIT');
    res.setHeader(
      'Cache-Control',
      cached.hasDirect
        ? 'public, s-maxage=1800, stale-while-revalidate=3600'
        : 'public, s-maxage=300'
    );
    res.setHeader('Server-Timing', `total;dur=${Date.now() - startedAt}`);
    return res.status(200).json(cached.payload);
  }

  try {
    let promise = inFlight.get(cacheKey);
    if (!promise) {
      promise = resolveAllTicketLinks({ title, city, year, releaseDate }).finally(() => {
        inFlight.delete(cacheKey);
      });
      inFlight.set(cacheKey, promise);
    }

    const result = await promise;
    const hasDirect = Boolean(result.bookingsOpen) || (Array.isArray(result.platforms) && result.platforms.some((p) => p.direct));
    const payload = { ok: true, ...result };
    setCachedTicket(cacheKey, payload, hasDirect);

    res.setHeader('X-Cache', 'MISS');
    res.setHeader(
      'Cache-Control',
      hasDirect
        ? 'public, s-maxage=1800, stale-while-revalidate=3600'
        : 'public, s-maxage=300'
    );
    res.setHeader('Server-Timing', `total;dur=${Date.now() - startedAt}`);
    return res.status(200).json(payload);
  } catch {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Server-Timing', `total;dur=${Date.now() - startedAt}`);
    return res.status(502).json({ ok: false, error: 'Failed to resolve ticket booking links.' });
  }
}

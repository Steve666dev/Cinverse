import { applyApiSecurity } from '../lib/apiSecurity.js';
import { applyRateLimit } from '../lib/rateLimit.js';
import { resolveAllTicketLinks } from '../lib/ticketLinks.js';

export default async function handler(req, res) {
  if (!applyApiSecurity(req, res)) return;
  if (req.method !== 'GET') {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  if (!(await applyRateLimit(req, res, { name: 'ticket-links', max: 60, windowMs: 60_000 }))) {
    return;
  }

  const rawTitle = Array.isArray(req.query?.title) ? req.query.title[0] : req.query?.title;
  const rawCity = Array.isArray(req.query?.city) ? req.query.city[0] : req.query?.city;
  const rawYear = Array.isArray(req.query?.year) ? req.query.year[0] : req.query?.year;

  const title = String(rawTitle || '').trim();
  if (!title || title.length > 140) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(400).json({ ok: false, error: 'A valid movie title query parameter is required.' });
  }

  const city = String(rawCity || '').trim().slice(0, 40);
  const year = String(rawYear || '').match(/\d{4}/)?.[0] || '';

  try {
    const result = await resolveAllTicketLinks({ title, city, year });
    const hasDirect = result.platforms.some((p) => p.direct);
    res.setHeader(
      'Cache-Control',
      hasDirect
        ? 'public, s-maxage=1800, stale-while-revalidate=3600'
        : 'public, s-maxage=300'
    );
    return res.status(200).json({ ok: true, ...result });
  } catch {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(502).json({ ok: false, error: 'Failed to resolve ticket booking links.' });
  }
}

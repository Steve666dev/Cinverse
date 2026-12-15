import { applyApiSecurity } from '../lib/apiSecurity.js';
import { applyRateLimit } from '../lib/rateLimit.js';

const MAX_IMAGE_BYTES = 2 * 1024 * 1024; // 2 MB cap
const inFlightPosters = new Map();

async function fetchPosterBytes(targetUrl) {
  const upstreamRes = await fetch(targetUrl, {
    method: 'GET',
    redirect: 'error',
    signal: AbortSignal.timeout(6000)
  });

  if (!upstreamRes.ok) {
    return { ok: false, status: upstreamRes.status, error: 'Upstream image error' };
  }

  const contentType = (upstreamRes.headers.get('content-type') || '').toLowerCase();
  if (!contentType.startsWith('image/')) {
    return { ok: false, status: 502, error: 'Upstream response is not an image' };
  }

  const declaredLength = Number(upstreamRes.headers.get('content-length') || 0);
  if (declaredLength > MAX_IMAGE_BYTES) {
    return { ok: false, status: 413, error: 'Upstream image exceeds 2 MB limit' };
  }

  let buffer;
  if (upstreamRes.body && typeof upstreamRes.body.getReader === 'function') {
    const reader = upstreamRes.body.getReader();
    const chunks = [];
    let totalBytes = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > MAX_IMAGE_BYTES) {
        await reader.cancel().catch(() => {});
        return { ok: false, status: 413, error: 'Upstream image exceeds 2 MB limit' };
      }
      chunks.push(Buffer.from(value));
    }
    buffer = Buffer.concat(chunks, totalBytes);
  } else {
    const arrayBuffer = await upstreamRes.arrayBuffer();
    buffer = Buffer.from(arrayBuffer);
    if (buffer.byteLength > MAX_IMAGE_BYTES) {
      return { ok: false, status: 413, error: 'Upstream image exceeds 2 MB limit' };
    }
  }

  return { ok: true, status: 200, contentType, buffer };
}

export default async function handler(req, res) {
  const startedAt = Date.now();
  if (!applyApiSecurity(req, res)) return;
  if (req.method && req.method !== 'GET') {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(405).send('Method not allowed');
  }

  if (!(await applyRateLimit(req, res, { name: 'poster-proxy', max: 120, windowMs: 60_000, distributed: false }))) {
    return;
  }

  const targetUrl = req.query?.url;
  if (!targetUrl || typeof targetUrl !== 'string') {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(400).send('URL required');
  }

  let parsed;
  try {
    parsed = new URL(targetUrl);
  } catch {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(400).send('Invalid URL');
  }

  if (
    parsed.protocol !== 'https:' ||
    parsed.hostname !== 'image.tmdb.org' ||
    parsed.username ||
    parsed.password
  ) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(403).send('Forbidden: only https://image.tmdb.org is permitted');
  }

  const normalizedUrl = parsed.toString();
  let run = inFlightPosters.get(normalizedUrl);
  const coalesced = Boolean(run);
  if (!run) {
    run = fetchPosterBytes(normalizedUrl).finally(() => {
      inFlightPosters.delete(normalizedUrl);
    });
    inFlightPosters.set(normalizedUrl, run);
  }

  try {
    const result = await run;
    if (typeof res?.setHeader === 'function') {
      res.setHeader('Server-Timing', `total;dur=${Date.now() - startedAt}`);
      res.setHeader('X-Cache', coalesced ? 'COALESCED' : 'MISS');
    }
    if (!result.ok) {
      res.setHeader('Cache-Control', 'no-store');
      return res.status(result.status).send(result.error);
    }

    res.setHeader('Content-Type', result.contentType);
    res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
    return res.status(200).send(result.buffer);
  } catch (err) {
    console.warn('[api/poster-proxy] Upstream error:', err?.message || 'proxy failed');
    res.setHeader('Cache-Control', 'no-store');
    return res.status(502).send('Proxy error');
  }
}

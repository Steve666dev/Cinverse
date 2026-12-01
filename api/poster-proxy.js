import { applyApiSecurity } from '../lib/apiSecurity.js';
import { applyRateLimit } from '../lib/rateLimit.js';

const MAX_IMAGE_BYTES = 2 * 1024 * 1024; // 2 MB cap

export default async function handler(req, res) {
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

  try {
    const upstreamRes = await fetch(parsed.toString(), {
      method: 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(6000)
    });

    if (!upstreamRes.ok) {
      res.setHeader('Cache-Control', 'no-store');
      return res.status(upstreamRes.status).send('Upstream image error');
    }

    const contentType = (upstreamRes.headers.get('content-type') || '').toLowerCase();
    if (!contentType.startsWith('image/')) {
      res.setHeader('Cache-Control', 'no-store');
      return res.status(502).send('Upstream response is not an image');
    }

    const declaredLength = Number(upstreamRes.headers.get('content-length') || 0);
    if (declaredLength > MAX_IMAGE_BYTES) {
      res.setHeader('Cache-Control', 'no-store');
      return res.status(413).send('Upstream image exceeds 2 MB limit');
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
          res.setHeader('Cache-Control', 'no-store');
          return res.status(413).send('Upstream image exceeds 2 MB limit');
        }
        chunks.push(Buffer.from(value));
      }
      buffer = Buffer.concat(chunks, totalBytes);
    } else {
      const arrayBuffer = await upstreamRes.arrayBuffer();
      buffer = Buffer.from(arrayBuffer);
      if (buffer.byteLength > MAX_IMAGE_BYTES) {
        res.setHeader('Cache-Control', 'no-store');
        return res.status(413).send('Upstream image exceeds 2 MB limit');
      }
    }

    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
    return res.status(200).send(buffer);
  } catch (err) {
    console.warn('[api/poster-proxy] Upstream error:', err?.message || 'proxy failed');
    res.setHeader('Cache-Control', 'no-store');
    return res.status(502).send('Proxy error');
  }
}
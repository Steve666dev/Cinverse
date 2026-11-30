const ALLOWED_ORIGINS = new Set([
  'https://cinverse-six.vercel.app',
  'http://localhost:5173',
  'http://localhost:4173',
  'http://localhost:3000',
  'http://127.0.0.1:5173'
]);

const SUSPICIOUS_URL_RE = /(\.\.|%2e%2e|<script|%3cscript|\0|%00|javascript:|vbscript:|etc\/passwd|union\s+select|%20union%20)/i;
const BLOCKED_METHODS = new Set(['TRACE', 'TRACK', 'CONNECT']);
const MAX_URL_LENGTH = 2048;
const MAX_FIREWALL_BODY_BYTES = 32768;

function isAllowedOrigin(origin) {
  if (!origin) return true;
  if (ALLOWED_ORIGINS.has(origin)) return true;
  if (/^https:\/\/cinverse-[a-z0-9-]+\.vercel\.app$/i.test(origin)) return true;
  const vercelUrl = (process.env.VERCEL_URL || '').trim();
  if (vercelUrl && origin === 'https://' + vercelUrl) return true;
  return false;
}

function rejectBlocked(res, status, error) {
  if (typeof res?.setHeader === 'function') {
    res.setHeader('Cache-Control', 'no-store');
  }
  res.status(status).json({ ok: false, error });
  return false;
}

/**
 * Full-spectrum WAF / API Firewall middleware for Vercel serverless endpoints.
 */
export function applyApiSecurity(req, res) {
  if (typeof res?.setHeader === 'function') {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('X-DNS-Prefetch-Control', 'off');
    res.setHeader('X-Download-Options', 'noopen');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
    res.setHeader('Strict-Transport-Security', 'max-age=63072000; includeSubDomains; preload');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
    res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
  }

  const method = String(req?.method || 'GET').toUpperCase();
  if (BLOCKED_METHODS.has(method)) {
    return rejectBlocked(res, 405, 'Method not allowed');
  }

  const contentLength = Number(req?.headers?.['content-length'] || 0);
  if (Number.isFinite(contentLength) && contentLength > MAX_FIREWALL_BODY_BYTES) {
    return rejectBlocked(res, 413, 'Payload too large');
  }

  const origin = req?.headers?.origin || '';
  if (origin) {
    if (!isAllowedOrigin(origin)) {
      return rejectBlocked(res, 403, 'Forbidden origin');
    }
    if (typeof res?.setHeader === 'function') {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      res.setHeader('Vary', 'Origin');
    }
  }

  if (method === 'OPTIONS') {
    res.status(204).end();
    return false;
  }

  const rawUrl = String(req?.url || '');
  if (rawUrl.length > MAX_URL_LENGTH || SUSPICIOUS_URL_RE.test(rawUrl)) {
    return rejectBlocked(res, 400, 'Blocked malformed request');
  }

  return true;
}
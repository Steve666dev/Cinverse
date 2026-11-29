const ALLOWED_ORIGINS = new Set([
  'https://cinverse-six.vercel.app',
  'http://localhost:5173',
  'http://localhost:4173',
  'http://localhost:3000',
  'http://127.0.0.1:5173'
]);

const SUSPICIOUS_URL_RE = /(\.\.|%2e%2e|<script|%3cscript|\0|%00|javascript:|vbscript:)/i;
const MAX_URL_LENGTH = 2048;

function isAllowedOrigin(origin) {
  if (!origin) return true; // Same-origin / server-to-server / test calls
  if (ALLOWED_ORIGINS.has(origin)) return true;
  if (/^https:\/\/cinverse-[a-z0-9-]+\.vercel\.app$/i.test(origin)) return true;
  const vercelUrl = (process.env.VERCEL_URL || '').trim();
  if (vercelUrl && origin === `https://${vercelUrl}`) return true;
  return false;
}

/**
 * Lightweight WAF / API Firewall middleware for Vercel serverless endpoints.
 * Sets strict security headers, enforces origin allowlist, and blocks malformed/injection URLs.
 */
export function applyApiSecurity(req, res) {
  if (typeof res?.setHeader === 'function') {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
  }

  const origin = req?.headers?.origin || '';
  if (origin) {
    if (!isAllowedOrigin(origin)) {
      res.status(403).json({ ok: false, error: 'Forbidden origin' });
      return false;
    }
    if (typeof res?.setHeader === 'function') {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    }
  }

  const rawUrl = String(req?.url || '');
  if (rawUrl.length > MAX_URL_LENGTH || SUSPICIOUS_URL_RE.test(rawUrl)) {
    res.status(400).json({ ok: false, error: 'Blocked malformed request' });
    return false;
  }

  return true;
}
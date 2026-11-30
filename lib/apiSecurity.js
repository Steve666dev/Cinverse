const ALLOWED_ORIGINS = new Set([
  'https://cinverse-six.vercel.app',
  'http://localhost:5173',
  'http://localhost:4173',
  'http://localhost:3000',
  'http://127.0.0.1:5173'
]);

const SUSPICIOUS_URL_RE = /(\.\.|%2e%2e|<script|%3cscript|\0|%00|javascript:|vbscript:|etc\/passwd|union\s+select|select\s+.*\s+from|\$\{jndi:|__proto__|constructor\[|prototype\[)/i;
const SCANNER_UA_RE = /(sqlmap|nikto|nmap|masscan|zgrab|dirbuster|gobuster|acunetix|nessus|wpscan|nuclei|havij|hydra|wfuzz|ffuf)/i;
const BLOCKED_METHODS = new Set(['TRACE', 'TRACK', 'CONNECT']);
const FORBIDDEN_QUERY_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_URL_LENGTH = 2048;
const MAX_HEADER_LENGTH = 1024;
const MAX_QUERY_PARAMS = 25;
const MAX_FIREWALL_BODY_BYTES = 32768;

function isAllowedOrigin(origin) {
  if (!origin) return true;
  if (ALLOWED_ORIGINS.has(origin)) return true;
  if (/^https:\/\/cinverse-[a-z0-9-]+\.vercel\.app$/i.test(origin)) return true;
  const vercelUrl = (process.env.VERCEL_URL || '').trim();
  if (vercelUrl && origin === 'https://' + vercelUrl) return true;
  return false;
}

function multiDecode(input) {
  let current = input;
  for (let i = 0; i < 2; i++) {
    try {
      const next = decodeURIComponent(current);
      if (next === current) break;
      current = next;
    } catch {
      break;
    }
  }
  return current;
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
  if (typeof res?.removeHeader === 'function') {
    res.removeHeader('X-Powered-By');
  }
  if (typeof res?.setHeader === 'function') {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('X-DNS-Prefetch-Control', 'off');
    res.setHeader('X-Download-Options', 'noopen');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
    res.setHeader('Strict-Transport-Security', 'max-age=63072000; includeSubDomains; preload');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
    res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
  }

  const headers = req?.headers || {};
  const method = String(req?.method || 'GET').toUpperCase();
  if (BLOCKED_METHODS.has(method)) {
    return rejectBlocked(res, 405, 'Method not allowed');
  }

  // Block known automated vulnerability scanners
  const ua = String(headers['user-agent'] || '');
  if (ua && SCANNER_UA_RE.test(ua)) {
    return rejectBlocked(res, 403, 'Automated scanner blocked');
  }

  // Reject HTTP request smuggling attempts (TE + CL conflict)
  if (headers['transfer-encoding'] && headers['content-length']) {
    return rejectBlocked(res, 400, 'Conflicting framing headers');
  }

  // Cap payload size
  const contentLength = Number(headers['content-length'] || 0);
  if (Number.isFinite(contentLength) && contentLength > MAX_FIREWALL_BODY_BYTES) {
    return rejectBlocked(res, 413, 'Payload too large');
  }

  // Strict origin allowlist & header length sanity
  const origin = String(headers.origin || '');
  const referer = String(headers.referer || '');
  if (origin.length > MAX_HEADER_LENGTH || referer.length > MAX_HEADER_LENGTH) {
    return rejectBlocked(res, 400, 'Header too large');
  }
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

  // Deep URL + decoded inspection
  const rawUrl = String(req?.url || '');
  const decodedUrl = multiDecode(rawUrl);
  if (
    rawUrl.length > MAX_URL_LENGTH ||
    SUSPICIOUS_URL_RE.test(rawUrl) ||
    SUSPICIOUS_URL_RE.test(decodedUrl)
  ) {
    return rejectBlocked(res, 400, 'Blocked malformed request');
  }

  // Prototype pollution & parameter flood protection
  const query = req?.query;
  if (query && typeof query === 'object') {
    const keys = Object.keys(query);
    if (keys.length > MAX_QUERY_PARAMS) {
      return rejectBlocked(res, 400, 'Too many query parameters');
    }
    for (const key of keys) {
      if (FORBIDDEN_QUERY_KEYS.has(key)) {
        return rejectBlocked(res, 400, 'Invalid query parameter');
      }
      const val = Array.isArray(query[key]) ? query[key].join(',') : String(query[key] ?? '');
      if (SUSPICIOUS_URL_RE.test(val) || SUSPICIOUS_URL_RE.test(multiDecode(val))) {
        return rejectBlocked(res, 400, 'Blocked suspicious parameter');
      }
    }
  }

  return true;
}
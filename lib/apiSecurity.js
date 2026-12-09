const DEFAULT_ALLOWED_ORIGINS = new Set([
  'https://cinverse-six.vercel.app',
  'http://localhost:5173',
  'http://localhost:4173',
  'http://localhost:3000',
  'http://127.0.0.1:5173'
]);

const SUSPICIOUS_PATH_RE = /(\.\.|%2e%2e|\0|%00|etc\/passwd|<script|%3cscript|javascript:|vbscript:|\$\{jndi:)/i;
const SCANNER_UA_RE = /(sqlmap|nikto|nmap|masscan|zgrab|dirbuster|gobuster|acunetix|nessus|wpscan|nuclei|havij|hydra|wfuzz|ffuf)/i;
const BLOCKED_METHODS = new Set(['TRACE', 'TRACK', 'CONNECT']);
const FORBIDDEN_QUERY_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_URL_LENGTH = 2048;
const MAX_HEADER_LENGTH = 1024;
const MAX_QUERY_PARAMS = 25;
const MAX_FIREWALL_BODY_BYTES = 32768;

function normalizeOrigin(raw) {
  const trimmed = String(raw || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

function isAllowedOrigin(origin) {
  if (!origin) return true;
  const cleanOrigin = origin.trim().replace(/\/+$/, '');
  if (DEFAULT_ALLOWED_ORIGINS.has(cleanOrigin)) return true;

  const extraOrigins = String(process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map(normalizeOrigin)
    .filter(Boolean);
  if (extraOrigins.includes(cleanOrigin)) return true;

  const vercelUrl = normalizeOrigin(process.env.VERCEL_URL);
  if (vercelUrl && cleanOrigin === vercelUrl) return true;

  const vercelBranchUrl = normalizeOrigin(process.env.VERCEL_BRANCH_URL);
  if (vercelBranchUrl && cleanOrigin === vercelBranchUrl) return true;

  const vercelProdUrl = normalizeOrigin(process.env.VERCEL_PROJECT_PRODUCTION_URL);
  if (vercelProdUrl && cleanOrigin === vercelProdUrl) return true;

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
 * Traversal / null-byte checks run on the URL path only so legitimate movie titles
 * (e.g. "What If...?", "Ready or Not...") are never false-positived.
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

  const ua = String(headers['user-agent'] || '');
  if (ua && SCANNER_UA_RE.test(ua)) {
    return rejectBlocked(res, 403, 'Automated scanner blocked');
  }

  if (headers['transfer-encoding'] && headers['content-length']) {
    return rejectBlocked(res, 400, 'Conflicting framing headers');
  }

  const contentLength = Number(headers['content-length'] || 0);
  if (Number.isFinite(contentLength) && contentLength > MAX_FIREWALL_BODY_BYTES) {
    return rejectBlocked(res, 413, 'Payload too large');
  }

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

  // Length guard on full URL; path traversal & null-byte checks on URL PATH only
  const rawUrl = String(req?.url || '');
  if (rawUrl.length > MAX_URL_LENGTH) {
    return rejectBlocked(res, 400, 'Blocked malformed request');
  }
  const rawPath = rawUrl.split('?')[0] || '';
  const decodedPath = multiDecode(rawPath);
  if (SUSPICIOUS_PATH_RE.test(rawPath) || SUSPICIOUS_PATH_RE.test(decodedPath)) {
    return rejectBlocked(res, 400, 'Blocked malformed request');
  }

  // Prototype pollution & parameter flood protection (keys only — values are validated per endpoint)
  const query = req?.query;
  if (query && typeof query === 'object') {
    const keys = Object.getOwnPropertyNames(query);
    if (keys.length > MAX_QUERY_PARAMS) {
      return rejectBlocked(res, 400, 'Too many query parameters');
    }
    for (const key of keys) {
      if (FORBIDDEN_QUERY_KEYS.has(key)) {
        return rejectBlocked(res, 400, 'Invalid query parameter');
      }
    }
  }

  return true;
}
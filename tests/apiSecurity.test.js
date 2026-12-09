import { describe, it, expect, afterEach } from 'vitest';
import { applyApiSecurity } from '../lib/apiSecurity.js';

function createMockRes() {
  const headers = {};
  return {
    headers,
    statusCode: 200,
    body: null,
    ended: false,
    setHeader(k, v) { headers[k.toLowerCase()] = v; },
    removeHeader(k) { delete headers[k.toLowerCase()]; },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
    end() {
      this.ended = true;
      return this;
    }
  };
}

describe('WAF / API Security Firewall (lib/apiSecurity.js)', () => {
  const origAllowed = process.env.ALLOWED_ORIGINS;
  const origProdUrl = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  const origBranchUrl = process.env.VERCEL_BRANCH_URL;
  const origVercelUrl = process.env.VERCEL_URL;

  afterEach(() => {
    if (origAllowed === undefined) delete process.env.ALLOWED_ORIGINS;
    else process.env.ALLOWED_ORIGINS = origAllowed;
    if (origProdUrl === undefined) delete process.env.VERCEL_PROJECT_PRODUCTION_URL;
    else process.env.VERCEL_PROJECT_PRODUCTION_URL = origProdUrl;
    if (origBranchUrl === undefined) delete process.env.VERCEL_BRANCH_URL;
    else process.env.VERCEL_BRANCH_URL = origBranchUrl;
    if (origVercelUrl === undefined) delete process.env.VERCEL_URL;
    else process.env.VERCEL_URL = origVercelUrl;
  });

  it('allows trusted origins, env ALLOWED_ORIGINS, and VERCEL_PROJECT_PRODUCTION_URL with strict headers', () => {
    process.env.ALLOWED_ORIGINS = 'https://movies.example.com, https://cinverse.custom.dev/';
    process.env.VERCEL_PROJECT_PRODUCTION_URL = 'cinverse-prod.vercel.app';

    for (const origin of [
      'https://cinverse-six.vercel.app',
      'https://movies.example.com',
      'https://cinverse.custom.dev',
      'https://cinverse-prod.vercel.app'
    ]) {
      const res = createMockRes();
      const ok = applyApiSecurity({ method: 'GET', url: '/api/movies', headers: { origin }, query: {} }, res);
      expect(ok).toBe(true);
      expect(res.headers['access-control-allow-origin']).toBe(origin);
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['x-frame-options']).toBe('DENY');
      expect(res.headers['strict-transport-security']).toContain('max-age=63072000');
      expect(res.headers['content-security-policy']).toBe("default-src 'none'; frame-ancestors 'none'");
    }
  });

  it('blocks untrusted CORS origins and arbitrary cinverse-*.vercel.app subdomains with 403', () => {
    delete process.env.VERCEL_URL;
    delete process.env.VERCEL_BRANCH_URL;
    delete process.env.VERCEL_PROJECT_PRODUCTION_URL;
    process.env.VERCEL_BRANCH_URL = 'cinverse-git-feature-owner.vercel.app';

    for (const badOrigin of [
      'https://evil-attacker.example',
      'https://cinverse-attacker.vercel.app',
      'https://cinverse-spoof-123.vercel.app'
    ]) {
      const res = createMockRes();
      const ok = applyApiSecurity(
        { method: 'GET', url: '/api/movies', headers: { origin: badOrigin }, query: {} },
        res
      );
      expect(ok).toBe(false);
      expect(res.statusCode).toBe(403);
    }

    const allowedBranchRes = createMockRes();
    expect(
      applyApiSecurity(
        { method: 'GET', url: '/api/movies', headers: { origin: 'https://cinverse-git-feature-owner.vercel.app' }, query: {} },
        allowedBranchRes
      )
    ).toBe(true);
    expect(allowedBranchRes.headers['access-control-allow-origin']).toBe('https://cinverse-git-feature-owner.vercel.app');
  });

  it('allows legitimate movie titles containing ellipses, punctuation, or SQL-like words in query params', () => {
    const validRequests = [
      { url: '/api/trailer?title=What%20If...%3F', query: { title: 'What If...?' } },
      { url: '/api/trailer?title=Ready%20or%20Not...', query: { title: 'Ready or Not...' } },
      { url: '/api/trailer?title=Wait...%20What%3F', query: { title: 'Wait... What?' } },
      { url: '/api/omdb?t=Mr.%20%26%20Mrs.%20Smith', query: { t: 'Mr. & Mrs. Smith' } },
      { url: '/api/omdb?t=Select%20from%20the%20best', query: { t: 'Select from the best' } }
    ];
    for (const r of validRequests) {
      const res = createMockRes();
      const ok = applyApiSecurity({ method: 'GET', url: r.url, headers: {}, query: r.query }, res);
      expect(ok).toBe(true);
    }
  });

  it('blocks traversal, double-encoded traversal, null bytes, and script injection in URL PATH with 400', () => {
    const payloads = [
      '/api/x/../../etc/passwd',
      '/api/x/%252e%252e%252fetc/passwd',
      '/api/x/%00null',
      '/api/%3Cscript%3Ealert(1)%3C/script%3E'
    ];
    for (const url of payloads) {
      const res = createMockRes();
      const ok = applyApiSecurity({ method: 'GET', url, headers: {}, query: {} }, res);
      expect(ok).toBe(false);
      expect(res.statusCode).toBe(400);
      expect(res.headers['cache-control']).toBe('no-store');
    }
  });

  it('blocks automated vulnerability scanners, TRACE methods, and prototype pollution', () => {
    const r1 = createMockRes();
    expect(applyApiSecurity({ method: 'GET', url: '/api/movies', headers: { 'user-agent': 'sqlmap/1.7' } }, r1)).toBe(false);
    expect(r1.statusCode).toBe(403);

    const r2 = createMockRes();
    expect(applyApiSecurity({ method: 'TRACE', url: '/api/movies', headers: {} }, r2)).toBe(false);
    expect(r2.statusCode).toBe(405);

    const r3 = createMockRes();
    expect(applyApiSecurity({ method: 'GET', url: '/api/movies', headers: {}, query: { ['__proto__']: 'polluted' } }, r3)).toBe(false);
    expect(r3.statusCode).toBe(400);
  });

  it('blocks HTTP smuggling headers and oversized payloads', () => {
    const r1 = createMockRes();
    expect(
      applyApiSecurity(
        { method: 'POST', url: '/api/feedback', headers: { 'transfer-encoding': 'chunked', 'content-length': '120' } },
        r1
      )
    ).toBe(false);
    expect(r1.statusCode).toBe(400);

    const r2 = createMockRes();
    expect(
      applyApiSecurity({ method: 'POST', url: '/api/feedback', headers: { 'content-length': '99999' } }, r2)
    ).toBe(false);
    expect(r2.statusCode).toBe(413);
  });
});
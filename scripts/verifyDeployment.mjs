import net from 'node:net';
import tls from 'node:tls';

const args = process.argv.slice(2);
const allowFallback = args.includes('--allow-fallback');
const rawBase = args.find((a) => !a.startsWith('--')) || 'https://cinverse-six.vercel.app';
const baseUrl = rawBase.replace(/\/+$/, '');

const results = [];

function record(name, status, detail) {
  results.push({ name, status, detail });
}

async function fetchTimeout(url, options = {}, timeoutMs = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function rawHttpStatus(targetBase, rawPath, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    const u = new URL(targetBase);
    const isHttps = u.protocol === 'https:';
    const port = u.port ? Number(u.port) : isHttps ? 443 : 80;
    const reqPayload =
      `GET ${rawPath} HTTP/1.1\r\n` +
      `Host: ${u.host}\r\n` +
      `User-Agent: cinverse-verify/1.0\r\n` +
      `Connection: close\r\n\r\n`;

    const socket = isHttps
      ? tls.connect({ host: u.hostname, port, servername: u.hostname })
      : net.connect({ host: u.hostname, port });

    let buf = '';
    let settled = false;
    const done = (err, val) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.destroy();
      if (err) reject(err);
      else resolve(val);
    };

    const timer = setTimeout(() => done(new Error('Raw socket request timed out')), timeoutMs);

    socket.on(isHttps ? 'secureConnect' : 'connect', () => {
      socket.write(reqPayload);
    });

    socket.on('data', (chunk) => {
      buf += chunk.toString('utf8');
      const nl = buf.indexOf('\r\n');
      if (nl !== -1) {
        const statusLine = buf.slice(0, nl);
        const match = statusLine.match(/^HTTP\/\d(?:\.\d)?\s+(\d{3})/);
        if (match) done(null, Number(match[1]));
        else done(new Error(`Unexpected status line: ${statusLine}`));
      }
    });

    socket.on('error', (err) => done(err));
    socket.on('end', () => done(new Error('Connection closed before HTTP status line')));
  });
}

function extractTmdbPosterW185(movies) {
  for (const m of movies || []) {
    const candidates = [m?.posterUrl, m?.poster, m?.poster_path, m?.img, m?.discArtUrl].filter(Boolean);
    for (const c of candidates) {
      const s = String(c);
      const tmdbMatch = s.match(/https?:\/\/image\.tmdb\.org\/t\/p\/[^/]+(\/[^?&#\s]+)/i);
      if (tmdbMatch) return `https://image.tmdb.org/t/p/w185${tmdbMatch[1]}`;
      if (s.startsWith('/') && /\.(jpg|jpeg|png|webp)$/i.test(s)) {
        return `https://image.tmdb.org/t/p/w185${s}`;
      }
    }
  }
  return null;
}

async function run() {
  let jsAsset = null;
  let cssAsset = null;
  let samplePosterUrl = null;

  // 1. GET / — HTML, root mount, asset references, and security headers
  try {
    const res = await fetchTimeout(`${baseUrl}/`);
    const ct = res.headers.get('content-type') || '';
    const html = await res.text();
    const hasRoot = /<div\s+id=["']root["']/.test(html);
    const jsMatch = html.match(/(?:src|href)=["'](\/assets\/[^"']+\.js)["']/);
    const cssMatch = html.match(/href=["'](\/assets\/[^"']+\.css)["']/);
    jsAsset = jsMatch ? jsMatch[1] : null;
    cssAsset = cssMatch ? cssMatch[1] : null;

    const reqHeaders = [
      ['content-security-policy', (v) => Boolean(v)],
      ['strict-transport-security', (v) => Boolean(v)],
      ['x-content-type-options', (v) => (v || '').toLowerCase().includes('nosniff')],
      ['x-frame-options', (v) => Boolean(v)],
      ['referrer-policy', (v) => Boolean(v)],
      ['permissions-policy', (v) => Boolean(v)],
    ];
    const missingHeaders = reqHeaders.filter(([h, fn]) => !fn(res.headers.get(h))).map(([h]) => h);

    const issues = [];
    if (res.status !== 200) issues.push(`HTTP ${res.status}`);
    if (!ct.includes('text/html')) issues.push(`content-type=${ct}`);
    if (!hasRoot) issues.push('missing <div id="root">');
    if (!jsAsset) issues.push('missing /assets/*.js ref');
    if (!cssAsset) issues.push('missing /assets/*.css ref');
    if (missingHeaders.length) issues.push(`missing headers: ${missingHeaders.join(', ')}`);

    record('GET / (HTML + headers)', issues.length ? 'FAIL' : 'PASS', issues.length ? issues.join('; ') : `200 text/html, js=${jsAsset}, css=${cssAsset}`);
  } catch (err) {
    record('GET / (HTML + headers)', 'FAIL', String(err.message || err));
  }

  // 2. JS & CSS asset MIME + CSS minification check
  if (jsAsset) {
    try {
      const res = await fetchTimeout(`${baseUrl}${jsAsset}`);
      const ct = res.headers.get('content-type') || '';
      const ok = res.status === 200 && /javascript/i.test(ct);
      record('JS asset MIME', ok ? 'PASS' : 'FAIL', `HTTP ${res.status}, content-type=${ct}`);
    } catch (err) {
      record('JS asset MIME', 'FAIL', String(err.message || err));
    }
  } else {
    record('JS asset MIME', 'FAIL', 'No JS asset discovered in index.html');
  }

  if (cssAsset) {
    try {
      const res = await fetchTimeout(`${baseUrl}${cssAsset}`);
      const ct = res.headers.get('content-type') || '';
      const css = await res.text();
      const hasSourceComment = /\/\*[^!]/.test(css);
      const ok = res.status === 200 && ct.includes('text/css') && !hasSourceComment;
      record('CSS asset MIME + minified', ok ? 'PASS' : 'FAIL', `HTTP ${res.status}, ct=${ct}, comments=${hasSourceComment}`);
    } catch (err) {
      record('CSS asset MIME + minified', 'FAIL', String(err.message || err));
    }
  } else {
    record('CSS asset MIME + minified', 'FAIL', 'No CSS asset discovered in index.html');
  }

  // 3. Expected 404 paths
  for (const path of ['/assets/does-not-exist-123.css', '/src/index.css', '/package.json', '/vercel.json']) {
    try {
      const res = await fetchTimeout(`${baseUrl}${path}`);
      record(`404 ${path}`, res.status === 404 ? 'PASS' : 'FAIL', `HTTP ${res.status}`);
    } catch (err) {
      record(`404 ${path}`, 'FAIL', String(err.message || err));
    }
  }

  // 4. /api/movies
  try {
    const res = await fetchTimeout(`${baseUrl}/api/movies`);
    const data = await res.json().catch(() => null);
    const movies = Array.isArray(data?.movies) ? data.movies : [];
    const fallback = Boolean(data?.fallback ?? data?.meta?.fallback);
    samplePosterUrl = extractTmdbPosterW185(movies);

    const issues = [];
    if (res.status !== 200) issues.push(`HTTP ${res.status}`);
    if (data?.ok !== true) issues.push(`ok=${String(data?.ok)}`);
    if (movies.length === 0) issues.push('movies.length=0');
    if (fallback && !allowFallback) issues.push('fallback=true (pass --allow-fallback to permit)');

    record('GET /api/movies', issues.length ? 'FAIL' : 'PASS', issues.length ? issues.join('; ') : `200, movies=${movies.length}, fallback=${fallback}`);
  } catch (err) {
    record('GET /api/movies', 'FAIL', String(err.message || err));
  }

  // 5. /api/trailer
  try {
    const res = await fetchTimeout(`${baseUrl}/api/trailer?title=What%20If...%3F`);
    const data = await res.json().catch(() => null);
    const videoId = data?.videoId ?? null;
    if (res.status === 200 && data?.ok === true) {
      record('GET /api/trailer', videoId ? 'PASS' : 'WARN', `200, ok=true, videoId=${String(videoId)}`);
    } else {
      record('GET /api/trailer', 'FAIL', `HTTP ${res.status}, ok=${String(data?.ok)}, videoId=${String(videoId)}`);
    }
  } catch (err) {
    record('GET /api/trailer', 'FAIL', String(err.message || err));
  }

  // 6. /api/imdb-rating
  try {
    const res = await fetchTimeout(`${baseUrl}/api/imdb-rating?id=tt1375666`);
    const data = await res.json().catch(() => null);
    const rawRating = data?.rating ?? data?.imdbRating;
    const numRating = typeof rawRating === 'number' ? rawRating : Number(rawRating);
    const validRating = Number.isFinite(numRating) && numRating >= 1 && numRating <= 10;
    const fallback = Boolean(data?.fallback ?? data?.fromFallback ?? false);
    const ok = res.status === 200 && data?.ok === true && validRating;
    record('GET /api/imdb-rating', ok ? 'PASS' : 'FAIL', `HTTP ${res.status}, ok=${String(data?.ok)}, rating=${String(rawRating)}, fallback=${fallback}`);
  } catch (err) {
    record('GET /api/imdb-rating', 'FAIL', String(err.message || err));
  }

  // 7. /api/tmdb genres + bad_param 400
  try {
    const res = await fetchTimeout(`${baseUrl}/api/tmdb/genre/movie/list`);
    const data = await res.json().catch(() => null);
    const count = Array.isArray(data?.genres) ? data.genres.length : 0;
    record('GET /api/tmdb genres', res.status === 200 && count > 0 ? 'PASS' : 'FAIL', `HTTP ${res.status}, genres=${count}`);
  } catch (err) {
    record('GET /api/tmdb genres', 'FAIL', String(err.message || err));
  }

  try {
    const res = await fetchTimeout(`${baseUrl}/api/tmdb/discover/movie?bad_param=1`);
    record('GET /api/tmdb bad_param', res.status === 400 ? 'PASS' : 'FAIL', `HTTP ${res.status}`);
  } catch (err) {
    record('GET /api/tmdb bad_param', 'FAIL', String(err.message || err));
  }

  // 8. /api/poster-proxy (real TMDB poster + SSRF 403)
  if (!samplePosterUrl) {
    try {
      const discRes = await fetchTimeout(`${baseUrl}/api/tmdb/discover/movie?sort_by=popularity.desc&page=1`);
      const disc = await discRes.json().catch(() => null);
      samplePosterUrl = extractTmdbPosterW185(disc?.results || []);
    } catch {
      // handled below
    }
  }

  if (samplePosterUrl) {
    try {
      const res = await fetchTimeout(`${baseUrl}/api/poster-proxy?url=${encodeURIComponent(samplePosterUrl)}`);
      const ct = res.headers.get('content-type') || '';
      const ok = res.status === 200 && ct.startsWith('image/');
      record('GET /api/poster-proxy (valid)', ok ? 'PASS' : 'FAIL', `HTTP ${res.status}, ct=${ct}`);
    } catch (err) {
      record('GET /api/poster-proxy (valid)', 'FAIL', String(err.message || err));
    }
  } else {
    record('GET /api/poster-proxy (valid)', 'FAIL', 'Could not extract a TMDB poster URL from /api/movies or discover');
  }

  try {
    const res = await fetchTimeout(`${baseUrl}/api/poster-proxy?url=${encodeURIComponent('https://evil.example/a.jpg')}`);
    record('GET /api/poster-proxy (SSRF)', res.status === 403 ? 'PASS' : 'FAIL', `HTTP ${res.status}`);
  } catch (err) {
    record('GET /api/poster-proxy (SSRF)', 'FAIL', String(err.message || err));
  }

  // 9. POST /api/feedback (invalid email 400 + valid 200 or 503 unconfigured)
  try {
    const res = await fetchTimeout(`${baseUrl}/api/feedback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'not-an-email', subject: 'Smoke Test', description: 'Validation check' }),
    });
    record('POST /api/feedback (invalid)', res.status === 400 ? 'PASS' : 'FAIL', `HTTP ${res.status}`);
  } catch (err) {
    record('POST /api/feedback (invalid)', 'FAIL', String(err.message || err));
  }

  try {
    const res = await fetchTimeout(`${baseUrl}/api/feedback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'smoke-verify@example.com', subject: 'Smoke Test', description: 'Automated live deployment verification check.' }),
    });
    const data = await res.json().catch(() => null);
    if (res.status === 200 && data?.ok === true && data?.id) {
      record('POST /api/feedback (valid)', 'PASS', `200, ok=true, id=${data.id}`);
    } else if (res.status === 503) {
      record('POST /api/feedback (valid)', 'WARN', 'HTTP 503 — feedback storage not configured');
    } else {
      record('POST /api/feedback (valid)', 'FAIL', `HTTP ${res.status}, body=${JSON.stringify(data)}`);
    }
  } catch (err) {
    record('POST /api/feedback (valid)', 'FAIL', String(err.message || err));
  }

  // 10. Raw socket path traversal (unnormalized /../)
  try {
    const status = await rawHttpStatus(baseUrl, '/api/tmdb/../../etc/passwd');
    const ok = status === 400 || status === 404;
    record('Raw WAF traversal (/../)', ok ? 'PASS' : 'FAIL', `HTTP ${status} (must be 400/404, never 200)`);
  } catch (err) {
    record('Raw WAF traversal (/../)', 'FAIL', String(err.message || err));
  }

  console.log(`\n=== LIVE DEPLOYMENT VERIFICATION (${baseUrl}) ===\n`);
  for (const r of results) {
    console.log(`  [${r.status.padEnd(4)}] ${r.name.padEnd(32)} | ${r.detail}`);
  }

  const fails = results.filter((r) => r.status === 'FAIL').length;
  const warns = results.filter((r) => r.status === 'WARN').length;
  console.log(`\nSummary: ${results.length - fails - warns} passed, ${warns} warning(s), ${fails} failed.\n`);
  process.exit(fails > 0 ? 1 : 0);
}

run();
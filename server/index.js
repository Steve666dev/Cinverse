import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import os from 'node:os';
import zlib from 'node:zlib';
import { fileURLToPath } from 'url';
import cron from 'node-cron';
import {
  parseYMD,
  formatYMD,
  toDayNumber
} from './verifyMovie.js';
import {
  fetchLiveMoviesFromTmdbAndOmdb,
  filterSnapshotMovies,
  loadLatestSnapshotMovies,
  getIndiaToday
} from '../lib/moviesPipeline.js';
import {
  cloudflareHeadersMiddleware,
  botSafeguardMiddleware,
  createRateLimiter,
  sanitizeInput
} from './cloudflareSecurity.js';
import { CircuitBreaker, fetchWithFullJitterRetry } from './circuitBreaker.js';
import { enrichMoviesWithLiveImdb, fetchLiveImdbRating, fetchBatchLiveImdbRatings } from './imdbLiveService.js';
import { resolveTmdbTrailerId } from '../lib/trailer.js';
import { validateFeedbackPayload, deliverFeedback } from '../lib/feedback.js';
import { getTmdbApiKey, getOmdbApiKey } from '../lib/serverKeys.js';
import tmdbProxyHandler from '../api/tmdb.js';
import omdbProxyHandler from '../api/omdb.js';
import ticketLinksHandler from '../api/ticket-links.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const CACHE_DIR = path.join(ROOT_DIR, 'public', 'data', 'cache');

// Ensure single cache directory exists
if (!fs.existsSync(CACHE_DIR)) {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
}

// Load server environment variables
dotenv.config({ path: path.join(__dirname, '.env') });
dotenv.config();

const app = express();
const PORT = process.env.PORT || 3001;
const TMDB_KEY = getTmdbApiKey();
const OMDB_KEY = getOmdbApiKey();

// ── Cloudflare Edge Safeguards ──
app.disable('x-powered-by');
app.set('trust proxy', 1);

// 1. Cloudflare Security Headers & Provenance + HSTS + Server-Timing + JSON Gzip Compression
app.use(cloudflareHeadersMiddleware);
app.use((req, res, next) => {
  const startedAt = Date.now();
  const isHttps = req.secure || String(req.headers['x-forwarded-proto'] || '').toLowerCase() === 'https';
  if (isHttps) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
  }

  const origWriteHead = res.writeHead.bind(res);
  res.writeHead = (statusCode, statusMessage, headers) => {
    if (!res.headersSent && !res.getHeader('Server-Timing')) {
      res.setHeader('Server-Timing', `total;dur=${Date.now() - startedAt}`);
    }
    return origWriteHead(statusCode, statusMessage, headers);
  };

  const acceptEnc = String(req.headers['accept-encoding'] || '');
  if (/\bgzip\b/i.test(acceptEnc)) {
    const origJson = res.json.bind(res);
    res.json = (body) => {
      if (res.headersSent || res.getHeader('Content-Encoding')) {
        return origJson(body);
      }
      try {
        const serialized = JSON.stringify(body);
        if (serialized && serialized.length >= 1024) {
          const gz = zlib.gzipSync(Buffer.from(serialized, 'utf8'));
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader('Content-Encoding', 'gzip');
          res.setHeader('Vary', 'Accept-Encoding');
          res.setHeader('Content-Length', String(gz.length));
          return res.end(gz);
        }
      } catch {
        // Fall back to standard JSON serialization
      }
      return origJson(body);
    };
  }

  next();
});

// 2. Malicious Bot & Scanner Safeguard
app.use(botSafeguardMiddleware);

// 3. Cloudflare Rate Limiter: 600/min for cached TMDB/OMDb proxies, 120/min for all other /api routes
const generalLimiter = createRateLimiter({
  name: 'api-general',
  max: 120,
  windowMs: 60 * 1000,
  message: 'API rate limit exceeded. Protected by Cloudflare Safeguard.'
});
const proxyLimiter = createRateLimiter({
  name: 'api-proxy',
  max: 600,
  windowMs: 60 * 1000,
  message: 'Upstream proxy rate limit exceeded. Please try again shortly.'
});
app.use('/api/', (req, res, next) => {
  if (/^\/api\/(tmdb|omdb)(\/|\?|$)/.test(req.originalUrl || '')) {
    return proxyLimiter(req, res, next);
  }
  return generalLimiter(req, res, next);
});

// Dedicated Rate Limiter for compute-heavy /api/movies endpoint (60 req/min)
const moviesLimiter = createRateLimiter({
  name: 'api-movies',
  max: 60,
  windowMs: 60 * 1000,
  message: 'Movies catalog rate limit exceeded. Protected by Cloudflare Safeguard.'
});

// 4. Stricter Rate Limiter for heavy trailer resolving (30 req/min)
const trailerLimiter = createRateLimiter({
  name: 'api-trailer',
  max: 30,
  windowMs: 60 * 1000,
  message: 'Trailer search rate limit exceeded. Protected by Cloudflare Safeguard.'
});

const imdbRatingLimiter = createRateLimiter({
  name: 'api-imdb-rating',
  max: 60,
  windowMs: 60 * 1000,
  message: 'IMDb rating lookup limit exceeded. Protected by Cloudflare Safeguard.'
});

// 5. Hardened CORS & Request Limits (explicit allowlist from ALLOWED_ORIGINS)
const devAllowedOrigins = process.env.NODE_ENV !== 'production'
  ? ['http://localhost:5173', 'http://localhost:4173', 'http://localhost:3000', 'http://127.0.0.1:5173']
  : [];
const allowedOrigins = new Set([
  ...devAllowedOrigins,
  ...(process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean)
]);
app.use(cors({
  origin(origin, cb) {
    if (!origin) return cb(null, false);
    return cb(null, allowedOrigins.has(origin));
  },
  methods: ['GET', 'POST', 'HEAD', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'Accept']
}));
app.use(express.json({ limit: '10kb' }));

// In-memory cache for resolved YouTube trailer IDs
const trailerCache = new Map();

// Google Cloud Architecture: Production Circuit Breaker for Upstream Resilience (Questions 4, 7, 10)
const tmdbCircuitBreaker = new CircuitBreaker({
  name: 'TMDB_Pipeline',
  failureThreshold: 5,
  resetTimeoutMs: 30000
});

/**
 * Fetch with timeout, exponential backoff, and Full Jitter (Google Cloud Best Practice)
 */
async function fetchWithRetry(url, options = {}, retries = 3, backoffMs = 500) {
  return fetchWithFullJitterRetry(url, options, retries, backoffMs);
}

/**
 * Resolve official trailer YouTube key strictly via TMDB Videos API
 */
async function fetchYoutubeTrailerId(title, year, tmdbId, imdbId) {
  if (!title && !tmdbId && !imdbId) return null;
  const cacheKey = tmdbId
    ? `tmdb_${tmdbId}`
    : (imdbId ? `imdb_${imdbId}` : `${String(title || '').toLowerCase().trim()}_${year || ''}`);
  if (trailerCache.has(cacheKey)) {
    return trailerCache.get(cacheKey);
  }

  const key = await resolveTmdbTrailerId({ title, year, tmdbId, imdbId, tmdbKey: TMDB_KEY });
  if (key) {
    trailerCache.set(cacheKey, key);
  }
  return key || null;
}

/**
 * Core dynamic pipeline delegating to shared lib/moviesPipeline.js (zero drift with Vercel handler)
 */
export async function runMoviePipeline(todayStr, region = 'IN') {
  if (tmdbCircuitBreaker.isOpen()) {
    throw new Error('Circuit Breaker is OPEN: Upstream TMDB provider is experiencing degradation. Fast-failing to cache.');
  }
  if (!parseYMD(todayStr)) {
    throw new Error(`Invalid today date string: ${todayStr}`);
  }
  if (!TMDB_KEY) {
    throw new Error('TMDB_KEY environment variable is missing.');
  }

  const { movies: finalOrdered, candidateDebugEntries, fromDateStr, toDateStr } =
    await fetchLiveMoviesFromTmdbAndOmdb(todayStr, region, TMDB_KEY, OMDB_KEY, { includeDebug: true });

  // Enrich with authentic live IMDb ratings and vote counts without writing status labels
  try {
    await enrichMoviesWithLiveImdb(finalOrdered);
  } catch (err) {
    console.warn('[IMDb Live Service] Pipeline enrichment error:', err.message);
  }

  const cleanMovies = filterSnapshotMovies(finalOrdered, todayStr);

  const payload = {
    ok: true,
    today: todayStr,
    window: {
      from: fromDateStr,
      to: toDateStr,
      daysBack: 20,
      daysForward: 45
    },
    count: cleanMovies.length,
    movies: cleanMovies,
    meta: {
      source: 'TMDB + OMDb',
      fetchedAt: new Date().toISOString(),
      candidates: candidateDebugEntries.length,
      passed: cleanMovies.length,
      rejected: candidateDebugEntries.length - cleanMovies.length
    }
  };

  // Cache snapshot cleanly to single public/data/cache location (without baked labels)
  const cacheFilePath = path.join(CACHE_DIR, `${todayStr}_${region}_TMDB.json`);
  try {
    fs.writeFileSync(cacheFilePath, JSON.stringify(payload, null, 2), 'utf8');
  } catch (err) {
    console.warn('[Cache] Could not write cache file:', err.message);
  }

  tmdbCircuitBreaker.recordSuccess();
  return { payload, candidateDebugEntries };
}

/**
 * GET /api/movies?today=YYYY-MM-DD&debug=1
 */
app.get('/api/movies', moviesLimiter, async (req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  const isDebug = req.query.debug === '1';
  const region = 'IN';

  const rawToday = req.query.today;
  if (rawToday !== undefined) {
    const trimmed = typeof rawToday === 'string' ? rawToday.trim() : '';
    if (!trimmed || !parseYMD(trimmed)) {
      return res.status(400).json({ ok: false, error: 'Invalid today parameter. Expected YYYY-MM-DD.' });
    }
  }

  // Always resolve relative to Asia/Kolkata calendar date unless explicit valid ?today= passed
  const serverTodayStr = getIndiaToday().iso;
  const serverYMD = parseYMD(serverTodayStr);
  const requestedRaw = rawToday ? sanitizeInput(rawToday, 10) : '';
  const parsedRequested = parseYMD(requestedRaw);
  const todayStr = parsedRequested ? formatYMD(parsedRequested) : serverTodayStr;

  const clientYMD = parseYMD(todayStr);
  const clockSkewDays = toDayNumber(clientYMD.y, clientYMD.m, clientYMD.d) - toDayNumber(serverYMD.y, serverYMD.m, serverYMD.d);

  const cacheFilePath = path.join(CACHE_DIR, `${todayStr}_${region}_TMDB.json`);
  let cachedPayload = null;

  if (fs.existsSync(cacheFilePath)) {
    try {
      const data = JSON.parse(fs.readFileSync(cacheFilePath, 'utf8'));
      if (data && data.today === todayStr && Array.isArray(data.movies)) {
        cachedPayload = data;
      }
    } catch (err) {
      console.warn('[Cache] Error reading cache file:', err.message);
    }
  }

  const SIX_HOURS_MS = 6 * 60 * 60 * 1000;
  let cacheIsFresh = false;
  if (cachedPayload?.meta?.fetchedAt) {
    const fetchedMs = new Date(cachedPayload.meta.fetchedAt).getTime();
    if (!Number.isNaN(fetchedMs) && (Date.now() - fetchedMs) < SIX_HOURS_MS) {
      cacheIsFresh = true;
    }
  }

  if (isDebug || !cachedPayload) {
    try {
      const { payload, candidateDebugEntries } = await runMoviePipeline(todayStr, region);
      payload.meta.clockSkewDays = clockSkewDays;
      if (isDebug) {
        return res.json({
          ...payload,
          debug: {
            totalCandidates: candidateDebugEntries.length,
            passedCount: payload.movies.length,
            rejectedCount: candidateDebugEntries.length - payload.movies.length,
            candidates: candidateDebugEntries
          }
        });
      }
      return res.json(payload);
    } catch (err) {
      console.error('[Pipeline Failed]', err.message);
      tmdbCircuitBreaker.recordFailure(err);

      const fallbackSnap = loadLatestSnapshotMovies(todayStr, region);
      if (fallbackSnap) {
        return res.json({
          ...fallbackSnap.data,
          ok: true,
          today: todayStr,
          region,
          fallback: true,
          movies: fallbackSnap.movies,
          meta: {
            ...(fallbackSnap.data.meta || {}),
            degraded: true,
            circuitBreakerTripped: tmdbCircuitBreaker.isOpen(),
            clockSkewDays
          }
        });
      }

      return res.status(502).json({
        ok: false,
        error: 'Theatrical movies unavailable'
      });
    }
  }

  if (!cacheIsFresh) {
    runMoviePipeline(todayStr, region).catch(e => console.warn('[Background Pipeline Error]', e.message));
  }

  try {
    await enrichMoviesWithLiveImdb(cachedPayload.movies);
  } catch (err) {
    console.warn('[IMDb Live Service] Cached payload enrichment error:', err.message);
  }

  cachedPayload.movies = filterSnapshotMovies(cachedPayload.movies, todayStr);
  cachedPayload.meta = { ...(cachedPayload.meta || {}), clockSkewDays };
  return res.json(cachedPayload);
});

// In-memory poster image cache for instant proxy delivery
const posterMemoryCache = new Map();

/**
 * Fast poster image proxy with in-memory caching:
 * GET /api/poster-proxy?url=https://image.tmdb.org/t/p/...
 */
app.get('/api/poster-proxy', async (req, res) => {
  const targetUrl = req.query.url;
  if (!targetUrl || typeof targetUrl !== 'string') {
    return res.status(400).send('URL required');
  }
  // Anti-SSRF: strictly allow HTTPS to image.tmdb.org without embedded credentials
  let parsedUrl;
  try {
    parsedUrl = new URL(targetUrl);
    if (
      parsedUrl.protocol !== 'https:' ||
      parsedUrl.hostname !== 'image.tmdb.org' ||
      parsedUrl.username ||
      parsedUrl.password
    ) {
      return res.status(403).send('Forbidden: only https://image.tmdb.org is permitted');
    }
  } catch {
    return res.status(400).send('Invalid URL');
  }

  // Check in-memory cache with LRU access refresh
  if (posterMemoryCache.has(targetUrl)) {
    const cached = posterMemoryCache.get(targetUrl);
    // Move accessed item to tail of Map (most recently used)
    posterMemoryCache.delete(targetUrl);
    posterMemoryCache.set(targetUrl, cached);

    res.setHeader('Content-Type', cached.contentType);
    res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
    res.setHeader('X-Proxy-Cache', 'HIT');
    return res.send(cached.buffer);
  }

  try {
    // Fetch upstream without following redirects
    const upstreamRes = await fetchWithRetry(targetUrl, { redirect: 'error' }, 3, 400);
    if (!upstreamRes.ok) {
      return res.status(upstreamRes.status).send('Upstream image error');
    }

    const contentType = (upstreamRes.headers.get('content-type') || '').toLowerCase();
    if (!contentType.startsWith('image/')) {
      return res.status(502).send('Upstream response is not an image');
    }

    const maxBytes = 2 * 1024 * 1024;
    const declaredLength = Number(upstreamRes.headers.get('content-length') || 0);
    if (declaredLength > maxBytes) {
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
        if (totalBytes > maxBytes) {
          await reader.cancel().catch(() => {});
          return res.status(413).send('Upstream image exceeds 2 MB limit');
        }
        chunks.push(Buffer.from(value));
      }
      buffer = Buffer.concat(chunks, totalBytes);
    } else {
      const arrayBuffer = await upstreamRes.arrayBuffer();
      buffer = Buffer.from(arrayBuffer);
      if (buffer.byteLength > maxBytes) {
        return res.status(413).send('Upstream image exceeds 2 MB limit');
      }
    }

    // LRU eviction: maintain maximum 150 items
    if (posterMemoryCache.size >= 150) {
      const oldestKey = posterMemoryCache.keys().next().value;
      if (oldestKey) posterMemoryCache.delete(oldestKey);
    }
    posterMemoryCache.set(targetUrl, { contentType, buffer });

    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
    res.setHeader('X-Proxy-Cache', 'MISS');
    return res.send(buffer);
  } catch {
    return res.status(502).send('Proxy error');
  }
});

/**
 * On-demand trailer resolver endpoint with Cloudflare rate limiting & input sanitization
 * GET /api/trailer?title=...&year=...
 */
app.get('/api/trailer', trailerLimiter, async (req, res) => {
  const { title, year, tmdbId, imdbId } = req.query;
  const cleanTitle = title && typeof title === 'string' ? sanitizeInput(title, 100) : '';
  const cleanYear = year ? sanitizeInput(String(year), 4).replace(/\D/g, '') : '';
  const cleanTmdbId = tmdbId ? sanitizeInput(String(tmdbId), 20).trim() : '';
  const cleanImdbId = imdbId ? sanitizeInput(String(imdbId), 20).trim() : '';

  if (cleanTmdbId && !/^\d{1,10}$/.test(cleanTmdbId)) {
    return res.status(400).json({ ok: false, error: 'Invalid tmdbId parameter' });
  }
  if (cleanImdbId && !/^tt\d{5,12}$/.test(cleanImdbId)) {
    return res.status(400).json({ ok: false, error: 'Invalid imdbId parameter' });
  }
  if (!cleanTitle && !cleanTmdbId && !cleanImdbId) {
    return res.status(400).json({ ok: false, error: 'Title, tmdbId, or imdbId parameter is required' });
  }

  try {
    const videoId = await fetchYoutubeTrailerId(cleanTitle, cleanYear, cleanTmdbId, cleanImdbId);
    return res.json({ ok: true, videoId: videoId || null });
  } catch (err) {
    console.error(`[Trailer Resolver Error]:`, err.message);
    return res.status(500).json({ ok: false, error: 'Failed to resolve trailer video' });
  }
});

/**
 * On-demand live IMDb rating & votes resolver endpoint
 * GET /api/imdb-rating?id=tt... or /api/imdb-rating?ids=tt1,tt2,tt3
 */
app.get('/api/imdb-rating', imdbRatingLimiter, async (req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  const { id, ids, fresh } = req.query;
  const forceLive = fresh === '1';

  // Batch lookup support
  if (ids && typeof ids === 'string') {
    const list = ids.split(',').map(s => sanitizeInput(s, 20).trim()).filter(s => /^tt\d{7,10}$/.test(s));
    if (list.length === 0) {
      return res.status(400).json({ ok: false, error: 'No valid IMDb IDs provided in ids parameter' });
    }
    const ratings = await fetchBatchLiveImdbRatings(list.slice(0, 30), { forceLive });
    return res.json({ ok: true, ratings });
  }

  if (!id || typeof id !== 'string') {
    return res.status(400).json({ ok: false, error: 'IMDb ID parameter is required' });
  }

  const cleanId = sanitizeInput(id, 20).trim();
  if (!/^tt\d{7,10}$/.test(cleanId)) {
    return res.status(400).json({ ok: false, error: 'Invalid IMDb ID format (expected tt1234567)' });
  }

  try {
    const data = await fetchLiveImdbRating(cleanId, { forceLive });
    if (!data) {
      return res.status(404).json({ ok: false, error: 'IMDb rating not found' });
    }
    return res.json({ ok: true, ...data });
  } catch (err) {
    console.error(`[IMDb Rating Resolver Error for "${cleanId}"]:`, err.message);
    return res.status(500).json({ ok: false, error: 'Failed to resolve IMDb rating' });
  }
});

/**
 * User feedback submission endpoint (validated, outside repo)
 * POST /api/feedback
 */
const feedbackLimiter = createRateLimiter({
  name: 'api-feedback',
  max: 5,
  windowMs: 60 * 1000,
  message: 'Too many feedback submissions. Please try again shortly.'
});

let feedbackWriteQueue = Promise.resolve();

function appendLocalFeedbackEntry(entry) {
  const feedbackFile = path.join(os.tmpdir(), 'cineverse_user_feedback.json');
  const next = feedbackWriteQueue.then(async () => {
    let list = [];
    try {
      const raw = await fs.promises.readFile(feedbackFile, 'utf8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) list = parsed;
    } catch (err) {
      if (err?.code !== 'ENOENT') {
        console.warn('[server/feedback] Re-initializing corrupt local feedback store:', err?.message || 'parse error');
      }
    }
    list.unshift(entry);
    await fs.promises.writeFile(feedbackFile, JSON.stringify(list.slice(0, 50), null, 2), 'utf8');
  });
  feedbackWriteQueue = next.catch((err) => {
    console.warn('[server/feedback] Queued feedback write failed:', err?.message || 'write error');
  });
  return next;
}

app.post('/api/feedback', feedbackLimiter, async (req, res) => {
  const validation = validateFeedbackPayload(req.body);
  if (!validation.ok) {
    return res.status(400).json({ ok: false, error: validation.error });
  }

  const delivery = await deliverFeedback(validation.entry);
  if (delivery.configured) {
    if (delivery.ok) {
      return res.json({ ok: true, id: validation.entry.id });
    }
    return res.status(delivery.status || 502).json({ ok: false, error: delivery.error || 'Could not save feedback' });
  }

  try {
    await appendLocalFeedbackEntry(validation.entry);
    return res.json({ ok: true, id: validation.entry.id });
  } catch (err) {
    console.error('[server/feedback] Local feedback fallback failed:', err?.message || 'write error');
    return res.status(500).json({ ok: false, error: 'Could not save feedback' });
  }
});

app.use('/api/tmdb', (req, res) => {
  const subPath = String(req.path || '').replace(/^\/+/, '').replace(/\/+$/, '');
  const query = subPath && !req.query?.path ? { ...req.query, path: subPath } : req.query;
  // Express 5 defines req.query as getter-only, so pass a shallow wrapper instead of mutating req.query
  const proxyReq = {
    method: req.method,
    headers: req.headers,
    query,
    url: req.originalUrl || req.url,
    originalUrl: req.originalUrl || req.url,
    socket: req.socket,
  };
  return tmdbProxyHandler(proxyReq, res);
});
app.get('/api/omdb', (req, res) => omdbProxyHandler(req, res));
app.get('/api/ticket-links', (req, res) => ticketLinksHandler(req, res));

/**
 * Health check endpoint (minimal surface)
 */
app.get('/api/health', (_req, res) => {
  const isHealthy = !tmdbCircuitBreaker.isOpen();
  res.json({
    status: isHealthy ? 'ok' : 'degraded'
  });
});

// Automatic cron refresh every 6 hours: at minute 0 past every 6th hour (with concurrency lock to avoid overlap)
let isCronRunning = false;
const scheduledCronTask = cron.schedule('0 */6 * * *', async () => {
  if (isCronRunning) {
    console.warn('[Cron] Previous scheduled refresh is still executing. Skipping overlapping run.');
    return;
  }
  isCronRunning = true;
  console.log('[Cron] Running 6-hour automatic refresh for today...');
  const todayStr = getIndiaToday().iso;
  try {
    await runMoviePipeline(todayStr, 'IN');
    console.log('[Cron] Automatic refresh completed successfully.');
  } catch (err) {
    console.error('[Cron] Automatic refresh failed:', err.message);
  } finally {
    isCronRunning = false;
  }
});

const server = app.listen(PORT, () => {
  console.log(`[Cinematix Proxy Server] Listening on http://localhost:${PORT}`);
  console.log(`[Cinematix Proxy Server] Endpoints: GET /api/movies, /api/ticket-links, /api/tmdb, /api/omdb, /api/health`);
});

let shuttingDown = false;
function gracefulShutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[Cinematix Proxy Server] Received ${signal}, shutting down gracefully...`);
  try { scheduledCronTask.stop(); } catch { /* ignore */ }
  const forceExit = setTimeout(() => process.exit(1), 10_000);
  forceExit.unref?.();
  server.close(() => {
    clearTimeout(forceExit);
    process.exit(0);
  });
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

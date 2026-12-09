import https from 'node:https';
import zlib from 'node:zlib';
import readline from 'node:readline';
import fs from 'node:fs';
import path from 'node:path';
import { formatImdbVotes } from '../server/imdbDataset.js';

const DATASET_URL = 'https://datasets.imdbws.com/title.ratings.tsv.gz';
const LIVE_APP_BASE = (process.env.CINEVERSE_BASE_URL || 'https://cinverse-six.vercel.app').replace(/\/+$/, '');
const CACHE_DIR = path.join(process.cwd(), 'public', 'data', 'cache');
const RATINGS_FILE = path.join(CACHE_DIR, 'imdb_ratings_live.json');
const IMDB_ID_RE = /^tt\d{7,10}$/;
const TOTAL_TIMEOUT_MS = 90_000;

async function fetchJsonSafe(url, timeoutMs = 12_000) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function discoverLiveImdbIds() {
  const discovered = new Set();

  // 1. Live /api/movies (all currently showing & upcoming hero films)
  const moviesData = await fetchJsonSafe(`${LIVE_APP_BASE}/api/movies`, 15_000);
  if (Array.isArray(moviesData?.movies)) {
    for (const m of moviesData.movies) {
      const candidate = m?.imdbId || m?.id;
      if (typeof candidate === 'string' && IMDB_ID_RE.test(candidate)) {
        discovered.add(candidate);
      }
    }
  }

  // 2. Discover current trending & genre rail TMDB IDs and resolve their IMDb IDs
  const year = new Date().getUTCFullYear();
  const tmdbQueries = [
    `path=discover/movie&with_origin_country=IN&primary_release_year=${year}&sort_by=popularity.desc&page=1`,
    `path=discover/movie&primary_release_year=${year}&sort_by=popularity.desc&page=1`,
    `path=discover/movie&with_genres=878&sort_by=popularity.desc&vote_count.gte=100&page=1`,
    `path=discover/movie&with_genres=18,10749&sort_by=popularity.desc&vote_count.gte=100&page=1`,
    `path=discover/movie&sort_by=vote_average.desc&vote_count.gte=2000&page=1`
  ];

  const tmdbIds = new Set();
  const railResponses = await Promise.all(
    tmdbQueries.map((q) => fetchJsonSafe(`${LIVE_APP_BASE}/api/tmdb?${q}`, 10_000))
  );
  for (const data of railResponses) {
    if (Array.isArray(data?.results)) {
      for (const m of data.results.slice(0, 14)) {
        if (typeof m?.id === 'number' && m.id > 0) tmdbIds.add(m.id);
      }
    }
  }

  const tmdbList = Array.from(tmdbIds).slice(0, 80);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(6, tmdbList.length) }, async () => {
    while (cursor < tmdbList.length) {
      const tid = tmdbList[cursor++];
      const detail = await fetchJsonSafe(
        `${LIVE_APP_BASE}/api/tmdb?path=movie/${tid}&append_to_response=external_ids`,
        8000
      );
      const imdbId = detail?.imdb_id || detail?.external_ids?.imdb_id;
      if (typeof imdbId === 'string' && IMDB_ID_RE.test(imdbId)) {
        discovered.add(imdbId);
      }
    }
  });
  await Promise.allSettled(workers);

  return discovered;
}

function collectLocalTargetIds() {
  const existing = {};
  const ids = new Set();

  if (fs.existsSync(RATINGS_FILE)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(RATINGS_FILE, 'utf8'));
      if (parsed && typeof parsed === 'object') {
        for (const [k, v] of Object.entries(parsed)) {
          if (IMDB_ID_RE.test(k)) {
            existing[k] = v;
            ids.add(k);
          }
        }
      }
    } catch (err) {
      console.warn('[updateImdbRatings] Could not parse existing JSON:', err?.message || err);
    }
  }

  if (fs.existsSync(CACHE_DIR)) {
    const snapshots = fs.readdirSync(CACHE_DIR)
      .filter((f) => f.endsWith('_IN_TMDB.json'))
      .map((f) => {
        const m = f.match(/^(\d{4})-(\d{2})-(\d{2})_/);
        const ts = m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : 0;
        return { file: path.join(CACHE_DIR, f), ts };
      })
      .sort((a, b) => b.ts - a.ts);

    const latest = snapshots[0];
    if (latest) {
      try {
        const snap = JSON.parse(fs.readFileSync(latest.file, 'utf8'));
        for (const m of snap?.movies || []) {
          const candidate = m?.imdbId || m?.id;
          if (typeof candidate === 'string' && IMDB_ID_RE.test(candidate)) {
            ids.add(candidate);
          }
        }
      } catch (err) {
        console.warn('[updateImdbRatings] Could not read latest snapshot:', err?.message || err);
      }
    }
  }

  return { existing, ids };
}

function downloadAndExtractRatings(targetIds) {
  return new Promise((resolve, reject) => {
    const found = {};
    let settled = false;
    const finish = (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(hardTimer);
      if (err) reject(err);
      else resolve(found);
    };

    const req = https.get(DATASET_URL, (res) => {
      if (res.statusCode !== 200) {
        res.resume();
        finish(new Error(`IMDb dataset HTTP ${res.statusCode}`));
        return;
      }

      const lastModMs = res.headers['last-modified'] ? Date.parse(res.headers['last-modified']) : 0;
      const datasetTs = !Number.isNaN(lastModMs) && lastModMs > 0 ? lastModMs : Date.now();
      const gunzip = zlib.createGunzip();
      const rl = readline.createInterface({ input: res.pipe(gunzip), crlfDelay: Infinity });

      rl.on('line', (line) => {
        const tab1 = line.indexOf('\t');
        if (tab1 === -1) return;
        const id = line.slice(0, tab1);
        if (!targetIds.has(id)) return;

        const tab2 = line.indexOf('\t', tab1 + 1);
        if (tab2 === -1) return;
        const numRating = parseFloat(line.slice(tab1 + 1, tab2));
        const numVotes = parseInt(line.slice(tab2 + 1), 10) || 0;
        if (numRating > 0) {
          found[id] = {
            imdbId: id,
            rating: numRating.toFixed(1),
            votes: numVotes > 0 ? formatImdbVotes(numVotes) : undefined,
            numericRating: numRating,
            numericVotes: numVotes,
            updatedAt: datasetTs
          };
        }
      });

      res.on('error', (err) => { rl.close(); finish(err); });
      gunzip.on('error', (err) => { rl.close(); finish(err); });
      rl.on('close', () => finish(null));
    });

    const hardTimer = setTimeout(() => {
      req.destroy(new Error('IMDb dataset download timed out'));
    }, TOTAL_TIMEOUT_MS);

    req.on('error', finish);
  });
}

async function main() {
  const { existing, ids } = collectLocalTargetIds();
  const liveIds = await discoverLiveImdbIds();
  for (const id of liveIds) ids.add(id);

  if (ids.size === 0) {
    console.log('[updateImdbRatings] No target IMDb IDs found; skipping.');
    return;
  }

  console.log(`[updateImdbRatings] Discovered ${liveIds.size} live IDs; scanning IMDb dataset once for ${ids.size} total IDs...`);
  const fresh = await downloadAndExtractRatings(ids);
  const merged = { ...existing, ...fresh };

  fs.mkdirSync(CACHE_DIR, { recursive: true });
  const ordered = Object.fromEntries(
    Object.keys(merged).sort().map((k) => [k, merged[k]])
  );
  fs.writeFileSync(RATINGS_FILE, `${JSON.stringify(ordered, null, 2)}\n`, 'utf8');
  console.log(`[updateImdbRatings] Updated ${Object.keys(fresh).length} ratings in ${RATINGS_FILE} (total cached: ${Object.keys(ordered).length}).`);
}

main().catch((err) => {
  console.error('[updateImdbRatings] Failed:', err?.message || err);
  process.exit(1);
});

import { fetchImdbLiveDetails } from './imdbLiveFallback.js';
import fs from 'fs';
import path from 'path';
import { verifyMovie } from '../server/verifyMovie.js';
import { fetchUpstreamWithCache } from './upstreamProxy.js';
import {
  parseYMD,
  formatYMD,
  toDayNumber,
  inWindow,
  getIndiaToday,
  MIN_WINDOW_DAYS,
  MAX_WINDOW_DAYS
} from './releaseWindow.js';

export { getIndiaToday };

const INDIAN_LANGS = new Set(['hi', 'te', 'ta', 'ml', 'kn', 'pa', 'mr', 'bn', 'gu', 'or', 'as', 'ur', 'sa', 'bho']);
const INDIAN_INDUSTRIES = new Set(['Bollywood', 'Tollywood', 'Kollywood', 'Mollywood', 'Sandalwood']);
export const MAX_CANDIDATES = 20;
const TMDB_TIMEOUT_MS = 4000;
const OMDB_TIMEOUT_MS = 3000;
const DEFAULT_DEADLINE_MS = 8000;
const DISCOVER_TTL_MS = 10 * 60 * 1000;
const TMDB_DETAIL_TTL_MS = 60 * 60 * 1000;
const OMDB_DETAIL_TTL_MS = 24 * 60 * 60 * 1000;

let cachedLiveRatings = { data: null, expiresAt: 0 };
const LIVE_RATINGS_MEM_TTL_MS = 5 * 60 * 1000;

function loadLiveRatingsJsonMap() {
  if (cachedLiveRatings.data && Date.now() < cachedLiveRatings.expiresAt) {
    return cachedLiveRatings.data;
  }
  const candidates = [
    new URL('../public/data/cache/imdb_ratings_live.json', import.meta.url),
    path.join(process.cwd(), 'public', 'data', 'cache', 'imdb_ratings_live.json')
  ];
  for (const filePath of candidates) {
    try {
      if (typeof filePath === 'object' || fs.existsSync(filePath)) {
        const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        if (parsed && typeof parsed === 'object') {
          cachedLiveRatings = { data: parsed, expiresAt: Date.now() + LIVE_RATINGS_MEM_TTL_MS };
          return parsed;
        }
      }
    } catch (err) {
      if (err?.code !== 'ENOENT') {
        console.warn('[moviesPipeline] Could not read live ratings JSON:', err?.message || 'parse error');
      }
    }
  }
  return {};
}

async function mapPool(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const idx = next++;
      try {
        results[idx] = { status: 'fulfilled', value: await fn(items[idx], idx) };
      } catch (reason) {
        results[idx] = { status: 'rejected', reason };
      }
    }
  });
  await Promise.all(workers);
  return results;
}

export function isIndianMovie(m) {
  if (!m) return false;
  if (m.industry && INDIAN_INDUSTRIES.has(m.industry)) return true;
  if (m.industry && m.industry !== 'Hollywood') return true;
  if (m.language && INDIAN_LANGS.has(String(m.language).toLowerCase().trim().slice(0, 2))) return true;
  return false;
}

export function resolveTodayStr(req) {
  const queryToday = req?.query?.today;
  if (typeof queryToday === 'string') {
    const parsed = parseYMD(queryToday.trim());
    if (parsed) return formatYMD(parsed);
  }
  return getIndiaToday().iso;
}

export function stripBakedStatuses(movie) {
  if (!movie || typeof movie !== 'object') return movie;
  const { status: _s, releaseStatus: _rs, ...rest } = movie;
  return rest;
}

function isFutureReleaseDate(releaseDate, todayStr) {
  const relYMD = parseYMD(releaseDate);
  const todayYMD = parseYMD(todayStr);
  if (!relYMD || !todayYMD) return false;
  return toDayNumber(relYMD.y, relYMD.m, relYMD.d) > toDayNumber(todayYMD.y, todayYMD.m, todayYMD.d);
}

export function filterSnapshotMovies(movies, todayStr, liveRatingsMap = null, snapshotFetchedAtMs = 0) {
  if (!Array.isArray(movies)) return [];
  const ratingsMap = liveRatingsMap || loadLiveRatingsJsonMap();
  return movies.reduce((acc, m) => {
    if (!inWindow(m?.releaseDate, todayStr)) return acc;
    const cleaned = stripBakedStatuses(m);
    if (isFutureReleaseDate(cleaned?.releaseDate, todayStr)) {
      cleaned.imdbRating = undefined;
      cleaned.imdbVotes = undefined;
      cleaned.rating = undefined;
      acc.push(cleaned);
      return acc;
    }
    const live = cleaned?.imdbId ? ratingsMap[cleaned.imdbId] : null;
    if (
      live &&
      typeof live.numericRating === 'number' &&
      live.numericRating > 0 &&
      live.rating &&
      (!cleaned.imdbRating || !snapshotFetchedAtMs || (live.updatedAt || 0) >= snapshotFetchedAtMs)
    ) {
      cleaned.imdbRating = String(live.rating);
      cleaned.rating = live.numericRating;
      if (live.votes) cleaned.imdbVotes = live.votes;
    }
    acc.push(cleaned);
    return acc;
  }, []);
}

async function fetchOmdbByImdbId(imdbId, omdbKey, deadlineAt) {
  if (!omdbKey || !imdbId || !/^tt\d{7,10}$/.test(imdbId)) return null;
  const remaining = deadlineAt - Date.now();
  if (remaining <= 150) return null;

  const queryParams = new URLSearchParams({ i: imdbId, plot: 'full' });
  const outcome = await fetchUpstreamWithCache({
    kind: 'omdb',
    path: '',
    queryParams,
    ttlMs: OMDB_DETAIL_TTL_MS,
    timeoutMs: Math.min(OMDB_TIMEOUT_MS, remaining),
    buildUpstreamUrl: () =>
      `https://www.omdbapi.com/?apikey=${encodeURIComponent(omdbKey)}&i=${encodeURIComponent(imdbId)}&plot=full`
  });

  if (outcome.status === 200 && outcome.payload && outcome.payload.Response !== 'False') {
    return outcome.payload;
  }
  return null;
}

export async function fetchLiveMoviesFromTmdbAndOmdb(
  todayStr,
  region = 'IN',
  tmdbKey = '',
  omdbKey = '',
  { includeDebug = false, deadlineMs = DEFAULT_DEADLINE_MS } = {}
) {
  const todayYMD = parseYMD(todayStr);
  if (!todayYMD) throw new Error(`Invalid today date: ${todayStr}`);

  const deadlineAt = Date.now() + deadlineMs;
  const minDateObj = new Date(Date.UTC(todayYMD.y, todayYMD.m - 1, todayYMD.d + MIN_WINDOW_DAYS));
  const maxDateObj = new Date(Date.UTC(todayYMD.y, todayYMD.m - 1, todayYMD.d + MAX_WINDOW_DAYS));
  const fromDateStr = formatYMD({
    y: minDateObj.getUTCFullYear(),
    m: minDateObj.getUTCMonth() + 1,
    d: minDateObj.getUTCDate()
  });
  const toDateStr = formatYMD({
    y: maxDateObj.getUTCFullYear(),
    m: maxDateObj.getUTCMonth() + 1,
    d: maxDateObj.getUTCDate()
  });

  const discoveredMap = new Map();
  for (let page = 1; page <= 2; page++) {
    const remaining = deadlineAt - Date.now();
    if (remaining <= 150) break;

    const discoverParams = new URLSearchParams({
      region,
      with_release_type: '2|3',
      'release_date.gte': fromDateStr,
      'release_date.lte': toDateStr,
      sort_by: 'popularity.desc',
      page: String(page)
    });
    const outcome = await fetchUpstreamWithCache({
      kind: 'tmdb',
      path: 'discover/movie',
      queryParams: discoverParams,
      ttlMs: DISCOVER_TTL_MS,
      timeoutMs: Math.min(TMDB_TIMEOUT_MS, remaining),
      buildUpstreamUrl: () => {
        const params = new URLSearchParams(discoverParams);
        params.set('api_key', tmdbKey);
        return `https://api.themoviedb.org/3/discover/movie?${params.toString()}`;
      }
    });

    if (outcome.status !== 200 || !outcome.payload) {
      if (page === 1) throw new Error(`TMDB discover HTTP ${outcome.status}`);
      break;
    }

    const data = outcome.payload;
    if (Array.isArray(data.results)) {
      for (const m of data.results) {
        if (m && m.id && !discoveredMap.has(m.id)) {
          discoveredMap.set(m.id, m);
        }
      }
      if (page >= (data.total_pages || 1) || discoveredMap.size >= MAX_CANDIDATES) break;
    } else {
      break;
    }
  }

  const candidates = Array.from(discoveredMap.values()).slice(0, MAX_CANDIDATES);
  if (candidates.length === 0) {
    return includeDebug ? { movies: [], candidateDebugEntries: [], fromDateStr, toDateStr } : [];
  }

  const candidateDebugEntries = [];
  const detailParams = new URLSearchParams({
    append_to_response: 'release_dates,external_ids,credits,videos'
  });

  const enrichedResults = await mapPool(candidates, 6, async (candidate) => {
    const remaining = deadlineAt - Date.now();
    if (remaining <= 150) return null;

    const detailOutcome = await fetchUpstreamWithCache({
      kind: 'tmdb',
      path: `movie/${candidate.id}`,
      queryParams: detailParams,
      ttlMs: TMDB_DETAIL_TTL_MS,
      timeoutMs: Math.min(TMDB_TIMEOUT_MS, remaining),
      buildUpstreamUrl: () =>
        `https://api.themoviedb.org/3/movie/${candidate.id}?api_key=${encodeURIComponent(tmdbKey)}&append_to_response=release_dates,external_ids,credits,videos`
    });

    if (detailOutcome.status !== 200 || !detailOutcome.payload) {
      if (includeDebug) {
        candidateDebugEntries.push({
          imdbID: null,
          title: candidate.title,
          passed: false,
          reasons: [`TMDB Detail fetch failed: HTTP ${detailOutcome.status}`]
        });
      }
      return null;
    }

    const tmdbMovie = detailOutcome.payload;
    const imdbId = tmdbMovie?.external_ids?.imdb_id;
    const omdbData = await fetchOmdbByImdbId(imdbId, omdbKey, deadlineAt).catch(() => null);
    const verification = verifyMovie(tmdbMovie, omdbData, todayStr);

    if (includeDebug) {
      const inReleases = tmdbMovie.release_dates?.results?.find((r) => r.iso_3166_1 === region);
      const inTheatrical = inReleases?.release_dates?.find((r) => (r.type === 2 || r.type === 3) && r.release_date);
      candidateDebugEntries.push({
        imdbID: imdbId || 'N/A',
        title: tmdbMovie.title || candidate.title,
        rawTier1Date: inTheatrical?.release_date || null,
        rawTier1Type: inTheatrical?.type || null,
        rawOmdbReleased: omdbData?.Released || null,
        rawOmdbYear: omdbData?.Year || null,
        dateUsed: verification.cleanedMovie?.releaseDate || null,
        dateSource: verification.cleanedMovie?.dateSource || null,
        flags: verification.flags,
        passed: verification.ok,
        reasons: verification.reasons.length > 0 ? verification.reasons : ['PASSED']
      });
    }

    if (verification.ok && verification.cleanedMovie) {
      return verification.cleanedMovie;
    }
    return null;
  });

  const uniqueMap = new Map();
  for (const r of enrichedResults) {
    if (r.status === 'fulfilled' && r.value && !uniqueMap.has(r.value.id)) {
      uniqueMap.set(r.value.id, r.value);
    }
  }

  const verified = Array.from(uniqueMap.values());
  if (verified.length === 0) {
    return includeDebug ? { movies: [], candidateDebugEntries, fromDateStr, toDateStr } : [];
  }

  // Strip ratings on unreleased movies, and refresh ALL released movies against LIVE IMDb.com first
  // so scores match IMDb.com exactly instead of stale OMDb or static JSON snapshots.
  const liveJsonMap = loadLiveRatingsJsonMap();
  const releasedWithImdbId = [];
  for (const m of verified) {
    if (isFutureReleaseDate(m.releaseDate, todayStr)) {
      m.imdbRating = undefined;
      m.imdbVotes = undefined;
      m.rating = undefined;
      continue;
    }
    if (m.imdbId) {
      releasedWithImdbId.push(m);
    }
  }

  const remainingForLiveImdb = deadlineAt - Date.now();
  if (releasedWithImdbId.length > 0 && remainingForLiveImdb > 350) {
    const liveTimeout = Math.min(2200, Math.max(450, remainingForLiveImdb - 150));
    let liveCursor = 0;
    const liveWorkerCount = Math.min(6, releasedWithImdbId.length);
    await Promise.all(
      Array.from({ length: liveWorkerCount }, async () => {
        while (liveCursor < releasedWithImdbId.length) {
          const m = releasedWithImdbId[liveCursor++];
          try {
            const live = await fetchImdbLiveDetails(m.imdbId, { timeoutMs: liveTimeout }).catch(() => null);
            if (live && live.numericRating > 0 && live.rating) {
              m.imdbRating = String(live.rating);
              if (live.votes) m.imdbVotes = live.votes;
              m.rating = live.numericRating;
              if (!m.runtime && live.runtime) m.runtime = live.runtime;
              if ((!m.blurb || m.blurb === 'No synopsis available.') && live.plot) m.blurb = live.plot;
            }
          } catch {
            // Non-fatal fallback
          }
        }
      })
    );
  }

  // Only fill from static JSON snapshot if live IMDb AND OMDb both returned nothing
  for (const m of releasedWithImdbId) {
    if (!m.imdbRating && m.imdbId) {
      const cached = liveJsonMap[m.imdbId];
      if (cached && cached.numericRating > 0 && cached.rating) {
        m.imdbRating = String(cached.rating);
        m.imdbVotes = cached.votes || m.imdbVotes;
        m.rating = cached.numericRating;
      }
    }
  }

  const todayDayNum = toDayNumber(todayYMD.y, todayYMD.m, todayYMD.d);
  verified.sort((a, b) => {
    const indDiff = (isIndianMovie(b) ? 1 : 0) - (isIndianMovie(a) ? 1 : 0);
    if (indDiff !== 0) return indDiff;

    const aYMD = parseYMD(a.releaseDate);
    const bYMD = parseYMD(b.releaseDate);
    const aDiff = aYMD ? toDayNumber(aYMD.y, aYMD.m, aYMD.d) - todayDayNum : 999;
    const bDiff = bYMD ? toDayNumber(bYMD.y, bYMD.m, bYMD.d) - todayDayNum : 999;
    const aReleased = aDiff <= 0 ? 1 : 0;
    const bReleased = bDiff <= 0 ? 1 : 0;
    if (aReleased !== bReleased) return bReleased - aReleased;

    return (b.popularity || 0) - (a.popularity || 0);
  });

  const ordered = verified.slice(0, MAX_CANDIDATES).map(stripBakedStatuses);
  return includeDebug ? { movies: ordered, candidateDebugEntries, fromDateStr, toDateStr } : ordered;
}

export function loadLatestSnapshotMovies(todayStr, region = 'IN') {
  const liveRatingsMap = loadLiveRatingsJsonMap();
  const singleCacheDir = path.join(process.cwd(), 'public', 'data', 'cache');
  const candidateFiles = [
    new URL(`../public/data/cache/${todayStr}_${region}_TMDB.json`, import.meta.url),
    path.join(singleCacheDir, `${todayStr}_${region}_TMDB.json`)
  ];

  try {
    if (fs.existsSync(singleCacheDir)) {
      const sorted = fs.readdirSync(singleCacheDir)
        .filter((f) => f.endsWith(`_${region}_TMDB.json`))
        .map((f) => {
          const m = f.match(/^(\d{4})-(\d{2})-(\d{2})_/);
          const ts = m ? Date.UTC(parseInt(m[1], 10), parseInt(m[2], 10) - 1, parseInt(m[3], 10)) : 0;
          return { path: path.join(singleCacheDir, f), ts };
        })
        .sort((a, b) => b.ts - a.ts);

      for (const item of sorted) {
        if (!candidateFiles.includes(item.path)) {
          candidateFiles.push(item.path);
        }
      }
    }
  } catch (err) {
    console.warn('[moviesPipeline] Could not list snapshot cache dir:', err?.message || 'readdir error');
  }

  for (const filePath of candidateFiles) {
    try {
      if (typeof filePath === 'object' || fs.existsSync(filePath)) {
        const raw = fs.readFileSync(filePath, 'utf8');
        const data = JSON.parse(raw);
        if (data && Array.isArray(data.movies) && data.movies.length > 0) {
          const fetchedAtMs = data.meta?.fetchedAt ? new Date(data.meta.fetchedAt).getTime() : 0;
          const freshMovies = filterSnapshotMovies(
            data.movies,
            todayStr,
            liveRatingsMap,
            Number.isFinite(fetchedAtMs) ? fetchedAtMs : 0
          );
          if (freshMovies.length > 0) {
            return { data, movies: freshMovies, filePath: String(filePath) };
          }
        }
      }
    } catch (err) {
      if (err?.code !== 'ENOENT') {
        console.warn('[moviesPipeline] Skipped invalid snapshot file:', err?.message || 'parse error');
      }
    }
  }

  return null;
}
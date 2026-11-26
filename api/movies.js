import fs from 'fs';
import path from 'path';
import {
  verifyMovie,
  getReleaseStatus,
  parseYMD,
  formatYMD,
  toDayNumber
} from '../server/verifyMovie.js';
import { lookupImdbDatasetRatings } from '../server/imdbDataset.js';
import { applyRateLimit } from '../lib/rateLimit.js';

const CACHE_TTL_MS = 120 * 1000;
const responseCacheByDay = new Map();
const inFlightByDay = new Map();

export function _resetMoviesCacheForTests() {
  responseCacheByDay.clear();
  inFlightByDay.clear();
}

const INDIAN_LANGS = new Set(['hi', 'te', 'ta', 'ml', 'kn', 'pa', 'mr', 'bn', 'gu', 'or', 'as', 'ur', 'sa', 'bho']);
const INDIAN_INDUSTRIES = new Set(['Bollywood', 'Tollywood', 'Kollywood', 'Mollywood', 'Sandalwood']);

function isIndianMovie(m) {
  if (m.industry && INDIAN_INDUSTRIES.has(m.industry)) return true;
  if (m.industry && m.industry !== 'Hollywood') return true;
  if (m.language && INDIAN_LANGS.has(String(m.language).toLowerCase().trim().slice(0, 2))) return true;
  return false;
}

function resolveTodayStr(req, region) {
  const queryToday = req.query?.today;
  if (typeof queryToday === 'string') {
    const parsed = parseYMD(queryToday.trim());
    if (parsed) return formatYMD(parsed);
  }

  const now = new Date();
  try {
    const tz = (req.query?.tz && typeof req.query.tz === 'string')
      ? req.query.tz
      : (region === 'IN' ? 'Asia/Kolkata' : 'UTC');
    const formatted = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(now);
    const parsed = parseYMD(formatted);
    if (parsed) return formatYMD(parsed);
  } catch {}

  return formatYMD({
    y: now.getUTCFullYear(),
    m: now.getUTCMonth() + 1,
    d: now.getUTCDate()
  });
}

async function fetchOmdbByImdbId(imdbId, omdbKey) {
  if (!omdbKey || !imdbId || !/^tt\d{7,10}$/.test(imdbId)) return null;
  const urls = [
    `https://www.omdbapi.com/?apikey=${omdbKey}&i=${encodeURIComponent(imdbId)}&plot=full`,
    `http://www.omdbapi.com/?apikey=${omdbKey}&i=${encodeURIComponent(imdbId)}&plot=full`
  ];
  for (const url of urls) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(2500) });
      if (res.ok) {
        const data = await res.json();
        if (data && data.Response !== 'False') return data;
      }
    } catch {}
  }
  return null;
}

async function fetchLiveMoviesFromTmdbAndOmdb(todayStr, region, tmdbKey, omdbKey) {
  const todayYMD = parseYMD(todayStr);
  if (!todayYMD) throw new Error(`Invalid today date: ${todayStr}`);

  const minDateObj = new Date(Date.UTC(todayYMD.y, todayYMD.m - 1, todayYMD.d - 20));
  const maxDateObj = new Date(Date.UTC(todayYMD.y, todayYMD.m - 1, todayYMD.d + 45));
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
    const discoverUrl = `https://api.themoviedb.org/3/discover/movie?api_key=${tmdbKey}&region=${region}&with_release_type=2|3&release_date.gte=${fromDateStr}&release_date.lte=${toDateStr}&sort_by=popularity.desc&page=${page}`;
    const res = await fetch(discoverUrl, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) {
      if (page === 1) throw new Error(`TMDB discover HTTP ${res.status}`);
      break;
    }
    const data = await res.json();
    if (Array.isArray(data.results)) {
      for (const m of data.results) {
        if (m && m.id && !discoveredMap.has(m.id)) {
          discoveredMap.set(m.id, m);
        }
      }
      if (page >= (data.total_pages || 1)) break;
    } else {
      break;
    }
  }

  const candidates = Array.from(discoveredMap.values()).slice(0, 24);
  if (candidates.length === 0) return [];

  const enrichedResults = await Promise.allSettled(
    candidates.map(async (candidate) => {
      const detailUrl = `https://api.themoviedb.org/3/movie/${candidate.id}?api_key=${tmdbKey}&append_to_response=release_dates,external_ids,credits,videos`;
      const dRes = await fetch(detailUrl, { signal: AbortSignal.timeout(4500) });
      if (!dRes.ok) return null;
      const tmdbMovie = await dRes.json();
      const imdbId = tmdbMovie?.external_ids?.imdb_id;

      // Resolve OMDb live without allowing a single OMDb failure to reject the pipeline
      const omdbData = await fetchOmdbByImdbId(imdbId, omdbKey).catch(() => null);
      const verification = verifyMovie(tmdbMovie, omdbData, todayStr);
      if (verification.ok && verification.cleanedMovie) {
        return verification.cleanedMovie;
      }
      return null;
    })
  );

  const uniqueMap = new Map();
  for (const r of enrichedResults) {
    if (r.status === 'fulfilled' && r.value && !uniqueMap.has(r.value.id)) {
      uniqueMap.set(r.value.id, r.value);
    }
  }

  const verified = Array.from(uniqueMap.values());
  if (verified.length === 0) return [];

  // Enrich any films still missing IMDb rating (e.g. OMDb returned N/A for 2026 Indian releases) via IMDb dataset fallback
  const unratedIds = verified.filter(m => !m.imdbRating && m.imdbId).map(m => m.imdbId);
  if (unratedIds.length > 0) {
    try {
      const dsRatings = await lookupImdbDatasetRatings(unratedIds);
      for (const m of verified) {
        if (!m.imdbRating && m.imdbId && dsRatings[m.imdbId]?.numericRating > 0) {
          m.imdbRating = dsRatings[m.imdbId].rating;
          m.imdbVotes = dsRatings[m.imdbId].votes || m.imdbVotes;
          m.rating = dsRatings[m.imdbId].numericRating;
        }
      }
    } catch {}
  }

  // Prioritize Indian releases then global releases by popularity and release date
  verified.sort((a, b) => {
    const indDiff = (isIndianMovie(b) ? 1 : 0) - (isIndianMovie(a) ? 1 : 0);
    if (indDiff !== 0) return indDiff;
    const popDiff = (b.popularity || 0) - (a.popularity || 0);
    if (popDiff !== 0) return popDiff;
    return (b.releaseDate || '').localeCompare(a.releaseDate || '');
  });

  return verified.slice(0, 24);
}

function filterAndRecomputeSnapshotMovies(movies, todayStr) {
  const todayYMD = parseYMD(todayStr);
  if (!todayYMD) return [];
  const todayDayNum = toDayNumber(todayYMD.y, todayYMD.m, todayYMD.d);

  return movies.reduce((acc, m) => {
    const relYMD = parseYMD(m?.releaseDate);
    if (!relYMD) return acc;
    const relDayNum = toDayNumber(relYMD.y, relYMD.m, relYMD.d);
    const diffDays = relDayNum - todayDayNum;
    if (diffDays < -20 || diffDays > 45) return acc;

    const liveStatus = getReleaseStatus(m.releaseDate, todayStr).status;
    acc.push({
      ...m,
      status: liveStatus,
      releaseStatus: liveStatus
    });
    return acc;
  }, []);
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
  res.setHeader('Pragma', 'no-cache');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method && req.method !== 'GET') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  if (!applyRateLimit(req, res, { name: 'movies', max: 30, windowMs: 60_000 })) {
    return;
  }

  // Ignore all query parameters except `today` so cache-buster params cannot bypass caching
  const region = 'IN';
  const todayStr = resolveTodayStr(req, region);
  const now = Date.now();

  const cached = responseCacheByDay.get(todayStr);
  if (cached && now < cached.expiresAt) {
    return res.status(200).json(cached.payload);
  }

  let runPromise = inFlightByDay.get(todayStr);
  if (!runPromise) {
    runPromise = (async () => {
      const TMDB_KEY = (process.env.TMDB_KEY || '').trim();
      const OMDB_KEY = (process.env.OMDB_API_KEY || '').trim();

      let liveError = null;

      // 1. Primary: Live TMDB + OMDb pipeline
      if (TMDB_KEY) {
        try {
          const liveMovies = await fetchLiveMoviesFromTmdbAndOmdb(todayStr, region, TMDB_KEY, OMDB_KEY);
          if (liveMovies.length > 0) {
            const payload = {
              ok: true,
              today: todayStr,
              region,
              source: 'TMDB + OMDb (Live)',
              fallback: false,
              movies: liveMovies,
              meta: {
                fetchedAt: new Date().toISOString(),
                count: liveMovies.length
              }
            };
            responseCacheByDay.set(todayStr, {
              payload,
              expiresAt: Date.now() + CACHE_TTL_MS
            });
            return { statusCode: 200, payload };
          }
          liveError = 'TMDB returned zero movies in active release window';
        } catch (err) {
          liveError = err?.message || 'Live TMDB fetch failed';
        }
      } else {
        liveError = 'TMDB_KEY environment variable not configured';
      }

      // 2. Fallback: Latest available static regional snapshot with live -20..+45 window & status recalculation
      const candidateFiles = [
        new URL(`../data/cache/${todayStr}_${region}_TMDB.json`, import.meta.url),
        path.join(process.cwd(), 'data', 'cache', `${todayStr}_${region}_TMDB.json`),
        path.join(process.cwd(), 'public', 'data', 'cache', `${todayStr}_${region}_TMDB.json`)
      ];

      const searchDirs = [
        path.join(process.cwd(), 'data', 'cache'),
        path.join(process.cwd(), 'public', 'data', 'cache')
      ];

      for (const dir of searchDirs) {
        try {
          if (fs.existsSync(dir)) {
            const sorted = fs.readdirSync(dir)
              .filter(f => f.endsWith(`_${region}_TMDB.json`))
              .map(f => {
                const m = f.match(/^(\d{4})-(\d{2})-(\d{2})_/);
                const ts = m ? Date.UTC(parseInt(m[1], 10), parseInt(m[2], 10) - 1, parseInt(m[3], 10)) : 0;
                return { path: path.join(dir, f), ts };
              })
              .sort((a, b) => b.ts - a.ts);

            for (const item of sorted) {
              if (!candidateFiles.includes(item.path)) {
                candidateFiles.push(item.path);
              }
            }
          }
        } catch {}
      }

      for (const filePath of candidateFiles) {
        try {
          if (typeof filePath === 'object' || fs.existsSync(filePath)) {
            const raw = fs.readFileSync(filePath, 'utf8');
            const data = JSON.parse(raw);
            if (data && Array.isArray(data.movies) && data.movies.length > 0) {
              const freshMovies = filterAndRecomputeSnapshotMovies(data.movies, todayStr);
              if (freshMovies.length > 0) {
                return {
                  statusCode: 200,
                  payload: {
                    ...data,
                    ok: true,
                    today: todayStr,
                    region,
                    source: 'Snapshot Fallback',
                    fallback: true,
                    movies: freshMovies,
                    meta: {
                      ...(data.meta || {}),
                      fallback: true,
                      liveError,
                      recomputedAt: new Date().toISOString()
                    }
                  }
                };
              }
            }
          }
        } catch {}
      }

      return { statusCode: 500, payload: { ok: false, error: liveError || 'Theatrical movies unavailable' } };
    })().finally(() => {
      inFlightByDay.delete(todayStr);
    });

    inFlightByDay.set(todayStr, runPromise);
  }

  const outcome = await runPromise;
  return res.status(outcome.statusCode).json(outcome.payload);
}

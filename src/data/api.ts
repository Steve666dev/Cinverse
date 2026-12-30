import { safeSessionStorage } from '../utils/safeStorage';
import type { A24Film } from './a24Films';
import { getDeviceToday } from '../utils/deviceDate';
import { resolveCanonicalReleaseDate, extractYearFromReleaseDate, normalizeIsoDate, type TmdbReleaseDatesRegion } from '../utils/releaseDateResolver';
import { isMovieUnreleased } from '../utils/imdb';
import { fetchWithTimeout } from '../utils/fetchTimeout';
import type { Movie, CastMember, ActorDetails, WatchProvider, Review } from '../types';

// ─── Minimal Upstream Shape Interfaces ────────────────────────────────────────
interface TmdbProviderItem {
  provider_id?: number;
  provider_name?: string;
  logo_path?: string;
}

interface TmdbWatchLocale {
  link?: string;
  flatrate?: TmdbProviderItem[];
  free?: TmdbProviderItem[];
  ads?: TmdbProviderItem[];
  rent?: TmdbProviderItem[];
  buy?: TmdbProviderItem[];
}

interface TmdbProvidersPayload {
  results?: Record<string, TmdbWatchLocale>;
}

export interface TmdbVideoItem {
  name?: string;
  site?: string;
  type?: string;
  official?: boolean;
  key?: string;
}

interface TmdbCastItem {
  id?: number;
  name: string;
  character?: string;
  profile_path?: string;
}

interface TmdbCrewItem {
  job?: string;
  name?: string;
}

interface TmdbReviewItem {
  author?: string;
  content?: string;
  created_at?: string;
  author_details?: {
    username?: string;
    rating?: number;
  };
}

interface TmdbMovieDetail {
  id?: number;
  imdb_id?: string;
  title?: string;
  release_date?: string;
  first_air_date?: string;
  vote_average?: number;
  vote_count?: number;
  popularity?: number;
  poster_path?: string;
  backdrop_path?: string;
  runtime?: number;
  tagline?: string;
  overview?: string;
  original_language?: string;
  genres?: { id: number; name: string }[];
  genre_ids?: number[];
  external_ids?: { imdb_id?: string };
  videos?: { results?: TmdbVideoItem[] };
  credits?: { cast?: TmdbCastItem[]; crew?: TmdbCrewItem[] };
  reviews?: { results?: TmdbReviewItem[] };
  'watch/providers'?: TmdbProvidersPayload;
  release_dates?: { results?: TmdbReleaseDatesRegion[] };
  watch_providers?: TmdbProvidersPayload;
  director?: string;
  dir?: string;
  t?: string;
}

interface TmdbDiscoverResponse {
  results?: TmdbMovieDetail[];
}

interface TmdbPersonSearchItem {
  id: number;
  name: string;
  popularity?: number;
  known_for_department?: string;
}

interface TmdbPersonCredit extends TmdbMovieDetail {
  job?: string;
  character?: string;
}

interface OmdbMoviePayload {
  Type?: string;
  Response?: string;
  Title?: string;
  Year?: string;
  Genre?: string;
  Runtime?: string;
  Director?: string;
  Actors?: string;
  Plot?: string;
  Poster?: string;
  Awards?: string;
  imdbID?: string;
  imdbRating?: string;
  imdbVotes?: string;
}

// ─── API Proxy Config (keys live strictly on server / Vercel functions) ──────
export const TMDB_IMG = 'https://image.tmdb.org/t/p/w780';

const tmdbProxyUrl = (path: string, params?: Record<string, string | number | undefined>): string => {
  const cleanPath = path.trim().replace(/^\/+/, '').replace(/\/+$/, '');
  const sp = new URLSearchParams();
  sp.set('path', cleanPath);
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== '') sp.set(k, String(v));
    }
  }
  return `/api/tmdb?${sp.toString()}`;
};

const fetchTmdbWithRetry = async (
  url: string,
  timeoutMs = 10000,
  retryDelayMs = 350
): Promise<Response | null> => {
  let res = await fetchWithTimeout(url, {}, timeoutMs).catch(() => null);
  if (!res || res.status >= 500 || res.status === 429) {
    await new Promise((r) => setTimeout(r, retryDelayMs));
    res = await fetchWithTimeout(url, {}, timeoutMs).catch(() => null);
  }
  return res;
};

const omdbProxyUrl = (params: { i?: string; t?: string; y?: string | number; plot?: 'short' | 'full' }): string => {
  const sp = new URLSearchParams();
  if (params.i) sp.set('i', params.i);
  if (params.t) sp.set('t', params.t);
  if (params.y !== undefined && params.y !== '' && params.y !== 0) sp.set('y', String(params.y));
  if (params.plot) sp.set('plot', params.plot);
  return `/api/omdb?${sp.toString()}`;
};

// High performance TMDB poster formatter: defaults to lightweight w342 (~30KB) for instant loading
export const formatPosterUrl = (posterPath?: string, size: 'w342' | 'w500' | 'w780' | 'original' = 'w342'): string => {
  if (!posterPath) return '';
  const clean = posterPath.trim();
  if (/^https?:\/\//i.test(clean)) {
    const httpsUrl = clean.replace(/^http:\/\//i, 'https://');
    if (httpsUrl.includes('image.tmdb.org/t/p/')) {
      return httpsUrl.replace(/\/t\/p\/(w\d+|original)\//, `/t/p/${size}/`);
    }
    return httpsUrl;
  }
  const normalized = clean.startsWith('/') ? clean : `/${clean}`;
  return `https://image.tmdb.org/t/p/${size}${normalized}`;
};

// Upgrade low-res OMDB/Amazon thumbnails to crystal clear 4K/HD original masters
const upgradePosterUrl = (url?: string): string | undefined => {
  if (!url || url === 'N/A') return undefined;
  if (url.includes('m.media-amazon.com') || url.includes('ia.media-imdb.com')) {
    // Replace lower-res width constraints with high-res 1200px master
    return url.replace(/_SX\d+.*\.jpg$/i, '_SX1200.jpg')
              .replace(/_UX\d+.*\.jpg$/i, '_UX1200.jpg')
              .replace(/_UY\d+.*\.jpg$/i, '_UY1400.jpg')
              .replace(/_V1_.*\.jpg$/i, '_V1_FMjpg_UX1200_.jpg');
  }
  return url;
};

// ─── TMDB Genre ID map — defined first so parseTMDb can use it ───────────────
const TMDB_GENRE_MAP: Record<number, string> = {
  28: 'Action', 12: 'Adventure', 16: 'Animation', 35: 'Comedy', 80: 'Crime',
  99: 'Documentary', 18: 'Drama', 10751: 'Family', 14: 'Fantasy', 36: 'History',
  27: 'Horror', 10402: 'Music', 9648: 'Mystery', 10749: 'Romance',
  878: 'Sci-Fi', 10770: 'TV Movie', 53: 'Thriller', 10752: 'War', 37: 'Western',
};
const tmdbGenreName = (id: number): string => TMDB_GENRE_MAP[id] || 'Drama';

// ─── Generate Watch Providers & Direct Links ─────────────────────────────────
export const generateWatchProviders = (
  title: string,
  tmdbProvidersData?: TmdbProvidersPayload
): { providers: WatchProvider[]; watchUrl?: string } => {
  const encTitle = encodeURIComponent(title.trim());
  const providers: WatchProvider[] = [];
  let tmdbJustWatchLink: string | undefined = undefined;

  const results = tmdbProvidersData?.results;
  const localeData: TmdbWatchLocale | undefined =
    results?.IN || results?.US || (results ? Object.values(results)[0] : undefined);

  if (localeData && typeof localeData === 'object') {
    if (localeData.link) tmdbJustWatchLink = localeData.link;

    const addTMDbList = (list: TmdbProviderItem[] | undefined, type: 'stream' | 'rent' | 'buy' | 'free', badge: string) => {
      if (!Array.isArray(list)) return;
      list.forEach((p) => {
        if (!p || !p.provider_name) return;
        const name = p.provider_name;
        if (providers.some(existing => existing.name.toLowerCase() === name.toLowerCase())) return;

        let directUrl = `https://www.google.com/search?q=watch+${encTitle}+on+${encodeURIComponent(name)}+direct`;
        if (name.includes('Netflix')) directUrl = `https://www.netflix.com/search?q=${encTitle}`;
        else if (name.includes('Prime Video') || name.includes('Amazon')) directUrl = `https://www.primevideo.com/search/ref=atv_nb_sr?phrase=${encTitle}`;
        else if (name.includes('Hotstar') || name.includes('Disney')) directUrl = `https://www.hotstar.com/in/explore?search_query=${encTitle}`;
        else if (name.includes('Apple')) directUrl = `https://tv.apple.com/search?term=${encTitle}`;
        else if (name.includes('YouTube')) directUrl = `https://www.youtube.com/results?search_query=${encTitle}+full+movie`;
        else if (name.includes('Google Play')) directUrl = `https://play.google.com/store/search?q=${encTitle}&c=movies`;
        else if (name.includes('Jio')) directUrl = `https://www.jiocinema.com/search/${encTitle}`;
        else if (name.includes('ZEE5')) directUrl = `https://www.zee5.com/search?q=${encTitle}`;
        else if (name.includes('Sony')) directUrl = `https://www.sonyliv.com/search?query=${encTitle}`;

        providers.push({
          id: p.provider_id,
          name,
          logo: p.logo_path ? `https://image.tmdb.org/t/p/w92${p.logo_path}` : undefined,
          type,
          badge,
          quality: 'HD / 4K UHD',
          url: directUrl,
        });
      });
    };

    addTMDbList(localeData.flatrate, 'stream', 'Subscription');
    addTMDbList(localeData.free, 'free', 'Free with Ads');
    addTMDbList(localeData.rent, 'rent', 'Rent');
    addTMDbList(localeData.buy, 'buy', 'Buy');
  }

  return {
    providers,
    watchUrl: tmdbJustWatchLink,
  };
};

// ─── Genre helpers ────────────────────────────────────────────────────────────
const genreToMotif = (genre: string): string => {
  const g = genre.toLowerCase();
  if (g.includes('sci-fi') || g.includes('science fiction')) return 'scifi';
  if (g.includes('action') || g.includes('adventure'))       return 'action';
  if (g.includes('horror') || g.includes('thriller'))        return 'horror';
  if (g.includes('comedy') || g.includes('romance'))         return 'comedy';
  if (g.includes('animation') || g.includes('fantasy'))      return 'fantasy';
  if (g.includes('music') || g.includes('musical'))          return 'music';
  if (g.includes('mystery') || g.includes('crime'))          return 'mystery';
  return 'drama';
};

const genreToMood = (genre: string): string[] => {
  const g = genre.toLowerCase();
  const moods: string[] = [];
  if (g.includes('action') || g.includes('thriller') || g.includes('adventure')) moods.push('thrilling');
  if (g.includes('sci-fi') || g.includes('mystery') || g.includes('crime'))      moods.push('mindbending');
  if (g.includes('comedy') || g.includes('romance') || g.includes('animation'))  moods.push('feelgood');
  if (g.includes('drama')  || g.includes('family'))                               moods.push('cozy');
  if (g.includes('fantasy'))                                                       moods.push('epic');
  return moods.length > 0 ? moods : ['all'];
};

const parseRuntime = (r?: string): number => {
  if (!r) return 0;
  const m = r.match(/\d+/);
  return m ? parseInt(m[0]) : 0;
};



// Strictly pick authentic theatrical trailer (never random interviews, audio promos, or clips)
const pickTrailerKey = (videos?: TmdbVideoItem[], _movieTitle?: string): string => {
  if (Array.isArray(videos) && videos.length > 0) {
    const yt = videos.filter(v => v.site === 'YouTube' && v.key);
    const isExcluded = (name?: string) => {
      const n = (name || '').toLowerCase();
      return (
        n.includes('teaser') ||
        n.includes('glimpse') ||
        n.includes('title reveal') ||
        n.includes('sound of') ||
        n.includes('motion poster') ||
        n.includes('theme') ||
        n.includes('song') ||
        n.includes('audio') ||
        n.includes('behind the scenes') ||
        n.includes('making') ||
        n.includes('first look')
      );
    };

    const official = yt.find(v => v.type === 'Trailer' && (v.official || v.name?.toLowerCase().includes('official')) && !isExcluded(v.name));
    if (official) {
      return `https://www.youtube-nocookie.com/embed/${official.key}?rel=0&modestbranding=1&enablejsapi=1`;
    }

    const anyTrailer = yt.find(v => v.type === 'Trailer' && !isExcluded(v.name));
    if (anyTrailer) {
      return `https://www.youtube-nocookie.com/embed/${anyTrailer.key}?rel=0&modestbranding=1&enablejsapi=1`;
    }
  }

  return '';
};

export const formatImdbVoteCount = (count?: number | string): string | undefined => {
  if (!count) return undefined;
  const num = typeof count === 'number' ? count : parseInt(String(count).replace(/[^0-9]/g, ''), 10);
  if (isNaN(num) || num <= 0) return undefined;
  if (num >= 1000000) return `${(num / 1000000).toFixed(1).replace(/\.0$/, '')}M votes`;
  if (num >= 10000) return `${Math.round(num / 1000)}K votes`;
  if (num >= 1000) return `${(num / 1000).toFixed(1).replace(/\.0$/, '')}K votes`;
  return `${num} votes`;
};

const formatImdbRatingValue = (raw?: string | number): { rating: string; numericRating: number } | null => {
  if (raw === undefined || raw === null) return null;
  const num = typeof raw === 'number' ? raw : parseFloat(String(raw));
  if (!Number.isFinite(num) || num <= 0) return null;
  return { rating: num.toFixed(1), numericRating: num };
};

export const MOVIE_METADATA_UPDATED_EVENT = 'movie_metadata_updated';

export interface MovieMetadataPatch {
  id?: number;
  tmdbId?: number;
  imdbId?: string;
  releaseDate?: string;
  y?: number;
  g?: string;
  imdbRating?: string;
  imdbVotes?: string;
  r?: number;
  runtime?: number;
  dir?: string;
  tagline?: string;
  blurb?: string;
  reviews?: Review[];
  castMembers?: CastMember[];
  cast?: string;
  watchProviders?: WatchProvider[];
  watchUrl?: string;
  trailerUrl?: string;
  trailerYoutubeId?: string;
}

const patchListEntries = (list: Movie[], detail: MovieMetadataPatch): { list: Movie[]; changed: boolean } => {
  let changed = false;
  const next = list.map((m) => {
    const matchesTmdb = typeof detail.tmdbId === 'number' && detail.tmdbId > 0 && (m.id === detail.tmdbId || m.tmdbId === detail.tmdbId);
    const matchesId = typeof detail.id === 'number' && detail.id > 0 && m.id === detail.id;
    const matchesImdb = Boolean(detail.imdbId && m.imdbId === detail.imdbId);
    if (!matchesTmdb && !matchesId && !matchesImdb) return m;

    const updated: Movie = { ...m };
    let itemChanged = false;
    if (detail.tmdbId && !updated.tmdbId) { updated.tmdbId = detail.tmdbId; itemChanged = true; }
    if (detail.imdbId && updated.imdbId !== detail.imdbId) { updated.imdbId = detail.imdbId; itemChanged = true; }
    const normPatchRel = normalizeIsoDate(detail.releaseDate);
    if (normPatchRel && updated.releaseDate !== normPatchRel) { updated.releaseDate = normPatchRel; itemChanged = true; }
    if (typeof detail.y === 'number' && detail.y > 1800 && updated.y !== detail.y) { updated.y = detail.y; itemChanged = true; }
    if (detail.g && (!updated.g || updated.g === 'Drama') && updated.g !== detail.g) { updated.g = detail.g; itemChanged = true; }
    if (isMovieUnreleased(updated.releaseDate, updated.y)) {
      if (updated.imdbRating !== undefined) { updated.imdbRating = undefined; itemChanged = true; }
      if (updated.imdbVotes !== undefined) { updated.imdbVotes = undefined; itemChanged = true; }
      if (updated.r !== 0) { updated.r = 0; itemChanged = true; }
    }
    const listItemUnreleased = isMovieUnreleased(updated.releaseDate, updated.y);
    if (!listItemUnreleased && detail.imdbRating && detail.imdbRating !== 'N/A' && updated.imdbRating !== detail.imdbRating) {
      updated.imdbRating = detail.imdbRating;
      itemChanged = true;
    }
    if (!listItemUnreleased && detail.imdbVotes && updated.imdbVotes !== detail.imdbVotes) {
      updated.imdbVotes = detail.imdbVotes;
      itemChanged = true;
    }
    if (!listItemUnreleased && typeof detail.r === 'number' && detail.r > 0 && updated.r !== detail.r) {
      updated.r = detail.r;
      itemChanged = true;
    }
    if (typeof detail.runtime === 'number' && detail.runtime > 0 && updated.runtime !== detail.runtime) {
      updated.runtime = detail.runtime;
      itemChanged = true;
    }
    if (detail.dir && detail.dir !== 'Unknown' && (!updated.dir || updated.dir === 'Unknown')) {
      updated.dir = detail.dir;
      itemChanged = true;
    }
    if (detail.tagline && detail.tagline !== updated.tagline) { updated.tagline = detail.tagline; itemChanged = true; }
    if (detail.blurb && detail.blurb.length > (updated.blurb?.length || 0)) { updated.blurb = detail.blurb; itemChanged = true; }
    if (detail.castMembers?.length && !updated.castMembers?.length) {
      updated.castMembers = detail.castMembers;
      updated.cast = detail.cast || detail.castMembers.map((c) => c.name).join(', ');
      itemChanged = true;
    }
    if (detail.watchProviders?.length && !updated.watchProviders?.length) {
      updated.watchProviders = detail.watchProviders;
      if (detail.watchUrl) updated.watchUrl = detail.watchUrl;
      itemChanged = true;
    }
    if (detail.trailerUrl && !updated.trailerUrl) { updated.trailerUrl = detail.trailerUrl; itemChanged = true; }
    if (detail.trailerYoutubeId && !updated.trailerYoutubeId) { updated.trailerYoutubeId = detail.trailerYoutubeId; itemChanged = true; }
    if (detail.reviews?.length && !updated.reviews?.length) { updated.reviews = detail.reviews; itemChanged = true; }

    if (!itemChanged) return m;
    changed = true;
    return updated;
  });
  return { list: changed ? next : list, changed };
};

const patchSessionStorageLists = (detail: MovieMetadataPatch): void => {
  for (const k of safeSessionStorage.keys()) {
    if (!k.endsWith(`_${CACHE_VERSION}`)) continue;
    const parsed = safeSessionStorage.getJson<Movie[] | null>(k, null);
    if (!Array.isArray(parsed) || parsed.length === 0) continue;
    const { list, changed } = patchListEntries(parsed, detail);
    if (changed) {
      safeSessionStorage.setJson(k, list);
    }
  }
};

export const broadcastMovieMetadataUpdate = (patch: MovieMetadataPatch): void => {
  if (!patch) return;

  // Keep TMDB detail sessionCache in sync so re-opening the modal shows updated live IMDb immediately
  const candidateTmdbId = patch.tmdbId ?? (patch.id && patch.id > 0 ? patch.id : undefined);
  if (candidateTmdbId) {
    const tmdbCached = sessionCache.get(`tmdb_${candidateTmdbId}`);
    if (tmdbCached) {
      const { list, changed } = patchListEntries([tmdbCached], patch);
      if (changed) sessionCache.set(`tmdb_${candidateTmdbId}`, list[0]);
    }
  }
  if (patch.imdbId) {
    const omdbCached = sessionCache.get(`omdb_${patch.imdbId}`);
    if (omdbCached) {
      const { list, changed } = patchListEntries([omdbCached], patch);
      if (changed) sessionCache.set(`omdb_${patch.imdbId}`, list[0]);
    }
  }

  patchSessionStorageLists(patch);

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(MOVIE_METADATA_UPDATED_EVENT, { detail: patch }));
    if (patch.imdbId && patch.imdbRating) {
      window.dispatchEvent(new CustomEvent('imdb_rating_updated', {
        detail: {
          imdbId: patch.imdbId,
          rating: patch.imdbRating,
          votes: patch.imdbVotes,
          numericRating: patch.r,
          tmdbId: candidateTmdbId,
          runtime: patch.runtime
        }
      }));
    }
  }
};

export const hasFreshLiveImdb = (imdbId?: string): boolean => {
  if (!imdbId) return false;
  const entry = memoryImdbIdMap.get(imdbId);
  if (!entry || entry.isFallback || !entry.rating) return false;
  return Date.now() - (entry.updatedAt || 0) < 120_000;
};

export const fetchLiveImdbRatingForMovie = async (
  imdbId: string,
  forceFresh = false
): Promise<{ rating?: string; votes?: string; numericRating?: number; runtime?: number; plot?: string; director?: string } | null> => {
  if (!imdbId || !/^tt\d{7,10}$/.test(imdbId)) return null;

  if (!forceFresh) {
    const pending = inFlightImdbById.get(imdbId);
    if (pending) return pending;
  }

  const run = (async (): Promise<{ rating?: string; votes?: string; numericRating?: number; runtime?: number; plot?: string; director?: string } | null> => {
    // 1. Live /api/imdb-rating (OMDb-first on server) always runs before static fallback
    try {
      const res = await fetchWithTimeout(
        `/api/imdb-rating?id=${encodeURIComponent(imdbId)}`,
        forceFresh ? { cache: 'no-store' } : {},
        5000
      ).catch(() => null);
      if (res && res.ok) {
        const data = await res.json().catch(() => null);
        const formatted = formatImdbRatingValue(data?.numericRating ?? data?.rating);
        if (data && data.ok && formatted) {
          const runtimeVal = typeof data.runtime === 'number' && data.runtime > 0 ? data.runtime : undefined;
          const dirVal = typeof data.director === 'string' && data.director.trim() ? data.director.trim() : undefined;
          const plotVal = typeof data.plot === 'string' && data.plot.trim() ? data.plot.trim() : undefined;
          const result = {
            rating: formatted.rating,
            votes: data.votes as string | undefined,
            numericRating: formatted.numericRating,
            runtime: runtimeVal,
            plot: plotVal,
            director: dirVal
          };
          syncImdbEntryInMemory({
            rating: formatted.rating,
            votes: data.votes as string | undefined,
            numericRating: formatted.numericRating,
            runtime: runtimeVal,
            dir: dirVal,
            imdbId,
            updatedAt: Date.now(),
            isFallback: Boolean(data.fallback)
          }, undefined, undefined, true);
          return result;
        }
      }
    } catch (err) {
      console.warn('[api] /api/imdb-rating lookup failed:', err);
    }

    // 2. Live OMDb server proxy fallback
    try {
      const oRes = await fetchWithTimeout(omdbProxyUrl({ i: imdbId }), {}, 10000).catch(() => null);
      if (oRes && oRes.ok) {
        const oData = await oRes.json().catch(() => null);
        const formatted = formatImdbRatingValue(oData?.imdbRating);
        if (oData && oData.Response !== 'False' && formatted) {
          const votes = oData.imdbVotes && oData.imdbVotes !== 'N/A' ? formatImdbVoteCount(oData.imdbVotes) : undefined;
          const result = {
            rating: formatted.rating,
            votes,
            numericRating: formatted.numericRating
          };
          syncImdbEntryInMemory({
            ...result,
            rating: formatted.rating,
            numericRating: formatted.numericRating,
            runtime: parseRuntime(oData.Runtime) || undefined,
            dir: (oData.Director && oData.Director !== 'N/A') ? oData.Director : undefined,
            imdbId,
            updatedAt: Date.now(),
            isFallback: false
          }, undefined, undefined, true);
          return result;
        }
      }
    } catch (err) {
      console.warn('[api] /api/omdb lookup failed:', err);
    }

    // 3. Last-resort static snapshot fallback via shared loadStaticImdbCache() (never fetched directly here)
    await loadStaticImdbCache();
    const cached = memoryImdbIdMap.get(imdbId);
    if (cached && cached.numericRating > 0 && cached.rating) {
      return {
        rating: cached.rating,
        votes: cached.votes,
        numericRating: cached.numericRating
      };
    }

    return null;
  })().finally(() => {
    if (!forceFresh) {
      inFlightImdbById.delete(imdbId);
    }
  });

  if (!forceFresh) {
    inFlightImdbById.set(imdbId, run);
  }
  return run;
};

// ─── Parse OMDb response → Movie ──────────────────────────────────────────────
const parseOMDb = (data: OmdbMoviePayload | null | undefined, index: number): Movie | null => {
  if (!data || data.Response === 'False' || !data.Title) return null;
  const rawId = data.imdbID?.replace('tt', '');
  const id = rawId ? parseInt(rawId) || (Date.now() + index) : Date.now() + index;
  const genre = data.Genre || 'Drama';
  const hasValidImdb = Boolean(data.imdbRating && data.imdbRating !== 'N/A');
  const rating = hasValidImdb ? parseFloat(data.imdbRating!) : 0;
  const imdbRating = hasValidImdb ? String(data.imdbRating) : undefined;
  const imdbVotes = data.imdbVotes && data.imdbVotes !== 'N/A' ? formatImdbVoteCount(data.imdbVotes) : undefined;
  const poster = upgradePosterUrl(data.Poster);
  const tagline = data.Awards && data.Awards !== 'N/A'
    ? data.Awards.split('.')[0]
    : `${genre} · ${data.Year}`;

  const actorsStr = (data.Actors && data.Actors !== 'N/A') ? data.Actors : undefined;
  const castMembers: CastMember[] = actorsStr
    ? actorsStr.split(',').map((name: string) => ({ name: name.trim() }))
    : [];

  const { providers, watchUrl } = generateWatchProviders(data.Title);

  return {
    id,
    imdbId: data.imdbID,
    imdbRating,
    imdbVotes,
    t: data.Title,
    y: parseInt(data.Year || '0') || 0,
    g: genre, r: rating,
    runtime: parseRuntime(data.Runtime),
    dir: (data.Director && data.Director !== 'N/A') ? data.Director : 'Unknown',
    cast: actorsStr,
    castMembers,
    tagline,
    blurb: (data.Plot && data.Plot !== 'N/A') ? data.Plot : 'No description available.',
    mood: genreToMood(genre),
    motif: genreToMotif(genre),
    img: poster,
    trailerUrl: '', // populated separately via TMDB
    reviews: [],
    watchProviders: providers,
    watchUrl,
  };
};

// ─── Parse TMDB response → Movie ──────────────────────────────────────────────
const parseTMDb = (data: TmdbMovieDetail | null | undefined, index: number): Movie | null => {
  if (!data || !data.title) return null;

  // Genre: full details endpoint has data.genres[], search results have data.genre_ids[]
  const genre_ids = data.genres ? data.genres.map((g) => g.id) : (data.genre_ids || []);
  const genre = data.genres?.[0]?.name
    || (data.genre_ids?.[0] ? tmdbGenreName(data.genre_ids[0]) : 'Drama');

  const poster = data.poster_path
    ? formatPosterUrl(data.poster_path, 'w500')
    : (data.backdrop_path ? formatPosterUrl(data.backdrop_path, 'w500') : undefined);
  const releaseDateStr = resolveCanonicalReleaseDate(data);
  const year   = extractYearFromReleaseDate(releaseDateStr, 0);
  const unreleased = isMovieUnreleased(releaseDateStr, year);
  const rating = !unreleased && data.vote_average ? parseFloat(data.vote_average.toFixed(1)) : 0;
  const director = data.credits?.crew?.find((c) => c.job === 'Director')?.name || 'Unknown';
  const castMembers: CastMember[] = data.credits?.cast?.slice(0, 12).map((c) => ({
    id: c.id,
    name: c.name,
    character: c.character || undefined,
    photo: c.profile_path ? `https://image.tmdb.org/t/p/w342${c.profile_path}` : undefined,
  })) || [];
  const cast = castMembers.length > 0 ? castMembers.map(c => c.name).join(', ') : undefined;

  const { providers, watchUrl } = generateWatchProviders(
    data.title,
    data['watch/providers'] || data.watch_providers
  );

  const imdbId = data.imdb_id || data.external_ids?.imdb_id || undefined;

  const rawReviews = data.reviews?.results || [];
  const reviews: Review[] = Array.isArray(rawReviews) && rawReviews.length > 0
    ? rawReviews.slice(0, 10).map((r) => ({
        author: r.author || r.author_details?.username || 'Verified Critic',
        text: (r.content || '').replace(/\r\n/g, '\n').trim(),
        rating: r.author_details?.rating
          ? Math.max(1, Math.min(5, Math.round(r.author_details.rating / 2)))
          : (Math.max(1, Math.min(5, Math.round(rating / 2))) || 4),
      }))
    : [];

  const pickedEmbedUrl = pickTrailerKey(data.videos?.results, data.title);
  const pickedId = pickedEmbedUrl ? extractYoutubeVideoId(pickedEmbedUrl) : '';
  const fallbackKey = !pickedId ? pickCleanTrailerKey(data.videos?.results) : '';
  const trailerYoutubeId = pickedId || fallbackKey || undefined;
  const trailerUrl = trailerYoutubeId
    ? `https://www.youtube-nocookie.com/embed/${trailerYoutubeId}?rel=0&modestbranding=1&enablejsapi=1`
    : '';

  return {
    id: data.id || Date.now() + index,
    tmdbId: typeof data.id === 'number' ? data.id : undefined,
    imdbId,
    t: data.title, y: year, releaseDate: releaseDateStr, g: genre, genre_ids, r: rating,
    runtime: data.runtime || 0,
    dir: director,
    cast,
    castMembers,
    tagline: data.tagline || `${genre} · ${year}`,
    blurb: (data.overview && typeof data.overview === 'string') ? data.overview.trim() : '',
    mood: genreToMood(genre),
    motif: genreToMotif(genre),
    lang: data.original_language || undefined,
    img: poster,
    trailerYoutubeId,
    trailerUrl,
    reviews,
    watchProviders: providers,
    watchUrl,
  };
};

// ─── In-memory session caches & in-flight deduplication ───────────────────────
const sessionCache = new Map<string, Movie | null>();
const listSessionCache = new Map<string, Movie[]>();
const inFlightMovieCache = new Map<string, Promise<Movie | null>>();
const trailerMemoryCache = new Map<string, string | null>();
export interface TrailerFallbackSources {
  videoId: string | null;
  vimeoId: string | null;
  dailymotionId: string | null;
}
const trailerFallbackCache = new Map<string, TrailerFallbackSources>();
const inFlightTrailerFallbackCache = new Map<string, Promise<TrailerFallbackSources>>();
const inFlightTrailerCache = new Map<string, Promise<string | null>>();

export const fetchTrailerVideoId = async ({
  title,
  year,
  tmdbId,
  imdbId
}: {
  title?: string;
  year?: string | number;
  tmdbId?: number | string;
  imdbId?: string;
}): Promise<string | null> => {
  const cleanTmdb = tmdbId !== undefined && /^\d{1,10}$/.test(String(tmdbId).trim()) ? String(tmdbId).trim() : '';
  const rawImdb = imdbId || (!cleanTmdb && typeof tmdbId === 'string' && /^tt\d{5,12}$/.test(tmdbId.trim()) ? tmdbId.trim() : '');
  const cleanImdb = /^tt\d{5,12}$/.test(rawImdb) ? rawImdb : '';
  const cleanTitle = (title || '').trim();
  const cleanYear = year ? String(year).replace(/\D/g, '').slice(0, 4) : '';
  if (!cleanTmdb && !cleanImdb && !cleanTitle) return null;

  const key = cleanTmdb
    ? `tmdb:${cleanTmdb}`
    : (cleanImdb ? `imdb:${cleanImdb}` : `title:${cleanTitle.toLowerCase()}:${cleanYear}`);

  if (trailerMemoryCache.has(key)) {
    return trailerMemoryCache.get(key) ?? null;
  }
  const pending = inFlightTrailerCache.get(key);
  if (pending) return pending;

  const params = new URLSearchParams();
  if (cleanTitle) params.set('title', cleanTitle);
  if (cleanYear) params.set('year', cleanYear);
  if (cleanTmdb) params.set('tmdbId', cleanTmdb);
  if (cleanImdb) params.set('imdbId', cleanImdb);

  const run = fetchWithTimeout(`/api/trailer?${params.toString()}`, {}, 6500)
    .then(async (res) => {
      if (!res.ok) return null;
      const data = await res.json().catch(() => null);
      const videoId = typeof data?.videoId === 'string' && data.videoId ? data.videoId : null;
      if (videoId) trailerMemoryCache.set(key, videoId);
      return videoId;
    })
    .catch((err) => {
      console.warn('[api] Trailer lookup failed:', err);
      return null;
    })
    .finally(() => {
      inFlightTrailerCache.delete(key);
    });

  inFlightTrailerCache.set(key, run);
  return run;
};

export const fetchTrailerFallbackSources = async ({
  title,
  year,
  tmdbId,
  imdbId
}: {
  title?: string;
  year?: string | number;
  tmdbId?: number | string;
  imdbId?: string;
}): Promise<TrailerFallbackSources> => {
  const empty: TrailerFallbackSources = { videoId: null, vimeoId: null, dailymotionId: null };
  const cleanTmdb = tmdbId !== undefined && /^\d{1,10}$/.test(String(tmdbId).trim()) ? String(tmdbId).trim() : '';
  const rawImdb = imdbId || (!cleanTmdb && typeof tmdbId === 'string' && /^tt\d{5,12}$/.test(tmdbId.trim()) ? tmdbId.trim() : '');
  const cleanImdb = /^tt\d{5,12}$/.test(rawImdb) ? rawImdb : '';
  const cleanTitle = (title || '').trim();
  const cleanYear = year ? String(year).replace(/\D/g, '').slice(0, 4) : '';
  if (!cleanTmdb && !cleanImdb && !cleanTitle) return empty;

  const key = `fb:${cleanTmdb || cleanImdb || `${cleanTitle.toLowerCase()}:${cleanYear}`}`;
  if (trailerFallbackCache.has(key)) {
    return trailerFallbackCache.get(key) || empty;
  }
  const pending = inFlightTrailerFallbackCache.get(key);
  if (pending) return pending;

  const params = new URLSearchParams();
  if (cleanTitle) params.set('title', cleanTitle);
  if (cleanYear) params.set('year', cleanYear);
  if (cleanTmdb) params.set('tmdbId', cleanTmdb);
  if (cleanImdb) params.set('imdbId', cleanImdb);
  params.set('fallback', '1');

  const run = fetchWithTimeout(`/api/trailer?${params.toString()}`, {}, 7000)
    .then(async (res) => {
      if (!res.ok) return empty;
      const data = await res.json().catch(() => null);
      const result: TrailerFallbackSources = {
        videoId: typeof data?.videoId === 'string' && data.videoId ? data.videoId : null,
        vimeoId: typeof data?.vimeoId === 'string' && data.vimeoId ? data.vimeoId : null,
        dailymotionId: typeof data?.dailymotionId === 'string' && data.dailymotionId ? data.dailymotionId : null
      };
      if (result.videoId) {
        const ytKey = cleanTmdb ? `tmdb:${cleanTmdb}` : (cleanImdb ? `imdb:${cleanImdb}` : `title:${cleanTitle.toLowerCase()}:${cleanYear}`);
        trailerMemoryCache.set(ytKey, result.videoId);
      }
      trailerFallbackCache.set(key, result);
      return result;
    })
    .catch(() => empty)
    .finally(() => {
      inFlightTrailerFallbackCache.delete(key);
    });

  inFlightTrailerFallbackCache.set(key, run);
  return run;
};

// ─── Fetch a single movie by IMDB ID via OMDb + TMDB trailer ─────────────────
export const fetchMovieById = async (imdbId: string, index: number): Promise<Movie | null> => {
  const cacheKey = `omdb_${imdbId}`;
  if (sessionCache.has(cacheKey)) return sessionCache.get(cacheKey) ?? null;
  const pending = inFlightMovieCache.get(cacheKey);
  if (pending) return pending;

  const run = (async (): Promise<Movie | null> => {
    try {
      // 1. Fetch full movie details from server OMDb proxy
      const res = await fetchWithTimeout(omdbProxyUrl({ i: imdbId, plot: 'full' }), {}, 10000);
      if (!res.ok) throw new Error(`OMDb ${res.status}`);
      const data = await res.json();
      const movie = parseOMDb(data, index);
      if (!movie) { sessionCache.set(cacheKey, null); return null; }

      // 2. Fetch TMDB details + videos via proxy using IMDB external ID lookup
      try {
        const findRes = await fetchWithTimeout(
          tmdbProxyUrl(`find/${imdbId}`, { external_source: 'imdb_id' }),
          {},
          10000
        );
        if (findRes.ok) {
          const findData = await findRes.json();
          const tmdbId: number | undefined = findData.movie_results?.[0]?.id;
          if (tmdbId) {
            movie.tmdbId = tmdbId;
            const detailRes = await fetchWithTimeout(
              tmdbProxyUrl(`movie/${tmdbId}`, { append_to_response: 'release_dates,videos,credits,watch/providers,reviews' }),
              {},
              10000
            );
            if (detailRes.ok) {
              const detailData = await detailRes.json();
              if (detailData.runtime) movie.runtime = detailData.runtime;
              const canonicalDetailRel = resolveCanonicalReleaseDate(detailData);
              if (canonicalDetailRel) {
                movie.releaseDate = canonicalDetailRel;
                const relY = extractYearFromReleaseDate(canonicalDetailRel, movie.y);
                if (relY > 0) movie.y = relY;
              }
              if (detailData.tagline) movie.tagline = detailData.tagline;
              if (detailData.poster_path) {
                movie.img = formatPosterUrl(detailData.poster_path, 'w780');
              }
              if (detailData.credits?.cast?.length) {
                const members: CastMember[] = detailData.credits.cast.slice(0, 12).map((c: TmdbCastItem) => ({
                  id: c.id,
                  name: c.name,
                  character: c.character || undefined,
                  photo: c.profile_path ? `https://image.tmdb.org/t/p/w342${c.profile_path}` : undefined,
                }));
                movie.castMembers = members;
                movie.cast = members.map(c => c.name).join(', ');
              }
              if ((!movie.dir || movie.dir === 'Unknown') && detailData.credits?.crew?.length) {
                const dirObj = detailData.credits.crew.find((c: TmdbCrewItem) => c.job === 'Director');
                if (dirObj?.name) movie.dir = dirObj.name;
              }
              const trailerStr = pickTrailerKey(detailData.videos?.results, movie.t);
              const fallbackTrailerKey = !trailerStr ? pickCleanTrailerKey(detailData.videos?.results) : '';
              movie.trailerUrl = trailerStr || (fallbackTrailerKey ? `https://www.youtube-nocookie.com/embed/${fallbackTrailerKey}?rel=0&modestbranding=1&enablejsapi=1` : '');

              if (detailData['watch/providers']) {
                const { providers, watchUrl } = generateWatchProviders(movie.t, detailData['watch/providers']);
                if (providers.length > 0) movie.watchProviders = providers;
                if (watchUrl) movie.watchUrl = watchUrl;
              }

              if (Array.isArray(detailData.reviews?.results) && detailData.reviews.results.length > 0) {
                movie.reviews = detailData.reviews.results
                  .filter((r: TmdbReviewItem) => r && typeof r.content === 'string' && r.content.trim().length > 0)
                  .slice(0, 10)
                  .map((r: TmdbReviewItem) => {
                    const authRating = typeof r.author_details?.rating === 'number' && r.author_details.rating > 0
                      ? Math.max(1, Math.min(5, Math.round(r.author_details.rating / 2)))
                      : undefined;
                    return {
                      author: (r.author || r.author_details?.username || 'Reviewer').trim(),
                      text: (r.content || '').replace(/\r\n/g, '\n').trim(),
                      date: r.created_at ? new Date(r.created_at).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' }) : undefined,
                      rating: authRating,
                    };
                  });
              }
            }
          }
        }
      } catch (err) {
        console.warn('[api] TMDB enrichment fallback skipped:', err);
      }

      sessionCache.set(cacheKey, movie);
      return movie;
    } catch {
      return null;
    } finally {
      inFlightMovieCache.delete(cacheKey);
    }
  })();

  inFlightMovieCache.set(cacheKey, run);
  return run;
};

// ─── Fetch a single TMDB movie by its native TMDB ID (used in search & modal enrichment) ─────────
export const fetchTMDBMovieById = async (
  tmdbId: number | string,
  index: number = 0,
  options?: { skipBackgroundImdb?: boolean }
): Promise<Movie | null> => {
  const cacheKey = `tmdb_${tmdbId}`;
  if (sessionCache.has(cacheKey)) {
    const cached = sessionCache.get(cacheKey) ?? null;
    if (cached?.imdbId && !options?.skipBackgroundImdb && !hasFreshLiveImdb(cached.imdbId)) {
      fetchLiveImdbRatingForMovie(cached.imdbId, false).catch(() => {});
    }
    return cached;
  }
  const pending = inFlightMovieCache.get(cacheKey);
  if (pending) return pending;

  const run = (async (): Promise<Movie | null> => {
    try {
      let resolvedId: number | null = null;
      if (typeof tmdbId === 'string' && tmdbId.startsWith('tt')) {
        const findRes = await fetchWithTimeout(tmdbProxyUrl(`find/${tmdbId}`, { external_source: 'imdb_id' }), {}, 10000);
        if (findRes.ok) {
          const findData = await findRes.json();
          const found = findData.movie_results?.[0];
          if (found?.id) resolvedId = found.id;
        }
      } else {
        resolvedId = typeof tmdbId === 'number' ? tmdbId : parseInt(String(tmdbId), 10);
      }

      if (!resolvedId || isNaN(resolvedId)) {
        if (typeof tmdbId === 'string' && tmdbId.startsWith('tt')) {
          return await fetchMovieById(tmdbId, index);
        }
        return null;
      }

      const res = await fetchWithTimeout(
        tmdbProxyUrl(`movie/${resolvedId}`, { append_to_response: 'release_dates,external_ids,videos,credits,watch/providers,reviews' }),
        {},
        10000
      );
      if (res.status === 404) {
        sessionCache.set(cacheKey, null);
        return null;
      }
      if (!res.ok) throw new Error(`TMDB detail ${res.status}`);
      const data = await res.json();
      const movie = parseTMDb(data, index);
      if (!movie) { sessionCache.set(cacheKey, null); return null; }

      if (movie.imdbId) {
        indexTmdbIdForImdbId(movie.imdbId, movie.tmdbId ?? resolvedId);
        const cachedImdb = memoryImdbIdMap.get(movie.imdbId);
        if (cachedImdb && cachedImdb.numericRating > 0 && cachedImdb.rating) {
          movie.imdbRating = cachedImdb.rating;
          if (cachedImdb.votes) movie.imdbVotes = cachedImdb.votes;
          movie.r = cachedImdb.numericRating;
        }
      }

      sessionCache.set(cacheKey, movie);

      broadcastMovieMetadataUpdate({
        id: movie.id,
        tmdbId: movie.tmdbId ?? resolvedId,
        imdbId: movie.imdbId,
        releaseDate: movie.releaseDate,
        y: movie.y > 0 ? movie.y : undefined,
        g: movie.g,
        imdbRating: isMovieUnreleased(movie.releaseDate, movie.y) ? undefined : movie.imdbRating,
        imdbVotes: isMovieUnreleased(movie.releaseDate, movie.y) ? undefined : movie.imdbVotes,
        r: !isMovieUnreleased(movie.releaseDate, movie.y) && movie.imdbRating ? movie.r : undefined,
        runtime: movie.runtime > 0 ? movie.runtime : undefined,
        dir: movie.dir && movie.dir !== 'Unknown' ? movie.dir : undefined,
        tagline: movie.tagline,
        blurb: movie.blurb,
        castMembers: movie.castMembers,
        cast: movie.cast,
        watchProviders: movie.watchProviders,
        watchUrl: movie.watchUrl,
        trailerUrl: movie.trailerUrl,
        reviews: movie.reviews
      });

      const movieUnreleased = isMovieUnreleased(movie.releaseDate, movie.y);
      if (movieUnreleased) {
        movie.imdbRating = undefined;
        movie.imdbVotes = undefined;
        movie.r = 0;
      } else if (movie.imdbId && !options?.skipBackgroundImdb && !hasFreshLiveImdb(movie.imdbId)) {
        fetchLiveImdbRatingForMovie(movie.imdbId, false).catch(() => {});
      }

      return movie;
    } catch (err) {
      console.warn('[api] fetchTMDBMovieById error:', err);
      return null;
    } finally {
      inFlightMovieCache.delete(cacheKey);
    }
  })();

  inFlightMovieCache.set(cacheKey, run);
  return run;
};

// ─── Fetch an Actor's Details & Full Filmography ──────────────────────────────
export const fetchActorFilmography = async (actorIdOrName: number | string): Promise<ActorDetails | null> => {
  try {
    let personId: number | null = typeof actorIdOrName === 'number' && actorIdOrName > 0 ? actorIdOrName : null;
    let personName = typeof actorIdOrName === 'string' ? actorIdOrName.trim() : '';

    if (!personId && personName) {
      const searchRes = await fetchWithTimeout(tmdbProxyUrl('search/person', { query: personName }), {}, 10000);
      if (searchRes.ok) {
        const searchData = await searchRes.json();
        const first = searchData.results?.[0];
        if (first?.id) {
          personId = first.id;
          if (!personName) personName = first.name;
        }
      }
    }

    if (!personId) return null;

    const [personRes, creditsRes] = await Promise.all([
      fetchWithTimeout(tmdbProxyUrl(`person/${personId}`), {}, 10000),
      fetchWithTimeout(tmdbProxyUrl(`person/${personId}/movie_credits`), {}, 10000),
    ]);

    if (!creditsRes.ok) return null;

    const personData = personRes.ok ? await personRes.json() : null;
    const creditsData = await creditsRes.json();

    const castList: TmdbPersonCredit[] = Array.isArray(creditsData.cast) ? creditsData.cast : [];
    
    // Sort movies by vote_count (most famous first)
    const sortedMovies = castList
      .filter((m) => m.title && (m.poster_path || m.backdrop_path))
      .sort((a, b) => (b.vote_count || 0) - (a.vote_count || 0));

    // Convert top 40 entries to Movie objects
    const movies: Movie[] = sortedMovies.slice(0, 40).map((m, idx) => {
      const genre = m.genre_ids?.[0] ? tmdbGenreName(m.genre_ids[0]) : 'Drama';
      const year = m.release_date ? parseInt(m.release_date.split('-')[0]) : 0;
      const unreleased = isMovieUnreleased(m.release_date, year);
      const rating = (!unreleased && typeof m.vote_average === 'number' && m.vote_average > 0)
        ? parseFloat(m.vote_average.toFixed(1))
        : 0;
      const poster = m.poster_path ? formatPosterUrl(m.poster_path, 'w500') : undefined;

      return {
        id: m.id || Date.now() + idx,
        tmdbId: typeof m.id === 'number' ? m.id : undefined,
        t: m.title || 'Untitled',
        y: year,
        releaseDate: m.release_date || m.first_air_date || undefined,
        g: genre,
        r: rating,
        runtime: 0,
        dir: 'Unknown',
        tagline: m.character ? `Starred as "${m.character}"` : `${genre} · ${year}`,
        blurb: (m.overview && typeof m.overview === 'string') ? m.overview.trim() : '',
        mood: genreToMood(genre),
        motif: genreToMotif(genre),
        img: poster,
        trailerUrl: '',
        reviews: [],
      };
    });

    if (movies.length > 0) {
      await enrichMoviesWithLiveImdb(movies.slice(0, 16)).catch(() => {});
    }

    return {
      id: personId,
      name: personData?.name || personName,
      photo: personData?.profile_path ? `https://image.tmdb.org/t/p/w342${personData.profile_path}` : undefined,
      biography: personData?.biography || undefined,
      birthday: personData?.birthday || undefined,
      placeOfBirth: personData?.place_of_birth || undefined,
      knownForDepartment: personData?.known_for_department || 'Acting',
      movies,
    };
  } catch (err) {
    console.warn('Failed to fetch actor filmography:', err);
    return null;
  }
};

// ─── sessionStorage catalog cache (cleared on version bump) ──────────────────
const CACHE_VERSION = 'v13_strict_in_ott_theaters_relsync2';
let hasCleanedStaleSessionCache = false;

interface LiveImdbEntry {
  rating: string;
  votes?: string;
  numericRating: number;
  imdbId?: string;
  tmdbId?: number;
  runtime?: number;
  dir?: string;
  updatedAt?: number;
  isFallback?: boolean;
}

const memoryImdbTitleMap = new Map<string, LiveImdbEntry>();
const memoryImdbIdMap = new Map<string, LiveImdbEntry>();
const memoryTmdbIdMap = new Map<number, LiveImdbEntry>();
const memoryImdbIdToTitleKeys = new Map<string, Set<string>>();
const memoryImdbIdToTmdbIds = new Map<string, Set<number>>();
const inFlightTitleLookups = new Map<string, Promise<void>>();
const inFlightImdbById = new Map<string, Promise<{ rating?: string; votes?: string; numericRating?: number } | null>>();
let isLiveCacheLoaded = false;
let liveCachePromise: Promise<void> | null = null;
let omdbUnavailableUntil = 0;

function indexTitleKeyForId(imdbId: string | undefined, key: string) {
  if (!imdbId || !key) return;
  let keys = memoryImdbIdToTitleKeys.get(imdbId);
  if (!keys) {
    keys = new Set<string>();
    memoryImdbIdToTitleKeys.set(imdbId, keys);
  }
  keys.add(key);
}

function indexTmdbIdForImdbId(imdbId: string | undefined, tmdbId: number | undefined) {
  if (!imdbId || !tmdbId || tmdbId <= 0) return;
  let ids = memoryImdbIdToTmdbIds.get(imdbId);
  if (!ids) {
    ids = new Set<number>();
    memoryImdbIdToTmdbIds.set(imdbId, ids);
  }
  ids.add(tmdbId);
}

function syncImdbEntryInMemory(
  entry: LiveImdbEntry,
  cleanTitle?: string,
  year?: number | string,
  broadcast = false
) {
  if (entry.tmdbId && entry.tmdbId > 0) {
    memoryTmdbIdMap.set(entry.tmdbId, entry);
    if (entry.imdbId) indexTmdbIdForImdbId(entry.imdbId, entry.tmdbId);
  }
  if (entry.imdbId) {
    memoryImdbIdMap.set(entry.imdbId, entry);
    const knownKeys = memoryImdbIdToTitleKeys.get(entry.imdbId);
    if (knownKeys) {
      for (const k of knownKeys) {
        memoryImdbTitleMap.set(k, entry);
      }
    }
    const knownTmdbIds = memoryImdbIdToTmdbIds.get(entry.imdbId);
    if (knownTmdbIds) {
      for (const tid of knownTmdbIds) {
        memoryTmdbIdMap.set(tid, entry);
      }
    }
  }
  if (cleanTitle) {
    const yStr = year ? String(year).trim() : '';
    if (yStr) {
      const qualifiedKey = `${cleanTitle}|${yStr}`;
      memoryImdbTitleMap.set(qualifiedKey, entry);
      indexTitleKeyForId(entry.imdbId, qualifiedKey);
    } else {
      memoryImdbTitleMap.set(cleanTitle, entry);
      indexTitleKeyForId(entry.imdbId, cleanTitle);
    }
  }
  if (broadcast && entry.imdbId) {
    const linkedTmdbIds = memoryImdbIdToTmdbIds.get(entry.imdbId);
    if (linkedTmdbIds && linkedTmdbIds.size > 0) {
      for (const tid of linkedTmdbIds) {
        broadcastMovieMetadataUpdate({
          tmdbId: tid,
          imdbId: entry.imdbId,
          imdbRating: entry.rating,
          imdbVotes: entry.votes,
          r: entry.numericRating,
          runtime: entry.runtime,
          dir: entry.dir
        });
      }
    } else {
      broadcastMovieMetadataUpdate({
        tmdbId: entry.tmdbId,
        imdbId: entry.imdbId,
        imdbRating: entry.rating,
        imdbVotes: entry.votes,
        r: entry.numericRating,
        runtime: entry.runtime,
        dir: entry.dir
      });
    }
  }
}

export interface VerifiedMoviesApiPayload {
  ok?: boolean;
  fallback?: boolean;
  source?: string;
  meta?: { fetchedAt?: string };
  movies?: A24Film[];
}

const VERIFIED_MOVIES_SUCCESS_TTL_MS = 60_000;
const VERIFIED_MOVIES_FAILURE_TTL_MS = 5_000;
const verifiedMoviesApiCache = new Map<string, { data: VerifiedMoviesApiPayload | null; expiresAt: number }>();
const verifiedMoviesApiInFlight = new Map<string, Promise<VerifiedMoviesApiPayload | null>>();

export const _resetVerifiedMoviesApiCacheForTests = (): void => {
  verifiedMoviesApiCache.clear();
  verifiedMoviesApiInFlight.clear();
};

/**
 * Shared, in-flight coalesced client loader for /api/movies so IntroLoader,
 * MoviesGallery, and IMDb cache warmups share ONE single network request.
 */
export const fetchVerifiedMoviesApi = async (
  todayIso?: string,
  timeoutMs = 12000,
  forceRefresh = false
): Promise<VerifiedMoviesApiPayload | null> => {
  const iso = (todayIso && /^\d{4}-\d{2}-\d{2}$/.test(todayIso.trim()))
    ? todayIso.trim()
    : getDeviceToday().iso;

  if (!forceRefresh) {
    const cached = verifiedMoviesApiCache.get(iso);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.data;
    }
    const pending = verifiedMoviesApiInFlight.get(iso);
    if (pending) return pending;
  }

  const run = (async (): Promise<VerifiedMoviesApiPayload | null> => {
    try {
      const url = `/api/movies?today=${encodeURIComponent(iso)}`;
      let res = await fetchWithTimeout(url, {}, timeoutMs).catch(() => null);
      // Automatically retry once on transient network reset / timeout (res === null),
      // without double-firing when the server explicitly returned an HTTP status (e.g. 503).
      if (!res) {
        await new Promise((r) => setTimeout(r, 450));
        res = await fetchWithTimeout(url, {}, timeoutMs).catch(() => null);
      }
      if (!res || !res.ok) {
        verifiedMoviesApiCache.set(iso, { data: null, expiresAt: Date.now() + VERIFIED_MOVIES_FAILURE_TTL_MS });
        return null;
      }
      const contentType = (res.headers?.get?.('content-type') || '').toLowerCase();
      if (contentType.includes('text/html')) {
        verifiedMoviesApiCache.set(iso, { data: null, expiresAt: Date.now() + VERIFIED_MOVIES_FAILURE_TTL_MS });
        return null;
      }
      const data = (await res.json().catch(() => null)) as VerifiedMoviesApiPayload | null;
      if (data && Array.isArray(data.movies)) {
        verifiedMoviesApiCache.set(iso, { data, expiresAt: Date.now() + VERIFIED_MOVIES_SUCCESS_TTL_MS });
        return data;
      }
      verifiedMoviesApiCache.set(iso, { data: null, expiresAt: Date.now() + VERIFIED_MOVIES_FAILURE_TTL_MS });
      return null;
    } catch {
      verifiedMoviesApiCache.set(iso, { data: null, expiresAt: Date.now() + VERIFIED_MOVIES_FAILURE_TTL_MS });
      return null;
    } finally {
      verifiedMoviesApiInFlight.delete(iso);
    }
  })();

  verifiedMoviesApiInFlight.set(iso, run);
  return run;
};

export const loadStaticImdbCache = async (): Promise<void> => {
  if (isLiveCacheLoaded) return;
  if (liveCachePromise) return liveCachePromise;

  liveCachePromise = (async () => {
    try {
      const todayStr = getDeviceToday().iso;
      let loadedAnySource = false;
      // Share the coalesced /api/movies request so boot triggers only ONE network call
      const data = await fetchVerifiedMoviesApi(todayStr, 12000).catch(() => null);
      let dailyIsFallback = true;
      let dailyFetchedMs = 0;
      if (data) {
        loadedAnySource = true;
        dailyIsFallback = Boolean(data?.fallback);
        dailyFetchedMs = data?.meta?.fetchedAt ? new Date(data.meta.fetchedAt).getTime() : 0;
        if (Array.isArray(data?.movies)) {
          for (const m of data.movies) {
            if (isMovieUnreleased(m.releaseDate, m.year, m.status)) continue;
            const formatted = formatImdbRatingValue(m.rating ?? m.imdbRating);
            const parsedRuntime = typeof m.runtime === 'number' ? m.runtime : parseRuntime(m.runtime);
            const tmdbIdNum = typeof m.tmdbId === 'number' && m.tmdbId > 0 ? m.tmdbId : undefined;
            if (m.title && formatted) {
              const cleanTitle = m.title.toLowerCase().replace(/[^a-z0-9]/g, '');
              const entry: LiveImdbEntry = {
                rating: formatted.rating,
                votes: m.imdbVotes,
                numericRating: formatted.numericRating,
                imdbId: m.imdbId,
                tmdbId: tmdbIdNum,
                runtime: parsedRuntime > 0 ? parsedRuntime : undefined,
                dir: m.director && m.director !== 'Unknown' ? m.director : undefined,
                updatedAt: Number.isFinite(dailyFetchedMs) ? dailyFetchedMs : 0,
                isFallback: dailyIsFallback
              };
              syncImdbEntryInMemory(entry, cleanTitle, m.year);
            }
          }
        }
      }

      const liveRes = await fetchWithTimeout('/data/cache/imdb_ratings_live.json', {}, 10000).catch(() => null);
      if (liveRes && liveRes.ok) {
        loadedAnySource = true;
        const map = await liveRes.json().catch(() => null);
        if (map && typeof map === 'object') {
          for (const [id, val] of Object.entries(map as Record<string, Partial<LiveImdbEntry>>)) {
            const formatted = formatImdbRatingValue(val?.numericRating ?? val?.rating);
            if (val && formatted) {
              const existing = memoryImdbIdMap.get(id);
              const valUpdated = typeof val.updatedAt === 'number' ? val.updatedAt : 0;
              const existingUpdated = existing?.updatedAt || 0;
              const shouldOverride =
                !existing ||
                existing.isFallback ||
                valUpdated > existingUpdated;
              if (shouldOverride) {
                const entry: LiveImdbEntry = {
                  rating: formatted.rating,
                  votes: val.votes,
                  numericRating: formatted.numericRating,
                  imdbId: id,
                  tmdbId: existing?.tmdbId,
                  runtime: existing?.runtime,
                  dir: existing?.dir,
                  updatedAt: valUpdated,
                  isFallback: true
                };
                syncImdbEntryInMemory(entry);
              }
            }
          }
        }
      }
      if (loadedAnySource) {
        isLiveCacheLoaded = true;
      }
    } catch (err) {
      console.warn('[api] Static IMDb ratings cache load failed:', err);
    } finally {
      liveCachePromise = null;
    }
  })();

  return liveCachePromise;
};

const inFlightBatchImdbIds = new Map<string, Promise<void>>();

async function fetchBatchImdbRatings(imdbIds: string[]): Promise<void> {
  const uniqueIds = Array.from(new Set(
    imdbIds.filter((id) => /^tt\d{7,10}$/.test(id) && !hasFreshLiveImdb(id))
  ));
  if (uniqueIds.length === 0) return;

  const waitPromises: Promise<void>[] = [];
  const toFetch: string[] = [];
  for (const id of uniqueIds) {
    const existing = inFlightBatchImdbIds.get(id);
    if (existing) {
      waitPromises.push(existing);
    } else {
      toFetch.push(id);
    }
  }

  const CHUNK_SIZE = 10;
  const chunks: string[][] = [];
  for (let i = 0; i < toFetch.length; i += CHUNK_SIZE) {
    chunks.push(toFetch.slice(i, i + CHUNK_SIZE));
  }

  const fetchChunk = async (chunk: string[]): Promise<void> => {
    try {
      const res = await fetchWithTimeout(
        `/api/imdb-rating?ids=${encodeURIComponent(chunk.join(','))}`,
        {},
        9000
      ).catch(() => null);
      if (!res || !res.ok) return;
      const data = await res.json().catch(() => null);
      const ratings = data?.ok && data?.ratings && typeof data.ratings === 'object' ? data.ratings : null;
      if (!ratings) return;

      const now = Date.now();
      for (const [id, rawVal] of Object.entries(ratings as Record<string, Partial<LiveImdbEntry & { fallback?: boolean }>>)) {
        const formatted = formatImdbRatingValue(rawVal?.numericRating ?? rawVal?.rating);
        if (rawVal && formatted) {
          const rawObj = rawVal as Partial<LiveImdbEntry & { fallback?: boolean; director?: string }>;
          syncImdbEntryInMemory({
            rating: formatted.rating,
            votes: rawObj.votes,
            numericRating: formatted.numericRating,
            runtime: typeof rawObj.runtime === 'number' && rawObj.runtime > 0 ? rawObj.runtime : undefined,
            dir: typeof rawObj.director === 'string' && rawObj.director.trim() ? rawObj.director.trim() : undefined,
            imdbId: id,
            updatedAt: now,
            isFallback: Boolean(rawObj.fallback)
          }, undefined, undefined, false);
        }
      }
    } catch (err) {
      console.warn('[api] Batch IMDb lookup failed:', err);
    }
  };

  if (chunks.length > 0) {
    let chunkCursor = 0;
    const chunkPromises: Promise<void>[] = [];
    for (const chunk of chunks) {
      let resolveChunk!: () => void;
      const p = new Promise<void>((res) => { resolveChunk = res; });
      for (const id of chunk) inFlightBatchImdbIds.set(id, p);
      chunkPromises.push(p);
      (chunk as string[] & { _done?: () => void })._done = resolveChunk;
    }

    const workers = Array.from({ length: Math.min(2, chunks.length) }, async () => {
      while (chunkCursor < chunks.length) {
        const chunk = chunks[chunkCursor++] as string[] & { _done?: () => void };
        try {
          await fetchChunk(chunk);
        } finally {
          for (const id of chunk) inFlightBatchImdbIds.delete(id);
          chunk._done?.();
        }
      }
    });
    await Promise.allSettled([...workers, ...waitPromises, ...chunkPromises]);
    return;
  }

  if (waitPromises.length > 0) {
    await Promise.allSettled(waitPromises);
  }
}

interface PersistedCardRating {
  imdbId?: string;
  tmdbId?: number;
  releaseDate?: string;
  runtime?: number;
  rating?: string;
  votes?: string;
  numericRating?: number;
  unreleased?: boolean;
  updatedAt: number;
}

const CARD_RATINGS_LS_KEY = 'cx_card_ratings_v1';
const CARD_RATINGS_LS_TTL_MS = 6 * 60 * 60 * 1000;
const persistedCardRatingsByTmdb = new Map<number, PersistedCardRating>();
let hasLoadedPersistedCardRatings = false;
let persistRatingsFlushTimer: ReturnType<typeof setTimeout> | null = null;

function loadPersistedCardRatingsOnce(): void {
  if (hasLoadedPersistedCardRatings) return;
  hasLoadedPersistedCardRatings = true;
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const raw = window.localStorage.getItem(CARD_RATINGS_LS_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, PersistedCardRating> | null;
    if (!parsed || typeof parsed !== 'object') return;
    const now = Date.now();
    for (const [tidKey, val] of Object.entries(parsed)) {
      const tid = Number(tidKey);
      if (!Number.isFinite(tid) || tid <= 0 || !val || typeof val.updatedAt !== 'number') continue;
      if (now - val.updatedAt > CARD_RATINGS_LS_TTL_MS) continue;
      persistedCardRatingsByTmdb.set(tid, val);
      if (!val.unreleased && val.rating && val.numericRating && val.numericRating > 0) {
        const entry: LiveImdbEntry = {
          rating: val.rating,
          votes: val.votes,
          numericRating: val.numericRating,
          imdbId: val.imdbId,
          tmdbId: tid,
          runtime: val.runtime,
          updatedAt: val.updatedAt,
          isFallback: false
        };
        memoryTmdbIdMap.set(tid, entry);
        if (val.imdbId) {
          indexTmdbIdForImdbId(val.imdbId, tid);
          if (!memoryImdbIdMap.has(val.imdbId)) {
            memoryImdbIdMap.set(val.imdbId, entry);
          }
        }
      }
    }
  } catch {
    // Ignore storage quota/privacy mode errors
  }
}

function schedulePersistCardRatings(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  if (persistRatingsFlushTimer !== null) return;
  persistRatingsFlushTimer = setTimeout(() => {
    persistRatingsFlushTimer = null;
    try {
      const entries = Array.from(persistedCardRatingsByTmdb.entries())
        .sort((a, b) => b[1].updatedAt - a[1].updatedAt)
        .slice(0, 400);
      const obj: Record<string, PersistedCardRating> = {};
      for (const [tid, val] of entries) obj[String(tid)] = val;
      window.localStorage.setItem(CARD_RATINGS_LS_KEY, JSON.stringify(obj));
    } catch {
      // Ignore quota errors
    }
  }, 400);
}

function recordPersistedCardRating(tid: number, entry: PersistedCardRating): void {
  if (!Number.isFinite(tid) || tid <= 0) return;
  persistedCardRatingsByTmdb.set(tid, entry);
  schedulePersistCardRatings();
}

const inFlightBatchTmdbIds = new Map<number, Promise<void>>();
const resolvedBatchTmdbResults = new Map<number, PersistedCardRating>();
const TMDB_MICRO_BATCH_MS = 25;
const TMDB_BATCH_CHUNK_SIZE = 30;
const pendingMicroBatchTmdbIds = new Set<number>();
let pendingMicroBatchWaiters: Array<() => void> = [];
let pendingMicroBatchTimer: ReturnType<typeof setTimeout> | null = null;

function broadcastResolvedBatchRecord(tid: number, rec: PersistedCardRating): void {
  const yFromRel = rec.releaseDate ? parseInt(rec.releaseDate.slice(0, 4), 10) : 0;
  if (rec.unreleased) {
    broadcastMovieMetadataUpdate({
      tmdbId: tid,
      imdbId: rec.imdbId,
      releaseDate: rec.releaseDate,
      y: yFromRel > 1900 ? yFromRel : undefined,
      imdbRating: undefined,
      imdbVotes: undefined,
      r: 0,
      runtime: rec.runtime && rec.runtime > 0 ? rec.runtime : undefined,
    });
    return;
  }
  if (rec.rating && rec.numericRating && rec.numericRating > 0) {
    broadcastMovieMetadataUpdate({
      tmdbId: tid,
      imdbId: rec.imdbId,
      releaseDate: rec.releaseDate,
      y: yFromRel > 1900 ? yFromRel : undefined,
      imdbRating: rec.rating,
      imdbVotes: rec.votes,
      r: rec.numericRating,
      runtime: rec.runtime && rec.runtime > 0 ? rec.runtime : undefined,
    });
  }
}

async function runTmdbBatchChunk(chunk: number[]): Promise<void> {
  try {
    const sorted = [...chunk].sort((a, b) => a - b);
    const res = await fetchWithTimeout(
      `/api/imdb-rating?tmdbIds=${encodeURIComponent(sorted.join(','))}`,
      {},
      9000
    ).catch(() => null);
    if (!res || !res.ok) return;
    const data = await res.json().catch(() => null);
    const results = data?.ok && data?.results && typeof data.results === 'object' ? data.results : null;
    if (!results) return;

    const ts = Date.now();
    for (const [tidStr, raw] of Object.entries(results as Record<string, Partial<PersistedCardRating & { fallback?: boolean; director?: string }>>)) {
      const tid = Number(tidStr);
      if (!Number.isFinite(tid) || tid <= 0 || !raw) continue;
      const formatted = formatImdbRatingValue(raw.numericRating ?? raw.rating);
      const rec: PersistedCardRating = {
        tmdbId: tid,
        imdbId: typeof raw.imdbId === 'string' && /^tt\d{7,10}$/.test(raw.imdbId) ? raw.imdbId : undefined,
        releaseDate: typeof raw.releaseDate === 'string' && raw.releaseDate ? raw.releaseDate : undefined,
        runtime: typeof raw.runtime === 'number' && raw.runtime > 0 ? raw.runtime : undefined,
        rating: !raw.unreleased && formatted ? formatted.rating : undefined,
        votes: !raw.unreleased && typeof raw.votes === 'string' ? raw.votes : undefined,
        numericRating: !raw.unreleased && formatted ? formatted.numericRating : undefined,
        unreleased: Boolean(raw.unreleased),
        updatedAt: ts
      };
      resolvedBatchTmdbResults.set(tid, rec);
      if (rec.unreleased || (rec.rating && rec.numericRating)) {
        recordPersistedCardRating(tid, rec);
      }
      if (!rec.unreleased && rec.rating && rec.numericRating) {
        syncImdbEntryInMemory({
          rating: rec.rating,
          votes: rec.votes,
          numericRating: rec.numericRating,
          imdbId: rec.imdbId,
          tmdbId: tid,
          runtime: rec.runtime,
          dir: typeof raw.director === 'string' && raw.director.trim() ? raw.director.trim() : undefined,
          updatedAt: ts,
          isFallback: Boolean(raw.fallback)
        }, undefined, undefined, false);
      }
      broadcastResolvedBatchRecord(tid, rec);
    }
  } catch (err) {
    console.warn('[api] Batch TMDB->IMDb rating lookup failed:', err);
  }
}

function flushMicroBatchTmdbIds(): void {
  pendingMicroBatchTimer = null;
  const ids = Array.from(pendingMicroBatchTmdbIds).sort((a, b) => a - b);
  const waiters = pendingMicroBatchWaiters;
  pendingMicroBatchTmdbIds.clear();
  pendingMicroBatchWaiters = [];

  if (ids.length === 0) {
    for (const w of waiters) w();
    return;
  }

  const chunks: number[][] = [];
  for (let i = 0; i < ids.length; i += TMDB_BATCH_CHUNK_SIZE) {
    chunks.push(ids.slice(i, i + TMDB_BATCH_CHUNK_SIZE));
  }

  const chunkMeta = chunks.map((chunk) => {
    let done!: () => void;
    const promise = new Promise<void>((r) => { done = r; });
    for (const id of chunk) inFlightBatchTmdbIds.set(id, promise);
    return { chunk, promise, done };
  });

  let cursor = 0;
  const workers = Array.from({ length: Math.min(4, chunkMeta.length) }, async () => {
    while (cursor < chunkMeta.length) {
      const entry = chunkMeta[cursor++];
      try {
        await runTmdbBatchChunk(entry.chunk);
      } finally {
        for (const id of entry.chunk) inFlightBatchTmdbIds.delete(id);
        entry.done();
      }
    }
  });

  void Promise.allSettled(workers).finally(() => {
    for (const w of waiters) w();
  });
}

async function fetchBatchRatingsByTmdbIds(tmdbIds: number[]) {
  loadPersistedCardRatingsOnce();
  const out = new Map<number, PersistedCardRating>();
  const uniqueIds = Array.from(new Set(tmdbIds.filter((id) => Number.isFinite(id) && id > 0)));
  if (uniqueIds.length === 0) return out;

  const waitPromises: Promise<void>[] = [];
  let queuedAny = false;
  const now = Date.now();

  for (const tid of uniqueIds) {
    const cached = resolvedBatchTmdbResults.get(tid) || persistedCardRatingsByTmdb.get(tid);
    if (cached && now - cached.updatedAt < CARD_RATINGS_LS_TTL_MS && (cached.unreleased || (cached.rating && cached.numericRating))) {
      out.set(tid, cached);
      continue;
    }
    const existing = inFlightBatchTmdbIds.get(tid);
    if (existing) {
      waitPromises.push(existing);
    } else {
      pendingMicroBatchTmdbIds.add(tid);
      queuedAny = true;
    }
  }

  if (queuedAny) {
    const batchDone = new Promise<void>((resolve) => {
      pendingMicroBatchWaiters.push(resolve);
    });
    waitPromises.push(batchDone);
    if (pendingMicroBatchTimer === null) {
      pendingMicroBatchTimer = setTimeout(flushMicroBatchTmdbIds, TMDB_MICRO_BATCH_MS);
    }
  }

  if (waitPromises.length > 0) {
    await Promise.allSettled(waitPromises);
  }

  for (const tid of uniqueIds) {
    const rec = resolvedBatchTmdbResults.get(tid) || persistedCardRatingsByTmdb.get(tid);
    if (rec) out.set(tid, rec);
  }
  return out;
}

export const enrichMoviesWithLiveImdb = async (movies: Movie[]): Promise<Movie[]> => {
  if (!movies || movies.length === 0) return movies;
  loadPersistedCardRatingsOnce();
  // Fire static cache load in parallel; only block upfront when movies lack tmdbId (title/imdbId-only path)
  const staticCachePromise = loadStaticImdbCache();
  const hasNonTmdbOrPrelinked = movies.some((m) => m && (!(typeof m.tmdbId === 'number' && m.tmdbId > 0) || Boolean(m.imdbId)));
  if (hasNonTmdbOrPrelinked) {
    await staticCachePromise;
  }

  const copyEntryToMovie = (m: Movie, entry: LiveImdbEntry) => {
    m.imdbRating = entry.rating;
    if (entry.votes) m.imdbVotes = entry.votes;
    m.r = entry.numericRating;
    if (!m.imdbId && entry.imdbId) m.imdbId = entry.imdbId;
    if (!m.tmdbId && entry.tmdbId) m.tmdbId = entry.tmdbId;
    if ((!m.runtime || m.runtime <= 0) && entry.runtime && entry.runtime > 0) m.runtime = entry.runtime;
    if ((!m.dir || m.dir === 'Unknown') && entry.dir) m.dir = entry.dir;
  };

  const isExactOmdbMatch = (m: Movie, data: OmdbMoviePayload | null): boolean => {
    if (!data || data.Response === 'False') return false;
    if (data.Type && String(data.Type).toLowerCase() !== 'movie') return false;
    const omdbYear = parseInt(String(data.Year || '').match(/\d{4}/)?.[0] || '0', 10);
    if (m.y && m.y > 1900 && omdbYear > 1900 && Math.abs(omdbYear - m.y) > 1) return false;
    const cleanM = (m.t || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const cleanO = String(data.Title || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    if (cleanM && cleanO && cleanM !== cleanO) return false;
    return true;
  };

  const unresolved: Movie[] = [];

  for (const m of movies) {
    if (!m) continue;
    // Never enrich or show ratings for unreleased movies
    if (isMovieUnreleased(m.releaseDate, m.y)) {
      m.imdbRating = undefined;
      m.imdbVotes = undefined;
      m.r = 0;
      continue;
    }
    // 1. Direct IMDb / TMDB ID match - short-circuit on fresh live rating; paint fallback immediately while refreshing
    let matchedCached = false;
    if (m.imdbId && memoryImdbIdMap.has(m.imdbId)) {
      const hit = memoryImdbIdMap.get(m.imdbId)!;
      copyEntryToMovie(m, hit);
      matchedCached = true;
      if (!hit.isFallback) {
        broadcastMovieMetadataUpdate({
          tmdbId: m.tmdbId ?? m.id,
          imdbId: m.imdbId,
          releaseDate: m.releaseDate,
          y: m.y > 0 ? m.y : undefined,
          imdbRating: m.imdbRating,
          imdbVotes: m.imdbVotes,
          r: m.r,
          runtime: m.runtime > 0 ? m.runtime : undefined,
        });
        continue;
      }
    }
    if (!matchedCached && m.tmdbId && memoryTmdbIdMap.has(m.tmdbId)) {
      const hit = memoryTmdbIdMap.get(m.tmdbId)!;
      copyEntryToMovie(m, hit);
      matchedCached = true;
      if (!hit.isFallback) {
        broadcastMovieMetadataUpdate({
          tmdbId: m.tmdbId ?? m.id,
          imdbId: m.imdbId,
          releaseDate: m.releaseDate,
          y: m.y > 0 ? m.y : undefined,
          imdbRating: m.imdbRating,
          imdbVotes: m.imdbVotes,
          r: m.r,
          runtime: m.runtime > 0 ? m.runtime : undefined,
        });
        continue;
      }
    }

    // 2. Strict title+year match - short-circuit on fresh live entry; paint fallback immediately while refreshing
    const cleanTitle = (m.t || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const qualifiedKey = m.y ? `${cleanTitle}|${m.y}` : '';
    const titleHit = qualifiedKey
      ? memoryImdbTitleMap.get(qualifiedKey)
      : (cleanTitle ? memoryImdbTitleMap.get(cleanTitle) : undefined);
    if (titleHit) {
      copyEntryToMovie(m, titleHit);
      matchedCached = true;
      if (!titleHit.isFallback) {
        broadcastMovieMetadataUpdate({
          tmdbId: m.tmdbId ?? m.id,
          imdbId: m.imdbId,
          releaseDate: m.releaseDate,
          y: m.y > 0 ? m.y : undefined,
          imdbRating: m.imdbRating,
          imdbVotes: m.imdbVotes,
          r: m.r,
          runtime: m.runtime > 0 ? m.runtime : undefined,
        });
        continue;
      }
    }

    if (matchedCached && m.imdbRating) {
      broadcastMovieMetadataUpdate({
        tmdbId: m.tmdbId ?? m.id,
        imdbId: m.imdbId,
        releaseDate: m.releaseDate,
        y: m.y > 0 ? m.y : undefined,
        imdbRating: m.imdbRating,
        imdbVotes: m.imdbVotes,
        r: m.r,
        runtime: m.runtime > 0 ? m.runtime : undefined,
      });
    }

    unresolved.push(m);
  }

  // 3. Primary path for TMDB-backed movies (Showing, Search, Explore):
  //    Coalesce all unique TMDB IDs across concurrent rails into 25-ID sorted micro-batches.
  //    Each chunk broadcasts ratings to MovieCards immediately on arrival; falls back to
  //    fetchTMDBMovieById only for IDs not resolved by the batch endpoint.
  const tmdbBacked = unresolved.filter((m) => typeof m.tmdbId === 'number' && m.tmdbId > 0);
  if (tmdbBacked.length > 0) {
    const allTmdbIds = Array.from(new Set(tmdbBacked.map((m) => m.tmdbId!)));
    const batchResults = await fetchBatchRatingsByTmdbIds(allTmdbIds);

    const fallbackMovies: Movie[] = [];
    for (const m of tmdbBacked) {
      const rec = batchResults.get(m.tmdbId!);
      if (!rec) {
        fallbackMovies.push(m);
        continue;
      }
      if (rec.imdbId) {
        m.imdbId = rec.imdbId;
        indexTmdbIdForImdbId(rec.imdbId, m.tmdbId!);
      }
      if (rec.releaseDate) {
        m.releaseDate = rec.releaseDate;
        const yFromRel = parseInt(rec.releaseDate.slice(0, 4), 10);
        if (yFromRel > 1900) m.y = yFromRel;
      }
      if (rec.runtime && rec.runtime > 0 && (!m.runtime || m.runtime <= 0)) {
        m.runtime = rec.runtime;
      }

      if (rec.unreleased || isMovieUnreleased(m.releaseDate, m.y)) {
        m.imdbRating = undefined;
        m.imdbVotes = undefined;
        m.r = 0;
        continue;
      }

      if (rec.rating && rec.numericRating && rec.numericRating > 0) {
        m.imdbRating = rec.rating;
        if (rec.votes) m.imdbVotes = rec.votes;
        m.r = rec.numericRating;
        const cleanTitle = (m.t || '').toLowerCase().replace(/[^a-z0-9]/g, '');
        syncImdbEntryInMemory({
          rating: rec.rating,
          votes: rec.votes,
          numericRating: rec.numericRating,
          imdbId: m.imdbId,
          tmdbId: m.tmdbId,
          runtime: m.runtime > 0 ? m.runtime : undefined,
          updatedAt: rec.updatedAt || Date.now(),
          isFallback: false
        }, cleanTitle, m.y, false);
      }
    }

    // Graceful fallback (e.g., if batch endpoint was unavailable or mocked in tests)
    if (fallbackMovies.length > 0) {
      await staticCachePromise;
      const fallbackTmdbIds = Array.from(new Set(fallbackMovies.map((m) => m.tmdbId!)));
      const resolvedDetails = new Map<number, Movie>();
      await Promise.allSettled(
        fallbackTmdbIds.map(async (tid) => {
          const full = await fetchTMDBMovieById(tid, 0, { skipBackgroundImdb: true }).catch(() => null);
          if (full) resolvedDetails.set(tid, full);
        })
      );

      const missingImdbIdSet = new Set<string>();
      for (const m of fallbackMovies) {
        const full = resolvedDetails.get(m.tmdbId!);
        if (!full) continue;
        if (full.imdbId) {
          m.imdbId = full.imdbId;
          indexTmdbIdForImdbId(full.imdbId, m.tmdbId!);
        }
        if (full.releaseDate) m.releaseDate = full.releaseDate;
        if (full.y > 0) m.y = full.y;
        if (full.g && (!m.g || m.g === 'Drama')) m.g = full.g;
        if (full.runtime > 0 && (!m.runtime || m.runtime <= 0)) m.runtime = full.runtime;
        if (full.dir && full.dir !== 'Unknown' && (!m.dir || m.dir === 'Unknown')) m.dir = full.dir;

        if (isMovieUnreleased(m.releaseDate, m.y)) {
          m.imdbRating = undefined;
          m.imdbVotes = undefined;
          m.r = 0;
          continue;
        }

        const cachedLive = m.imdbId ? memoryImdbIdMap.get(m.imdbId) : undefined;
        if (cachedLive && !cachedLive.isFallback && hasFreshLiveImdb(m.imdbId)) {
          copyEntryToMovie(m, cachedLive);
        } else if (m.imdbId && /^tt\d{7,10}$/.test(m.imdbId)) {
          if (cachedLive) copyEntryToMovie(m, cachedLive);
          missingImdbIdSet.add(m.imdbId);
        }
      }

      const missingImdbIds = Array.from(missingImdbIdSet);
      if (missingImdbIds.length > 0) {
        await fetchBatchImdbRatings(missingImdbIds);
        for (const m of fallbackMovies) {
          if (isMovieUnreleased(m.releaseDate, m.y)) continue;
          if (m.imdbId && memoryImdbIdMap.has(m.imdbId)) {
            const entry = memoryImdbIdMap.get(m.imdbId)!;
            const cleanTitle = (m.t || '').toLowerCase().replace(/[^a-z0-9]/g, '');
            syncImdbEntryInMemory(
              { ...entry, tmdbId: m.tmdbId, runtime: m.runtime > 0 ? m.runtime : entry.runtime },
              cleanTitle,
              m.y,
              true
            );
            copyEntryToMovie(m, entry);
          }
        }
      }
    }
  }
  await staticCachePromise;

  // 4. Fallback ONLY for non-TMDB movies (no tmdbId & no imdbId): strict exact-title + year + movie-type OMDb lookup
  const nonTmdbUnresolved = unresolved.filter(
    (m) => !(typeof m.tmdbId === 'number' && m.tmdbId > 0) && !m.imdbId && !(m.imdbRating && m.imdbRating !== 'N/A')
  );
  if (nonTmdbUnresolved.length > 0 && Date.now() >= omdbUnavailableUntil) {
    const pendingLookups: Promise<void>[] = [];
    for (const m of nonTmdbUnresolved) {
      const cleanTitle = (m.t || '').toLowerCase().replace(/[^a-z0-9]/g, '');
      if (!cleanTitle) continue;
      const rawTitleKey = `${(m.t || '').trim().toLowerCase()}|${m.y || ''}`;
      let lookupPromise = inFlightTitleLookups.get(rawTitleKey);
      if (!lookupPromise) {
        lookupPromise = (async () => {
          try {
            if (Date.now() < omdbUnavailableUntil) return;
            const res = await fetchWithTimeout(
              omdbProxyUrl({ t: m.t.trim(), y: m.y || undefined }),
              {},
              4000
            ).catch(() => null);
            if (!res) return;
            if (res.status === 503) {
              omdbUnavailableUntil = Date.now() + 60_000;
              return;
            }
            if (!res.ok) return;
            const data = (await res.json().catch(() => null)) as OmdbMoviePayload | null;
            if (!isExactOmdbMatch(m, data)) return;
            const formatted = formatImdbRatingValue(data?.imdbRating);
            if (formatted) {
              const votes = data?.imdbVotes && data.imdbVotes !== 'N/A' ? formatImdbVoteCount(data.imdbVotes) : undefined;
              syncImdbEntryInMemory({
                rating: formatted.rating,
                votes,
                numericRating: formatted.numericRating,
                imdbId: data?.imdbID,
                runtime: parseRuntime(data?.Runtime) || undefined,
                dir: (data?.Director && data.Director !== 'N/A') ? data.Director : undefined,
                updatedAt: Date.now(),
                isFallback: false
              }, cleanTitle, m.y);
            }
          } catch (err) {
            console.warn('[api] OMDb title enrichment failed:', err);
          } finally {
            inFlightTitleLookups.delete(rawTitleKey);
          }
        })();
        inFlightTitleLookups.set(rawTitleKey, lookupPromise);
      }

      pendingLookups.push(
        lookupPromise.then(() => {
          const qualifiedKey = m.y ? `${cleanTitle}|${m.y}` : cleanTitle;
          const resolved = memoryImdbTitleMap.get(qualifiedKey);
          if (resolved) copyEntryToMovie(m, resolved);
        })
      );
    }
    if (pendingLookups.length > 0) {
      await Promise.allSettled(pendingLookups);
    }
  }

  return movies;
};

const loadCached = (key: string): Movie[] | null => {
  if (!hasCleanedStaleSessionCache) {
    hasCleanedStaleSessionCache = true;
    for (const k of safeSessionStorage.keys()) {
      if (!k.endsWith(`_${CACHE_VERSION}`)) {
        safeSessionStorage.removeItem(k);
      }
    }
  }
  const parsed = safeSessionStorage.getJson<Movie[] | null>(`${key}_${CACHE_VERSION}`, null);
  if (!Array.isArray(parsed) || parsed.length === 0) return null;
  return parsed;
};
const saveCache = (key: string, data: Movie[]): void => {
  safeSessionStorage.setJson(`${key}_${CACHE_VERSION}`, data);
};

// Unified Date Tracker: Tracks current year, month, and day (strictly current year, rejecting previous years)
export const getCurrentDateTracking = () => {
  const now = new Date();
  const year = now.getFullYear(); // 2026
  const month = now.getMonth() + 1; // 11
  const day = now.getDate(); // 3
  const monthPadded = String(month).padStart(2, '0');
  const dayPadded = String(day).padStart(2, '0');
  const todayStr = `${year}-${monthPadded}-${dayPadded}`;
  const startOfYear = `${year}-01-01`;
  const endOfYear = `${year}-12-31`;
  return { year, month, day, todayStr, startOfYear, endOfYear };
};

// ─── Direct Discover Parser: Converts raw TMDB discover items instantly with 100% verified posters ───
function hydrateMovieWithPersistedRatingSync(movie: Movie): Movie {
  loadPersistedCardRatingsOnce();
  const tid = movie.tmdbId ?? movie.id;
  const persisted = tid ? persistedCardRatingsByTmdb.get(tid) : undefined;
  const cachedImdbEntry = tid ? memoryTmdbIdMap.get(tid) : undefined;
  if (persisted?.releaseDate) {
    movie.releaseDate = persisted.releaseDate;
    const yFromRel = parseInt(persisted.releaseDate.slice(0, 4), 10);
    if (yFromRel > 1900) movie.y = yFromRel;
  }
  if (persisted?.imdbId && !movie.imdbId) movie.imdbId = persisted.imdbId;
  else if (cachedImdbEntry?.imdbId && !movie.imdbId) movie.imdbId = cachedImdbEntry.imdbId;
  if (persisted?.runtime && persisted.runtime > 0 && (!movie.runtime || movie.runtime <= 0)) {
    movie.runtime = persisted.runtime;
  }
  if (persisted?.unreleased || isMovieUnreleased(movie.releaseDate, movie.y)) {
    movie.imdbRating = undefined;
    movie.imdbVotes = undefined;
    movie.r = 0;
    return movie;
  }
  const rating = persisted?.rating || cachedImdbEntry?.rating;
  const numeric = persisted?.numericRating || cachedImdbEntry?.numericRating || 0;
  const votes = persisted?.votes || cachedImdbEntry?.votes;
  if (rating && numeric > 0) {
    movie.imdbRating = rating;
    if (votes) movie.imdbVotes = votes;
    movie.r = numeric;
  }
  return movie;
}

export const parseTMDBDiscoverMovie = (m: TmdbMovieDetail, index: number): Movie => {
  const genre = m.genre_ids?.[0] ? tmdbGenreName(m.genre_ids[0]) : (m.genres?.[0]?.name || 'Drama');
  const releaseDateStr = resolveCanonicalReleaseDate(m);
  const year = releaseDateStr ? (parseInt(releaseDateStr.split('-')[0]) || 0) : 0;
  const unreleased = isMovieUnreleased(releaseDateStr, year);
  const rating = (!unreleased && typeof m.vote_average === 'number' && m.vote_average > 0)
    ? parseFloat(m.vote_average.toFixed(1))
    : 0;
  const poster = m.poster_path
    ? formatPosterUrl(m.poster_path, 'w500')
    : (m.backdrop_path ? formatPosterUrl(m.backdrop_path, 'w500') : '');
  const { providers, watchUrl } = generateWatchProviders(m.title || '');
  return hydrateMovieWithPersistedRatingSync({
    id: m.id || Date.now() + index,
    tmdbId: typeof m.id === 'number' ? m.id : undefined,
    t: m.title || 'Untitled',
    y: year,
    releaseDate: m.release_date || m.first_air_date || undefined,
    g: genre,
    genre_ids: m.genre_ids || [],
    r: rating,
    runtime: m.runtime || 0,
    dir: (m.director || m.dir || '').trim(),
    tagline: m.tagline || `${genre}${year ? ` · ${year}` : ''}`,
    blurb: (m.overview && typeof m.overview === 'string') ? m.overview.trim() : '',
    mood: genreToMood(genre),
    motif: genreToMotif(genre),
    lang: m.original_language || undefined,
    img: poster,
    trailerUrl: '',
    reviews: [],
    watchProviders: providers,
    watchUrl,
  });
};

const enrichRailInBackground = (cacheKey: string, movies: Movie[], targetMap?: Map<string, Movie[]>): void => {
  if (!movies.length) return;
  const copy = movies.map((m) => ({ ...m }));
  enrichMoviesWithLiveImdb(copy)
    .then((enriched) => {
      if (enriched.length > 0) {
        saveCache(cacheKey, enriched);
        targetMap?.set(cacheKey, enriched);
        if (typeof window !== 'undefined') {
          for (const m of enriched) {
            if (!m.imdbId && !m.imdbRating && !m.releaseDate && !(m.runtime > 0)) continue;
            window.dispatchEvent(new CustomEvent(MOVIE_METADATA_UPDATED_EVENT, {
              detail: {
                tmdbId: m.tmdbId ?? m.id,
                imdbId: m.imdbId,
                releaseDate: m.releaseDate,
                y: m.y > 0 ? m.y : undefined,
                g: m.g,
                dir: m.dir && m.dir !== 'Unknown' ? m.dir : undefined,
                blurb: m.blurb,
                cast: m.cast,
                castMembers: m.castMembers,
                watchProviders: m.watchProviders,
                watchUrl: m.watchUrl,
                trailerUrl: m.trailerUrl,
                imdbRating: isMovieUnreleased(m.releaseDate, m.y) ? undefined : m.imdbRating,
                imdbVotes: m.imdbVotes,
                r: m.r,
                runtime: m.runtime,
              },
            }));
          }
        }
      }
    })
    .catch(() => {});
};

const fetchDiscoverWithFallback = async (
  primaryParams: Record<string, string | number>,
  fallbackParams: Record<string, string | number>,
  filterFn: (m: TmdbMovieDetail) => boolean,
  targetPoolSize = 28
): Promise<TmdbMovieDetail[]> => {
  const items: TmdbMovieDetail[] = [];
  const seenIds = new Set<number>();
  const appendResults = (results?: TmdbMovieDetail[]) => {
    if (!Array.isArray(results)) return;
    for (const m of results) {
      if (m && typeof m.id === 'number' && !seenIds.has(m.id) && filterFn(m)) {
        seenIds.add(m.id);
        items.push(m);
        if (items.length >= targetPoolSize) break;
      }
    }
  };

  // Fetch page 1 and page 2 concurrently with 1x transient retry so cross-section deduplication stays full
  const basePage = Number(primaryParams.page || 1);
  const [res1, res2] = await Promise.all([
    fetchTmdbWithRetry(tmdbProxyUrl('discover/movie', { ...primaryParams, page: basePage })),
    fetchTmdbWithRetry(tmdbProxyUrl('discover/movie', { ...primaryParams, page: basePage + 1 })),
  ]);

  if (res1 && res1.ok) {
    const data1 = (await res1.json().catch(() => null)) as TmdbDiscoverResponse | null;
    appendResults(data1?.results);
  }
  if (items.length < targetPoolSize && res2 && res2.ok) {
    const data2 = (await res2.json().catch(() => null)) as TmdbDiscoverResponse | null;
    appendResults(data2?.results);
  }

  if (items.length < 22) {
    const fbRes = await fetchTmdbWithRetry(tmdbProxyUrl('discover/movie', fallbackParams));
    if (fbRes && fbRes.ok) {
      const fbData = (await fbRes.json().catch(() => null)) as TmdbDiscoverResponse | null;
      appendResults(fbData?.results);
    }
  }
  return items;
};

export const fetchIndiaTrendingMovies = async (): Promise<Movie[]> => {
  void loadStaticImdbCache();
  const { year, todayStr } = getCurrentDateTracking();
  const cacheKey = `cx_india_trending_${todayStr}_v2026_strict_v7`;
  const cached = loadCached(cacheKey);
  if (cached && cached.length > 0) {
    loadPersistedCardRatingsOnce();
    let needsEnrichment = false;
    for (const m of cached) {
      if (isMovieUnreleased(m.releaseDate, m.y)) {
        m.imdbRating = undefined;
        m.imdbVotes = undefined;
        m.r = 0;
        continue;
      }
      if (!m.imdbRating) {
        const hit = (m.tmdbId ? memoryTmdbIdMap.get(m.tmdbId) : undefined) || (m.imdbId ? memoryImdbIdMap.get(m.imdbId) : undefined);
        if (hit && hit.rating && !hit.isFallback) {
          m.imdbRating = hit.rating;
          if (hit.votes) m.imdbVotes = hit.votes;
          m.r = hit.numericRating;
          if (!m.imdbId && hit.imdbId) m.imdbId = hit.imdbId;
        } else {
          needsEnrichment = true;
        }
      }
    }
    if (needsEnrichment) enrichRailInBackground(cacheKey, cached);
    return cached;
  }

  try {
    const valid = await fetchDiscoverWithFallback(
      { with_origin_country: 'IN', primary_release_year: year, sort_by: 'popularity.desc', page: 1 },
      { with_origin_country: 'IN', sort_by: 'popularity.desc', 'vote_count.gte': 20, page: 1 },
      (m) => Boolean(m.poster_path && m.title)
    );
    const movies = valid.slice(0, 28).map((m, i) => parseTMDBDiscoverMovie(m, i));
    if (movies.length > 0) {
      saveCache(cacheKey, movies);
      enrichRailInBackground(cacheKey, movies);
      return movies;
    }
  } catch (e) {
    console.warn('TMDB India fetch error:', e);
  }

  return [];
};

export const fetchTrendingMovies = async (): Promise<Movie[]> => {
  void loadStaticImdbCache();
  const { year, todayStr } = getCurrentDateTracking();
  const cacheKey = `cx_trending_${todayStr}_v2026_strict_v7`;
  const cached = loadCached(cacheKey);
  if (cached && cached.length > 0) {
    loadPersistedCardRatingsOnce();
    let needsEnrichment = false;
    for (const m of cached) {
      if (isMovieUnreleased(m.releaseDate, m.y)) {
        m.imdbRating = undefined;
        m.imdbVotes = undefined;
        m.r = 0;
        continue;
      }
      if (!m.imdbRating) {
        const hit = (m.tmdbId ? memoryTmdbIdMap.get(m.tmdbId) : undefined) || (m.imdbId ? memoryImdbIdMap.get(m.imdbId) : undefined);
        if (hit && hit.rating && !hit.isFallback) {
          m.imdbRating = hit.rating;
          if (hit.votes) m.imdbVotes = hit.votes;
          m.r = hit.numericRating;
          if (!m.imdbId && hit.imdbId) m.imdbId = hit.imdbId;
        } else {
          needsEnrichment = true;
        }
      }
    }
    if (needsEnrichment) enrichRailInBackground(cacheKey, cached);
    return cached;
  }

  try {
    const valid = await fetchDiscoverWithFallback(
      { primary_release_year: year, sort_by: 'popularity.desc', page: 1 },
      { sort_by: 'popularity.desc', 'vote_count.gte': 100, page: 1 },
      (m) => Boolean(m.poster_path && m.title)
    );
    const movies = valid.slice(0, 28).map((m, i) => parseTMDBDiscoverMovie(m, i));
    if (movies.length > 0) {
      saveCache(cacheKey, movies);
      enrichRailInBackground(cacheKey, movies);
      return movies;
    }
  } catch (e) {
    console.warn('TMDB Global fetch error:', e);
  }

  return [];
};

export const fetchScifiMovies = async (): Promise<Movie[]> => {
  const { year, todayStr } = getCurrentDateTracking();
  const cacheKey = `cx_scifi_${todayStr}_v2026_strict_v7`;
  const cached = loadCached(cacheKey);
  if (cached && cached.length > 0) {
    loadPersistedCardRatingsOnce();
    let needsEnrichment = false;
    for (const m of cached) {
      if (isMovieUnreleased(m.releaseDate, m.y)) {
        m.imdbRating = undefined;
        m.imdbVotes = undefined;
        m.r = 0;
        continue;
      }
      if (!m.imdbRating) {
        const hit = (m.tmdbId ? memoryTmdbIdMap.get(m.tmdbId) : undefined) || (m.imdbId ? memoryImdbIdMap.get(m.imdbId) : undefined);
        if (hit && hit.rating && !hit.isFallback) {
          m.imdbRating = hit.rating;
          if (hit.votes) m.imdbVotes = hit.votes;
          m.r = hit.numericRating;
          if (!m.imdbId && hit.imdbId) m.imdbId = hit.imdbId;
        } else {
          needsEnrichment = true;
        }
      }
    }
    if (needsEnrichment) enrichRailInBackground(cacheKey, cached);
    return cached;
  }

  try {
    const valid = await fetchDiscoverWithFallback(
      { primary_release_year: year, with_genres: 878, sort_by: 'popularity.desc', page: 1 },
      { with_genres: 878, sort_by: 'popularity.desc', 'vote_count.gte': 100, page: 1 },
      (m) => Boolean(m.poster_path && m.title)
    );
    const movies = valid.slice(0, 28).map((m, i) => parseTMDBDiscoverMovie(m, i));
    if (movies.length > 0) {
      saveCache(cacheKey, movies);
      enrichRailInBackground(cacheKey, movies);
      return movies;
    }
  } catch (e) {
    console.warn('TMDB Sci-Fi fetch error:', e);
  }

  return [];
};

export const fetchRomanceDramaMovies = async (): Promise<Movie[]> => {
  const { year, todayStr } = getCurrentDateTracking();
  const cacheKey = `cx_drama_${todayStr}_v2026_strict_v7`;
  const cached = loadCached(cacheKey);
  if (cached && cached.length > 0) {
    loadPersistedCardRatingsOnce();
    let needsEnrichment = false;
    for (const m of cached) {
      if (isMovieUnreleased(m.releaseDate, m.y)) {
        m.imdbRating = undefined;
        m.imdbVotes = undefined;
        m.r = 0;
        continue;
      }
      if (!m.imdbRating) {
        const hit = (m.tmdbId ? memoryTmdbIdMap.get(m.tmdbId) : undefined) || (m.imdbId ? memoryImdbIdMap.get(m.imdbId) : undefined);
        if (hit && hit.rating && !hit.isFallback) {
          m.imdbRating = hit.rating;
          if (hit.votes) m.imdbVotes = hit.votes;
          m.r = hit.numericRating;
          if (!m.imdbId && hit.imdbId) m.imdbId = hit.imdbId;
        } else {
          needsEnrichment = true;
        }
      }
    }
    if (needsEnrichment) enrichRailInBackground(cacheKey, cached);
    return cached;
  }

  try {
    // Fetch current-year Romance/Drama and acclaimed fallback pages in parallel with 1x transient retry
    const [resYear, resPop1, resPop2] = await Promise.all([
      fetchTmdbWithRetry(
        tmdbProxyUrl('discover/movie', {
          primary_release_year: year,
          with_genres: '18,10749',
          sort_by: 'popularity.desc',
          page: 1
        })
      ),
      fetchTmdbWithRetry(
        tmdbProxyUrl('discover/movie', {
          with_genres: '18,10749',
          sort_by: 'popularity.desc',
          'vote_count.gte': 100,
          page: 1
        })
      ),
      fetchTmdbWithRetry(
        tmdbProxyUrl('discover/movie', {
          with_genres: '18,10749',
          sort_by: 'popularity.desc',
          'vote_count.gte': 100,
          page: 2
        })
      ),
    ]);

    const validItems: TmdbMovieDetail[] = [];
    const seenIds = new Set<number>();
    const appendValid = async (r: Response | null) => {
      if (!r || !r.ok || validItems.length >= 28) return;
      const payload = (await r.json().catch(() => null)) as TmdbDiscoverResponse | null;
      if (!Array.isArray(payload?.results)) return;
      for (const m of payload.results) {
        // Strictly ensure real poster exists - NEVER allow clapperboards
        if (m && typeof m.id === 'number' && m.poster_path && m.title && !seenIds.has(m.id)) {
          seenIds.add(m.id);
          validItems.push(m);
          if (validItems.length >= 28) break;
        }
      }
    };

    await appendValid(resYear);
    if (validItems.length < 24) {
      await appendValid(resPop1);
      await appendValid(resPop2);
    }

    const movies = validItems.slice(0, 28).map((m, i) => parseTMDBDiscoverMovie(m, i));
    if (movies.length > 0) {
      saveCache(cacheKey, movies);
      enrichRailInBackground(cacheKey, movies);
      return movies;
    }
  } catch (e) {
    console.warn('TMDB Drama/Romance fetch error:', e);
  }

  return [];
};

// ─── TMDB keyword & creator search ──────────────────────────────────────────
const tmdbSearch = async (query: string): Promise<Movie[]> => {
  const q = query.trim();
  if (!q) return [];

  // 1. Concurrently search movies and persons (directors/actors)
  const [movieRes, personRes] = await Promise.all([
    fetchWithTimeout(
      tmdbProxyUrl('search/movie', {
        query: q,
        include_adult: 'false',
        language: 'en-US',
        page: 1
      }),
      {},
      10000
    ).catch(() => null),
    fetchWithTimeout(
      tmdbProxyUrl('search/person', {
        query: q,
        include_adult: 'false',
        page: 1
      }),
      {},
      10000
    ).catch(() => null)
  ]);

  const rawCandidateMovies: TmdbMovieDetail[] = [];
  const seenIds = new Set<number>();

  // 2. If a prominent person is matched (Director / Actor), add their top celebrated films first
  if (personRes && personRes.ok) {
    try {
      const personData: { results?: TmdbPersonSearchItem[] } = await personRes.json();
      const topPerson = personData.results?.[0];
      const qLower = q.toLowerCase();
      if (topPerson && ((topPerson.popularity ?? 0) > 2.5 || topPerson.name.toLowerCase().includes(qLower))) {
        const creditsRes = await fetchWithTimeout(tmdbProxyUrl(`person/${topPerson.id}/movie_credits`), {}, 10000);
        if (creditsRes.ok) {
          const creditsData: { cast?: TmdbPersonCredit[]; crew?: TmdbPersonCredit[] } = await creditsRes.json();
          const allWorks = [
            ...(Array.isArray(creditsData.cast) ? creditsData.cast : []),
            ...(Array.isArray(creditsData.crew) ? creditsData.crew.filter((c) => c.job === 'Director') : [])
          ];

          // Filter strictly for verified poster artwork and notable vote count
          const validWorks = allWorks
            .filter((m) => m && m.id && m.title && m.poster_path && (m.vote_count || 0) >= 15)
            .sort((a, b) => (b.vote_count || 0) - (a.vote_count || 0));

          for (const m of validWorks) {
            if (m.id && !seenIds.has(m.id)) {
              seenIds.add(m.id);
              if (topPerson.known_for_department === 'Directing') {
                m.director = topPerson.name;
              }
              rawCandidateMovies.push(m);
              if (rawCandidateMovies.length >= 10) break;
            }
          }
        }
      }
    } catch (e) {
      console.warn('Person credits search failed:', e);
    }
  }

  // 3. Process direct movie title matches
  if (movieRes && movieRes.ok) {
    try {
      const movieData: TmdbDiscoverResponse = await movieRes.json();
      if (Array.isArray(movieData.results)) {
        // Strictly filter out zero-poster, fake unreleased placeholder, or 0-vote fan entries
        const validMovies = movieData.results.filter((m) => {
          if (!m || !m.title || !m.poster_path) return false;
          const votes = m.vote_count || 0;
          const pop = m.popularity || 0;
          return votes > 0 || pop > 5;
        });

        const qLower = q.toLowerCase();
        validMovies.sort((a, b) => {
          const aTitle = (a.title || '').toLowerCase();
          const bTitle = (b.title || '').toLowerCase();
          const aExact = aTitle === qLower;
          const bExact = bTitle === qLower;

          if (aExact && !bExact && (a.vote_count || 0) > 50) return -1;
          if (!aExact && bExact && (b.vote_count || 0) > 50) return 1;

          const aStarts = aTitle.startsWith(qLower);
          const bStarts = bTitle.startsWith(qLower);
          if (aStarts && !bStarts && (a.vote_count || 0) > 20) return -1;
          if (!aStarts && bStarts && (b.vote_count || 0) > 20) return 1;

          const aScore = (a.vote_count || 0) + (a.popularity || 0) * 80;
          const bScore = (b.vote_count || 0) + (b.popularity || 0) * 80;
          return bScore - aScore;
        });

        for (const m of validMovies) {
          if (m.id && !seenIds.has(m.id)) {
            seenIds.add(m.id);
            rawCandidateMovies.push(m);
            if (rawCandidateMovies.length >= 24) break;
          }
        }
      }
    } catch (e) {
      console.warn('Movie search parse failed:', e);
    }
  }

  if (rawCandidateMovies.length === 0) {
    // Both upstream calls failed (offline / 5xx) — let callers show an outage message instead of "no results"
    if (!(movieRes?.ok || personRes?.ok)) throw new Error('Search service unreachable');
    return [];
  }

  const rawParsed = rawCandidateMovies.map((m, i) => parseTMDBDiscoverMovie(m, i));
  return await enrichMoviesWithLiveImdb(rawParsed);
};

// ─── OMDb exact-title lookup fallback ────────────────────────────────────────
const omdbSearch = async (query: string): Promise<Movie[]> => {
  const res = await fetchWithTimeout(omdbProxyUrl({ t: query, plot: 'full' }), {}, 10000);
  if (!res.ok) throw new Error(`OMDb lookup ${res.status}`);
  const data = await res.json();
  const parsed = parseOMDb(data, 0);
  return parsed ? [parsed] : [];
};

// ─── Main search export ───────────────────────────────────────────────────────
export const fetchMoviesFromAPI = async (query: string): Promise<Movie[]> => {
  const q = query.trim();
  if (!q) return [];

  // TMDB first via server proxy (full international coverage, includes Bollywood/Korean/etc.)
  let tmdbFailed = false;
  try {
    const results = await tmdbSearch(q);
    if (results.length > 0) return results;
  } catch (e) {
    tmdbFailed = true;
    console.warn('TMDB search failed, falling back to OMDb:', e);
  }

  // OMDb as fallback (exact title match via t=)
  try {
    const results = await omdbSearch(q);
    if (results.length > 0) return results;
    return [];
  } catch (e) {
    console.warn('OMDb search also failed:', e);
  }

  if (tmdbFailed) throw new Error('Search service unavailable');
  return [];
};

// ─── Discover: fetch by genre ID + language code ──────────────────────────────
// genreId: TMDB genre ID (0 = any). langCode: ISO 639-1 e.g. 'en', 'hi', 'ko', '' = any
export const fetchByGenreAndLanguage = async (
  genreId: number,
  langCode: string,
  page = 1
): Promise<Movie[]> => {
  const queryParams: Record<string, string | number> = {
    sort_by: 'popularity.desc',
    include_adult: 'false',
    page,
    'vote_count.gte': '20',
  };
  if (genreId > 0) queryParams.with_genres = String(genreId);
  if (langCode) queryParams.with_original_language = langCode;

  const cacheKey = `discover_${genreId}_${langCode}_p${page}`;
  if (listSessionCache.has(cacheKey)) {
    return listSessionCache.get(cacheKey) ?? [];
  }

  try {
    const res = await fetchWithTimeout(tmdbProxyUrl('discover/movie', queryParams), {}, 10000);
    if (!res.ok) throw new Error(`TMDB discover ${res.status}`);
    const data: TmdbDiscoverResponse = await res.json();
    if (!Array.isArray(data.results) || data.results.length === 0) return [];

    // Filter strictly for verified poster artwork
    const valid = data.results.filter((m) => m && m.poster_path && m.title);
    const movies = valid.slice(0, 20).map((m, i) => parseTMDBDiscoverMovie(m, i));
    const enriched = await enrichMoviesWithLiveImdb(movies);
    listSessionCache.set(cacheKey, enriched);
    return enriched;
  } catch (e) {
    console.warn('Discover fetch failed:', e);
    throw e;
  }
};

// ─── Top Rated: globally highly rated movies ──────────────────────────────────
export const fetchTopRatedMovies = async (page = 1): Promise<Movie[]> => {
  try {
    const res = await fetchWithTimeout(
      tmdbProxyUrl('discover/movie', {
        sort_by: 'vote_average.desc',
        'vote_count.gte': '2000',
        include_adult: 'false',
        page,
      }),
      {},
      10000
    );
    if (!res.ok) throw new Error(`TMDB top rated ${res.status}`);
    const data: TmdbDiscoverResponse = await res.json();
    if (!Array.isArray(data.results) || data.results.length === 0) return [];

    const valid = data.results.filter((m) => m && m.poster_path && m.title);
    const movies = valid.slice(0, 20).map((m, i) => parseTMDBDiscoverMovie(m, i));
    const enriched = await enrichMoviesWithLiveImdb(movies);
    return enriched;
  } catch (e) {
    console.warn('TopRated fetch failed:', e);
    return [];
  }
};

// ─── For You: personalized recommendations based on top genres & actors ──────────
export const fetchForYouMovies = async (genreIds: number[] = [], actorIds: number[] = [], page = 1): Promise<Movie[]> => {
  const cacheKey = `foryou_${genreIds.join('|')}_${actorIds.join('|')}_p${page}`;
  if (listSessionCache.has(cacheKey)) {
    const cached = listSessionCache.get(cacheKey);
    if (Array.isArray(cached) && cached.length > 0) return cached;
  }

  try {
    const fetches: Promise<TmdbDiscoverResponse>[] = [];

    // 1. Fetch by top genres
    if (genreIds.length > 0) {
      fetches.push(
        fetchWithTimeout(
          tmdbProxyUrl('discover/movie', {
            sort_by: 'popularity.desc',
            include_adult: 'false',
            page,
            with_genres: genreIds.join('|'),
            'vote_count.gte': '50',
          }),
          {},
          10000
        ).then(r => (r.ok ? r.json() : { results: [] }) as Promise<TmdbDiscoverResponse>).catch(() => ({ results: [] }))
      );
    }

    // 2. Fetch by top actors
    if (actorIds.length > 0) {
      fetches.push(
        fetchWithTimeout(
          tmdbProxyUrl('discover/movie', {
            sort_by: 'popularity.desc',
            include_adult: 'false',
            page,
            with_cast: actorIds.join('|'),
          }),
          {},
          10000
        ).then(r => (r.ok ? r.json() : { results: [] }) as Promise<TmdbDiscoverResponse>).catch(() => ({ results: [] }))
      );
    }

    // 3. Fallback when fresh / no tastes yet: fetch top popular films
    if (fetches.length === 0) {
      fetches.push(
        fetchWithTimeout(
          tmdbProxyUrl('discover/movie', {
            sort_by: 'popularity.desc',
            include_adult: 'false',
            page,
            'vote_count.gte': '200',
          }),
          {},
          10000
        ).then(r => (r.ok ? r.json() : { results: [] }) as Promise<TmdbDiscoverResponse>).catch(() => ({ results: [] }))
      );
    }

    const responses = await Promise.all(fetches);
    let allResults: TmdbMovieDetail[] = [];
    
    responses.forEach(data => {
      if (Array.isArray(data.results)) {
        allResults = [...allResults, ...data.results];
      }
    });

    if (allResults.length === 0) return [];

    // Deduplicate by ID and require verified poster artwork
    const uniqueMap = new Map<number, TmdbMovieDetail>();
    allResults.forEach(r => {
      if (r && r.id && r.poster_path && r.title) {
        uniqueMap.set(r.id, r);
      }
    });
    const uniqueResults = Array.from(uniqueMap.values());
    uniqueResults.sort((a, b) => (b.popularity || 0) - (a.popularity || 0));

    // Instant zero-waterfall conversion with parseTMDBDiscoverMovie
    const finalResults = uniqueResults.slice(0, 24).map((m, i) => parseTMDBDiscoverMovie(m, i));
    enrichRailInBackground(cacheKey, finalResults, listSessionCache);

    // Shuffle slightly if multi-genre to keep recommendations fresh
    if (genreIds.length > 1 || actorIds.length > 0) {
      for (let i = finalResults.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [finalResults[i], finalResults[j]] = [finalResults[j], finalResults[i]];
      }
    }

    listSessionCache.set(cacheKey, finalResults);
    return finalResults;
  } catch (e) {
    console.warn('For You fetch failed:', e);
    return [];
  }
};

// ─── Fetch Now Playing / Currently Released Theatrical Movies for CDs from TMDB API ───
export const extractYoutubeVideoId = (str?: string): string => {
  if (!str) return '';
  const clean = String(str).trim();
  if (!clean) return '';
  const match = clean.match(/(?:embed\/|v=|vi\/|youtu\.be\/|\/v\/|^|\/)([a-zA-Z0-9_-]{11})(?:[?&/#]|$)/);
  if (match && match[1]) return match[1];
  if (/^[a-zA-Z0-9_-]{11}$/.test(clean)) return clean;
  return '';
};

export const pickCleanTrailerKey = (videos?: TmdbVideoItem[]): string => {
  if (!videos || !videos.length) return '';
  const official = videos.find(v => v.type === 'Trailer' && v.site === 'YouTube' && v.official);
  const anyTrailer = videos.find(v => v.type === 'Trailer' && v.site === 'YouTube');
  const teaser = videos.find(v => (v.type === 'Teaser' || v.type === 'Clip') && v.site === 'YouTube');
  const anyVideo = videos.find(v => v.site === 'YouTube');
  const chosen = official || anyTrailer || teaser || anyVideo;
  return chosen?.key ? extractYoutubeVideoId(chosen.key) : '';
};

import React, { useEffect, useRef, useState, useCallback } from 'react';
import * as THREE from 'three';
import gsap from 'gsap';
import './MoviesGallery.css';
import type { A24Film } from '../data/a24Films';
import {
  getTheatricalDateInfo,
  getDeviceToday,
  type TheatricalDateInfo
} from '../utils/deviceDate';
import {
  computeReleaseStatus,
  isInDisplayWindow
} from '../utils/releaseStatus';
import { TMDB_KEY, pickCleanTrailerKey, fetchLiveImdbRatingForMovie } from '../data/api';
import { A24TrailerLightbox } from './A24TrailerLightbox';
import { ChevronLeft, ChevronRight, Play, Info, List, ExternalLink } from 'lucide-react';

export interface MoviesGalleryProps {
  onOpenMovieModal?: (movieTitle: string) => void;
  onHeroReady?: () => void;
}
export type A24DiscGalleryProps = MoviesGalleryProps;

// Generate an ultra-fine procedural vinyl groove texture on an HTML canvas
function createVinylTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d');
  if (!ctx) return new THREE.CanvasTexture(canvas);

  const cx = 512;
  const cy = 512;

  // Base vinyl black
  ctx.fillStyle = '#0d0f12';
  ctx.fillRect(0, 0, 1024, 1024);

  // Concentric fine micro-grooves
  for (let r = 210; r < 505; r += 2.2) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = (r % 6 === 0) ? 'rgba(255, 255, 255, 0.07)' : 'rgba(0, 0, 0, 0.35)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // Radial anisotropic highlights (subtle vinyl sheen)
  const grad = ctx.createRadialGradient(cx, cy, 180, cx, cy, 510);
  grad.addColorStop(0, 'rgba(255, 255, 255, 0.0)');
  grad.addColorStop(0.5, 'rgba(255, 255, 255, 0.03)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0.6)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, 512, 0, Math.PI * 2);
  ctx.fill();

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  return texture;
}

function resolvePosterUrl(film: A24Film): string {
  const raw = film.posterUrl || film.discArtUrl || '';
  if (raw && raw.includes('image.tmdb.org') && !raw.includes('wsrv.nl')) {
    return `https://wsrv.nl/?url=${encodeURIComponent(raw)}&output=webp&q=85`;
  }
  return raw;
}

const textureCache = new Map<string, { frontTexture: THREE.Texture; backTexture: THREE.Texture }>();

// Load the movie poster artwork directly onto high-resolution Three.js textures
// Auto-aligns aspect ratio so 2:3 vertical posters are never stretched or distorted!
function loadPosterDiscTextures(
  textureLoader: THREE.TextureLoader,
  film: A24Film,
  onLoaded?: () => void
): { frontTexture: THREE.Texture; backTexture: THREE.Texture } {
  const artUrl = resolvePosterUrl(film);
  const fallbackUrl = artUrl.includes('wsrv.nl')
    ? artUrl.replace('wsrv.nl', 'images.weserv.nl')
    : artUrl;

  if (textureCache.has(artUrl)) {
    const cached = textureCache.get(artUrl)!;
    if (onLoaded) {
      setTimeout(onLoaded, 0);
    }
    return cached;
  }

  const configureTexture = (tex: THREE.Texture, isBack: boolean = false) => {
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.anisotropy = 4;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;

    const img = tex.image as HTMLImageElement | undefined;
    if (img && (img.naturalWidth || img.width)) {
      const w = img.naturalWidth || img.width;
      const h = img.naturalHeight || img.height;
      const aspect = w / h; // e.g. ~0.667 for 2:3 vertical poster
      if (aspect < 0.98) {
        // Vertical portrait poster: crop top and bottom slightly to preserve perfect 1:1 circular aspect ratio
        if (isBack) {
          tex.repeat.set(-1, aspect);
          tex.offset.set(1, (1 - aspect) / 2);
        } else {
          tex.repeat.set(1, aspect);
          tex.offset.set(0, (1 - aspect) / 2);
        }
      } else if (aspect > 1.02) {
        // Landscape banner: crop sides to center square
        if (isBack) {
          tex.repeat.set(-1 / aspect, 1);
          tex.offset.set(1 - (1 - 1 / aspect) / 2, 0);
        } else {
          tex.repeat.set(1 / aspect, 1);
          tex.offset.set((1 - 1 / aspect) / 2, 0);
        }
      } else {
        if (isBack) {
          tex.repeat.set(-1, 1);
          tex.offset.set(1, 0);
        } else {
          tex.repeat.set(1, 1);
          tex.offset.set(0, 0);
        }
      }
      tex.needsUpdate = true;
      if (onLoaded) onLoaded();
    }
  };

  const frontTexture = textureLoader.load(
    artUrl,
    (tex) => {
      console.log('[Disc Texture Loaded]', film.title, artUrl, tex.image?.naturalWidth || tex.image?.width);
      configureTexture(tex, false);
    },
    undefined,
    (err) => {
      console.error('[Disc Texture Failed]', film.title, artUrl, err);
      if (artUrl !== fallbackUrl) {
        textureLoader.load(fallbackUrl, (fallback) => {
          configureTexture(fallback, false);
          frontTexture.image = fallback.image;
          frontTexture.needsUpdate = true;
          if (onLoaded) onLoaded();
        });
      }
    }
  );

  const backTexture = textureLoader.load(
    artUrl,
    (tex) => {
      configureTexture(tex, true);
    },
    undefined,
    (err) => {
      console.error('[Disc Back Texture Failed]', film.title, artUrl, err);
      if (artUrl !== fallbackUrl) {
        textureLoader.load(fallbackUrl, (fallback) => {
          configureTexture(fallback, true);
          backTexture.image = fallback.image;
          backTexture.needsUpdate = true;
          if (onLoaded) onLoaded();
        });
      }
    }
  );

  const pair = { frontTexture, backTexture };
  textureCache.set(artUrl, pair);
  return pair;
}


function getResponsiveCameraConfig(w: number, h: number) {
  const aspect = w / h;
  if (aspect < 0.6) {
    // Tall narrow phone (e.g. mobile mode) — camera positioned lower so CD disc projects cleanly into upper viewport
    return { z: 8.6, y: -0.65, fov: 42 };
  } else if (aspect < 0.85) {
    // Standard phone portrait
    return { z: 7.6, y: -0.25, fov: 40 };
  } else if (aspect < 1.2) {
    // Tablet portrait / Foldable / Square window
    return { z: 6.2, y: 0.26, fov: 40 };
  } else {
    // Desktop / Laptop / Mobile in Desktop Mode (aspect >= 1.2)
    return { z: 5.0, y: 0.18, fov: 40 };
  }
}

export const MoviesGallery: React.FC<MoviesGalleryProps> = ({ onOpenMovieModal, onHeroReady }) => {
  const onHeroReadyRef = useRef(onHeroReady);
  onHeroReadyRef.current = onHeroReady;
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasMountRef = useRef<HTMLDivElement>(null);

  const [films, setFilms] = useState<A24Film[]>(() => {
    try {
      // Clear ALL stale cinverse caches — prevents old movie data from appearing
      const keysToRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && (k.includes('cinverse') || k.includes('gemini') || k.includes('upcoming_films') || k.includes('theatrical'))) {
          keysToRemove.push(k);
        }
      }
      keysToRemove.forEach(k => localStorage.removeItem(k));
    } catch {}
    // The ONLY source for the carousel is the verified output of /api/movies
    return [];
  });
  const filmsRef = useRef<A24Film[]>(films);
  filmsRef.current = films;
  const filmsSignatureRef = useRef<string>('');
  const buildDiscsRef = useRef<((filmList: A24Film[]) => void) | null>(null);

  const [activeIndex, setActiveIndex] = useState(0);
  const [selectedFilmForTrailer, setSelectedFilmForTrailer] = useState<A24Film | null>(null);
  const [isTrailerOpen, setIsTrailerOpen] = useState(false);
  const [isIndexOpen, setIsIndexOpen] = useState(false);
  const [isApiLoading, setIsApiLoading] = useState(true);
  const [apiError, setApiError] = useState<string | null>(null);
  const [theatricalDate, setTheatricalDate] = useState<TheatricalDateInfo>(() => getTheatricalDateInfo());

  // Automatically fetch & update upcoming theatrical releases in India for current user device date
  useEffect(() => {
    let isCancelled = false;

    // Helper: safely extract numeric IMDb rating
    const getNumericRating = (m: A24Film): number => {
      if (m.imdbRating) {
        const parsed = parseFloat(String(m.imdbRating).replace(/[^0-9.]/g, ''));
        if (!isNaN(parsed) && parsed > 0) return parsed;
      }
      if (typeof m.rating === 'number' && !isNaN(m.rating) && m.rating > 0) {
        return m.rating;
      }
      return 0;
    };

    // Helper: safely extract numeric IMDb votes for tie-breaking
    const getNumericVotes = (m: A24Film): number => {
      if (m.imdbVotes) {
        const str = String(m.imdbVotes).trim();
        const numMatch = str.match(/([0-9.]+)\s*([kKmM])?/);
        if (numMatch) {
          let num = parseFloat(numMatch[1]);
          if (numMatch[2]?.toLowerCase() === 'k') num *= 1000;
          else if (numMatch[2]?.toLowerCase() === 'm') num *= 1000000;
          if (!isNaN(num) && num > 0) return Math.round(num);
        }
        const parsed = parseInt(str.replace(/[^0-9]/g, ''), 10);
        if (!isNaN(parsed) && parsed > 0) return parsed;
      }
      return 0;
    };

    // Helper: resolve film's authentic industry
    const indianLangs = ['hi', 'te', 'ta', 'ml', 'kn', 'pa', 'mr', 'bn', 'gu', 'or', 'as', 'ur', 'sa', 'bho'];
    const getFilmIndustry = (m: A24Film): string => {
      if (m.industry && m.industry.trim() && m.industry !== 'Unknown') {
        return m.industry.trim();
      }
      const lang = (m.language || '').toLowerCase().trim().slice(0, 2);
      const langMap: Record<string, string> = {
        hi: 'Bollywood',
        te: 'Tollywood',
        ta: 'Kollywood',
        ml: 'Mollywood',
        kn: 'Sandalwood',
        pa: 'Pollywood',
        mr: 'Marathi Cinema',
        bn: 'Bengali Cinema',
        gu: 'Gujarati Cinema',
        en: 'Hollywood'
      };
      if (langMap[lang]) return langMap[lang];
      return 'Cinema';
    };

    const isIndianFilm = (m: A24Film): boolean => {
      const ind = getFilmIndustry(m);
      const indianIndustries = [
        'Bollywood', 'Tollywood', 'Kollywood', 'Mollywood', 
        'Sandalwood', 'Pollywood', 'Marathi Cinema', 'Bengali Cinema', 'Gujarati Cinema'
      ];
      if (indianIndustries.includes(ind)) return true;
      if (ind !== 'Hollywood' && ind !== 'Cinema') return true;
      const lang = (m.language || '').toLowerCase().trim().slice(0, 2);
      return indianLangs.includes(lang);
    };

    const getPanWorldImpactScore = (m: A24Film): number => {
      const votes = getNumericVotes(m);
      const rating = getNumericRating(m);
      const pop = typeof m.popularity === 'number' ? m.popularity : 0;
      const countries = typeof m.countriesCount === 'number' ? m.countriesCount : 1;
      return (votes * 10) + (pop * 100) + (countries * 50) + (rating * 20);
    };

    const sortTheatricalFilms = (valid: A24Film[]): A24Film[] => {
      return [...valid].sort((a, b) => {
        const aForeign = !isIndianFilm(a) ? 1 : 0;
        const bForeign = !isIndianFilm(b) ? 1 : 0;
        if (aForeign !== bForeign) return aForeign - bForeign;

        const impactA = getPanWorldImpactScore(a);
        const impactB = getPanWorldImpactScore(b);
        if (impactB !== impactA) return impactB - impactA;

        const rA = getNumericRating(a);
        const rB = getNumericRating(b);
        if (rB !== rA) return rB - rA;

        const vA = getNumericVotes(a);
        const vB = getNumericVotes(b);
        if (vB !== vA) return vB - vA;

        const popA = typeof a.popularity === 'number' ? a.popularity : 0;
        const popB = typeof b.popularity === 'number' ? b.popularity : 0;
        if (popB !== popA) return popB - popA;

        return (b.releaseDate || '').localeCompare(a.releaseDate || '');
      });
    };

    const computeFilmSignature = (list: A24Film[]): string =>
      list
        .map(f => `${f.id}:${f.releaseDate}:${f.status}:${f.imdbRating || ''}:${f.imdbVotes || ''}`)
        .join('|');

    const applyFilmList = (moviesList: A24Film[], clientToday: ReturnType<typeof getDeviceToday>): boolean => {
      const valid = moviesList
        .map((f: A24Film) => {
          const liveStatus = computeReleaseStatus(f.releaseDate, clientToday);
          if (!liveStatus) return null;
          const film: A24Film = {
            ...f,
            industry: (!f.industry || f.industry === 'Unknown' || f.industry.trim() === '') ? getFilmIndustry(f) : f.industry,
            status: liveStatus,
            releaseStatus: liveStatus
          };
          return film;
        })
        .filter((f: A24Film | null): f is A24Film => Boolean(f) && isInDisplayWindow(f!.releaseDate, clientToday));

      const sorted = sortTheatricalFilms(valid);
      if (sorted.length > 0) {
        const nextSig = computeFilmSignature(sorted);
        if (nextSig !== filmsSignatureRef.current) {
          filmsSignatureRef.current = nextSig;
          setFilms(sorted);
        }
        setApiError(null);
        try {
          localStorage.setItem('cinverse_last_device_date', clientToday.iso);
        } catch {}
        return true;
      }
      return false;
    };

    const fetchClientDirectTheatricalFilms = async (deviceToday: ReturnType<typeof getDeviceToday>): Promise<A24Film[]> => {
      const tmdbKey = (import.meta.env.VITE_TMDB_API_KEY || TMDB_KEY || '').trim();
      const omdbKey = (import.meta.env.VITE_OMDB_API_KEY || '').trim();

      const todayYMD = { y: deviceToday.y, m: deviceToday.m, d: deviceToday.d };
      const minDate = new Date(Date.UTC(todayYMD.y, todayYMD.m - 1, todayYMD.d - 20));
      const maxDate = new Date(Date.UTC(todayYMD.y, todayYMD.m - 1, todayYMD.d + 45));

      const pad = (n: number) => String(n).padStart(2, '0');
      const fromDateStr = `${minDate.getUTCFullYear()}-${pad(minDate.getUTCMonth() + 1)}-${pad(minDate.getUTCDate())}`;
      const toDateStr = `${maxDate.getUTCFullYear()}-${pad(maxDate.getUTCMonth() + 1)}-${pad(maxDate.getUTCDate())}`;

      try {
        const discoverUrl = `https://api.themoviedb.org/3/discover/movie?api_key=${tmdbKey}&region=IN&with_release_type=2|3&release_date.gte=${fromDateStr}&release_date.lte=${toDateStr}&sort_by=popularity.desc&page=1`;
        const res = await fetch(discoverUrl).catch(() => null);
        if (!res || !res.ok) return [];
        const data = await res.json().catch(() => null);
        if (!data || !Array.isArray(data.results)) return [];

        const candidates = data.results.filter((m: any) => m && m.id && m.title && m.poster_path).slice(0, 16);

        const resolvedMovies = await Promise.all(
          candidates.map(async (candidate: any) => {
            try {
              const detailUrl = `https://api.themoviedb.org/3/movie/${candidate.id}?api_key=${tmdbKey}&append_to_response=release_dates,external_ids,credits,videos`;
              const dRes = await fetch(detailUrl).catch(() => null);
              if (!dRes || !dRes.ok) return null;
              const tmdbMovie = await dRes.json().catch(() => null);
              if (!tmdbMovie) return null;

              const inReleases = tmdbMovie.release_dates?.results?.find((r: any) => r.iso_3166_1 === 'IN');
              const inTheatrical = inReleases?.release_dates?.find((r: any) => (r.type === 2 || r.type === 3) && r.release_date);
              const rawDateISO = inTheatrical?.release_date ? inTheatrical.release_date.slice(0, 10) : (tmdbMovie.release_date || candidate.release_date || '').slice(0, 10);
              if (!rawDateISO) return null;

              const status = computeReleaseStatus(rawDateISO, deviceToday);
              if (!status) return null;

              const imdbId = tmdbMovie.external_ids?.imdb_id;
              const videos = tmdbMovie.videos?.results || [];
              const trailerKey = pickCleanTrailerKey(videos) || (videos.find((v: any) => v.site === 'YouTube')?.key) || '';

              const director = tmdbMovie.credits?.crew?.find((c: any) => c.job === 'Director')?.name || 'Director';
              const starring = Array.isArray(tmdbMovie.credits?.cast)
                ? tmdbMovie.credits.cast.slice(0, 4).map((c: any) => c.name)
                : [];

              let omdbRating: string | undefined = undefined;
              let omdbVotes: string | undefined = undefined;
              let runtime = tmdbMovie.runtime ? `${tmdbMovie.runtime} min` : undefined;
              let genre = tmdbMovie.genres?.[0]?.name;

              if (imdbId && /^tt\d{7,10}$/.test(imdbId)) {
                // 1. Direct verified static cache resolution for zero latency
                try {
                  const staticRes = await fetch('/data/cache/imdb_ratings_live.json').catch(() => null);
                  if (staticRes && staticRes.ok) {
                    const cacheMap = await staticRes.json().catch(() => null);
                    if (cacheMap && cacheMap[imdbId]) {
                      omdbRating = cacheMap[imdbId].rating;
                      omdbVotes = cacheMap[imdbId].votes;
                    }
                  }
                } catch {}

                // 2. Query OMDb API if key provided and not resolved yet
                if (!omdbRating && omdbKey) {
                  try {
                    const oRes = await fetch(`https://www.omdbapi.com/?apikey=${omdbKey}&i=${imdbId}&plot=full`).catch(() => null);
                    if (oRes && oRes.ok) {
                      const omdb = await oRes.json().catch(() => null);
                      if (omdb && omdb.Response !== 'False') {
                        if (omdb.imdbRating && omdb.imdbRating !== 'N/A') omdbRating = omdb.imdbRating;
                        if (omdb.imdbVotes && omdb.imdbVotes !== 'N/A') omdbVotes = omdb.imdbVotes;
                        if (omdb.Runtime && omdb.Runtime !== 'N/A') runtime = omdb.Runtime;
                        if (omdb.Genre && omdb.Genre !== 'N/A') genre = omdb.Genre;
                      }
                    }
                  } catch {}
                }

                // 3. Fallback to serverless API endpoint
                if (!omdbRating) {
                  try {
                    const lRes = await fetch(`/api/imdb-rating?id=${encodeURIComponent(imdbId)}`).catch(() => null);
                    if (lRes && lRes.ok) {
                      const lData = await lRes.json().catch(() => null);
                      if (lData && lData.ok && lData.rating) {
                        omdbRating = lData.rating;
                        if (lData.votes) omdbVotes = lData.votes;
                      }
                    }
                  } catch {}
                }
              }

              const releaseYear = parseInt(rawDateISO.slice(0, 4), 10) || new Date().getFullYear();
              const posterUrl = `https://image.tmdb.org/t/p/w780${tmdbMovie.poster_path || candidate.poster_path}`;

              const film: A24Film = {
                id: imdbId || String(tmdbMovie.id),
                imdbId: imdbId || undefined,
                title: tmdbMovie.title || candidate.title,
                year: releaseYear,
                releaseDate: rawDateISO,
                rawDate: rawDateISO,
                dateSource: 'TMDB (IN Theatrical)',
                dateCountry: 'IN',
                dateType: inTheatrical?.type || 3,
                fetchedAt: new Date().toISOString(),
                status,
                releaseStatus: status,
                director,
                starring,
                language: tmdbMovie.original_language || candidate.original_language || 'hi',
                posterUrl,
                discArtUrl: posterUrl,
                rating: omdbRating ? parseFloat(omdbRating) : (tmdbMovie.vote_average ? parseFloat(tmdbMovie.vote_average.toFixed(1)) : 0),
                imdbRating: omdbRating,
                imdbVotes: omdbVotes,
                overview: tmdbMovie.overview || candidate.overview || '',
                runtime,
                genre,
                imdbUrl: imdbId ? `https://www.imdb.com/title/${imdbId}/` : undefined,
                trailerUrl: trailerKey ? `https://www.youtube.com/watch?v=${trailerKey}` : undefined,
                trailerYoutubeId: trailerKey,
                popularity: tmdbMovie.popularity || candidate.popularity || 0,
                countriesCount: Array.isArray(tmdbMovie.release_dates?.results) ? tmdbMovie.release_dates.results.length : 1,
              };
              return film;
            } catch {
              return null;
            }
          })
        );

        return resolvedMovies.filter((f): f is A24Film => f !== null);
      } catch {
        return [];
      }
    };

    let isRefreshing = false;
    let lastRefreshAt = 0;
    const REFRESH_DEBOUNCE_MS = 15000;
    const POLL_INTERVAL_MS = 5 * 60 * 1000;

    const loadDailyTheatricalFilms = async ({ background = false } = {}) => {
      if (isRefreshing) return;
      isRefreshing = true;
      lastRefreshAt = Date.now();
      if (!background && filmsRef.current.length === 0) {
        setIsApiLoading(true);
      }

      const deviceToday = getDeviceToday();

      try {
        // 1. Primary: query live /api/movies backend with cache-busting & no-store
        try {
          const res = await fetch(
            `/api/movies?today=${deviceToday.iso}&tz=${encodeURIComponent(deviceToday.tz)}&t=${Date.now()}`,
            { cache: 'no-store' }
          );
          if (res.ok) {
            const contentType = res.headers.get('content-type') || '';
            if (contentType.includes('application/json')) {
              const data = await res.json();
              if (!isCancelled && data?.ok && Array.isArray(data.movies) && data.movies.length > 0) {
                const applied = applyFilmList(data.movies, deviceToday);
                if (applied) {
                  setIsApiLoading(false);
                  return;
                }
              }
            }
          }
        } catch (err) {
          console.warn('/api/movies backend unreachable:', err);
        }

        // 2. Fallback: client-side dynamic TMDB discovery (only when key is configured)
        try {
          const directFilms = await fetchClientDirectTheatricalFilms(deviceToday);
          if (!isCancelled && directFilms.length > 0) {
            const applied = applyFilmList(directFilms, deviceToday);
            if (applied) {
              setIsApiLoading(false);
              return;
            }
          }
        } catch (err) {
          console.warn('Client direct TMDB discovery:', err);
        }

        if (!isCancelled && filmsRef.current.length === 0) {
          setFilms([]);
          setApiError("Couldn't load verified releases");
          onHeroReadyRef.current?.();
          setIsApiLoading(false);
        }
      } finally {
        isRefreshing = false;
      }
    };

    // Initial load on mount
    loadDailyTheatricalFilms();

    let lastCalendarIso = getDeviceToday().iso;

    const handleVisibilityOrPoll = ({ forceFetch = false } = {}) => {
      const curToday = getDeviceToday();
      const rolledOver = curToday.iso !== lastCalendarIso;

      if (rolledOver) {
        lastCalendarIso = curToday.iso;
        setTheatricalDate(getTheatricalDateInfo(curToday));
        // Immediately recompute labels & window for the new calendar day without waiting on network
        if (filmsRef.current.length > 0) {
          applyFilmList(filmsRef.current, curToday);
        }
      }

      const elapsed = Date.now() - lastRefreshAt;
      if (rolledOver || forceFetch || elapsed >= REFRESH_DEBOUNCE_MS) {
        loadDailyTheatricalFilms({ background: true });
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        handleVisibilityOrPoll();
      }
    };

    const handleWindowFocus = () => {
      handleVisibilityOrPoll();
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', handleWindowFocus);

    // Background polling every 5 minutes while mounted
    const pollTimer = setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState !== 'hidden') {
        handleVisibilityOrPoll({ forceFetch: true });
      }
    }, POLL_INTERVAL_MS);

    // Midnight rollover timer to re-evaluate right when the local date changes
    let midnightTimer: ReturnType<typeof setTimeout>;
    const scheduleMidnightCheck = () => {
      const nowToday = getDeviceToday();
      const nextMidnight = new Date(nowToday.y, nowToday.m - 1, nowToday.d + 1, 0, 0, 5);
      const msUntilMidnight = Math.max(1000, nextMidnight.getTime() - Date.now());
      midnightTimer = setTimeout(() => {
        if (!isCancelled) {
          handleVisibilityOrPoll({ forceFetch: true });
          scheduleMidnightCheck();
        }
      }, msUntilMidnight);
    };
    scheduleMidnightCheck();

    return () => {
      isCancelled = true;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', handleWindowFocus);
      clearInterval(pollTimer);
      clearTimeout(midnightTimer);
    };
  }, []);

  // References for Three.js state
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.Camera | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const discsRef = useRef<THREE.Group[]>([]);
  const galleryGroupRef = useRef<THREE.Group | null>(null);
  const animStateRef = useRef({ progress: 0 });
  const isDraggingRef = useRef(false);
  const hasDraggedRef = useRef(false);
  const isSpinningRef = useRef(false);
  const spinningDiscIdxRef = useRef<number | null>(null);
  const activeIndexRef = useRef(0);
  const targetIndexRef = useRef(0);
  const prevProgressRef = useRef(0);

  const startProgressRef = useRef(0);
  const mousePosRef = useRef({ x: 0, y: 0 });
  const targetTiltRef = useRef({ x: -0.15, y: 0 });
  const currentTiltRef = useRef({ x: -0.15, y: 0 });

  const activeFilm = films[activeIndex] || films[0] || null;

  // Rebuild 3D discs ONLY when film list IDs/posters change (never tear down textures on rating ticks)
  const filmStructureKey = films.map(f => `${f.id}:${f.posterUrl}`).join('|');

  useEffect(() => {
    if (buildDiscsRef.current) {
      buildDiscsRef.current(filmsRef.current);
    }
  }, [filmStructureKey]);

  // Sync updated film metadata to existing disc userData cleanly without rebuilding WebGL meshes
  useEffect(() => {
    discsRef.current.forEach((dg, idx) => {
      if (dg && films[idx]) {
        dg.userData.film = films[idx];
      }
    });
  }, [films]);

  // Batch resolve live authentic IMDb ratings and vote counts for all gallery movies globally
  const filmIdsKey = films
    .map(f => f.imdbId || (f.id && String(f.id).startsWith('tt') ? f.id : null))
    .filter((id): id is string => Boolean(id))
    .join(',');

  useEffect(() => {
    if (!filmIdsKey) return;
    const ids = filmIdsKey.split(',');

    let isCancelled = false;

    const applyRatings = (ratings: Record<string, any>) => {
      if (isCancelled) return;
      setFilms(prev => {
        let changed = false;
        const next = prev.map(f => {
          const filmId = f.imdbId || (f.id && String(f.id).startsWith('tt') ? f.id : null);
          const live = filmId ? ratings[filmId] : null;
          if (live && live.rating && (live.numericRating === undefined || live.numericRating > 0)) {
            const nextVotes = live.votes || f.imdbVotes;
            const nextNum = live.numericRating || f.rating;
            if (f.imdbRating !== live.rating || f.imdbVotes !== nextVotes || f.rating !== nextNum) {
              changed = true;
              return { ...f, imdbRating: live.rating, imdbVotes: nextVotes, rating: nextNum };
            }
          }
          return f;
        });
        if (!changed) return prev;
        filmsSignatureRef.current = next
          .map(f => `${f.id}:${f.releaseDate}:${f.status}:${f.imdbRating || ''}:${f.imdbVotes || ''}`)
          .join('|');
        return next;
      });
    };

    // Query live OMDb/IMDb endpoint first with cache: 'no-store'; fall back to static cache only if unavailable
    fetch(`/api/imdb-rating?ids=${encodeURIComponent(ids.join(','))}&fresh=1&t=${Date.now()}`, { cache: 'no-store' })
      .then(res => res.ok ? res.json() : null)
      .then(data => {
        if (data && data.ok && data.ratings) {
          applyRatings(data.ratings);
        } else {
          return fetch('/data/cache/imdb_ratings_live.json')
            .then(r => r.ok ? r.json() : null)
            .then(map => {
              if (map && typeof map === 'object') applyRatings(map);
            });
        }
      })
      .catch(() => {
        fetch('/data/cache/imdb_ratings_live.json')
          .then(r => r.ok ? r.json() : null)
          .then(map => {
            if (map && typeof map === 'object') applyRatings(map);
          })
          .catch(() => {});
      });

    return () => {
      isCancelled = true;
    };
  }, [filmIdsKey]);

  // Connect existing IMDb API globally to ensure active film has live authentic score and votes
  useEffect(() => {
    if (!activeFilm || !activeFilm.imdbId) return;
    const targetId = activeFilm.imdbId;
    let isCancelled = false;
    fetchLiveImdbRatingForMovie(targetId, true).then((live: any) => {
      if (!isCancelled && live && live.rating) {
        setFilms(prev => {
          let changed = false;
          const next = prev.map(f => {
            if (f.id === activeFilm.id || f.imdbId === targetId) {
              const nextVotes = live.votes || f.imdbVotes;
              const nextNum = live.numericRating || f.rating;
              if (f.imdbRating !== live.rating || f.imdbVotes !== nextVotes || f.rating !== nextNum) {
                changed = true;
                return { ...f, imdbRating: live.rating, imdbVotes: nextVotes, rating: nextNum };
              }
            }
            return f;
          });
          if (!changed) return prev;
          filmsSignatureRef.current = next
            .map(f => `${f.id}:${f.releaseDate}:${f.status}:${f.imdbRating || ''}:${f.imdbVotes || ''}`)
            .join('|');
          return next;
        });
      }
    }).catch(() => {});
    return () => {
      isCancelled = true;
    };
  }, [activeFilm?.id, activeFilm?.imdbId]);

  // Pre-warm official trailer for active film in background for 0-delay instant playback
  useEffect(() => {
    if (!activeFilm || activeFilm.trailerYoutubeId) return;
    const releaseYear = (activeFilm.releaseDate || '').slice(0, 4) || activeFilm.year;
    const tmdbIdParam = activeFilm.id ? `&tmdbId=${activeFilm.id}` : '';
    fetch(`/api/trailer?title=${encodeURIComponent(activeFilm.title)}&year=${encodeURIComponent(String(releaseYear || ''))}${tmdbIdParam}`)
      .then(r => r.json())
      .then(data => {
        if (data?.ok && data.videoId) {
          activeFilm.trailerYoutubeId = data.videoId;
          activeFilm.trailerUrl = `https://www.youtube.com/watch?v=${data.videoId}`;
        }
      })
      .catch(() => {});
  }, [activeFilm?.id]);

  // Circle active or clicked disc 360 degrees
  const triggerDiscSpin = useCallback((_film: A24Film, targetDisc?: THREE.Group, discIndex?: number, onFinish?: () => void) => {
    if (isSpinningRef.current) return;
    const currentIdx = typeof discIndex === 'number' ? discIndex : activeIndexRef.current;
    const disc = targetDisc || discsRef.current[currentIdx];
    if (!disc) return;

    spinningDiscIdxRef.current = currentIdx;
    isSpinningRef.current = true;
    gsap.killTweensOf(disc.rotation);
    gsap.killTweensOf(disc.position);

    const spinTimeline = gsap.timeline({
      onComplete: () => {
        // Ensure resting transformation is exact without any angle or depth snapping
        disc.rotation.y = 0;
        disc.rotation.z = 0;
        disc.position.z = 0;
        spinningDiscIdxRef.current = null;
        isSpinningRef.current = false;

        // Clean breathing gap so Three.js renders the settled resting frame before modal fades in
        setTimeout(() => {
          onFinish?.();
        }, 80);
      }
    });

    // 1. One complete, smooth 360-degree rotation that lands seamlessly at -Math.PI * 2 (0° at center)
    spinTimeline.to(disc.rotation, {
      y: -Math.PI * 2,
      duration: 0.90,
      ease: 'power2.inOut'
    }, 0);

    // 2. Smooth elevation pop forward and return directly to 0 (active center z-depth)
    spinTimeline.to(disc.position, {
      z: 0.36,
      duration: 0.45,
      ease: 'power2.out'
    }, 0);
    spinTimeline.to(disc.position, {
      z: 0,
      duration: 0.45,
      ease: 'power2.in'
    }, 0.45);
  }, []);

  const triggerSpinRef = useRef<(film: A24Film, disc?: THREE.Group, discIndex?: number, onFinish?: () => void) => void>(() => {});
  triggerSpinRef.current = triggerDiscSpin;

  // Glide to specific index smoothly & cleanly one-by-one with GSAP
  const isAnimatingRef = useRef(false);

  const glideToIndex = useCallback((targetIdx: number) => {
    const total = filmsRef.current.length || 1;
    const clamped = Math.max(0, Math.min(total - 1, targetIdx));
    targetIndexRef.current = clamped;
    activeIndexRef.current = clamped;

    const currentProgress = animStateRef.current.progress;
    if (Math.abs(clamped - currentProgress) < 0.001) {
      setActiveIndex(clamped);
      isAnimatingRef.current = false;
      return;
    }

    const reduceMotion = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduceMotion) {
      gsap.killTweensOf(animStateRef.current);
      animStateRef.current.progress = clamped;
      setActiveIndex(clamped);
      isAnimatingRef.current = false;
      return;
    }

    isAnimatingRef.current = true;

    gsap.killTweensOf(animStateRef.current);
    gsap.to(animStateRef.current, {
      progress: clamped,
      duration: 0.36,
      ease: 'power2.out',
      onComplete: () => {
        activeIndexRef.current = clamped;
        targetIndexRef.current = clamped;
        animStateRef.current.progress = clamped;
        setActiveIndex(clamped);
        isAnimatingRef.current = false;
      }
    });
  }, []);

  // Move exactly ONE disc forward smoothly
  const handleNext = useCallback(() => {
    const total = filmsRef.current.length || 1;
    const current = activeIndexRef.current;
    const target = Math.min(total - 1, current + 1);
    if (target !== current) {
      glideToIndex(target);
    }
  }, [glideToIndex]);

  // Move exactly ONE disc backward smoothly
  const handlePrev = useCallback(() => {
    const current = activeIndexRef.current;
    const target = Math.max(0, current - 1);
    if (target !== current) {
      glideToIndex(target);
    }
  }, [glideToIndex]);

  const handleNextRef = useRef(handleNext);
  handleNextRef.current = handleNext;
  const handlePrevRef = useRef(handlePrev);
  handlePrevRef.current = handlePrev;

  // Text animation on active index change
  useEffect(() => {
    gsap.fromTo('.a24-film-title-inner',
      { y: 35, opacity: 0 },
      { y: 0, opacity: 1, duration: 0.55, ease: 'power3.out' }
    );
    gsap.fromTo('.a24-info-panel',
      { y: 15, opacity: 0 },
      { y: 0, opacity: 1, stagger: 0.05, duration: 0.45, ease: 'power2.out' }
    );
  }, [activeIndex]);

  // Main Three.js Scene Setup & Render Loop
  useEffect(() => {
    if (!canvasMountRef.current) return;

    const mount = canvasMountRef.current;
    const width = mount.clientWidth || window.innerWidth;
    const height = mount.clientHeight || window.innerHeight;

    // 1. Scene & Camera
    const scene = new THREE.Scene();
    sceneRef.current = scene;

    const camConfig = getResponsiveCameraConfig(width, height);
    const camera = new THREE.PerspectiveCamera(camConfig.fov, width / height, 0.1, 100);
    camera.position.set(0, camConfig.y, camConfig.z);
    cameraRef.current = camera;

    // 2. Renderer with tone mapping for photorealism (capped pixel ratio for high FPS on mobile/tablets/laptops)
    const isMobileOrTablet = width <= 1024 || (typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches);
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    renderer.setSize(width, height);
    renderer.setPixelRatio(isMobileOrTablet ? Math.min(window.devicePixelRatio, 1.5) : Math.min(window.devicePixelRatio, 1.75));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    rendererRef.current = renderer;
    mount.appendChild(renderer.domElement);
    const domEl = renderer.domElement;

    // 3. Lighting (Three-point studio lighting)
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.7);
    scene.add(ambientLight);

    const keyLight = new THREE.DirectionalLight(0xfff8ee, 1.05);
    keyLight.position.set(2.5, 5, 4.5);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x499ff5, 0.95);
    rimLight.position.set(-3.5, -1.5, -1);
    scene.add(rimLight);

    const fillLight = new THREE.DirectionalLight(0xddeeff, 0.5);
    fillLight.position.set(0, 3, 4);
    scene.add(fillLight);

    // Master gallery group for mouse parallax tilt
    const galleryGroup = new THREE.Group();
    galleryGroup.position.set(0, 0.22, 0);
    scene.add(galleryGroup);
    galleryGroupRef.current = galleryGroup;

    // 4. Shared Geometries & Textures (Optimized geometry complexity & StandardMaterial for smooth GPU performance)
    const vinylTexture = createVinylTexture();
    const vinylGeo = new THREE.CylinderGeometry(1.18, 1.18, 0.014, 48);
    const vinylMat = new THREE.MeshStandardMaterial({
      color: 0x0c0e11,
      roughness: 0.35,
      metalness: 0.72,
      roughnessMap: vinylTexture,
      side: THREE.FrontSide
    });

    const labelGeo = new THREE.CircleGeometry(1.15, 48);
    const spindleGeo = new THREE.RingGeometry(0.09, 0.18, 32);
    const spindleMat = new THREE.MeshStandardMaterial({
      color: 0xe0e6ed,
      metalness: 0.92,
      roughness: 0.15,
      side: THREE.FrontSide
    });

    // 5. Build 3D Discs
    const textureLoader = new THREE.TextureLoader();
    (window as any).__cinverse = { scene, discsRef, filmsRef, textureLoader, THREE };
    const centerHoleGeo = new THREE.CircleGeometry(0.088, 24);
    const centerHoleMat = new THREE.MeshBasicMaterial({ color: 0x050608, side: THREE.FrontSide });

    const buildDiscs = (filmList: A24Film[]) => {
      console.log('[buildDiscs] Building discs for films:', filmList.length);
      if (!galleryGroupRef.current) return;
      // Remove any existing disc meshes
      while (galleryGroupRef.current.children.length > 0) {
        galleryGroupRef.current.remove(galleryGroupRef.current.children[0]);
      }
      discsRef.current = [];

      if (filmList.length === 0) {
        onHeroReadyRef.current?.();
        return;
      }

      filmList.forEach((film, index) => {
        const discGroup = new THREE.Group();
        discGroup.userData = { index, film };

        // Outer Vinyl Disc Base
        const vinylMesh = new THREE.Mesh(vinylGeo, vinylMat);
        vinylMesh.rotation.x = Math.PI / 2;
        discGroup.add(vinylMesh);

        // Cleanly aligned movie poster CD picture disc texture (FrontSide prevents overdraw & Z-fighting)
        const frontMat = new THREE.MeshBasicMaterial({
          side: THREE.FrontSide
        });

        const backMat = new THREE.MeshBasicMaterial({
          side: THREE.FrontSide
        });

        const { frontTexture, backTexture } = loadPosterDiscTextures(textureLoader, film, () => {
          frontMat.needsUpdate = true;
          backMat.needsUpdate = true;
          if (index === 0) {
            onHeroReadyRef.current?.();
          }
        });

        frontMat.map = frontTexture;
        backMat.map = backTexture;
        frontMat.needsUpdate = true;
        backMat.needsUpdate = true;

        const frontLabel = new THREE.Mesh(labelGeo, frontMat);
        frontLabel.position.z = 0.012;
        discGroup.add(frontLabel);

        const backLabel = new THREE.Mesh(labelGeo, backMat);
        backLabel.position.z = -0.012;
        backLabel.rotation.y = Math.PI;
        discGroup.add(backLabel);

        // Spindle metallic hub ring
        const spindleFront = new THREE.Mesh(spindleGeo, spindleMat);
        spindleFront.position.z = 0.013;
        discGroup.add(spindleFront);

        const spindleBack = new THREE.Mesh(spindleGeo, spindleMat);
        spindleBack.position.z = -0.013;
        discGroup.add(spindleBack);

        // Pitch-black center hole
        const holeFront = new THREE.Mesh(centerHoleGeo, centerHoleMat);
        holeFront.position.z = 0.014;
        discGroup.add(holeFront);

        const holeBack = new THREE.Mesh(centerHoleGeo, centerHoleMat);
        holeBack.position.z = -0.014;
        discGroup.add(holeBack);

        galleryGroupRef.current?.add(discGroup);
        discsRef.current.push(discGroup);
      });
    };

    buildDiscsRef.current = buildDiscs;
    buildDiscs(filmsRef.current);

    // 6. GSAP Entrance Animation (Center disc rises up and fans out)
    const introTl = gsap.timeline();
    const centerDisc = discsRef.current[0];
    if (centerDisc) {
      introTl.fromTo(centerDisc.position, 
        { y: -3.2, z: -1.5 }, 
        { y: 0.06, z: 0, duration: 1.5, ease: 'power4.out' }, 0
      );
      introTl.fromTo(centerDisc.rotation, 
        { z: 0 }, 
        { z: 0, duration: 1.2, ease: 'power4.out' }, 0
      );
    }

    discsRef.current.slice(1).forEach((dg, i) => {
      introTl.fromTo(dg.scale, 
        { x: 0.1, y: 0.1, z: 0.1 }, 
        { x: 0.8, y: 0.8, z: 0.8, duration: 1.2, ease: 'power3.out' }, 
        0.3 + i * 0.04
      );
    });

    // 7. Interactive Physics & Render Loop
    let reqId: number;
    let isGalleryVisible = true;
    const galleryObserver = typeof IntersectionObserver !== 'undefined'
      ? new IntersectionObserver(([entry]) => {
          isGalleryVisible = entry.isIntersecting;
        }, { threshold: 0.05 })
      : null;
    if (domEl && galleryObserver) galleryObserver.observe(domEl);

    const hGap = 2.15;
    const depthGap = 0.85;
    const activeDiscY = 0.06;
    const flowBank = 0.28;

    let idleFrames = 0;
    const resetIdle = () => { idleFrames = 0; };

    const animate = () => {
      reqId = requestAnimationFrame(animate);

      // Pause 3D WebGL rendering when tab is hidden, modal/trailer is open, or gallery is offscreen
      if (document.hidden || document.body.style.overflow === 'hidden' || !isGalleryVisible || document.querySelector('.intro-loader:not(.fade-out)')) {
        return;
      }

      // Smooth mouse parallax interpolation
      const tiltDiffX = targetTiltRef.current.x - currentTiltRef.current.x;
      const tiltDiffY = targetTiltRef.current.y - currentTiltRef.current.y;
      if (Math.abs(tiltDiffX) > 0.0001 || Math.abs(tiltDiffY) > 0.0001) {
        currentTiltRef.current.x += tiltDiffX * 0.06;
        currentTiltRef.current.y += tiltDiffY * 0.06;
        if (galleryGroupRef.current) {
          galleryGroupRef.current.rotation.x = currentTiltRef.current.x;
          galleryGroupRef.current.rotation.y = currentTiltRef.current.y;
        }
      }

      // Position each disc based on float progress
      const progress = animStateRef.current.progress;
      const isProgressSettled = Math.abs(progress - prevProgressRef.current) < 0.0001;
      prevProgressRef.current = progress;

      // Smart power saving: pause re-rendering after 15 static idle frames to keep device cool and prevent thermal throttling
      const isStill = !isDraggingRef.current && !isAnimatingRef.current && !isSpinningRef.current && isProgressSettled && Math.abs(tiltDiffX) < 0.0003 && Math.abs(tiltDiffY) < 0.0003;
      if (isStill) {
        idleFrames++;
        if (idleFrames > 15) {
          return;
        }
      } else {
        idleFrames = 0;
      }

      discsRef.current.forEach((dg, idx) => {
        const diff = idx - progress;
        const absDiff = Math.abs(diff);

        // 3D Arc Positioning
        dg.position.x = diff * hGap;

        // If this disc is active and spinning, allow GSAP to freely animate Y/Z rotation and position
        const isThisSpinning = spinningDiscIdxRef.current === idx;
        if (!isThisSpinning) {
          dg.position.z = -absDiff * depthGap;
          dg.rotation.y = diff * flowBank;
          dg.rotation.x = -0.12;
          dg.rotation.z = 0;
        }
        dg.position.y = Math.max(0, 1 - absDiff) * activeDiscY;

        // Scale dropoff with distance
        const baseScale = Math.max(0.68, 1.0 - absDiff * 0.14);
        dg.scale.set(baseScale, baseScale, baseScale);

        // Culling / visibility optimization (cull beyond 3.8 discs)
        dg.visible = absDiff < 3.8;
      });

      renderer.render(scene, camera);
    };

    animate();

    const prefersReducedMotion = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const tempVec3 = new THREE.Vector3();
    const tempEdge = new THREE.Vector3();
    const raycaster = new THREE.Raycaster();
    const mouseVector = new THREE.Vector2();

    // Cache bounding rect & projected center disc coordinates to avoid synchronous layout reads during scroll/mousemove
    let cachedRect: DOMRect | null = null;
    let cachedCircle = { cx: 0, cy: 0, r: 0 };
    let boundsDirty = true;

    const refreshCachedBounds = () => {
      if (!domEl || !cameraRef.current) return;
      const rect = domEl.getBoundingClientRect();
      cachedRect = rect;
      tempVec3.set(0, 0.28, 0);
      tempVec3.project(cameraRef.current);
      const cx = rect.left + (tempVec3.x * 0.5 + 0.5) * rect.width;
      const cy = rect.top + (-tempVec3.y * 0.5 + 0.5) * rect.height;

      tempEdge.set(1.22, 0.28, 0);
      tempEdge.project(cameraRef.current);
      const edgeX = rect.left + (tempEdge.x * 0.5 + 0.5) * rect.width;
      cachedCircle = { cx, cy, r: Math.abs(edgeX - cx) };
      boundsDirty = false;
    };

    const markBoundsDirty = () => { boundsDirty = true; };

    let resizeRafId: number | null = null;
    let lastRenderW = 0;
    let lastRenderH = 0;
    const handleResize = () => {
      boundsDirty = true;
      if (resizeRafId !== null) cancelAnimationFrame(resizeRafId);
      resizeRafId = requestAnimationFrame(() => {
        if (!canvasMountRef.current || !rendererRef.current || !cameraRef.current) return;
        const w = canvasMountRef.current.clientWidth || window.innerWidth;
        const h = canvasMountRef.current.clientHeight || window.innerHeight;
        if (Math.abs(w - lastRenderW) < 3 && Math.abs(h - lastRenderH) < 3) {
          refreshCachedBounds();
          return;
        }
        lastRenderW = w;
        lastRenderH = h;
        resetIdle();
        const cam = cameraRef.current as THREE.PerspectiveCamera;
        cam.aspect = w / h;
        const camConfig = getResponsiveCameraConfig(w, h);
        cam.fov = camConfig.fov;
        cam.position.z = camConfig.z;
        cam.position.y = camConfig.y;
        cam.updateProjectionMatrix();
        rendererRef.current.setSize(w, h);
        refreshCachedBounds();
      });
    };

    window.addEventListener('resize', handleResize, { passive: true });
    window.addEventListener('scroll', markBoundsDirty, { passive: true });
    refreshCachedBounds();

    const checkIsOverCd = (clientX: number, clientY: number, allowMeshRaytest = true): boolean => {
      if (!domEl || !cameraRef.current) return false;
      if (boundsDirty || !cachedRect) refreshCachedBounds();
      const rect = cachedRect;
      if (!rect || rect.bottom <= 50 || rect.top >= window.innerHeight - 50) return false;
      if (clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) return false;

      if (Math.hypot(clientX - cachedCircle.cx, clientY - cachedCircle.cy) <= cachedCircle.r) {
        return true;
      }

      if (allowMeshRaytest && galleryGroupRef.current && cameraRef.current) {
        mouseVector.x = ((clientX - rect.left) / rect.width) * 2 - 1;
        mouseVector.y = -((clientY - rect.top) / rect.height) * 2 + 1;
        raycaster.setFromCamera(mouseVector, cameraRef.current);
        const hits = raycaster.intersectObjects(galleryGroupRef.current.children, true);
        if (hits.length > 0) return true;
      }

      return false;
    };

    let mouseRafId: number | null = null;
    let lastMouseClientX = 0;
    let lastMouseClientY = 0;
    let lastCursorStyle = '';

    const setCanvasCursor = (next: string) => {
      if (domEl && lastCursorStyle !== next) {
        lastCursorStyle = next;
        domEl.style.cursor = next;
      }
    };

    const handleMouseMove = (e: MouseEvent) => {
      if (prefersReducedMotion || document.hidden || document.body.style.overflow === 'hidden' || !isGalleryVisible) return;
      if (window.matchMedia('(pointer: coarse)').matches) return;
      lastMouseClientX = e.clientX;
      lastMouseClientY = e.clientY;
      if (mouseRafId !== null) return;

      mouseRafId = requestAnimationFrame(() => {
        mouseRafId = null;
        if (document.hidden || !isGalleryVisible) return;
        resetIdle();
        const nx = (lastMouseClientX / (window.innerWidth || 1)) * 2 - 1;
        const ny = (lastMouseClientY / (window.innerHeight || 1)) * 2 - 1;
        mousePosRef.current = { x: nx, y: ny };
        targetTiltRef.current = {
          x: -0.15 - ny * 0.12,
          y: nx * 0.16
        };

        if (!isDraggingRef.current) {
          const isOver = checkIsOverCd(lastMouseClientX, lastMouseClientY, true);
          setCanvasCursor(isOver ? 'grab' : 'default');
        }
      });
    };

    const heroContainer = (containerRef.current || domEl) as HTMLElement;
    heroContainer.addEventListener('mousemove', handleMouseMove, { passive: true });

    // Precise Cursor-Aware Scrolling scoped strictly to the hero container (never blocking rest of page):
    // Strictly advances ONE disc per scroll gesture, normalizing pixel/line/page wheel units across OS/trackpads.
    let isGestureLocked = false;
    let wheelDeltaAccumulator = 0;
    let gestureIdleTimer: ReturnType<typeof setTimeout> | null = null;
    let lastScrollDirection = 0;

    const handleWheel = (e: WheelEvent) => {
      if (
        document.body.style.overflow === 'hidden' ||
        document.getElementById('modalCard') ||
        document.getElementById('modalBackdrop') ||
        document.querySelector('.header-motion-search-overlay.open') ||
        document.querySelector('.trailer-lightbox') ||
        document.querySelector('[role="dialog"]') ||
        (e.target as HTMLElement)?.closest('#modalCard, #modalBackdrop, .header-motion-search-overlay, .trailer-lightbox, [role="dialog"], .a24-index-drawer')
      ) {
        return;
      }

      // Only intercept wheel events when pointer is directly on a CD; otherwise let native/Lenis scroll pass through
      if (!checkIsOverCd(e.clientX, e.clientY, true)) {
        return;
      }

      e.preventDefault();
      e.stopPropagation();
      resetIdle();

      let delta = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
      if (e.deltaMode === 1) {
        delta *= 28; // Normalize DOM_DELTA_LINE (Firefox / older browsers)
      } else if (e.deltaMode === 2) {
        delta *= (window.innerHeight || 600) * 0.5; // Normalize DOM_DELTA_PAGE
      }
      if (Math.abs(delta) < 1.0) return;

      const direction = delta > 0 ? 1 : -1;

      if (gestureIdleTimer) clearTimeout(gestureIdleTimer);
      gestureIdleTimer = setTimeout(() => {
        isGestureLocked = false;
        wheelDeltaAccumulator = 0;
      }, 120);

      if (isGestureLocked && direction !== lastScrollDirection && Math.abs(delta) > 8) {
        isGestureLocked = false;
        wheelDeltaAccumulator = 0;
      }

      if (isGestureLocked || isAnimatingRef.current) {
        return;
      }

      wheelDeltaAccumulator += delta;

      const isDiscreteClick = Math.abs(delta) >= 28 || e.deltaMode === 1;
      const threshold = isDiscreteClick ? 14 : 22;

      if (Math.abs(wheelDeltaAccumulator) >= threshold) {
        isGestureLocked = true;
        lastScrollDirection = direction;
        wheelDeltaAccumulator = 0;

        if (direction > 0) {
          handleNextRef.current();
        } else {
          handlePrevRef.current();
        }
      }
    };

    heroContainer.addEventListener('wheel', handleWheel, { passive: false });

    // Unified Drag / Swipe Interaction (Mouse drag + passive Touch swipe without trapping iOS/Android vertical scroll)
    let pointerStartX = 0;
    let pointerStartY = 0;
    let pointerStartTime = 0;
    let activePointerId: number | null = null;
    let activePointerType = 'mouse';
    let pointerDirection: 'none' | 'horizontal' | 'vertical' = 'none';
    let dragResetTimer: ReturnType<typeof setTimeout> | null = null;

    const handlePointerDown = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (
        document.body.style.overflow === 'hidden' ||
        document.getElementById('modalCard') ||
        document.querySelector('.header-motion-search-overlay.open') ||
        document.querySelector('.trailer-lightbox') ||
        (e.target as HTMLElement)?.closest('.a24-index-drawer, .a24-experience-info button, .a24-experience-info a, .a24-carousel-controls button, .a24-hero-top button')
      ) {
        return;
      }
      resetIdle();
      activePointerId = e.pointerId;
      activePointerType = e.pointerType || 'mouse';
      isDraggingRef.current = true;
      hasDraggedRef.current = false;
      pointerStartX = e.clientX;
      pointerStartY = e.clientY;
      pointerStartTime = performance.now();
      pointerDirection = 'none';
      startProgressRef.current = animStateRef.current.progress;
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (!isDraggingRef.current || (activePointerId !== null && e.pointerId !== activePointerId)) return;
      resetIdle();
      const dx = e.clientX - pointerStartX;
      const dy = e.clientY - pointerStartY;
      const absDx = Math.abs(dx);
      const absDy = Math.abs(dy);

      if (pointerDirection === 'none') {
        if (absDy > 10 && absDy > absDx) {
          // Release immediately so browser compositor handles vertical page scroll natively
          pointerDirection = 'vertical';
          isDraggingRef.current = false;
          hasDraggedRef.current = false;
          activePointerId = null;
          return;
        } else if (absDx > 8 && absDx > absDy) {
          pointerDirection = 'horizontal';
          hasDraggedRef.current = true;
          gsap.killTweensOf(animStateRef.current);
          if (activePointerType === 'mouse') setCanvasCursor('grabbing');
        }
      }

      if (pointerDirection === 'horizontal') {
        // Never preventDefault on touch gestures so native compositor scroll momentum is never trapped on mobile/tablet
        if (activePointerType === 'mouse' && e.cancelable) e.preventDefault();
        const screenFactor = Math.max(340, Math.min(window.innerWidth, 560));
        const rawScrub = -dx / (screenFactor * 0.75);
        const clampedScrub = Math.max(-1.0, Math.min(1.0, rawScrub));
        const total = filmsRef.current.length || 1;
        const nextP = Math.max(0, Math.min(total - 1, startProgressRef.current + clampedScrub));
        animStateRef.current.progress = nextP;
      }
    };

    const finishDrag = (endX?: number) => {
      if (!isDraggingRef.current && pointerDirection !== 'horizontal') return;
      resetIdle();
      isDraggingRef.current = false;
      activePointerId = null;
      if (activePointerType === 'mouse') setCanvasCursor('grab');

      if (pointerDirection === 'horizontal' && hasDraggedRef.current && typeof endX === 'number') {
        const elapsed = Math.max(1, performance.now() - pointerStartTime);
        const dx = endX - pointerStartX;
        const vx = dx / elapsed;

        const baseIndex = Math.round(startProgressRef.current);
        let targetIndex = baseIndex;
        if (Math.abs(vx) > 0.14 || Math.abs(dx) > 22) {
          targetIndex = baseIndex + (dx < 0 ? 1 : -1);
        }

        const total = filmsRef.current.length || 1;
        targetIndex = Math.max(0, Math.min(total - 1, targetIndex));
        glideToIndex(targetIndex);
      } else if (pointerDirection === 'horizontal') {
        glideToIndex(Math.round(animStateRef.current.progress));
      }

      if (dragResetTimer) clearTimeout(dragResetTimer);
      dragResetTimer = setTimeout(() => {
        hasDraggedRef.current = false;
      }, 60);
      pointerDirection = 'none';
    };

    const handlePointerUp = (e: PointerEvent) => {
      if (activePointerId !== null && e.pointerId !== activePointerId) return;
      finishDrag(e.clientX);
    };

    const handlePointerCancel = (e: PointerEvent) => {
      if (activePointerId !== null && e.pointerId !== activePointerId) return;
      finishDrag();
    };

    heroContainer.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('pointerup', handlePointerUp, { passive: true });
    window.addEventListener('pointercancel', handlePointerCancel, { passive: true });

    const handleClick = (e: MouseEvent) => {
      if (hasDraggedRef.current) {
        hasDraggedRef.current = false;
        return;
      }

      refreshCachedBounds();
      const rect = cachedRect || domEl.getBoundingClientRect();
      mouseVector.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      mouseVector.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      raycaster.setFromCamera(mouseVector, camera);
      const intersects = raycaster.intersectObjects(galleryGroup.children, true);

      let targetFilm: A24Film | null = null;
      let targetDiscGroup: THREE.Group | null = null;
      let targetIndex: number | null = null;

      if (intersects.length > 0) {
        let obj: THREE.Object3D | null = intersects[0].object;
        while (obj && !obj.userData?.film && obj.parent) {
          obj = obj.parent;
        }

        if (obj && typeof obj.userData?.index === 'number') {
          targetIndex = obj.userData.index;
          targetFilm = obj.userData.film as A24Film;
          targetDiscGroup = obj as THREE.Group;
        }
      }

      if (!targetFilm && checkIsOverCd(e.clientX, e.clientY, false)) {
        const curIdx = activeIndexRef.current;
        targetIndex = curIdx;
        targetDiscGroup = discsRef.current[curIdx] || null;
        targetFilm = targetDiscGroup?.userData?.film || filmsRef.current[curIdx] || null;
      }

      if (targetFilm) {
        const resolvedIdx = targetIndex !== null ? targetIndex : activeIndexRef.current;
        const discToSpin = targetDiscGroup || discsRef.current[resolvedIdx];
        const filmToPlay = targetFilm;

        if (targetIndex !== null && targetIndex !== activeIndexRef.current) {
          glideToIndex(targetIndex);
        }

        if (discToSpin) {
          triggerSpinRef.current(targetFilm, discToSpin, resolvedIdx, () => {
            setSelectedFilmForTrailer(filmToPlay);
            setIsTrailerOpen(true);
          });
        } else {
          setSelectedFilmForTrailer(filmToPlay);
          setIsTrailerOpen(true);
        }
      }
    };

    domEl.addEventListener('click', handleClick);

    const handleKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (e.target as HTMLElement)?.isContentEditable) return;
      if (document.body.style.overflow === 'hidden' || document.querySelector('[role="dialog"]')) return;
      if (e.key === 'ArrowRight') {
        handleNext();
      } else if (e.key === 'ArrowLeft') {
        handlePrev();
      }
    };

    window.addEventListener('keydown', handleKeyDown);

    return () => {
      galleryObserver?.disconnect();
      cancelAnimationFrame(reqId);
      if (resizeRafId !== null) cancelAnimationFrame(resizeRafId);
      if (mouseRafId !== null) cancelAnimationFrame(mouseRafId);
      if (gestureIdleTimer) clearTimeout(gestureIdleTimer);
      if (dragResetTimer) clearTimeout(dragResetTimer);
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('scroll', markBoundsDirty);
      heroContainer.removeEventListener('mousemove', handleMouseMove);
      heroContainer.removeEventListener('wheel', handleWheel);
      heroContainer.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerCancel);
      domEl.removeEventListener('click', handleClick);
      window.removeEventListener('keydown', handleKeyDown);

      if (mount.contains(domEl)) {
        mount.removeChild(domEl);
      }
      renderer.dispose();
      vinylGeo.dispose();
      vinylMat.dispose();
      labelGeo.dispose();
      spindleGeo.dispose();
      spindleMat.dispose();
      vinylTexture.dispose();
    };
  }, []);

  return (
    <section id="upcoming-theaters" className="a24-disc-hero" ref={containerRef}>
      {/* 3D WebGL Canvas */}
      <div className="a24-experience-canvas" ref={canvasMountRef} />
      {isApiLoading && <div className="a24-hologram-disc-loader" />}

      {/* Foreground UI Overlay */}
      <div className="a24-experience-wrap">
        {/* Top Header Row */}
        <div className="a24-hero-top">
          <button
            className="a24-index-toggle"
            onClick={() => setIsIndexOpen(!isIndexOpen)}
          >
            <List size={14} />
            <span>{isApiLoading ? 'LOADING...' : apiError ? 'ERROR' : `INDEX (${films.length})`}</span>
          </button>
        </div>

        {/* Main Hero Body Row */}
        <div className="a24-hero-body">
          {/* Left: Active Film Info */}
          {isApiLoading ? (
            <div className="a24-experience-info a24-skeleton-wrap">
              <div className="a24-skeleton-line" style={{ width: '56px', height: '14px', marginBottom: '8px' }} />
              <div className="a24-skeleton-line a24-skeleton-title" />
              <div className="a24-info-content">
                <div className="a24-skeleton-line a24-skeleton-row" style={{ marginBottom: '8px' }} />
                <div className="a24-skeleton-line a24-skeleton-row" style={{ marginBottom: '8px' }} />
                <div className="a24-skeleton-line a24-skeleton-row" />
              </div>
              <div className="a24-skeleton-actions">
                <div className="a24-skeleton-line a24-skeleton-btn" />
                <div className="a24-skeleton-line a24-skeleton-btn" />
              </div>
            </div>
          ) : activeFilm ? (
            <div className="a24-experience-info">
              <div className="a24-film-count">
                {String(activeIndex + 1).padStart(2, '0')} / {String(films.length).padStart(2, '0')}
              </div>

              <div className="a24-film-title">
                <span className="a24-film-title-inner">{activeFilm.title}</span>
              </div>

              <div className="a24-info-content">
                {activeFilm.industry && (
                  <div className="a24-info-panel">
                    <span className="a24-subheading-xs">INDUSTRY</span>
                    <p className="a24-paragraph-m">{activeFilm.industry}</p>
                  </div>
                )}

                <div className="a24-info-panel">
                  <span className="a24-subheading-xs">IMDB RATING</span>
                  <p className="a24-paragraph-m" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                    <span style={{ background: '#f5c518', color: '#000000', fontSize: '0.65rem', fontWeight: 900, padding: '2px 6px', borderRadius: '3px', letterSpacing: '0.04em' }}>IMDb</span>
                    {activeFilm.imdbRating && activeFilm.imdbRating !== 'N/A' ? (
                      <>
                        <span style={{ color: '#f5c518', fontWeight: 800 }}>★ {activeFilm.imdbRating}/10</span>
                        {activeFilm.imdbVotes && <span style={{ color: '#888', fontSize: '0.75rem' }}>({String(activeFilm.imdbVotes).replace(/\s*votes$/i, '')})</span>}
                      </>
                    ) : (
                      <span style={{ color: '#888', fontSize: '0.85rem' }}>Not Rated Yet</span>
                    )}
                  </p>
                </div>

                <div className="a24-info-panel">
                  <span className="a24-subheading-xs">THEATRICAL STATUS</span>
                  <p
                    className="a24-paragraph-m"
                    style={{
                      color: '#ff9f43',
                      fontWeight: 700,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px'
                    }}
                  >
                    <span
                      style={{
                        width: '6px',
                        height: '6px',
                        borderRadius: '50%',
                        background: '#ff9f43',
                        display: 'inline-block'
                      }}
                    />
                    {computeReleaseStatus(activeFilm.releaseDate, getDeviceToday()) || 'Not currently showing'}
                  </p>
                </div>

                {activeFilm.director && activeFilm.director !== 'N/A' && (
                  <div className="a24-info-panel">
                    <span className="a24-subheading-xs">DIRECTED BY</span>
                    <p className="a24-paragraph-m">{activeFilm.director}</p>
                  </div>
                )}

                {activeFilm.year && (
                  <div className="a24-info-panel">
                    <span className="a24-subheading-xs">YEAR</span>
                    <p className="a24-paragraph-m">{activeFilm.year}</p>
                  </div>
                )}

                {activeFilm.starring && activeFilm.starring.length > 0 && (
                  <div className="a24-info-panel">
                    <span className="a24-subheading-xs">STARRING</span>
                    <p className="a24-paragraph-m">{activeFilm.starring.slice(0, 3).join(', ')}</p>
                  </div>
                )}
              </div>

              <div className="a24-actions">
                <button
                  className="a24-btn-trailer"
                  onClick={() => {
                    setSelectedFilmForTrailer(activeFilm);
                    setIsTrailerOpen(true);
                  }}
                  title="Watch Official Theatrical Trailer"
                >
                  <Play size={13} fill="currentColor" />
                  <span>TRAILER</span>
                </button>

                <a
                  href={activeFilm.imdbUrl || `https://www.imdb.com/title/${activeFilm.imdbId}/`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="a24-btn-imdb"
                  title="View Upcoming Release on IMDb"
                >
                  <ExternalLink size={13} />
                  <span>VIEW ON IMDB</span>
                </a>

                <button
                  className="a24-btn-details"
                  onClick={() => onOpenMovieModal?.(activeFilm.title)}
                  title="View full film details"
                >
                  <Info size={14} />
                </button>
              </div>
            </div>
          ) : (
            <div className="a24-experience-info">
              <div className="a24-film-title">
                <span className="a24-film-title-inner">
                  {apiError || 'No Theatrical Releases In Window'}
                </span>
              </div>
            </div>
          )}
          {/* Right: Carousel Controls */}
          <div className="a24-carousel-controls">
            <div className="a24-drag-cue">
              <span>DRAG / SCROLL</span>
            </div>

            <button
              className="a24-nav-btn"
              onClick={handlePrev}
              disabled={activeIndex === 0}
              title="Previous Disc (Arrow Left)"
            >
              <ChevronLeft size={18} />
            </button>

            <button
              className="a24-nav-btn"
              onClick={handleNext}
              disabled={activeIndex === films.length - 1}
              title="Next Disc (Arrow Right)"
            >
              <ChevronRight size={18} />
            </button>
          </div>
        </div>
      </div>

      {/* Film Index Drawer */}
      <div className={`a24-index-drawer ${isIndexOpen ? 'is-open' : ''}`}>
        <div className="a24-index-header">
          <h3 className="a24-index-title">UPCOMING IN THEATERS • {theatricalDate.formattedBadge} (IMDB RELEASE CALENDAR)</h3>
          <button className="a24-index-close" onClick={() => setIsIndexOpen(false)}>
            [ CLOSE ]
          </button>
        </div>

        <div className="a24-index-list" data-lenis-prevent>
          {films.map((film, idx) => (
            <button
              key={film.id}
              className={`a24-index-item ${idx === activeIndex ? 'is-active' : ''}`}
              onClick={() => {
                glideToIndex(idx);
                setIsIndexOpen(false);
              }}
            >
              <span>{String(idx + 1).padStart(2, '0')}. {film.title}</span>
              <span className="a24-index-item-year" style={{ color: '#f5c518', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                {film.releaseDate && (
                  <span style={{ fontSize: '0.62rem', background: 'rgba(255, 159, 67, 0.15)', color: '#ff9f43', padding: '1px 5px', borderRadius: '3px', fontWeight: 700 }}>
                    {film.releaseDate}
                  </span>
                )}
                {film.imdbRating && film.imdbRating !== 'N/A' ? (
                  <span>★ {film.imdbRating}</span>
                ) : (
                  <span style={{ color: '#888', fontWeight: 500 }}>Unrated</span>
                )}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Cinematic A24 Trailer Lightbox */}
      <A24TrailerLightbox
        film={selectedFilmForTrailer}
        isOpen={isTrailerOpen}
        onClose={() => setIsTrailerOpen(false)}
      />
    </section>
  );
};

export { MoviesGallery as A24DiscGallery };
export default MoviesGallery;

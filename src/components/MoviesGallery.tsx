import React, { useEffect, useRef, useState, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { normalizeIsoDate } from '../utils/releaseDateResolver';
import { fetchWithTimeout } from '../utils/fetchWithTimeout';
import * as THREE from 'three';
import { cropPosterToSquareCanvas } from '../utils/posterCrop';
import { safeLocalStorage } from '../utils/safeStorage';
import { useDialogFocusTrap } from '../utils/dialogFocusTrap';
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
import { fetchLiveImdbRatingForMovie, fetchTMDBMovieById, fetchTrailerVideoId, MOVIE_METADATA_UPDATED_EVENT, type MovieMetadataPatch, fetchVerifiedMoviesApi } from '../data/api';
import { formatDisplayRating, getImdbUrl, isMovieUnreleased } from '../utils/imdb';
import { A24TrailerLightbox } from './A24TrailerLightbox';
import { ChevronLeft, ChevronRight, Play, Info, List, ExternalLink } from 'lucide-react';
import { classifySwipe } from '../utils/swipeIntent';
import { hasWebGL2Support, isSoftwareWebGL } from '../utils/webgl';

export interface MoviesGalleryProps {
  onOpenMovieModal?: (filmOrTitle: A24Film | string) => void;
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
  const raw = (film.posterUrl || film.discArtUrl || '').trim();
  if (!raw) return '';
  if (raw.includes('image.tmdb.org/t/p/')) {
    return raw.replace(/\/t\/p\/(w\d+|original)\//, '/t/p/w780/');
  }
  if (raw.includes('media-amazon.com') && /_S[XY]\d+\./i.test(raw)) {
    return raw.replace(/_S[XY]\d+\./i, '_SX900.');
  }
  return raw;
}

function resolvePosterSrcSet(film: A24Film): string | undefined {
  const raw = resolvePosterUrl(film);
  if (!raw.includes('image.tmdb.org/t/p/w780/')) return undefined;
  return ([['w342', 342], ['w500', 500], ['w780', 780]] as const)
    .map(([size, width]) => `${raw.replace('/t/p/w780/', `/t/p/${size}/`)} ${width}w`)
    .join(', ');
}

// The first texture on every disc only has to look right for the moment before the
// hi-res pass replaces it, so it comes from the WebP image CDN at roughly half the
// pixel width (TMDB's w780 JPEGs average ~160KB, these average ~60KB).
const DISC_BASE_WIDTH = 500;
const DISC_BASE_QUALITY = 75;

function resolveDiscBaseUrl(film: A24Film): string {
  const tmdbUrl = resolvePosterUrl(film);
  if (!tmdbUrl.includes('image.tmdb.org/t/p/')) return tmdbUrl;
  return `https://wsrv.nl/?url=${encodeURIComponent(tmdbUrl)}&w=${DISC_BASE_WIDTH}&output=webp&q=${DISC_BASE_QUALITY}`;
}

// Disc artwork is cropped into a 1024px square texture, so a ~1000px source is
// already more than the GPU samples. TMDB "original" posters are multi-megabyte files,
// so the hi-res pass goes through the WebP image CDN at poster-crop resolution instead.
const DISC_HI_RES_WIDTH = 1000;
const DISC_HI_RES_QUALITY = 78;
// Only discs this close to the focused one get the sharp texture pass.
const HI_RES_MAX_DISTANCE = 2;

function resolveHiResPosterUrl(film: A24Film): string {
  const raw = (film.posterUrl || film.discArtUrl || '').trim();
  if (!raw) return '';
  if (raw.includes('image.tmdb.org/t/p/')) {
    const original = raw.replace(/\/t\/p\/(w\d+|original)\//, '/t/p/original/');
    return `https://wsrv.nl/?url=${encodeURIComponent(original)}&w=${DISC_HI_RES_WIDTH}&output=webp&q=${DISC_HI_RES_QUALITY}`;
  }
  if (raw.includes('media-amazon.com') && /_S[XY]\d+\./i.test(raw)) {
    return raw.replace(/_S[XY]\d+\./i, '_SX1600.');
  }
  return '';
}


type DiscTextureBundle = {
  frontTexture: THREE.Texture;
  backTexture: THREE.Texture;
  applyImageSource: (img: HTMLImageElement, targetSize: number) => void;
};

// Load movie poster artwork onto high-resolution, aspect-locked Three.js textures
function loadPosterDiscTextures(
  textureLoader: THREE.TextureLoader,
  textureCache: Map<string, DiscTextureBundle>,
  film: A24Film,
  maxAnisotropy: number,
  initialSquareSize: number,
  onLoaded?: () => void
): DiscTextureBundle {
  const artUrl = resolveDiscBaseUrl(film);
  const tmdbUrl = resolvePosterUrl(film);
  const fallbackUrls = [
    tmdbUrl,
    tmdbUrl.includes('image.tmdb.org') ? `/api/poster-proxy?url=${encodeURIComponent(tmdbUrl)}` : '',
  ].filter((url) => url && url !== artUrl);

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
    tex.anisotropy = maxAnisotropy;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;

    const source = tex.image as { naturalWidth?: number; naturalHeight?: number; width?: number; height?: number } | undefined;
    if (source && (source.naturalWidth || source.width)) {
      const w = source.naturalWidth || source.width || 1;
      const h = source.naturalHeight || source.height || 1;
      const aspect = w / h;
      if (aspect < 0.98) {
        if (isBack) {
          tex.repeat.set(-1, aspect);
          tex.offset.set(1, (1 - aspect) / 2);
        } else {
          tex.repeat.set(1, aspect);
          tex.offset.set(0, (1 - aspect) / 2);
        }
      } else if (aspect > 1.02) {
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
    }
  };

  const frontTexture = new THREE.Texture();
  const backTexture = new THREE.Texture();

  const applyImageSource = (img: HTMLImageElement, targetSize: number) => {
    const cropped = cropPosterToSquareCanvas(img, targetSize);
    frontTexture.image = cropped;
    backTexture.image = cropped;
    configureTexture(frontTexture, false);
    configureTexture(backTexture, true);
    if (onLoaded) onLoaded();
  };

  const loadCandidate = (url: string, nextFallbackIndex: number) => {
    textureLoader.load(
      url,
      (tex) => {
        const img = tex.image as HTMLImageElement | undefined;
        if (img) applyImageSource(img, initialSquareSize);
        else if (onLoaded) onLoaded();
      },
      undefined,
      () => {
        const nextUrl = fallbackUrls[nextFallbackIndex];
        if (nextUrl) loadCandidate(nextUrl, nextFallbackIndex + 1);
        else if (onLoaded) onLoaded();
      }
    );
  };
  loadCandidate(artUrl, 0);

  const pair: DiscTextureBundle = { frontTexture, backTexture, applyImageSource };
  textureCache.set(artUrl, pair);
  return pair;
}


// Cap the WebGL drawing buffer per frame: 4K@DPR2 would otherwise render ~33MP/frame.
const MAX_RENDER_PIXELS = 3840 * 2160;
const MAX_RENDER_PIXELS_SOFTWARE = 1920 * 1080;
function getRenderPixelRatio(w: number, h: number, maxPixelRatio: number) {
  const budget = isSoftwareWebGL() ? MAX_RENDER_PIXELS_SOFTWARE : MAX_RENDER_PIXELS;
  const areaScale = Math.sqrt(budget / Math.max(1, w * h));
  return Math.max(0.5, Math.min(window.devicePixelRatio || 1, maxPixelRatio, areaScale));
}

function getResponsiveCameraConfig(w: number, h: number) {
  const aspect = w / h;
  if (aspect < 0.6) {
    // Tall narrow phone: center CD cleanly between INDEX (16) and 2-line titles
    return { x: 0, z: 9.9, y: -1.24, fov: 42 };
  } else if (aspect < 0.85) {
    // Standard phone / iPad portrait: clear gap above 01/16 & title
    return { x: 0, z: 8.2, y: -0.76, fov: 40 };
  } else if (h <= 520 && aspect >= 1.2) {
    // Short mobile landscape: shift CD into right half beside compact info column
    return { x: -1.35, z: 6.2, y: 0.18, fov: 40 };
  } else if (aspect < 1.2) {
    // Square / Foldable window
    return { x: 0, z: 6.5, y: -0.2, fov: 40 };
  } else {
    // Desktop / Laptop: center CD horizontally under header logo
    return { x: 0, z: 5.15, y: 0.18, fov: 40 };
  }
}

export const MoviesGallery: React.FC<MoviesGalleryProps> = ({ onOpenMovieModal, onHeroReady }) => {
  const onHeroReadyRef = useRef(onHeroReady);
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasMountRef = useRef<HTMLDivElement>(null);

  const [films, setFilms] = useState<A24Film[]>(() => {
    // Clear ALL stale cinverse caches so old movie data never appears
    for (const k of safeLocalStorage.keys()) {
      if (k.includes('cinverse') || k.includes('gemini') || k.includes('upcoming_films') || k.includes('theatrical')) {
        safeLocalStorage.removeItem(k);
      }
    }
    // The ONLY source for the carousel is the verified output of /api/movies
    return [];
  });
  const filmsRef = useRef<A24Film[]>(films);
  const filmsSignatureRef = useRef<string>('');
  const retryLoadFilmsRef = useRef<(() => void) | null>(null);
  const buildDiscsRef = useRef<((filmList: A24Film[]) => void) | null>(null);

  useEffect(() => {
    onHeroReadyRef.current = onHeroReady;
  }, [onHeroReady]);

  useEffect(() => {
    filmsRef.current = films;
  }, [films]);

  const [activeIndex, setActiveIndex] = useState(0);
  const [selectedFilmForTrailer, setSelectedFilmForTrailer] = useState<A24Film | null>(null);
  const [isTrailerOpen, setIsTrailerOpen] = useState(false);
  const [isIndexOpen, setIsIndexOpen] = useState(false);
  const [webglFallback, setWebglFallback] = useState(false);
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
          const nextMaxIdx = Math.max(0, sorted.length - 1);
          setActiveIndex((prev) => (prev > nextMaxIdx ? nextMaxIdx : prev));
        }
        setApiError(null);
        safeLocalStorage.setItem('cineverse_last_device_date', clientToday.iso);
        return true;
      }
      return false;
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
          const data = await fetchVerifiedMoviesApi(deviceToday.iso, 12000, Boolean(background));
          if (data) {
            if (!isCancelled && data?.ok && Array.isArray(data.movies) && data.movies.length > 0) {
                const applied = applyFilmList(data.movies, deviceToday);
                if (applied) {
                  setIsApiLoading(false);
                  return;
                }
              }
            
          }
        } catch (err) {
          console.warn('/api/movies backend unreachable:', err);
        }

        if (!isCancelled && filmsRef.current.length === 0) {
          setFilms([]);
          setActiveIndex(0);
          setApiError("Couldn't load verified releases");
          onHeroReadyRef.current?.();
          setIsApiLoading(false);
        }
      } finally {
        isRefreshing = false;
      }
    };

    retryLoadFilmsRef.current = () => {
      if (isCancelled) return;
      setApiError(null);
      setIsApiLoading(true);
      void loadDailyTheatricalFilms({ background: true });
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
  const targetProgressRef = useRef(0);
  const isHoveringActiveRef = useRef(false);
  const isDraggingRef = useRef(false);
  const hasDraggedRef = useRef(false);
  const isSpinningRef = useRef(false);
  const spinningDiscIdxRef = useRef<number | null>(null);
  const activeIndexRef = useRef(0);
  const targetIndexRef = useRef(0);
  const prevProgressRef = useRef(0);
  const wakeRef = useRef<() => void>(() => {});
  const layoutAndRenderRef = useRef<() => void>(() => {});

  const startProgressRef = useRef(0);
  const mousePosRef = useRef({ x: 0, y: 0 });
  const targetTiltRef = useRef({ x: -0.15, y: 0 });
  const currentTiltRef = useRef({ x: -0.15, y: 0 });

  const clampedActiveIndex = Math.max(0, Math.min(activeIndex, Math.max(0, films.length - 1)));
  const activeFilm = films[clampedActiveIndex] || films[0] || null;


  useEffect(() => {
    const maxIdx = Math.max(0, films.length - 1);
    if (activeIndexRef.current > maxIdx) activeIndexRef.current = maxIdx;
    if (targetIndexRef.current > maxIdx) targetIndexRef.current = maxIdx;
    if (targetProgressRef.current > maxIdx) targetProgressRef.current = maxIdx;
    if (animStateRef.current.progress > maxIdx) animStateRef.current.progress = maxIdx;
  }, [films.length]);

  const indexDrawerRef = useRef<HTMLDivElement>(null);
  useDialogFocusTrap(indexDrawerRef, isIndexOpen);

  useEffect(() => {
    if (!isIndexOpen) return;
    const handleIndexKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsIndexOpen(false);
    };
    window.addEventListener('keydown', handleIndexKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', handleIndexKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [isIndexOpen]);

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

  // Batch resolve live authentic IMDb ratings and vote counts ONLY for released gallery movies
  const filmIdsKey = films
    .filter(f => !isMovieUnreleased(f.releaseDate, f.year, f.status))
    .map(f => f.imdbId || (f.id && String(f.id).startsWith('tt') ? f.id : null))
    .filter((id): id is string => Boolean(id))
    .join(',');

  const batchRatingResolvedAtRef = useRef<Map<string, number>>(new Map());

  useEffect(() => {
    if (!filmIdsKey) return;
    const ids = filmIdsKey.split(',');
    const now = Date.now();
    ids.forEach((id) => batchRatingResolvedAtRef.current.set(id, now));

    let isCancelled = false;

    const applyRatings = (ratings: Record<string, any>, { fillMissingOnly = false } = {}) => {
      if (isCancelled) return;
      setFilms(prev => {
        let changed = false;
        const next = prev.map(f => {
          if (isMovieUnreleased(f.releaseDate, f.year, f.status)) {
            if (f.imdbRating || f.imdbVotes || f.rating) {
              changed = true;
              return { ...f, imdbRating: undefined, imdbVotes: undefined, rating: undefined };
            }
            return f;
          }
          if (fillMissingOnly && f.imdbRating && f.imdbRating !== 'N/A') return f;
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

    const controller = new AbortController();

    // Query live OMDb/IMDb endpoint first with timeout & abort; fall back to static cache only if unavailable/missing
    fetchWithTimeout(`/api/imdb-rating?ids=${encodeURIComponent(ids.join(','))}`, { signal: controller.signal }, 9000)
      .then(res => res.ok ? res.json() : null)
      .then(data => {
        if (isCancelled) return;
        if (data && data.ok && data.ratings) {
          applyRatings(data.ratings, { fillMissingOnly: false });
          return;
        }
        return fetchWithTimeout('/data/cache/imdb_ratings_live.json', { signal: controller.signal }, 6000)
          .then(r => r.ok ? r.json() : null)
          .then(map => {
            if (!isCancelled && map && typeof map === 'object') applyRatings(map, { fillMissingOnly: true });
          });
      })
      .catch(() => {
        if (isCancelled) return;
        fetchWithTimeout('/data/cache/imdb_ratings_live.json', { signal: controller.signal }, 6000)
          .then(r => r.ok ? r.json() : null)
          .then(map => {
            if (!isCancelled && map && typeof map === 'object') applyRatings(map, { fillMissingOnly: true });
          })
          .catch(() => {});
      });

    return () => {
      isCancelled = true;
      controller.abort();
    };
  }, [filmIdsKey]);

  const activeFilmId = activeFilm?.id;
  const activeFilmTmdbId = activeFilm?.tmdbId;
  const activeImdbId = activeFilm?.imdbId;
  const activeFilmHasRating = Boolean(activeFilm?.imdbRating && activeFilm.imdbRating !== 'N/A');
  const activeTrailerMissing = Boolean(activeFilm && !activeFilm.trailerYoutubeId);
  const activeFilmTitle = activeFilm?.title;
  const activeFilmReleaseYear = (activeFilm?.releaseDate || '').slice(0, 4) || activeFilm?.year;

  const activeFilmUnreleased = Boolean(activeFilm && isMovieUnreleased(activeFilm.releaseDate, activeFilm.year, activeFilm.status));

  // Connect existing IMDb API globally to ensure active film has live authentic score and votes (skip unreleased films)
  useEffect(() => {
    if (!activeFilmId || !activeImdbId || activeFilmUnreleased) return;
    const batchTs = batchRatingResolvedAtRef.current.get(activeImdbId) || 0;
    if (activeFilmHasRating && Date.now() - batchTs < 120_000) return;
    if (Date.now() - batchTs < 15_000) return;
    let isCancelled = false;
    fetchLiveImdbRatingForMovie(activeImdbId, false).then((live) => {
      if (!isCancelled && live && live.rating) {
        setFilms(prev => {
          let changed = false;
          const next = prev.map(f => {
            if (f.id === activeFilmId || f.imdbId === activeImdbId) {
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
    }).catch((err) => {
      console.warn('[MoviesGallery] Active IMDb lookup failed:', err);
    });
    return () => {
      isCancelled = true;
    };
  }, [activeFilmId, activeImdbId, activeFilmHasRating, activeFilmUnreleased]);

  // Keep hero discs aligned in real time whenever live TMDB/IMDb metadata resolves (including releaseDate for unreleased films)
  useEffect(() => {
    const handleMetadataUpdate = (evt: Event) => {
      const detail = (evt as CustomEvent<MovieMetadataPatch>).detail;
      if (!detail || (!detail.imdbId && !detail.tmdbId && !detail.id)) return;
      setFilms((prev) => {
        let changed = false;
        const next = prev.map((f) => {
          const matchImdb = Boolean(detail.imdbId && f.imdbId === detail.imdbId);
          const matchTmdb = Boolean(detail.tmdbId && (f.tmdbId === detail.tmdbId || String(f.id) === String(detail.tmdbId)));
          const matchId = Boolean(detail.id && String(f.id) === String(detail.id));
          if (!matchImdb && !matchTmdb && !matchId) return f;

          const normRel = normalizeIsoDate(detail.releaseDate);
          const nextReleaseDate = normRel || f.releaseDate;
          const nextYear = typeof detail.y === 'number' && detail.y > 1800
            ? detail.y
            : (normRel ? parseInt(normRel.slice(0, 4), 10) : f.year);
          const recomputedStatus = nextReleaseDate
            ? computeReleaseStatus(nextReleaseDate, theatricalDate.isoDate)
            : '';
          const nextStatus = recomputedStatus || f.status;
          const nextImdbId = detail.imdbId || f.imdbId;
          const unreleased = isMovieUnreleased(nextReleaseDate, nextYear, nextStatus, theatricalDate.isoDate);

          const nextImdbRating = unreleased
            ? undefined
            : (detail.imdbRating && detail.imdbRating !== 'N/A' ? detail.imdbRating : f.imdbRating);
          const nextVotes = unreleased ? undefined : (detail.imdbVotes || f.imdbVotes);
          const nextNum = unreleased ? undefined : (typeof detail.r === 'number' && detail.r > 0 ? detail.r : f.rating);
          const nextDirector = (detail.dir && detail.dir !== 'Unknown') ? detail.dir : f.director;
          const nextStarring = (Array.isArray(detail.castMembers) && detail.castMembers.length > 0 && (!f.starring || f.starring.length === 0))
            ? detail.castMembers.slice(0, 5).map((c) => c.name)
            : f.starring;
          const nextOverview = (detail.blurb && detail.blurb.trim().length > (f.overview?.length || 0))
            ? detail.blurb.trim()
            : f.overview;
          const nextRuntime = (typeof detail.runtime === 'number' && detail.runtime > 0 && !f.runtime)
            ? `${detail.runtime} min`
            : f.runtime;

          const unchanged =
            f.releaseDate === nextReleaseDate &&
            f.year === nextYear &&
            f.status === nextStatus &&
            f.imdbId === nextImdbId &&
            f.imdbRating === nextImdbRating &&
            f.imdbVotes === nextVotes &&
            f.rating === nextNum &&
            f.director === nextDirector &&
            f.starring === nextStarring &&
            f.overview === nextOverview &&
            f.runtime === nextRuntime;

          if (unchanged) return f;
          changed = true;
          return {
            ...f,
            releaseDate: nextReleaseDate,
            year: nextYear,
            status: nextStatus,
            imdbId: nextImdbId,
            imdbRating: nextImdbRating,
            imdbVotes: nextVotes,
            rating: nextNum,
            director: nextDirector,
            starring: nextStarring,
            overview: nextOverview,
            runtime: nextRuntime,
          };
        });
        if (!changed) return prev;
        filmsSignatureRef.current = next
          .map((f) => `${f.id}:${f.releaseDate}:${f.status}:${f.imdbRating || ''}:${f.imdbVotes || ''}`)
          .join('|');
        return next;
      });
    };
    window.addEventListener(MOVIE_METADATA_UPDATED_EVENT, handleMetadataUpdate);
    return () => window.removeEventListener(MOVIE_METADATA_UPDATED_EVENT, handleMetadataUpdate);
  }, [theatricalDate.isoDate]);

  // Reconcile the active hero disc once per session against live TMDB detail (with IN release_dates)
  // so hero gallery metadata always matches real-time API details and MovieModal identically.
  const syncedLiveHeroIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!activeFilmId) return;
    const rawId = String(activeFilmId);
    const lookupKey: number | string | null =
      activeFilmTmdbId ??
      (/^d{1,10}$/.test(rawId) ? parseInt(rawId, 10) : null) ??
      (activeImdbId && /^ttd{5,12}$/.test(activeImdbId) ? activeImdbId : null);
    if (!lookupKey) return;
    const cacheKey = String(lookupKey);
    if (syncedLiveHeroIdsRef.current.has(cacheKey)) return;
    syncedLiveHeroIdsRef.current.add(cacheKey);
    fetchTMDBMovieById(lookupKey, 0, { skipBackgroundImdb: true }).catch(() => {});
  }, [activeFilmId, activeFilmTmdbId, activeImdbId]);

  // Pre-warm official trailer for active film in background using valid numeric tmdbId or imdbId (never pass tt... as tmdbId)
  useEffect(() => {
    if (!activeFilmId || !activeTrailerMissing || !activeFilmTitle) return;
    let isCancelled = false;
    const rawId = String(activeFilmId).trim();
    const numericTmdb = activeFilmTmdbId ?? (/^\d{1,10}$/.test(rawId) ? rawId : undefined);
    const cleanImdb = activeImdbId || (/^tt\d{5,12}$/.test(rawId) ? rawId : undefined);
    fetchTrailerVideoId({
      title: activeFilmTitle,
      year: activeFilmReleaseYear,
      tmdbId: numericTmdb,
      imdbId: cleanImdb
    }).then((videoId) => {
      if (!isCancelled && videoId) {
        setFilms(prev => prev.map(f => (
          f.id === activeFilmId && !f.trailerYoutubeId
            ? { ...f, trailerYoutubeId: videoId, trailerUrl: `https://www.youtube.com/watch?v=${videoId}` }
            : f
        )));
      }
    });
    return () => {
      isCancelled = true;
    };
  }, [activeFilmId, activeFilmTmdbId, activeImdbId, activeTrailerMissing, activeFilmTitle, activeFilmReleaseYear]);

  // Circle active or clicked disc 360 degrees cleanly
  const triggerDiscSpin = useCallback((_film: A24Film, targetDisc?: THREE.Group, discIndex?: number, onFinish?: () => void) => {
    if (isSpinningRef.current) return;
    const currentIdx = typeof discIndex === 'number' ? discIndex : activeIndexRef.current;
    const disc = targetDisc || discsRef.current[currentIdx];
    if (!disc) {
      onFinish?.();
      return;
    }

    wakeRef.current();
    spinningDiscIdxRef.current = currentIdx;
    isSpinningRef.current = true;
    gsap.killTweensOf(disc.rotation);
    gsap.killTweensOf(disc.position);

    const spinTimeline = gsap.timeline({
      onComplete: () => {
        disc.rotation.y = 0;
        disc.rotation.z = 0;
        disc.position.z = 0;
        spinningDiscIdxRef.current = null;
        isSpinningRef.current = false;
        onFinish?.();
      }
    });

    spinTimeline.to(disc.rotation, {
      y: -Math.PI * 2,
      duration: 0.56,
      ease: 'power3.inOut'
    }, 0);

    spinTimeline.to(disc.position, {
      z: 0.34,
      duration: 0.2,
      ease: 'power2.out'
    }, 0);
    spinTimeline.to(disc.position, {
      z: 0,
      duration: 0.2,
      ease: 'power2.in'
    }, 0.2);
  }, []);

  const triggerSpinRef = useRef<(film: A24Film, disc?: THREE.Group, discIndex?: number, onFinish?: () => void) => void>(() => {});
  useEffect(() => {
    triggerSpinRef.current = triggerDiscSpin;
  }, [triggerDiscSpin]);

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

    const reduceMotion = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduceMotion) {
      targetProgressRef.current = clamped;
      animStateRef.current.progress = clamped;
      setActiveIndex(clamped);
      isAnimatingRef.current = false;
      return;
    }

    targetProgressRef.current = clamped;
    setActiveIndex(clamped);
    isAnimatingRef.current = true;
    wakeRef.current();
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

  const glideToIndexRef = useRef(glideToIndex);
  const handleNextRef = useRef(handleNext);
  const handlePrevRef = useRef(handlePrev);

  useEffect(() => {
    glideToIndexRef.current = glideToIndex;
    handleNextRef.current = handleNext;
    handlePrevRef.current = handlePrev;
  }, [glideToIndex, handleNext, handlePrev]);

  // Text animation on active index change
  useEffect(() => {
    if (films.length === 0) return;
    const titles = document.querySelectorAll('.a24-film-title-inner');
    if (titles.length > 0) {
      gsap.fromTo(titles,
        { y: 28, opacity: 0 },
        { y: 0, opacity: 1, duration: 0.72, ease: 'expo.out', overwrite: 'auto' }
      );
    }
    const panels = document.querySelectorAll('.a24-info-panel');
    if (panels.length > 0) {
      gsap.fromTo(panels,
        { y: 14, opacity: 0 },
        { y: 0, opacity: 1, stagger: 0.045, duration: 0.58, ease: 'expo.out', overwrite: 'auto' }
      );
    }
  }, [activeIndex, films.length]);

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
    camera.position.set(camConfig.x, camConfig.y, camConfig.z);
    cameraRef.current = camera;

    // 2. Renderer with tone mapping for photorealism (capped pixel ratio for high FPS on mobile/tablets/laptops)
    const cores = typeof navigator !== 'undefined' ? (navigator.hardwareConcurrency || 6) : 6;
    const rawMem = typeof navigator !== 'undefined' ? (navigator as Navigator & { deviceMemory?: number }).deviceMemory : undefined;
    const isLowEnd = cores <= 2 || (typeof rawMem === 'number' && rawMem <= 2);
    const maxPixelRatio = isLowEnd ? 1.5 : 2;
    // Pre-probe WebGL2 before constructing THREE.WebGLRenderer so unavailable WebGL
    // degrades cleanly without Three.js logging console.error
    if (!hasWebGL2Support()) {
      queueMicrotask(() => setWebglFallback(true));
      onHeroReadyRef.current?.();
      return;
    }
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isLowEnd,
        alpha: true,
        powerPreference: isLowEnd ? 'default' : 'high-performance',
      });
    } catch {
      queueMicrotask(() => setWebglFallback(true));
      onHeroReadyRef.current?.();
      return;
    }
    renderer.setSize(width, height);
    renderer.setPixelRatio(getRenderPixelRatio(width, height, maxPixelRatio));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    rendererRef.current = renderer;
    mount.appendChild(renderer.domElement);
    const domEl = renderer.domElement;
    let pauseLoopOnContextLost: (() => void) | null = null;
    const handleContextLost = (e: Event) => {
      e.preventDefault();
      pauseLoopOnContextLost?.();
      setWebglFallback(true);
    };
    const handleContextRestored = () => {
      setWebglFallback(false);
      wakeRef.current?.();
    };
    domEl.addEventListener('webglcontextlost', handleContextLost);
    domEl.addEventListener('webglcontextrestored', handleContextRestored);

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
    const vinylGeo = new THREE.CylinderGeometry(1.18, 1.18, 0.014, 64);
    const vinylMat = new THREE.MeshStandardMaterial({
      color: 0x0c0e11,
      roughness: 0.35,
      metalness: 0.72,
      roughnessMap: vinylTexture,
      side: THREE.FrontSide
    });

    const labelGeo = new THREE.CircleGeometry(1.15, 64);
    const spindleGeo = new THREE.RingGeometry(0.09, 0.18, 48);
    const spindleMat = new THREE.MeshStandardMaterial({
      color: 0xe0e6ed,
      metalness: 0.92,
      roughness: 0.15,
      side: THREE.FrontSide
    });

    // 5. Build 3D Discs
    const textureLoader = new THREE.TextureLoader();
    const maxAnisotropy = Math.min(renderer.capabilities.getMaxAnisotropy() || 8, 16);
    // Matches DISC_HI_RES_WIDTH — a bigger canvas would only upscale the same pixels.
    const hiResCanvasSize = 1024;
    const localTextureCache = new Map<string, DiscTextureBundle>();
    let isEffectDisposed = false;
    let isUpgradingHiRes = false;
    let hiResPumpTimer = 0;
    let scheduleHiResPumpRef: ((delayMs?: number) => void) = () => {};
    const centerHoleGeo = new THREE.CircleGeometry(0.088, 36);
    const centerHoleMat = new THREE.MeshBasicMaterial({ color: 0x050608, side: THREE.FrontSide });

    const disposeDiscMaterials = () => {
      discsRef.current.forEach((dg) => {
        (dg.userData?.frontMat as THREE.Material | undefined)?.dispose();
        (dg.userData?.backMat as THREE.Material | undefined)?.dispose();
      });
    };

    const buildDiscs = (filmList: A24Film[]) => {
      if (!galleryGroupRef.current) return;
      disposeDiscMaterials();
      // Remove any existing disc meshes
      while (galleryGroupRef.current.children.length > 0) {
        galleryGroupRef.current.remove(galleryGroupRef.current.children[0]);
      }
      discsRef.current = [];

      if (filmList.length === 0) {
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
          side: THREE.FrontSide,
          toneMapped: false
        });

        const backMat = new THREE.MeshBasicMaterial({
          side: THREE.FrontSide,
          toneMapped: false
        });

        const hiResUrl = resolveHiResPosterUrl(film);
        discGroup.userData.hiResUrl = hiResUrl;
        discGroup.userData.hiResDone = !hiResUrl;
        discGroup.userData.hiResFailed = false;

        const attachDiscTextures = () => {
          if (discGroup.userData.texturesLoaded) return;
          discGroup.userData.texturesLoaded = true;
          const { frontTexture, backTexture, applyImageSource } = loadPosterDiscTextures(
            textureLoader,
            localTextureCache,
            film,
            maxAnisotropy,
            780,
            () => {
              frontMat.needsUpdate = true;
              backMat.needsUpdate = true;
              wakeRef.current();
              scheduleHiResPumpRef(120);
              if (index === 0) {
                layoutAndRenderRef.current();
                onHeroReadyRef.current?.();
              }
            }
          );
          discGroup.userData.applyHiRes = (hiImg: HTMLImageElement) => {
            applyImageSource(hiImg, hiResCanvasSize);
            frontMat.needsUpdate = true;
            backMat.needsUpdate = true;
          };
          frontMat.map = frontTexture;
          backMat.map = backTexture;
          frontMat.needsUpdate = true;
          backMat.needsUpdate = true;
        };
        discGroup.userData.ensureTextures = attachDiscTextures;

        if (index < 4) {
          attachDiscTextures();
        } else if (index < 6) {
          const delayMs = 350 + (index - 4) * 220;
          window.setTimeout(() => {
            if (discsRef.current.includes(discGroup)) {
              attachDiscTextures();
            }
          }, delayMs);
        }

        discGroup.userData.frontMat = frontMat;
        discGroup.userData.backMat = backMat;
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
      layoutAndRenderRef.current();
      wakeRef.current();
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

    // 7. Interactive Physics & Render Loop (True Idle-Sleeping Scheduler)
    let reqId = 0;
    let isGalleryVisible = true;
    let idleFrames = 0;

    const pumpHiResQueue = () => {
      hiResPumpTimer = 0;
      if (isEffectDisposed || isUpgradingHiRes || document.hidden || !isGalleryVisible || document.body.style.overflow === 'hidden') {
        return;
      }
      const centerIdx = targetProgressRef.current;
      let bestDisc: THREE.Group | null = null;
      let bestDist = Infinity;
      for (const dg of discsRef.current) {
        if (!dg.userData.texturesLoaded || dg.userData.hiResDone || dg.userData.hiResFailed || !dg.userData.hiResUrl) {
          continue;
        }
        const dist = Math.abs((dg.userData.index as number) - centerIdx);
        // Only sharpen the discs around the current focus; the rest keep their light
        // base texture until the carousel brings them within reach.
        if (dist > HI_RES_MAX_DISTANCE) {
          continue;
        }
        if (dist < bestDist) {
          bestDist = dist;
          bestDisc = dg;
        }
      }
      if (!bestDisc) return;

      const targetDisc = bestDisc;
      const hiUrl = targetDisc.userData.hiResUrl as string;
      isUpgradingHiRes = true;

      const hiImg = new Image();
      hiImg.crossOrigin = 'anonymous';
      hiImg.decoding = 'async';
      const applyAndContinue = () => {
        if (isEffectDisposed) return;
        if (discsRef.current.includes(targetDisc) && hiImg.naturalWidth > 0) {
          const applyHiRes = targetDisc.userData.applyHiRes as ((img: HTMLImageElement) => void) | undefined;
          applyHiRes?.(hiImg);
          targetDisc.userData.hiResDone = true;
          wake();
        }
        isUpgradingHiRes = false;
        scheduleHiResPump(140);
      };
      hiImg.onload = () => {
        if (typeof hiImg.decode === 'function') {
          hiImg.decode().then(applyAndContinue, applyAndContinue);
        } else {
          applyAndContinue();
        }
      };
      hiImg.onerror = () => {
        targetDisc.userData.hiResFailed = true;
        isUpgradingHiRes = false;
        scheduleHiResPump(140);
      };
      hiImg.src = hiUrl;
    };

    const scheduleHiResPump = (delayMs = 140) => {
      if (isEffectDisposed || isUpgradingHiRes || hiResPumpTimer) return;
      hiResPumpTimer = window.setTimeout(pumpHiResQueue, delayMs);
    };
    scheduleHiResPumpRef = scheduleHiResPump;

    const wake = () => {
      idleFrames = 0;
      if (!reqId && isGalleryVisible && !document.hidden) {
        reqId = requestAnimationFrame(animate);
      }
      scheduleHiResPump(160);
    };
    const resetIdle = wake;
    wakeRef.current = wake;
    pauseLoopOnContextLost = () => {
      if (reqId) {
        cancelAnimationFrame(reqId);
        reqId = 0;
      }
    };

    const galleryObserver = typeof IntersectionObserver !== 'undefined'
      ? new IntersectionObserver(([entry]) => {
          isGalleryVisible = entry.isIntersecting;
          if (isGalleryVisible) {
            wake();
          } else if (reqId) {
            cancelAnimationFrame(reqId);
            reqId = 0;
          }
        }, { threshold: 0.05 })
      : null;
    if (domEl && galleryObserver) galleryObserver.observe(domEl);

    const onVisibilityChange = () => {
      if (document.hidden) {
        if (reqId) {
          cancelAnimationFrame(reqId);
          reqId = 0;
        }
      } else {
        wake();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    const hGap = 2.38;
    const depthGap = 1.15;
    const activeDiscY = 0.08;
    const flowBank = 0.42;
    let lastFrameTime = performance.now();
    let hoverLift = 0;

    const layoutDiscsAt = (progress: number, velocity: number, currentHoverLift: number) => {
      discsRef.current.forEach((dg, idx) => {
        const diff = idx - progress;
        const absDiff = Math.abs(diff);

        dg.position.x = diff * hGap;

        const isThisSpinning = spinningDiscIdxRef.current === idx;
        if (!isThisSpinning) {
          const activeBoost = Math.max(0, 1 - absDiff) * currentHoverLift;
          dg.position.z = -Math.pow(absDiff, 1.12) * depthGap + activeBoost;
          dg.rotation.y = diff * flowBank - velocity * 0.65;
          dg.rotation.x = -0.10 + Math.max(0, 1 - absDiff) * 0.04;
          dg.rotation.z = -velocity * 0.18;
        }
        dg.position.y = Math.max(0, 1 - absDiff) * activeDiscY - Math.min(absDiff, 2) * 0.06;

        const frontMat = dg.userData?.frontMat as THREE.MeshBasicMaterial | undefined;
        if (frontMat) {
          const shade = Math.max(0.38, 1.0 - absDiff * 0.42);
          frontMat.color.setRGB(shade, shade, shade);
        }

        const baseScale = Math.max(0.64, 1.0 - absDiff * 0.15) + Math.max(0, 1 - absDiff) * (currentHoverLift * 0.2);
        dg.scale.set(baseScale, baseScale, baseScale);

        dg.visible = absDiff < 3.6;
        if (absDiff < 3.6 && !dg.userData?.texturesLoaded && typeof dg.userData?.ensureTextures === 'function') {
          dg.userData.ensureTextures();
        }
      });
    };

    const layoutAndRenderNow = () => {
      if (discsRef.current.length > 0) {
        layoutDiscsAt(animStateRef.current.progress, 0, hoverLift);
      }
      renderer.render(scene, camera);
    };
    layoutAndRenderRef.current = layoutAndRenderNow;

    const bodyObserver = typeof MutationObserver !== 'undefined'
      ? new MutationObserver(() => {
          if (document.body.style.overflow !== 'hidden') {
            layoutAndRenderNow();
            wake();
          }
        })
      : null;
    bodyObserver?.observe(document.body, { attributes: true, attributeFilter: ['style'] });

    const animate = () => {
      reqId = 0;

      if (document.hidden || !isGalleryVisible) {
        return;
      }

      if (document.body.style.overflow === 'hidden') {
        return;
      }

      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameTime) / 1000));
      lastFrameTime = now;

      // Frame-rate-independent damped spring toward targetProgressRef
      const damp = 1 - Math.exp(-8.5 * dt);
      if (!isDraggingRef.current) {
        const deltaP = targetProgressRef.current - animStateRef.current.progress;
        if (Math.abs(deltaP) > 0.0003) {
          animStateRef.current.progress += deltaP * damp;
        } else {
          animStateRef.current.progress = targetProgressRef.current;
          isAnimatingRef.current = false;
        }
      }

      // Smooth hover lift on active CD
      const targetHover = isHoveringActiveRef.current && !isDraggingRef.current ? 0.14 : 0;
      hoverLift += (targetHover - hoverLift) * (1 - Math.exp(-10 * dt));

      // Smooth mouse parallax interpolation
      const tiltDamp = 1 - Math.exp(-5.5 * dt);
      const tiltDiffX = targetTiltRef.current.x - currentTiltRef.current.x;
      const tiltDiffY = targetTiltRef.current.y - currentTiltRef.current.y;
      if (Math.abs(tiltDiffX) > 0.0001 || Math.abs(tiltDiffY) > 0.0001) {
        currentTiltRef.current.x += tiltDiffX * tiltDamp;
        currentTiltRef.current.y += tiltDiffY * tiltDamp;
        if (galleryGroupRef.current) {
          galleryGroupRef.current.rotation.x = currentTiltRef.current.x;
          galleryGroupRef.current.rotation.y = currentTiltRef.current.y;
        }
      }

      const progress = animStateRef.current.progress;
      const velocity = Math.max(-0.45, Math.min(0.45, progress - prevProgressRef.current));
      const isProgressSettled = Math.abs(targetProgressRef.current - progress) < 0.0004 && Math.abs(velocity) < 0.0002;
      prevProgressRef.current = progress;

      // Smart power saving: sleep completely after 15 static idle frames
      const isStill = !isDraggingRef.current && !isAnimatingRef.current && !isSpinningRef.current && isProgressSettled && Math.abs(tiltDiffX) < 0.0003 && Math.abs(tiltDiffY) < 0.0003 && Math.abs(targetHover - hoverLift) < 0.001;
      if (isStill) {
        idleFrames++;
        if (idleFrames > 15) {
          return;
        }
      } else {
        idleFrames = 0;
      }

      layoutDiscsAt(progress, velocity, hoverLift);

      renderer.render(scene, camera);
      reqId = requestAnimationFrame(animate);
    };

    wake();

    const prefersReducedMotion = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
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
        cam.position.x = camConfig.x;
        cam.position.z = camConfig.z;
        cam.position.y = camConfig.y;
        cam.updateProjectionMatrix();
        rendererRef.current.setSize(w, h);
        rendererRef.current.setPixelRatio(getRenderPixelRatio(w, h, maxPixelRatio));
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
      if (window.matchMedia?.('(pointer: coarse)').matches) return;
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
          isHoveringActiveRef.current = isOver;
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

      // Only intercept wheel events when pointer is directly on a CD; otherwise let native scroll pass through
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
    let lastPointerX = 0;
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
        (e.target as HTMLElement)?.closest('.a24-index-drawer, .a24-experience-info button, .a24-experience-info a, .a24-carousel-controls button, .a24-hero-top button, .a24-cd-bot-anchor')
      ) {
        return;
      }
      resetIdle();
      activePointerId = e.pointerId;
      activePointerType = e.pointerType || 'mouse';
      isDraggingRef.current = true;
      hasDraggedRef.current = false;
      pointerStartX = e.clientX;
      lastPointerX = e.clientX;
      pointerStartY = e.clientY;
      pointerStartTime = performance.now();
      pointerDirection = 'none';
      startProgressRef.current = animStateRef.current.progress;
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (!isDraggingRef.current || (activePointerId !== null && e.pointerId !== activePointerId)) return;
      resetIdle();
      lastPointerX = e.clientX;
      const dx = e.clientX - pointerStartX;
      const dy = e.clientY - pointerStartY;
      if (pointerDirection === 'none') {
        const intent = classifySwipe(dx, dy, activePointerType);
        if (intent === 'vertical') {
          // Release immediately so browser compositor handles vertical page scroll natively
          pointerDirection = 'vertical';
          isDraggingRef.current = false;
          hasDraggedRef.current = false;
          activePointerId = null;
          return;
        } else if (intent === 'horizontal') {
          pointerDirection = 'horizontal';
          hasDraggedRef.current = true;
          gsap.killTweensOf(animStateRef.current);
          if (activePointerType === 'mouse') setCanvasCursor('grabbing');
        }
      }

      if (pointerDirection === 'horizontal') {
        const screenFactor = Math.max(340, Math.min(window.innerWidth, 560));
        const rawScrub = -dx / (screenFactor * 0.75);
        const clampedScrub = Math.max(-1.0, Math.min(1.0, rawScrub));
        const total = filmsRef.current.length || 1;
        const nextP = Math.max(0, Math.min(total - 1, startProgressRef.current + clampedScrub));
        targetProgressRef.current = nextP;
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
        glideToIndexRef.current(targetIndex);
      } else if (pointerDirection === 'horizontal') {
        glideToIndexRef.current(Math.round(animStateRef.current.progress));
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
      finishDrag(lastPointerX);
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
      const rect = domEl.getBoundingClientRect();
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
          glideToIndexRef.current(targetIndex);
        }

        if (discToSpin) {
          if (!filmToPlay.trailerYoutubeId) {
            const rawId = String(filmToPlay.id || '').trim();
            fetchTrailerVideoId({
              title: filmToPlay.title,
              year: filmToPlay.year,
              tmdbId: filmToPlay.tmdbId ?? (/^\d{1,10}$/.test(rawId) ? rawId : undefined),
              imdbId: filmToPlay.imdbId || (/^tt\d{5,12}$/.test(rawId) ? rawId : undefined)
            });
          }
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
        handleNextRef.current();
      } else if (e.key === 'ArrowLeft') {
        handlePrevRef.current();
      }
    };

    window.addEventListener('keydown', handleKeyDown);

    return () => {
      galleryObserver?.disconnect();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      galleryObserver?.disconnect();
      bodyObserver?.disconnect();
      if (reqId) cancelAnimationFrame(reqId);
      if (resizeRafId !== null) cancelAnimationFrame(resizeRafId);
      if (mouseRafId !== null) cancelAnimationFrame(mouseRafId);
      if (gestureIdleTimer) clearTimeout(gestureIdleTimer);
      if (dragResetTimer) clearTimeout(dragResetTimer);
      isEffectDisposed = true;
      if (hiResPumpTimer) {
        window.clearTimeout(hiResPumpTimer);
        hiResPumpTimer = 0;
      }
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('scroll', markBoundsDirty);
      heroContainer.removeEventListener('mousemove', handleMouseMove);
      heroContainer.removeEventListener('wheel', handleWheel);
      heroContainer.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerCancel);
      domEl.removeEventListener('webglcontextlost', handleContextLost);
      domEl.removeEventListener('webglcontextrestored', handleContextRestored);
      domEl.removeEventListener('click', handleClick);
      window.removeEventListener('keydown', handleKeyDown);

      if (mount.contains(domEl)) {
        mount.removeChild(domEl);
      }
      disposeDiscMaterials();
      localTextureCache.forEach(({ frontTexture, backTexture }) => { frontTexture.dispose(); backTexture.dispose(); });
      localTextureCache.clear();
      renderer.dispose();
      vinylGeo.dispose();
      vinylMat.dispose();
      labelGeo.dispose();
      spindleGeo.dispose();
      spindleMat.dispose();
      vinylTexture.dispose();
      centerHoleGeo.dispose();
      centerHoleMat.dispose();
    };
  }, []);

  return (
    <section id="upcoming-theaters" className="a24-disc-hero" ref={containerRef}>
      {/* 3D WebGL Canvas */}
      <div className="a24-experience-canvas" ref={canvasMountRef} />
      {webglFallback && (
        <button
          type="button"
          className="a24-webgl-fallback"
          onClick={activeFilm ? () => { setSelectedFilmForTrailer(activeFilm); setIsTrailerOpen(true); } : undefined}
          disabled={!activeFilm}
          aria-label={activeFilm ? `Play trailer for ${activeFilm.title}` : undefined}
        >
          {activeFilm ? (
            <img
              srcSet={resolvePosterSrcSet(activeFilm)}
              sizes="(max-width: 600px) 190px, 360px"
              src={resolvePosterUrl(activeFilm)}
              alt=""
              width={280}
              height={280}
              decoding="async"
              fetchPriority="high"
              className="a24-webgl-fallback-disc"
            />
          ) : (
            <div className="a24-webgl-fallback-notice" style={{ color: 'rgba(255,255,255,0.75)', fontFamily: 'var(--font-mono)', fontSize: '0.85rem', textAlign: 'center', padding: '16px' }}>
              3D preview unavailable on this device - browse featured releases below.
            </div>
          )}
        </button>
      )}
      {isApiLoading && <div className="a24-hologram-disc-loader" />}


      {/* Foreground UI Overlay */}
      <div className="a24-experience-wrap">
        {/* Top Header Row */}
        <div className="a24-hero-top">
          <button
            type="button"
            className="a24-index-toggle"
            aria-expanded={isIndexOpen}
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
            <div key="hero-skeleton" className="a24-experience-info a24-skeleton-wrap">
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
            <div key="hero-info" className="a24-experience-info">
              <div className="a24-film-count">
                {String(clampedActiveIndex + 1).padStart(2, '0')} / {String(films.length).padStart(2, '0')}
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
                    <a
                      href={getImdbUrl(activeFilm.imdbId, activeFilm.title, activeFilm.year, activeFilm.imdbUrl)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="a24-imdb-inline-link"
                      title={`View ${activeFilm.title} on IMDb`}
                      aria-label={`IMDb: View ${activeFilm.title}`}
                    >
                      <span className="a24-imdb-inline-pill">IMDb</span>
                    </a>
                    {(() => {
                      const unreleased = isMovieUnreleased(activeFilm.releaseDate, activeFilm.year, activeFilm.status, theatricalDate.isoDate);
                      const score = unreleased ? '' : formatDisplayRating(activeFilm.imdbRating);
                      if (score) {
                        return (
                          <>
                            <span style={{ color: '#f5c518', fontWeight: 800 }}>★ {score}/10</span>
                            {activeFilm.imdbRating && activeFilm.imdbVotes && (
                              <span style={{ color: '#888', fontSize: '0.75rem' }}>({String(activeFilm.imdbVotes).replace(/\s*votes$/i, '')})</span>
                            )}
                          </>
                        );
                      }
                      return <span style={{ color: '#888', fontSize: '0.85rem' }}>{unreleased ? 'Coming Soon' : 'Not Rated Yet'}</span>;
                    })()}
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
                    {computeReleaseStatus(activeFilm.releaseDate, theatricalDate.isoDate)}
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
                  type="button"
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
                  href={getImdbUrl(activeFilm.imdbId, activeFilm.title, activeFilm.year, activeFilm.imdbUrl)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="a24-btn-imdb"
                  title="View Release on IMDb"
                >
                  <ExternalLink size={13} />
                  <span>VIEW ON IMDB</span>
                </a>

                <button
                  type="button"
                  className="a24-btn-details"
                  onClick={() => onOpenMovieModal?.(activeFilm)}
                  title="View full film details"
                  aria-label="View full film details"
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
              {apiError && (
                <div className="a24-actions" style={{ marginTop: '14px' }}>
                  <button
                    type="button"
                    className="a24-btn-trailer"
                    onClick={() => retryLoadFilmsRef.current?.()}
                  >
                    <span>RETRY RELEASES</span>
                  </button>
                </div>
              )}
            </div>
          )}
          {/* Right: Carousel Controls */}
          <div className="a24-carousel-controls">
            <div className="a24-drag-cue">
              <span>DRAG / SCROLL</span>
            </div>

            <button
              type="button"
              className="a24-nav-btn"
              onClick={handlePrev}
              disabled={clampedActiveIndex === 0}
              title="Previous Disc (Arrow Left)"
              aria-label="Previous release"
            >
              <ChevronLeft size={18} />
            </button>

            <button
              type="button"
              className="a24-nav-btn"
              onClick={handleNext}
              disabled={clampedActiveIndex >= films.length - 1}
              title="Next Disc (Arrow Right)"
              aria-label="Next release"
            >
              <ChevronRight size={18} />
            </button>
          </div>
        </div>
      </div>

      {/* Film Index Drawer — portaled to body so it overlays the viewport (hero has layout containment) */}
      {typeof document !== 'undefined' &&
        createPortal(
          <>
            <div
              className={`a24-index-backdrop ${isIndexOpen ? 'is-open' : ''}`}
              aria-hidden="true"
              onClick={() => setIsIndexOpen(false)}
            />
            <div
              ref={indexDrawerRef}
              className={`a24-index-drawer ${isIndexOpen ? 'is-open' : ''}`}
              role="dialog"
              aria-modal="true"
              aria-label="Film index"
            >
              <div className="a24-index-header">
                <h3 className="a24-index-title">UPCOMING IN THEATERS • {theatricalDate.formattedBadge} (IMDB RELEASE CALENDAR)</h3>
                <button type="button" className="a24-index-close" onClick={() => setIsIndexOpen(false)}>
                  [ CLOSE ]
                </button>
              </div>

              <div className="a24-index-list">
                {films.map((film, idx) => (
                  <button
                    type="button"
                    key={film.id}
                    className={`a24-index-item ${idx === clampedActiveIndex ? 'is-active' : ''}`}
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
                      {(() => {
                        const unreleased = isMovieUnreleased(film.releaseDate, film.year, film.status, theatricalDate.isoDate);
                        const idxScore = unreleased ? '' : formatDisplayRating(film.imdbRating);
                        return idxScore ? (
                          <span>★ {idxScore}</span>
                        ) : (
                          <span style={{ color: '#888', fontWeight: 500 }}>{unreleased ? 'Soon' : 'Unrated'}</span>
                        );
                      })()}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </>,
          document.body
        )}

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

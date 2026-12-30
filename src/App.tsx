import { useState, useEffect, useCallback, useMemo, useRef, lazy, Suspense } from 'react';
import { normalizeIsoDate } from './utils/releaseDateResolver';
import { isMovieUnreleased } from './utils/imdb';
import Header from './components/Header';
import FeedbackButton from './components/FeedbackButton';
import { BorderBeam } from './components/ui/border-beam';
import {
  MorphingDialog,
  MorphingDialogTrigger,
  MorphingDialogContainer,
  MorphingDialogContent,
} from './components/core/morphing-dialog';
import { ScrollArea } from './components/website/scroll-area';
import MovieReel from './components/MovieReel';
import Footer from './components/Footer';
import MovieCard from './components/MovieCard';
import { fetchMoviesFromAPI, fetchIndiaTrendingMovies, fetchTrendingMovies, fetchScifiMovies, fetchRomanceDramaMovies, fetchByGenreAndLanguage, fetchForYouMovies, fetchTMDBMovieById, MOVIE_METADATA_UPDATED_EVENT, type MovieMetadataPatch } from './data/api';
import { useWatchlist } from './context/watchlistStore';
import { GlowEffectButton } from './components/GlowEffectButton';
import IntroLoader from './components/IntroLoader';
import ErrorBoundary from './components/ErrorBoundary';
import { safeSessionStorage } from './utils/safeStorage';
import { dedupeHomepageReels, mergeCanonicalMovie } from './utils/reelDedupe';
import { attachVisualViewportVars } from './utils/visualViewportInset';
import { prefersReducedMotion } from './utils/motionPrefs';
import type { Movie, CastMember } from './types';
import type { A24Film } from './data/a24Films';
import { ScrollProvider } from './context/ScrollContext';
import { useScroll } from './context/scrollStore';
import { getTopTastes, getTopActors, recordTaste, recordActor } from './utils/tasteTracker';

const MoviesGallery = lazy(() =>
  import('./components/MoviesGallery').then((m) => ({ default: m.MoviesGallery }))
);
const MovieModal = lazy(() => import('./components/MovieModal'));
const ActorModal = lazy(() => import('./components/ActorModal'));
const FeedbackModalContent = lazy(() =>
  import('./components/FeedbackModal').then((m) => ({ default: m.FeedbackModalContent }))
);

const noticeStyle = {
  color: 'var(--muted)', border: '1px dashed var(--line)', padding: '40px',
  textAlign: 'center' as const, fontFamily: "'JetBrains Mono', monospace", fontSize: '.85rem', marginTop: '30px',
};
const noticeRetryStyle = {
  display: 'inline-flex', alignItems: 'center', marginLeft: '12px', padding: '8px 16px', minHeight: 36,
  borderRadius: '9999px', border: '1px solid var(--line)', background: 'transparent', color: 'var(--cream)',
  fontFamily: 'inherit', fontSize: 'inherit', letterSpacing: '0.08em', cursor: 'pointer',
};
const noticeSpinStyle = { ...noticeStyle, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px' };

function AppInner() {
  const { scrollTo } = useScroll();
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<Movie[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [searchError, setSearchError] = useState(false);

  const [forYouMovies, setForYouMovies] = useState<Movie[]>([]);
  const [indiaTrendingMovies, setIndiaTrendingMovies] = useState<Movie[]>([]);
  const [trendingMovies, setTrendingMovies] = useState<Movie[]>([]);
  const [scifiMovies, setScifiMovies] = useState<Movie[]>([]);
  const [romanceMovies, setRomanceMovies] = useState<Movie[]>([]);
  const [exploredMovies, setExploredMovies] = useState<Movie[]>([]);
  const [hydratedWatchlistMovies, setHydratedWatchlistMovies] = useState<Movie[]>([]);
  const [isExploring, setIsExploring] = useState(false);
  const [hasExplored, setHasExplored] = useState(false);
  const [discoverError, setDiscoverError] = useState(false);
  const lastDiscoverArgsRef = useRef<[number, string]>([0, '']);
  const [isIntroMounted, setIsIntroMounted] = useState(() => !prefersReducedMotion());
  const [isIntroFadingOut, setIsIntroFadingOut] = useState(false);
  const [shouldMountHero, setShouldMountHero] = useState(() => prefersReducedMotion());
  const reelsReadyRef = useRef(false);
  const heroReadyRef = useRef(false);
  const introLoopDoneRef = useRef(prefersReducedMotion());
  const introStartTimeRef = useRef<number>(0);
  const hasTriggeredFadeRef = useRef(false);
  const revealTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const readinessTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const discoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchReqIdRef = useRef(0);
  const discoverReqIdRef = useRef(0);
  const hydratedWatchlistAttemptedRef = useRef<Set<number>>(new Set());
  const [selectedMovie, setSelectedMovie] = useState<Movie | null>(null);
  const [selectedActor, setSelectedActor] = useState<CastMember | null>(null);
  const [isFeedbackModalOpen, setIsFeedbackModalOpen] = useState(false);
  const [isOffline, setIsOffline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine === false : false));
  const [isFeedbackNear, setIsFeedbackNear] = useState(false);
  const feedbackSectionRef = useRef<HTMLElement | null>(null);
  const [discoverTitle, setDiscoverTitle] = useState('Top Rated Movies');
  const [discoverDesc, setDiscoverDesc] = useState('Critically acclaimed movies across all genres and languages.');

  const { watchlist } = useWatchlist();

  useEffect(() => {
    const el = feedbackSectionRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setIsFeedbackNear(true);
      return;
    }
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          setIsFeedbackNear(true);
          io.disconnect();
        }
      },
      { rootMargin: '600px 0px' }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    // Prefetch MoviesGallery chunk early, then mount 3D WebGL hero at 1.8s so intro posters decode without main-thread lag
    const chunkTimer = setTimeout(() => {
      void import('./components/MoviesGallery');
    }, 400);
    const mountTimer = setTimeout(() => {
      setShouldMountHero(true);
    }, 1800);
    return () => {
      clearTimeout(chunkTimer);
      clearTimeout(mountTimer);
    };
  }, []);

  useEffect(() => {
    const onOffline = () => setIsOffline(true);
    const onOnline = () => setIsOffline(false);
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (revealTimerRef.current !== null) clearTimeout(revealTimerRef.current);
      if (readinessTimerRef.current !== null) clearTimeout(readinessTimerRef.current);
      if (discoverTimerRef.current !== null) clearTimeout(discoverTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!introStartTimeRef.current) {
      introStartTimeRef.current = Date.now();
    }
    let cancelled = false;
    const syncForYou = () => {
      const topTastes = getTopTastes();
      const topActors = getTopActors();
      fetchForYouMovies(topTastes, topActors)
        .then((movies) => {
          if (!cancelled && movies && movies.length > 0) {
            setForYouMovies(movies);
          }
        })
        .catch((e) => console.error('Failed to load For You:', e));
    };

    syncForYou();
    window.addEventListener('taste_updated', syncForYou);

    const applyMetadataPatchToMovie = (m: Movie, detail: MovieMetadataPatch): Movie => {
      const matchesTmdb = typeof detail.tmdbId === 'number' && detail.tmdbId > 0 && (m.id === detail.tmdbId || m.tmdbId === detail.tmdbId);
      const matchesId = typeof detail.id === 'number' && detail.id > 0 && m.id === detail.id;
      const matchesImdb = Boolean(detail.imdbId && m.imdbId === detail.imdbId);
      if (!matchesTmdb && !matchesId && !matchesImdb) return m;

      const updated: Movie = { ...m };
      let changed = false;
      const normRel = normalizeIsoDate(detail.releaseDate);
      if (normRel && updated.releaseDate !== normRel) { updated.releaseDate = normRel; changed = true; }
      if (typeof detail.y === 'number' && detail.y > 1800 && updated.y !== detail.y) { updated.y = detail.y; changed = true; }
      if (detail.g && (!updated.g || updated.g === 'Drama') && updated.g !== detail.g) { updated.g = detail.g; changed = true; }
      const unreleased = isMovieUnreleased(updated.releaseDate, updated.y);
      if (detail.tmdbId && !updated.tmdbId) { updated.tmdbId = detail.tmdbId; changed = true; }
      if (detail.imdbId && updated.imdbId !== detail.imdbId) { updated.imdbId = detail.imdbId; changed = true; }
      if (unreleased) {
        if (updated.imdbRating !== undefined) { updated.imdbRating = undefined; changed = true; }
        if (updated.imdbVotes !== undefined) { updated.imdbVotes = undefined; changed = true; }
        if (updated.r !== 0) { updated.r = 0; changed = true; }
      } else {
        if (detail.imdbRating && detail.imdbRating !== 'N/A' && updated.imdbRating !== detail.imdbRating) {
          updated.imdbRating = detail.imdbRating;
          changed = true;
        }
        if (detail.imdbVotes && updated.imdbVotes !== detail.imdbVotes) { updated.imdbVotes = detail.imdbVotes; changed = true; }
        if (typeof detail.r === 'number' && detail.r > 0 && updated.r !== detail.r) { updated.r = detail.r; changed = true; }
      }
      if (typeof detail.runtime === 'number' && detail.runtime > 0 && updated.runtime !== detail.runtime) { updated.runtime = detail.runtime; changed = true; }
      if (detail.dir && detail.dir !== 'Unknown' && (!updated.dir || updated.dir === 'Unknown')) { updated.dir = detail.dir; changed = true; }
      if (detail.tagline && detail.tagline !== updated.tagline) { updated.tagline = detail.tagline; changed = true; }
      if (detail.blurb && detail.blurb.length > (updated.blurb?.length || 0)) { updated.blurb = detail.blurb; changed = true; }
      if (detail.castMembers?.length && !updated.castMembers?.length) {
        updated.castMembers = detail.castMembers;
        updated.cast = detail.cast || detail.castMembers.map((c) => c.name).join(', ');
        changed = true;
      }
      if (detail.watchProviders?.length && !updated.watchProviders?.length) {
        updated.watchProviders = detail.watchProviders;
        if (detail.watchUrl) updated.watchUrl = detail.watchUrl;
        changed = true;
      }
      if (detail.trailerUrl && !updated.trailerUrl) { updated.trailerUrl = detail.trailerUrl; changed = true; }
      if (detail.trailerYoutubeId && !updated.trailerYoutubeId) { updated.trailerYoutubeId = detail.trailerYoutubeId; changed = true; }
      if (detail.reviews?.length && !updated.reviews?.length) { updated.reviews = detail.reviews; changed = true; }
      return changed ? updated : m;
    };

    const syncAllMovieCollections = (detail: MovieMetadataPatch) => {
      const patchList = (prev: Movie[]) => {
        let changed = false;
        const next = prev.map((m) => {
          const patched = applyMetadataPatchToMovie(m, detail);
          if (patched !== m) changed = true;
          return patched;
        });
        return changed ? next : prev;
      };
      setForYouMovies(patchList);
      setIndiaTrendingMovies(patchList);
      setTrendingMovies(patchList);
      setScifiMovies(patchList);
      setRomanceMovies(patchList);
      setSearchResults(patchList);
      setExploredMovies(patchList);
      setHydratedWatchlistMovies(patchList);
      setSelectedMovie((prev) => (prev ? applyMetadataPatchToMovie(prev, detail) : prev));
    };

    const handleMovieMetadataUpdate = (evt: Event) => {
      const detail = (evt as CustomEvent<MovieMetadataPatch>).detail;
      if (detail) syncAllMovieCollections(detail);
    };

    const handleImdbRatingUpdate = (evt: Event) => {
      const detail = (evt as CustomEvent<{ imdbId?: string; tmdbId?: number; rating?: string; votes?: string; numericRating?: number; runtime?: number }>).detail;
      if (!detail?.imdbId || !detail?.rating) return;
      syncAllMovieCollections({
        tmdbId: detail.tmdbId,
        imdbId: detail.imdbId,
        imdbRating: detail.rating,
        imdbVotes: detail.votes,
        r: detail.numericRating,
        runtime: detail.runtime
      });
    };

    window.addEventListener(MOVIE_METADATA_UPDATED_EVENT, handleMovieMetadataUpdate);
    window.addEventListener('imdb_rating_updated', handleImdbRatingUpdate);

    return () => {
      cancelled = true;
      window.removeEventListener('taste_updated', syncForYou);
      window.removeEventListener(MOVIE_METADATA_UPDATED_EVENT, handleMovieMetadataUpdate);
      window.removeEventListener('imdb_rating_updated', handleImdbRatingUpdate);
    };
  }, []);

  const triggerReveal = useCallback(() => {
    if (hasTriggeredFadeRef.current) return;
    hasTriggeredFadeRef.current = true;
    safeSessionStorage.setItem('cinverse_intro_seen', '1');
    setIsIntroFadingOut(true);
    void import('./components/MovieModal');
    if (revealTimerRef.current !== null) clearTimeout(revealTimerRef.current);
    if (prefersReducedMotion()) {
      setIsIntroMounted(false);
      return;
    }
    revealTimerRef.current = setTimeout(() => {
      setIsIntroMounted(false);
    }, 700);
  }, []);

  const checkReadiness = useCallback(() => {
    if (hasTriggeredFadeRef.current) return;
    const startedAt = introStartTimeRef.current || Date.now();
    const elapsed = Date.now() - startedAt;
    const reduced = prefersReducedMotion();
    const MIN_INTRO_DURATION = reduced ? 150 : 5000;
    const MAX_HERO_WAIT = reduced ? 400 : 6500;
    if (elapsed < MIN_INTRO_DURATION) {
      if (readinessTimerRef.current !== null) clearTimeout(readinessTimerRef.current);
      readinessTimerRef.current = setTimeout(() => {
        if (hasTriggeredFadeRef.current || !reelsReadyRef.current) return;
        if (heroReadyRef.current) {
          triggerReveal();
          return;
        }
        readinessTimerRef.current = setTimeout(() => {
          if (!hasTriggeredFadeRef.current) triggerReveal();
        }, Math.max(100, MAX_HERO_WAIT - MIN_INTRO_DURATION));
      }, MIN_INTRO_DURATION - elapsed);
      return;
    }
    if ((introLoopDoneRef.current || elapsed >= MAX_HERO_WAIT) && reelsReadyRef.current && (heroReadyRef.current || elapsed >= MAX_HERO_WAIT)) {
      triggerReveal();
      return;
    }
    if (reelsReadyRef.current && !heroReadyRef.current) {
      if (readinessTimerRef.current !== null) clearTimeout(readinessTimerRef.current);
      readinessTimerRef.current = setTimeout(() => {
        if (!hasTriggeredFadeRef.current) triggerReveal();
      }, Math.max(100, MAX_HERO_WAIT - elapsed));
    }
  }, [triggerReveal]);

  const handleHeroReady = useCallback(() => {
    heroReadyRef.current = true;
    checkReadiness();
  }, [checkReadiness]);

  useEffect(() => {
    let isCancelled = false;
    let anyReelReady = false;

    const markFirstReelReady = () => {
      if (!anyReelReady) {
        anyReelReady = true;
        reelsReadyRef.current = true;
        checkReadiness();
      }
    };

    fetchIndiaTrendingMovies().then(india => {
      if (!isCancelled && india.length > 0) {
        setIndiaTrendingMovies(india);
        markFirstReelReady();
      }
    }).catch(err => console.error('India trending error:', err));

    fetchTrendingMovies().then(trending => {
      if (!isCancelled && trending.length > 0) {
        setTrendingMovies(trending);
        markFirstReelReady();
      }
    }).catch(err => console.error('Global trending error:', err));

    fetchScifiMovies().then(scifi => {
      if (!isCancelled && scifi.length > 0) {
        setScifiMovies(scifi);
        markFirstReelReady();
      }
    }).catch(err => console.error('SciFi error:', err));

    fetchRomanceDramaMovies().then(romance => {
      if (!isCancelled && romance.length > 0) {
        setRomanceMovies(romance);
        markFirstReelReady();
      }
    }).catch(err => console.error('Romance error:', err));

    const safetyTimeout = setTimeout(() => {
      if (!hasTriggeredFadeRef.current) {
        triggerReveal();
      }
    }, 5500);

    return () => {
      isCancelled = true;
      clearTimeout(safetyTimeout);
    };
  }, [checkReadiness, triggerReveal]);

  const handleSearch = async (query: string) => {
    const reqId = ++searchReqIdRef.current;
    setSearchQuery(query);
    if (!query) {
      setHasSearched(false);
      setSearchResults([]);
      setIsSearching(false);
      setSearchError(false);
      return;
    }
    setIsSearching(true);
    setHasSearched(true);
    setSearchError(false);
    try {
      const results = await fetchMoviesFromAPI(query);
      if (reqId !== searchReqIdRef.current) return;
      setSearchResults(results);
    } catch (error) {
      if (reqId !== searchReqIdRef.current) return;
      console.error(error);
      setSearchResults([]);
      setSearchError(true);
    } finally {
      if (reqId === searchReqIdRef.current) {
        setIsSearching(false);
      }
    }
  };

  const dedupedReels = useMemo(() => {
    return dedupeHomepageReels(
      {
        forYou: forYouMovies,
        indiaTrending: indiaTrendingMovies,
        globalTrending: trendingMovies,
        scifi: scifiMovies,
        romance: romanceMovies,
      },
      14
    );
  }, [forYouMovies, indiaTrendingMovies, trendingMovies, scifiMovies, romanceMovies]);

  const uniqueMoviesMap = useMemo(() => {
    const map = new Map<number, Movie>();
    [
      ...hydratedWatchlistMovies,
      ...dedupedReels.forYou,
      ...dedupedReels.indiaTrending,
      ...dedupedReels.globalTrending,
      ...dedupedReels.scifi,
      ...dedupedReels.romance,
      ...forYouMovies,
      ...indiaTrendingMovies,
      ...trendingMovies,
      ...scifiMovies,
      ...romanceMovies,
      ...searchResults,
      ...exploredMovies,
    ].forEach((m) => {
      const prev = map.get(m.id);
      map.set(m.id, prev ? mergeCanonicalMovie(prev, m) : m);
    });
    return map;
  }, [hydratedWatchlistMovies, dedupedReels, forYouMovies, indiaTrendingMovies, trendingMovies, scifiMovies, romanceMovies, searchResults, exploredMovies]);

  const uniqueMoviesMapRef = useRef(uniqueMoviesMap);
  useEffect(() => {
    uniqueMoviesMapRef.current = uniqueMoviesMap;
  }, [uniqueMoviesMap]);

  useEffect(() => {
    const missingIds = Array.from(watchlist).filter(
      (id) => !uniqueMoviesMap.has(id) && !hydratedWatchlistAttemptedRef.current.has(id)
    );
    if (missingIds.length === 0) return;

    missingIds.forEach((id) => hydratedWatchlistAttemptedRef.current.add(id));
    let cancelled = false;

    Promise.allSettled(missingIds.map((id) => fetchTMDBMovieById(id, 0)))
      .then((results) => {
        if (cancelled) return;
        const fetched = results
          .filter((r): r is PromiseFulfilledResult<Movie | null> => r.status === 'fulfilled' && Boolean(r.value))
          .map((r) => r.value as Movie);
        if (fetched.length === 0) return;
        setHydratedWatchlistMovies((prev) => {
          const existingIds = new Set(prev.map((m) => m.id));
          const additions = fetched.filter((m) => !existingIds.has(m.id));
          return additions.length > 0 ? [...prev, ...additions] : prev;
        });
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [watchlist, uniqueMoviesMap]);

  const watchlistMovies = Array.from(watchlist)
    .map(id => uniqueMoviesMap.get(id))
    .filter((m): m is Movie => m !== undefined);

  const GENRE_NAMES: Record<number, string> = {
    28: 'Action', 12: 'Adventure', 16: 'Animation', 35: 'Comedy', 80: 'Crime',
    99: 'Documentary', 18: 'Drama', 10751: 'Family', 14: 'Fantasy', 36: 'History',
    27: 'Horror', 10402: 'Music', 9648: 'Mystery', 10749: 'Romance',
    878: 'Sci-Fi', 53: 'Thriller', 10752: 'War', 37: 'Western',
  };

  const handleDiscover = async (genreId: number, langCode: string) => {
    const reqId = ++discoverReqIdRef.current;
    lastDiscoverArgsRef.current = [genreId, langCode];
    setIsExploring(true);
    setHasExplored(true);
    setDiscoverError(false);
    try {
      const genreName = GENRE_NAMES[genreId] || '';
      const title = genreName ? `${genreName} Movies` : 'Discover Movies';
      const langLabel = langCode ? ` · ${langCode.toUpperCase()}` : '';
      setDiscoverTitle(title);
      setDiscoverDesc(`Popular films${langLabel} — sorted by audience score.`);

      const results = await fetchByGenreAndLanguage(genreId, langCode, 1);
      if (reqId !== discoverReqIdRef.current) return;
      setExploredMovies(results);

      if (discoverTimerRef.current !== null) clearTimeout(discoverTimerRef.current);
      discoverTimerRef.current = setTimeout(() => {
        scrollTo('#discover');
      }, 300);
    } catch (error) {
      if (reqId !== discoverReqIdRef.current) return;
      console.error(error);
      setExploredMovies([]);
      setDiscoverError(true);
      if (discoverTimerRef.current !== null) clearTimeout(discoverTimerRef.current);
      discoverTimerRef.current = setTimeout(() => {
        scrollTo('#discover');
      }, 300);
    } finally {
      if (reqId === discoverReqIdRef.current) {
        setIsExploring(false);
      }
    }
  };

  const handleOpenModal = useCallback((movie: Movie) => {
    const canonical = uniqueMoviesMapRef.current.get(movie.id);
    const resolved = canonical ? mergeCanonicalMovie(canonical, movie) : movie;
    setSelectedMovie(resolved);
    recordTaste(resolved);
  }, []);

  const handleCloseModal = useCallback(() => {
    setSelectedMovie(null);
  }, []);

  const handleOpenActor = useCallback((actor: CastMember) => {
    setSelectedActor(actor);
    recordActor(actor);
  }, []);

  const handleCloseActor = useCallback(() => {
    setSelectedActor(null);
  }, []);

  const handleOpenA24Details = useCallback(async (filmOrTitle: A24Film | string) => {
    const filmObj = typeof filmOrTitle === 'string' ? null : filmOrTitle;
    const filmTitle = filmObj ? filmObj.title : String(filmOrTitle);
    const existing = Array.from(uniqueMoviesMap.values()).find((m) =>
      (filmObj?.tmdbId && m.id === filmObj.tmdbId) ||
      (filmObj?.imdbId && m.imdbId === filmObj.imdbId) ||
      m.t.toLowerCase() === filmTitle.toLowerCase()
    );
    if (existing) {
      if (filmObj) {
        const runtimeMins = filmObj.runtime ? (parseInt(String(filmObj.runtime).match(/\d+/)?.[0] || '0', 10) || 0) : 0;
        const heroImdbNum = typeof filmObj.rating === 'number' && filmObj.rating > 0
          ? filmObj.rating
          : (filmObj.imdbRating ? parseFloat(filmObj.imdbRating) || 0 : 0);
        handleOpenModal({
          ...existing,
          tmdbId: existing.tmdbId ?? filmObj.tmdbId,
          releaseDate: filmObj.releaseDate || existing.releaseDate,
          imdbId: existing.imdbId || filmObj.imdbId || (/^tt\d+$/.test(String(filmObj.id)) ? String(filmObj.id) : undefined),
          imdbRating: isMovieUnreleased(filmObj.releaseDate || existing.releaseDate, filmObj.year || existing.y, filmObj.status) ? undefined : ((filmObj.imdbRating && filmObj.imdbRating !== 'N/A') ? filmObj.imdbRating : existing.imdbRating),
          imdbVotes: isMovieUnreleased(filmObj.releaseDate || existing.releaseDate, filmObj.year || existing.y, filmObj.status) ? undefined : (filmObj.imdbVotes || existing.imdbVotes),
          r: isMovieUnreleased(filmObj.releaseDate || existing.releaseDate, filmObj.year || existing.y, filmObj.status) ? 0 : ((filmObj.imdbRating && filmObj.imdbRating !== 'N/A' && heroImdbNum > 0) ? heroImdbNum : existing.r),
          runtime: existing.runtime > 0 ? existing.runtime : runtimeMins
        });
        return;
      }
      handleOpenModal(existing);
      return;
    }

    if (filmObj) {
      const numericId =
        typeof filmObj.tmdbId === 'number' && filmObj.tmdbId > 0
          ? filmObj.tmdbId
          : (parseInt(String(filmObj.imdbId || filmObj.id).replace(/\D/g, ''), 10) || Date.now());
      const runtimeMins = filmObj.runtime ? (parseInt(String(filmObj.runtime).match(/\d+/)?.[0] || '0', 10) || 0) : 0;
      const instantMovie: Movie = {
        id: numericId,
        tmdbId: filmObj.tmdbId,
        imdbId: filmObj.imdbId || (/^tt\d+$/.test(String(filmObj.id)) ? String(filmObj.id) : undefined),
        imdbRating: isMovieUnreleased(filmObj.releaseDate, filmObj.year, filmObj.status) ? undefined : filmObj.imdbRating,
        imdbVotes: filmObj.imdbVotes,
        t: filmObj.title,
        y: filmObj.year || 0,
        releaseDate: filmObj.releaseDate,
        g: filmObj.genre || filmObj.industry || 'Theatrical',
        r: typeof filmObj.rating === 'number' && filmObj.rating > 0
          ? filmObj.rating
          : (filmObj.imdbRating ? parseFloat(filmObj.imdbRating) || 0 : 0),
        runtime: runtimeMins,
        dir: filmObj.director || 'Unknown',
        cast: Array.isArray(filmObj.starring) ? filmObj.starring.join(', ') : undefined,
        tagline: filmObj.industry ? `${filmObj.industry} · ${filmObj.year || ''}`.trim() : String(filmObj.year || ''),
        blurb: filmObj.overview || '',
        mood: ['all'],
        motif: 'drama',
        lang: filmObj.language,
        img: filmObj.posterUrl || filmObj.discArtUrl,
        trailerYoutubeId: filmObj.trailerYoutubeId,
        trailerUrl: filmObj.trailerUrl || (filmObj.trailerYoutubeId ? `https://www.youtube.com/watch?v=${filmObj.trailerYoutubeId}` : ''),
        reviews: []
      };
      handleOpenModal(instantMovie);
      return;
    }

    try {
      const results = await fetchMoviesFromAPI(filmTitle);
      if (results && results.length > 0) {
        handleOpenModal(results[0]);
      }
    } catch (e) {
      console.error(e);
    }
  }, [uniqueMoviesMap, handleOpenModal]);

  return (
    <>
      {isOffline && (
        <div className="offline-status-banner" role="status" aria-live="polite">
          <span className="offline-status-dot" aria-hidden="true" />
          <span>You are offline — showing cached content</span>
          <button
            type="button"
            className="offline-status-retry"
            onClick={() => window.location.reload()}
          >
            Retry
          </button>
        </div>
      )}
      {isIntroMounted && (
        <IntroLoader
          isFadingOut={isIntroFadingOut}
          onLoopComplete={() => {
            introLoopDoneRef.current = true;
            checkReadiness();
          }}
        />
      )}
      <Header
        onSearch={handleSearch}
        onDiscover={handleDiscover}
        introReady={!isIntroMounted || isIntroFadingOut}
      />
      <main id="top">
        <h1 className="sr-only">Cineverse — find your next great film</h1>
        <ErrorBoundary name="MoviesGallery" fallback={<section id="upcoming-theaters" style={{ minHeight: '120px' }} />}>
          {(shouldMountHero || isIntroFadingOut || !isIntroMounted) ? (
            <Suspense fallback={<section id="upcoming-theaters" className="a24-disc-hero" />}>
              <MoviesGallery
                onOpenMovieModal={handleOpenA24Details}
                onHeroReady={handleHeroReady}
              />
            </Suspense>
          ) : (
            <section id="upcoming-theaters" className="a24-disc-hero" aria-hidden="true" />
          )}
        </ErrorBoundary>

        {hasSearched && (
          <section id="search-results" style={{ padding: '90px 5% 60px' }}>
            <div className="reel-head reveal in-view" style={{ marginBottom: 0 }}>
              <div>
                <div className="num" style={{ color: 'var(--blue-neon)' }}>✦ SEARCH RESULTS</div>
                <h2>Search Results</h2>
                {isSearching
                  ? <p style={{ color: 'var(--blue-bright)', display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <span className="reel-spin" style={{ width: 18, height: 18, borderWidth: 2 }}></span>
                    Searching for "{searchQuery}"…
                  </p>
                  : searchError
                    ? <p>Search is unavailable right now.</p>
                    : <p>Found {searchResults.length} film{searchResults.length !== 1 ? 's' : ''} for "{searchQuery}".</p>
                }
              </div>
            </div>
            {!isSearching && searchError && (
              <div role="alert" style={noticeStyle}>
                Couldn't reach the movie service. Check your connection and try again.
                <button type="button" style={noticeRetryStyle} onClick={() => handleSearch(searchQuery)}>
                  Retry
                </button>
              </div>
            )}
            {!isSearching && !searchError && searchResults.length > 0 && (
              <div className="grid-results" style={{ marginTop: '40px' }}>
                {searchResults.map(movie => (
                  <MovieCard key={movie.id} movie={movie} onClick={() => handleOpenModal(movie)} />
                ))}
              </div>
            )}
            {!isSearching && !searchError && searchResults.length === 0 && (
              <div style={noticeStyle}>
                No results found for "{searchQuery}". Try a different spelling or a more specific title.
              </div>
            )}
          </section>
        )}

        {dedupedReels.forYou.length > 0 && (
          <ErrorBoundary name="MovieReel:foryou" resetKeys={[dedupedReels.forYou.length]}>
            <MovieReel
              id="foryou"
              title="For You"
              description="Personalized recommendations based on what you've been watching and searching."
              movies={dedupedReels.forYou}
              isFirstReel
              onOpenModal={(_id, movie) => handleOpenModal(movie)}
            />
          </ErrorBoundary>
        )}

        <ErrorBoundary name="MovieReel:india-trending" resetKeys={[dedupedReels.indiaTrending.length]}>
          <MovieReel
            id="india-trending"
            title="India's Trending"
            description="High-octane blockbusters, pan-Indian epics, and trending cinema across India."
            movies={dedupedReels.indiaTrending}
            isFirstReel={dedupedReels.forYou.length === 0}
            onOpenModal={(_id, movie) => handleOpenModal(movie)}
          />
        </ErrorBoundary>

        <ErrorBoundary name="MovieReel:trending" resetKeys={[dedupedReels.globalTrending.length]}>
          <MovieReel
            id="trending"
            title="Global Trending"
            description="Critically acclaimed films the whole world is watching right now."
            movies={dedupedReels.globalTrending}
            onOpenModal={(_id, movie) => handleOpenModal(movie)}
          />
        </ErrorBoundary>

        <ErrorBoundary name="MovieReel:scifi" resetKeys={[dedupedReels.scifi.length]}>
          <MovieReel
            id="scifi"
            title="Worlds Beyond Ours"
            description="Sci-fi and fantasy — for when reality needs a rewrite."
            movies={dedupedReels.scifi}
            onOpenModal={(_id, movie) => handleOpenModal(movie)}
          />
        </ErrorBoundary>

        <ErrorBoundary name="MovieReel:drama" resetKeys={[dedupedReels.romance.length]}>
          <MovieReel
            id="drama"
            title="Heart & Soul"
            description="Emotionally gripping dramas and romance that stay with you."
            movies={dedupedReels.romance}
            onOpenModal={(_id, movie) => handleOpenModal(movie)}
          />
        </ErrorBoundary>

        <section id="discover" style={{ padding: '60px 5%', textAlign: 'center' }}>
          {!hasExplored ? (
            <GlowEffectButton onClick={() => handleDiscover(0, '')} isLoading={isExploring} />
          ) : (
            <>
              <div className="reel-head reveal in-view" style={{ marginBottom: 0, textAlign: 'left' }}>
                <div>
                  <div className="num" style={{ color: 'var(--blue-neon)' }}>✦ DISCOVER</div>
                  <h2>{discoverTitle}</h2>
                  <p>{discoverDesc}</p>
                </div>
              </div>
              {isExploring ? (
                <div role="status" aria-live="polite" style={noticeSpinStyle}>
                  <span className="reel-spin" style={{ width: 18, height: 18, borderWidth: 2 }}></span>
                  <span>Loading films…</span>
                </div>
              ) : discoverError ? (
                <div role="alert" style={noticeStyle}>
                  Couldn't load these films right now. Check your connection and try again.
                  <button type="button" style={noticeRetryStyle} onClick={() => handleDiscover(...lastDiscoverArgsRef.current)}>
                    Retry
                  </button>
                </div>
              ) : exploredMovies.length === 0 ? (
                <div style={noticeStyle}>
                  No films match this combination yet. Try another genre or language.
                </div>
              ) : (
                <div className="grid-results" style={{ marginTop: '40px' }}>
                  {exploredMovies.map(movie => (
                    <MovieCard key={movie.id} movie={movie} onClick={() => handleOpenModal(movie)} />
                  ))}
                </div>
              )}
            </>
          )}
        </section>

        {watchlistMovies.length > 0 && (
          <section id="watchlist" style={{ padding: '70px 5%', textAlign: 'left' }}>
            <div className="reel-head reveal in-view" style={{ marginBottom: 0 }}>
              <div>
                <div className="num" style={{ color: 'var(--blue-neon)', letterSpacing: '0.2em' }}>✦ WATCHLIST</div>
                <h2 style={{ fontSize: 'clamp(1.75rem, 3.5vw, 2.5rem)', fontWeight: 700, color: '#fff', margin: '4px 0 10px' }}>My Watchlist</h2>
                <p style={{ color: 'rgba(255, 255, 255, 0.65)', fontSize: '0.95rem' }}>Films you've bookmarked to watch later — saved locally on your device.</p>
              </div>
            </div>
            <div className="grid-results" style={{ marginTop: '36px' }}>
              {watchlistMovies.map(movie => (
                <MovieCard key={movie.id} movie={movie} onClick={() => handleOpenModal(movie)} />
              ))}
            </div>
          </section>
        )}

        <section
          ref={feedbackSectionRef}
          id="feedback"
          style={{
            padding: '20px 0 60px',
            textAlign: 'center',
            position: 'relative',
            overflow: 'visible',
            width: '100%',
          }}
        >
          <div
            data-active={isFeedbackNear ? undefined : 'false'}
            style={{
              width: '100%',
              height: 'clamp(280px, 45vh, 380px)',
              margin: '0 auto',
              position: 'relative',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              overflow: 'visible',
            }}
          >
            <MorphingDialog
              transition={{
                type: 'spring',
                stiffness: 200,
                damping: 24,
              }}
              open={isFeedbackModalOpen}
              onOpenChange={setIsFeedbackModalOpen}
            >
              <ErrorBoundary
                name="FeedbackButton"
                fallback={
                  <button
                    type="button"
                    onClick={() => setIsFeedbackModalOpen(true)}
                    style={{ height: 44, padding: '0 26px', borderRadius: 9999, border: 0, background: '#ffffff', color: '#000000', fontWeight: 700, fontSize: 13, cursor: 'pointer' }}
                  >
                    Feedback
                  </button>
                }
              >
                {isFeedbackNear ? (
                  <FeedbackButton
                    label="Feedback"
                    size={44}
                    gooColor="#ffffff"
                    textColor="#000000"
                    cursor="native"
                    reach={160}
                    background="transparent"
                    style={{ minWidth: 0, minHeight: 0, width: '100%', height: '100%' }}
                    onClick={() => setIsFeedbackModalOpen(true)}
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => setIsFeedbackModalOpen(true)}
                    style={{ height: 44, padding: '0 26px', borderRadius: 9999, border: 0, background: '#ffffff', color: '#000000', fontWeight: 700, fontSize: 13, cursor: 'pointer', touchAction: 'manipulation' }}
                  >
                    Feedback
                  </button>
                )}
              </ErrorBoundary>

              <MorphingDialogTrigger
                ariaHidden
                style={{
                  position: 'absolute',
                  top: '50%',
                  left: '50%',
                  transform: 'translate(-50%, -50%)',
                  width: 120,
                  height: 44,
                  borderRadius: '9999px',
                  pointerEvents: 'none',
                  opacity: 0,
                }}
              >
                <span />
              </MorphingDialogTrigger>

              <MorphingDialogContainer>
                <MorphingDialogContent
                  aria-label="Send Feedback"
                  aria-labelledby="feedback-title"
                  style={{
                    position: 'relative',
                    width: '100%',
                    maxWidth: '480px',
                    borderRadius: '16px',
                    border: '1px solid #2e2e2e',
                    background: '#0a0a0a',
                    boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.95)',
                    color: '#ffffff',
                    overflow: 'hidden',
                  }}
                >
                  <ScrollArea className="h-full" type="scroll">
                    <Suspense fallback={null}>
                      <FeedbackModalContent onClose={() => setIsFeedbackModalOpen(false)} />
                    </Suspense>
                  </ScrollArea>
                  <BorderBeam duration={8} size={100} />
                </MorphingDialogContent>
              </MorphingDialogContainer>
            </MorphingDialog>
          </div>
        </section>
      </main>
      <Footer />
      <Suspense fallback={null}>
        {selectedMovie && (
          <MovieModal
            movie={selectedMovie}
            onClose={handleCloseModal}
            onSelectActor={(actor) => handleOpenActor(actor)}
          />
        )}
        {selectedActor && (
          <ActorModal
            actor={selectedActor}
            onClose={handleCloseActor}
            onSelectMovie={(movie) => {
              handleCloseActor();
              handleOpenModal(movie);
            }}
          />
        )}
      </Suspense>
    </>
  );
}

function App() {
  useEffect(() => attachVisualViewportVars(), []);
  return (
    <ScrollProvider>
      <AppInner />
    </ScrollProvider>
  );
}

export default App;

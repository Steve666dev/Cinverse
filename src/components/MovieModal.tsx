import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import type { Movie, Review, CastMember } from '../types';
import { useWatchlist } from '../context/watchlistStore';
import { fetchTMDBMovieById, fetchLiveImdbRatingForMovie, fetchTrailerVideoId, fetchTrailerFallbackSources, broadcastMovieMetadataUpdate, hasFreshLiveImdb, type TrailerFallbackSources } from '../data/api';
import { formatDisplayRating, getImdbUrl, isMovieUnreleased } from '../utils/imdb';
import { getDeviceToday } from '../utils/deviceDate';
import { parseYMD, toDayNumber } from '../utils/releaseStatus';
import './MovieModal.css';
import { recordTaste } from '../utils/tasteTracker';
import { BookmarkIcon } from './BookmarkIcon';
import { lockBodyScroll, unlockBodyScroll } from '../utils/scrollLock';
import { useDialogFocusTrap } from '../utils/dialogFocusTrap';
import {
  TICKET_CITIES,
  fetchTicketBookingLinks,
  getSavedTicketCity,
  saveTicketCity,
  type TicketBookingPlatform,
} from '../utils/ticketLinks';

const isActorModalOpen = () => typeof document !== 'undefined' && Boolean(document.getElementById('actorBackdrop'));
import {
  buildDailymotionEmbedUrl,
  buildImdbTrailerUrl,
  buildVimeoEmbedUrl,
  buildYouTubeEmbedUrl,
  isYouTubeEmbedOrigin,
  isYouTubeNetworkBlocked,
  markPlatformBlocked,
  markPlatformReachable,
  markYouTubeNetworkBlocked,
  parseTrailerEndMessage,
  parseYouTubePostMessage,
  pickAutoTrailerPlatform,
  probeYouTubeReachable,
  sendPlayerEndListenerHandshake,
  sendYouTubeListeningHandshake,
  type TrailerPlatform,
} from '../utils/trailerNetwork';

interface MovieModalProps {
  movie: Movie | null;
  onClose: () => void;
  onSelectActor?: (actor: CastMember) => void;
}

const getDirectOttUrl = (providerName: string, movieTitle: string, fallbackUrl?: string): string => {
  const q = encodeURIComponent(movieTitle.trim());
  const name = providerName.toLowerCase();

  if (name.includes('netflix')) return `https://www.netflix.com/search?q=${q}`;
  if (name.includes('amazon') || name.includes('prime')) return `https://www.primevideo.com/search/ref=atv_nb_sr?phrase=${q}`;
  if (name.includes('hotstar') || name.includes('disney') || name.includes('jiocinema') || name.includes('jio')) {
    return `https://www.hotstar.com/in/explore?search_query=${q}`;
  }
  if (name.includes('zee5') || name.includes('zee 5')) return `https://www.zee5.com/search?q=${q}`;
  if (name.includes('sony')) return `https://www.sonyliv.com/search?q=${q}`;
  if (name.includes('apple')) return `https://tv.apple.com/in/search?term=${q}`;
  if (name.includes('youtube')) return `https://www.youtube.com/results?search_query=${encodeURIComponent(`${movieTitle.trim()} full movie`)}`;
  if (name.includes('google play')) return `https://play.google.com/store/search?q=${q}&c=movies`;
  if (name.includes('sun nxt')) return `https://www.sunnxt.com/search?q=${q}`;
  if (name.includes('aha')) return `https://www.aha.video/search?q=${q}`;
  if (name.includes('lionsgate')) return `https://lionsgateplay.com/search?q=${q}`;
  if (name.includes('mx player')) return `https://www.mxplayer.in/search?q=${q}`;
  if (name.includes('bookmyshow')) return `https://in.bookmyshow.com/explore/stream-movies?q=${q}`;

  if (fallbackUrl && !fallbackUrl.includes('themoviedb.org')) return fallbackUrl;
  return `https://www.justwatch.com/in/search?q=${q}`;
};

const ALLOWED_IN_OTT_RE = /(netflix|amazon|prime video|hotstar|disney|jiocinema|jio|zee5|zee 5|sonyliv|sony liv|apple tv|youtube|google play|sun nxt|aha|lionsgate|mx player|bookmyshow|mubi|hoichoi|manoramamax|eros|crunchyroll|discovery|fancode|hungama)/i;

const isMovieInTheatricalWindow = (movie: Movie): { inTheaters: boolean; isUpcoming: boolean } => {
  const rawDate = (movie as Movie & { releaseDate?: string; rawDate?: string }).releaseDate
    || (movie as Movie & { rawDate?: string }).rawDate
    || '';
  const today = getDeviceToday(new Date());
  const todayNum = toDayNumber(today.y, today.m, today.d);

  if (rawDate) {
    const rel = parseYMD(rawDate);
    if (rel) {
      const diff = toDayNumber(rel.y, rel.m, rel.d) - todayNum;
      if (diff > 0) return { inTheaters: true, isUpcoming: true };
      if (diff >= -45) return { inTheaters: true, isUpcoming: false };
      return { inTheaters: false, isUpcoming: false };
    }
  }

  // Fallback if only year is present and it's in the future
  if (movie.y && movie.y > today.y) {
    return { inTheaters: true, isUpcoming: true };
  }
  return { inTheaters: false, isUpcoming: false };
};


const getYouTubeVideoId = (movie: Movie): string | null => {
  // Parse trailerYoutubeId or trailerUrl if provided from API
  const url = (movie.trailerYoutubeId || movie.trailerUrl || '').trim();
  if (url) {
    if (url.includes('/embed/')) {
      const id = url.split('/embed/')[1]?.split('?')[0]?.split('&')[0];
      if (id && id.length >= 5) return id;
    }
    if (url.includes('watch?v=')) {
      const id = url.split('watch?v=')[1]?.split('&')[0];
      if (id && id.length >= 5) return id;
    }
    if (url.includes('youtu.be/')) {
      const id = url.split('youtu.be/')[1]?.split('?')[0];
      if (id && id.length >= 5) return id;
    }
    if (/^[a-zA-Z0-9_-]{11}$/.test(url)) {
      return url;
    }
  }

  return null;
};

const MovieModal: React.FC<MovieModalProps> = ({ movie, onClose, onSelectActor }) => {
  const [activeTab, setActiveTab] = useState<'overview' | 'trailer' | 'reviews'>('overview');
  const [trailerOpen, setTrailerOpen] = useState(false);
  const [showAgeGate, setShowAgeGate] = useState(false);
  const [dynamicTrailerId, setDynamicTrailerId] = useState<string | null>(null);
  const [activePlayingTrailerId, setActivePlayingTrailerId] = useState<string | null>(null);
  const [isResolvingTrailer, setIsResolvingTrailer] = useState<boolean>(false);
  const [fallbackSources, setFallbackSources] = useState<TrailerFallbackSources>({ videoId: null, vimeoId: null, dailymotionId: null });
  const [isLoadingFallback, setIsLoadingFallback] = useState<boolean>(false);
  const [fallbackQueried, setFallbackQueried] = useState<boolean>(false);
  const [ytVideoRestricted, setYtVideoRestricted] = useState<boolean>(false);
  const [failedPlatforms, setFailedPlatforms] = useState<TrailerPlatform[]>([]);
  const [trailerEnded, setTrailerEnded] = useState<boolean>(false);
  const [replayNonce, setReplayNonce] = useState<number>(0);
  const ytIframeRef = useRef<HTMLIFrameElement>(null);
  const [resolvedState, setResolvedState] = useState<{ key: string; patch: Partial<Movie> } | null>(null);
  const { watchlist, toggleWatch } = useWatchlist();
  const contentRef = useRef<HTMLDivElement>(null);
  const movieRef = useRef<Movie | null>(movie);
  useEffect(() => {
    movieRef.current = movie;
  });

  const modalKey = movie ? `${movie.tmdbId ?? movie.imdbId ?? movie.id}:${movie.t}` : '';
  const displayMovie = useMemo<Movie | null>(() => {
    if (!movie) return null;
    if (resolvedState && resolvedState.key === modalKey) {
      return { ...movie, ...resolvedState.patch };
    }
    return movie;
  }, [movie, resolvedState, modalKey]);

  const movieId = movie?.id;
  const movieTmdbId = movie?.tmdbId;
  const movieTitle = movie?.t || '';
  const movieYear = movie?.y || '';
  const movieImdbId = movie?.imdbId;

  const isDisplayInTheaters = useMemo(
    () => (displayMovie ? isMovieInTheatricalWindow(displayMovie).inTheaters : false),
    [displayMovie]
  );
  const [ticketCity, setTicketCity] = useState<string>(() => getSavedTicketCity());
  const [resolvedTicketLinks, setResolvedTicketLinks] = useState<{
    key: string;
    platforms: TicketBookingPlatform[];
  } | null>(null);
  const [ticketFailedKey, setTicketFailedKey] = useState<string>('');

  const movieReleaseDate = displayMovie?.releaseDate || movie?.releaseDate || '';
  const ticketLookupKey = isDisplayInTheaters && movieTitle
    ? `${movieTitle.trim().toLowerCase()}|${ticketCity}|${movieYear}|${movieReleaseDate}`
    : '';
  const isResolvingTickets = Boolean(
    ticketLookupKey &&
    resolvedTicketLinks?.key !== ticketLookupKey &&
    ticketFailedKey !== ticketLookupKey
  );

  useEffect(() => {
    if (!ticketLookupKey || !movieTitle) return;
    const controller = new AbortController();
    let cancelled = false;
    fetchTicketBookingLinks(movieTitle, ticketCity, movieYear, controller.signal, movieReleaseDate)
      .then((res) => {
        if (cancelled) return;
        if (res) {
          setResolvedTicketLinks({
            key: ticketLookupKey,
            platforms: res.bookingsOpen ? res.platforms.filter((p) => p.direct) : [],
          });
        } else {
          setTicketFailedKey(ticketLookupKey);
        }
      })
      .catch(() => {
        if (!cancelled) setTicketFailedKey(ticketLookupKey);
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [ticketLookupKey, movieTitle, ticketCity, movieYear, movieReleaseDate]);

  // Reset modal state cleanly and enrich full TMDB/IMDb/trailer metadata with zero duplicate waterfalls
  useEffect(() => {
    const targetMovie = movieRef.current;
    let isCancelled = false;

    if (!movieId || !targetMovie) {
      queueMicrotask(() => {
        if (!isCancelled) {
          setDynamicTrailerId(null);
          setActivePlayingTrailerId(null);
          setIsResolvingTrailer(false);
        }
      });
      return () => { isCancelled = true; };
    }

    const mergePatch = (patch: Partial<Movie>) => {
      setResolvedState((prev) => {
        const base = prev && prev.key === modalKey ? prev.patch : {};
        return { key: modalKey, patch: { ...base, ...patch } };
      });
    };

    const existingId = getYouTubeVideoId(targetMovie);
    const isSyntheticImdbId = Boolean(
      movieImdbId &&
      !movieTmdbId &&
      movieId === parseInt(String(movieImdbId).replace(/\D/g, ''), 10)
    );
    const tmdbLookupKey: number | string = movieTmdbId ?? (isSyntheticImdbId && movieImdbId ? movieImdbId : movieId);
    const safeNumericTmdbId = movieTmdbId ?? (!isSyntheticImdbId && typeof movieId === 'number' ? movieId : undefined);

    queueMicrotask(() => {
      if (isCancelled) return;
      setActiveTab('overview');
      setTrailerOpen(false);
      setShowAgeGate(false);
      if (contentRef.current) contentRef.current.scrollTop = 0;
      setDynamicTrailerId(existingId);
      setActivePlayingTrailerId(null);
      setIsResolvingTrailer(false);
      setFallbackSources({ videoId: null, vimeoId: null, dailymotionId: null });
      setIsLoadingFallback(false);
      setFallbackQueried(false);
      setYtVideoRestricted(false);
      setFailedPlatforms([]);
      setTrailerEnded(false);
      setReplayNonce(0);
    });

    const resolveImdbRating = (targetImdbId: string, releaseDateOverride?: string, yearOverride?: number) => {
      if (isMovieUnreleased(releaseDateOverride ?? targetMovie.releaseDate, yearOverride ?? targetMovie.y)) return;
      fetchLiveImdbRatingForMovie(targetImdbId, false)
        .then((live) => {
          if (!isCancelled && live && live.rating) {
            const patch: Partial<Movie> = {
              imdbId: targetImdbId,
              imdbRating: live.rating,
              ...(live.votes ? { imdbVotes: live.votes } : {}),
              ...(live.numericRating ? { r: live.numericRating } : {})
            };
            mergePatch(patch);
            broadcastMovieMetadataUpdate({
              id: movieId,
              tmdbId: safeNumericTmdbId,
              ...patch
            });
          }
        })
        .catch((err) => {
          console.warn('[MovieModal] IMDb rating lookup failed:', err);
        });
    };

    const initialImdbId = movieImdbId || (String(movieId).startsWith('tt') ? String(movieId) : null);
    if (initialImdbId && !hasFreshLiveImdb(initialImdbId)) {
      resolveImdbRating(initialImdbId);
    }

    fetchTMDBMovieById(tmdbLookupKey, 0, { skipBackgroundImdb: true })
      .then((full) => {
        if (isCancelled) return;
        const patch: Partial<Movie> = {};
        let resolvedTrailerId = existingId;

        if (full) {
          if (full.tmdbId) patch.tmdbId = full.tmdbId;
          if (full.castMembers?.length) {
            patch.castMembers = full.castMembers;
            patch.cast = full.castMembers.map((c) => c.name).join(', ');
          }
          if (full.watchProviders?.length) patch.watchProviders = full.watchProviders;
          if (full.watchUrl) patch.watchUrl = full.watchUrl;
          if (full.runtime) patch.runtime = full.runtime;
          if (full.dir && full.dir !== 'Unknown') patch.dir = full.dir;
          const fullUnreleased = isMovieUnreleased(full.releaseDate || targetMovie.releaseDate, full.y || targetMovie.y);
          if (full.releaseDate) patch.releaseDate = full.releaseDate;
          if (full.imdbId) {
            patch.imdbId = full.imdbId;
            if (!fullUnreleased) {
              if (full.imdbRating) {
                patch.imdbRating = full.imdbRating;
                if (full.imdbVotes) patch.imdbVotes = full.imdbVotes;
                if (full.r) patch.r = full.r;
              }
              if (!hasFreshLiveImdb(full.imdbId)) {
                resolveImdbRating(full.imdbId, full.releaseDate || targetMovie.releaseDate, full.y || targetMovie.y);
              }
            }
          }
          if (full.trailerUrl) {
            patch.trailerUrl = full.trailerUrl;
            const fullTid = getYouTubeVideoId(full);
            if (fullTid) {
              resolvedTrailerId = fullTid;
              patch.trailerYoutubeId = fullTid;
              setDynamicTrailerId(fullTid);
            }
          }
          if (full.tagline && full.tagline !== targetMovie.tagline) patch.tagline = full.tagline;
          if (full.blurb && full.blurb.length > (targetMovie.blurb?.length || 0)) patch.blurb = full.blurb;
          if (full.reviews?.length) patch.reviews = full.reviews;

          if (Object.keys(patch).length > 0) {
            mergePatch(patch);
            broadcastMovieMetadataUpdate({
              id: movieId,
              tmdbId: full.tmdbId ?? safeNumericTmdbId,
              ...patch,
              r: patch.imdbRating ? patch.r : undefined
            });
          }
        }

        // Only hit /api/trailer fallback when TMDB movie details didn't yield a trailer
        if (!resolvedTrailerId && !isCancelled) {
          fetchTrailerVideoId({
            title: movieTitle,
            year: movieYear,
            tmdbId: full?.tmdbId ?? safeNumericTmdbId,
            imdbId: full?.imdbId || initialImdbId || undefined
          }).then((videoId) => {
            if (!isCancelled && videoId) {
              setDynamicTrailerId((prev) => prev || videoId);
              mergePatch({
                trailerYoutubeId: videoId,
                trailerUrl: `https://www.youtube.com/watch?v=${videoId}`
              });
            }
          });
        }
      })
      .catch((err) => {
        console.warn('[MovieModal] TMDB detail enrichment failed:', err);
      });

    return () => {
      isCancelled = true;
    };
  }, [modalKey, movieId, movieTmdbId, movieTitle, movieYear, movieImdbId]);

  const resolveAndPlayTrailer = (target: Movie) => {
    setYtVideoRestricted(false);
    setFailedPlatforms([]);
    setTrailerEnded(false);
    setReplayNonce(0);
    const existingId = dynamicTrailerId || getYouTubeVideoId(target);
    if (existingId) {
      setActivePlayingTrailerId(existingId);
      setTrailerOpen(true);
      return;
    }

    setTrailerOpen(true);
    setIsResolvingTrailer(true);
    const isSyntheticImdb = Boolean(
      target.imdbId &&
      !target.tmdbId &&
      target.id === parseInt(String(target.imdbId).replace(/\D/g, ''), 10)
    );
    fetchTrailerVideoId({
      title: target.t,
      year: target.y,
      tmdbId: target.tmdbId ?? (!isSyntheticImdb ? target.id : undefined),
      imdbId: target.imdbId
    })
      .then((videoId) => {
        if (videoId) {
          setDynamicTrailerId((prev) => prev || videoId);
          setActivePlayingTrailerId((prev) => prev || videoId);
          setResolvedState((prev) => {
            const base = prev && prev.key === modalKey ? prev.patch : {};
            return {
              key: modalKey,
              patch: {
                ...base,
                trailerYoutubeId: videoId,
                trailerUrl: `https://www.youtube.com/watch?v=${videoId}`
              }
            };
          });
        }
      })
      .catch((err) => {
        console.warn('[MovieModal] Trailer fallback lookup failed:', err);
      })
      .finally(() => {
        setIsResolvingTrailer(false);
      });
  };

  const handleOpenTrailer = (e?: React.MouseEvent | React.KeyboardEvent) => {
    if (e) e.stopPropagation();
    if (!displayMovie) return;
    recordTaste(displayMovie);

    if (displayMovie.isAdult) {
      setShowAgeGate(true);
      return;
    }

    resolveAndPlayTrailer(displayMovie);
  };

  const modalCardFocusRef = useRef<HTMLDivElement>(null);
  const isMovieTrapPaused = isActorModalOpen;
  useDialogFocusTrap(modalCardFocusRef, Boolean(movie), { paused: isMovieTrapPaused });

  useEffect(() => {
    if (!movie) return;
    lockBodyScroll();
    return () => {
      unlockBodyScroll();
    };
  }, [movie]);

  // Handle ESC key to close age gate, trailer, or modal (unless ActorModal is above it)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (document.getElementById('actorBackdrop')) return;
      if (showAgeGate) {
        setShowAgeGate(false);
      } else if (trailerOpen) {
        setTrailerOpen(false);
        setActivePlayingTrailerId(null);
      } else if (movie) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showAgeGate, trailerOpen, movie, onClose]);

  const currentPlayingYtId = activePlayingTrailerId || dynamicTrailerId || fallbackSources.videoId || (displayMovie ? getYouTubeVideoId(displayMovie) : null);
  const failedPlatformSet = useMemo(() => new Set<TrailerPlatform>(failedPlatforms), [failedPlatforms]);
  const autoPlatform: TrailerPlatform = pickAutoTrailerPlatform({
    youtubeId: currentPlayingYtId,
    vimeoId: fallbackSources.vimeoId,
    dailymotionId: fallbackSources.dailymotionId,
    videoRestricted: ytVideoRestricted,
    failedPlatforms: failedPlatformSet,
  });

  // Fetch alternative playable sources (Vimeo / Dailymotion) automatically whenever YouTube is blocked, unavailable, or restricted
  useEffect(() => {
    if (!trailerOpen || !displayMovie || fallbackQueried || isLoadingFallback) return;
    const needsFallback =
      autoPlatform === 'imdb' ||
      isYouTubeNetworkBlocked() ||
      ytVideoRestricted ||
      (!currentPlayingYtId && !isResolvingTrailer);
    if (!needsFallback) return;

    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) setIsLoadingFallback(true);
    });
    fetchTrailerFallbackSources({
      title: displayMovie.t,
      year: displayMovie.y,
      tmdbId: displayMovie.tmdbId ?? (typeof displayMovie.id === 'number' ? displayMovie.id : undefined),
      imdbId: displayMovie.imdbId || (/^tt\d{5,12}$/.test(String(displayMovie.id)) ? String(displayMovie.id) : undefined),
    }).then((sources) => {
      if (cancelled) return;
      setFallbackSources(sources);
      setFallbackQueried(true);
      setIsLoadingFallback(false);
    });
    return () => { cancelled = true; };
  }, [trailerOpen, displayMovie, autoPlatform, ytVideoRestricted, currentPlayingYtId, isResolvingTrailer, fallbackQueried, isLoadingFallback]);

  // Silent network probe + iframe handshake watchdog: automatically advances YouTube -> YouTube-nocookie -> Vimeo -> Dailymotion
  useEffect(() => {
    if (!trailerOpen || !currentPlayingYtId) return;
    if (autoPlatform !== 'youtube' && autoPlatform !== 'youtube-nocookie') return;

    const isNoCookie = autoPlatform === 'youtube-nocookie';
    let cancelled = false;
    let connected = false;

    const failCurrentPlatform = (blockAllYouTube: boolean) => {
      if (cancelled || connected) return;
      connected = true;
      if (blockAllYouTube) {
        markYouTubeNetworkBlocked();
        setFailedPlatforms((prev) => Array.from(new Set([...prev, 'youtube', 'youtube-nocookie'])));
      } else {
        markPlatformBlocked(autoPlatform);
        setFailedPlatforms((prev) => (prev.includes(autoPlatform) ? prev : [...prev, autoPlatform]));
      }
    };

    if (autoPlatform === 'youtube') {
      probeYouTubeReachable(currentPlayingYtId, 1800).then((ok) => {
        if (!ok) failCurrentPlatform(true);
      });
    }

    const nudge1 = window.setTimeout(() => sendYouTubeListeningHandshake(ytIframeRef.current, isNoCookie), 500);
    const nudge2 = window.setTimeout(() => sendYouTubeListeningHandshake(ytIframeRef.current, isNoCookie), 1300);
    const failTimer = window.setTimeout(() => failCurrentPlatform(false), 3500);

    const handleYouTubeMessage = (event: MessageEvent) => {
      if (!isYouTubeEmbedOrigin(event.origin)) return;
      const status = parseYouTubePostMessage(event.data);
      if (status === 'error') {
        connected = true;
        window.clearTimeout(failTimer);
        setYtVideoRestricted(true);
        return;
      }
      if (status === 'connected') {
        connected = true;
        window.clearTimeout(failTimer);
        markPlatformReachable(autoPlatform);
      }
    };
    window.addEventListener('message', handleYouTubeMessage);
    return () => {
      cancelled = true;
      window.clearTimeout(nudge1);
      window.clearTimeout(nudge2);
      window.clearTimeout(failTimer);
      window.removeEventListener('message', handleYouTubeMessage);
    };
  }, [trailerOpen, autoPlatform, currentPlayingYtId]);

  // Listen for trailer playback completion across YouTube, Vimeo, and Dailymotion so the player finishes cleanly at 100%
  useEffect(() => {
    if (!trailerOpen) {
      queueMicrotask(() => setTrailerEnded(false));
      return;
    }
    queueMicrotask(() => setTrailerEnded(false));

    const t1 = window.setTimeout(() => sendPlayerEndListenerHandshake(ytIframeRef.current, autoPlatform), 600);
    const t2 = window.setTimeout(() => sendPlayerEndListenerHandshake(ytIframeRef.current, autoPlatform), 1600);
    const t3 = window.setTimeout(() => sendPlayerEndListenerHandshake(ytIframeRef.current, autoPlatform), 3200);

    const handlePlaybackState = (event: MessageEvent) => {
      const state = parseTrailerEndMessage(event.origin, event.data);
      if (state === 'ended') {
        setTrailerEnded(true);
      } else if (state === 'playing') {
        setTrailerEnded(false);
      }
    };
    window.addEventListener('message', handlePlaybackState);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
      window.removeEventListener('message', handlePlaybackState);
    };
  }, [trailerOpen, autoPlatform, currentPlayingYtId, replayNonce]);

  if (!displayMovie) return null;

  const activeMovie = displayMovie;
  const isSaved = watchlist.has(activeMovie.id);
  const videoId = dynamicTrailerId || getYouTubeVideoId(activeMovie);
  const playingVideoId = activePlayingTrailerId || videoId;
  const imdbTrailerUrl = buildImdbTrailerUrl(activeMovie.t, activeMovie.y, activeMovie.imdbId);
  const resolvedYtId = playingVideoId || fallbackSources.videoId;
  const activeEmbedSrc =
    autoPlatform === 'youtube' && resolvedYtId
      ? buildYouTubeEmbedUrl(resolvedYtId, false)
      : autoPlatform === 'youtube-nocookie' && resolvedYtId
        ? buildYouTubeEmbedUrl(resolvedYtId, true)
        : autoPlatform === 'vimeo' && fallbackSources.vimeoId
          ? buildVimeoEmbedUrl(fallbackSources.vimeoId)
          : autoPlatform === 'dailymotion' && fallbackSources.dailymotionId
            ? buildDailymotionEmbedUrl(fallbackSources.dailymotionId)
            : '';
  const directYouTubeUrl = (playingVideoId || videoId)
    ? `https://www.youtube.com/watch?v=${playingVideoId || videoId}`
    : `https://www.youtube.com/results?search_query=${encodeURIComponent(`${activeMovie.t} ${activeMovie.y || ''} official trailer`.trim())}`;

  return createPortal(
    <>
      <div id="modalBackdrop" className="open" onClick={onClose} onWheel={e => e.stopPropagation()}>
        <div style={{ position: 'relative', display: 'flex', borderRadius: '16px' }}>
          
          <div id="modalCard" ref={modalCardFocusRef} onClick={e => e.stopPropagation()} onWheel={e => e.stopPropagation()}>
            <div
            id="modalPoster"
            className={`motif-${activeMovie.motif}`}
            style={activeMovie.img ? { backgroundImage: `url("${encodeURI(activeMovie.img).replace(/"/g, '%22')}")`, backgroundSize: 'cover', backgroundPosition: 'center' } : {}}
            onClick={handleOpenTrailer}
            title="Click to play trailer"
          >
            <div className="vignette" />

            <button
              type="button"
              className="poster-play-center-btn"
              onClick={handleOpenTrailer}
              aria-label="Play Trailer"
            >
              <div className="play-circle-icon">
                <span className="play-triangle">▶</span>
              </div>
              <span className="play-btn-text">PLAY TRAILER</span>
            </button>
          </div>

          <div id="modalBody">
            <div className="modal-top-actions">
              <button
                type="button"
                className={`modal-top-watchlist-btn ${isSaved ? 'saved' : ''}`}
                onClick={() => toggleWatch(activeMovie.id)}
                aria-label={isSaved ? "Remove from watchlist" : "Add to watchlist"}
                title={isSaved ? "Remove from watchlist" : "Add to watchlist"}
              >
                <BookmarkIcon saved={isSaved} size={18} />
              </button>
              <button 
                id="modalClose"
                onClick={onClose}
                aria-label="Close dialog"
              />
            </div>

            <div id="modalTagline">{activeMovie.tagline}</div>
            <h2 id="modalTitle">
              {activeMovie.t}
            </h2>

            <div className="modal-tabs">
              <button
                type="button"
                className={activeTab === 'overview' ? 'active' : ''}
                onClick={() => setActiveTab('overview')}
              >
                Overview
              </button>
              <button
                type="button"
                className={activeTab === 'trailer' ? 'active' : ''}
                onClick={() => {
                  setActiveTab('trailer');
                  handleOpenTrailer();
                }}
              >
                ▶ Trailer
              </button>
              <button
                type="button"
                className={activeTab === 'reviews' ? 'active' : ''}
                onClick={() => setActiveTab('reviews')}
              >
                Reviews
              </button>
            </div>

            <div ref={contentRef} className="modal-content custom-scrollbar" onWheel={e => e.stopPropagation()}>
              {activeTab === 'overview' && (
                <div className="tab-pane overview-pane">
                  <div id="modalMeta">
                    {activeMovie.y > 0 && <span className="meta-year">{activeMovie.y}</span>}
                    {activeMovie.g && <span className="meta-genre">{activeMovie.g}</span>}
                    {activeMovie.runtime > 0 && <span className="meta-runtime">{activeMovie.runtime} min</span>}
                    {activeMovie.dir && activeMovie.dir !== 'Unknown' && activeMovie.dir !== 'Director' && (
                      <span className="meta-dir">Dir. {activeMovie.dir}</span>
                    )}
                    {(() => {
                      const imdbUrl = getImdbUrl(activeMovie.imdbId, activeMovie.t, activeMovie.y);
                      const unreleased = isMovieUnreleased(activeMovie.releaseDate, activeMovie.y);
                      const displayImdb = unreleased ? '' : formatDisplayRating(activeMovie.imdbRating);
                      if (displayImdb) {
                        return (
                          <span className="meta-rating" style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                            <a
                              href={imdbUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={(e) => e.stopPropagation()}
                              className="imdb-link-badge"
                              title={`View ${activeMovie.t} on IMDb`}
                              aria-label={`View ${activeMovie.t} on IMDb`}
                            >
                              IMDb
                            </a>
                            ★ {displayImdb}/10
                            {activeMovie.imdbVotes && <span style={{ color: '#888', fontSize: '0.75rem' }}>({activeMovie.imdbVotes})</span>}
                          </span>
                        );
                      }
                      return (
                        <span className="meta-rating" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', color: '#888' }}>
                          <a
                            href={imdbUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="imdb-link-badge"
                            title={`View ${activeMovie.t} on IMDb`}
                            aria-label={`View ${activeMovie.t} on IMDb`}
                          >
                            IMDb
                          </a>
                          <span>{unreleased ? 'Coming Soon' : 'Unrated'}</span>
                        </span>
                      );
                    })()}
                  </div>
                  <p id="modalBlurb">{activeMovie.blurb || 'No synopsis available for this title.'}</p>
                  
                  {/* Direct Streaming Providers or Theater Ticket Booking */}
                  {(() => {
                    const rawProviders = activeMovie.watchProviders || [];
                    const providers = rawProviders.filter((p) => p?.name && ALLOWED_IN_OTT_RE.test(p.name));
                    const { inTheaters, isUpcoming } = isMovieInTheatricalWindow(activeMovie);
                    const hasOtt = !inTheaters && providers.length > 0;
                    const activeResolvedTickets =
                      resolvedTicketLinks && resolvedTicketLinks.key === ticketLookupKey
                        ? resolvedTicketLinks.platforms
                        : null;
                    const bookingPlatforms = (activeResolvedTickets || []).filter((p) => p.direct);
                    const hasOpenBookings = bookingPlatforms.length > 0;
                    const activeCityLabel =
                      TICKET_CITIES.find((c) => c.id === ticketCity)?.label || 'Bengaluru';
                    const justWatchSearchUrl = `https://www.justwatch.com/in/search?q=${encodeURIComponent(activeMovie.t.trim())}`;

                    return (
                      <div className="modal-watch-quick-bar" style={{ marginTop: '30px' }}>
                        <div className="watch-quick-header">
                          <div className="watch-quick-title">
                            <span className="verified-shield">{hasOtt ? '✓' : (inTheaters ? '🎟' : '🔍')}</span>
                            <span>
                              {hasOtt
                                ? 'Stream on Apps'
                                : inTheaters
                                  ? (hasOpenBookings
                                    ? (isUpcoming ? 'Advance Bookings Open — Book Tickets' : 'In Theaters — Book Tickets')
                                    : (isUpcoming ? 'Upcoming in Theaters' : 'In Theaters'))
                                  : 'Find Where to Watch'}
                            </span>
                          </div>
                          {!hasOtt && inTheaters && (
                            <select
                              className="ticket-city-select"
                              aria-label="Select city for movie tickets"
                              value={ticketCity}
                              onChange={(e) => {
                                const nextCity = e.target.value;
                                setTicketCity(nextCity);
                                saveTicketCity(nextCity);
                              }}
                              onClick={(e) => e.stopPropagation()}
                            >
                              {TICKET_CITIES.map((cityOption) => (
                                <option key={cityOption.id} value={cityOption.id}>
                                  {cityOption.label}
                                </option>
                              ))}
                            </select>
                          )}
                        </div>
                        <div className="watch-quick-providers">
                          {hasOtt ? (
                            providers.map((provider, i) => (
                              <a
                                key={i}
                                href={getDirectOttUrl(provider.name, activeMovie.t, provider.url || activeMovie.watchUrl)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="quick-provider-pill"
                                title={`Watch ${activeMovie.t} on ${provider.name}`}
                                onClick={e => e.stopPropagation()}
                              >
                                {provider.logo ? (
                                  <img src={provider.logo} alt={provider.name} className="quick-provider-logo" />
                                ) : (
                                  <span className="quick-provider-icon">▶</span>
                                )}
                                <span className="quick-provider-name">{provider.name}</span>
                                <span className="quick-provider-arrow">↗</span>
                              </a>
                            ))
                          ) : inTheaters ? (
                            isResolvingTickets ? (
                              <div className="ticket-bookings-status is-loading" role="status" aria-live="polite">
                                Checking ticket bookings in {activeCityLabel}…
                              </div>
                            ) : hasOpenBookings ? (
                              bookingPlatforms.map((platform) => (
                                <a
                                  key={platform.id}
                                  href={platform.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="quick-provider-pill is-direct"
                                  title={`Book ${activeMovie.t} tickets in ${activeCityLabel} directly on ${platform.name}`}
                                  onClick={e => e.stopPropagation()}
                                >
                                  <span className="quick-provider-icon" aria-hidden="true" style={{ fontSize: '0.7rem', fontWeight: 700, letterSpacing: '0.04em' }}>
                                    {platform.badge}
                                  </span>
                                  <span className="quick-provider-name">{platform.name}</span>
                                  <span className="quick-provider-arrow" aria-hidden="true">↗</span>
                                </a>
                              ))
                            ) : (
                              <div className="ticket-bookings-status is-closed" role="status">
                                Bookings are not opened yet
                              </div>
                            )
                          ) : (
                            <a
                              href={justWatchSearchUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="quick-provider-pill"
                              title={`Search streaming options for ${activeMovie.t} on JustWatch`}
                              onClick={e => e.stopPropagation()}
                            >
                              <span className="quick-provider-icon" style={{ fontSize: '0.7rem', fontWeight: 700, letterSpacing: '0.04em' }}>
                                JW
                              </span>
                              <span className="quick-provider-name">Search on JustWatch</span>
                              <span className="quick-provider-arrow">↗</span>
                            </a>
                          )}
                        </div>
                      </div>
                    );
                  })()}

                  {((activeMovie.castMembers && activeMovie.castMembers.length > 0) || activeMovie.cast) && (
                    <div className="modal-cast-section">
                      <div className="cast-header-row">
                        <div className="cast-label">
                          <span>★</span>
                          <span>Starring Cast</span>
                        </div>
                        <div className="cast-hint">Click actor to view their movies ↗</div>
                      </div>
                      <div className="cast-cards-grid">
                        {activeMovie.castMembers && activeMovie.castMembers.length > 0 ? (
                          activeMovie.castMembers.map((member, idx) => (
                            <button
                              type="button"
                              key={member.id || idx}
                              className="cast-card"
                              onClick={() => onSelectActor?.(member)}
                              title={`Click to view all movies ${member.name} acted in`}
                            >
                              <div className="cast-avatar">
                                {member.photo ? (
                                  <img
                                    src={member.photo}
                                    alt={member.name}
                                    loading="lazy"
                                    onError={(e) => {
                                      (e.target as HTMLImageElement).style.display = 'none';
                                    }}
                                  />
                                ) : (
                                  <div className="cast-avatar-letter">
                                    {member.name.charAt(0)}
                                  </div>
                                )}
                              </div>
                              <div className="cast-card-info">
                                <div className="cast-card-name">
                                  <span>{member.name}</span>
                                  <span className="cast-card-arrow">↗</span>
                                </div>
                                {member.character && (
                                  <div className="cast-card-character">
                                    as {member.character}
                                  </div>
                                )}
                              </div>
                            </button>
                          ))
                        ) : activeMovie.cast ? (
                          activeMovie.cast.split(',').map((name, idx) => {
                            const trimmedName = name.trim();
                            const castObj: CastMember = { name: trimmedName };
                            return (
                              <button
                                type="button"
                                key={idx}
                                className="cast-card"
                                onClick={() => onSelectActor?.(castObj)}
                                title={`Click to view all movies ${trimmedName} acted in`}
                              >
                                <div className="cast-avatar">
                                  <div className="cast-avatar-letter">
                                    {trimmedName.charAt(0)}
                                  </div>
                                </div>
                                <div className="cast-card-info">
                                  <div className="cast-card-name">
                                    <span>{trimmedName}</span>
                                    <span className="cast-card-arrow">↗</span>
                                  </div>
                                  <div className="cast-card-character">
                                    View filmography
                                  </div>
                                </div>
                              </button>
                            );
                          })
                        ) : null}
                      </div>
                      <div className="modal-pane-end-spacer" style={{ height: '42px', width: '100%', flexShrink: 0 }} />
                    </div>
                  )}
                </div>
              )}


              {activeTab === 'trailer' && (
                <div className="tab-pane trailer-pane">
                  <div
                    className="trailer-thumb"
                    onClick={handleOpenTrailer}
                    role="button"
                    tabIndex={0}
                    onKeyDown={e => e.key === 'Enter' && handleOpenTrailer(e)}
                  >
                    <img
                      src={videoId 
                        ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`
                        : activeMovie.img || ''}
                      alt={`${activeMovie.t} trailer`}
                      loading="lazy"
                    />
                    <div className="trailer-thumb-overlay">
                      <div className="play-circle-icon">
                        <span className="play-triangle">▶</span>
                      </div>
                      <div className="thumb-caption">
                        <strong>PLAY FULL TRAILER</strong>
                        <span>Click to watch in cinematic theater mode</span>
                      </div>
                    </div>
                  </div>
                  <div className="trailer-external-bar">
                    <span>Official Cinema Trailer</span>
                    <a
                      href={directYouTubeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="trailer-ext-link yt-badge-btn"
                      onClick={e => e.stopPropagation()}
                      title="Watch on YouTube"
                      aria-label="Watch on YouTube"
                    >
                      <svg viewBox="0 0 28 20" width="28" height="20" fill="none" xmlns="http://www.w3.org/2000/svg" className="yt-icon-logo">
                        <path d="M27.4 3.08a3.5 3.5 0 0 0-2.46-2.48C22.77 0 14 0 14 0S5.23 0 3.06.6A3.5 3.5 0 0 0 .6 3.08 36.8 36.8 0 0 0 0 10a36.8 36.8 0 0 0 .6 6.92 3.5 3.5 0 0 0 2.46 2.48c2.17.6 10.94.6 10.94.6s8.77 0 10.94-.6a3.5 3.5 0 0 0 2.46-2.48 36.8 36.8 0 0 0 .6-6.92 36.8 36.8 0 0 0-.6-6.92z" fill="#FF0000"/>
                        <path d="M11.2 14.28L18.48 10 11.2 5.72v8.56z" fill="#FFFFFF"/>
                      </svg>
                    </a>
                  </div>
                </div>
              )}

              {activeTab === 'reviews' && (
                <div className="tab-pane reviews-pane">
                  {activeMovie.reviews && activeMovie.reviews.length > 0 ? (
                    <div className="reviews-list">
                      {activeMovie.reviews.map((review: Review, i: number) => (
                        <div key={i} className="review-card">
                          <div className="review-header">
                            <span className="review-author">{review.author}</span>
                            {typeof review.rating === 'number' && review.rating > 0 && (
                              <span className="review-rating">
                                {'★'.repeat(Math.min(5, Math.max(1, Math.round(review.rating))))}
                                {'☆'.repeat(Math.max(0, 5 - Math.min(5, Math.max(1, Math.round(review.rating)))))}
                              </span>
                            )}
                          </div>
                          <p className="review-text">"{review.text}"</p>
                        </div>
                      ))}
                      <div className="modal-pane-end-spacer" style={{ height: '36px', width: '100%', flexShrink: 0 }} />
                    </div>
                  ) : (
                    <div className="no-reviews">
                      No reviews yet. Be the first to rate!
                    </div>
                  )}
                </div>
              )}
            </div>
            </div>
          </div>
        </div>
      </div>

      {trailerOpen && (
        <div 
          className="trailer-lightbox" 
          onClick={() => {
            setTrailerOpen(false);
            setActivePlayingTrailerId(null);
          }}
          onWheel={e => e.stopPropagation()}
        >
          <div className="trailer-lightbox-inner" onClick={e => e.stopPropagation()} onWheel={e => e.stopPropagation()}>
            <div className="trailer-lightbox-header">
              <div className="trailer-lightbox-title">
                <span className="trailer-lightbox-label">Trailer</span>
                <span className="trailer-lightbox-name">{activeMovie.t} ({activeMovie.y})</span>
              </div>
              <div className="trailer-lightbox-actions">
                <button 
                  className="trailer-lightbox-close"
                  onClick={() => {
                    setTrailerOpen(false);
                    setActivePlayingTrailerId(null);
                  }}
                  aria-label="Close trailer"
                />
              </div>
            </div>

            <div className="trailer-lightbox-video" style={{ position: 'relative' }}>
              {(isResolvingTrailer || isLoadingFallback) && !activeEmbedSrc ? (
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100%', gap: '14px', color: '#f1f5f9' }}>
                  <div className="reel-spin" style={{ width: '32px', height: '32px', borderWidth: '3px' }} />
                  <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.85rem', letterSpacing: '0.05em' }}>
                    Loading Official Trailer...
                  </span>
                </div>
              ) : activeEmbedSrc ? (
                <>
                  <iframe
                    ref={ytIframeRef}
                    key={autoPlatform + ':' + activeEmbedSrc + ':' + replayNonce}
                    src={activeEmbedSrc}
                    title={activeMovie.t + ' Official Trailer'}
                    referrerPolicy="strict-origin-when-cross-origin"
                    sandbox="allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox"
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
                    allowFullScreen
                    loading="eager"
                    onLoad={(e) => {
                      sendPlayerEndListenerHandshake(e.currentTarget, autoPlatform);
                    }}
                    onError={() => {
                      markPlatformBlocked(autoPlatform);
                      setFailedPlatforms((prev) => (prev.includes(autoPlatform) ? prev : [...prev, autoPlatform]));
                    }}
                  />
                  {trailerEnded && (
                    <div
                      style={{
                        position: 'absolute',
                        inset: 0,
                        zIndex: 10,
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '16px',
                        padding: '24px',
                        textAlign: 'center',
                        background: 'rgba(6, 7, 10, 0.94)',
                        backdropFilter: 'blur(8px)',
                      }}
                    >
                      <span
                        style={{
                          fontFamily: 'var(--font-mono)',
                          fontSize: '0.72rem',
                          letterSpacing: '0.16em',
                          color: 'rgba(255,255,255,0.6)',
                          textTransform: 'uppercase',
                        }}
                      >
                        TRAILER COMPLETE
                      </span>
                      <div
                        style={{
                          fontSize: '1.35rem',
                          fontWeight: 700,
                          color: '#fff',
                          maxWidth: '34ch',
                          letterSpacing: '0.02em',
                        }}
                      >
                        {activeMovie.t}
                      </div>
                      <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', justifyContent: 'center', marginTop: '4px' }}>
                        <button
                          type="button"
                          onClick={() => {
                            setTrailerEnded(false);
                            setReplayNonce((n) => n + 1);
                          }}
                          style={{
                            padding: '10px 22px',
                            background: '#ff2e54',
                            color: '#fff',
                            border: 'none',
                            borderRadius: '8px',
                            fontWeight: 700,
                            fontSize: '0.9rem',
                            cursor: 'pointer',
                          }}
                        >
                          ↺ Replay Trailer
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setTrailerEnded(false);
                            setTrailerOpen(false);
                            setActivePlayingTrailerId(null);
                          }}
                          style={{
                            padding: '10px 20px',
                            background: 'rgba(255,255,255,0.08)',
                            color: '#fff',
                            border: '1px solid rgba(255,255,255,0.2)',
                            borderRadius: '8px',
                            fontWeight: 600,
                            fontSize: '0.9rem',
                            cursor: 'pointer',
                          }}
                        >
                          Close
                        </button>
                      </div>
                      <div
                        aria-hidden="true"
                        style={{
                          position: 'absolute',
                          left: 0,
                          right: 0,
                          bottom: 0,
                          height: '4px',
                          background: 'rgba(255,255,255,0.16)',
                        }}
                      >
                        <div style={{ width: '100%', height: '100%', background: '#ff2e54' }} />
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100%', gap: '16px', textAlign: 'center', padding: '24px', background: 'radial-gradient(circle at center, rgba(245,197,24,0.10), rgba(8,8,10,0.96))' }}>
                  <span style={{ background: '#f5c518', color: '#000', fontWeight: 800, fontSize: '0.78rem', padding: '4px 10px', borderRadius: '4px', letterSpacing: '0.06em' }}>
                    IMDb OFFICIAL TRAILERS
                  </span>
                  <p style={{ color: '#e2e8f0', fontSize: '0.96rem', margin: 0, maxWidth: '42ch' }}>
                    Embedded video playback is restricted on this network. Continue directly to the official trailer on IMDb.
                  </p>
                  <a
                    href={imdbTrailerUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ padding: '11px 24px', background: '#f5c518', color: '#000', borderRadius: '8px', fontWeight: 800, textDecoration: 'none' }}
                  >
                    Play Official Trailer on IMDb ↗
                  </a>
                </div>
              )}
            </div>

            <div className="trailer-lightbox-footer" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
              <span>Press <kbd>ESC</kbd> or click outside to exit trailer</span>
            </div>
          </div>
        </div>
      )}

      {showAgeGate && (
        <div 
          className="trailer-lightbox age-gate-lightbox" 
          onClick={() => setShowAgeGate(false)}
          style={{ zIndex: 100000 }}
        >
          <div className="trailer-lightbox-inner" style={{ maxWidth: '500px', height: 'auto', padding: '40px', textAlign: 'center', background: '#0a0a0a', border: '1px solid #333' }} onClick={e => e.stopPropagation()}>
            <h2 style={{ fontSize: '2rem', color: '#ff2e54', marginBottom: '16px', fontFamily: '"Bebas Neue", sans-serif', letterSpacing: '2px' }}>RESTRICTED CONTENT</h2>
            <p style={{ fontSize: '1.1rem', marginBottom: '32px', color: '#ccc', lineHeight: '1.5' }}>
              This trailer contains mature and graphic content. It requires age verification to view. Are you 18 years of age or older?
            </p>
            <div style={{ display: 'flex', gap: '16px', justifyContent: 'center' }}>
              <button
                type="button"
                style={{ flex: 1, padding: '12px 24px', background: '#ff2e54', color: 'white', border: 'none', borderRadius: '8px', cursor: 'pointer', fontSize: '1.1rem', fontWeight: 'bold' }}
                onClick={() => {
                  setShowAgeGate(false);
                  resolveAndPlayTrailer(activeMovie);
                }}
              >
                Yes, I am 18+
              </button>
              <button
                type="button"
                style={{ flex: 1, padding: '12px 24px', background: 'transparent', color: '#aaa', border: '1px solid rgba(255,255,255,0.2)', borderRadius: '8px', cursor: 'pointer', fontSize: '1.1rem' }}
                onClick={() => setShowAgeGate(false)}
              >
                No, I am under 18
              </button>
            </div>
          </div>
        </div>
      )}
    </>,
    document.body
  );
};

export default MovieModal;

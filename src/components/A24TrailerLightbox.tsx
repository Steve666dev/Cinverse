import React, { useEffect, useRef, useCallback } from 'react';
import gsap from 'gsap';
import './A24TrailerLightbox.css';
import type { A24Film } from '../data/a24Films';
import { fetchTrailerVideoId, fetchTrailerFallbackSources, type TrailerFallbackSources } from '../data/api';
import { lockBodyScroll, unlockBodyScroll } from '../utils/scrollLock';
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
  parseYouTubePostMessage,
  pickAutoTrailerPlatform,
  probeYouTubeReachable,
  sendYouTubeListeningHandshake,
  type TrailerPlatform,
} from '../utils/trailerNetwork';

interface A24TrailerLightboxProps {
  film: A24Film | null;
  isOpen: boolean;
  onClose: () => void;
}

// Cleanly extracts pure 11-character YouTube video ID directly from API data
const extractYoutubeId = (raw?: string): string => {
  if (!raw) return '';
  const clean = String(raw).trim();
  const match = clean.match(/(?:embed\/|v=|vi\/|youtu\.be\/|\/v\/|^|\/)([a-zA-Z0-9_-]{11})(?:[?&#]|$)/);
  const extractedId = match?.[1] || (/^[a-zA-Z0-9_-]{11}$/.test(clean) ? clean : '');
  return extractedId || '';
};

export const A24TrailerLightbox: React.FC<A24TrailerLightboxProps> = ({ film, isOpen, onClose }) => {
  const backdropRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const isClosingRef = useRef(false);
  const ytIframeRef = useRef<HTMLIFrameElement>(null);
  const [resolvedFor, setResolvedFor] = React.useState<{ key: string; videoId: string | null }>({ key: '', videoId: null });
  const [fallbackFor, setFallbackFor] = React.useState<{ key: string; sources: TrailerFallbackSources; queried: boolean }>({
    key: '',
    sources: { videoId: null, vimeoId: null, dailymotionId: null },
    queried: false,
  });
  const [isLoadingFallback, setIsLoadingFallback] = React.useState<boolean>(false);
  const [ytVideoRestricted, setYtVideoRestricted] = React.useState<boolean>(false);
  const [failedPlatforms, setFailedPlatforms] = React.useState<TrailerPlatform[]>([]);

  const filmKey = film ? `${film.id}:${film.trailerYoutubeId || film.trailerUrl || ''}` : '';
  const directId = film ? extractYoutubeId(film.trailerYoutubeId || film.trailerUrl) : '';
  const dynamicVideoId = isOpen && film && !directId && resolvedFor.key === filmKey ? resolvedFor.videoId : null;
  const activePlayingId = isOpen && film ? (directId || dynamicVideoId) : null;
  const isLoadingDynamic = Boolean(isOpen && film && !directId && resolvedFor.key !== filmKey);

  const handleClose = useCallback(() => {
    if (isClosingRef.current) return;
    isClosingRef.current = true;
    if (!backdropRef.current || !cardRef.current) {
      onClose();
      return;
    }

    gsap.killTweensOf([cardRef.current, backdropRef.current]);
    gsap.to(cardRef.current, {
      opacity: 0,
      scale: 0.95,
      y: 10,
      duration: 0.2,
      ease: 'power2.in'
    });
    gsap.to(backdropRef.current, {
      opacity: 0,
      duration: 0.22,
      ease: 'power2.in',
      onComplete: onClose
    });
  }, [onClose]);

  // Fetch trailer dynamically only when missing on opened film (uses shared cache & safe tmdbId/imdbId)
  useEffect(() => {
    if (!isOpen || !film || directId) return;
    let isCancelled = false;
    const rawId = String(film.id || '').trim();
    const numericTmdb = film.tmdbId ?? (/^\d{1,10}$/.test(rawId) ? rawId : undefined);
    const cleanImdb = film.imdbId || (/^tt\d{5,12}$/.test(rawId) ? rawId : undefined);
    fetchTrailerVideoId({
      title: film.title,
      year: film.year,
      tmdbId: numericTmdb,
      imdbId: cleanImdb
    }).then((videoId) => {
      if (!isCancelled) {
        setResolvedFor({ key: filmKey, videoId: videoId || null });
      }
    }).catch(() => {
      if (!isCancelled) {
        setResolvedFor({ key: filmKey, videoId: null });
      }
    });
    return () => {
      isCancelled = true;
    };
  }, [isOpen, film, filmKey, directId]);

  useEffect(() => {
    if (!isOpen) return;

    isClosingRef.current = false;
    lockBodyScroll();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    const backdropEl = backdropRef.current;
    const cardEl = cardRef.current;
    if (backdropEl && cardEl) {
      gsap.fromTo(
        backdropEl,
        { opacity: 0 },
        { opacity: 1, duration: 0.25, ease: 'power2.out' }
      );
      gsap.fromTo(
        cardEl,
        { opacity: 0, scale: 0.95, y: 16 },
        { opacity: 1, scale: 1, y: 0, duration: 0.35, ease: 'power3.out' }
      );
    }

    return () => {
      if (backdropEl) gsap.killTweensOf(backdropEl);
      if (cardEl) gsap.killTweensOf(cardEl);
      unlockBodyScroll();
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, handleClose]);

  const fallbackSources = fallbackFor.key === filmKey
    ? fallbackFor.sources
    : { videoId: null, vimeoId: null, dailymotionId: null };
  const fallbackQueried = fallbackFor.key === filmKey && fallbackFor.queried;
  const resolvedYtId = activePlayingId || fallbackSources.videoId;
  const failedPlatformSet = React.useMemo(() => new Set<TrailerPlatform>(failedPlatforms), [failedPlatforms]);
  const autoPlatform: TrailerPlatform = pickAutoTrailerPlatform({
    youtubeId: resolvedYtId,
    vimeoId: fallbackSources.vimeoId,
    dailymotionId: fallbackSources.dailymotionId,
    videoRestricted: ytVideoRestricted,
    failedPlatforms: failedPlatformSet,
  });

  // Reset per-film restrictions when switching films
  useEffect(() => {
    if (!isOpen || !film || !filmKey) return;
    queueMicrotask(() => {
      setYtVideoRestricted(false);
      setFailedPlatforms([]);
    });
  }, [isOpen, film, filmKey]);

  // Fetch non-YouTube embeddable sources (Vimeo / Dailymotion) automatically whenever YouTube is blocked, unavailable, or restricted
  useEffect(() => {
    if (!isOpen || !film || !filmKey || fallbackQueried || isLoadingFallback) return;
    const needsFallback =
      autoPlatform === 'imdb' ||
      isYouTubeNetworkBlocked() ||
      ytVideoRestricted ||
      (!resolvedYtId && !isLoadingDynamic);
    if (!needsFallback) return;

    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) setIsLoadingFallback(true);
    });
    const cleanImdbId = film.imdbId || (/^tt\d{5,12}$/.test(String(film.id || '').trim()) ? String(film.id).trim() : undefined);
    fetchTrailerFallbackSources({
      title: film.title,
      year: film.year,
      tmdbId: film.tmdbId,
      imdbId: cleanImdbId,
    }).then((sources) => {
      if (cancelled) return;
      setFallbackFor({ key: filmKey, sources, queried: true });
      setIsLoadingFallback(false);
    });
    return () => { cancelled = true; };
  }, [isOpen, film, filmKey, autoPlatform, ytVideoRestricted, resolvedYtId, isLoadingDynamic, fallbackQueried, isLoadingFallback]);

  // Silent network probe + iframe handshake watchdog: YouTube -> YouTube-nocookie -> Vimeo -> Dailymotion
  useEffect(() => {
    if (!isOpen || !film || !resolvedYtId) return;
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
      probeYouTubeReachable(resolvedYtId, 1800).then((ok) => {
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
  }, [isOpen, film, autoPlatform, resolvedYtId]);

  if (!isOpen || !film) return null;

  const cleanImdbId = film.imdbId || (/^tt\d{5,12}$/.test(String(film.id || '').trim()) ? String(film.id).trim() : undefined);
  const imdbTrailerUrl = buildImdbTrailerUrl(film.title, film.year, cleanImdbId);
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

  return (
    <div
      ref={backdropRef}
      className="a24-trailer-modal-backdrop"
      onClick={handleClose}
      onWheel={(e) => e.stopPropagation()}
      role="dialog"
      aria-modal="true"
      aria-label={`${film.title} Official Trailer`}
    >
      {/* Clean, Modern Cinematic Trailer Modal Card */}
      <div
        ref={cardRef}
        className="a24-trailer-modal-card"
        onClick={(e) => e.stopPropagation()}
        onWheel={(e) => e.stopPropagation()}
      >
        <div className="a24-trailer-modal-content">
          {/* Top Header Bar */}
          <div className="a24-trailer-modal-header">
            <div className="a24-trailer-modal-left">
              <span className="a24-trailer-badge">TRAILER</span>
              <span className="a24-trailer-film-title">
                {film.title.toUpperCase()} ({film.year})
              </span>
            </div>

            {film.quote && (
              <div className="a24-trailer-modal-center">
                <span className="a24-trailer-tagline">{film.quote.toUpperCase()}</span>
              </div>
            )}

            <div className="a24-trailer-modal-right">
              <button
                type="button"
                className="a24-trailer-close-btn"
                onClick={handleClose}
                aria-label="Close trailer"
                title="Close trailer (ESC)"
              />
            </div>
          </div>

          {/* 16:9 Video Player Frame with smooth loading backdrop */}
          <div className="a24-trailer-video-frame">
            {(isLoadingDynamic || isLoadingFallback) && !activeEmbedSrc ? (
              <div className="a24-trailer-loader">
                <div className="a24-trailer-spinner" />
                <span className="a24-trailer-loader-text">
                  Loading Official Trailer...
                </span>
              </div>
            ) : activeEmbedSrc ? (
              <iframe
                ref={autoPlatform === 'youtube' || autoPlatform === 'youtube-nocookie' ? ytIframeRef : undefined}
                key={`${autoPlatform}:${activeEmbedSrc}`}
                src={activeEmbedSrc}
                title={`${film.title} Official Trailer`}
                referrerPolicy="strict-origin-when-cross-origin"
                sandbox="allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
                allowFullScreen
                loading="eager"
                onLoad={(e) => {
                  if (autoPlatform === 'youtube' || autoPlatform === 'youtube-nocookie') {
                    sendYouTubeListeningHandshake(e.currentTarget, autoPlatform === 'youtube-nocookie');
                  }
                }}
                onError={() => {
                  markPlatformBlocked(autoPlatform);
                  setFailedPlatforms((prev) => (prev.includes(autoPlatform) ? prev : [...prev, autoPlatform]));
                }}
              />
            ) : (
              <div
                className="a24-trailer-loader"
                style={{
                  flexDirection: 'column',
                  gap: '16px',
                  textAlign: 'center',
                  padding: '24px',
                  background: 'radial-gradient(circle at center, rgba(245,197,24,0.10), rgba(8,8,10,0.96))'
                }}
              >
                <span style={{ background: '#f5c518', color: '#000', fontWeight: 800, fontSize: '0.78rem', padding: '4px 10px', borderRadius: '4px', letterSpacing: '0.06em' }}>
                  IMDb OFFICIAL TRAILERS
                </span>
                <span className="a24-trailer-loader-text" style={{ fontSize: '0.95rem', color: '#e2e8f0', maxWidth: '42ch', textTransform: 'none', letterSpacing: 'normal' }}>
                  Embedded video playback is restricted on this network. Continue directly to the official trailer on IMDb.
                </span>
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

          <div className="a24-trailer-modal-footer">
            <span>Press <kbd>ESC</kbd> or click outside to exit</span>
          </div>
        </div>
      </div>
    </div>
  );
};

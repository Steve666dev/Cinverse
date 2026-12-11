import React, { useEffect, useRef, useCallback } from 'react';
import gsap from 'gsap';
import './A24TrailerLightbox.css';
import type { A24Film } from '../data/a24Films';
import { fetchTrailerVideoId } from '../data/api';
import { lockBodyScroll, unlockBodyScroll } from '../utils/scrollLock';
import {
  buildImdbTrailerUrl,
  buildYouTubeEmbedUrl,
  getPreferredTrailerSource,
  isYouTubeEmbedOrigin,
  isYouTubeNetworkBlocked,
  markYouTubeNetworkBlocked,
  markYouTubeReachable,
  parseYouTubePostMessage,
  probeYouTubeReachable,
  resetYouTubeNetworkStatus,
  sendYouTubeListeningHandshake,
  type TrailerAutoSwitchReason,
  type TrailerSource,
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
  const [trailerSource, setTrailerSource] = React.useState<TrailerSource>(() => getPreferredTrailerSource());
  const [ytEmbedFailed, setYtEmbedFailed] = React.useState<boolean>(false);
  const [autoSwitchReason, setAutoSwitchReason] = React.useState<TrailerAutoSwitchReason>(() =>
    isYouTubeNetworkBlocked() ? 'network' : null
  );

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

  // Reset source preference when opening a film
  useEffect(() => {
    if (!isOpen || !film || !filmKey) return;
    queueMicrotask(() => {
      const preferred = getPreferredTrailerSource();
      setYtEmbedFailed(false);
      setTrailerSource(preferred);
      setAutoSwitchReason(preferred === 'imdb' ? 'network' : null);
    });
  }, [isOpen, film, filmKey]);

  // Automatic YouTube -> IMDb failover on blocked/restricted networks
  useEffect(() => {
    if (!isOpen || !film || trailerSource !== 'youtube' || ytEmbedFailed || !activePlayingId) return;
    let cancelled = false;
    let ytConnected = false;

    const switchToImdbForNetwork = () => {
      if (cancelled || ytConnected) return;
      ytConnected = true;
      markYouTubeNetworkBlocked();
      setAutoSwitchReason('network');
      setTrailerSource('imdb');
    };

    if (isYouTubeNetworkBlocked()) {
      queueMicrotask(switchToImdbForNetwork);
      return () => { cancelled = true; };
    }

    probeYouTubeReachable(activePlayingId, 2400).then((ok) => {
      if (!ok) switchToImdbForNetwork();
    });

    const nudge1 = window.setTimeout(() => sendYouTubeListeningHandshake(ytIframeRef.current), 600);
    const nudge2 = window.setTimeout(() => sendYouTubeListeningHandshake(ytIframeRef.current), 1400);
    const failTimer = window.setTimeout(switchToImdbForNetwork, 4500);

    const handleYouTubeMessage = (event: MessageEvent) => {
      if (!isYouTubeEmbedOrigin(event.origin)) return;
      const status = parseYouTubePostMessage(event.data);
      if (status === 'error') {
        ytConnected = true;
        window.clearTimeout(failTimer);
        setYtEmbedFailed(true);
        setAutoSwitchReason('restricted');
        setTrailerSource('imdb');
        return;
      }
      if (status === 'connected') {
        ytConnected = true;
        window.clearTimeout(failTimer);
        markYouTubeReachable();
        setAutoSwitchReason(null);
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
  }, [isOpen, film, trailerSource, ytEmbedFailed, activePlayingId]);

  if (!isOpen || !film) return null;

  // Real API trailer or YouTube search playback
  const resolvedId = activePlayingId || dynamicVideoId || extractYoutubeId(film.trailerYoutubeId || film.trailerUrl);
  const cleanImdbId = film.imdbId || (/^tt\d{5,12}$/.test(String(film.id || '').trim()) ? String(film.id).trim() : undefined);
  const imdbTrailerUrl = buildImdbTrailerUrl(film.title, film.year, cleanImdbId);
  const effectiveSource: TrailerSource = (!resolvedId || ytEmbedFailed) ? 'imdb' : trailerSource;
  const directYouTubeUrl = resolvedId
    ? `https://www.youtube.com/watch?v=${resolvedId}`
    : `https://www.youtube.com/results?search_query=${encodeURIComponent(`${film.title} ${film.year || ''} official trailer`.trim())}`;

  // Official YouTube embed with JS API handshake enabled for automatic failover
  const embedUrl = resolvedId ? buildYouTubeEmbedUrl(resolvedId) : '';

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
              <div style={{ display: 'inline-flex', gap: '4px', background: 'rgba(255,255,255,0.06)', padding: '3px', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.12)' }}>
                <button
                  type="button"
                  onClick={() => {
                    resetYouTubeNetworkStatus();
                    setYtEmbedFailed(false);
                    setAutoSwitchReason(null);
                    setTrailerSource('youtube');
                  }}
                  disabled={!resolvedId}
                  style={{
                    padding: '4px 10px',
                    borderRadius: '6px',
                    border: 'none',
                    cursor: resolvedId ? 'pointer' : 'not-allowed',
                    fontSize: '0.72rem',
                    fontWeight: 700,
                    letterSpacing: '0.04em',
                    background: effectiveSource === 'youtube' ? '#ff2e54' : 'transparent',
                    color: effectiveSource === 'youtube' ? '#fff' : (resolvedId ? '#bbb' : '#555')
                  }}
                >
                  YouTube
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAutoSwitchReason(null);
                    setTrailerSource('imdb');
                  }}
                  style={{
                    padding: '4px 10px',
                    borderRadius: '6px',
                    border: 'none',
                    cursor: 'pointer',
                    fontSize: '0.72rem',
                    fontWeight: 700,
                    letterSpacing: '0.04em',
                    background: effectiveSource === 'imdb' ? '#f5c518' : 'transparent',
                    color: effectiveSource === 'imdb' ? '#000' : '#bbb'
                  }}
                >
                  IMDb
                </button>
              </div>
              <a
                href={directYouTubeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="a24-trailer-yt-btn yt-badge-btn"
                onClick={(e) => e.stopPropagation()}
                title="Watch on YouTube"
                aria-label="Watch on YouTube"
              >
                <svg viewBox="0 0 28 20" width="26" height="18" fill="none" xmlns="http://www.w3.org/2000/svg" className="yt-icon-logo">
                  <path d="M27.4 3.08a3.5 3.5 0 0 0-2.46-2.48C22.77 0 14 0 14 0S5.23 0 3.06.6A3.5 3.5 0 0 0 .6 3.08 36.8 36.8 0 0 0 0 10a36.8 36.8 0 0 0 .6 6.92 3.5 3.5 0 0 0 2.46 2.48c2.17.6 10.94.6 10.94.6s8.77 0 10.94-.6a3.5 3.5 0 0 0 2.46-2.48 36.8 36.8 0 0 0 .6-6.92 36.8 36.8 0 0 0-.6-6.92z" fill="#FF0000"/>
                  <path d="M11.2 14.28L18.48 10 11.2 5.72v8.56z" fill="#FFFFFF"/>
                </svg>
              </a>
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
            {isLoadingDynamic && !resolvedId && (
              <div className="a24-trailer-loader">
                <div className="a24-trailer-spinner" />
                <span className="a24-trailer-loader-text">
                  Resolving Authentic Theatrical Trailer...
                </span>
              </div>
            )}

            {resolvedId && effectiveSource === 'youtube' ? (
              <iframe
                ref={ytIframeRef}
                key={resolvedId}
                src={embedUrl}
                title={`${film.title} Official Trailer`}
                referrerPolicy="strict-origin-when-cross-origin"
                sandbox="allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                allowFullScreen
                loading="eager"
                onLoad={(e) => sendYouTubeListeningHandshake(e.currentTarget)}
                onError={() => {
                  markYouTubeNetworkBlocked();
                  setAutoSwitchReason('network');
                  setTrailerSource('imdb');
                }}
              />
            ) : !isLoadingDynamic ? (
              <div
                className="a24-trailer-loader"
                style={{
                  flexDirection: 'column',
                  gap: '16px',
                  textAlign: 'center',
                  padding: '24px',
                  background: 'radial-gradient(circle at center, rgba(245,197,24,0.12), rgba(8,8,10,0.96))'
                }}
              >
                <span style={{ background: '#f5c518', color: '#000', fontWeight: 800, fontSize: '0.78rem', padding: '4px 10px', borderRadius: '4px', letterSpacing: '0.06em' }}>
                  IMDb OFFICIAL TRAILERS
                </span>
                <span className="a24-trailer-loader-text" style={{ fontSize: '0.95rem', color: '#e2e8f0', maxWidth: '44ch', textTransform: 'none', letterSpacing: 'normal' }}>
                  {autoSwitchReason === 'network'
                    ? `YouTube appears blocked on this network — automatically switched to IMDb for ${film.title}.`
                    : (ytEmbedFailed || autoSwitchReason === 'restricted')
                      ? `YouTube playback is restricted for ${film.title}. Automatically switched to IMDb.`
                      : `Watch the official trailer and clips for ${film.title} directly on IMDb.`}
                </span>
                <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', justifyContent: 'center' }}>
                  <a
                    href={imdbTrailerUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ padding: '11px 24px', background: '#f5c518', color: '#000', borderRadius: '8px', fontWeight: 800, textDecoration: 'none' }}
                  >
                    Play Trailer on IMDb ↗
                  </a>
                  {resolvedId && (
                    <button
                      type="button"
                      onClick={() => {
                        resetYouTubeNetworkStatus();
                        setYtEmbedFailed(false);
                        setAutoSwitchReason(null);
                        setTrailerSource('youtube');
                      }}
                      style={{ padding: '11px 20px', background: 'rgba(255,46,84,0.18)', color: '#fff', border: '1px solid rgba(255,46,84,0.45)', borderRadius: '8px', fontWeight: 600, cursor: 'pointer' }}
                    >
                      Retry YouTube
                    </button>
                  )}
                  <a
                    href={directYouTubeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ padding: '11px 22px', background: 'rgba(255,255,255,0.08)', color: '#fff', border: '1px solid rgba(255,255,255,0.18)', borderRadius: '8px', fontWeight: 600, textDecoration: 'none' }}
                  >
                    Open on YouTube ↗
                  </a>
                </div>
              </div>
            ) : null}
          </div>

          {/* Footer Bar with direct YouTube launch option */}
          <div className="a24-trailer-modal-footer">
            <span>Press <kbd>ESC</kbd> or click outside to exit</span>
            <a
              href={directYouTubeUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="yt-badge-btn"
              style={{
                marginLeft: '16px',
                padding: '3px 8px',
                display: 'inline-flex',
                alignItems: 'center'
              }}
              title="Watch on YouTube"
              aria-label="Watch on YouTube"
            >
              <svg viewBox="0 0 28 20" width="22" height="15" fill="none" xmlns="http://www.w3.org/2000/svg" className="yt-icon-logo">
                <path d="M27.4 3.08a3.5 3.5 0 0 0-2.46-2.48C22.77 0 14 0 14 0S5.23 0 3.06.6A3.5 3.5 0 0 0 .6 3.08 36.8 36.8 0 0 0 0 10a36.8 36.8 0 0 0 .6 6.92 3.5 3.5 0 0 0 2.46 2.48c2.17.6 10.94.6 10.94.6s8.77 0 10.94-.6a3.5 3.5 0 0 0 2.46-2.48 36.8 36.8 0 0 0 .6-6.92 36.8 36.8 0 0 0-.6-6.92z" fill="#FF0000"/>
                <path d="M11.2 14.28L18.48 10 11.2 5.72v8.56z" fill="#FFFFFF"/>
              </svg>
            </a>
          </div>
        </div>
      </div>
    </div>
  );
};

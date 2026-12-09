import React, { useEffect, useRef, useCallback } from 'react';
import gsap from 'gsap';
import './A24TrailerLightbox.css';
import type { A24Film } from '../data/a24Films';
import { fetchTrailerVideoId } from '../data/api';
import { lockBodyScroll, unlockBodyScroll } from '../utils/scrollLock';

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
  const [resolvedFor, setResolvedFor] = React.useState<{ key: string; videoId: string | null }>({ key: '', videoId: null });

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

  if (!isOpen || !film) return null;

  // Real API trailer or YouTube search playback
  const resolvedId = activePlayingId || dynamicVideoId || extractYoutubeId(film.trailerYoutubeId || film.trailerUrl);
  const directYouTubeUrl = resolvedId
    ? `https://www.youtube.com/watch?v=${resolvedId}`
    : `https://www.youtube.com/results?search_query=${encodeURIComponent(`${film.title} ${film.year || ''} official trailer`.trim())}`;

  // Ultra-fast official YouTube embed
  const embedUrl = resolvedId
    ? `https://www.youtube.com/embed/${resolvedId}?autoplay=1&playsinline=1&rel=0&modestbranding=1`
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

            {resolvedId ? (
              <iframe
                key={resolvedId}
                src={embedUrl}
                title={`${film.title} Official Trailer`}
                referrerPolicy="strict-origin-when-cross-origin"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                allowFullScreen
                loading="eager"
              />
            ) : !isLoadingDynamic ? (
              <div className="a24-trailer-loader" style={{ flexDirection: 'column', gap: '16px' }}>
                <span className="a24-trailer-loader-text" style={{ fontSize: '1rem', color: '#f1f5f9' }}>
                  Official trailer available directly on YouTube
                </span>
                <a
                  href={directYouTubeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="a24-trailer-yt-btn"
                  style={{ padding: '8px 20px', background: '#ff2e54', color: '#fff', borderRadius: '6px', fontWeight: 600, textDecoration: 'none' }}
                >
                  Watch Official Trailer on YouTube ↗
                </a>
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

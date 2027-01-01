import React, { useRef, useState, useCallback, useEffect } from 'react';
import { Film } from 'lucide-react';
import type { Movie } from '../types';
import { useWatchlist } from '../context/watchlistStore';
import { BookmarkIcon } from './BookmarkIcon';
import { formatDisplayRating, isMovieUnreleased } from '../utils/imdb';
import { prefersReducedMotion } from '../utils/motionPrefs';
import './MovieCard.css';

interface MovieCardProps {
  movie: Movie;
  onClick: () => void;
  isHidden?: boolean;
  priority?: boolean;
}

const globalLoadedPosters = new Set<string>();

// Matches the rendered poster-inner width per breakpoint in MovieCard.css.
const POSTER_SIZES = '(max-width: 380px) 140px, (max-width: 600px) 152px, (max-width: 900px) 179px, 200px';

const buildPosterSrcSet = (url: string): string | undefined => {
  const match = url.match(/^(https:\/\/image\.tmdb\.org\/t\/p\/w)500(\/.+)$/);
  if (!match) return undefined;
  return `${match[1]}342${match[2]} 342w, ${url} 500w`;
};

const MovieCard: React.FC<MovieCardProps> = ({ movie, onClick, isHidden = false, priority = false }) => {
  const { watchlist, toggleWatch } = useWatchlist();
  const isSaved = watchlist.has(movie.id);
  const cardRef = useRef<HTMLDivElement>(null);
  const hoverRectRef = useRef<DOMRect | null>(null);
  const hoverRafRef = useRef<number | null>(null);
  const clickTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [isClicked, setIsClicked] = useState(false);

  useEffect(() => {
    return () => {
      if (hoverRafRef.current !== null) cancelAnimationFrame(hoverRafRef.current);
      if (clickTimerRef.current !== null) clearTimeout(clickTimerRef.current);
    };
  }, []);

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!cardRef.current || prefersReducedMotion() || (typeof window !== 'undefined' && Boolean(window.matchMedia?.('(pointer: coarse)').matches))) return;
    const { clientX, clientY } = e;
    if (hoverRafRef.current !== null) return;
    hoverRafRef.current = requestAnimationFrame(() => {
      hoverRafRef.current = null;
      const el = cardRef.current;
      if (!el) return;
      const rect = hoverRectRef.current || (hoverRectRef.current = el.getBoundingClientRect());
      const centerX = rect.width / 2;
      const centerY = rect.height / 2;
      const tiltX = ((clientY - rect.top) - centerY) / 8;
      const tiltY = (centerX - (clientX - rect.left)) / 8;
      el.style.transform = `perspective(1000px) rotateX(${tiltX}deg) rotateY(${tiltY}deg) scale3d(1.02, 1.02, 1.02)`;
    });
  };

  const handleMouseOut = () => {
    hoverRectRef.current = null;
    if (hoverRafRef.current !== null) {
      cancelAnimationFrame(hoverRafRef.current);
      hoverRafRef.current = null;
    }
    if (cardRef.current) {
      cardRef.current.style.transform = 'perspective(1000px) rotateX(0deg) rotateY(0deg) scale3d(1, 1, 1)';
    }
  };

  const handleHeartClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    toggleWatch(movie.id);
  };

  const handleClick = () => {
    setIsClicked(true);
    if (clickTimerRef.current !== null) clearTimeout(clickTimerRef.current);
    clickTimerRef.current = setTimeout(() => setIsClicked(false), 500);
    onClick();
  };

  const resolvePosterUrl = (url?: string): string => {
    if (!url) return '';
    const clean = url.trim();
    if (/^https?:\/\//i.test(clean)) {
      return clean.replace(/^http:\/\//i, 'https://');
    }
    const normalized = clean.startsWith('/') ? clean : `/${clean}`;
    return `https://image.tmdb.org/t/p/w500${normalized}`;
  };

  const initialUrl = resolvePosterUrl(movie.img);
  const [srcOverride, setSrcOverride] = useState<{ base: string; src: string; failed: boolean; loaded: boolean }>(() => ({
    base: initialUrl,
    src: initialUrl,
    failed: false,
    loaded: globalLoadedPosters.has(initialUrl)
  }));

  const isSameBase = srcOverride.base === initialUrl;
  const currentSrc = isSameBase ? srcOverride.src : initialUrl;
  const imgFailed = isSameBase ? srcOverride.failed : false;
  const isLoaded = isSameBase ? srcOverride.loaded : globalLoadedPosters.has(initialUrl);

  const setCurrentSrc = useCallback((nextSrc: string) => {
    setSrcOverride({ base: initialUrl, src: nextSrc, failed: false, loaded: globalLoadedPosters.has(nextSrc) });
  }, [initialUrl]);

  const setImgFailed = useCallback((failed: boolean) => {
    setSrcOverride((prev) => ({
      base: initialUrl,
      src: prev.base === initialUrl ? prev.src : initialUrl,
      failed,
      loaded: prev.base === initialUrl ? prev.loaded : false
    }));
  }, [initialUrl]);

  const setIsLoaded = useCallback((loaded: boolean) => {
    setSrcOverride((prev) => ({
      base: initialUrl,
      src: prev.base === initialUrl ? prev.src : initialUrl,
      failed: prev.base === initialUrl ? prev.failed : false,
      loaded
    }));
  }, [initialUrl]);

  const handleImgRef = useCallback((el: HTMLImageElement | null) => {
    if (el && el.complete && el.naturalWidth > 0) {
      if (currentSrc) globalLoadedPosters.add(currentSrc);
      setIsLoaded(true);
    }
  }, [currentSrc, setIsLoaded]);

  const handleLoadSuccess = () => {
    if (currentSrc) globalLoadedPosters.add(currentSrc);
    setIsLoaded(true);
  };

  const handleImgError = () => {
    if (currentSrc.includes('image.tmdb.org') && !currentSrc.includes('wsrv.nl') && !currentSrc.includes('/api/poster-proxy')) {
      setCurrentSrc(`https://wsrv.nl/?url=${encodeURIComponent(currentSrc)}&w=500&output=webp&q=88`);
      return;
    }
    if (currentSrc.includes('wsrv.nl')) {
      const raw = decodeURIComponent(currentSrc.split('url=')[1]?.split('&')[0] || '');
      if (raw && raw.includes('image.tmdb.org')) {
        setCurrentSrc(`/api/poster-proxy?url=${encodeURIComponent(raw)}`);
        return;
      }
    }
    if (currentSrc.includes('/w342/')) {
      setCurrentSrc(currentSrc.replace('/w342/', '/w500/'));
      return;
    }
    setImgFailed(true);
  };

  if (isHidden) {
    return <div className="poster-card hidden" aria-hidden="true" />;
  }

  return (
    <div
      className="poster-card"
      data-id={movie.id}
      onMouseLeave={handleMouseOut}
    >
      <div
        className={`poster-inner ${isClicked ? 'clicked' : ''}`}
        ref={cardRef}
        onMouseMove={handleMouseMove}
      >
        <button
          type="button"
          className="poster-card-trigger"
          aria-label={`View details for ${movie.t}`}
          onClick={handleClick}
        />
        {isClicked && <div className="click-ripple"></div>}

        {!isLoaded && !imgFailed && <div className="poster-loading-shimmer" />}

        {currentSrc && !imgFailed ? (
          <img
            ref={handleImgRef}
            src={currentSrc}
            srcSet={buildPosterSrcSet(currentSrc)}
            sizes={POSTER_SIZES}
            alt={movie.t}
            width={200}
            height={300}
            className={`poster-img ${isLoaded ? 'loaded' : 'loading'}`}
            loading={priority ? 'eager' : 'lazy'}
            fetchPriority={priority ? 'high' : 'auto'}
            decoding="async"
            draggable={false}
            referrerPolicy="no-referrer"
            onLoad={handleLoadSuccess}
            onError={handleImgError}
          />
        ) : (
          <div className={`poster-fallback motif-${movie.motif}`}>
            <Film className="fallback-reel-icon" size={34} strokeWidth={1.5} aria-hidden="true" />
            <div className="fallback-title">{movie.t}</div>
            <div className="fallback-genre">{movie.g}</div>
          </div>
        )}

        <div className="poster-gradient-overlay"></div>
        <div className="poster-vignette"></div>

        <div className="poster-top-bar">
          {movie.y > 0 && <span className="poster-year-badge">{movie.y}</span>}
          {(() => {
            if (isMovieUnreleased(movie.releaseDate, movie.y)) return null;
            const badgeRating = formatDisplayRating(movie.imdbRating);
            return badgeRating ? <span className="poster-rating-badge">★ {badgeRating}</span> : null;
          })()}
        </div>

        <div className="poster-info-block">
          <div className="poster-title" title={movie.t}>{movie.t}</div>
          <div className="poster-subline">
            <span>{movie.g?.split(',')[0]}</span>
            {movie.runtime > 0 && <span>• {movie.runtime}m</span>}
          </div>
        </div>

        <button
          type="button"
          className={`poster-heart-btn ${isSaved ? 'saved' : ''}`}
          onClick={handleHeartClick}
          aria-label={isSaved ? 'Remove from watchlist' : 'Add to watchlist'}
          title={isSaved ? 'Remove from watchlist' : 'Add to watchlist'}
        >
          <BookmarkIcon saved={isSaved} size={15} />
        </button>
      </div>
    </div>
  );
};

export default React.memo(MovieCard);

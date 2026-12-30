import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import type { CastMember, ActorDetails, Movie } from '../types';
import { fetchActorFilmography, MOVIE_METADATA_UPDATED_EVENT, type MovieMetadataPatch } from '../data/api';
import { formatDisplayRating, isMovieUnreleased } from '../utils/imdb';
import { ScrollProgress } from '@/components/core/scroll-progress';
import { lockBodyScroll, unlockBodyScroll } from '../utils/scrollLock';
import { useDialogFocusTrap } from '../utils/dialogFocusTrap';
import './ActorModal.css';

interface ActorModalProps {
  actor: CastMember | null;
  onClose: () => void;
  onSelectMovie: (movie: Movie) => void;
}

const ActorModal: React.FC<ActorModalProps> = ({ actor, onClose, onSelectMovie }) => {
  const actorKey = actor ? `${actor.id ?? ''}:${actor.name}` : null;
  const [resolved, setResolved] = useState<{ key: string; data: ActorDetails | null } | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);

  const details = actorKey && resolved?.key === actorKey ? resolved.data : null;

  useEffect(() => {
    if (!actor || !actorKey) return;

    let isMounted = true;
    const loader = Promise.resolve().then(() => {
      if (isMounted) setIsLoading(true);
    });

    loader
      .then(() => fetchActorFilmography(actor.id || actor.name))
      .then((res) => {
        if (isMounted) {
          setResolved({ key: actorKey, data: res });
          setIsLoading(false);
        }
      })
      .catch((err) => {
        console.warn('Actor filmography fetch error:', err);
        if (isMounted) setIsLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [actor, actorKey]);

  const actorCardRef = useRef<HTMLDivElement>(null);
  useDialogFocusTrap(actorCardRef, Boolean(actor));

  useEffect(() => {
    if (!actor) return;
    lockBodyScroll();
    return () => unlockBodyScroll();
  }, [actor]);

  // Handle ESC key to close
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && actor) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [actor, onClose]);

  useEffect(() => {
    const handleMetadataUpdate = (evt: Event) => {
      const detail = (evt as CustomEvent<MovieMetadataPatch>).detail;
      if (!detail) return;
      setResolved((prev) => {
        if (!prev?.data?.movies?.length) return prev;
        let changed = false;
        const nextMovies = prev.data.movies.map((m) => {
          const matchesTmdb = typeof detail.tmdbId === 'number' && detail.tmdbId > 0 && (m.id === detail.tmdbId || m.tmdbId === detail.tmdbId);
          const matchesId = typeof detail.id === 'number' && detail.id > 0 && m.id === detail.id;
          const matchesImdb = Boolean(detail.imdbId && m.imdbId === detail.imdbId);
          if (!matchesTmdb && !matchesId && !matchesImdb) return m;
          const updated: Movie = { ...m };
          let itemChanged = false;
          if (detail.imdbId && updated.imdbId !== detail.imdbId) { updated.imdbId = detail.imdbId; itemChanged = true; }
          if (detail.imdbRating && detail.imdbRating !== 'N/A' && updated.imdbRating !== detail.imdbRating) {
            updated.imdbRating = detail.imdbRating;
            itemChanged = true;
          }
          if (detail.imdbVotes && updated.imdbVotes !== detail.imdbVotes) { updated.imdbVotes = detail.imdbVotes; itemChanged = true; }
          if (typeof detail.r === 'number' && detail.r > 0 && updated.r !== detail.r) { updated.r = detail.r; itemChanged = true; }
          if (typeof detail.runtime === 'number' && detail.runtime > 0 && updated.runtime !== detail.runtime) { updated.runtime = detail.runtime; itemChanged = true; }
          if (!itemChanged) return m;
          changed = true;
          return updated;
        });
        if (!changed) return prev;
        return { key: prev.key, data: { ...prev.data, movies: nextMovies } };
      });
    };
    window.addEventListener(MOVIE_METADATA_UPDATED_EVENT, handleMetadataUpdate);
    return () => window.removeEventListener(MOVIE_METADATA_UPDATED_EVENT, handleMetadataUpdate);
  }, []);

  if (!actor) return null;

  return createPortal(
    <div id="actorBackdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label={actor.name}>
      <div id="actorCard" ref={actorCardRef} onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div className="actor-header">
          <div className="actor-photo-wrapper">
            {details?.photo || actor.photo ? (
              <img
                src={details?.photo || actor.photo}
                alt={actor.name}
                onError={(e) => {
                  (e.target as HTMLImageElement).style.display = 'none';
                }}
              />
            ) : (
              <div className="actor-avatar-fallback">
                {actor.name.charAt(0)}
              </div>
            )}
          </div>

          <div className="actor-info">
            <div className="actor-tag">
              ★ {details?.knownForDepartment || 'Featured Actor'}
            </div>
            <h2 className="actor-name">{actor.name}</h2>
            <div className="actor-meta">
              {actor.character && (
                <span>Played: <b className="text-white font-normal">{actor.character}</b></span>
              )}
              {details?.placeOfBirth && (
                <span>📍 {details.placeOfBirth}</span>
              )}
              {details?.movies && (
                <span>🎬 {details.movies.length} Title{details.movies.length === 1 ? '' : 's'}</span>
              )}
            </div>
          </div>

          <button
            type="button"
            id="actorClose"
            onClick={onClose}
            aria-label="Close actor filmography"
          />
        </div>

        {/* Scroll Progress Bar */}
        <div className="actor-scroll-progress-wrapper">
          <div className="actor-scroll-progress-bg" />
          <ScrollProgress
            className="actor-scroll-progress-bar"
            containerRef={bodyRef}
            springOptions={{
              stiffness: 280,
              damping: 18,
              mass: 0.3,
            }}
          />
        </div>

        {/* Filmography Body */}
        <div className="actor-body custom-scrollbar" ref={bodyRef}>
          <div className="filmography-title-bar">
            <div className="filmography-heading">
              <span>Complete Filmography</span>
            </div>
            {details?.movies && (
              <div className="filmography-count">
                Click any title to view movie & trailer
              </div>
            )}
          </div>

          {isLoading ? (
            <div className="actor-loading">
              <div className="actor-loading-spinner" />
              <span>Loading complete movie filmography...</span>
            </div>
          ) : details && details.movies.length > 0 ? (
            <div className="filmography-grid">
              {details.movies.map((m) => (
                <div
                  key={m.id}
                  className="filmo-card"
                  role="button"
                  tabIndex={0}
                  onClick={() => onSelectMovie(m)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectMovie(m);
                    }
                  }}
                  title={`View ${m.t} (${m.y})`}
                >
                  <div className="filmo-poster">
                    {m.img ? (
                      <img src={m.img} alt={m.t} width={200} height={300} loading="lazy" decoding="async" />
                    ) : (
                      <div className={`poster-art motif-${m.motif} w-full h-full`} />
                    )}
                    {(() => {
                      if (isMovieUnreleased(m.releaseDate, m.y)) return null;
                      const cardRating = formatDisplayRating(m.imdbRating);
                      return cardRating ? <div className="filmo-rating">★ {cardRating}</div> : null;
                    })()}
                  </div>
                  <div className="filmo-details">
                    <div className="filmo-title">{m.t}</div>
                    {m.tagline && m.tagline.includes('Starred as') ? (
                      <div className="filmo-character">{m.tagline}</div>
                    ) : null}
                    <div className="filmo-year">{m.y > 0 ? m.y : '—'} · {m.g}</div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="actor-loading">
              <span>No other movies found for this actor.</span>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};

export default ActorModal;

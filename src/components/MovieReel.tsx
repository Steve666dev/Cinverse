import React, { useRef, useEffect, useCallback, useState } from 'react';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import type { Movie } from '../types';
import MovieCard from './MovieCard';
import './MovieReel.css';

interface MovieReelProps {
  id: string;
  title: string;
  description: string;
  movies: Movie[];
  onOpenModal: (id: number, movie: Movie) => void;
  isFirstReel?: boolean;
}

const MovieReel: React.FC<MovieReelProps> = ({
  id,
  title,
  description,
  movies,
  onOpenModal,
  isFirstReel = false,
}) => {
  const trackRef = useRef<HTMLDivElement>(null);
  const [reduceMotion, setReduceMotion] = useState<boolean>(() =>
    typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
  );
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const isDraggingRef = useRef(false);
  const suppressClickRef = useRef(false);
  const clickResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scrollRafRef = useRef<number | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e: MediaQueryListEvent) => setReduceMotion(e.matches);
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
    mq.addListener(onChange);
    return () => mq.removeListener(onChange);
  }, []);

  const updateArrowState = useCallback(() => {
    const track = trackRef.current;
    if (!track) return;
    const maxScroll = Math.max(0, track.scrollWidth - track.clientWidth);
    setCanScrollLeft(track.scrollLeft > 2);
    setCanScrollRight(maxScroll > 2 && track.scrollLeft < maxScroll - 2);
  }, []);

  const getScrollStep = useCallback((track: HTMLDivElement): number => {
    const cards = track.children;
    let pitch = 0;
    if (cards.length >= 2) {
      const first = cards[0] as HTMLElement;
      const second = cards[1] as HTMLElement;
      pitch = second.offsetLeft - first.offsetLeft;
    } else if (cards.length === 1) {
      pitch = (cards[0] as HTMLElement).getBoundingClientRect().width;
    }
    if (!Number.isFinite(pitch) || pitch <= 0) {
      pitch = 220;
    }
    const target = Math.max(pitch, track.clientWidth * 0.8);
    const maxVisibleCards = Math.max(1, Math.floor(track.clientWidth / pitch));
    const cardsToScroll = Math.max(1, Math.min(maxVisibleCards, Math.ceil(target / pitch)));
    return cardsToScroll * pitch;
  }, []);

  const scrollTrack = useCallback((direction: 1 | -1) => {
    const track = trackRef.current;
    if (!track) return;
    const step = getScrollStep(track) * direction;
    try {
      track.scrollBy({
        left: step,
        behavior: reduceMotion ? 'auto' : 'smooth',
      });
    } catch {
      track.scrollLeft += step;
    }
  }, [getScrollStep, reduceMotion]);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;

    const scheduleArrowUpdate = () => {
      if (scrollRafRef.current !== null) return;
      scrollRafRef.current = requestAnimationFrame(() => {
        scrollRafRef.current = null;
        updateArrowState();
      });
    };

    updateArrowState();
    track.addEventListener('scroll', scheduleArrowUpdate, { passive: true });
    window.addEventListener('resize', scheduleArrowUpdate, { passive: true });

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(scheduleArrowUpdate);
      ro.observe(track);
    }

    return () => {
      if (scrollRafRef.current !== null) {
        cancelAnimationFrame(scrollRafRef.current);
        scrollRafRef.current = null;
      }
      track.removeEventListener('scroll', scheduleArrowUpdate);
      window.removeEventListener('resize', scheduleArrowUpdate);
      ro?.disconnect();
    };
  }, [movies.length, updateArrowState]);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;

    let pointerId: number | null = null;
    let startX = 0;
    let startScrollLeft = 0;
    let dragged = false;

    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      pointerId = e.pointerId;
      startX = e.clientX;
      startScrollLeft = track.scrollLeft;
      dragged = false;
      isDraggingRef.current = true;
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!isDraggingRef.current || e.pointerId !== pointerId) return;
      const dx = e.clientX - startX;
      if (!dragged && Math.abs(dx) > 6) {
        dragged = true;
        suppressClickRef.current = true;
        track.classList.add('dragging');
        try {
          track.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
      }
      if (dragged) {
        track.scrollLeft = startScrollLeft - dx;
      }
    };

    const endDrag = (e: PointerEvent) => {
      if (!isDraggingRef.current || (pointerId !== null && e.pointerId !== pointerId)) return;
      const activeId = pointerId;
      isDraggingRef.current = false;
      pointerId = null;
      track.classList.remove('dragging');
      try {
        if (activeId !== null && track.hasPointerCapture?.(activeId)) {
          track.releasePointerCapture(activeId);
        }
      } catch {
        // ignore
      }
      if (dragged) {
        if (clickResetTimerRef.current) clearTimeout(clickResetTimerRef.current);
        clickResetTimerRef.current = setTimeout(() => {
          suppressClickRef.current = false;
        }, 80);
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target !== track) return;
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        scrollTrack(1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        scrollTrack(-1);
      }
    };

    track.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerup', endDrag, { passive: true });
    window.addEventListener('pointercancel', endDrag, { passive: true });
    track.addEventListener('keydown', onKeyDown);

    return () => {
      if (clickResetTimerRef.current) clearTimeout(clickResetTimerRef.current);
      track.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', endDrag);
      window.removeEventListener('pointercancel', endDrag);
      track.removeEventListener('keydown', onKeyDown);
    };
  }, [scrollTrack]);

  return (
    <section className="reel-section" id={id}>
      <div className="reel-head reveal in-view">
        <div>
          <h2>{title}</h2>
          <p>{description}</p>
        </div>
        <div className="reel-arrows">
          <button
            type="button"
            className="reel-arrow"
            onClick={() => scrollTrack(-1)}
            disabled={!canScrollLeft}
            aria-disabled={!canScrollLeft}
            aria-label={`Scroll ${title} left`}
          >
            <ArrowLeft size={18} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="reel-arrow"
            onClick={() => scrollTrack(1)}
            disabled={!canScrollRight}
            aria-disabled={!canScrollRight}
            aria-label={`Scroll ${title} right`}
          >
            <ArrowRight size={18} aria-hidden="true" />
          </button>
        </div>
      </div>
      <div className="reel-track-wrap">
        <div
          className="reel-track"
          ref={trackRef}
          tabIndex={0}
          role="region"
          aria-label={title}
          onDragStart={(e) => e.preventDefault()}
          onClickCapture={(e) => {
            if (suppressClickRef.current) {
              e.preventDefault();
              e.stopPropagation();
            }
          }}
        >
          {movies.map((movie, idx) => (
            <MovieCard
              key={movie.id}
              movie={movie}
              priority={Boolean(isFirstReel && idx < 2)}
              onClick={() => {
                if (suppressClickRef.current) return;
                onOpenModal(movie.id, movie);
              }}
            />
          ))}
        </div>
      </div>
    </section>
  );
};

export default React.memo(MovieReel);

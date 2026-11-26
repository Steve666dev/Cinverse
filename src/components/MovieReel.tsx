import React, { useRef, useEffect, useCallback } from 'react';
import type { Movie } from '../types';
import MovieCard from './MovieCard';
import './MovieReel.css';
import { useInView } from 'framer-motion';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { useGSAP } from '@gsap/react';

gsap.registerPlugin(ScrollTrigger);

interface MovieReelProps {
  id: string;
  title: string;
  description: string;
  movies: Movie[];
  onOpenModal: (id: number, movie: Movie) => void;
}

const MovieReel: React.FC<MovieReelProps> = ({ id, title, description, movies, onOpenModal }) => {
  const trackRef = useRef<HTMLDivElement>(null);
  const reduceMotion = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const headerRef = useRef(null);
  const isIntersecting = useInView(headerRef, { once: true, amount: 0.15 });
  const isDraggingRef = useRef(false);
  const suppressClickRef = useRef(false);
  const clickResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const scrollTrack = useCallback((direction: 1 | -1) => {
    const track = trackRef.current;
    if (!track) return;
    track.scrollBy({
      left: 340 * direction,
      behavior: reduceMotion ? 'auto' : 'smooth',
    });
  }, [reduceMotion]);

  // Mouse-only drag-to-scroll & keyboard arrows on horizontal track (touch uses pure native compositor momentum)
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
      }
      if (dragged) {
        track.scrollLeft = startScrollLeft - dx;
      }
    };

    const endDrag = (e: PointerEvent) => {
      if (!isDraggingRef.current || (pointerId !== null && e.pointerId !== pointerId)) return;
      isDraggingRef.current = false;
      pointerId = null;
      track.classList.remove('dragging');
      if (dragged) {
        if (clickResetTimerRef.current) clearTimeout(clickResetTimerRef.current);
        clickResetTimerRef.current = setTimeout(() => {
          suppressClickRef.current = false;
        }, 60);
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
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

  const sectionRef = useRef<HTMLElement>(null);
  const hasAnimatedRef = useRef(false);

  useGSAP(() => {
    if (reduceMotion || !movies.length || hasAnimatedRef.current) return;

    const cards = gsap.utils.toArray(trackRef.current?.children || []);
    if (!cards.length) return;

    gsap.fromTo(
      cards.slice(0, 8),
      {
        y: 18,
        opacity: 0.7
      },
      {
        y: 0,
        opacity: 1,
        duration: 0.3,
        ease: 'power2.out',
        stagger: 0.02,
        scrollTrigger: {
          trigger: sectionRef.current,
          start: 'top 92%',
          once: true
        },
        onComplete: () => {
          hasAnimatedRef.current = true;
        }
      }
    );
  }, { scope: sectionRef });

  return (
    <section className="reel-section" id={id} ref={sectionRef}>
      <div ref={headerRef} className={`reel-head reveal ${isIntersecting ? 'in-view' : ''}`}>
        <div>
          <h2>{title}</h2>
          <p>{description}</p>
        </div>
        <div className="reel-arrows">
          <button className="reel-arrow" onClick={() => scrollTrack(-1)} aria-label="Scroll left">←</button>
          <button className="reel-arrow" onClick={() => scrollTrack(1)} aria-label="Scroll right">→</button>
        </div>
      </div>
      <div className="reel-track-wrap">
        <div
          className="reel-track"
          ref={trackRef}
          data-lenis-prevent
          tabIndex={0}
          role="region"
          aria-label={title}
        >
          {movies.map((movie, idx) => (
            <MovieCard
              key={movie.id}
              movie={movie}
              priority={idx < 5}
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

export default MovieReel;

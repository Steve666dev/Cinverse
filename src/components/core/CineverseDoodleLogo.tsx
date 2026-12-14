import { useEffect, useRef, type PointerEvent } from 'react';
import gsap from 'gsap';

export interface CineverseDoodleLogoProps {
  /** When true, projects C-I-N-E-V-E-R-S-E one by one out of the camera beam */
  revealActive?: boolean;
  /** Increment to replay the letter-by-letter projection */
  replayKey?: number;
  /** Reports 0..1 sweep progress back to the camera head */
  onProgress?: (progress: number) => void;
  /** Fires once the final letter locks into place */
  onRevealComplete?: () => void;
}

export function CineverseDoodleLogo({
  revealActive = true,
  replayKey = 0,
  onProgress,
  onRevealComplete,
}: CineverseDoodleLogoProps) {
  const lettersRef = useRef<(HTMLSpanElement | null)[]>([]);
  const onProgressRef = useRef(onProgress);
  const onRevealCompleteRef = useRef(onRevealComplete);
  const text = 'CINEVERSE';

  useEffect(() => {
    onProgressRef.current = onProgress;
    onRevealCompleteRef.current = onRevealComplete;
  }, [onProgress, onRevealComplete]);

  useEffect(() => {
    const letters = lettersRef.current.filter((el): el is HTMLSpanElement => el !== null);
    if (letters.length === 0) return;

    const reduced = Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
    gsap.killTweensOf(letters);

    if (reduced) {
      gsap.set(letters, {
        opacity: 1,
        x: 0,
        y: 0,
        scale: 1,
        rotationY: 0,
        filter: 'blur(0px)',
        color: '#fff8ec',
        textShadow: '0 4px 12px rgba(0,0,0,0.5)',
      });
      if (revealActive) {
        onProgressRef.current?.(1);
        onRevealCompleteRef.current?.();
      }
      return;
    }

    // Hold letters dark & unprojected while the camera walks in from the left and switches ON
    if (!revealActive) {
      gsap.set(letters, {
        opacity: 0,
        x: -16,
        y: 3,
        scale: 0.78,
        rotationY: -28,
        filter: 'blur(7px)',
        color: '#ffe2a3',
        textShadow: '0 0 22px rgba(255, 208, 120, 0.9), 0 4px 12px rgba(0,0,0,0.5)',
      });
      return;
    }

    // Project C -> I -> N -> E -> V -> E -> R -> S -> E one by one out of the golden projector beam
    const tl = gsap.timeline({
      onUpdate: () => {
        onProgressRef.current?.(tl.progress());
      },
      onComplete: () => {
        onProgressRef.current?.(1);
        onRevealCompleteRef.current?.();
      },
    });

    tl.fromTo(
      letters,
      {
        opacity: 0,
        x: -18,
        y: 4,
        scale: 0.72,
        rotationY: -34,
        filter: 'blur(9px) brightness(1.6)',
        color: '#ffe5a8',
        textShadow: '0 0 26px rgba(255, 214, 130, 0.96), 0 4px 12px rgba(0,0,0,0.5)',
      },
      {
        opacity: 1,
        x: 0,
        y: 0,
        scale: 1,
        rotationY: 0,
        filter: 'blur(0px) brightness(1)',
        duration: 0.42,
        stagger: 0.11,
        ease: 'back.out(1.45)',
      }
    ).to(
      letters,
      {
        color: '#fff8ec',
        textShadow: '0 4px 12px rgba(0,0,0,0.5)',
        duration: 0.48,
        stagger: 0.09,
        ease: 'power2.out',
      },
      0.26
    );

    return () => {
      tl.kill();
    };
  }, [revealActive, replayKey]);

  const handlePointerEnter = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse' || !revealActive) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

    const letters = lettersRef.current.filter((el): el is HTMLSpanElement => el !== null);
    if (letters.length === 0) return;

    const cinemaPalette = ['#ffe19c', '#f5b856', '#ff9d5c', '#fff4d9'];
    gsap.killTweensOf(letters);

    gsap.to(letters, {
      y: -6,
      color: (i) => cinemaPalette[i % cinemaPalette.length],
      textShadow: '0 0 16px rgba(255, 208, 120, 0.7), 0 4px 12px rgba(0,0,0,0.5)',
      duration: 0.22,
      stagger: {
        each: 0.032,
        yoyo: true,
        repeat: 1,
      },
      ease: 'power2.out',
      onComplete: () => {
        gsap.to(letters, {
          color: '#fff8ec',
          textShadow: '0 4px 12px rgba(0,0,0,0.5)',
          y: 0,
          duration: 0.28,
          overwrite: 'auto',
        });
      },
    });
  };

  return (
    <div
      onPointerEnter={handlePointerEnter}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 0,
        margin: 0,
        lineHeight: 1,
        cursor: 'pointer',
        perspective: '420px',
        touchAction: 'manipulation',
      }}
    >
      <div
        style={{
          fontWeight: '900',
          fontSize: 'clamp(1.5rem, 3.8vw, 1.95rem)',
          letterSpacing: '.14em',
          lineHeight: 1,
          color: '#fff8ec',
          display: 'inline-flex',
          alignItems: 'center',
          textShadow: '0 4px 12px rgba(0,0,0,0.5)',
          userSelect: 'none',
        }}
      >
        {text.split('').map((char, i) => (
          <span
            key={i}
            ref={(el) => {
              lettersRef.current[i] = el;
            }}
            style={{
              display: 'inline-block',
              lineHeight: 1,
              willChange: 'transform, opacity, filter',
            }}
          >
            {char === ' ' ? ' ' : char}
          </span>
        ))}
      </div>
    </div>
  );
}

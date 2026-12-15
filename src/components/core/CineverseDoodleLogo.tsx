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
  /** When the parent logo/camera is hovered, keep letters softly bathed in matching beam light */
  beamLit?: boolean;
}

const UNIFIED_BASE_COLOR = '#fff5de';
const UNIFIED_LIT_COLOR = '#fffaf0';
const UNIFIED_REST_SHADOW = '0 0 10px rgba(255, 238, 196, 0.22), 0 4px 12px rgba(0, 0, 0, 0.5)';
const UNIFIED_BEAM_SHADOW = '0 0 22px rgba(255, 238, 196, 0.88), 0 0 8px rgba(255, 248, 228, 0.72), 0 4px 12px rgba(0, 0, 0, 0.45)';
const UNIFIED_HOVER_SHADOW = '0 0 18px rgba(255, 238, 196, 0.62), 0 0 6px rgba(255, 248, 228, 0.45), 0 4px 12px rgba(0, 0, 0, 0.48)';

export function CineverseDoodleLogo({
  revealActive = true,
  replayKey = 0,
  onProgress,
  onRevealComplete,
  beamLit = false,
}: CineverseDoodleLogoProps) {
  const lettersRef = useRef<(HTMLSpanElement | null)[]>([]);
  const onProgressRef = useRef(onProgress);
  const onRevealCompleteRef = useRef(onRevealComplete);
  const isRevealingRef = useRef(false);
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
      isRevealingRef.current = false;
      gsap.set(letters, {
        opacity: 1,
        x: 0,
        y: 0,
        scale: 1,
        rotationY: 0,
        filter: 'blur(0px)',
        color: UNIFIED_BASE_COLOR,
        textShadow: UNIFIED_REST_SHADOW,
      });
      if (revealActive) {
        onProgressRef.current?.(1);
        onRevealCompleteRef.current?.();
      }
      return;
    }

    if (!revealActive) {
      isRevealingRef.current = false;
      gsap.set(letters, {
        opacity: 0,
        x: -16,
        y: 3,
        scale: 0.78,
        rotationY: -28,
        filter: 'blur(8px) brightness(1.35)',
        color: UNIFIED_LIT_COLOR,
        textShadow: UNIFIED_BEAM_SHADOW,
      });
      return;
    }

    isRevealingRef.current = true;
    const tl = gsap.timeline({
      onUpdate: () => {
        onProgressRef.current?.(tl.progress());
      },
      onComplete: () => {
        isRevealingRef.current = false;
        onProgressRef.current?.(1);
        onRevealCompleteRef.current?.();
      },
    });

    // Smooth optical focus-pull using the EXACT same tungsten-ivory light as the camera lens & beam
    tl.fromTo(
      letters,
      {
        opacity: 0,
        x: -16,
        y: 3,
        scale: 0.78,
        rotationY: -28,
        filter: 'blur(8px) brightness(1.35)',
        color: UNIFIED_LIT_COLOR,
        textShadow: UNIFIED_BEAM_SHADOW,
      },
      {
        opacity: 1,
        x: 0,
        y: 0,
        scale: 1,
        rotationY: 0,
        filter: 'blur(0px) brightness(1)',
        duration: 0.42,
        stagger: 0.105,
        ease: 'power3.out',
      }
    ).to(
      letters,
      {
        color: UNIFIED_BASE_COLOR,
        textShadow: UNIFIED_REST_SHADOW,
        duration: 0.5,
        stagger: 0.085,
        ease: 'power2.out',
      },
      0.26
    );

    return () => {
      isRevealingRef.current = false;
      tl.kill();
    };
  }, [revealActive, replayKey]);

  // Synchronize letter luminance with the unified camera beam when hovering the logo
  useEffect(() => {
    if (!revealActive || isRevealingRef.current) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const letters = lettersRef.current.filter((el): el is HTMLSpanElement => el !== null);
    if (letters.length === 0) return;

    gsap.to(letters, {
      color: beamLit ? UNIFIED_LIT_COLOR : UNIFIED_BASE_COLOR,
      textShadow: beamLit ? UNIFIED_HOVER_SHADOW : UNIFIED_REST_SHADOW,
      duration: 0.32,
      stagger: 0.018,
      ease: 'power2.out',
      overwrite: 'auto',
    });
  }, [beamLit, revealActive]);

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse' || !revealActive || isRevealingRef.current) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

    const letters = lettersRef.current.filter((el): el is HTMLSpanElement => el !== null);
    if (letters.length === 0) return;

    // Interactive beam-spotlight lift on the letters closest to the pointer
    letters.forEach((el) => {
      const rect = el.getBoundingClientRect();
      const cx = rect.left + rect.width * 0.5;
      const dist = Math.abs(e.clientX - cx);
      const proximity = Math.max(0, 1 - dist / 95);
      gsap.to(el, {
        y: -proximity * 4.5,
        scale: 1 + proximity * 0.06,
        color: proximity > 0.35 ? UNIFIED_LIT_COLOR : UNIFIED_BASE_COLOR,
        textShadow: proximity > 0.35 ? UNIFIED_BEAM_SHADOW : UNIFIED_HOVER_SHADOW,
        duration: 0.22,
        ease: 'power2.out',
        overwrite: 'auto',
      });
    });
  };

  const handlePointerLeave = () => {
    if (!revealActive || isRevealingRef.current) return;
    const letters = lettersRef.current.filter((el): el is HTMLSpanElement => el !== null);
    if (letters.length === 0) return;

    gsap.to(letters, {
      y: 0,
      scale: 1,
      color: UNIFIED_BASE_COLOR,
      textShadow: UNIFIED_REST_SHADOW,
      duration: 0.34,
      stagger: 0.015,
      ease: 'power2.out',
      overwrite: 'auto',
    });
  };

  return (
    <div
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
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
          color: UNIFIED_BASE_COLOR,
          display: 'inline-flex',
          alignItems: 'center',
          textShadow: UNIFIED_REST_SHADOW,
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
            {char === ' ' ? '\u00A0' : char}
          </span>
        ))}
      </div>
    </div>
  );
}

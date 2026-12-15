import { useEffect, useRef } from 'react';
import gsap from 'gsap';
import { prefersReducedMotion } from '../../utils/motionPrefs';

export interface CineverseDoodleLogoProps {
  revealActive?: boolean;
  beamLit?: boolean;
  onRevealComplete?: () => void;
}

const UNIFIED_BASE_COLOR = '#fff5de';
const UNIFIED_LIT_COLOR = '#fffaf0';
const UNIFIED_REST_SHADOW = '0 0 10px rgba(255, 238, 196, 0.2), 0 4px 12px rgba(0, 0, 0, 0.5)';
const UNIFIED_LIT_SHADOW = '0 0 16px rgba(255, 238, 196, 0.52), 0 4px 12px rgba(0, 0, 0, 0.45)';

export function CineverseDoodleLogo({
  revealActive = true,
  beamLit = false,
  onRevealComplete,
}: CineverseDoodleLogoProps) {
  const lettersRef = useRef<(HTMLSpanElement | null)[]>([]);
  const onCompleteRef = useRef(onRevealComplete);
  const hasAnimatedRef = useRef(false);
  const text = 'CINEVERSE';

  useEffect(() => {
    onCompleteRef.current = onRevealComplete;
  }, [onRevealComplete]);

  useEffect(() => {
    const letters = lettersRef.current.filter((el): el is HTMLSpanElement => el !== null);
    if (letters.length === 0) return;

    if (prefersReducedMotion() || !revealActive) {
      gsap.set(letters, {
        opacity: 1,
        x: 0,
        y: 0,
        color: UNIFIED_BASE_COLOR,
        textShadow: UNIFIED_REST_SHADOW,
      });
      if (revealActive) onCompleteRef.current?.();
      return;
    }

    if (hasAnimatedRef.current) return;
    hasAnimatedRef.current = true;

    const tl = gsap.timeline({
      onComplete: () => {
        onCompleteRef.current?.();
      },
    });

    // Sub-second crisp reveal so the brand name is readable immediately
    tl.fromTo(
      letters,
      { opacity: 0.2, x: -6, color: UNIFIED_LIT_COLOR, textShadow: UNIFIED_LIT_SHADOW },
      {
        opacity: 1,
        x: 0,
        color: UNIFIED_BASE_COLOR,
        textShadow: UNIFIED_REST_SHADOW,
        duration: 0.32,
        stagger: 0.028,
        ease: 'power2.out',
      }
    );

    return () => {
      tl.kill();
    };
  }, [revealActive]);

  return (
    <span
      aria-hidden="true"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        fontWeight: 900,
        fontSize: 'clamp(1.42rem, 3.6vw, 1.9rem)',
        letterSpacing: '0.14em',
        lineHeight: 1,
        color: beamLit ? UNIFIED_LIT_COLOR : UNIFIED_BASE_COLOR,
        textShadow: beamLit ? UNIFIED_LIT_SHADOW : UNIFIED_REST_SHADOW,
        transition: 'color 0.22s ease, text-shadow 0.22s ease',
        userSelect: 'none',
      }}
    >
      {text.split('').map((char, i) => (
        <span
          key={i}
          ref={(el) => {
            lettersRef.current[i] = el;
          }}
          style={{ display: 'inline-block', lineHeight: 1 }}
        >
          {char}
        </span>
      ))}
    </span>
  );
}

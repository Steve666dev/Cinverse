import { useEffect, useRef, type PointerEvent } from 'react';
import gsap from 'gsap';

export function CineverseDoodleLogo() {
  const lettersRef = useRef<(HTMLSpanElement | null)[]>([]);
  const text = 'CINEVERSE';

  useEffect(() => {
    const letters = lettersRef.current.filter((el): el is HTMLSpanElement => el !== null);
    const reduced = !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced || letters.length === 0) return;

    gsap.fromTo(
      letters,
      {
        y: 30,
        opacity: 0,
        rotationX: -90,
      },
      {
        y: 0,
        opacity: 1,
        rotationX: 0,
        duration: 0.8,
        stagger: 0.05,
        ease: 'back.out(2)',
        delay: 0.2,
        overwrite: 'auto',
      }
    );

    return () => {
      gsap.killTweensOf(letters);
    };
  }, []);

  const handlePointerEnter = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse') return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

    const letters = lettersRef.current.filter((el): el is HTMLSpanElement => el !== null);
    if (letters.length === 0) return;

    const gradientColors = ['#feb944', '#fe6842', '#df5584', '#5a5ca8'];
    gsap.killTweensOf(letters);

    gsap.to(letters, {
      y: -8,
      color: (i) => gradientColors[i % gradientColors.length],
      duration: 0.25,
      stagger: {
        each: 0.03,
        yoyo: true,
        repeat: 1,
      },
      ease: 'power2.out',
      onComplete: () => {
        gsap.to(letters, { color: '#fff8ec', y: 0, duration: 0.3, overwrite: 'auto' });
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
        perspective: '400px',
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
            }}
          >
            {char === ' ' ? '\u00A0' : char}
          </span>
        ))}
      </div>
    </div>
  );
}
import React, { useEffect, useRef } from 'react';
import gsap from 'gsap';
import { prefersReducedMotion } from '../../utils/motionPrefs';
import './scroll-progress.css';

export interface ScrollProgressProps {
  className?: string;
  style?: React.CSSProperties;
  containerRef?: React.RefObject<HTMLElement | null>;
  springOptions?: Record<string, unknown>;
}

export function ScrollProgress({
  className = '',
  style,
  containerRef,
}: ScrollProgressProps) {
  const barRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const bar = barRef.current;
    if (!bar) return;

    const targetEl = containerRef?.current;
    const update = () => {
      let progress = 0;
      if (targetEl) {
        const max = Math.max(1, targetEl.scrollHeight - targetEl.clientHeight);
        progress = Math.max(0, Math.min(1, targetEl.scrollTop / max));
      } else {
        const doc = document.documentElement;
        const max = Math.max(1, doc.scrollHeight - window.innerHeight);
        progress = Math.max(0, Math.min(1, window.scrollY / max));
      }
      gsap.to(bar, {
        scaleX: progress,
        duration: prefersReducedMotion() ? 0 : 0.14,
        ease: 'power2.out',
        overwrite: 'auto',
      });
    };

    gsap.set(bar, { scaleX: 0 });
    update();
    const scrollHost: EventTarget = targetEl || window;
    scrollHost.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update, { passive: true });

    return () => {
      scrollHost.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
      gsap.killTweensOf(bar);
    };
  }, [containerRef]);

  return (
    <div
      ref={barRef}
      className={`scroll-progress-bar ${className}`}
      style={{
        transform: 'scaleX(0)',
        transformOrigin: 'left',
        ...style,
      }}
      aria-hidden="true"
    />
  );
}

export default ScrollProgress;

import { useEffect, useRef } from 'react';
import gsap from 'gsap';
import { prefersReducedMotion } from '../../utils/motionPrefs';

interface GlowEffectProps {
  colors?: string[];
  mode?: 'colorShift' | 'flow' | 'pulse';
  blur?: 'soft' | 'medium' | 'strong';
  duration?: number;
  scale?: number;
  className?: string;
}

export function GlowEffect({
  colors = ['#FF5733', '#33FF57', '#3357FF', '#F1C40F'],
  blur = 'soft',
  duration = 3,
  scale = 1,
  className,
}: GlowEffectProps) {
  const glowRef = useRef<HTMLDivElement>(null);
  const blurValue = blur === 'soft' ? '12px' : blur === 'medium' ? '20px' : '32px';

  useEffect(() => {
    const el = glowRef.current;
    if (!el) return;
    if (prefersReducedMotion()) {
      gsap.set(el, { opacity: 0.65, scale });
      return;
    }
    const tween = gsap.fromTo(
      el,
      { opacity: 0.55, scale },
      {
        opacity: 0.85,
        scale: scale * 1.04,
        duration: duration * 0.5,
        repeat: -1,
        yoyo: true,
        ease: 'sine.inOut',
      }
    );
    return () => {
      tween.kill();
    };
  }, [duration, scale]);

  return (
    <div
      ref={glowRef}
      className={className}
      aria-hidden="true"
      style={{
        position: 'absolute',
        inset: 0,
        zIndex: -1,
        pointerEvents: 'none',
        borderRadius: 'inherit',
        filter: `blur(${blurValue})`,
        background: `linear-gradient(110deg, ${colors.join(', ')})`,
        willChange: 'transform, opacity',
        transform: `translateZ(0) scale(${scale})`,
      }}
    />
  );
}

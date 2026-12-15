import { useRef, useEffect, useState } from 'react';
import { motion, useSpring, useTransform, useMotionValue } from 'framer-motion';
import './spotlight.css';

export interface SpotlightProps {
  className?: string;
  size?: number;
  springOptions?: {
    bounce?: number;
    damping?: number;
    stiffness?: number;
    mass?: number;
  };
  global?: boolean;
  fireEffect?: boolean;
}

export function Spotlight({
  className = '',
  size = 360,
  springOptions = { bounce: 0, damping: 25, stiffness: 250, mass: 0.08 },
  global = true,
  fireEffect = true,
}: SpotlightProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [enabled] = useState(() => {
    if (typeof window === 'undefined') return false;
    const canHover = !!window.matchMedia?.('(hover: hover) and (pointer: fine)').matches;
    const reduced = !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    return canHover && !reduced;
  });

  const mouseX = useMotionValue(-1000);
  const mouseY = useMotionValue(-1000);

  const springX = useSpring(mouseX, springOptions);
  const springY = useSpring(mouseY, springOptions);

  const beamX = useTransform(springX, (val) => val - size / 2);
  const beamY = useTransform(springY, (val) => val - size / 2);

  useEffect(() => {
    if (!enabled) return;

    const handlePointerMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      if (global) {
        mouseX.set(e.clientX);
        mouseY.set(e.clientY);
      } else if (containerRef.current) {
        const rect = containerRef.current.getBoundingClientRect();
        mouseX.set(e.clientX - rect.left);
        mouseY.set(e.clientY - rect.top);
      }
    };

    const handleLeave = () => {
      mouseX.set(-1000);
      mouseY.set(-1000);
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    document.addEventListener('mouseleave', handleLeave);
    window.addEventListener('blur', handleLeave);

    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      document.removeEventListener('mouseleave', handleLeave);
      window.removeEventListener('blur', handleLeave);
    };
  }, [enabled, global, mouseX, mouseY]);

  if (!enabled) return null;

  return (
    <motion.div
      ref={containerRef}
      className={`spotlight-container ${global ? 'spotlight-global' : ''} ${className}`}
      aria-hidden="true"
    >
      <motion.div
        className={`spotlight-beam ${fireEffect ? 'spotlight-fire' : ''}`}
        style={{
          width: size,
          height: size,
          x: beamX,
          y: beamY,
        }}
      />
    </motion.div>
  );
}

export default Spotlight;
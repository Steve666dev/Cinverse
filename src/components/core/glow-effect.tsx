import { motion, useReducedMotion } from 'framer-motion';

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
  const prefersReduced = useReducedMotion();
  const blurValue = blur === 'soft' ? '12px' : blur === 'medium' ? '20px' : '32px';

  return (
    <motion.div
      className={className}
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
      animate={
        prefersReduced
          ? { opacity: 0.65 }
          : {
              opacity: [0.55, 0.85, 0.55],
              scale: [scale, scale * 1.04, scale],
            }
      }
      transition={{
        duration,
        repeat: prefersReduced ? 0 : Infinity,
        ease: 'easeInOut',
      }}
    />
  );
}
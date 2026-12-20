import React, { useEffect, useState } from 'react';
import { BorderBeam } from 'border-beam';
import { prefersReducedMotion } from '../utils/motionPrefs';

interface SearchCapsuleBeamProps {
  active: boolean;
  children: React.ReactNode;
}

export const SearchCapsuleBeam: React.FC<SearchCapsuleBeamProps> = ({ active, children }) => {
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => prefersReducedMotion());

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setReducedMotion(mq.matches);
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
    mq.addListener(onChange);
    return () => mq.removeListener(onChange);
  }, []);

  return (
    <BorderBeam
      size="md"
      colorVariant="colorful"
      strength={0.7}
      theme="dark"
      borderRadius={26}
      active={active && !reducedMotion}
      className="search-capsule-beam"
    >
      {children}
    </BorderBeam>
  );
};

import React, { useRef } from 'react';
import { BEND, MetalFx, useMetalBend, isMetalFxSupported } from 'metal-fx';

// Deform only the outer metallic ring so the inner circular button stays 100% centered and crisp
BEND.applyTo = 'ring';

interface SearchArrowMetalInnerProps {
  reducedMotion: boolean;
  children: React.ReactNode;
}

const SearchArrowMetalInner: React.FC<SearchArrowMetalInnerProps> = ({ reducedMotion, children }) => {
  const metalRef = useRef<HTMLDivElement | null>(null);
  const noopRef = useRef<HTMLDivElement | null>(null);

  useMetalBend(reducedMotion ? noopRef : metalRef);

  if (!isMetalFxSupported()) {
    return <>{children}</>;
  }

  return (
    <MetalFx
      ref={metalRef}
      preset="chromatic"
      variant="circle"
      theme="dark"
      strength={1}
      ringCssPx={2.5}
      innerShadow
      paused={reducedMotion}
      disableGlow={reducedMotion}
      className="search-pill-submit-metal"
    >
      {children}
    </MetalFx>
  );
};

export default SearchArrowMetalInner;

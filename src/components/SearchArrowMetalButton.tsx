import React, { Suspense, lazy, useState, useEffect } from 'react';
import { prefersReducedMotion } from '../utils/motionPrefs';

const loadSearchArrowMetalInner = () => import('./SearchArrowMetalInner');
const SearchArrowMetalInner = lazy(loadSearchArrowMetalInner);

interface SearchArrowMetalButtonProps {
  active: boolean;
}

let cachedWebGL2: boolean | null = null;
function hasWebGL2Support(): boolean {
  if (cachedWebGL2 !== null) return cachedWebGL2;
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    cachedWebGL2 = Boolean(gl);
    if (gl) {
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  } catch {
    cachedWebGL2 = false;
  }
  return cachedWebGL2;
}

const PlainSearchArrowButton: React.FC = () => (
  <button type="submit" className="search-pill-submit" aria-label="Submit search">
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M5 12h14" />
      <path d="m12 5 7 7-7 7" />
    </svg>
  </button>
);

class MetalFxErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return <PlainSearchArrowButton />;
    }
    return this.props.children;
  }
}

export const SearchArrowMetalButton: React.FC<SearchArrowMetalButtonProps> = ({ active }) => {
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => prefersReducedMotion());
  const [supported] = useState<boolean>(() => hasWebGL2Support());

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

  // Preload the lazy metal-fx chunk during idle so the metallic ring renders immediately on first Search open
  useEffect(() => {
    if (!supported || typeof window === 'undefined') return;
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof win.requestIdleCallback === 'function') {
      const id = win.requestIdleCallback(() => {
        void loadSearchArrowMetalInner();
      }, { timeout: 1500 });
      return () => win.cancelIdleCallback?.(id);
    }
    const timer = window.setTimeout(() => {
      void loadSearchArrowMetalInner();
    }, 800);
    return () => window.clearTimeout(timer);
  }, [supported]);

  if (!active || !supported) {
    return <PlainSearchArrowButton />;
  }

  return (
    <MetalFxErrorBoundary>
      <Suspense fallback={<PlainSearchArrowButton />}>
        <SearchArrowMetalInner reducedMotion={reducedMotion}>
          <PlainSearchArrowButton />
        </SearchArrowMetalInner>
      </Suspense>
    </MetalFxErrorBoundary>
  );
};

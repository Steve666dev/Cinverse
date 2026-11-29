import { useCallback, useRef } from 'react';
import { LocoScrollContext } from './locomotiveStore';

if (typeof window !== 'undefined' && 'scrollRestoration' in window.history) {
  window.history.scrollRestoration = 'manual';
}

export function LocomotiveScrollProvider({ children }: { children: React.ReactNode }) {
  const containerRef = useRef<HTMLDivElement>(null);

  const scrollTo = useCallback((
    target: string | HTMLElement | number,
    _options: object = {}
  ) => {
    if (typeof window === 'undefined') return;
    if (typeof target === 'number') {
      window.scrollTo({ top: target, behavior: 'smooth' });
      return;
    }
    const el = typeof target === 'string' ? document.querySelector(target) : target;
    if (el instanceof HTMLElement) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, []);

  return (
    <LocoScrollContext.Provider value={{ locoScroll: null, scrollTo }}>
      <div ref={containerRef} id="locomotive-container">
        {children}
      </div>
    </LocoScrollContext.Provider>
  );
}
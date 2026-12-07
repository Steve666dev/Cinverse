import { useCallback } from 'react';
import { ScrollContext } from './scrollStore';

export function ScrollProvider({ children }: { children: React.ReactNode }) {
  const scrollTo = useCallback((target: string | HTMLElement | number) => {
    if (typeof window === 'undefined') return;
    const reduceMotion = Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
    const behavior: ScrollBehavior = reduceMotion ? 'auto' : 'smooth';
    if (typeof target === 'number') {
      window.scrollTo({ top: target, behavior });
      return;
    }
    const el = typeof target === 'string' ? document.querySelector(target) : target;
    if (el instanceof HTMLElement) {
      el.scrollIntoView({ behavior, block: 'start' });
    }
  }, []);

  return (
    <ScrollContext.Provider value={{ scrollTo }}>
      {children}
    </ScrollContext.Provider>
  );
}
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import LocomotiveScroll from 'locomotive-scroll';
import type { ILocomotiveScrollOptions } from 'locomotive-scroll';

interface LocoScrollContextValue {
  locoScroll: LocomotiveScroll | null;
  scrollTo: (target: string | HTMLElement | number, options?: object) => void;
}

const LocoScrollContext = createContext<LocoScrollContextValue>({
  locoScroll: null,
  scrollTo: () => {},
});

if (typeof window !== 'undefined' && 'scrollRestoration' in window.history) {
  window.history.scrollRestoration = 'manual';
}

export function LocomotiveScrollProvider({ children }: { children: React.ReactNode }) {
  const [locoScroll, setLocoScroll] = useState<LocomotiveScroll | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let instance: LocomotiveScroll | null = null;
    let isDisposed = false;

    const timer = setTimeout(() => {
      if (isDisposed || typeof window === 'undefined') return;
      const isCoarsePointer = window.matchMedia('(pointer: coarse)').matches;
      const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

      const options: ILocomotiveScrollOptions = {
        autoStart: true,
        lenisOptions: {
          duration: 0.75,
          orientation: 'vertical',
          gestureOrientation: 'vertical',
          // Let touch/coarse devices and reduced-motion users keep 100% native OS compositor scrolling
          smoothWheel: !isCoarsePointer && !reduceMotion,
          syncTouch: false,
          wheelMultiplier: 1.0,
          touchMultiplier: 1.0,
          prevent: (node: HTMLElement) =>
            Boolean(
              node?.closest?.(
                '[data-lenis-prevent], [data-scroll-ignore], .reel-track, .a24-index-list, [role="dialog"], #modalBackdrop'
              )
            ),
        } as any,
      };

      instance = new LocomotiveScroll(options);
      setLocoScroll(instance);
    }, 100);

    return () => {
      isDisposed = true;
      clearTimeout(timer);
      if (instance) {
        instance.destroy();
        instance = null;
      }
      setLocoScroll(null);
    };
  }, []);

  const scrollTo = (
    target: string | HTMLElement | number,
    options: object = {}
  ) => {
    locoScroll?.scrollTo(target as HTMLElement, { duration: 1.2, ...options });
  };

  return (
    <LocoScrollContext.Provider value={{ locoScroll, scrollTo }}>
      <div ref={containerRef} id="locomotive-container">
        {children}
      </div>
    </LocoScrollContext.Provider>
  );
}

export const useLocomotiveScroll = () => useContext(LocoScrollContext);

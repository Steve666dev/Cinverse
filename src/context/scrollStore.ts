import { createContext, useContext } from 'react';

export interface ScrollContextValue {
  scrollTo: (target: string | HTMLElement | number) => void;
}

export const ScrollContext = createContext<ScrollContextValue>({
  scrollTo: () => {},
});

export function useScroll(): ScrollContextValue {
  return useContext(ScrollContext);
}
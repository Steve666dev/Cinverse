import { createContext, useContext } from 'react';
import type LocomotiveScroll from 'locomotive-scroll';

export interface LocoScrollContextValue {
  locoScroll: LocomotiveScroll | null;
  scrollTo: (target: string | HTMLElement | number, options?: object) => void;
}

export const LocoScrollContext = createContext<LocoScrollContextValue>({
  locoScroll: null,
  scrollTo: () => {},
});

export const useLocomotiveScroll = () => useContext(LocoScrollContext);

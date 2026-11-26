import { createContext, useContext } from 'react';

export interface WatchlistContextType {
  watchlist: Set<number>;
  toggleWatch: (id: number) => void;
}

export const WatchlistContext = createContext<WatchlistContextType | undefined>(undefined);

export const useWatchlist = () => {
  const context = useContext(WatchlistContext);
  if (context === undefined) {
    throw new Error('useWatchlist must be used within a WatchlistProvider');
  }
  return context;
};

import React, { useState, useEffect, useCallback } from 'react';
import type { ReactNode } from 'react';
import {
  WATCHLIST_STORAGE_KEY,
  WatchlistContext,
  isValidMovieId,
  parseWatchlistStorage,
  serializeWatchlistStorage,
} from './watchlistStore';

export const WatchlistProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [watchlist, setWatchlist] = useState<Set<number>>(() => {
    try {
      return parseWatchlistStorage(localStorage.getItem(WATCHLIST_STORAGE_KEY));
    } catch (err) {
      console.warn('[Watchlist] Could not read watchlist from localStorage:', err instanceof Error ? err.message : 'storage unavailable');
      return new Set();
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(WATCHLIST_STORAGE_KEY, serializeWatchlistStorage(watchlist));
    } catch (err) {
      console.warn('[Watchlist] Could not persist watchlist to localStorage:', err instanceof Error ? err.message : 'storage unavailable');
    }
  }, [watchlist]);

  const toggleWatch = useCallback((id: number) => {
    if (!isValidMovieId(id)) return;
    setWatchlist((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }, []);

  const addWatch = useCallback((id: number) => {
    if (!isValidMovieId(id)) return;
    setWatchlist((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      return next;
    });
  }, []);

  const removeWatch = useCallback((id: number) => {
    setWatchlist((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  }, []);

  const clearWatchlist = useCallback(() => {
    setWatchlist(new Set());
  }, []);

  return (
    <WatchlistContext.Provider value={{ watchlist, toggleWatch, addWatch, removeWatch, clearWatchlist }}>
      {children}
    </WatchlistContext.Provider>
  );
};

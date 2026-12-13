import React, { useState, useEffect, useCallback } from 'react';
import type { ReactNode } from 'react';
import {
  WATCHLIST_STORAGE_KEY,
  WatchlistContext,
  isValidMovieId,
  parseWatchlistStorage,
  serializeWatchlistStorage,
} from './watchlistStore';
import { safeLocalStorage } from '../utils/safeStorage';

export const WatchlistProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [watchlist, setWatchlist] = useState<Set<number>>(() =>
    parseWatchlistStorage(safeLocalStorage.getItem(WATCHLIST_STORAGE_KEY))
  );

  useEffect(() => {
    const serialized = serializeWatchlistStorage(watchlist);
    if (safeLocalStorage.getItem(WATCHLIST_STORAGE_KEY) !== serialized) {
      safeLocalStorage.setItem(WATCHLIST_STORAGE_KEY, serialized);
    }
  }, [watchlist]);

  useEffect(() => {
    const handleStorage = (e: StorageEvent) => {
      if (e.key !== WATCHLIST_STORAGE_KEY) return;
      const incoming = parseWatchlistStorage(e.newValue);
      setWatchlist((prev) => {
        if (prev.size === incoming.size && Array.from(prev).every((id) => incoming.has(id))) {
          return prev;
        }
        return incoming;
      });
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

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

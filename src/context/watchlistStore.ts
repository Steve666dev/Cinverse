import { createContext, useContext } from 'react';

export const WATCHLIST_STORAGE_KEY = 'cinematix_watchlist';

export interface WatchlistContextType {
  watchlist: Set<number>;
  toggleWatch: (id: number) => void;
  addWatch: (id: number) => void;
  removeWatch: (id: number) => void;
  clearWatchlist: () => void;
}

export function isValidMovieId(id: unknown): id is number {
  return typeof id === 'number' && Number.isInteger(id) && id > 0 && Number.isSafeInteger(id);
}

/**
 * Parses persisted watchlist JSON safely.
 * Ignores legacy CryptoJS AES ciphertext ("U2FsdGVkX1...") so upgrades never crash,
 * rejects non-array / malformed values, and retains only positive integer movie IDs.
 */
export function parseWatchlistStorage(raw: string | null): Set<number> {
  if (!raw || typeof raw !== 'string') return new Set();
  const trimmed = raw.trim();
  if (!trimmed || trimmed.startsWith('U2FsdGVkX1')) {
    return new Set();
  }
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter(isValidMovieId));
  } catch (err) {
    console.warn('[Watchlist] Ignoring malformed stored watchlist:', err instanceof Error ? err.message : 'parse error');
    return new Set();
  }
}

export function serializeWatchlistStorage(watchlist: Set<number>): string {
  return JSON.stringify(Array.from(watchlist).filter(isValidMovieId));
}

export const WatchlistContext = createContext<WatchlistContextType | undefined>(undefined);

export const useWatchlist = () => {
  const context = useContext(WatchlistContext);
  if (context === undefined) {
    throw new Error('useWatchlist must be used within a WatchlistProvider');
  }
  return context;
};

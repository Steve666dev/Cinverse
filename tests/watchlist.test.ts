import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  WATCHLIST_STORAGE_KEY,
  isValidMovieId,
  parseWatchlistStorage,
  serializeWatchlistStorage
} from '../src/context/watchlistStore';

function createMemoryStorage(initial: Record<string, string> = {}) {
  const store = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    dump: () => Object.fromEntries(store.entries())
  };
}

describe('Watchlist plain JSON store & legacy upgrade safety', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('persists and restores valid positive integer movie IDs as plain JSON', () => {
    const serialized = serializeWatchlistStorage(new Set([101, 202, 303]));
    expect(serialized).toBe('[101,202,303]');
    expect(serialized.startsWith('U2FsdGVkX1')).toBe(false);

    const parsed = parseWatchlistStorage(serialized);
    expect(Array.from(parsed)).toEqual([101, 202, 303]);
  });

  it('validates movie IDs and strips non-integers, negatives, zero, NaN, and strings', () => {
    expect(isValidMovieId(42)).toBe(true);
    expect(isValidMovieId(0)).toBe(false);
    expect(isValidMovieId(-5)).toBe(false);
    expect(isValidMovieId(3.14)).toBe(false);
    expect(isValidMovieId(Number.MAX_SAFE_INTEGER + 1)).toBe(false);

    const parsed = parseWatchlistStorage(JSON.stringify([12, -1, 0, 4.5, '99', null, true, 77, 12]));
    expect(Array.from(parsed)).toEqual([12, 77]);
  });

  it('gracefully ignores legacy CryptoJS AES strings ("U2FsdGVkX1...") without throwing', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const parsed = parseWatchlistStorage('U2FsdGVkX1+LegacyEncryptedPayload==');
    expect(parsed.size).toBe(0);
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('safely recovers from malformed JSON or non-array payloads', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(parseWatchlistStorage(null).size).toBe(0);
    expect(parseWatchlistStorage('').size).toBe(0);
    expect(parseWatchlistStorage('{"id":1}').size).toBe(0);
    expect(parseWatchlistStorage('12345').size).toBe(0);
    expect(parseWatchlistStorage('{bad-json').size).toBe(0);
    expect(warnSpy).toHaveBeenCalledTimes(1);
  });

  it('never touches unrelated localStorage keys when updating the watchlist', () => {
    const storage = createMemoryStorage({
      [WATCHLIST_STORAGE_KEY]: 'U2FsdGVkX1+OldValue',
      cineverse_user_tastes: '{"28":3}',
      cineverse_feedback_draft: '{"email":"user@example.com"}'
    });

    const loaded = parseWatchlistStorage(storage.getItem(WATCHLIST_STORAGE_KEY));
    expect(loaded.size).toBe(0);

    loaded.add(550);
    loaded.add(157336);
    storage.setItem(WATCHLIST_STORAGE_KEY, serializeWatchlistStorage(loaded));

    expect(storage.dump()).toEqual({
      [WATCHLIST_STORAGE_KEY]: '[550,157336]',
      cineverse_user_tastes: '{"28":3}',
      cineverse_feedback_draft: '{"email":"user@example.com"}'
    });
  });
});

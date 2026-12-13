import { describe, it, expect, vi, afterEach } from 'vitest';
import { safeLocalStorage, safeSessionStorage } from '../src/utils/safeStorage';
import { recordTaste, recordActor, getTopTastes, getTopActors } from '../src/utils/tasteTracker';

describe('Phase 2: safeStorage & degradation under blocked storage', () => {
  const originalWindow = globalThis.window;

  afterEach(() => {
    vi.restoreAllMocks();
    Object.defineProperty(globalThis, 'window', {
      value: originalWindow,
      configurable: true,
      writable: true,
    });
  });

  it('never throws or logs console.error when window.localStorage/sessionStorage getters throw SecurityError', () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const fakeWin = {
      dispatchEvent: vi.fn(),
    } as unknown as Window;

    Object.defineProperty(fakeWin, 'localStorage', {
      get() {
        throw new Error('SecurityError: The operation is insecure.');
      },
      configurable: true,
    });
    Object.defineProperty(fakeWin, 'sessionStorage', {
      get() {
        throw new Error('SecurityError: The operation is insecure.');
      },
      configurable: true,
    });

    Object.defineProperty(globalThis, 'window', {
      value: fakeWin,
      configurable: true,
      writable: true,
    });

    expect(safeLocalStorage.getItem('k')).toBeNull();
    expect(safeLocalStorage.setItem('k', 'v')).toBe(false);
    expect(safeLocalStorage.removeItem('k')).toBe(false);
    expect(safeLocalStorage.keys()).toEqual([]);
    expect(safeLocalStorage.getJson('k', { ok: true })).toEqual({ ok: true });
    expect(safeLocalStorage.setJson('k', { a: 1 })).toBe(false);

    expect(safeSessionStorage.getItem('k')).toBeNull();
    expect(safeSessionStorage.setItem('k', 'v')).toBe(false);
    expect(safeSessionStorage.keys()).toEqual([]);

    recordTaste({ id: 1, title: 'Test', genre_ids: [28, 12] } as never);
    recordActor({ id: 99, name: 'Actor' } as never);
    expect(getTopTastes()).toEqual([]);
    expect(getTopActors()).toEqual([]);
    expect(errSpy).not.toHaveBeenCalled();
  });

  it('returns fallback cleanly on corrupted JSON in storage', () => {
    const map = new Map<string, string>([['bad_json', '{not valid json']]);
    const fakeStorage = {
      get length() { return map.size; },
      key: (i: number) => Array.from(map.keys())[i] ?? null,
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => { map.set(k, v); },
      removeItem: (k: string) => { map.delete(k); },
    };
    Object.defineProperty(globalThis, 'window', {
      value: { localStorage: fakeStorage, sessionStorage: fakeStorage, dispatchEvent: vi.fn() },
      configurable: true,
      writable: true,
    });

    expect(safeLocalStorage.getJson('bad_json', ['fallback'])).toEqual(['fallback']);
    expect(safeLocalStorage.keys()).toEqual(['bad_json']);
  });
});
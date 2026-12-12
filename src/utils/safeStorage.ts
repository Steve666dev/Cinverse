export interface SafeStorageAdapter {
  getItem(key: string): string | null;
  setItem(key: string, value: string): boolean;
  removeItem(key: string): boolean;
  keys(): string[];
  getJson<T>(key: string, fallback: T): T;
  setJson(key: string, value: unknown): boolean;
}

function resolveStorage(kind: 'localStorage' | 'sessionStorage'): Storage | null {
  try {
    if (typeof window === 'undefined') return null;
    const store = window[kind];
    if (!store) return null;
    return store;
  } catch {
    return null;
  }
}

function createSafeStorage(kind: 'localStorage' | 'sessionStorage'): SafeStorageAdapter {
  return {
    getItem(key: string): string | null {
      try {
        const store = resolveStorage(kind);
        return store ? store.getItem(key) : null;
      } catch {
        return null;
      }
    },
    setItem(key: string, value: string): boolean {
      try {
        const store = resolveStorage(kind);
        if (!store) return false;
        store.setItem(key, value);
        return true;
      } catch {
        return false;
      }
    },
    removeItem(key: string): boolean {
      try {
        const store = resolveStorage(kind);
        if (!store) return false;
        store.removeItem(key);
        return true;
      } catch {
        return false;
      }
    },
    keys(): string[] {
      try {
        const store = resolveStorage(kind);
        if (!store) return [];
        const out: string[] = [];
        for (let i = 0; i < store.length; i++) {
          const k = store.key(i);
          if (typeof k === 'string') out.push(k);
        }
        return out;
      } catch {
        return [];
      }
    },
    getJson<T>(key: string, fallback: T): T {
      const raw = this.getItem(key);
      if (!raw) return fallback;
      try {
        return JSON.parse(raw) as T;
      } catch {
        return fallback;
      }
    },
    setJson(key: string, value: unknown): boolean {
      try {
        return this.setItem(key, JSON.stringify(value));
      } catch {
        return false;
      }
    },
  };
}

export const safeLocalStorage = createSafeStorage('localStorage');
export const safeSessionStorage = createSafeStorage('sessionStorage');
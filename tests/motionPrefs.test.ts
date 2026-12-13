import { describe, it, expect, vi, afterEach } from 'vitest';
import { prefersReducedMotion, getScrollBehavior } from '../src/utils/motionPrefs';

describe('Phase 5: motionPrefs', () => {
  const originalWindow = globalThis.window;

  afterEach(() => {
    vi.restoreAllMocks();
    Object.defineProperty(globalThis, 'window', {
      value: originalWindow,
      configurable: true,
      writable: true,
    });
  });

  it('returns auto scroll behavior when prefers-reduced-motion matches', () => {
    Object.defineProperty(globalThis, 'window', {
      value: { matchMedia: () => ({ matches: true }) },
      configurable: true,
      writable: true,
    });
    expect(prefersReducedMotion()).toBe(true);
    expect(getScrollBehavior()).toBe('auto');
  });

  it('returns smooth scroll behavior when prefers-reduced-motion does not match or matchMedia is absent', () => {
    Object.defineProperty(globalThis, 'window', {
      value: { matchMedia: () => ({ matches: false }) },
      configurable: true,
      writable: true,
    });
    expect(prefersReducedMotion()).toBe(false);
    expect(getScrollBehavior()).toBe('smooth');

    Object.defineProperty(globalThis, 'window', {
      value: {},
      configurable: true,
      writable: true,
    });
    expect(prefersReducedMotion()).toBe(false);
    expect(getScrollBehavior()).toBe('smooth');
  });
});
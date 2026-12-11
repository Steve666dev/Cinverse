import { describe, it, expect } from 'vitest';
import { pickCanvasDpr, configureCanvas, toThumbnailUrl } from '../src/utils/canvasSetup.ts';
import { classifySwipe } from '../src/utils/swipeIntent.ts';

describe('pickCanvasDpr', () => {
  it('caps touch devices at 1.5 and weak touch devices at 1', () => {
    expect(pickCanvasDpr({ devicePixelRatio: 3, coarsePointer: true, cores: 8, memoryGb: 8 })).toBe(1.5);
    expect(pickCanvasDpr({ devicePixelRatio: 3, coarsePointer: true, cores: 4 })).toBe(1);
    expect(pickCanvasDpr({ devicePixelRatio: 3, coarsePointer: true, memoryGb: 2 })).toBe(1);
  });
  it('keeps desktops sharp but capped at 2', () => {
    expect(pickCanvasDpr({ devicePixelRatio: 1, coarsePointer: false })).toBe(1);
    expect(pickCanvasDpr({ devicePixelRatio: 1.25, coarsePointer: false })).toBe(1.25);
    expect(pickCanvasDpr({ devicePixelRatio: 3, coarsePointer: false })).toBe(2);
  });
  it('survives bad input', () => {
    expect(pickCanvasDpr({ devicePixelRatio: NaN, coarsePointer: false })).toBe(1);
    expect(pickCanvasDpr({ devicePixelRatio: 0, coarsePointer: true })).toBe(1);
  });
});

describe('configureCanvas', () => {
  const fakeCanvas = () => ({ width: 0, height: 0, style: {} });
  it('sets bitmap size AND the CSS box (the iOS 2x bug), and scales the context', () => {
    const c = fakeCanvas(); const calls = [];
    const out = configureCanvas(c, 390, 844, 1.5, { setTransform: (...a) => calls.push(a) });
    expect(c.width).toBe(585); expect(c.height).toBe(1266);
    expect(c.style.width).toBe('390px'); expect(c.style.height).toBe('844px');
    expect(calls).toEqual([[1.5, 0, 0, 1.5, 0, 0]]);
    expect(out).toEqual({ cssWidth: 390, cssHeight: 844, dpr: 1.5 });
  });
  it('never produces a zero-sized canvas', () => {
    const c = fakeCanvas(); configureCanvas(c, 0, 0, 2);
    expect(c.width).toBeGreaterThan(0); expect(c.style.width).toBe('1px');
  });
});

describe('toThumbnailUrl', () => {
  it('rewrites TMDB sizes only', () => {
    expect(toThumbnailUrl('https://image.tmdb.org/t/p/w780/abc.jpg')).toBe('https://image.tmdb.org/t/p/w185/abc.jpg');
    expect(toThumbnailUrl('https://image.tmdb.org/t/p/original/abc.jpg')).toBe('https://image.tmdb.org/t/p/original/abc.jpg');
    expect(toThumbnailUrl('https://m.media-amazon.com/x/w780/y.jpg')).toBe('https://m.media-amazon.com/x/w780/y.jpg');
  });
});

describe('classifySwipe', () => {
  it('touch: a diagonal thumb swipe scrolls the page, a clear sideways swipe turns the carousel', () => {
    expect(classifySwipe(40, 30, 'touch')).toBe('vertical');
    expect(classifySwipe(30, 25, 'touch')).toBe('vertical');
    expect(classifySwipe(60, 8, 'touch')).toBe('horizontal');
    expect(classifySwipe(15, 2, 'touch')).toBe('undecided');
    expect(classifySwipe(3, 14, 'touch')).toBe('vertical');
  });
  it('touch: never locks horizontal with less than 20px or without a 1.5x margin', () => {
    expect(classifySwipe(19, 0, 'touch')).toBe('undecided');
    expect(classifySwipe(30, 21, 'touch')).not.toBe('horizontal');
  });
  it('mouse/pen keep the sensitive thresholds', () => {
    expect(classifySwipe(8, 2, 'mouse')).toBe('horizontal');
    expect(classifySwipe(2, 11, 'mouse')).toBe('vertical');
    expect(classifySwipe(5, 5, 'pen')).toBe('undecided');
  });
});

import { describe, it, expect } from 'vitest';
import { computeSmartPosterCropRect } from '../src/utils/posterCrop';

function makePosterGrid(
  w: number,
  h: number,
  brightBands: Array<{ yStart: number; yEnd: number; xStart?: number; xEnd?: number }>
): Uint8ClampedArray {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      let val = 18;
      for (const band of brightBands) {
        const xs = band.xStart ?? 8;
        const xe = band.xEnd ?? (w - 8);
        if (y >= band.yStart && y <= band.yEnd && x >= xs && x <= xe) {
          val = (x + y) % 2 === 0 ? 245 : 20;
        }
      }
      data[idx] = val;
      data[idx + 1] = val;
      data[idx + 2] = val;
      data[idx + 3] = 255;
    }
  }
  return data;
}

describe('computeSmartPosterCropRect (pure 1:1 full-bleed circular crop)', () => {
  it('uses full poster width (1:1 square) and anchors near the top for upper title posters', () => {
    const grid = makePosterGrid(64, 96, [{ yStart: 6, yEnd: 22 }]);
    const rect = computeSmartPosterCropRect(2000, 3000, grid, 64, 96);

    expect(rect.sx).toBe(0);
    expect(rect.sWidth).toBe(2000);
    expect(rect.sHeight).toBe(2000);
    expect(rect.sy).toBeLessThanOrEqual(187);
    expect(rect.sy + rect.sHeight).toBeGreaterThanOrEqual(687);
  });

  it('shifts downward when the title logo sits in the lower third', () => {
    const grid = makePosterGrid(64, 96, [{ yStart: 74, yEnd: 88 }]);
    const rect = computeSmartPosterCropRect(2000, 3000, grid, 64, 96);

    expect(rect.sx).toBe(0);
    expect(rect.sWidth).toBe(2000);
    expect(rect.sHeight).toBe(2000);
    expect(rect.sy).toBeGreaterThan(600);
    expect(rect.sy + rect.sHeight).toBeGreaterThanOrEqual(2750);
  });

  it('uses an upper-biased 1:1 fallback when pixel data is unavailable', () => {
    const rect = computeSmartPosterCropRect(2000, 3000, null);
    expect(rect).toEqual({ sx: 0, sy: 260, sWidth: 2000, sHeight: 2000 });
  });

  it('returns an exact 1:1 square for landscape and square artwork', () => {
    const grid = makePosterGrid(64, 96, [{ yStart: 20, yEnd: 75, xStart: 42, xEnd: 60 }]);
    const landscape = computeSmartPosterCropRect(3000, 2000, grid, 64, 96);
    expect(landscape.sWidth).toBe(2000);
    expect(landscape.sHeight).toBe(2000);
    expect(landscape.sx).toBeGreaterThan(600);

    const square = computeSmartPosterCropRect(1500, 1500, null);
    expect(square).toEqual({ sx: 0, sy: 0, sWidth: 1500, sHeight: 1500 });
  });
});

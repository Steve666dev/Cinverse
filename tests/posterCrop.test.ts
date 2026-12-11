import { describe, it, expect } from 'vitest';
import { computeCircleSafePlacement, computeSmartPosterCropRect } from '../src/utils/posterCrop';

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

describe('computeSmartPosterCropRect & computeCircleSafePlacement', () => {
  it('never cuts left or right on portrait posters and anchors upper title logos', () => {
    const grid = makePosterGrid(64, 96, [{ yStart: 6, yEnd: 22 }]);
    const rect = computeSmartPosterCropRect(2000, 3000, grid, 64, 96);

    expect(rect.sx).toBe(0);
    expect(rect.sWidth).toBe(2000);
    expect(rect.sHeight).toBe(2460);
    expect(rect.sy).toBeLessThanOrEqual(187);
    expect(rect.sy + rect.sHeight).toBeGreaterThanOrEqual(687);
  });

  it('shifts downward when the movie title logo sits in the lower third', () => {
    const grid = makePosterGrid(64, 96, [{ yStart: 74, yEnd: 90 }]);
    const rect = computeSmartPosterCropRect(2000, 3000, grid, 64, 96);

    expect(rect.sx).toBe(0);
    expect(rect.sWidth).toBe(2000);
    expect(rect.sy).toBeGreaterThan(260);
    expect(rect.sy + rect.sHeight).toBeGreaterThanOrEqual(2812);
  });

  it('never cuts left or right on landscape or square posters', () => {
    const landscape = computeSmartPosterCropRect(3000, 2000, null);
    expect(landscape).toEqual({ sx: 0, sy: 0, sWidth: 3000, sHeight: 2000 });

    const square = computeSmartPosterCropRect(1500, 1500, null);
    expect(square).toEqual({ sx: 0, sy: 0, sWidth: 1500, sHeight: 1500 });
  });

  it('places posters cleanly inside the circular safe zone without stretching', () => {
    const p = computeCircleSafePlacement(2000, 2460, 1024);
    // Centered horizontally with safe margin inside the circle chord
    expect(p.destW).toBeLessThanOrEqual(Math.round(1024 * 0.76));
    expect(p.destX).toBeGreaterThanOrEqual(120);
    expect(p.destH).toBeLessThanOrEqual(Math.round(1024 * 0.92));
    // Strict 1:1 aspect preservation (no stretching)
    const srcAspect = 2000 / 2460;
    const dstAspect = p.destW / p.destH;
    expect(Math.abs(srcAspect - dstAspect)).toBeLessThan(0.01);

    const l = computeCircleSafePlacement(3000, 2000, 1024);
    expect(l.destW).toBeLessThanOrEqual(Math.round(1024 * 0.88));
    expect(Math.abs((3000 / 2000) - (l.destW / l.destH))).toBeLessThan(0.01);
  });
});

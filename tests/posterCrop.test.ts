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
        const xs = band.xStart ?? 10;
        const xe = band.xEnd ?? (w - 10);
        if (y >= band.yStart && y <= band.yEnd && x >= xs && x <= xe) {
          // Alternating high-contrast stripes simulating crisp title lettering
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

describe('computeSmartPosterCropRect', () => {
  it('anchors near the top when title typography and key art sit in the upper third', () => {
    const grid = makePosterGrid(64, 96, [{ yStart: 8, yEnd: 24 }]);
    const rect = computeSmartPosterCropRect(2000, 3000, grid, 64, 96);

    expect(rect.sWidth).toBe(2000);
    expect(rect.frameSize).toBe(2240);
    expect(rect.sy).toBeLessThan(260);
    // Title band (y=250..750 in 3000px space) is fully inside [sy, sy + sHeight]
    expect(rect.sy).toBeLessThanOrEqual(250);
    expect(rect.sy + rect.sHeight).toBeGreaterThanOrEqual(750);
  });

  it('shifts downward when the movie title logo sits in the lower third', () => {
    const grid = makePosterGrid(64, 96, [{ yStart: 70, yEnd: 86 }]);
    const rect = computeSmartPosterCropRect(2000, 3000, grid, 64, 96);

    expect(rect.sy).toBeGreaterThan(450);
    // Lower title band (y=2187..2687 in 3000px space) is fully preserved inside the CD crop
    expect(rect.sy + rect.sHeight).toBeGreaterThanOrEqual(2687);
  });

  it('uses an upper-biased fallback when pixel data is unavailable', () => {
    const rect = computeSmartPosterCropRect(2000, 3000, null);
    expect(rect.frameSize).toBe(2240);
    // Upper-biased (around ~258px) rather than dead-center (380px)
    expect(rect.sy).toBeLessThan(300);
  });

  it('centers on high-saliency horizontal subject for landscape banners', () => {
    const grid = makePosterGrid(64, 96, [{ yStart: 20, yEnd: 75, xStart: 42, xEnd: 60 }]);
    const rect = computeSmartPosterCropRect(3000, 2000, grid, 64, 96);

    expect(rect.sHeight).toBe(2000);
    expect(rect.sx).toBeGreaterThan(600);
  });
});

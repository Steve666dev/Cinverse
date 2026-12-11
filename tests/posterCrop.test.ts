import { describe, it, expect } from 'vitest';
import { analyzePosterSubject, computeSmartPosterCropRect } from '../src/utils/posterCrop';

type BoxSpec = {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  r: number;
  g: number;
  b: number;
  textured?: boolean;
};

function makeSyntheticPoster(
  w: number,
  h: number,
  bg: [number, number, number],
  boxes: BoxSpec[]
): Uint8ClampedArray {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      let r = bg[0];
      let g = bg[1];
      let b = bg[2];

      for (const box of boxes) {
        if (x >= box.x0 && x <= box.x1 && y >= box.y0 && y <= box.y1) {
          const delta = box.textured && ((x + y) % 2 === 0) ? 24 : 0;
          r = Math.min(255, box.r + delta);
          g = Math.min(255, box.g + delta);
          b = Math.min(255, box.b + delta);
        }
      }
      data[idx] = r;
      data[idx + 1] = g;
      data[idx + 2] = b;
      data[idx + 3] = 255;
    }
  }
  return data;
}

describe('analyzePosterSubject & computeSmartPosterCropRect (character & foreground object framing)', () => {
  it('protects upper character faces and never decapitates them even with bottom billing text', () => {
    const grid = makeSyntheticPoster(64, 96, [14, 18, 28], [
      // Lead character face & shoulders in upper portrait zone
      { x0: 22, x1: 42, y0: 8, y1: 28, r: 196, g: 138, b: 108, textured: true },
      { x0: 14, x1: 50, y0: 29, y1: 56, r: 62, g: 78, b: 104, textured: true },
      // High-contrast bottom billing block (should not drag crop down off the face)
      { x0: 8, x1: 56, y0: 88, y1: 94, r: 220, g: 220, b: 220, textured: true },
    ]);

    const analysis = analyzePosterSubject(2000, 3000, grid, 64, 96);
    expect(analysis.hasCharacterSignal).toBe(true);
    expect(analysis.rect.sx).toBe(0);
    expect(analysis.rect.sWidth).toBe(2000);
    expect(analysis.rect.sHeight).toBe(2000);
    // Head starts at y=8/96 (~250px); crop sy must stay above head with headroom
    expect(analysis.rect.sy).toBeLessThanOrEqual(220);
  });

  it('automatically shifts downward to frame a lower-half character/object when the top is empty sky', () => {
    const grid = makeSyntheticPoster(64, 96, [18, 26, 40], [
      // Character standing in lower-middle of poster (y=48..84)
      { x0: 22, x1: 42, y0: 50, y1: 66, r: 185, g: 126, b: 96, textured: true },
      { x0: 16, x1: 48, y0: 67, y1: 86, r: 160, g: 45, b: 48, textured: true },
    ]);

    const analysis = analyzePosterSubject(2000, 3000, grid, 64, 96);
    expect(analysis.hasCharacterSignal).toBe(true);
    expect(analysis.rect.sy).toBeGreaterThan(550);
    // Entire character (y=1560..2687) stays inside [sy, sy + 2000]
    expect(analysis.rect.sy).toBeLessThanOrEqual(1560);
    expect(analysis.rect.sy + analysis.rect.sHeight).toBeGreaterThanOrEqual(2687);
  });

  it('detects and frames non-human foreground objects (e.g. blue/cyan sci-fi ship) with zero skin tones', () => {
    const grid = makeSyntheticPoster(64, 96, [10, 12, 18], [
      // Metallic cyan-blue foreground object in lower-mid poster (zero skin colors)
      { x0: 16, x1: 48, y0: 54, y1: 82, r: 40, g: 185, b: 235, textured: true },
    ]);

    const analysis = analyzePosterSubject(2000, 3000, grid, 64, 96);
    expect(analysis.hasCharacterSignal).toBe(false);
    expect(analysis.rect.sy).toBeGreaterThan(500);
    expect(analysis.rect.sy + analysis.rect.sHeight).toBeGreaterThanOrEqual(2560);
  });

  it('frames horizontal character/object cleanly on landscape posters', () => {
    const grid = makeSyntheticPoster(64, 96, [16, 20, 28], [
      // Character on the right third of a landscape banner
      { x0: 44, x1: 58, y0: 20, y1: 72, r: 192, g: 132, b: 102, textured: true },
    ]);

    const rect = computeSmartPosterCropRect(3000, 2000, grid, 64, 96);
    expect(rect.sy).toBe(0);
    expect(rect.sWidth).toBe(2000);
    expect(rect.sHeight).toBe(2000);
    expect(rect.sx).toBeGreaterThan(650);
  });

  it('uses an upper-biased 1:1 fallback when pixel readback is unavailable', () => {
    const rect = computeSmartPosterCropRect(2000, 3000, null);
    expect(rect).toEqual({ sx: 0, sy: 200, sWidth: 2000, sHeight: 2000 });
  });
});

export interface SmartPosterCropRect {
  sx: number;
  sy: number;
  sWidth: number;
  sHeight: number;
}

const ANALYSIS_W = 64;
const ANALYSIS_H = 96;

/**
 * Computes a pure 1:1 full-bleed square crop for a circular CD with zero blurring,
 * zero side padding, and zero aspect distortion.
 * - Portrait posters: preserves 100% original left-to-right width (sx = 0, sWidth = sw, sHeight = sw)
 *   and anchors vertically on the movie title logo and lead character faces.
 * - Landscape posters: takes a 1:1 square (sWidth = sh, sHeight = sh) centered on the main subject.
 */
export function computeSmartPosterCropRect(
  sw: number,
  sh: number,
  rgba?: Uint8ClampedArray | Uint8Array | null,
  gridW = ANALYSIS_W,
  gridH = ANALYSIS_H
): SmartPosterCropRect {
  if (sw <= 0 || sh <= 0) {
    return { sx: 0, sy: 0, sWidth: Math.max(1, sw), sHeight: Math.max(1, sh) };
  }

  // Portrait movie poster (standard 2:3 theatrical aspect): full width x full width (1:1 square)
  if (sh > sw) {
    const cropSize = sw;
    const maxSy = Math.max(0, sh - cropSize);
    if (maxSy === 0) {
      return { sx: 0, sy: 0, sWidth: sw, sHeight: sh };
    }

    // Upper-biased fallback (~26% down) keeps faces & upper/mid titles intact when pixels cannot be read
    if (!rgba || rgba.length < gridW * gridH * 4) {
      return {
        sx: 0,
        sy: Math.round(maxSy * 0.26),
        sWidth: cropSize,
        sHeight: cropSize,
      };
    }

    const rowEnergy = new Float64Array(gridH);
    const luma = new Float64Array(gridW * gridH);

    for (let y = 0; y < gridH; y++) {
      for (let x = 0; x < gridW; x++) {
        const idx = (y * gridW + x) * 4;
        luma[y * gridW + x] = 0.299 * rgba[idx] + 0.587 * rgba[idx + 1] + 0.114 * rgba[idx + 2];
      }
    }

    for (let y = 1; y < gridH - 1; y++) {
      const yNorm = y / gridH;
      // Ignore bottom billing credits (> 93%) and extreme top edge (< 2%)
      if (yNorm < 0.02 || yNorm > 0.93) {
        rowEnergy[y] = 0.05;
        continue;
      }

      let edgeSum = 0;
      let skinSum = 0;
      let peakContrast = 0;

      for (let x = 2; x < gridW - 2; x++) {
        const idx = y * gridW + x;
        const gx = Math.abs(luma[idx + 1] - luma[idx - 1]);
        const gy = Math.abs(luma[idx + gridW] - luma[idx - gridW]);
        const grad = gx + gy;

        const xNorm = x / gridW;
        const horizWeight = xNorm >= 0.10 && xNorm <= 0.90 ? 1.22 : 0.70;
        edgeSum += grad * horizWeight;
        if (grad > peakContrast) peakContrast = grad;

        // Warm portrait skin-tone cue in the upper/mid character region
        if (yNorm >= 0.08 && yNorm <= 0.65 && xNorm >= 0.14 && xNorm <= 0.86) {
          const p = idx * 4;
          const r = rgba[p];
          const g = rgba[p + 1];
          const b = rgba[p + 2];
          if (r > 75 && g > 40 && b > 25 && r > g && g > b && (r - g) > 10 && (r - b) > 22) {
            skinSum += 18;
          }
        }
      }

      // Movie title logos sit primarily in upper (4%-32%) or lower (62%-92%) zones
      const isTitleZone = (yNorm >= 0.04 && yNorm <= 0.32) || (yNorm >= 0.62 && yNorm <= 0.92);
      const titleBoost = isTitleZone ? 1.5 : 1.0;
      rowEnergy[y] = (edgeSum * titleBoost) + skinSum + (peakContrast > 92 ? peakContrast * 1.4 : 0);
    }

    const winRows = Math.max(1, Math.min(gridH, Math.round((cropSize / sh) * gridH)));
    const maxStartRow = Math.max(0, gridH - winRows);

    let bestStartRow = Math.round(maxStartRow * 0.26);
    let bestScore = -Infinity;

    for (let start = 0; start <= maxStartRow; start++) {
      let score = 0;
      for (let offset = 0; offset < winRows; offset++) {
        const y = start + offset;
        const relPos = offset / winRows;

        // Keep high-contrast title typography clear of the central CD spindle hole (43%-57%)
        const spindleFactor = relPos >= 0.43 && relPos <= 0.57 ? 0.76 : 1.0;

        // Account for circular chord narrowing at the very top/bottom 6% of the disc
        const edgeDist = Math.min(relPos, 1 - relPos);
        const rimFactor = edgeDist < 0.06 ? 0.84 : 1.0;

        score += rowEnergy[y] * spindleFactor * rimFactor;
      }

      // Penalize slicing directly across high-contrast title lettering at top or bottom crop edge
      const topBoundaryPenalty = start > 0 ? (rowEnergy[start] + rowEnergy[start - 1]) * 1.35 : 0;
      const bottomIdx = start + winRows - 1;
      const bottomBoundaryPenalty =
        bottomIdx < gridH - 1 ? (rowEnergy[bottomIdx] + rowEnergy[bottomIdx + 1]) * 1.35 : 0;

      // Gentle upper-middle prior on ties
      const centerNorm = maxStartRow > 0 ? start / maxStartRow : 0.26;
      const gentlePrior = -Math.abs(centerNorm - 0.28) * 35;

      const total = score - topBoundaryPenalty - bottomBoundaryPenalty + gentlePrior;
      if (total > bestScore) {
        bestScore = total;
        bestStartRow = start;
      }
    }

    const sy = Math.max(0, Math.min(maxSy, Math.round((bestStartRow / gridH) * sh)));
    return {
      sx: 0,
      sy,
      sWidth: cropSize,
      sHeight: cropSize,
    };
  }

  // Landscape poster/banner: full height x full height (1:1 square) anchored on primary subject
  if (sw > sh) {
    const cropSize = sh;
    const maxSx = Math.max(0, sw - cropSize);
    if (!rgba || rgba.length < gridW * gridH * 4 || maxSx === 0) {
      return {
        sx: Math.floor(maxSx / 2),
        sy: 0,
        sWidth: cropSize,
        sHeight: cropSize,
      };
    }

    const colEnergy = new Float64Array(gridW);
    for (let x = 1; x < gridW - 1; x++) {
      let sum = 0;
      for (let y = 2; y < gridH - 2; y++) {
        const idx = (y * gridW + x) * 4;
        const left = (y * gridW + (x - 1)) * 4;
        const right = (y * gridW + (x + 1)) * 4;
        const lumL = 0.299 * rgba[left] + 0.587 * rgba[left + 1] + 0.114 * rgba[left + 2];
        const lumR = 0.299 * rgba[right] + 0.587 * rgba[right + 1] + 0.114 * rgba[right + 2];
        sum += Math.abs(lumR - lumL);
        if (rgba[idx] > 75 && rgba[idx] > rgba[idx + 1] && rgba[idx + 1] > rgba[idx + 2]) {
          sum += 12;
        }
      }
      colEnergy[x] = sum;
    }

    const winCols = Math.max(1, Math.min(gridW, Math.round((cropSize / sw) * gridW)));
    const maxStartCol = Math.max(0, gridW - winCols);
    let bestStartCol = Math.floor(maxStartCol / 2);
    let bestScore = -Infinity;

    for (let start = 0; start <= maxStartCol; start++) {
      let score = 0;
      for (let offset = 0; offset < winCols; offset++) {
        score += colEnergy[start + offset];
      }
      if (score > bestScore) {
        bestScore = score;
        bestStartCol = start;
      }
    }

    const sx = Math.max(0, Math.min(maxSx, Math.round((bestStartCol / gridW) * sw)));
    return {
      sx,
      sy: 0,
      sWidth: cropSize,
      sHeight: cropSize,
    };
  }

  // Already square
  return {
    sx: 0,
    sy: 0,
    sWidth: sw,
    sHeight: sh,
  };
}

/**
 * Renders the crisp, unaltered original movie poster full-bleed onto a square texture canvas
 * for circular CD geometry (zero side blur, zero padding, zero stretching).
 */
export function cropPosterToSquareCanvas(
  img: HTMLImageElement,
  maxSize: number
): HTMLCanvasElement | HTMLImageElement {
  const sw = img.naturalWidth || img.width;
  const sh = img.naturalHeight || img.height;
  if (!sw || !sh) return img;

  let rgba: Uint8ClampedArray | null = null;
  try {
    const probeCanvas = document.createElement('canvas');
    probeCanvas.width = ANALYSIS_W;
    probeCanvas.height = ANALYSIS_H;
    const probeCtx = probeCanvas.getContext('2d', { willReadFrequently: true });
    if (probeCtx) {
      probeCtx.drawImage(img, 0, 0, ANALYSIS_W, ANALYSIS_H);
      rgba = probeCtx.getImageData(0, 0, ANALYSIS_W, ANALYSIS_H).data;
    }
  } catch {
    rgba = null;
  }

  const rect = computeSmartPosterCropRect(sw, sh, rgba, ANALYSIS_W, ANALYSIS_H);
  const outSize = Math.max(256, Math.min(maxSize, rect.sWidth));

  try {
    const canvas = document.createElement('canvas');
    canvas.width = outSize;
    canvas.height = outSize;
    const ctx = canvas.getContext('2d');
    if (!ctx) return img;

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    ctx.drawImage(
      img,
      rect.sx,
      rect.sy,
      rect.sWidth,
      rect.sHeight,
      0,
      0,
      outSize,
      outSize
    );

    return canvas;
  } catch {
    return img;
  }
}

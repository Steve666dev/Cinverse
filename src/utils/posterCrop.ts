export interface SmartPosterCropRect {
  sx: number;
  sy: number;
  sWidth: number;
  sHeight: number;
  frameSize: number;
}

const ANALYSIS_W = 64;
const ANALYSIS_H = 96;
const VERTICAL_EXPAND_RATIO = 1.12;

/**
 * Computes a square framing window for a movie poster that preserves the movie's
 * title typography (upper or lower third) and lead character faces on a circular CD.
 */
export function computeSmartPosterCropRect(
  sw: number,
  sh: number,
  rgba?: Uint8ClampedArray | Uint8Array | null,
  gridW = ANALYSIS_W,
  gridH = ANALYSIS_H
): SmartPosterCropRect {
  if (sw <= 0 || sh <= 0) {
    return { sx: 0, sy: 0, sWidth: Math.max(1, sw), sHeight: Math.max(1, sh), frameSize: Math.max(1, sw, sh) };
  }

  // Portrait movie poster (standard 2:3 theatrical aspect)
  if (sh > sw * 1.03) {
    const frameSize = Math.min(sh, Math.round(sw * VERTICAL_EXPAND_RATIO));
    const maxSy = Math.max(0, sh - frameSize);
    if (maxSy === 0) {
      return { sx: 0, sy: 0, sWidth: sw, sHeight: sh, frameSize };
    }

    // Upper-biased fallback (~34% down) keeps faces + upper/mid title treatment visible if pixel data is unavailable
    if (!rgba || rgba.length < gridW * gridH * 4) {
      return {
        sx: 0,
        sy: Math.round(maxSy * 0.34),
        sWidth: sw,
        sHeight: frameSize,
        frameSize,
      };
    }

    const rowEnergy = new Float64Array(gridH);
    const luma = new Float64Array(gridW * gridH);

    for (let y = 0; y < gridH; y++) {
      for (let x = 0; x < gridW; x++) {
        const idx = (y * gridW + x) * 4;
        const r = rgba[idx];
        const g = rgba[idx + 1];
        const b = rgba[idx + 2];
        luma[y * gridW + x] = 0.299 * r + 0.587 * g + 0.114 * b;
      }
    }

    for (let y = 1; y < gridH - 1; y++) {
      const yNorm = y / gridH;
      // Ignore bottom billing block fine print (< 92% height) and extreme top margin (< 3%)
      if (yNorm < 0.03 || yNorm > 0.92) {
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

        // Emphasize central 80% horizontal span where titles and faces sit inside a circular disc
        const xNorm = x / gridW;
        const horizWeight = xNorm >= 0.12 && xNorm <= 0.88 ? 1.25 : 0.65;
        edgeSum += grad * horizWeight;
        if (grad > peakContrast) peakContrast = grad;

        // Warm portrait skin-tone cue in the upper/mid character zone
        if (yNorm >= 0.10 && yNorm <= 0.64 && xNorm >= 0.18 && xNorm <= 0.82) {
          const p = idx * 4;
          const r = rgba[p];
          const g = rgba[p + 1];
          const b = rgba[p + 2];
          if (r > 75 && g > 40 && b > 25 && r > g && g > b && (r - g) > 10 && (r - b) > 22) {
            skinSum += 18;
          }
        }
      }

      // Movie title logos sit primarily in upper (6%-32%) or lower (62%-91%) title zones
      const isTitleZone = (yNorm >= 0.06 && yNorm <= 0.32) || (yNorm >= 0.62 && yNorm <= 0.91);
      const titleBoost = isTitleZone ? 1.48 : 1.0;
      rowEnergy[y] = (edgeSum * titleBoost) + skinSum + (peakContrast > 95 ? peakContrast * 1.4 : 0);
    }

    const winRows = Math.max(1, Math.min(gridH, Math.round((frameSize / sh) * gridH)));
    const maxStartRow = Math.max(0, gridH - winRows);

    let bestStartRow = Math.round(maxStartRow * 0.34);
    let bestScore = -Infinity;

    for (let start = 0; start <= maxStartRow; start++) {
      let score = 0;
      for (let offset = 0; offset < winRows; offset++) {
        const y = start + offset;
        const relPos = offset / winRows;

        // Slightly discount the exact center spindle hole (46%-54% of disc) so titles aren't covered by the hole
        const spindleFactor = relPos >= 0.46 && relPos <= 0.54 ? 0.82 : 1.0;

        // Smooth circular visibility falloff near top/bottom edges of the disc
        const edgeDist = Math.min(relPos, 1 - relPos);
        const rimFactor = edgeDist < 0.06 ? 0.88 : 1.0;

        score += rowEnergy[y] * spindleFactor * rimFactor;
      }

      // Penalize slicing directly across high-contrast title lettering at top or bottom crop boundary
      const topBoundaryPenalty = start > 0 ? (rowEnergy[start] + rowEnergy[start - 1]) * 1.35 : 0;
      const bottomIdx = start + winRows - 1;
      const bottomBoundaryPenalty =
        bottomIdx < gridH - 1 ? (rowEnergy[bottomIdx] + rowEnergy[bottomIdx + 1]) * 1.35 : 0;

      // Gentle prior favoring upper-middle framing on ties
      const centerNorm = maxStartRow > 0 ? start / maxStartRow : 0.34;
      const gentlePrior = -Math.abs(centerNorm - 0.36) * 40;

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
      sWidth: sw,
      sHeight: frameSize,
      frameSize,
    };
  }

  // Landscape poster/banner (wider than tall)
  if (sw > sh * 1.03) {
    const frameSize = sh;
    const maxSx = Math.max(0, sw - frameSize);
    if (!rgba || rgba.length < gridW * gridH * 4 || maxSx === 0) {
      return {
        sx: Math.floor(maxSx / 2),
        sy: 0,
        sWidth: frameSize,
        sHeight: sh,
        frameSize,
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

    const winCols = Math.max(1, Math.min(gridW, Math.round((frameSize / sw) * gridW)));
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
      sWidth: frameSize,
      sHeight: sh,
      frameSize,
    };
  }

  // Already square
  return {
    sx: 0,
    sy: 0,
    sWidth: sw,
    sHeight: sh,
    frameSize: sw,
  };
}

/**
 * Renders a smart-framed square texture canvas for a 3D CD disc so the movie's
 * title logo and key character artwork remain clearly identifiable.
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
  const outSize = Math.max(256, Math.min(maxSize, rect.frameSize));

  try {
    const canvas = document.createElement('canvas');
    canvas.width = outSize;
    canvas.height = outSize;
    const ctx = canvas.getContext('2d');
    if (!ctx) return img;

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    const destW = Math.round((rect.sWidth / rect.frameSize) * outSize);
    const destH = Math.round((rect.sHeight / rect.frameSize) * outSize);
    const destX = Math.floor((outSize - destW) / 2);
    const destY = Math.floor((outSize - destH) / 2);

    // If expanded vertical framing leaves thin side margins (~5%), fill with blurred poster edge colors
    if (destW < outSize || destH < outSize) {
      ctx.save();
      if ('filter' in ctx) {
        ctx.filter = 'blur(18px) brightness(0.88)';
      }
      ctx.drawImage(
        img,
        rect.sx,
        rect.sy,
        rect.sWidth,
        rect.sHeight,
        -Math.round(outSize * 0.06),
        -Math.round(outSize * 0.06),
        Math.round(outSize * 1.12),
        Math.round(outSize * 1.12)
      );
      ctx.restore();
    }

    ctx.drawImage(
      img,
      rect.sx,
      rect.sy,
      rect.sWidth,
      rect.sHeight,
      destX,
      destY,
      destW,
      destH
    );

    return canvas;
  } catch {
    return img;
  }
}

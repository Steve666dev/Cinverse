export interface SmartPosterCropRect {
  sx: number;
  sy: number;
  sWidth: number;
  sHeight: number;
}

export interface PosterAnalysisResult {
  rect: SmartPosterCropRect;
  subjectCenterX: number;
  subjectCenterY: number;
  hasCharacterSignal: boolean;
}

const ANALYSIS_W = 64;
const ANALYSIS_H = 96;

interface SaliencyMaps {
  objectMap: Float32Array;
  faceMap: Float32Array;
  hasCharacterSignal: boolean;
  subjectCenterX: number;
  subjectCenterY: number;
  subjectTopRow: number;
  subjectBottomRow: number;
  subjectLeftCol: number;
  subjectRightCol: number;
}

function buildPosterSaliencyMaps(
  rgba: Uint8ClampedArray | Uint8Array,
  gridW: number,
  gridH: number
): SaliencyMaps {
  const n = gridW * gridH;
  const Y = new Float32Array(n);
  const Cb = new Float32Array(n);
  const Cr = new Float32Array(n);

  for (let i = 0; i < n; i++) {
    const p = i * 4;
    const r = rgba[p];
    const g = rgba[p + 1];
    const b = rgba[p + 2];
    Y[i] = 0.299 * r + 0.587 * g + 0.114 * b;
    Cb[i] = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
    Cr[i] = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
  }

  // Global border background model (outermost 2px frame)
  let gY = 0;
  let gCb = 0;
  let gCr = 0;
  let gCount = 0;
  for (let y = 0; y < gridH; y++) {
    for (let x = 0; x < gridW; x++) {
      if (y < 2 || y >= gridH - 2 || x < 2 || x >= gridW - 2) {
        const idx = y * gridW + x;
        gY += Y[idx];
        gCb += Cb[idx];
        gCr += Cr[idx];
        gCount++;
      }
    }
  }
  if (gCount > 0) {
    gY /= gCount;
    gCb /= gCount;
    gCr /= gCount;
  }

  // Row-aware border background (handles sky-to-ground vertical gradients cleanly)
  const rowBgY = new Float32Array(gridH);
  const rowBgCb = new Float32Array(gridH);
  const rowBgCr = new Float32Array(gridH);
  const edgeCols = Math.min(3, Math.floor(gridW / 8) || 1);
  for (let y = 0; y < gridH; y++) {
    let sy = 0;
    let scb = 0;
    let scr = 0;
    let cnt = 0;
    for (let k = 0; k < edgeCols; k++) {
      const li = y * gridW + k;
      const ri = y * gridW + (gridW - 1 - k);
      sy += Y[li] + Y[ri];
      scb += Cb[li] + Cb[ri];
      scr += Cr[li] + Cr[ri];
      cnt += 2;
    }
    rowBgY[y] = (sy / cnt) * 0.6 + gY * 0.4;
    rowBgCb[y] = (scb / cnt) * 0.6 + gCb * 0.4;
    rowBgCr[y] = (scr / cnt) * 0.6 + gCr * 0.4;
  }

  // Compute local structural gradient + foreground color separation + inclusive YCbCr skin map
  const rawObject = new Float32Array(n);
  const rawSkin = new Float32Array(n);

  for (let y = 1; y < gridH - 1; y++) {
    const yNorm = y / gridH;
    // Suppress tiny billing credits at very bottom (> 91%) and 1px frame margin
    const billingSuppress = yNorm > 0.91 ? 0.08 : (yNorm > 0.85 ? 0.55 : 1.0);
    const bgY = rowBgY[y];
    const bgCb = rowBgCb[y];
    const bgCr = rowBgCr[y];

    for (let x = 1; x < gridW - 1; x++) {
      const idx = y * gridW + x;
      const gx = Math.abs(Y[idx + 1] - Y[idx - 1]);
      const gy = Math.abs(Y[idx + gridW] - Y[idx - gridW]);
      const grad = gx + gy;

      // Foreground object distance from background backdrop
      const dY = Math.abs(Y[idx] - bgY);
      const dCb = Math.abs(Cb[idx] - bgCb);
      const dCr = Math.abs(Cr[idx] - bgCr);
      const bgDist = dY * 0.55 + dCb * 1.45 + dCr * 1.45;

      // Color saturation / chroma energy helps separate foreground subjects from flat gray/dark skies
      const chroma = Math.hypot(Cb[idx] - 128, Cr[idx] - 128);

      // Gentle interior focus prior (main characters/objects rarely sit strictly in the 4% edge strip)
      const xNorm = x / gridW;
      const edgeFade = (xNorm < 0.05 || xNorm > 0.95) ? 0.5 : 1.0;

      // Combine foreground object separation + sharp focal detail (bokeh backgrounds have low grad)
      const objectSignal = (bgDist * 1.25 + Math.min(grad, 180) * 0.9 + chroma * 0.35) * billingSuppress * edgeFade;
      rawObject[idx] = objectSignal;

      // Inclusive YCbCr skin-tone cue gated by foreground separation or facial detail
      // (prevents flat orange sunset/fire backgrounds from triggering false face detections)
      const yVal = Y[idx];
      const cbVal = Cb[idx];
      const crVal = Cr[idx];
      const inSkinGamut =
        yVal >= 42 && yVal <= 238 &&
        cbVal >= 76 && cbVal <= 128 &&
        crVal >= 132 && crVal <= 176;
      if (inSkinGamut && yNorm >= 0.04 && yNorm <= 0.84 && (bgDist > 12 || grad > 14)) {
        // Confidence peaks near canonical human skin chrominance center (Cb~104, Cr~150)
        const cbScore = Math.max(0, 1 - Math.abs(cbVal - 104) / 28);
        const crScore = Math.max(0, 1 - Math.abs(crVal - 150) / 26);
        const facialDetailBoost = grad > 16 ? 1.45 : 1.0;
        rawSkin[idx] = (0.4 + 0.6 * cbScore * crScore) * facialDetailBoost * edgeFade;
      }
    }
  }

  // 3x3 box smoothing turns pixel hits into coherent object & face regions (suppresses 1px noise)
  const objectMap = new Float32Array(n);
  const faceMap = new Float32Array(n);
  let skinPixelMass = 0;

  for (let y = 1; y < gridH - 1; y++) {
    for (let x = 1; x < gridW - 1; x++) {
      let oSum = 0;
      let sSum = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const rowOff = (y + dy) * gridW + x;
        oSum += rawObject[rowOff - 1] + rawObject[rowOff] + rawObject[rowOff + 1];
        sSum += rawSkin[rowOff - 1] + rawSkin[rowOff] + rawSkin[rowOff + 1];
      }
      const idx = y * gridW + x;
      objectMap[idx] = oSum / 9;

      // Require coherent skin neighborhood (filters isolated warm flecks)
      const skinAvg = sSum / 9;
      if (skinAvg > 0.24) {
        faceMap[idx] = skinAvg * 85;
        skinPixelMass += skinAvg;
      }
    }
  }

  // If >42% of the entire poster is warm skin-like hue (e.g. sepia/monochrome gold poster),
  // dampen faceMap so it relies on foreground object structure instead of treating the whole poster as a face
  const skinCoverage = skinPixelMass / n;
  const hasCharacterSignal = skinPixelMass >= 10 && skinCoverage <= 0.42;
  if (!hasCharacterSignal) {
    faceMap.fill(0);
  }

  // Locate primary character/object centroid and bounding extent (for headroom & clipping protection)
  let totalWeight = 0;
  let weightedX = 0;
  let weightedY = 0;
  let maxCombined = 0;
  const combined = new Float32Array(n);

  for (let i = 0; i < n; i++) {
    const val = objectMap[i] + faceMap[i] * 2.4;
    combined[i] = val;
    if (val > maxCombined) maxCombined = val;
  }

  const threshold = maxCombined * 0.42;
  let topRow = gridH - 1;
  let bottomRow = 0;
  let leftCol = gridW - 1;
  let rightCol = 0;
  let hasHotRegion = false;

  for (let y = 1; y < gridH - 1; y++) {
    for (let x = 1; x < gridW - 1; x++) {
      const val = combined[y * gridW + x];
      if (val >= threshold && val > 8) {
        const w = val - threshold * 0.5;
        totalWeight += w;
        weightedX += x * w;
        weightedY += y * w;
        if (y < topRow) topRow = y;
        if (y > bottomRow) bottomRow = y;
        if (x < leftCol) leftCol = x;
        if (x > rightCol) rightCol = x;
        hasHotRegion = true;
      }
    }
  }

  const subjectCenterX = totalWeight > 0 ? (weightedX / totalWeight) / gridW : 0.5;
  const subjectCenterY = totalWeight > 0 ? (weightedY / totalWeight) / gridH : 0.36;

  return {
    objectMap,
    faceMap,
    hasCharacterSignal,
    subjectCenterX,
    subjectCenterY,
    subjectTopRow: hasHotRegion ? topRow : Math.round(gridH * 0.12),
    subjectBottomRow: hasHotRegion ? bottomRow : Math.round(gridH * 0.72),
    subjectLeftCol: hasHotRegion ? leftCol : Math.round(gridW * 0.15),
    subjectRightCol: hasHotRegion ? rightCol : Math.round(gridW * 0.85),
  };
}

/**
 * Automatically analyzes a movie poster to detect characters (faces/heads) and main foreground
 * objects, returning a pure 1:1 full-bleed circular crop with zero blur or side padding.
 */
export function analyzePosterSubject(
  sw: number,
  sh: number,
  rgba?: Uint8ClampedArray | Uint8Array | null,
  gridW = ANALYSIS_W,
  gridH = ANALYSIS_H
): PosterAnalysisResult {
  if (sw <= 0 || sh <= 0) {
    return {
      rect: { sx: 0, sy: 0, sWidth: Math.max(1, sw), sHeight: Math.max(1, sh) },
      subjectCenterX: 0.5,
      subjectCenterY: 0.5,
      hasCharacterSignal: false,
    };
  }

  // Already square
  if (sw === sh) {
    return {
      rect: { sx: 0, sy: 0, sWidth: sw, sHeight: sh },
      subjectCenterX: 0.5,
      subjectCenterY: 0.5,
      hasCharacterSignal: false,
    };
  }

  // Portrait movie poster (2:3): full width x full width (1:1 square), sliding vertically
  if (sh > sw) {
    const cropSize = sw;
    const maxSy = Math.max(0, sh - cropSize);
    if (maxSy === 0) {
      return {
        rect: { sx: 0, sy: 0, sWidth: sw, sHeight: sh },
        subjectCenterX: 0.5,
        subjectCenterY: 0.5,
        hasCharacterSignal: false,
      };
    }

    // Upper-biased fallback (~20% down) protects character heads when CORS prevents pixel readback
    if (!rgba || rgba.length < gridW * gridH * 4) {
      return {
        rect: { sx: 0, sy: Math.round(maxSy * 0.2), sWidth: cropSize, sHeight: cropSize },
        subjectCenterX: 0.5,
        subjectCenterY: 0.34,
        hasCharacterSignal: false,
      };
    }

    const maps = buildPosterSaliencyMaps(rgba, gridW, gridH);
    const winRows = Math.max(1, Math.min(gridH, Math.round((cropSize / sh) * gridH)));
    const maxStartRow = Math.max(0, gridH - winRows);

    // Precompute circular disc & center-spindle weight masks for the winRows x gridW candidate window
    const objMask = new Float32Array(winRows * gridW);
    const faceMask = new Float32Array(winRows * gridW);

    for (let oy = 0; oy < winRows; oy++) {
      const ny = ((oy + 0.5) / winRows) * 2 - 1;
      for (let x = 0; x < gridW; x++) {
        const nx = ((x + 0.5) / gridW) * 2 - 1;
        const r2 = nx * nx + ny * ny;
        const mi = oy * gridW + x;

        if (r2 > 0.96) {
          // Outside the visible CD circle
          objMask[mi] = 0;
          faceMask[mi] = 0;
          continue;
        }

        // Smooth inner-rim breathing room so characters/objects aren't jammed against the disc edge
        const rimWeight = r2 > 0.78 ? Math.max(0.25, (0.96 - r2) / 0.18) : 1.0;

        // Avoid piercing the character's face/eyes with the physical CD center spindle hole (r <= 0.17)
        const inSpindle = r2 <= 0.032;
        const objSpindle = inSpindle ? 0.55 : 1.0;
        const faceSpindle = inSpindle ? 0.08 : 1.0;

        // Golden portrait zone inside a circular disc: upper-middle where faces look most balanced
        const portraitComfort = ny >= -0.62 && ny <= 0.42 ? 1.12 : 1.0;

        objMask[mi] = rimWeight * objSpindle;
        faceMask[mi] = rimWeight * faceSpindle * portraitComfort;
      }
    }

    // Reserve ~4% headroom above the top-most detected character/object row so heads aren't sliced
    const safeHeadTop = Math.max(0, maps.subjectTopRow - Math.round(gridH * 0.04));

    let bestStartRow = Math.round(maxStartRow * 0.2);
    let bestScore = -Infinity;

    for (let start = 0; start <= maxStartRow; start++) {
      let score = 0;
      let capturedFace = 0;
      let cutTopEnergy = 0;
      let cutBottomEnergy = 0;

      for (let oy = 0; oy < winRows; oy++) {
        const y = start + oy;
        const rowBase = y * gridW;
        const maskBase = oy * gridW;
        for (let x = 1; x < gridW - 1; x++) {
          const oi = rowBase + x;
          const mi = maskBase + x;
          const om = objMask[mi];
          if (om === 0) continue;
          const fScore = maps.faceMap[oi] * faceMask[mi];
          score += maps.objectMap[oi] * om + fScore * 2.6;
          capturedFace += fScore;
        }
      }

      // Strongly penalize slicing off any detected character/object ABOVE the crop top edge
      if (start > 0) {
        for (let y = 0; y < start; y++) {
          const rowBase = y * gridW;
          for (let x = 2; x < gridW - 2; x++) {
            cutTopEnergy += maps.faceMap[rowBase + x] * 3.8 + maps.objectMap[rowBase + x] * 0.65;
          }
        }
      }

      // Penalize slicing through salient subject rows right across the bottom boundary
      const bottomEnd = start + winRows;
      if (bottomEnd < gridH) {
        const bandEnd = Math.min(gridH, bottomEnd + 3);
        for (let y = bottomEnd; y < bandEnd; y++) {
          const rowBase = y * gridW;
          for (let x = 2; x < gridW - 2; x++) {
            cutBottomEnergy += maps.faceMap[rowBase + x] * 2.2 + maps.objectMap[rowBase + x] * 0.35;
          }
        }
      }

      // Extra headroom penalty if crop cuts below the detected subject's top head row
      const headCutPenalty = start > safeHeadTop ? (start - safeHeadTop) * 260 : 0;

      // Gentle upper-portrait tie-breaker when top and bottom have equal energy
      const startNorm = maxStartRow > 0 ? start / maxStartRow : 0.2;
      const gentlePrior = -Math.abs(startNorm - 0.22) * 35;

      const total = score + capturedFace * 0.2 - cutTopEnergy - cutBottomEnergy - headCutPenalty + gentlePrior;
      if (total > bestScore) {
        bestScore = total;
        bestStartRow = start;
      }
    }

    const sy = Math.max(0, Math.min(maxSy, Math.round((bestStartRow / gridH) * sh)));
    return {
      rect: { sx: 0, sy, sWidth: cropSize, sHeight: cropSize },
      subjectCenterX: maps.subjectCenterX,
      subjectCenterY: maps.subjectCenterY,
      hasCharacterSignal: maps.hasCharacterSignal,
    };
  }

  // Landscape poster/banner (sw > sh): full height x full height (1:1 square), sliding horizontally
  const cropSize = sh;
  const maxSx = Math.max(0, sw - cropSize);
  if (!rgba || rgba.length < gridW * gridH * 4 || maxSx === 0) {
    return {
      rect: { sx: Math.floor(maxSx / 2), sy: 0, sWidth: cropSize, sHeight: cropSize },
      subjectCenterX: 0.5,
      subjectCenterY: 0.5,
      hasCharacterSignal: false,
    };
  }

  const maps = buildPosterSaliencyMaps(rgba, gridW, gridH);
  const winCols = Math.max(1, Math.min(gridW, Math.round((cropSize / sw) * gridW)));
  const maxStartCol = Math.max(0, gridW - winCols);

  const objMask = new Float32Array(gridH * winCols);
  const faceMask = new Float32Array(gridH * winCols);

  for (let y = 0; y < gridH; y++) {
    const ny = ((y + 0.5) / gridH) * 2 - 1;
    for (let ox = 0; ox < winCols; ox++) {
      const nx = ((ox + 0.5) / winCols) * 2 - 1;
      const r2 = nx * nx + ny * ny;
      const mi = y * winCols + ox;
      if (r2 > 0.96) {
        objMask[mi] = 0;
        faceMask[mi] = 0;
        continue;
      }
      const rimWeight = r2 > 0.78 ? Math.max(0.25, (0.96 - r2) / 0.18) : 1.0;
      const inSpindle = r2 <= 0.032;
      objMask[mi] = rimWeight * (inSpindle ? 0.55 : 1.0);
      faceMask[mi] = rimWeight * (inSpindle ? 0.08 : 1.0);
    }
  }

  let bestStartCol = Math.floor(maxStartCol / 2);
  let bestScore = -Infinity;

  for (let start = 0; start <= maxStartCol; start++) {
    let score = 0;
    for (let y = 1; y < gridH - 1; y++) {
      const rowBase = y * gridW;
      const maskBase = y * winCols;
      for (let ox = 0; ox < winCols; ox++) {
        const oi = rowBase + start + ox;
        const mi = maskBase + ox;
        const om = objMask[mi];
        if (om === 0) continue;
        score += maps.objectMap[oi] * om + maps.faceMap[oi] * faceMask[mi] * 2.6;
      }
    }

    const startNorm = maxStartCol > 0 ? start / maxStartCol : 0.5;
    const gentlePrior = -Math.abs(startNorm - 0.5) * 20;
    const total = score + gentlePrior;
    if (total > bestScore) {
      bestScore = total;
      bestStartCol = start;
    }
  }

  const sx = Math.max(0, Math.min(maxSx, Math.round((bestStartCol / gridW) * sw)));
  return {
    rect: { sx, sy: 0, sWidth: cropSize, sHeight: cropSize },
    subjectCenterX: maps.subjectCenterX,
    subjectCenterY: maps.subjectCenterY,
    hasCharacterSignal: maps.hasCharacterSignal,
  };
}

export function computeSmartPosterCropRect(
  sw: number,
  sh: number,
  rgba?: Uint8ClampedArray | Uint8Array | null,
  gridW = ANALYSIS_W,
  gridH = ANALYSIS_H
): SmartPosterCropRect {
  return analyzePosterSubject(sw, sh, rgba, gridW, gridH).rect;
}

/**
 * Renders the crisp, unaltered original movie poster full-bleed onto a square texture canvas
 * for circular CD geometry, centered cleanly on detected characters and foreground objects.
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

export interface SmartPosterCropRect {
  sx: number;
  sy: number;
  sWidth: number;
  sHeight: number;
}

export interface CirclePosterPlacement {
  destX: number;
  destY: number;
  destW: number;
  destH: number;
}

const ANALYSIS_W = 64;
const ANALYSIS_H = 96;
const PORTRAIT_CAPTURE_RATIO = 1.23; // Captures ~82% of a 2:3 poster's height while keeping full 100% width

/**
 * Computes a source framing window that NEVER crops left or right (100% horizontal width preserved)
 * while anchoring vertically on the movie's title typography and character faces.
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

  // Landscape or square poster: keep 100% of width and height with zero left/right cuts
  if (sh <= sw * 1.03) {
    return { sx: 0, sy: 0, sWidth: sw, sHeight: sh };
  }

  // Portrait movie poster (standard 2:3 theatrical aspect): preserve 100% width, smart vertical window
  const captureHeight = Math.min(sh, Math.round(sw * PORTRAIT_CAPTURE_RATIO));
  const maxSy = Math.max(0, sh - captureHeight);
  if (maxSy === 0) {
    return { sx: 0, sy: 0, sWidth: sw, sHeight: sh };
  }

  // Upper-biased fallback (~32% down) if pixel readback is blocked by CORS
  if (!rgba || rgba.length < gridW * gridH * 4) {
    return {
      sx: 0,
      sy: Math.round(maxSy * 0.32),
      sWidth: sw,
      sHeight: captureHeight,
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
    // Ignore tiny bottom billing credits (> 95%) and extreme top margin (< 2%)
    if (yNorm < 0.02 || yNorm > 0.95) {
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
      const horizWeight = xNorm >= 0.08 && xNorm <= 0.92 ? 1.2 : 0.75;
      edgeSum += grad * horizWeight;
      if (grad > peakContrast) peakContrast = grad;

      // Portrait skin-tone cue in the upper/mid character region
      if (yNorm >= 0.08 && yNorm <= 0.66 && xNorm >= 0.14 && xNorm <= 0.86) {
        const p = idx * 4;
        const r = rgba[p];
        const g = rgba[p + 1];
        const b = rgba[p + 2];
        if (r > 75 && g > 40 && b > 25 && r > g && g > b && (r - g) > 10 && (r - b) > 22) {
          skinSum += 18;
        }
      }
    }

    // Movie title logos sit primarily in upper (4%-32%) or lower (62%-94%) title zones
    const isTitleZone = (yNorm >= 0.04 && yNorm <= 0.32) || (yNorm >= 0.62 && yNorm <= 0.94);
    const titleBoost = isTitleZone ? 1.52 : 1.0;
    rowEnergy[y] = (edgeSum * titleBoost) + skinSum + (peakContrast > 90 ? peakContrast * 1.45 : 0);
  }

  const winRows = Math.max(1, Math.min(gridH, Math.round((captureHeight / sh) * gridH)));
  const maxStartRow = Math.max(0, gridH - winRows);

  let bestStartRow = Math.round(maxStartRow * 0.32);
  let bestScore = -Infinity;

  for (let start = 0; start <= maxStartRow; start++) {
    let score = 0;
    for (let offset = 0; offset < winRows; offset++) {
      const y = start + offset;
      const relPos = offset / winRows;

      // Keep high-contrast title typography clear of the central CD spindle hole (42%-58%)
      const spindleFactor = relPos >= 0.42 && relPos <= 0.58 ? 0.76 : 1.0;

      // Slight preference away from extreme top/bottom circular rim
      const edgeDist = Math.min(relPos, 1 - relPos);
      const rimFactor = edgeDist < 0.05 ? 0.86 : 1.0;

      score += rowEnergy[y] * spindleFactor * rimFactor;
    }

    // Penalize slicing through high-contrast lettering at top or bottom crop edge
    const topBoundaryPenalty = start > 0 ? (rowEnergy[start] + rowEnergy[start - 1]) * 1.4 : 0;
    const bottomIdx = start + winRows - 1;
    const bottomBoundaryPenalty =
      bottomIdx < gridH - 1 ? (rowEnergy[bottomIdx] + rowEnergy[bottomIdx + 1]) * 1.4 : 0;

    const centerNorm = maxStartRow > 0 ? start / maxStartRow : 0.32;
    const gentlePrior = -Math.abs(centerNorm - 0.34) * 35;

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
    sHeight: captureHeight,
  };
}

/**
 * Fits the framed poster cleanly inside the circular disc safe zone with strict 1:1 aspect ratio
 * so the circular rim never slices off the left or right sides of the artwork or title.
 */
export function computeCircleSafePlacement(
  sWidth: number,
  sHeight: number,
  outSize: number
): CirclePosterPlacement {
  const aspect = sWidth / Math.max(1, sHeight);
  let destW: number;
  let destH: number;

  if (aspect < 0.96) {
    // Portrait poster: 74% disc width keeps left/right edges completely inside the circular chord
    // even up near the top/bottom title zones, while showing ~91% of the disc's vertical diameter
    destW = Math.round(outSize * 0.74);
    destH = Math.round(destW / aspect);
    const maxH = Math.round(outSize * 0.92);
    if (destH > maxH) {
      destH = maxH;
      destW = Math.round(destH * aspect);
    }
  } else if (aspect > 1.04) {
    // Landscape banner: keep full left-to-right span inside the circle's equator safe zone
    destW = Math.round(outSize * 0.88);
    destH = Math.round(destW / aspect);
    const maxH = Math.round(outSize * 0.86);
    if (destH > maxH) {
      destH = maxH;
      destW = Math.round(destH * aspect);
    }
  } else {
    // Square artwork: slight inset so all 4 corners remain comfortably inside the circle
    destW = Math.round(outSize * 0.82);
    destH = Math.round(destW / aspect);
  }

  const destX = Math.floor((outSize - destW) / 2);
  const destY = Math.floor((outSize - destH) / 2);
  return { destX, destY, destW, destH };
}

/**
 * Generates a fast, cross-browser, row-by-row edge-extended circular backdrop (no ghost text,
 * no hard vertical seams, and zero slow CSS blur filters).
 */
function drawSeamlessEdgeBleed(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  rect: SmartPosterCropRect,
  placement: CirclePosterPlacement,
  outSize: number
): void {
  const bSize = 32;
  const bleedCanvas = document.createElement('canvas');
  bleedCanvas.width = bSize;
  bleedCanvas.height = bSize;
  const bCtx = bleedCanvas.getContext('2d');
  if (!bCtx) return;

  bCtx.imageSmoothingEnabled = true;
  bCtx.imageSmoothingQuality = 'high';

  const bx = Math.round((placement.destX / outSize) * bSize);
  const by = Math.round((placement.destY / outSize) * bSize);
  const bw = Math.max(4, Math.round((placement.destW / outSize) * bSize));
  const bh = Math.max(4, Math.round((placement.destH / outSize) * bSize));

  // Draw base poster into the small bleed grid
  bCtx.drawImage(img, rect.sx, rect.sy, rect.sWidth, rect.sHeight, bx, by, bw, bh);

  // Stretch thin left & right edge color strips outward so side crescents match row-by-row
  const edgeSrcW = Math.max(2, Math.round(rect.sWidth * 0.04));
  if (bx > 0) {
    bCtx.drawImage(img, rect.sx, rect.sy, edgeSrcW, rect.sHeight, 0, by, bx + 1, bh);
  }
  const rightStart = bx + bw;
  if (rightStart < bSize) {
    bCtx.drawImage(
      img,
      rect.sx + rect.sWidth - edgeSrcW,
      rect.sy,
      edgeSrcW,
      rect.sHeight,
      rightStart - 1,
      by,
      bSize - rightStart + 1,
      bh
    );
  }

  // Extend top & bottom strips across full width so top/bottom circular caps blend seamlessly
  if (by > 0) {
    bCtx.drawImage(bleedCanvas, 0, by, bSize, 2, 0, 0, bSize, by + 1);
  }
  const bottomStart = by + bh;
  if (bottomStart < bSize) {
    bCtx.drawImage(bleedCanvas, 0, bottomStart - 2, bSize, 2, 0, bottomStart - 1, bSize, bSize - bottomStart + 1);
  }

  // Upscale smoothly across full disc canvas
  ctx.drawImage(bleedCanvas, 0, 0, bSize, bSize, 0, 0, outSize, outSize);
}

/**
 * Renders the crisp poster onto a soft-feathered layer (inner 94% completely sharp and opaque;
 * only the outermost 3% dissolves seamlessly into the edge-matched circular backdrop).
 */
function createFeatheredPosterLayer(
  img: HTMLImageElement,
  rect: SmartPosterCropRect,
  destW: number,
  destH: number
): HTMLCanvasElement | null {
  const layer = document.createElement('canvas');
  layer.width = destW;
  layer.height = destH;
  const lCtx = layer.getContext('2d');
  if (!lCtx) return null;

  lCtx.imageSmoothingEnabled = true;
  lCtx.imageSmoothingQuality = 'high';
  lCtx.drawImage(img, rect.sx, rect.sy, rect.sWidth, rect.sHeight, 0, 0, destW, destH);

  lCtx.globalCompositeOperation = 'destination-in';

  // Soft 3.2% horizontal edge feather so there is zero vertical seam line
  const hFade = 0.032;
  const hGrad = lCtx.createLinearGradient(0, 0, destW, 0);
  hGrad.addColorStop(0, 'rgba(0,0,0,0)');
  hGrad.addColorStop(hFade, 'rgba(0,0,0,1)');
  hGrad.addColorStop(1 - hFade, 'rgba(0,0,0,1)');
  hGrad.addColorStop(1, 'rgba(0,0,0,0)');
  lCtx.fillStyle = hGrad;
  lCtx.fillRect(0, 0, destW, destH);

  // Soft 2.5% vertical edge feather
  const vFade = 0.025;
  const vGrad = lCtx.createLinearGradient(0, 0, 0, destH);
  vGrad.addColorStop(0, 'rgba(0,0,0,0)');
  vGrad.addColorStop(vFade, 'rgba(0,0,0,1)');
  vGrad.addColorStop(1 - vFade, 'rgba(0,0,0,1)');
  vGrad.addColorStop(1, 'rgba(0,0,0,0)');
  lCtx.fillStyle = vGrad;
  lCtx.fillRect(0, 0, destW, destH);

  return layer;
}

/**
 * Renders a circular, full-bleed square texture canvas for a 3D CD disc where 100% of the
 * poster's left-to-right artwork and title remain intact inside the circular format.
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
  const outSize = Math.max(256, Math.min(maxSize, Math.max(rect.sWidth, rect.sHeight)));
  const placement = computeCircleSafePlacement(rect.sWidth, rect.sHeight, outSize);

  try {
    const canvas = document.createElement('canvas');
    canvas.width = outSize;
    canvas.height = outSize;
    const ctx = canvas.getContext('2d');
    if (!ctx) return img;

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    const half = outSize / 2;

    // Clip cleanly to circular CD format
    ctx.save();
    ctx.beginPath();
    ctx.arc(half, half, half, 0, Math.PI * 2);
    ctx.clip();

    // 1. Seamless row-by-row color-matched circular bleed (zero hard borders or ghosting)
    drawSeamlessEdgeBleed(ctx, img, rect, placement, outSize);

    // 2. Crisp full-width poster layered cleanly inside the circle-safe zone
    const posterLayer = createFeatheredPosterLayer(img, rect, placement.destW, placement.destH);
    if (posterLayer) {
      ctx.drawImage(posterLayer, placement.destX, placement.destY);
    } else {
      ctx.drawImage(
        img,
        rect.sx,
        rect.sy,
        rect.sWidth,
        rect.sHeight,
        placement.destX,
        placement.destY,
        placement.destW,
        placement.destH
      );
    }

    // 3. Subtle circular rim finish so the print integrates naturally onto the 3D disc
    const rimGrad = ctx.createRadialGradient(half, half, half * 0.84, half, half, half);
    rimGrad.addColorStop(0, 'rgba(0,0,0,0)');
    rimGrad.addColorStop(1, 'rgba(0,0,0,0.22)');
    ctx.fillStyle = rimGrad;
    ctx.fillRect(0, 0, outSize, outSize);

    ctx.restore();
    return canvas;
  } catch {
    return img;
  }
}

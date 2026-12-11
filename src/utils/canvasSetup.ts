// Canvas sizing that behaves the same on every browser.
// Sets BOTH bitmap size and CSS box explicitly so iOS WebKit never expands the canvas to 2x/3x.

export interface DprInputs {
  devicePixelRatio: number;
  coarsePointer: boolean;
  cores?: number;
  memoryGb?: number;
}

/** Pick a render scale: sharp on desktops, capped on touch devices, 1 on weak devices. */
export function pickCanvasDpr({ devicePixelRatio, coarsePointer, cores, memoryGb }: DprInputs): number {
  const dpr = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  const weak = (cores !== undefined && cores <= 4) || (memoryGb !== undefined && memoryGb <= 4);
  if (coarsePointer) return weak ? 1 : Math.min(dpr, 1.5);
  return Math.min(dpr, 2);
}

/** Read the current device characteristics (safe in browsers that lack some of these APIs). */
export function currentCanvasDpr(win: Window = window): number {
  const nav = win.navigator as Navigator & { deviceMemory?: number };
  return pickCanvasDpr({
    devicePixelRatio: win.devicePixelRatio,
    coarsePointer: !!win.matchMedia?.('(pointer: coarse)').matches,
    cores: nav.hardwareConcurrency,
    memoryGb: nav.deviceMemory
  });
}

export interface CanvasSize { cssWidth: number; cssHeight: number; dpr: number }

/**
 * Size a canvas to `cssWidth` x `cssHeight` CSS pixels at the given scale.
 * Sets BOTH the bitmap size and the CSS box, and scales the 2D context so callers draw in CSS pixels.
 */
export function configureCanvas(
  canvas: HTMLCanvasElement,
  cssWidth: number,
  cssHeight: number,
  dpr: number,
  ctx?: CanvasRenderingContext2D | null
): CanvasSize {
  const w = Math.max(1, Math.round(cssWidth));
  const h = Math.max(1, Math.round(cssHeight));
  canvas.width = Math.max(1, Math.round(w * dpr));
  canvas.height = Math.max(1, Math.round(h * dpr));
  canvas.style.width = `${w}px`;
  canvas.style.height = `${h}px`;
  if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { cssWidth: w, cssHeight: h, dpr };
}

/** Small poster for the intro (a 185px-wide thumbnail decodes much faster than w780). */
export function toThumbnailUrl(url: string, width = 185): string {
  return url.replace(/(image\.tmdb\.org\/t\/p\/)w\d+(\/)/, `$1w${width}$2`);
}

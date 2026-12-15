import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';

const ROOT = process.cwd();
const SRC_PNG = path.join(ROOT, 'public', 'vintage-camera.png');
const OUT_DIR = path.join(ROOT, 'public', 'camera');
const MANIFEST_PATH = path.join(ROOT, 'src', 'components', 'cameraAssetManifest.ts');

if (!fs.existsSync(SRC_PNG)) {
  console.log('[optimizeCameraAssets] public/vintage-camera.png already processed, skipping.');
  process.exit(0);
}

fs.mkdirSync(OUT_DIR, { recursive: true });

function splitLeftCenterU(v) {
  if (v <= 0.5) return 0.405;
  if (v >= 0.72) return 0.345;
  return 0.405 - ((v - 0.5) / 0.22) * 0.06;
}

function splitCenterRightU(v) {
  if (v <= 0.5) return 0.588;
  if (v >= 0.72) return 0.635;
  return 0.588 + ((v - 0.5) / 0.22) * 0.047;
}

function resizeBilinear(srcData, srcW, srcH, dstW, dstH) {
  const dst = new Uint8Array(dstW * dstH * 4);
  for (let y = 0; y < dstH; y++) {
    const sy = ((y + 0.5) * srcH) / dstH - 0.5;
    const y0 = Math.max(0, Math.min(srcH - 1, Math.floor(sy)));
    const y1 = Math.max(0, Math.min(srcH - 1, y0 + 1));
    const fy = Math.max(0, Math.min(1, sy - y0));

    for (let x = 0; x < dstW; x++) {
      const sx = ((x + 0.5) * srcW) / dstW - 0.5;
      const x0 = Math.max(0, Math.min(srcW - 1, Math.floor(sx)));
      const x1 = Math.max(0, Math.min(srcW - 1, x0 + 1));
      const fx = Math.max(0, Math.min(1, sx - x0));

      const i00 = (y0 * srcW + x0) * 4;
      const i10 = (y0 * srcW + x1) * 4;
      const i01 = (y1 * srcW + x0) * 4;
      const i11 = (y1 * srcW + x1) * 4;

      const w00 = (1 - fx) * (1 - fy);
      const w10 = fx * (1 - fy);
      const w01 = (1 - fx) * fy;
      const w11 = fx * fy;

      const o = (y * dstW + x) * 4;
      for (let c = 0; c < 4; c++) {
        dst[o + c] = Math.round(
          srcData[i00 + c] * w00 +
          srcData[i10 + c] * w10 +
          srcData[i01 + c] * w01 +
          srcData[i11 + c] * w11
        );
      }
    }
  }
  return dst;
}

function encodePngBuffer(width, height, rgba) {
  const png = new PNG({ width, height, colorType: 6 });
  png.data = Buffer.from(rgba);
  return PNG.sync.write(png, { deflateLevel: 9 });
}

const rawPng = PNG.sync.read(fs.readFileSync(SRC_PNG));
const scale = Math.min(1, 360 / Math.max(rawPng.width, rawPng.height));
const workW = Math.max(1, Math.round(rawPng.width * scale));
const workH = Math.max(1, Math.round(rawPng.height * scale));
const data = resizeBilinear(rawPng.data, rawPng.width, rawPng.height, workW, workH);
const total = workW * workH;

// 1. Edge flood-fill to remove outer white backdrop
const visited = new Uint8Array(total);
const queue = new Int32Array(total);
let head = 0;
let tail = 0;

const isBg = (idx) => {
  const o = idx * 4;
  if (data[o + 3] < 24) return true;
  const r = data[o], g = data[o + 1], b = data[o + 2];
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const luma = 0.299 * r + 0.587 * g + 0.114 * b;
  return luma > 228 && max - min < 28;
};

const push = (x, y) => {
  const idx = y * workW + x;
  if (!visited[idx] && isBg(idx)) {
    visited[idx] = 1;
    queue[tail++] = idx;
  }
};

for (let x = 0; x < workW; x++) { push(x, 0); push(x, workH - 1); }
for (let y = 1; y < workH - 1; y++) { push(0, y); push(workW - 1, y); }

while (head < tail) {
  const idx = queue[head++];
  data[idx * 4 + 3] = 0;
  const x = idx % workW;
  const y = (idx - x) / workW;
  if (x > 0) push(x - 1, y);
  if (x + 1 < workW) push(x + 1, y);
  if (y > 0) push(x, y - 1);
  if (y + 1 < workH) push(x, y + 1);
}

// Compute tight bounding box
let minX = workW, minY = workH, maxX = 0, maxY = 0;
for (let y = 0; y < workH; y++) {
  for (let x = 0; x < workW; x++) {
    if (data[(y * workW + x) * 4 + 3] > 28) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
}

const bboxW = Math.max(1, maxX - minX + 1);
const bboxH = Math.max(1, maxY - minY + 1);

// 2. Clean enclosed white gaps inside tripod slats & below matte box rods
for (let y = minY; y <= maxY; y++) {
  const v = (y - minY) / bboxH;
  for (let x = minX; x <= maxX; x++) {
    const o = (y * workW + x) * 4;
    if (data[o + 3] === 0) continue;
    const u = (x - minX) / bboxW;
    if (!(v > 0.47 || (v > 0.28 && v < 0.45 && u > 0.62))) continue;
    const r = data[o], g = data[o + 1], b = data[o + 2];
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const luma = 0.299 * r + 0.587 * g + 0.114 * b;
    if (luma > 232 && max - min < 24) data[o + 3] = 0;
  }
}

// 3. Soft edge defringing for clean dark-background compositing
const alphaSnap = new Uint8Array(total);
for (let i = 0; i < total; i++) alphaSnap[i] = data[i * 4 + 3];
for (let y = Math.max(1, minY); y < Math.min(workH - 1, maxY); y++) {
  for (let x = Math.max(1, minX); x < Math.min(workW - 1, maxX); x++) {
    const idx = y * workW + x;
    const a = alphaSnap[idx];
    if (a === 0) continue;
    if (
      alphaSnap[idx - 1] === 0 ||
      alphaSnap[idx + 1] === 0 ||
      alphaSnap[idx - workW] === 0 ||
      alphaSnap[idx + workW] === 0
    ) {
      const o = idx * 4;
      const r = data[o], g = data[o + 1], b = data[o + 2];
      const max = Math.max(r, g, b), min = Math.min(r, g, b);
      const luma = 0.299 * r + 0.587 * g + 0.114 * b;
      if (luma > 185 && max - min < 32) {
        const keep = Math.max(0, Math.min(1, (242 - luma) / 60));
        data[o + 3] = Math.round(a * keep);
        data[o] = Math.round(r * 0.55);
        data[o + 1] = Math.round(g * 0.52);
        data[o + 2] = Math.round(b * 0.48);
      }
    }
  }
}

// Tight cropped RGBA buffer resized to crisp 2x header sprite resolution (220px tall)
const tightRaw = new Uint8Array(bboxW * bboxH * 4);
for (let y = 0; y < bboxH; y++) {
  const srcRow = ((minY + y) * workW + minX) * 4;
  tightRaw.set(data.subarray(srcRow, srcRow + bboxW * 4), y * bboxW * 4);
}

const outH = 220;
const outW = Math.max(1, Math.round((bboxW / bboxH) * outH));
const tight = resizeBilinear(tightRaw, bboxW, bboxH, outW, outH);

const upper = new Uint8Array(outW * outH * 4);
const legLeft = new Uint8Array(outW * outH * 4);
const legCenter = new Uint8Array(outW * outH * 4);
const legRight = new Uint8Array(outW * outH * 4);
const belt = new Uint8Array(outW * outH * 4);

const bx1 = 0.238, by1 = 0.123, bdx = 0.312 - bx1, bdy = 0.192 - by1;
const blen2 = bdx * bdx + bdy * bdy;

for (let y = 0; y < outH; y++) {
  const v = y / outH;
  const lSplit = splitLeftCenterU(v);
  const rSplit = splitCenterRightU(v);
  for (let x = 0; x < outW; x++) {
    const o = (y * outW + x) * 4;
    const a = tight[o + 3];
    if (a === 0) continue;
    const u = x / outW;

    if (v <= 0.514) {
      upper[o] = tight[o]; upper[o + 1] = tight[o + 1]; upper[o + 2] = tight[o + 2]; upper[o + 3] = a;
    }
    if (v >= 0.498) {
      const dst = u < lSplit ? legLeft : u <= rSplit ? legCenter : legRight;
      dst[o] = tight[o]; dst[o + 1] = tight[o + 1]; dst[o + 2] = tight[o + 2]; dst[o + 3] = a;
    }
    if (v >= 0.08 && v <= 0.23 && u >= 0.19 && u <= 0.36) {
      const bt = Math.max(0, Math.min(1, ((u - bx1) * bdx + (v - by1) * bdy) / blen2));
      const px = bx1 + bt * bdx;
      const py = by1 + bt * bdy;
      if (Math.hypot((u - px) * 0.56, v - py) < 0.025) {
        belt[o] = tight[o]; belt[o + 1] = tight[o + 1]; belt[o + 2] = tight[o + 2]; belt[o + 3] = a;
      }
    }
  }
}

function extractDisc(uCenter, vCenter, ru, rv, dim = 96) {
  const out = new Uint8Array(dim * dim * 4);
  const cx = uCenter * outW;
  const cy = vCenter * outH;
  const rx = ru * outW;
  const ry = rv * outH;
  const half = dim / 2;

  for (let y = 0; y < dim; y++) {
    const ny = (y - half + 0.5) / (half * 0.96);
    for (let x = 0; x < dim; x++) {
      const nx = (x - half + 0.5) / (half * 0.96);
      const dist = Math.hypot(nx, ny);
      if (dist > 1) continue;
      const sx = Math.max(0, Math.min(outW - 1, Math.round(cx + nx * rx)));
      const sy = Math.max(0, Math.min(outH - 1, Math.round(cy + ny * ry)));
      const so = (sy * outW + sx) * 4;
      const doff = (y * dim + x) * 4;
      const feather = dist > 0.86 ? Math.max(0, (1 - dist) / 0.14) : 1;
      out[doff] = tight[so];
      out[doff + 1] = tight[so + 1];
      out[doff + 2] = tight[so + 2];
      out[doff + 3] = Math.round(tight[so + 3] * feather);
    }
  }
  return out;
}

const layers = {
  full: { w: outW, h: outH, rgba: tight },
  upper: { w: outW, h: outH, rgba: upper },
  legLeft: { w: outW, h: outH, rgba: legLeft },
  legCenter: { w: outW, h: outH, rgba: legCenter },
  legRight: { w: outW, h: outH, rgba: legRight },
  belt: { w: outW, h: outH, rgba: belt },
  reelFront: { w: 96, h: 96, rgba: extractDisc(0.504, 0.1, 0.118, 0.083, 96) },
  reelRear: { w: 84, h: 84, rgba: extractDisc(0.246, 0.125, 0.095, 0.071, 84) },
  pulley: { w: 48, h: 48, rgba: extractDisc(0.238, 0.123, 0.036, 0.024, 48) },
};

// Try converting to true WebP via Playwright Chromium if available; fall back seamlessly to compact PNG
let useWebp = false;
let browser = null;
try {
  const { chromium } = await import('playwright');
  browser = await chromium.launch({ headless: true });
  useWebp = true;
} catch {
  useWebp = false;
}

const ext = useWebp ? 'webp' : 'png';
let totalBytes = 0;

if (useWebp && browser) {
  const page = await browser.newPage();
  for (const [name, layer] of Object.entries(layers)) {
    const pngB64 = encodePngBuffer(layer.w, layer.h, layer.rgba).toString('base64');
    const webpDataUrl = await page.evaluate(async ({ b64, w, h }) => {
      const img = new Image();
      img.src = `data:image/png;base64,${b64}`;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      c.getContext('2d').drawImage(img, 0, 0);
      return c.toDataURL('image/webp', 0.84);
    }, { b64: pngB64, w: layer.w, h: layer.h });
    const webpBuf = Buffer.from(webpDataUrl.split(',')[1], 'base64');
    fs.writeFileSync(path.join(OUT_DIR, `${name}.webp`), webpBuf);
    totalBytes += webpBuf.length;
  }
  await browser.close();
} else {
  for (const [name, layer] of Object.entries(layers)) {
    const buf = encodePngBuffer(layer.w, layer.h, layer.rgba);
    fs.writeFileSync(path.join(OUT_DIR, `${name}.png`), buf);
    totalBytes += buf.length;
  }
}

const aspect = Number((outW / outH).toFixed(4));
const manifestTs = `export interface CameraReelMount {
  id: string;
  src: string;
  leftPct: number;
  topPct: number;
  widthPct: number;
  heightPct: number;
  speedRatio: number;
  zIndex: number;
}

export interface CameraLegMount {
  id: 'left' | 'center' | 'right';
  src: string;
  originX: string;
  originY: string;
  zIndex: number;
}

export interface CameraRigConfig {
  aspect: number;
  fallbackSrc: string;
  upperSrc: string;
  beltSrc: string;
  apertureLeftPct: number;
  apertureTopPct: number;
  tallyLeftPct: number;
  tallyTopPct: number;
  legs: CameraLegMount[];
  reels: CameraReelMount[];
}

export const DEFAULT_CAMERA_RIG: CameraRigConfig = {
  aspect: ${aspect},
  fallbackSrc: '/camera/full.${ext}',
  upperSrc: '/camera/upper.${ext}',
  beltSrc: '/camera/belt.${ext}',
  apertureLeftPct: 82,
  apertureTopPct: 26.5,
  tallyLeftPct: 49,
  tallyTopPct: 24.2,
  legs: [
    { id: 'left', src: '/camera/legLeft.${ext}', originX: '36.5%', originY: '50.5%', zIndex: 1 },
    { id: 'center', src: '/camera/legCenter.${ext}', originX: '50.5%', originY: '50.5%', zIndex: 2 },
    { id: 'right', src: '/camera/legRight.${ext}', originX: '60.5%', originY: '50.5%', zIndex: 1 },
  ],
  reels: [
    { id: 'rear-reel', src: '/camera/reelRear.${ext}', leftPct: 24.6, topPct: 12.5, widthPct: 19.0, heightPct: 14.2, speedRatio: 1.14, zIndex: 4 },
    { id: 'front-reel', src: '/camera/reelFront.${ext}', leftPct: 50.4, topPct: 10.0, widthPct: 23.6, heightPct: 16.6, speedRatio: 1.0, zIndex: 5 },
    { id: 'rear-pulley', src: '/camera/pulley.${ext}', leftPct: 23.8, topPct: 12.3, widthPct: 7.2, heightPct: 4.8, speedRatio: 1.65, zIndex: 7 },
  ],
};
`;

fs.writeFileSync(MANIFEST_PATH, manifestTs, 'utf8');
console.log(`[OK] Pre-processed camera into ${Object.keys(layers).length} ${ext.toUpperCase()} sprites (${(totalBytes / 1024).toFixed(1)} KB total, down from 1150 KB)`);
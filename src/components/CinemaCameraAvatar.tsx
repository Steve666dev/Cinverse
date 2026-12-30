import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { hasWebGL2Support } from '../utils/webgl';
import './CinemaCameraAvatar.css';

export type CameraLogoPhase = 'waiting' | 'walking' | 'powering' | 'projecting' | 'ready';

export interface CinemaCameraAvatarProps {
  size: number;
  phase: CameraLogoPhase;
  /** 0..1 progress while projecting letters left-to-right */
  projectProgress?: number;
  isHovered?: boolean;
  /** Increment for a crisp mechanical shutter flash + 3D showcase turn */
  flashSeq?: number;
  /** Interactive vertical aim (-1 top .. +1 bottom) synced with the unified projector beam */
  aimY?: number;
}

interface SpringState {
  val: number;
  vel: number;
}

function stepSpring(s: SpringState, target: number, stiffness: number, damping: number, dt: number): number {
  const force = (target - s.val) * stiffness;
  s.vel = (s.vel + force * dt) * Math.exp(-damping * dt);
  s.val += s.vel * dt;
  return s.val;
}

interface ProcessedCameraAssets {
  aspect: number;
  upperBodyTex: THREE.CanvasTexture;
  leftLegTex: THREE.CanvasTexture;
  centerLegTex: THREE.CanvasTexture;
  rightLegTex: THREE.CanvasTexture;
  frontReelTex: THREE.CanvasTexture;
  rearReelTex: THREE.CanvasTexture;
  rearBeltTex: THREE.CanvasTexture;
  rearPulleyTex: THREE.CanvasTexture;
  governorTex: THREE.CanvasTexture;
  beamTex: THREE.CanvasTexture;
  glowTex: THREE.CanvasTexture;
}

function splitLeftCenterU(v: number): number {
  if (v <= 0.5) return 0.405;
  if (v >= 0.72) return 0.345;
  const t = (v - 0.5) / 0.22;
  return 0.405 - t * 0.06;
}

function splitCenterRightU(v: number): number {
  if (v <= 0.5) return 0.588;
  if (v >= 0.72) return 0.635;
  const t = (v - 0.5) / 0.22;
  return 0.588 + t * 0.047;
}

function makeCanvasTexture(canvas: HTMLCanvasElement): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createBeamTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 256;
  const ctx = c.getContext('2d');
  if (ctx) {
    const g = ctx.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, 'rgba(255, 236, 182, 0.88)');
    g.addColorStop(0.28, 'rgba(255, 218, 148, 0.42)');
    g.addColorStop(0.68, 'rgba(255, 200, 122, 0.09)');
    g.addColorStop(1, 'rgba(255, 190, 110, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 256);
  }
  return makeCanvasTexture(c);
}

function createGlowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
    g.addColorStop(0, 'rgba(255, 248, 228, 0.98)');
    g.addColorStop(0.35, 'rgba(255, 238, 196, 0.56)');
    g.addColorStop(0.72, 'rgba(255, 232, 180, 0.14)');
    g.addColorStop(1, 'rgba(255, 228, 172, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
  }
  return makeCanvasTexture(c);
}

/**
 * Cleans white/near-white background via edge flood-fill + tripod-slat interior gap cleanup +
 * dark-background defringing, crops tightly, and extracts articulated layers & circling reels.
 */
function processCameraArtwork(img: HTMLImageElement): ProcessedCameraAssets {
  const maxDim = 360;
  const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
  const srcW = Math.max(1, Math.round((img.naturalWidth || 512) * scale));
  const srcH = Math.max(1, Math.round((img.naturalHeight || 512) * scale));

  const work = document.createElement('canvas');
  work.width = srcW;
  work.height = srcH;
  const wCtx = work.getContext('2d', { willReadFrequently: true });
  if (!wCtx) {
    throw new Error('Canvas 2D context unavailable');
  }
  wCtx.drawImage(img, 0, 0, srcW, srcH);

  const imgData = wCtx.getImageData(0, 0, srcW, srcH);
  const data = imgData.data;
  const total = srcW * srcH;

  // 1. Edge flood-fill to remove connected outer white/transparent backdrop cleanly
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  const isBgCandidate = (idx: number): boolean => {
    const o = idx * 4;
    const a = data[o + 3];
    if (a < 24) return true;
    const r = data[o];
    const g = data[o + 1];
    const b = data[o + 2];
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const luma = 0.299 * r + 0.587 * g + 0.114 * b;
    return luma > 228 && max - min < 28;
  };

  const pushIfBg = (x: number, y: number) => {
    const idx = y * srcW + x;
    if (visited[idx]) return;
    if (isBgCandidate(idx)) {
      visited[idx] = 1;
      queue[tail++] = idx;
    }
  };

  for (let x = 0; x < srcW; x++) {
    pushIfBg(x, 0);
    pushIfBg(x, srcH - 1);
  }
  for (let y = 1; y < srcH - 1; y++) {
    pushIfBg(0, y);
    pushIfBg(srcW - 1, y);
  }

  while (head < tail) {
    const idx = queue[head++];
    data[idx * 4 + 3] = 0;
    const x = idx % srcW;
    const y = (idx - x) / srcW;
    if (x > 0) pushIfBg(x - 1, y);
    if (x + 1 < srcW) pushIfBg(x + 1, y);
    if (y > 0) pushIfBg(x, y - 1);
    if (y + 1 < srcH) pushIfBg(x, y + 1);
  }

  // Compute tight bounding box of remaining opaque artwork
  let minX = srcW;
  let minY = srcH;
  let maxX = 0;
  let maxY = 0;
  for (let y = 0; y < srcH; y++) {
    for (let x = 0; x < srcW; x++) {
      if (data[(y * srcW + x) * 4 + 3] > 28) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX <= minX || maxY <= minY) {
    minX = 0;
    minY = 0;
    maxX = srcW - 1;
    maxY = srcH - 1;
  }

  const bboxW = maxX - minX + 1;
  const bboxH = maxY - minY + 1;

  // 2. Remove enclosed pure-white gaps inside the twin-slat wooden tripod legs & beneath matte box rods
  for (let y = minY; y <= maxY; y++) {
    const v = (y - minY) / bboxH;
    for (let x = minX; x <= maxX; x++) {
      const o = (y * srcW + x) * 4;
      if (data[o + 3] === 0) continue;
      const u = (x - minX) / bboxW;
      const inTripodGaps = v > 0.47;
      const inRodGaps = v > 0.28 && v < 0.45 && u > 0.62;
      if (!inTripodGaps && !inRodGaps) continue;

      const r = data[o];
      const g = data[o + 1];
      const b = data[o + 2];
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const luma = 0.299 * r + 0.587 * g + 0.114 * b;
      if (luma > 234 && max - min < 22) {
        data[o + 3] = 0;
      }
    }
  }

  // 3. Soft edge defringing so no white halo appears against Cinverse's dark header
  const alphaCopy = new Uint8Array(total);
  for (let i = 0; i < total; i++) alphaCopy[i] = data[i * 4 + 3];

  for (let y = Math.max(1, minY); y < Math.min(srcH - 1, maxY); y++) {
    for (let x = Math.max(1, minX); x < Math.min(srcW - 1, maxX); x++) {
      const idx = y * srcW + x;
      const a = alphaCopy[idx];
      if (a === 0) continue;
      const nearClear =
        alphaCopy[idx - 1] === 0 ||
        alphaCopy[idx + 1] === 0 ||
        alphaCopy[idx - srcW] === 0 ||
        alphaCopy[idx + srcW] === 0;
      if (!nearClear) continue;

      const o = idx * 4;
      const r = data[o];
      const g = data[o + 1];
      const b = data[o + 2];
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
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

  wCtx.putImageData(imgData, 0, 0);

  // Tightly cropped clean master artwork
  const tight = document.createElement('canvas');
  tight.width = bboxW;
  tight.height = bboxH;
  const tCtx = tight.getContext('2d', { willReadFrequently: true });
  if (!tCtx) {
    throw new Error('Canvas 2D context unavailable');
  }
  tCtx.drawImage(work, minX, minY, bboxW, bboxH, 0, 0, bboxW, bboxH);
  const tightData = tCtx.getImageData(0, 0, bboxW, bboxH);

  // Extract spinning reel discs directly from the exact artwork
  const extractSpinningDisc = (
    uCenter: number,
    vCenter: number,
    ru: number,
    rv: number,
    rimNotches: number,
    emphasizeMotion: boolean
  ): THREE.CanvasTexture => {
    const dim = 128;
    const c = document.createElement('canvas');
    c.width = dim;
    c.height = dim;
    const ctx = c.getContext('2d');
    if (ctx) {
      const cx = uCenter * bboxW;
      const cy = vCenter * bboxH;
      const rx = ru * bboxW;
      const ry = rv * bboxH;

      ctx.save();
      ctx.beginPath();
      ctx.arc(dim / 2, dim / 2, dim * 0.485, 0, Math.PI * 2);
      ctx.clip();

      ctx.drawImage(tight, cx - rx, cy - ry, rx * 2, ry * 2, 0, 0, dim, dim);

      if (emphasizeMotion) {
        const sheen = ctx.createConicGradient(0, dim / 2, dim / 2);
        sheen.addColorStop(0, 'rgba(255, 224, 158, 0.22)');
        sheen.addColorStop(0.18, 'rgba(255, 224, 158, 0.0)');
        sheen.addColorStop(0.5, 'rgba(18, 14, 10, 0.16)');
        sheen.addColorStop(0.68, 'rgba(255, 218, 142, 0.18)');
        sheen.addColorStop(1, 'rgba(255, 224, 158, 0.22)');
        ctx.fillStyle = sheen;
        ctx.fillRect(0, 0, dim, dim);

        for (let i = 0; i < rimNotches; i++) {
          const ang = (i / rimNotches) * Math.PI * 2;
          const bx = dim / 2 + Math.cos(ang) * (dim * 0.34);
          const by = dim / 2 + Math.sin(ang) * (dim * 0.34);
          ctx.fillStyle = 'rgba(232, 190, 112, 0.55)';
          ctx.beginPath();
          ctx.arc(bx, by, 2.8, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();

      ctx.globalCompositeOperation = 'destination-in';
      const mask = ctx.createRadialGradient(dim / 2, dim / 2, dim * 0.42, dim / 2, dim / 2, dim * 0.495);
      mask.addColorStop(0, 'rgba(255,255,255,1)');
      mask.addColorStop(0.84, 'rgba(255,255,255,0.96)');
      mask.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = mask;
      ctx.fillRect(0, 0, dim, dim);
    }
    return makeCanvasTexture(c);
  };

  // Single fused pass builds upperBody, 3 tripod legs, and rear drive belt (5x faster than separate scans)
  const makeBlankLayer = () => {
    const c = document.createElement('canvas');
    c.width = bboxW;
    c.height = bboxH;
    const ctx = c.getContext('2d')!;
    const out = ctx.createImageData(bboxW, bboxH);
    return { c, ctx, out, dst: out.data };
  };

  const upperL = makeBlankLayer();
  const leftL = makeBlankLayer();
  const centerL = makeBlankLayer();
  const rightL = makeBlankLayer();
  const beltL = makeBlankLayer();

  const src = tightData.data;
  const bx1 = 0.238;
  const by1 = 0.123;
  const bdx = 0.312 - bx1;
  const bdy = 0.192 - by1;
  const blen2 = bdx * bdx + bdy * bdy;

  for (let y = 0; y < bboxH; y++) {
    const v = y / bboxH;
    const leftSplit = splitLeftCenterU(v);
    const rightSplit = splitCenterRightU(v);
    const inUpper = v <= 0.514;
    const inLegs = v >= 0.498;
    const inBeltY = v >= 0.08 && v <= 0.23;

    for (let x = 0; x < bboxW; x++) {
      const o = (y * bboxW + x) * 4;
      const a = src[o + 3];
      if (a === 0) continue;

      const u = x / bboxW;
      const r = src[o];
      const g = src[o + 1];
      const b = src[o + 2];

      if (inUpper) {
        upperL.dst[o] = r;
        upperL.dst[o + 1] = g;
        upperL.dst[o + 2] = b;
        upperL.dst[o + 3] = a;
      }

      if (inLegs) {
        const target = u < leftSplit ? leftL.dst : u <= rightSplit ? centerL.dst : rightL.dst;
        target[o] = r;
        target[o + 1] = g;
        target[o + 2] = b;
        target[o + 3] = a;
      }

      if (inBeltY && u >= 0.19 && u <= 0.36) {
        const bt = Math.max(0, Math.min(1, ((u - bx1) * bdx + (v - by1) * bdy) / blen2));
        const px = bx1 + bt * bdx;
        const py = by1 + bt * bdy;
        if (Math.hypot((u - px) * 0.56, v - py) < 0.025) {
          beltL.dst[o] = r;
          beltL.dst[o + 1] = g;
          beltL.dst[o + 2] = b;
          beltL.dst[o + 3] = a;
        }
      }
    }
  }

  upperL.ctx.putImageData(upperL.out, 0, 0);
  leftL.ctx.putImageData(leftL.out, 0, 0);
  centerL.ctx.putImageData(centerL.out, 0, 0);
  rightL.ctx.putImageData(rightL.out, 0, 0);
  beltL.ctx.putImageData(beltL.out, 0, 0);

  const upperBodyTex = makeCanvasTexture(upperL.c);
  const leftLegTex = makeCanvasTexture(leftL.c);
  const centerLegTex = makeCanvasTexture(centerL.c);
  const rightLegTex = makeCanvasTexture(rightL.c);
  const rearBeltTex = makeCanvasTexture(beltL.c);

  // Extract spinning reel discs directly from the exact artwork
  const frontReelTex = extractSpinningDisc(0.504, 0.1, 0.118, 0.083, 4, true);
  const rearReelTex = extractSpinningDisc(0.246, 0.125, 0.095, 0.071, 5, true);
  const rearPulleyTex = extractSpinningDisc(0.238, 0.123, 0.036, 0.024, 6, false);
  const governorTex = extractSpinningDisc(0.433, 0.329, 0.03, 0.019, 6, false);

  return {
    aspect: bboxW / bboxH,
    upperBodyTex,
    leftLegTex,
    centerLegTex,
    rightLegTex,
    frontReelTex,
    rearReelTex,
    rearBeltTex,
    rearPulleyTex,
    governorTex,
    beamTex: createBeamTexture(),
    glowTex: createGlowTexture(),
  };
}

export const CinemaCameraAvatar: React.FC<CinemaCameraAvatarProps> = ({
  size,
  phase,
  projectProgress = 0,
  isHovered = false,
  flashSeq = 0,
  aimY = 0,
}) => {
  const shellRef = useRef<HTMLSpanElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [fallbackMode, setFallbackMode] = useState(false);

  const propsRef = useRef({ phase, projectProgress, isHovered, aimY });
  useEffect(() => {
    propsRef.current = { phase, projectProgress, isHovered, aimY };
  }, [phase, projectProgress, isHovered, aimY]);

  const flashPulseRef = useRef({ active: false, startAt: 0 });
  const prevFlashSeqRef = useRef(flashSeq);
  useEffect(() => {
    if (flashSeq !== prevFlashSeqRef.current) {
      prevFlashSeqRef.current = flashSeq;
      if (flashSeq > 0) {
        flashPulseRef.current = { active: true, startAt: performance.now() };
      }
    }
  }, [flashSeq]);

  // 2.35x transparent overscan canvas guarantees zero clipping during tripod strides & 3D turns
  const overscanPx = Math.round(size * 2.45);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let cancelled = false;
    let renderer: THREE.WebGLRenderer | null = null;
    let rafId = 0;
    let io: IntersectionObserver | null = null;
    let cleanupListeners: (() => void) | null = null;
    let scene: THREE.Scene | null = null;
    let assets: ProcessedCameraAssets | null = null;

    const img = new Image();
    img.decoding = 'async';
    const startLoadTimer = setTimeout(() => {
      if (!cancelled) img.src = '/vintage-camera.png';
    }, propsRef.current.phase === 'waiting' ? 450 : 0);

    img.onerror = () => {
      if (!cancelled) queueMicrotask(() => setFallbackMode(true));
    };

    img.onload = () => {
      if (cancelled) return;
      if (!hasWebGL2Support()) {
        queueMicrotask(() => setFallbackMode(true));
        return;
      }

      try {
        renderer = new THREE.WebGLRenderer({
          canvas,
          alpha: true,
          antialias: true,
          powerPreference: 'high-performance',
          premultipliedAlpha: true,
        });
      } catch {
        queueMicrotask(() => setFallbackMode(true));
        return;
      }

      const onContextLost = (e: Event) => {
        e.preventDefault();
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
        if (!cancelled) {
          queueMicrotask(() => setFallbackMode(true));
        }
      };
      canvas.addEventListener('webglcontextlost', onContextLost, false);
      const prevCleanup = cleanupListeners;
      cleanupListeners = () => {
        canvas.removeEventListener('webglcontextlost', onContextLost, false);
        prevCleanup?.();
      };

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      renderer.setPixelRatio(dpr);
      renderer.setSize(overscanPx, overscanPx, false);
      renderer.setClearColor(0x000000, 0);
      renderer.outputColorSpace = THREE.SRGBColorSpace;

      try {
        assets = processCameraArtwork(img);
      } catch {
        queueMicrotask(() => setFallbackMode(true));
        return;
      }

      scene = new THREE.Scene();

      // True 3D perspective camera framing the entire vintage camera + tall tripod cleanly
      const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 30);
      camera.position.set(0, 0.08, 9.5);
      camera.lookAt(0, 0.0, 0);

      const H = 2.42;
      const W = H * assets.aspect;
      const toX = (u: number) => (u - 0.5) * W;
      const toY = (v: number) => (0.5 - v) * H;

      const root = new THREE.Group();
      scene.add(root);

      // Helper to build a solid multi-slice 3D depth card so yaw/pitch reveals sculptural thickness
      const buildExtrudedCard = (
        tex: THREE.CanvasTexture,
        depthThickness: number,
        slices: number,
        pivotU: number,
        pivotV: number
      ): THREE.Group => {
        const group = new THREE.Group();
        const geo = new THREE.PlaneGeometry(W, H);
        geo.translate(-toX(pivotU), -toY(pivotV), 0);

        for (let i = slices; i >= 1; i--) {
          const z = -(i / slices) * depthThickness;
          const shade = 0.24 + (1 - i / slices) * 0.26;
          const backMat = new THREE.MeshBasicMaterial({
            map: tex,
            color: new THREE.Color(shade * 1.06, shade * 0.94, shade * 0.78),
            transparent: true,
            alphaTest: 0.16,
            side: THREE.DoubleSide,
          });
          const sliceMesh = new THREE.Mesh(geo, backMat);
          sliceMesh.position.z = z;
          group.add(sliceMesh);
        }

        const frontMat = new THREE.MeshBasicMaterial({
          map: tex,
          transparent: true,
          alphaTest: 0.04,
          side: THREE.DoubleSide,
        });
        const frontMesh = new THREE.Mesh(geo, frontMat);
        frontMesh.position.z = 0;
        group.add(frontMesh);

        return group;
      };

      // ── 1. ARTICULATED 3D TRIPOD LEGS (each pivots around its exact brass crown joint!) ──
      const leftLegPivot = new THREE.Group();
      leftLegPivot.position.set(toX(0.365), toY(0.505), -0.025);
      leftLegPivot.add(buildExtrudedCard(assets.leftLegTex, 0.065, 2, 0.365, 0.505));
      root.add(leftLegPivot);

      const centerLegPivot = new THREE.Group();
      centerLegPivot.position.set(toX(0.505), toY(0.505), 0.03);
      centerLegPivot.add(buildExtrudedCard(assets.centerLegTex, 0.075, 2, 0.505, 0.505));
      root.add(centerLegPivot);

      const rightLegPivot = new THREE.Group();
      rightLegPivot.position.set(toX(0.605), toY(0.505), -0.025);
      rightLegPivot.add(buildExtrudedCard(assets.rightLegTex, 0.065, 2, 0.605, 0.505));
      root.add(rightLegPivot);

      // ── 2. UPPER CAMERA HEAD & MAGAZINES (pivots around tripod yoke collar for 3D tilt/pan) ──
      const headPivot = new THREE.Group();
      headPivot.position.set(toX(0.505), toY(0.495), 0.01);
      headPivot.add(buildExtrudedCard(assets.upperBodyTex, 0.11, 3, 0.505, 0.495));
      root.add(headPivot);

      // Helper to mount a continuously circling perspective-matched reel disc onto headPivot
      const mountCirclingReel = (
        tex: THREE.CanvasTexture,
        uCenter: number,
        vCenter: number,
        ru: number,
        rv: number,
        zOffset: number
      ): THREE.Mesh => {
        const wrapper = new THREE.Group();
        wrapper.position.set(toX(uCenter) - toX(0.505), toY(vCenter) - toY(0.495), zOffset);
        wrapper.scale.set(ru * W, rv * H, 1);

        const discGeo = new THREE.CircleGeometry(1, 40);
        const discMat = new THREE.MeshBasicMaterial({
          map: tex,
          transparent: true,
          depthWrite: false,
        });
        const discMesh = new THREE.Mesh(discGeo, discMat);
        wrapper.add(discMesh);
        headPivot.add(wrapper);
        return discMesh;
      };

      // Front (large) circling reel
      const frontReelDisc = mountCirclingReel(assets.frontReelTex, 0.504, 0.1, 0.118, 0.083, 0.022);

      // Rear (smaller) circling reel + static diagonal drive belt overlay + circling 6-spoke pulley
      const rearReelDisc = mountCirclingReel(assets.rearReelTex, 0.246, 0.125, 0.095, 0.071, 0.012);

      const beltGeo = new THREE.PlaneGeometry(W, H);
      beltGeo.translate(-toX(0.505), -toY(0.495), 0);
      const beltMat = new THREE.MeshBasicMaterial({
        map: assets.rearBeltTex,
        transparent: true,
        depthWrite: false,
      });
      const beltMesh = new THREE.Mesh(beltGeo, beltMat);
      beltMesh.position.z = 0.02;
      headPivot.add(beltMesh);

      const rearPulleyDisc = mountCirclingReel(assets.rearPulleyTex, 0.238, 0.123, 0.036, 0.024, 0.028);

      // Side 8-spoke brass governor wheel
      const governorDisc = mountCirclingReel(assets.governorTex, 0.433, 0.329, 0.03, 0.019, 0.026);

      // ── 3. VOLUMETRIC GOLDEN 3D PROJECTOR BEAM, LENS GLOW & AMBER TALLY LAMP ──
      const beamMat = new THREE.MeshBasicMaterial({
        map: assets.beamTex,
        color: 0xffdc96,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const beamGeo = new THREE.CylinderGeometry(0.09, 0.34, 1.05, 24, 1, true);
      beamGeo.translate(0, -0.525, 0);
      const beamMesh = new THREE.Mesh(beamGeo, beamMat);
      beamMesh.rotation.z = Math.PI / 2 - 0.04;
      beamMesh.position.set(toX(0.83) - toX(0.505), toY(0.266) - toY(0.495), 0.04);
      beamMesh.visible = false;
      headPivot.add(beamMesh);

      const lensGlowMat = new THREE.MeshBasicMaterial({
        map: assets.glowTex,
        color: 0xfff3d4,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const lensGlow = new THREE.Mesh(new THREE.PlaneGeometry(0.38, 0.38), lensGlowMat);
      lensGlow.position.set(toX(0.82) - toX(0.505), toY(0.264) - toY(0.495), 0.045);
      headPivot.add(lensGlow);

      const tallyGlowMat = new THREE.MeshBasicMaterial({
        map: assets.glowTex,
        color: 0xff7b28,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const tallyGlow = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.22), tallyGlowMat);
      tallyGlow.position.set(toX(0.49) - toX(0.505), toY(0.242) - toY(0.495), 0.045);
      headPivot.add(tallyGlow);

      // Live cursor tracking for true 3D spatial parallax once settled
      const pointerTarget = { nx: 0, ny: 0, active: false };
      const onPointerMove = (e: PointerEvent) => {
        if (e.pointerType === 'touch') return;
        const host = shellRef.current;
        if (!host) return;
        const rect = host.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) return;
        const cx = rect.left + rect.width * 0.5;
        const cy = rect.top + rect.height * 0.5;
        const radius = Math.max(260, window.innerWidth * 0.3);
        pointerTarget.nx = Math.max(-1, Math.min(1, (e.clientX - cx) / radius));
        pointerTarget.ny = Math.max(-1, Math.min(1, (e.clientY - cy) / radius));
        pointerTarget.active = true;
      };
      const onPointerLeave = () => {
        pointerTarget.active = false;
      };

      window.addEventListener('pointermove', onPointerMove, { passive: true });
      document.documentElement.addEventListener('mouseleave', onPointerLeave);
      const prevWebglCleanup = cleanupListeners;

      cleanupListeners = () => {

        prevWebglCleanup?.();
        window.removeEventListener('pointermove', onPointerMove);
        document.documentElement.removeEventListener('mouseleave', onPointerLeave);
      };

      let isIntersecting = true;
      if (typeof IntersectionObserver === 'function' && shellRef.current) {
        io = new IntersectionObserver((entries) => {
          isIntersecting = entries[0]?.isIntersecting ?? true;
        });
        io.observe(shellRef.current);
      }

      const reduceMotion = Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

      // Spring-damped 3D motion channels
      const yawSpring: SpringState = { val: 0, vel: 0 };
      const pitchSpring: SpringState = { val: 0, vel: 0 };
      const rollSpring: SpringState = { val: 0, vel: 0 };
      const headPitchSpring: SpringState = { val: 0, vel: 0 };
      const scaleYSpring: SpringState = { val: 1, vel: 0 };

      let walkPhase = 0;
      let reelSpeed = 0;
      let reelAngle = 0;
      let prevPhase: CameraLogoPhase = propsRef.current.phase;
      let phaseEnteredAt = performance.now();
      let lastNow = performance.now();

      const animate = (now: number) => {
        if (cancelled || !renderer || !scene) return;
        rafId = requestAnimationFrame(animate);
        if (document.hidden || !isIntersecting || propsRef.current.phase === 'waiting') {
          lastNow = now;
          return;
        }

        const dt = Math.min(0.045, Math.max(0.001, (now - lastNow) / 1000));
        lastNow = now;
        const p = propsRef.current;
        const t = now * 0.001;

        if (p.phase !== prevPhase) {
          prevPhase = p.phase;
          phaseEnteredAt = now;
          if (p.phase === 'powering' && !reduceMotion) {
            scaleYSpring.vel = -2.1;
            headPitchSpring.vel = -2.2;
            yawSpring.vel = -2.8;
          }
        }
        const phaseElapsed = (now - phaseEnteredAt) * 0.001;

        let extraFlash = 0;
        let showcaseYaw = 0;
        if (flashPulseRef.current.active && !reduceMotion) {
          const el = (now - flashPulseRef.current.startAt) / 680;
          if (el >= 1) {
            flashPulseRef.current.active = false;
          } else {
            extraFlash = Math.exp(-el * 3.8);
            showcaseYaw = Math.sin(el * Math.PI * 2) * 0.22;
            if (el < 0.08) scaleYSpring.vel = -1.6;
          }
        }

        // 1. Articulated 3-Leg Tripod Stride + 3D Body Sway
        let strideBob = 0;
        let targetYaw = 0;
        let targetPitch = 0;
        let targetRoll = 0;
        let targetHeadPitch = 0;

        if (p.phase === 'walking' && !reduceMotion) {
          walkPhase += dt * 12.6;
          const stepSin = Math.sin(walkPhase);
          const stepCos = Math.cos(walkPhase);

          strideBob = Math.pow(Math.abs(stepSin), 0.78) * 0.14;
          targetYaw = 0.08 + stepSin * 0.22;
          targetPitch = 0.05 + stepCos * 0.04;
          targetRoll = -0.05 + stepSin * 0.075;
          targetHeadPitch = -0.06 + stepCos * 0.03;

          const sL = Math.sin(walkPhase);
          const sR = Math.sin(walkPhase + Math.PI);
          const sC = Math.sin(walkPhase + Math.PI * 0.55);

          leftLegPivot.rotation.z = sL * 0.34;
          leftLegPivot.rotation.x = Math.max(0, sL) * 0.18;

          rightLegPivot.rotation.z = sR * 0.34;
          rightLegPivot.rotation.x = Math.max(0, sR) * 0.18;

          centerLegPivot.rotation.z = sC * 0.28;
          centerLegPivot.rotation.x = -Math.max(0, sC) * 0.16;
        } else {
          const settle = Math.min(1, dt * 13);
          const legs = [leftLegPivot, centerLegPivot, rightLegPivot];
          for (let i = 0; i < legs.length; i++) {
            const hoverVib = p.isHovered && !reduceMotion ? Math.sin(t * 7 + i * 2.1) * 0.018 : 0;
            legs[i].rotation.z += (hoverVib - legs[i].rotation.z) * settle;
            legs[i].rotation.x += (0 - legs[i].rotation.x) * settle;
          }

          if (p.phase === 'powering') {
            targetYaw = -0.14;
            targetPitch = -0.04;
            targetHeadPitch = 0.06;
          } else if (p.phase === 'projecting') {
            targetYaw = -0.18 + (p.projectProgress - 0.5) * 0.26;
            targetPitch = -0.02 + Math.sin(t * 24) * 0.008;
            targetRoll = (p.projectProgress - 0.5) * -0.03;
            targetHeadPitch = 0.035;
          } else {
            targetYaw =
              (p.isHovered
                ? -0.18
                : pointerTarget.active
                ? pointerTarget.nx * 0.24
                : Math.sin(t * 0.85) * 0.11) + showcaseYaw;
            targetPitch = p.isHovered
              ? -0.05
              : pointerTarget.active
              ? pointerTarget.ny * 0.14
              : Math.sin(t * 1.15) * 0.035;
            targetRoll = pointerTarget.active ? -pointerTarget.nx * 0.04 : Math.sin(t * 0.65) * 0.02;
            targetHeadPitch = p.isHovered ? -p.aimY * 0.14 + 0.025 : pointerTarget.active ? -pointerTarget.ny * 0.06 : 0;
          }
        }

        const curYaw = stepSpring(yawSpring, targetYaw, 56, 9.0, dt);
        const curPitch = stepSpring(pitchSpring, targetPitch, 60, 9.0, dt);
        const curRoll = stepSpring(rollSpring, targetRoll, 64, 9.2, dt);
        const curHeadPitch = stepSpring(headPitchSpring, targetHeadPitch, 72, 9.0, dt);
        const curScaleY = Math.max(0.88, Math.min(1.12, stepSpring(scaleYSpring, 1, 130, 11.5, dt)));

        // 2. Continuous Film Reel Circling (front drum, rear drum, 6-spoke pulley, side governor)
        const targetReelSpeed = reduceMotion
          ? 0
          : p.phase === 'waiting'
          ? 0
          : p.phase === 'walking'
          ? 0.9
          : p.phase === 'powering'
          ? 5.8
          : p.phase === 'projecting'
          ? 8.2
          : p.isHovered
          ? 6.4
          : 2.35 + extraFlash * 6.0;

        reelSpeed += (targetReelSpeed - reelSpeed) * Math.min(1, dt * 6.0);
        reelAngle -= dt * reelSpeed;

        frontReelDisc.rotation.z = reelAngle;
        rearReelDisc.rotation.z = reelAngle * 1.14;
        rearPulleyDisc.rotation.z = reelAngle * 1.65;
        governorDisc.rotation.z = -reelAngle * 1.8;

        // 3. Apply 3D spatial transforms
        const idleBreath = reduceMotion || p.phase === 'walking' ? 0 : Math.sin(t * 2.2) * 0.024;
        root.position.y = idleBreath + strideBob;
        root.rotation.y = curYaw;
        root.rotation.x = curPitch;
        root.rotation.z = curRoll;
        root.scale.set(1 / Math.sqrt(curScaleY), curScaleY, 1 / Math.sqrt(curScaleY));
        headPivot.rotation.z = curHeadPitch;

        // 4. Incandescent Tally Warm-Up + 24fps Golden Projector Beam
        const isPoweredOn = p.phase === 'powering' || p.phase === 'projecting' || p.phase === 'ready';
        let tallyFlicker = 1;
        if (p.phase === 'powering' && phaseElapsed < 0.34) {
          tallyFlicker = phaseElapsed < 0.09 ? 0.15 : phaseElapsed < 0.17 ? 1.25 : phaseElapsed < 0.24 ? 0.3 : 1.15;
        }
        const targetTally = isPoweredOn ? (p.phase === 'projecting' || p.isHovered ? 0.92 : 0.56) * tallyFlicker : 0;
        tallyGlowMat.opacity += (targetTally - tallyGlowMat.opacity) * Math.min(1, dt * 15);

        const powerFlash =
          p.phase === 'powering' && phaseElapsed < 0.44
            ? Math.sin((phaseElapsed / 0.44) * Math.PI) * 0.65
            : 0;
        const gateFlicker =
          p.phase === 'projecting' ? Math.sin(t * 52) * 0.06 + Math.sin(t * 23) * 0.03 : 0;

        const targetAperture =
          p.phase === 'waiting' || p.phase === 'walking'
            ? 0
            : p.phase === 'powering'
            ? 0.62 + powerFlash * 0.35
            : p.phase === 'projecting'
            ? 0.78 + gateFlicker
            : p.isHovered
            ? 0.58 + extraFlash * 0.32
            : 0.22 + extraFlash * 0.42;

        beamMat.opacity = 0;
        beamMesh.visible = false;
        lensGlowMat.opacity += (targetAperture - lensGlowMat.opacity) * Math.min(1, dt * 11);

        renderer.render(scene, camera);
      };

      rafId = requestAnimationFrame(animate);
    };

    return () => {
      cancelled = true;
      clearTimeout(startLoadTimer);
      cancelAnimationFrame(rafId);
      io?.disconnect();
      cleanupListeners?.();

      if (scene) {
        scene.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.geometry.dispose();
            if (Array.isArray(obj.material)) {
              obj.material.forEach((m) => m.dispose());
            } else {
              obj.material.dispose();
            }
          }
        });
      }
      if (assets) {
        assets.upperBodyTex.dispose();
        assets.leftLegTex.dispose();
        assets.centerLegTex.dispose();
        assets.rightLegTex.dispose();
        assets.frontReelTex.dispose();
        assets.rearReelTex.dispose();
        assets.rearBeltTex.dispose();
        assets.rearPulleyTex.dispose();
        assets.governorTex.dispose();
        assets.beamTex.dispose();
        assets.glowTex.dispose();
      }
      renderer?.dispose();
    };
  }, [overscanPx]);

  return (
    <span
      ref={shellRef}
      className="cinema-cam-shell"
      style={{ width: size + 'px', height: size + 'px' }}
      aria-hidden="true"
    >
      {fallbackMode ? (
        <img
          src="/vintage-camera.png"
          alt=""
          width={1229}
          height={1280}
          loading="eager"
          decoding="async"
          className="cinema-cam-fallback"
          style={{ objectFit: 'contain' }}
        />
      ) : (
        <canvas
          ref={canvasRef}
          className="cinema-cam-canvas"
          style={{ width: overscanPx + 'px', height: overscanPx + 'px' }}
        />
      )}
    </span>
  );
};

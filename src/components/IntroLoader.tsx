import React, { useEffect, useRef } from 'react';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import { getDeviceToday } from '../utils/deviceDate';
import './IntroLoader.css';
import { safeLocalStorage } from '../utils/safeStorage';
import { toThumbnailUrl } from '../utils/canvasSetup';

interface IntroLoaderProps {
  loadProgress?: string;
  isFadingOut?: boolean;
}

interface SpriteEntry {
  key: string;
  sprite: HTMLCanvasElement | HTMLImageElement;
  aspect: number;
}

interface Particle {
  x: number;
  y: number;
  scale: number;
  prevScale: number;
  rotate: number;
  fade: number;
  sprite: HTMLCanvasElement | HTMLImageElement | null;
  spriteKey: string;
  isDedicated: boolean;
  aspect: number;
}

const LETTERS = ['C', 'I', 'N', 'E', 'V', 'E', 'R', 'S', 'E'];
const POSTER_BANK_KEY = 'cineverse_intro_poster_bank_v2';
const POSTER_RECENT_KEY = 'cineverse_intro_poster_recent_v2';
const LEGACY_POSTER_KEY = 'cineverse_intro_posters_v1';
const TMDB_PATH_PARAM = 'path';
const WORLD_LANGS = ['hi', 'ta', 'te', 'kn', 'ml', 'ko', 'ja', 'fr', 'es'];
const SORT_MODES = ['popularity.desc', 'vote_count.desc', 'revenue.desc'];
const MAX_CONCURRENT_IMG_LOADS = 10;
const MAX_BAKES_PER_FRAME = 4;

// Same-origin local posters guarantee instant, zero-blank vortex rendering on every load/refresh
const LOCAL_SEED_POSTERS = [
  '/posters/12th-fail.jpg',
  '/posters/aavesham.jpg',
  '/posters/amaran.jpg',
  '/posters/backrooms.jpg',
  '/posters/bramayugam.jpg',
  '/posters/devara.jpg',
  '/posters/everything-everywhere-all-at-once.jpg',
  '/posters/ex-machina.jpg',
  '/posters/hereditary.jpg',
  '/posters/kalki-2898-ad.jpg',
  '/posters/kantara.jpg',
  '/posters/lady-bird.jpg',
  '/posters/maharaja.jpg',
  '/posters/manjummel-boys.jpg',
  '/posters/marty-supreme.jpg',
  '/posters/pushpa-2.jpg',
  '/posters/rrr.jpg',
  '/posters/stree-2.jpg',
  '/posters/the-brutalist.jpg',
  '/posters/the-invite.jpg',
  '/posters/the-smashing-machine.jpg',
  '/posters/the-zone-of-interest.jpg',
  '/posters/tony.jpg',
  '/posters/uncut-gems.jpg',
];

function randomUnit(): number {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    return buf[0] / 4294967296;
  }
  return Math.random();
}

function randomInt(min: number, max: number): number {
  return min + Math.floor(randomUnit() * (max - min + 1));
}

function shuffleArray<T>(items: T[]): T[] {
  const arr = items.slice();
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(randomUnit() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

function getPosterKey(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  let candidate = trimmed;

  try {
    const parsed = new URL(trimmed, typeof window !== 'undefined' ? window.location.origin : 'https://localhost');
    const proxied = parsed.searchParams.get('url');
    if (proxied) candidate = proxied;
  } catch {
    // Keep trimmed string
  }

  const tmdbMatch = candidate.match(/image\.tmdb\.org\/t\/p\/[^/]+(\/[^?#]+)/i);
  if (tmdbMatch && tmdbMatch[1]) {
    return tmdbMatch[1].toLowerCase();
  }
  return candidate.split(/[?#]/)[0].toLowerCase();
}

function dedupeUrls(urls: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of urls) {
    if (typeof raw !== 'string' || !raw.trim()) continue;
    const key = getPosterKey(raw);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(raw.trim());
  }
  return out;
}

function buildRandomTmdbDiscoverQueries(): string[] {
  const usedPages = new Set<number>();
  const pickPage = (min: number, max: number) => {
    for (let tries = 0; tries < 10; tries++) {
      const p = randomInt(min, max);
      if (!usedPages.has(p)) {
        usedPages.add(p);
        return p;
      }
    }
    return randomInt(min, max);
  };

  const sortA = SORT_MODES[randomInt(0, SORT_MODES.length - 1)];
  const sortB = SORT_MODES[randomInt(0, SORT_MODES.length - 1)];
  const langA = WORLD_LANGS[randomInt(0, WORLD_LANGS.length - 1)];

  const q1 = new URLSearchParams({
    [TMDB_PATH_PARAM]: 'discover/movie',
    sort_by: sortA,
    include_adult: 'false',
    'vote_count.gte': '220',
    page: String(pickPage(1, 18)),
  });

  const q2 = new URLSearchParams({
    [TMDB_PATH_PARAM]: 'discover/movie',
    sort_by: sortB,
    include_adult: 'false',
    'vote_count.gte': '140',
    page: String(pickPage(1, 18)),
  });

  const q3 = new URLSearchParams({
    [TMDB_PATH_PARAM]: 'discover/movie',
    sort_by: 'popularity.desc',
    include_adult: 'false',
    with_original_language: langA,
    'vote_count.gte': '35',
    page: String(pickPage(1, 8)),
  });

  const q4 = new URLSearchParams({
    [TMDB_PATH_PARAM]: 'discover/movie',
    sort_by: 'vote_average.desc',
    include_adult: 'false',
    'vote_count.gte': '550',
    page: String(pickPage(1, 15)),
  });

  return [
    `/api/tmdb?${q1.toString()}`,
    `/api/tmdb?${q2.toString()}`,
    `/api/tmdb?${q3.toString()}`,
    `/api/tmdb?${q4.toString()}`,
  ];
}

const IntroLoader: React.FC<IntroLoaderProps> = ({ isFadingOut = false }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const isFadingOutRef = useRef(isFadingOut);
  useEffect(() => {
    isFadingOutRef.current = isFadingOut;
  }, [isFadingOut]);

  useGSAP(() => {
    if (titleRef.current) {
      const chars = titleRef.current.querySelectorAll('.intro-char');
      gsap.fromTo(
        chars,
        { opacity: 0, y: 20, scale: 0.92 },
        {
          opacity: 1,
          y: 0,
          scale: 1,
          duration: 0.9,
          stagger: 0.04,
          ease: 'power2.out',
        }
      );

      gsap.to(titleRef.current, {
        letterSpacing: '0.24em',
        textIndent: '0.24em',
        duration: 2.0,
        ease: 'sine.out',
      });
    }

    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext('2d', { alpha: true });
    if (!ctx) return;

    let dpr = 1;
    let cw = window.innerWidth;
    let ch = window.innerHeight;
    let radius = Math.hypot(cw * 0.5, ch * 0.5) * 1.15;

    const coarsePointer = !!window.matchMedia?.('(pointer: coarse)').matches;
    const configureCanvas = () => {
      const cssW = Math.max(1, window.innerWidth);
      const cssH = Math.max(1, window.innerHeight);
      const targetDpr = coarsePointer ? 1 : Math.min(1.25, window.devicePixelRatio || 1);
      const maxEdge = 1080;
      dpr = Math.max(0.5, Math.min(targetDpr, maxEdge / Math.max(cssW, cssH, 1)));
      c.width = Math.max(1, Math.round(cssW * dpr));
      c.height = Math.max(1, Math.round(cssH * dpr));
      c.style.width = `${cssW}px`;
      c.style.height = `${cssH}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cw = cssW;
      ch = cssH;
      radius = Math.hypot(cw * 0.5, ch * 0.5) * 1.15;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'low';
    };
    configureCanvas();

    const prefersReduced = !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const isSmallDevice = Math.min(cw, ch) < 768;
    const particleCount = prefersReduced ? 0 : (isSmallDevice ? 52 : 72);
    const maxDeckSize = isSmallDevice ? 80 : 112;
    const loopDuration = 5;

    const particles: Particle[] = Array.from({ length: particleCount }, () => ({
      x: 0,
      y: 0,
      scale: 0,
      prevScale: 0,
      rotate: 0,
      fade: 0,
      sprite: null,
      spriteKey: '',
      isDedicated: false,
      aspect: 1.5,
    }));
    const indices = Array.from({ length: particleCount }, (_, i) => i);
    const slotOrder = shuffleArray(indices);
    let dedicatedCursor = 0;
    let tl: gsap.core.Timeline | null = null;
    let isActive = true;
    let hasSeededPrevScale = false;

    const spritePool: SpriteEntry[] = [];
    const activeKeys = new Set<string>();
    const enqueuedKeys = new Set<string>();
    const shownThisRefresh = new Set<string>();
    const urlQueue: Array<{ url: string; key: string; priority: boolean }> = [];
    const pendingBakeQueue: Array<{ img: HTMLImageElement; key: string }> = [];
    let inFlight = 0;
    let poolCursor = 0;

    const recordRecentHistory = () => {
      if (shownThisRefresh.size === 0) return;
      safeLocalStorage.setJson(POSTER_RECENT_KEY, Array.from(shownThisRefresh).slice(-96));
    };

    const pickUnusedSprite = (excludeKey?: string): SpriteEntry | null => {
      const len = spritePool.length;
      if (len === 0) return null;
      for (let step = 0; step < len; step++) {
        const idx = (poolCursor + step) % len;
        const candidate = spritePool[idx];
        if (!activeKeys.has(candidate.key) && candidate.key !== excludeKey) {
          poolCursor = (idx + 1) % len;
          return candidate;
        }
      }
      return null;
    };

    /**
     * Ensures the entire vortex is immediately populated as soon as the first sprites decode,
     * while upgrading every slot to a 100% unique movie as additional sprites arrive.
     */
    const integrateNewSprite = (entry: SpriteEntry) => {
      if (!isActive) return;

      // 1. Assign dedicated 1-to-1 ownership to the next non-dedicated slot
      if (!activeKeys.has(entry.key) && dedicatedCursor < particleCount) {
        const targetIdx = slotOrder[dedicatedCursor++];
        const p = particles[targetIdx];
        p.sprite = entry.sprite;
        p.spriteKey = entry.key;
        p.aspect = entry.aspect;
        p.isDedicated = true;
        if (p.fade === 0) p.fade = 0.15;
        activeKeys.add(entry.key);
        shownThisRefresh.add(entry.key);
      }

      // 2. Backfill any still-empty slots with decoded sprites so the vortex is never sparse on frame 1
      if (spritePool.length > 0) {
        for (let i = 0; i < particleCount; i++) {
          const p = particles[slotOrder[i]];
          if (!p.sprite) {
            const fallback = spritePool[i % spritePool.length];
            p.sprite = fallback.sprite;
            p.spriteKey = fallback.key;
            p.aspect = fallback.aspect;
            p.isDedicated = false;
            p.fade = 0.25;
          }
        }
      }
    };

    const rotateParticleSprite = (p: Particle) => {
      const oldKey = p.spriteKey;
      const next = pickUnusedSprite(oldKey);
      if (!next) return;
      if (oldKey && p.isDedicated) activeKeys.delete(oldKey);
      p.sprite = next.sprite;
      p.spriteKey = next.key;
      p.aspect = next.aspect;
      p.isDedicated = true;
      p.fade = 1;
      activeKeys.add(next.key);
      shownThisRefresh.add(next.key);
    };

    const createPosterSprite = (img: HTMLImageElement, key: string): SpriteEntry => {
      const natW = img.naturalWidth || 185;
      const natH = img.naturalHeight || 278;
      const aspect = Math.max(1.3, Math.min(1.65, natH / natW));
      const targetW = Math.round(Math.min(156, Math.max(92, Math.min(cw, ch) * 0.21) * dpr));
      const targetH = Math.round(targetW * aspect);
      try {
        const off = document.createElement('canvas');
        off.width = targetW;
        off.height = targetH;
        const offCtx = off.getContext('2d');
        if (offCtx) {
          offCtx.imageSmoothingEnabled = true;
          offCtx.imageSmoothingQuality = 'medium';
          offCtx.drawImage(img, 0, 0, targetW, targetH);
          return { key, sprite: off as HTMLCanvasElement, aspect };
        }
      } catch {
        // Fallback to raw image element
      }
      return { key, sprite: img as HTMLImageElement, aspect };
    };

    const toIntroPosterUrl = (raw: string) => {
      if (raw.startsWith('/')) return raw;
      return toThumbnailUrl(raw, 185);
    };

    const pumpImageQueue = () => {
      if (!isActive || isFadingOutRef.current) return;
      while (inFlight < MAX_CONCURRENT_IMG_LOADS && urlQueue.length > 0) {
        const next = urlQueue.shift()!;
        inFlight++;
        let triedProxy = false;

        const loadAttempt = (srcUrl: string) => {
          const img = new Image();
          img.decoding = 'async';
          let settled = false;

          const finish = () => {
            if (settled) return;
            settled = true;
            clearTimeout(stallTimer);
            inFlight = Math.max(0, inFlight - 1);
            pumpImageQueue();
          };

          const fallbackToProxy = () => {
            if (settled) return;
            if (!triedProxy && srcUrl.toLowerCase().startsWith('https://image.tmdb.org/')) {
              triedProxy = true;
              clearTimeout(stallTimer);
              loadAttempt(`/api/poster-proxy?url=${encodeURIComponent(srcUrl)}`);
              return;
            }
            finish();
          };

          // If direct TMDB image stalls >1400ms (e.g. ISP throttling), switch automatically to /api/poster-proxy
          const stallTimer = setTimeout(() => {
            if (!img.complete) fallbackToProxy();
          }, 1400);

          img.onload = () => {
            if (isActive && !isFadingOutRef.current && img.naturalWidth > 0) {
              pendingBakeQueue.push({ img, key: next.key });
            }
            finish();
          };
          img.onerror = fallbackToProxy;
          img.src = srcUrl;
        };

        loadAttempt(next.url);
      }
    };

    const enqueuePosterUrls = (urls: string[], priority = false) => {
      if (!isActive || isFadingOutRef.current) return;
      const itemsToAdd: Array<{ url: string; key: string; priority: boolean }> = [];
      for (const rawUrl of urls) {
        if (enqueuedKeys.size >= maxDeckSize) break;
        const key = getPosterKey(rawUrl);
        if (!key || enqueuedKeys.has(key)) continue;
        const u = toIntroPosterUrl(rawUrl);
        if (!u) continue;
        enqueuedKeys.add(key);
        itemsToAdd.push({ url: u, key, priority });
      }
      if (priority) {
        urlQueue.unshift(...itemsToAdd);
      } else {
        urlQueue.push(...itemsToAdd);
      }
      pumpImageQueue();
    };

    function draw() {
      if (!ctx || !isActive || document.hidden || isFadingOutRef.current) return;

      let bakedThisFrame = 0;
      while (pendingBakeQueue.length > 0 && bakedThisFrame < MAX_BAKES_PER_FRAME) {
        const item = pendingBakeQueue.shift()!;
        const entry = createPosterSprite(item.img, item.key);
        spritePool.push(entry);
        integrateNewSprite(entry);
        bakedThisFrame++;
      }

      if (hasSeededPrevScale) {
        for (let i = 0; i < particleCount; i++) {
          const p = particles[i];
          if (p.scale > p.prevScale + 0.35 && p.sprite) {
            rotateParticleSprite(p);
          }
          p.prevScale = p.scale;
        }
      } else {
        for (let i = 0; i < particleCount; i++) {
          particles[i].prevScale = particles[i].scale;
        }
        hasSeededPrevScale = true;
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cw, ch);

      const halfW = cw * 0.5;
      const halfH = ch * 0.5;
      const baseWidth = Math.max(118, Math.min(230, Math.min(cw, ch) * 0.27));

      indices.sort((a, b) => particles[a].scale - particles[b].scale);

      for (let k = 0; k < particleCount; k++) {
        const p = particles[indices[k]];
        if (p.scale <= 0.02 || !p.sprite) continue;

        if (p.fade < 1) {
          p.fade = Math.min(1, p.fade + 0.14);
        }

        const w = baseWidth * p.scale;
        const h = w * p.aspect;

        const cosR = Math.cos(p.rotate);
        const sinR = Math.sin(p.rotate);
        const screenX = halfW + (p.x * cosR - p.y * sinR);
        const screenY = halfH + (p.x * sinR + p.y * cosR);
        const bound = Math.max(w, h) * 0.78;
        if (screenX + bound < 0 || screenX - bound > cw || screenY + bound < 0 || screenY - bound > ch) {
          continue;
        }

        const scaleAlpha = p.scale < 0.14 ? Math.max(0, (p.scale - 0.02) / 0.12) : 1;
        ctx.globalAlpha = scaleAlpha * p.fade;
        ctx.setTransform(dpr, 0, 0, dpr, halfW * dpr, halfH * dpr);
        ctx.rotate(p.rotate);
        ctx.drawImage(p.sprite, p.x - w * 0.5, p.y - h * 0.5, w, h);
      }
      ctx.globalAlpha = 1;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    }

    function startAnimation() {
      const staggerEach = -(loopDuration / particleCount);
      const angleOffset = randomUnit() * Math.PI * 2;
      tl = gsap.timeline({ onUpdate: draw })
        .fromTo(
          particles,
          {
            x: (i) => {
              const angle = (i / particleCount) * Math.PI * 2 - Math.PI / 2 + angleOffset;
              return Math.cos(angle * 10) * radius;
            },
            y: (i) => {
              const angle = (i / particleCount) * Math.PI * 2 - Math.PI / 2 + angleOffset;
              return Math.sin(angle * 10) * radius;
            },
            scale: 1.08,
            rotate: 0,
          },
          {
            duration: loopDuration,
            ease: 'sine.inOut',
            x: 0,
            y: 0,
            scale: 0,
            rotate: -3,
            stagger: { each: staggerEach, repeat: -1 },
          },
          0
        )
        .seek(loopDuration * 10);
    }

    function init() {
      if (particleCount > 0) startAnimation();

      const recentRaw = safeLocalStorage.getJson<unknown[]>(POSTER_RECENT_KEY, []);
      const recentSet = new Set<string>(
        Array.isArray(recentRaw) ? recentRaw.filter((k): k is string => typeof k === 'string' && k.length > 0) : []
      );

      // 1. Immediately enqueue shuffled same-origin local posters so the vortex is 100% populated within ~40ms on EVERY load
      const shuffledLocal = shuffleArray(LOCAL_SEED_POSTERS);
      const unseenLocal = shuffledLocal.filter((u) => !recentSet.has(getPosterKey(u)));
      const seenLocal = shuffledLocal.filter((u) => recentSet.has(getPosterKey(u)));
      enqueuePosterUrls([...unseenLocal, ...seenLocal], true);

      // 2. Also enqueue cached remote bank (prioritizing unseen posters)
      const bankRaw = safeLocalStorage.getJson<unknown[]>(POSTER_BANK_KEY, []);
      const legacyRaw = safeLocalStorage.getJson<unknown[]>(LEGACY_POSTER_KEY, []);
      const combinedCached = dedupeUrls([
        ...(Array.isArray(bankRaw) ? bankRaw.filter((u): u is string => typeof u === 'string') : []),
        ...(Array.isArray(legacyRaw) ? legacyRaw.filter((u): u is string => typeof u === 'string') : []),
      ]);

      if (combinedCached.length > 0) {
        const unseenCached = shuffleArray(combinedCached.filter((u) => !recentSet.has(getPosterKey(u))));
        const seenCached = shuffleArray(combinedCached.filter((u) => recentSet.has(getPosterKey(u))));
        enqueuePosterUrls([...unseenCached, ...seenCached]);
      }

      // 3. Fetch fresh randomized TMDB discover pages + live /api/movies on EVERY refresh
      const loadFreshPosters = async () => {
        if (!isActive || isFadingOutRef.current) return;
        try {
          const discoverUrls = buildRandomTmdbDiscoverQueries();
          const requests = [
            ...discoverUrls.map((url) =>
              fetch(url)
                .then((r) => (r.ok ? r.json() : null))
                .then((d) =>
                  Array.isArray(d?.results)
                    ? (d.results as Array<{ poster_path?: string }>)
                        .map((m) => (typeof m?.poster_path === 'string' && m.poster_path ? `https://image.tmdb.org/t/p/w185${m.poster_path}` : ''))
                        .filter(Boolean)
                    : []
                )
                .catch(() => [] as string[])
            ),
            fetch(`/api/movies?today=${encodeURIComponent(getDeviceToday().iso)}`)
              .then((r) => (r.ok ? r.json() : null))
              .then((d) =>
                Array.isArray(d?.movies)
                  ? (d.movies as Array<{ posterUrl?: string }>)
                      .map((m) => (typeof m?.posterUrl === 'string' ? m.posterUrl : ''))
                      .filter(Boolean)
                  : []
              )
              .catch(() => [] as string[]),
          ];

          const batches = await Promise.all(requests);
          if (!isActive || isFadingOutRef.current) return;

          const liveUnique = shuffleArray(dedupeUrls(batches.flat()));
          if (liveUnique.length > 0) {
            const unseenLive = liveUnique.filter((u) => !recentSet.has(getPosterKey(u)));
            const seenLive = liveUnique.filter((u) => recentSet.has(getPosterKey(u)));
            enqueuePosterUrls([...unseenLive, ...seenLive]);

            const mergedBank = dedupeUrls([...liveUnique, ...shuffleArray(combinedCached)]).slice(0, 240);
            safeLocalStorage.setJson(POSTER_BANK_KEY, mergedBank);
          }
        } catch (err) {
          console.warn('[IntroLoader] Failed loading live poster textures:', err);
        }
      };

      loadFreshPosters();
    }

    let resizeTimer: ReturnType<typeof setTimeout> | null = null;
    const handleResize = () => {
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        if (!isActive) return;
        configureCanvas();
        if (tl) tl.invalidate();
      }, 120);
    };

    window.addEventListener('resize', handleResize, { passive: true });
    window.addEventListener('orientationchange', handleResize, { passive: true });

    init();

    return () => {
      recordRecentHistory();
      isActive = false;
      if (resizeTimer) clearTimeout(resizeTimer);
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('orientationchange', handleResize);
      if (tl) tl.kill();
    };
  }, { scope: containerRef });

  return (
    <div className={`intro-loader ${isFadingOut ? 'fade-out' : ''}`} ref={containerRef}>
      <canvas ref={canvasRef} className="intro-canvas" />
      <div className="intro-overlay" />
      <div className="intro-content">
        <h1 className="intro-title" ref={titleRef} aria-label="CINEVERSE">
          {LETTERS.map((letter, i) => (
            <span key={i} className="intro-char">
              {letter}
            </span>
          ))}
        </h1>
      </div>
    </div>
  );
};

export default IntroLoader;

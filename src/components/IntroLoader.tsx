import React, { useEffect, useRef } from 'react';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import { getDeviceToday } from '../utils/deviceDate';
import './IntroLoader.css';
import { safeLocalStorage } from '../utils/safeStorage';
import { currentCanvasDpr, toThumbnailUrl } from '../utils/canvasSetup';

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
  sprite: HTMLCanvasElement | HTMLImageElement | null;
  spriteKey: string;
  aspect: number;
}

const LETTERS = ['C', 'I', 'N', 'E', 'V', 'E', 'R', 'S', 'E'];
const POSTER_BANK_KEY = 'cineverse_intro_poster_bank_v2';
const POSTER_RECENT_KEY = 'cineverse_intro_poster_recent_v2';
const LEGACY_POSTER_KEY = 'cineverse_intro_posters_v1';
const TMDB_PATH_PARAM = 'path';
const WORLD_LANGS = ['hi', 'ta', 'te', 'kn', 'ml', 'ko', 'ja', 'fr', 'es'];
const SORT_MODES = ['popularity.desc', 'vote_count.desc', 'revenue.desc'];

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

/**
 * Normalizes any TMDB, proxied, or local poster URL to a canonical movie-poster identity
 * so two sizes or proxy wrappers of the same movie can never slip in as duplicates.
 */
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
  const recentYear = Math.max(2018, new Date().getFullYear() - randomInt(2, 6));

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
    'primary_release_date.gte': `${recentYear}-01-01`,
    page: String(pickPage(1, 14)),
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
    'vote_count.gte': '600',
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
      const baseDpr = coarsePointer ? 1 : currentCanvasDpr();
      const maxEdge = 1280;
      const cappedDpr = Math.max(0.35, Math.min(baseDpr, maxEdge / Math.max(cssW, cssH, 1)));
      dpr = cappedDpr;
      c.width = Math.max(1, Math.round(cssW * dpr));
      c.height = Math.max(1, Math.round(cssH * dpr));
      c.style.width = `${cssW}px`;
      c.style.height = `${cssH}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cw = cssW;
      ch = cssH;
      radius = Math.hypot(cw * 0.5, ch * 0.5) * 1.15;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'medium';
    };
    configureCanvas();

    const prefersReduced = !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const isSmallDevice = Math.min(cw, ch) < 768;
    // Sized so every single active card in a loop owns a strictly unique movie with plenty of spare deck for cycling
    const particleCount = prefersReduced ? 0 : (isSmallDevice ? 36 : 52);
    const maxDeckSize = isSmallDevice ? 78 : 112;
    const loopDuration = 5;

    const particles: Particle[] = Array.from({ length: particleCount }, () => ({
      x: 0,
      y: 0,
      scale: 0,
      prevScale: 0,
      rotate: 0,
      sprite: null,
      spriteKey: '',
      aspect: 1.5,
    }));
    const indices = Array.from({ length: particleCount }, (_, i) => i);
    // Shuffled fill order so incoming unique posters distribute evenly around the vortex instead of clumping
    const unassignedSlots = shuffleArray(indices);
    let tl: gsap.core.Timeline | null = null;
    let isActive = true;
    let hasSeededPrevScale = false;

    const spritePool: SpriteEntry[] = [];
    const activeKeys = new Set<string>();
    const enqueuedKeys = new Set<string>();
    const shownThisRefresh = new Set<string>();
    let poolCursor = 0;

    const recordRecentHistory = () => {
      if (shownThisRefresh.size === 0) return;
      safeLocalStorage.setJson(POSTER_RECENT_KEY, Array.from(shownThisRefresh).slice(-90));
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

    const assignUniqueSpriteToOpenSlot = (entry: SpriteEntry) => {
      if (!isActive || activeKeys.has(entry.key)) return;
      while (unassignedSlots.length > 0) {
        const slotIdx = unassignedSlots.pop()!;
        const p = particles[slotIdx];
        if (!p.sprite) {
          p.sprite = entry.sprite;
          p.spriteKey = entry.key;
          p.aspect = entry.aspect;
          activeKeys.add(entry.key);
          shownThisRefresh.add(entry.key);
          return;
        }
      }
    };

    const rotateParticleSprite = (p: Particle) => {
      const oldKey = p.spriteKey;
      const next = pickUnusedSprite(oldKey);
      if (!next) return;
      if (oldKey) activeKeys.delete(oldKey);
      p.sprite = next.sprite;
      p.spriteKey = next.key;
      p.aspect = next.aspect;
      activeKeys.add(next.key);
      shownThisRefresh.add(next.key);
    };

    const createPosterSprite = (img: HTMLImageElement, key: string): SpriteEntry => {
      const natW = img.naturalWidth || 200;
      const natH = img.naturalHeight || 300;
      const aspect = Math.max(1.3, Math.min(1.65, natH / natW));
      const targetW = Math.round(Math.min(220, Math.max(110, Math.min(cw, ch) * 0.26) * dpr));
      const targetH = Math.round(targetW * aspect);
      try {
        const off = document.createElement('canvas');
        off.width = targetW;
        off.height = targetH;
        const offCtx = off.getContext('2d');
        if (offCtx) {
          offCtx.imageSmoothingEnabled = true;
          offCtx.imageSmoothingQuality = 'high';
          offCtx.drawImage(img, 0, 0, targetW, targetH);
          return { key, sprite: off as HTMLCanvasElement, aspect };
        }
      } catch {
        // Fallback to raw image element if offscreen canvas is unavailable
      }
      return { key, sprite: img as HTMLImageElement, aspect };
    };

    const toIntroPosterUrl = (raw: string) => toThumbnailUrl(raw, 185);

    const enqueuePosterUrls = (urls: string[]) => {
      for (const rawUrl of urls) {
        if (enqueuedKeys.size >= maxDeckSize) break;
        const key = getPosterKey(rawUrl);
        if (!key || enqueuedKeys.has(key)) continue;
        const u = toIntroPosterUrl(rawUrl);
        if (!u) continue;
        enqueuedKeys.add(key);

        const img = new Image();
        img.decoding = 'async';
        img.onload = () => {
          if (!isActive || img.naturalWidth === 0) return;
          const entry = createPosterSprite(img, key);
          spritePool.push(entry);
          assignUniqueSpriteToOpenSlot(entry);
        };
        img.src = u;
      }
    };

    function draw() {
      if (!ctx || !isActive || document.hidden || isFadingOutRef.current) return;

      // Detect exact loop-wrap at the outer rim (scale jumps from ~0 back to 1.08) and deal a fresh unseen movie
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
        if (p.scale <= 0.02) continue;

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

        const alpha = p.scale < 0.14 ? Math.max(0, (p.scale - 0.02) / 0.12) : 1;
        ctx.globalAlpha = alpha;
        ctx.setTransform(dpr, 0, 0, dpr, halfW * dpr, halfH * dpr);
        ctx.rotate(p.rotate);

        if (p.sprite) {
          ctx.drawImage(p.sprite, p.x - w * 0.5, p.y - h * 0.5, w, h);
        } else {
          ctx.fillStyle = 'rgba(255, 255, 255, 0.035)';
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
          ctx.lineWidth = 1;
          ctx.fillRect(p.x - w * 0.5, p.y - h * 0.5, w, h);
          ctx.strokeRect(p.x - w * 0.5, p.y - h * 0.5, w, h);
        }
      }
      ctx.globalAlpha = 1;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    }

    function startAnimation() {
      const staggerEach = -(loopDuration / particleCount);
      // Random angular offset every refresh so the spiral pattern itself starts fresh too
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

      // 1. Read previously shown poster keys so THIS refresh starts with unseen movies first
      const recentRaw = safeLocalStorage.getJson<unknown[]>(POSTER_RECENT_KEY, []);
      const recentSet = new Set<string>(
        Array.isArray(recentRaw) ? recentRaw.filter((k): k is string => typeof k === 'string' && k.length > 0) : []
      );

      const bankRaw = safeLocalStorage.getJson<unknown[]>(POSTER_BANK_KEY, []);
      const legacyRaw = safeLocalStorage.getJson<unknown[]>(LEGACY_POSTER_KEY, []);
      const combinedCached = dedupeUrls([
        ...(Array.isArray(bankRaw) ? bankRaw.filter((u): u is string => typeof u === 'string') : []),
        ...(Array.isArray(legacyRaw) ? legacyRaw.filter((u): u is string => typeof u === 'string') : []),
      ]);

      if (combinedCached.length > 0) {
        const unseenCached = shuffleArray(combinedCached.filter((u) => !recentSet.has(getPosterKey(u))));
        const seenCached = shuffleArray(combinedCached.filter((u) => recentSet.has(getPosterKey(u))));
        // Prioritize unseen movies immediately; only use older seen movies if bank is still small
        enqueuePosterUrls(unseenCached.length >= particleCount ? unseenCached : [...unseenCached, ...seenCached]);
      }

      // 2. Fetch fresh randomized TMDB discover pages + live /api/movies on EVERY refresh
      const loadFreshPosters = async () => {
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
          if (!isActive) return;

          const liveUnique = shuffleArray(dedupeUrls(batches.flat()));
          if (liveUnique.length > 0) {
            const unseenLive = liveUnique.filter((u) => !recentSet.has(getPosterKey(u)));
            const seenLive = liveUnique.filter((u) => recentSet.has(getPosterKey(u)));
            enqueuePosterUrls([...unseenLive, ...seenLive]);

            // Expand & rotate persistent bank (up to 240 unique posters) for instant unseen refreshes next time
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

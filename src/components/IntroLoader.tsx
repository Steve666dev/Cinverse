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
  onLoopComplete?: () => void;
}

interface SpriteEntry {
  key: string;
  sprite: HTMLCanvasElement | HTMLImageElement;
  aspect: number;
}

interface Particle {
  startX: number;
  startY: number;
  x: number;
  y: number;
  scale: number;
  rotate: number;
  alpha: number;
  sprite: HTMLCanvasElement | HTMLImageElement | null;
  spriteKey: string;
  aspect: number;
}

const LETTERS = ['C', 'I', 'N', 'E', 'V', 'E', 'R', 'S', 'E'];
const POSTER_BANK_KEY = 'cineverse_intro_poster_bank_v4';
const POSTER_RECENT_KEY = 'cineverse_intro_poster_recent_v4';
const TMDB_PATH_PARAM = 'path';
const WORLD_LANGS = ['en', 'hi', 'ta', 'te', 'kn', 'ml', 'ko', 'ja', 'fr', 'es'];
const SORT_MODES = ['popularity.desc', 'vote_count.desc', 'revenue.desc'];
const SINGLE_LOOP_DURATION = 3.15;

// Pre-optimized 180px WebP thumbnails (~9 KB each) for zero-lag frame-1 rendering
const LOCAL_SEED_POSTERS = [
  '/posters/12th-fail.webp',
  '/posters/aavesham.webp',
  '/posters/amaran.webp',
  '/posters/backrooms.webp',
  '/posters/bramayugam.webp',
  '/posters/devara.webp',
  '/posters/everything-everywhere-all-at-once.webp',
  '/posters/ex-machina.webp',
  '/posters/hereditary.webp',
  '/posters/kalki-2898-ad.webp',
  '/posters/kantara.webp',
  '/posters/lady-bird.webp',
  '/posters/maharaja.webp',
  '/posters/manjummel-boys.webp',
  '/posters/marty-supreme.webp',
  '/posters/pushpa-2.webp',
  '/posters/rrr.webp',
  '/posters/stree-2.webp',
  '/posters/the-brutalist.webp',
  '/posters/the-invite.webp',
  '/posters/the-smashing-machine.webp',
  '/posters/the-zone-of-interest.webp',
  '/posters/tony.webp',
  '/posters/uncut-gems.webp',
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
  const sortA = SORT_MODES[randomInt(0, SORT_MODES.length - 1)];
  const langA = WORLD_LANGS[randomInt(0, WORLD_LANGS.length - 1)];
  const todayIso = getDeviceToday().iso;

  const q1 = new URLSearchParams({
    [TMDB_PATH_PARAM]: 'discover/movie',
    sort_by: sortA,
    include_adult: 'false',
    'vote_count.gte': '200',
    'primary_release_date.lte': todayIso,
    page: String(randomInt(1, 24)),
  });

  const q2 = new URLSearchParams({
    [TMDB_PATH_PARAM]: 'discover/movie',
    sort_by: 'popularity.desc',
    include_adult: 'false',
    with_original_language: langA,
    'vote_count.gte': '40',
    page: String(randomInt(1, 10)),
  });

  return [
    `/api/tmdb?${q1.toString()}`,
    `/api/tmdb?${q2.toString()}`,
  ];
}

const IntroLoader: React.FC<IntroLoaderProps> = ({ isFadingOut = false, onLoopComplete }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const isFadingOutRef = useRef(isFadingOut);
  const onLoopCompleteRef = useRef(onLoopComplete);

  useEffect(() => {
    isFadingOutRef.current = isFadingOut;
  }, [isFadingOut]);

  useEffect(() => {
    onLoopCompleteRef.current = onLoopComplete;
  }, [onLoopComplete]);

  useGSAP(() => {
    const prefersReduced = !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (titleRef.current) {
      const chars = titleRef.current.querySelectorAll('.intro-char');
      if (prefersReduced) {
        gsap.set(chars, { opacity: 1, y: 0, scale: 1 });
      } else {
        gsap.fromTo(
          chars,
          { opacity: 0, y: 18, scale: 0.93 },
          {
            opacity: 1,
            y: 0,
            scale: 1,
            duration: 0.75,
            stagger: 0.035,
            ease: 'power2.out',
          }
        );

        gsap.to(titleRef.current, {
          letterSpacing: '0.24em',
          textIndent: '0.24em',
          duration: 2.2,
          ease: 'sine.out',
        });
      }
    }

    if (prefersReduced) {
      const t = setTimeout(() => onLoopCompleteRef.current?.(), 300);
      return () => clearTimeout(t);
    }

    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext('2d', { alpha: true });
    if (!ctx) return;

    let dpr = 1;
    let cw = window.innerWidth;
    let ch = window.innerHeight;
    let maxRadius = Math.hypot(cw * 0.5, ch * 0.5) * 1.12;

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
      maxRadius = Math.hypot(cw * 0.5, ch * 0.5) * 1.12;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'low';
    };
    configureCanvas();

    // 24 unique cards on mobile, 28 on desktop = 100% filled immediately with zero duplicates
    const isSmallDevice = Math.min(cw, ch) < 768;
    const particleCount = isSmallDevice ? 24 : 28;
    const angleOffset = randomUnit() * Math.PI * 2;
    const goldenAngle = 2.399963229728653;

    const particles: Particle[] = Array.from({ length: particleCount }, (_, i) => {
      const frac = (i + 0.5) / particleCount;
      const r = maxRadius * (0.42 + 0.68 * Math.sqrt(frac));
      const theta = angleOffset + i * goldenAngle;
      return {
        startX: Math.cos(theta) * r,
        startY: Math.sin(theta) * r,
        x: Math.cos(theta) * r,
        y: Math.sin(theta) * r,
        scale: 0.52 + 0.52 * frac,
        rotate: (frac - 0.5) * 0.45,
        alpha: 0,
        sprite: null,
        spriteKey: '',
        aspect: 1.5,
      };
    });

    const indices = Array.from({ length: particleCount }, (_, i) => i);
    // Assign outer-most visible cards first so the full ring appears immediately
    const slotOrder = indices.slice().reverse();
    let nextSlotCursor = 0;
    let tl: gsap.core.Timeline | null = null;
    let bgTimer: ReturnType<typeof setTimeout> | null = null;
    let isActive = true;

    const activeKeys = new Set<string>();
    const enqueuedKeys = new Set<string>();
    const shownThisRefresh = new Set<string>();

    const persistRecentHistory = () => {
      if (shownThisRefresh.size === 0) return;
      safeLocalStorage.setJson(POSTER_RECENT_KEY, Array.from(shownThisRefresh).slice(-96));
    };

    const createPosterSprite = (img: HTMLImageElement, key: string): SpriteEntry => {
      const natW = img.naturalWidth || 180;
      const natH = img.naturalHeight || 270;
      const aspect = Math.max(1.3, Math.min(1.65, natH / natW));
      const targetW = Math.round(Math.min(150, Math.max(96, Math.min(cw, ch) * 0.21) * dpr));
      const targetH = Math.round(targetW * aspect);
      try {
        const off = document.createElement('canvas');
        off.width = targetW;
        off.height = targetH;
        const offCtx = off.getContext('2d');
        if (offCtx) {
          offCtx.drawImage(img, 0, 0, targetW, targetH);
          return { key, sprite: off, aspect };
        }
      } catch {
        // Fallback to HTMLImageElement
      }
      return { key, sprite: img, aspect };
    };

    const assignUniqueSprite = (entry: SpriteEntry) => {
      if (!isActive || activeKeys.has(entry.key) || nextSlotCursor >= particleCount) return;
      const slotIdx = slotOrder[nextSlotCursor++];
      const p = particles[slotIdx];
      p.sprite = entry.sprite;
      p.spriteKey = entry.key;
      p.aspect = entry.aspect;
      activeKeys.add(entry.key);
      shownThisRefresh.add(entry.key);
    };

    const loadPosterFast = (rawUrl: string) => {
      if (!isActive || nextSlotCursor >= particleCount) return;
      const key = getPosterKey(rawUrl);
      if (!key || enqueuedKeys.has(key)) return;
      enqueuedKeys.add(key);

      const srcUrl = rawUrl.startsWith('/') ? rawUrl : toThumbnailUrl(rawUrl, 185);
      if (!srcUrl) return;

      let triedProxy = false;
      const attempt = (urlToLoad: string) => {
        const img = new Image();
        img.decoding = 'async';
        let settled = false;

        const retryProxy = () => {
          if (settled) return;
          settled = true;
          clearTimeout(stallTimer);
          if (!triedProxy && urlToLoad.toLowerCase().startsWith('https://image.tmdb.org/')) {
            triedProxy = true;
            attempt(`/api/poster-proxy?url=${encodeURIComponent(urlToLoad)}`);
          }
        };

        const stallTimer = setTimeout(() => {
          if (!img.complete) retryProxy();
        }, 900);

        img.onload = () => {
          if (settled) return;
          settled = true;
          clearTimeout(stallTimer);
          if (isActive && img.naturalWidth > 0) {
            assignUniqueSprite(createPosterSprite(img, key));
          }
        };
        img.onerror = retryProxy;
        img.src = urlToLoad;
      };

      attempt(srcUrl);
    };

    function draw() {
      if (!ctx || !isActive || document.hidden) return;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cw, ch);

      const halfW = cw * 0.5;
      const halfH = ch * 0.5;
      const baseWidth = Math.max(122, Math.min(232, Math.min(cw, ch) * 0.27));

      indices.sort((a, b) => particles[a].scale - particles[b].scale);

      for (let k = 0; k < particleCount; k++) {
        const p = particles[indices[k]];
        if (p.scale <= 0.02 || p.alpha <= 0.01 || !p.sprite) continue;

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

        const edgeAlpha = p.scale < 0.14 ? Math.max(0, (p.scale - 0.02) / 0.12) : 1;
        ctx.globalAlpha = edgeAlpha * p.alpha;
        ctx.setTransform(dpr, 0, 0, dpr, halfW * dpr, halfH * dpr);
        ctx.rotate(p.rotate);
        ctx.drawImage(p.sprite, p.x - w * 0.5, p.y - h * 0.5, w, h);
      }
      ctx.globalAlpha = 1;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    }

    // Single, complete, uninterrupted 3.15s vortex sweep from outer spiral into the center
    const playSingleCompleteLoop = () => {
      tl = gsap.timeline({
        onUpdate: draw,
        onComplete: () => {
          persistRecentHistory();
          onLoopCompleteRef.current?.();
        },
      });

      tl.to(
        particles,
        {
          alpha: 1,
          duration: 0.42,
          ease: 'power2.out',
          stagger: { each: 0.012, from: 'end' },
        },
        0
      );

      tl.to(
        particles,
        {
          x: 0,
          y: 0,
          scale: 0,
          rotate: (i) => particles[i].rotate - 2.6,
          duration: SINGLE_LOOP_DURATION - 0.15,
          ease: 'power2.inOut',
          stagger: { each: 0.016, from: 'start' },
        },
        0.12
      );
    };

    // 1. Seed immediately from the 24 ultra-light local WebP posters + unseen cached bank (zero network wait)
    const recentRaw = safeLocalStorage.getJson<unknown[]>(POSTER_RECENT_KEY, []);
    const recentSet = new Set<string>(
      Array.isArray(recentRaw) ? recentRaw.filter((k): k is string => typeof k === 'string' && k.length > 0) : []
    );

    const bankRaw = safeLocalStorage.getJson<unknown[]>(POSTER_BANK_KEY, []);
    const cachedBank = dedupeUrls(
      Array.isArray(bankRaw) ? bankRaw.filter((u): u is string => typeof u === 'string') : []
    );
    const unseenCached = shuffleArray(cachedBank.filter((u) => !recentSet.has(getPosterKey(u))));

    const shuffledLocal = shuffleArray(LOCAL_SEED_POSTERS);
    const unseenLocal = shuffledLocal.filter((u) => !recentSet.has(getPosterKey(u)));
    const seenLocal = shuffledLocal.filter((u) => recentSet.has(getPosterKey(u)));

    // Deal 28 strictly unique posters immediately (24 fast local WebPs + 4 unseen cached TMDB posters)
    const initialDeck = dedupeUrls([...unseenCached.slice(0, 6), ...unseenLocal, ...seenLocal, ...unseenCached]).slice(0, particleCount);
    for (const url of initialDeck) {
      loadPosterFast(url);
    }

    playSingleCompleteLoop();

    // 2. Quietly replenish the poster bank in the background after 1.6s so next refresh has brand-new movies
    bgTimer = setTimeout(async () => {
      if (!isActive) return;
      try {
        const discoverUrls = buildRandomTmdbDiscoverQueries();
        const batches = await Promise.all([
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
        ]);
        const liveUnique = shuffleArray(dedupeUrls(batches.flat()));
        if (liveUnique.length > 0) {
          const merged = dedupeUrls([...liveUnique, ...shuffleArray(cachedBank)]).slice(0, 240);
          safeLocalStorage.setJson(POSTER_BANK_KEY, merged);
        }
      } catch {
        // Non-blocking background refresh
      }
    }, 1600);

    let resizeTimer: ReturnType<typeof setTimeout> | null = null;
    const handleResize = () => {
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        if (!isActive) return;
        configureCanvas();
      }, 120);
    };

    window.addEventListener('resize', handleResize, { passive: true });
    window.addEventListener('orientationchange', handleResize, { passive: true });
    window.addEventListener('pagehide', persistRecentHistory, { passive: true });

    return () => {
      persistRecentHistory();
      isActive = false;
      if (bgTimer) clearTimeout(bgTimer);
      if (resizeTimer) clearTimeout(resizeTimer);
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('orientationchange', handleResize);
      window.removeEventListener('pagehide', persistRecentHistory);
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

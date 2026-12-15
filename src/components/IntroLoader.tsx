import React, { useEffect, useRef } from 'react';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import { getDeviceToday } from '../utils/deviceDate';
import './IntroLoader.css';
import { safeLocalStorage } from '../utils/safeStorage';
import { toThumbnailUrl } from '../utils/canvasSetup';
import { prefersReducedMotion } from '../utils/motionPrefs';

interface IntroLoaderProps {
  loadProgress?: string;
  isFadingOut?: boolean;
  onSkip?: () => void;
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
  rotate: number;
  fade: number;
  sprite: HTMLCanvasElement | HTMLImageElement | null;
  aspect: number;
}

const LETTERS = ['C', 'I', 'N', 'E', 'V', 'E', 'R', 'S', 'E'];
const POSTER_BANK_KEY = 'cineverse_intro_poster_bank_v2';
const MAX_POSTERS = 18;
const MAX_CONCURRENT_IMG_LOADS = 4;

function shuffleArray<T>(items: T[]): T[] {
  const arr = items.slice();
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

function getPosterKey(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  const tmdbMatch = trimmed.match(/image\.tmdb\.org\/t\/p\/[^/]+(\/[^?#]+)/i);
  if (tmdbMatch && tmdbMatch[1]) return tmdbMatch[1].toLowerCase();
  return trimmed.split(/[?#]/)[0].toLowerCase();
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

const IntroLoader: React.FC<IntroLoaderProps> = ({ isFadingOut = false, onSkip }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const isFadingOutRef = useRef(isFadingOut);
  const onSkipRef = useRef(onSkip);

  useEffect(() => {
    isFadingOutRef.current = isFadingOut;
  }, [isFadingOut]);

  useEffect(() => {
    onSkipRef.current = onSkip;
  }, [onSkip]);

  // Allow instant skip via ESC key
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onSkipRef.current?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useGSAP(() => {
    const reduced = prefersReducedMotion();

    if (titleRef.current && !reduced) {
      const chars = titleRef.current.querySelectorAll('.intro-char');
      gsap.fromTo(
        chars,
        { opacity: 0, y: 16, scale: 0.94 },
        { opacity: 1, y: 0, scale: 1, duration: 0.65, stagger: 0.03, ease: 'power2.out' }
      );
      gsap.to(titleRef.current, {
        letterSpacing: '0.24em',
        textIndent: '0.24em',
        duration: 1.4,
        ease: 'sine.out',
      });
    }

    const c = canvasRef.current;
    if (!c || reduced) return;
    const ctx = c.getContext('2d', { alpha: true });
    if (!ctx) return;

    let dpr = 1;
    let cw = window.innerWidth;
    let ch = window.innerHeight;
    let radius = Math.hypot(cw * 0.5, ch * 0.5) * 1.15;

    const configureCanvas = () => {
      const cssW = Math.max(1, window.innerWidth);
      const cssH = Math.max(1, window.innerHeight);
      dpr = Math.max(0.5, Math.min(1.25, 960 / Math.max(cssW, cssH, 1)));
      c.width = Math.max(1, Math.round(cssW * dpr));
      c.height = Math.max(1, Math.round(cssH * dpr));
      c.style.width = `${cssW}px`;
      c.style.height = `${cssH}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cw = cssW;
      ch = cssH;
      radius = Math.hypot(cw * 0.5, ch * 0.5) * 1.15;
    };
    configureCanvas();

    // 18 unique cards = 1-to-1 unique movie per particle, lightweight single-call footprint
    const particleCount = MAX_POSTERS;
    const loopDuration = 5;
    const particles: Particle[] = Array.from({ length: particleCount }, () => ({
      x: 0,
      y: 0,
      scale: 0,
      rotate: 0,
      fade: 0,
      sprite: null,
      aspect: 1.5,
    }));
    const indices = Array.from({ length: particleCount }, (_, i) => i);
    const openSlots = shuffleArray(indices);
    let tl: gsap.core.Timeline | null = null;
    let isActive = true;

    const enqueuedKeys = new Set<string>();
    const urlQueue: Array<{ url: string; key: string }> = [];
    let inFlight = 0;

    const createPosterSprite = (img: HTMLImageElement, key: string): SpriteEntry => {
      const aspect = Math.max(1.3, Math.min(1.65, (img.naturalHeight || 278) / (img.naturalWidth || 185)));
      const targetW = 128;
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

    const pumpQueue = () => {
      if (!isActive || isFadingOutRef.current) return;
      while (inFlight < MAX_CONCURRENT_IMG_LOADS && urlQueue.length > 0 && openSlots.length > 0) {
        const next = urlQueue.shift()!;
        inFlight++;
        const img = new Image();
        img.decoding = 'async';
        const done = () => {
          inFlight = Math.max(0, inFlight - 1);
          pumpQueue();
        };
        img.onload = () => {
          if (isActive && !isFadingOutRef.current && img.naturalWidth > 0 && openSlots.length > 0) {
            const entry = createPosterSprite(img, next.key);
            const slot = openSlots.pop()!;
            particles[slot].sprite = entry.sprite;
            particles[slot].aspect = entry.aspect;
            particles[slot].fade = 0;
          }
          done();
        };
        img.onerror = done;
        img.src = next.url;
      }
    };

    const enqueueUrls = (urls: string[]) => {
      for (const raw of urls) {
        if (enqueuedKeys.size >= MAX_POSTERS) break;
        const key = getPosterKey(raw);
        if (!key || enqueuedKeys.has(key)) continue;
        const thumb = toThumbnailUrl(raw, 185);
        if (!thumb) continue;
        enqueuedKeys.add(key);
        urlQueue.push({ url: thumb, key });
      }
      pumpQueue();
    };

    function draw() {
      if (!ctx || !isActive || document.hidden || isFadingOutRef.current) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cw, ch);

      const halfW = cw * 0.5;
      const halfH = ch * 0.5;
      const baseWidth = Math.max(115, Math.min(210, Math.min(cw, ch) * 0.25));
      indices.sort((a, b) => particles[a].scale - particles[b].scale);

      for (let k = 0; k < particleCount; k++) {
        const p = particles[indices[k]];
        if (p.scale <= 0.03 || !p.sprite) continue;
        if (p.fade < 1) p.fade = Math.min(1, p.fade + 0.1);

        const w = baseWidth * p.scale;
        const h = w * p.aspect;
        const alpha = (p.scale < 0.14 ? Math.max(0, (p.scale - 0.03) / 0.11) : 1) * p.fade;
        ctx.globalAlpha = alpha;
        ctx.setTransform(dpr, 0, 0, dpr, halfW * dpr, halfH * dpr);
        ctx.rotate(p.rotate);
        ctx.drawImage(p.sprite, p.x - w * 0.5, p.y - h * 0.5, w, h);
      }
      ctx.globalAlpha = 1;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    }

    const staggerEach = -(loopDuration / particleCount);
    tl = gsap.timeline({ onUpdate: draw })
      .fromTo(
        particles,
        {
          x: (i) => Math.cos(((i / particleCount) * Math.PI * 2 - Math.PI / 2) * 10) * radius,
          y: (i) => Math.sin(((i / particleCount) * Math.PI * 2 - Math.PI / 2) * 10) * radius,
          scale: 1.06,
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

    // Seed immediately from cached bank if available, plus at most 1 lightweight /api/movies call
    const cached = safeLocalStorage.getJson<unknown[]>(POSTER_BANK_KEY, []);
    const cachedUrls = Array.isArray(cached)
      ? shuffleArray(dedupeUrls(cached.filter((u): u is string => typeof u === 'string')))
      : [];

    if (cachedUrls.length > 0) {
      enqueueUrls(cachedUrls.slice(0, MAX_POSTERS));
    }

    if (cachedUrls.length < MAX_POSTERS) {
      fetch(`/api/movies?today=${encodeURIComponent(getDeviceToday().iso)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (!isActive || isFadingOutRef.current || !Array.isArray(d?.movies)) return;
          const urls = shuffleArray(
            dedupeUrls(
              (d.movies as Array<{ posterUrl?: string }>)
                .map((m) => (typeof m?.posterUrl === 'string' ? m.posterUrl : ''))
                .filter(Boolean)
            )
          );
          if (urls.length > 0) {
            safeLocalStorage.setJson(POSTER_BANK_KEY, urls.slice(0, 48));
            enqueueUrls(urls);
          }
        })
        .catch(() => {});
    }

    let resizeTimer: ReturnType<typeof setTimeout> | null = null;
    const handleResize = () => {
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        if (!isActive) return;
        configureCanvas();
        tl?.invalidate();
      }, 140);
    };
    window.addEventListener('resize', handleResize, { passive: true });

    return () => {
      isActive = false;
      if (resizeTimer) clearTimeout(resizeTimer);
      window.removeEventListener('resize', handleResize);
      tl?.kill();
    };
  }, { scope: containerRef });

  return (
    <div
      className={`intro-loader ${isFadingOut ? 'fade-out' : ''}`}
      ref={containerRef}
      onClick={() => onSkipRef.current?.()}
      role="status"
      aria-live="polite"
    >
      <canvas ref={canvasRef} className="intro-canvas" aria-hidden="true" />
      <div className="intro-overlay" aria-hidden="true" />
      <div className="intro-content">
        <h1 className="intro-title" ref={titleRef} aria-label="CINEVERSE">
          {LETTERS.map((letter, i) => (
            <span key={i} className="intro-char" aria-hidden="true">
              {letter}
            </span>
          ))}
        </h1>
        <p className="intro-skip-hint">Pre-loading catalog · Click or press ESC to skip</p>
      </div>
    </div>
  );
};

export default IntroLoader;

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

interface Particle {
  x: number;
  y: number;
  scale: number;
  rotate: number;
  sprite: HTMLCanvasElement | HTMLImageElement | null;
  aspect: number;
}

const LETTERS = ['C', 'I', 'N', 'E', 'V', 'E', 'R', 'S', 'E'];
const POSTER_CACHE_KEY = 'cineverse_intro_posters_v1';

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
      // Cap backing buffer to 1280px max edge so 4K/ultrawide software rendering never starves reveal timers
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
    const particleCount = prefersReduced ? 0 : (isSmallDevice ? 52 : 72);
    const loopDuration = 5;
    const particles: Particle[] = Array.from({ length: particleCount }, () => ({
      x: 0,
      y: 0,
      scale: 0,
      rotate: 0,
      sprite: null,
      aspect: 1.5,
    }));
    const indices = Array.from({ length: particleCount }, (_, i) => i);
    let tl: gsap.core.Timeline | null = null;
    let isActive = true;

    const spritePool: { sprite: HTMLCanvasElement | HTMLImageElement; aspect: number }[] = [];
    const loadedUrls = new Set<string>();

    const assignSprites = () => {
      if (!isActive || spritePool.length === 0) return;
      for (let i = 0; i < particleCount; i++) {
        const item = spritePool[i % spritePool.length];
        particles[i].sprite = item.sprite;
        particles[i].aspect = item.aspect;
      }
    };

    const createPosterSprite = (img: HTMLImageElement) => {
      const natW = img.naturalWidth || 200;
      const natH = img.naturalHeight || 300;
      const aspect = Math.max(1.3, Math.min(1.65, natH / natW));
      const targetW = Math.round(Math.min(240, Math.max(120, Math.min(cw, ch) * 0.28) * dpr));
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
          return { sprite: off as HTMLCanvasElement, aspect };
        }
      } catch {
        // Fallback to raw image element if offscreen canvas is unavailable
      }
      return { sprite: img as HTMLImageElement, aspect };
    };

    const toIntroPosterUrl = (raw: string) => toThumbnailUrl(raw, 185);

    const enqueuePosterUrls = (urls: string[]) => {
      urls.slice(0, 16).forEach((rawUrl: string) => {
        const u = toIntroPosterUrl(rawUrl);
        if (!u || loadedUrls.has(u)) return;
        loadedUrls.add(u);
        const img = new Image();
        img.decoding = 'async';
        img.onload = () => {
          if (!isActive || img.naturalWidth === 0) return;
          spritePool.push(createPosterSprite(img));
          assignSprites();
        };
        img.src = u;
      });
    };

    function draw() {
      if (!ctx || !isActive || document.hidden || isFadingOutRef.current) return;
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
          ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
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
      tl = gsap.timeline({ onUpdate: draw })
        .fromTo(
          particles,
          {
            x: (i) => {
              const angle = (i / particleCount) * Math.PI * 2 - Math.PI / 2;
              return Math.cos(angle * 10) * radius;
            },
            y: (i) => {
              const angle = (i / particleCount) * Math.PI * 2 - Math.PI / 2;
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

      const cached = safeLocalStorage.getJson<unknown[]>(POSTER_CACHE_KEY, []);
      if (Array.isArray(cached) && cached.length > 0) {
        const validCached = cached.filter((u: unknown): u is string => typeof u === 'string' && u.length > 0);
        if (validCached.length > 0) enqueuePosterUrls(validCached);
      }

      const loadPosters = async () => {
        try {
          const cRes = await fetch(`/api/movies?today=${encodeURIComponent(getDeviceToday().iso)}`).catch(() => null);
          if (cRes && cRes.ok) {
            const cData = await cRes.json().catch(() => null);
            if (Array.isArray(cData?.movies) && cData.movies.length > 0) {
              const rawMovies: Array<{ posterUrl?: string }> = cData.movies;
              const urls: string[] = rawMovies
                .map((m) => m.posterUrl)
                .filter((u): u is string => typeof u === 'string' && u.length > 0);
              if (urls.length > 0 && isActive) {
                safeLocalStorage.setJson(POSTER_CACHE_KEY, urls.slice(0, 16));
                enqueuePosterUrls(urls);
              }
            }
          }
        } catch (err) {
          console.warn('[IntroLoader] Failed loading live poster textures:', err);
        }
      };

      loadPosters();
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
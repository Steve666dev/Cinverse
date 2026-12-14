import React, { useEffect, useRef, useState } from 'react';
import { BotAvatar } from 'bot-avatars';
import { REALISTIC_BOT_PRESET } from '../lib/botAvatarPreset';
import './RoamingBotAvatar.css';

type BotMood = 'default' | 'working' | 'sleeping';

interface RoamPlan {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  ctrlX: number;
  ctrlY: number;
  startAt: number;
  duration: number;
  hops: number;
  hopHeight: number;
}

function getSafeBounds(size: number) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const isCompact = vw < 768;
  const padX = Math.max(size * 0.65, isCompact ? 34 : 52);
  const topSafe = isCompact ? 86 : 102;
  const bottomSafe = isCompact ? 114 : 132;
  return {
    minX: padX,
    maxX: Math.max(padX + 10, vw - padX),
    minY: topSafe,
    maxY: Math.max(topSafe + 20, vh - bottomSafe),
    vw,
    vh,
    isCompact,
  };
}

function clamp(v: number, min: number, max: number) {
  return Math.max(min, Math.min(max, v));
}

function easeInOutSine(t: number) {
  return -(Math.cos(Math.PI * t) - 1) / 2;
}

function hasClearedCdSection(): boolean {
  const scrollY = window.scrollY || document.documentElement.scrollTop || 0;
  if (scrollY <= 20) return false;
  const cdHero = document.getElementById('upcoming-theaters') || document.querySelector('.a24-disc-hero');
  if (cdHero) {
    const rect = cdHero.getBoundingClientRect();
    if (rect.height > 0) {
      return rect.bottom <= Math.max(140, window.innerHeight * 0.25);
    }
  }
  return scrollY > Math.max(window.innerHeight * 0.75, 520);
}

export const RoamingBotAvatar: React.FC = () => {
  const [isVisible, setIsVisible] = useState(false);
  const [botSize, setBotSize] = useState(() => (typeof window !== 'undefined' && window.innerWidth < 768 ? 56 : 74));
  const [mood, setMood] = useState<BotMood>('default');
  const [isExcited, setIsExcited] = useState(false);

  const actorRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLSpanElement>(null);
  const shadowRef = useRef<HTMLSpanElement>(null);

  const posRef = useRef({ x: 0, y: 0, initialized: false });
  const planRef = useRef<RoamPlan | null>(null);
  const nextMoveAtRef = useRef(0);
  const lastUserActivityRef = useRef(Date.now());
  const scrollInertiaRef = useRef(0);
  const lastScrollYRef = useRef(0);
  const excitedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const moodRef = useRef<BotMood>('default');

  const setMoodSafe = (next: BotMood) => {
    if (moodRef.current !== next) {
      moodRef.current = next;
      setMood(next);
    }
  };

  // Track whether the user has scrolled past the CD section
  useEffect(() => {
    let rafId: number | null = null;
    lastScrollYRef.current = window.scrollY || 0;

    const evaluate = () => {
      const y = window.scrollY || document.documentElement.scrollTop || 0;
      const dy = y - lastScrollYRef.current;
      lastScrollYRef.current = y;

      if (Math.abs(dy) > 2) {
        lastUserActivityRef.current = Date.now();
        scrollInertiaRef.current = clamp(scrollInertiaRef.current - dy * 0.14, -22, 22);
      }

      const cleared = hasClearedCdSection();
      setIsVisible((prev) => (prev === cleared ? prev : cleared));
    };

    const onScroll = () => {
      if (rafId !== null) return;
      rafId = requestAnimationFrame(() => {
        rafId = null;
        evaluate();
      });
    };

    const onResize = () => {
      setBotSize(window.innerWidth < 768 ? 56 : 74);
      evaluate();
    };

    const onActivity = () => {
      lastUserActivityRef.current = Date.now();
    };

    evaluate();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onResize, { passive: true });
    window.addEventListener('pointermove', onActivity, { passive: true });
    window.addEventListener('keydown', onActivity, { passive: true });

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('pointermove', onActivity);
      window.removeEventListener('keydown', onActivity);
    };
  }, []);

  // Autonomous roaming physics loop (runs only while visible past CD section)
  useEffect(() => {
    if (!isVisible) {
      planRef.current = null;
      return;
    }

    const reduceMotion = Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
    const bounds = getSafeBounds(botSize);

    // Spawn cleanly near the bottom-right on first reveal
    if (!posRef.current.initialized) {
      posRef.current = {
        x: bounds.maxX - (bounds.isCompact ? 8 : 28),
        y: bounds.maxY - (bounds.isCompact ? 10 : 24),
        initialized: true,
      };
    } else {
      posRef.current.x = clamp(posRef.current.x, bounds.minX, bounds.maxX);
      posRef.current.y = clamp(posRef.current.y, bounds.minY, bounds.maxY);
    }

    const applyTransform = (x: number, y: number, hopY: number, tiltDeg: number, scaleX = 1, scaleY = 1) => {
      if (actorRef.current) {
        actorRef.current.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%)`;
      }
      if (bodyRef.current) {
        bodyRef.current.style.transform = `translate3d(0, ${(-hopY).toFixed(1)}px, 0) rotate(${tiltDeg.toFixed(2)}deg) scale(${scaleX.toFixed(3)}, ${scaleY.toFixed(3)})`;
      }
      if (shadowRef.current) {
        const lift = clamp(hopY / 38, 0, 1);
        const sScale = 1 - lift * 0.36;
        const sOpacity = 0.85 - lift * 0.42;
        shadowRef.current.style.transform = `translateX(-50%) scale(${sScale.toFixed(3)})`;
        shadowRef.current.style.opacity = sOpacity.toFixed(3);
      }
    };

    applyTransform(posRef.current.x, posRef.current.y, 0, 0);

    if (reduceMotion) {
      setMoodSafe('default');
      return;
    }

    const pickNextWaypoint = (now: number, forceFar = false) => {
      const b = getSafeBounds(botSize);
      const curX = posRef.current.x;
      const curY = posRef.current.y;

      let toX = curX;
      let toY = curY;

      // Pick a lively organic waypoint across the screen (avoiding tiny shuffles & staying clear of dock)
      for (let attempt = 0; attempt < 8; attempt++) {
        const preferSides = b.isCompact || Math.random() < 0.55;
        if (preferSides) {
          const leftSide = Math.random() < 0.5;
          const band = Math.min(220, (b.maxX - b.minX) * 0.34);
          toX = leftSide
            ? b.minX + Math.random() * band
            : b.maxX - Math.random() * band;
        } else {
          toX = b.minX + Math.random() * (b.maxX - b.minX);
        }
        toY = b.minY + Math.random() * (b.maxY - b.minY);

        const dist = Math.hypot(toX - curX, toY - curY);
        const minDist = forceFar ? Math.min(220, b.vw * 0.32) : Math.min(130, b.vw * 0.2);
        if (dist >= minDist) break;
      }

      const dist = Math.max(80, Math.hypot(toX - curX, toY - curY));
      const midX = (curX + toX) * 0.5;
      const midY = (curY + toY) * 0.5;
      const arcOffset = (Math.random() - 0.5) * Math.min(130, dist * 0.38);
      const ctrlX = clamp(midX + arcOffset * 0.5, b.minX, b.maxX);
      const ctrlY = clamp(midY - Math.abs(arcOffset) * 0.45, b.minY, b.maxY);

      const duration = clamp(1500 + dist * 4.2, 1750, 4400);
      const hops = Math.max(2, Math.min(6, Math.round(dist / 135)));
      const hopHeight = b.isCompact ? 16 : 22;

      planRef.current = {
        fromX: curX,
        fromY: curY,
        toX,
        toY,
        ctrlX,
        ctrlY,
        startAt: now,
        duration,
        hops,
        hopHeight,
      };
    };

    nextMoveAtRef.current = performance.now() + 950;
    let rafId = 0;

    const tick = (now: number) => {
      if (document.hidden) {
        rafId = requestAnimationFrame(tick);
        return;
      }

      // Decay scroll inertia gently
      scrollInertiaRef.current *= 0.88;
      if (Math.abs(scrollInertiaRef.current) < 0.08) scrollInertiaRef.current = 0;

      const idleMs = Date.now() - lastUserActivityRef.current;
      const b = getSafeBounds(botSize);

      if (planRef.current) {
        const p = planRef.current;
        const rawT = clamp((now - p.startAt) / p.duration, 0, 1);
        const t = easeInOutSine(rawT);
        const inv = 1 - t;

        // Quadratic Bezier path
        const x = inv * inv * p.fromX + 2 * inv * t * p.ctrlX + t * t * p.toX;
        const y = inv * inv * p.fromY + 2 * inv * t * p.ctrlY + t * t * p.toY;

        // Derivative for subtle realistic banking tilt
        const vx = 2 * inv * (p.ctrlX - p.fromX) + 2 * t * (p.toX - p.ctrlX);
        const hopPhase = Math.abs(Math.sin(rawT * p.hops * Math.PI));
        const envelope = Math.sin(rawT * Math.PI);
        const hopY = hopPhase * p.hopHeight * (0.45 + 0.55 * envelope);
        const tilt = clamp(vx / 48, -12, 12) * (0.4 + 0.6 * hopPhase);

        // Subtle squash on landing, stretch at apex
        const stretch = (hopPhase - 0.35) * 0.09;
        const scaleX = 1 - stretch;
        const scaleY = 1 + stretch;

        posRef.current.x = clamp(x, b.minX, b.maxX);
        posRef.current.y = clamp(y, b.minY, b.maxY);

        applyTransform(
          posRef.current.x,
          clamp(posRef.current.y + scrollInertiaRef.current, b.minY, b.maxY),
          hopY,
          tilt,
          scaleX,
          scaleY
        );

        setMoodSafe('working');

        if (rawT >= 1) {
          planRef.current = null;
          nextMoveAtRef.current = now + 2600 + Math.random() * 3400;
          setMoodSafe('default');
        }
      } else {
        // Resting / curious breathing pose
        const breath = Math.sin(now * 0.0026) * 2.4;
        const microTilt = Math.sin(now * 0.0014) * 2.2;
        const clampedX = clamp(posRef.current.x, b.minX, b.maxX);
        const clampedY = clamp(posRef.current.y, b.minY, b.maxY);
        posRef.current.x = clampedX;
        posRef.current.y = clampedY;

        applyTransform(
          clampedX,
          clamp(clampedY + scrollInertiaRef.current, b.minY, b.maxY),
          Math.max(0, breath),
          microTilt,
          1,
          1
        );

        if (idleMs > 18000 && !isExcited) {
          setMoodSafe('sleeping');
        } else {
          if (moodRef.current === 'sleeping') setMoodSafe('default');
          if (now >= nextMoveAtRef.current) {
            pickNextWaypoint(now);
          }
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId);
    };
  }, [isVisible, botSize, isExcited]);

  useEffect(() => {
    return () => {
      if (excitedTimerRef.current !== null) clearTimeout(excitedTimerRef.current);
    };
  }, []);

  const handleBotClick = () => {
    lastUserActivityRef.current = Date.now();
    setIsExcited(true);
    setMoodSafe('working');

    if (excitedTimerRef.current !== null) clearTimeout(excitedTimerRef.current);
    excitedTimerRef.current = setTimeout(() => {
      setIsExcited(false);
      excitedTimerRef.current = null;
    }, 1100);

    // Scamper immediately to a lively new spot
    const b = getSafeBounds(botSize);
    const curX = posRef.current.x || b.maxX - 30;
    const curY = posRef.current.y || b.maxY - 30;
    const goLeft = curX > b.vw * 0.5;
    const toX = goLeft
      ? b.minX + Math.random() * Math.min(260, (b.maxX - b.minX) * 0.4)
      : b.maxX - Math.random() * Math.min(260, (b.maxX - b.minX) * 0.4);
    const toY = b.minY + Math.random() * (b.maxY - b.minY);
    const dist = Math.max(120, Math.hypot(toX - curX, toY - curY));

    planRef.current = {
      fromX: curX,
      fromY: curY,
      toX,
      toY,
      ctrlX: clamp((curX + toX) * 0.5, b.minX, b.maxX),
      ctrlY: clamp(Math.min(curY, toY) - 65, b.minY, b.maxY),
      startAt: performance.now(),
      duration: clamp(1400 + dist * 3.1, 1500, 3200),
      hops: Math.max(2, Math.min(5, Math.round(dist / 130))),
      hopHeight: b.isCompact ? 20 : 28,
    };
  };

  if (!isVisible) return null;

  const activeState: BotMood = isExcited ? 'working' : mood;

  return (
    <div className="roaming-bot-layer" aria-hidden="false">
      <div ref={actorRef} className="roaming-bot-actor">
        <button
          type="button"
          className="roaming-bot-btn"
          onClick={handleBotClick}
          aria-label="Play with roaming site companion"
        >
          <span ref={bodyRef} className="roaming-bot-body">
            <BotAvatar
              {...REALISTIC_BOT_PRESET}
              size={botSize}
              face={isExcited || activeState === 'working' ? 'mouth' : 'eyes'}
              state={activeState}
              speed={isExcited ? 1.45 : activeState === 'working' ? 1.15 : 0.92}
              whirl={isExcited ? 1.1 : 0}
              jumpHeight={30}
              jumpEvery={activeState === 'default' ? 6 : 0}
            />
          </span>
          <span ref={shadowRef} className="roaming-bot-shadow" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
};

import React, { useEffect, useRef, useState } from 'react';
import { BotAvatar } from 'bot-avatars';
import { REALISTIC_BOT_PRESET } from '../lib/botAvatarPreset';
import './RoamingBotAvatar.css';

type BotMood = 'default' | 'working' | 'sleeping';

export interface RoamingBotConfig {
  /** Overall roaming speed multiplier (1 = balanced, 1.4 = energetic, 0.7 = chill) */
  speedMultiplier: number;
  /** Minimum / maximum duration of a single roam leg in ms */
  minDurationMs: number;
  maxDurationMs: number;
  /** Base travel pace in ms per pixel before speedMultiplier */
  msPerPixel: number;
  /** Hop arc height in px for desktop / mobile */
  hopHeightDesktop: number;
  hopHeightMobile: number;
  /** Approximate horizontal pixels per hop step */
  hopStepPx: number;
  /** Initial pause after scrolling past the CD section (ms) */
  initialDelayMs: number;
  /** Random rest pause window between roam legs (ms) */
  minPauseMs: number;
  maxPauseMs: number;
  /** User inactivity before the bot naps (ms) */
  sleepAfterIdleMs: number;
  /** Playful cursor behavior: 'playful' (curious + dodge fast swipes), 'curious' (only leans/follows), or 'shy' (hops away on approach) */
  cursorMode: 'playful' | 'curious' | 'shy';
  /** Distance (px) at which the bot notices and reacts to the cursor */
  cursorAwarenessRadius: number;
  /** How gently it drifts toward a slow nearby cursor while resting (0 to 1) */
  cursorApproachStrength: number;
  /** Distance (px) that triggers a playful dodge-hop on fast swipes (or approach in 'shy' mode) */
  cursorDodgeRadius: number;
  /** Minimum pointer speed (px/ms) required to trigger a dodge in 'playful' mode */
  dodgeSpeedThreshold: number;
  /** Minimum cooldown between cursor-triggered dodge hops (ms) */
  dodgeCooldownMs: number;
}

export const ROAMING_BOT_CONFIG: RoamingBotConfig = {
  speedMultiplier: 1.05,
  minDurationMs: 1450,
  maxDurationMs: 3900,
  msPerPixel: 3.8,
  hopHeightDesktop: 24,
  hopHeightMobile: 16,
  hopStepPx: 130,
  initialDelayMs: 850,
  minPauseMs: 2000,
  maxPauseMs: 4600,
  sleepAfterIdleMs: 18000,
  cursorMode: 'playful',
  cursorAwarenessRadius: 260,
  cursorApproachStrength: 0.18,
  cursorDodgeRadius: 84,
  dodgeSpeedThreshold: 0.95,
  dodgeCooldownMs: 1900,
};

export interface RoamingBotAvatarProps {
  config?: Partial<RoamingBotConfig>;
}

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

interface PointerTracker {
  x: number;
  y: number;
  speed: number;
  active: boolean;
  lastTs: number;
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

export const RoamingBotAvatar: React.FC<RoamingBotAvatarProps> = ({ config }) => {
  const cfgRef = useRef<RoamingBotConfig>({ ...ROAMING_BOT_CONFIG, ...config });
  useEffect(() => {
    cfgRef.current = { ...ROAMING_BOT_CONFIG, ...config };
  }, [config]);

  const [isVisible, setIsVisible] = useState(false);
  const [botSize, setBotSize] = useState(() => (typeof window !== 'undefined' && window.innerWidth < 768 ? 56 : 74));
  const [mood, setMood] = useState<BotMood>('default');
  const [isExcited, setIsExcited] = useState(false);
  const [isCurious, setIsCurious] = useState(false);

  const actorRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLSpanElement>(null);

  const posRef = useRef({ x: 0, y: 0, initialized: false });
  const planRef = useRef<RoamPlan | null>(null);
  const nextMoveAtRef = useRef(0);
  const lastUserActivityRef = useRef(0);
  const lastDodgeAtRef = useRef(0);
  const scrollInertiaRef = useRef(0);
  const lastScrollYRef = useRef(0);
  const excitedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const moodRef = useRef<BotMood>('default');
  const curiousRef = useRef(false);
  const pointerRef = useRef<PointerTracker>({ x: 0, y: 0, speed: 0, active: false, lastTs: 0 });

  const setMoodSafe = (next: BotMood) => {
    if (moodRef.current !== next) {
      moodRef.current = next;
      setMood(next);
    }
  };

  const setCuriousSafe = (next: boolean) => {
    if (curiousRef.current !== next) {
      curiousRef.current = next;
      setIsCurious(next);
    }
  };

  const triggerExcited = (durationMs: number) => {
    setIsExcited(true);
    setMoodSafe('working');
    if (excitedTimerRef.current !== null) clearTimeout(excitedTimerRef.current);
    excitedTimerRef.current = setTimeout(() => {
      setIsExcited(false);
      excitedTimerRef.current = null;
    }, durationMs);
  };

  // Track scroll visibility past CD section + live pointer velocity for playful reactions
  useEffect(() => {
    let rafId: number | null = null;
    lastScrollYRef.current = window.scrollY || 0;
    if (lastUserActivityRef.current === 0) lastUserActivityRef.current = Date.now();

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

    const onPointerMove = (e: PointerEvent) => {
      lastUserActivityRef.current = Date.now();
      if (e.pointerType === 'touch') return;
      const now = performance.now();
      const prev = pointerRef.current;
      const dt = now - prev.lastTs;
      let speed = 0;
      if (prev.active && dt > 0 && dt < 140) {
        speed = Math.hypot(e.clientX - prev.x, e.clientY - prev.y) / dt;
      }
      pointerRef.current = {
        x: e.clientX,
        y: e.clientY,
        speed: prev.speed * 0.35 + speed * 0.65,
        active: true,
        lastTs: now,
      };
    };

    const onPointerLeave = () => {
      pointerRef.current.active = false;
      pointerRef.current.speed = 0;
    };

    const onKeyDown = () => {
      lastUserActivityRef.current = Date.now();
    };

    evaluate();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onResize, { passive: true });
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('blur', onPointerLeave);
    document.documentElement.addEventListener('mouseleave', onPointerLeave);
    window.addEventListener('keydown', onKeyDown, { passive: true });

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('blur', onPointerLeave);
      document.documentElement.removeEventListener('mouseleave', onPointerLeave);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  // Autonomous roaming + playful cursor physics loop
  useEffect(() => {
    if (!isVisible) {
      planRef.current = null;
      setCuriousSafe(false);
      return;
    }

    const reduceMotion = Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
    const bounds = getSafeBounds(botSize);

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
    };

    applyTransform(posRef.current.x, posRef.current.y, 0, 0);

    if (reduceMotion) {
      setMoodSafe('default');
      return;
    }

    const makePlan = (
      fromX: number,
      fromY: number,
      toX: number,
      toY: number,
      now: number,
      speedBoost = 1,
      extraArc = 0
    ): RoamPlan => {
      const cfg = cfgRef.current;
      const b = getSafeBounds(botSize);
      const dist = Math.max(70, Math.hypot(toX - fromX, toY - fromY));
      const pace = Math.max(0.35, cfg.speedMultiplier * speedBoost);
      const duration = clamp((1350 + dist * cfg.msPerPixel) / pace, cfg.minDurationMs / speedBoost, cfg.maxDurationMs / speedBoost);

      const midX = (fromX + toX) * 0.5;
      const midY = (fromY + toY) * 0.5;
      const arcOffset = (Math.random() - 0.5) * Math.min(130, dist * 0.36);
      const ctrlX = clamp(midX + arcOffset * 0.5, b.minX, b.maxX);
      const ctrlY = clamp(midY - Math.abs(arcOffset) * 0.45 - extraArc, b.minY, b.maxY);

      const hopStep = Math.max(60, cfg.hopStepPx);
      const hops = Math.max(2, Math.min(6, Math.round(dist / hopStep)));
      const baseHop = b.isCompact ? cfg.hopHeightMobile : cfg.hopHeightDesktop;

      return {
        fromX,
        fromY,
        toX,
        toY,
        ctrlX,
        ctrlY,
        startAt: now,
        duration,
        hops,
        hopHeight: baseHop * (speedBoost > 1 ? 1.18 : 1),
      };
    };

    const pickNextWaypoint = (now: number, forceFar = false) => {
      const b = getSafeBounds(botSize);
      const curX = posRef.current.x;
      const curY = posRef.current.y;
      let toX = curX;
      let toY = curY;

      for (let attempt = 0; attempt < 8; attempt++) {
        const preferSides = b.isCompact || Math.random() < 0.55;
        if (preferSides) {
          const leftSide = Math.random() < 0.5;
          const band = Math.min(220, (b.maxX - b.minX) * 0.34);
          toX = leftSide ? b.minX + Math.random() * band : b.maxX - Math.random() * band;
        } else {
          toX = b.minX + Math.random() * (b.maxX - b.minX);
        }
        toY = b.minY + Math.random() * (b.maxY - b.minY);

        const dist = Math.hypot(toX - curX, toY - curY);
        const minDist = forceFar ? Math.min(220, b.vw * 0.32) : Math.min(130, b.vw * 0.2);
        if (dist >= minDist) break;
      }

      planRef.current = makePlan(curX, curY, toX, toY, now, 1, 0);
    };

    const triggerDodgeHop = (now: number, awayFromX: number, awayFromY: number) => {
      const b = getSafeBounds(botSize);
      const curX = posRef.current.x;
      const curY = posRef.current.y;
      const dx = curX - awayFromX;
      const dy = curY - awayFromY;
      const len = Math.hypot(dx, dy) || 1;

      // Hop diagonally away into open space with playful bounce
      const angleJitter = (Math.random() - 0.5) * 0.85;
      const cosA = Math.cos(angleJitter);
      const sinA = Math.sin(angleJitter);
      const dirX = (dx / len) * cosA - (dy / len) * sinA;
      const dirY = (dx / len) * sinA + (dy / len) * cosA;
      const hopDist = clamp(Math.min(260, b.vw * 0.28), 140, 260);

      let toX = clamp(curX + dirX * hopDist, b.minX, b.maxX);
      let toY = clamp(curY + dirY * hopDist, b.minY, b.maxY);

      // If cornered against an edge, bound toward the opposite half
      if (Math.hypot(toX - curX, toY - curY) < 95) {
        toX = curX > b.vw * 0.5 ? b.minX + 90 : b.maxX - 90;
        toY = curY > b.vh * 0.5 ? b.minY + 90 : b.maxY - 90;
      }

      lastDodgeAtRef.current = now;
      planRef.current = makePlan(curX, curY, toX, toY, now, 1.38, 42);
      triggerExcited(720);
    };

    nextMoveAtRef.current = performance.now() + cfgRef.current.initialDelayMs;
    let rafId = 0;

    const tick = (now: number) => {
      if (document.hidden) {
        rafId = requestAnimationFrame(tick);
        return;
      }

      const cfg = cfgRef.current;

      // Smoothly decay scroll inertia and pointer velocity
      scrollInertiaRef.current *= 0.88;
      if (Math.abs(scrollInertiaRef.current) < 0.08) scrollInertiaRef.current = 0;
      if (now - pointerRef.current.lastTs > 120) {
        pointerRef.current.speed *= 0.82;
      }

      const idleMs = Date.now() - lastUserActivityRef.current;
      const b = getSafeBounds(botSize);
      const ptr = pointerRef.current;
      const dxPtr = ptr.active ? ptr.x - posRef.current.x : 0;
      const dyPtr = ptr.active ? ptr.y - posRef.current.y : 0;
      const distPtr = ptr.active ? Math.hypot(dxPtr, dyPtr) : Infinity;

      // Playful cursor dodge trigger (fast swipe in 'playful' mode, or close approach in 'shy' mode)
      const canDodge = now - lastDodgeAtRef.current >= cfg.dodgeCooldownMs;
      const wantsDodge =
        ptr.active &&
        canDodge &&
        distPtr < cfg.cursorDodgeRadius &&
        ((cfg.cursorMode === 'playful' && ptr.speed >= cfg.dodgeSpeedThreshold) ||
          cfg.cursorMode === 'shy');

      if (wantsDodge) {
        triggerDodgeHop(now, ptr.x, ptr.y);
      }

      if (planRef.current) {
        const p = planRef.current;
        const rawT = clamp((now - p.startAt) / p.duration, 0, 1);
        const t = easeInOutSine(rawT);
        const inv = 1 - t;

        const x = inv * inv * p.fromX + 2 * inv * t * p.ctrlX + t * t * p.toX;
        const y = inv * inv * p.fromY + 2 * inv * t * p.ctrlY + t * t * p.toY;

        const vx = 2 * inv * (p.ctrlX - p.fromX) + 2 * t * (p.toX - p.ctrlX);
        const hopPhase = Math.abs(Math.sin(rawT * p.hops * Math.PI));
        const envelope = Math.sin(rawT * Math.PI);
        const hopY = hopPhase * p.hopHeight * (0.45 + 0.55 * envelope);
        const tilt = clamp(vx / 48, -13, 13) * (0.4 + 0.6 * hopPhase);

        const stretch = (hopPhase - 0.35) * 0.095;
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

        setCuriousSafe(false);
        setMoodSafe('working');

        if (rawT >= 1) {
          planRef.current = null;
          const pauseSpan = Math.max(0, cfg.maxPauseMs - cfg.minPauseMs);
          nextMoveAtRef.current = now + cfg.minPauseMs + Math.random() * pauseSpan;
          setMoodSafe('default');
        }
      } else {
        // Resting / curious interaction pose
        const breath = Math.sin(now * 0.0026) * 2.4;
        let tilt = Math.sin(now * 0.0014) * 2.2;
        let hoverLift = Math.max(0, breath);

        const cursorNearby =
          ptr.active &&
          cfg.cursorMode !== 'shy' &&
          distPtr < cfg.cursorAwarenessRadius;

        if (cursorNearby) {
          // Gently lean toward the cursor and drift closer if within curious ring (stops comfortably at ~75px so clicking is effortless)
          const pullFactor = 1 - distPtr / cfg.cursorAwarenessRadius;
          tilt = clamp((dxPtr / Math.max(80, distPtr)) * 10 * pullFactor, -10, 10);
          hoverLift += pullFactor * 4.5;

          if (distPtr > 78 && cfg.cursorApproachStrength > 0) {
            const step = cfg.cursorApproachStrength * pullFactor * 1.4;
            posRef.current.x = clamp(posRef.current.x + (dxPtr / distPtr) * step, b.minX, b.maxX);
            posRef.current.y = clamp(posRef.current.y + (dyPtr / distPtr) * step, b.minY, b.maxY);
          }

          // Pause autonomous wandering slightly while actively engaging with the user's cursor
          if (distPtr < 120) {
            nextMoveAtRef.current = Math.max(nextMoveAtRef.current, now + 900);
          }
          setCuriousSafe(distPtr < 160);
        } else {
          setCuriousSafe(false);
        }

        posRef.current.x = clamp(posRef.current.x, b.minX, b.maxX);
        posRef.current.y = clamp(posRef.current.y, b.minY, b.maxY);

        applyTransform(
          posRef.current.x,
          clamp(posRef.current.y + scrollInertiaRef.current, b.minY, b.maxY),
          hoverLift,
          tilt,
          1,
          1
        );

        if (idleMs > cfg.sleepAfterIdleMs && !isExcited) {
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
    triggerExcited(1050);

    const cfg = cfgRef.current;
    const b = getSafeBounds(botSize);
    const curX = posRef.current.x || b.maxX - 30;
    const curY = posRef.current.y || b.maxY - 30;
    const goLeft = curX > b.vw * 0.5;
    const toX = goLeft
      ? b.minX + Math.random() * Math.min(260, (b.maxX - b.minX) * 0.4)
      : b.maxX - Math.random() * Math.min(260, (b.maxX - b.minX) * 0.4);
    const toY = b.minY + Math.random() * (b.maxY - b.minY);
    const dist = Math.max(120, Math.hypot(toX - curX, toY - curY));
    const pace = Math.max(0.5, cfg.speedMultiplier * 1.25);

    planRef.current = {
      fromX: curX,
      fromY: curY,
      toX,
      toY,
      ctrlX: clamp((curX + toX) * 0.5, b.minX, b.maxX),
      ctrlY: clamp(Math.min(curY, toY) - 65, b.minY, b.maxY),
      startAt: performance.now(),
      duration: clamp((1300 + dist * cfg.msPerPixel) / pace, 1250, 2900),
      hops: Math.max(2, Math.min(5, Math.round(dist / Math.max(60, cfg.hopStepPx)))),
      hopHeight: (b.isCompact ? cfg.hopHeightMobile : cfg.hopHeightDesktop) * 1.2,
    };
  };

  if (!isVisible) return null;

  const activeState: BotMood = isExcited ? 'working' : mood;
  const showMouth = isExcited || isCurious || activeState === 'working';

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
              face={showMouth ? 'mouth' : 'eyes'}
              state={activeState}
              speed={isExcited ? 1.48 : activeState === 'working' ? 1.18 : isCurious ? 1.08 : 0.92}
              whirl={isExcited ? 1.1 : 0}
              jumpHeight={30}
              jumpEvery={activeState === 'default' && !isCurious ? 6 : 0}
            />
          </span>
        </button>
      </div>
    </div>
  );
};

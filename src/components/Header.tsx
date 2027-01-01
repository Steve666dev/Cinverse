import React, { useState, useRef, useEffect, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import { useWatchlist } from '../context/watchlistStore';
import { Dock, DockIcon, DockItem, DockLabel } from './core/dock';
import { CineverseDoodleLogo } from './core/CineverseDoodleLogo';
import { CinemaCameraAvatar, type CameraLogoPhase } from './CinemaCameraAvatar';
import { SearchArrowMetalButton } from './SearchArrowMetalButton';
import { SearchCapsuleBeam } from './SearchCapsuleBeam';
import gsap from 'gsap';
import { lockBodyScroll, unlockBodyScroll } from '../utils/scrollLock';
import { useDialogFocusTrap } from '../utils/dialogFocusTrap';
import { getScrollBehavior } from '../utils/motionPrefs';
import './Header.css';

const GENRES = [
  { id: 0,     label: 'All',        emoji: '🎬' },
  { id: 28,    label: 'Action',     emoji: '💥' },
  { id: 12,    label: 'Adventure',  emoji: '🗺️' },
  { id: 16,    label: 'Animation',  emoji: '🎨' },
  { id: 35,    label: 'Comedy',     emoji: '😂' },
  { id: 80,    label: 'Crime',      emoji: '🔫' },
  { id: 99,    label: 'Documentary',emoji: '🎙️' },
  { id: 18,    label: 'Drama',      emoji: '🎭' },
  { id: 10751, label: 'Family',     emoji: '👨‍👩‍👧' },
  { id: 14,    label: 'Fantasy',    emoji: '🧙' },
  { id: 36,    label: 'History',    emoji: '📜' },
  { id: 27,    label: 'Horror',     emoji: '👻' },
  { id: 10402, label: 'Music',      emoji: '🎵' },
  { id: 9648,  label: 'Mystery',    emoji: '🔍' },
  { id: 10749, label: 'Romance',    emoji: '❤️' },
  { id: 878,   label: 'Sci-Fi',     emoji: '🚀' },
  { id: 53,    label: 'Thriller',   emoji: '😱' },
  { id: 10752, label: 'War',        emoji: '⚔️' },
  { id: 37,    label: 'Western',    emoji: '🤠' },
];

const LANGUAGES = [
  { code: '',   label: 'All Languages', flag: '' },
  { code: 'en', label: 'English',       flag: '🇺🇸' },
  { code: 'hi', label: 'Hindi',         flag: '🇮🇳' },
  { code: 'ta', label: 'Tamil',         flag: '🇮🇳' },
  { code: 'te', label: 'Telugu',        flag: '🇮🇳' },
  { code: 'ml', label: 'Malayalam',     flag: '🇮🇳' },
  { code: 'kn', label: 'Kannada',       flag: '🇮🇳' },
  { code: 'ko', label: 'Korean',        flag: '🇰🇷' },
  { code: 'ja', label: 'Japanese',      flag: '🇯🇵' },
  { code: 'zh', label: 'Chinese',       flag: '🇨🇳' },
  { code: 'fr', label: 'French',        flag: '🇫🇷' },
  { code: 'es', label: 'Spanish',       flag: '🇪🇸' },
  { code: 'de', label: 'German',        flag: '🇩🇪' },
  { code: 'it', label: 'Italian',       flag: '🇮🇹' },
  { code: 'pt', label: 'Portuguese',    flag: '🇧🇷' },
  { code: 'ru', label: 'Russian',       flag: '🇷🇺' },
  { code: 'ar', label: 'Arabic',        flag: '🇸🇦' },
  { code: 'tr', label: 'Turkish',       flag: '🇹🇷' },
  { code: 'th', label: 'Thai',          flag: '🇹🇭' },
  { code: 'id', label: 'Indonesian',    flag: '🇮🇩' },
];

interface HeaderProps {
  onSearch?: (query: string) => void;
  onDiscover?: (genreId: number, langCode: string) => void;
  introReady?: boolean;
}

const Header: React.FC<HeaderProps> = ({ onSearch, onDiscover, introReady = true }) => {
  const { watchlist } = useWatchlist();
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeGenre, setActiveGenre] = useState(GENRES[0]);
  const [activeLang, setActiveLang] = useState(LANGUAGES[0]);
  const [activeTab, setActiveTab] = useState<'search' | 'genre' | 'language'>('search');
  const capsuleBarRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<Record<'search' | 'genre' | 'language', HTMLButtonElement | null>>({
    search: null,
    genre: null,
    language: null,
  });
  const [thumbStyle, setThumbStyle] = useState<{ left: number; width: number; ready: boolean }>({
    left: 0,
    width: 0,
    ready: false,
  });

  const inputRef = useRef<HTMLInputElement>(null);
  const headerRef = useRef<HTMLElement>(null);
  const isHeaderHiddenRef = useRef(false);
  const navScrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [isDockVisible, setIsDockVisible] = useState(false);
  const [logoPhase, setLogoPhase] = useState<CameraLogoPhase>(() =>
    typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      ? 'ready'
      : 'waiting'
  );
  const [logoReplayKey, setLogoReplayKey] = useState(0);
  const [logoProjectProgress, setLogoProjectProgress] = useState(0);
  const [isLogoHovered, setIsLogoHovered] = useState(false);
  const [cameraAimY, setCameraAimY] = useState(0);
  const logoBtnRef = useRef<HTMLButtonElement>(null);
  const [cameraFlashSeq, setCameraFlashSeq] = useState(0);
  const [cameraSize, setCameraSize] = useState(() => (typeof window !== 'undefined' && window.innerWidth < 640 ? 50 : 64));
  const cameraWalkerRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const onResize = () => setCameraSize(window.innerWidth < 640 ? 50 : 64);
    window.addEventListener('resize', onResize, { passive: true });
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Every refresh (and on logo click): vintage camera walks in from the left on its tripod sticks,
  // plants down, switches ON, and projects C-I-N-E-V-E-R-S-E one letter at a time.
  useEffect(() => {
    if (!introReady) return;
    const walker = cameraWalkerRef.current;
    const reduced = Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

    if (reduced) {
      if (walker) gsap.set(walker, { x: 0, y: 0, opacity: 1 });
      queueMicrotask(() => {
        setLogoPhase('ready');
        setLogoProjectProgress(1);
      });
      return;
    }

    const startOffset = window.innerWidth < 640 ? -68 : -132;
    const timers: Array<ReturnType<typeof setTimeout>> = [];

    if (walker) {
      gsap.killTweensOf(walker);
      gsap.set(walker, { x: startOffset, y: 0, rotation: -3, opacity: 0 });
    }

    const startWalk = setTimeout(() => {
      setLogoProjectProgress(0);
      setLogoPhase('walking');

      if (walker) {
        const steps = 5;
        const stepDur = 0.245;
        const walkTl = gsap.timeline();
        walkTl.to(walker, { opacity: 1, duration: 0.2, ease: 'power1.out' }, 0);

        // 5 distinct physical strides: lift -> surge forward -> weighted plant
        for (let i = 0; i < steps; i++) {
          const t0 = i * stepDur;
          const progress = (i + 1) / steps;
          // Slight deceleration on the final braking step
          const easedX = startOffset * Math.pow(1 - progress, 1.08);
          const lift = i === steps - 1 ? -4.5 : -7.5;
          const lean = i % 2 === 0 ? 3.2 : -1.4;

          walkTl
            .to(walker, { x: easedX, duration: stepDur * 0.84, ease: 'power2.inOut' }, t0)
            .to(walker, { y: lift, rotation: lean, duration: stepDur * 0.44, ease: 'power2.out' }, t0)
            .to(walker, { y: 1.2, rotation: 0.8, duration: stepDur * 0.42, ease: 'power3.in' }, t0 + stepDur * 0.44)
            .to(walker, { y: 0, rotation: 0, duration: stepDur * 0.14, ease: 'power1.out' }, t0 + stepDur * 0.86);
        }

        // Crisp braking settle right as tripod plants
        const arriveAt = steps * stepDur;
        walkTl
          .to(walker, { x: 2.5, rotation: 2.4, duration: 0.1, ease: 'power2.out' }, arriveAt)
          .to(walker, { x: 0, y: 0, rotation: 0, duration: 0.26, ease: 'back.out(2.2)' }, arriveAt + 0.1);
      }

      // Plant tripod & switch camera ON (tally flicker + crank + lens ignition)
      timers.push(
        setTimeout(() => {
          setLogoPhase('powering');
          setCameraFlashSeq((s) => s + 1);
        }, 1260)
      );

      // Open golden beam & project C-I-N-E-V-E-R-S-E one letter at a time
      timers.push(
        setTimeout(() => {
          setLogoPhase('projecting');
        }, 1680)
      );
    }, 60);
    timers.push(startWalk);

    return () => {
      timers.forEach((t) => clearTimeout(t));
      if (walker) gsap.killTweensOf(walker);
    };
  }, [introReady, logoReplayKey]);


  useEffect(() => {
    if (isOpen && activeTab === 'search' && inputRef.current) {
      inputRef.current.focus();
    }
  }, [isOpen, activeTab]);

  useEffect(() => {
    return () => {
      if (navScrollTimerRef.current !== null) clearTimeout(navScrollTimerRef.current);
    };
  }, []);

  const searchOverlayRef = useRef<HTMLDivElement>(null);
  useDialogFocusTrap(searchOverlayRef, isOpen, { initialFocusRef: inputRef });

  useLayoutEffect(() => {
    const el = searchOverlayRef.current as (HTMLDivElement & { inert?: boolean }) | null;
    if (!el) return;
    if (isOpen) {
      el.inert = false;
      el.removeAttribute('inert');
    } else {
      el.inert = true;
      el.setAttribute('inert', '');
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    lockBodyScroll();
    return () => unlockBodyScroll();
  }, [isOpen]);

  // Close on ESC
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setIsOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (onSearch && query.trim()) {
      onSearch(query);
      setIsOpen(false);
      setQuery('');
      if (navScrollTimerRef.current !== null) clearTimeout(navScrollTimerRef.current);
      navScrollTimerRef.current = setTimeout(() => document.getElementById('search-results')?.scrollIntoView({ behavior: getScrollBehavior() }), 200);
    }
  };

  const handleGenreSelect = (genre: typeof GENRES[0]) => {
    setActiveGenre(genre);
    if (onDiscover) onDiscover(genre.id, activeLang.code);
    setIsOpen(false);
    if (navScrollTimerRef.current !== null) clearTimeout(navScrollTimerRef.current);
    navScrollTimerRef.current = setTimeout(() => document.getElementById('discover')?.scrollIntoView({ behavior: getScrollBehavior() }), 200);
  };

  const handleLangSelect = (lang: typeof LANGUAGES[0]) => {
    setActiveLang(lang);
    if (onDiscover) onDiscover(activeGenre.id, lang.code);
    setIsOpen(false);
    if (navScrollTimerRef.current !== null) clearTimeout(navScrollTimerRef.current);
    navScrollTimerRef.current = setTimeout(() => document.getElementById('discover')?.scrollIntoView({ behavior: getScrollBehavior() }), 200);
  };

  const handleLogoClick = () => {
    setLogoReplayKey((k) => k + 1);
    window.scrollTo({ top: 0, behavior: getScrollBehavior() });
  };

  const handleWatchlistClick = () => (document.getElementById('watchlist') || document.getElementById('discover'))?.scrollIntoView({ behavior: getScrollBehavior() });

  // Unified scroll handler: Smart Header hide/show + Floating Dock visibility
  useEffect(() => {
    let rafId: number | null = null;
    let lastScrollY = window.scrollY;

    const hasClearedCdSection = (currentScrollY: number): boolean => {
      if (currentScrollY <= 20) return false;
      const cdHero = document.getElementById('upcoming-theaters') || document.querySelector('.a24-disc-hero');
      if (cdHero) {
        const rect = cdHero.getBoundingClientRect();
        if (rect.height > 0) {
          return rect.bottom <= Math.max(140, window.innerHeight * 0.25);
        }
      }
      return currentScrollY > Math.max(window.innerHeight * 0.75, 520);
    };

    let inFeedback = false;
    const updateDockVisibility = (currentScrollY: number) => {
      const nextVisible = hasClearedCdSection(currentScrollY) && !inFeedback;
      setIsDockVisible((prev) => (prev === nextVisible ? prev : nextVisible));
    };

    const feedbackEl = document.getElementById('feedback');
    const feedbackObserver = feedbackEl && typeof IntersectionObserver !== 'undefined'
      ? new IntersectionObserver(([entry]) => {
          inFeedback = Boolean(entry?.isIntersecting);
          const y = window.scrollY || document.documentElement.scrollTop;
          updateDockVisibility(y);
        }, { rootMargin: '0px 0px -30% 0px' })
      : null;
    if (feedbackEl && feedbackObserver) feedbackObserver.observe(feedbackEl);

    const onScroll = () => {
      if (rafId !== null) return;
      rafId = requestAnimationFrame(() => {
        rafId = null;
        const currentScrollY = window.scrollY || document.documentElement.scrollTop;

        if (headerRef.current) {
          const shouldHide = currentScrollY > 100 && currentScrollY > lastScrollY;
          if (shouldHide !== isHeaderHiddenRef.current) {
            isHeaderHiddenRef.current = shouldHide;
            gsap.to(headerRef.current, {
              yPercent: shouldHide ? -100 : 0,
              duration: 0.35,
              ease: 'power2.out',
              overwrite: 'auto',
            });
          }
          headerRef.current.classList.toggle('scrolled', currentScrollY > 50);
        }
        lastScrollY = currentScrollY;

        updateDockVisibility(currentScrollY);
      });
    };

    const handleResize = () => {
      onScroll();
    };

    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', handleResize, { passive: true });
    const headerEl = headerRef.current;
    return () => {
      if (headerEl) gsap.killTweensOf(headerEl);
      feedbackObserver?.disconnect();
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', handleResize);
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, []);

  const [openAnimPhase, setOpenAnimPhase] = useState<'initial' | 'expanded'>('initial');

  useLayoutEffect(() => {
    const bar = capsuleBarRef.current;
    const activeEl = tabRefs.current[activeTab];
    if (!bar || !activeEl) return;

    const updateThumb = () => {
      const barRect = bar.getBoundingClientRect();
      const tabRect = activeEl.getBoundingClientRect();
      if (tabRect.width <= 0) return;
      const left = Math.round(tabRect.left - barRect.left - (parseFloat(getComputedStyle(bar).paddingLeft) || 0));
      const width = Math.round(tabRect.width);
      setThumbStyle((prev) =>
        prev.ready && prev.left === left && prev.width === width
          ? prev
          : { left, width, ready: true }
      );
    };

    updateThumb();
    const raf = requestAnimationFrame(updateThumb);
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateThumb) : null;
    ro?.observe(bar);
    ro?.observe(activeEl);
    window.addEventListener('resize', updateThumb);

    return () => {
      cancelAnimationFrame(raf);
      ro?.disconnect();
      window.removeEventListener('resize', updateThumb);
    };
  }, [activeTab, isOpen, openAnimPhase]);
  const animState: 'closed' | 'initial' | 'expanded' = isOpen ? openAnimPhase : 'closed';

  useEffect(() => {
    if (!isOpen) return;
    let expandTimer: ReturnType<typeof setTimeout> | null = null;
    const rafId = requestAnimationFrame(() => {
      setOpenAnimPhase('initial');
      expandTimer = setTimeout(() => {
        setOpenAnimPhase('expanded');
        if (inputRef.current) {
          inputRef.current.focus();
        }
      }, 40);
    });
    return () => {
      cancelAnimationFrame(rafId);
      if (expandTimer) clearTimeout(expandTimer);
    };
  }, [isOpen]);

  return (
    <>
      <header ref={headerRef}>
        <button
          ref={logoBtnRef}
          type="button"
          className={`logo header-cinema-logo is-phase-${logoPhase}`}
          onClick={handleLogoClick}
          onMouseEnter={() => {
            setIsLogoHovered(true);
            if (logoPhase === 'ready') setCameraFlashSeq((s) => s + 1);
          }}
          onMouseMove={(e) => {
            const btn = logoBtnRef.current;
            if (!btn) return;
            const rect = btn.getBoundingClientRect();
            const ny = Math.max(-1, Math.min(1, ((e.clientY - rect.top) / Math.max(1, rect.height) - 0.5) * 2));
            setCameraAimY(ny);
            btn.style.setProperty('--beam-tilt', `${(ny * 4.5).toFixed(2)}deg`);
          }}
          onMouseLeave={() => {
            setIsLogoHovered(false);
            setCameraAimY(0);
            logoBtnRef.current?.style.setProperty('--beam-tilt', '0deg');
          }}
          title="Cineverse Home"
        >
          <span className="sr-only">Cineverse Home</span>
          <span className="header-camera-stage">
            <span ref={cameraWalkerRef} className="header-camera-walker">
              <CinemaCameraAvatar
                size={cameraSize}
                phase={logoPhase}
                projectProgress={logoProjectProgress}
                isHovered={isLogoHovered}
                flashSeq={cameraFlashSeq}
                aimY={cameraAimY}
              />
            </span>
          </span>
          <span className="header-wordmark-stage">
            <span
              className={`cinema-logo-beam ${logoPhase === 'projecting' ? 'is-projecting' : logoPhase === 'powering' ? 'is-igniting' : isLogoHovered && logoPhase === 'ready' ? 'is-glow' : logoPhase === 'ready' ? 'is-ambient' : ''}`}
              aria-hidden="true"
            />
            <CineverseDoodleLogo
              revealActive={logoPhase === 'projecting' || logoPhase === 'ready'}
              replayKey={logoReplayKey}
              onProgress={setLogoProjectProgress}
              onRevealComplete={() => setLogoPhase('ready')}
              beamLit={isLogoHovered && logoPhase === 'ready'}
            />
          </span>
        </button>
      </header>

      {/* Unified Search Drop-down down from CINEVERSE Header */}
      {createPortal(
        <div
          ref={searchOverlayRef}
          className={`header-motion-search-overlay${isOpen ? ' open' : ''}`}
          onClick={() => setIsOpen(false)}
          role={isOpen ? 'dialog' : undefined}
          aria-modal={isOpen ? 'true' : undefined}
          aria-hidden={!isOpen}
          aria-label="Search and filter movies"
        >
          <div className={`search-ambient-glow ${animState === 'expanded' ? 'glow-expanded' : animState === 'initial' ? 'glow-active' : ''}`} />

          <div
            className="search-motion-stage"
            onClick={e => e.stopPropagation()}
          >
            <div
              className={`search-motion-pill ${
                animState === 'expanded'
                  ? 'state-expanded shimmer'
                  : animState === 'initial'
                  ? 'state-initial'
                  : 'state-hidden'
              }`}
            >
              <svg
                className={`search-motion-icon ${
                  animState === 'expanded' ? 'icon-shift' : 'icon-pop'
                }`}
                viewBox="0 0 64 64"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
              >
                <circle className="icon-circle" cx="27" cy="27" r="16.5" stroke="currentColor" strokeWidth="5.5" />
                <path className="icon-handle" d="M39.5 40.5L52 53" stroke="currentColor" strokeWidth="5.5" strokeLinecap="round" />
              </svg>

              <form onSubmit={handleSearchSubmit} className="search-pill-form">
                <input
                  ref={inputRef}
                  type="text"
                  className="search-pill-input"
                  aria-label="Search movies, directors, keywords"
                  placeholder="Search movies, directors, keywords..."
                  value={query}
                  onChange={e => setQuery(e.target.value)}
                />
                {query && (
                  <button
                    type="button"
                    className="search-pill-clear"
                    onClick={() => {
                      setQuery('');
                      inputRef.current?.focus();
                    }}
                    aria-label="Clear query"
                  >
                    ✕
                  </button>
                )}
                <SearchArrowMetalButton active={isOpen} />
              </form>
            </div>

            <div className={`search-capsule-panel ${animState === 'expanded' ? 'panel-visible' : ''}`}>
              <div className="search-capsule-bar" ref={capsuleBarRef}>
                <div
                  className={`search-capsule-water-thumb ${thumbStyle.ready ? 'is-ready' : ''}`}
                  aria-hidden="true"
                  style={{
                    width: thumbStyle.width > 0 ? `${thumbStyle.width}px` : undefined,
                    transform: `translate3d(${thumbStyle.left}px, 0, 0)`,
                  }}
                >
                  <SearchCapsuleBeam active={isOpen && thumbStyle.ready}>
                    <div className="search-capsule-water-drop" />
                  </SearchCapsuleBeam>
                </div>
                <button
                  ref={(el) => { tabRefs.current.search = el; }}
                  type="button"
                  className={`search-capsule-tab ${activeTab === 'search' ? 'active' : ''}`}
                  onClick={() => {
                    setActiveTab('search');
                    inputRef.current?.focus();
                  }}
                >
                  Search
                </button>
                <button
                  ref={(el) => { tabRefs.current.genre = el; }}
                  type="button"
                  className={`search-capsule-tab ${activeTab === 'genre' ? 'active' : ''}`}
                  onClick={() => setActiveTab('genre')}
                >
                  Categories
                </button>
                <button
                  ref={(el) => { tabRefs.current.language = el; }}
                  type="button"
                  className={`search-capsule-tab ${activeTab === 'language' ? 'active' : ''}`}
                  onClick={() => setActiveTab('language')}
                >
                  Languages
                </button>
              </div>

              {activeTab === 'genre' && (
                <div className="search-quick-grid">
                  {GENRES.map(g => (
                    <button
                      key={g.id}
                      type="button"
                      aria-pressed={activeGenre.id === g.id}
                      className={`search-quick-chip ${activeGenre.id === g.id ? 'active' : ''}`}
                      onClick={() => handleGenreSelect(g)}
                    >
                      <span>{g.label}</span>
                    </button>
                  ))}
                </div>
              )}

              {activeTab === 'language' && (
                <div className="search-quick-grid">
                  {LANGUAGES.map(l => (
                    <button
                      key={l.code}
                      type="button"
                      aria-pressed={activeLang.code === l.code}
                      className={`search-quick-chip ${activeLang.code === l.code ? 'active' : ''}`}
                      onClick={() => handleLangSelect(l)}
                    >
                      {l.flag && <span>{l.flag}</span>}
                      <span>{l.label}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* SVG Chromatic Displacement Glass Filter for Liquid Glass Dock */}
      <svg className="glass-surface__filter" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <defs>
          <filter id="glass-filter-_r_b_" colorInterpolationFilters="sRGB" x="0%" y="0%" width="100%" height="100%">
            <feImage
              x="0"
              y="0"
              width="100%"
              height="100%"
              preserveAspectRatio="none"
              result="map"
              href="/glass-map.png"
            />
            <feDisplacementMap in="SourceGraphic" in2="map" id="redchannel" result="dispRed" scale="-20" xChannelSelector="R" yChannelSelector="G" />
            <feColorMatrix in="dispRed" type="matrix" values="1 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0" result="red" />
            <feDisplacementMap in="SourceGraphic" in2="map" id="greenchannel" result="dispGreen" scale="-24" xChannelSelector="R" yChannelSelector="G" />
            <feColorMatrix in="dispGreen" type="matrix" values="0 0 0 0 0 0 1 0 0 0 0 0 0 0 0 0 0 0 1 0" result="green" />
            <feDisplacementMap in="SourceGraphic" in2="map" id="bluechannel" result="dispBlue" scale="-28" xChannelSelector="R" yChannelSelector="G" />
            <feColorMatrix in="dispBlue" type="matrix" values="0 0 0 0 0 0 0 0 0 0 1 0 0 0 0 0 0 0 1 0" result="blue" />
            <feBlend in="red" in2="green" mode="screen" result="rg" />
            <feBlend in="rg" in2="blue" mode="screen" result="output" />
            <feGaussianBlur in="output" stdDeviation="3" />
          </filter>
        </defs>
      </svg>

      {/* Floating Liquid Glass Apple Style Dock */}
      <div className={`wrapper apple-dock-wrapper ${isDockVisible ? 'dock-visible' : 'dock-hidden'}`}>
        <div className="liquidglass">
          <Dock direction="middle" magnification={82} distance={130} className="apple-glass-dock">
            <DockItem
              size={54}
              aria-label="Search"
              onClick={() => { setIsOpen(true); setActiveTab('search'); }}
              className="aspect-square cursor-pointer flex items-center justify-center select-none"
            >
              <DockLabel>Search</DockLabel>
              <DockIcon>
                <div className="dock-logo-container">
                  <img src="/dock/search.webp" alt="" width={44} height={44} loading="lazy" decoding="async" className="dock-logo-img dock-logo-search" />
                </div>
              </DockIcon>
            </DockItem>

            <DockItem
              size={54}
              aria-label="Categories"
              onClick={() => { setIsOpen(true); setActiveTab('genre'); }}
              className="aspect-square cursor-pointer flex items-center justify-center select-none"
            >
              <DockLabel>Categories</DockLabel>
              <DockIcon>
                <div className="dock-logo-container">
                  <img src="/dock/categories.webp" alt="" width={44} height={44} loading="lazy" decoding="async" className="dock-logo-img dock-logo-categories" />
                </div>
              </DockIcon>
            </DockItem>

            <DockItem
              size={54}
              aria-label="Languages"
              onClick={() => { setIsOpen(true); setActiveTab('language'); }}
              className="aspect-square cursor-pointer flex items-center justify-center select-none"
            >
              <DockLabel>Languages</DockLabel>
              <DockIcon>
                <div className="dock-logo-container">
                  <img src="/dock/languages.webp" alt="" width={44} height={44} loading="lazy" decoding="async" className="dock-logo-img dock-logo-languages" />
                </div>
              </DockIcon>
            </DockItem>

            <DockItem
              size={54}
              aria-label="Watchlist"
              onClick={handleWatchlistClick}
              className="aspect-square cursor-pointer flex items-center justify-center select-none relative"
            >
              <DockLabel>Watchlist</DockLabel>
              <DockIcon>
                <div className="dock-logo-container">
                  <img src="/dock/watchlist.webp" alt="" width={44} height={44} loading="lazy" decoding="async" className="dock-logo-img dock-logo-watchlist" />
                  {watchlist.size > 0 && <span className="watch-count">{watchlist.size}</span>}
                </div>
              </DockIcon>
            </DockItem>
          </Dock>
        </div>
      </div>
    </>
  );
};

export default Header;

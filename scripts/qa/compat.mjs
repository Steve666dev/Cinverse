import './mockUpstream.mjs';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { chromium, firefox, webkit, devices } from 'playwright';
import AxePkg from '@axe-core/playwright';
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';
import { createVercelServer } from '../dev/vercelEmulator.mjs';

const AxeBuilder = AxePkg.AxeBuilder || AxePkg;

process.env.TMDB_KEY ||= 'k';
process.env.OMDB_API_KEY ||= 'o';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = process.env.ROOT || path.resolve(__dirname, '../..');
const IS_BASELINE = process.argv.includes('--baseline');
const FILTER_ARG = process.argv.find((a) => a.startsWith('--filter='));
const FILTER = FILTER_ARG ? FILTER_ARG.slice('--filter='.length).toLowerCase() : null;

const BASELINE_DIR = path.join(ROOT, 'docs', 'compat-baseline');
const BASELINE_SHOTS = path.join(BASELINE_DIR, 'screenshots');
const CURRENT_DIR = path.join(ROOT, 'docs', 'compat-latest');
const CURRENT_SHOTS = path.join(CURRENT_DIR, 'screenshots');

const OUT_DIR = IS_BASELINE ? BASELINE_DIR : CURRENT_DIR;
const OUT_SHOTS = IS_BASELINE ? BASELINE_SHOTS : CURRENT_SHOTS;
fs.mkdirSync(OUT_SHOTS, { recursive: true });

// Minimal valid 200x300 PNG fixture for stubbed external posters
function makeFixturePng(w = 200, h = 300) {
  const png = new PNG({ width: w, height: h });
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      png.data[i] = 28 + Math.floor((x / w) * 60);
      png.data[i + 1] = 32 + Math.floor((y / h) * 50);
      png.data[i + 2] = 52;
      png.data[i + 3] = 255;
    }
  }
  return PNG.sync.write(png);
}
const POSTER_PNG = makeFixturePng(200, 300);

function pickDevice(name, fallback) {
  return devices[name] ? { ...devices[name] } : fallback;
}

const PROFILES = [
  // Phones
  { id: 'iphone-se-webkit', label: 'iPhone SE (WebKit)', engine: 'webkit', touch: true, context: pickDevice('iPhone SE', { viewport: { width: 375, height: 667 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }) },
  { id: 'iphone-13-webkit', label: 'iPhone 13 (WebKit)', engine: 'webkit', touch: true, context: pickDevice('iPhone 13', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true }) },
  { id: 'iphone-15-pro-max-webkit', label: 'iPhone 15 Pro Max (WebKit)', engine: 'webkit', touch: true, context: pickDevice('iPhone 15 Pro Max', { viewport: { width: 430, height: 932 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true }) },
  { id: 'pixel-7-chromium', label: 'Pixel 7 (Chromium)', engine: 'chromium', touch: true, context: pickDevice('Pixel 7', { viewport: { width: 412, height: 915 }, deviceScaleFactor: 2.625, isMobile: true, hasTouch: true }) },
  { id: 'galaxy-s9-plus-chromium', label: 'Galaxy S9+ (Chromium)', engine: 'chromium', touch: true, context: pickDevice('Galaxy S9+', { viewport: { width: 360, height: 740 }, deviceScaleFactor: 4, isMobile: true, hasTouch: true }) },
  { id: 'galaxy-fold-chromium', label: 'Galaxy Fold 280x653 (Chromium)', engine: 'chromium', touch: true, context: { viewport: { width: 280, height: 653 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true } },
  { id: 'phone-landscape-webkit', label: 'Phone Landscape 844x390 (WebKit)', engine: 'webkit', touch: true, context: { viewport: { width: 844, height: 390 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true } },

  // Tablets
  { id: 'ipad-mini-portrait-webkit', label: 'iPad Mini Portrait (WebKit)', engine: 'webkit', touch: true, context: pickDevice('iPad Mini', { viewport: { width: 768, height: 1024 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }) },
  { id: 'ipad-mini-landscape-webkit', label: 'iPad Mini Landscape (WebKit)', engine: 'webkit', touch: true, context: pickDevice('iPad Mini landscape', { viewport: { width: 1024, height: 768 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }) },
  { id: 'ipad-pro-portrait-webkit', label: 'iPad Pro Portrait (WebKit)', engine: 'webkit', touch: true, context: pickDevice('iPad Pro 11', { viewport: { width: 834, height: 1194 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }) },
  { id: 'ipad-pro-landscape-webkit', label: 'iPad Pro Landscape (WebKit)', engine: 'webkit', touch: true, context: pickDevice('iPad Pro 11 landscape', { viewport: { width: 1194, height: 834 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }) },
  { id: 'galaxy-tab-s4-chromium', label: 'Galaxy Tab S4 (Chromium)', engine: 'chromium', touch: true, context: pickDevice('Galaxy Tab S4', { viewport: { width: 712, height: 1138 }, deviceScaleFactor: 2.25, isMobile: true, hasTouch: true }) },

  // Desktops across Chromium, Firefox, WebKit
  { id: 'desktop-chrome-1366', label: 'Desktop Chromium 1366x768', engine: 'chromium', touch: false, context: { viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1, hasTouch: false } },
  { id: 'desktop-chrome-1536', label: 'Desktop Chromium 1536x730 (125%)', engine: 'chromium', touch: false, context: { viewport: { width: 1536, height: 730 }, deviceScaleFactor: 1.25, hasTouch: false } },
  { id: 'desktop-chrome-1920', label: 'Desktop Chromium 1920x1080', engine: 'chromium', touch: false, context: { viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1, hasTouch: false } },
  { id: 'desktop-chrome-2560', label: 'Desktop Chromium 2560x1440', engine: 'chromium', touch: false, context: { viewport: { width: 2560, height: 1440 }, deviceScaleFactor: 1, hasTouch: false } },
  { id: 'desktop-chrome-3440', label: 'Desktop Chromium 3440x1440 (21:9)', engine: 'chromium', touch: false, context: { viewport: { width: 3440, height: 1440 }, deviceScaleFactor: 1, hasTouch: false } },
  { id: 'desktop-chrome-3840', label: 'Desktop Chromium 3840x2160 (4K)', engine: 'chromium', touch: false, context: { viewport: { width: 3840, height: 2160 }, deviceScaleFactor: 2, hasTouch: false } },
  { id: 'desktop-firefox-1366', label: 'Desktop Firefox 1366x768', engine: 'firefox', touch: false, context: { viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1, hasTouch: false } },
  { id: 'desktop-firefox-1920', label: 'Desktop Firefox 1920x1080', engine: 'firefox', touch: false, context: { viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1, hasTouch: false } },
  { id: 'desktop-webkit-1440', label: 'Desktop Safari/WebKit 1440x900', engine: 'webkit', touch: false, context: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, hasTouch: false } },
  { id: 'desktop-webkit-1920', label: 'Desktop Safari/WebKit 1920x1080', engine: 'webkit', touch: false, context: { viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1, hasTouch: false } },

  // Special modes & degradation profiles
  { id: 'mode-classic-scrollbars-chromium', label: 'Classic Scrollbars (Chromium)', engine: 'chromium', classicScrollbars: true, touch: false, context: { viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1, hasTouch: false } },
  { id: 'mode-classic-scrollbars-firefox', label: 'Classic Scrollbars (Firefox)', engine: 'firefox', classicScrollbars: true, touch: false, context: { viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1, hasTouch: false } },
  { id: 'mode-reduced-motion-chromium', label: 'Reduced Motion (Chromium)', engine: 'chromium', touch: false, context: { viewport: { width: 1366, height: 768 }, reducedMotion: 'reduce', hasTouch: false } },
  { id: 'mode-forced-colors-chromium', label: 'Forced Colors / High Contrast (Chromium)', engine: 'chromium', touch: false, context: { viewport: { width: 1366, height: 768 }, forcedColors: 'active', hasTouch: false } },
  { id: 'mode-zoom-200-chromium', label: 'Zoom 200% (683x384 @ DPR2)', engine: 'chromium', touch: false, context: { viewport: { width: 683, height: 384 }, deviceScaleFactor: 2, hasTouch: false } },
  { id: 'mode-blocked-storage-chromium', label: 'Blocked Storage (Chromium)', engine: 'chromium', blockedStorage: true, touch: false, context: { viewport: { width: 1366, height: 768 }, hasTouch: false } },
  { id: 'mode-blocked-storage-webkit', label: 'Blocked Storage (WebKit)', engine: 'webkit', blockedStorage: true, touch: true, context: pickDevice('iPhone 13', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true }) },
  { id: 'mode-no-webgl-chromium', label: 'WebGL Disabled (Chromium)', engine: 'chromium', noWebGL: true, touch: false, context: { viewport: { width: 1366, height: 768 }, hasTouch: false } },
  { id: 'mode-no-webgl-webkit', label: 'WebGL Disabled (WebKit)', engine: 'webkit', noWebGL: true, touch: true, context: pickDevice('iPhone 13', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true }) },
];

const selectedProfiles = FILTER
  ? PROFILES.filter((p) => p.id.toLowerCase().includes(FILTER) || p.label.toLowerCase().includes(FILTER))
  : PROFILES;

function summarizeError(err) {
  const lines = String(err?.message || err).split('\n').map((line) => line.trim()).filter(Boolean);
  const detail = lines.slice(1).find((line) => /^(?:waiting for|element |locator |intercepts pointer events)/i.test(line));
  return detail ? `${lines[0]} (${detail.slice(0, 140)})` : lines[0];
}

function attachStubs(ctx) {
  return ctx.route(/^https?:\/\/(?!localhost|127\.0\.0\.1)/, (route) => {
    const u = route.request().url();
    if (/fonts|fontshare/.test(u)) {
      return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
    }
    if (/tmdb|wsrv|weserv|ytimg|media-amazon|\.(png|jpe?g|webp|avif|gif)/i.test(u)) {
      return route.fulfill({ status: 200, contentType: 'image/png', body: POSTER_PNG });
    }
    return route.fulfill({ status: 200, contentType: 'text/html', body: '<html></html>' });
  });
}

function launchBrowser(engine, classicScrollbars = false) {
  if (engine === 'chromium') {
    const args = [
      '--no-sandbox',
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist',
    ];
    if (classicScrollbars) {
      args.push('--disable-features=OverlayScrollbar');
    }
    const opts = { headless: true, args };
    if (process.env.CHROMIUM_PATH) opts.executablePath = process.env.CHROMIUM_PATH;
    return chromium.launch(opts);
  }
  if (engine === 'firefox') {
    const firefoxUserPrefs = classicScrollbars
      ? { 'widget.gtk.overlay-scrollbars.enabled': false, 'ui.useOverlayScrollbars': 0 }
      : {};
    return firefox.launch({ headless: true, firefoxUserPrefs });
  }
  return webkit.launch({ headless: true });
}

function compareWithBaseline(id, currentPath) {
  const basePath = path.join(BASELINE_SHOTS, `${id}.png`);
  if (!fs.existsSync(basePath)) return { compared: false, diffPct: null };
  try {
    const imgA = PNG.sync.read(fs.readFileSync(basePath));
    const imgB = PNG.sync.read(fs.readFileSync(currentPath));
    if (imgA.width !== imgB.width || imgA.height !== imgB.height) {
      return { compared: true, diffPct: 100, note: `size mismatch ${imgA.width}x${imgA.height} vs ${imgB.width}x${imgB.height}` };
    }
    const diff = new PNG({ width: imgA.width, height: imgA.height });
    const mismatched = pixelmatch(imgA.data, imgB.data, diff.data, imgA.width, imgA.height, { threshold: 0.15 });
    const diffPct = Number(((mismatched / (imgA.width * imgA.height)) * 100).toFixed(3));
    if (diffPct >= 1) {
      fs.writeFileSync(path.join(OUT_SHOTS, `${id}.diff.png`), PNG.sync.write(diff));
    }
    return { compared: true, diffPct };
  } catch (e) {
    return { compared: false, diffPct: null, note: String(e.message) };
  }
}

async function runProfile(browser, baseUrl, profile) {
  const issues = [];
  const warnings = [];
  const metrics = {};
  const ctxOpts = { ...profile.context };
  delete ctxOpts.defaultBrowserType;
  if (profile.engine === 'firefox') {
    delete ctxOpts.isMobile;
  }
  // Software rasterization cost scales with physical pixels; huge 4K/8K framebuffers need extra slack so a slow CI box doesn't report frame lag as a broken flow.
  const vp = profile.context?.viewport || { width: 0, height: 0 };
  const dpr = profile.context?.deviceScaleFactor || 1;
  const timeoutScale = vp.width * vp.height * dpr * dpr >= 6_000_000 ? 3 : 1;
  const t = (ms) => Math.round(ms * timeoutScale);

  let ctx = null;
  try {
    ctx = await browser.newContext(ctxOpts);
    await attachStubs(ctx);
    await ctx.route('**/api/feedback', (r) => r.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ ok: true, id: 'qa-smoke' }),
    }));

    if (profile.blockedStorage) {
      await ctx.addInitScript(() => {
        const blocker = {
          get() {
            throw new DOMException('Storage blocked by test profile', 'SecurityError');
          },
          configurable: true,
        };
        try { Object.defineProperty(window, 'localStorage', blocker); } catch {}
        try { Object.defineProperty(window, 'sessionStorage', blocker); } catch {}
      });
    }

    if (profile.noWebGL) {
      await ctx.addInitScript(() => {
        const orig = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (type, ...args) {
          if (/webgl/i.test(String(type))) return null;
          return orig.call(this, type, ...args);
        };
      });
    }

    const page = await ctx.newPage();
    const consoleErrors = [];
    const pageErrors = [];
    const cspViolations = [];
    let inAxeScan = false;
    const failedFirstParty = [];

    page.on('pageerror', (e) => pageErrors.push(String(e.message).slice(0, 180)));
    page.on('console', (m) => {
      if (m.type() === 'error') {
        const txt = m.text();
        if (/Content[- ]Security[- ]Policy|\bCSP\b/i.test(txt)) { if (!inAxeScan) cspViolations.push(txt.slice(0, 180)); }
        else consoleErrors.push(txt.slice(0, 180));
      }
    });
    page.on('response', (res) => {
      const u = res.url();
      if (u.startsWith(baseUrl) && res.status() >= 400 && !u.includes('/api/feedback')) {
        failedFirstParty.push(`${res.status()} ${u.replace(baseUrl, '')}`);
      }
    });

    await page.addInitScript(() => {
      window.__cspEvents = [];
      document.addEventListener('securitypolicyviolation', (e) => {
        window.__cspEvents.push(`${e.violatedDirective}: ${e.blockedURI}`);
      });
    });

    await page.goto(baseUrl + '/', { waitUntil: 'load', timeout: 35000 });
    // Wait for React module hydration (critical on WebKit where load fires before module scripts execute)
    await page.waitForSelector('header .logo', { state: 'attached', timeout: 15000 }).catch(() => {
      issues.push('app shell did not hydrate within 15s');
    });
    await page.waitForSelector('.intro-loader', { state: 'detached', timeout: 25000 }).catch(() => {
      issues.push('intro-loader did not finish within 25s');
    });
    await page.waitForSelector('#upcoming-theaters canvas, .a24-webgl-fallback', { state: 'attached', timeout: 12000 }).catch(() => {});
    await page.waitForSelector('.poster-card', { state: 'attached', timeout: 12000 }).catch(() => {});
    await page.waitForTimeout(600);

    // Screenshot of initial settled viewport
    const shotPath = path.join(OUT_SHOTS, `${profile.id}.png`);
    await page.screenshot({ path: shotPath, animations: 'disabled' }).catch(() => {});
    if (!IS_BASELINE) {
      const cmp = compareWithBaseline(profile.id, shotPath);
      metrics.pixelDiffPct = cmp.diffPct;
      if (cmp.compared && cmp.diffPct !== null && cmp.diffPct >= 1) {
        warnings.push(`visual diff vs baseline: ${cmp.diffPct}%${cmp.note ? ' (' + cmp.note + ')' : ''}`);
      }
    }

    const domAudit = await page.evaluate((isTouch) => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const scrollW = document.documentElement.scrollWidth;
      window.scrollTo(600, 0);
      const scrollXAfter = Math.round(window.scrollX);
      window.scrollTo(0, 0);

      const overflowEls = [];
      for (const el of document.querySelectorAll('body *')) {
        const st = getComputedStyle(el);
        if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0) continue;
        if (el.closest('.header-motion-search-overlay:not(.open), .movie-reel-track, .reel-track, [data-offscreen], .intro-loader')) continue;
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        let clipped = false;
        let p = el.parentElement;
        while (p && p !== document.body) {
          const pst = getComputedStyle(p);
          if (/(hidden|clip|auto|scroll)/.test(pst.overflowX)) {
            clipped = true;
            break;
          }
          p = p.parentElement;
        }
        if (clipped) continue;
        if (r.right > vw + 2 || r.left < -2) {
          const cls = typeof el.className === 'string' && el.className.trim()
            ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.')
            : '';
          overflowEls.push(`${el.tagName.toLowerCase()}${cls} (l=${Math.round(r.left)}, r=${Math.round(r.right)}, vw=${vw})`);
          if (overflowEls.length >= 6) break;
        }
      }

      const interactive = [...document.querySelectorAll('button, a[href], input, select, textarea, [role="button"]')]
        .filter((el) => {
          const st = getComputedStyle(el);
          if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0) return false;
          if (el.closest('.header-motion-search-overlay:not(.open)')) return false;
          const r = el.getBoundingClientRect();
          return r.width > 4 && r.height > 4 && r.bottom > 0 && r.top < vh && r.right > 0 && r.left < vw;
        })
        .map((el) => ({
          el,
          r: el.getBoundingClientRect(),
          label: (el.getAttribute('aria-label') || el.textContent || el.tagName).trim().slice(0, 32),
        }));

      const overlaps = [];
      for (let i = 0; i < interactive.length; i++) {
        for (let j = i + 1; j < interactive.length; j++) {
          const a = interactive[i];
          const b = interactive[j];
          if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
          const aIsCardOverlay = a.el.classList.contains('poster-card-trigger') && b.el.classList.contains('poster-heart-btn') && a.el.parentElement === b.el.parentElement;
          const bIsCardOverlay = b.el.classList.contains('poster-card-trigger') && a.el.classList.contains('poster-heart-btn') && a.el.parentElement === b.el.parentElement;
          if (aIsCardOverlay || bIsCardOverlay) continue;
          const aInDock = Boolean(a.el.closest('.apple-dock-wrapper'));
          const bInDock = Boolean(b.el.closest('.apple-dock-wrapper'));
          const aInReel = Boolean(a.el.closest('.reel-section'));
          const bInReel = Boolean(b.el.closest('.reel-section'));
          if ((aInDock && bInReel) || (bInDock && aInReel)) continue;
          const ix = Math.max(0, Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left));
          const iy = Math.max(0, Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top));
          if (ix > 4 && iy > 4) {
            overlaps.push(`"${a.label}" overlaps "${b.label}"`);
            if (overlaps.length >= 5) break;
          }
        }
        if (overlaps.length >= 5) break;
      }

      const dockEl = document.querySelector('.apple-glass-dock');
      const dockWrap = document.querySelector('.apple-dock-wrapper');
      const dockRect = dockEl ? dockEl.getBoundingClientRect() : null;
      const dockVisible = dockWrap ? /dock-visible/.test(dockWrap.className) : false;

      const imgs = [...document.querySelectorAll('img')].filter((im) => {
        const st = getComputedStyle(im);
        return st.display !== 'none' && st.visibility !== 'hidden';
      });
      let brokenImgs = 0;
      let missingDimOrRatio = 0;
      let missingDecodingOrLoading = 0;
      for (const im of imgs) {
        const r = im.getBoundingClientRect();
        if (r.width > 0 && r.height > 0 && im.complete && im.naturalWidth === 0) brokenImgs++;
        const st = getComputedStyle(im);
        const hasSizing = im.hasAttribute('width') || im.hasAttribute('height') || (st.aspectRatio && st.aspectRatio !== 'auto');
        if (!hasSizing) missingDimOrRatio++;
        if (!im.getAttribute('loading') && !im.getAttribute('decoding')) missingDecodingOrLoading++;
      }

      const smallTargets = [];
      if (isTouch) {
        for (const item of interactive) {
          if (item.r.width < 43.5 || item.r.height < 43.5) {
            smallTargets.push(`${item.label} (${Math.round(item.r.width)}x${Math.round(item.r.height)})`);
          }
        }
      }

      const heroCanvas = document.querySelector('#upcoming-theaters canvas, .a24-canvas-container canvas');
      const heroFallback = document.querySelector('.a24-webgl-fallback');
      const reelCards = document.querySelectorAll('#india-trending .poster-card, .poster-card').length;

      return {
        vw,
        vh,
        scrollW,
        scrollXAfter,
        overflowEls,
        overlaps,
        dockVisible,
        dockOutOfView: dockRect && dockVisible ? (dockRect.left < 0 || dockRect.right > vw || dockRect.bottom > vh) : false,
        imgCount: imgs.length,
        brokenImgs,
        missingDimOrRatio,
        missingDecodingOrLoading,
        smallTargets: smallTargets.slice(0, 8),
        smallTargetCount: smallTargets.length,
        heroOk: Boolean(heroCanvas || heroFallback),
        heroHasFallback: Boolean(heroFallback),
        reelCards,
        cspEvents: window.__cspEvents || [],
      };
    }, profile.touch);

    metrics.scrollW = domAudit.scrollW;
    metrics.vw = domAudit.vw;
    metrics.reelCards = domAudit.reelCards;
    metrics.smallTargetCount = domAudit.smallTargetCount;

    if (domAudit.scrollW > domAudit.vw) issues.push(`horizontal overflow: scrollWidth=${domAudit.scrollW} > innerWidth=${domAudit.vw}`);
    if (domAudit.scrollXAfter !== 0) issues.push(`window scrolled sideways by ${domAudit.scrollXAfter}px`);
    if (domAudit.overflowEls.length > 0) issues.push(`elements past viewport: ${domAudit.overflowEls.slice(0, 3).join('; ')}`);
    if (domAudit.overlaps.length > 0) issues.push(`overlapping controls: ${domAudit.overlaps.slice(0, 3).join('; ')}`);
    if (domAudit.dockOutOfView) issues.push('dock extends outside viewport');
    if (profile.touch && !domAudit.dockVisible) warnings.push('dock hidden at scrollY=0 on touch device');
    if (domAudit.brokenImgs > 0) issues.push(`${domAudit.brokenImgs} broken image(s)`);
    if (domAudit.missingDimOrRatio > 0) warnings.push(`${domAudit.missingDimOrRatio}/${domAudit.imgCount} imgs missing width/height/aspect-ratio`);
    if (domAudit.missingDecodingOrLoading > 0) warnings.push(`${domAudit.missingDecodingOrLoading}/${domAudit.imgCount} imgs missing loading/decoding`);
    if (profile.touch && domAudit.smallTargetCount > 0) warnings.push(`${domAudit.smallTargetCount} touch targets <44px: ${domAudit.smallTargets.slice(0, 4).join(', ')}`);
    if (!domAudit.heroOk) issues.push('hero failed to render (neither canvas nor WebGL fallback)');
    if (profile.noWebGL && !domAudit.heroHasFallback) issues.push('WebGL disabled but .a24-webgl-fallback notice not shown');
    if (domAudit.reelCards === 0) issues.push('reels rendered 0 poster cards');

    // Functional flow 1: Search overlay opens and accepts text
    try {
      await page.evaluate(() => {
        const el = document.getElementById('india-trending');
        if (el) el.scrollIntoView({ behavior: 'auto' });
        else window.scrollTo(0, 600);
        window.dispatchEvent(new Event('scroll'));
      });
      await page.waitForSelector('.apple-dock-wrapper.dock-visible', { state: 'visible', timeout: t(4000) }).catch(() => {});
      await page.waitForFunction(() => {
        const btn = document.querySelector('.apple-glass-dock .dock-item[aria-label*="Search" i], button[aria-label*="Search" i]');
        if (!btn) return false;
        const r = btn.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && r.top >= 0 && r.bottom <= window.innerHeight + 2;
      }, { timeout: t(4000) }).catch(() => {});
      const searchBtn = page.locator('.apple-glass-dock .dock-item[aria-label*="Search" i], button[aria-label*="Search" i]').first();
      const searchReady = await searchBtn.waitFor({ state: 'visible', timeout: t(4000) }).then(() => true).catch(() => false);
      if (searchReady) {
        await searchBtn.click({ force: true });
        const input = page.locator('.header-motion-search-overlay.open input, .search-pill-input').first();
        await input.waitFor({ state: 'visible', timeout: t(5000) });
        await input.fill('Fixture');
        const val = await input.inputValue();
        if (val !== 'Fixture') issues.push('search input did not accept text');
        await page.keyboard.press('Escape');
        const stillOpen = await page.waitForSelector('.header-motion-search-overlay.open', { state: 'detached', timeout: t(1500) }).then(() => false).catch(() => true);
        if (stillOpen) {
          await page.locator('.header-motion-search-overlay.open').click({ position: { x: 8, y: 8 }, force: true }).catch(() => {});
          await page.waitForSelector('.header-motion-search-overlay.open', { state: 'detached', timeout: t(2500) }).catch(() => {});
        }
        await page.waitForTimeout(150);
      } else {
        issues.push('search trigger not visible after scroll');
      }
    } catch (e) {
      issues.push(`search flow failed: ${summarizeError(e)}`);
    }

    // Functional flow 2: Movie Modal open, watchlist click, close
    let modalStep = 'find-card';
    try {
      const card = page.locator('#india-trending .poster-card-trigger, .poster-card-trigger, .poster-card').first();
      await card.waitFor({ state: 'visible', timeout: t(5000) });
      await card.evaluate((el) => el.scrollIntoView({ behavior: 'auto', block: 'center' }));
      await page.waitForTimeout(150);
      modalStep = 'open-card-click';
      await card.click({ force: true, timeout: t(4000) });
      modalStep = 'wait-modal-visible';
      await page.waitForSelector('#modalCard', { state: 'visible', timeout: t(6000) });

      modalStep = 'watchlist-click';
      const wlBtn = page.locator('#modalCard button').filter({ hasText: /watchlist|my list|save/i }).first();
      if (await wlBtn.isVisible({ timeout: t(2000) }).catch(() => false)) {
        await wlBtn.click({ timeout: t(4000) });
        await page.waitForTimeout(250);
      }

      modalStep = 'close-click';
      await page.locator('#modalClose').click({ timeout: t(4000) });
      modalStep = 'wait-modal-hidden';
      await page.waitForSelector('#modalCard', { state: 'hidden', timeout: t(4000) }).catch(() => {
        issues.push('movie modal did not close cleanly');
      });
    } catch (e) {
      issues.push(`movie modal flow failed at ${modalStep}: ${summarizeError(e)}`);
      // A dialog left open locks page scroll, which would make every later flow fail for the wrong reason.
      await page.keyboard.press('Escape').catch(() => {});
      await page.waitForSelector('#modalCard', { state: 'hidden', timeout: t(2000) }).catch(() => {});
    }

    // Functional flow 3: Watchlist storage check
    if (!profile.blockedStorage) {
      try {
        const stored = await page.evaluate(() => {
          try {
            return Object.keys(localStorage).filter((k) => /watch/i.test(k)).map((k) => localStorage.getItem(k));
          } catch {
            return null;
          }
        });
        metrics.watchlistStored = Boolean(stored && stored.some((v) => v && v.length > 2));
      } catch {
        metrics.watchlistStored = false;
      }
    }

    // Functional flow 4: Feedback modal open + submit
    try {
      const fbSection = page.locator('#feedback');
      if (await fbSection.count() > 0) {
        await fbSection.evaluate((el) => el.scrollIntoView({ behavior: 'auto', block: 'center' })).catch(() => {});
        await page.waitForTimeout(350);
        const fbTrigger = page.locator('#feedback button.venom-pill, #feedback button').first();
        const fbReady = await fbTrigger.waitFor({ state: 'visible', timeout: t(5000) }).then(() => true).catch(() => false);
        if (fbReady) {
          await fbTrigger.click({ force: true });
          const emailInput = page.locator('#feedback-email');
          const modalOpened = await emailInput.waitFor({ state: 'visible', timeout: t(6000) }).then(() => true).catch(() => false);
          if (modalOpened) {
            await emailInput.fill('qa@example.com');
            await page.locator('#feedback-subject').fill('QA Smoke Check');
            await page.locator('#feedback-description').fill('Automated cross-device compatibility check.');
            await page.locator('#feedback-submit-btn').click({ timeout: t(4000) });
            await page.waitForTimeout(400);
            const closeFb = page.locator('button[aria-label="Close feedback modal"]').first();
            if (await closeFb.isVisible().catch(() => false)) await closeFb.click();
            else await page.keyboard.press('Escape');
            await page.waitForSelector('[role="dialog"]', { state: 'detached', timeout: t(3000) }).catch(() => {});
          } else {
            warnings.push('feedback modal did not open on trigger click');
          }
        }
      }
    } catch (e) {
      warnings.push(`feedback flow note: ${summarizeError(e)}`);
    }

    // Accessibility check (axe-core serious/critical)
    try {
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(200);
      inAxeScan = true;
      const axe = await new AxeBuilder({ page }).analyze();
      inAxeScan = false;
      const severe = axe.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
      metrics.axeSevere = severe.length;
      if (severe.length > 0) {
        issues.push(`axe serious/critical (${severe.length}): ${severe.map((v) => `${v.id}[${v.impact}]`).slice(0, 4).join(', ')}`);
      }
    } catch (e) {
      warnings.push(`axe scan error: ${String(e.message).split('\n')[0]}`);
    }

    const allCsp = [...cspViolations, ...domAudit.cspEvents];
    if (pageErrors.length > 0) issues.push(`pageerror (${pageErrors.length}): ${pageErrors[0]}`);
    if (consoleErrors.length > 0) issues.push(`console.error (${consoleErrors.length}): ${consoleErrors[0]}`);
    if (allCsp.length > 0) issues.push(`CSP violation (${allCsp.length}): ${allCsp[0]}`);
    if (failedFirstParty.length > 0) issues.push(`failed first-party (${failedFirstParty.length}): ${failedFirstParty[0]}`);

    return {
      id: profile.id,
      label: profile.label,
      engine: profile.engine,
      ok: issues.length === 0,
      issues,
      warnings,
      metrics,
    };
  } catch (e) {
    issues.push(`fatal: ${String(e.message).split('\n')[0]}`);
    return {
      id: profile.id,
      label: profile.label,
      engine: profile.engine,
      ok: false,
      issues,
      warnings,
      metrics,
    };
  } finally {
    if (ctx) await ctx.close().catch(() => {});
  }
}

const server = createVercelServer({ root: ROOT });
await new Promise((r) => server.listen(0, r));
const BASE = `http://localhost:${server.address().port}`;

const results = [];
const groups = new Map();
for (const p of selectedProfiles) {
  const key = `${p.engine}:${p.classicScrollbars ? 'classic' : 'default'}`;
  if (!groups.has(key)) groups.set(key, []);
  groups.get(key).push(p);
}

for (const [key, list] of groups.entries()) {
  const [engine, mode] = key.split(':');
  let browser;
  try {
    browser = await launchBrowser(engine, mode === 'classic');
  } catch (e) {
    // A host that can't run one engine (e.g. WebKit needs newer glibc than the sandbox) should still report the rest of the matrix.
    for (const profile of list) {
      const res = { id: profile.id, label: profile.label, engine: profile.engine, ok: false, issues: [`${engine} launch failed: ${summarizeError(e)}`], warnings: [], metrics: {} };
      results.push(res);
      console.log(`FAIL  [${res.engine}] ${res.label}`);
      console.log(`        ISSUES: ${res.issues.join(' | ')}`);
    }
    continue;
  }
  let count = 0;
  try {
    for (const profile of list) {
      const isHeavyViewport = (profile.context?.viewport?.width || 0) >= 1920;
      if (count >= 2 || (isHeavyViewport && count > 0)) {
        await browser.close().catch(() => {});
        browser = await launchBrowser(engine, mode === 'classic');
        count = 0;
      }
      const res = await runProfile(browser, BASE, profile);
      results.push(res);
      count = isHeavyViewport ? 2 : count + 1;
      const status = res.ok ? 'PASS' : 'FAIL';
      console.log(`${status}  [${res.engine}] ${res.label}`);
      if (res.issues.length) console.log(`        ISSUES: ${res.issues.join(' | ')}`);
      if (res.warnings.length) console.log(`        NOTES:  ${res.warnings.join(' | ')}`);
    }
  } finally {
    await browser.close().catch(() => {});
  }
}

server.close();

const passCount = results.filter((r) => r.ok).length;
const failCount = results.length - passCount;

fs.writeFileSync(
  path.join(OUT_DIR, 'results.json'),
  JSON.stringify({ generatedAt: new Date().toISOString(), mode: IS_BASELINE ? 'baseline' : 'verify', passCount, failCount, results }, null, 2),
  'utf8'
);

const lines = [
  `# Cross-Browser & Device Compatibility ${IS_BASELINE ? 'Baseline (Phase 0.4)' : 'Verification'} Report`,
  '',
  `- **Generated:** ${new Date().toISOString()}`,
  `- **Summary:** ${passCount} / ${results.length} profiles passed (${failCount} failed)`,
  '- **Engines Executed:** Chromium, Firefox, WebKit (local production `dist/` via `vercelEmulator.mjs` + mocked TMDB/OMDb)',
  '',
  '| Profile | Engine | Status | Overflow | Reels | Axe Severe | Small Touch Targets | Key Issues / Notes |',
  '|---|---|---|---|---|---|---|---|',
];

for (const r of results) {
  const overflow = r.metrics.scrollW != null ? `${r.metrics.scrollW}/${r.metrics.vw}` : '-';
  const reels = r.metrics.reelCards != null ? String(r.metrics.reelCards) : '-';
  const axe = r.metrics.axeSevere != null ? String(r.metrics.axeSevere) : '-';
  const smallT = r.metrics.smallTargetCount != null ? String(r.metrics.smallTargetCount) : '-';
  const notes = [...r.issues, ...r.warnings].join('; ').replace(/\|/g, '/').slice(0, 180) || 'Clean';
  lines.push(`| ${r.label} | ${r.engine} | ${r.ok ? 'PASS' : 'FAIL'} | ${overflow} | ${reels} | ${axe} | ${smallT} | ${notes} |`);
}

lines.push('', '## Detailed Findings by Profile', '');
for (const r of results) {
  if (!r.issues.length && !r.warnings.length) continue;
  lines.push(`### ${r.label} (${r.ok ? 'PASS with notes' : 'FAIL'})`);
  for (const i of r.issues) lines.push(`- **ISSUE:** ${i}`);
  for (const w of r.warnings) lines.push(`- **NOTE:** ${w}`);
  lines.push('');
}

const reportName = IS_BASELINE ? 'BASELINE_REPORT.md' : 'COMPAT_REPORT.md';
fs.writeFileSync(path.join(OUT_DIR, reportName), lines.join('\n') + '\n', 'utf8');
console.log(`\nSaved report: ${path.relative(ROOT, path.join(OUT_DIR, reportName))} (${passCount}/${results.length} passed)`);

if (!IS_BASELINE && failCount > 0) {
  process.exit(1);
}

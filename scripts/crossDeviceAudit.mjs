import { chromium, firefox, webkit } from 'playwright';
import fs from 'fs';

const TARGET = process.argv[2] || 'https://cinverse-six.vercel.app';
const ONLY = (process.argv.find((a) => a.startsWith('--only=')) || '').slice('--only='.length).split(',').filter(Boolean);
const SHOT_DIR = '/tmp/v0-workspace/audit';
const MATRIX = [
  // Phones — portrait
  { name: 'Fold-280',          engine: 'chromium', w: 280,  h: 653,  mobile: true,  touch: true  },
  { name: 'Phone-320',         engine: 'chromium', w: 320,  h: 568,  mobile: true,  touch: true  },
  { name: 'Android-360',       engine: 'chromium', w: 360,  h: 640,  mobile: true,  touch: true  },
  { name: 'Android-360-tall',  engine: 'chromium', w: 360,  h: 800,  mobile: true,  touch: true  },
  { name: 'iPhoneSE-375',      engine: 'chromium', w: 375,  h: 667,  mobile: true,  touch: true  },
  { name: 'iPhone-390',        engine: 'webkit',   w: 390,  h: 844,  mobile: true,  touch: true  },
  { name: 'Pixel-393',         engine: 'chromium', w: 393,  h: 852,  mobile: true,  touch: true  },
  { name: 'Android-412',       engine: 'chromium', w: 412,  h: 915,  mobile: true,  touch: true  },
  { name: 'ProMax-430',        engine: 'chromium', w: 430,  h: 932,  mobile: true,  touch: true  },
  { name: 'Phone-480',         engine: 'chromium', w: 480,  h: 854,  mobile: true,  touch: true  },
  // Phones — landscape
  { name: 'Land-568x320',      engine: 'chromium', w: 568,  h: 320,  mobile: true,  touch: true  },
  { name: 'Land-667x375',      engine: 'chromium', w: 667,  h: 375,  mobile: true,  touch: true  },
  { name: 'Land-740x360',      engine: 'chromium', w: 740,  h: 360,  mobile: true,  touch: true  },
  { name: 'Land-844x390',      engine: 'webkit',   w: 844,  h: 390,  mobile: true,  touch: true  },
  { name: 'Land-915x412',      engine: 'chromium', w: 915,  h: 412,  mobile: true,  touch: true  },
  { name: 'Land-932x430',      engine: 'chromium', w: 932,  h: 430,  mobile: true,  touch: true  },
  // Tablets
  { name: 'Tablet-600x960',    engine: 'chromium', w: 600,  h: 960,  mobile: false, touch: true  },
  { name: 'iPad-768x1024',     engine: 'webkit',   w: 768,  h: 1024, mobile: false, touch: true  },
  { name: 'iPadAir-820x1180',  engine: 'chromium', w: 820,  h: 1180, mobile: false, touch: true  },
  { name: 'iPadLand-1024x768', engine: 'firefox',  w: 1024, h: 768,  mobile: false, touch: true  },
  { name: 'iPadPro-1024x1366', engine: 'chromium', w: 1024, h: 1366, mobile: false, touch: true  },
  { name: 'Tablet-1180x820',   engine: 'chromium', w: 1180, h: 820,  mobile: false, touch: true  },
  // Laptops & desktops
  { name: 'Laptop-1280x720',   engine: 'firefox',  w: 1280, h: 720,  mobile: false, touch: false },
  { name: 'MBAir-1280x800',    engine: 'chromium', w: 1280, h: 800,  mobile: false, touch: false },
  { name: 'Laptop-1366x768',   engine: 'chromium', w: 1366, h: 768,  mobile: false, touch: false },
  { name: 'Laptop-1440x900',   engine: 'chromium', w: 1440, h: 900,  mobile: false, touch: false },
  { name: 'Desk-1536x864',     engine: 'chromium', w: 1536, h: 864,  mobile: false, touch: false },
  { name: 'Desk-1600x900',     engine: 'chromium', w: 1600, h: 900,  mobile: false, touch: false },
  { name: 'Desk-1680x1050',    engine: 'chromium', w: 1680, h: 1050, mobile: false, touch: false },
  { name: 'MBP16-1728x1117',   engine: 'chromium', w: 1728, h: 1117, mobile: false, touch: false },
  { name: 'Desk-1920x1080',    engine: 'chromium', w: 1920, h: 1080, mobile: false, touch: false },
  { name: 'Desk-1920x1200',    engine: 'chromium', w: 1920, h: 1200, mobile: false, touch: false },
  { name: 'Ultra-2560x1080',   engine: 'chromium', w: 2560, h: 1080, mobile: false, touch: false },
  { name: 'QHD-2560x1440',     engine: 'webkit',   w: 2560, h: 1440, mobile: false, touch: false },
  { name: 'Ultra-3440x1440',   engine: 'chromium', w: 3440, h: 1440, mobile: false, touch: false },
  { name: '4K-3840x2160',      engine: 'chromium', w: 3840, h: 2160, mobile: false, touch: false },
  // Short / split-screen windows
  { name: 'Win-1280x600',      engine: 'chromium', w: 1280, h: 600,  mobile: false, touch: false },
  { name: 'Win-1024x600',      engine: 'chromium', w: 1024, h: 600,  mobile: false, touch: false },
  { name: 'Win-900x600',       engine: 'chromium', w: 900,  h: 600,  mobile: false, touch: false },
  { name: 'Win-768x600',       engine: 'chromium', w: 768,  h: 600,  mobile: false, touch: false },
];
const ENGINES = { chromium, firefox, webkit };
const LAUNCH = {
  chromium: { headless: true, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] },
  firefox: { headless: true },
  webkit: { headless: true },
};
const CONCURRENCY = 2;

const browsers = {};
const browserPromises = {};
async function getBrowser(engine) {
  if (!browserPromises[engine]) browserPromises[engine] = launchEngine(engine);
  return browserPromises[engine];
}
async function launchEngine(engine) {
  try {
    browsers[engine] = await ENGINES[engine].launch(LAUNCH[engine]);
    return browsers[engine];
  } catch (e) {
    if (engine === 'chromium') throw e;
    console.log(`[note] ${engine} unavailable here (${String(e.message).split('\n')[0]}) — running its viewports on chromium`);
    return getBrowser('chromium');
  }
}

async function audit(c) {
  const browser = await getBrowser(c.engine);
  // Reduced motion skips the intro loader and entrance animations so each viewport reaches its resting layout quickly.
  const opts = { viewport: { width: c.w, height: c.h }, hasTouch: c.touch, reducedMotion: 'reduce' };
  if (c.engine !== 'firefox') opts.isMobile = c.mobile;
  const ctx = await browser.newContext(opts);
  const page = await ctx.newPage();
  const issues = [];
  page.on('pageerror', (e) => issues.push(`PageErr: ${e.message}`));

  await page.goto(TARGET, { waitUntil: 'networkidle', timeout: 30000 }).catch(() => {});
  await page.waitForSelector('.intro-loader', { state: 'detached', timeout: 15000 }).catch(() => {});
  // The INDEX toggle lives in the lazily loaded hero; wait for it before clicking anything.
  await page.waitForSelector('.a24-index-toggle', { timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(400);

  // Wait until an element's box stops moving (drawer/modal transitions) before measuring.
  const settle = async (selector, timeout = 4000) => {
    const t0 = Date.now();
    let prev = null;
    let stable = 0;
    while (Date.now() - t0 < timeout) {
      const cur = await page.evaluate((s) => {
        const el = document.querySelector(s);
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)];
      }, selector);
      if (cur && prev && cur.every((v, i) => Math.abs(v - prev[i]) <= 1)) {
        stable++;
        if (stable >= 2) return true;
      } else {
        stable = 0;
      }
      prev = cur;
      await page.waitForTimeout(100);
    }
    return false;
  };

  // Check overflow, hero buttons, index drawer, footer
  const base = await page.evaluate(() => {
    const vw = window.innerWidth, vh = window.innerHeight;
    const overflowX = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - vw;
    const header = document.querySelector('header');
    const footer = document.querySelector('footer');
    const heroInfo = document.querySelector('.a24-info-panel');
    const heroControls = document.querySelector('.a24-bottom-bar, .a24-controls');
    const rectInfo = (el) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { l: Math.round(r.left), r: Math.round(r.right), t: Math.round(r.top), b: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height) };
    };
    // Check overlap between header and hero controls/title
    const hR = rectInfo(header);
    const iR = rectInfo(heroInfo);
    const cR = rectInfo(heroControls);
    const fR = rectInfo(footer);
    const heads = [...document.querySelectorAll('.reel-head h2')].map((h) => {
      const r = h.getBoundingClientRect();
      return { r: Math.round(r.right), w: Math.round(r.width) };
    });
    return { vw, vh, overflowX, cards: document.querySelectorAll('.poster-inner').length, hR, iR, cR, fR, heads };
  });

  if (base.overflowX > 1) issues.push(`overflowX=${base.overflowX}px`);
  if (base.cards === 0) issues.push('0 cards rendered');
  if (base.hR && (base.hR.r > base.vw + 2 || base.hR.l < -2)) issues.push(`Header outside viewport [${base.hR.l}..${base.hR.r}]/${base.vw}`);
  if (base.iR && (base.iR.l < -2 || base.iR.r > base.vw + 2)) issues.push(`Hero info clipped [${base.iR.l}..${base.iR.r}]/${base.vw}`);
  if (base.hR && base.iR && base.iR.t < base.hR.b - 2 && base.iR.b > base.hR.t) {
    issues.push(`Hero info overlaps Header (heroTop=${base.iR.t} < headerBottom=${base.hR.b})`);
  }
  if (base.fR && (base.fR.r > base.vw + 2 || base.fR.l < -2)) issues.push(`Footer clipped [${base.fR.l}..${base.fR.r}]/${base.vw}`);
  const clippedHead = base.heads.find((h) => h.w > 0 && h.r > base.vw + 2);
  if (clippedHead) issues.push(`Reel heading clipped (right=${clippedHead.r}/${base.vw})`);

  // Test Index Drawer
  const idxBtn = page.locator('button:has-text("INDEX")').first();
  if (await idxBtn.count()) {
    await idxBtn.click({ force: true, timeout: 3000 }).catch(() => {});
    const drawerOpen = await page.waitForSelector('.a24-index-drawer.is-open', { timeout: 2000 }).then(() => true).catch(() => false);
    if (!drawerOpen) {
      issues.push('IndexDrawer did not open');
    } else {
      await page.waitForTimeout(450);
      await settle('.a24-index-drawer');
      const dr = await page.evaluate(() => {
        const d = document.querySelector('.a24-index-drawer');
        const r = d.getBoundingClientRect();
        return { l: Math.round(r.left), r: Math.round(r.right), w: Math.round(r.width), vw: window.innerWidth, ox: d.scrollWidth - d.clientWidth };
      });
      if (dr.l < -2 || dr.r > dr.vw + 2 || dr.ox > 2) {
        issues.push(`IndexDrawer bounds=[${dr.l}..${dr.r}]/${dr.vw} ox=${dr.ox}`);
      }
    }
    await page.keyboard.press('Escape');
    await page.waitForSelector('.a24-index-drawer.is-open', { state: 'detached', timeout: 1500 }).catch(() => {});
  }

  // Test MovieModal (scrollability + bounds on short/narrow screens)
  const card = page.locator('.poster-inner').first();
  if (await card.count()) {
    await card.scrollIntoViewIfNeeded();
    await card.click({ timeout: 4000 }).catch(() => {});
    const modalOpen = await page.waitForSelector('#modalCard', { timeout: 2500 }).then(() => true).catch(() => false);
    if (modalOpen) await settle('#modalCard');
    const m = await page.evaluate(() => {
      const cardEl = document.querySelector('#modalCard');
      if (!cardEl) return null;
      const r = cardEl.getBoundingClientRect();
      const closeBtn = cardEl.querySelector('button[aria-label*="Close" i], .modal-close, .close-btn');
      const cr = closeBtn ? closeBtn.getBoundingClientRect() : null;
      const scroller = cardEl.querySelector('.modal-content') || cardEl;
      return {
        l: Math.round(r.left), r: Math.round(r.right), t: Math.round(r.top), b: Math.round(r.bottom),
        vw: window.innerWidth, vh: window.innerHeight,
        ox: cardEl.scrollWidth - cardEl.clientWidth,
        canScrollY: scroller.scrollHeight > scroller.clientHeight,
        overflowY: getComputedStyle(scroller).overflowY,
        closeOk: cr ? (cr.top >= -1 && cr.right <= window.innerWidth + 2 && cr.bottom <= window.innerHeight + 2) : false,
      };
    });
    if (!m) issues.push('MovieModal failed to open');
    else {
      if (m.l < -2 || m.r > m.vw + 2) issues.push(`Modal X clipped [${m.l}..${m.r}]/${m.vw}`);
      if (m.t < -2 || m.b > m.vh + 2) issues.push(`Modal Y clipped [${m.t}..${m.b}]/${m.vh}`);
      if (m.ox > 2) issues.push(`Modal inner overflowX=${m.ox}px`);
      if (!m.closeOk) issues.push('Modal close button off-screen');
    }
    await page.keyboard.press('Escape');
    await page.waitForSelector('#modalCard', { state: 'detached', timeout: 1500 }).catch(() => {});
  }

  // Test Feedback modal
  const fbBtn = page.locator('#feedback button, #feedback [role="button"]').first();
  if (await fbBtn.count()) {
    await fbBtn.scrollIntoViewIfNeeded();
    await fbBtn.click({ force: true, timeout: 3000 }).catch(() => {});
    await page.waitForSelector('form textarea, form input[type="email"]', { timeout: 2500 }).catch(() => {});
    await page.waitForTimeout(450);
    await settle('[role="dialog"]:has(form)');
    const fb = await page.evaluate(() => {
      const form = document.querySelector('form textarea, form input[type="email"]');
      if (!form) return null;
      const dialog = document.querySelector('[role="dialog"]:has(form)') || form.closest('[role="dialog"]') || form.parentElement;
      const r = dialog.getBoundingClientRect();
      const fs = parseFloat(getComputedStyle(form).fontSize);
      return { l: Math.round(r.left), r: Math.round(r.right), t: Math.round(r.top), b: Math.round(r.bottom), vw: window.innerWidth, vh: window.innerHeight, fs };
    });
    if (fb) {
      if (fb.l < -2 || fb.r > fb.vw + 2 || fb.b > fb.vh + 2) issues.push(`FeedbackModal clipped [${fb.l}..${fb.r}, ${fb.t}..${fb.b}] in ${fb.vw}x${fb.vh}`);
      if (c.touch && fb.fs < 16) issues.push(`Feedback input font=${fb.fs}px (<16px iOS zoom)`);
    }
    await page.keyboard.press('Escape');
  }

  // Test Header search overlay (pill bounds, overlay overflow, iOS zoom on input)
  const searchBtn = page.locator('button[aria-label="Search"]').first();
  if (await searchBtn.count()) {
    await searchBtn.click({ force: true, timeout: 3000 }).catch(() => {});
    const searchOpen = await page.waitForSelector('.header-motion-search-overlay.open', { timeout: 2000 }).then(() => true).catch(() => false);
    if (!searchOpen) {
      issues.push('Search overlay did not open');
    } else {
      await page.waitForTimeout(500);
      await settle('.search-motion-pill');
      const so = await page.evaluate(() => {
        const ov = document.querySelector('.header-motion-search-overlay');
        const pill = document.querySelector('.search-motion-pill');
        const input = document.querySelector('.search-pill-input');
        const pr = pill.getBoundingClientRect();
        return { pl: Math.round(pr.left), pr: Math.round(pr.right), vw: window.innerWidth, ox: ov.scrollWidth - ov.clientWidth, fs: input ? parseFloat(getComputedStyle(input).fontSize) : 0 };
      });
      if (so.pl < -2 || so.pr > so.vw + 2) issues.push(`SearchPill clipped [${so.pl}..${so.pr}]/${so.vw}`);
      if (so.ox > 2) issues.push(`SearchOverlay overflowX=${so.ox}px`);
      if (c.touch && so.fs < 16) issues.push(`Search input font=${so.fs}px (<16px iOS zoom)`);
    }
    await page.keyboard.press('Escape');
    await page.waitForSelector('.header-motion-search-overlay.open', { state: 'detached', timeout: 1500 }).catch(() => {});
  }

  if (issues.length) {
    fs.mkdirSync(SHOT_DIR, { recursive: true });
    await page.screenshot({ path: `${SHOT_DIR}/${c.name}.png` }).catch(() => {});
  }
  await ctx.close();
  return { c, issues, cards: base.cards };
}

const results = [];
const queue = ONLY.length ? MATRIX.filter((c) => ONLY.includes(c.name)) : [...MATRIX];
try {
  await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
    while (queue.length) {
      const c = queue.shift();
      try {
        results.push(await audit(c));
      } catch (e) {
        results.push({ c, issues: [`Audit crashed: ${String(e.message).split('\n')[0]}`], cards: 0 });
      }
    }
  }));
} finally {
  for (const b of Object.values(browsers)) await b.close().catch(() => {});
}

results.sort((a, b) => MATRIX.indexOf(a.c) - MATRIX.indexOf(b.c));
let failed = 0;
for (const { c, issues, cards } of results) {
  if (issues.length) failed++;
  console.log(`[${(issues.length ? 'ISSUE' : 'PASS').padEnd(5)}] ${c.name.padEnd(19)} | ${String(c.w + 'x' + c.h).padEnd(9)} | cards=${cards} | issues=${issues.length}`);
  issues.forEach((i) => console.log('        - ' + i));
}
console.log(`\n${results.length - failed}/${results.length} viewports passed${failed ? `, ${failed} with issues` : ''}`);
// Hard exit: closing a wedged webkit/firefox browser can hang the process after results are printed.
process.exit(failed ? 1 : 0);

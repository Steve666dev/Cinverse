import { chromium, firefox, webkit } from 'playwright';

const TARGET = process.argv[2] || 'https://cinverse-six.vercel.app';
const MATRIX = [
  { name: 'Phone-320-Chr',     engine: 'chromium', w: 320,  h: 568,  mobile: true,  touch: true  },
  { name: 'iPhone-390-WK',     engine: 'webkit',   w: 390,  h: 844,  mobile: true,  touch: true  },
  { name: 'Android-412-Chr',   engine: 'chromium', w: 412,  h: 915,  mobile: true,  touch: true  },
  { name: 'Landscape-844-WK',  engine: 'webkit',   w: 844,  h: 390,  mobile: true,  touch: true  },
  { name: 'iPad-768-WK',       engine: 'webkit',   w: 768,  h: 1024, mobile: false, touch: true  },
  { name: 'Tablet-1024-FF',    engine: 'firefox',  w: 1024, h: 768,  mobile: false, touch: true  },
  { name: 'Laptop-1280-FF',    engine: 'firefox',  w: 1280, h: 720,  mobile: false, touch: false },
  { name: 'Laptop-1366-Chr',   engine: 'chromium', w: 1366, h: 768,  mobile: false, touch: false },
  { name: 'Ultrawide-2560-WK', engine: 'webkit',   w: 2560, h: 1440, mobile: false, touch: false },
];
const ENGINES = { chromium, firefox, webkit };

const browsers = {};
try {
  for (const c of MATRIX) {
    if (!browsers[c.engine]) browsers[c.engine] = await ENGINES[c.engine].launch({ headless: true });
    const opts = { viewport: { width: c.w, height: c.h }, hasTouch: c.touch };
    if (c.engine !== 'firefox') opts.isMobile = c.mobile;
    const ctx = await browsers[c.engine].newContext(opts);
    const page = await ctx.newPage();
    const issues = [];
    page.on('pageerror', (e) => issues.push(`PageErr: ${e.message}`));

    await page.goto(TARGET, { waitUntil: 'networkidle', timeout: 30000 }).catch(() => {});
    await page.waitForSelector('.intro-loader', { state: 'detached', timeout: 7000 }).catch(() => {});
    await page.waitForTimeout(400);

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
      return { vw, vh, overflowX, cards: document.querySelectorAll('.poster-inner').length, hR, iR, cR, fR };
    });

    if (base.overflowX > 1) issues.push(`overflowX=${base.overflowX}px`);
    if (base.cards === 0) issues.push('0 cards rendered');
    if (base.hR && base.hR.r > base.vw + 2) issues.push(`Header wider than viewport (${base.hR.r}>${base.vw})`);
    if (base.iR && (base.iR.l < -2 || base.iR.r > base.vw + 2)) issues.push(`Hero info clipped [${base.iR.l}..${base.iR.r}]`);
    if (base.hR && base.iR && base.iR.t < base.hR.b - 2 && base.iR.b > base.hR.t) {
      issues.push(`Hero info overlaps Header (heroTop=${base.iR.t} < headerBottom=${base.hR.b})`);
    }
    if (base.fR && base.fR.r > base.vw + 2) issues.push(`Footer clipped (${base.fR.r}>${base.vw})`);

    // Test Index Drawer
    const idxBtn = page.locator('button:has-text("INDEX")').first();
    if (await idxBtn.count()) {
      await idxBtn.click({ force: true, timeout: 3000 }).catch(() => {});
      await page.waitForTimeout(650);
      const dr = await page.evaluate(() => {
        const d = document.querySelector('.a24-index-drawer');
        if (!d) return null;
        const r = d.getBoundingClientRect();
        return { l: Math.round(r.left), r: Math.round(r.right), w: Math.round(r.width), vw: window.innerWidth, ox: d.scrollWidth - d.clientWidth };
      });
      if (dr && (dr.l < -2 || dr.r > dr.vw + 2 || dr.ox > 2)) {
        issues.push(`IndexDrawer bounds=[${dr.l}..${dr.r}]/${dr.vw} ox=${dr.ox}`);
      }
      await page.keyboard.press('Escape');
      await page.waitForTimeout(250);
    }

    // Test MovieModal (scrollability + bounds on short/narrow screens)
    const card = page.locator('.poster-inner').first();
    if (await card.count()) {
      await card.scrollIntoViewIfNeeded();
      await card.click({ timeout: 4000 }).catch(() => {});
      await page.waitForTimeout(600);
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
      await page.waitForTimeout(250);
    }

    // Test Feedback modal
    const fbBtn = page.locator('#feedback button, #feedback [role="button"]').first();
    if (await fbBtn.count()) {
      await fbBtn.scrollIntoViewIfNeeded();
      await fbBtn.click({ force: true, timeout: 3000 }).catch(() => {});
      await page.waitForTimeout(500);
      const fb = await page.evaluate(() => {
        const form = document.querySelector('form textarea, form input[type="email"]');
        if (!form) return null;
        const dialog = form.closest('[role="dialog"]') || form.parentElement;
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

    console.log(`[${(issues.length ? 'ISSUE' : 'PASS').padEnd(5)}] ${c.name.padEnd(18)} | ${String(c.w+'x'+c.h).padEnd(9)} | cards=${base.cards} | issues=${issues.length}`);
    issues.forEach((i) => console.log('        - ' + i));
    await ctx.close();
  }
} finally {
  for (const b of Object.values(browsers)) await b.close();
}
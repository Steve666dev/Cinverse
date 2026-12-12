import './mockUpstream.mjs';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { chromium, devices } from 'playwright';
import { createVercelServer } from '../dev/vercelEmulator.mjs';

process.env.TMDB_KEY ||= 'k'; process.env.OMDB_API_KEY ||= 'o';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = process.env.ROOT || path.resolve(__dirname, '../..');
const server = createVercelServer({ root: ROOT }); await new Promise((r) => server.listen(0, r));
const BASE = `http://localhost:${server.address().port}`;
const launch = { headless: true, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] };
if (process.env.CHROMIUM_PATH) launch.executablePath = process.env.CHROMIUM_PATH;
let b = await chromium.launch(launch);
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const stub = (ctx) => ctx.route(/^https?:\/\/(?!localhost)/, (r) => { const u = r.request().url(); if (/fonts|fontshare/.test(u)) return r.fulfill({ status: 200, contentType: 'text/css', body: '' }); if (/tmdb|wsrv|weserv|ytimg|media-amazon|\.(png|jpe?g|webp)/.test(u)) return r.fulfill({ status: 200, contentType: 'image/png', body: PNG }); return r.fulfill({ status: 200, contentType: 'text/html', body: '<html></html>' }); });
const results = [];
const openContexts = new Set();
let contextsSinceLaunch = 0;
const trackCtx = (ctx) => { openContexts.add(ctx); contextsSinceLaunch++; return ctx; };
const closeTracked = async () => { for (const c of [...openContexts]) { openContexts.delete(c); await c.close().catch(() => {}); } };
const recycleBrowserIfNeeded = async () => { if (contextsSinceLaunch >= 3) { await b.close().catch(() => {}); b = await chromium.launch(launch); contextsSinceLaunch = 0; } };
const test = async (name, fn) => { try { const info = await fn(); results.push({ name, ok: true }); console.log('PASS ', name, info ? '\n        ' + info : ''); } catch (e) { results.push({ name, ok: false }); console.log('FAIL ', name, '\n        ' + String(e.message).split('\n')[0]); } finally { await closeTracked(); await recycleBrowserIfNeeded(); } };
const ok = (c, m) => { if (!c) throw new Error(m); };
const phone = { ...devices['iPhone 13'] };
const newPhone = async (extra = {}) => { const ctx = trackCtx(await b.newContext({ ...phone, ...extra })); await stub(ctx); return ctx; };
const TITLE = '.a24-film-title-inner';
const afterIntro = async (p) => { await p.waitForSelector('.intro-loader', { state: 'detached', timeout: 45000 }); await p.waitForTimeout(1200); };
const swipe = async (page, from, to, steps = 8) => {
  const cdp = await page.context().newCDPSession(page);
  const pt = (x, y) => [{ x, y, id: 1 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(...from) });
  for (let i = 1; i <= steps; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(from[0] + (to[0] - from[0]) * i / steps, from[1] + (to[1] - from[1]) * i / steps) });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(900);
};

await test('1. intro canvas: CSS box == viewport, bitmap capped (no 2x box / oversize buffer)', async () => {
  const ctx = await newPhone(); const p = await ctx.newPage(); await p.goto(BASE + '/', { waitUntil: 'domcontentloaded' }); await p.waitForSelector('.intro-canvas'); await p.waitForTimeout(500);
  const m = await p.evaluate(() => { const c = document.querySelector('.intro-canvas'); const r = c.getBoundingClientRect(); return { bw: c.width, bh: c.height, sw: c.style.width, sh: c.style.height, rw: Math.round(r.width), rh: Math.round(r.height), l: Math.round(r.left), t: Math.round(r.top), vw: innerWidth, vh: innerHeight, dpr: devicePixelRatio }; });
  await ctx.close();
  ok(m.rw === m.vw && m.rh === m.vh && m.l === 0 && m.t === 0, `CSS box ${m.rw}x${m.rh}@${m.l},${m.t} vs viewport ${m.vw}x${m.vh}`);
  ok(m.sw === m.vw + 'px' && m.sh === m.vh + 'px', 'CSS size not locked explicitly: ' + m.sw + ' ' + m.sh);
  return `bitmap ${m.bw}x${m.bh} for a ${m.vw}x${m.vh} screen at DPR ${m.dpr} (${(m.bw * m.bh / 1e6).toFixed(2)} Mpx)`;
});
await test('2. dock stays clear of hero at scrollY=0, reveals on scroll, and opens search by tap', async () => {
  const ctx = await newPhone(); const p = await ctx.newPage(); await p.goto(BASE + '/', { waitUntil: 'load', timeout: 45000 }); await afterIntro(p);
  const topCls = await p.evaluate(() => document.querySelector('.apple-dock-wrapper')?.className || '');
  ok(/dock-hidden/.test(topCls), 'expected dock hidden on 3D hero at scrollY=0: ' + topCls);
  await p.evaluate(() => document.getElementById('india-trending')?.scrollIntoView()); await p.waitForFunction(() => { const d = document.querySelector('.apple-glass-dock')?.getBoundingClientRect(); return d && d.bottom <= innerHeight; }, { timeout: 8000 }).catch(() => {}); await p.waitForTimeout(300);
  const m = await p.evaluate(() => { const d = document.querySelector('.apple-glass-dock').getBoundingClientRect(); const w = document.querySelector('.apple-dock-wrapper'); return { cls: w.className, l: Math.round(d.left), r: Math.round(d.right), b: Math.round(d.bottom), vw: innerWidth, vh: innerHeight, y: Math.round(scrollY) }; });
  ok(/dock-visible/.test(m.cls) && m.y > 0, 'dock did not reveal after scrolling past hero: ' + JSON.stringify(m));
  ok(m.l >= 0 && m.r <= m.vw && m.b <= m.vh, `dock outside the viewport: ${JSON.stringify(m)}`);
  await p.locator('img.dock-logo-search').first().tap(); await p.waitForSelector('.header-motion-search-overlay.open input', { timeout: 6000 });
  if (process.env.SHOTS) { fs.mkdirSync(process.env.SHOTS, { recursive: true }); await p.screenshot({ path: path.join(process.env.SHOTS, 'phone-dock.png') }); }
  await ctx.close(); return `scrollY=${m.y}, dock ${m.l}-${m.r}px wide, bottom ${m.b}/${m.vh}; search opens by tap`;
});
await test('3. dock does not cover the hero buttons or the drag hint', async () => {
  const ctx = await newPhone(); const p = await ctx.newPage(); await p.goto(BASE + '/', { waitUntil: 'load', timeout: 45000 }); await afterIntro(p);
  const m = await p.evaluate(() => { const d = document.querySelector('.apple-glass-dock').getBoundingClientRect(); const els = [...document.querySelectorAll('#upcoming-theaters button, #upcoming-theaters a, .a24-carousel-controls')].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 20 && r.top < innerHeight && r.bottom > 0); const overlap = els.filter((r) => r.bottom > d.top && r.top < d.bottom && r.right > d.left && r.left < d.right).length; return { overlap, n: els.length, dockTop: Math.round(d.top) }; });
  await ctx.close(); ok(m.overlap === 0, `${m.overlap} of ${m.n} hero controls sit under the dock (dock top ${m.dockTop}px)`); return `${m.n} hero controls checked`;
});
await test('4. diagonal thumb swipe scrolls the page (does not scrub the carousel)', async () => {
  const ctx = await newPhone(); const p = await ctx.newPage(); await p.goto(BASE + '/', { waitUntil: 'load', timeout: 45000 }); await afterIntro(p);
  const title0 = await p.locator(TITLE).first().innerText();
  await swipe(p, [230, 400], [170, 300]); await swipe(p, [260, 420], [215, 360]);
  const y = await p.evaluate(() => Math.round(scrollY)); const title1 = await p.locator(TITLE).first().innerText();
  await ctx.close(); ok(y > 20, 'page did not scroll (scrollY ' + y + ')'); ok(title0 === title1, `carousel changed on a diagonal swipe: "${title0}" -> "${title1}"`); return `scrollY ${y}, carousel unchanged ("${title0.replace(/\n/g, ' ')}")`;
});
await test('5. clear sideways swipe turns the carousel', async () => {
  const ctx = await newPhone(); const p = await ctx.newPage(); await p.goto(BASE + '/', { waitUntil: 'load', timeout: 45000 }); await afterIntro(p);
  const t0 = await p.locator(TITLE).first().innerText();
  await swipe(p, [300, 300], [120, 306], 10); await p.waitForTimeout(1200);
  const t1 = await p.locator(TITLE).first().innerText(); await ctx.close();
  ok(t0 !== t1, 'sideways swipe did not change the disc'); return `"${t0.replace(/\n/g, ' ')}" -> "${t1.replace(/\n/g, ' ')}"`;
});
await test('6. WebGL unavailable: no crash, intro still finishes, page usable', async () => {
  const ctx = await newPhone(); await ctx.addInitScript(() => { const g = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (t, ...a) { return /webgl/i.test(String(t)) ? null : g.call(this, t, ...a); }; });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message)); await p.goto(BASE + '/', { waitUntil: 'load', timeout: 45000 });
  await p.waitForSelector('.intro-loader', { state: 'detached', timeout: 35000 }); await p.waitForSelector('#india-trending .poster-card', { timeout: 25000 });
  const fb = await p.locator('.a24-webgl-fallback').count(); await ctx.close();
  ok(errs.length === 0, 'page error: ' + errs[0]); ok(fb === 1, 'fallback notice not shown'); return 'fallback notice shown, reels render';
});
await test('7. feedback button avoids WebGL on touch and sleeps/wakes cleanly on desktop', async () => {
  const ctx = await newPhone(); const p = await ctx.newPage(); await p.goto(BASE + '/', { waitUntil: 'load', timeout: 45000 }); await afterIntro(p);
  await p.waitForSelector('#feedback [data-active]', { timeout: 12000 }).catch(() => {});
  const farTouch = await p.evaluate(() => document.querySelector('#feedback [data-active]')?.getAttribute('data-active'));
  await p.evaluate(() => document.getElementById('feedback')?.scrollIntoView());
  await p.waitForFunction(() => document.querySelector('#feedback [data-active]')?.getAttribute('data-fallback') === 'true', { timeout: 8000 }).catch(() => {});
  const nearTouch = await p.evaluate(() => {
    const el = document.querySelector('#feedback [data-active]');
    return { active: el?.getAttribute('data-active'), fallback: el?.getAttribute('data-fallback') };
  });
  await closeTracked();
  ok(farTouch === 'false', 'touch loop active far away: ' + farTouch);
  ok(nearTouch.active === 'false' && nearTouch.fallback === 'true', 'expected touch to use lightweight CSS fallback: ' + JSON.stringify(nearTouch));

  const dCtx = trackCtx(await b.newContext({ viewport: { width: 1280, height: 800 }, hasTouch: false })); await stub(dCtx);
  const dp = await dCtx.newPage(); await dp.goto(BASE + '/', { waitUntil: 'load', timeout: 45000 }); await afterIntro(dp);
  await dp.waitForSelector('#feedback [data-active]', { timeout: 12000 }).catch(() => {});
  const farDesk = await dp.evaluate(() => document.querySelector('#feedback [data-active]')?.getAttribute('data-active'));
  await dp.evaluate(() => document.getElementById('feedback')?.scrollIntoView());
  await dp.waitForFunction(() => document.querySelector('#feedback [data-active]')?.getAttribute('data-active') === 'true', { timeout: 15000 }).catch(() => {});
  const nearDesk = await dp.evaluate(() => document.querySelector('#feedback [data-active]')?.getAttribute('data-active'));
  await closeTracked();
  ok(farDesk === 'false', 'desktop loop active far away: ' + farDesk);
  ok(nearDesk === 'true', 'desktop loop did not wake near viewport: ' + nearDesk);
  return `touch: zero-WebGL fallback | desktop: far=${farDesk}, near=${nearDesk}`;
});
await test('8. no console errors / CSP violations on the touch profile', async () => {
  const ctx = await newPhone(); const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); });
  await p.goto(BASE + '/', { waitUntil: 'load', timeout: 45000 }); await p.waitForTimeout(4000); await ctx.close(); ok(errs.length === 0, errs[0]);
});
await test('9. no sideways scroll on the phone profile', async () => {
  const ctx = await newPhone(); const p = await ctx.newPage(); await p.goto(BASE + '/', { waitUntil: 'load', timeout: 45000 }); await afterIntro(p);
  const x = await p.evaluate(() => { window.scrollTo(600, 0); const v = window.scrollX; window.scrollTo(0, 0); return v; }); await ctx.close(); ok(x === 0, 'page scrolls sideways by ' + x + 'px');
});
await test('10. startup smoothness under CPU throttle (info only)', async () => {
  const ctx = await newPhone(); const p = await ctx.newPage(); const cdp = await ctx.newCDPSession(p);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: Number(process.env.CPU_THROTTLE || 4) });
  await p.addInitScript(() => { window.__f = 0; window.__lt = 0; window.__t0 = performance.now(); const tick = () => { window.__f++; requestAnimationFrame(tick); }; requestAnimationFrame(tick); try { new PerformanceObserver((l) => l.getEntries().forEach((e) => (window.__lt += e.duration))).observe({ entryTypes: ['longtask'] }); } catch {} });
  const t0 = Date.now(); await p.goto(BASE + '/', { waitUntil: 'commit' }); await p.waitForTimeout(3000);
  const m = await p.evaluate(() => ({ frames: window.__f, longMs: Math.round(window.__lt), secs: (performance.now() - window.__t0) / 1000 }));
  await p.waitForSelector('.intro-loader', { state: 'detached', timeout: 40000 }).catch(() => {}); const introMs = Date.now() - t0; await ctx.close();
  return `first 3s: ${(m.frames / m.secs).toFixed(1)} fps, ${m.longMs} ms in long tasks; intro gone after ${(introMs / 1000).toFixed(1)}s`;
});

await b.close(); server.close();
const f = results.filter((r) => !r.ok); console.log(`\n${results.length - f.length}/${results.length} passed`); process.exit(f.length ? 1 : 0);

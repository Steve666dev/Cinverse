import http from 'http';
import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml',
  '.webp': 'image/webp', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.mp3': 'audio/mpeg', '.mp4': 'video/mp4'
};
const toRe = (src) => new RegExp('^' + src + '$');

export function createVercelServer({ root = process.cwd() } = {}) {
  const dist = path.join(root, 'dist');
  const cfg = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8'));
  const staticFile = (p) => {
    let f;
    try { f = path.join(dist, decodeURIComponent(p)); } catch { return null; }
    if (!f.startsWith(dist)) return null;
    if (fs.existsSync(f) && fs.statSync(f).isFile()) return f;
    const idx = path.join(f, 'index.html');
    return fs.existsSync(idx) ? idx : null;
  };
  async function loadFn(pathname) {
    const parts = pathname.replace(/^\/+|\/+$/g, '').split('/');
    let file = null;
    const direct = path.join(root, parts.join('/') + '.js');
    if (fs.existsSync(direct)) file = direct;
    const query = {};
    for (let i = parts.length - 1; i >= 1 && !file; i--) {
      const cand = path.join(root, parts.slice(0, i).join('/'), '[...path].js');
      if (fs.existsSync(cand)) { file = cand; query.path = parts.slice(i); }
    }
    if (!file) return null;
    const mod = await import(pathToFileURL(file).href + '?t=' + fs.statSync(file).mtimeMs);
    return { handler: mod.default, query };
  }
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    for (const h of cfg.headers || []) if (toRe(h.source).test(url.pathname)) for (const { key, value } of h.headers) res.setHeader(key, value);
    const serveStatic = (f) => {
      if (!res.getHeader('Content-Type')) res.setHeader('Content-Type', MIME[path.extname(f)] || 'application/octet-stream');
      res.statusCode = 200;
      if (req.method === 'HEAD') return res.end();
      fs.createReadStream(f).pipe(res);
    };
    const runFn = async (pathname) => {
      const fn = await loadFn(pathname);
      if (!fn) return false;
      const chunks = []; for await (const c of req) chunks.push(c);
      const raw = Buffer.concat(chunks).toString(); let body;
      try { body = raw && (req.headers['content-type'] || '').includes('json') ? JSON.parse(raw) : raw || undefined; } catch { body = undefined; }
      const r = { method: req.method, headers: { ...req.headers, 'x-vercel-forwarded-for': req.headers['x-test-ip'] || '127.0.0.1' }, query: { ...Object.fromEntries(url.searchParams), ...fn.query }, body, socket: req.socket, url: req.url };
      const s = { status(c) { res.statusCode = c; return s; }, setHeader: (k, v) => res.setHeader(k, v), removeHeader: (k) => res.removeHeader(k), json(b) { if (!res.getHeader('Content-Type')) res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(b)); return s; }, send(b) { res.end(b); return s; }, end(b) { res.end(b); return s; } };
      await fn.handler(r, s); return true;
    };
    try {
      const sf = staticFile(url.pathname === '/' ? '/index.html' : url.pathname);
      if (sf) return serveStatic(sf);
      if (url.pathname.startsWith('/api/') && (await runFn(url.pathname))) return;
      for (const rw of cfg.rewrites || []) {
        const m = toRe(rw.source).exec(url.pathname); if (!m) continue;
        const dest = rw.destination.replace(/\$(\d)/g, (_, i) => m[+i] ?? '');
        const f2 = staticFile(dest); if (f2) return serveStatic(f2);
        if (dest.startsWith('/api/') && (await runFn(dest))) return;
        break;
      }
      res.statusCode = 404; res.setHeader('Content-Type', 'text/plain; charset=utf-8'); res.end('The page could not be found');
    } catch (e) { console.error('emulator error:', e); res.statusCode = 500; res.end('Internal error'); }
  });
}

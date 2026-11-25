import fs from 'fs';
import path from 'path';

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
  res.setHeader('Pragma', 'no-cache');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const queryToday = req.query?.today;
  const region = (req.query?.region || 'IN').toUpperCase();
  const now = new Date();
  let serverTodayStr = '';
  try {
    const tz = (req.query?.tz && typeof req.query.tz === 'string')
      ? req.query.tz
      : (region === 'IN' ? 'Asia/Kolkata' : 'UTC');
    serverTodayStr = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(now);
  } catch {
    const formatPad = (n) => String(n).padStart(2, '0');
    serverTodayStr = `${now.getFullYear()}-${formatPad(now.getMonth() + 1)}-${formatPad(now.getDate())}`;
  }
  const todayStr = (typeof queryToday === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(queryToday))
    ? queryToday
    : serverTodayStr;

  const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function computeStatus(dateStr, refTodayStr) {
    if (!dateStr || !refTodayStr) return null;
    const m1 = dateStr.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    const m2 = refTodayStr.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (!m1 || !m2) return null;
    const ry = parseInt(m1[1], 10), rm = parseInt(m1[2], 10), rd = parseInt(m1[3], 10);
    const ty = parseInt(m2[1], 10), tm = parseInt(m2[2], 10), td = parseInt(m2[3], 10);
    const rDay = Math.floor(Date.UTC(ry, rm - 1, rd) / 86400000);
    const tDay = Math.floor(Date.UTC(ty, tm - 1, td) / 86400000);
    const diffDays = rDay - tDay;
    if (diffDays > 45 || diffDays < -20) return null;
    const dateFormatted = `${String(rd).padStart(2, '0')} ${MONTH_NAMES[rm - 1]} ${ry}`;
    if (diffDays > 0) return `Releasing in ${diffDays} day${diffDays === 1 ? '' : 's'} • ${dateFormatted}`;
    if (diffDays === 0) return 'Releasing Today';
    const daysAgo = Math.abs(diffDays);
    return `Released ${daysAgo} day${daysAgo === 1 ? '' : 's'} ago • Now in Theaters`;
  }

  // Look for the requested date, or fallback to the latest available daily cache
  const candidateFiles = [
    new URL(`../data/cache/${todayStr}_${region}_TMDB.json`, import.meta.url),
    path.join(process.cwd(), 'data', 'cache', `${todayStr}_${region}_TMDB.json`),
    path.join(process.cwd(), 'public', 'data', 'cache', `${todayStr}_${region}_TMDB.json`)
  ];

  // Dynamically discover and chronologically sort all available regional snapshots
  const searchDirs = [
    path.join(process.cwd(), 'data', 'cache'),
    path.join(process.cwd(), 'public', 'data', 'cache')
  ];

  for (const dir of searchDirs) {
    try {
      if (fs.existsSync(dir)) {
        const sorted = fs.readdirSync(dir)
          .filter(f => f.endsWith(`_${region}_TMDB.json`))
          .map(f => {
            const m = f.match(/^(\d{4})-(\d{2})-(\d{2})_/);
            const ts = m ? Date.UTC(parseInt(m[1], 10), parseInt(m[2], 10) - 1, parseInt(m[3], 10)) : 0;
            return { path: path.join(dir, f), ts };
          })
          .sort((a, b) => b.ts - a.ts);

        for (const item of sorted) {
          if (!candidateFiles.includes(item.path)) {
            candidateFiles.push(item.path);
          }
        }
      }
    } catch {}
  }

  for (const filePath of candidateFiles) {
    try {
      if (typeof filePath === 'object' || fs.existsSync(filePath)) {
        const raw = fs.readFileSync(filePath, 'utf8');
        const data = JSON.parse(raw);
        if (data && Array.isArray(data.movies) && data.movies.length > 0) {
          const freshMovies = data.movies
            .map(m => {
              const liveStatus = computeStatus(m.releaseDate, todayStr);
              if (!liveStatus) return null;
              return {
                ...m,
                status: liveStatus,
                releaseStatus: liveStatus
              };
            })
            .filter(Boolean);

          if (freshMovies.length > 0) {
            return res.status(200).json({
              ...data,
              today: todayStr,
              movies: freshMovies
            });
          }
        }
      }
    } catch (err) {
      // Continue to next candidate
    }
  }

  return res.status(500).json({ ok: false, error: 'Theatrical movies cache unavailable' });
}

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const CITY_CATALOG_TTL_MS = 30 * 60 * 1000;
const BMS_CODE_TTL_MS = 6 * 60 * 60 * 1000;
const UPSTREAM_TIMEOUT_MS = 4500;

export const DEFAULT_TICKET_CITY = 'bengaluru';

export const TICKET_CITY_CONFIG = {
  bengaluru: { id: 'bengaluru', label: 'Bengaluru', bms: 'bengaluru', bmsCode: 'bang', district: 'bengaluru', pvr: 'Bengaluru' },
  mumbai: { id: 'mumbai', label: 'Mumbai', bms: 'mumbai', bmsCode: 'mumbai', district: 'mumbai', pvr: 'Mumbai' },
  'delhi-ncr': { id: 'delhi-ncr', label: 'Delhi-NCR', bms: 'national-capital-region-ncr', bmsCode: 'ncr', district: 'delhi-ncr', pvr: 'Delhi-NCR' },
  hyderabad: { id: 'hyderabad', label: 'Hyderabad', bms: 'hyderabad', bmsCode: 'hyd', district: 'hyderabad', pvr: 'Hyderabad' },
  chennai: { id: 'chennai', label: 'Chennai', bms: 'chennai', bmsCode: 'chen', district: 'chennai', pvr: 'Chennai' },
  kolkata: { id: 'kolkata', label: 'Kolkata', bms: 'kolkata', bmsCode: 'kolk', district: 'kolkata', pvr: 'Kolkata' },
  pune: { id: 'pune', label: 'Pune', bms: 'pune', bmsCode: 'pune', district: 'pune', pvr: 'Pune' },
  kochi: { id: 'kochi', label: 'Kochi', bms: 'kochi', bmsCode: 'koch', district: 'kochi', pvr: 'Kochi' },
  ahmedabad: { id: 'ahmedabad', label: 'Ahmedabad', bms: 'ahmedabad', bmsCode: 'ahd', district: 'ahmedabad', pvr: 'Ahmedabad' },
  jaipur: { id: 'jaipur', label: 'Jaipur', bms: 'jaipur', bmsCode: 'jaip', district: 'jaipur', pvr: 'Jaipur' },
  chandigarh: { id: 'chandigarh', label: 'Chandigarh', bms: 'chandigarh', bmsCode: 'chd', district: 'chandigarh', pvr: 'Chandigarh' },
  lucknow: { id: 'lucknow', label: 'Lucknow', bms: 'lucknow', bmsCode: 'luck', district: 'lucknow', pvr: 'Lucknow' },
};

const MAX_CITY_CACHE_ENTRIES = 32;
const MAX_BMS_CACHE_ENTRIES = 600;
const districtCatalogCache = new Map();
const pvrCatalogCache = new Map();
const bmsMovieCache = new Map();
const inFlight = new Map();

function setBoundedMap(map, key, value, maxSize) {
  if (map.has(key)) {
    map.delete(key);
  } else if (map.size >= maxSize) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
  map.set(key, value);
}

function getLruValue(map, key) {
  const entry = map.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    map.delete(key);
    return null;
  }
  map.delete(key);
  map.set(key, entry);
  return entry;
}

export function _resetTicketLinkCachesForTests() {
  districtCatalogCache.clear();
  pvrCatalogCache.clear();
  bmsMovieCache.clear();
  inFlight.clear();
}

export function resolveCityConfig(rawCity) {
  const key = String(rawCity || '').trim().toLowerCase();
  if (key === 'bangalore') return TICKET_CITY_CONFIG.bengaluru;
  if (key === 'delhi' || key === 'ncr' || key === 'new-delhi') return TICKET_CITY_CONFIG['delhi-ncr'];
  return TICKET_CITY_CONFIG[key] || TICKET_CITY_CONFIG[DEFAULT_TICKET_CITY];
}

function getIndiaTodayIso() {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date());
    const y = parts.find((p) => p.type === 'year')?.value;
    const m = parts.find((p) => p.type === 'month')?.value;
    const d = parts.find((p) => p.type === 'day')?.value;
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch {
    // Fallback to UTC+5:30 offset math
  }
  const ist = new Date(Date.now() + 330 * 60 * 1000);
  return ist.toISOString().slice(0, 10);
}

/**
 * Computes YYYYMMDD for BookMyShow direct showtime booking pages:
 * uses releaseDate if the movie has advance bookings open for a future release date,
 * otherwise uses today's IST date.
 */
export function computeBookingDateYmd(releaseDate, todayIso) {
  const cleanToday = /^\d{4}-\d{2}-\d{2}$/.test(String(todayIso || '').trim())
    ? String(todayIso).trim()
    : getIndiaTodayIso();
  const cleanRelease = /^\d{4}-\d{2}-\d{2}$/.test(String(releaseDate || '').trim())
    ? String(releaseDate).trim()
    : '';
  const chosen = cleanRelease && cleanRelease > cleanToday ? cleanRelease : cleanToday;
  return chosen.replace(/-/g, '');
}

export function buildBookMyShowBookingUrl(cityCfg, slug, code, bookingDateYmd) {
  const bmsCode = cityCfg.bmsCode || cityCfg.bms;
  const datePart = /^\d{8}$/.test(String(bookingDateYmd || ''))
    ? String(bookingDateYmd)
    : computeBookingDateYmd();
  return `https://in.bookmyshow.com/buytickets/${slug}-${cityCfg.bms}/movie-${bmsCode}-${code}-MT/${datePart}`;
}

const SUFFIX_NOISE_RE = /\s*\((?:hindi|english|tamil|telugu|kannada|malayalam|marathi|punjabi|bengali|gujarati|2d|3d|imax|4dx|atmos|dolby|u|ua|a|\d{4}|[^)]*\b(?:hindi|tamil|telugu|kannada|malayalam|english|atmos|imax|2d|3d)\b[^)]*)\)/gi;

export function normalizeMovieTitle(raw) {
  return String(raw || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(SUFFIX_NOISE_RE, ' ')
    .replace(/&/g, ' and ')
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9]+/gi, ' ')
    .trim()
    .toLowerCase();
}

function mainTitlePart(raw) {
  const cleaned = String(raw || '').replace(SUFFIX_NOISE_RE, ' ').trim();
  const split = cleaned.split(/\s*[:\u2013\u2014-]\s*/);
  return normalizeMovieTitle(split[0] || cleaned);
}

export function scoreTitleMatch(queryTitle, candidateTitle) {
  const qNorm = normalizeMovieTitle(queryTitle);
  const cNorm = normalizeMovieTitle(candidateTitle);
  if (!qNorm || !cNorm) return 0;
  if (qNorm === cNorm) return 1;

  const qCompact = qNorm.replace(/\s+/g, '');
  const cCompact = cNorm.replace(/\s+/g, '');
  if (qCompact === cCompact) return 0.98;

  const qMain = mainTitlePart(queryTitle);
  const cMain = mainTitlePart(candidateTitle);
  if (qMain && cMain && qMain === cMain && qMain.length >= 4) {
    const qDigits = (qNorm.match(/\b\d+\b/g) || []).join(',');
    const cDigits = (cNorm.match(/\b\d+\b/g) || []).join(',');
    if (qDigits === cDigits) return 0.9;
  }

  const qTokens = qNorm.split(' ').filter(Boolean);
  const cTokens = cNorm.split(' ').filter(Boolean);
  if (!qTokens.length || !cTokens.length) return 0;

  // Reject sequel number mismatch (e.g., "Drishyam 2" vs "Drishyam 3")
  const qNums = qTokens.filter((t) => /^\d+$/.test(t));
  const cNums = cTokens.filter((t) => /^\d+$/.test(t));
  if (qNums.length && cNums.length && qNums.join(',') !== cNums.join(',')) {
    return 0;
  }

  const cSet = new Set(cTokens);
  const qSet = new Set(qTokens);
  let overlap = 0;
  for (const t of qSet) {
    if (cSet.has(t)) overlap++;
  }
  if (overlap === 0) return 0;

  const minLen = Math.min(qSet.size, cSet.size);
  const maxLen = Math.max(qSet.size, cSet.size);
  const containment = overlap / minLen;
  const jaccard = overlap / (qSet.size + cSet.size - overlap);

  if ((qNorm.startsWith(cNorm + ' ') || cNorm.startsWith(qNorm + ' ')) && Math.min(qNorm.length, cNorm.length) >= 5) {
    return Math.max(0.84, 0.72 + 0.2 * (minLen / maxLen));
  }

  if (containment === 1 && minLen >= 2) {
    return 0.76 + 0.16 * (minLen / maxLen);
  }

  return jaccard * 0.9;
}

export function buildPvrSlug(rawTitle) {
  return String(rawTitle || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(SUFFIX_NOISE_RE, ' ')
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9]+/gi, '-')
    .replace(/^-+|-+$/g, '')
    .toUpperCase();
}

export function getFallbackTicketPlatforms(cityCfg) {
  return [
    {
      id: 'bms',
      name: 'BookMyShow',
      badge: 'BMS',
      url: `https://in.bookmyshow.com/explore/movies-${cityCfg.bms}`,
      direct: false,
    },
    {
      id: 'district',
      name: 'District by Zomato',
      badge: 'DST',
      url: `https://www.district.in/movies/${cityCfg.district}-movie-tickets`,
      direct: false,
    },
    {
      id: 'pvr',
      name: 'PVR INOX',
      badge: 'PVR',
      url: 'https://www.pvrcinemas.com/',
      direct: false,
    },
  ];
}

async function coalesce(key, fn) {
  if (inFlight.has(key)) return inFlight.get(key);
  const p = Promise.resolve().then(fn).finally(() => inFlight.delete(key));
  inFlight.set(key, p);
  return p;
}

export function parseDistrictMovieLinks(html, districtCity) {
  const escapedCity = districtCity.replace(/[.*+?^$()|[\]\\]/g, '\\$&');
  const re = new RegExp(`/movies/([a-z0-9-]+)-movie-tickets-in-${escapedCity}-(MV\\d+)`, 'gi');
  const seen = new Map();
  let match;
  while ((match = re.exec(html)) !== null) {
    const slug = match[1].toLowerCase();
    const mvId = match[2].toUpperCase();
    const url = `https://www.district.in/movies/${slug}-movie-tickets-in-${districtCity}-${mvId}`;
    if (!seen.has(mvId)) {
      seen.set(mvId, { slug, title: slug.replace(/-/g, ' '), mvId, url });
    }
  }
  return Array.from(seen.values());
}

async function getDistrictCatalog(cityCfg) {
  const cached = getLruValue(districtCatalogCache, cityCfg.district);
  if (cached) return cached.items;

  return coalesce(`district:${cityCfg.district}`, async () => {
    const res = await fetch(`https://www.district.in/movies/${cityCfg.district}-movie-tickets`, {
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      headers: {
        'User-Agent': UA,
        Accept: 'text/html,application/xhtml+xml,*/*',
        'Accept-Language': 'en-IN,en;q=0.9',
      },
    });
    if (!res.ok) return cached?.items || [];
    const html = await res.text();
    const items = parseDistrictMovieLinks(html, cityCfg.district);
    if (items.length > 0) {
      setBoundedMap(districtCatalogCache, cityCfg.district, { items, expiresAt: Date.now() + CITY_CATALOG_TTL_MS }, MAX_CITY_CACHE_ENTRIES);
    }
    return items;
  });
}

export function parsePvrCatalog(json, pvrCity) {
  const list = json?.output?.mv;
  if (!Array.isArray(list)) return [];
  const items = [];
  for (const m of list) {
    const filmId = String(m?.id || m?.films?.[0]?.filmId || '').trim();
    const rawName = String(m?.n || m?.filmName || m?.films?.[0]?.filmName || '').trim();
    if (!filmId || !rawName) continue;
    const slug = buildPvrSlug(rawName);
    if (!slug) continue;
    items.push({
      id: filmId,
      title: rawName,
      url: `https://www.pvrcinemas.com/moviesessions/${encodeURIComponent(pvrCity)}/${slug}/${encodeURIComponent(filmId)}`,
    });
  }
  return items;
}

async function getPvrCatalog(cityCfg) {
  const cached = getLruValue(pvrCatalogCache, cityCfg.pvr);
  if (cached) return cached.items;

  return coalesce(`pvr:${cityCfg.pvr}`, async () => {
    const res = await fetch('https://api3.pvrcinemas.com/api/v1/booking/content/nowshowing', {
      method: 'POST',
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      headers: {
        'User-Agent': UA,
        'Content-Type': 'application/json',
        Accept: 'application/json',
        appVersion: '1.0',
        platform: 'WEBSITE',
        chain: 'PVR',
        city: cityCfg.pvr,
        country: 'INDIA',
      },
      body: JSON.stringify({ city: cityCfg.pvr }),
    });
    if (!res.ok) return cached?.items || [];
    const json = await res.json();
    const items = parsePvrCatalog(json, cityCfg.pvr);
    if (items.length > 0) {
      setBoundedMap(pvrCatalogCache, cityCfg.pvr, { items, expiresAt: Date.now() + CITY_CATALOG_TTL_MS }, MAX_CITY_CACHE_ENTRIES);
    }
    return items;
  });
}

export function extractBookMyShowCandidates(rawHtml) {
  const decoded = String(rawHtml || '')
    .replace(/&amp;/gi, '&')
    .replace(/%2F/gi, '/')
    .replace(/%3A/gi, ':');

  const candidates = new Map();
  const addCandidate = (slugRaw, codeRaw, isBuytickets = false, cityToken = '') => {
    const slug = String(slugRaw || '').toLowerCase().replace(/^-+|-+$/g, '');
    const code = String(codeRaw || '').toUpperCase();
    if (!slug || !code) return;
    const key = `${slug}:${code}`;
    const prev = candidates.get(key);
    const buyticketsCities = new Set(prev?.buyticketsCities || []);
    if (isBuytickets && cityToken) buyticketsCities.add(cityToken.toLowerCase());
    candidates.set(key, {
      slug,
      code,
      title: slug.replace(/-/g, ' '),
      hasBuytickets: Boolean(prev?.hasBuytickets || isBuytickets),
      buyticketsCities: Array.from(buyticketsCities),
    });
  };

  // Direct buytickets URLs (strong signal that bookings are actively open)
  const buyticketsPatterns = [
    /in\.bookmyshow\.com\/buytickets\/([a-z0-9-]+)-([a-z0-9-]+)\/movie-([a-z0-9-]+)-(ET\d{7,10})-MT/gi,
    /in\.bookmyshow\.com\/movies\/([a-z0-9-]+)\/([a-z0-9-]+)\/buytickets\/(ET\d{7,10})/gi,
  ];
  for (const re of buyticketsPatterns) {
    let match;
    while ((match = re.exec(decoded)) !== null) {
      if (match.length >= 5) {
        addCandidate(match[1], match[4], true, match[3]);
      } else {
        const rawSlug = match[2].replace(/-[a-z0-9]+$/, (s) => (s.length <= 12 ? s : s));
        addCandidate(rawSlug, match[3], true, match[1]);
      }
    }
  }

  // Standard BMS movie pages (used to discover slug + ET code once open bookings are confirmed)
  const infoPatterns = [
    /in\.bookmyshow\.com\/movies\/[a-z0-9-]+\/([a-z0-9-]+)\/(ET\d{7,10})/gi,
    /in\.bookmyshow\.com\/[a-z0-9-]+\/movies\/([a-z0-9-]+)\/(ET\d{7,10})/gi,
  ];
  for (const re of infoPatterns) {
    let match;
    while ((match = re.exec(decoded)) !== null) {
      addCandidate(match[1], match[2], false);
    }
  }

  return Array.from(candidates.values());
}

async function resolveBookMyShowCandidate(title, year) {
  const norm = normalizeMovieTitle(title);
  if (!norm) return null;
  const cacheKey = `${norm}|${year || ''}`;
  const cached = getLruValue(bmsMovieCache, cacheKey);
  if (cached) {
    return cached.match || null;
  }

  return coalesce(`bms:${cacheKey}`, async () => {
    const q = `site:in.bookmyshow.com/movies "${title.replace(/"/g, '').trim()}" ET00`;
    const url = `https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(q)}`;
    const res = await fetch(url, {
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      headers: {
        'User-Agent': UA,
        Accept: 'text/html,*/*',
        'Accept-Language': 'en-IN,en;q=0.9',
      },
    });
    if (!res.ok) return null;
    const html = await res.text();
    const candidates = extractBookMyShowCandidates(html);
    let top = null;
    let topScore = 0;
    for (const c of candidates) {
      const score = scoreTitleMatch(title, c.title);
      if (score > topScore) {
        topScore = score;
        top = c;
      }
    }
    const found = topScore >= 0.65 ? top : null;
    setBoundedMap(
      bmsMovieCache,
      cacheKey,
      { match: found, expiresAt: Date.now() + (found ? BMS_CODE_TTL_MS : 10 * 60 * 1000) },
      MAX_BMS_CACHE_ENTRIES
    );
    return found;
  });
}

function pickBestMatch(title, items) {
  let best = null;
  let bestScore = 0;
  for (const item of items) {
    const score = scoreTitleMatch(title, item.title);
    if (score > bestScore) {
      bestScore = score;
      best = item;
    }
  }
  return bestScore >= 0.68 ? best : null;
}

/**
 * Resolves ONLY verified direct movie booking/showtimes pages for the selected city.
 * Never returns generic homepage/browse links: if bookings have not opened yet in that city,
 * returns `bookingsOpen: false` and `platforms: []`.
 */
export async function resolveAllTicketLinks({ title, city, year, releaseDate, today } = {}) {
  const cityCfg = resolveCityConfig(city);
  const cleanTitle = String(title || '').trim();
  if (!cleanTitle) {
    return { city: cityCfg.id, cityLabel: cityCfg.label, bookingsOpen: false, platforms: [] };
  }

  const [bmsRes, districtRes, pvrRes] = await Promise.allSettled([
    resolveBookMyShowCandidate(cleanTitle, year),
    getDistrictCatalog(cityCfg).then((items) => pickBestMatch(cleanTitle, items)?.url || null),
    getPvrCatalog(cityCfg).then((items) => pickBestMatch(cleanTitle, items)?.url || null),
  ]);

  const bmsCandidate = bmsRes.status === 'fulfilled' ? bmsRes.value : null;
  const districtUrl = districtRes.status === 'fulfilled' ? districtRes.value : null;
  const pvrUrl = pvrRes.status === 'fulfilled' ? pvrRes.value : null;

  // BookMyShow info pages exist months before bookings open; only surface BMS direct booking
  // when bookings are confirmed open in this city (live District/PVR catalog match or indexed BMS buytickets page).
  const bmsCityOpen = Boolean(
    bmsCandidate &&
      (Boolean(districtUrl) ||
        Boolean(pvrUrl) ||
        (bmsCandidate.hasBuytickets &&
          (!bmsCandidate.buyticketsCities?.length ||
            bmsCandidate.buyticketsCities.includes(cityCfg.bmsCode) ||
            bmsCandidate.buyticketsCities.includes(cityCfg.bms))))
  );

  const bookingDateYmd = computeBookingDateYmd(releaseDate, today);
  const bmsBookingUrl = bmsCityOpen
    ? buildBookMyShowBookingUrl(cityCfg, bmsCandidate.slug, bmsCandidate.code, bookingDateYmd)
    : null;

  const platforms = [];
  if (bmsBookingUrl) {
    platforms.push({
      id: 'bms',
      name: 'BookMyShow',
      badge: 'BMS',
      url: bmsBookingUrl,
      direct: true,
    });
  }
  if (districtUrl) {
    platforms.push({
      id: 'district',
      name: 'District by Zomato',
      badge: 'DST',
      url: districtUrl,
      direct: true,
    });
  }
  if (pvrUrl) {
    platforms.push({
      id: 'pvr',
      name: 'PVR INOX',
      badge: 'PVR',
      url: pvrUrl,
      direct: true,
    });
  }

  return {
    city: cityCfg.id,
    cityLabel: cityCfg.label,
    bookingsOpen: platforms.length > 0,
    platforms,
  };
}

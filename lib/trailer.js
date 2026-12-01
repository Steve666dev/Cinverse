const YT_ID_RE = /^[a-zA-Z0-9_-]{11}$/;
const VIDEO_LANGUAGES = 'en,hi,ta,te,ml,kn,null';

export function extractYoutubeVideoId(str) {
  if (!str || typeof str !== 'string') return '';
  const clean = str.trim();
  const match = clean.match(/(?:embed\/|v=|vi\/|youtu\.be\/|\/v\/|^|\/)([a-zA-Z0-9_-]{11})(?:[?&/#]|$)/);
  if (match && match[1]) return match[1];
  return YT_ID_RE.test(clean) ? clean : '';
}

const JUNK_VIDEO_NAME_RE = /\b(reaction|review|breakdown|explained|fan[- ]?made|concept trailer|behind the scenes|featurette)\b/i;

export function pickCleanTrailerKey(videos) {
  if (!Array.isArray(videos) || videos.length === 0) return '';
  const ytVideos = videos.filter((v) => v && v.site === 'YouTube' && v.key && extractYoutubeVideoId(v.key));
  if (ytVideos.length === 0) return '';

  const cleanPool = ytVideos.filter((v) => !JUNK_VIDEO_NAME_RE.test(String(v.name || '')));
  const pool = cleanPool.length > 0 ? cleanPool : ytVideos;

  const officialNamed = pool.find((v) => v.type === 'Trailer' && v.official && /official.*trailer/i.test(String(v.name || '')));
  const official = pool.find((v) => v.type === 'Trailer' && v.official);
  const anyTrailer = pool.find((v) => v.type === 'Trailer');
  const officialTeaser = pool.find((v) => v.official && (v.type === 'Teaser' || v.type === 'Clip'));
  const teaser = pool.find((v) => v.type === 'Teaser' || v.type === 'Clip');
  const chosen = officialNamed || official || anyTrailer || officialTeaser || teaser || pool[0];
  return chosen?.key ? extractYoutubeVideoId(chosen.key) : '';
}

export async function resolveTmdbTrailerId({ title, year, tmdbId, imdbId, tmdbKey, timeoutMs = 6000 }) {
  if (!tmdbKey) return null;

  let cleanTmdbId = tmdbId ? String(tmdbId).trim() : '';
  if (!cleanTmdbId && imdbId && /^tt\d{5,12}$/.test(String(imdbId).trim())) {
    const findRes = await fetch(
      `https://api.themoviedb.org/3/find/${encodeURIComponent(String(imdbId).trim())}?api_key=${encodeURIComponent(tmdbKey)}&external_source=imdb_id`,
      { redirect: 'error', signal: AbortSignal.timeout(timeoutMs) }
    );
    if (findRes.ok) {
      const findData = await findRes.json();
      const matchedId = findData?.movie_results?.[0]?.id;
      if (matchedId) cleanTmdbId = String(matchedId);
    }
  }

  if (cleanTmdbId && /^\d{1,10}$/.test(cleanTmdbId)) {
    const res = await fetch(
      `https://api.themoviedb.org/3/movie/${encodeURIComponent(cleanTmdbId)}/videos?api_key=${encodeURIComponent(tmdbKey)}&include_video_language=${VIDEO_LANGUAGES}`,
      { redirect: 'error', signal: AbortSignal.timeout(timeoutMs) }
    );
    if (res.ok) {
      const data = await res.json();
      const key = pickCleanTrailerKey(data?.results);
      if (key) return key;
    }
  }

  const cleanTitle = title ? String(title).replace(/[^\w\s]/gi, ' ').replace(/\s+/g, ' ').trim() : '';
  if (!cleanTitle) return null;

  const cleanYear = year && /^\d{4}$/.test(String(year).trim()) ? `&year=${String(year).trim()}` : '';
  const searchRes = await fetch(
    `https://api.themoviedb.org/3/search/movie?api_key=${encodeURIComponent(tmdbKey)}&query=${encodeURIComponent(cleanTitle)}${cleanYear}`,
    { redirect: 'error', signal: AbortSignal.timeout(timeoutMs) }
  );
  if (!searchRes.ok) return null;

  const searchData = await searchRes.json();
  const firstId = searchData?.results?.[0]?.id;
  if (!firstId) return null;

  const videosRes = await fetch(
    `https://api.themoviedb.org/3/movie/${encodeURIComponent(String(firstId))}/videos?api_key=${encodeURIComponent(tmdbKey)}&include_video_language=${VIDEO_LANGUAGES}`,
    { redirect: 'error', signal: AbortSignal.timeout(timeoutMs) }
  );
  if (!videosRes.ok) return null;

  const videosData = await videosRes.json();
  return pickCleanTrailerKey(videosData?.results) || null;
}
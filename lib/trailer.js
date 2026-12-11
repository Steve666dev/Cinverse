const YT_ID_RE = /^[a-zA-Z0-9_-]{11}$/;
const VIMEO_ID_RE = /^\d{5,15}$/;
const VIDEO_LANGUAGES = 'en,hi,ta,te,ml,kn,null';

export function extractYoutubeVideoId(str) {
  if (!str || typeof str !== 'string') return '';
  const clean = str.trim();
  const match = clean.match(/(?:embed\/|v=|vi\/|youtu\.be\/|\/v\/|^|\/)([a-zA-Z0-9_-]{11})(?:[?&/#]|$)/);
  if (match && match[1]) return match[1];
  return YT_ID_RE.test(clean) ? clean : '';
}

export function extractVimeoVideoId(str) {
  if (!str || typeof str !== 'string') return '';
  const clean = str.trim();
  const match = clean.match(/(?:vimeo\.com\/(?:video\/)?|^)(\d{5,15})(?:[?&/#]|$)/);
  if (match && match[1]) return match[1];
  return VIMEO_ID_RE.test(clean) ? clean : '';
}

const JUNK_VIDEO_NAME_RE = /\b(reaction|review|breakdown|explained|fan[- ]?made|concept trailer|behind the scenes|featurette)\b/i;

function pickBestFromPool(pool) {
  if (!Array.isArray(pool) || pool.length === 0) return null;
  const cleanPool = pool.filter((v) => !JUNK_VIDEO_NAME_RE.test(String(v.name || '')));
  const candidates = cleanPool.length > 0 ? cleanPool : pool;

  const officialNamed = candidates.find((v) => v.type === 'Trailer' && v.official && /official.*trailer/i.test(String(v.name || '')));
  const official = candidates.find((v) => v.type === 'Trailer' && v.official);
  const anyTrailer = candidates.find((v) => v.type === 'Trailer');
  const officialTeaser = candidates.find((v) => v.official && (v.type === 'Teaser' || v.type === 'Clip'));
  const teaser = candidates.find((v) => v.type === 'Teaser' || v.type === 'Clip');
  return officialNamed || official || anyTrailer || officialTeaser || teaser || candidates[0] || null;
}

export function pickCleanTrailerKey(videos) {
  if (!Array.isArray(videos) || videos.length === 0) return '';
  const ytVideos = videos.filter((v) => v && v.site === 'YouTube' && v.key && extractYoutubeVideoId(v.key));
  const chosen = pickBestFromPool(ytVideos);
  return chosen?.key ? extractYoutubeVideoId(chosen.key) : '';
}

export function pickCleanVimeoKey(videos) {
  if (!Array.isArray(videos) || videos.length === 0) return '';
  const vimeoVideos = videos.filter((v) => v && v.site === 'Vimeo' && v.key && extractVimeoVideoId(v.key));
  const chosen = pickBestFromPool(vimeoVideos);
  return chosen?.key ? extractVimeoVideoId(chosen.key) : '';
}

export async function resolveTmdbTrailerSources({ title, year, tmdbId, imdbId, tmdbKey, timeoutMs = 6000 }) {
  if (!tmdbKey) return { videoId: null, vimeoId: null };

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
      const videoId = pickCleanTrailerKey(data?.results) || null;
      const vimeoId = pickCleanVimeoKey(data?.results) || null;
      if (videoId || vimeoId) return { videoId, vimeoId };
    }
  }

  const cleanTitle = title ? String(title).replace(/[^\w\s]/gi, ' ').replace(/\s+/g, ' ').trim() : '';
  if (!cleanTitle) return { videoId: null, vimeoId: null };

  const cleanYear = year && /^\d{4}$/.test(String(year).trim()) ? `&year=${String(year).trim()}` : '';
  const searchRes = await fetch(
    `https://api.themoviedb.org/3/search/movie?api_key=${encodeURIComponent(tmdbKey)}&query=${encodeURIComponent(cleanTitle)}${cleanYear}`,
    { redirect: 'error', signal: AbortSignal.timeout(timeoutMs) }
  );
  if (!searchRes.ok) return { videoId: null, vimeoId: null };

  const searchData = await searchRes.json();
  const firstId = searchData?.results?.[0]?.id;
  if (!firstId) return { videoId: null, vimeoId: null };

  const videosRes = await fetch(
    `https://api.themoviedb.org/3/movie/${encodeURIComponent(String(firstId))}/videos?api_key=${encodeURIComponent(tmdbKey)}&include_video_language=${VIDEO_LANGUAGES}`,
    { redirect: 'error', signal: AbortSignal.timeout(timeoutMs) }
  );
  if (!videosRes.ok) return { videoId: null, vimeoId: null };

  const videosData = await videosRes.json();
  return {
    videoId: pickCleanTrailerKey(videosData?.results) || null,
    vimeoId: pickCleanVimeoKey(videosData?.results) || null
  };
}

export async function resolveTmdbTrailerId(opts) {
  const sources = await resolveTmdbTrailerSources(opts);
  return sources.videoId;
}

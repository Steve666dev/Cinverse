export type TrailerPlatform = 'youtube' | 'youtube-nocookie' | 'vimeo' | 'dailymotion' | 'imdb';

const NETWORK_CACHE_TTL_MS = 5 * 60 * 1000;
const platformStatus = new Map<TrailerPlatform, { status: 'reachable' | 'blocked'; at: number }>();

function getFreshStatus(platform: TrailerPlatform): 'reachable' | 'blocked' | 'unknown' {
  const entry = platformStatus.get(platform);
  if (!entry) return 'unknown';
  if ((Date.now() - entry.at) >= NETWORK_CACHE_TTL_MS) {
    platformStatus.delete(platform);
    return 'unknown';
  }
  return entry.status;
}

export function isPlatformBlocked(platform: TrailerPlatform): boolean {
  return getFreshStatus(platform) === 'blocked';
}

export function isYouTubeNetworkBlocked(): boolean {
  return isPlatformBlocked('youtube') && isPlatformBlocked('youtube-nocookie');
}

export function markPlatformBlocked(platform: TrailerPlatform): void {
  platformStatus.set(platform, { status: 'blocked', at: Date.now() });
}

export function markPlatformReachable(platform: TrailerPlatform): void {
  platformStatus.set(platform, { status: 'reachable', at: Date.now() });
}

export function markYouTubeNetworkBlocked(): void {
  markPlatformBlocked('youtube');
  markPlatformBlocked('youtube-nocookie');
}

export function markYouTubeReachable(): void {
  markPlatformReachable('youtube');
}

export function resetTrailerNetworkStatus(): void {
  platformStatus.clear();
}

export function pickAutoTrailerPlatform({
  youtubeId,
  vimeoId,
  dailymotionId,
  videoRestricted = false,
  failedPlatforms,
}: {
  youtubeId?: string | null;
  vimeoId?: string | null;
  dailymotionId?: string | null;
  videoRestricted?: boolean;
  failedPlatforms?: ReadonlySet<TrailerPlatform>;
}): TrailerPlatform {
  const isBlockedOrFailed = (p: TrailerPlatform) =>
    isPlatformBlocked(p) || Boolean(failedPlatforms?.has(p));

  if (youtubeId && !videoRestricted) {
    if (!isBlockedOrFailed('youtube')) return 'youtube';
    if (!isBlockedOrFailed('youtube-nocookie')) return 'youtube-nocookie';
  }
  if (vimeoId && !isBlockedOrFailed('vimeo')) return 'vimeo';
  if (dailymotionId && !isBlockedOrFailed('dailymotion')) return 'dailymotion';
  return 'imdb';
}

export function isYouTubeEmbedOrigin(origin: string): boolean {
  return origin === 'https://www.youtube.com' || origin === 'https://www.youtube-nocookie.com';
}

export function buildYouTubeEmbedUrl(videoId: string, nocookie = false): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const host = nocookie ? 'https://www.youtube-nocookie.com' : 'https://www.youtube.com';
  return (
    host +
    '/embed/' +
    encodeURIComponent(videoId) +
    '?autoplay=1&playsinline=1&rel=0&modestbranding=1&enablejsapi=1' +
    (origin ? '&origin=' + encodeURIComponent(origin) : '')
  );
}

export function buildVimeoEmbedUrl(vimeoId: string): string {
  return (
    'https://player.vimeo.com/video/' +
    encodeURIComponent(vimeoId) +
    '?autoplay=1&title=0&byline=0&portrait=0&dnt=1'
  );
}

export function buildDailymotionEmbedUrl(dailymotionId: string): string {
  return 'https://geo.dailymotion.com/player.html?video=' + encodeURIComponent(dailymotionId);
}

export function buildImdbTrailerUrl(title: string, year?: string | number, imdbId?: string): string {
  const cleanImdb = (imdbId || '').trim();
  if (cleanImdb) {
    return 'https://www.imdb.com/title/' + encodeURIComponent(cleanImdb) + '/videogallery/';
  }
  const query = encodeURIComponent(`${title} ${year || ''}`.trim());
  return 'https://www.imdb.com/find/?q=' + query + '&s=tt';
}

export function parseYouTubePostMessage(rawData: unknown): 'connected' | 'error' | null {
  try {
    const data = typeof rawData === 'string' ? JSON.parse(rawData) : rawData;
    if (!data || typeof data !== 'object') return null;
    const msg = data as { event?: string; info?: { errorCode?: unknown } };
    if (
      msg.event === 'onError' ||
      (msg.event === 'infoDelivery' && typeof msg.info?.errorCode === 'number')
    ) {
      return 'error';
    }
    if (
      msg.event === 'onReady' ||
      msg.event === 'initialDelivery' ||
      msg.event === 'infoDelivery'
    ) {
      return 'connected';
    }
    return null;
  } catch {
    return null;
  }
}

export function sendYouTubeListeningHandshake(
  iframe: HTMLIFrameElement | null,
  nocookie = false
): void {
  if (!iframe?.contentWindow) return;
  try {
    iframe.contentWindow.postMessage(
      JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }),
      nocookie ? 'https://www.youtube-nocookie.com' : 'https://www.youtube.com'
    );
  } catch {
    // Ignore cross-origin handshake errors
  }
}

// Fast CSP-safe reachability probe using img-src allowed i.ytimg.com thumbnail
export function probeYouTubeReachable(videoId?: string | null, timeoutMs = 1800): Promise<boolean> {
  if (typeof window === 'undefined' || typeof Image === 'undefined') {
    return Promise.resolve(true);
  }
  const ytStatus = getFreshStatus('youtube');
  if (ytStatus === 'reachable') return Promise.resolve(true);
  if (isYouTubeNetworkBlocked()) return Promise.resolve(false);

  const probeId = (videoId || '').trim() || 'aqz-KE-bpKQ';
  const probeUrl = `https://i.ytimg.com/vi/${encodeURIComponent(probeId)}/mqdefault.jpg`;

  return new Promise((resolve) => {
    let settled = false;
    const img = new Image();
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      img.onload = null;
      img.onerror = null;
      if (!ok) {
        markYouTubeNetworkBlocked();
      }
      resolve(ok);
    };
    const timer = window.setTimeout(() => finish(false), timeoutMs);
    img.onload = () => finish((img.naturalWidth || img.width) > 0);
    img.onerror = () => finish(false);
    img.referrerPolicy = 'no-referrer';
    img.src = probeUrl;
  });
}

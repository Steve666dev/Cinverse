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
    '?autoplay=1&title=0&byline=0&portrait=0&dnt=1&api=1'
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
  const targetOrigin = nocookie ? 'https://www.youtube-nocookie.com' : 'https://www.youtube.com';
  try {
    iframe.contentWindow.postMessage(
      JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }),
      targetOrigin
    );
    iframe.contentWindow.postMessage(
      JSON.stringify({ event: 'command', func: 'addEventListener', args: ['onStateChange'] }),
      targetOrigin
    );
  } catch {
    // Ignore cross-origin handshake errors
  }
}

export function sendPlayerEndListenerHandshake(
  iframe: HTMLIFrameElement | null,
  platform: TrailerPlatform
): void {
  if (!iframe?.contentWindow) return;
  if (platform === 'youtube' || platform === 'youtube-nocookie') {
    sendYouTubeListeningHandshake(iframe, platform === 'youtube-nocookie');
    return;
  }
  if (platform === 'vimeo') {
    try {
      iframe.contentWindow.postMessage(
        JSON.stringify({ method: 'addEventListener', value: 'finish' }),
        'https://player.vimeo.com'
      );
      iframe.contentWindow.postMessage(
        JSON.stringify({ method: 'addEventListener', value: 'play' }),
        'https://player.vimeo.com'
      );
    } catch {
      // Ignore cross-origin handshake errors
    }
  }
}

export function parseTrailerEndMessage(
  origin: string,
  rawData: unknown
): 'ended' | 'playing' | null {
  try {
    if (isYouTubeEmbedOrigin(origin)) {
      const data = typeof rawData === 'string' ? JSON.parse(rawData) : rawData;
      if (!data || typeof data !== 'object') return null;
      const msg = data as {
        event?: string;
        info?: number | { playerState?: unknown };
      };
      const state =
        msg.event === 'onStateChange' && typeof msg.info === 'number'
          ? msg.info
          : msg.event === 'infoDelivery' &&
              msg.info &&
              typeof msg.info === 'object' &&
              typeof msg.info.playerState === 'number'
            ? msg.info.playerState
            : null;
      if (state === 0) return 'ended';
      if (state === 1 || state === 3) return 'playing';
      return null;
    }

    if (origin === 'https://player.vimeo.com') {
      const data = typeof rawData === 'string' ? JSON.parse(rawData) : rawData;
      if (!data || typeof data !== 'object') return null;
      const event = (data as { event?: unknown }).event;
      if (event === 'finish' || event === 'ended') return 'ended';
      if (event === 'play' || event === 'playing') return 'playing';
      return null;
    }

    if (origin === 'https://geo.dailymotion.com' || origin === 'https://www.dailymotion.com') {
      if (typeof rawData === 'string') {
        if (/(?:^|[&=])event=(?:video_end|playback_end|end)(?:&|$)/i.test(rawData)) {
          return 'ended';
        }
        if (/(?:^|[&=])event=(?:play|playing)(?:&|$)/i.test(rawData)) {
          return 'playing';
        }
        if (rawData.startsWith('{')) {
          const parsed = JSON.parse(rawData) as { event?: unknown };
          if (parsed.event === 'video_end' || parsed.event === 'playback_end' || parsed.event === 'end') {
            return 'ended';
          }
          if (parsed.event === 'play' || parsed.event === 'playing') return 'playing';
        }
        return null;
      }
      if (rawData && typeof rawData === 'object') {
        const event = (rawData as { event?: unknown }).event;
        if (event === 'video_end' || event === 'playback_end' || event === 'end') return 'ended';
        if (event === 'play' || event === 'playing') return 'playing';
      }
    }

    return null;
  } catch {
    return null;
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

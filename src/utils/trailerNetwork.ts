export type TrailerSource = 'youtube' | 'imdb';
export type TrailerAutoSwitchReason = 'network' | 'restricted' | null;

const NETWORK_CACHE_TTL_MS = 5 * 60 * 1000;
let cachedStatus: 'unknown' | 'reachable' | 'blocked' = 'unknown';
let cachedAt = 0;

function isCacheFresh(): boolean {
  return cachedStatus !== 'unknown' && (Date.now() - cachedAt) < NETWORK_CACHE_TTL_MS;
}

export function isYouTubeNetworkBlocked(): boolean {
  return isCacheFresh() && cachedStatus === 'blocked';
}

export function getPreferredTrailerSource(): TrailerSource {
  return isYouTubeNetworkBlocked() ? 'imdb' : 'youtube';
}

export function markYouTubeNetworkBlocked(): void {
  cachedStatus = 'blocked';
  cachedAt = Date.now();
}

export function markYouTubeReachable(): void {
  cachedStatus = 'reachable';
  cachedAt = Date.now();
}

export function resetYouTubeNetworkStatus(): void {
  cachedStatus = 'unknown';
  cachedAt = 0;
}

export function isYouTubeEmbedOrigin(origin: string): boolean {
  return origin === 'https://www.youtube.com' || origin === 'https://www.youtube-nocookie.com';
}

export function buildYouTubeEmbedUrl(videoId: string): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return (
    'https://www.youtube.com/embed/' +
    encodeURIComponent(videoId) +
    '?autoplay=1&playsinline=1&rel=0&modestbranding=1&enablejsapi=1' +
    (origin ? '&origin=' + encodeURIComponent(origin) : '')
  );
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

export function sendYouTubeListeningHandshake(iframe: HTMLIFrameElement | null): void {
  if (!iframe?.contentWindow) return;
  try {
    iframe.contentWindow.postMessage(
      JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }),
      'https://www.youtube.com'
    );
  } catch {
    // Ignore cross-origin handshake errors
  }
}

// CSP-safe reachability check using img-src allowed i.ytimg.com thumbnail
export function probeYouTubeReachable(videoId?: string | null, timeoutMs = 2400): Promise<boolean> {
  if (typeof window === 'undefined' || typeof Image === 'undefined') {
    return Promise.resolve(true);
  }
  if (isCacheFresh()) {
    return Promise.resolve(cachedStatus === 'reachable');
  }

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

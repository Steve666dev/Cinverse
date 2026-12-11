import { describe, it, expect, beforeEach } from 'vitest';
import {
  buildImdbTrailerUrl,
  getPreferredTrailerSource,
  isYouTubeEmbedOrigin,
  isYouTubeNetworkBlocked,
  markYouTubeNetworkBlocked,
  markYouTubeReachable,
  parseYouTubePostMessage,
  resetYouTubeNetworkStatus,
} from '../src/utils/trailerNetwork';

describe('trailerNetwork automatic YouTube -> IMDb failover', () => {
  beforeEach(() => {
    resetYouTubeNetworkStatus();
  });

  it('defaults to YouTube and switches to IMDb when network blocks YouTube', () => {
    expect(getPreferredTrailerSource()).toBe('youtube');
    expect(isYouTubeNetworkBlocked()).toBe(false);

    markYouTubeNetworkBlocked();
    expect(isYouTubeNetworkBlocked()).toBe(true);
    expect(getPreferredTrailerSource()).toBe('imdb');

    markYouTubeReachable();
    expect(isYouTubeNetworkBlocked()).toBe(false);
    expect(getPreferredTrailerSource()).toBe('youtube');
  });

  it('parses YouTube iframe API connection and restriction error events', () => {
    expect(parseYouTubePostMessage(JSON.stringify({ event: 'onReady' }))).toBe('connected');
    expect(parseYouTubePostMessage({ event: 'initialDelivery' })).toBe('connected');
    expect(parseYouTubePostMessage(JSON.stringify({ event: 'onError', info: 150 }))).toBe('error');
    expect(parseYouTubePostMessage({ event: 'infoDelivery', info: { errorCode: 101 } })).toBe('error');
    expect(parseYouTubePostMessage('not-json')).toBeNull();
  });

  it('validates YouTube embed origins and builds IMDb trailer URLs', () => {
    expect(isYouTubeEmbedOrigin('https://www.youtube.com')).toBe(true);
    expect(isYouTubeEmbedOrigin('https://www.youtube-nocookie.com')).toBe(true);
    expect(isYouTubeEmbedOrigin('https://example.com')).toBe(false);

    expect(buildImdbTrailerUrl('Sample Film', 2026, 'tt0000001')).toBe(
      'https://www.imdb.com/title/tt0000001/videogallery/'
    );
    expect(buildImdbTrailerUrl('Sample Film', 2026)).toBe(
      'https://www.imdb.com/find/?q=Sample%20Film%202026&s=tt'
    );
  });
});

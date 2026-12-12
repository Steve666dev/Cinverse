import { describe, it, expect, beforeEach } from 'vitest';
import {
  buildDailymotionEmbedUrl,
  buildImdbTrailerUrl,
  buildVimeoEmbedUrl,
  buildYouTubeEmbedUrl,
  isYouTubeEmbedOrigin,
  isYouTubeNetworkBlocked,
  markPlatformBlocked,
  markYouTubeNetworkBlocked,
  markYouTubeReachable,
  parseTrailerEndMessage,
  parseYouTubePostMessage,
  pickAutoTrailerPlatform,
  resetTrailerNetworkStatus,
} from '../src/utils/trailerNetwork';
import { pickCleanVimeoKey } from '../lib/trailer.js';

describe('trailerNetwork automatic multi-platform selection', () => {
  beforeEach(() => {
    resetTrailerNetworkStatus();
  });

  it('automatically cascades YouTube -> YouTube-nocookie -> Vimeo -> Dailymotion -> IMDb without user choice', () => {
    const sources = { youtubeId: 'dQw4w9WgXcQ', vimeoId: '123456789', dailymotionId: 'x8abcde' };

    expect(pickAutoTrailerPlatform(sources)).toBe('youtube');

    markPlatformBlocked('youtube');
    expect(pickAutoTrailerPlatform(sources)).toBe('youtube-nocookie');

    markPlatformBlocked('youtube-nocookie');
    expect(isYouTubeNetworkBlocked()).toBe(true);
    expect(pickAutoTrailerPlatform(sources)).toBe('vimeo');

    markPlatformBlocked('vimeo');
    expect(pickAutoTrailerPlatform(sources)).toBe('dailymotion');

    markPlatformBlocked('dailymotion');
    expect(pickAutoTrailerPlatform(sources)).toBe('imdb');
  });

  it('skips directly to Dailymotion/Vimeo when private network blocks YouTube', () => {
    markYouTubeNetworkBlocked();
    expect(pickAutoTrailerPlatform({ youtubeId: 'dQw4w9WgXcQ', dailymotionId: 'x9hffw2' })).toBe('dailymotion');
    expect(pickAutoTrailerPlatform({ youtubeId: 'dQw4w9WgXcQ', vimeoId: '987654321', dailymotionId: 'x9hffw2' })).toBe('vimeo');

    markYouTubeReachable();
    expect(pickAutoTrailerPlatform({ youtubeId: 'dQw4w9WgXcQ', dailymotionId: 'x9hffw2' })).toBe('youtube');
  });

  it('parses YouTube iframe API connection/error events and builds embed URLs', () => {
    expect(parseYouTubePostMessage(JSON.stringify({ event: 'onReady' }))).toBe('connected');
    expect(parseYouTubePostMessage({ event: 'infoDelivery', info: { errorCode: 150 } })).toBe('error');
    expect(isYouTubeEmbedOrigin('https://www.youtube.com')).toBe(true);
    expect(isYouTubeEmbedOrigin('https://www.youtube-nocookie.com')).toBe(true);
    expect(isYouTubeEmbedOrigin('https://example.com')).toBe(false);

    expect(buildYouTubeEmbedUrl('dQw4w9WgXcQ', true)).toContain('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ');
    expect(buildVimeoEmbedUrl('123456789')).toContain('https://player.vimeo.com/video/123456789');
    expect(buildDailymotionEmbedUrl('x9hffw2')).toBe('https://geo.dailymotion.com/player.html?video=x9hffw2');
    expect(buildImdbTrailerUrl('Sample Film', 2026, 'tt0000001')).toBe('https://www.imdb.com/title/tt0000001/videogallery/');
  });

  it('extracts official Vimeo trailer keys from TMDB video lists', () => {
    const key = pickCleanVimeoKey([
      { site: 'YouTube', type: 'Trailer', official: true, key: 'dQw4w9WgXcQ', name: 'Official Trailer' },
      { site: 'Vimeo', type: 'Teaser', official: false, key: '111222333', name: 'Teaser' },
      { site: 'Vimeo', type: 'Trailer', official: true, key: '987654321', name: 'Official Trailer' },
    ]);
    expect(key).toBe('987654321');
  });

  it('detects trailer completion and replay events across YouTube, Vimeo, and Dailymotion', () => {
    expect(parseTrailerEndMessage('https://www.youtube.com', JSON.stringify({ event: 'onStateChange', info: 0 }))).toBe('ended');
    expect(parseTrailerEndMessage('https://www.youtube-nocookie.com', { event: 'infoDelivery', info: { playerState: 0 } })).toBe('ended');
    expect(parseTrailerEndMessage('https://www.youtube.com', { event: 'infoDelivery', info: { playerState: 1 } })).toBe('playing');
    expect(parseTrailerEndMessage('https://player.vimeo.com', JSON.stringify({ event: 'finish' }))).toBe('ended');
    expect(parseTrailerEndMessage('https://player.vimeo.com', JSON.stringify({ event: 'play' }))).toBe('playing');
    expect(parseTrailerEndMessage('https://geo.dailymotion.com', 'event=video_end&time=62')).toBe('ended');
    expect(parseTrailerEndMessage('https://geo.dailymotion.com', { event: 'playing' })).toBe('playing');
    expect(parseTrailerEndMessage('https://example.com', { event: 'onStateChange', info: 0 })).toBeNull();
  });
});

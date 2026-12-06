import { describe, expect, it } from 'vitest';
import { highResolutionArtworkUrl, safeArtworkUrl, YOUTUBE_ARTWORK_HOSTS } from './artwork';
import config from '../../../src-tauri/tauri.conf.json';

describe('artwork URL boundary', () => {
  it('requests large player covers from recognized square Google resize URLs only', () => {
    expect(highResolutionArtworkUrl('https://lh3.googleusercontent.com/cover=w60-h60-l90-rj'))
      .toBe('https://lh3.googleusercontent.com/cover=w1200-h1200-l90-rj');
    for (const url of [
      'https://yt3.googleusercontent.com/cover=w1400-h1400-l90-rj',
      'https://lh3.googleusercontent.com/cover=w120-h80-l90-rj',
      'https://lh3.googleusercontent.com/cover=w60-h60?signature=keep',
      'https://i.ytimg.com/vi/track/hqdefault.jpg',
      'https://yt3.googleusercontent.com/unknown-cover',
    ]) expect(highResolutionArtworkUrl(url)).toBe(url);
    expect(highResolutionArtworkUrl('https://evil.test/cover=w60-h60')).toBeNull();
    expect(highResolutionArtworkUrl('https://user:pw@lh3.googleusercontent.com/cover=w60-h60')).toBeNull();
  });
  it('allows only exact HTTPS thumbnail hosts', () => {
    for (const host of YOUTUBE_ARTWORK_HOSTS) expect(safeArtworkUrl(`https://${host}/cover.jpg`)).toBe(`https://${host}/cover.jpg`);
    for (const value of [null, '', 'javascript:alert(1)', 'file:///music/cover.jpg',
      'http://i.ytimg.com/a', 'https://i.ytimg.com.evil.test/a', 'https://user:pw@i.ytimg.com/a',
      'https://i.ytimg.com:8443/a', 'https://localhost/a', 'https://i.ytimg.com/a b',
      `https://i.ytimg.com/${'a'.repeat(4096)}`]) expect(safeArtworkUrl(value)).toBeNull();
  });

  it('keeps dev and production image CSPs aligned without allowing arbitrary HTTPS', () => {
    for (const policy of [config.app.security.csp, config.app.security.devCsp]) {
      const images = policy.split(';').find((entry: string) => entry.trim().startsWith('img-src'));
      for (const host of YOUTUBE_ARTWORK_HOSTS) expect(images).toContain(`https://${host}`);
      expect(images?.split(/\s+/)).not.toContain('https:');
      expect(images).not.toContain('*');
    }
  });
});

it('requests a large channel avatar instead of the 88px thumbnail', () => {
  expect(highResolutionArtworkUrl('https://yt3.googleusercontent.com/abc=s88-c-k-c0x00ffffff-no-rj'))
    .toBe('https://yt3.googleusercontent.com/abc=s1200-c-k-c0x00ffffff-no-rj');
  expect(highResolutionArtworkUrl('https://yt3.googleusercontent.com/abc=s1200')).toBe('https://yt3.googleusercontent.com/abc=s1200');
});

import { describe, expect, it } from 'vitest';
import { safeArtworkUrl, YOUTUBE_ARTWORK_HOSTS } from './artwork';
import config from '../../../src-tauri/tauri.conf.json';

describe('artwork URL boundary', () => {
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

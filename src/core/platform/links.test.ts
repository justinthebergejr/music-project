import { expect, it } from 'vitest';
import { musicUrl } from './links';

it('builds Music links only from well-formed IDs', () => {
  expect(musicUrl({ id: 'abcdefghijk', kind: 'song' })).toBe('https://music.youtube.com/watch?v=abcdefghijk');
  expect(musicUrl({ id: 'VLPL123', kind: 'playlist' })).toBe('https://music.youtube.com/playlist?list=PL123');
  expect(musicUrl({ id: 'MPREb_x', kind: 'album' })).toBe('https://music.youtube.com/browse/MPREb_x');
  expect(musicUrl({ id: 'UCabc', kind: 'artist' })).toBe('https://music.youtube.com/channel/UCabc');
  expect(musicUrl({ id: 'a/../b', kind: 'album' })).toBeNull();
  expect(musicUrl({ id: 'short', kind: 'song' })).toBeNull();
});

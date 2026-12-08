// @vitest-environment jsdom
import { beforeEach, expect, it } from 'vitest';
import type { MusicItem } from '../../core/music/types';

const item = (id: string, kind: MusicItem['kind']): MusicItem => ({
  id, kind, title: id, artist: 'Artist', album: null, durationSec: 0, artUrl: null, available: true,
});

beforeEach(async () => {
  localStorage.clear();
  (await import('./recent')).clearRecentlyPlayed();
});

it('keeps the newest first, once each, and survives a reload of the store', async () => {
  const { recordPlay } = await import('./recent');
  recordPlay(item('album1', 'album'));
  recordPlay(item('song1', 'song'));
  recordPlay(item('album1', 'album'));
  const stored = JSON.parse(localStorage.getItem('malice.recentlyPlayed') ?? '[]') as MusicItem[];
  expect(stored.map((entry) => `${entry.kind}:${entry.id}`)).toEqual(['album:album1', 'song:song1']);
});

it('ignores malformed entries', async () => {
  const { recordPlay } = await import('./recent');
  recordPlay({ id: '', kind: 'song' } as MusicItem);
  expect(localStorage.getItem('malice.recentlyPlayed')).toBeNull();
});

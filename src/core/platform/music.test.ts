import { beforeEach, expect, it, vi } from 'vitest';
import { musicTrack } from '../music/types';

const mocks = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: mocks.invoke }));
import { browseMusic, searchMusic } from './music';

const song = {
  id: 'abcdefghijk', kind: 'song', title: 'Track', artist: 'Artist', album: 'Album',
  durationSec: 205, artUrl: 'https://evil.test/tracker', available: true,
};
beforeEach(() => mocks.invoke.mockReset());

it('uses narrow commands, sanitizes art, and passes metadata to the existing player', async () => {
  mocks.invoke.mockResolvedValue({ items: [song], continuation: 'cursor' });
  const result = await searchMusic('Track', 'songs');
  expect(mocks.invoke).toHaveBeenCalledWith('music_search', { query: 'Track', kind: 'songs', continuation: null });
  expect(result.items[0].artUrl).toBeNull();
  expect(musicTrack(result.items[0])).toMatchObject({
    id: 'yt:abcdefghijk', source: 'youtube', title: 'Track', durationSec: 205, filePath: null,
  });
  await browseMusic('PL123', 'playlist', result.continuation);
  expect(mocks.invoke).toHaveBeenLastCalledWith('music_collection', { id: 'PL123', kind: 'playlist', continuation: 'cursor' });
});

it.each([
  null, {}, { items: [], continuation: 123 }, { items: Array(201).fill(song), continuation: null },
  { items: [{ ...song, id: 'https://evil.test' }], continuation: null },
  { items: [{ ...song, durationSec: -1 }], continuation: null },
  { items: [{ ...song, durationSec: Infinity }], continuation: null },
])('rejects malformed native data (%j)', async (value) => {
  mocks.invoke.mockResolvedValue(value);
  await expect(searchMusic('Track', 'songs')).rejects.toThrow();
});

it('will not turn collections or unavailable entries into playable tracks', async () => {
  mocks.invoke.mockResolvedValue({ items: [{ ...song, available: false }], continuation: null });
  const page = await searchMusic('Track', 'songs');
  expect(() => musicTrack(page.items[0])).toThrow('Track unavailable');
  expect(() => musicTrack({ ...page.items[0], kind: 'album', available: true })).toThrow();
});

it('retains unavailable deleted rows without inventing a video ID', async () => {
  mocks.invoke.mockResolvedValue({ items: [{ ...song, id: '', available: false }], continuation: null });
  const page = await browseMusic('PL123', 'playlist');
  expect(page.items[0].id).toBe('');
  expect(() => musicTrack(page.items[0])).toThrow();
});

it('keeps known native statuses but never surfaces arbitrary rejection text', async () => {
  mocks.invoke.mockRejectedValueOnce('Music request busy');
  await expect(searchMusic('Track', 'songs')).rejects.toThrow('Music request busy');
  mocks.invoke.mockRejectedValueOnce('raw provider body or credentials');
  await expect(searchMusic('Track', 'songs')).rejects.toThrow('Music unavailable');
});

import { beforeEach, expect, it, vi } from 'vitest';
import { musicTrack } from '../music/types';

const mocks = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: mocks.invoke, isTauri: () => true }));
import { artistMusic, browseMusic, homeMusic, searchMusic } from './music';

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
  mocks.invoke.mockResolvedValueOnce({
    items: [{ id: 'UCdaftpunk', kind: 'artist', title: 'Daft Punk', artist: '11M subscribers', album: null, durationSec: 0, artUrl: null, detail: '11M subscribers', available: true }],
    continuation: null,
  });
  const artists = await searchMusic('Daft Punk', 'artists');
  expect(mocks.invoke).toHaveBeenLastCalledWith('music_search', { query: 'Daft Punk', kind: 'artists', continuation: null });
  expect(artists.items[0]).toMatchObject({ id: 'UCdaftpunk', kind: 'artist', title: 'Daft Punk', detail: '11M subscribers' });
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

it('runs native Music requests one at a time', async () => {
  const order: string[] = [];
  let release!: () => void;
  mocks.invoke.mockImplementationOnce(() => new Promise((resolve) => {
    order.push('first start');
    release = () => { order.push('first end'); resolve({ items: [], continuation: null }); };
  }));
  mocks.invoke.mockImplementationOnce(async () => { order.push('second start'); return { items: [], continuation: null }; });
  const first = searchMusic('a', 'songs');
  const second = searchMusic('b', 'songs');
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(order).toEqual(['first start']);
  release();
  await Promise.all([first, second]);
  expect(order).toEqual(['first start', 'first end', 'second start']);
});

it('validates artist pages and their items', async () => {
  await expect(artistMusic('../x')).rejects.toThrow('Invalid Music artist');
  expect(mocks.invoke).not.toHaveBeenCalled();
  const artist = {
    id: 'UCabc', name: 'Band', description: 'Bio', subscribers: '1.2M', artUrl: 'https://evil.test/x.jpg',
    songsPlaylist: 'OLAK5uy_x', songs: [{ ...song, detail: '289M' }],
    albums: [{ ...song, id: 'MPREb_1', kind: 'album', detail: '2024' }], singles: [],
  };
  mocks.invoke.mockResolvedValueOnce(artist);
  const page = await artistMusic('UCabc');
  expect(mocks.invoke).toHaveBeenCalledWith('music_artist', { id: 'UCabc' });
  expect(page.artUrl).toBeNull();
  expect(page.songs[0].detail).toBe('289M');
  expect(page.albums[0].detail).toBe('2024');
  mocks.invoke.mockResolvedValueOnce({ ...artist, albums: [song] });
  await expect(artistMusic('UCabc')).rejects.toThrow('Invalid Music item');
});

it('keeps valid artist and album links and drops malformed ones', async () => {
  mocks.invoke.mockResolvedValueOnce({ items: [{ ...song, albumId: 'MPREb_x', artists: [
    { name: 'A', id: 'UCa' }, { name: 'B', id: 'https://evil.test' }, null, { name: 'C' },
  ] }, { ...song, albumId: '../x' }], continuation: null });
  const page = await searchMusic('Track', 'songs');
  expect(page.items[0].artists).toEqual([{ name: 'A', id: 'UCa' }]);
  expect(page.items[0].albumId).toBe('MPREb_x');
  expect(page.items[1].albumId).toBeNull();
  expect(musicTrack(page.items[0])).toMatchObject({ artists: [{ name: 'A', id: 'UCa' }], albumId: 'MPREb_x' });
});

it('reads home shelves and chips, dropping malformed chips', async () => {
  mocks.invoke.mockResolvedValueOnce({
    chips: [{ title: 'Relax', params: 'ggMPOg1' }, { title: 'Bad', params: 'has space' }, null],
    shelves: [{ title: 'Song mixes', strapline: null, layout: 'list', items: [song] },
      { title: 'Albums for you', strapline: 'For you', layout: 'weird', items: [] }],
    continuation: 'more',
  });
  const home = await homeMusic('ggMPOg1');
  expect(mocks.invoke).toHaveBeenCalledWith('music_home', { params: 'ggMPOg1', continuation: null });
  expect(home.chips).toEqual([{ title: 'Relax', params: 'ggMPOg1' }]);
  expect(home.shelves.map((s) => s.layout)).toEqual(['list', 'cards']);
  expect(home.shelves[0].items[0].artUrl).toBeNull();
  expect(home.continuation).toBe('more');
  mocks.invoke.mockResolvedValueOnce({ chips: [], shelves: 'nope', continuation: null });
  await expect(homeMusic()).rejects.toThrow('Invalid Music response');
});

it('accepts only video IDs and local media-server URLs for music videos', async () => {
  const { musicVideoFor, videoStream } = await import('./music');
  mocks.invoke.mockResolvedValueOnce('YXwYJyrKK5A');
  expect(await musicVideoFor('noiy7ajORtA', 'What You Know', 'Two Door Cinema Club')).toBe('YXwYJyrKK5A');
  mocks.invoke.mockResolvedValueOnce('https://evil.test');
  expect(await musicVideoFor('noiy7ajORtA', 'T', 'A')).toBeNull();
  mocks.invoke.mockResolvedValueOnce('http://127.0.0.1:4000/m/abc');
  expect(await videoStream('YXwYJyrKK5A')).toBe('http://127.0.0.1:4000/m/abc');
  mocks.invoke.mockResolvedValueOnce('https://rr1.googlevideo.com/x');
  await expect(videoStream('YXwYJyrKK5A')).rejects.toThrow('Video unavailable');
});

it('reads a playlist header and row IDs, and drops misaligned row IDs', async () => {
  mocks.invoke.mockResolvedValueOnce({
    items: [{ ...song, artUrl: null }], continuation: null,
    header: { title: 'Road trip', description: 'Long drives', privacy: 'UNLISTED', owned: true },
    setVideoIds: ['56B44F6D10557CC6'],
  });
  const page = await browseMusic('PLabc', 'playlist');
  expect(page.header).toEqual({ title: 'Road trip', description: 'Long drives', privacy: 'UNLISTED', owned: true });
  expect(page.setVideoIds).toEqual(['56B44F6D10557CC6']);
  mocks.invoke.mockResolvedValueOnce({
    items: [{ ...song, artUrl: null }], continuation: null, header: { owned: 'yes', privacy: 'SECRET' }, setVideoIds: ['a', 'b'],
  });
  const odd = await browseMusic('PLabc', 'playlist');
  expect(odd.header).toEqual({ title: null, description: null, privacy: null, owned: false });
  expect(odd.setVideoIds).toBeNull();
});

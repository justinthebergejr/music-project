// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { MusicItem, MusicPage } from '../../core/music/types';
import { useMusicBrowser } from './useMusicBrowser';

const mocks = vi.hoisted(() => ({ search: vi.fn(), browse: vi.fn(), library: vi.fn() }));
vi.mock('../../core/platform/music', () => ({
  searchMusic: mocks.search, browseMusic: mocks.browse, libraryMusic: mocks.library,
}));
let hook: ReturnType<typeof useMusicBrowser>;
let connected = false;
function Harness() { hook = useMusicBrowser(connected); return null; }
const container = document.createElement('div');
let root: ReturnType<typeof createRoot>;
const item: MusicItem = { id: 'abcdefghijk', kind: 'song', title: 'Song', artist: 'Artist',
  album: null, durationSec: 100, artUrl: null, available: true };
const album: MusicItem = { ...item, id: 'MPREb_album', kind: 'album' };
const playlist: MusicItem = { ...item, id: 'PL_playlist', kind: 'playlist' };
const page: MusicPage = { items: [item], continuation: 'next' };
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (value: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}
beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  mocks.search.mockReset(); mocks.browse.mockReset(); mocks.library.mockReset(); connected = false;
  root = createRoot(container);
  await act(async () => root.render(<Harness />));
  await act(async () => hook.setQuery('Song'));
});
afterEach(async () => { await act(async () => root.unmount()); vi.unstubAllGlobals(); });

it('ignores a cancelled response and does not overwrite a newer search', async () => {
  const old = deferred<MusicPage>();
  mocks.search.mockReturnValueOnce(old.promise).mockResolvedValueOnce(page);
  await act(async () => hook.search());
  await act(async () => { hook.cancel(); hook.setQuery('New'); });
  await act(async () => hook.search());
  await act(async () => old.resolve({ items: [], continuation: null }));
  expect(hook.result?.source === 'search' && hook.result.query).toBe('New');
  expect(hook.page).toEqual(page);
  expect(hook.busy).toBe(false);
});

it('keeps collection occurrences and restores search results on Back', async () => {
  mocks.search.mockResolvedValue({ items: [playlist], continuation: null });
  mocks.browse.mockResolvedValueOnce(page).mockResolvedValueOnce({ ...page, continuation: null });
  await act(async () => hook.search());
  await act(async () => hook.open(playlist));
  await act(async () => hook.loadMore());
  expect(hook.page?.items).toEqual([item, item]);
  expect(mocks.browse).toHaveBeenLastCalledWith(playlist.id, 'playlist', 'next');
  await act(async () => hook.back());
  expect(hook.page?.items).toEqual([playlist]);
});

it('does not publish a failed collection request after returning to search', async () => {
  mocks.search.mockResolvedValue(page);
  const pending = deferred<MusicPage>();
  mocks.browse.mockReturnValue(pending.promise);
  await act(async () => hook.search());
  await act(async () => hook.open(album));
  await act(async () => hook.back());
  await act(async () => pending.reject(new Error('Old failure')));
  expect(hook.error).toBeNull();
  expect(hook.page).toEqual(page);
});

it('retains loaded rows when pagination fails and allows retry', async () => {
  mocks.search.mockResolvedValueOnce(page).mockRejectedValueOnce(new Error('Music unavailable')).mockResolvedValueOnce({ ...page, continuation: null });
  await act(async () => hook.search());
  await act(async () => hook.loadMore());
  expect(hook.page).toEqual(page);
  expect(hook.error).toBe('Music unavailable');
  await act(async () => hook.retry());
  expect(hook.page?.items).toHaveLength(2);
  expect(hook.error).toBeNull();
});

it('loads library pages, opens artists as song searches and clears library on sign-out', async () => {
  connected = true;
  await act(async () => root.render(<Harness />));
  const artist: MusicItem = { ...item, id: 'UCartist', kind: 'artist', title: 'AJR', artist: '1M subscribers' };
  mocks.library.mockResolvedValueOnce({ items: [artist], continuation: 'more' })
    .mockResolvedValueOnce({ items: [{ ...artist, id: 'UCother' }], continuation: null });
  await act(async () => hook.library('artists'));
  expect(mocks.library).toHaveBeenCalledWith('artists');
  expect(hook.libraryKind).toBe('artists');
  await act(async () => hook.loadMore());
  expect(mocks.library).toHaveBeenLastCalledWith('artists', 'more');
  expect(hook.page?.items.map((entry) => entry.id)).toEqual(['UCartist', 'UCother']);

  mocks.search.mockResolvedValueOnce(page);
  await act(async () => hook.open(artist));
  expect(mocks.search).toHaveBeenCalledWith('AJR', 'songs');
  expect(hook.libraryKind).toBeNull();

  mocks.library.mockResolvedValueOnce({ items: [artist], continuation: null });
  await act(async () => hook.library('playlists'));
  connected = false;
  await act(async () => root.render(<Harness />));
  expect(hook.result).toBeNull();
});

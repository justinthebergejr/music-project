import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: mocks.invoke, isTauri: () => true }));
import {
  addToPlaylist, createPlaylist, editPlaylist, followArtist, rateSong, removeFromPlaylist, songRating,
} from './accountActions';

beforeEach(() => mocks.invoke.mockReset());

it('sends plain video IDs and narrow commands', async () => {
  mocks.invoke.mockResolvedValue(undefined);
  await rateSong('yt:dQw4w9WgXcQ', 'like');
  expect(mocks.invoke).toHaveBeenCalledWith('music_rate', { videoId: 'dQw4w9WgXcQ', rating: 'like' });
  mocks.invoke.mockResolvedValueOnce('like');
  expect(await songRating('dQw4w9WgXcQ')).toBe('like');
  mocks.invoke.mockResolvedValueOnce('surprise');
  expect(await songRating('dQw4w9WgXcQ')).toBe('none');
  await followArtist('UCabc', true);
  expect(mocks.invoke).toHaveBeenLastCalledWith('music_follow', { channelId: 'UCabc', follow: true });
});

it('refuses bad IDs before calling Rust', async () => {
  await expect(rateSong('../../etc', 'like')).rejects.toThrow('Invalid Music item');
  await expect(followArtist('channel', true)).rejects.toThrow('Invalid Music artist');
  await expect(editPlaylist('LM', { title: 'x' })).rejects.toThrow('Invalid playlist');
  await expect(removeFromPlaylist('PLabc', 'dQw4w9WgXcQ', 'bad id!')).rejects.toThrow('Invalid Music item');
  expect(mocks.invoke).not.toHaveBeenCalled();
});

it('trims playlist details and returns the new ID', async () => {
  mocks.invoke.mockResolvedValueOnce('PLnew123');
  const id = await createPlaylist('  Road trip ', ' long drives ', 'PRIVATE', ['yt:dQw4w9WgXcQ']);
  expect(id).toBe('PLnew123');
  expect(mocks.invoke).toHaveBeenCalledWith('playlist_create', {
    title: 'Road trip', description: 'long drives', privacy: 'PRIVATE', videoIds: ['dQw4w9WgXcQ'],
  });
  mocks.invoke.mockResolvedValueOnce(1);
  expect(await addToPlaylist('VLPLnew123', ['dQw4w9WgXcQ'])).toBe(1);
});

it('never passes raw native errors through', async () => {
  mocks.invoke.mockRejectedValueOnce('ureq: https://music.youtube.com/... cookie=SECRET');
  await expect(rateSong('dQw4w9WgXcQ', 'like')).rejects.toThrow('Music unavailable');
  mocks.invoke.mockRejectedValueOnce('Sign-in expired');
  await expect(rateSong('dQw4w9WgXcQ', 'like')).rejects.toThrow('Sign-in expired');
});

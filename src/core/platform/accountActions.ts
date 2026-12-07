import { invoke } from '@tauri-apps/api/core';

/** Signed-in YouTube Music actions. The session stays in Rust; IDs are checked on both sides. */

export type Rating = 'like' | 'dislike' | 'none';
export type Privacy = 'PUBLIC' | 'UNLISTED' | 'PRIVATE';
export interface PlaylistEdit { title?: string; description?: string; privacy?: Privacy }

export const MAX_PLAYLIST_TITLE = 150;
export const MAX_PLAYLIST_DESCRIPTION = 5000;

const VIDEO = /^[\w-]{11}$/u;
const CHANNEL = /^UC[\w-]{1,62}$/u;
const PLAYLIST = /^(?:VL)?[\w-]{2,160}$/u;
const SET_ID = /^[\w-]{1,64}$/u;

const SAFE = new Set([
  'Not connected', 'Sign-in expired', 'Music rate limited', 'Music access unavailable', 'Music unavailable',
  'Invalid Music item', 'Invalid Music artist', 'Invalid playlist', 'Playlist needs a name', 'Invalid playlist name',
  'Invalid description', 'Playlist not created', 'Playlist not updated',
]);

async function call<T>(command: string, args: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(command, args);
  } catch (error) {
    const message = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
    throw new Error(SAFE.has(message) ? message : 'Music unavailable');
  }
}

function videoId(id: string): string {
  const raw = id.startsWith('yt:') ? id.slice(3) : id;
  if (!VIDEO.test(raw)) throw new Error('Invalid Music item');
  return raw;
}

function playlistId(id: string): string {
  if (!PLAYLIST.test(id) || id === 'LM' || id === 'VLLM') throw new Error('Invalid playlist');
  return id;
}

export async function rateSong(id: string, rating: Rating): Promise<void> {
  return call('music_rate', { videoId: videoId(id), rating });
}

export async function songRating(id: string): Promise<Rating> {
  const value = await call<unknown>('music_rating', { videoId: videoId(id) });
  return value === 'like' || value === 'dislike' ? value : 'none';
}

export async function followArtist(channelId: string, follow: boolean): Promise<void> {
  if (!CHANNEL.test(channelId)) throw new Error('Invalid Music artist');
  return call('music_follow', { channelId, follow });
}

export async function createPlaylist(title: string, description: string, privacy: Privacy, songs: string[] = []): Promise<string> {
  const id = await call<unknown>('playlist_create', {
    title: title.trim().slice(0, MAX_PLAYLIST_TITLE), description: description.trim().slice(0, MAX_PLAYLIST_DESCRIPTION),
    privacy, videoIds: songs.map(videoId),
  });
  if (typeof id !== 'string' || !PLAYLIST.test(id)) throw new Error('Playlist not created');
  return id;
}

export async function editPlaylist(id: string, edit: PlaylistEdit): Promise<void> {
  return call('playlist_edit', { id: playlistId(id), edit });
}

export async function addToPlaylist(id: string, songs: string[]): Promise<number> {
  const added = await call<unknown>('playlist_add', { id: playlistId(id), videoIds: songs.map(videoId) });
  return typeof added === 'number' && Number.isInteger(added) && added >= 0 ? added : songs.length;
}

export async function removeFromPlaylist(id: string, song: string, setVideoId: string): Promise<void> {
  if (!SET_ID.test(setVideoId)) throw new Error('Invalid Music item');
  return call('playlist_remove', { id: playlistId(id), videoId: videoId(song), setVideoId });
}

export async function deletePlaylist(id: string): Promise<void> {
  return call('playlist_delete', { id: playlistId(id) });
}

/** Save someone's playlist to the library, or remove it. */
export async function savePlaylist(id: string, saved: boolean): Promise<void> {
  return call('playlist_save', { id: playlistId(id), saved });
}

/** Whether a Musixmatch token is saved. The token never comes back to the webview. */
export async function musixmatchTokenSaved(): Promise<boolean> {
  try { return (await invoke<unknown>('lyrics_token_status')) === true; } catch { return false; }
}

export async function saveMusixmatchToken(token: string | null): Promise<boolean> {
  try {
    return (await invoke<unknown>('lyrics_token_set', { token })) === true;
  } catch (error) {
    throw new Error(typeof error === 'string' && error.length < 80 ? error : 'Could not save the token');
  }
}

import { invoke } from '@tauri-apps/api/core';
import { safeArtworkUrl } from '../library/artwork';
import type { CollectionKind, LibraryKind, MusicItem, MusicPage, SearchKind } from '../music/types';

export async function searchMusic(query: string, kind: SearchKind, continuation: string | null = null): Promise<MusicPage> {
  return musicInvoke('music_search', { query, kind, continuation });
}

export async function browseMusic(id: string, kind: CollectionKind, continuation: string | null = null): Promise<MusicPage> {
  return musicInvoke('music_collection', { id, kind, continuation });
}

/** The signed-in account's library. Session cookies stay in Rust. */
export async function libraryMusic(kind: LibraryKind, continuation: string | null = null): Promise<MusicPage> {
  return musicInvoke('music_library', { kind, continuation });
}

const SAFE_ERRORS = new Set([
  'Sign-in expired', 'Library unavailable', 'Not connected',
  'Music request busy', 'Music rate limited', 'Music access unavailable', 'Music unavailable',
  'Music response changed', 'Invalid Music response', 'Music response too large',
  'Music page too large', 'Invalid Music item', 'Music read failed', 'Music task failed',
  'Search must be 1–200 bytes', 'Invalid Music continuation', 'Invalid Music collection',
  'Music album has no ID', 'Music album has no title',
]);
async function musicInvoke(command: 'music_search' | 'music_collection' | 'music_library', args: Record<string, unknown>): Promise<MusicPage> {
  try {
    return parsePage(await invoke(command, args));
  } catch (error) {
    const message = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
    throw new Error(SAFE_ERRORS.has(message) ? message : 'Music unavailable');
  }
}

function parsePage(raw: unknown): MusicPage {
  if (!raw || typeof raw !== 'object' || !('items' in raw) || !Array.isArray(raw.items)
    || raw.items.length > 200 || !('continuation' in raw)
    || (raw.continuation !== null && (typeof raw.continuation !== 'string' || !raw.continuation.length || raw.continuation.length > 8192))) {
    throw new Error('Invalid Music response');
  }
  const items = raw.items.map((value: unknown): MusicItem => {
    if (!value || typeof value !== 'object') throw new Error('Invalid Music item');
    const item = value as Record<string, unknown>;
    if (typeof item.id !== 'string' || (!(item.kind === 'song' && item.available === false && item.id === '') && !/^[\w-]{1,160}$/u.test(item.id))
      || !['song', 'album', 'playlist', 'artist'].includes(String(item.kind))
      || (item.kind === 'artist' && !/^UC[\w-]{1,62}$/u.test(item.id))
      || (item.kind === 'song' && item.available && item.id.length !== 11)
      || typeof item.title !== 'string' || typeof item.artist !== 'string'
      || typeof item.available !== 'boolean' || typeof item.durationSec !== 'number'
      || !Number.isFinite(item.durationSec) || item.durationSec < 0
      || (item.album !== null && typeof item.album !== 'string')) {
      throw new Error('Invalid Music item');
    }
    return {
      id: item.id, kind: item.kind as MusicItem['kind'], title: item.title, artist: item.artist,
      album: item.album, durationSec: item.durationSec, artUrl: safeArtworkUrl(item.artUrl),
      available: item.available,
    };
  });
  return { items, continuation: raw.continuation };
}

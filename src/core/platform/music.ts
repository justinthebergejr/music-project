import { invoke } from '@tauri-apps/api/core';
import { safeArtworkUrl } from '../library/artwork';
import type { ArtistLink } from '../library/types';
import type {
  CollectionKind, HomeShelf, LibraryKind, MusicArtist, MusicHome, MusicItem, MusicPage, PlaylistHeader, SearchKind,
} from '../music/types';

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

/** An artist page: header, popular songs, and releases. */
export async function artistMusic(id: string): Promise<MusicArtist> {
  if (!/^UC[\w-]{1,62}$/u.test(id)) throw new Error('Invalid Music artist');
  const raw = await guarded(() => invoke('music_artist', { id }));
  return parseArtist(raw);
}

/** The music video for a track (its own ID, a counterpart, or an official match), or null. */
export async function musicVideoFor(videoId: string, title: string, artist: string): Promise<string | null> {
  if (!/^[\w-]{11}$/u.test(videoId)) return null;
  const raw = await guarded(() => invoke('music_video_for', { videoId, title: title.slice(0, 150), artist: artist.slice(0, 100) }));
  return typeof raw === 'string' && /^[\w-]{11}$/u.test(raw) ? raw : null;
}

/** A local media-server URL for a video-only stream. Never carries audio for the graph. */
export async function videoStream(videoId: string): Promise<string> {
  if (!/^[\w-]{11}$/u.test(videoId)) throw new Error('Video unavailable');
  let url: unknown;
  try { url = await invoke('video_stream', { videoId }); } catch { throw new Error('Video unavailable'); }
  if (typeof url !== 'string' || !/^http:\/\/127\.0\.0\.1:\d+\//u.test(url)) throw new Error('Video unavailable');
  return url;
}

/** The YouTube Music home (the account's when signed in). `params` is a mood chip. */
export async function homeMusic(params: string | null = null, continuation: string | null = null): Promise<MusicHome> {
  const raw = await guarded(() => invoke('music_home', { params, continuation }));
  if (!raw || typeof raw !== 'object') throw new Error('Invalid Music response');
  const value = raw as Record<string, unknown>;
  const chips = Array.isArray(value.chips) ? value.chips.slice(0, 30).filter((chip): chip is { title: string; params: string } =>
    Boolean(chip) && typeof chip.title === 'string' && chip.title.length <= 40
    && typeof chip.params === 'string' && /^[\w%=-]{1,512}$/u.test(chip.params)).map(({ title, params: p }) => ({ title, params: p })) : [];
  if (!Array.isArray(value.shelves) || value.shelves.length > 30) throw new Error('Invalid Music response');
  const shelves = value.shelves.map((shelf: unknown): HomeShelf => {
    const entry = shelf as Record<string, unknown>;
    if (!entry || typeof entry.title !== 'string') throw new Error('Invalid Music response');
    return {
      title: entry.title.slice(0, 120),
      strapline: typeof entry.strapline === 'string' ? entry.strapline.slice(0, 80) : null,
      layout: entry.layout === 'list' ? 'list' : 'cards',
      items: parsePage({ items: entry.items, continuation: null }).items,
    };
  });
  const next = typeof value.continuation === 'string' && value.continuation.length <= 8192 ? value.continuation : null;
  return { chips, shelves, continuation: next };
}

/**
 * Native Music commands reject overlapping requests ("Music request busy"). Views load
 * several pages at once, so run them one at a time here instead.
 */
let tail: Promise<unknown> = Promise.resolve();
function serial<T>(work: () => Promise<T>): Promise<T> {
  const run = tail.then(work, work);
  tail = run.catch(() => undefined);
  return run;
}

async function guarded<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await serial(work);
  } catch (error) {
    const message = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
    throw new Error(SAFE_ERRORS.has(message) ? message : 'Music unavailable');
  }
}

const SAFE_ERRORS = new Set([
  'Sign-in expired', 'Library unavailable', 'Not connected',
  'Music request busy', 'Music rate limited', 'Music access unavailable', 'Music unavailable',
  'Music response changed', 'Invalid Music response', 'Music response too large',
  'Music page too large', 'Invalid Music item', 'Music read failed', 'Music task failed',
  'Search must be 1–200 bytes', 'Invalid Music continuation', 'Invalid Music collection',
  'Music album has no ID', 'Music album has no title', 'Invalid Music artist',
]);
async function musicInvoke(command: 'music_search' | 'music_collection' | 'music_library', args: Record<string, unknown>): Promise<MusicPage> {
  return parsePage(await guarded(() => invoke(command, args)));
}

function parseArtist(raw: unknown): MusicArtist {
  if (!raw || typeof raw !== 'object') throw new Error('Invalid Music response');
  const value = raw as Record<string, unknown>;
  const optional = (field: unknown, max: number) => typeof field === 'string' && field.length <= max ? field : null;
  const list = (field: unknown, kind: MusicItem['kind']) => {
    if (!Array.isArray(field) || field.length > 200) throw new Error('Invalid Music response');
    const items = parsePage({ items: field, continuation: null }).items;
    if (items.some((item) => item.kind !== kind)) throw new Error('Invalid Music item');
    return items;
  };
  if (typeof value.id !== 'string' || !/^UC[\w-]{1,62}$/u.test(value.id) || typeof value.name !== 'string') {
    throw new Error('Invalid Music response');
  }
  const songsPlaylist = optional(value.songsPlaylist, 160);
  return {
    id: value.id, name: value.name.slice(0, 200),
    description: optional(value.description, 4000), subscribers: optional(value.subscribers, 64),
    artUrl: safeArtworkUrl(value.artUrl),
    songsPlaylist: songsPlaylist && /^[\w-]+$/u.test(songsPlaylist) ? songsPlaylist : null,
    songs: list(value.songs, 'song'), albums: list(value.albums, 'album'), singles: list(value.singles, 'album'),
    playlists: value.playlists === undefined ? [] : list(value.playlists, 'playlist'),
    kind: value.kind === 'channel' ? 'channel' : 'artist',
    verified: value.verified === 'artist' || value.verified === 'verified' ? value.verified : null,
    subscribed: typeof value.subscribed === 'boolean' ? value.subscribed : null,
  };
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
      detail: typeof item.detail === 'string' && item.detail.length <= 64 ? item.detail : null,
      artists: parseLinks(item.artists),
      albumId: typeof item.albumId === 'string' && /^MPREb_[\w-]{1,154}$/u.test(item.albumId) ? item.albumId : null,
      available: item.available,
    };
  });
  const value = raw as Record<string, unknown>;
  const setVideoIds = Array.isArray(value.setVideoIds) && value.setVideoIds.length === items.length
    && value.setVideoIds.every((id) => typeof id === 'string' && (id === '' || /^[\w-]{1,64}$/u.test(id)))
    ? value.setVideoIds as string[] : null;
  return { items, continuation: raw.continuation, header: parseHeader(value.header), setVideoIds };
}

function parseHeader(raw: unknown): PlaylistHeader | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Record<string, unknown>;
  const text = (field: unknown, max: number) => typeof field === 'string' && field.length <= max ? field : null;
  return {
    title: text(value.title, 200), description: text(value.description, 5000),
    privacy: value.privacy === 'PUBLIC' || value.privacy === 'UNLISTED' || value.privacy === 'PRIVATE' ? value.privacy : null,
    owned: value.owned === true,
  };
}

/** Artist links are optional decoration: malformed entries are dropped, not fatal. */
function parseLinks(raw: unknown): ArtistLink[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 20).filter((link): link is ArtistLink => Boolean(link) && typeof link === 'object'
    && typeof (link as ArtistLink).name === 'string' && (link as ArtistLink).name.length <= 200
    && typeof (link as ArtistLink).id === 'string' && /^UC[\w-]{1,62}$/u.test((link as ArtistLink).id))
    .map(({ name, id }) => ({ name, id }));
}

/** YouTube Music's radio after a song, for Autoplay when the queue runs out. */
export async function musicRadio(videoId: string): Promise<MusicItem[]> {
  if (!/^[\w-]{11}$/u.test(videoId)) return [];
  const raw = await guarded(() => invoke('music_radio', { videoId }));
  return parsePage({ items: raw, continuation: null }).items.filter((item) => item.kind === 'song' && item.available);
}

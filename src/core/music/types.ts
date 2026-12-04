import type { Track } from '../library/types';
import { youtubeTrackId } from '../library/ids';

export type SearchKind = 'songs' | 'albums' | 'playlists';
export type CollectionKind = 'album' | 'playlist';
export type LibraryKind = 'playlists' | 'artists';
export interface MusicItem {
  id: string;
  kind: 'song' | 'artist' | CollectionKind;
  title: string;
  artist: string;
  album: string | null;
  durationSec: number;
  artUrl: string | null;
  available: boolean;
}
export interface MusicPage {
  items: MusicItem[];
  continuation: string | null;
}

/** Browsing is metadata-only. Audio is resolved lazily by the existing player. */
export function musicTrack(item: MusicItem): Track {
  if (item.kind !== 'song' || !item.available || !/^[\w-]{11}$/u.test(item.id)) {
    throw new Error('Track unavailable');
  }
  return {
    id: youtubeTrackId(item.id), title: item.title, artist: item.artist || null,
    album: item.album, durationSec: item.durationSec, artUrl: item.artUrl,
    source: 'youtube', filePath: null, addedAt: Date.now(),
  };
}

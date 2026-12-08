import { createContext, useContext, type MouseEvent } from 'react';
import type { MusicItem } from '../core/music/types';
import type { MenuEntry } from './ContextMenu';

/** What a view can ask of the app: playback through the one player, navigation, and menus. */
export interface MusicActions {
  /** Desktop runtime with a ready toolchain. */
  canPlay: boolean;
  /** Raw YouTube ID of the current track, if it came from Music. */
  currentId: string | null;
  playing: boolean;
  /** `from` is the album, playlist or artist the songs came from, for Recently played. */
  playItems: (items: MusicItem[], index: number, shuffle?: boolean, from?: MusicItem) => void;
  playCollection: (item: MusicItem, shuffle?: boolean, from?: MusicItem) => void;
  enqueue: (item: MusicItem, position: 'next' | 'end') => void;
  open: (item: MusicItem) => void;
  /** `extra` adds entries that belong to the list the item is in. */
  menu: (event: MouseEvent, item: MusicItem, context?: MusicItem[], extra?: MenuEntry[]) => void;
  /** Signed in to YouTube Music. */
  connected: boolean;
  /** Short confirmation at the bottom of the window. */
  notify: (text: string) => void;
  /** The account's playlists or liked songs changed: reload them. */
  libraryChanged: () => void;
  /** Start a new playlist, optionally with songs in it. */
  newPlaylist: (songs?: string[]) => void;
  /** Whether the account follows an artist or channel, from the library; null if unknown. */
  follows: (channelId: string) => boolean | null;
}

const noop = () => undefined;
export const MusicContext = createContext<MusicActions>({
  canPlay: false, currentId: null, playing: false,
  playItems: noop, playCollection: noop, enqueue: noop, open: noop, menu: noop,
  connected: false, notify: noop, libraryChanged: noop, newPlaylist: noop, follows: () => null,
});

export const useMusic = () => useContext(MusicContext);

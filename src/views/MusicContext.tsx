import { createContext, useContext, type MouseEvent } from 'react';
import type { MusicItem } from '../core/music/types';

/** What a view can ask of the app: playback through the one player, navigation, and menus. */
export interface MusicActions {
  /** Desktop runtime with a ready toolchain. */
  canPlay: boolean;
  /** Raw YouTube ID of the current track, if it came from Music. */
  currentId: string | null;
  playing: boolean;
  playItems: (items: MusicItem[], index: number, shuffle?: boolean) => void;
  playCollection: (item: MusicItem, shuffle?: boolean) => void;
  enqueue: (item: MusicItem, position: 'next' | 'end') => void;
  open: (item: MusicItem) => void;
  menu: (event: MouseEvent, item: MusicItem, context?: MusicItem[]) => void;
}

const noop = () => undefined;
export const MusicContext = createContext<MusicActions>({
  canPlay: false, currentId: null, playing: false,
  playItems: noop, playCollection: noop, enqueue: noop, open: noop, menu: noop,
});

export const useMusic = () => useContext(MusicContext);

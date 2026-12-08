import { useCallback, useEffect, useRef, useState } from 'react';
import { browseMusic, libraryMusic } from '../../core/platform/music';
import type { MusicItem, MusicPage } from '../../core/music/types';

export type LibrarySection = 'playlists' | 'songs' | 'artists' | 'albums';
export interface SectionState { items: MusicItem[]; continuation: string | null; loaded: boolean; busy: boolean; error: string | null }

const EMPTY: SectionState = { items: [], continuation: null, loaded: false, busy: false, error: null };
const SECTIONS: LibrarySection[] = ['playlists', 'songs', 'albums', 'artists'];
const MAX_ITEMS = 2000;

/** Liked songs are the account's special `LM` playlist. */
export const LIKED_SONGS: MusicItem = {
  id: 'LM', kind: 'playlist', title: 'Liked Songs', artist: '', album: null,
  durationSec: 0, artUrl: null, available: true,
};

function read(section: LibrarySection, cursor: string | null): Promise<MusicPage> {
  return section === 'songs' ? browseMusic('LM', 'playlist', cursor) : libraryMusic(section, cursor);
}

/**
 * The signed-in account's library, shared by the sidebar, Home and Library. Pages belong
 * to the session that loaded them and are dropped on sign-out.
 */
export function useAccountLibrary(connected: boolean) {
  const [sections, setSections] = useState<Record<LibrarySection, SectionState>>(
    { playlists: EMPTY, songs: EMPTY, artists: EMPTY, albums: EMPTY });
  const generation = useRef(0);

  const update = (section: LibrarySection, patch: Partial<SectionState>) =>
    setSections((current) => ({ ...current, [section]: { ...current[section], ...patch } }));

  const load = useCallback(async (section: LibrarySection, cursor: string | null) => {
    const token = generation.current;
    update(section, { busy: true, error: null });
    try {
      const page = await read(section, cursor);
      if (token !== generation.current) return;
      setSections((current) => {
        const previous = cursor ? current[section].items : [];
        const seen = new Set(previous.map((item) => item.id));
        const hasNew = !cursor || page.items.some((item) => !seen.has(item.id));
        const items = [...previous, ...page.items].slice(0, MAX_ITEMS);
        const continuation = !page.items.length || !hasNew || page.continuation === cursor || items.length >= MAX_ITEMS
          ? null : page.continuation;
        return { ...current, [section]: { items, continuation, loaded: true, busy: false, error: null } };
      });
    } catch (error) {
      if (token !== generation.current) return;
      update(section, { busy: false, error: error instanceof Error ? error.message : 'Library unavailable' });
    }
  }, []);

  useEffect(() => {
    generation.current += 1;
    setSections({ playlists: EMPTY, songs: EMPTY, artists: EMPTY, albums: EMPTY });
    if (!connected) return;
    for (const section of SECTIONS) void load(section, null);
  }, [connected, load]);

  const reload = useCallback((section: LibrarySection) => { void load(section, null); }, [load]);

  return {
    sections,
    more: (section: LibrarySection) => {
      const state = sections[section];
      if (state.continuation && !state.busy) void load(section, state.continuation);
    },
    reload,
  };
}

import { useCallback, useState } from 'react';
import type { MusicItem } from '../../core/music/types';

export type LibraryTab = 'playlists' | 'songs' | 'artists' | 'albums';
export type SearchFilter = 'all' | 'songs' | 'artists' | 'albums' | 'playlists';

export type Route =
  | { name: 'home' }
  | { name: 'library'; tab: LibraryTab }
  | { name: 'search'; query: string; filter: SearchFilter }
  | { name: 'artist'; id: string; title: string }
  | { name: 'discography'; id: string; title: string; releases?: 'albums' | 'singles' }
  | { name: 'collection'; item: MusicItem }
  | { name: 'settings' };

const LIMIT = 50;

/** In-app history for the title bar's back/forward buttons. */
export function useNavigation(initial: Route = { name: 'home' }) {
  const [history, setHistory] = useState({ stack: [initial], index: 0 });
  const route = history.stack[history.index];

  const go = useCallback((next: Route, replace = false) => {
    setHistory(({ stack, index }) => {
      if (sameRoute(stack[index], next)) return { stack, index };
      const kept = stack.slice(0, replace ? index : index + 1);
      const updated = [...kept, next].slice(-LIMIT);
      return { stack: updated, index: updated.length - 1 };
    });
  }, []);
  const back = useCallback(() => setHistory((h) => ({ ...h, index: Math.max(0, h.index - 1) })), []);
  const forward = useCallback(() => setHistory((h) => ({ ...h, index: Math.min(h.stack.length - 1, h.index + 1) })), []);

  return { route, go, back, forward, canBack: history.index > 0, canForward: history.index < history.stack.length - 1 };
}

export function sameRoute(a: Route, b: Route): boolean {
  if (a.name !== b.name) return false;
  switch (a.name) {
    case 'library': return a.tab === (b as typeof a).tab;
    case 'search': return a.query === (b as typeof a).query && a.filter === (b as typeof a).filter;
    case 'artist': case 'discography': return a.id === (b as typeof a).id;
    case 'collection': return a.item.id === (b as typeof a).item.id;
    default: return true;
  }
}

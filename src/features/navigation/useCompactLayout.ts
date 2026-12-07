import { useSyncExternalStore } from 'react';

/** Taller than wide, or too narrow for the three columns: tabs at the bottom, player as a sheet. */
export const COMPACT_QUERY = '(orientation: portrait), (max-width: 760px)';

function query(): MediaQueryList | null {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(COMPACT_QUERY) : null;
}

function subscribe(listener: () => void) {
  const list = query();
  list?.addEventListener('change', listener);
  return () => list?.removeEventListener('change', listener);
}

export function useCompactLayout(): boolean {
  return useSyncExternalStore(subscribe, () => query()?.matches ?? false, () => false);
}

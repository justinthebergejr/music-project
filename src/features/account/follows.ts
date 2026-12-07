import { useCallback, useState, useSyncExternalStore } from 'react';
import { followArtist } from '../../core/platform/accountActions';

/** Follow changes made this session, so every view of an artist agrees without a reload. */
const changed = new Map<string, boolean>();
const listeners = new Set<() => void>();
let version = 0;
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

/**
 * Whether the account follows `artistId` (null when unknown), and a toggle that updates at
 * once and goes back if YouTube Music refuses.
 */
export function useFollow(artistId: string | null, fromPage: boolean | null, onNotice: (text: string) => void,
  onChanged?: () => void) {
  useSyncExternalStore(subscribe, () => version, () => version);
  const [busy, setBusy] = useState(false);
  const following = artistId && changed.has(artistId) ? changed.get(artistId)! : fromPage;
  const toggle = useCallback((name: string) => {
    if (!artistId || following === null || busy) return;
    const next = !following;
    const set = (value: boolean | undefined) => {
      if (value === undefined) changed.delete(artistId); else changed.set(artistId, value);
      version += 1;
      for (const listener of listeners) listener();
    };
    const before = changed.has(artistId) ? changed.get(artistId) : undefined;
    set(next);
    setBusy(true);
    followArtist(artistId, next).then(
      () => { onNotice(next ? `Following ${name}` : `Unfollowed ${name}`); onChanged?.(); },
      () => { set(before); onNotice('Could not update follow'); },
    ).finally(() => setBusy(false));
  }, [artistId, busy, following, onNotice, onChanged]);
  return { following, busy, toggle };
}

import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { rateSong, songRating, type Rating } from '../../core/platform/accountActions';

/**
 * What the app knows about the account's ratings, shared by the player, menus and Liked
 * Songs. Seeded from the Liked Songs list and checked against YouTube Music for the song
 * playing. Session memory only; dropped on sign-out.
 */
const ratings = new Map<string, Rating>();
const pending = new Set<string>();
const listeners = new Set<() => void>();
let version = 0;

function emit() {
  version += 1;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

const key = (id: string) => (id.startsWith('yt:') ? id.slice(3) : id);

export function knownRating(id: string | null | undefined): Rating | null {
  return id ? ratings.get(key(id)) ?? null : null;
}

/** Songs from Liked Songs are liked; nothing else is assumed. */
export function seedLiked(ids: string[]) {
  let changed = false;
  for (const id of ids) {
    if (!/^[\w-]{11}$/u.test(id) || ratings.has(id)) continue;
    ratings.set(id, 'like');
    changed = true;
  }
  if (changed) emit();
}

export function clearRatings() {
  if (!ratings.size) return;
  ratings.clear();
  emit();
}

/** Like or unlike. The heart changes at once and goes back if YouTube Music refuses. */
export async function setLiked(id: string, liked: boolean): Promise<void> {
  const song = key(id);
  const before = ratings.get(song) ?? null;
  ratings.set(song, liked ? 'like' : 'none');
  emit();
  try {
    await rateSong(song, liked ? 'like' : 'none');
  } catch (error) {
    if (before) ratings.set(song, before); else ratings.delete(song);
    emit();
    throw error;
  }
}

/** The rating of one song, asked of YouTube Music once per session when unknown. */
export function useRating(id: string | null, connected: boolean): Rating | null {
  const song = id && /^(?:yt:)?[\w-]{11}$/u.test(id) ? key(id) : null;
  useSyncExternalStore(subscribe, () => version, () => version);
  useEffect(() => {
    if (!connected || !song || ratings.has(song) || pending.has(song)) return;
    pending.add(song);
    songRating(song).then((rating) => {
      if (!ratings.has(song)) { ratings.set(song, rating); emit(); }
    }, () => undefined).finally(() => pending.delete(song));
  }, [connected, song]);
  return song ? ratings.get(song) ?? null : null;
}

/** Re-render when any rating changes (menus read `knownRating`). */
export function useRatingsVersion(): number {
  return useSyncExternalStore(subscribe, () => version, () => version);
}

export function useToggleLike(onNotice: (text: string) => void, onChanged?: () => void) {
  return useCallback((id: string, liked: boolean) => {
    setLiked(id, liked).then(
      () => { onNotice(liked ? 'Added to Liked Songs' : 'Removed from Liked Songs'); onChanged?.(); },
      (error: unknown) => onNotice(error instanceof Error && error.message === 'Sign-in expired' ? 'Sign in again to like songs' : 'Could not update Liked Songs'),
    );
  }, [onNotice, onChanged]);
}

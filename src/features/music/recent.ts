import { useSyncExternalStore } from 'react';
import type { MusicItem } from '../../core/music/types';

/**
 * What the listener started, newest first: the album, playlist or artist a song was
 * played from, or the song itself when it was picked on its own (search, a home shelf,
 * a single "Play"). Kept on this device only.
 */
const KEY = 'malice.recentlyPlayed';
const LIMIT = 24;
const KINDS = new Set<MusicItem['kind']>(['song', 'album', 'playlist', 'artist']);

let items: MusicItem[] = read();
const listeners = new Set<() => void>();

function valid(value: unknown): value is MusicItem {
  if (!value || typeof value !== 'object') return false;
  const item = value as Partial<MusicItem>;
  return typeof item.id === 'string' && item.id.length > 0 && item.id.length < 200 && KINDS.has(item.kind as MusicItem['kind'])
    && typeof item.title === 'string' && typeof item.artist === 'string'
    && (item.artUrl === null || typeof item.artUrl === 'string');
}

function read(): MusicItem[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter(valid).slice(0, LIMIT) : [];
  } catch {
    return [];
  }
}

export function recordPlay(item: MusicItem | null | undefined): void {
  if (!item || !valid(item)) return;
  // Only what a card needs; the rest (queue context, play counts) goes stale anyway.
  const kept: MusicItem = {
    id: item.id, kind: item.kind, title: item.title, artist: item.artist, album: item.album ?? null,
    durationSec: item.durationSec ?? 0, artUrl: item.artUrl ?? null, artists: item.artists, albumId: item.albumId ?? null,
    available: true,
  };
  items = [kept, ...items.filter((entry) => !(entry.kind === kept.kind && entry.id === kept.id))].slice(0, LIMIT);
  try { localStorage.setItem(KEY, JSON.stringify(items)); } catch { /* history only */ }
  for (const listener of listeners) listener();
}

export function clearRecentlyPlayed(): void {
  items = [];
  try { localStorage.removeItem(KEY); } catch { /* history only */ }
  for (const listener of listeners) listener();
}

export function useRecentlyPlayed(): MusicItem[] {
  return useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  }, () => items);
}

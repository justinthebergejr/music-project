import { openUrl } from '@tauri-apps/plugin-opener';
import { isTauri } from './runtime';
import type { MusicItem } from '../music/types';

/** Canonical music.youtube.com page for an item, from validated IDs only. */
export function musicUrl(item: Pick<MusicItem, 'id' | 'kind'>): string | null {
  if (!/^[\w-]{1,160}$/u.test(item.id)) return null;
  switch (item.kind) {
    case 'song': return item.id.length === 11 ? `https://music.youtube.com/watch?v=${item.id}` : null;
    case 'playlist': return `https://music.youtube.com/playlist?list=${item.id.replace(/^VL/u, '')}`;
    case 'album': return `https://music.youtube.com/browse/${item.id}`;
    case 'artist': return `https://music.youtube.com/channel/${item.id}`;
    default: return null;
  }
}

export async function openExternal(url: string): Promise<void> {
  if (!url.startsWith('https://music.youtube.com/')) return;
  if (isTauri()) await openUrl(url);
  else window.open(url, '_blank', 'noopener,noreferrer');
}

export async function copyText(text: string): Promise<void> {
  await navigator.clipboard.writeText(text);
}

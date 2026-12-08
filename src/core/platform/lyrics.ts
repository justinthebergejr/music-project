import { invoke } from '@tauri-apps/api/core';
import type { LyricLine, LyricSync, LyricWord, Lyrics } from '../lyrics/types';

const MAX_LINES = 2000;
const MAX_WORDS = 400;

/** Lyrics for a song from the first provider that has them, or null. Never cached on disk. */
export async function lyricsFor(title: string, artist: string, album: string | null, durationSec: number,
  videoId: string | null = null, providers: string[] | null = null): Promise<Lyrics | null> {
  if (!title.trim()) return null;
  let raw: unknown;
  try {
    raw = await invoke('lyrics_for', {
      title: title.slice(0, 300), artist: artist.slice(0, 300), album: album?.slice(0, 300) ?? null,
      durationSec: Math.max(0, Math.round(durationSec)),
      videoId: videoId && /^[\w-]{11}$/u.test(videoId) ? videoId : null,
      providers: providers?.slice(0, 16) ?? null,
    });
  } catch {
    throw new Error('Lyrics unavailable');
  }
  return parseLyrics(raw);
}

export function parseLyrics(raw: unknown): Lyrics | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Record<string, unknown>;
  const sync: LyricSync = value.sync === 'word' || value.sync === 'line' ? value.sync : 'none';
  const lines = Array.isArray(value.lines) ? value.lines.slice(0, MAX_LINES).map(parseLine).filter((line): line is LyricLine => line !== null) : [];
  const writers = Array.isArray(value.writers)
    ? value.writers.filter((name): name is string => typeof name === 'string' && name.length > 0 && name.length < 120).slice(0, 12)
    : [];
  return {
    source: typeof value.source === 'string' ? value.source.slice(0, 60) : '',
    sync, lines, instrumental: value.instrumental === true, writers,
  };
}

function parseLine(raw: unknown): LyricLine | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Record<string, unknown>;
  if (typeof value.text !== 'string') return null;
  return {
    text: value.text.slice(0, 1000),
    startMs: time(value.startMs), endMs: time(value.endMs),
    words: words(value.words), background: words(value.background),
    alternate: value.alternate === true,
  };
}

function words(raw: unknown): LyricWord[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, MAX_WORDS).flatMap((item) => {
    if (!item || typeof item !== 'object') return [];
    const value = item as Record<string, unknown>;
    if (typeof value.text !== 'string') return [];
    return [{ text: value.text.slice(0, 200), startMs: time(value.startMs), endMs: time(value.endMs), space: value.space === true }];
  });
}

function time(raw: unknown): number {
  return typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 ? raw : 0;
}

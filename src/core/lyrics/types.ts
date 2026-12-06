/** Synced lyrics as the native side returns them. Times are milliseconds. */
export interface LyricWord {
  text: string;
  startMs: number;
  endMs: number;
  /** A space follows (false between syllables of one word). */
  space: boolean;
}

export interface LyricLine {
  text: string;
  startMs: number;
  endMs: number;
  words: LyricWord[];
  /** Backing vocals sung over the line. */
  background: LyricWord[];
  /** Second voice in a duet: drawn on the other side. */
  alternate: boolean;
}

export type LyricSync = 'word' | 'line' | 'none';

export interface Lyrics {
  source: string;
  sync: LyricSync;
  lines: LyricLine[];
  instrumental: boolean;
  writers: string[];
}

/** A pause long enough to show the breathing dots between lines. */
export const INTERLUDE_MS = 4500;

/** Index of the line being sung at `ms`, or -1 before the first line. */
export function activeLine(lines: LyricLine[], ms: number): number {
  let low = 0;
  let high = lines.length - 1;
  let found = -1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (lines[middle].startMs <= ms) { found = middle; low = middle + 1; } else { high = middle - 1; }
  }
  return found;
}

/** 0..1 through a word, eased slightly so the fill leads the voice a touch. */
export function wordProgress(word: LyricWord, ms: number): number {
  if (ms <= word.startMs) return 0;
  if (ms >= word.endMs) return 1;
  return Math.min(1, (ms - word.startMs) / Math.max(1, word.endMs - word.startMs));
}

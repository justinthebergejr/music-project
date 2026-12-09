import type { LyricLine, Lyrics } from './types';

/**
 * Timing for the typography edit: whole words (syllables joined), each with its line, a
 * layout per line, and seeded random values the view uses to vary motion. Pure data, so the
 * canvas view only draws. The randomness is seeded by the song, so a song always plays
 * the same way, but no two lines in a row look alike.
 */

export type TypeLayout = 'punch' | 'stack' | 'build' | 'drop' | 'split' | 'scatter';
const LAYOUTS: TypeLayout[] = ['punch', 'build', 'stack', 'drop', 'split', 'scatter'];

export interface TypeWord {
  text: string;
  startMs: number;
  endMs: number;
  line: number;
  /** Position in its line. */
  index: number;
  /** Held long, the line's last word, or long: drawn bigger and in the accent. */
  emphasis: boolean;
  /** Seeded random values in -1..1 for small per-word variation (offsets, turns). */
  jitter: [number, number, number];
  /**
   * Hyphenated words ("na-na-na", "uh-oh") split into their beats, each timed on its own, so
   * the view can light them one by one. Absent for ordinary words.
   */
  beats?: Beat[];
}

/** One part of a hyphenated word, with the hyphen kept on the left part ("na-"). */
export interface Beat { text: string; startMs: number; endMs: number }

export interface TypeLine {
  startMs: number;
  endMs: number;
  words: TypeWord[];
  /** Backing vocals: the source's background part, or the line's "(…)" asides. Drawn smaller, underneath. */
  backing: TypeWord[];
  layout: TypeLayout;
  /** Seeded random 0..1: the view turns it into this line's motion style. */
  seed: number;
  /** Who sings it, for duets: 0 the lead, 1 the other singer (the source's "alternate" voice). */
  voice: 0 | 1;
}

/** A word held this long gets emphasis. */
const HELD_MS = 650;
/** Line-timed lyrics: words share the line's time by length, capped so the last word isn't stretched. */
const MAX_LINE_MS = 6000;

/** Small seeded generator (mulberry32): same lyrics in, same numbers out. */
export function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function hashText(text: string): number {
  let hash = 2166136261;
  for (const char of text) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619) >>> 0;
  return hash;
}

/** Lyrics → lines of timed words. Untimed lyrics give nothing (the view rests). */
export function typeLines(lyrics: Lyrics | null): TypeLine[] {
  if (!lyrics || lyrics.sync === 'none' || lyrics.instrumental) return [];
  const sung = lyrics.lines.filter((line) => line.text.trim());
  const random = seeded(hashText(sung.map((line) => line.text).join('\n')));
  const out: TypeLine[] = [];
  let previous: TypeLayout | null = null;
  sung.forEach((line, lineIndex) => {
    const nextStart = sung[lineIndex + 1]?.startMs;
    const all = line.words.length ? joinSyllables(line.words) : spreadWords(line, nextStart);
    const { main: words, aside } = splitAsides(all);
    if (!words.length) return;
    const backing = [...(line.background.length ? joinSyllables(line.background) : []), ...aside]
      .map((word) => ({ ...word, text: word.text.replace(/^\(|\)(?=[,.!?;:]*$)/gu, '') }))
      .filter((word) => word.text.trim())
      .sort((a, b) => a.startMs - b.startMs);
    const jitter = (): [number, number, number] => [random() * 2 - 1, random() * 2 - 1, random() * 2 - 1];
    const typed = words.map(({ pieces, ...word }, index) => ({
      ...word, line: out.length, index, jitter: jitter(), beats: beatsOf(word.text, word.startMs, word.endMs, pieces),
      emphasis: word.endMs - word.startMs >= HELD_MS || index === words.length - 1 || word.text.replace(/\W/gu, '').length >= 8,
    }));
    const layout = pickLayout(random(), previous, words.length);
    previous = layout;
    out.push({
      // Backing sung before the main words starts the line, so it gets its own moment.
      startMs: Math.min(typed[0].startMs, backing[0]?.startMs ?? Infinity),
      endMs: Math.max(line.endMs, typed[typed.length - 1].endMs, ...backing.map((word) => word.endMs)),
      words: typed,
      backing: backing.map(({ pieces, ...word }, index) => ({
        ...word, line: out.length, index, emphasis: false, jitter: jitter(), beats: beatsOf(word.text, word.startMs, word.endMs, pieces),
      })),
      layout,
      seed: random(),
      voice: line.alternate ? 1 : 0,
    });
  });
  return out;
}

/** A word with its time, and (word-timed lyrics) the syllables it was joined from. */
type Timed = { text: string; startMs: number; endMs: number; pieces?: Beat[] };

/**
 * A hyphenated word's beats: split where a hyphen sits between letters ("na-na-na" →
 * "na-", "na-", "na"). Each beat starts where its syllable starts when the source timed the
 * syllables, otherwise the word's time is shared out by length.
 */
export function beatsOf(text: string, startMs: number, endMs: number, pieces: Beat[] = []): Beat[] | undefined {
  const parts = text.split(/(?<=\p{L}-)(?=\p{L})/u);
  if (parts.length < 2) return undefined;
  // Shared out by letters (hyphens take no time).
  const letters = (part: string) => part.replace(/-/gu, '').length;
  const total = Math.max(1, letters(text));
  const span = Math.max(1, endMs - startMs);
  // Where each syllable piece begins in the word's text.
  let at = 0;
  const marks = pieces.map((piece) => { const mark = { from: at, piece }; at += piece.text.length; return mark; });
  const timeAt = (offset: number, sung: number) => {
    const inside = [...marks].reverse().find((mark) => mark.from <= offset);
    if (pieces.length > 1 && inside) {
      const length = Math.max(1, inside.piece.text.length);
      const into = Math.min(1, (offset - inside.from) / length);
      return Math.round(inside.piece.startMs + into * (inside.piece.endMs - inside.piece.startMs));
    }
    return Math.round(startMs + (span * sung) / total);
  };
  let offset = 0;
  let sung = 0;
  const starts = parts.map((part) => { const start = timeAt(offset, sung); offset += part.length; sung += letters(part); return start; });
  return parts.map((part, index) => ({ text: part, startMs: starts[index], endMs: starts[index + 1] ?? endMs }));
}

/**
 * "(…)" asides sung over the line (a backing echo) come out of the main words. A line
 * that is only an aside stays as it is.
 */
function splitAsides(words: Timed[]): { main: Timed[]; aside: Timed[] } {
  const main: Timed[] = [];
  const aside: Timed[] = [];
  let inside = false;
  for (const word of words) {
    if (word.text.startsWith('(')) inside = true;
    (inside ? aside : main).push(word);
    if (/\)[,.!?;:]*$/u.test(word.text)) inside = false;
  }
  return main.length ? { main, aside } : { main: words, aside: [] };
}

/** Word-timed pieces: syllables without a following space belong to the next piece. */
function joinSyllables(pieces: LyricLine['words']): Timed[] {
  const words: Timed[] = [];
  let open: Timed | null = null;
  for (const piece of pieces) {
    const own = { text: piece.text, startMs: piece.startMs, endMs: piece.endMs };
    if (open) { open.text += piece.text; open.endMs = piece.endMs; open.pieces?.push(own); } else open = { ...own, pieces: [own] };
    if (piece.space) { words.push(open); open = null; }
  }
  if (open) words.push(open);
  return words.filter((word) => word.text.trim());
}

/** Line-timed lines: split the line's time across its words by length. */
function spreadWords(line: LyricLine, nextStart: number | undefined): Timed[] {
  const parts = line.text.split(/\s+/u).filter(Boolean);
  if (!parts.length) return [];
  const end = Math.min(line.endMs > line.startMs ? line.endMs : nextStart ?? line.startMs + 3000, line.startMs + MAX_LINE_MS);
  const span = Math.max(400, end - line.startMs);
  const weights = parts.map((part) => 2 + part.length);
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  let at = line.startMs;
  return parts.map((text, index) => {
    const length = (span * weights[index]) / total;
    const word = { text, startMs: Math.round(at), endMs: Math.round(at + length) };
    at += length;
    return word;
  });
}

/**
 * A random layout, never the same twice running. One word is always one big word; long
 * lines skip the layouts that need room per word.
 */
function pickLayout(roll: number, previous: TypeLayout | null, count: number): TypeLayout {
  if (count === 1) return 'punch';
  const fits = LAYOUTS.filter((layout) => layout !== previous && !(count > 7 && (layout === 'scatter' || layout === 'stack')));
  return fits[Math.floor(roll * fits.length) % fits.length];
}

/** The line on screen at `ms`: the last one started, until the next starts. -1 before the first. */
export function lineAt(lines: TypeLine[], ms: number): number {
  let low = 0;
  let high = lines.length - 1;
  let found = -1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (lines[middle].startMs <= ms) { found = middle; low = middle + 1; } else high = middle - 1;
  }
  return found;
}

/** The last word started in a line at `ms`, or -1. */
export function wordAt(line: TypeLine, ms: number): number {
  let found = -1;
  for (let index = 0; index < line.words.length; index += 1) {
    if (line.words[index].startMs <= ms) found = index; else break;
  }
  return found;
}

/**
 * Tempo from kick times (ms): the median gap between recent kicks, folded into 70–180 BPM.
 * Null until there are enough kicks to say.
 */
export function tempoFromKicks(kicks: number[]): number | null {
  if (kicks.length < 6) return null;
  const gaps = kicks.slice(1).map((at, index) => at - kicks[index]).filter((gap) => gap > 250 && gap < 2000).sort((a, b) => a - b);
  if (gaps.length < 4) return null;
  let bpm = 60000 / gaps[Math.floor(gaps.length / 2)];
  while (bpm < 70) bpm *= 2;
  while (bpm > 180) bpm /= 2;
  return Math.round(bpm);
}

/** Easing helpers for the view. */
export const easeOutCubic = (t: number) => 1 - (1 - Math.min(1, Math.max(0, t))) ** 3;
export const easeInOutSine = (t: number) => -(Math.cos(Math.PI * Math.min(1, Math.max(0, t))) - 1) / 2;

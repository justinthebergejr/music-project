import { describe, expect, it } from 'vitest';
import { parseLyrics } from './lyrics';
import { activeLine, wordProgress } from '../lyrics/types';

describe('lyrics boundary', () => {
  it('keeps well-formed lines and drops junk', () => {
    const parsed = parseLyrics({
      source: 'LRCLIB', sync: 'word', instrumental: false, writers: ['A', 5, ''],
      lines: [
        { text: 'line one', startMs: 1000, endMs: 2000, words: [{ text: 'line', startMs: 1000, endMs: 1500, space: true }, null], background: [], alternate: false },
        { text: 42 },
        { text: 'line two', startMs: -5, endMs: 'x', words: 'nope', alternate: true },
      ],
    })!;
    expect(parsed.sync).toBe('word');
    expect(parsed.writers).toEqual(['A']);
    expect(parsed.lines.map((line) => line.text)).toEqual(['line one', 'line two']);
    expect(parsed.lines[0].words).toHaveLength(1);
    expect(parsed.lines[1]).toMatchObject({ startMs: 0, endMs: 0, words: [], alternate: true });
    expect(parseLyrics(null)).toBeNull();
    expect(parseLyrics({ sync: 'karaoke', lines: [] })!.sync).toBe('none');
  });

  it('finds the sung line and word progress', () => {
    const lines = [1000, 3000, 6000].map((startMs) => ({ text: 'x', startMs, endMs: startMs + 1500, words: [], background: [], alternate: false }));
    expect(activeLine(lines, 500)).toBe(-1);
    expect(activeLine(lines, 3000)).toBe(1);
    expect(activeLine(lines, 9000)).toBe(2);
    const word = { text: 'x', startMs: 1000, endMs: 2000, space: false };
    expect(wordProgress(word, 900)).toBe(0);
    expect(wordProgress(word, 1500)).toBe(0.5);
    expect(wordProgress(word, 2500)).toBe(1);
  });
});

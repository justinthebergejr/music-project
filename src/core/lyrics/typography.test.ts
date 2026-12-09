import { expect, it } from 'vitest';
import type { LyricLine, Lyrics } from './types';
import { beatsOf, lineAt, tempoFromKicks, typeLines, wordAt } from './typography';

const line = (text: string, startMs: number, endMs: number, words: LyricLine['words'] = []): LyricLine =>
  ({ text, startMs, endMs, words, background: [], alternate: false });
const lyrics = (sync: Lyrics['sync'], lines: LyricLine[]): Lyrics => ({ source: 'test', sync, lines, instrumental: false, writers: [] });

it('joins syllables into whole words and marks emphasis', () => {
  const [first] = typeLines(lyrics('word', [line('alpha beta', 1000, 3000, [
    { text: 'al', startMs: 1000, endMs: 1200, space: false },
    { text: 'pha', startMs: 1200, endMs: 1400, space: true },
    { text: 'beta', startMs: 1500, endMs: 3000, space: false },
  ])]));
  expect(first.words.map((word) => [word.text, word.startMs, word.endMs])).toEqual([['alpha', 1000, 1400], ['beta', 1500, 3000]]);
  expect(first.words[0].emphasis).toBe(false);
  expect(first.words[1].emphasis).toBe(true); // held, and last in the line
});

it('spreads line-timed lyrics across their words and finds the sung one', () => {
  const lines = typeLines(lyrics('line', [line('one two three', 1000, 4000), line('four', 5000, 6000), line('', 7000, 8000)]));
  expect(lines).toHaveLength(2);
  const words = lines[0].words;
  expect(words[0].startMs).toBe(1000);
  expect(words[2].endMs).toBe(4000);
  expect(words[1].startMs).toBeGreaterThan(words[0].startMs);
  expect(lines[1].layout).toBe('punch'); // one word
  expect(lineAt(lines, 500)).toBe(-1);
  expect(lineAt(lines, 5500)).toBe(1);
  expect(wordAt(lines[0], 1001)).toBe(0);
  expect(wordAt(lines[0], 3999)).toBe(2);
});

it('never repeats a layout on consecutive lines and gives untimed lyrics nothing', () => {
  const many = typeLines(lyrics('line', Array.from({ length: 12 }, (_, i) => line(`line number ${i} here`, i * 2000, i * 2000 + 1500))));
  for (let i = 1; i < many.length; i += 1) expect(many[i].layout).not.toBe(many[i - 1].layout);
  expect(typeLines(lyrics('none', [line('text', 0, 0)]))).toEqual([]);
  expect(typeLines(null)).toEqual([]);
});

it('moves "(…)" asides and background vocals into a smaller backing row', () => {
  const [spread] = typeLines(lyrics('line', [line('alpha beta, (gamma delta)', 1000, 5000)]));
  expect(spread.words.map((word) => word.text)).toEqual(['alpha', 'beta,']);
  expect(spread.backing.map((word) => word.text)).toEqual(['gamma', 'delta']);
  expect(spread.words[1].emphasis).toBe(true); // the last main word, not the aside

  const timed = line('alpha', 1000, 3000, [{ text: 'alpha', startMs: 1000, endMs: 2000, space: false }]);
  timed.background = [{ text: '(echo)', startMs: 2000, endMs: 2600, space: false }];
  const [withBackground] = typeLines(lyrics('word', [timed]));
  expect(withBackground.backing.map((word) => [word.text, word.startMs])).toEqual([['echo', 2000]]);
  expect(withBackground.endMs).toBe(3000);

  const early = line('alpha', 1000, 3000, [{ text: 'alpha', startMs: 1500, endMs: 2500, space: false }]);
  early.background = [{ text: '(lead)', startMs: 1000, endMs: 1400, space: false }];
  expect(typeLines(lyrics('word', [early]))[0].startMs).toBe(1000); // backing first starts the line

  const [onlyAside] = typeLines(lyrics('line', [line('(gamma)', 1000, 2000)]));
  expect(onlyAside.words.map((word) => word.text)).toEqual(['(gamma)']);
  expect(onlyAside.backing).toEqual([]);
});

it('varies lines from a seed that is the same every time the song plays', () => {
  const song = lyrics('line', Array.from({ length: 10 }, (_, i) => line(`some words for line ${i}`, i * 2000, i * 2000 + 1500)));
  const once = typeLines(song);
  const again = typeLines(song);
  expect(again.map((each) => [each.layout, each.seed])).toEqual(once.map((each) => [each.layout, each.seed]));
  expect(new Set(once.map((each) => each.layout)).size).toBeGreaterThan(2);
  for (const each of once) {
    expect(each.seed).toBeGreaterThanOrEqual(0);
    expect(each.seed).toBeLessThan(1);
    for (const word of each.words) for (const value of word.jitter) expect(Math.abs(value)).toBeLessThanOrEqual(1);
  }
});

it('hears the tempo from kick times, folded into a usable range', () => {
  expect(tempoFromKicks([0, 500, 1000])).toBeNull();
  const at120 = Array.from({ length: 12 }, (_, i) => i * 500);
  expect(tempoFromKicks(at120)).toBe(120);
  const at60 = Array.from({ length: 12 }, (_, i) => i * 1000);
  expect(tempoFromKicks(at60)).toBe(120); // doubled into range
  const at100 = Array.from({ length: 12 }, (_, i) => i * 600);
  expect(tempoFromKicks(at100)).toBe(100);
});

it('splits hyphenated words into beats that light one by one', () => {
  // Line-timed: the word's time is shared out.
  const shared = beatsOf('na-na-na', 0, 900);
  expect(shared?.map((beat) => beat.text)).toEqual(['na-', 'na-', 'na']);
  expect(shared?.map((beat) => beat.startMs)).toEqual([0, 300, 600]);
  expect(shared?.[2].endMs).toBe(900);
  // Word-timed: each beat starts with its own syllable.
  const timed = beatsOf('uh-oh', 1000, 2000, [{ text: 'uh-', startMs: 1000, endMs: 1200 }, { text: 'oh', startMs: 1600, endMs: 2000 }]);
  expect(timed?.map((beat) => [beat.text, beat.startMs, beat.endMs])).toEqual([['uh-', 1000, 1600], ['oh', 1600, 2000]]);
  // Plain words and stray hyphens have no beats.
  expect(beatsOf('hello', 0, 500)).toBeUndefined();
  expect(beatsOf('-', 0, 500)).toBeUndefined();
  const [typed] = typeLines(lyrics('word', [line('uh-oh', 0, 1000, [
    { text: 'uh-', startMs: 0, endMs: 300, space: false }, { text: 'oh', startMs: 500, endMs: 1000, space: false },
  ])]));
  expect(typed.words[0].beats?.map((beat) => beat.startMs)).toEqual([0, 500]);
});

it('keeps who sings each line, for duets', () => {
  const second = line('beta gamma', 2000, 3000);
  second.alternate = true;
  const [lead, other] = typeLines(lyrics('line', [line('alpha', 0, 1000), second]));
  expect([lead.voice, other.voice]).toEqual([0, 1]);
});

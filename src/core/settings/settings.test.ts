// @vitest-environment jsdom
import { beforeEach, expect, it } from 'vitest';
import {
  DEFAULT_SETTINGS, LYRICS_PROVIDERS, MAX_OFFSET_MS, getSettings, lyricsOffset, parseSettings, resetOffsetsForTests,
  resetSettingsForTests, setLyricsOffset, updateSettings,
} from './settings';

beforeEach(() => {
  localStorage.clear();
  resetSettingsForTests();
  resetOffsetsForTests();
});

it('falls back to defaults for missing or malformed values', () => {
  expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
  expect(parseSettings({
    setupDone: 'yes', colorScheme: 'neon', customAccent: 'red', motion: 'fast', playbackRate: 3, cacheMb: 7,
  })).toEqual(DEFAULT_SETTINGS);
  localStorage.setItem('malice.settings', '{not json');
  expect(getSettings()).toEqual(DEFAULT_SETTINGS);
});

it('keeps valid choices and normalizes the custom color', () => {
  const parsed = parseSettings({ setupDone: true, colorScheme: 'artwork', customAccent: '#ABCDEF', motion: 'reduce', playbackRate: 1.5, cacheMb: 4096 });
  expect(parsed).toMatchObject({ setupDone: true, colorScheme: 'artwork', customAccent: '#abcdef', motion: 'reduce', playbackRate: 1.5, cacheMb: 4096 });
});

it('keeps the lyric source order, drops unknown names and adds new sources at the end', () => {
  const parsed = parseSettings({ lyricsProviders: [
    { name: 'LRCLIB', on: false }, { name: 'Spicy Lyrics', on: true }, { name: 'LRCLIB', on: true }, { name: 'Musixmatch' },
  ] });
  expect(parsed.lyricsProviders.slice(0, 2)).toEqual([{ name: 'LRCLIB', on: false }, { name: 'Musixmatch', on: true }]);
  expect(parsed.lyricsProviders.map((p) => p.name).sort()).toEqual([...LYRICS_PROVIDERS].sort());
});

it('saves updates and survives a reload', () => {
  updateSettings({ colorScheme: 'custom', customAccent: '#2ec4b6', setupDone: true });
  resetSettingsForTests();
  expect(getSettings()).toMatchObject({ colorScheme: 'custom', customAccent: '#2ec4b6', setupDone: true });
});

it('remembers lyric timing per song, clamped, and forgets a reset', () => {
  setLyricsOffset('yt:aaaaaaaaaaa', 1234);
  setLyricsOffset('yt:bbbbbbbbbbb', -99_999);
  expect(lyricsOffset('yt:aaaaaaaaaaa')).toBe(1250);
  expect(lyricsOffset('yt:bbbbbbbbbbb')).toBe(-MAX_OFFSET_MS);
  resetOffsetsForTests();
  expect(lyricsOffset('yt:aaaaaaaaaaa')).toBe(1250);
  setLyricsOffset('yt:aaaaaaaaaaa', 0);
  expect(JSON.parse(localStorage.getItem('malice.lyrics.offsets') ?? '{}')).not.toHaveProperty('yt:aaaaaaaaaaa');
  expect(lyricsOffset(null)).toBe(0);
});

it('keeps the display name short, on one line, and empty by default', () => {
  expect(parseSettings({}).displayName).toBe('');
  expect(parseSettings({ displayName: '  Justin \n Jr ' }).displayName).toBe('Justin Jr');
  expect(parseSettings({ displayName: 'x'.repeat(80) }).displayName).toHaveLength(40);
  expect(parseSettings({ displayName: 42 }).displayName).toBe('');
});

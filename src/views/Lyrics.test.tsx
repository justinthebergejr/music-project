// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import type { Lyrics } from '../core/lyrics/types';
import { LyricsView, activeItem, lyricItems } from './Lyrics';

const line = (text: string, startMs: number, endMs: number) => ({ text, startMs, endMs, words: [], background: [], alternate: false });

afterEach(() => { vi.unstubAllGlobals(); });

it('adds breathing dots for long pauses and lights the right item', () => {
  const items = lyricItems([line('one', 6000, 8000), line('two', 9000, 10000), line('three', 20000, 21000)]);
  expect(items.map((item) => item.kind)).toEqual(['gap', 'line', 'line', 'gap', 'line']);
  expect(activeItem(items, 1000)).toBe(0); // the intro pause
  expect(activeItem(items, 6500)).toBe(1);
  expect(activeItem(items, 9500)).toBe(2);
  expect(activeItem(items, 15000)).toBe(3);
});

it('renders synced lines, fills words, and seeks on click', async () => {
  let frame: FrameRequestCallback | null = null;
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { frame = callback; return 1; });
  vi.stubGlobal('cancelAnimationFrame', () => undefined);
  const lyrics: Lyrics = {
    source: 'Test source', sync: 'word', instrumental: false, writers: ['Writer'],
    lines: [
      { ...line('alpha beta', 1000, 3000), words: [
        { text: 'alpha', startMs: 1000, endMs: 2000, space: true }, { text: 'beta', startMs: 2000, endMs: 3000, space: false }] },
      line('gamma', 3000, 4000),
    ],
  };
  const onSeek = vi.fn();
  let now = 1.5;
  const container = document.createElement('div');
  const root = createRoot(container);
  await act(async () => root.render(<LyricsView state={{ status: 'ready', lyrics }} currentTime={() => now} onSeek={onSeek} variant="panel" />));
  await act(async () => { frame?.(0); });
  const first = container.querySelector('[data-item="0"]')!;
  expect(first.getAttribute('data-state')).toBe('active');
  const words = first.querySelectorAll<HTMLElement>('.lyric-word');
  expect(words[0].style.getPropertyValue('--p')).toBe('0.500');
  expect(words[1].style.getPropertyValue('--p')).toBe('0.000');
  now = 3.2;
  await act(async () => { frame?.(0); });
  expect(container.querySelector('[data-item="1"]')!.getAttribute('data-state')).toBe('active');
  expect(words[0].style.getPropertyValue('--p')).toBe('');
  await act(async () => container.querySelector<HTMLButtonElement>('[data-item="0"]')!.click());
  expect(onSeek).toHaveBeenCalledWith(1);
  expect(container.textContent).toContain('Lyrics from Test source');
  expect(container.textContent).toContain('Written by Writer');
  await act(async () => root.unmount());
});

it('says when a song has no lyrics or is instrumental', async () => {
  const container = document.createElement('div');
  const root = createRoot(container);
  await act(async () => root.render(<LyricsView state={{ status: 'none', lyrics: null }} variant="panel" />));
  expect(container.textContent).toBe('No lyrics for this song');
  await act(async () => root.render(<LyricsView variant="panel"
    state={{ status: 'ready', lyrics: { source: '', sync: 'none', instrumental: true, writers: [], lines: [] } }} />));
  expect(container.textContent).toBe('Instrumental');
  await act(async () => root.unmount());
});

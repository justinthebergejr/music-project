// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { PlayerSnapshot } from '../core/player/types';
import { MusicVideo } from './MusicVideo';
import { NowPlaying } from './NowPlaying';

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.useFakeTimers();
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (this: HTMLMediaElement) {
    Object.defineProperty(this, 'paused', { configurable: true, value: false });
    return Promise.resolve();
  });
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(function (this: HTMLMediaElement) {
    Object.defineProperty(this, 'paused', { configurable: true, value: true });
  });
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('stays muted, seeks only on large drift, and eases small drift with the rate', async () => {
  let audioTime = 10;
  const container = document.createElement('div');
  const root = createRoot(container);
  await act(async () => root.render(<MusicVideo url="http://127.0.0.1:1/v" playing currentTime={() => audioTime} />));
  const video = container.querySelector('video')!;
  expect(video.muted).toBe(true);
  Object.defineProperty(video, 'readyState', { configurable: true, value: 4 });
  await act(async () => { vi.advanceTimersByTime(100); });
  expect(video.currentTime).toBeCloseTo(10.15); // big gap: seek, landing slightly ahead
  expect(video.paused).toBe(false);
  audioTime = 10.35; // video 0.2s behind: speed up, no seek
  await act(async () => { vi.advanceTimersByTime(100); });
  expect(video.currentTime).toBeCloseTo(10.15);
  expect(video.playbackRate).toBeCloseTo(1.1);
  audioTime = 10.06; // video slightly ahead: slow down
  await act(async () => { vi.advanceTimersByTime(100); });
  expect(video.playbackRate).toBeLessThan(1);
  audioTime = 10.16; // in sync
  await act(async () => { vi.advanceTimersByTime(100); });
  expect(video.playbackRate).toBe(1);
  audioTime = 42;
  await act(async () => { vi.advanceTimersByTime(100); });
  expect(video.currentTime).toBeCloseTo(42.15);
  await act(async () => root.render(<MusicVideo url="http://127.0.0.1:1/v" playing={false} currentTime={() => audioTime} />));
  expect(video.paused).toBe(true);
  await act(async () => root.unmount());
  expect(vi.getTimerCount()).toBe(0);
});

it('swaps the video and music-note buttons and reports a missing video', async () => {
  const snapshot: PlayerSnapshot = {
    state: 'paused', positionSec: 0, durationSec: 100, queue: [], index: 0, shuffle: false, repeat: 'off', error: null,
    track: { id: 'yt:abcdefghijk', title: 'T', artist: 'A', album: null, durationSec: 100, source: 'youtube', artUrl: null, filePath: null, addedAt: 0 },
  };
  const onVideoMode = vi.fn();
  const container = document.createElement('div');
  const root = createRoot(container);
  const render = (videoMode: boolean, status: 'none' | 'off') => root.render(
    <NowPlaying snapshot={snapshot} volume={1} onTogglePlay={vi.fn()} onSeek={vi.fn()} onVolume={vi.fn()}
      onPrevious={vi.fn()} onNext={vi.fn()} onShuffle={vi.fn()} onRepeat={vi.fn()} onSheet={vi.fn()}
      videoMode={videoMode} onVideoMode={onVideoMode} video={{ status, url: null }} currentTime={() => 0} />);
  await act(async () => render(false, 'off'));
  await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Show music video"]')!.click());
  expect(onVideoMode).toHaveBeenCalledWith(true);
  await act(async () => render(true, 'none'));
  // No music video for this song: the button is disabled instead of offering one.
  expect(container.querySelector<HTMLButtonElement>('[aria-label="No music video"]')?.disabled).toBe(true);
  expect(container.querySelector('[aria-label="Show artwork"]')).toBeNull();
  expect(container.querySelector('video')).toBeNull();
  await act(async () => root.unmount());
});

it('avoids duplicate fullscreen buttons, supports theater + desktop fullscreen, and hides controls when mouse leaves', async () => {
  const snapshot: PlayerSnapshot = {
    state: 'playing', positionSec: 12, durationSec: 180, queue: [], index: 0, shuffle: false, repeat: 'off', error: null,
    track: { id: 'yt:abcdefghijk', title: 'Midnight City', artist: 'M83', album: null, durationSec: 180, source: 'youtube', artUrl: null, filePath: null, addedAt: 0 },
  };
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(
    <NowPlaying snapshot={snapshot} volume={1} onTogglePlay={vi.fn()} onSeek={vi.fn()} onVolume={vi.fn()}
      onPrevious={vi.fn()} onNext={vi.fn()} onShuffle={vi.fn()} onRepeat={vi.fn()} onSheet={vi.fn()}
      videoMode onVideoMode={vi.fn()} video={{ status: 'ready', url: 'http://127.0.0.1:4000/v' }} currentTime={() => 12} />,
  ));

  // One Full screen button, top left of the panel opposite Collapse, never duplicated on the cover.
  expect(container.querySelectorAll('[aria-label="Full screen"]').length).toBe(1);
  expect(container.querySelector('.np-top [aria-label="Full screen"]')).not.toBeNull();
  const hero = container.querySelector('.np-hero')!;
  expect(hero.getAttribute('data-controls')).toBeNull();

  // Entering hero reveals inline controls; leaving hero hides them immediately.
  await act(async () => { hero.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })); });
  expect(hero.getAttribute('data-controls')).toBe('visible');
  await act(async () => { hero.dispatchEvent(new MouseEvent('mouseout', { bubbles: true })); });
  expect(hero.getAttribute('data-controls')).toBeNull();

  // Open Theater mode and verify mouse enter / idle / mouse leave behavior.
  await act(async () => { container.querySelector<HTMLButtonElement>('[aria-label="Theater view"]')!.click(); });
  const dialog = document.body.querySelector('.video-theater')!;
  expect(dialog.getAttribute('data-mode')).toBe('theater');
  // Pointer has not entered the video stage yet: controls start hidden instead of stuck open.
  expect(dialog.getAttribute('data-controls-hidden')).toBe('true');

  const stage = dialog.querySelector('.vt-stage')!;
  await act(async () => { stage.dispatchEvent(new MouseEvent('mousemove', { bubbles: true })); });
  expect(dialog.getAttribute('data-controls-hidden')).toBeNull();

  // Leaving the video player hides controls immediately.
  await act(async () => { stage.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body })); });
  expect(dialog.getAttribute('data-controls-hidden')).toBe('true');

  // Re-entering and idling while playing hides controls and cursor after IDLE_MS.
  await act(async () => { stage.dispatchEvent(new MouseEvent('mousemove', { bubbles: true })); });
  expect(dialog.getAttribute('data-controls-hidden')).toBeNull();
  await act(async () => { vi.advanceTimersByTime(2500); });
  expect(dialog.getAttribute('data-controls-hidden')).toBe('true');

  // Switch to desktop Full screen mode, then Escape steps back to Theater, then closes.
  await act(async () => { dialog.querySelector<HTMLButtonElement>('[aria-label="Full screen"]')!.click(); });
  expect(dialog.getAttribute('data-mode')).toBe('fullscreen');
  await act(async () => { dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
  expect(dialog.getAttribute('data-mode')).toBe('theater');
  await act(async () => { dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
  // Folds back into the side panel, then unmounts.
  expect(document.body.querySelector('.video-theater')?.hasAttribute('data-leaving')).toBe(true);
  await act(async () => { vi.advanceTimersByTime(500); });
  expect(document.body.querySelector('.video-theater')).toBeNull();

  await act(async () => root.unmount());
  container.remove();
});

it('keeps the theater open across songs and shows the song itself when one has no video', async () => {
  const track = (id: string) => ({ id, title: 'Song', artist: 'A', album: null, durationSec: 180, source: 'youtube' as const, artUrl: null, filePath: null, addedAt: 0 });
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const render = (id: string, video: { status: 'ready' | 'loading' | 'none'; url: string | null }) => root.render(
    <NowPlaying snapshot={{ state: 'playing', positionSec: 1, durationSec: 180, queue: [], index: 0, shuffle: false, repeat: 'off', error: null, track: track(id) }}
      volume={1} onTogglePlay={vi.fn()} onSeek={vi.fn()} onVolume={vi.fn()} onPrevious={vi.fn()} onNext={vi.fn()}
      onShuffle={vi.fn()} onRepeat={vi.fn()} onSheet={vi.fn()} videoMode onVideoMode={vi.fn()} video={video} currentTime={() => 1} />);
  await act(async () => render('yt:aaaaaaaaaaa', { status: 'ready', url: 'http://127.0.0.1:4000/a' }));
  await act(async () => { container.querySelector<HTMLButtonElement>('[aria-label="Theater view"]')!.click(); });
  await act(async () => render('yt:bbbbbbbbbbb', { status: 'loading', url: null }));
  const theater = document.body.querySelector('.video-theater')!;
  expect(theater.hasAttribute('data-leaving')).toBe(false);
  expect(theater.querySelector('[aria-label="Loading music video"]')).not.toBeNull();
  await act(async () => render('yt:bbbbbbbbbbb', { status: 'ready', url: 'http://127.0.0.1:4000/b' }));
  expect(theater.querySelector('video')?.getAttribute('src')).toBe('http://127.0.0.1:4000/b');
  await act(async () => render('yt:ccccccccccc', { status: 'none', url: null }));
  const stays = document.body.querySelector('.video-theater')!;
  expect(stays.hasAttribute('data-leaving')).toBe(false);
  expect(stays.querySelector('video')).toBeNull();
  expect(stays.querySelector('.vt-song')?.hasAttribute('data-hidden')).toBe(false);
  await act(async () => { stays.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
  await act(async () => { vi.advanceTimersByTime(500); });
  expect(document.body.querySelector('.video-theater')).toBeNull();
  await act(async () => root.unmount());
  container.remove();
});

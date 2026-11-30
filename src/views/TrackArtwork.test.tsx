// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TrackArtwork } from './TrackArtwork';

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe('artwork loading', () => {
  it('falls back on image error and retries when a different cover is selected', async () => {
    await act(async () => root.render(<TrackArtwork title="First" url="https://yt3.googleusercontent.com/first-cover" />));
    const image = container.querySelector('img');
    expect(image?.alt).toBe('Artwork for First');
    await act(async () => { image?.dispatchEvent(new Event('error')); });
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('[role="img"]')?.getAttribute('aria-label')).toBe('Artwork unavailable');
    await act(async () => root.render(<TrackArtwork title="Second" url="https://i.ytimg.com/vi/second/hqdefault.jpg" />));
    expect(container.querySelector('img')?.alt).toBe('Artwork for Second');
  });

  it('never requests arbitrary remote or script URLs', async () => {
    await act(async () => root.render(<TrackArtwork title="Unsafe" url="https://example.com/tracker.jpg" />));
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('[role="img"]')?.getAttribute('aria-label')).toBe('Artwork unavailable');
  });
});

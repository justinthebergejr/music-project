// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { MusicBrowser } from './MusicBrowser';
import type { MusicItem } from '../core/music/types';

it('exposes collection actions and disables unavailable tracks without fake account controls', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const container = document.createElement('div');
  const root = createRoot(container);
  const onPlay = vi.fn();
  const song: MusicItem = { id: 'abcdefghijk', kind: 'song', title: 'A track', artist: 'Artist',
    album: null, durationSec: 205, artUrl: null, available: true };
  try {
    await act(async () => root.render(<MusicBrowser query="" onQuery={() => undefined}
      kind="songs" onKind={() => undefined} page={{ items: [song, { ...song, available: false }], continuation: 'next' }}
      title="A playlist" collection={true} busy={false} error={null}
      nativeAvailable={true} playbackAvailable={true} atLimit={false}
      onSearch={() => undefined} onOpen={() => undefined} onBack={() => undefined}
      onCancel={() => undefined} onMore={() => undefined} onPlay={onPlay} onRetry={() => undefined} />));
    const rows = container.querySelectorAll<HTMLButtonElement>('.music-row');
    expect(rows[0].disabled).toBe(false);
    expect(rows[1].disabled).toBe(true);
    expect(rows[0].textContent).toContain('3:25');
    await act(async () => rows[0].click());
    expect(onPlay).toHaveBeenCalledWith(0);
    expect(container.textContent).toContain('Play loaded');
    expect(container.textContent).toContain('Load more');
    expect(container.textContent).not.toContain('Connect');
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { PlayerSnapshot } from '../core/player/types';
import { AppShell } from './AppShell';
import { NowPlaying } from './NowPlaying';

const empty: PlayerSnapshot = {
  state: 'idle', track: null, positionSec: 0, durationSec: 0,
  queue: [], index: -1, shuffle: false, repeat: 'off', error: null,
};

function player(snapshot = empty) {
  return <NowPlaying snapshot={snapshot} volume={1} onTogglePlay={vi.fn()} onSeek={vi.fn()}
    onVolume={vi.fn()} onPrevious={vi.fn()} onNext={vi.fn()} onShuffle={vi.fn()} onRepeat={vi.fn()} />;
}

describe('smoke-test product baseline', () => {
  it('provides a shared navigation/content/right-player frame with a keyboard skip link', () => {
    const html = renderToStaticMarkup(<AppShell player={player()}><section id="source">Source</section></AppShell>);
    expect(html).toContain('aria-label="Main navigation"');
    expect(html).toContain('href="#main-content"');
    expect(html).toContain('aria-label="Now Playing"');
    expect(html).toContain('href="#diagnostics"');
  });

  it('shows an honest empty state instead of fabricated history or account access', () => {
    const html = renderToStaticMarkup(player());
    expect(html).toContain('Your next listen awaits');
    expect(html).toContain('album artwork not loaded');
    expect(html).toContain('Account connection and lyrics come later');
    expect(html).toMatch(/aria-label="Play"[^>]*disabled/);
    expect(html).toContain('Playback position');
  });

  it('escapes track titles and exposes loading cancellation and playback errors', () => {
    const html = renderToStaticMarkup(player({
      ...empty, state: 'loading',
      track: { id: 'yt:a', title: '<script>bad</script>', artist: null, album: null,
        source: 'youtube', artUrl: null, filePath: null, addedAt: 0, durationSec: 191 },
      durationSec: 191, error: { code: 'resolve', message: 'Try another track' },
    }));
    expect(html).toContain('&lt;script&gt;bad&lt;/script&gt;');
    expect(html).not.toContain('<script>');
    expect(html).toContain('aria-label="Pause playback"');
    expect(html).toContain('role="alert"');
    expect(html).toContain('3:11');
  });
});

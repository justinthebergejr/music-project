import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { PlayerSnapshot } from '../core/player/types';
import { AppShell } from './AppShell';
import { NowPlaying } from './NowPlaying';
import { SideNav } from './SideNav';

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
    const html = renderToStaticMarkup(<AppShell player={player()}
      nav={<SideNav expanded={false} onToggle={vi.fn()} route={{ name: 'home' }} onNavigate={vi.fn()}
        playlists={[]} onOpenPlaylist={vi.fn()} connected={false} />}>
      <section id="source">Source</section>
    </AppShell>);
    expect(html).toContain('aria-label="Main navigation"');
    expect(html).toContain('href="#main-content"');
    expect(html).toContain('aria-label="Now Playing"');
    expect(html).toContain('<span class="nav-label">Settings</span>');
    expect(html).toContain('--accent:#ff664d');
  });

  it('shows an honest empty state instead of fabricated history or account access', () => {
    const html = renderToStaticMarkup(player());
    expect(html).toContain('No track');
    expect(html).toContain('Artwork unavailable');
    expect(html).not.toContain('Account connection');
    expect(html).not.toContain('player-footnote');
    expect(html).not.toContain('status-pill');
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

  it('shows supplied artwork and artist but retains album only in track data', () => {
    const html = renderToStaticMarkup(player({
      ...empty, track: { id: 'yt:metadata', title: 'What You Know', artist: 'Two Door Cinema Club',
        album: 'Tourist History', artUrl: 'https://i.ytimg.com/vi/metadata/hqdefault.jpg',
        source: 'youtube', filePath: null, addedAt: 0, durationSec: 191 },
    }));
    expect(html).toContain('Two Door Cinema Club');
    expect(html).toContain('alt="Artwork for What You Know"');
    expect(html).toContain('referrerPolicy="no-referrer"');
    expect(html).not.toContain('Tourist History');
    expect(html).not.toContain('artwork-sun');
  });
});

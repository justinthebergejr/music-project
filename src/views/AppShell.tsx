import type { CSSProperties, ReactNode } from 'react';
import { CORAL_PALETTE, type ArtworkPalette } from '../core/theme/tokens';
import type { Playlist } from '../core/library/types';

/** Shared product frame. Diagnostics are content, not a second application shell. */
export function AppShell({ children, player, toolbar, status, palette = CORAL_PALETTE, onLikedSongsClick, onLibraryClick, playlists = [], trackColor }: {
  children: ReactNode; player: ReactNode; toolbar?: ReactNode; status?: ReactNode;
  palette?: ArtworkPalette;
  onLikedSongsClick?: () => void;
  onLibraryClick?: () => void;
  playlists?: (Playlist & { color?: string })[];
  trackColor?: string;
}) {
  const extractedColor = trackColor ? extractFirstColor(trackColor) : palette.accent;
  const style = {
    '--accent': extractedColor, '--on-accent': palette.onAccent, '--accent-soft': palette.accentSoft,
  } as CSSProperties;
  return (
    <div className="product-shell" style={style}>
      <a className="skip-link" href="#main-content">Skip to content</a>
      <nav className="nav-rail" aria-label="Main navigation">
        <a className="brand" href="#main-content" aria-label="Malice home">
          <Icon name="home" /> Malice
        </a>
        <div className="sidebar-section">
          <a className="rail-link" href="#home" aria-label="Home" title="Home" aria-current="page">
            <Icon name="home" /> Home
          </a>
          <button className="rail-link" onClick={onLikedSongsClick} style={{border: 'none', cursor: 'pointer', background: 'transparent'}}>
            <Icon name="checks" /> Liked Songs
          </button>
          <button className="rail-link" onClick={onLibraryClick} style={{border: 'none', cursor: 'pointer', background: 'transparent'}}>
            <Icon name="play" /> Your Library
          </button>
          <a className="rail-link" href="#equalizer" aria-label="Equalizer" title="Equalizer" style={{display: 'none'}}>
            <Icon name="sliders" />
          </a>
        </div>
        <div className="sidebar-section">
          <div className="sidebar-section-title">Playlists</div>
          {playlists.map((playlist) => (
            <div key={playlist.id} className="sidebar-playlist-item">
              <div
                className="playlist-color-square"
                style={{
                  background: (playlist as { color?: string }).color || 'linear-gradient(135deg, #2d2436 0%, #3a3240 100%)',
                }}
                aria-hidden="true"
              />
              <span>{playlist.name}</span>
            </div>
          ))}
        </div>
      </nav>
      <header className="toolbar" id="source">{toolbar}</header>
      <main className="workspace" id="main-content" tabIndex={-1}>{children}</main>
      <aside className="player-sidebar" aria-label="Now Playing" id="equalizer">{player}</aside>
      <footer className="status-bar">{status}</footer>
    </div>
  );
}

type IconName = 'home' | 'checks' | 'play' | 'pause' | 'previous' | 'next' | 'shuffle' | 'repeat' | 'folder' | 'sliders' | 'close' | 'grid' | 'list';

export function Icon({ name }: { name: IconName }) {
  const paths: Record<IconName, ReactNode> = {
    folder: <path d="M3 7V5h6l2 2h10v13H3zM8 13h8m-4-4v8" />,
    sliders: <><path d="M6 3v7m0 5v6M12 3v2m0 5v11M18 3v12m0 5v1M3 10h6m0-5h6m0 10h6" /></>,
    close: <path d="m6 6 12 12M6 18 18 6" />,
    home: <path d="m3 10 9-7 9 7v11h-6v-7H9v7H3z" />,
    checks: <><path d="m3 6 2 2 4-4M12 6h9M3 14l2 2 4-4M12 14h9M12 21h9" /></>,
    play: <path d="m8 4 12 8-12 8z" />,
    pause: <><path d="M8 4v16M16 4v16" /></>,
    previous: <><path d="M5 4v16M20 4 8 12l12 8z" /></>,
    next: <><path d="M19 4v16M4 4l12 8-12 8z" /></>,
    shuffle: <><path d="M3 5h3c5 0 7 14 12 14h3M3 19h3c2 0 4-3 6-7s4-7 6-7h3m-4-3 4 3-4 3m0 8 4 3-4 3" /></>,
    repeat: <><path d="M3 10V8a3 3 0 0 1 3-3h14l-3-3m3 3-3 3M21 14v2a3 3 0 0 1-3 3H4l3 3m-3-3 3-3" /></>,
    grid: <path d="M3 3h4v4H3zM9 3h4v4H9zM15 3h4v4h-4zM3 9h4v4H3zM9 9h4v4H9zM15 9h4v4h-4zM3 15h4v4H3zM9 15h4v4H9zM15 15h4v4h-4z" />,
    list: <path d="M5 7h14M5 12h14M5 17h14M3 7h1M3 12h1M3 17h1" />,
  };
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}

function extractFirstColor(gradient: string): string {
  // Extract first color from gradient like "linear-gradient(135deg, #E84C4C 0%, #D63E3E 100%)"
  const match = gradient.match(/#[0-9A-Fa-f]{6}/);
  return match ? match[0] : '#FF664D';
}

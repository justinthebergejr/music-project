import type { ReactNode } from 'react';

/** Shared product frame. Diagnostics are content, not a second application shell. */
export function AppShell({ children, player }: { children: ReactNode; player: ReactNode }) {
  return (
    <div className="product-shell">
      <a className="skip-link" href="#main-content">Skip to content</a>
      <nav className="nav-rail" aria-label="Main navigation">
        <a className="brand" href="#main-content" aria-label="Malice home">M</a>
        <a className="rail-link" href="#source" aria-label="Playback home" title="Playback home">
          <Icon name="home" />
        </a>
        <a className="rail-link" href="#diagnostics" aria-label="Smoke-test diagnostics" title="Smoke-test diagnostics">
          <Icon name="checks" />
        </a>
        <span className="rail-caption">P1</span>
      </nav>
      <main className="workspace" id="main-content" tabIndex={-1}>{children}</main>
      <aside className="player-sidebar" aria-label="Now Playing">{player}</aside>
    </div>
  );
}

type IconName = 'home' | 'checks' | 'play' | 'pause' | 'previous' | 'next' | 'shuffle' | 'repeat';

export function Icon({ name }: { name: IconName }) {
  const paths: Record<IconName, ReactNode> = {
    home: <path d="m3 10 9-7 9 7v11h-6v-7H9v7H3z" />,
    checks: <><path d="m3 6 2 2 4-4M12 6h9M3 14l2 2 4-4M12 14h9M12 21h9" /></>,
    play: <path d="m8 4 12 8-12 8z" />,
    pause: <><path d="M8 4v16M16 4v16" /></>,
    previous: <><path d="M5 4v16M20 4 8 12l12 8z" /></>,
    next: <><path d="M19 4v16M4 4l12 8-12 8z" /></>,
    shuffle: <><path d="M3 5h3c5 0 7 14 12 14h3M3 19h3c2 0 4-3 6-7s4-7 6-7h3m-4-3 4 3-4 3m0 8 4 3-4 3" /></>,
    repeat: <><path d="M3 10V8a3 3 0 0 1 3-3h14l-3-3m3 3-3 3M21 14v2a3 3 0 0 1-3 3H4l3 3m-3-3 3-3" /></>,
  };
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}

import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { CORAL_PALETTE, type ArtworkPalette } from '../core/theme/tokens';
import { isMac } from '../core/platform/window';

export { Icon } from './Icon';

/**
 * Shared product frame: title bar, navigation, main panel, and the persistent player.
 */
export function AppShell({ children, player, titleBar, nav, overlay, palette = CORAL_PALETTE,
  navExpanded = false, playerCollapsed = false, compact = false, playerOpen = false, miniPlayer, backdrop = null }: {
  children: ReactNode; player: ReactNode; titleBar?: ReactNode; nav?: ReactNode;
  overlay?: ReactNode; palette?: ArtworkPalette;
  navExpanded?: boolean; playerCollapsed?: boolean;
  /** Taller-than-wide layout: tabs at the bottom, the player opens as a full sheet. */
  compact?: boolean;
  playerOpen?: boolean;
  miniPlayer?: ReactNode;
  /** Cover Art Inspired: the playing cover, blurred behind the whole window. */
  backdrop?: string | null;
}) {
  const style = {
    '--accent': palette.accent, '--on-accent': palette.onAccent, '--accent-soft': palette.accentSoft,
  } as CSSProperties;
  return (
    <div className="product-shell" style={style} data-nav={navExpanded ? 'expanded' : 'rail'}
      data-player={playerCollapsed ? 'mini' : 'full'} data-mac={isMac || undefined}
      data-layout={compact ? 'compact' : undefined} data-player-open={compact && playerOpen ? true : undefined}
      data-tinted={backdrop ? true : undefined}>
      {backdrop && <Backdrop url={backdrop} />}
      <a className="skip-link" href="#main-content">Skip to content</a>
      {nav}
      {titleBar}
      <main className="workspace" id="main-content" tabIndex={-1}>{children}</main>
      <aside className="player-panel" aria-label="Now Playing" hidden={compact && !playerOpen ? true : undefined}>
        {player}
      </aside>
      {compact && miniPlayer}
      {overlay}
    </div>
  );
}

/** The last two covers: the new one fades in over the old, so a song change never flashes dark. */
function Backdrop({ url }: { url: string }) {
  const [layers, setLayers] = useState<string[]>([url]);
  useEffect(() => {
    setLayers((current) => (current[current.length - 1] === url ? current : [...current, url].slice(-2)));
  }, [url]);
  return (
    <div className="shell-backdrop" aria-hidden="true">
      {layers.map((layer) => <img key={layer} src={layer} alt="" referrerPolicy="no-referrer" />)}
    </div>
  );
}

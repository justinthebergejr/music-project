import type { CSSProperties, ReactNode } from 'react';
import { CORAL_PALETTE, type ArtworkPalette } from '../core/theme/tokens';
import { isMac } from '../core/platform/window';

export { Icon } from './Icon';

/**
 * Shared product frame: title bar, navigation, main panel, and the persistent player.
 */
export function AppShell({ children, player, titleBar, nav, overlay, palette = CORAL_PALETTE,
  navExpanded = false, playerCollapsed = false, compact = false, playerOpen = false, miniPlayer }: {
  children: ReactNode; player: ReactNode; titleBar?: ReactNode; nav?: ReactNode;
  overlay?: ReactNode; palette?: ArtworkPalette;
  navExpanded?: boolean; playerCollapsed?: boolean;
  /** Taller-than-wide layout: tabs at the bottom, the player opens as a full sheet. */
  compact?: boolean;
  playerOpen?: boolean;
  miniPlayer?: ReactNode;
}) {
  const style = {
    '--accent': palette.accent, '--on-accent': palette.onAccent, '--accent-soft': palette.accentSoft,
  } as CSSProperties;
  return (
    <div className="product-shell" style={style} data-nav={navExpanded ? 'expanded' : 'rail'}
      data-player={playerCollapsed ? 'mini' : 'full'} data-mac={isMac || undefined}
      data-layout={compact ? 'compact' : undefined} data-player-open={compact && playerOpen ? true : undefined}>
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

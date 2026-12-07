import type { MusicItem } from '../core/music/types';
import type { Route } from '../features/navigation/useNavigation';
import { Icon, LogoWordmark, type IconName } from './Icon';
import { Artwork, LikedArt } from './media';

type NavTarget = 'home' | 'library' | 'settings';

export function activeNav(route: Route): NavTarget | null {
  if (route.name === 'home' || route.name === 'settings') return route.name;
  if (route.name === 'library') return 'library';
  return null;
}

/**
 * Left navigation. Collapsed it is a rail of icons and playlist covers; expanded it adds
 * labels. Labels stay mounted and fade, so nothing pops while the column animates.
 */
export function SideNav({ expanded, onToggle, route, onNavigate, playlists, onOpenPlaylist, connected, compact = false, onNewPlaylist }: {
  expanded: boolean; onToggle: () => void; route: Route; onNavigate: (target: NavTarget) => void;
  playlists: MusicItem[]; onOpenPlaylist: (item: MusicItem) => void; connected: boolean;
  /** Bottom tab bar instead of a rail. */
  compact?: boolean;
  onNewPlaylist?: () => void;
}) {
  const active = activeNav(route);
  const item = (target: NavTarget, icon: IconName, label: string) => (
    <a className="nav-item" href={`#${target}`} aria-current={active === target ? 'page' : undefined}
      title={expanded ? undefined : label}
      onClick={(event) => { event.preventDefault(); onNavigate(target); }}>
      <Icon name={icon} /><span className="nav-label">{label}</span>
    </a>
  );
  const openPlaylist = route.name === 'collection' ? route.item.id : null;
  if (compact) {
    return (
      <nav className="tab-bar" aria-label="Main navigation">
        {item('home', 'home', 'Home')}
        {item('library', 'library', 'Library')}
        {item('settings', 'settings', 'Settings')}
      </nav>
    );
  }
  return (
    <nav className="side-nav" data-expanded={expanded || undefined} aria-label="Main navigation">
      <div className="nav-brand" data-tauri-drag-region>
        <button type="button" className="logo-button" onClick={onToggle} aria-expanded={expanded}
          aria-label={expanded ? 'Collapse sidebar' : 'Expand sidebar'} title={expanded ? 'Collapse sidebar' : 'Expand sidebar'}>
          <span className="logo-tile"><LogoWordmark /></span>
        </button>
      </div>
      <div className="nav-main">
        {item('home', 'home', 'Home')}
        {item('library', 'library', 'Library')}
      </div>
      {connected && onNewPlaylist && (
        <div className="nav-new">
          <button type="button" className="nav-item" onClick={onNewPlaylist} title={expanded ? undefined : 'New playlist'}>
            <Icon name="plus" /><span className="nav-label">New playlist</span>
          </button>
        </div>
      )}
      {connected && playlists.length > 0 && (
        <div className="nav-playlists">
          <ul aria-label="Playlists">
            {playlists.map((playlist) => (
              <li key={playlist.id}>
                <a href={`#playlist-${playlist.id}`} className="nav-playlist" title={expanded ? undefined : playlist.title}
                  aria-current={openPlaylist === playlist.id ? 'page' : undefined}
                  onClick={(event) => { event.preventDefault(); onOpenPlaylist(playlist); }}>
                  {playlist.id === 'LM' ? <LikedArt /> : <Artwork url={playlist.artUrl} />}
                  <span className="nav-label">{playlist.title}</span>
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="nav-footer">{item('settings', 'settings', 'Settings')}</div>
    </nav>
  );
}

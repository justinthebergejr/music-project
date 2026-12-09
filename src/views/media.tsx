import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { knownRating, useRatingsVersion } from '../features/account/likes';
import type { MenuEntry } from './ContextMenu';
import { createPortal } from 'react-dom';
import { highResolutionArtworkUrl, safeArtworkUrl } from '../core/library/artwork';
import type { MusicItem } from '../core/music/types';
import type { ArtistLink } from '../core/library/types';
import { formatTime } from '../core/player/formatTime';
import { Icon, PlayingBars, type IconName } from './Icon';
import { useMusic } from './MusicContext';
import { browseMusic } from '../core/platform/music';
import { useCover } from '../features/library/useCover';

/** Remote cover with a quiet fallback. Never substitutes invented art. */
export function Artwork({ url, round, large, icon = 'album', className, fallback }: {
  url: string | null; round?: boolean; large?: boolean; icon?: IconName; className?: string;
  /** Shown instead of the icon when there is no usable image (missing, or every source failed). */
  fallback?: ReactNode;
}) {
  const safe = useCover(safeArtworkUrl(url));
  return <ArtworkImage key={safe ?? 'none'} url={safe} round={round} large={large} icon={icon} className={className} fallback={fallback} />;
}

function ArtworkImage({ url, round, large, icon, className, fallback }: {
  url: string | null; round?: boolean; large?: boolean; icon: IconName; className?: string; fallback?: ReactNode;
}) {
  const [attempt, setAttempt] = useState(0);
  const high = large ? highResolutionArtworkUrl(url) : null;
  const sources = high && high !== url ? [high, url] : [url];
  const source = sources[attempt];
  if (!source && fallback) return <>{fallback}</>;
  return (
    <span className={`art${round ? ' art-round' : ''}${className ? ` ${className}` : ''}`} aria-hidden="true">
      {source ? <img src={source} alt="" loading="lazy" referrerPolicy="no-referrer"
        onError={() => setAttempt((value) => value + 1)} /> : <Icon name={icon} />}
    </span>
  );
}

export function artistItem(link: ArtistLink): MusicItem {
  return { id: link.id, kind: 'artist', title: link.name, artist: '', album: null, durationSec: 0, artUrl: null, available: true };
}

export function albumItem(id: string, title: string, artist: string, artUrl: string | null): MusicItem {
  return { id, kind: 'album', title, artist, album: null, durationSec: 0, artUrl, available: true };
}

/**
 * The artist text exactly as YouTube wrote it ("A, B & C"), with each linked artist
 * clickable. Unlinked names stay plain text.
 */
export function ArtistNames({ text, links, fallback = 'Unknown artist' }: {
  text: string | null; links?: ArtistLink[]; fallback?: string;
}) {
  const music = useMusic();
  const full = text || links?.map((link) => link.name).join(', ') || '';
  if (!full) return <>{fallback}</>;
  const parts: ReactNode[] = [];
  let cursor = 0;
  for (const link of links ?? []) {
    const at = full.indexOf(link.name, cursor);
    if (at < 0) continue;
    if (at > cursor) parts.push(full.slice(cursor, at));
    parts.push(
      <button key={`${link.id}:${at}`} type="button" className="inline-link"
        onClick={(event: MouseEvent) => { event.stopPropagation(); music.open(artistItem(link)); }}
        onDoubleClick={(event) => event.stopPropagation()}>{link.name}</button>,
    );
    cursor = at + link.name.length;
  }
  if (cursor < full.length) parts.push(full.slice(cursor));
  return <>{parts}</>;
}

/** "Artist • 1.6B plays" (home cards) as just the artist, for the player. */
export function artistOnly(text: string | null): string | null {
  if (!text) return text;
  return text.split(' \u2022 ').filter((part) => !/^[\d.,]+[KMB]?\s+(plays?|views?)$/iu.test(part.trim())).join(' \u2022 ') || text;
}

/** The pinned Liked Songs tile: an app-colored heart, not album art. */
export function LikedArt() {
  return <span className="art art-liked" aria-hidden="true"><Icon name="heart-filled" /></span>;
}

export function MediaCard({ item, subtitle, art, round }: {
  item: MusicItem; subtitle: ReactNode; art?: ReactNode; round?: boolean;
}) {
  const music = useMusic();
  const playable = item.kind === 'album' || item.kind === 'playlist';
  return (
    <div className={`media-card${round ? ' media-card-round' : ''}`} role="listitem"
      onContextMenu={(event) => music.menu(event, item)}>
      <div className="media-card-art">
        <button type="button" className="media-card-open" onClick={() => music.open(item)}
          aria-label={`Open ${item.title}`}>
          {art ?? <Artwork url={item.artUrl} round={round} icon={item.kind === 'artist' ? 'artist' : 'album'}
            fallback={item.kind === 'playlist' ? <CollageArt id={item.id} /> : undefined} />}
        </button>
        {playable && <button type="button" className="card-play" aria-label={`Play ${item.title}`}
          disabled={!music.canPlay} onClick={() => music.playCollection(item)}><Icon name="play" /></button>}
        <button type="button" className="card-more" aria-label={`More for ${item.title}`}
          onClick={(event) => music.menu(event, item)}><Icon name="more" /></button>
      </div>
      <div className="media-card-meta">
        <span className="media-card-title" title={item.title}>{item.title}</span>
        <span className="media-card-subtitle">{subtitle}</span>
      </div>
    </div>
  );
}

const MAX_COLLAGES = 200;
const collages = new Map<string, Promise<string[]>>();
let collageQueue: Promise<unknown> = Promise.resolve();

/** Up to four distinct covers from a playlist's first songs. Lookups run one at a time
 *  so they never crowd out what the user clicked. */
function collageFor(id: string): Promise<string[]> {
  let job = collages.get(id);
  if (!job) {
    if (collages.size >= MAX_COLLAGES) collages.delete(collages.keys().next().value as string);
    job = collageQueue.then(() => browseMusic(id, 'playlist')).then((page) => {
      const urls: string[] = [];
      for (const entry of page.items) {
        const url = safeArtworkUrl(entry.artUrl);
        if (url && !urls.includes(url)) urls.push(url);
        if (urls.length === 4) break;
      }
      return urls;
    }, () => []);
    collageQueue = job;
    collages.set(id, job);
  }
  return job;
}

/** Cover for a playlist or mix YouTube sends without one: a 2x2 of its songs' art,
 *  loaded once the card scrolls into view. */
function CollageArt({ id }: { id: string }) {
  const box = useRef<HTMLSpanElement>(null);
  const [urls, setUrls] = useState<string[] | null>(null);
  useEffect(() => {
    const element = box.current;
    if (!element) return;
    let active = true;
    const load = () => { void collageFor(id).then((found) => { if (active) setUrls(found); }); };
    if (typeof IntersectionObserver !== 'function') { load(); return () => { active = false; }; }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) { observer.disconnect(); load(); }
    }, { rootMargin: '200px' });
    observer.observe(element);
    return () => { active = false; observer.disconnect(); };
  }, [id]);
  if (urls && urls.length > 0 && urls.length < 4) return <Artwork url={urls[0]} />;
  return (
    <span ref={box} className={`art${urls && urls.length === 4 ? ' art-collage' : ''}`} aria-hidden="true">
      {urls && urls.length === 4
        ? urls.map((url) => <img key={url} src={url} alt="" loading="lazy" referrerPolicy="no-referrer" />)
        : <Icon name="album" />}
    </span>
  );
}

export function CardGrid({ children, round, label }: { children: ReactNode; round?: boolean; label: string }) {
  return <div className={`card-grid${round ? ' card-grid-round' : ''}`} role="list" aria-label={label}>{children}</div>;
}

export function subtitleFor(item: MusicItem): string {
  switch (item.kind) {
    case 'album': return [item.artist, item.detail].filter(Boolean).join(' · ') || 'Album';
    case 'playlist': return ['Playlist', item.artist].filter(Boolean).join(' · ');
    case 'artist': return item.detail || item.artist || 'Artist';
    default: return item.artist || 'Unknown artist';
  }
}

/** Rows for songs (and for list mode of collections). */
export function TrackList({ items, label, showAlbum = true, detail, numbered = true, liked, placeholder = false, extraMenu, source }: {
  items: MusicItem[]; label: string; showAlbum?: boolean; detail?: 'plays'; numbered?: boolean; liked?: boolean;
  /** The album, playlist or artist these rows belong to, recorded as Recently played. */
  source?: MusicItem;
  /** While loading: just the column headers, above the skeleton rows. */
  placeholder?: boolean;
  /** Menu entries that belong to this list, such as removing a row from the account's playlist. */
  extraMenu?: (item: MusicItem, index: number) => MenuEntry[];
}) {
  const music = useMusic();
  useRatingsVersion();
  // Only show columns some row has data for: some playlists carry no album names and
  // plain channel uploads no durations or play counts. A placeholder shows the usual set.
  showAlbum = showAlbum && (placeholder || items.some((item) => item.album));
  const showDetail = detail === 'plays' && items.some((item) => item.detail);
  const showTime = placeholder || items.some((item) => item.kind === 'song' && item.durationSec > 0);
  const columns = ['34px', 'minmax(0, 2fr)', showAlbum && 'minmax(0, 1.2fr)', showDetail && '72px',
    showTime && '52px', '60px'].filter(Boolean).join(' ');
  return (
    <div className="track-list" role="table" aria-label={label} style={{ '--track-columns': columns } as CSSProperties}>
      <div className="track-row track-head" role="row">
        <span role="columnheader">#</span>
        <span role="columnheader">Title</span>
        {showAlbum && <span role="columnheader" className="col-album">Album</span>}
        {showDetail && <span role="columnheader" className="col-detail">Plays</span>}
        {showTime && <span role="columnheader" className="col-time">Time</span>}
        <span role="columnheader"><span className="sr-only">Actions</span></span>
      </div>
      {placeholder && [0, 1, 2, 3, 4, 5].map((row) => (
        <div key={`skeleton-${row}`} className="track-row skeleton-track-row" role="presentation" aria-hidden="true">
          <span className="col-index"><span className="skeleton-block skeleton-index" /></span>
          <span className="col-title">
            <span className="skeleton-block skeleton-thumb" />
            <span className="skeleton-track-lines">
              <span className="skeleton-block skeleton-line" />
              <span className="skeleton-block skeleton-line skeleton-line-short" />
            </span>
          </span>
          {showAlbum && <span className="col-album"><span className="skeleton-block skeleton-line" /></span>}
          {showDetail && <span className="col-detail" />}
          {showTime && <span className="col-time"><span className="skeleton-block skeleton-time" /></span>}
          <span />
        </div>
      ))}
      {items.map((item, index) => {
        const current = item.kind === 'song' && item.id === music.currentId;
        const disabled = item.kind === 'song' && (!item.available || !music.canPlay);
        return (
          <div className="track-row" role="row" key={`${index}:${item.id}`} data-current={current || undefined}
            data-unavailable={!item.available || undefined}
            onContextMenu={(event) => music.menu(event, item, items, extraMenu?.(item, index))}
            onDoubleClick={() => { if (!disabled) activate(item, index); }}>
            <span className="col-index" role="cell">
              {current ? <PlayingBars active={music.playing} /> : <span className="index-number">{numbered ? index + 1 : ''}</span>}
              <button type="button" className="row-play" disabled={disabled} onClick={() => activate(item, index)}
                aria-label={`${item.kind === 'song' ? 'Play' : 'Open'} ${item.title}`}><Icon name="play" /></button>
            </span>
            <span className="col-title" role="cell">
              <Artwork url={item.artUrl} round={item.kind === 'artist'} />
              <span className="title-stack">
                <span className="row-title" title={item.title}>{item.title}</span>
                <span className="row-subtitle">{item.available
                  ? (item.kind === 'song' ? <ArtistNames text={item.artist} links={item.artists} /> : (item.artist || 'Unknown artist'))
                  : 'Unavailable'}</span>
              </span>
            </span>
            {showAlbum && <span className="col-album" role="cell">
              {item.album && item.albumId
                ? <button type="button" className="inline-link" onDoubleClick={(event) => event.stopPropagation()}
                    onClick={() => music.open(albumItem(item.albumId!, item.album!, item.artist, item.artUrl))}>{item.album}</button>
                : item.album ?? ''}
            </span>}
            {showDetail && <span className="col-detail" role="cell">{(item.detail ?? '').replace(/\s*plays?$/iu, '')}</span>}
            {showTime && <span className="col-time" role="cell">
              {item.kind === 'song' && item.durationSec > 0 ? formatTime(item.durationSec) : ''}
            </span>}
            <span className="col-actions" role="cell">
              {item.kind === 'song' && (liked || knownRating(item.id) === 'like')
                && <span className="liked-mark" title="Liked"><Icon name="heart-filled" /></span>}
              <button type="button" className="row-more" aria-label={`More for ${item.title}`}
                onClick={(event) => music.menu(event, item, items, extraMenu?.(item, index))}><Icon name="more" /></button>
            </span>
          </div>
        );
      })}
    </div>
  );

  function activate(item: MusicItem, index: number) {
    if (item.kind === 'song') music.playItems(items, index, false, source);
    else music.open(item);
  }
}

export interface TabOption<T extends string> { value: T; label: string; count?: string | null }

export function Segmented<T extends string>({ options, value, onChange, label }: {
  options: TabOption<T>[]; value: T; onChange: (value: T) => void; label: string;
}) {
  return (
    <div className="segmented" role="tablist" aria-label={label}>
      {options.map((option) => (
        <button key={option.value} type="button" role="tab" aria-selected={option.value === value}
          onClick={() => onChange(option.value)}>
          {option.label}{option.count ? <span className="tab-count">{option.count}</span> : null}
        </button>
      ))}
    </div>
  );
}

export type Layout = 'grid' | 'list';
export function LayoutToggle({ value, onChange }: { value: Layout; onChange: (value: Layout) => void }) {
  return (
    <div className="layout-toggle" role="group" aria-label="Layout">
      <button type="button" aria-label="Grid" aria-pressed={value === 'grid'} onClick={() => onChange('grid')}><Icon name="grid" /></button>
      <button type="button" aria-label="List" aria-pressed={value === 'list'} onClick={() => onChange('list')}><Icon name="list" /></button>
    </div>
  );
}

export function SelectMenu<T extends string>({ value, options, onChange, label, compact = false }: {
  value: T; options: { value: T; label: string }[]; onChange: (value: T) => void; label: string; compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [coords, setCoords] = useState<{ top: number; left: number; minWidth: number }>({ top: 0, left: 0, minWidth: 140 });
  const current = options.find((option) => option.value === value) ?? options[0];

  useLayoutEffect(() => {
    if (!open || !trigger.current || !menu.current) return;
    const rect = trigger.current.getBoundingClientRect();
    const menuRect = menu.current.getBoundingClientRect();
    const minWidth = Math.max(rect.width, 152);
    const width = Math.max(menuRect.width, minWidth);
    const left = Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8));
    const spaceBelow = window.innerHeight - rect.bottom - 8;
    const top = spaceBelow >= menuRect.height || rect.top < menuRect.height
      ? rect.bottom + 6
      : Math.max(8, rect.top - menuRect.height - 6);
    setCoords({ top, left, minWidth });
    const active = menu.current.querySelector<HTMLButtonElement>('[aria-selected="true"]')
      ?? menu.current.querySelector<HTMLButtonElement>('[role="option"]');
    active?.focus({ preventScroll: true });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const close = (event: Event) => {
      const target = event.target as Node | null;
      if (!trigger.current?.contains(target) && !menu.current?.contains(target)) setOpen(false);
    };
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setOpen(false);
        trigger.current?.focus({ preventScroll: true });
      }
    };
    document.addEventListener('pointerdown', close, true);
    window.addEventListener('resize', () => setOpen(false));
    window.addEventListener('blur', () => setOpen(false));
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', close, true);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const moveFocus = (step: number) => {
    const items = [...(menu.current?.querySelectorAll<HTMLButtonElement>('[role="option"]') ?? [])];
    if (!items.length) return;
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    items[(index + step + items.length) % items.length]?.focus({ preventScroll: true });
  };

  const onTriggerKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setOpen(true);
    }
  };

  const onMenuKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowDown') { event.preventDefault(); moveFocus(1); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); moveFocus(-1); }
    else if (event.key === 'Home') { event.preventDefault(); menu.current?.querySelector<HTMLButtonElement>('[role="option"]')?.focus(); }
    else if (event.key === 'End') {
      event.preventDefault();
      const items = menu.current?.querySelectorAll<HTMLButtonElement>('[role="option"]');
      items?.[items.length - 1]?.focus();
    } else if (event.key === 'Tab') { setOpen(false); }
  };

  return (
    <div className={`select-menu${compact ? ' select-menu-compact' : ''}`} data-open={open || undefined}>
      <button ref={trigger} type="button" className="select-trigger"
        aria-label={`${label}: ${current?.label ?? ''}`} aria-haspopup="listbox" aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)} onKeyDown={onTriggerKey}>
        <span>{current?.label ?? ''}</span>
        <Icon name="chevron-down" />
      </button>
      {open && createPortal(
        <div ref={menu} className="dropdown-menu" role="listbox" aria-label={label}
          style={{ top: coords.top, left: coords.left, minWidth: coords.minWidth }}
          onKeyDown={onMenuKey}>
          {options.map((option) => {
            const selected = option.value === value;
            return (
              <button key={option.value} type="button" role="option" aria-selected={selected}
                onClick={() => {
                  onChange(option.value);
                  setOpen(false);
                  trigger.current?.focus({ preventScroll: true });
                }}>
                <span>{option.label}</span>
                {selected && <Icon name="check" />}
              </button>
            );
          })}
        </div>,
        trigger.current?.closest('.product-shell, .setup') ?? document.body,
      )}
    </div>
  );
}

export function FilterField({ value, onChange, placeholder }: { value: string; onChange: (value: string) => void; placeholder: string }) {
  return (
    <label className="filter-field">
      <Icon name="search" />
      <input value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder}
        aria-label={placeholder} maxLength={100} spellCheck={false} />
    </label>
  );
}

export type SkeletonKind = 'cards' | 'round-cards' | 'tracks' | 'shelves';

/** Quiet loading / error / empty state for a section, with optional layout-matched skeletons. */
export function Status({ busy, error, empty, onRetry, skeleton }: {
  busy?: boolean; error?: string | null; empty?: string | null; onRetry?: () => void; skeleton?: SkeletonKind;
}) {
  if (busy) {
    if (skeleton === 'shelves') {
      return (
        <div className="loading-skeleton" role="status" aria-live="polite" aria-busy="true">
          <span className="sr-only">Loading…</span>
          {[0, 1].map((shelf) => (
            <div key={shelf} className="skeleton-shelf" aria-hidden="true">
              <span className="skeleton-block skeleton-heading" />
              <div className="skeleton-row">
                {[0, 1, 2, 3, 4].map((card) => (
                  <div key={card} className="skeleton-card">
                    <span className="skeleton-block skeleton-art" />
                    <span className="skeleton-block skeleton-line" />
                    <span className="skeleton-block skeleton-line skeleton-line-short" />
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      );
    }
    if (skeleton === 'cards' || skeleton === 'round-cards') {
      const round = skeleton === 'round-cards';
      return (
        <div className={`card-grid${round ? ' card-grid-round' : ''} loading-skeleton`} role="status" aria-live="polite" aria-busy="true">
          <span className="sr-only">Loading…</span>
          {[0, 1, 2, 3, 4, 5].map((card) => (
            <div key={card} className={`skeleton-card${round ? ' skeleton-card-round' : ''}`} aria-hidden="true">
              <span className={`skeleton-block skeleton-art${round ? ' skeleton-art-round' : ''}`} />
              <span className="skeleton-block skeleton-line" />
              <span className="skeleton-block skeleton-line skeleton-line-short" />
            </div>
          ))}
        </div>
      );
    }
    if (skeleton === 'tracks') {
      return (
        <div className="loading-skeleton skeleton-tracks" role="status" aria-live="polite" aria-busy="true">
          <span className="sr-only">Loading…</span>
          {[0, 1, 2, 3, 4, 5].map((row) => (
            <div key={row} className="skeleton-track" aria-hidden="true">
              <span className="skeleton-block skeleton-thumb" />
              <div className="skeleton-track-lines">
                <span className="skeleton-block skeleton-line" />
                <span className="skeleton-block skeleton-line skeleton-line-short" />
              </div>
              <span className="skeleton-block skeleton-time" />
            </div>
          ))}
        </div>
      );
    }
    return (
      <p className="view-status view-status-loading" role="status">
        <span className="inline-spinner" aria-hidden="true" />
        <span>Loading…</span>
      </p>
    );
  }
  if (error) {
    return <p className="view-status" role="status">{error}{onRetry && <button type="button" onClick={onRetry}>Retry</button>}</p>;
  }
  if (empty) return <p className="view-status" role="status">{empty}</p>;
  return null;
}

export function SectionHeader({ title, action }: { title: string; action?: ReactNode }) {
  return <div className="section-header"><h2>{title}</h2>{action}</div>;
}

export function PrimaryActions({ onPlay, onShuffle, disabled, children }: {
  onPlay: () => void; onShuffle?: () => void; disabled: boolean; children?: ReactNode;
}) {
  return (
    <div className="primary-actions">
      <button type="button" className="button-accent" onClick={onPlay} disabled={disabled}><Icon name="play" />Play</button>
      {onShuffle && <button type="button" className="button-tonal button-shuffle" onClick={onShuffle} disabled={disabled}>
        <Icon name="shuffle" />Shuffle</button>}
      {children}
    </div>
  );
}

export function countLabel(count: number, more: boolean): string {
  return `${count}${more ? '+' : ''}`;
}

export function totalDuration(items: MusicItem[]): string {
  const seconds = items.reduce((sum, item) => sum + (item.kind === 'song' ? item.durationSec : 0), 0);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.round((seconds % 3600) / 60);
  return hours ? `${hours} hr ${minutes} min` : `${minutes} min`;
}

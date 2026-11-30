import type { MusicItem, MusicPage, SearchKind } from '../core/music/types';
import { formatTime } from '../core/player/formatTime';

export function MusicBrowser({ query, onQuery, kind, onKind, page, title, collection,
  busy, error, nativeAvailable, playbackAvailable, atLimit, onSearch, onOpen, onBack,
  onCancel, onMore, onPlay, onRetry,
}: {
  query: string; onQuery: (query: string) => void;
  kind: SearchKind; onKind: (kind: SearchKind) => void;
  page: MusicPage | null; title: string; collection: boolean; busy: boolean;
  error: string | null; nativeAvailable: boolean; playbackAvailable: boolean; atLimit: boolean;
  onSearch: () => void; onOpen: (item: MusicItem) => void; onBack: () => void;
  onCancel: () => void; onMore: () => void; onPlay: (index: number) => void; onRetry: () => void;
}) {
  const playable = page?.items.some((item) => item.kind === 'song' && item.available);
  return (
    <section className="panel music-browser" id="music" aria-labelledby="music-label">
      <div className="module-header">
        <h2 id="music-label">{title}</h2>
        <div className="music-actions">
          {collection && <button type="button" onClick={onBack}>Back</button>}
          {playable && <button type="button" onClick={() => onPlay(-1)} disabled={!playbackAvailable}>Play loaded</button>}
        </div>
      </div>
      {!collection && <>
        <form className="music-search" aria-label="Music search" onSubmit={(event) => {
          event.preventDefault(); if (!busy && nativeAvailable && query.trim()) onSearch();
        }}>
          <input value={query} onChange={(event) => onQuery(event.target.value)} maxLength={200}
            aria-label="Search YouTube Music" placeholder="Search YouTube Music…" autoComplete="off" />
          <button type="submit" disabled={busy || !nativeAvailable || !query.trim()}>Search</button>
        </form>
        <div className="music-filters" role="group" aria-label="Search category">
          {(['songs', 'albums', 'playlists'] as const).map((value) => (
            <button type="button" key={value} aria-pressed={kind === value}
              onClick={() => onKind(value)}>{value[0].toUpperCase() + value.slice(1)}</button>
          ))}
        </div>
      </>}
      <div className="music-status" role="status">
        {!nativeAvailable ? 'Desktop app required' : busy ? 'Loading…' : error ?? (page?.items.length === 0 ? 'No results' : '')}
      </div>
      {busy && <button type="button" onClick={onCancel}>Cancel</button>}
      {error && !busy && <button type="button" onClick={onRetry}>Retry</button>}
      {page && <ol className="music-results" aria-label={collection ? 'Collection tracks' : 'Search results'} aria-busy={busy}>
        {page.items.map((item, index) => (
          <li key={`${index}:${item.kind}:${item.id}`}>
            <button className="music-row" type="button"
              disabled={!item.available || (item.kind === 'song' ? !playbackAvailable : busy)}
              aria-label={`${item.kind === 'song' ? 'Play' : 'Open'} ${item.title}`}
              onClick={() => item.kind === 'song' ? onPlay(index) : onOpen(item)}>
              <span className="music-thumbnail" aria-hidden="true">
                {item.artUrl && <img src={item.artUrl} alt="" loading="lazy" referrerPolicy="no-referrer"
                  onError={(event) => { event.currentTarget.hidden = true; }} />}
              </span>
              <span className="music-meta"><span>{item.title}</span><small>{item.artist || 'Unknown artist'}</small></span>
              <span className="music-duration">{!item.available ? 'Unavailable'
                : item.kind === 'song' ? formatTime(item.durationSec) : item.kind === 'album' ? 'Album' : 'Playlist'}</span>
            </button>
          </li>
        ))}
      </ol>}
      {page?.continuation && <button type="button" onClick={onMore} disabled={busy || atLimit}>
        {atLimit ? 'Result limit reached' : 'Load more'}
      </button>}
    </section>
  );
}

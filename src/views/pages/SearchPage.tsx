import { useState } from 'react';
import { searchMusic } from '../../core/platform/music';
import type { MusicPage, SearchKind } from '../../core/music/types';
import { useLoad } from '../../features/music/useLoad';
import type { SearchFilter } from '../../features/navigation/useNavigation';
import { CardGrid, MediaCard, Segmented, Status, TrackList, subtitleFor } from '../media';

type Results = Partial<Record<SearchKind, MusicPage>> & { failed?: string };
const KINDS: SearchKind[] = ['songs', 'artists', 'albums', 'playlists'];
const MAX_LOADED = 800;

export function SearchPage({ query, filter, onFilter, nativeAvailable }: {
  query: string; filter: SearchFilter; onFilter: (filter: SearchFilter) => void; nativeAvailable: boolean;
}) {
  const key = nativeAvailable && query.trim() ? `${filter}:${query.trim()}` : null;
  const { data, busy, error, retry, setData } = useLoad<Results>(key, async () => {
    if (filter !== 'all') return { [filter]: await searchMusic(query.trim(), filter) };
    const settled = await Promise.allSettled(KINDS.map((kind) => searchMusic(query.trim(), kind)));
    const results: Results = {};
    settled.forEach((outcome, index) => {
      if (outcome.status === 'fulfilled') results[KINDS[index]] = outcome.value;
      else results.failed = outcome.reason instanceof Error ? outcome.reason.message : 'Music unavailable';
    });
    if (KINDS.every((kind) => !results[kind])) throw new Error(results.failed ?? 'Music unavailable');
    return results;
  });
  const [more, setMore] = useState(false);

  const loadMore = async (kind: SearchKind) => {
    const page = data?.[kind];
    if (!page?.continuation || more) return;
    const cursor = page.continuation;
    setMore(true);
    try {
      const next = await searchMusic(query.trim(), kind, cursor);
      const seen = new Set(page.items.map((item) => item.id));
      const added = next.items.some((item) => !seen.has(item.id));
      const continuation = !next.items.length || !added || next.continuation === cursor ? null : next.continuation;
      setData({ ...data, [kind]: { items: [...page.items, ...next.items], continuation } });
    } catch { /* the button stays available to retry */ } finally {
      setMore(false);
    }
  };

  const songs = data?.songs?.items ?? [];
  const artists = data?.artists?.items ?? [];
  const albums = data?.albums?.items ?? [];
  const playlists = data?.playlists?.items ?? [];
  const nothing = data && !songs.length && !artists.length && !albums.length && !playlists.length;
  const skeleton = filter === 'songs' || filter === 'all' ? 'tracks' : filter === 'artists' ? 'round-cards' : 'cards';

  return (
    <div className="page">
      <header className="page-header"><h1>{query.trim() ? `“${query.trim()}”` : 'Search'}</h1></header>
      <Segmented label="Search category" value={filter} onChange={onFilter} options={[
        { value: 'all', label: 'All' },
        { value: 'songs', label: 'Songs' },
        { value: 'artists', label: 'Artists' },
        { value: 'albums', label: 'Albums' },
        { value: 'playlists', label: 'Playlists' },
      ]} />
      <Status busy={busy && !data} skeleton={skeleton} error={!nativeAvailable ? 'Desktop app required' : error}
        onRetry={nativeAvailable ? retry : undefined}
        empty={!query.trim() ? 'Type to search' : nothing ? 'No results' : null} />
      {filter === 'all' ? <>
        {songs.length > 0 && <section aria-labelledby="songs-results">
          <div className="section-header"><h2 id="songs-results">Songs</h2>
            {(songs.length > 6 || Boolean(data?.songs?.continuation)) && (
              <button type="button" className="text-button" onClick={() => onFilter('songs')}>Show all</button>
            )}
          </div>
          <TrackList items={songs.slice(0, 6)} label="Songs" />
        </section>}
        {artists.length > 0 && <section aria-labelledby="artists-results">
          <div className="section-header"><h2 id="artists-results">Artists</h2>
            {(artists.length > 5 || Boolean(data?.artists?.continuation)) && (
              <button type="button" className="text-button" onClick={() => onFilter('artists')}>Show all</button>
            )}
          </div>
          <CardGrid label="Artists" round>
            {artists.slice(0, 5).map((item) => <MediaCard key={item.id} item={item} round subtitle={subtitleFor(item)} />)}
          </CardGrid>
        </section>}
        {albums.length > 0 && <section aria-labelledby="albums-results">
          <div className="section-header"><h2 id="albums-results">Albums</h2>
            {(albums.length > 5 || Boolean(data?.albums?.continuation)) && (
              <button type="button" className="text-button" onClick={() => onFilter('albums')}>Show all</button>
            )}
          </div>
          <CardGrid label="Albums">{albums.slice(0, 5).map((item) => <MediaCard key={item.id} item={item} subtitle={subtitleFor(item)} />)}</CardGrid>
        </section>}
        {playlists.length > 0 && <section aria-labelledby="playlists-results">
          <div className="section-header"><h2 id="playlists-results">Playlists</h2>
            {(playlists.length > 5 || Boolean(data?.playlists?.continuation)) && (
              <button type="button" className="text-button" onClick={() => onFilter('playlists')}>Show all</button>
            )}
          </div>
          <CardGrid label="Playlists">{playlists.slice(0, 5).map((item) => <MediaCard key={item.id} item={item} subtitle={subtitleFor(item)} />)}</CardGrid>
        </section>}
        {data?.failed && <p className="view-status">{data.failed}</p>}
      </> : <>
        {filter === 'songs' && songs.length > 0 && <TrackList items={songs} label="Songs" />}
        {filter !== 'songs' && (filter === 'artists' ? artists : filter === 'albums' ? albums : playlists).length > 0 && (
          <CardGrid label={filter} round={filter === 'artists'}>
            {(filter === 'artists' ? artists : filter === 'albums' ? albums : playlists).map((item) => (
              <MediaCard key={item.id} item={item} round={filter === 'artists'} subtitle={subtitleFor(item)} />
            ))}
          </CardGrid>
        )}
        {data?.[filter]?.continuation && (data[filter]!.items.length < MAX_LOADED) && (
          <button type="button" className="load-more" onClick={() => void loadMore(filter)} disabled={more}>
            {more && <span className="inline-spinner" aria-hidden="true" />}
            {more ? 'Loading…' : 'Show more'}
          </button>
        )}
      </>}
    </div>
  );
}

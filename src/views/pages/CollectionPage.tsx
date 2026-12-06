import { useState } from 'react';
import { browseMusic } from '../../core/platform/music';
import type { MusicItem, MusicPage } from '../../core/music/types';
import { useLoad } from '../../features/music/useLoad';
import { Icon } from '../Icon';
import { Artwork, LikedArt, PrimaryActions, Status, TrackList, countLabel, totalDuration } from '../media';
import { useMusic } from '../MusicContext';
import { firstPlayable } from './LibraryPage';

const MAX_LOADED = 1000;

/** An album or playlist, including Liked Songs. */
export function CollectionPage({ item }: { item: MusicItem }) {
  const music = useMusic();
  const kind = item.kind === 'album' ? 'album' : 'playlist';
  const { data: page, busy, error, retry, setData } = useLoad<MusicPage>(`${kind}:${item.id}`, () => browseMusic(item.id, kind));
  const [more, setMore] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });
  const items = page?.items ?? [];
  const liked = item.id === 'LM';

  const loadMore = async () => {
    if (!page?.continuation || more.busy || items.length >= MAX_LOADED) return;
    const cursor = page.continuation;
    setMore({ busy: true, error: null });
    try {
      const next = await browseMusic(item.id, kind, cursor);
      const continuation = !next.items.length || next.continuation === cursor ? null : next.continuation;
      setData({ items: [...page.items, ...next.items], continuation });
      setMore({ busy: false, error: null });
    } catch (failure) {
      setMore({ busy: false, error: failure instanceof Error ? failure.message : 'Music unavailable' });
    }
  };

  return (
    <div className="page">
      <header className="collection-header" onContextMenu={(event) => music.menu(event, item)}>
        {liked ? <LikedArt /> : <Artwork url={item.artUrl} large />}
        <div className="collection-meta">
          <span className="eyebrow">{liked ? 'Playlist' : kind === 'album' ? 'Album' : 'Playlist'}</span>
          <h1>{item.title}</h1>
          <p data-loading={page ? undefined : true}>
            {[item.artist, trackCountDetail(item.detail) ? null : item.detail,
              page ? `${countLabel(items.length, Boolean(page.continuation))} songs` : '0 songs',
              page ? (items.length ? totalDuration(items) : null) : '0 min'].filter(Boolean).join(' · ')}
          </p>
        </div>
      </header>
      <PrimaryActions disabled={!music.canPlay || !items.some((entry) => entry.available)}
        onPlay={() => music.playItems(items, firstPlayable(items))}
        onShuffle={() => music.playItems(items, firstPlayable(items), true)}>
        <button type="button" className="button-tonal icon-only" aria-label={`More for ${item.title}`}
          onClick={(event) => music.menu(event, item)}><Icon name="more" /></button>
      </PrimaryActions>
      {busy && !page && <TrackList items={[]} label={item.title} showAlbum={kind === 'playlist'} liked={liked} placeholder />}
      <Status busy={false} error={error} onRetry={retry} empty={page && items.length === 0 ? 'No songs' : null} />
      {items.length > 0 && <TrackList items={items} label={item.title} showAlbum={kind === 'playlist'} liked={liked} />}
      {page?.continuation && items.length < MAX_LOADED && (
        <button type="button" className="load-more" onClick={() => void loadMore()} disabled={more.busy}>
          {more.busy && <span className="inline-spinner" aria-hidden="true" />}
          {more.busy ? 'Loading…' : more.error ?? 'Show more'}
        </button>
      )}
    </div>
  );
}

/** "15 tracks" from the card duplicates the song count shown next to it. */
function trackCountDetail(detail: string | null | undefined): boolean {
  return Boolean(detail && /^\d[\d,.]*\s+(tracks?|songs?)$/iu.test(detail.trim()));
}

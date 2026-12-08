import { useMemo, useState } from 'react';
import type { MusicItem } from '../../core/music/types';
import { LIKED_SONGS, type LibrarySection, type SectionState } from '../../features/library/useAccountLibrary';
import type { LibraryTab } from '../../features/navigation/useNavigation';
import {
  CardGrid, FilterField, LayoutToggle, LikedArt, MediaCard, PrimaryActions, Segmented, SelectMenu, Status,
  TrackList, countLabel, subtitleFor, totalDuration, type Layout,
} from '../media';
import { useMusic } from '../MusicContext';
import { Icon } from '../Icon';
import { SignInPrompt } from './SignInPrompt';

type Sort = 'recent' | 'name';

export function LibraryPage({ tab, onTab, sections, onMore, onRetry, connected, signIn }: {
  tab: LibraryTab; onTab: (tab: LibraryTab) => void;
  sections: Record<LibrarySection, SectionState>; onMore: (section: LibrarySection) => void;
  onRetry: (section: LibrarySection) => void; connected: boolean; signIn: SignInPromptProps;
}) {
  const music = useMusic();
  const [filter, setFilter] = useState('');
  const [sort, setSort] = useState<Sort>('recent');
  const [layout, setLayout] = useState<Layout>('grid');
  const section = sections[tab];

  const items = useMemo(() => {
    const needle = filter.trim().toLocaleLowerCase();
    const matching = needle ? section.items.filter((item) =>
      `${item.title} ${item.artist} ${item.album ?? ''}`.toLocaleLowerCase().includes(needle)) : section.items;
    return sort === 'name' ? [...matching].sort((a, b) => a.title.localeCompare(b.title)) : matching;
  }, [filter, section.items, sort]);

  const count = (key: LibrarySection) => sections[key].loaded
    ? countLabel(sections[key].items.length + (key === 'playlists' ? 1 : 0), Boolean(sections[key].continuation)) : null;

  if (!connected) {
    return (
      <div className="page">
        <header className="page-header"><h1>Your Library</h1></header>
        <SignInPrompt {...signIn} />
      </div>
    );
  }

  const songs = tab === 'songs';
  return (
    <div className="page">
      <header className="page-header">
        <h1>Your Library</h1>
        <button type="button" className="button-tonal" onClick={() => music.newPlaylist()}><Icon name="plus" />New playlist</button>
      </header>
      <div className="library-toolbar">
        <Segmented label="Library" value={tab} onChange={(value) => { setFilter(''); onTab(value); }} options={[
          { value: 'playlists', label: 'Playlists', count: count('playlists') },
          { value: 'songs', label: 'Songs', count: count('songs') },
          { value: 'artists', label: 'Artists', count: count('artists') },
          { value: 'albums', label: 'Albums', count: count('albums') },
        ]} />
        <div className="toolbar-end">
          <FilterField value={filter} onChange={setFilter} placeholder="Filter library" />
          <SelectMenu label="Sort" value={sort} onChange={setSort}
            options={[{ value: 'recent', label: 'Recently added' }, { value: 'name', label: 'Name' }]} />
          {!songs && <LayoutToggle value={layout} onChange={setLayout} />}
        </div>
      </div>

      {songs && section.items.length > 0 && (
        <div className="songs-summary">
          <PrimaryActions disabled={!music.canPlay || items.length === 0}
            onPlay={() => music.playItems(items, firstPlayable(items), false, LIKED_SONGS)}
            onShuffle={() => music.playItems(items, firstPlayable(items), true, LIKED_SONGS)} />
          <span className="summary-meta">
            {countLabel(section.items.length, Boolean(section.continuation))} songs · {totalDuration(section.items)}
          </span>
        </div>
      )}

      <Status busy={section.busy && !section.loaded}
        skeleton={songs || layout === 'list' ? 'tracks' : tab === 'artists' ? 'round-cards' : 'cards'}
        error={section.error} onRetry={() => onRetry(tab)}
        empty={section.loaded && !section.error && items.length === 0 && !(tab === 'playlists' && !filter)
          ? (filter ? 'No matches' : 'Nothing here yet') : null} />

      {(section.loaded || !section.busy) && (
        songs ? (items.length > 0 && <TrackList items={items} label="Liked songs" liked source={LIKED_SONGS} />)
          : layout === 'grid' ? (
            <CardGrid label={tab} round={tab === 'artists'}>
              {tab === 'playlists' && !filter && <LikedCard count={count('songs')} />}
              {items.map((item) => (
                <MediaCard key={item.id} item={item} round={tab === 'artists'} subtitle={subtitleFor(item)} />
              ))}
            </CardGrid>
          ) : (
            <TrackList items={tab === 'playlists' && !filter ? [LIKED_SONGS, ...items] : items}
              label={tab} showAlbum={false} numbered={false} />
          )
      )}

      {section.continuation && !filter && (
        <button type="button" className="load-more" onClick={() => onMore(tab)} disabled={section.busy}>
          {section.busy && <span className="inline-spinner" aria-hidden="true" />}
          {section.busy ? 'Loading…' : 'Show more'}
        </button>
      )}
    </div>
  );
}

function LikedCard({ count }: { count: string | null }) {
  return (
    <MediaCard item={LIKED_SONGS} art={<LikedArt />}
      subtitle={<><span className="pinned">Pinned</span>{count ? ` · ${count} songs` : ''}</>} />
  );
}

export function firstPlayable(items: MusicItem[]): number {
  return Math.max(0, items.findIndex((item) => item.kind === 'song' && item.available));
}

export interface SignInPromptProps { nativeAvailable: boolean; busy: boolean; phase: string; error: string | null; onConnect: () => void }

import { hasBackend } from '../../core/platform/runtime';
import { useArtistLogo } from '../../features/music/useArtistLogo';
import { useEffect, useRef, useState } from 'react';
import type { MusicArtist, MusicItem } from '../../core/music/types';
import { useArtist } from '../../features/music/useArtist';
import { formatTime } from '../../core/player/formatTime';
import { Icon } from '../Icon';
import {
  Artwork, CardGrid, LayoutToggle, MediaCard, PrimaryActions, Segmented, SelectMenu, Status, TrackList,
  type Layout,
} from '../media';
import { useMusic } from '../MusicContext';
import { useFollow } from '../../features/account/follows';
import { firstPlayable } from './LibraryPage';

type Releases = 'albums' | 'singles';

export function ArtistPage({ id, title, onDiscography }: {
  id: string; title: string; onDiscography: (releases: Releases) => void;
}) {
  const music = useMusic();
  const { data: artist, busy, error, retry } = useArtist(id);
  // Channels (no artist page on Fanart.tv) keep their text name.
  const logo = useArtistLogo(artist && artist.kind !== 'channel' ? artist.id : null, artist?.name ?? null, hasBackend());
  const [releases, setReleases] = useState<Releases>('albums');
  const [aboutOpen, setAboutOpen] = useState(false);
  const [aboutClamped, setAboutClamped] = useState(false);
  const aboutRef = useRef<HTMLParagraphElement>(null);
  const [allSongs, setAllSongs] = useState(false);
  const songs = artist?.songs ?? [];
  const songsPlaylist: MusicItem | null = artist?.songsPlaylist ? {
    id: artist.songsPlaylist, kind: 'playlist', title: artist.kind === 'channel' ? `${artist.name}: Uploads` : `${artist.name}: Songs`, artist: artist.name,
    album: null, durationSec: 0, artUrl: artist.artUrl, available: true,
  } : null;
  const list = artist ? (releases === 'albums' ? artist.albums : artist.singles) : [];
  const self: MusicItem | undefined = artist ? {
    id: artist.id, kind: 'artist', title: artist.name, artist: artist.name, album: null, durationSec: 0,
    artUrl: artist.artUrl, available: true,
  } : undefined;
  // Channels get Subscribe, artists Follow: the same YouTube subscription. The page says
  // whether it is on; else the library's artist list does; else assume not yet.
  const follow = useFollow(artist && music.connected ? artist.id : null,
    artist && music.connected ? artist.subscribed ?? music.follows(artist.id) ?? false : null, music.notify, music.libraryChanged);
  const followLabel = artist?.kind === 'channel'
    ? (follow.following ? 'Subscribed' : 'Subscribe') : (follow.following ? 'Following' : 'Follow');

  useEffect(() => {
    const el = aboutRef.current;
    if (!el || aboutOpen) return;
    const measure = () => {
      if (el.clientHeight > 0) setAboutClamped(el.scrollHeight > el.clientHeight + 2);
      else setAboutClamped((artist?.description?.length ?? 0) > 280);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [artist?.description, aboutOpen]);

  return (
    <div className="page artist-page">
      <header className="artist-hero">
        {artist?.artUrl && <Artwork url={artist.artUrl} large className="artist-hero-art" />}
        <div className="artist-hero-text">
          {artist && <ArtistBadge artist={artist} />}
          <h1 className={logo ? 'artist-logo-title' : undefined}>
            {logo ? <img className="artist-logo" src={logo} alt={artist?.name ?? title} /> : artist?.name ?? title}
          </h1>
          {artist?.subscribers && <p>{artist.subscribers} subscribers</p>}
        </div>
      </header>
      <Status busy={busy && !artist} skeleton="tracks" error={error} onRetry={retry} />
      {artist && <>
        <PrimaryActions disabled={!music.canPlay || songs.length === 0}
          onPlay={() => music.playItems(songs, firstPlayable(songs), false, self)}
          onShuffle={() => songsPlaylist ? music.playCollection(songsPlaylist, true, self) : music.playItems(songs, 0, true, self)}>
          {follow.following !== null && (
            <button type="button" className="button-tonal follow-button" aria-pressed={follow.following}
              disabled={follow.busy} onClick={() => follow.toggle(artist.name)}>
              <Icon name={follow.following ? 'check' : 'plus'} />{followLabel}
            </button>
          )}
        </PrimaryActions>

        <div className="artist-columns">
          <section className="artist-popular" aria-labelledby="popular-title">
            <div className="section-header">
              <h2 id="popular-title">{artist.kind === 'channel' ? 'Uploads' : 'Popular'}</h2>
              {songsPlaylist && songs.length >= 5
                ? <button type="button" className="text-button" onClick={() => music.open(songsPlaylist)}>Show all</button>
                : songs.length > 5 && <button type="button" className="text-button" onClick={() => setAllSongs((value) => !value)}>
                  {allSongs ? 'Show less' : 'Show all'}</button>}
            </div>
            {songs.length ? <TrackList items={allSongs ? songs : songs.slice(0, 5)} label="Popular songs" showAlbum={false} detail="plays" source={self} />
              : <p className="view-status">No songs</p>}
          </section>
          {(artist.description || artist.subscribers) && (
            <section className="about-card" aria-labelledby="about-title">
              <h2 id="about-title">About</h2>
              {artist.subscribers && <><strong className="about-stat">{artist.subscribers}</strong><span className="about-stat-label">subscribers</span></>}
              {artist.description && <>
                <p ref={aboutRef} className="about-text" data-open={aboutOpen || undefined}>{artist.description}</p>
                {(aboutClamped || aboutOpen) && (
                  <button type="button" className="text-button" onClick={() => setAboutOpen((value) => !value)}>
                    {aboutOpen ? 'Show less' : 'Show all'}
                  </button>
                )}
              </>}
            </section>
          )}
        </div>

        {artist.kind === 'channel' && <ChannelShelves artist={artist} uploads={songsPlaylist} />}
        {artist.kind !== 'channel' && (artist.albums.length > 0 || artist.singles.length > 0) && (
          <section className="artist-releases" aria-label="Releases">
            <div className="section-header">
              <Segmented label="Releases" value={releases} onChange={setReleases} options={[
                { value: 'albums', label: 'Albums', count: String(artist.albums.length) },
                { value: 'singles', label: 'Singles', count: String(artist.singles.length) },
              ]} />
              {list.length > 5 && (
                <button type="button" className="text-button" onClick={() => onDiscography(releases)}>Show all</button>
              )}
            </div>
            <CardGrid label={releases}>
              {list.slice(0, 5).map((item) => <MediaCard key={item.id} item={item} subtitle={item.detail ?? 'Album'} />)}
            </CardGrid>
          </section>
        )}
      </>}
    </div>
  );
}

/** Channels have playlists and videos instead of albums and singles. */
function ChannelShelves({ artist, uploads }: { artist: MusicArtist; uploads: MusicItem | null }) {
  const music = useMusic();
  const tabs = [
    { value: 'playlists' as const, label: 'Playlists', items: artist.playlists },
    { value: 'videos' as const, label: 'Videos', items: artist.songs },
  ].filter((tab) => tab.items.length > 0);
  const [chosen, setChosen] = useState<'playlists' | 'videos'>(tabs[0]?.value ?? 'videos');
  const [expanded, setExpanded] = useState(false);
  const tab = tabs.find((entry) => entry.value === chosen) ?? tabs[0];
  if (!tab) return null;
  const showAll = tab.value === 'videos' && uploads && tab.items.length >= 5
    ? () => music.open(uploads)
    : tab.items.length > 5 ? () => setExpanded((value) => !value) : null;
  return (
    <section className="artist-releases" aria-label="Channel">
      <div className="section-header">
        <Segmented label="Channel" value={tab.value} onChange={(value) => { setChosen(value); setExpanded(false); }}
          options={tabs.map((entry) => ({ value: entry.value, label: entry.label, count: String(entry.items.length) }))} />
        {showAll && <button type="button" className="text-button" onClick={showAll}>
          {expanded ? 'Show less' : 'Show all'}</button>}
      </div>
      <CardGrid label={tab.label}>
        {(expanded ? tab.items : tab.items.slice(0, 5)).map((item) => (
          <MediaCard key={item.id} item={item}
            subtitle={item.kind === 'song' ? (item.durationSec > 0 ? formatTime(item.durationSec) : 'Video') : 'Playlist'} />
        ))}
      </CardGrid>
    </section>
  );
}

/** What kind of page this is, and YouTube's verification, above the name. */
function ArtistBadge({ artist }: { artist: MusicArtist }) {
  if (artist.kind === 'channel') {
    return (
      <p className="artist-badge artist-badge-channel">
        <Icon name="channel" />YouTube channel{artist.verified ? ' · Verified' : ''}
      </p>
    );
  }
  return (
    <p className="artist-badge" data-verified={artist.verified ? true : undefined}>
      {artist.verified && <Icon name="verified" />}{artist.verified ? 'Verified artist' : 'Artist'}
    </p>
  );
}

type Order = 'newest' | 'oldest';

export function DiscographyPage({ id, title, initial = 'albums', onBack }: {
  id: string; title: string; initial?: Releases; onBack: () => void;
}) {
  const { data: artist, busy, error, retry } = useArtist(id);
  const [releases, setReleases] = useState<Releases>(initial);
  const [order, setOrder] = useState<Order>('newest');
  const [layout, setLayout] = useState<Layout>('grid');
  const list = artist ? (releases === 'albums' ? artist.albums : artist.singles) : [];
  const groups = byYear(list, order);

  return (
    <div className="page">
      <header className="discography-header">
        <button type="button" className="round-back" aria-label="Back to artist" onClick={onBack}><Icon name="chevron-left" /></button>
        <Artwork url={artist?.artUrl ?? null} round icon="artist" />
        <div><span className="eyebrow">{artist?.name ?? title}</span><h1>Discography</h1></div>
        <div className="toolbar-end">
          <SelectMenu label="Order" value={order} onChange={setOrder}
            options={[{ value: 'newest', label: 'Newest first' }, { value: 'oldest', label: 'Oldest first' }]} />
          <LayoutToggle value={layout} onChange={setLayout} />
        </div>
      </header>
      {artist && <Segmented label="Releases" value={releases} onChange={setReleases} options={[
        { value: 'albums', label: 'Albums', count: String(artist.albums.length) },
        { value: 'singles', label: 'Singles & EPs', count: String(artist.singles.length) },
      ]} />}
      <Status busy={busy && !artist} skeleton={layout === 'grid' ? 'cards' : 'tracks'} error={error} onRetry={retry}
        empty={artist && list.length === 0 ? 'No releases' : null} />
      {groups.map(([year, items]) => (
        <section key={year} className="year-group" aria-label={year}>
          <h2>{year}<span>{items.length} {items.length === 1 ? 'release' : 'releases'}</span></h2>
          {layout === 'grid'
            ? <CardGrid label={year}>{items.map((item) => <MediaCard key={item.id} item={item} subtitle={item.detail ?? (releases === 'albums' ? 'Album' : 'Single')} />)}</CardGrid>
            : <TrackList items={items} label={year} showAlbum={false} numbered={false} />}
        </section>
      ))}
    </div>
  );
}

function byYear(items: MusicItem[], order: Order): [string, MusicItem[]][] {
  const groups = new Map<string, MusicItem[]>();
  for (const item of items) {
    const year = item.detail && /^\d{4}$/u.test(item.detail) ? item.detail : 'Other';
    groups.set(year, [...(groups.get(year) ?? []), item]);
  }
  return [...groups].sort(([a], [b]) => a === 'Other' ? 1 : b === 'Other' ? -1 : order === 'newest' ? b.localeCompare(a) : a.localeCompare(b));
}

export type { MusicArtist };

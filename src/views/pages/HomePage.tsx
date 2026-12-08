import { useEffect, useRef, type ReactNode } from 'react';
import type { HomeShelf, MusicItem } from '../../core/music/types';
import type { useHome } from '../../features/music/useHome';
import { useRecentlyPlayed } from '../../features/music/recent';
import { Greeting } from '../Greeting';
import { Icon, PlayingBars } from '../Icon';
import { Artwork, ArtistNames, LikedArt, MediaCard, Status, subtitleFor } from '../media';
import { LIKED_SONGS } from '../../features/library/useAccountLibrary';
import { useMusic } from '../MusicContext';
import { SignInPrompt } from './SignInPrompt';
import type { SignInPromptProps } from './LibraryPage';

type HomeState = ReturnType<typeof useHome>;

/** Greeting, what was played recently on this device, and the account's YouTube Music home shelves. */
export function HomePage({ home, connected, signIn, name }: {
  home: HomeState; connected: boolean; signIn: SignInPromptProps; name: string | null;
}) {
  const recent = useRecentlyPlayed();
  const sentinel = useRef<HTMLDivElement>(null);
  const more = home.more;
  // Load further shelves as the end of the page comes into view.
  useEffect(() => {
    const target = sentinel.current;
    if (!target || !more) return;
    const observer = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) more(); },
      { rootMargin: '600px' });
    observer.observe(target);
    return () => observer.disconnect();
  }, [more]);
  return (
    <div className="page home-page">
      <header className="page-header"><Greeting name={name} /></header>

      {recent.length > 0 && (
        <CardShelf shelf={{ title: 'Recently played', strapline: null, layout: 'cards', items: recent }} />
      )}

      {!connected && <SignInPrompt {...signIn} />}

      {home.chips.length > 0 && (
        <div className="mood-chips" role="group" aria-label="Moods">
          <button type="button" aria-pressed={home.chip === null} onClick={() => home.choose(null)}>All</button>
          {home.chips.map((chip) => (
            <button key={chip.params} type="button" aria-pressed={home.chip === chip.params}
              onClick={() => home.choose(home.chip === chip.params ? null : chip.params)}>{chip.title}</button>
          ))}
        </div>
      )}

      {home.shelves.map((shelf, index) => shelf.layout === 'list'
        ? <ListShelf key={`${index}:${shelf.title}`} shelf={shelf} />
        : <CardShelf key={`${index}:${shelf.title}`} shelf={shelf} />)}

      <Status busy={home.busy} skeleton={home.shelves.length === 0 ? 'shelves' : undefined}
        error={home.error} onRetry={home.retry}
        empty={!home.busy && !home.error && home.shelves.length === 0 && signIn.nativeAvailable ? 'Nothing here yet' : null} />
      {!signIn.nativeAvailable && <p className="view-status">Desktop app required</p>}
      <div ref={sentinel} aria-hidden="true" />
    </div>
  );
}

function ShelfHeader({ shelf, children }: { shelf: HomeShelf; children?: ReactNode }) {
  return (
    <div className="section-header shelf-header">
      <div>
        {shelf.strapline && <span className="strapline">{shelf.strapline}</span>}
        <h2>{shelf.title}</h2>
      </div>
      <div className="shelf-actions">{children}</div>
    </div>
  );
}

/** Horizontally scrolling cards, with arrow buttons like YouTube Music. */
function CardShelf({ shelf }: { shelf: HomeShelf }) {
  const row = useRef<HTMLDivElement>(null);
  const scroll = (direction: number) => row.current?.scrollBy({ left: direction * row.current.clientWidth * 0.85, behavior: 'smooth' });
  return (
    <section className="home-shelf" aria-label={shelf.title}>
      <ShelfHeader shelf={shelf}>
        <button type="button" className="shelf-arrow" aria-label={`Scroll ${shelf.title} left`} onClick={() => scroll(-1)}><Icon name="chevron-left" /></button>
        <button type="button" className="shelf-arrow" aria-label={`Scroll ${shelf.title} right`} onClick={() => scroll(1)}><Icon name="chevron-right" /></button>
      </ShelfHeader>
      <div className="card-row" ref={row} role="list" aria-label={shelf.title}>
        {shelf.items.map((item) => (
          <MediaCard key={`${item.kind}:${item.id}`} item={item} round={item.kind === 'artist'} subtitle={cardSubtitle(item)}
            art={item.id === LIKED_SONGS.id ? <LikedArt /> : undefined} />
        ))}
      </div>
    </section>
  );
}

function cardSubtitle(item: MusicItem) {
  if (item.kind === 'song') return <ArtistNames text={item.artist} links={item.artists} fallback="Song" />;
  if (item.kind === 'artist') return item.detail || 'Artist';
  if (item.kind === 'playlist') return item.artist || 'Playlist';
  return subtitleFor(item);
}

/** Song rows in columns (Quick picks, Song mixes). */
function ListShelf({ shelf }: { shelf: HomeShelf }) {
  const music = useMusic();
  return (
    <section className="home-shelf" aria-label={shelf.title}>
      <ShelfHeader shelf={shelf}>
        <button type="button" className="pill-button" disabled={!music.canPlay} onClick={() => music.playItems(shelf.items, 0)}>Play all</button>
      </ShelfHeader>
      <div className="song-columns" role="list" aria-label={shelf.title}>
        {shelf.items.map((item, index) => {
          const current = item.id === music.currentId;
          return (
            <div key={`${index}:${item.id}`} className="song-tile" role="listitem" data-current={current || undefined}
              onContextMenu={(event) => music.menu(event, item, shelf.items)}
              onDoubleClick={() => { if (music.canPlay) music.playItems(shelf.items, index); }}>
              <button type="button" className="song-tile-art" disabled={!music.canPlay} aria-label={`Play ${item.title}`}
                onClick={() => music.playItems(shelf.items, index)}>
                <Artwork url={item.artUrl} />
                <span className="song-tile-overlay">{current ? <PlayingBars active={music.playing} /> : <Icon name="play" />}</span>
              </button>
              <span className="title-stack">
                <span className="row-title" title={item.title}>{item.title}</span>
                <span className="row-subtitle">
                  <ArtistNames text={item.artist} links={item.artists} />
                  {item.album ? <> · {item.album}</> : null}
                </span>
              </span>
              <button type="button" className="row-more" aria-label={`More for ${item.title}`}
                onClick={(event) => music.menu(event, item, shelf.items)}><Icon name="more" /></button>
            </div>
          );
        })}
      </div>
    </section>
  );
}

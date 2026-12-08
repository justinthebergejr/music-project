import { useState } from 'react';
import type { Track } from '../core/library/types';
import { safeArtworkUrl } from '../core/library/artwork';
import type { LyricsState } from '../features/lyrics/useLyrics';
import { useArtist } from '../features/music/useArtist';
import { Artwork, albumItem, artistItem } from './media';
import { useMusic } from './MusicContext';
import { useFollow } from '../features/account/follows';

/**
 * What the player card above doesn't already say: the album and its year, plays, writers,
 * where the audio and lyrics come from, and the lead artist. Title, artist and length are
 * in the player; what's next is in the Queue tab. Only facts the sources give.
 */
export function SongAbout({ song, lyrics }: {
  song: Track | null;
  lyrics: LyricsState;
}) {
  const music = useMusic();
  const lead = song?.artists?.[0] ?? null;
  const artist = useArtist(lead?.id && /^UC[\w-]{1,62}$/u.test(lead.id) ? lead.id : null);
  const [expanded, setExpanded] = useState(false);
  const follow = useFollow(artist.data && music.connected ? artist.data.id : null,
    artist.data && music.connected ? artist.data.subscribed ?? music.follows(artist.data.id) ?? false : null,
    music.notify, music.libraryChanged);
  const channel = artist.data?.kind === 'channel';
  if (!song) return <p className="view-status">Nothing playing</p>;
  const writers = lyrics.status === 'ready' ? lyrics.lyrics.writers : [];
  const bio = artist.data?.description?.trim() ?? '';
  const banner = safeArtworkUrl(artist.data?.artUrl ?? null);
  const facts: [string, React.ReactNode][] = [];
  if (song.album) {
    facts.push(['Album', song.albumId
      ? <button type="button" className="inline-link" onClick={() => music.open(albumItem(song.albumId!, song.album!, song.artist ?? '', song.artUrl))}>{song.album}</button>
      : song.album]);
  }
  // The artist page lists releases with their year; the song's album is usually among them.
  const release = song.albumId
    ? [...(artist.data?.albums ?? []), ...(artist.data?.singles ?? [])].find((item) => item.id === song.albumId) : undefined;
  if (release?.detail && /^\d{4}$/u.test(release.detail)) facts.push(['Released', release.detail]);
  if (song.plays) facts.push(['Plays', song.plays]);
  if (writers.length > 0) facts.push(['Writers', writers.join(', ')]);
  facts.push(['Source', song.source === 'youtube' ? 'YouTube Music' : 'Local file']);
  if (lyrics.status === 'ready' && lyrics.lyrics.lines.length > 0) {
    const sync = lyrics.lyrics.sync === 'word' ? 'word-synced' : lyrics.lyrics.sync === 'line' ? 'line-synced' : 'unsynced';
    facts.push(['Lyrics', lyrics.lyrics.source ? `${lyrics.lyrics.source}, ${sync}` : sync]);
  }

  return (
    <div className="song-about">
      <section className="about-section" aria-label="Song">
        <h2 className="queue-heading">Details</h2>
        <dl className="np-card about-facts">
          {facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
        </dl>
      </section>

      {lead && (
        <section className="about-section" aria-label="About the artist">
          <h2 className="queue-heading">About the Artist</h2>
          <div className="np-card about-artist">
            <div className="about-banner">
              {banner && <img src={banner} alt="" referrerPolicy="no-referrer" />}
              <div className="about-artist-row">
                <Artwork url={artist.data?.artUrl ?? null} round icon="artist" />
                <span className="title-stack">
                  <button type="button" className="row-title inline-link" onClick={() => music.open(artistItem(lead))}>
                    {artist.data?.name ?? lead.name}</button>
                  {artist.data?.subscribers && <span className="row-subtitle">{
                    /^[\d.,]+[KMB]?$/u.test(artist.data.subscribers) ? `${artist.data.subscribers} subscribers` : artist.data.subscribers}</span>}
                </span>
                {follow.following !== null
                  ? <button type="button" className="about-open" aria-pressed={follow.following} disabled={follow.busy}
                    onClick={() => follow.toggle(artist.data?.name ?? lead.name)}>
                    {channel ? (follow.following ? 'Subscribed' : 'Subscribe') : (follow.following ? 'Following' : 'Follow')}</button>
                  : <button type="button" className="about-open" onClick={() => music.open(artistItem(lead))}>View</button>}
              </div>
            </div>
            {artist.busy && !artist.data && <div className="lyrics-skeleton about-skeleton" role="status" aria-label="Loading artist"><span /><span /><span /></div>}
            {bio && (
              <div className="about-bio-wrap">
                <p className="about-bio" data-expanded={expanded || undefined}>{bio}</p>
                {bio.length > 240 && <button type="button" className="about-more" onClick={() => setExpanded((value) => !value)}>
                  {expanded ? 'Less' : 'More'}</button>}
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
}

import { useState } from 'react';
import type { Track, Playlist } from '../core/library/types';
import { formatTime } from '../core/player/formatTime';
import { Icon } from './AppShell';

type LibraryTab = 'playlists' | 'songs' | 'artists' | 'albums';

export function Library({
  tracks = [],
  playlists = [],
  onPlayTrack,
  onPlaylist,
}: {
  tracks?: Track[];
  playlists?: Playlist[];
  onPlayTrack?: (trackId: string) => void;
  onPlaylist?: (playlistId: string) => void;
}) {
  const [activeTab, setActiveTab] = useState<LibraryTab>('playlists');

  const songCount = tracks.length;
  const artistCount = new Set(tracks.map((t) => t.artist).filter(Boolean)).size;
  const albumCount = new Set(tracks.map((t) => t.album).filter(Boolean)).size;

  return (
    <div className="library-view">
      <div className="library-header">
        <h1>Your Library</h1>
        <button className="new-playlist-button" aria-label="Create new playlist">
          <span>+</span>
          <span>New playlist</span>
        </button>
      </div>

      <div className="library-tabs">
        <button
          className={`library-tab ${activeTab === 'playlists' ? 'active' : ''}`}
          onClick={() => setActiveTab('playlists')}
          aria-current={activeTab === 'playlists' ? 'page' : undefined}
        >
          Playlists <span className="tab-count">{playlists.length}</span>
        </button>
        <button
          className={`library-tab ${activeTab === 'songs' ? 'active' : ''}`}
          onClick={() => setActiveTab('songs')}
          aria-current={activeTab === 'songs' ? 'page' : undefined}
        >
          Songs <span className="tab-count">{songCount}</span>
        </button>
        <button
          className={`library-tab ${activeTab === 'artists' ? 'active' : ''}`}
          onClick={() => setActiveTab('artists')}
          aria-current={activeTab === 'artists' ? 'page' : undefined}
        >
          Artists <span className="tab-count">{artistCount}</span>
        </button>
        <button
          className={`library-tab ${activeTab === 'albums' ? 'active' : ''}`}
          onClick={() => setActiveTab('albums')}
          aria-current={activeTab === 'albums' ? 'page' : undefined}
        >
          Albums <span className="tab-count">{albumCount}</span>
        </button>
      </div>

      <div className="library-controls">
        <input
          type="text"
          placeholder="Filter library"
          className="library-filter"
          aria-label="Filter library"
        />
        <select className="sort-dropdown" aria-label="Sort order">
          <option>Recently added</option>
          <option>Newest first</option>
          <option>Title A-Z</option>
        </select>
        <div className="view-toggles">
          <button className="view-toggle active" aria-label="Grid view" title="Grid view">
            <Icon name="grid" />
          </button>
          <button className="view-toggle" aria-label="List view" title="List view">
            <Icon name="list" />
          </button>
        </div>
      </div>

      <div className="library-content">
        {activeTab === 'playlists' && (
          <PlaylistsGrid playlists={playlists} onPlaylist={onPlaylist} />
        )}
        {activeTab === 'songs' && (
          <SongsTable tracks={tracks} onPlayTrack={onPlayTrack} />
        )}
        {activeTab === 'artists' && (
          <ArtistsGrid tracks={tracks} />
        )}
        {activeTab === 'albums' && (
          <AlbumsGrid tracks={tracks} />
        )}
      </div>
    </div>
  );
}

function PlaylistsGrid({
  playlists,
}: {
  playlists: Playlist[];
  onPlaylist?: (playlistId: string) => void;
}) {
  if (playlists.length === 0) {
    return <div className="empty-state">No playlists yet</div>;
  }

  return (
    <div className="playlist-grid">
      {playlists.map((playlist) => (
        <div key={playlist.id} className="playlist-card">
          <div className="playlist-artwork">
            {/* Placeholder gradient artwork */}
            <div className="artwork-placeholder" />
          </div>
          <div className="playlist-info">
            <h3>{playlist.name}</h3>
            <p className="playlist-meta">
              Playlist · You · {playlist.trackIds.length} songs
            </p>
          </div>
          <button
            className="card-menu-button"
            aria-label={`Options for ${playlist.name}`}
            title="More options"
          >
            ···
          </button>
        </div>
      ))}
    </div>
  );
}

function SongsTable({
  tracks,
  onPlayTrack,
}: {
  tracks: Track[];
  onPlayTrack?: (trackId: string) => void;
}) {
  if (tracks.length === 0) {
    return <div className="empty-state">No songs yet</div>;
  }

  const totalDuration = tracks.reduce((sum, t) => sum + t.durationSec, 0);

  return (
    <div className="songs-table-container">
      <div className="songs-toolbar">
        <button className="play-all-button">
          <Icon name="play" />
          <span>Play</span>
        </button>
        <button className="shuffle-all-button">
          <Icon name="shuffle" />
          <span>Shuffle</span>
        </button>
        <span className="songs-info">
          {tracks.length} songs · {formatTime(totalDuration)}
        </span>
      </div>

      <table className="songs-table">
        <thead>
          <tr>
            <th>#</th>
            <th>Title</th>
            <th>Album</th>
            <th>Date added</th>
            <th>Time</th>
            <th aria-label="Liked"></th>
          </tr>
        </thead>
        <tbody>
          {tracks.map((track, index) => (
            <tr key={track.id} className="song-row">
              <td className="col-index">{index + 1}</td>
              <td className="col-title">
                <div className="song-artwork-mini">
                  {track.artUrl && (
                    <img src={track.artUrl} alt="" loading="lazy" />
                  )}
                </div>
                <div className="song-title-cell">
                  <button
                    className="song-title-button"
                    onClick={() => onPlayTrack?.(track.id)}
                  >
                    {track.title}
                  </button>
                  <span className="song-artist">{track.artist || 'Unknown artist'}</span>
                </div>
              </td>
              <td className="col-album">{track.album || '—'}</td>
              <td className="col-date">{formatDate(track.addedAt)}</td>
              <td className="col-time" style={{ '--time-width': '3em' } as React.CSSProperties}>
                {formatTime(track.durationSec)}
              </td>
              <td className="col-like">
                <button
                  className="like-button"
                  aria-label={`Like ${track.title}`}
                  title="Add to Liked Songs"
                >
                  ♡
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ArtistsGrid({ tracks }: { tracks: Track[] }) {
  const artistMap = new Map<string, Track>();
  for (const track of tracks) {
    if (track.artist && !artistMap.has(track.artist)) {
      artistMap.set(track.artist, track);
    }
  }

  if (artistMap.size === 0) {
    return <div className="empty-state">No artists yet</div>;
  }

  return (
    <div className="artists-grid">
      {Array.from(artistMap.entries()).map(([name, track]) => (
        <div key={name} className="artist-card">
          <div className="artist-avatar">
            {track.artUrl && (
              <img src={track.artUrl} alt={name} loading="lazy" />
            )}
          </div>
          <h3>{name}</h3>
          <p>Artist</p>
        </div>
      ))}
    </div>
  );
}

function AlbumsGrid({ tracks }: { tracks: Track[] }) {
  const albumMap = new Map<string, Track>();
  for (const track of tracks) {
    if (track.album && !albumMap.has(track.album)) {
      albumMap.set(track.album, track);
    }
  }

  if (albumMap.size === 0) {
    return <div className="empty-state">No albums yet</div>;
  }

  return (
    <div className="albums-grid">
      {Array.from(albumMap.entries()).map(([name, track]) => {
        const year = new Date(track.addedAt).getFullYear();
        const artist = track.artist || 'Unknown artist';
        return (
          <div key={name} className="album-card">
            <div className="album-artwork">
              {track.artUrl && (
                <img src={track.artUrl} alt={name} loading="lazy" />
              )}
            </div>
            <h3>{name}</h3>
            <p>{artist} · {year}</p>
          </div>
        );
      })}
    </div>
  );
}

function formatDate(timestamp: number): string {
  const now = new Date();
  const date = new Date(timestamp);

  // Same day
  if (
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  ) {
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  // This year
  if (date.getFullYear() === now.getFullYear()) {
    return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
  }

  // Any other year
  return date.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
}

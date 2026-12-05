import { useState, useEffect } from 'react';
import type { Track, Playlist } from '../core/library/types';
import { formatTime } from '../core/player/formatTime';

type LibraryTab = 'playlists' | 'songs' | 'artists' | 'albums';

interface TrackWithColor extends Track {
  color?: string;
}

interface PlaylistWithColor extends Playlist {
  color?: string;
}

export function Library({
  tracks = [],
  playlists = [],
  onPlayTrack,
  onPlaylist,
  activeTab: propActiveTab,
  onTabChange,
}: {
  tracks?: Track[] | TrackWithColor[];
  playlists?: Playlist[] | PlaylistWithColor[];
  onPlayTrack?: (trackId: string) => void;
  onPlaylist?: (playlistId: string) => void;
  activeTab?: LibraryTab;
  onTabChange?: (tab: LibraryTab) => void;
}) {
  const [activeTab, setActiveTab] = useState<LibraryTab>(propActiveTab || 'playlists');

  useEffect(() => {
    if (propActiveTab) {
      setActiveTab(propActiveTab);
    }
  }, [propActiveTab]);

  const handleTabChange = (tab: LibraryTab) => {
    setActiveTab(tab);
    onTabChange?.(tab);
  };

  const songCount = tracks.length;
  const artistCount = new Set(tracks.map((t) => t.artist).filter(Boolean)).size;
  const albumCount = new Set(tracks.map((t) => t.album).filter(Boolean)).size;

  return (
    <div className="library-view">
      <div className="library-header">
        <h1>Your Library</h1>
        <button className="new-playlist-btn" aria-label="Create new playlist">
          <span>+</span>
          <span>New playlist</span>
        </button>
      </div>

      <div className="library-tabs-nav">
        {[
          { id: 'playlists', label: 'Playlists', count: playlists.length },
          { id: 'songs', label: 'Songs', count: songCount },
          { id: 'artists', label: 'Artists', count: artistCount },
          { id: 'albums', label: 'Albums', count: albumCount },
        ].map((tab) => (
          <button
            key={tab.id}
            className={`library-tab-btn ${activeTab === tab.id ? 'active' : ''}`}
            onClick={() => handleTabChange(tab.id as LibraryTab)}
            aria-current={activeTab === tab.id ? 'page' : undefined}
          >
            {tab.label} <span className="tab-badge">{tab.count}</span>
          </button>
        ))}
      </div>

      <div className="library-toolbar">
        <input
          type="text"
          placeholder="Filter library"
          className="library-search"
          aria-label="Filter library"
          style={{ display: 'none' }}
        />
        <select className="library-sort" aria-label="Sort order">
          <option>Recently added</option>
          <option>Newest first</option>
          <option>Title A-Z</option>
        </select>
        <div className="library-view-toggle">
          <button className="view-btn grid-view active" aria-label="Grid view" title="Grid view">
            ⊞
          </button>
          <button className="view-btn list-view" aria-label="List view" title="List view">
            ☰
          </button>
        </div>
      </div>

      <div className="library-content">
        {activeTab === 'playlists' && (
          <PlaylistsView playlists={playlists} onPlaylist={onPlaylist} />
        )}
        {activeTab === 'songs' && (
          <SongsView tracks={tracks} onPlayTrack={onPlayTrack} />
        )}
        {activeTab === 'artists' && (
          <ArtistsView tracks={tracks} />
        )}
        {activeTab === 'albums' && (
          <AlbumsView tracks={tracks} />
        )}
      </div>
    </div>
  );
}

function PlaylistsView({
  playlists,
}: {
  playlists: Playlist[] | PlaylistWithColor[];
  onPlaylist?: (id: string) => void;
}) {
  if (playlists.length === 0) {
    return <div className="empty-state">No playlists</div>;
  }

  return (
    <div className="playlists-grid">
      {playlists.map((playlist) => {
        const p = playlist as PlaylistWithColor;
        return (
          <div key={playlist.id} className="playlist-item">
            <div
              className="playlist-art"
              style={{ background: p.color || 'linear-gradient(135deg, #2d2436 0%, #3a3240 100%)' }}
            >
              <div className="playlist-info">
                <h3>{playlist.name}</h3>
                <p>Playlist · You · {playlist.trackIds.length} songs</p>
              </div>
            </div>
            <button className="item-menu" aria-label={`Menu for ${playlist.name}`}>
              ···
            </button>
          </div>
        );
      })}
    </div>
  );
}

function SongsView({
  tracks,
  onPlayTrack,
}: {
  tracks: Track[] | TrackWithColor[];
  onPlayTrack?: (id: string) => void;
}) {
  if (tracks.length === 0) {
    return <div className="empty-state">No songs</div>;
  }

  const totalTime = tracks.reduce((sum, t) => sum + t.durationSec, 0);

  return (
    <div className="songs-view">
      <div className="songs-toolbar">
        <button className="play-btn">▶ Play</button>
        <button className="shuffle-btn">⤨ Shuffle</button>
        <span className="songs-meta">
          {tracks.length} songs · {formatTime(totalTime)}
        </span>
      </div>

      <table className="songs-table">
        <thead>
          <tr>
            <th></th>
            <th>Title</th>
            <th>Album</th>
            <th>Date added</th>
            <th>Time</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {tracks.map((track) => {
            const t = track as TrackWithColor;
            return (
              <tr key={track.id}>
                <td className="num">
                  <button className="play-icon-btn" title={`Play ${track.title}`} onClick={() => onPlayTrack?.(track.id)}>
                    ▶
                  </button>
                </td>
                <td className="title-cell" onClick={() => onPlayTrack?.(track.id)} style={{ cursor: 'pointer' }}>
                  <div
                    className="song-art"
                    style={{
                      background: t.color || 'linear-gradient(135deg, #2d2436 0%, #3a3240 100%)',
                    }}
                  ></div>
                  <div>
                    <div className="song-title">{track.title}</div>
                    <div className="song-artist">{track.artist || 'Unknown'}</div>
                  </div>
                </td>
                <td>{track.album || '—'}</td>
                <td className="date">
                  {new Date(track.addedAt).toLocaleDateString([], {
                    month: 'short',
                    day: 'numeric',
                  })}
                </td>
                <td className="time">{formatTime(track.durationSec)}</td>
                <td className="like-cell">
                  <button className="like-btn">♡</button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function ArtistsView({ tracks }: { tracks: Track[] | TrackWithColor[] }) {
  const artistsMap = new Map<string, Track | TrackWithColor>();
  for (const track of tracks) {
    if (track.artist && !artistsMap.has(track.artist)) {
      artistsMap.set(track.artist, track);
    }
  }

  if (artistsMap.size === 0) {
    return <div className="empty-state">No artists</div>;
  }

  return (
    <div className="artists-grid">
      {Array.from(artistsMap.entries()).map(([name, track]) => {
        const t = track as TrackWithColor;
        return (
          <div key={name} className="artist-item">
            <div
              className="artist-avatar"
              style={{
                background: t.color || 'linear-gradient(135deg, #2d2436 0%, #3a3240 100%)',
              }}
            ></div>
            <h3>{name}</h3>
            <p>Artist</p>
          </div>
        );
      })}
    </div>
  );
}

function AlbumsView({ tracks }: { tracks: Track[] | TrackWithColor[] }) {
  const albumsMap = new Map<string, Track | TrackWithColor>();
  for (const track of tracks) {
    if (track.album && !albumsMap.has(track.album)) {
      albumsMap.set(track.album, track);
    }
  }

  if (albumsMap.size === 0) {
    return <div className="empty-state">No albums</div>;
  }

  return (
    <div className="albums-grid">
      {Array.from(albumsMap.entries()).map(([name, track]) => {
        const t = track as TrackWithColor;
        return (
          <div key={name} className="album-item">
            <div
              className="album-art"
              style={{
                background: t.color || 'linear-gradient(135deg, #2d2436 0%, #3a3240 100%)',
              }}
            ></div>
            <h3>{name}</h3>
            <p>
              {track.artist} · {new Date(track.addedAt).getFullYear()}
            </p>
          </div>
        );
      })}
    </div>
  );
}

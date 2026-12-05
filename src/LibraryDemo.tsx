import { Library } from './views/Library';
import type { Track, Playlist } from './core/library/types';

interface TrackWithColor extends Track {
  color?: string;
}

const demoTracks: TrackWithColor[] = [
  {
    id: 'yt:video1',
    title: 'Afterglow Protocol',
    artist: 'Velvet Static',
    album: 'Low Light',
    durationSec: 221,
    source: 'youtube',
    artUrl: null,
    filePath: null,
    addedAt: Date.now() - 14 * 24 * 60 * 60 * 1000,
    color: 'linear-gradient(135deg, #E84C4C 0%, #D63E3E 100%)',
  },
  {
    id: 'yt:video2',
    title: 'Static Bloom',
    artist: 'Velvet Static',
    album: 'Static Bloom',
    durationSec: 242,
    source: 'youtube',
    artUrl: null,
    filePath: null,
    addedAt: Date.now() - 17 * 24 * 60 * 60 * 1000,
    color: 'linear-gradient(135deg, #E8734C 0%, #D65C3E 100%)',
  },
  {
    id: 'yt:video3',
    title: 'Paper Moons',
    artist: 'Paper Moons',
    album: 'Paper Moons',
    durationSec: 192,
    source: 'youtube',
    artUrl: null,
    filePath: null,
    addedAt: Date.now() - 23 * 24 * 60 * 60 * 1000,
    color: 'linear-gradient(135deg, #2E6BA8 0%, #1F4D7E 100%)',
  },
  {
    id: 'yt:video4',
    title: 'Glass Harbor',
    artist: 'Glass Harbor',
    album: 'Glass Harbor',
    durationSec: 178,
    source: 'youtube',
    artUrl: null,
    filePath: null,
    addedAt: Date.now() - 26 * 24 * 60 * 60 * 1000,
    color: 'linear-gradient(135deg, #2E8B6E 0%, #1F5A47 100%)',
  },
  {
    id: 'yt:video5',
    title: 'Midnight Atlas',
    artist: 'Midnight Atlas',
    album: 'Midnight Atlas',
    durationSec: 270,
    source: 'youtube',
    artUrl: null,
    filePath: null,
    addedAt: Date.now() - 33 * 24 * 60 * 60 * 1000,
    color: 'linear-gradient(135deg, #6B4E9C 0%, #4A335C 100%)',
  },
  {
    id: 'local:track1',
    title: 'Neon Orchard',
    artist: 'Neon Orchard',
    album: 'Neon Orchard',
    durationSec: 204,
    source: 'local',
    artUrl: null,
    filePath: '/Users/music/neon-orchard.mp3',
    addedAt: Date.now() - 38 * 24 * 60 * 60 * 1000,
    color: 'linear-gradient(135deg, #D4A241 0%, #A67D2F 100%)',
  },
  {
    id: 'local:track2',
    title: 'Low Tide',
    artist: 'Low Tide Club',
    album: 'Low Tide',
    durationSec: 229,
    source: 'local',
    artUrl: null,
    filePath: '/Users/music/low-tide.mp3',
    addedAt: Date.now() - 45 * 24 * 60 * 60 * 1000,
    color: 'linear-gradient(135deg, #2E8B9C 0%, #1F5A6E 100%)',
  },
];

interface PlaylistWithColor extends Playlist {
  color?: string;
}

const demoPlaylists: PlaylistWithColor[] = [
  {
    id: 'playlist-1',
    name: 'Liked Songs',
    trackIds: ['yt:video1', 'yt:video2', 'yt:video3'],
    color: 'linear-gradient(135deg, #E84C8C 0%, #D63E6E 100%)',
  },
  {
    id: 'playlist-2',
    name: 'Late Night Drive',
    trackIds: ['yt:video2', 'yt:video4', 'local:track1'],
    color: 'linear-gradient(135deg, #2E6BA8 0%, #1F4D7E 100%)',
  },
  {
    id: 'playlist-3',
    name: 'Gym Hype',
    trackIds: ['yt:video1', 'yt:video5'],
    color: 'linear-gradient(135deg, #2E8B6E 0%, #1F5A47 100%)',
  },
  {
    id: 'playlist-4',
    name: 'Focus Flow',
    trackIds: ['yt:video3', 'yt:video4', 'local:track2'],
    color: 'linear-gradient(135deg, #2E8B9C 0%, #1F5A6E 100%)',
  },
  {
    id: 'playlist-5',
    name: 'Sunday Slow',
    trackIds: ['yt:video2', 'yt:video5', 'local:track1'],
    color: 'linear-gradient(135deg, #6B4E9C 0%, #4A335C 100%)',
  },
  {
    id: 'playlist-6',
    name: 'Road Trip 2026',
    trackIds: demoTracks.map((t) => t.id),
    color: 'linear-gradient(135deg, #D4A241 0%, #A67D2F 100%)',
  },
  {
    id: 'playlist-7',
    name: 'Throwbacks',
    trackIds: ['yt:video1', 'yt:video3', 'yt:video5'],
    color: 'linear-gradient(135deg, #E8734C 0%, #D65C3E 100%)',
  },
  {
    id: 'playlist-8',
    name: 'Study Beats',
    trackIds: ['yt:video4', 'local:track2', 'yt:video2'],
    color: 'linear-gradient(135deg, #2E8B6E 0%, #1F5A47 100%)',
  },
];

export function LibraryDemo() {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh' }}>
      <Library
        tracks={demoTracks}
        playlists={demoPlaylists}
        onPlayTrack={(id) => console.log('play:', id)}
        onPlaylist={(id) => console.log('queue:', id)}
      />
    </div>
  );
}

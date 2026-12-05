import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Library } from './Library';
import type { Track, Playlist } from '../core/library/types';

describe('Library', () => {
  const mockTracks: Track[] = [
    {
      id: 'yt:video1',
      title: 'Test Song 1',
      artist: 'Test Artist',
      album: 'Test Album',
      durationSec: 180,
      source: 'youtube',
      artUrl: null,
      filePath: null,
      addedAt: Date.now(),
    },
    {
      id: 'yt:video2',
      title: 'Test Song 2',
      artist: 'Test Artist',
      album: 'Test Album',
      durationSec: 240,
      source: 'youtube',
      artUrl: null,
      filePath: null,
      addedAt: Date.now(),
    },
  ];

  const mockPlaylists: Playlist[] = [
    {
      id: 'playlist1',
      name: 'My Playlist',
      trackIds: ['yt:video1', 'yt:video2'],
    },
  ];

  it('renders library header with Your Library title', () => {
    const html = renderToStaticMarkup(<Library tracks={mockTracks} playlists={mockPlaylists} />);
    expect(html).toContain('Your Library');
  });

  it('renders all tabs with correct counts', () => {
    const html = renderToStaticMarkup(<Library tracks={mockTracks} playlists={mockPlaylists} />);
    expect(html).toContain('Playlists');
    expect(html).toContain('Songs');
    expect(html).toContain('Artists');
    expect(html).toContain('Albums');
  });

  it('shows playlists grid on default tab', () => {
    const html = renderToStaticMarkup(<Library tracks={mockTracks} playlists={mockPlaylists} />);
    expect(html).toContain('My Playlist');
    expect(html).toContain('playlists-grid');
  });

  it('renders correct number of tab count badges', () => {
    const html = renderToStaticMarkup(<Library tracks={mockTracks} playlists={mockPlaylists} />);
    // Counts should be shown in tab labels
    expect(html).toMatch(/Playlists\s+<span[^>]*tab-badge[^>]*>1<\/span>/);
    expect(html).toMatch(/Songs\s+<span[^>]*tab-badge[^>]*>2<\/span>/);
    expect(html).toMatch(/Artists\s+<span[^>]*tab-badge[^>]*>1<\/span>/);
    expect(html).toMatch(/Albums\s+<span[^>]*tab-badge[^>]*>1<\/span>/);
  });

  it('shows empty playlists state', () => {
    const html = renderToStaticMarkup(<Library tracks={[]} playlists={[]} />);
    // Active tab is playlists by default
    expect(html).toContain('No playlists');
  });

  it('shows playlist item structure', () => {
    const html = renderToStaticMarkup(<Library tracks={mockTracks} playlists={mockPlaylists} />);
    expect(html).toContain('playlists-grid');
    expect(html).toContain('playlist-item');
    expect(html).toContain('My Playlist');
  });

  it('renders new playlist button', () => {
    const html = renderToStaticMarkup(<Library tracks={mockTracks} playlists={mockPlaylists} />);
    expect(html).toContain('New playlist');
    expect(html).toContain('Create new playlist');
  });

  it('shows filter input and sort dropdown', () => {
    const html = renderToStaticMarkup(<Library tracks={mockTracks} playlists={mockPlaylists} />);
    expect(html).toContain('Filter library');
    expect(html).toContain('Recently added');
  });

  it('renders tabs as buttons with aria-current for navigation', () => {
    const html = renderToStaticMarkup(<Library tracks={mockTracks} playlists={mockPlaylists} />);
    expect(html).toContain('aria-current');
    expect(html).toContain('library-tab-btn');
  });

  it('renders with correct accessibility attributes', () => {
    const html = renderToStaticMarkup(<Library tracks={mockTracks} playlists={mockPlaylists} />);
    expect(html).toContain('aria-label');
    expect(html).toContain('library-view');
  });

  it('shows playlist track count in metadata', () => {
    const html = renderToStaticMarkup(<Library tracks={mockTracks} playlists={mockPlaylists} />);
    expect(html).toContain('2 songs');
  });
});

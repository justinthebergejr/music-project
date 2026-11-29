import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ invoke: vi.fn() }));

vi.mock('@tauri-apps/api/core', () => ({ invoke: mocks.invoke }));

import { keepPathsForTrack, resolveTrackSource, resolveYouTubeTrack, retainResolvedSources } from './media';

beforeEach(() => {
  mocks.invoke.mockReset();
});

describe('media resolution cache', () => {
  it('retains artist, album, and artwork in the Track returned by the resolver', async () => {
    mocks.invoke.mockResolvedValue({
      url: 'http://127.0.0.1/m/token/metadata', path: '/cache/metadata.m4a',
      title: 'What You Know', duration: 191, video_id: 'metadata',
      artist: 'Two Door Cinema Club', album: 'Tourist History',
      art_url: 'https://yt3.googleusercontent.com/music-cover',
    });
    const track = await resolveYouTubeTrack('https://music.youtube.com/watch?v=metadata');
    expect(track.artist).toBe('Two Door Cinema Club');
    expect(track.album).toBe('Tourist History');
    expect(track.artUrl).toBe('https://yt3.googleusercontent.com/music-cover');
    await resolveTrackSource(track);
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
  });

  it('normalizes absent music fields and rejects unsafe artwork without breaking playback', async () => {
    mocks.invoke.mockResolvedValue({
      url: 'http://127.0.0.1/m/token/missing', path: '/cache/missing.m4a',
      title: 'Video title', duration: 100, video_id: 'missing',
      artist: 'NA', album: ' ', art_url: 'https://example.com/tracker.jpg',
    });
    const track = await resolveYouTubeTrack('https://youtube.com/watch?v=missing');
    expect(track.artist).toBeNull();
    expect(track.album).toBeNull();
    expect(track.artUrl).toBeNull();
    expect(await resolveTrackSource(track)).toBe('http://127.0.0.1/m/token/missing');
  });

  it('resolves a YouTube track once and protects its cache path', async () => {
    mocks.invoke.mockResolvedValue({
      url: 'http://127.0.0.1/m/token/1',
      title: 'A track',
      duration: 191.4,
      video_id: 'abc123',
      path: '/cache/abc123.m4a',
    });

    const track = await resolveYouTubeTrack('https://www.youtube.com/watch?v=abc123');

    expect(track.id).toBe('yt:abc123');
    expect(track.durationSec).toBeCloseTo(191.4);
    expect(keepPathsForTrack(track)).toEqual(['/cache/abc123.m4a']);

    const url = await resolveTrackSource(track);
    expect(url).toBe('http://127.0.0.1/m/token/1');
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
  });

  it('drops unprotected sources after eviction so a deleted file is not reused', async () => {
    mocks.invoke.mockResolvedValue({
      url: 'http://127.0.0.1/m/token/2',
      title: 'Another track',
      duration: 120,
      video_id: 'def456',
      path: '/cache/def456.m4a',
    });

    const track = await resolveYouTubeTrack('https://www.youtube.com/watch?v=def456');
    expect(keepPathsForTrack(track)).toEqual(['/cache/def456.m4a']);

    retainResolvedSources(['/cache/something-else.m4a']);
    expect(keepPathsForTrack(track)).toEqual([]);

    mocks.invoke.mockClear();
    await resolveTrackSource(track);
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
  });
});

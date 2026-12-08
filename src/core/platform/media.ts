import { invoke } from '@tauri-apps/api/core';
import { localTrackId, videoIdFromTrackId, youtubeTrackId } from '../library/ids';
import type { Track } from '../library/types';
import { safeArtworkUrl } from '../library/artwork';

/**
 * The native seam for turning a Track into a loopback URL.
 *
 * This is the only module that knows the command names; PlayerController only sees
 * `resolveSource(track) -> Promise<string>`. No media server contract changes are needed.
 */

interface ResolvedTrackResponse {
  url: string;
  title: string;
  duration: number;
  video_id: string;
  path: string;
  artist?: string | null;
  album?: string | null;
  art_url?: string | null;
  resolve_ms?: number;
  artwork_ms?: number;
}

interface StreamTrackResponse {
  url: string;
  path: string;
  via: 'cache' | 'fast' | 'stream' | 'pipe' | 'download';
  resolveMs: number;
  durationSec?: number | null;
}

interface ResolvedSource {
  url: string;
  path: string | null;
  /** Still downloading as it plays: Rust may stop it if the listener skips past the song. */
  growing?: boolean;
}

/** A resolve already performed for metadata (title/duration) is reused by playTrack. */
const resolvedSources = new Map<string, ResolvedSource>();

/** Resolve a YouTube URL, producing the Track metadata the duration policy depends on. */
export async function resolveYouTubeTrack(url: string): Promise<Track> {
  const result = await invoke<ResolvedTrackResponse>('resolve_track', { url });
  const id = youtubeTrackId(result.video_id);

  const track: Track = {
    id,
    title: result.title,
    artist: metadataText(result.artist),
    album: metadataText(result.album),
    durationSec: finiteDuration(result.duration),
    source: 'youtube',
    artUrl: safeArtworkUrl(result.art_url),
    filePath: null,
    addedAt: Date.now(),
  };

  resolvedSources.set(id, { url: result.url, path: result.path ?? null });
  return track;
}

/**
 * Canonicalize a picked file, register it for playback, and build a local Track.
 *
 * The id hashes the canonical path, not the dialog's spelling of it. The path is
 * canonicalized in Rust so symlinks and `..` cannot create two ids for one file.
 */
export async function importLocalTrack(path: string): Promise<Track> {
  const canonicalPath = await invoke<string>('canonicalize_local_file', { path });
  const url = await invoke<string>('register_local_file', { path: canonicalPath });
  const id = await localTrackId(canonicalPath);

  const track: Track = {
    id,
    title: basename(canonicalPath),
    artist: null,
    album: null,
    durationSec: 0,
    source: 'local',
    artUrl: null,
    filePath: canonicalPath,
    addedAt: Date.now(),
  };

  resolvedSources.set(id, { url, path: canonicalPath });
  return track;
}

/** Requests on their way, so a prefetch doesn't ask again for a song being played. */
const pending = new Map<string, Promise<string>>();

/** PlayerController's resolver. Reuses a recent resolution when one exists. */
/** Lengths reported by stream lookups, for tracks that came without one. */
const durations = new Map<string, number>();

export function sourceDuration(trackId: string): number {
  return durations.get(trackId) ?? 0;
}

export async function resolveTrackSource(track: Track): Promise<string> {
  // A finished file is reused as is. A download in progress is asked for again: Rust hands
  // back the same stream at once if it is still going, or starts it again if a skip
  // stopped it. Asking again (rather than joining a request already on its way) also tells
  // Rust this song is the one wanted now, so a quick skip away and back doesn't leave the
  // first request thinking it was skipped.
  const cached = resolvedSources.get(track.id);
  if (cached && !cached.growing) return cached.url;
  const request = resolveFresh(track).finally(() => { if (pending.get(track.id) === request) pending.delete(track.id); });
  pending.set(track.id, request);
  return request;
}

/**
 * Start fetching a song that is likely next, so pressing Next (or the end of the current
 * song) plays at once. Errors are ignored here; playing it later simply asks again.
 */
export function prefetchTrackSource(track: Track | null | undefined): void {
  if (!track || track.source !== 'youtube' || resolvedSources.has(track.id) || pending.has(track.id)) return;
  // Not registered in `pending`: playing the song later must be free to use the full
  // download fallback, which a prefetch never does.
  resolveFresh(track, true).catch(() => undefined);
}

async function resolveFresh(track: Track, prefetch = false): Promise<string> {
  if (track.source === 'youtube') {
    const videoId = videoIdFromTrackId(track.id);
    // Cache hit, else progressive stream (plays after the first chunk), else Rust falls
    // back to the full yt-dlp download by itself.
    const result = await invoke<StreamTrackResponse>('stream_track', { videoId, prefetch });
    console.info(`[player] ${result.via} ready in ${result.resolveMs}ms`);
    resolvedSources.set(track.id, {
      url: result.url, path: result.path ?? null, growing: result.via !== 'cache' && result.via !== 'download',
    });
    if (result.durationSec && result.durationSec > 0) durations.set(track.id, result.durationSec);
    return result.url;
  }

  if (!track.filePath) throw new Error('local track has no file path');
  const url = await invoke<string>('register_local_file', { path: track.filePath });
  resolvedSources.set(track.id, { url, path: track.filePath });
  return url;
}

/**
 * Paths that must survive cache eviction. Local files live outside the cache, but the
 * resolved YouTube file is in it and must not be deleted while it is playing.
 */
export function keepPathsForTrack(track: Track | null): string[] {
  if (!track) return [];
  const paths = new Set<string>();
  if (track.filePath) paths.add(track.filePath);
  const cached = resolvedSources.get(track.id);
  if (cached?.path) paths.add(cached.path);
  return [...paths];
}

/** Conservative fallback for older native binaries that do not report exact deletions. */
export function retainResolvedSources(keepPaths: string[]): void {
  const keep = new Set(keepPaths);
  for (const [id, source] of resolvedSources) {
    if (!source.path || !keep.has(source.path)) resolvedSources.delete(id);
  }
}

/** Invalidate only files Rust actually deleted, not every non-playing track. */
export function forgetResolvedSources(evictedPaths: string[]): void {
  const evicted = new Set(evictedPaths);
  for (const [id, source] of resolvedSources) {
    if (source.path && evicted.has(source.path)) resolvedSources.delete(id);
  }
}

function finiteDuration(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

function basename(path: string): string {
  const name = path.split(/[\\/]/).pop();
  return name && name.length > 0 ? name : 'local file';
}

function metadataText(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  return text && text !== 'NA' ? text : null;
}

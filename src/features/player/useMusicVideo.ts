import { useCallback, useEffect, useState } from 'react';
import { musicVideoFor, videoStream } from '../../core/platform/music';
import type { Track } from '../../core/library/types';

export type VideoStatus = 'off' | 'finding' | 'loading' | 'ready' | 'none' | 'error';

// Shared by the hook and the queue prefetch, so a video looked up and started while the
// previous song plays is there at once when its song begins.
const lookups = new Map<string, string | null>();
const pendingLookups = new Map<string, Promise<string | null>>();
const streams = new Map<string, { at: number; request: Promise<string> }>();
/** A started stream is reused for a while; after that the media server may have moved on. */
const STREAM_REUSE_MS = 10 * 60_000;

function songId(track: Track | null | undefined): string | null {
  return track?.source === 'youtube' && track.id.startsWith('yt:') ? track.id.slice(3) : null;
}

function lookUp(track: Track, id: string): Promise<string | null> {
  if (lookups.has(id)) return Promise.resolve(lookups.get(id) ?? null);
  let request = pendingLookups.get(id);
  if (!request) {
    request = musicVideoFor(id, track.title, track.artist ?? '').catch(() => null).then((videoId) => {
      lookups.set(id, videoId);
      pendingLookups.delete(id);
      return videoId;
    });
    pendingLookups.set(id, request);
  }
  return request;
}

function startStream(videoId: string): Promise<string> {
  const kept = streams.get(videoId);
  if (kept && Date.now() - kept.at < STREAM_REUSE_MS) return kept.request;
  const request = videoStream(videoId);
  // A failure is not remembered: the next attempt asks again.
  request.catch(() => { if (streams.get(videoId)?.request === request) streams.delete(videoId); });
  streams.set(videoId, { at: Date.now(), request });
  return request;
}

/**
 * For the queue's next song in video mode: find its music video and start that stream.
 * Resolves to the video's ID once the stream is serving, or null when the song has none
 * (or it would not start), so the caller prefetches the song's own audio instead.
 */
export async function prefetchMusicVideo(track: Track | null | undefined): Promise<string | null> {
  const id = songId(track);
  if (!id || !track) return null;
  const videoId = await lookUp(track, id);
  if (!videoId) return null;
  try {
    await startStream(videoId);
    return videoId;
  } catch {
    return null;
  }
}

/** The song's music video when its stream was already started ahead of time. */
export async function warmVideoFor(track: Track | null | undefined): Promise<string | null> {
  const id = songId(track);
  const videoId = id ? lookups.get(id) : null;
  const stream = videoId ? streams.get(videoId) : undefined;
  if (!videoId || !stream || Date.now() - stream.at >= STREAM_REUSE_MS) return null;
  try { await stream.request; return videoId; } catch { return null; }
}

/**
 * Every song is checked for a music video, whether or not video mode is on, so the video
 * button can be disabled ahead of time. The stream itself loads only in video mode and is
 * served by the local media server. Lookups and started streams are cached.
 */
export function useMusicVideo(track: Track | null, enabled: boolean) {
  const id = songId(track);
  const [found, setFound] = useState<{ id: string; videoId: string | null } | null>(null);
  const [stream, setStream] = useState<{ videoId: string; url: string | null; failed: boolean } | null>(null);

  useEffect(() => {
    if (!id || !track || lookups.has(id)) return;
    let active = true;
    void lookUp(track, id).then((videoId) => { if (active) setFound({ id, videoId }); });
    return () => { active = false; };
    // The track object changes identity on every snapshot; the ID is the identity.
  }, [id]);

  const cached = id && lookups.has(id) ? { id, videoId: lookups.get(id) ?? null } : null;
  const lookup = cached ?? (found && found.id === id ? found : null);
  const videoId = enabled ? lookup?.videoId ?? null : null;

  useEffect(() => {
    if (!videoId) return;
    let active = true;
    startStream(videoId).then((url) => {
      if (active) setStream({ videoId, url, failed: false });
    }).catch(() => {
      if (active) setStream({ videoId, url: null, failed: true });
    });
    return () => { active = false; };
  }, [videoId]);

  /** The stream would not play (error or no picture): show the cover instead. */
  const fail = useCallback((url: string) => {
    setStream((current) => {
      if (current?.url !== url) return current;
      streams.delete(current.videoId);
      return { ...current, url: null, failed: true };
    });
  }, []);

  /** True or false once the lookup is done; null while it runs (or for local files: false). */
  const available: boolean | null = !track ? null : !id ? false : lookup ? lookup.videoId !== null : null;
  let status: VideoStatus;
  let url: string | null = null;
  if (!enabled || !track) status = 'off';
  else if (available === false) status = 'none';
  else if (!lookup) status = 'finding';
  else if (!stream || stream.videoId !== lookup.videoId) status = 'loading';
  else if (stream.failed || !stream.url) status = 'error';
  else { status = 'ready'; url = stream.url; }
  return { status, url, videoId: lookup?.videoId ?? null, available, fail };
}

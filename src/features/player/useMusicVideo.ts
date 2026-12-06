import { useCallback, useEffect, useRef, useState } from 'react';
import { musicVideoFor, videoStream } from '../../core/platform/music';
import type { Track } from '../../core/library/types';

export type VideoStatus = 'off' | 'finding' | 'loading' | 'ready' | 'none' | 'error';

/**
 * Every song is checked for a music video, whether or not video mode is on, so the video
 * button can be disabled ahead of time. The stream itself loads only in video mode and is
 * served by the local media server. Lookups are cached per track.
 */
export function useMusicVideo(track: Track | null, enabled: boolean) {
  const lookups = useRef(new Map<string, string | null>());
  const id = track?.source === 'youtube' && track.id.startsWith('yt:') ? track.id.slice(3) : null;
  const [found, setFound] = useState<{ id: string; videoId: string | null } | null>(null);
  const [stream, setStream] = useState<{ videoId: string; url: string | null; failed: boolean } | null>(null);

  useEffect(() => {
    if (!id || !track || lookups.current.has(id)) return;
    let active = true;
    musicVideoFor(id, track.title, track.artist ?? '').catch(() => null).then((videoId) => {
      lookups.current.set(id, videoId);
      if (active) setFound({ id, videoId });
    });
    return () => { active = false; };
    // The track object changes identity on every snapshot; the ID is the identity.
  }, [id]);

  const cached = id && lookups.current.has(id) ? { id, videoId: lookups.current.get(id) ?? null } : null;
  const lookup = cached ?? (found && found.id === id ? found : null);
  const videoId = enabled ? lookup?.videoId ?? null : null;

  useEffect(() => {
    if (!videoId) return;
    let active = true;
    videoStream(videoId).then((url) => {
      if (active) setStream({ videoId, url, failed: false });
    }).catch(() => {
      if (active) setStream({ videoId, url: null, failed: true });
    });
    return () => { active = false; };
  }, [videoId]);

  /** The stream would not play (error or no picture): show the cover instead. */
  const fail = useCallback((url: string) => {
    setStream((current) => current?.url === url ? { ...current, url: null, failed: true } : current);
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

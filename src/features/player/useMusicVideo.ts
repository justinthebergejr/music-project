import { useCallback, useEffect, useRef, useState } from 'react';
import { musicVideoFor, videoStream } from '../../core/platform/music';
import type { Track } from '../../core/library/types';

export type VideoStatus = 'off' | 'finding' | 'loading' | 'ready' | 'none' | 'error';

/**
 * The music video for the current track while video mode is on. Lookups are cached per
 * track; the stream itself is served by the local media server.
 */
export function useMusicVideo(track: Track | null, enabled: boolean) {
  const [state, setState] = useState<{ key: string | null; status: VideoStatus; url: string | null; videoId?: string | null }>(
    { key: null, status: 'off', url: null });
  const lookups = useRef(new Map<string, string | null>());

  const id = track?.source === 'youtube' && track.id.startsWith('yt:') ? track.id.slice(3) : null;
  const key = enabled && track ? track.id : null;

  useEffect(() => {
    if (!key) { setState({ key: null, status: 'off', url: null }); return; }
    if (!id || !track) { setState({ key, status: 'none', url: null }); return; }
    let active = true;
    const run = async () => {
      let videoId = lookups.current.get(id);
      if (videoId === undefined) {
        setState({ key, status: 'finding', url: null });
        videoId = await musicVideoFor(id, track.title, track.artist ?? '');
        lookups.current.set(id, videoId);
      }
      if (!active) return;
      if (!videoId) { setState({ key, status: 'none', url: null }); return; }
      setState({ key, status: 'loading', url: null });
      const url = await videoStream(videoId);
      if (active) setState({ key, status: 'ready', url, videoId });
    };
    run().catch(() => { if (active) setState({ key, status: 'error', url: null }); });
    return () => { active = false; };
    // The track object changes identity on every snapshot; the key is the identity.
  }, [key, id]);

  /** The stream would not play (error or no picture): show the cover instead. */
  const fail = useCallback((url: string) => {
    setState((current) => current.url === url ? { key: current.key, status: 'error', url: null } : current);
  }, []);

  const current = state.key === key ? state : { key, status: (key ? 'finding' : 'off') as VideoStatus, url: null };
  return { ...current, fail };
}

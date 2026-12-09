import { useEffect, useRef } from 'react';
import type { Track } from '../../core/library/types';
import type { PlayerSnapshot } from '../../core/player/types';
import { highResolutionArtworkUrl, safeArtworkUrl } from '../../core/library/artwork';

interface Controls {
  play: () => void;
  pause: () => void;
  previous: () => void;
  next: () => void;
  seek: (seconds: number) => void;
}

/**
 * Tells the system what is playing (Media Session API), so phone lock screens, Control
 * Center, Bluetooth buttons and media keys show the song and get previous/next instead
 * of ±10 s. A no-op where the browser has no media session.
 */
export function useMediaSession(snapshot: PlayerSnapshot, song: Track | null, controls: Controls, rate = 1) {
  const session = typeof navigator !== 'undefined' && 'mediaSession' in navigator ? navigator.mediaSession : null;
  const latest = useRef(controls);
  latest.current = controls;

  // What is playing.
  const id = song?.id ?? null;
  useEffect(() => {
    if (!session || typeof MediaMetadata === 'undefined') return;
    if (!song) { session.metadata = null; return; }
    const art = highResolutionArtworkUrl(song.artUrl) ?? safeArtworkUrl(song.artUrl);
    session.metadata = new MediaMetadata({
      title: song.title,
      artist: song.artists?.length ? song.artists.map((link) => link.name).join(', ') : (song.artist ?? '').split(' • ')[0],
      album: song.album ?? '',
      artwork: art ? [{ src: art, sizes: '512x512' }] : [],
    });
    // The track object changes identity on every snapshot; its ID and art are the identity.
  }, [session, id, song?.artUrl]);

  // Buttons. Setting seek ±10 s to null makes iOS show previous/next instead.
  useEffect(() => {
    if (!session) return;
    const set = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
      try { session.setActionHandler(action, handler); } catch { /* not supported here */ }
    };
    set('play', () => latest.current.play());
    set('pause', () => latest.current.pause());
    set('previoustrack', () => latest.current.previous());
    set('nexttrack', () => latest.current.next());
    set('seekto', (details) => { if (typeof details.seekTime === 'number') latest.current.seek(details.seekTime); });
    set('seekbackward', null);
    set('seekforward', null);
    return () => {
      for (const action of ['play', 'pause', 'previoustrack', 'nexttrack', 'seekto'] as MediaSessionAction[]) set(action, null);
    };
  }, [session]);

  // Playing or paused, and where in the song.
  const { state, positionSec, durationSec } = snapshot;
  useEffect(() => {
    if (!session) return;
    session.playbackState = state === 'playing' || state === 'loading' ? 'playing' : song ? 'paused' : 'none';
  }, [session, state, song]);
  const second = Math.floor(positionSec);
  useEffect(() => {
    if (!session || typeof session.setPositionState !== 'function' || !(durationSec > 0)) return;
    try {
      session.setPositionState({ duration: durationSec, position: Math.min(Math.max(0, positionSec), durationSec), playbackRate: rate });
    } catch { /* invalid state during a track change */ }
    // Once a second is plenty: the system keeps the clock running between updates.
  }, [session, second, durationSec, state, rate]);
}

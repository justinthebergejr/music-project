import { useEffect, useRef } from 'react';

const SYNC_MS = 100;
/** Past this, nudging the rate would take too long: jump instead. */
const SEEK_DRIFT = 0.6;
/** Within this, leave the video alone (well under a frame pair at 30fps). */
const IN_SYNC = 0.04;
/** A video seek takes a moment to decode; land a little ahead so it arrives in sync. */
const SEEK_LEAD = 0.15;
const MAX_RATE_CHANGE = 0.1;

/**
 * Muted video layer that follows what is being heard. It never produces sound and never
 * touches the audio graph: the player's audio stays the single source of playback.
 * Small drift is corrected by easing the playback rate; only large gaps seek.
 */
export function MusicVideo({ url, playing, currentTime }: { url: string; playing: boolean; currentTime: () => number }) {
  const video = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const element = video.current;
    if (!element) return;
    const sync = () => {
      if (playing && element.paused) void element.play().catch(() => undefined);
      if (!playing && !element.paused) element.pause();
      const target = currentTime();
      if (!Number.isFinite(target) || element.readyState < 1 || element.seeking) return;
      const drift = target - element.currentTime; // positive: video is behind
      if (Math.abs(drift) > SEEK_DRIFT || !playing) {
        if (Math.abs(drift) > IN_SYNC) element.currentTime = Math.max(0, target + (playing ? SEEK_LEAD : 0));
        element.playbackRate = 1;
      } else if (Math.abs(drift) > IN_SYNC) {
        element.playbackRate = 1 + Math.max(-MAX_RATE_CHANGE, Math.min(MAX_RATE_CHANGE, drift * 0.8));
      } else {
        element.playbackRate = 1;
      }
    };
    sync();
    const timer = window.setInterval(sync, SYNC_MS);
    element.addEventListener('loadedmetadata', sync);
    return () => { window.clearInterval(timer); element.removeEventListener('loadedmetadata', sync); };
  }, [url, playing, currentTime]);

  return <video ref={video} className="music-video" src={url} muted playsInline preload="auto" aria-label="Music video" />;
}

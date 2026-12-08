import { useEffect, useRef, useState } from 'react';

const SYNC_MS = 100;
/** Past this, nudging the rate would take too long: jump instead. */
const SEEK_DRIFT = 0.6;
/** Within this, leave the video alone (well under a frame pair at 30fps). */
const IN_SYNC = 0.04;
/** A video seek takes a moment to decode; land a little ahead so it arrives in sync. */
const SEEK_LEAD = 0.15;
const MAX_RATE_CHANGE = 0.1;
/** No picture this long after it should be playing: treat the video as failed. */
const STALL_MS = 12_000;
const RETRIES = 2;
const RETRY_MS = 400;

/**
 * Muted video layer that follows what is being heard. It never produces sound and never
 * touches the audio graph: the player's audio stays the single source of playback.
 * Small drift is corrected by easing the playback rate; only large gaps seek.
 */
export function MusicVideo({ url, playing, currentTime, rate = 1, onReady, onFailed }: {
  url: string; playing: boolean; currentTime: () => number;
  /** The listener's playback speed; drift correction eases around it. */
  rate?: number;
  /** First frame decoded: the picture is really there. */
  onReady?: (url: string) => void;
  /** Error, or no picture for `STALL_MS`: the caller falls back to the cover. */
  onFailed?: (url: string) => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const callbacks = useRef({ onReady, onFailed });
  callbacks.current = { onReady, onFailed };
  /** Fade the picture in over whatever is behind it (cover or held frame) once it really exists. */
  const [shown, setShown] = useState<string | null>(null);

  useEffect(() => {
    const element = video.current;
    if (!element) return;
    let settled = false;
    let retries = 0;
    let retry: number | undefined;
    const ready = () => { if (!settled) { settled = true; setShown(url); callbacks.current.onReady?.(url); } };
    const failed = () => { if (!settled) { settled = true; callbacks.current.onFailed?.(url); } };
    // A hand-off between views can briefly have two players on one stream; a fresh load
    // usually clears it, so retry quietly before calling the video unavailable.
    const errored = () => {
      if (settled) return;
      if (retries >= RETRIES) { failed(); return; }
      retries += 1;
      window.clearTimeout(retry);
      retry = window.setTimeout(() => { if (!settled) element.load(); }, RETRY_MS * retries);
    };
    if (element.readyState >= 2) ready();
    // The picture's own shape, so an expanded view can size and round the picture itself.
    const shape = () => {
      if (!element.videoWidth || !element.videoHeight) return;
      const ratio = String(element.videoWidth / element.videoHeight);
      element.style.setProperty('--ar', ratio);
      // Siblings (the theater's controls) size themselves to the picture too.
      element.parentElement?.style.setProperty('--video-ar', ratio);
    };
    shape();
    element.addEventListener('loadedmetadata', shape);
    const watchdog = window.setTimeout(() => { if (!settled && element.readyState < 2) failed(); }, STALL_MS);
    element.addEventListener('loadeddata', ready);
    element.addEventListener('error', errored);
    return () => {
      settled = true; // torn down: nothing this element does now is a failure
      window.clearTimeout(retry);
      window.clearTimeout(watchdog);
      element.removeEventListener('loadeddata', ready);
      element.removeEventListener('loadedmetadata', shape);
      element.removeEventListener('error', errored);
    };
  }, [url]);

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
        if (Math.abs(drift) > IN_SYNC) element.currentTime = Math.max(0, target + (playing ? SEEK_LEAD * rate : 0));
        element.playbackRate = rate;
      } else if (Math.abs(drift) > IN_SYNC) {
        element.playbackRate = rate * (1 + Math.max(-MAX_RATE_CHANGE, Math.min(MAX_RATE_CHANGE, drift * 0.8)));
      } else {
        element.playbackRate = rate;
      }
    };
    sync();
    const timer = window.setInterval(sync, SYNC_MS);
    element.addEventListener('loadedmetadata', sync);
    return () => { window.clearInterval(timer); element.removeEventListener('loadedmetadata', sync); };
  }, [url, playing, currentTime, rate]);

  return <video ref={video} className="music-video" src={url} muted playsInline preload="auto" aria-label="Music video"
    data-ready={shown === url ? true : undefined} />;
}

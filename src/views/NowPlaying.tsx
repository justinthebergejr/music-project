import type { PlayerSnapshot, RepeatMode } from '../core/player/types';
import { Icon } from './AppShell';

export function NowPlaying({
  snapshot, volume, onTogglePlay, onSeek, onVolume, onPrevious, onNext, onShuffle, onRepeat,
}: {
  snapshot: PlayerSnapshot;
  volume: number;
  onTogglePlay: () => void;
  onSeek: (seconds: number) => void;
  onVolume: (value: number) => void;
  onPrevious: () => void;
  onNext: () => void;
  onShuffle: (on: boolean) => void;
  onRepeat: (mode: RepeatMode) => void;
}) {
  const { track, state, positionSec, durationSec, shuffle, repeat, error } = snapshot;
  const loaded = track !== null;
  const repeatNext: RepeatMode = repeat === 'off' ? 'all' : repeat === 'all' ? 'one' : 'off';
  return (
    <div className="now-playing">
      <div className="player-heading"><span>Now playing</span><span className="status-pill">{state}</span></div>
      <div className="artwork-fallback" role="img" aria-label="Malice placeholder artwork; album artwork not loaded">
        <div className="artwork-sun" />
        <span>MALICE / SOUND IN MOTION</span>
      </div>
      <div className="player-meta">
        <h2>{track?.title ?? 'Your next listen awaits'}</h2>
        <p>{track?.artist ?? (loaded ? 'Artist unavailable' : 'Resolve a YouTube URL to get started.')}</p>
        {loaded && <span className="source-label">{track.source === 'youtube' ? 'YouTube · URL playback' : 'Local file'}</span>}
      </div>
      <label className="sr-only" htmlFor="player-seek">Playback position</label>
      <input id="player-seek" type="range" min={0} max={Math.max(1, durationSec)} step={0.1}
        value={Math.max(0, Math.min(positionSec, Math.max(1, durationSec)))}
        disabled={!loaded || durationSec <= 0 || state === 'loading'}
        onChange={(event) => onSeek(Number(event.target.value))} />
      <div className="player-times"><span>{formatTime(positionSec)}</span><span>{formatTime(durationSec)}</span></div>
      <div className="playback-controls">
        <button className="icon-button" aria-label="Shuffle" aria-pressed={shuffle} onClick={() => onShuffle(!shuffle)} disabled={!loaded}><Icon name="shuffle" /></button>
        <button className="icon-button" aria-label="Previous track" onClick={onPrevious} disabled={!loaded}><Icon name="previous" /></button>
        <button className="icon-button play-button" aria-label={state === 'playing' || state === 'loading' ? 'Pause playback' : 'Play'}
          onClick={onTogglePlay} disabled={!loaded || state === 'error'}><Icon name={state === 'playing' || state === 'loading' ? 'pause' : 'play'} /></button>
        <button className="icon-button" aria-label="Next track" onClick={onNext} disabled={!loaded}><Icon name="next" /></button>
        <button className="icon-button" aria-label={`Repeat: ${repeat}. Switch to ${repeatNext}`} aria-pressed={repeat !== 'off'}
          onClick={() => onRepeat(repeatNext)} disabled={!loaded}><Icon name="repeat" />{repeat === 'one' && <span className="repeat-one">1</span>}</button>
      </div>
      <label className="volume-label" htmlFor="player-volume">Volume <span>{Math.round(volume * 100)}%</span></label>
      <input id="player-volume" type="range" min={0} max={1} step={0.01} value={volume}
        onChange={(event) => onVolume(Number(event.target.value))} />
      {error && <p className="playback-error" role="alert">{error.message}</p>}
      <p className="player-footnote">Smoke-test baseline · artwork is a placeholder.<br />Account connection and lyrics come later.</p>
    </div>
  );
}

function formatTime(seconds: number): string {
  const safe = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
  return `${Math.floor(safe / 60)}:${Math.floor(safe % 60).toString().padStart(2, '0')}`;
}

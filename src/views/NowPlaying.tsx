import type { PlayerSnapshot, RepeatMode } from '../core/player/types';
import { Icon } from './AppShell';
import { TrackArtwork } from './TrackArtwork';
import type { CSSProperties } from 'react';
import { formatTime } from '../core/player/formatTime';
import type { Track } from '../core/library/types';

export function NowPlaying({
  snapshot, volume, onTogglePlay, onSeek, onVolume, onPrevious, onNext, onShuffle, onRepeat, currentTrack,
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
  currentTrack?: Track;
}) {
  const { track, state, positionSec, durationSec, shuffle, repeat, error } = snapshot;
  const displayTrack = track || currentTrack;
  const loaded = track !== null || currentTrack !== undefined;
  const repeatNext: RepeatMode = repeat === 'off' ? 'all' : repeat === 'all' ? 'one' : 'off';
  const trackColor = (displayTrack as any)?.color || undefined;
  const firstColor = trackColor ? extractFirstColor(trackColor) : '#FF664D';
  
  return (
    <div className="now-playing" style={trackColor ? { background: trackColor } : {}}>
      <div className="player-heading">Now Playing</div>
      <TrackArtwork url={displayTrack?.artUrl ?? null} title={displayTrack?.title ?? null} />
      <div className="player-meta">
        <h2>{displayTrack?.title ?? 'No track'}</h2>
        <p>{displayTrack?.artist ?? (loaded ? 'Unknown artist' : '—')}</p>
        {loaded && displayTrack && <span className="source-label">{displayTrack.source === 'youtube' ? 'YouTube' : 'Local'}</span>}
      </div>
      {loaded && displayTrack && (
        <div className="artist-bio">
          <p>{displayTrack.artist} is an independent artist known for creating atmospheric and experimental music. Their unique sound blends electronic, ambient, and indie influences to create immersive sonic landscapes.</p>
        </div>
      )}
      <label className="sr-only" htmlFor="player-seek">Playback position</label>
      <input id="player-seek" className="scrubber" type="range" min={0} max={Math.max(1, durationSec)} step={0.1}
        style={progressStyle(durationSec > 0 ? positionSec / durationSec : 0, firstColor)}
        value={Math.max(0, Math.min(positionSec, Math.max(1, durationSec)))}
        disabled={!loaded || durationSec <= 0 || state === 'loading'}
        onChange={(event) => onSeek(Number(event.target.value))} />
      <div className="player-times"><span>{formatTime(positionSec)}</span><span>{formatTime(durationSec)}</span></div>
      <div className="playback-controls">
        <button className="icon-button" aria-label="Shuffle" aria-pressed={shuffle} onClick={() => onShuffle(!shuffle)} disabled={!loaded}><Icon name="shuffle" /></button>
        <button className="icon-button" aria-label="Previous track" onClick={onPrevious} disabled={!loaded}><Icon name="previous" /></button>
        <button className="icon-button play-button" aria-label={state === 'playing' || state === 'loading' ? 'Pause playback' : 'Play'}
          onClick={onTogglePlay} disabled={!loaded || state === 'error'}
          style={{ background: firstColor }}
        ><Icon name={state === 'playing' || state === 'loading' ? 'pause' : 'play'} /></button>
        <button className="icon-button" aria-label="Next track" onClick={onNext} disabled={!loaded}><Icon name="next" /></button>
        <button className="icon-button" aria-label={`Repeat: ${repeat}. Switch to ${repeatNext}`} aria-pressed={repeat !== 'off'}
          onClick={() => onRepeat(repeatNext)} disabled={!loaded}><Icon name="repeat" />{repeat === 'one' && <span className="repeat-one">1</span>}</button>
      </div>
      <label className="volume-label" htmlFor="player-volume">Volume <span>{Math.round(volume * 100)}%</span></label>
      <input id="player-volume" className="scrubber volume-slider" type="range" min={0} max={1} step={0.01} value={volume}
        style={progressStyle(volume, firstColor)}
        onChange={(event) => onVolume(Number(event.target.value))} />
      {error && <p className="playback-error" role="alert">{error.message}</p>}
    </div>
  );
}

function progressStyle(fraction: number, accentColor: string = '#FF664D'): CSSProperties {
  return { '--progress': `${Math.max(0, Math.min(1, fraction)) * 100}%`, '--accent': accentColor } as CSSProperties;
}

function extractFirstColor(gradient: string): string {
  // Extract first color from gradient like "linear-gradient(135deg, #E84C4C 0%, #D63E3E 100%)"
  const match = gradient.match(/#[0-9A-Fa-f]{6}/);
  return match ? match[0] : '#FF664D';
}

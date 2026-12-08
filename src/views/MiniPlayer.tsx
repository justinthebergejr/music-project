import type { CSSProperties } from 'react';
import type { Track } from '../core/library/types';
import { Icon } from './Icon';
import { TrackArtwork } from './TrackArtwork';
import { artistOnly } from './media';

/** The compact layout's player bar: tap it to open the full player as a sheet. */
export function MiniPlayer({ track, playing, progress, onTogglePlay, onNext, onOpen, liked, onLike }: {
  track: Track | null;
  playing: boolean;
  progress: number;
  onTogglePlay: () => void;
  onNext: () => void;
  onOpen: () => void;
  liked: boolean | null;
  onLike?: (liked: boolean) => void;
}) {
  return (
    <div className="mini-player" style={{ '--progress': `${Math.max(0, Math.min(1, progress)) * 100}%` } as CSSProperties}>
      <button type="button" className="mini-player-open" onClick={onOpen} aria-label={track ? `Open player: ${track.title}` : 'Open player'}>
        <TrackArtwork url={track?.artUrl ?? null} title={track?.title ?? null} />
        <span className="title-stack">
          <span className="row-title">{track?.title ?? 'No track'}</span>
          <span className="row-subtitle">{artistOnly(track?.artist ?? null) ?? ''}</span>
        </span>
      </button>
      {onLike && track?.id.startsWith('yt:') && (
        <button type="button" className="ghost-icon like-button" aria-pressed={Boolean(liked)}
          aria-label={liked ? 'Remove from Liked Songs' : 'Add to Liked Songs'} onClick={() => onLike(!liked)}>
          <Icon name={liked ? 'heart-filled' : 'heart'} />
        </button>
      )}
      <button type="button" className="ghost-icon mini-play" aria-label={playing ? 'Pause playback' : 'Play'} onClick={onTogglePlay}
        disabled={!track}><Icon name={playing ? 'pause' : 'play'} /></button>
      <button type="button" className="ghost-icon" aria-label="Next track" onClick={onNext} disabled={!track}><Icon name="next" /></button>
    </div>
  );
}

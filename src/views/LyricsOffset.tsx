import { MAX_OFFSET_MS, OFFSET_STEP_MS } from '../core/settings/settings';
import { useLyricsOffset } from '../features/settings/useSettings';

export function formatOffset(ms: number): string {
  if (ms === 0) return '0.0s';
  return `${ms > 0 ? '+' : '−'}${(Math.abs(ms) / 1000).toFixed(Math.abs(ms) % 100 === 0 ? 1 : 2)}s`;
}

/**
 * Nudge this song's lyrics earlier or later (remembered per song). Music videos and some
 * releases have longer intros than the synced lyrics expect.
 */
export function LyricsOffset({ trackId }: { trackId: string | null }) {
  const [offset, setOffset] = useLyricsOffset(trackId);
  const step = (direction: 1 | -1) => setOffset(offset + direction * OFFSET_STEP_MS);
  return (
    <div className="lyrics-offset" role="group" aria-label="Lyrics timing">
      <button type="button" className="ghost-icon" aria-label="Lyrics earlier" title="Lyrics earlier"
        disabled={!trackId || offset <= -MAX_OFFSET_MS} onClick={() => step(-1)}>−</button>
      <button type="button" className="offset-value" disabled={!trackId || offset === 0}
        title={offset === 0 ? 'Lyrics timing' : 'Reset lyrics timing'} aria-label={`Lyrics timing ${formatOffset(offset)}${offset ? ', reset' : ''}`}
        onClick={() => setOffset(0)}>{formatOffset(offset)}</button>
      <button type="button" className="ghost-icon" aria-label="Lyrics later" title="Lyrics later"
        disabled={!trackId || offset >= MAX_OFFSET_MS} onClick={() => step(1)}>+</button>
    </div>
  );
}

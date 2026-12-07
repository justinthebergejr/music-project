import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { SPEEDS } from '../core/settings/settings';
import { Icon } from './Icon';
import { LyricsOffset } from './LyricsOffset';

/**
 * The player's "…" menu: add to playlist, playback speed and this song's lyrics timing. Opens above its
 * button; Escape, the button or a click elsewhere closes it.
 */
export function PlayerOptions({ rate, onRate, trackId, lyricsTiming, className, onAddToPlaylist }: {
  rate: number;
  onRate?: (rate: number) => void;
  trackId: string | null;
  /** The song has synced lyrics, so its timing can be nudged. */
  lyricsTiming: boolean;
  className?: string;
  /** Present when signed in and the song is from YouTube Music. */
  onAddToPlaylist?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const popover = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState({ left: 0, top: 0 });

  useLayoutEffect(() => {
    if (!open || !button.current || !popover.current) return;
    const anchor = button.current.getBoundingClientRect();
    const box = popover.current.getBoundingClientRect();
    const left = Math.max(8, Math.min(anchor.left + anchor.width / 2 - box.width / 2, window.innerWidth - box.width - 8));
    const above = anchor.top - box.height - 8;
    setPlace({ left, top: above >= 8 ? above : anchor.bottom + 8 });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const close = (event: Event) => {
      const target = event.target as Node;
      if (!popover.current?.contains(target) && !button.current?.contains(target)) setOpen(false);
    };
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener('pointerdown', close, true);
    document.addEventListener('keydown', key, true);
    window.addEventListener('resize', () => setOpen(false));
    return () => {
      document.removeEventListener('pointerdown', close, true);
      document.removeEventListener('keydown', key, true);
    };
  }, [open]);

  const index = Math.max(0, SPEEDS.indexOf(rate as (typeof SPEEDS)[number]));
  const step = (direction: 1 | -1) => onRate?.(SPEEDS[Math.min(SPEEDS.length - 1, Math.max(0, index + direction))]);

  return (
    <>
      <button ref={button} type="button" className={className ?? 'ghost-icon'} aria-label="More options" title="More options"
        aria-expanded={open} aria-haspopup="dialog" data-active={rate !== 1 || undefined} onClick={() => setOpen((value) => !value)}>
        <Icon name="more" />
      </button>
      {open && createPortal(
        <div ref={popover} className="player-options" role="dialog" aria-label="Playback options" style={place}>
          {onAddToPlaylist && (
            <button type="button" className="option-action" onClick={() => { setOpen(false); onAddToPlaylist(); }}>
              <Icon name="playlist-add" /><span>Add to playlist</span>
            </button>
          )}
          {onRate && (
            <div className="option-row">
              <span>Speed</span>
              <div className="lyrics-offset" role="group" aria-label="Playback speed">
                <button type="button" className="ghost-icon" aria-label="Slower" disabled={index === 0} onClick={() => step(-1)}>−</button>
                <button type="button" className="offset-value" disabled={rate === 1} title="Reset speed"
                  aria-label={`Speed ${rate}×${rate !== 1 ? ', reset' : ''}`} onClick={() => onRate(1)}>{rate}×</button>
                <button type="button" className="ghost-icon" aria-label="Faster" disabled={index === SPEEDS.length - 1} onClick={() => step(1)}>+</button>
              </div>
            </div>
          )}
          <div className="option-row" data-disabled={!lyricsTiming || undefined}>
            <span>Lyrics timing</span>
            <LyricsOffset trackId={lyricsTiming ? trackId : null} />
          </div>
        </div>,
        document.querySelector('.product-shell') ?? document.body,
      )}
    </>
  );
}

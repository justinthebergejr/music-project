import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { INTERLUDE_MS, wordProgress, type LyricLine, type LyricWord } from '../core/lyrics/types';
import { reducedMotion } from './videoMorph';
import type { LyricsState } from '../features/lyrics/useLyrics';

/** After the listener scrolls by hand, leave the scroll alone this long. */
const MANUAL_SCROLL_MS = 3000;
/** The sung line sits this far down the view, like Apple Music. */
const FOCUS = 0.3;
/** Each line below the sung one starts its glide this much later: the cascade. */
const STAGGER_MS = 42;
const GLIDE_MS = 820;

/**
 * A soft spring (critically damped, a touch of overshoot) as a CSS `linear()` easing, which
 * WebKit and Chromium both support now. Older engines get a close cubic-bezier.
 */
export const SPRING = (() => {
  const supported = typeof CSS !== 'undefined' && typeof CSS.supports === 'function'
    && CSS.supports('transition-timing-function', 'linear(0, 1)');
  if (!supported) return 'cubic-bezier(0.19, 0.9, 0.22, 1)';
  const stiffness = 9.5;
  const points: string[] = [];
  for (let i = 0; i <= 40; i += 1) {
    const t = i / 40;
    const x = 1 - Math.exp(-stiffness * t) * (1 + stiffness * t * 0.82) + Math.sin(t * Math.PI) * 0.012;
    points.push(Math.min(1.02, x).toFixed(4));
  }
  points[points.length - 1] = '1';
  return `linear(${points.join(', ')})`;
})();

/**
 * Move `box` so `target` sits at `top`, Apple Music style: the scroll position jumps there
 * at once, then every visible line glides from where it was, each one a little after the
 * line above it. Animating `translate` leaves the lines' own scale and blur alone.
 */
function glideTo(box: HTMLElement, top: number, activeIndex: number) {
  const delta = Math.max(0, top) - box.scrollTop;
  if (Math.abs(delta) < 1) return;
  if (reducedMotion() || typeof Element.prototype.animate !== 'function' || Math.abs(delta) > box.clientHeight * 1.5) {
    box.scrollTop = Math.max(0, top);
    return;
  }
  const view = { top: box.scrollTop - box.clientHeight * 0.5, bottom: box.scrollTop + box.clientHeight * 1.5 };
  const lines = Array.from(box.querySelectorAll<HTMLElement>('[data-item]')).filter((line) =>
    line.offsetTop + line.offsetHeight > view.top && line.offsetTop < view.bottom + Math.abs(delta));
  box.scrollTop = Math.max(0, top);
  const applied = box.scrollTop - (top - delta);
  for (const line of lines) {
    for (const running of line.getAnimations()) if (running.id === 'glide') running.cancel();
    const order = Math.max(0, Number(line.dataset.item) - activeIndex + 1);
    const glide = line.animate([{ translate: `0 ${applied}px` }, { translate: '0 0' }],
      { duration: GLIDE_MS, delay: Math.min(order, 8) * STAGGER_MS, easing: SPRING, fill: 'backwards' });
    glide.id = 'glide';
  }
}

type Item =
  | { kind: 'line'; line: LyricLine; startMs: number; endMs: number }
  | { kind: 'gap'; startMs: number; endMs: number };

/** Lines, with breathing dots wherever the singer pauses long enough. */
export function lyricItems(lines: LyricLine[]): Item[] {
  const items: Item[] = [];
  let previousEnd = 0;
  for (const line of lines) {
    if (line.startMs - previousEnd >= INTERLUDE_MS) items.push({ kind: 'gap', startMs: previousEnd, endMs: line.startMs });
    items.push({ kind: 'line', line, startMs: line.startMs, endMs: line.endMs });
    previousEnd = Math.max(previousEnd, line.endMs || line.startMs);
  }
  return items;
}

/** The item being sung at `ms`: a line stays lit until the next one starts; a gap only while it lasts. */
export function activeItem(items: Item[], ms: number): number {
  let found = -1;
  for (let index = 0; index < items.length; index += 1) {
    if (items[index].startMs > ms) break;
    found = index;
  }
  if (found >= 0 && items[found].kind === 'gap' && ms >= items[found].endMs) return -1;
  return found;
}

/**
 * Apple Music style lyrics: the sung line is bright and kept in view, words fill as they
 * are sung, pauses show breathing dots, and clicking a line seeks to it. Word fills are
 * written straight to the DOM each frame, so React only re-renders when the line changes.
 */
export function LyricsView({ state, currentTime, onSeek, variant, emptyLabel = 'No lyrics for this song' }: {
  state: LyricsState;
  /** The audio clock in seconds. */
  currentTime?: () => number;
  onSeek?: (seconds: number) => void;
  variant: 'panel' | 'theater';
  emptyLabel?: string;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const manualAt = useRef(0);
  const [active, setActive] = useState(-1);
  const activeRef = useRef(-1);
  activeRef.current = active;
  const lyrics = state.status === 'ready' ? state.lyrics : null;
  const synced = lyrics !== null && lyrics.sync !== 'none' && lyrics.lines.length > 0;
  const items = useMemo(() => (lyrics && synced ? lyricItems(lyrics.lines) : []), [lyrics, synced]);

  // One frame loop per view: find the sung item, then fill its words.
  useEffect(() => {
    if (!synced || !currentTime || typeof requestAnimationFrame !== 'function') return;
    let frame = 0;
    let current = -2;
    let fills: HTMLElement[] = [];
    const tick = () => {
      const ms = currentTime() * 1000;
      const index = activeItem(items, ms);
      if (index !== current) {
        current = index;
        // Hand finished or skipped words back to CSS (past lines lit, later lines dim).
        for (const element of fills) element.style.removeProperty('--p');
        setActive(index);
        fills = index >= 0 ? Array.from(scroller.current?.querySelectorAll<HTMLElement>(`[data-item="${index}"] [data-s]`) ?? []) : [];
      }
      for (const element of fills) {
        const word: LyricWord = { text: '', startMs: Number(element.dataset.s), endMs: Number(element.dataset.e), space: false };
        element.style.setProperty('--p', wordProgress(word, ms).toFixed(3));
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [synced, items, currentTime]);

  // Keep the sung line in view unless the listener is reading elsewhere.
  useEffect(() => {
    const box = scroller.current;
    if (!box || active < 0 || Date.now() - manualAt.current < MANUAL_SCROLL_MS) return;
    const element = box.querySelector<HTMLElement>(`[data-item="${active}"]`);
    if (!element) return;
    glideTo(box, element.offsetTop - box.clientHeight * FOCUS, active);
  }, [active]);

  // When the box itself grows or shrinks (the panel opening or closing, a window resize),
  // keep the sung line at the same place in it, continuously, instead of leaving it where
  // the old size put it and gliding there on the next line.
  useEffect(() => {
    const box = scroller.current;
    if (!box || typeof ResizeObserver !== 'function') return;
    let last = box.clientHeight;
    const observer = new ResizeObserver(() => {
      if (box.clientHeight === last) return;
      last = box.clientHeight;
      if (activeRef.current < 0 || Date.now() - manualAt.current < MANUAL_SCROLL_MS) return;
      const element = box.querySelector<HTMLElement>(`[data-item="${activeRef.current}"]`);
      if (element) box.scrollTop = Math.max(0, element.offsetTop - box.clientHeight * FOCUS);
    });
    observer.observe(box);
    return () => observer.disconnect();
  }, [state.status]);

  if (state.status === 'loading' || state.status === 'idle') {
    return (
      <div className="lyrics" data-variant={variant} aria-busy="true">
        <div className="lyrics-skeleton" aria-label="Loading lyrics" role="status">
          {[72, 54, 86, 40, 66].map((width, index) => <span key={index} style={{ width: `${width}%` }} />)}
        </div>
      </div>
    );
  }
  if (!lyrics || (!lyrics.instrumental && lyrics.lines.every((line) => !line.text.trim()))) {
    return <div className="lyrics" data-variant={variant}><p className="lyrics-empty">{state.status === 'error' ? 'Lyrics unavailable' : emptyLabel}</p></div>;
  }
  if (lyrics.instrumental) {
    return <div className="lyrics" data-variant={variant}><p className="lyrics-empty">Instrumental</p></div>;
  }

  const markManual = () => { manualAt.current = Date.now(); };
  const credit = (
    <footer className="lyrics-credit">
      {lyrics.writers.length > 0 && <p>Written by {lyrics.writers.join(', ')}</p>}
      {lyrics.source && <p>Lyrics from {lyrics.source}</p>}
    </footer>
  );

  if (!synced) {
    return (
      <div ref={scroller} className="lyrics" data-variant={variant} data-sync="none">
        <div className="lyrics-lines">
          {lyrics.lines.map((line, index) => <p key={index} className="lyric-line" data-alternate={line.alternate || undefined}>{line.text}</p>)}
        </div>
        {credit}
      </div>
    );
  }

  return (
    <div ref={scroller} className="lyrics" data-variant={variant} data-sync={lyrics.sync}
      onWheel={markManual} onTouchMove={markManual} onKeyDown={markManual}>
      <div className="lyrics-lines">
        {items.map((item, index) => {
          const distance = active < 0 ? Math.min(index, 4) : Math.min(Math.abs(index - active), 4);
          const style = { '--d': distance } as CSSProperties;
          const state = index === active ? 'active' : index < active ? 'past' : 'future';
          if (item.kind === 'gap') {
            return (
              <div key={`gap:${item.startMs}`} className="lyric-gap" data-item={index} data-state={state} style={style} aria-hidden="true">
                <span className="lyric-dots" data-s={item.startMs} data-e={item.endMs}><i /><i /><i /></span>
              </div>
            );
          }
          const { line } = item;
          return (
            <button key={`${index}:${line.startMs}`} type="button" className="lyric-line" data-item={index} data-state={state}
              data-alternate={line.alternate || undefined} style={style} tabIndex={-1}
              onClick={() => onSeek?.(line.startMs / 1000)}>
              {line.words.length > 0 ? <Words words={line.words} /> : <span className="lyric-text">{line.text}</span>}
              {line.background.length > 0 && <span className="lyric-background"><Words words={line.background} /></span>}
            </button>
          );
        })}
      </div>
      {credit}
    </div>
  );
}

function Words({ words }: { words: LyricWord[] }) {
  return (
    <span className="lyric-words">
      {words.map((word, index) => (
        <span key={index} className="lyric-word" data-s={word.startMs} data-e={word.endMs}>
          {word.text}{word.space ? ' ' : ''}
        </span>
      ))}
    </span>
  );
}

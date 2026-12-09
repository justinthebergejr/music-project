import { useEffect, useMemo, useRef } from 'react';
import { getAudioEngine } from '../core/audio/AudioEngine';
import { easeInOutSine, easeOutCubic, lineAt, tempoFromKicks, typeLines, wordAt, type TypeLine, type TypeWord } from '../core/lyrics/typography';
import type { LyricsState } from '../features/lyrics/useLyrics';

/** Kick detection: bass this far above its running average, at most this often. */
const KICK_RATIO = 1.3;
const KICK_FLOOR = 0.3;
const KICK_GAP_MS = 180;
/** Kicks this recent set the tempo. */
const TEMPO_WINDOW_MS = 8000;
/** A word's entrance: slower for calm songs, snappier for fast or loud ones. */
const ENTER_SLOW_MS = 560;
const ENTER_FAST_MS = 340;
/** A word replaced by the next (one-word layouts) backs away over this long. */
const EXIT_MS = 420;
/** Between lines longer than this, the screen rests (breathing dots). */
const REST_MS = 1800;
/** Old lines kept behind the current one, out of focus. */
const LAYERS = 3;
/** Per 60 fps frame: how fast old lines back away, and how slowly the camera glides. */
const BACK_EASE = 0.92;
const CAMERA_EASE = 0.985;
const SPARK_MS = 900;
const MOTES = 28;
const SERIF = "'Playfair Display', 'Bodoni 72', Didot, Georgia, 'Times New Roman', serif";

/** How a word arrives. The calm ones suit any song; the 3D ones come in more as it picks up. */
type Motion = 'rise' | 'blurIn' | 'slide' | 'depthIn' | 'letters' | 'flipUp' | 'swing' | 'flipLetters';
const CALM: Motion[] = ['rise', 'blurIn', 'slide', 'depthIn', 'letters'];
const LIVELY: Motion[] = ['flipUp', 'swing', 'flipLetters', 'slide', 'depthIn'];
const SHOWY: Motion[] = ['letters', 'flipLetters', 'flipUp', 'depthIn', 'blurIn'];
/** A line's look: plain, or with the big words in an italic serif. */
type Look = 'plain' | 'serif';

const fract = (value: number) => value - Math.floor(value);
const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

/** Where a word sits in its line, relative to the screen's centre (px), before any motion. */
interface Spot { x: number; y: number; z: number; rz: number; size: number; left: boolean; serif: boolean }
interface Pose { x: number; y: number; z: number; rx: number; ry: number; rz: number; scale: number; opacity: number; blur: number }
interface WordNode { word: TypeWord; spot: Spot; el: HTMLSpanElement; letters: HTMLSpanElement[]; beats: HTMLSpanElement[]; echoes: HTMLSpanElement[]; last: string }
interface Group {
  index: number; line: TypeLine; el: HTMLDivElement; words: WordNode[]; backing: WordNode[];
  motion: Motion; look: Look; echo: boolean;
  /** 0 = in focus; backs away as it grows. */
  depth: number; side: number; focused: boolean; last: string;
}
interface Spark { x: number; y: number; born: number; dots: [number, number, number][] }
interface Mote { x: number; y: number; speed: number; size: number; phase: number }

/**
 * The typography edit, like the lyric edits people cut for short videos: real 3D (a camera
 * that drifts and turns a little per line, words flipping and swinging into place, echoes
 * behind the big words), depth of field (old lines back away out of focus behind the new
 * one), mixed fonts, a soft glow, light leaks, grain and small sparkles. The song's tempo and
 * loudness set how lively it gets. Kept smooth: no shake, no flashes, nothing on the beat.
 *
 * The words are DOM elements with CSS 3D transforms (crisp at any size, GPU-composited);
 * the background, motes and sparkles are one canvas behind them. One animation loop drives
 * both; React only renders the empty frame.
 */
export function TypographyView({ lyrics, currentTime }: {
  lyrics: LyricsState;
  /** The lyric clock in seconds (the audio clock with the song's timing fix applied). */
  currentTime: () => number;
}) {
  const root = useRef<HTMLDivElement>(null);
  const backdrop = useRef<HTMLCanvasElement>(null);
  const world = useRef<HTMLDivElement>(null);
  // The state wrapper is a new object on every render; the lyrics inside it are stable. Keying
  // on the wrapper rebuilt the whole scene (words vanishing mid-move) every few hundred ms.
  const found = lyrics.status === 'ready' ? lyrics.lyrics : null;
  const lines = useMemo(() => typeLines(found), [found]);
  const clock = useRef(currentTime);
  clock.current = currentTime;

  useEffect(() => {
    const host = root.current;
    const element = backdrop.current;
    const scene = world.current;
    const context = element?.getContext('2d');
    if (!host || !element || !scene || !context || typeof requestAnimationFrame !== 'function') return;
    const ctx = context;
    const stage: HTMLDivElement = scene;
    const measurer = document.createElement('canvas').getContext('2d');
    const reduced = (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches)
      || document.documentElement.dataset.motion === 'reduce';
    const engine = getAudioEngine();
    const bins = new Uint8Array(engine.analyser.frequencyBinCount);
    const style = getComputedStyle(host);
    const font = style.getPropertyValue('--heading').trim() || 'system-ui, sans-serif';
    const color = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback;
    const readPalette = () => ({
      colors: [color('--ambient-1', '#2a1f1d'), color('--ambient-2', '#3a2420'), color('--ambient-3', '#1f1a24'), color('--ambient-4', '#15161c')],
      accent: color('--accent', '#ff6a4d'),
    });
    let palette = readPalette();
    let paletteAt = 0;
    let average = 0.2;
    let level = 0.2;
    let lastKick = -1e9;
    const kicks: number[] = [];
    let tempoAt = 0;
    let bpm: number | null = null;
    /** 0 calm … 1 lively: from tempo and loudness, eased so it never jumps. */
    let intensity = 0.4;
    let enterMs = ENTER_SLOW_MS;
    let lastFrame = 0;
    let frame = 0;
    let width = 0;
    let height = 0;
    let ratio = 1;
    let lastIndex = -1;
    /** The last line that stepped back (into a pause or behind the next). */
    let retired = -1;
    /** Line groups on screen: the one in focus (if any) first, then the old ones behind it. */
    let groups: Group[] = [];
    const sparked = new Set<string>();
    let sparks: Spark[] = [];
    /** The camera: a slight pan and turn that glides to a new angle for every line. */
    const cam = { x: 0, y: 0, rx: 0, ry: 0 };
    const motes: Mote[] = Array.from({ length: MOTES }, (_, index) => ({
      x: fract(index * 0.618 + 0.13), y: fract(index * 0.371 + 0.5),
      speed: 0.006 + fract(index * 0.29) * 0.012, size: 1 + fract(index * 0.53) * 2.2, phase: index * 1.7,
    }));
    const grain = makeGrain();

    // Setting a canvas's size wipes it: only when the size really changed, and draw again
    // straight away. The words are laid out for the size, so they are rebuilt too.
    const resize = () => {
      const nextRatio = Math.min(2, window.devicePixelRatio || 1);
      const nextWidth = host.clientWidth;
      const nextHeight = host.clientHeight;
      if (nextWidth === width && nextHeight === height && nextRatio === ratio) return false;
      ratio = nextRatio;
      width = nextWidth;
      height = nextHeight;
      element.width = Math.max(1, Math.round(width * ratio));
      element.height = Math.max(1, Math.round(height * ratio));
      scene.parentElement?.style.setProperty('perspective', `${Math.round(Math.max(width, height) * 1.1)}px`);
      for (const group of groups) group.el.remove();
      groups = [];
      retired = -1;
      lastIndex = -1;
      return true;
    };
    resize();
    const observer = typeof ResizeObserver === 'function'
      ? new ResizeObserver(() => { if (resize()) render(performance.now()); }) : null;
    observer?.observe(host);

    const fontOf = (size: number, weight: number, serif: boolean) =>
      serif ? `italic ${Math.min(weight, 700)} ${size}px ${SERIF}` : `${weight} ${size}px ${font}`;
    const measure = (text: string, size: number, weight = 900, serif = false) => {
      if (!measurer) return text.length * size * 0.55;
      measurer.font = fontOf(size, weight, serif);
      return measurer.measureText(text).width;
    };
    /** Font size so `text` fills `share` of the width, within `most`. */
    const fit = (text: string, share: number, most: number, weight = 900, serif = false) =>
      Math.max(12, Math.min((width * share * 100) / Math.max(1, measure(text, 100, weight, serif)), most));
    const big = () => Math.min(height * 0.3, width * 0.24);

    /** Where every word of a line sits, by the line's layout. */
    /** A duet: lines are placed on their singer's side of the screen. */
    const duet = lines.some((line) => line.voice === 1);
    /** -1 left (the lead), 1 right (the other singer), 0 when there is only one voice. */
    const sideOf = (line: TypeLine) => (duet ? (line.voice ? 1 : -1) : 0);

    const layout = (line: TypeLine, look: Look): Spot[] => {
      const most = big();
      // In a duet each singer gets a bit less than the width, off to their side.
      const room = duet && line.layout !== 'stack' ? 0.78 : 1;
      const fitRoom = (text: string, share: number, limit: number, weight = 900, serif = false) => fit(text, share * room, limit, weight, serif);
      const text = (word: TypeWord) => word.text;
      const serifFor = (word: TypeWord) => look === 'serif' && word.emphasis;
      const plain = (x: number, y: number, size: number, word: TypeWord, extra: Partial<Spot> = {}): Spot =>
        ({ x, y, z: 0, rz: 0, size, left: false, serif: serifFor(word), ...extra });
      const rowsOf = (words: TypeWord[], size: number, maxWidth: number) => {
        const space = measure(' ', size);
        const rows: { word: TypeWord; width: number }[][] = [[]];
        let used = 0;
        for (const word of words) {
          const w = measure(text(word), size, 900, serifFor(word));
          if (used + w > maxWidth && rows[rows.length - 1].length) { rows.push([]); used = 0; }
          rows[rows.length - 1].push({ word, width: w });
          used += w + space;
        }
        return { rows, space };
      };
      const placeRows = (words: TypeWord[], size: number, maxWidth: number, centreY: number, spots: Map<TypeWord, Spot>) => {
        const { rows, space } = rowsOf(words, size, maxWidth);
        const lineHeight = size * 1.1;
        rows.forEach((row, rowIndex) => {
          const total = row.reduce((sum, item) => sum + item.width, 0) + space * (row.length - 1);
          let x = -total / 2;
          const y = centreY - ((rows.length - 1) * lineHeight) / 2 + rowIndex * lineHeight;
          for (const item of row) { spots.set(item.word, plain(x + item.width / 2, y, size, item.word)); x += item.width + space; }
        });
      };
      const spots = new Map<TypeWord, Spot>();
      switch (line.layout) {
        case 'punch':
        case 'drop':
          for (const word of line.words) {
            spots.set(word, plain(0, 0, fitRoom(text(word), word.emphasis ? 0.8 : 0.64, most * (word.emphasis ? 1.15 : 1), 900, serifFor(word)), word));
          }
          break;
        case 'build': {
          const size = Math.min(most * 0.55, fitRoom(line.words.map(text).join(' '), 1.4, most * 0.55));
          placeRows(line.words, size, width * 0.82 * room, 0, spots);
          break;
        }
        case 'split': {
          const half = Math.ceil(line.words.length / 2);
          const top = line.words.slice(0, half);
          const bottom = line.words.slice(half);
          const small = Math.min(most * 0.36, fitRoom(top.map(text).join(' '), 0.6, most * 0.36));
          const large = bottom.length ? Math.min(most * 0.62, fitRoom(bottom.map(text).join(' '), 0.84, most * 0.62)) : 0;
          const gap = small * 0.7 + large * 0.55;
          placeRows(top, small, width * 0.8 * room, bottom.length ? -gap / 2 : 0, spots);
          if (bottom.length) placeRows(bottom, large, width * 0.86 * room, gap / 2, spots);
          break;
        }
        case 'stack': {
          const row = Math.min((height * 0.68) / Math.max(3, line.words.length), most * 0.6);
          const top = -height * 0.04 - (row * line.words.length) / 2 + row / 2;
          line.words.forEach((word, index) => {
            const size = Math.min(fitRoom(text(word), 0.8, row * 0.95, 900, serifFor(word)), row * 0.95);
            spots.set(word, plain(-width * 0.4, top + index * row, size, word, { left: true }));
          });
          // The other singer's stack hangs from the right edge instead, mirrored.
          if (sideOf(line) === 1) {
            const widest = Math.max(...line.words.map((word) => {
              const spot = spots.get(word);
              return spot ? measure(text(word), spot.size, 900, spot.serif) : 0;
            }));
            for (const word of line.words) { const spot = spots.get(word); if (spot) spot.x = width * 0.4 - widest; }
          }
          break;
        }
        case 'scatter': {
          // Their own spots on a loose grid, a little off-true and at different depths.
          const cols = Math.min(3, line.words.length);
          const rows = Math.ceil(line.words.length / cols);
          const cellW = (width * 0.82 * room) / cols;
          const cellH = Math.min((height * 0.66) / rows, most);
          line.words.forEach((word, index) => {
            const col = index % cols;
            const row = Math.floor(index / cols);
            const size = Math.min(fitRoom(text(word), (cellW / width) * 0.88, cellH * 0.7, 900, serifFor(word)), cellH * 0.7) * (word.emphasis ? 1.08 : 1);
            spots.set(word, plain(
              -width * 0.41 * room + (col + 0.5) * cellW + word.jitter[0] * cellW * 0.08,
              (row - (rows - 1) / 2) * cellH + word.jitter[1] * cellH * 0.1,
              size, word, { z: word.jitter[2] * 90, rz: word.jitter[2] * 4 },
            ));
          });
          break;
        }
      }
      const shift = line.layout === 'stack' ? 0 : sideOf(line) * width * 0.13;
      return line.words.map((word) => {
        const spot = spots.get(word) ?? plain(0, 0, most * 0.5, word);
        return { ...spot, x: spot.x + shift };
      });
    };

    const makeWord = (word: TypeWord, spot: Spot, parent: HTMLElement, split: boolean, weight = 900, extra = ''): WordNode => {
      const el = document.createElement('span');
      el.className = `type-word${word.emphasis ? ' is-emphasis' : ''}${extra}`;
      el.style.font = fontOf(spot.size, weight, spot.serif);
      const text = word.text;
      const letters: HTMLSpanElement[] = [];
      const beats: HTMLSpanElement[] = [];
      if (split) {
        for (const letter of text) {
          const piece = document.createElement('span');
          piece.className = 'type-letter';
          piece.textContent = letter;
          el.append(piece);
          letters.push(piece);
        }
      } else if (word.beats) {
        // "na-na-na": each beat its own span, lit as it is sung.
        for (const beat of word.beats) {
          const piece = document.createElement('span');
          piece.className = 'type-beat';
          piece.textContent = beat.text;
          el.append(piece);
          beats.push(piece);
        }
      } else el.textContent = text;
      el.style.opacity = '0';
      parent.append(el);
      return { word, spot, el, letters, beats, echoes: [], last: '' };
    };

    const makeGroup = (index: number): Group => {
      const line = lines[index];
      const lively = fract(line.seed * 7.31) < 0.15 + 0.6 * intensity;
      const pool = lively ? LIVELY : CALM;
      const motion = pool[Math.floor(fract(line.seed * 13.7) * pool.length)];
      const roll = fract(line.seed * 17.3);
      const look: Look = roll < 0.3 ? 'serif' : 'plain';
      const el = document.createElement('div');
      el.className = line.voice ? 'type-line is-alt' : 'type-line';
      scene.append(el);
      const spots = layout(line, look);
      const group: Group = {
        index, line, el, words: [], backing: [], motion, look,
        echo: (line.layout === 'punch' || line.layout === 'drop') && fract(line.seed * 23.9) < 0.6,
        // Old lines back away on their singer's side (or a seeded side when there is one).
        depth: 0, side: sideOf(line) || (fract(line.seed * 9.1) < 0.5 ? -1 : 1), focused: true, last: '',
      };
      group.words = line.words.map((word, at) => {
        const showy = motionFor(group, word);
        const node = makeWord(word, spots[at], el, showy === 'letters' || showy === 'flipLetters');
        if (word.emphasis && group.echo && !node.letters.length) {
          // Outlined copies stepping back behind the word: an extruded, 3D look.
          for (let step = 1; step <= 3; step += 1) {
            const copy = document.createElement('span');
            copy.className = 'type-word type-echo';
            copy.style.font = node.el.style.font;
            copy.textContent = node.el.textContent;
            copy.style.opacity = '0';
            el.insertBefore(copy, node.el);
            node.echoes.push(copy);
          }
        }
        return node;
      });
      if (line.backing.length) {
        const weight = 500;
        const full = line.backing.map((word) => word.text).join(' ');
        const size = Math.max(12, Math.min(big() * 0.15, fit(full, 0.5, big() * 0.15, weight)));
        const space = measure(' ', size, weight);
        const widths = line.backing.map((word) => measure(word.text, size, weight));
        const total = widths.reduce((sum, w) => sum + w, 0) + space * (widths.length - 1);
        const low = line.layout !== 'punch' && line.layout !== 'drop' && line.layout !== 'build';
        const y = low ? height * 0.4 : big() * 0.85;
        let x = line.layout === 'stack'
          ? (sideOf(line) === 1 ? width * 0.4 - total : -width * 0.4)
          : -total / 2 + sideOf(line) * width * 0.13;
        group.backing = line.backing.map((word, at) => {
          const node = makeWord(word, { x: x + widths[at] / 2, y, z: 0, rz: 0, size, left: false, serif: false }, el, false, weight, ' type-backing');
          x += widths[at] + space;
          return node;
        });
      }
      return group;
    };

    /** Big words get a different, showier entrance than the rest of their line. */
    const showyFor = (group: Group, word: TypeWord): Motion => {
      const options = SHOWY.filter((each) => each !== group.motion);
      return options[Math.floor(fract(word.jitter[0] * 0.5 + 0.5 + group.line.seed) * options.length) % options.length];
    };

    const rest: Pose = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, scale: 1, opacity: 1, blur: 0 };
    /** A word's pose `e` of the way (0 → 1) through its entrance. */
    const entrance = (motion: Motion, node: WordNode, e: number, side: number): Pose => {
      const size = node.spot.size;
      const pose = { ...rest, opacity: e };
      switch (motion) {
        case 'rise': pose.y = (1 - e) * size * 0.4; pose.blur = (1 - e) * 6; break;
        case 'blurIn': pose.scale = 0.9 + 0.1 * e; pose.blur = (1 - e) * 16; break;
        case 'slide': pose.x = side * (1 - e) * size * 0.9; pose.blur = (1 - e) * 10; break;
        case 'depthIn': pose.z = -(1 - e) * 420; pose.blur = (1 - e) * 12; break;
        case 'flipUp': pose.rx = -(1 - e) * 88; pose.y = (1 - e) * size * 0.25; pose.opacity = clamp01(e * 2); break;
        case 'swing': pose.ry = side * (1 - e) * 72; pose.x = side * (1 - e) * size * 0.4; pose.opacity = clamp01(e * 2); break;
        case 'letters': case 'flipLetters': pose.opacity = 1; break;
      }
      return pose;
    };

    const transformOf = (spot: Spot, pose: Pose) =>
      `translate3d(${(spot.x + pose.x).toFixed(1)}px,${(spot.y + pose.y).toFixed(1)}px,${(spot.z + pose.z).toFixed(1)}px) `
      + `translate(${spot.left ? '0' : '-50%'},-50%) rotateX(${pose.rx.toFixed(2)}deg) rotateY(${pose.ry.toFixed(2)}deg) `
      + `rotateZ(${(spot.rz + pose.rz).toFixed(2)}deg) scale(${pose.scale.toFixed(4)})`;

    const apply = (node: WordNode, pose: Pose) => {
      const key = `${transformOf(node.spot, pose)}|${pose.opacity.toFixed(3)}|${pose.blur.toFixed(1)}`;
      if (key === node.last) return;
      node.last = key;
      node.el.style.transform = transformOf(node.spot, pose);
      node.el.style.opacity = pose.opacity.toFixed(3);
      node.el.style.filter = pose.blur > 0.2 ? `blur(${pose.blur.toFixed(1)}px)` : '';
    };

    /** A word's own entrance: big words get a showier one; beat words never split into letters. */
    const motionFor = (group: Group, word: TypeWord): Motion => {
      const base = word.emphasis ? showyFor(group, word) : group.motion;
      return word.beats && (base === 'letters' || base === 'flipLetters') ? 'rise' : base;
    };

    /** A hyphenated word's beats: waiting dim, each lifting into full light as it is sung. */
    const applyBeats = (node: WordNode, ms: number) => {
      node.word.beats?.forEach((beat, index) => {
        const span = node.beats[index];
        const lit = reduced ? (ms >= beat.startMs ? 1 : 0) : easeOutCubic(clamp01((ms - beat.startMs) / (enterMs * 0.7)));
        const key = lit.toFixed(3);
        if (!span || span.dataset.t === key) return;
        span.dataset.t = key;
        span.style.opacity = (0.28 + 0.72 * lit).toFixed(3);
        span.style.transform = lit < 1 ? `translateY(${((1 - lit) * node.spot.size * 0.1).toFixed(1)}px) scale(${(0.94 + 0.06 * lit).toFixed(3)})` : '';
      });
    };

    /** A word's letters arriving one after another: fading up, or turning over. */
    const applyLetters = (node: WordNode, motion: Motion, ms: number) => {
      node.letters.forEach((letter, index) => {
        const t = reduced ? 1 : easeOutCubic(Math.max(0, (ms - node.word.startMs - index * 34) / enterMs));
        const flip = motion === 'flipLetters';
        const key = t.toFixed(3);
        if (letter.dataset.t === key) return;
        letter.dataset.t = key;
        letter.style.opacity = (flip ? clamp01(t * 2) : t).toFixed(3);
        letter.style.transform = flip
          ? `rotateX(${(-(1 - t) * 90).toFixed(1)}deg)`
          : `translateY(${((1 - t) * node.spot.size * 0.3).toFixed(1)}px)`;
        letter.style.filter = !flip && t < 0.98 ? `blur(${((1 - t) * 6).toFixed(1)}px)` : '';
      });
    };

    /** Every word of a line in focus, at `ms`. */
    const pose = (group: Group, ms: number, now: number) => {
      const { line } = group;
      const current = wordAt(line, ms);
      const oneAtATime = line.layout === 'punch' || line.layout === 'drop';
      group.words.forEach((node, index) => {
        const motion = motionFor(group, node.word);
        const side = node.word.index % 2 ? 1 : -1;
        if (index > current) { apply(node, { ...rest, opacity: 0 }); return; }
        const t = reduced ? 1 : clamp01((ms - node.word.startMs) / enterMs);
        let shown = line.layout === 'drop' && t < 1
          ? { ...rest, y: -(1 - easeOutCubic(t)) * node.spot.size * 0.5, opacity: easeOutCubic(t), blur: (1 - easeOutCubic(t)) * 8 }
          : entrance(motion, node, easeOutCubic(t), side);
        if (oneAtATime && index < current) {
          // Replaced: lifts up and backs away out of focus, timed from when its own successor
          // came in (so a word long gone never comes back), and gone well before the next.
          const out = reduced || index < current - 1 ? 1 : easeOutCubic((ms - line.words[index + 1].startMs) / EXIT_MS);
          shown = { ...rest, z: -320 * out, y: -node.spot.size * 0.55 * out, opacity: 0.85 * (1 - out) ** 2, blur: 12 * out };
        } else if (!oneAtATime && index < current) {
          shown = { ...shown, opacity: line.layout === 'stack' ? 0.45 : 0.6 };
        }
        apply(node, shown);
        if (node.letters.length) applyLetters(node, motion, ms);
        if (node.beats.length) applyBeats(node, ms);
        // Echoes ease out behind a big word once it has landed.
        const settle = clamp01((t - 0.6) / 0.4) * (oneAtATime && index < current ? 0 : 1);
        node.echoes.forEach((echo, step) => {
          const key = `${(shown.z).toFixed(0)}|${settle.toFixed(3)}|${shown.opacity.toFixed(2)}`;
          if (echo.dataset.k === key) return;
          echo.dataset.k = key;
          echo.style.transform = transformOf({ ...node.spot, z: node.spot.z - 26 * (step + 1) * settle }, { ...shown, blur: 0 });
          echo.style.opacity = (settle * shown.opacity * (0.4 - step * 0.1)).toFixed(3);
        });
        if (node.word.emphasis && t > 0 && t < 0.5) sparkle(node, now);
      });
      group.backing.forEach((node) => {
        const t = reduced ? 1 : easeOutCubic(Math.max(0, (ms - node.word.startMs) / enterMs));
        apply(node, { ...rest, y: (1 - t) * node.spot.size * 0.5, opacity: 0.6 * t, blur: (1 - t) * 6 });
      });
    };

    /** A small burst of sparkles where a big word lands. */
    const sparkle = (node: WordNode, now: number) => {
      const key = `${node.word.line}:${node.word.index}`;
      if (reduced || sparked.has(key)) return;
      sparked.add(key);
      const count = Math.round(7 + 5 * intensity);
      const reach = Math.min(node.spot.size, height * 0.25);
      const dots: [number, number, number][] = Array.from({ length: count }, (_, index) => [
        (index / count) * Math.PI * 2 + node.word.jitter[1],
        reach * (0.55 + 0.35 * fract(index * 0.618 + node.word.jitter[2])),
        1.2 + fract(index * 0.37) * 1.8,
      ]);
      const x = width / 2 + node.spot.x + (node.spot.left ? measure(node.el.textContent ?? '', node.spot.size) / 2 : 0) - cam.x;
      sparks.push({ x, y: height / 2 + node.spot.y - cam.y, born: now, dots });
    };

    /** An old line: back, smaller, off to one side, turned a little, and out of focus. */
    const placeGroup = (group: Group) => {
      const d = group.depth;
      const opacity = group.focused ? 1 : Math.max(0, 1 - d / 2.4) ** 1.8;
      const transform = d < 0.001 ? 'none'
        : `translate3d(${(group.side * width * 0.16 * d).toFixed(1)}px,${(-height * 0.08 * d).toFixed(1)}px,${(-440 * d).toFixed(1)}px) rotateY(${(-group.side * 9 * d).toFixed(2)}deg)`;
      const blur = reduced ? 0 : 7 * d;
      const key = `${transform}|${opacity.toFixed(3)}|${blur.toFixed(1)}`;
      if (key === group.last) return;
      group.last = key;
      group.el.style.transform = transform;
      group.el.style.opacity = opacity.toFixed(3);
      group.el.style.filter = blur > 0.2 ? `blur(${blur.toFixed(1)}px)` : '';
    };

    const hexAlpha = (value: number) => Math.round(clamp01(value) * 255).toString(16).padStart(2, '0');
    const hexAccent = () => (/^#[0-9a-f]{6}$/iu.test(palette.accent) ? palette.accent : '#ff6a4d');

    /** The backdrop: gradient, a slow light leak, motes (with a little parallax), vignette, grain. */
    const background = (index: number, now: number, dt: number) => {
      const shift = index < 0 ? 0 : index % palette.colors.length;
      const drift = reduced ? 0 : Math.sin(now / 4000) * 0.15;
      const gradient = ctx.createLinearGradient(width * (0.1 + drift), 0, width * (0.9 - drift), height);
      gradient.addColorStop(0, palette.colors[shift]);
      gradient.addColorStop(1, palette.colors[(shift + 2) % palette.colors.length]);
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, width, height);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
      ctx.fillRect(0, 0, width, height);
      if (!reduced) {
        // A warm light leak wandering slowly round the edges.
        const angle = now / 26000;
        const lx = width * (0.5 + Math.cos(angle) * 0.45);
        const ly = height * (0.5 + Math.sin(angle * 1.3) * 0.4);
        const leak = ctx.createRadialGradient(lx, ly, 0, lx, ly, Math.max(width, height) * 0.5);
        leak.addColorStop(0, `${hexAccent()}${hexAlpha(0.14 + 0.06 * intensity)}`);
        leak.addColorStop(1, `${hexAccent()}00`);
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        ctx.fillStyle = leak;
        ctx.fillRect(0, 0, width, height);
        ctx.restore();
        const count = Math.round(MOTES * (0.45 + 0.55 * intensity));
        ctx.save();
        ctx.fillStyle = '#fff';
        for (let at = 0; at < MOTES; at += 1) {
          const mote = motes[at];
          mote.y -= mote.speed * (0.6 + 0.8 * intensity) * (dt / 1000);
          if (mote.y < -0.02) { mote.y = 1.02; mote.x = fract(mote.x + 0.382); }
          if (at >= count) continue;
          ctx.globalAlpha = 0.22 * Math.min(1, mote.y * 4, (1 - mote.y) * 4);
          ctx.beginPath();
          ctx.arc((mote.x + Math.sin(now / 3000 + mote.phase) * 0.01) * width - cam.x * 0.3 - cam.ry * 4, mote.y * height - cam.y * 0.3 + cam.rx * 4, mote.size, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
      const vignette = ctx.createRadialGradient(width / 2, height / 2, Math.min(width, height) * 0.35, width / 2, height / 2, Math.max(width, height) * 0.75);
      vignette.addColorStop(0, 'rgba(0,0,0,0)');
      vignette.addColorStop(1, 'rgba(0,0,0,0.45)');
      ctx.fillStyle = vignette;
      ctx.fillRect(0, 0, width, height);
      if (grain) {
        const pattern = ctx.createPattern(grain, 'repeat');
        if (pattern) {
          ctx.save();
          ctx.globalAlpha = 0.07;
          ctx.globalCompositeOperation = 'overlay';
          ctx.fillStyle = pattern;
          ctx.fillRect(0, 0, width, height);
          ctx.restore();
        }
      }
    };

    const drawSparks = (now: number) => {
      sparks = sparks.filter((spark) => now - spark.born < SPARK_MS);
      for (const spark of sparks) {
        const t = (now - spark.born) / SPARK_MS;
        const out = easeOutCubic(t);
        ctx.save();
        ctx.fillStyle = hexAccent();
        ctx.globalAlpha = 0.85 * (1 - easeInOutSine(t));
        for (const [angle, reach, size] of spark.dots) {
          ctx.beginPath();
          ctx.arc(spark.x + Math.cos(angle) * reach * (0.6 + out), spark.y + Math.sin(angle) * reach * 0.5 * (0.6 + out), size * (1 - t * 0.5), 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    };

    /** A pause: three small dots, gently rising and falling. */
    const restDots = (now: number, alpha: number) => {
      const pulse = reduced ? 0 : Math.sin(now / 600) * 0.5 + 0.5;
      const dot = Math.max(4, Math.min(width, height) * 0.012);
      for (let at = 0; at < 3; at += 1) {
        const lift = reduced ? 0 : Math.sin(now / 600 - at * 0.7) * dot * 0.8;
        ctx.save();
        ctx.globalAlpha = (0.35 + 0.35 * pulse) * alpha;
        ctx.fillStyle = '#fff';
        ctx.beginPath();
        ctx.arc(width / 2 + (at - 1) * dot * 3.2, height / 2 + lift, dot, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    };

    let restingSince = 0;
    let wasResting = true;

    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      render(now);
    };

    function render(now: number) {
      // Everything eases by elapsed time, not per frame, so a busy or throttled frame rate
      // never speeds the motion up or slows it down.
      const dt = lastFrame ? Math.min(100, now - lastFrame) : 16.67;
      const steps = dt / (1000 / 60);
      lastFrame = now;
      const ms = clock.current() * 1000;
      if (now - paletteAt > 1000) { palette = readPalette(); paletteAt = now; }

      // Tempo and energy (heard, never shown on the beat): set how lively the moves are.
      engine.readFrequency(bins);
      let bass = 0;
      for (let at = 1; at < 9; at += 1) bass += bins[at];
      bass /= 8 * 255;
      let loud = 0;
      const span = Math.min(96, bins.length);
      for (let at = 1; at < span; at += 1) loud += bins[at];
      loud /= Math.max(1, span - 1) * 255;
      const keep = 0.95 ** steps;
      average = average * keep + bass * (1 - keep);
      level = level * 0.99 ** steps + loud * (1 - 0.99 ** steps);
      if (bass > KICK_FLOOR && bass > average * KICK_RATIO && now - lastKick > KICK_GAP_MS) { lastKick = now; kicks.push(now); }
      while (kicks.length && now - kicks[0] > TEMPO_WINDOW_MS) kicks.shift();
      if (now - tempoAt > 500) { bpm = tempoFromKicks(kicks) ?? bpm; tempoAt = now; }
      const pace = bpm ? clamp01((bpm - 75) / 85) : 0.35;
      const target = clamp01(0.55 * pace + 0.45 * clamp01((level - 0.12) / 0.35));
      intensity += (target - intensity) * (1 - 0.985 ** steps);
      enterMs = ENTER_SLOW_MS - (ENTER_SLOW_MS - ENTER_FAST_MS) * intensity;

      let index = lineAt(lines, ms);
      // The clock can wobble a few ms backwards; don't flick back to the last line for that.
      if (index === lastIndex - 1 && lines[lastIndex] && lines[lastIndex].startMs - ms < 250) index = lastIndex;
      const line = index >= 0 ? lines[index] : null;
      const next = lines[index + 1] ?? null;
      // A pause is decided by the gap after the line, not the time left in it, so it can't
      // switch off again partway through and bring the line back.
      const resting = !line || (ms > line.endMs + 400 && next !== null && next.startMs - line.endMs > REST_MS + 400) || (!next && ms > line.endMs + 2500);
      if (resting && !wasResting) restingSince = now;
      wasResting = resting;
      // A line that has stepped back never comes forward again.
      const wanted = resting || index === retired ? -1 : index;

      // A seek (anything but moving on to the next line, or into a pause) clears the scene.
      if (index !== lastIndex && index !== lastIndex + 1) {
        for (const group of groups) group.el.remove();
        groups = [];
        retired = -1;
        sparked.clear();
        sparks = [];
      }
      lastIndex = index;
      const focused = groups[0]?.focused ? groups[0] : null;
      if (focused && focused.index !== wanted) {
        // The line in focus steps back behind the next one (or into the pause).
        focused.focused = false;
        retired = focused.index;
        if (reduced) { focused.el.remove(); groups.shift(); }
      }
      if (wanted >= 0 && !(groups[0]?.focused && groups[0].index === wanted)) groups.unshift(makeGroup(wanted));
      // Old lines ease back to their place in the stack, and only ever backwards.
      const back = 1 - BACK_EASE ** steps;
      let rank = 0;
      for (const group of groups) {
        if (group.focused) { group.depth = 0; continue; }
        rank += 1;
        const place = rank + (resting ? 2.2 : 0);
        group.depth += Math.max(0, place - group.depth) * back * (resting ? 0.4 : 1);
      }
      groups = groups.filter((group, at) => {
        const keepIt = group.focused || (group.depth < 2.4 && at <= LAYERS);
        if (!keepIt) group.el.remove();
        return keepIt;
      });

      // The camera glides to this line's angle: a slight turn and pan, with a slow orbit.
      const seed = line?.seed ?? 0.5;
      const orbit = reduced ? 0 : now / 9000;
      const aim = reduced || !line ? { x: 0, y: 0, rx: 0, ry: 0 } : {
        x: (fract(seed * 3.7) - 0.5) * width * 0.03,
        y: (fract(seed * 5.3) - 0.5) * height * 0.025,
        // In a duet the camera also leans a little toward whoever is singing.
        ry: (fract(seed * 11.3) - 0.5) * (8 + 8 * intensity) + Math.sin(orbit) * 1.5 - (line ? sideOf(line) : 0) * 3,
        rx: (fract(seed * 19.1) - 0.5) * (5 + 4 * intensity) + Math.cos(orbit * 0.8) * 1,
      };
      const glide = 1 - CAMERA_EASE ** steps;
      cam.x += (aim.x - cam.x) * glide;
      cam.y += (aim.y - cam.y) * glide;
      cam.rx += (aim.rx - cam.rx) * glide;
      cam.ry += (aim.ry - cam.ry) * glide;
      stage.style.transform = `rotateX(${cam.rx.toFixed(3)}deg) rotateY(${cam.ry.toFixed(3)}deg) translate3d(${(-cam.x).toFixed(1)}px,${(-cam.y).toFixed(1)}px,0)`;

      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      background(index, now, dt);
      for (const group of groups) {
        placeGroup(group);
        if (group.focused) pose(group, ms, now);
      }
      if (resting) restDots(now, clamp01((now - restingSince - 500) / 600));
      drawSparks(now);
    }
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
      for (const group of groups) group.el.remove();
    };
  }, [lines]);

  return (
    <div ref={root} className="type-view" role="img" aria-label="Typography edit of the lyrics">
      <canvas ref={backdrop} className="type-backdrop" />
      <div className="type-stage"><div ref={world} className="type-world" /></div>
    </div>
  );
}

/** A small tile of static film grain (drawn once). */
function makeGrain(): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const tile = document.createElement('canvas');
  tile.width = 160;
  tile.height = 160;
  const context = tile.getContext('2d');
  if (!context) return null;
  const image = context.createImageData(160, 160);
  let seed = 7;
  for (let at = 0; at < image.data.length; at += 4) {
    seed = (seed * 16807) % 2147483647;
    const value = seed % 256;
    image.data[at] = value;
    image.data[at + 1] = value;
    image.data[at + 2] = value;
    image.data[at + 3] = 255;
  }
  context.putImageData(image, 0, 0);
  return tile;
}

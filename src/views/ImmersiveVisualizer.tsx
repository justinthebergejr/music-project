import { useEffect, useRef } from 'react';
import { getAudioEngine } from '../core/audio/AudioEngine';
import type { VisualizerStyle } from '../core/settings/settings';
import { reducedMotion } from './videoMorph';

interface Particle { x: number; y: number; vx: number; vy: number; size: number; life: number; hue: number }

/** Bars on a log scale, so the bass doesn't take half the width. */
function logBands(spectrum: Uint8Array, count: number, out: Float32Array) {
  const bins = spectrum.length;
  const min = 2;
  const max = Math.floor(bins * 0.72);
  for (let i = 0; i < count; i += 1) {
    const from = Math.floor(min * (max / min) ** (i / count));
    const to = Math.max(from + 1, Math.floor(min * (max / min) ** ((i + 1) / count)));
    let sum = 0;
    for (let b = from; b < to; b += 1) sum += spectrum[b];
    out[i] = sum / (to - from) / 255;
  }
}

function energy(spectrum: Uint8Array, from: number, to: number): number {
  let sum = 0;
  for (let i = from; i < to; i += 1) sum += spectrum[i];
  return sum / (to - from) / 255;
}

/**
 * Immersive mode's visualizer: drawn behind the cover and lyrics from the app's one
 * analyser, in the accent color. `anchor` is the cover, which the radial style rings.
 */
export function ImmersiveVisualizer({ style, hidden, anchor }: {
  style: VisualizerStyle; hidden: boolean; anchor: () => HTMLElement | null;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const anchorRef = useRef(anchor);
  anchorRef.current = anchor;

  useEffect(() => {
    const element = canvas.current;
    const context = element?.getContext('2d');
    if (!element || !context || style === 'off' || hidden || reducedMotion()) return;
    const engine = getAudioEngine();
    const spectrum = new Uint8Array(engine.analyser.frequencyBinCount);
    const wave = new Uint8Array(engine.analyser.fftSize);
    const bars = new Float32Array(72);
    const shown = new Float32Array(72);
    const particles: Particle[] = [];
    let accent = '#ff664d';
    let accentRead = 0;
    let frame = 0;
    let width = 0;
    let height = 0;
    const ratio = Math.min(window.devicePixelRatio || 1, 1.5);

    const resize = () => {
      const box = element.getBoundingClientRect();
      width = box.width;
      height = box.height;
      element.width = Math.max(1, Math.round(width * ratio));
      element.height = Math.max(1, Math.round(height * ratio));
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(element);

    const draw = (now: number) => {
      frame = requestAnimationFrame(draw);
      if (now - accentRead > 500) {
        accentRead = now;
        accent = getComputedStyle(element).getPropertyValue('--accent').trim() || accent;
      }
      engine.readFrequency(spectrum);
      context.clearRect(0, 0, width, height);
      const bass = energy(spectrum, 1, 10);
      const mids = energy(spectrum, 10, 120);
      const highs = energy(spectrum, 120, 400);

      if (style === 'bars') {
        logBands(spectrum, bars.length, bars);
        const gap = 4;
        const barWidth = (width - gap * (bars.length - 1)) / bars.length;
        const floor = height;
        const tall = height * 0.42;
        context.fillStyle = accent;
        for (let i = 0; i < bars.length; i += 1) {
          // Rise fast, fall slowly: steady instead of flickery.
          shown[i] = Math.max(bars[i], shown[i] - 0.018);
          const h = Math.max(3, shown[i] ** 1.4 * tall);
          const x = i * (barWidth + gap);
          context.globalAlpha = 0.22 + shown[i] * 0.55;
          context.beginPath();
          context.roundRect(x, floor - h, barWidth, h + 8, Math.min(6, barWidth / 2));
          context.fill();
        }
      } else if (style === 'wave') {
        engine.readWaveform(wave);
        const mid = height * 0.55;
        for (let layer = 0; layer < 3; layer += 1) {
          context.beginPath();
          const amp = height * (0.16 + layer * 0.07) * (0.6 + mids);
          for (let i = 0; i < wave.length; i += 4) {
            const x = (i / (wave.length - 1)) * width;
            const y = mid + ((wave[i] - 128) / 128) * amp * (1 - layer * 0.25);
            if (i === 0) context.moveTo(x, y); else context.lineTo(x, y);
          }
          context.strokeStyle = accent;
          context.globalAlpha = 0.55 - layer * 0.15;
          context.lineWidth = 3 - layer * 0.6;
          context.lineJoin = 'round';
          context.stroke();
        }
      } else if (style === 'radial') {
        logBands(spectrum, 64, bars);
        const cover = anchorRef.current()?.getBoundingClientRect();
        const box = element.getBoundingClientRect();
        const cx = cover ? cover.left + cover.width / 2 - box.left : width / 2;
        const cy = cover ? cover.top + cover.height / 2 - box.top : height / 2;
        const inner = cover ? Math.max(cover.width, cover.height) * 0.56 + 6 : Math.min(width, height) * 0.22;
        const reach = Math.min(width, height) * 0.2;
        context.strokeStyle = accent;
        context.lineCap = 'round';
        context.lineWidth = 4;
        const spokes = 128;
        for (let i = 0; i < spokes; i += 1) {
          // Mirror the spectrum around the circle so it is symmetric.
          const band = i < spokes / 2 ? i : spokes - 1 - i;
          shown[band] = Math.max(bars[band], shown[band] - 0.012);
          const level = shown[band] ** 1.3;
          const angle = (i / spokes) * Math.PI * 2 - Math.PI / 2;
          const r2 = inner + 4 + level * reach;
          context.globalAlpha = 0.25 + level * 0.6;
          context.beginPath();
          context.moveTo(cx + Math.cos(angle) * inner, cy + Math.sin(angle) * inner);
          context.lineTo(cx + Math.cos(angle) * r2, cy + Math.sin(angle) * r2);
          context.stroke();
        }
        context.globalAlpha = 0.18 + bass * 0.35;
        context.beginPath();
        context.arc(cx, cy, inner + 2 + bass * 18, 0, Math.PI * 2);
        context.lineWidth = 2;
        context.stroke();
      } else if (style === 'particles') {
        const spawn = Math.round(1 + bass * 6 + highs * 3);
        for (let i = 0; i < spawn && particles.length < 260; i += 1) {
          particles.push({
            x: Math.random() * width, y: height + 10, vx: (Math.random() - 0.5) * 0.6, vy: -(0.6 + Math.random() * 1.4),
            size: 1.5 + Math.random() * 3.5, life: 1, hue: Math.random(),
          });
        }
        context.fillStyle = accent;
        context.globalCompositeOperation = 'lighter';
        const lift = 1 + bass * 3.2;
        for (let i = particles.length - 1; i >= 0; i -= 1) {
          const p = particles[i];
          p.x += p.vx + Math.sin((p.y + p.hue * 500) / 60) * 0.4;
          p.y += p.vy * lift;
          p.life -= 0.0025 + (1 - p.y / height) * 0.002;
          if (p.life <= 0 || p.y < -20) { particles.splice(i, 1); continue; }
          context.globalAlpha = Math.min(1, p.life) * (0.35 + highs * 0.6);
          context.beginPath();
          context.arc(p.x, p.y, p.size * (0.8 + bass * 0.9), 0, Math.PI * 2);
          context.fill();
        }
        context.globalCompositeOperation = 'source-over';
      }
      context.globalAlpha = 1;
    };
    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      context.clearRect(0, 0, width, height);
    };
  }, [style, hidden]);

  return <canvas ref={canvas} className="vt-visualizer" data-style={style} data-hidden={hidden || style === 'off' || undefined} aria-hidden="true" />;
}

import type { Ref } from 'react';
import { EQ_BANDS } from '../core/audio/AudioEngine';
import type { Check } from '../features/smoke/checks';
import { Icon } from './AppShell';

/** Presentational controls: no native calls, audio ownership, or playback decisions. */
export function SourcePanel({
  url, onUrlChange, onResolve, onOpenLocal, busy, toolchainReady, nativeAvailable, localFiles = nativeAvailable,
}: {
  url: string;
  onUrlChange: (value: string) => void;
  onResolve: () => void;
  onOpenLocal: () => void;
  busy: string | null;
  toolchainReady: boolean;
  nativeAvailable: boolean;
  /** Opening a file from disk: the desktop app only. */
  localFiles?: boolean;
}) {
  const canResolve = !busy && toolchainReady && nativeAvailable && Boolean(url.trim());
  return (
    <form className="source-toolbar" aria-label="Playback source" aria-busy={Boolean(busy)}
      onSubmit={(event) => { event.preventDefault(); if (canResolve) onResolve(); }}>
      <input aria-label="YouTube URL" type="url" value={url} onChange={(event) => onUrlChange(event.target.value)}
        placeholder="Paste YouTube URL…" spellCheck={false} autoComplete="off" />
      <button className="resolve-button" type="submit" disabled={!canResolve}>{busy === 'Resolving…' ? 'Resolving…' : 'Resolve'}</button>
      <span className="toolbar-divider" aria-hidden="true" />
      <button className="icon-button open-file" type="button" onClick={onOpenLocal}
        aria-label="Open file" title="Open file" disabled={Boolean(busy) || !localFiles}>
        <Icon name="folder" />
      </button>
    </form>
  );
}

export function EqPanel({ gains, onChange }: {
  gains: number[];
  onChange: (index: number, db: number) => void;
}) {
  return (
    <section className="panel equalizer-panel" id="equalizer" aria-labelledby="equalizer-label">
      <h2 id="equalizer-label">Equalizer</h2>
      <div className="eq">
        {EQ_BANDS.map((band, index) => (
          <label className="band" key={band}>
            <output>{(gains[index] ?? 0) > 0 ? '+' : ''}{gains[index] ?? 0}</output>
            <input className="slider" type="range" min={-12} max={12} step={0.5}
              value={gains[index] ?? 0} aria-label={`${band} Hz`}
              aria-valuetext={`${gains[index] ?? 0} dB`}
              onChange={(event) => onChange(index, Number(event.target.value))} />
            <span>{band >= 1000 ? `${band / 1000}k` : band}</span>
          </label>
        ))}
      </div>
    </section>
  );
}

export function VisualizerPanel({ canvasRef, peak }: {
  canvasRef: Ref<HTMLCanvasElement>;
  peak: number;
}) {
  return (
    <section className="panel visual" aria-labelledby="visualizer-label">
      <div className="module-header">
        <h2 id="visualizer-label">Visualizer</h2>
        <output className="peak-readout" aria-label="Analyser peak" aria-live="off">{peak.toFixed(3)}</output>
      </div>
      <canvas ref={canvasRef} aria-label="Audio spectrum" role="img" />
    </section>
  );
}

export function ChecklistPanel({ checks }: { checks: Check[] }) {
  return (
    <section className="diagnostic-module">
      <h2>Audio Engine</h2>
      <ul className="checks">
        {checks.map((check) => (
          <li key={check.id} data-state={check.state}>
            <span className="check-dot" aria-hidden="true" />
            <div>
              <span className="sr-only">{check.state === 'todo' ? 'Pending' : check.state === 'pass' ? 'Passed' : 'Failed'}: </span>
              <div>{check.label}</div>
              {check.detail && <div className="check-detail">{check.detail}</div>}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function LogPanel({ log }: { log: string[] }) {
  return (
    <section className="diagnostic-module log-panel">
      <h2>Log</h2>
      <pre>{log.join('\n') || '—'}</pre>
    </section>
  );
}

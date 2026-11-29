import { useCallback, useEffect, useRef, useState } from 'react';
import { open } from '@tauri-apps/plugin-dialog';
import './App.css';
import { EQ_BANDS, getAudioEngine } from './core/audio/AudioEngine';
import { CanvasVisualizer } from './core/visualizer/CanvasVisualizer';
import { importLocalTrack, keepPathsForTrack, resolveYouTubeTrack } from './core/platform/media';
import { DEFAULT_CACHE_CAP_BYTES, cacheEvict } from './core/platform/cache';
import type { ToolchainStatus } from './core/platform/toolchain';
import { usePlayer } from './features/player/usePlayer';
import { useAnalyserProbe } from './features/smoke/useAnalyserProbe';
import { useToolchainStatus } from './features/smoke/useToolchainStatus';
import { INITIAL_CHECKS, type Check, type CheckState } from './features/smoke/checks';
import { AppShell } from './views/AppShell';
import { NowPlaying } from './views/NowPlaying';
import { isTauri } from './core/platform/runtime';
import {
  ChecklistPanel,
  EqPanel,
  LogPanel,
  SourcePanel,
  ToolchainBanner,
  VisualizerPanel,
} from './views/SmokePanels';

const TEST_URL = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';

export default function App() {
  const { controller: player, snapshot } = usePlayer();
  const engineRef = useRef(getAudioEngine());
  const engine = engineRef.current;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const visualizerRef = useRef<CanvasVisualizer | null>(null);
  const evictedTrackRef = useRef<string | null>(null);

  const [checks, setChecks] = useState<Check[]>(INITIAL_CHECKS);
  const [url, setUrl] = useState(TEST_URL);
  const [busy, setBusy] = useState<string | null>(null);
  const [eq, setEq] = useState<number[]>(() => EQ_BANDS.map(() => 0));
  const [log, setLog] = useState<string[]>([]);
  const [env, setEnv] = useState('');
  const [volume, setVolume] = useState(1);

  const note = useCallback((line: string) => {
    setLog((previous) => [`${new Date().toLocaleTimeString()}  ${line}`, ...previous].slice(0, 60));
  }, []);

  const setCheck = useCallback((id: string, state: CheckState, detail?: string) => {
    setChecks((previous) => previous.map((check) => (check.id === id ? { ...check, state, detail } : check)));
  }, []);

  // The controller owns the audio element; this component owns only the canvas.
  useEffect(() => {
    setCheck('graph', 'pass', `${engine.ctx.state} · ${engine.ctx.sampleRate} Hz`);
    setEnv(
      `${isTauri() ? (navigator.userAgent.includes('Mac') ? 'macOS/WKWebView' : 'Windows/WebView2') : 'Browser preview · native playback unavailable'} · dpr ${window.devicePixelRatio.toFixed(2)}`,
    );

    const canvas = canvasRef.current;
    if (!canvas) return;
    const visualizer = new CanvasVisualizer(canvas, engine.analyser, engine.ctx);
    visualizer.start();
    visualizerRef.current = visualizer;

    return () => {
      visualizer.dispose();
      visualizerRef.current = null;
    };
  }, [engine, setCheck]);

  const applyToolchain = useCallback(
    (status: ToolchainStatus) => {
      if (status.phase === 'ready' && status.version) {
        setCheck('toolchain', 'pass', `yt-dlp ${status.version}`);
      } else if (status.phase === 'error') {
        setCheck('toolchain', 'fail', status.detail ?? 'toolchain unavailable');
      } else {
        setCheck('toolchain', 'todo', status.detail ?? undefined);
      }
    },
    [setCheck],
  );

  const { status: toolchain, recheck } = useToolchainStatus(applyToolchain, note);

  const onAnalyserResult = useCallback(
    (peak: number) => {
      setCheck('analyser', peak > 0.005 ? 'pass' : 'fail', `peak ${peak.toFixed(3)}`);
      note(`analyser peak ${peak.toFixed(3)} (${peak > 0.005 ? 'live' : 'SILENT — check CORS'})`);
    },
    [note, setCheck],
  );

  const probeKey = snapshot.state === 'playing' ? (snapshot.track?.id ?? null) : null;
  const { peak } = useAnalyserProbe(engine, probeKey, onAnalyserResult);

  // Bound the cache once per played track. The playing file is protected, as are local
  // library paths; `.part` downloads are skipped inside the Rust walk.
  useEffect(() => {
    if (snapshot.state !== 'playing' || !snapshot.track) return;
    if (evictedTrackRef.current === snapshot.track.id) return;
    evictedTrackRef.current = snapshot.track.id;

    const keep = keepPathsForTrack(snapshot.track);
    void cacheEvict(DEFAULT_CACHE_CAP_BYTES, keep).catch((error) => {
      note(`cache evict failed: ${String(error)}`);
    });
  }, [note, snapshot.state, snapshot.track]);

  const resolveYouTube = useCallback(async () => {
    const target = url.trim();
    if (!target) return;
    setBusy('resolving with yt-dlp…');
    setCheck('resolve', 'todo');
    setCheck('yt', 'todo');

    try {
      // Resume before metadata resolution consumes the click's user activation.
      const resumed = engine.resume();
      resumed.catch(() => undefined);
      const started = performance.now();
      const track = await resolveYouTubeTrack(target);
      const elapsed = Math.round(performance.now() - started);
      setCheck('resolve', 'pass', `cached in ${elapsed}ms · ${track.id.replace(/^yt:/, '')}`);
      note(`resolved "${track.title}" in ${elapsed}ms`);

      await resumed;
      await player.playTrack(track);
      const { error, state } = player.getSnapshot();
      if (error && error.code !== 'aborted') {
        setCheck('yt', 'fail', error.message);
        note(`playback failed: ${error.message}`);
      } else {
        setCheck('yt', state === 'playing' ? 'pass' : 'todo', state === 'playing' ? undefined : `playback ${state}`);
      }
    } catch (error) {
      setCheck('resolve', 'fail', String(error));
      note(`resolve failed: ${String(error)}`);
    } finally {
      setBusy(null);
    }
  }, [engine, note, player, setCheck, url]);

  const openLocal = useCallback(async () => {
    setBusy('opening file…');
    try {
      const resumed = engine.resume();
      resumed.catch(() => undefined);
      const picked = await open({
        multiple: false,
        directory: false,
        filters: [{ name: 'Audio', extensions: ['m4a', 'mp3', 'flac', 'wav', 'ogg', 'opus', 'aac'] }],
      });
      if (typeof picked !== 'string') return;

      const track = await importLocalTrack(picked);
      await resumed;
      await player.playTrack(track);
      const { error, state } = player.getSnapshot();
      if (error && error.code !== 'aborted') {
        setCheck('local', 'fail', error.message);
        note(`local playback failed: ${error.message}`);
      } else {
        setCheck('local', state === 'playing' ? 'pass' : 'todo', state === 'playing' ? track.title : `playback ${state}`);
        note(`serving local file: ${track.title}`);
      }
    } catch (error) {
      setCheck('local', 'fail', String(error));
      note(`local file failed: ${String(error)}`);
    } finally {
      setBusy(null);
    }
  }, [engine, note, player, setCheck]);

  const togglePlay = useCallback(() => {
    if (snapshot.state === 'playing' || snapshot.state === 'loading') player.pause();
    else void player.play();
  }, [player, snapshot.state]);

  const seekTest = useCallback(async () => {
    if (!snapshot.track || snapshot.durationSec <= 0) {
      setCheck('seek', 'fail', 'load a track first');
      return;
    }

    await engine.resume();
    const target = snapshot.durationSec * 0.8;
    const started = performance.now();
    player.seek(target);

    const reached = await new Promise<boolean>((resolve) => {
      const finish = (value: boolean) => {
        window.clearTimeout(timer);
        unsubscribe();
        resolve(value);
      };
      const unsubscribe = player.subscribe(() => {
        if (Math.abs(player.getSnapshot().positionSec - target) < 0.75) finish(true);
      });
      const timer = window.setTimeout(() => finish(false), 2000);
    });

    const elapsed = Math.round(performance.now() - started);
    setCheck('seek', reached && elapsed < 500 ? 'pass' : 'fail', `${elapsed}ms to 80%`);
    note(`seek to 80% took ${elapsed}ms${elapsed >= 500 ? ' — release-build protocol problem?' : ''}`);
  }, [engine, note, player, setCheck, snapshot.durationSec, snapshot.track]);

  const updateBand = useCallback(
    (index: number, db: number) => {
      engine.setBandGain(index, db);
      setEq((previous) => previous.map((value, i) => (i === index ? db : value)));
    },
    [engine],
  );

  return (
    <AppShell player={
      <NowPlaying snapshot={snapshot} volume={volume} onTogglePlay={togglePlay}
        onSeek={(seconds) => player.seek(seconds)}
        onVolume={(value) => { player.setVolume(value); setVolume(value); }}
        onPrevious={() => void player.previous()} onNext={() => void player.next()}
        onShuffle={(on) => player.setShuffle(on)} onRepeat={(mode) => player.setRepeat(mode)} />
    }>
      <header className="dashboard-header">
        <div className="eyebrow">Malice / foundation</div>
        <div className="dashboard-title"><h1>Good {new Date().getHours() < 12 ? 'morning' : new Date().getHours() < 18 ? 'afternoon' : 'evening'}.</h1><span className="tag">Smoke test</span></div>
        <p className="intro">A little sound. A solid foundation.</p>
        <div className="env">
          {env}
          {toolchain?.phase === 'ready' && toolchain.version ? ` · yt-dlp ${toolchain.version}` : ''}
        </div>
      </header>

      {isTauri() ? <ToolchainBanner status={toolchain} onRetry={recheck} /> :
        <p className="preview-notice">Layout preview only. Run <code>npm run tauri dev</code> for native playback; use a built bundle for smoke-test acceptance.</p>}

      <section id="source" className="source-section" aria-label="Playback source">
          <SourcePanel
            url={url}
            onUrlChange={setUrl}
            onResolve={resolveYouTube}
            onOpenLocal={openLocal}
            onRecheck={recheck}
            busy={busy}
            toolchainReady={toolchain?.phase === 'ready'}
            nativeAvailable={isTauri()}
          />
      </section>
      <div className="section-heading"><div><span className="eyebrow">Live audio</span><h2>Make some waves.</h2></div><span className="status-pill">One audio graph</span></div>
      <div className="audio-panels">
          <VisualizerPanel canvasRef={canvasRef} peak={peak} />
          <EqPanel gains={eq} onChange={updateBand} />
      </div>
      <section id="diagnostics" aria-labelledby="diagnostics-title">
        <div className="section-heading"><div><span className="eyebrow">Priority 1 / Windows + macOS</span><h2 id="diagnostics-title">Foundation checks</h2></div></div>
        <p className="intro">Run these before building the next feature. Green signals are not a substitute for hearing the built app on both platforms.</p>
        <div className="row test-actions">
          <button onClick={() => void seekTest()} disabled={!snapshot.track || snapshot.state === 'loading'}>Seek → 80%</button>
          <button onClick={() => player.seek(0)} disabled={!snapshot.track || snapshot.state === 'loading'}>Restart track</button>
        </div>
        <div className="diagnostic-panels">
          <ChecklistPanel checks={checks} />
          <LogPanel log={log} />
        </div>
      </section>
    </AppShell>
  );
}

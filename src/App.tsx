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
import { Diagnostics } from './views/Diagnostics';
import { CORAL_PALETTE } from './core/theme/tokens';
import { Greeting } from './views/Greeting';
import { MusicBrowser } from './views/MusicBrowser';
import { LIBRARY_TITLES, LIKED_SONGS, useMusicBrowser } from './features/music/useMusicBrowser';
import { useYouTubeAccount } from './features/account/useYouTubeAccount';
import { AccountControl } from './views/AccountControl';
import { musicTrack } from './core/music/types';
import musicNotices from '../docs/third-party-notices.md?raw';
import {
  ChecklistPanel,
  EqPanel,
  LogPanel,
  SourcePanel,
  VisualizerPanel,
} from './views/SmokePanels';

export default function App() {
  const { controller: player, snapshot } = usePlayer();
  const engineRef = useRef(getAudioEngine());
  const engine = engineRef.current;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const visualizerRef = useRef<CanvasVisualizer | null>(null);
  const evictedTrackRef = useRef<string | null>(null);

  const [checks, setChecks] = useState<Check[]>(INITIAL_CHECKS);
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [eq, setEq] = useState<number[]>(() => EQ_BANDS.map(() => 0));
  const [log, setLog] = useState<string[]>([]);
  const [env, setEnv] = useState('');
  const [volume, setVolume] = useState(1);
  const [sourceError, setSourceError] = useState<string | null>(null);
  const palette = CORAL_PALETTE;
  const account = useYouTubeAccount(isTauri());
  const music = useMusicBrowser(account.phase === 'connected');

  const playMusic = (index: number) => {
    const items = music.page?.items ?? [];
    const playable = items.map((item, originalIndex) => ({ item, originalIndex }))
      .filter(({ item }) => item.kind === 'song' && item.available);
    const queueIndex = index < 0 ? 0 : playable.findIndex(({ originalIndex }) => originalIndex === index);
    const queue = playable.map(({ item }) => musicTrack(item));
    void player.playQueue(queue, queueIndex).catch(() => note('Music playback failed'));
  };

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
      `${isTauri() ? (navigator.userAgent.includes('Mac') ? 'WKWebView' : 'WebView2') : 'Browser preview'} · ${engine.ctx.sampleRate / 1000} kHz`,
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

  useEffect(() => {
    visualizerRef.current?.setAccent(palette.accent);
  }, [palette.accent]);

  useEffect(() => {
    visualizerRef.current?.setPlaying(snapshot.state === 'playing');
  }, [snapshot.state]);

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
    setBusy('Resolving…');
    setSourceError(null);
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
      setSourceError('Resolution failed');
      setCheck('resolve', 'fail', String(error));
      note(`resolve failed: ${String(error)}`);
    } finally {
      setBusy(null);
    }
  }, [engine, note, player, setCheck, url]);

  const openLocal = useCallback(async () => {
    setBusy('Opening…');
    setSourceError(null);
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
      setSourceError('File unavailable');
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
    <AppShell palette={palette} toolbar={
      <SourcePanel url={url} onUrlChange={setUrl} onResolve={resolveYouTube} onOpenLocal={openLocal}
        busy={busy} toolchainReady={toolchain?.phase === 'ready'} nativeAvailable={isTauri()} />
    } status={
      <Diagnostics environment={env} toolchain={toolchain} activity={busy ?? sourceError}
        onRecheck={recheck} nativeAvailable={isTauri()}>
        <div className="test-actions">
          <button onClick={() => void seekTest().catch((error) => {
            setCheck('seek', 'fail', String(error));
            note(`seek failed: ${String(error)}`);
          })} disabled={!snapshot.track || snapshot.state === 'loading'}>Seek 80%</button>
          <button onClick={() => player.seek(0)} disabled={!snapshot.track || snapshot.state === 'loading'}>Restart</button>
        </div>
        <div className="diagnostic-panels">
          <ChecklistPanel checks={checks} />
          <LogPanel log={log} />
        </div>
        <details className="license-notices"><summary>Licenses</summary><pre>{musicNotices}</pre></details>
      </Diagnostics>
    } player={
      <NowPlaying snapshot={snapshot} volume={volume} onTogglePlay={togglePlay}
        onSeek={(seconds) => player.seek(seconds)}
        onVolume={(value) => { player.setVolume(value); setVolume(value); }}
        onPrevious={() => void player.previous()} onNext={() => void player.next()}
        onShuffle={(on) => player.setShuffle(on)} onRepeat={(mode) => player.setRepeat(mode)} />
    }>
      <Greeting />
      <MusicBrowser query={music.query} onQuery={music.setQuery} kind={music.kind}
        onKind={music.changeKind} page={music.page} title={music.collection?.item.title
          ?? (music.libraryKind ? LIBRARY_TITLES[music.libraryKind] : 'YouTube Music')}
        collection={Boolean(music.collection)} busy={music.busy} error={music.error}
        nativeAvailable={isTauri()} playbackAvailable={isTauri() && toolchain?.phase === 'ready'}
        atLimit={music.atLimit} onSearch={music.search} onOpen={music.open} onBack={music.back}
        onCancel={music.cancel} onMore={music.loadMore} onPlay={playMusic}
        onRetry={music.retry} library={account.phase === 'connected' ? {
          active: music.collection?.item.id === 'LM' ? 'liked' : music.libraryKind,
          onOpen: music.library, onLiked: () => music.open(LIKED_SONGS),
        } : undefined} account={
          <AccountControl phase={account.phase} busy={account.busy} error={account.error}
            nativeAvailable={isTauri()} onConnect={() => void account.connect()}
            onCancel={account.cancel} onDisconnect={() => void account.disconnect()} />
        } />
      <div className="audio-panels">
          <VisualizerPanel canvasRef={canvasRef} peak={snapshot.state === 'playing' ? peak : 0} />
          <EqPanel gains={eq} onChange={updateBand} />
      </div>
    </AppShell>
  );
}

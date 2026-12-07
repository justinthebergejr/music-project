import { useCallback, useEffect, useRef, useState, type MouseEvent } from 'react';
import { setFullscreenWindow } from './core/platform/window';
import { open } from '@tauri-apps/plugin-dialog';
import './App.css';
import './ComprehensiveArtworkTheme.css';
import './DynamicContrast.css';
import { EQ_BANDS, getAudioEngine } from './core/audio/AudioEngine';
import { CanvasVisualizer } from './core/visualizer/CanvasVisualizer';
import { importLocalTrack, keepPathsForTrack, resolveYouTubeTrack } from './core/platform/media';
import { DEFAULT_CACHE_CAP_BYTES, cacheEvict } from './core/platform/cache';
import { browseMusic } from './core/platform/music';
import { copyText, musicUrl, openExternal } from './core/platform/links';
import type { ToolchainStatus } from './core/platform/toolchain';
import { isTauri } from './core/platform/runtime';
import { musicTrack, type MusicItem } from './core/music/types';
import type { Track } from './core/library/types';
import { CORAL_PALETTE } from './core/theme/tokens';

import { usePlayer } from './features/player/usePlayer';
import { useMusicVideo } from './features/player/useMusicVideo';
import { useAnalyserProbe } from './features/smoke/useAnalyserProbe';
import { useToolchainStatus } from './features/smoke/useToolchainStatus';
import { INITIAL_CHECKS, type Check, type CheckState } from './features/smoke/checks';
import { useYouTubeAccount } from './features/account/useYouTubeAccount';
import { LIKED_SONGS, useAccountLibrary } from './features/library/useAccountLibrary';
import { useNavigation, type SearchFilter } from './features/navigation/useNavigation';
import { useHome } from './features/music/useHome';
import { AppShell } from './views/AppShell';
import { NowPlaying, type PlayerSheet, type VideoView } from './views/NowPlaying';
import { TitleBar } from './views/TitleBar';
import { SideNav } from './views/SideNav';
import { AccountButton } from './views/AccountButton';
import { ContextMenu, type MenuGroup, type MenuRequest } from './views/ContextMenu';
import { MusicContext, type MusicActions } from './views/MusicContext';
import { albumItem, artistItem } from './views/media';
import { Diagnostics } from './views/Diagnostics';
import { ChecklistPanel, EqPanel, LogPanel, SourcePanel, VisualizerPanel } from './views/SmokePanels';
import { HomePage } from './views/pages/HomePage';
import { LibraryPage } from './views/pages/LibraryPage';
import { SearchPage } from './views/pages/SearchPage';
import { ArtistPage, DiscographyPage } from './views/pages/ArtistPage';
import { CollectionPage } from './views/pages/CollectionPage';
import { SettingsPage } from './views/pages/SettingsPage';
import { Setup, type SetupState } from './views/Setup';
import { usePlaybackSpeed } from './features/playbackSpeed/usePlaybackSpeed';
import { extractArtworkPalette } from './core/theme/artwork';
import { useComprehensiveArtworkTheme } from './features/theme/useComprehensiveArtworkTheme';
import musicNotices from '../docs/third-party-notices.md?raw';

const YOUTUBE_URL = /^https?:\/\/(?:www\.|m\.|music\.)?(?:youtube\.com|youtu\.be)\//iu;

// Calculate relative luminance of a color (0-1, per WCAG)
function calculateLuminance(hex: string): number {
  try {
    const rgb = parseInt(hex.slice(1), 16);
    const r = ((rgb >> 16) & 0xFF) / 255;
    const g = ((rgb >> 8) & 0xFF) / 255;
    const b = (rgb & 0xFF) / 255;

    const [rs, gs, bs] = [r, g, b].map(c =>
      c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
    );

    return 0.2126 * rs + 0.7152 * gs + 0.0722 * bs;
  } catch {
    return 0.5; // Default to neutral
  }
}

// Helper to adjust hex color brightness
function stored(key: string, fallback: boolean): boolean {
  try { const value = localStorage.getItem(key); return value === null ? fallback : value === '1'; } catch { return fallback; }
}
function store(key: string, value: boolean) {
  try { localStorage.setItem(key, value ? '1' : '0'); } catch { /* preference only */ }
}

export default function App() {
  const { controller: player, snapshot } = usePlayer();
  const engineRef = useRef(getAudioEngine());
  const engine = engineRef.current;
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
  const [navExpanded, setNavExpanded] = useState(() => stored('malice.nav.expanded', false));
  const [playerCollapsed, setPlayerCollapsed] = useState(() => stored('malice.player.collapsed', false));
  const [sheet, setSheet] = useState<PlayerSheet>('none');
  const [videoMode, setVideoMode] = useState(false);
  const [videoView, setVideoView] = useState<VideoView>('inline');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<SearchFilter>('all');
  const [menu, setMenu] = useState<MenuRequest | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [setupComplete, setSetupComplete] = useState(() => {
    return localStorage.getItem('malice:setup-complete') === 'true';
  });
  
  const { speed: playbackSpeed, changeSpeed } = usePlaybackSpeed(player);

  const nav = useNavigation();
  const { route, go } = nav;
  // Always extract theme from currently playing track artwork
  const artworkTheme = useComprehensiveArtworkTheme(snapshot.track?.artUrl ?? null);
  const palette = artworkTheme.hasArtwork ? artworkTheme : { 
    accent: CORAL_PALETTE.accent,
    onAccent: CORAL_PALETTE.onAccent,
    accentSoft: CORAL_PALETTE.accentSoft,
  };
  const native = isTauri();
  const account = useYouTubeAccount(native);
  const connected = account.phase === 'connected';
  const library = useAccountLibrary(connected);
  const home = useHome(native, connected);
  // In video mode the song plays from its music video's own audio, so picture and sound
  // come from the same recording (videos often have different edits than album tracks).
  const [swap, setSwap] = useState<{ original: Track; videoTrackId: string } | null>(null);
  const song = swap && snapshot.track?.id === swap.videoTrackId ? swap.original : snapshot.track;
  const musicVideo = useMusicVideo(song, videoMode && native);
  // The stream URL alone is no promise of a picture. Only switch to the video's own audio
  // once a frame has decoded, so a stalled video never leaves its sound over black.
  const [videoShown, setVideoShown] = useState<string | null>(null);
  const pictureUp = musicVideo.status === 'ready' && musicVideo.url !== null && videoShown === musicVideo.url;
  useEffect(() => {
    const track = snapshot.track;
    if (!track) return;
    if (swap && track.id !== swap.videoTrackId && track.id !== swap.original.id) { setSwap(null); return; }
    if (swap && track.id === swap.videoTrackId && (musicVideo.status === 'error' || musicVideo.status === 'none')) {
      // The video failed after the swap: go back to the track's own audio.
      const { original } = swap;
      setSwap(null);
      void player.replaceCurrent(original, player.currentTime()).catch(() => setNotice('Track audio failed'));
      return;
    }
    if (videoMode && !swap && pictureUp && musicVideo.videoId && track.id === song?.id) {
      const target = `yt:${musicVideo.videoId}`;
      if (target === track.id) return; // already playing the video's own audio
      setSwap({ original: track, videoTrackId: target });
      void player.replaceCurrent({ ...track, id: target, durationSec: 0 }, player.currentTime())
        .catch(() => setNotice('Music video audio failed'));
    } else if (!videoMode && swap && track.id === swap.videoTrackId) {
      const { original } = swap;
      setSwap(null);
      void player.replaceCurrent(original, player.currentTime()).catch(() => setNotice('Track audio failed'));
    }
  }, [musicVideo.status, musicVideo.videoId, pictureUp, player, snapshot.track, song?.id, swap, videoMode]);

  // Searching or opening a page leaves theater and full screen.
  const routeRef = useRef(route);
  useEffect(() => {
    if (routeRef.current === route) return;
    routeRef.current = route;
    setVideoView((view) => {
      if (view !== 'inline') void setFullscreenWindow(false).catch(() => undefined);
      return 'inline';
    });
  }, [route]);

  const note = useCallback((line: string) => {
    setLog((previous) => [`${new Date().toLocaleTimeString()}  ${line}`, ...previous].slice(0, 60));
  }, []);

  const setCheck = useCallback((id: string, state: CheckState, detail?: string) => {
    setChecks((previous) => previous.map((check) => (check.id === id ? { ...check, state, detail } : check)));
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 2600);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    setCheck('graph', 'pass', `${engine.ctx.state} · ${engine.ctx.sampleRate} Hz`);
    setEnv(
      `${native ? (navigator.userAgent.includes('Mac') ? 'WKWebView' : 'WebView2') : 'Browser preview'} · ${engine.ctx.sampleRate / 1000} kHz`,
    );
  }, [engine, native, setCheck]);

  // The visualizer lives in Settings. Its canvas mounts and unmounts with that page, so
  // the visualizer (and its own animation loop) is created and disposed with it.
  // What is actually audible: the element's position minus the audio graph's output
  // latency. The music video follows this, not the decoder position.
  const heardTime = useCallback(() => {
    const latency = (engine.ctx.outputLatency || 0) + (engine.ctx.baseLatency || 0);
    return Math.max(0, player.currentTime() - latency);
  }, [engine, player]);


  // Handle setup completion
  const handleSetupComplete = useCallback((state: SetupState) => {
    localStorage.setItem('malice:setup-complete', 'true');
    localStorage.setItem('malice:color-scheme', state.colorScheme);
    if (state.customColor) {
      localStorage.setItem('malice:custom-color', state.customColor);
    }
    
    // Apply color scheme immediately
    const root = document.documentElement;
    if (state.colorScheme === 'custom' && state.customColor) {
      root.style.setProperty('--accent', state.customColor);
    } else {
      root.style.setProperty('--accent', '#FF664D');
      root.style.setProperty('--on-accent', '#20120E');
      root.style.setProperty('--accent-soft', '#49302F');
    }
    
    setSetupComplete(true);
  }, []);

  // Apply color scheme from setup
  useEffect(() => {
    const colorScheme = localStorage.getItem('malice:color-scheme') || 'default';
    const customColor = localStorage.getItem('malice:custom-color');
    const root = document.documentElement;
    
    if (colorScheme === 'custom' && customColor) {
      // Apply custom color to accent
      root.style.setProperty('--accent', customColor);
    } else {
      // Default coral palette
      root.style.setProperty('--accent', '#FF664D');
      root.style.setProperty('--on-accent', '#20120E');
      root.style.setProperty('--accent-soft', '#49302F');
    }
  }, [setupComplete]);

  // Handle cover art color extraction when needed
  useEffect(() => {
    const colorScheme = localStorage.getItem('malice:color-scheme') || 'default';
    if (colorScheme !== 'coverArt' || !snapshot.track?.artUrl) return;
    
    const signal = new AbortController();
    void extractArtworkPalette(snapshot.track.artUrl, signal.signal)
      .then((palette) => {
        if (!signal.signal.aborted) {
          const root = document.documentElement;
          root.style.setProperty('--accent', palette.accent);
          root.style.setProperty('--on-accent', palette.onAccent);
          root.style.setProperty('--accent-soft', palette.accentSoft);
        }
      })
      .catch(() => {
        // Fall back to default on error
        const root = document.documentElement;
        root.style.setProperty('--accent', '#FF664D');
        root.style.setProperty('--on-accent', '#20120E');
        root.style.setProperty('--accent-soft', '#49302F');
      });
    
    return () => signal.abort();
  }, [snapshot.track?.artUrl, setupComplete]);

  // Handle setup completion with color scheme storage



  const playingRef = useRef(false);
  playingRef.current = snapshot.state === 'playing';
  const attachCanvas = useCallback((canvas: HTMLCanvasElement | null) => {
    visualizerRef.current?.dispose();
    visualizerRef.current = null;
    if (!canvas) return;
    const visualizer = new CanvasVisualizer(canvas, engine.analyser, engine.ctx);
    visualizer.setAccent(palette.accent);
    visualizer.setPlaying(playingRef.current);
    visualizer.start();
    visualizerRef.current = visualizer;
  }, [engine, palette.accent]);
  useEffect(() => () => { visualizerRef.current?.dispose(); visualizerRef.current = null; }, []);


  // Comprehensive artwork-driven theming with dynamic contrast
  useEffect(() => {
    const root = document.documentElement;
    
    // Apply primary accent and variations
    root.style.setProperty('--accent', artworkTheme.accent);
    root.style.setProperty('--on-accent', artworkTheme.onAccent);
    root.style.setProperty('--accent-soft', artworkTheme.accentSoft);
    
    // Apply color variations for different UI states
    root.style.setProperty('--accent-dark', artworkTheme.accentDark);
    root.style.setProperty('--accent-light', artworkTheme.accentLight);
    
    // Apply gradient colors for backgrounds
    for (let i = 0; i < artworkTheme.gradient.length; i++) {
      root.style.setProperty(`--gradient-${i + 1}`, artworkTheme.gradient[i]);
    }
    
    // Calculate dynamic foreground colors based on accent luminance
    const accentLuminance = calculateLuminance(artworkTheme.accent);
    const isLightAccent = accentLuminance > 0.5;
    
    // Choose foreground colors for maximum contrast
    if (isLightAccent) {
      // Light background: use dark text
      root.style.setProperty('--fg-primary', '#1a1a1a');
      root.style.setProperty('--fg-secondary', '#333333');
      root.style.setProperty('--fg-icon', '#1a1a1a');
      root.style.setProperty('--fg-button', '#1a1a1a');
      root.style.setProperty('--fg-muted', '#666666');
    } else {
      // Dark background: use light text
      root.style.setProperty('--fg-primary', '#FFFFFF');
      root.style.setProperty('--fg-secondary', '#E8E8ED');
      root.style.setProperty('--fg-icon', '#FFFFFF');
      root.style.setProperty('--fg-button', '#FFFFFF');
      root.style.setProperty('--fg-muted', '#AAA5B0');
    }
    
    // Update visualizer with new accent color
    if (visualizerRef.current) {
      visualizerRef.current.setAccent(artworkTheme.accent);
    }
  }, [artworkTheme]);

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
  const canPlay = native && toolchain?.phase === 'ready';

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

  const resolveYouTube = useCallback(async (target: string) => {
    target = target.trim();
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
      setNotice('Link could not be played');
      setCheck('resolve', 'fail', String(error));
      note(`resolve failed: ${String(error)}`);
    } finally {
      setBusy(null);
    }
  }, [engine, note, player, setCheck]);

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

  // ---- Music actions shared by every view -------------------------------------------

  const playItems = useCallback((items: MusicItem[], index: number, shuffle = false) => {
    const playable = items.map((item, original) => ({ item, original }))
      .filter(({ item }) => item.kind === 'song' && item.available);
    if (!playable.length) return;
    const queue = playable.map(({ item }) => musicTrack(item));
    let start = Math.max(0, playable.findIndex(({ original }) => original === index));
    // Shuffle buttons turn shuffle on; plain Play keeps the user's current setting.
    if (shuffle) { start = Math.floor(Math.random() * queue.length); player.setShuffle(true); }
    void player.playQueue(queue, start).catch(() => note('Music playback failed'));
  }, [note, player]);

  const tracksOf = useCallback(async (item: MusicItem) => {
    if (item.kind === 'song') return [item];
    if (item.kind === 'artist') return [];
    return (await browseMusic(item.id, item.kind)).items;
  }, []);

  const playCollection = useCallback((item: MusicItem, shuffle = false) => {
    setNotice(null);
    tracksOf(item).then((items) => {
      if (!items.some((entry) => entry.kind === 'song' && entry.available)) { setNotice('Nothing playable'); return; }
      playItems(items, 0, shuffle);
    }, (error: unknown) => setNotice(error instanceof Error ? error.message : 'Music unavailable'));
  }, [playItems, tracksOf]);

  const enqueue = useCallback((item: MusicItem, position: 'next' | 'end') => {
    tracksOf(item).then((items) => {
      const tracks = items.filter((entry) => entry.kind === 'song' && entry.available).map(musicTrack);
      if (!tracks.length) { setNotice('Nothing playable'); return; }
      void player.enqueue(tracks, position);
      setNotice(position === 'next' ? 'Playing next' : 'Added to queue');
    }, (error: unknown) => setNotice(error instanceof Error ? error.message : 'Music unavailable'));
  }, [player, tracksOf]);

  const openItem = useCallback((item: MusicItem) => {
    if (item.kind === 'artist') go({ name: 'artist', id: item.id, title: item.title });
    else if (item.kind === 'album' || item.kind === 'playlist') go({ name: 'collection', item });
    else if (canPlay && item.available) playItems([item], 0);
  }, [canPlay, go, playItems]);

  const openMenu = useCallback((event: MouseEvent, item: MusicItem, context?: MusicItem[]) => {
    event.preventDefault();
    event.stopPropagation();
    const target = event.currentTarget as HTMLElement;
    const rect = target.getBoundingClientRect();
    const fromButton = event.type === 'click';
    const link = musicUrl(item);
    const playable = canPlay && item.available && item.kind !== 'artist';
    const groups: MenuGroup[] = [];
    if (item.kind === 'song') {
      groups.push([
        { label: 'Play', icon: 'play', disabled: !playable, onSelect: () => context ? playItems(context, context.indexOf(item)) : playItems([item], 0) },
        { label: 'Play next', icon: 'queue-next', disabled: !playable, onSelect: () => enqueue(item, 'next') },
        { label: 'Add to queue', icon: 'queue', disabled: !playable, onSelect: () => enqueue(item, 'end') },
      ]);
      const artists = (item.artists ?? []).slice(0, 4);
      groups.push([
        ...artists.map((artist) => ({
          label: artists.length > 1 ? `Go to ${artist.name}` : 'Go to artist', icon: 'artist' as const,
          onSelect: () => openItem(artistItem(artist)),
        })),
        ...(item.albumId && item.album ? [{
          label: 'Go to album', icon: 'album' as const,
          onSelect: () => openItem(albumItem(item.albumId!, item.album!, item.artist, item.artUrl)),
        }] : []),
      ]);
    } else if (item.kind === 'artist') {
      groups.push([{ label: 'Go to artist', icon: 'artist', onSelect: () => openItem(item) }]);
    } else {
      groups.push([
        { label: 'Play', icon: 'play', disabled: !playable, onSelect: () => playCollection(item) },
        item.kind === 'playlist'
          ? { label: 'Shuffle play', icon: 'shuffle', disabled: !playable, onSelect: () => playCollection(item, true) }
          : { label: 'Play next', icon: 'queue-next', disabled: !playable, onSelect: () => enqueue(item, 'next') },
        { label: 'Add to queue', icon: 'queue', disabled: !playable, onSelect: () => enqueue(item, 'end') },
      ]);
      groups.push([{ label: item.kind === 'album' ? 'Go to album' : 'Open playlist', icon: item.kind === 'album' ? 'album' : 'list', onSelect: () => openItem(item) }]);
    }
    if (link) {
      groups.push([
        { label: 'Copy link', icon: 'link', onSelect: () => void copyText(link).then(() => setNotice('Link copied'), () => setNotice('Copy failed')) },
        { label: 'Open in YouTube Music', icon: 'external', onSelect: () => void openExternal(link).catch(() => setNotice('Could not open link')) },
      ]);
    }
    setMenu({
      x: fromButton ? rect.right - 4 : event.clientX, y: fromButton ? rect.bottom + 4 : event.clientY,
      label: item.title, groups,
    });
  }, [canPlay, enqueue, openItem, playCollection, playItems]);

  const currentId = song?.id.startsWith('yt:') ? song.id.slice(3) : null;
  const actions: MusicActions = {
    canPlay, currentId, playing: snapshot.state === 'playing',
    playItems, playCollection, enqueue, open: openItem, menu: openMenu,
  };

  const submitSearch = () => {
    const text = query.trim();
    if (!text) return;
    if (YOUTUBE_URL.test(text)) {
      if (!canPlay) { setNotice(native ? 'Playback is not ready' : 'Desktop app required'); return; }
      void resolveYouTube(text);
      return;
    }
    go({ name: 'search', query: text, filter });
  };

  const signIn = {
    nativeAvailable: native, busy: account.busy, phase: account.phase, error: account.error,
    onConnect: () => void account.connect(),
  };

  const page = (() => {
    switch (route.name) {
      case 'home':
        return <HomePage home={home} connected={connected} signIn={signIn}
          name={account.profile?.name?.split(/\s+/u)[0] ?? null} track={snapshot.track}
          progress={snapshot.durationSec > 0 ? snapshot.positionSec / snapshot.durationSec : 0}
          playing={snapshot.state === 'playing' || snapshot.state === 'loading'} onTogglePlay={togglePlay} />;
      case 'library':
        return <LibraryPage tab={route.tab} onTab={(tab) => go({ name: 'library', tab }, true)}
          sections={library.sections} onMore={library.more} onRetry={library.reload} connected={connected} signIn={signIn} />;
      case 'search':
        return <SearchPage query={route.query} filter={route.filter} nativeAvailable={native}
          onFilter={(value) => { setFilter(value); go({ ...route, filter: value }, true); }} />;
      case 'artist':
        return <ArtistPage key={route.id} id={route.id} title={route.title}
          onDiscography={(releases) => go({ name: 'discography', id: route.id, title: route.title, releases })} />;
      case 'discography':
        return <DiscographyPage key={route.id} id={route.id} title={route.title} initial={route.releases}
          onBack={() => go({ name: 'artist', id: route.id, title: route.title })} />;
      case 'collection':
        return <CollectionPage key={route.item.id} item={route.item} />;
      case 'settings':
        return <SettingsPage phase={account.phase} profile={account.profile} busy={account.busy} nativeAvailable={native}
          onConnect={() => void account.connect()} onDisconnect={() => void account.disconnect()}
          audio={<>
            <VisualizerPanel canvasRef={attachCanvas} peak={snapshot.state === 'playing' ? peak : 0} />
            <EqPanel gains={eq} onChange={updateBand} />
          </>}
          source={<SourcePanel url={url} onUrlChange={setUrl} onResolve={() => void resolveYouTube(url)}
            onOpenLocal={() => void openLocal()} busy={busy} toolchainReady={toolchain?.phase === 'ready'} nativeAvailable={native} />}
          diagnostics={
            <Diagnostics environment={env} toolchain={toolchain} activity={busy ?? sourceError}
              onRecheck={recheck} nativeAvailable={native}>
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
          } />;
    }
  })();

  // Show setup wizard on first run
  if (!setupComplete) {
    return <Setup 
      onComplete={handleSetupComplete}
      account={account}
      onConnect={() => void account.connect()}
    />;
  }

  // Liked Songs leads the sidebar playlists; the account list may also include it.
  const playlists = connected ? [LIKED_SONGS, ...library.sections.playlists.items.filter((item) => item.id !== 'LM')] : [];

  return (
    <MusicContext.Provider value={actions}>
      <AppShell palette={palette} navExpanded={navExpanded} playerCollapsed={playerCollapsed}
        nav={
          <SideNav expanded={navExpanded} connected={connected} route={route} playlists={playlists}
            onToggle={() => setNavExpanded((value) => { store('malice.nav.expanded', !value); return !value; })}
            onOpenPlaylist={(item) => go({ name: 'collection', item })}
            onNavigate={(target) => go(target === 'library' ? { name: 'library', tab: 'playlists' } : { name: target })} />
        }
        titleBar={
          <TitleBar canBack={nav.canBack || videoView === 'theater'} canForward={nav.canForward}
            onBack={videoView === 'theater' ? () => setVideoView('inline') : nav.back}
            onForward={() => { setVideoView('inline'); nav.forward(); }}
            query={query} onQuery={setQuery} filter={filter} onFilter={(value) => {
              setFilter(value);
              if (route.name === 'search') go({ ...route, filter: value }, true);
            }} onSubmit={submitSearch} busy={busy === 'Resolving…'}
            account={
              <AccountButton phase={account.phase} busy={account.busy} error={account.error} profile={account.profile}
                nativeAvailable={native} onConnect={() => void account.connect()} onCancel={account.cancel}
                onDisconnect={() => void account.disconnect()} />
            } />
        }
        player={
          <NowPlaying snapshot={snapshot} volume={volume} onTogglePlay={togglePlay}
            onSeek={(seconds) => player.seek(seconds)}
            onVolume={(value) => { player.setVolume(value); setVolume(value); }}
            onPrevious={() => void player.previous()} onNext={() => void player.next()}
            onShuffle={(on) => player.setShuffle(on)} onRepeat={(mode) => player.setRepeat(mode)}
            collapsed={playerCollapsed}
            onCollapse={(value) => { store('malice.player.collapsed', value); setPlayerCollapsed(value); }}
            sheet={sheet} onSheet={setSheet}
            video={musicVideo} song={song} videoMode={videoMode} onVideoMode={setVideoMode} currentTime={heardTime}
            videoView={videoView} onVideoView={setVideoView}
            onVideoReady={setVideoShown}
            onVideoFailed={(url) => { setVideoShown(null); musicVideo.fail(url); setNotice('Music video unavailable'); }}
            onJump={(index) => void player.playQueue(snapshot.queue, index)}
            playbackSpeed={playbackSpeed}
            onPlaybackSpeed={changeSpeed} />
        }
        overlay={<>
          <ContextMenu request={menu} onClose={() => setMenu(null)} />
          <div className="notice" role="status" aria-live="polite" data-visible={notice ? true : undefined}>{notice}</div>
        </>}>
        {page}
      </AppShell>
    </MusicContext.Provider>
  );
}

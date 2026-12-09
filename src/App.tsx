import { useCallback, useEffect, useRef, useState, type MouseEvent } from 'react';
import { setFullscreenWindow, setUiScale } from './core/platform/window';
import { getVersion } from '@tauri-apps/api/app';
import { open } from '@tauri-apps/plugin-dialog';
import './App.css';
import { getAudioEngine } from './core/audio/AudioEngine';
import { CanvasVisualizer } from './core/visualizer/CanvasVisualizer';
import { importLocalTrack, keepPathsForTrack, prefetchTrackSource, resolveYouTubeTrack } from './core/platform/media';
import { cacheEvict } from './core/platform/cache';
import { browseMusic } from './core/platform/music';
import { copyText, musicUrl, openExternal } from './core/platform/links';
import type { ToolchainStatus } from './core/platform/toolchain';
import { hasBackend, isTauri, isWeb } from './core/platform/runtime';
import { musicTrack, type MusicItem } from './core/music/types';
import type { Track } from './core/library/types';
import { addToPlaylist, createPlaylist } from './core/platform/accountActions';
import { usePlayer } from './features/player/usePlayer';
import { prefetchMusicVideo, useMusicVideo, warmVideoFor } from './features/player/useMusicVideo';
import { useAnalyserProbe } from './features/smoke/useAnalyserProbe';
import { useToolchainStatus } from './features/smoke/useToolchainStatus';
import { INITIAL_CHECKS, type Check, type CheckState } from './features/smoke/checks';
import { useYouTubeAccount } from './features/account/useYouTubeAccount';
import { LIKED_SONGS, useAccountLibrary } from './features/library/useAccountLibrary';
import { useNavigation, type SearchFilter } from './features/navigation/useNavigation';
import { prefetchArtist } from './features/music/useArtist';
import { recordPlay } from './features/music/recent';
import { useHome } from './features/music/useHome';
import { AppShell } from './views/AppShell';
import { MiniPlayer } from './views/MiniPlayer';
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
import { Setup } from './views/Setup';
import { AddToPlaylist, PlaylistForm } from './views/PlaylistDialogs';
import { DeviceSignIn } from './views/DeviceSignIn';
import type { MenuEntry } from './views/ContextMenu';
import { useSettings } from './features/settings/useSettings';
import { useMediaSession } from './features/player/useMediaSession';
import { getSettings, updateSettings } from './core/settings/settings';
import { useIntegrations } from './features/integrations/useIntegrations';
import { musicRadio } from './core/platform/music';
import { useAppPalette } from './features/theme/useAppPalette';
import { clearRatings, knownRating, seedLiked, useRating, useToggleLike } from './features/account/likes';
import { useCompactLayout } from './features/navigation/useCompactLayout';
import musicNotices from '../docs/third-party-notices.md?raw';

const YOUTUBE_URL = /^https?:\/\/(?:www\.|m\.|music\.)?(?:youtube\.com|youtu\.be)\//iu;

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

  const [settings, changeSettings] = useSettings();
  const compact = useCompactLayout();
  const [playerOpen, setPlayerOpen] = useState(false);
  const [dialog, setDialog] = useState<
    | { kind: 'create'; songs: string[] }
    | { kind: 'add'; item: MusicItem; songs: string[] }
    | null>(null);
  const nav = useNavigation();
  const { route, go } = nav;
  // `native`: a backend to browse, stream and sign in with (desktop app or web server).
  // `desktop`: things only the desktop app can do (local files, Discord, its version).
  const native = hasBackend();
  const desktop = isTauri();
  const account = useYouTubeAccount(native);
  const connected = account.phase === 'connected';
  const library = useAccountLibrary(connected);
  const home = useHome(native, connected);
  // In video mode the song plays from its music video's own audio, so picture and sound
  // come from the same recording (videos often have different edits than album tracks).
  const [swap, setSwap] = useState<{ original: Track; videoTrackId: string } | null>(null);
  const song = swap && snapshot.track?.id === swap.videoTrackId ? swap.original : snapshot.track;
  const musicVideo = useMusicVideo(song, videoMode && native);
  // Only the explicit Cover Art Inspired scheme follows the cover; the others stay fixed.
  const palette = useAppPalette(settings.colorScheme, settings.customAccent, song?.artUrl ?? null);
  const rating = useRating(song?.source === 'youtube' ? song.id : null, connected);
  // The Info tab shows the lead artist; read it while the song plays so opening it is instant.
  const leadArtist = song?.artists?.[0]?.id ?? null;
  useEffect(() => {
    if (!native || !leadArtist || !/^UC[\w-]{1,62}$/u.test(leadArtist)) return;
    const timer = window.setTimeout(() => prefetchArtist(leadArtist), 1500);
    return () => window.clearTimeout(timer);
  }, [native, leadArtist]);
  const { reload: reloadLibrary } = library;
  const reloadLiked = useCallback(() => reloadLibrary('songs'), [reloadLibrary]);
  const toggleLike = useToggleLike(setNotice, reloadLiked);

  // Liked Songs seeds which songs show as liked; a sign-out forgets them all.
  const likedItems = library.sections.songs.items;
  useEffect(() => {
    if (!connected) { clearRatings(); return; }
    seedLiked(likedItems.filter((item) => item.kind === 'song').map((item) => item.id));
  }, [connected, likedItems]);

  useEffect(() => { player.setPlaybackRate(settings.playbackRate); }, [player, settings.playbackRate]);
  useEffect(() => {
    document.documentElement.dataset.motion = settings.motion;
    return () => { delete document.documentElement.dataset.motion; };
  }, [settings.motion]);
  useEffect(() => { visualizerRef.current?.setAccent(palette.accent); }, [palette.accent]);
  useEffect(() => { engine.setNormalize(settings.normalize); }, [engine, settings.normalize]);
  useEffect(() => {
    settings.eqGains.forEach((db, index) => engine.setBandGain(index, db));
    engine.setEqEnabled(settings.eqOn);
  }, [engine, settings.eqGains, settings.eqOn]);
  useEffect(() => { player.setTransitions(settings.crossfadeSec, settings.gapless); }, [player, settings.crossfadeSec, settings.gapless]);
  // Light / dark / system: one attribute on the root; the CSS swaps its tokens.
  const [systemLight, setSystemLight] = useState(() => typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: light)').matches);
  useEffect(() => {
    if (typeof matchMedia !== 'function') return;
    const query = matchMedia('(prefers-color-scheme: light)');
    const change = () => setSystemLight(query.matches);
    query.addEventListener('change', change);
    return () => query.removeEventListener('change', change);
  }, []);
  const lightTheme = settings.theme === 'light' || (settings.theme === 'system' && systemLight);
  useEffect(() => {
    document.documentElement.dataset.theme = lightTheme ? 'light' : 'dark';
  }, [lightTheme]);
  useEffect(() => { void setUiScale(settings.uiScale).catch(() => undefined); }, [settings.uiScale]);
  useEffect(() => {
    const root = document.documentElement.dataset;
    root.lyricsSize = settings.lyricsSize;
    root.wordFill = settings.wordHighlight ? 'on' : 'off';
  }, [settings.lyricsSize, settings.wordHighlight]);
  const [appVersion, setAppVersion] = useState<string | null>(null);
  useEffect(() => { if (desktop) getVersion().then(setAppVersion, () => undefined); }, [desktop]);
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

  // Theater and full screen are desktop views; the phone layout's player sheet covers them.
  useEffect(() => {
    if (!compact) return;
    setVideoView((view) => {
      if (view !== 'inline') void setFullscreenWindow(false).catch(() => undefined);
      return 'inline';
    });
  }, [compact, videoView]);

  // Searching or opening a page leaves theater and full screen (and the compact player sheet).
  const routeRef = useRef(route);
  useEffect(() => {
    if (routeRef.current === route) return;
    routeRef.current = route;
    setPlayerOpen(false);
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
      `${desktop ? (navigator.userAgent.includes('Mac') ? 'WKWebView' : 'WebView2') : isWeb() ? 'Web' : 'Browser preview'} · ${engine.ctx.sampleRate / 1000} kHz`,
    );
  }, [engine, desktop, setCheck]);

  // The visualizer lives in Settings. Its canvas mounts and unmounts with that page, so
  // the visualizer (and its own animation loop) is created and disposed with it.
  // What is actually audible: the element's position minus the audio graph's output
  // latency. The music video follows this, not the decoder position.
  const heardTime = useCallback(() => {
    const latency = (engine.ctx.outputLatency || 0) + (engine.ctx.baseLatency || 0);
    return Math.max(0, player.currentTime() - latency);
  }, [engine, player]);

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

  // A song YouTube will not play (removed, region-locked, Premium-only) skips to the next
  // one instead of stopping the queue. Five failures in a row stop it: likely no network.
  const skips = useRef(0);
  const failedId = snapshot.state === 'error' ? snapshot.track?.id ?? null : null;
  const hasNext = snapshot.index < snapshot.queue.length - 1 || snapshot.repeat === 'all';
  useEffect(() => {
    if (snapshot.state === 'playing') skips.current = 0;
  }, [snapshot.state]);
  useEffect(() => {
    if (!failedId || !hasNext || skips.current >= 5) return;
    skips.current += 1;
    setNotice('Song unavailable, skipping');
    const timer = window.setTimeout(() => void player.next(), 1500);
    return () => window.clearTimeout(timer);
  }, [failedId, hasNext, player]);

  // Once a song is playing, start fetching the next one so skipping (or the song ending)
  // does not wait on a lookup. Shuffle picks at random, so there is nothing to prefetch.
  const nextTrack = !snapshot.shuffle && snapshot.repeat !== 'one' ? snapshot.queue[snapshot.index + 1] ?? null : null;
  useEffect(() => {
    if (!native || snapshot.state !== 'playing' || !nextTrack) return;
    const timer = window.setTimeout(() => {
      if (!videoMode) { prefetchTrackSource(nextTrack); return; }
      // Video mode plays a song from its music video (picture and that recording's sound),
      // so warm those: the video stream and its audio. A song without one gets its own audio.
      void prefetchMusicVideo(nextTrack).then((videoId) => prefetchTrackSource(videoId
        ? { ...nextTrack, id: `yt:${videoId}`, durationSec: 0 } : nextTrack));
    }, 4000);
    return () => window.clearTimeout(timer);
  }, [native, nextTrack, snapshot.state, videoMode]);

  // Autoplay: on the last song of the queue (repeat off), add YouTube Music's radio for
  // it, once per song, so playback carries on with similar songs.
  const radioFor = useRef<string | null>(null);
  const lastInQueue = snapshot.index >= 0 && snapshot.index === snapshot.queue.length - 1;
  const radioSeed = song?.source === 'youtube' && song.id.startsWith('yt:') ? song.id.slice(3) : null;
  useEffect(() => {
    if (!native || !settings.autoplay || !lastInQueue || snapshot.repeat !== 'off' || !radioSeed) return;
    if (snapshot.state !== 'playing' || radioFor.current === radioSeed) return;
    radioFor.current = radioSeed;
    const known = new Set(player.getSnapshot().queue.map((track) => track.id));
    musicRadio(radioSeed).then((items) => {
      const fresh = items.filter((item) => !known.has(`yt:${item.id}`)).slice(0, 25).map(musicTrack);
      if (fresh.length) void player.enqueue(fresh, 'end');
    }, () => { radioFor.current = null; });
  }, [native, settings.autoplay, lastInQueue, snapshot.repeat, snapshot.state, radioSeed, player]);

  useIntegrations({
    native: desktop, song, playing: snapshot.state === 'playing', positionSec: snapshot.positionSec, durationSec: snapshot.durationSec,
    discord: settings.discordRpc, discordAppId: settings.discordAppId, lastfm: settings.lastfm,
  });

  // When a song whose video was warmed starts in video mode, go straight to the video's
  // audio instead of starting the album track and swapping once the picture shows. If the
  // video then fails, the swap effect above falls back to the track's own audio.
  const startedId = snapshot.track?.id ?? null;
  useEffect(() => {
    const track = snapshot.track;
    if (!native || !videoMode || !track || swap?.videoTrackId === track.id || track.id !== song?.id) return;
    let active = true;
    void warmVideoFor(track).then((videoId) => {
      if (!active || !videoId || `yt:${videoId}` === track.id || player.getSnapshot().track?.id !== track.id) return;
      setSwap({ original: track, videoTrackId: `yt:${videoId}` });
      void player.replaceCurrent({ ...track, id: `yt:${videoId}`, durationSec: 0 }, player.currentTime())
        .catch(() => setNotice('Music video audio failed'));
    });
    return () => { active = false; };
    // Once per song start (the snapshot changes every tick, the track ID once per song).
    // Turning video mode on mid-song keeps the usual swap, which waits for a picture.
  }, [startedId]);

  // Bound the cache once per played track. The playing file is protected, as are local
  // library paths; `.part` downloads are skipped inside the Rust walk.
  useEffect(() => {
    if (snapshot.state !== 'playing' || !snapshot.track) return;
    if (evictedTrackRef.current === snapshot.track.id) return;
    evictedTrackRef.current = snapshot.track.id;

    const keep = keepPathsForTrack(snapshot.track);
    void cacheEvict(settings.cacheMb * 1024 * 1024, keep).catch((error) => {
      note(`cache evict failed: ${String(error)}`);
    });
  }, [note, settings.cacheMb, snapshot.state, snapshot.track]);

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

  useMediaSession(snapshot, song, {
    play: () => void player.play(), pause: () => player.pause(),
    previous: () => void player.previous(), next: () => void player.next(),
    seek: (seconds) => player.seek(seconds),
  }, settings.playbackRate);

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

  const eq = settings.eqGains;
  const updateBand = useCallback(
    (index: number, db: number) => {
      updateSettings({ eqGains: getSettings().eqGains.map((value, i) => (i === index ? db : value)), eqPreset: null });
    },
    [],
  );

  // ---- Music actions shared by every view -------------------------------------------

  const playItems = useCallback((items: MusicItem[], index: number, shuffle = false, from?: MusicItem) => {
    const playable = items.map((item, original) => ({ item, original }))
      .filter(({ item }) => item.kind === 'song' && item.available);
    if (!playable.length) return;
    // Recently played: where it was played from, else the song that was picked.
    recordPlay(from ?? (items[index]?.kind === 'song' ? items[index] : playable[0].item));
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

  const playCollection = useCallback((item: MusicItem, shuffle = false, from?: MusicItem) => {
    setNotice(null);
    tracksOf(item).then((items) => {
      if (!items.some((entry) => entry.kind === 'song' && entry.available)) { setNotice('Nothing playable'); return; }
      playItems(items, 0, shuffle, from ?? item);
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

  const libraryChanged = useCallback(() => {
    reloadLibrary('playlists');
    reloadLibrary('songs');
    reloadLibrary('artists');
  }, [reloadLibrary]);
  const followedArtists = library.sections.artists;
  const follows = useCallback((channelId: string) => (connected && followedArtists.loaded && !followedArtists.continuation
    ? followedArtists.items.some((item) => item.id === channelId) : null), [connected, followedArtists]);

  /** Songs a menu action applies to: the song itself, or every playable song in a collection. */
  const songIdsOf = useCallback(async (item: MusicItem) => (await tracksOf(item))
    .filter((entry) => entry.kind === 'song' && entry.available && /^[\w-]{11}$/u.test(entry.id)).map((entry) => entry.id)
    .slice(0, 200), [tracksOf]);

  const openAddToPlaylist = useCallback((item: MusicItem) => {
    songIdsOf(item).then((songs) => {
      if (!songs.length) { setNotice('Nothing to add'); return; }
      setDialog({ kind: 'add', item, songs });
    }, () => setNotice('Music unavailable'));
  }, [songIdsOf]);

  const openMenu = useCallback((event: MouseEvent, item: MusicItem, context?: MusicItem[], extra?: MenuEntry[]) => {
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
      if (connected && item.available) {
        const liked = knownRating(item.id) === 'like';
        groups.push([
          { label: liked ? 'Remove from Liked Songs' : 'Add to Liked Songs', icon: liked ? 'heart-filled' : 'heart',
            onSelect: () => toggleLike(item.id, !liked) },
          { label: 'Add to playlist', icon: 'playlist-add', onSelect: () => openAddToPlaylist(item) },
          ...(extra ?? []),
        ]);
      }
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
      groups.push([
        { label: item.kind === 'album' ? 'Go to album' : 'Open playlist', icon: item.kind === 'album' ? 'album' : 'list', onSelect: () => openItem(item) },
        ...(connected ? [{ label: 'Add to playlist', icon: 'playlist-add' as const, onSelect: () => openAddToPlaylist(item) }] : []),
      ]);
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
  }, [canPlay, connected, enqueue, openAddToPlaylist, openItem, playCollection, playItems, toggleLike]);

  const currentId = song?.id.startsWith('yt:') ? song.id.slice(3) : null;
  const actions: MusicActions = {
    canPlay, currentId, playing: snapshot.state === 'playing',
    playItems, playCollection, enqueue, open: openItem, menu: openMenu,
    connected, notify: setNotice, libraryChanged, newPlaylist: (songs = []) => setDialog({ kind: 'create', songs }), follows,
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


  const page = (() => {
    switch (route.name) {
      case 'home':
        return <HomePage home={home} name={settings.displayName || (account.profile?.name?.split(/\s+/u)[0] ?? null)} />;
      case 'library':
        return <LibraryPage tab={route.tab} onTab={(tab) => go({ name: 'library', tab }, true)}
          sections={library.sections} onMore={library.more} onRetry={library.reload} connected={connected} />;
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
        return <CollectionPage key={route.item.id} item={route.item}
          inLibrary={library.sections.playlists.loaded
            ? library.sections.playlists.items.some((entry) => entry.id.replace(/^VL/u, '') === route.item.id.replace(/^VL/u, ''))
            : null}
          onDeleted={() => go({ name: 'library', tab: 'playlists' })} />;
      case 'settings':
        return <SettingsPage phase={account.phase} profile={account.profile} busy={account.busy} nativeAvailable={native}
          onConnect={() => void account.connect()} onDisconnect={() => void account.disconnect()}
          settings={settings} onChange={changeSettings} onRunSetup={() => changeSettings({ setupDone: false })}
          navExpanded={navExpanded} onNavExpanded={(value) => { store('malice.nav.expanded', value); setNavExpanded(value); }}
          toolchainVersion={toolchain?.version ?? null} onUpdateToolchain={recheck} appVersion={appVersion}
          onClearCache={async () => {
            await cacheEvict(0, keepPathsForTrack(snapshot.track));
            setNotice('Cache cleared');
          }}
          licenses={musicNotices}
          visualizer={<VisualizerPanel canvasRef={attachCanvas} peak={snapshot.state === 'playing' ? peak : 0} />}
          equalizer={<EqPanel gains={eq} onChange={updateBand} />}
          source={<SourcePanel url={url} onUrlChange={setUrl} onResolve={() => void resolveYouTube(url)}
            onOpenLocal={() => void openLocal()} busy={busy} toolchainReady={toolchain?.phase === 'ready'} nativeAvailable={native} localFiles={desktop} />}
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

  // Liked Songs leads the sidebar playlists; the account list may also include it.
  const playlists = connected ? [LIKED_SONGS, ...library.sections.playlists.items.filter((item) => item.id !== 'LM')] : [];

  if (!settings.setupDone) {
    return (
      <>
        <Setup settings={settings} onChange={changeSettings} palette={palette} account={account} nativeAvailable={native}
          onConnect={() => void account.connect()} onDone={() => changeSettings({ setupDone: true })} />
        {account.device && <DeviceSignIn device={account.device} onCancel={account.cancel} />}
      </>
    );
  }

  const createAndAdd = async (fields: { title: string; description: string; privacy: 'PUBLIC' | 'UNLISTED' | 'PRIVATE' }, songs: string[]) => {
    const id = await createPlaylist(fields.title, fields.description, fields.privacy, songs);
    setDialog(null);
    setNotice(songs.length ? `Added to ${fields.title}` : 'Playlist created');
    libraryChanged();
    go({ name: 'collection', item: {
      id, kind: 'playlist', title: fields.title, artist: account.profile?.name ?? '', album: null,
      durationSec: 0, artUrl: null, available: true,
    } });
  };

  const dialogs = dialog?.kind === 'create' ? (
    <PlaylistForm mode="create" onCancel={() => setDialog(null)} onSave={(fields) => createAndAdd(fields, dialog.songs)} />
  ) : dialog?.kind === 'add' ? (
    <AddToPlaylist songTitle={dialog.item.title} playlists={library.sections.playlists.items}
      loading={library.sections.playlists.busy} onClose={() => setDialog(null)}
      onNew={() => setDialog({ kind: 'create', songs: dialog.songs })}
      onPick={async (playlist) => {
        const added = await addToPlaylist(playlist.id, dialog.songs);
        setDialog(null);
        setNotice(added === 0 ? `Already in ${playlist.title}` : `Added to ${playlist.title}`);
        libraryChanged();
      }} />
  ) : null;

  const nowPlaying = (
    <NowPlaying snapshot={snapshot} volume={volume} onTogglePlay={togglePlay}
      onSeek={(seconds) => player.seek(seconds)}
      onVolume={(value) => { player.setVolume(value); setVolume(value); }}
      onPrevious={() => void player.previous()} onNext={() => void player.next()}
      onShuffle={(on) => player.setShuffle(on)} onRepeat={(mode) => player.setRepeat(mode)}
      collapsed={compact ? false : playerCollapsed}
      onCollapse={compact ? () => setPlayerOpen(false)
        : (value) => { store('malice.player.collapsed', value); setPlayerCollapsed(value); }}
      sheet={sheet} onSheet={setSheet}
      video={musicVideo} song={song} videoMode={videoMode} onVideoMode={setVideoMode} currentTime={heardTime}
      videoView={videoView} onVideoView={setVideoView}
      onVideoReady={setVideoShown}
      onVideoFailed={(url) => { setVideoShown(null); musicVideo.fail(url); setNotice('Music video unavailable'); }}
      onJump={(index) => void player.playQueue(snapshot.queue, index)}
      onClearQueue={() => player.clearUpcoming()}
      liked={connected ? rating === 'like' : null}
      onLike={connected && song ? (liked) => toggleLike(song.id, liked) : undefined}
      onAddToPlaylist={connected && song?.source === 'youtube' ? () => {
        const videoId = song.id.replace(/^yt:/u, '');
        setDialog({ kind: 'add', songs: [videoId], item: {
          id: videoId, kind: 'song', title: song.title, artist: song.artist ?? '', album: song.album ?? null,
          durationSec: song.durationSec, artUrl: song.artUrl, available: true,
        } });
      } : undefined}
      playbackRate={settings.playbackRate} onPlaybackRate={(playbackRate) => changeSettings({ playbackRate })} />
  );

  return (
    <MusicContext.Provider value={actions}>
      <AppShell palette={palette} navExpanded={navExpanded} playerCollapsed={playerCollapsed}
        artworkInspired={settings.colorScheme === 'artwork'}
        compact={compact} playerOpen={playerOpen}
        miniPlayer={compact ? (
          <MiniPlayer track={snapshot.track} playing={snapshot.state === 'playing' || snapshot.state === 'loading'}
            progress={snapshot.durationSec > 0 ? snapshot.positionSec / snapshot.durationSec : 0}
            onTogglePlay={togglePlay} onNext={() => void player.next()} onOpen={() => setPlayerOpen(true)}
            liked={connected ? rating === 'like' : null}
            onLike={connected && song ? (liked) => toggleLike(song.id, liked) : undefined} />
        ) : null}
        nav={
          <SideNav expanded={compact ? false : navExpanded} compact={compact} connected={connected} route={route} playlists={playlists}
            onNewPlaylist={connected ? () => setDialog({ kind: 'create', songs: [] }) : undefined}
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
        player={nowPlaying}
        overlay={<>
          <ContextMenu request={menu} onClose={() => setMenu(null)} />
          {dialogs}
          {account.device && <DeviceSignIn device={account.device} onCancel={account.cancel} />}
          <div className="notice" role="status" aria-live="polite" data-visible={notice ? true : undefined}>{notice}</div>
        </>}>
        {page}
      </AppShell>
    </MusicContext.Provider>
  );
}

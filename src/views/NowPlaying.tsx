import {
  useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import type { PlayerSnapshot, RepeatMode } from '../core/player/types';
import type { ArtistLink } from '../core/library/types';
import { formatTime } from '../core/player/formatTime';
import { safeArtworkUrl, highResolutionArtworkUrl } from '../core/library/artwork';
import {
  closeWindow, customWindowControls, isFullscreenWindow, minimizeWindow, setFullscreenWindow, toggleMaximizeWindow,
} from '../core/platform/window';
import { Icon, PlayingBars } from './Icon';
import { TrackArtwork } from './TrackArtwork';
import { Artwork, ArtistNames } from './media';
import { MusicVideo } from './MusicVideo';
import type { VideoStatus } from '../features/player/useMusicVideo';
import {
  MORPH_MS, fit, flyBetween, grabFrame, reducedMotion, showPoster, usePresence, useSizeMorph, videoAspect,
  type Box, type VideoOrigin,
} from './videoMorph';

export type PlayerSheet = 'none' | 'queue';
export type VideoView = 'inline' | 'theater' | 'fullscreen';

const IDLE_MS = 2200;
/** Keep a held frame up a little past the first real frame so the video's fade-in covers the swap. */
const POSTER_HOLD_MS = 420;

/** Geometry of the panel picture, and optionally its current frame. */
function captureHero(element: HTMLElement | null, withFrame: boolean): VideoOrigin | null {
  if (!element) return null;
  const showsVideo = element.dataset.video !== undefined;
  const video = element.querySelector<HTMLVideoElement>('video.music-video');
  const box = element.getBoundingClientRect();
  return {
    rect: { left: box.left, top: box.top, width: box.width, height: box.height },
    aspect: showsVideo ? videoAspect(video) ?? 16 / 9 : 1,
    frame: showsVideo && withFrame ? grabFrame(video) : null,
  };
}

/** What the theater stage is showing right now: its cover, or a picture of `aspect` fitted to the stage. */
function stageSubject(stage: HTMLElement, poster: HTMLElement | null, aspect: number): Box {
  const cover = stage.querySelector('.vt-cover');
  const picture = stage.querySelector('.music-video[data-ready]') || (poster?.childElementCount ?? 0) > 0;
  if (cover && !picture) return cover.getBoundingClientRect();
  return fit(stage.getBoundingClientRect(), aspect);
}

function fade(element: HTMLElement | null, direction: 'in' | 'out'): Animation | null {
  if (!element || reducedMotion()) return null;
  return element.animate([{ opacity: direction === 'in' ? 0 : 1 }, { opacity: direction === 'in' ? 1 : 0 }],
    { duration: MORPH_MS, easing: 'ease', fill: 'both' });
}

export function NowPlaying({
  snapshot, volume, onTogglePlay, onSeek, onVolume, onPrevious, onNext, onShuffle, onRepeat,
  collapsed = false, onCollapse, sheet = 'none', onSheet, onJump,
  video, videoMode = false, onVideoMode, currentTime, videoView: controlledView, onVideoView, onVideoReady, onVideoFailed,
}: {
  snapshot: PlayerSnapshot;
  volume: number;
  onTogglePlay: () => void;
  onSeek: (seconds: number) => void;
  onVolume: (value: number) => void;
  onPrevious: () => void;
  onNext: () => void;
  onShuffle: (on: boolean) => void;
  onRepeat: (mode: RepeatMode) => void;
  collapsed?: boolean;
  onCollapse?: (collapsed: boolean) => void;
  sheet?: PlayerSheet;
  onSheet?: (sheet: PlayerSheet) => void;
  onJump?: (index: number) => void;
  /** Music-video layer state for the current track while video mode is on. */
  video?: { status: VideoStatus; url: string | null };
  videoMode?: boolean;
  onVideoMode?: (on: boolean) => void;
  currentTime?: () => number;
  /** Owned by the app so the title bar's Back button can leave theater view. */
  videoView?: VideoView;
  onVideoView?: (view: VideoView) => void;
  onVideoReady?: (url: string) => void;
  onVideoFailed?: (url: string) => void;
}) {
  const { track, state, positionSec, durationSec, shuffle, repeat, error, queue, index } = snapshot;
  const loaded = track !== null;
  const busy = state === 'playing' || state === 'loading';
  const repeatNext: RepeatMode = repeat === 'off' ? 'all' : repeat === 'all' ? 'one' : 'off';
  const backdrop = highResolutionArtworkUrl(track?.artUrl ?? null) ?? safeArtworkUrl(track?.artUrl ?? null);
  const [localView, setLocalView] = useState<VideoView>('inline');
  const videoView = controlledView ?? localView;
  const setVideoView = onVideoView ?? setLocalView;
  const [heroHover, setHeroHover] = useState(false);
  const [heroIdle, setHeroIdle] = useState(false);
  const heroTimer = useRef<number | undefined>(undefined);

  const hero = useRef<HTMLDivElement>(null);
  const heroPoster = useRef<HTMLDivElement>(null);
  const pendingOrigin = useRef<VideoOrigin | null>(null);
  const [heroShown, setHeroShown] = useState<string | null>(null);

  // A ready video, or the next song's video still on its way. An expanded view stays open
  // across songs and folds back into the panel only when a song has no video.
  const videoUrl = videoMode && video?.status === 'ready' && video.url && currentTime ? video.url : null;
  const videoPending = videoMode && loaded && (video?.status === 'finding' || video?.status === 'loading');
  const canExpand = videoUrl !== null || videoPending;
  const activeView: VideoView = canExpand ? videoView : 'inline';
  const expanded = activeView !== 'inline';
  const theater = usePresence<'theater' | 'fullscreen'>(expanded ? activeView as 'theater' | 'fullscreen' : null, MORPH_MS + 40);
  const heroPicture = videoUrl !== null && heroShown === videoUrl;

  // Cover ↔ 16:9 frame. Hidden behind an open theater, so it just snaps there.
  useSizeMorph(hero, videoUrl ? 'video' : 'cover', theater.value === null);

  const switchView = useCallback((next: VideoView) => {
    if (next !== 'inline' && !expanded) pendingOrigin.current = captureHero(hero.current, true);
    setVideoView(next);
    void setFullscreenWindow(next === 'fullscreen').catch(() => undefined);
  }, [expanded, setVideoView]);

  useEffect(() => {
    if (!canExpand && videoView !== 'inline') {
      setVideoView('inline');
      void setFullscreenWindow(false).catch(() => undefined);
    }
  }, [canExpand, videoView, setVideoView]);

  // A frame handed back by the theater belongs to that video only.
  useEffect(() => { showPoster(heroPoster.current, null); }, [videoUrl]);

  const takeOrigin = useCallback(() => {
    const origin = pendingOrigin.current;
    pendingOrigin.current = null;
    return origin;
  }, []);
  const landing = useCallback(() => captureHero(hero.current, false), []);
  const handBack = useCallback((frame: HTMLCanvasElement | null) => showPoster(heroPoster.current, frame), []);
  const heroReady = useCallback((url: string) => {
    setHeroShown(url);
    window.setTimeout(() => showPoster(heroPoster.current, null), POSTER_HOLD_MS);
    onVideoReady?.(url);
  }, [onVideoReady]);

  useEffect(() => () => { window.clearTimeout(heroTimer.current); }, []);

  const wakeHero = () => {
    setHeroHover(true);
    setHeroIdle(false);
    window.clearTimeout(heroTimer.current);
    heroTimer.current = window.setTimeout(() => setHeroIdle(true), IDLE_MS);
  };

  const leaveHero = () => {
    window.clearTimeout(heroTimer.current);
    setHeroHover(false);
    setHeroIdle(false);
  };

  const transport = (
    <>
      <button className="transport-button" aria-label="Shuffle" aria-pressed={shuffle} onClick={() => onShuffle(!shuffle)} disabled={!loaded}><Icon name="shuffle" /></button>
      <button className="transport-button" aria-label="Previous track" onClick={onPrevious} disabled={!loaded}><Icon name="previous" /></button>
      <button className="play-button" aria-label={busy ? 'Pause playback' : state === 'error' ? 'Retry' : 'Play'}
        onClick={onTogglePlay} disabled={!loaded}><Icon name={busy ? 'pause' : 'play'} /></button>
      <button className="transport-button" aria-label="Next track" onClick={onNext} disabled={!loaded}><Icon name="next" /></button>
      <button className="transport-button" aria-label={`Repeat: ${repeat}. Switch to ${repeatNext}`} aria-pressed={repeat !== 'off'}
        onClick={() => onRepeat(repeatNext)} disabled={!loaded}><Icon name="repeat" />{repeat === 'one' && <span className="repeat-one">1</span>}</button>
    </>
  );

  const queueRow = (item: (typeof queue)[number], position: number) => (
    <li key={`${position}:${item.id}`}>
      <button type="button" aria-current={position === index ? 'true' : undefined} onClick={() => onJump?.(position)}>
        <span className="queue-art">
          <Artwork url={item.artUrl} icon="music" />
          {position === index && <span className="queue-playing"><PlayingBars active={state === 'playing'} /></span>}
        </span>
        <span className="title-stack">
          <span className="row-title">{item.title}</span>
          <span className="row-subtitle">{item.artist ?? 'Unknown artist'}</span>
        </span>
        <span className="queue-time">{item.durationSec > 0 ? formatTime(item.durationSec) : ''}</span>
      </button>
    </li>
  );

  if (collapsed) {
    return (
      <div className="now-playing now-playing-mini">
        <button type="button" className="ghost-icon mini-expand" aria-label="Expand player" onClick={() => onCollapse?.(false)}>
          <Icon name="panel-expand" />
        </button>
        <button type="button" className="mini-art" aria-label={track ? `${track.title}: expand player` : 'Expand player'}
          onClick={() => onCollapse?.(false)}>
          <TrackArtwork url={track?.artUrl ?? null} title={track?.title ?? null} />
        </button>
        <div className="mini-transport">{transport}</div>
      </div>
    );
  }

  const inlineVideoControlsVisible = heroHover && !(heroIdle && state === 'playing');

  return (
    <div className="now-playing" data-sheet={sheet}>
      {backdrop && <div className="np-backdrop" aria-hidden="true"><img src={backdrop} alt="" referrerPolicy="no-referrer" /></div>}
      <div className="np-top">
        {onCollapse && (
          <button type="button" className="ghost-icon np-collapse" aria-label="Collapse player" title="Collapse player"
            onClick={() => onCollapse(true)}>
            <Icon name="panel-collapse" />
          </button>
        )}
      </div>
      <div ref={hero} className="np-hero" data-video={videoUrl ? true : undefined}
        data-picture={heroPicture ? true : undefined}
        data-controls={inlineVideoControlsVisible ? 'visible' : undefined}
        data-idle={heroHover && heroIdle && state === 'playing' ? true : undefined}
        onMouseEnter={wakeHero} onMouseMove={wakeHero} onMouseLeave={leaveHero}
        onDoubleClick={() => { if (videoUrl && !expanded) switchView('theater'); }}>
        <TrackArtwork url={track?.artUrl ?? null} title={track?.title ?? null} />
        <div ref={heroPoster} className="video-poster" aria-hidden="true" />
        {videoUrl && currentTime && !expanded && (
          <MusicVideo url={videoUrl} currentTime={currentTime} playing={state === 'playing'}
            onReady={heroReady} onFailed={onVideoFailed} />
        )}
        {videoUrl && !expanded && (
          <div className="np-video-actions">
            <button type="button" className="ghost-icon np-video-btn" aria-label="Theater view" title="Theater view"
              onClick={() => switchView('theater')}><Icon name="theater" /></button>
            <button type="button" className="ghost-icon np-video-btn" aria-label="Full screen video" title="Full screen"
              onClick={() => switchView('fullscreen')}><Icon name="fullscreen" /></button>
          </div>
        )}
        {!expanded && (videoPending || (videoUrl !== null && !heroPicture)) && (
          <span className="video-progress" role="status"
            aria-label={video?.status === 'finding' ? 'Finding music video' : 'Loading music video'} />
        )}
        {videoMode && video && (video.status === 'none' || video.status === 'error') && (
          <span className="video-status" role="status">{video.status === 'none' ? 'No music video' : 'Video unavailable'}</span>
        )}
      </div>
      <div className="np-body">
        <div className="np-meta">
          <h2>{track?.title ?? 'No track'}</h2>
          <p>{track ? <ArtistNames text={track.artist} links={track.artists} /> : '—'}</p>
        </div>
        <label className="sr-only" htmlFor="player-seek">Playback position</label>
        <input id="player-seek" className="scrubber" type="range" min={0} max={Math.max(1, durationSec)} step={0.1}
          style={progressStyle(durationSec > 0 ? positionSec / durationSec : 0)}
          value={Math.max(0, Math.min(positionSec, Math.max(1, durationSec)))}
          disabled={!loaded || durationSec <= 0 || state === 'loading'}
          onChange={(event) => onSeek(Number(event.target.value))} />
        <div className="player-times"><span>{formatTime(positionSec)}</span><span>{formatTime(durationSec)}</span></div>
        <div className="playback-controls">{transport}</div>
        <div className="volume-row">
          <button type="button" className="ghost-icon" aria-label={volume > 0 ? 'Mute' : 'Unmute'}
            onClick={() => onVolume(volume > 0 ? 0 : 1)}><Icon name="volume-low" /></button>
          <label className="sr-only" htmlFor="player-volume">Volume</label>
          <input id="player-volume" className="scrubber volume-slider" type="range" min={0} max={1} step={0.01} value={volume}
            style={progressStyle(volume)} aria-valuetext={`${Math.round(volume * 100)}%`}
            onChange={(event) => onVolume(Number(event.target.value))} />
          <Icon name="volume-high" />
        </div>
        {error && <p className="playback-error" role="alert">{error.message}</p>}
        {onSheet && (
          <div className="np-tools" role="group" aria-label="Player panels">
            {onVideoMode && <button type="button" aria-label={videoMode ? 'Show artwork' : 'Show music video'}
              aria-pressed={videoMode}
              title={videoMode ? 'Show artwork' : 'Music video'} disabled={!loaded}
              onClick={() => onVideoMode(!videoMode)}><Icon name={videoMode ? 'music' : 'video'} /></button>}
            <button type="button" aria-label="Queue" title="Queue" aria-pressed={sheet === 'queue'}
              onClick={() => onSheet(sheet === 'queue' ? 'none' : 'queue')}><Icon name="queue" /></button>
          </div>
        )}
      </div>
      <div className="np-queue" hidden={sheet !== 'queue'}>
        {queue.length === 0 ? <p className="view-status">Queue empty</p> : (
          <>
            {queue[index] && (
              <section className="queue-section" aria-label="Now playing">
                <h2 className="queue-heading">Now playing</h2>
                <ol className="queue-list">{queueRow(queue[index], index)}</ol>
              </section>
            )}
            <section className="queue-section" aria-label="Up next">
              <div className="np-queue-header">
                <h2 className="queue-heading">Up next</h2>
                {queue.length - index - 1 > 0 && <span className="summary-meta">{queue.length - index - 1}</span>}
              </div>
              {index + 1 < queue.length
                ? <ol className="queue-list">{queue.slice(index + 1).map((item, offset) => queueRow(item, index + 1 + offset))}</ol>
                : <p className="queue-empty">Nothing after this song</p>}
            </section>
            {index > 0 && (
              <details className="queue-section queue-played">
                <summary className="queue-heading">Played <span className="summary-meta">{index}</span></summary>
                <ol className="queue-list">{queue.slice(0, index).map((item, position) => queueRow(item, position))}</ol>
              </details>
            )}
          </>
        )}
      </div>
      {theater.value && currentTime && createPortal(
        <VideoTheater mode={theater.value} leaving={theater.leaving} url={videoUrl} loading={videoPending}
          artUrl={track?.artUrl ?? null} takeOrigin={takeOrigin} landing={landing} onHandBack={handBack}
          currentTime={currentTime} onReady={onVideoReady} onFailed={onVideoFailed}
          playing={state === 'playing'} title={track?.title ?? ''} artist={track?.artist ?? null}
          artists={track?.artists} transport={transport} onTogglePlay={onTogglePlay}
          positionSec={positionSec} durationSec={durationSec} seekable={loaded && durationSec > 0 && state !== 'loading'}
          onSeek={onSeek} volume={volume} onVolume={onVolume}
          onSwitchMode={switchView} onClose={() => switchView('inline')} />,
        document.querySelector('.product-shell') ?? document.body,
      )}
    </div>
  );
}

/**
 * Expanded music video player.
 * - `theater` fills the workspace below the title bar, keeping the window's top-right
 *   Minimize / Maximize / Close controls uncovered and accessible.
 * - `fullscreen` enters OS desktop fullscreen across the monitor and surfaces top-right
 *   Minimize / Maximize / Close controls on hover alongside the bottom media bar.
 */
function VideoTheater({
  mode, leaving, url, loading, artUrl, takeOrigin, landing, onHandBack,
  currentTime, onReady, onFailed, playing, title, artist, artists, transport, onTogglePlay,
  positionSec, durationSec, seekable, onSeek, volume, onVolume, onSwitchMode, onClose,
}: {
  mode: 'theater' | 'fullscreen';
  /** Folding back into the side panel; unmounts once the animation is done. */
  leaving: boolean;
  /** Null while the next song's video is still loading (or when there is none): the cover shows. */
  url: string | null;
  loading: boolean;
  artUrl: string | null;
  /** Where the side panel picture was when this view opened (consumed once). */
  takeOrigin: () => VideoOrigin | null;
  /** Where the side panel picture is now, to land on when closing. */
  landing: () => VideoOrigin | null;
  /** The last frame, so the side panel can hold it while its own video loads. */
  onHandBack: (frame: HTMLCanvasElement | null) => void;
  onReady?: (url: string) => void;
  onFailed?: (url: string) => void;
  currentTime: () => number;
  playing: boolean;
  title: string;
  artist: string | null;
  artists?: ArtistLink[];
  transport: ReactNode;
  onTogglePlay: () => void;
  positionSec: number;
  durationSec: number;
  seekable: boolean;
  onSeek: (seconds: number) => void;
  volume: number;
  onVolume: (value: number) => void;
  onSwitchMode: (next: VideoView) => void;
  onClose: () => void;
}) {
  const [pointerInside, setPointerInside] = useState(false);
  const [idle, setIdle] = useState(false);
  const [keyboardNav, setKeyboardNav] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const dialog = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const scrim = useRef<HTMLDivElement>(null);
  const poster = useRef<HTMLDivElement>(null);
  const flights = useRef<Animation[]>([]);
  const opened = useRef(false);
  const lastUrl = useRef<string | null | undefined>(undefined);
  const [shownUrl, setShownUrl] = useState<string | null>(null);
  const pictureReady = url !== null && shownUrl === url;

  // Grow out of the side panel on open, shrink back into it on close.
  useLayoutEffect(() => {
    const element = stage.current;
    const root = dialog.current;
    if (!element || !root) return;
    for (const flight of flights.current) flight.cancel();
    flights.current = [];
    element.classList.remove('vt-flying');
    const launch = (...animations: (Animation | null)[]) => {
      for (const animation of animations) {
        if (!animation) continue;
        flights.current.push(animation);
        element.classList.add('vt-flying');
        animation.onfinish = () => {
          flights.current = flights.current.filter((item) => item !== animation);
          if (!flights.current.length && !leaving) element.classList.remove('vt-flying');
        };
      }
    };

    if (!opened.current) {
      opened.current = true;
      const origin = takeOrigin();
      if (!origin) return;
      if (origin.frame) showPoster(poster.current, origin.frame);
      if (mode === 'fullscreen') { launch(fade(root, 'in')); return; }
      launch(flyBetween(element, stageSubject(element, poster.current, origin.aspect), fit(origin.rect, origin.aspect), 'in'),
        fade(scrim.current, 'in'));
      return;
    }
    if (!leaving) return;

    const own = videoAspect(element.querySelector<HTMLVideoElement>('video.music-video'));
    const target = landing();
    if (target && target.aspect !== 1) onHandBack(grabFrame(element.querySelector<HTMLVideoElement>('video.music-video')));
    if (!target || mode === 'fullscreen') { launch(fade(root, 'out')); return; }
    const aspect = target.aspect === 1 ? 1 : own ?? target.aspect;
    launch(flyBetween(element, stageSubject(element, poster.current, aspect), fit(target.rect, aspect), 'out'),
      fade(scrim.current, 'out'));
  }, [leaving, mode, takeOrigin, landing, onHandBack]);

  // A held frame belongs to the video it came from.
  useEffect(() => {
    if (lastUrl.current !== undefined && lastUrl.current !== url) showPoster(poster.current, null);
    lastUrl.current = url;
  }, [url]);

  const ready = useCallback((shown: string) => {
    setShownUrl(shown);
    window.setTimeout(() => showPoster(poster.current, null), POSTER_HOLD_MS);
    onReady?.(shown);
  }, [onReady]);

  const wake = useCallback(() => {
    setIdle(false);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setIdle(true), IDLE_MS);
  }, []);

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // Focus the dialog root rather than a button so `:focus-visible` does not pin controls open.
    dialog.current?.focus({ preventScroll: true });
    return () => {
      window.clearTimeout(timer.current);
      opener?.focus({ preventScroll: true });
    };
  }, []);

  // Sync back to theater if the user exits OS fullscreen externally.
  useEffect(() => {
    if (mode !== 'fullscreen') return;
    const onFullscreenChange = () => {
      void isFullscreenWindow().then((full) => {
        if (!full) onSwitchMode('theater');
      });
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, [mode, onSwitchMode]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      if (mode === 'fullscreen') onSwitchMode('theater');
      else onClose();
      return;
    }
    if (event.key === ' ' && event.target === dialog.current) {
      event.preventDefault();
      onTogglePlay();
      return;
    }
    if (event.key === 'Tab' || event.key.startsWith('Arrow')) {
      setKeyboardNav(true);
      wake();
    }
  };

  const controlsHidden = (!pointerInside || (idle && playing)) && !keyboardNav;
  const showWindowChrome = mode === 'fullscreen' && customWindowControls();

  const handleMinimize = async () => {
    await setFullscreenWindow(false).catch(() => undefined);
    onSwitchMode('theater');
    await minimizeWindow().catch(() => undefined);
  };

  const handleRestoreMaximize = async () => {
    if (mode === 'fullscreen') {
      onSwitchMode('theater');
      return;
    }
    await toggleMaximizeWindow().catch(() => undefined);
  };

  return (
    <div ref={dialog} tabIndex={-1} className="video-theater" data-mode={mode} role="dialog" aria-modal="true"
      aria-label={title ? `Music video: ${title}` : 'Music video'}
      data-leaving={leaving ? true : undefined}
      data-controls-hidden={controlsHidden ? true : undefined}
      data-cursor-hidden={pointerInside && idle && playing && !keyboardNav ? true : undefined}
      onKeyDown={onKeyDown}
      onClick={(event) => {
        if ((event.target === event.currentTarget || event.target === scrim.current) && mode === 'theater') onClose();
      }}>
      <div ref={scrim} className="vt-scrim" aria-hidden="true" />
      <div ref={stage} className="vt-stage"
        onMouseEnter={() => { setPointerInside(true); wake(); }}
        onMouseMove={() => { setKeyboardNav(false); setPointerInside(true); wake(); }}
        onMouseLeave={() => { window.clearTimeout(timer.current); setPointerInside(false); setIdle(false); }}
        onDoubleClick={(event) => {
          if ((event.target as HTMLElement).closest('button, input')) return;
          onSwitchMode(mode === 'fullscreen' ? 'theater' : 'fullscreen');
        }}>
        <div ref={poster} className="video-poster" aria-hidden="true" />
        <div className="vt-cover" data-hidden={pictureReady ? true : undefined}>
          <TrackArtwork url={artUrl} title={title} />
        </div>
        {url && <MusicVideo url={url} currentTime={currentTime} playing={playing} onReady={ready} onFailed={onFailed} />}
        {(loading || (url !== null && !pictureReady)) && (
          <span className="video-progress vt-progress" role="status" aria-label="Loading music video" />
        )}

        {showWindowChrome && (
          <div className="vt-top">
            <div className="window-controls vt-window-controls">
              <button type="button" aria-label="Minimize" title="Minimize" onClick={() => void handleMinimize()}>
                <Icon name="minimize" />
              </button>
              <button type="button" aria-label="Restore window" title="Restore window" onClick={() => void handleRestoreMaximize()}>
                <Icon name="maximize" />
              </button>
              <button type="button" className="window-close" aria-label="Close" title="Close" onClick={() => void closeWindow()}>
                <Icon name="close" />
              </button>
            </div>
          </div>
        )}

        <div className="vt-controls">
          <div className="vt-seek-row">
            <span className="vt-time">{formatTime(positionSec)}</span>
            <label className="sr-only" htmlFor="theater-seek">Playback position</label>
            <input id="theater-seek" className="scrubber vt-scrubber" type="range" min={0} max={Math.max(1, durationSec)} step={0.1}
              style={progressStyle(durationSec > 0 ? positionSec / durationSec : 0)}
              value={Math.max(0, Math.min(positionSec, Math.max(1, durationSec)))}
              disabled={!seekable} onChange={(event) => onSeek(Number(event.target.value))} />
            <span className="vt-time">{formatTime(durationSec)}</span>
          </div>
          <div className="vt-bar">
            <div className="vt-meta" onClick={(event) => {
              if ((event.target as HTMLElement).closest('.inline-link')) onClose();
            }}>
              <h2>{title}</h2>
              {artist && <p><ArtistNames text={artist} links={artists} /></p>}
            </div>
            <div className="vt-transport">{transport}</div>
            <div className="vt-right">
              <div className="volume-row vt-volume">
                <button type="button" className="ghost-icon" aria-label={volume > 0 ? 'Mute' : 'Unmute'}
                  onClick={() => onVolume(volume > 0 ? 0 : 1)}><Icon name="volume-low" /></button>
                <label className="sr-only" htmlFor="theater-volume">Volume</label>
                <input id="theater-volume" className="scrubber volume-slider" type="range" min={0} max={1} step={0.01} value={volume}
                  style={progressStyle(volume)} aria-valuetext={`${Math.round(volume * 100)}%`}
                  onChange={(event) => onVolume(Number(event.target.value))} />
              </div>
              <div className="vt-view-buttons">
                <button type="button" className="ghost-icon"
                  aria-label={mode === 'theater' ? 'Return to side panel' : 'Theater view'}
                  aria-pressed={mode === 'theater'}
                  title={mode === 'theater' ? 'Side panel' : 'Theater view'}
                  onClick={() => mode === 'theater' ? onClose() : onSwitchMode('theater')}>
                  <Icon name="theater" />
                </button>
                <button type="button" className="ghost-icon"
                  aria-label={mode === 'fullscreen' ? 'Exit full screen' : 'Full screen'}
                  aria-pressed={mode === 'fullscreen'}
                  title={mode === 'fullscreen' ? 'Exit full screen' : 'Full screen'}
                  onClick={() => onSwitchMode(mode === 'fullscreen' ? 'theater' : 'fullscreen')}>
                  <Icon name={mode === 'fullscreen' ? 'fullscreen-exit' : 'fullscreen'} />
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function progressStyle(fraction: number): CSSProperties {
  return { '--progress': `${Math.max(0, Math.min(1, fraction)) * 100}%` } as CSSProperties;
}

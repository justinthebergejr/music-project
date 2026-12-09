import {
  useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import type { PlayerSnapshot, RepeatMode } from '../core/player/types';
import type { ArtistLink, Track } from '../core/library/types';
import { formatTime } from '../core/player/formatTime';
import {
  closeWindow, customWindowControls, isFullscreenWindow, minimizeWindow, setFullscreenWindow, toggleMaximizeWindow,
} from '../core/platform/window';
import { Icon, PlayingBars } from './Icon';
import { TrackArtwork } from './TrackArtwork';
import { AmbientBackground } from './AmbientBackground';
import { Artwork, ArtistNames, albumItem, artistOnly } from './media';
import { PlayerOptions } from './PlayerOptions';
import { useLyricsOffset } from '../features/settings/useSettings';
import { useMusic } from './MusicContext';
import { LyricsView } from './Lyrics';
import { SongAbout } from './SongAbout';
import { useLyrics, type LyricsState } from '../features/lyrics/useLyrics';
import type { MusicItem } from '../core/music/types';
import { MusicVideo } from './MusicVideo';
import { TypographyView } from './TypographyView';
import type { VideoStatus } from '../features/player/useMusicVideo';
import {
  MORPH_MS, fit, flyBetween, grabFrame, reducedMotion, showPoster, usePresence, useSizeMorph, videoAspect,
  type Box, type VideoOrigin,
} from './videoMorph';

export type PlayerSheet = 'none' | 'queue' | 'lyrics' | 'about';

/** The context card's open/close: long and soft, settling without overshoot. */
const FOLD_MS = 560;
const FOLD_EASING = 'cubic-bezier(0.32, 0.72, 0, 1)';

const TABS: { value: Exclude<PlayerSheet, 'none'>; label: string; icon: 'queue' | 'lyrics' | 'info' }[] = [
  { value: 'queue', label: 'Queue', icon: 'queue' },
  { value: 'lyrics', label: 'Lyrics', icon: 'lyrics' },
  { value: 'about', label: 'Info', icon: 'info' },
];
export type VideoView = 'inline' | 'theater' | 'fullscreen';

const IDLE_MS = 2200;
/** Keep a held frame up a little past the first real frame so the video's fade-in covers the swap. */
const POSTER_HOLD_MS = 420;

/** Geometry of the panel picture, and optionally its current frame. */
function captureHero(element: HTMLElement | null, withFrame: boolean): VideoOrigin | null {
  if (!element) return null;
  // With lyrics open the big picture is hidden; the small cover in the header stands in.
  const thumb = element.offsetParent === null ? element.parentElement?.querySelector<HTMLElement>('.np-head .art') : null;
  if (thumb) {
    const box = thumb.getBoundingClientRect();
    return { rect: { left: box.left, top: box.top, width: box.width, height: box.height }, aspect: 1, frame: null };
  }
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
  // The picture is sized to its own shape, so its box is exactly what is seen.
  const picture = stage.querySelector<HTMLElement>('.music-video[data-ready]') ?? poster?.querySelector<HTMLElement>('canvas') ?? null;
  if (picture) return picture.getBoundingClientRect();
  if (cover) return cover.getBoundingClientRect();
  return fit(stage.getBoundingClientRect(), aspect);
}

function fade(element: HTMLElement | null, direction: 'in' | 'out'): Animation | null {
  if (!element || reducedMotion()) return null;
  return element.animate([{ opacity: direction === 'in' ? 0 : 1 }, { opacity: direction === 'in' ? 1 : 0 }],
    { duration: MORPH_MS, easing: 'ease', fill: direction === 'in' ? 'backwards' : 'forwards' });
}

/** Stop every running flight on these elements, so a new one never stacks on an old one. */
function settle(...elements: (HTMLElement | null)[]) {
  for (const element of elements) {
    if (element && typeof element.getAnimations === 'function') for (const animation of element.getAnimations()) animation.cancel();
  }
}

export function NowPlaying({
  snapshot, volume, onTogglePlay, onSeek, onVolume, onPrevious, onNext, onShuffle, onRepeat,
  collapsed = false, onCollapse, sheet = 'none', onSheet, onJump,
  video, videoMode = false, onVideoMode, currentTime, videoView: controlledView, onVideoView, onVideoReady, onVideoFailed, song,
  liked = null, onLike, onAddToPlaylist, onClearQueue, playbackRate = 1, onPlaybackRate,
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
  video?: { status: VideoStatus; url: string | null; available?: boolean | null };
  /** The song as released (album track), when the player is playing its music video's audio. */
  song?: Track | null;
  videoMode?: boolean;
  onVideoMode?: (on: boolean) => void;
  currentTime?: () => number;
  /** Owned by the app so the title bar's Back button can leave theater view. */
  videoView?: VideoView;
  onVideoView?: (view: VideoView) => void;
  onVideoReady?: (url: string) => void;
  onVideoFailed?: (url: string) => void;
  /** Removes everything up next. */
  onClearQueue?: () => void;
  /** Opens the add-to-playlist dialog for the current song. */
  onAddToPlaylist?: () => void;
  /** The account's rating of the song; null when unknown or signed out. */
  liked?: boolean | null;
  onLike?: (liked: boolean) => void;
  playbackRate?: number;
  onPlaybackRate?: (rate: number) => void;
}) {
  const { track, state, positionSec, durationSec, shuffle, repeat, error, queue, index } = snapshot;
  const music = useMusic();
  const current = song ?? track;
  const lyrics = useLyrics(current);
  // This song's lyric timing fix: lyrics follow the audio shifted by it, and seeking from a
  // line lands where that line is actually sung.
  const [offsetMs] = useLyricsOffset(current?.id ?? null);
  const lyricTime = useMemo(() => (currentTime ? () => currentTime() - offsetMs / 1000 : undefined), [currentTime, offsetMs]);
  const lyricSeek = useCallback((seconds: number) => onSeek(Math.max(0, seconds + offsetMs / 1000)), [onSeek, offsetMs]);
  const synced = lyrics.status === 'ready' && lyrics.lyrics.sync !== 'none' && lyrics.lyrics.lines.length > 0;
  // Checked for every song: the video button is disabled ahead of time when there is none.
  const videoUnavailable = video?.available === false || video?.status === 'none';
  const albumLink: MusicItem | null = current?.albumId && current.album
    ? albumItem(current.albumId, current.album, current.artist ?? '', current.artUrl) : null;
  const loaded = track !== null;
  const busy = state === 'playing' || state === 'loading';
  const repeatNext: RepeatMode = repeat === 'off' ? 'all' : repeat === 'all' ? 'one' : 'off';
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
  // Theater shows the music video, or the song itself (cover and lyrics) when there is none.
  const canExpand = loaded;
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

  // Lyrics are for listening: while a music video plays they are off (its audio is a different edit).
  const lyricsBlocked = videoUrl !== null;
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (lyricsBlocked && sheet === 'lyrics') onSheet?.('none');
  }, [lyricsBlocked, sheet, onSheet]);
  // With a tab open the player card folds to a small header so the context card gets the
  // room. A playing music video keeps its picture, so the card stays full size then.
  const compactPlayer = sheet !== 'none' && videoUrl === null;
  const sheetOpen = sheet !== 'none';
  // The open view stays mounted while the card folds, so it fades out instead of vanishing.
  const shownSheet = usePresence<Exclude<PlayerSheet, 'none'>>(sheetOpen ? sheet as Exclude<PlayerSheet, 'none'> : null, FOLD_MS);
  // Opening and closing the context card is one movement: the player card's height glides
  // to its new size while the context card fills the rest, the cover flies between the big
  // picture and the header thumbnail, and the controls slide with it. One easing with no
  // overshoot for all of it, so nothing arrives early or bounces.
  const morph = useRef<{ art: DOMRect | null; body: DOMRect; player: number; view: number; compact: boolean } | null>(null);
  // The fold in flight, so a quick open-close-open takes over from where it is instead of
  // the old run finishing (and resetting things) halfway through the new one.
  const fold = useRef<{ token: number; animations: Animation[] }>({ token: 0, animations: [] });
  const captureMorph = () => {
    const root = panel.current;
    const art = compactPlayer ? root?.querySelector('.np-head .art') : hero.current;
    const body = root?.querySelector('.np-body');
    const player = root?.querySelector('.np-player');
    const view = root?.querySelector('.np-context-body');
    // Mark the fold before the change renders, so nothing else (the top strip's height)
    // starts its own transition and moves the cards' end sizes mid-fold.
    if (root) root.dataset.folding = '';
    morph.current = body && player ? {
      art: art?.getBoundingClientRect() ?? null, body: body.getBoundingClientRect(),
      player: player.getBoundingClientRect().height, view: view?.getBoundingClientRect().height ?? 0,
      compact: compactPlayer,
    } : null;
  };
  useLayoutEffect(() => {
    const from = morph.current;
    morph.current = null;
    const root = panel.current;
    if (!from || !root || reducedMotion()) { if (root) delete root.dataset.folding; return; }
    const player = root.querySelector<HTMLElement>('.np-player');
    const context = root.querySelector<HTMLElement>('.np-context');
    const body = root.querySelector<HTMLElement>('.np-body');
    if (!player || !context || !body || typeof player.animate !== 'function') { delete root.dataset.folding; return; }
    // Take over from a fold still running: `from` was measured mid-flight, so the new
    // fold starts exactly where the old one is. Its end (and cancel) is ignored.
    const token = ++fold.current.token;
    for (const running of fold.current.animations) running.cancel();
    const animations: Animation[] = [];
    fold.current.animations = animations;
    const timing = { duration: FOLD_MS, easing: FOLD_EASING };
    // The open view stays in the flow, anchored to the card's top so it travels with the
    // moving edge like a sheet; resizing its scroll box doesn't re-lay out the rows.
    const view = context.querySelector<HTMLElement>('.np-context-body');
    const heroBox = hero.current;
    const release = () => {
      if (view) { view.style.height = ''; view.style.flex = ''; }
      if (heroBox) heroBox.style.marginTop = '';
    };
    release();
    // Measure the end state exactly as it will be once the fold finishes: a closing view
    // takes no room (it is only still mounted to fade out).
    if (view && !sheetOpen) { view.style.height = '0px'; view.style.flex = 'none'; }
    const playerTo = player.getBoundingClientRect().height;
    // The cover is centered by auto margins in the tall card; while the card's height
    // glides that centre would drift and land with a drop. Hold its final margin instead.
    if (heroBox && heroBox.offsetParent) heroBox.style.marginTop = getComputedStyle(heroBox).marginTop;
    if (view) { view.style.height = ''; view.style.flex = ''; }
    root.dataset.folding = '';
    const glide = player.animate([{ flex: `0 0 ${from.player}px` }, { flex: `0 0 ${playerTo}px` }], timing);
    animations.push(glide, context.animate([{ flex: '1 1 0' }, { flex: '1 1 0' }], timing));
    glide.addEventListener('finish', () => {
      if (fold.current.token !== token) return;
      delete root.dataset.folding;
      release();
    });
    const bodyTo = body.getBoundingClientRect();
    if (from.body.top !== bodyTo.top) {
      animations.push(body.animate([{ translate: `0 ${from.body.top - bodyTo.top}px` }, { translate: '0 0' }], timing));
    }
    // The cover flies whenever it is somewhere else than it was (also when a quick
    // reversal catches it mid-flight).
    const art = compactPlayer ? root.querySelector<HTMLElement>('.np-head .art') : hero.current;
    const to = art?.getBoundingClientRect();
    if (art && to && from.art && to.width > 0 && (from.compact !== compactPlayer || from.art.top !== to.top)) {
      animations.push(art.animate([
        { transformOrigin: 'top left', transform: `translate(${from.art.left - to.left}px, ${from.art.top - to.top}px) scale(${from.art.width / to.width})` },
        { transformOrigin: 'top left', transform: 'none' },
      ], timing));
    }
    if (from.compact === compactPlayer) return;
    // Unfolding: the strip's buttons come in with the title rather than popping in first.
    if (!compactPlayer) {
      for (const icon of root.querySelectorAll<HTMLElement>('.np-player > .np-top .ghost-icon')) {
        animations.push(icon.animate([{ opacity: 0 }, { opacity: 1 }],
          { duration: FOLD_MS * 0.6, delay: FOLD_MS * 0.3, easing: 'ease', fill: 'backwards' }));
      }
    }
    const incoming = root.querySelector<HTMLElement>(compactPlayer ? '.np-head .title-stack' : '.np-meta');
    if (incoming) {
      animations.push(incoming.animate([{ opacity: 0 }, { opacity: 1 }],
        { duration: FOLD_MS * 0.6, delay: FOLD_MS * 0.25, easing: 'ease', fill: 'backwards' }));
    }
  }, [compactPlayer, sheetOpen]);
  /** A tab opens its view; the open tab (or the chevron) folds the context card away. */
  const openTab = (next: PlayerSheet) => {
    const target = next === sheet ? 'none' : next;
    if ((target !== 'none') !== sheetOpen) captureMorph();
    onSheet?.(target);
  };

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

  const canLike = Boolean(onLike && current?.id.startsWith('yt:'));
  const likeButton = canLike ? (
    <button type="button" className="ghost-icon like-button" aria-pressed={Boolean(liked)}
      aria-label={liked ? 'Remove from Liked Songs' : 'Add to Liked Songs'} title={liked ? 'Remove from Liked Songs' : 'Like'}
      onClick={() => onLike?.(!liked)}><Icon name={liked ? 'heart-filled' : 'heart'} /></button>
  ) : null;
  const options = (className?: string) => (
    <PlayerOptions rate={playbackRate} onRate={onPlaybackRate} trackId={current?.id ?? null}
      lyricsTiming={synced && !lyricsBlocked} className={className} onAddToPlaylist={onAddToPlaylist} />
  );
  // Like and the "…" menu sit together beside the title, as in Apple Music.
  const actions = (likeButton || loaded) ? (
    <span className="np-actions">{likeButton}{loaded && options()}</span>
  ) : null;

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

  // Theater / Full screen / Collapse: a strip above the cover, or, while a music video
  // plays, a bar over the top of the video that shows when the pointer is on it.
  const topBar = (
    <div className="np-top" onDoubleClick={(event) => event.stopPropagation()}>
      {loaded && !expanded && (
        <span className="np-views">
          <button type="button" className="ghost-icon" aria-label="Theater view" title="Theater view"
            onClick={() => switchView('theater')}><Icon name="theater" /></button>
          <button type="button" className="ghost-icon" aria-label="Full screen" title="Full screen"
            onClick={() => switchView('fullscreen')}><Icon name="fullscreen" /></button>
        </span>
      )}
      {onCollapse && (
        <button type="button" className="ghost-icon np-collapse" aria-label="Collapse player" title="Collapse player"
          onClick={() => onCollapse(true)}>
          <Icon name="panel-collapse" />
        </button>
      )}
    </div>
  );

  return (
    <div ref={panel} className="now-playing" data-sheet={sheet} data-compact={compactPlayer || undefined}>
      <section className="np-player" aria-label="Now playing">
      {!videoUrl && topBar}
      {/* Header for the folded player card; hidden by CSS until a tab opens. */}
        <div className="np-head" aria-hidden={!compactPlayer || undefined}>
          {/* The hero's own high-resolution image, kept mounted: it is already loaded and
              decoded when the cover flies into this spot, so it doesn't blank or blur. */}
          <span className="art np-head-art"><TrackArtwork url={track?.artUrl ?? null} title={track?.title ?? null} /></span>
          <span className="title-stack">
            <span className="row-title">{albumLink && track
              ? <button type="button" className="title-link" title={`Go to ${albumLink.title}`} onClick={() => music.open(albumLink)}>{track.title}</button>
              : track?.title ?? 'No track'}</span>
            <span className="row-subtitle">{track ? <ArtistNames text={artistOnly(track.artist)} links={track.artists} /> : ''}</span>
          </span>
          {actions}
        </div>
      <div ref={hero} className="np-hero" data-video={videoUrl ? true : undefined}
        data-picture={heroPicture ? true : undefined}
        data-controls={inlineVideoControlsVisible ? 'visible' : undefined}
        data-idle={heroHover && heroIdle && state === 'playing' ? true : undefined}
        onMouseEnter={wakeHero} onMouseMove={wakeHero} onMouseLeave={leaveHero}
        onDoubleClick={() => { if (loaded && !expanded) switchView('theater'); }}>
        <TrackArtwork url={track?.artUrl ?? null} title={track?.title ?? null} />
        {videoUrl && topBar}
        <div ref={heroPoster} className="video-poster" aria-hidden="true" />
        {videoUrl && currentTime && !expanded && (
          <MusicVideo url={videoUrl} currentTime={currentTime} playing={state === 'playing'} rate={playbackRate}
            onReady={heroReady} onFailed={onVideoFailed} />
        )}
        {!expanded && (videoPending || (videoUrl !== null && !heroPicture)) && (
          <span className="video-progress" role="status"
            aria-label={video?.status === 'finding' ? 'Finding music video' : 'Loading music video'} />
        )}
        {videoMode && video?.status === 'error' && <span className="video-status" role="status">Video unavailable</span>}
      </div>
      <div className="np-body">
        <div className="np-meta">
          <div className="np-meta-text">
            <h2>{albumLink && track
              ? <button type="button" className="title-link" title={`Go to ${albumLink.title}`} onClick={() => music.open(albumLink)}>{track.title}</button>
              : track?.title ?? 'No track'}</h2>
            <p>{track ? <ArtistNames text={artistOnly(track.artist)} links={track.artists} /> : '—'}</p>
          </div>
          {actions}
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
          {onVideoMode && (videoUnavailable
            ? <button type="button" className="ghost-icon np-video-toggle" aria-label="No music video" title="No music video" disabled><Icon name="video" /></button>
            : <button type="button" className="ghost-icon np-video-toggle" aria-label={videoMode ? 'Show artwork' : 'Show music video'}
              aria-pressed={videoMode} title={videoMode ? 'Show artwork' : 'Music video'} disabled={!loaded}
              onClick={() => onVideoMode(!videoMode)}><Icon name={videoMode ? 'music' : 'video'} /></button>)}
        </div>
        {error && <p className="playback-error" role="alert">{error.message}</p>}
      </div>
      </section>
      {onSheet && (
        <section className="np-context" data-open={sheet !== 'none' || undefined} aria-label="Queue, lyrics and info">
          <div className="np-tabs" role="tablist" aria-label="Player panels">
            {TABS.map((tab) => {
              const disabled = tab.value === 'lyrics' ? !loaded || lyricsBlocked : tab.value === 'about' ? !loaded : false;
              const selected = sheet === tab.value;
              // The open tab closes the panel: pointing at it swaps its icon for a down arrow.
              return (
                <button key={tab.value} type="button" role="tab" aria-selected={selected}
                  aria-controls="np-context-body" disabled={disabled}
                  title={tab.value === 'lyrics' && lyricsBlocked ? 'Lyrics are off during music videos' : selected ? `Hide ${tab.label}` : undefined}
                  onClick={() => openTab(tab.value)}>
                  <span className="np-tab-icon"><Icon name={tab.icon} />{selected && <Icon name="chevron-down" />}</span>
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
          {shownSheet.value && (
            <div id="np-context-body" className="np-context-body" role="tabpanel" data-view={shownSheet.value}
              data-leaving={shownSheet.leaving || undefined}>
              <div key={shownSheet.value} className="np-view">
              {shownSheet.value === 'queue' && (
                <div className="np-queue">
                  {queue.length === 0 ? <p className="view-status">Queue empty</p> : (
                    <>
                      <section className="queue-section" aria-label="Up next">
                        <div className="np-queue-header">
                          <h2 className="queue-heading">Up Next
                            {queue.length - index - 1 > 0 && <span className="summary-meta">{queue.length - index - 1}</span>}</h2>
                          {queue.length - index - 1 > 0 && onClearQueue && (
                            <button type="button" className="queue-clear" onClick={onClearQueue}>Clear</button>
                          )}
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
              )}
              {shownSheet.value === 'lyrics' && (
                <div className="np-lyrics">
                  <LyricsView state={lyrics} currentTime={lyricTime} onSeek={lyricSeek} variant="panel" />
                </div>
              )}
              {shownSheet.value === 'about' && (
                <div className="np-about">
                  <SongAbout song={current} lyrics={lyrics} />
                </div>
              )}
              </div>
            </div>
          )}
        </section>
      )}
      {theater.value && currentTime && createPortal(
        <VideoTheater mode={theater.value} leaving={theater.leaving} url={videoUrl} loading={videoPending}
          lyrics={lyrics} lyricTime={lyricTime ?? currentTime} onLyricSeek={lyricSeek}
          like={likeButton} options={options('ghost-icon')} rate={playbackRate}
          albumLink={albumLink} onOpenAlbum={(item) => music.open(item)}
          videoMode={videoMode} onVideoMode={onVideoMode} videoUnavailable={videoUnavailable}
          artUrl={track?.artUrl ?? null} takeOrigin={takeOrigin} landing={landing} onHandBack={handBack}
          currentTime={currentTime} onReady={onVideoReady} onFailed={onVideoFailed}
          playing={state === 'playing'} title={track?.title ?? ''} artist={artistOnly(track?.artist ?? null)}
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
const IMMERSIVE_KEY = 'malice.immersive.style';

function VideoTheater({
  mode, leaving, url, loading, lyrics, lyricTime, onLyricSeek, like, options, rate, albumLink, onOpenAlbum, videoMode, onVideoMode, videoUnavailable, artUrl, takeOrigin, landing, onHandBack,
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
  /** Shown beside the cover when there is no video picture. */
  lyrics: LyricsState;
  /** The audio clock shifted by the song's lyric timing fix, and seeking that undoes it. */
  lyricTime: () => number;
  onLyricSeek: (seconds: number) => void;
  like: ReactNode;
  /** The "…" menu: speed and lyrics timing. */
  options: ReactNode;
  rate: number;
  albumLink: MusicItem | null;
  onOpenAlbum: (item: MusicItem) => void;
  videoMode: boolean;
  onVideoMode?: (on: boolean) => void;
  videoUnavailable: boolean;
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
  // Immersive mode shows the song as cover + lyrics, or as a typography edit. Remembered.
  const [immersiveStyle, setImmersiveStyle] = useState<'lyrics' | 'type'>(() => {
    try { return localStorage.getItem(IMMERSIVE_KEY) === 'type' ? 'type' : 'lyrics'; } catch { return 'lyrics'; }
  });
  const chooseImmersive = (next: 'lyrics' | 'type') => {
    setImmersiveStyle(next);
    try { localStorage.setItem(IMMERSIVE_KEY, next); } catch { /* preference only */ }
  };
  const [idle, setIdle] = useState(false);
  const [keyboardNav, setKeyboardNav] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const dialog = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const scrim = useRef<HTMLDivElement>(null);
  const poster = useRef<HTMLDivElement>(null);
  const flights = useRef<Animation[]>([]);
  const opened = useRef(false);
  const wasLeaving = useRef(false);
  const lastUrl = useRef<string | null | undefined>(undefined);
  const [shownUrl, setShownUrl] = useState<string | null>(null);
  const pictureReady = url !== null && shownUrl === url;
  const typeStyle = immersiveStyle === 'type';
  const lyricText = lyrics.status === 'ready' && !lyrics.lyrics.instrumental && lyrics.lyrics.lines.some((line) => line.text.trim());
  // Cover on the left with lyrics on the right; centered when the song has none.
  const songLayout = lyrics.status === 'loading' || lyricText ? 'split' : 'center';

  // Grow out of the side panel on open, shrink back into it on close.
  useLayoutEffect(() => {
    const element = stage.current;
    const root = dialog.current;
    if (!element || !root) return;
    for (const flight of flights.current) flight.cancel();
    flights.current = [];
    settle(element, scrim.current, root);
    element.classList.remove('vt-flying');
    const launch = (...animations: (Animation | null)[]) => {
      for (const animation of animations) {
        if (!animation) continue;
        flights.current.push(animation);
        element.classList.add('vt-flying');
        const done = () => {
          flights.current = flights.current.filter((item) => item !== animation);
          if (!flights.current.length && !leaving) element.classList.remove('vt-flying');
        };
        animation.onfinish = done;
        animation.oncancel = done;
      }
    };

    // First open, or reopened while it was still folding away: grow out of the panel again.
    const reopened = opened.current && !leaving && wasLeaving.current;
    wasLeaving.current = leaving;
    if (!opened.current || reopened) {
      opened.current = true;
      const origin = takeOrigin() ?? (reopened ? landing() : null);
      if (!origin) return;
      if (origin.frame) showPoster(poster.current, origin.frame);
      if (mode === 'fullscreen') { launch(fade(root, 'in')); return; }
      const flight = flyBetween(element, stageSubject(element, poster.current, origin.aspect), fit(origin.rect, origin.aspect), 'in');
      launch(flight ?? fade(root, 'in'), flight ? fade(scrim.current, 'in') : null);
      return;
    }
    if (!leaving) return;

    const own = videoAspect(element.querySelector<HTMLVideoElement>('video.music-video'));
    const target = landing();
    if (target && target.aspect !== 1) onHandBack(grabFrame(element.querySelector<HTMLVideoElement>('video.music-video')));
    if (!target || mode === 'fullscreen') { launch(fade(root, 'out')); return; }
    const aspect = target.aspect === 1 ? 1 : own ?? target.aspect;
    // No panel picture to land on (the lyrics view hides it): fade out instead.
    const flight = flyBetween(element, stageSubject(element, poster.current, aspect), fit(target.rect, aspect), 'out');
    launch(flight ?? fade(root, 'out'), flight ? fade(scrim.current, 'out') : null);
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

  /**
   * In theater with a picture, the overlay answers to the picture itself: the pointer has
   * to be over the video (or the control bar drawn on it), not the empty stage around it.
   */
  const overPicture = (x: number, y: number) => {
    const root = stage.current;
    if (!root || mode !== 'theater' || !pictureReady) return true;
    const picture = root.querySelector('video.music-video, .video-poster-frame');
    const bars = [...root.querySelectorAll('.vt-controls')]
      .filter((element) => getComputedStyle(element).opacity !== '0');
    return [picture, ...bars].some((element) => {
      if (!element) return false;
      const box = element.getBoundingClientRect();
      return box.width > 0 && x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
    });
  };
  const track = (event: { clientX: number; clientY: number }) => {
    if (overPicture(event.clientX, event.clientY)) { setPointerInside(true); wake(); return; }
    window.clearTimeout(timer.current);
    setPointerInside(false);
    setIdle(false);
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
      <div ref={stage} className="vt-stage" data-picture={pictureReady || undefined} data-immersive={!pictureReady || undefined}
        onMouseEnter={(event) => track(event)}
        onMouseMove={(event) => { setKeyboardNav(false); track(event); }}
        onMouseLeave={() => { window.clearTimeout(timer.current); setPointerInside(false); setIdle(false); }}
        onDoubleClick={(event) => {
          if ((event.target as HTMLElement).closest('button, input')) return;
          onSwitchMode(mode === 'fullscreen' ? 'theater' : 'fullscreen');
        }}>
        {/* Under the typography canvas there is nothing to show; hiding it means even a dropped frame stays dark. */}
        <AmbientBackground className="vt-song" hidden={pictureReady || typeStyle} />
        <div ref={poster} className="video-poster" aria-hidden="true" />
        {!pictureReady && typeStyle && (
          <TypographyView lyrics={lyrics} currentTime={lyricTime} />
        )}
        {!typeStyle && <div className="vt-cover" data-layout={songLayout} data-hidden={pictureReady ? true : undefined}>
          <TrackArtwork url={artUrl} title={title} />
        </div>}
        {!pictureReady && !typeStyle && (
          <div className="vt-caption" data-layout={songLayout}>
            <h2>{title}</h2>
            {artist && <p>{artist.split(' • ')[0]}</p>}
          </div>
        )}
        {!pictureReady && !typeStyle && songLayout === 'split' && (
          <div className="vt-lyrics">
            <LyricsView state={lyrics} currentTime={lyricTime} onSeek={onLyricSeek} variant="theater" />
          </div>
        )}
        {url && <MusicVideo url={url} currentTime={currentTime} playing={playing} rate={rate} onReady={ready} onFailed={onFailed} />}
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
            <div className="vt-left">
            <div className="vt-meta" onClick={(event) => {
              if ((event.target as HTMLElement).closest('.inline-link')) onClose();
            }}>
              <h2>{albumLink
                ? <button type="button" className="inline-link title-link" title={`Go to ${albumLink.title}`} onClick={() => onOpenAlbum(albumLink)}>{title}</button>
                : title}</h2>
              {artist && <p><ArtistNames text={artist} links={artists} /></p>}
            </div>
            <span className="np-actions">{like}{options}</span>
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
                {!pictureReady && (
                  <button type="button" className="ghost-icon" aria-pressed={typeStyle}
                    aria-label={typeStyle ? 'Show lyrics' : 'Typography edit'} title={typeStyle ? 'Lyrics' : 'Typography edit'}
                    onClick={() => chooseImmersive(typeStyle ? 'lyrics' : 'type')}><Icon name="typography" /></button>
                )}
                {onVideoMode && (videoUnavailable
                  ? <button type="button" className="ghost-icon" aria-label="No music video" title="No music video" disabled><Icon name="video" /></button>
                  : <button type="button" className="ghost-icon" aria-label={videoMode ? 'Show song' : 'Show music video'}
                    aria-pressed={videoMode} title={videoMode ? 'Show song' : 'Music video'}
                    onClick={() => onVideoMode(!videoMode)}><Icon name="video" /></button>)}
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

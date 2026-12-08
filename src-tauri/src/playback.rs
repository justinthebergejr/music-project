//! Play-by-id: finding and starting a song's audio (or a music video's picture) and
//! handing back a media-server URL. Shared by the desktop app and the web server, so it
//! has no Tauri dependency: the desktop app passes its fast BotGuard lookup in as a
//! closure, and the web server passes none and relies on yt-dlp alone.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{mpsc, Arc, Mutex};
use std::time::{Duration, Instant};

use crate::keylock::KeyLocks;
use crate::media_server::MediaServer;
use crate::{bootstrap, sidecar, stream};

/// A music video at least this tall is taken at once; shorter ones wait briefly for better.
const HD_HEIGHT: u32 = 1000;

/// A second lookup to race yt-dlp with (the desktop app's hidden BotGuard window).
pub type FastAudio = Box<dyn FnOnce(&str) -> Result<stream::StreamInfo, String> + Send>;
pub type FastVideo = Box<dyn FnOnce(&str) -> Result<(stream::StreamInfo, u32), String> + Send>;

#[derive(Clone)]
pub struct Playback {
    pub media: MediaServer,
    pub cache_dir: PathBuf,
    /// Downloads in flight, so a second play of the same track reuses the first.
    pub streams: Arc<Mutex<HashMap<String, Arc<stream::Growing>>>>,
    /// One lookup/download per song (and per music video) at a time; see `keylock.rs`.
    pub jobs: Arc<KeyLocks>,
    /// The song each listener asked to play last (not a prefetch), by listener. Older
    /// requests still resolving give up, and an older song's download stops, once it
    /// changes. The desktop app has one listener; the web server one per browser tab.
    wanted: Arc<Mutex<HashMap<String, String>>>,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StreamResponse {
    pub url: String,
    pub path: String,
    /// `cache`, `fast`, `stream` (yt-dlp lookup), `pipe` (yt-dlp downloading as it plays)
    /// or `download` (full yt-dlp fallback).
    pub via: &'static str,
    pub resolve_ms: u64,
    /// The song's length in seconds when the lookup reported it.
    pub duration_sec: Option<f64>,
}

impl Playback {
    pub fn new(media: MediaServer, cache_dir: PathBuf) -> Self {
        Self { media, cache_dir, streams: Default::default(), jobs: Default::default(), wanted: Default::default() }
    }

    /// Marks `video_id` as what `listener` wants now and stops the download of the song it
    /// wanted before, if that is still going (the listener skipped past it). Cheap; call
    /// it before [`Playback::stream_track`] on the caller's thread.
    pub fn want(&self, listener: &str, video_id: &str) {
        let previous = self.wanted.lock().ok().and_then(|mut w| w.insert(listener.to_owned(), video_id.to_owned()));
        let Some(previous) = previous.filter(|p| p != video_id) else { return };
        // Another listener may still be playing the same song.
        if self.wanted.lock().is_ok_and(|w| w.values().any(|v| *v == previous)) { return; }
        if let Ok(mut active) = self.streams.lock() {
            if let Some(growing) = active.get(&previous).filter(|g| !g.complete()).cloned() {
                eprintln!("[stream] {previous} skipped, download stopped");
                growing.cancel();
                active.remove(&previous);
            }
        }
    }

    /// A finished cache file, else a progressive stream that starts after its first
    /// chunk, else the full yt-dlp download. Blocking; run it on a worker thread.
    pub fn stream_track(&self, data_dir: &Path, listener: &str, video_id: &str, prefetch: bool, fast: Option<FastAudio>)
        -> Result<StreamResponse, String> {
        let Playback { media, cache_dir, streams, jobs, wanted } = self;
        let started = Instant::now();
        let superseded = || !prefetch && wanted.lock().map(|w| w.get(listener).map(String::as_str) != Some(video_id)).unwrap_or(false);
        // A second request for this song waits here, then reuses the first one's result.
        let job = jobs.get(&format!("audio:{video_id}"));
        let _job = job.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        if superseded() { return Err("Superseded".into()); }
        let done = |url: String, path: &Path, via, duration_sec: Option<f64>| Ok(StreamResponse {
            url, path: path.to_string_lossy().into_owned(), via, resolve_ms: started.elapsed().as_millis() as u64,
            duration_sec,
        });
        if let Some(path) = stream::cached_file(cache_dir, video_id) {
            let id = media.register(path.clone());
            return done(media.url_for(&id), &path, "cache", None);
        }
        {
            let mut active = streams.lock().map_err(|_| "Stream state unavailable")?;
            active.retain(|_, g| !g.failed() && !g.complete());
            if let Some(growing) = active.get(video_id).cloned() {
                let id = media.register_growing(growing.clone());
                return done(media.url_for(&id), &growing.path, "stream", growing.duration());
            }
        }
        let bin = bootstrap::locate(data_dir).ok_or("yt-dlp is not installed yet")?;
        // Both lookups start at once and the first usable answer wins. The fast path used
        // to get its full timeout before yt-dlp's answer was even looked at, which cost
        // every song several seconds wherever the fast path does not work.
        let (tx, rx) = mpsc::channel::<(&'static str, Result<stream::StreamInfo, String>)>();
        {
            let (tx, bin, cache_dir, video_id) = (tx.clone(), bin.clone(), cache_dir.clone(), video_id.to_owned());
            std::thread::spawn(move || { let _ = tx.send(("stream", sidecar::stream_info(&bin, &video_id, &cache_dir))); });
        }
        let lookups = if let Some(fast) = fast {
            let (tx, video_id) = (tx.clone(), video_id.to_owned());
            std::thread::spawn(move || { let _ = tx.send(("fast", fast(&video_id))); });
            2
        } else { 1 };
        drop(tx);
        let deadline = started + Duration::from_secs(45);
        let mut streamed: Result<(Arc<stream::Growing>, &'static str), String> = Err("no stream found".into());
        // yt-dlp's answer, kept for the piped fallback if our own download is refused.
        let mut ytdlp_info: Option<stream::StreamInfo> = None;
        // Wait in short slices so a skip while this is still looking things up ends it.
        let mut answers = 0;
        while answers < lookups && Instant::now() < deadline {
            let (via, found) = match rx.recv_timeout(Duration::from_millis(200)) {
                Ok(answer) => answer,
                Err(mpsc::RecvTimeoutError::Timeout) => {
                    if superseded() { eprintln!("[stream] {video_id} skipped while loading"); return Err("Superseded".into()); }
                    continue;
                }
                Err(mpsc::RecvTimeoutError::Disconnected) => break,
            };
            answers += 1;
            if superseded() { eprintln!("[stream] {video_id} skipped while loading"); return Err("Superseded".into()); }
            if via == "stream" { if let Ok(info) = &found { ytdlp_info = Some(info.clone()); } }
            let started_stream = found.and_then(|info| {
                let growing = stream::start(&info, cache_dir, video_id)?;
                growing.set_duration(info.duration);
                Ok(growing)
            });
            match started_stream {
                Ok(growing) => { streamed = Ok((growing, via)); break; }
                Err(error) => {
                    eprintln!("[stream] {video_id} {via} path failed: {error}");
                    streamed = Err(error);
                }
            }
        }
        match streamed {
            Ok((growing, via)) => {
                if let Ok(mut active) = streams.lock() { active.insert(video_id.to_owned(), growing.clone()); }
                let id = media.register_growing(growing.clone());
                eprintln!("[stream] {video_id} via {via}, playable after {}ms", started.elapsed().as_millis());
                done(media.url_for(&id), &growing.path, via, growing.duration())
            }
            Err(error) => {
                // googlevideo refused our range requests; yt-dlp's own downloader usually
                // still gets through. Stream its output so the song starts after one chunk.
                if superseded() { return Err("Superseded".into()); }
                let piped = match &ytdlp_info {
                    Some(info) => stream::start_piped(&bin, info, cache_dir, video_id).map(|growing| {
                        growing.set_duration(info.duration);
                        growing
                    }),
                    None => Err("no yt-dlp stream info".into()),
                };
                match piped {
                    Ok(growing) => {
                        if let Ok(mut active) = streams.lock() { active.insert(video_id.to_owned(), growing.clone()); }
                        let id = media.register_growing(growing.clone());
                        eprintln!("[stream] {video_id} via yt-dlp pipe, playable after {}ms", started.elapsed().as_millis());
                        return done(media.url_for(&id), &growing.path, "pipe", growing.duration());
                    }
                    Err(piped_error) => eprintln!("[stream] {video_id} yt-dlp pipe failed: {piped_error}"),
                }
                // A prefetch never falls back to a full download: that ties up the song's
                // job lock for minutes, and the listener may never reach the song anyway.
                if prefetch {
                    eprintln!("[stream] {video_id} prefetch gave up: {error}");
                    return Err("Stream unavailable".into());
                }
                if superseded() { return Err("Superseded".into()); }
                eprintln!("[stream] {video_id} falling back to full download: {error}");
                let url = format!("https://www.youtube.com/watch?v={video_id}");
                let resolved = sidecar::resolve_audio(&bin, &url, cache_dir)?;
                let path = PathBuf::from(&resolved.path);
                let id = media.register(path.clone());
                done(media.url_for(&id), &path, "download", Some(resolved.duration).filter(|d| *d > 0.0))
            }
        }
    }

    /// A video-only stream for the player's muted video layer. Audio never comes from
    /// here. Blocking; run it on a worker thread.
    pub fn video_stream(&self, data_dir: &Path, video_id: &str, fast: Option<FastVideo>) -> Result<String, String> {
        let Playback { media, cache_dir, streams, jobs, .. } = self;
        let key = format!("video:{video_id}");
        let job = jobs.get(&key);
        let _job = job.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        if let Some(path) = stream::cached_video(cache_dir, video_id) {
            return Ok(media.url_for(&media.register(path)));
        }
        {
            let mut active = streams.lock().map_err(|_| "Stream state unavailable")?;
            active.retain(|_, g| !g.failed() && !g.complete());
            if let Some(growing) = active.get(&key).cloned() {
                return Ok(media.url_for(&media.register_growing(growing)));
            }
        }
        let started = Instant::now();
        let (tx, rx) = mpsc::channel::<(&'static str, Result<(stream::StreamInfo, u32), String>)>();
        if let Some(bin) = bootstrap::locate(data_dir) {
            let (tx, cache_dir, video_id) = (tx.clone(), cache_dir.clone(), video_id.to_owned());
            // yt-dlp's choice is the best the platform plays well; treat it as full height.
            std::thread::spawn(move || { let _ = tx.send(("yt-dlp", sidecar::video_stream_info(&bin, &video_id, &cache_dir).map(|i| (i, 1080)))); });
        }
        if let Some(fast) = fast {
            let (tx, video_id) = (tx.clone(), video_id.to_owned());
            std::thread::spawn(move || { let _ = tx.send(("fast", fast(&video_id))); });
        }
        drop(tx);
        // First HD answer wins. A sub-1080p answer is kept, but yt-dlp gets a few more
        // seconds to offer something sharper: a quick picture beats a sharper one much later.
        let deadline = started + Duration::from_secs(45);
        let mut best: Option<(stream::StreamInfo, u32, &'static str)> = None;
        let mut last_error = String::from("no video stream found");
        loop {
            let wait = match &best {
                Some(_) => Duration::from_secs(4).min(deadline.saturating_duration_since(Instant::now())),
                None => deadline.saturating_duration_since(Instant::now()),
            };
            let Ok((via, found)) = rx.recv_timeout(wait) else { break };
            match found {
                // Cinematic crops (1920×1038 and the like) count as full HD.
                Ok((info, height)) if height >= HD_HEIGHT => { best = Some((info, height, via)); break; }
                Ok((info, height)) => {
                    eprintln!("[video] {video_id} {via} only {height}p");
                    if best.as_ref().is_none_or(|(_, h, _)| height > *h) { best = Some((info, height, via)); }
                }
                Err(error) => { eprintln!("[video] {video_id} {via} failed: {error}"); last_error = error; }
            }
        }
        let (info, height, via) = best.ok_or(last_error)?;
        let growing = stream::start_video(&info, cache_dir, video_id)?;
        if let Ok(mut active) = streams.lock() { active.insert(key, growing.clone()); }
        eprintln!("[video] {video_id} streaming {height}p via {via} after {}ms", started.elapsed().as_millis());
        Ok(media.url_for(&media.register_growing(growing)))
    }
}

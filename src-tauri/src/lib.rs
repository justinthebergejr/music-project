//! Thin command layer. Keep this file boring: argument marshalling only.
//! Anything with logic belongs in `media_server.rs`, `sidecar.rs`, or `bootstrap.rs`.

mod account;
mod session_store;
mod stream;
mod fast_resolver;
mod bootstrap;
mod artwork;
mod library_fs;
mod media_cache;
mod media_server;
mod sidecar;
mod music;
mod music_actions;
mod lyrics;
mod keylock;
mod integrations;
mod logos;

use std::fs;
use std::io::ErrorKind;
use std::path::PathBuf;

use bootstrap::ToolchainStatus;
use media_server::MediaServer;
use tauri::{Emitter, Manager, State};

/// The library document is small. A larger value is either corruption or a caller
/// trying to make the app allocate without bound.
const MAX_LIBRARY_BYTES: u64 = 16 * 1024 * 1024;
/// A music video at least this tall is taken at once; shorter ones wait briefly for better.
const HD_HEIGHT: u32 = 1000;

struct AppState {
    media: MediaServer,
    cache_dir: PathBuf,
    /// Downloads in flight, so a second play of the same track reuses the first.
    streams: std::sync::Arc<std::sync::Mutex<std::collections::HashMap<String, std::sync::Arc<stream::Growing>>>>,
    /// One lookup/download per song (and per music video) at a time; see `keylock.rs`.
    jobs: std::sync::Arc<keylock::KeyLocks>,
    /// The song the listener asked to play last (not a prefetch). Older requests still
    /// resolving give up, and an older song's download stops, once it changes.
    wanted_audio: std::sync::Arc<std::sync::Mutex<Option<String>>>,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct StreamResponse {
    url: String,
    path: String,
    /// `cache`, `fast`, `stream` (yt-dlp lookup), `pipe` (yt-dlp downloading as it plays)
    /// or `download` (full yt-dlp fallback).
    via: &'static str,
    resolve_ms: u64,
    /// The song's length in seconds when the lookup reported it.
    duration_sec: Option<f64>,
}

#[derive(serde::Serialize)]
struct ResolvedResponse {
    url: String,
    title: String,
    duration: f64,
    video_id: String,
    artist: Option<String>,
    album: Option<String>,
    art_url: Option<String>,
    /// Canonical cache path. Used only to protect the file currently playing from LRU
    /// eviction; the webview still reads media through the loopback id, never this path.
    path: String,
    resolve_ms: u64,
    artwork_ms: u64,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct CacheEvictionResponse {
    #[serde(flatten)]
    stats: media_cache::CacheStats,
    evicted_paths: Vec<String>,
}

#[cfg(test)]
mod response_tests {
    #[test]
    fn cache_eviction_reports_exact_deletions_without_changing_stats_fields() {
        let response = super::CacheEvictionResponse {
            stats: crate::media_cache::CacheStats { bytes: 100, files: 1, cap_bytes: 500 },
            evicted_paths: vec!["removed.m4a".into()],
        };
        let json = serde_json::to_value(response).unwrap();
        assert_eq!(json["capBytes"], 500);
        assert_eq!(json["files"], 1);
        assert_eq!(json["bytes"], 100);
        assert_eq!(json["evictedPaths"], serde_json::json!(["removed.m4a"]));
    }
}

/// An artist's logo (PNG bytes; empty when there is none) for the artist page.
#[tauri::command]
async fn artist_logo(app: tauri::AppHandle, artist_id: String, name: String) -> Result<tauri::ipc::Response, String> {
    let dir = app.path().app_cache_dir().map_err(|e| format!("no cache directory: {e}"))?;
    tauri::async_runtime::spawn_blocking(move || logos::logo(&dir, &artist_id, &name).map(|bytes| tauri::ipc::Response::new(bytes.unwrap_or_default())))
        .await.map_err(|_| "Logo task failed".to_string())?
}

/// Read only allowlisted, bounded artwork bytes for Material 3 palette sampling.
#[tauri::command]
async fn artwork_read(url: String) -> Result<tauri::ipc::Response, String> {
    tauri::async_runtime::spawn_blocking(move || {
        artwork::read_image(&url).map(tauri::ipc::Response::new)
    }).await.map_err(|_| "Artwork task failed".to_string())?
}

#[tauri::command]
async fn music_search(query: String, kind: music::SearchKind, continuation: Option<String>) -> Result<music::Page, String> {
    tauri::async_runtime::spawn_blocking(move || music::search(&query, kind, continuation.as_deref()))
        .await.map_err(|_| "Music task failed".to_string())?
}

#[tauri::command]
async fn music_collection(app: tauri::AppHandle, state: State<'_, account::AccountState>, id: String, kind: music::CollectionKind, continuation: Option<String>) -> Result<music::Page, String> {
    let signed_in = state.session().is_some();
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<account::AccountState>();
        let session = state.session();
        match music::collection(&id, kind, continuation.as_deref(), session.as_ref().map(|s| s.auth())) {
            Err(error) if signed_in && error == "Sign-in expired" && account::refresh(&app, &state) == Ok(true) => {
                let session = state.session();
                music::collection(&id, kind, continuation.as_deref(), session.as_ref().map(|s| s.auth()))
            }
            other => other,
        }
    }).await.map_err(|_| "Music task failed".to_string())?
}

/// The signed-in account's saved playlists or subscribed artists.
#[tauri::command]
async fn music_library(app: tauri::AppHandle, state: State<'_, account::AccountState>, kind: music::LibraryKind, continuation: Option<String>) -> Result<music::Page, String> {
    state.session().ok_or("Not connected")?;
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<account::AccountState>();
        let session = state.session().ok_or("Not connected")?;
        match music::library(kind, continuation.as_deref(), session.auth()) {
            // Renew through Google once, then retry with the fresh cookies.
            Err(error) if error == "Sign-in expired" && account::refresh(&app, &state) == Ok(true) => {
                let session = state.session().ok_or("Not connected")?;
                music::library(kind, continuation.as_deref(), session.auth())
            }
            other => other,
        }
    }).await.map_err(|_| "Music task failed".to_string())?
}

/// The YouTube Music home: the signed-in account's when connected, else anonymous.
#[tauri::command]
async fn music_home(app: tauri::AppHandle, state: State<'_, account::AccountState>, params: Option<String>, continuation: Option<String>) -> Result<music::Home, String> {
    let signed_in = state.session().is_some();
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<account::AccountState>();
        let session = state.session();
        match music::home(params.as_deref(), continuation.as_deref(), session.as_ref().map(|s| s.auth())) {
            Err(error) if signed_in && error == "Sign-in expired" && account::refresh(&app, &state) == Ok(true) => {
                let session = state.session();
                music::home(params.as_deref(), continuation.as_deref(), session.as_ref().map(|s| s.auth()))
            }
            other => other,
        }
    }).await.map_err(|_| "Music task failed".to_string())?
}

/// Discord "Listening to" status; `None` clears it.
#[tauri::command]
async fn discord_presence(app: tauri::AppHandle, app_id: String, presence: Option<integrations::Presence>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || app.state::<integrations::Discord>().update(&app_id, presence))
        .await.map_err(|_| "Discord task failed".to_string())?
}

#[tauri::command]
fn lastfm_status() -> integrations::LastfmStatus { integrations::lastfm_status() }

#[tauri::command]
async fn lastfm_set_keys(api_key: Option<String>, secret: Option<String>) -> Result<integrations::LastfmStatus, String> {
    tauri::async_runtime::spawn_blocking(move || integrations::lastfm_set_keys(api_key, secret)).await.map_err(|_| "Last.fm task failed".to_string())?
}

#[tauri::command]
async fn lastfm_begin() -> Result<(String, String), String> {
    tauri::async_runtime::spawn_blocking(integrations::lastfm_begin).await.map_err(|_| "Last.fm task failed".to_string())?
}

#[tauri::command]
async fn lastfm_finish(token: String) -> Result<integrations::LastfmStatus, String> {
    tauri::async_runtime::spawn_blocking(move || integrations::lastfm_finish(&token)).await.map_err(|_| "Last.fm task failed".to_string())?
}

#[tauri::command]
async fn lastfm_sign_out() -> Result<integrations::LastfmStatus, String> {
    tauri::async_runtime::spawn_blocking(integrations::lastfm_sign_out).await.map_err(|_| "Last.fm task failed".to_string())?
}

#[tauri::command]
async fn lastfm_track(scrobble: integrations::Scrobble) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || integrations::lastfm_track(scrobble)).await.map_err(|_| "Last.fm task failed".to_string())?
}

/// The system's sound output settings (the web view can't choose a device itself).
#[tauri::command]
fn open_sound_settings() -> Result<(), String> {
    #[cfg(target_os = "macos")]
    let result = std::process::Command::new("open").arg("x-apple.systempreferences:com.apple.Sound-Settings.extension").spawn();
    #[cfg(target_os = "windows")]
    let result = std::process::Command::new("cmd").args(["/C", "start", "", "ms-settings:sound"]).spawn();
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    let result: std::io::Result<std::process::Child> = Err(std::io::Error::other("not supported here"));
    result.map(|_| ()).map_err(|e| format!("Could not open sound settings ({e})"))
}

/// Songs to keep playing after the queue ends (Autoplay similar songs).
#[tauri::command]
async fn music_radio(state: State<'_, account::AccountState>, video_id: String) -> Result<Vec<music::Item>, String> {
    let session = state.session();
    tauri::async_runtime::spawn_blocking(move || music::radio(&video_id, session.as_ref().map(|s| s.auth())))
        .await.map_err(|_| "Music task failed".to_string())?
}

/// The music video for a track, if there is one worth showing (see `music::music_video`).
#[tauri::command]
async fn music_video_for(state: State<'_, account::AccountState>, video_id: String, title: String, artist: String) -> Result<Option<String>, String> {
    let session = state.session();
    tauri::async_runtime::spawn_blocking(move || {
        music::music_video(&video_id, &title, &artist, session.as_ref().map(|s| s.auth()))
    }).await.map_err(|_| "Music task failed".to_string())?
}

/// Synced lyrics for the song playing now, from the first chosen provider that has them.
#[tauri::command]
async fn lyrics_for(title: String, artist: String, album: Option<String>, duration_sec: u64, video_id: Option<String>,
    providers: Option<Vec<String>>) -> Result<Option<lyrics::Lyrics>, String> {
    if title.len() > 500 || artist.len() > 500 || album.as_ref().is_some_and(|a| a.len() > 500) {
        return Err("Invalid song details".into());
    }
    let providers = providers.unwrap_or_default();
    if providers.len() > 16 || providers.iter().any(|p| p.len() > 40) { return Err("Invalid lyrics sources".into()); }
    let video_id = video_id.filter(|id| id.len() == 11);
    let query = lyrics::Query { title, artist, album: album.filter(|a| !a.trim().is_empty()), duration_sec, video_id, providers };
    tauri::async_runtime::spawn_blocking(move || lyrics::lyrics_for(&query))
        .await.map_err(|_| "Lyrics task failed".to_string())
}

/// Save (or clear, with `null`) the listener's Musixmatch token in the OS credential store.
#[tauri::command]
async fn lyrics_token_set(token: Option<String>) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || {
        lyrics::set_user_token(token.as_deref().filter(|t| !t.trim().is_empty()))?;
        Ok(lyrics::has_user_token())
    }).await.map_err(|_| "Lyrics task failed".to_string())?
}

/// Whether a Musixmatch token is saved. The token itself never goes to the webview.
#[tauri::command]
async fn lyrics_token_status() -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(lyrics::has_user_token).await.map_err(|_| "Lyrics task failed".to_string())
}

/// A video-only stream for the player's muted video layer. Audio never comes from here.
#[tauri::command]
async fn video_stream(app: tauri::AppHandle, state: State<'_, AppState>, video_id: String) -> Result<String, String> {
    let cache_dir = state.cache_dir.clone();
    let media = state.media.clone();
    let streams = state.streams.clone();
    let jobs = state.jobs.clone();
    tauri::async_runtime::spawn_blocking(move || -> Result<String, String> {
        let key = format!("video:{video_id}");
        let job = jobs.get(&key);
        let _job = job.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        if let Some(path) = stream::cached_video(&cache_dir, &video_id) {
            return Ok(media.url_for(&media.register(path)));
        }
        {
            let mut active = streams.lock().map_err(|_| "Stream state unavailable")?;
            active.retain(|_, g| !g.failed() && !g.complete());
            if let Some(growing) = active.get(&key).cloned() {
                return Ok(media.url_for(&media.register_growing(growing)));
            }
        }
        let data_dir = app.path().app_data_dir().map_err(|e| format!("no app data directory: {e}"))?;
        let started = std::time::Instant::now();
        let (tx, rx) = std::sync::mpsc::channel::<(&'static str, Result<(stream::StreamInfo, u32), String>)>();
        if let Some(bin) = bootstrap::locate(&data_dir) {
            let (tx, cache_dir, video_id) = (tx.clone(), cache_dir.clone(), video_id.clone());
            // yt-dlp's choice is the best the platform plays well; treat it as full height.
            std::thread::spawn(move || { let _ = tx.send(("yt-dlp", sidecar::video_stream_info(&bin, &video_id, &cache_dir).map(|i| (i, 1080)))); });
        }
        {
            let (tx, app, video_id) = (tx.clone(), app.clone(), video_id.clone());
            std::thread::spawn(move || {
                let found = app.state::<fast_resolver::FastResolver>().resolve_video(&app, &video_id, std::time::Duration::from_secs(8));
                let _ = tx.send(("fast", found));
            });
        }
        drop(tx);
        // First HD answer wins. A sub-1080p answer is kept, but yt-dlp gets a few more
        // seconds to offer something sharper: a quick picture beats a sharper one much later.
        let deadline = started + std::time::Duration::from_secs(45);
        let mut best: Option<(stream::StreamInfo, u32, &'static str)> = None;
        let mut last_error = String::from("no video stream found");
        loop {
            let wait = match &best {
                Some(_) => std::time::Duration::from_secs(4).min(deadline.saturating_duration_since(std::time::Instant::now())),
                None => deadline.saturating_duration_since(std::time::Instant::now()),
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
        let growing = stream::start_video(&info, &cache_dir, &video_id)?;
        if let Ok(mut active) = streams.lock() { active.insert(key, growing.clone()); }
        eprintln!("[video] {video_id} streaming {height}p via {via} after {}ms", started.elapsed().as_millis());
        Ok(media.url_for(&media.register_growing(growing)))
    }).await.map_err(|e| format!("video task failed: {e}"))?
}

/// An artist page. Uses the session when present so personalized fields match the account.
#[tauri::command]
async fn music_artist(state: State<'_, account::AccountState>, id: String) -> Result<music::Artist, String> {
    let session = state.session();
    tauri::async_runtime::spawn_blocking(move || music::artist(&id, session.as_ref().map(|s| s.auth())))
        .await.map_err(|_| "Music task failed".to_string())?
}

/// Runs a signed-in account action on a worker thread. A session that expired is renewed
/// through Google once, then the action is retried with the fresh cookies.
async fn signed_in<T, F>(app: tauri::AppHandle, work: F) -> Result<T, String>
where T: Send + 'static, F: for<'a> Fn(music::Auth<'a>) -> Result<T, String> + Send + 'static {
    app.state::<account::AccountState>().session().ok_or("Not connected")?;
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<account::AccountState>();
        let session = state.session().ok_or("Not connected")?;
        match work(session.auth()) {
            Err(error) if error == "Sign-in expired" && account::refresh(&app, &state) == Ok(true) => {
                let session = state.session().ok_or("Not connected")?;
                work(session.auth())
            }
            other => other,
        }
    }).await.map_err(|_| "Music task failed".to_string())?
}

/// Like, dislike, or clear the rating on a song.
#[tauri::command]
async fn music_rate(app: tauri::AppHandle, video_id: String, rating: music_actions::Rating) -> Result<(), String> {
    signed_in(app, move |auth| music_actions::rate(&video_id, rating, auth)).await
}

/// Save a playlist to the library, or remove it.
#[tauri::command]
async fn playlist_save(app: tauri::AppHandle, id: String, saved: bool) -> Result<(), String> {
    let rating = if saved { music_actions::Rating::Like } else { music_actions::Rating::None };
    signed_in(app, move |auth| music_actions::rate_playlist(&id, rating, auth)).await
}

/// The account's rating of a song.
#[tauri::command]
async fn music_rating(app: tauri::AppHandle, video_id: String) -> Result<music_actions::Rating, String> {
    signed_in(app, move |auth| music_actions::rating(&video_id, auth)).await
}

/// Follow or unfollow an artist.
#[tauri::command]
async fn music_follow(app: tauri::AppHandle, channel_id: String, follow: bool) -> Result<(), String> {
    signed_in(app, move |auth| music_actions::subscribe(&channel_id, follow, auth)).await
}

#[tauri::command]
async fn playlist_create(app: tauri::AppHandle, title: String, description: String, privacy: music_actions::Privacy,
    video_ids: Vec<String>) -> Result<String, String> {
    signed_in(app, move |auth| music_actions::create_playlist(&title, &description, privacy, &video_ids, auth)).await
}

#[tauri::command]
async fn playlist_edit(app: tauri::AppHandle, id: String, edit: music_actions::PlaylistEdit) -> Result<(), String> {
    signed_in(app, move |auth| music_actions::edit_playlist(&id, &edit, auth)).await
}

#[tauri::command]
async fn playlist_add(app: tauri::AppHandle, id: String, video_ids: Vec<String>) -> Result<usize, String> {
    signed_in(app, move |auth| music_actions::add_to_playlist(&id, &video_ids, auth)).await
}

#[tauri::command]
async fn playlist_remove(app: tauri::AppHandle, id: String, video_id: String, set_video_id: String) -> Result<(), String> {
    signed_in(app, move |auth| music_actions::remove_from_playlist(&id, &video_id, &set_video_id, auth)).await
}

#[tauri::command]
async fn playlist_delete(app: tauri::AppHandle, id: String) -> Result<(), String> {
    signed_in(app, move |auth| music_actions::delete_playlist(&id, auth)).await
}

/// Display name and avatar URL only. Never carries cookies or other session material.
#[tauri::command]
async fn account_profile(app: tauri::AppHandle, state: State<'_, account::AccountState>) -> Result<music::Profile, String> {
    state.session().ok_or("Not connected")?;
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<account::AccountState>();
        let session = state.session().ok_or("Not connected")?;
        match music::profile(session.auth()) {
            Err(error) if error == "Sign-in expired" && account::refresh(&app, &state) == Ok(true) => {
                let session = state.session().ok_or("Not connected")?;
                music::profile(session.auth())
            }
            other => other,
        }
    }).await.map_err(|_| "Account task failed".to_string())?
}

/// Sanitized account status. Never carries cookies or other session material.
#[tauri::command]
fn account_status(state: State<'_, account::AccountState>) -> account::Status {
    state.status()
}

/// Opens Google's sign-in in its own window and waits (up to 5 minutes) for a session.
#[tauri::command]
async fn account_sign_in(app: tauri::AppHandle) -> Result<account::Status, String> {
    tauri::async_runtime::spawn_blocking(move || account::sign_in(&app, &app.state::<account::AccountState>()))
        .await.map_err(|_| "Account task failed".to_string())?
}

#[tauri::command]
fn account_cancel_sign_in(app: tauri::AppHandle, state: State<'_, account::AccountState>) {
    account::cancel(&app, &state);
}

#[tauri::command]
async fn account_sign_out(app: tauri::AppHandle) -> Result<account::Status, String> {
    tauri::async_runtime::spawn_blocking(move || account::sign_out(&app, &app.state::<account::AccountState>()))
        .await.map_err(|_| "Account task failed".to_string())?
}

/// Resolve a path the user just picked in a native dialog to a loopback URL.
#[tauri::command]
fn register_local_file(state: State<'_, AppState>, path: String) -> Result<String, String> {
    let canonical = canonicalize_local_file(path)?;
    let id = state.media.register(PathBuf::from(canonical));
    Ok(state.media.url_for(&id))
}

/// Canonicalize a local audio path without registering it for playback.
///
/// The library hashes this exact value to derive a deterministic `local:<sha256>` id.
/// Keeping canonicalization in Rust means the id does not depend on how the dialog
/// spelled the path (symlinks, `..`, case-preserving aliases).
#[tauri::command]
fn canonicalize_local_file(path: String) -> Result<String, String> {
    let path = PathBuf::from(path);
    if !path.is_file() {
        return Err("not a file".into());
    }
    let canonical = path.canonicalize().map_err(|e| format!("cannot resolve path: {e}"))?;
    if !sidecar::is_supported_audio(&canonical) {
        return Err("unsupported audio format".into());
    }
    Ok(canonical.to_string_lossy().into_owned())
}

/// Read the library document. `None` means "first launch" rather than an error.
#[tauri::command]
fn library_read(app: tauri::AppHandle, path: String) -> Result<Option<String>, String> {
    let path = validate_library_path(&app, &path)?;
    if path.exists() {
        let size = fs::metadata(&path).map_err(|e| format!("library metadata: {e}"))?.len();
        if size > MAX_LIBRARY_BYTES {
            return Err("library file is unexpectedly large".into());
        }
    }
    match fs::read_to_string(&path) {
        Ok(text) => Ok(Some(text)),
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(None),
        Err(error) => Err(format!("cannot read library: {error}")),
    }
}

/// Atomically replace the library document. The old document survives every failure.
#[tauri::command]
fn library_write(app: tauri::AppHandle, path: String, contents: String) -> Result<(), String> {
    let path = validate_library_path(&app, &path)?;
    if contents.len() as u64 > MAX_LIBRARY_BYTES {
        return Err("library document is too large".into());
    }
    library_fs::atomic_write(&path, contents.as_bytes())
        .map_err(|e| format!("cannot write library: {e}"))
}

/// Preserve an unsupported document before the app falls back to defaults.
#[tauri::command]
fn library_backup(app: tauri::AppHandle, path: String) -> Result<(), String> {
    let path = validate_library_path(&app, &path)?;
    if !path.exists() {
        return Ok(());
    }
    let backup = path.with_file_name("library.json.bak");
    fs::copy(&path, &backup).map_err(|e| format!("cannot back up library: {e}"))?;
    Ok(())
}

/// Only `library.json` directly inside the app data directory is addressable.
///
/// The path arrives from the frontend (which got it from Tauri's path API), so it is
/// untrusted input even though it is usually correct. Refusing symlinks keeps a local
/// attacker from turning the library reader into an arbitrary-file reader.
fn validate_library_path(app: &tauri::AppHandle, raw: &str) -> Result<PathBuf, String> {
    let data_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("no app data directory: {e}"))?;
    fs::create_dir_all(&data_dir).map_err(|e| format!("cannot create app data directory: {e}"))?;

    let requested = PathBuf::from(raw);
    if requested.file_name().and_then(|name| name.to_str()) != Some("library.json") {
        return Err("only library.json may be accessed".into());
    }

    let parent = requested.parent().ok_or("library path has no parent")?;
    let canonical_data = data_dir
        .canonicalize()
        .map_err(|e| format!("cannot resolve app data directory: {e}"))?;
    let canonical_parent = parent
        .canonicalize()
        .map_err(|e| format!("library directory unavailable: {e}"))?;
    if canonical_parent != canonical_data {
        return Err("library path must be inside the app data directory".into());
    }

    let path = canonical_data.join("library.json");
    if let Ok(metadata) = fs::symlink_metadata(&path) {
        if metadata.file_type().is_symlink() {
            return Err("library.json must not be a symlink".into());
        }
    }
    Ok(path)
}

/// Launch-time bootstrap: install or update yt-dlp, verifying every downloaded byte.
/// Progress is streamed to the frontend on `toolchain://status`.
#[tauri::command]
async fn toolchain_ensure(app: tauri::AppHandle, force: bool) -> Result<ToolchainStatus, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let data_dir = app
            .path()
            .app_data_dir()
            .map_err(|e| format!("no app data directory: {e}"))?;
        let handle = app.clone();
        Ok(bootstrap::ensure(&data_dir, force, &move |status| {
            let _ = handle.emit("toolchain://status", status.clone());
        }))
    })
    .await
    .map_err(|e| format!("toolchain task failed: {e}"))?
}

/// Cheap synchronous view of what is available right now.
#[tauri::command]
fn toolchain_status(app: tauri::AppHandle) -> ToolchainStatus {
    let data_dir = match app.path().app_data_dir() {
        Ok(dir) => dir,
        Err(_) => {
            return ToolchainStatus {
                phase: "error".into(),
                version: None,
                path: None,
                detail: Some("no app data directory".into()),
                received: 0,
                total: 0,
            }
        }
    };

    match bootstrap::locate(&data_dir) {
        Some(path) => {
            let version = bootstrap::probe_version(&path);
            ToolchainStatus {
                phase: if version.is_some() { "ready".into() } else { "error".into() },
                version,
                path: Some(path.to_string_lossy().into_owned()),
                detail: None,
                received: 0,
                total: 0,
            }
        }
        None => ToolchainStatus {
            phase: "checking".into(),
            version: None,
            path: None,
            detail: Some("yt-dlp not installed yet".into()),
            received: 0,
            total: 0,
        },
    }
}

/// Download (or reuse) a YouTube track into the cache and hand back a local URL.
///
/// Cache-then-play, deliberately: it gives the analyser real same-origin bytes, makes
/// seeking native, survives stream URL expiry, and doubles as the offline demo backup.
#[tauri::command]
async fn resolve_track(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    url: String,
    include_artwork: Option<bool>,
) -> Result<ResolvedResponse, String> {
    let cache_dir = state.cache_dir.clone();
    let media = state.media.clone();
    let jobs = state.jobs.clone();

    tauri::async_runtime::spawn_blocking(move || -> Result<ResolvedResponse, String> {
        let job = jobs.get(&format!("audio:{}", keylock::video_id_of(&url).unwrap_or_else(|| url.clone())));
        let _job = job.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        let data_dir = app
            .path()
            .app_data_dir()
            .map_err(|e| format!("no app data directory: {e}"))?;
        let bin = bootstrap::locate(&data_dir).ok_or("yt-dlp is not installed yet")?;
        let started = std::time::Instant::now();
        let mut resolved = sidecar::resolve_audio(&bin, &url, &cache_dir)?;
        let resolve_ms = started.elapsed().as_millis() as u64;
        // Artwork metadata is optional; its failure must never fail audio resolution.
        // Browse playback already has metadata/artwork and does not consume this
        // command's artwork response. Do not block sound on an unused network lookup.
        let started = std::time::Instant::now();
        resolved.art_url = artwork::enrich_cover(resolved.art_url, include_artwork.unwrap_or(true),
            || artwork::music_cover(&resolved.video_id));
        let artwork_ms = started.elapsed().as_millis() as u64;
        eprintln!("[resolve] media={resolve_ms}ms artwork={artwork_ms}ms");
        let id = media.register(PathBuf::from(&resolved.path));
        Ok(ResolvedResponse {
            url: media.url_for(&id),
            title: resolved.title,
            duration: resolved.duration,
            video_id: resolved.video_id,
            artist: resolved.artist,
            album: resolved.album,
            art_url: resolved.art_url,
            path: resolved.path,
            resolve_ms,
            artwork_ms,
        })
    })
    .await
    .map_err(|e| format!("resolver task failed: {e}"))?
}

/// Play-by-id for browse/queue playback: a finished cache file, else a progressive
/// stream that starts after its first chunk, else the full yt-dlp download.
#[tauri::command]
async fn stream_track(app: tauri::AppHandle, state: State<'_, AppState>, video_id: String, prefetch: Option<bool>)
    -> Result<StreamResponse, String> {
    // A prefetch never falls back to a full download: that ties up the song's job lock for
    // minutes, and the listener may never reach the song anyway.
    let prefetch = prefetch.unwrap_or(false);
    let cache_dir = state.cache_dir.clone();
    let media = state.media.clone();
    let streams = state.streams.clone();
    let jobs = state.jobs.clone();
    let wanted = state.wanted_audio.clone();
    if !prefetch {
        // A new song to play: the one asked for before it is no longer wanted. Stop its
        // download if it has one (the listener skipped past it); a lookup for it still
        // running gives up at its next check below.
        let previous = wanted.lock().ok().and_then(|mut w| w.replace(video_id.clone()));
        if let Some(previous) = previous.filter(|p| *p != video_id) {
            if let Ok(mut active) = streams.lock() {
                if let Some(growing) = active.get(&previous).filter(|g| !g.complete()).cloned() {
                    eprintln!("[stream] {previous} skipped, download stopped");
                    growing.cancel();
                    active.remove(&previous);
                }
            }
        }
    }
    tauri::async_runtime::spawn_blocking(move || -> Result<StreamResponse, String> {
        let started = std::time::Instant::now();
        let superseded = || !prefetch && wanted.lock().map(|w| w.as_deref() != Some(video_id.as_str())).unwrap_or(false);
        // A second request for this song waits here, then reuses the first one's result.
        let job = jobs.get(&format!("audio:{video_id}"));
        let _job = job.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        if superseded() { return Err("Superseded".into()); }
        let done = |url: String, path: &std::path::Path, via, duration_sec: Option<f64>| Ok(StreamResponse {
            url, path: path.to_string_lossy().into_owned(), via, resolve_ms: started.elapsed().as_millis() as u64,
            duration_sec,
        });
        if let Some(path) = stream::cached_file(&cache_dir, &video_id) {
            let id = media.register(path.clone());
            return done(media.url_for(&id), &path, "cache", None);
        }
        {
            let mut active = streams.lock().map_err(|_| "Stream state unavailable")?;
            active.retain(|_, g| !g.failed() && !g.complete());
            if let Some(growing) = active.get(&video_id).cloned() {
                let id = media.register_growing(growing.clone());
                return done(media.url_for(&id), &growing.path, "stream", growing.duration());
            }
        }
        let data_dir = app.path().app_data_dir().map_err(|e| format!("no app data directory: {e}"))?;
        let bin = bootstrap::locate(&data_dir).ok_or("yt-dlp is not installed yet")?;
        // Both lookups start at once and the first usable answer wins. The fast path used
        // to get its full timeout before yt-dlp's answer was even looked at, which cost
        // every song several seconds wherever the fast path does not work.
        let (tx, rx) = std::sync::mpsc::channel::<(&'static str, Result<stream::StreamInfo, String>)>();
        {
            let (tx, bin, cache_dir, video_id) = (tx.clone(), bin.clone(), cache_dir.clone(), video_id.clone());
            std::thread::spawn(move || { let _ = tx.send(("stream", sidecar::stream_info(&bin, &video_id, &cache_dir))); });
        }
        {
            let (tx, app, video_id) = (tx.clone(), app.clone(), video_id.clone());
            std::thread::spawn(move || {
                let found = app.state::<fast_resolver::FastResolver>().resolve(&app, &video_id, std::time::Duration::from_secs(8));
                let _ = tx.send(("fast", found));
            });
        }
        drop(tx);
        let deadline = started + std::time::Duration::from_secs(45);
        let mut streamed: Result<(std::sync::Arc<stream::Growing>, &'static str), String> = Err("no stream found".into());
        // yt-dlp's answer, kept for the piped fallback if our own download is refused.
        let mut ytdlp_info: Option<stream::StreamInfo> = None;
        // Wait in short slices so a skip while this is still looking things up ends it.
        let mut answers = 0;
        while answers < 2 && std::time::Instant::now() < deadline {
            let (via, found) = match rx.recv_timeout(std::time::Duration::from_millis(200)) {
                Ok(answer) => answer,
                Err(std::sync::mpsc::RecvTimeoutError::Timeout) => {
                    if superseded() { eprintln!("[stream] {video_id} skipped while loading"); return Err("Superseded".into()); }
                    continue;
                }
                Err(std::sync::mpsc::RecvTimeoutError::Disconnected) => break,
            };
            answers += 1;
            if superseded() { eprintln!("[stream] {video_id} skipped while loading"); return Err("Superseded".into()); }
            if via == "stream" { if let Ok(info) = &found { ytdlp_info = Some(info.clone()); } }
            let started_stream = found.and_then(|info| {
                let growing = stream::start(&info, &cache_dir, &video_id)?;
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
                if let Ok(mut active) = streams.lock() { active.insert(video_id.clone(), growing.clone()); }
                let id = media.register_growing(growing.clone());
                eprintln!("[stream] {video_id} via {via}, playable after {}ms", started.elapsed().as_millis());
                done(media.url_for(&id), &growing.path, via, growing.duration())
            }
            Err(error) => {
                // googlevideo refused our range requests; yt-dlp's own downloader usually
                // still gets through. Stream its output so the song starts after one chunk.
                if superseded() { return Err("Superseded".into()); }
                let piped = match &ytdlp_info {
                    Some(info) => stream::start_piped(&bin, info, &cache_dir, &video_id).map(|growing| {
                        growing.set_duration(info.duration);
                        growing
                    }),
                    None => Err("no yt-dlp stream info".into()),
                };
                match piped {
                    Ok(growing) => {
                        if let Ok(mut active) = streams.lock() { active.insert(video_id.clone(), growing.clone()); }
                        let id = media.register_growing(growing.clone());
                        eprintln!("[stream] {video_id} via yt-dlp pipe, playable after {}ms", started.elapsed().as_millis());
                        return done(media.url_for(&id), &growing.path, "pipe", growing.duration());
                    }
                    Err(piped_error) => eprintln!("[stream] {video_id} yt-dlp pipe failed: {piped_error}"),
                }
                if prefetch {
                    eprintln!("[stream] {video_id} prefetch gave up: {error}");
                    return Err("Stream unavailable".into());
                }
                if superseded() { return Err("Superseded".into()); }
                eprintln!("[stream] {video_id} falling back to full download: {error}");
                let url = format!("https://www.youtube.com/watch?v={video_id}");
                let resolved = sidecar::resolve_audio(&bin, &url, &cache_dir)?;
                let path = PathBuf::from(&resolved.path);
                let id = media.register(path.clone());
                done(media.url_for(&id), &path, "download", Some(resolved.duration).filter(|d| *d > 0.0))
            }
        }
    }).await.map_err(|e| format!("resolver task failed: {e}"))?
}

#[tauri::command]
fn resolver_health(app: tauri::AppHandle) -> Result<String, String> {
    let data_dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let bin = bootstrap::locate(&data_dir).ok_or("yt-dlp is not installed")?;
    bootstrap::probe_version(&bin).ok_or_else(|| "yt-dlp found but not runnable".to_string())
}

/// Current managed-cache usage. The cap is supplied by the frontend so the policy has
/// one obvious home (`core/platform/cache.ts`).
#[tauri::command]
async fn cache_stats(
    state: State<'_, AppState>,
    cap_bytes: u64,
) -> Result<media_cache::CacheStats, String> {
    let dir = state.cache_dir.clone();
    drop(state);
    tauri::async_runtime::spawn_blocking(move || media_cache::stats(&dir, cap_bytes))
        .await
        .map_err(|e| format!("cache task failed: {e}"))
}

/// Evict oldest cached media until under `cap_bytes`, then forget their media-server
/// ids so a stale URL 404s instead of serving a deleted file.
#[tauri::command]
async fn cache_evict(
    state: State<'_, AppState>,
    cap_bytes: u64,
    keep_paths: Vec<String>,
) -> Result<CacheEvictionResponse, String> {
    let dir = state.cache_dir.clone();
    let media = state.media.clone();
    drop(state);

    tauri::async_runtime::spawn_blocking(move || {
        let mut evicted: Vec<PathBuf> = Vec::new();
        let stats = media_cache::evict(&dir, cap_bytes, &keep_paths, |path| {
            evicted.push(path.to_path_buf());
        });
        media.forget_paths(&evicted);
        CacheEvictionResponse { stats,
            evicted_paths: evicted.into_iter().map(|p| p.to_string_lossy().into_owned()).collect() }
    })
    .await
    .map_err(|e| format!("cache task failed: {e}"))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(account::AccountState::default())
        .manage(fast_resolver::FastResolver::default())
        .manage(integrations::Discord::default())
        .on_window_event(|window, event| {
            // Hidden helper windows must not keep the app alive after the main window closes.
            if window.label() == "main" && matches!(event, tauri::WindowEvent::Destroyed) {
                for label in [account::SIGN_IN_WINDOW, fast_resolver::WINDOW] {
                    if let Some(helper) = window.app_handle().get_webview_window(label) {
                        let _ = helper.destroy();
                    }
                }
            }
        })
        .setup(|app| {
            let media = MediaServer::start()?;
            eprintln!("[media] serving on 127.0.0.1:{}", media.port());
            let cache_dir = app.path().app_cache_dir()?.join("media");
            std::fs::create_dir_all(&cache_dir)?;
            // Use the same spelling as resolved media paths (including Windows'
            // extended path prefix), so exact eviction invalidation matches them.
            let cache_dir = cache_dir.canonicalize()?;
            app.manage(AppState { media, cache_dir, streams: Default::default(), jobs: Default::default(), wanted_audio: Default::default() });

            // Bring back a saved YouTube session without blocking startup.
            let handle = app.handle().clone();
            std::thread::spawn(move || account::restore(&handle, &handle.state::<account::AccountState>()));

            // Start BotGuard in the background so the first track can use the fast path.
            let handle = app.handle().clone();
            std::thread::spawn(move || {
                std::thread::sleep(std::time::Duration::from_secs(2));
                handle.state::<fast_resolver::FastResolver>().warm(&handle);
            });

            // Install/repair the toolchain at launch, independent of the webview.
            // The UI subscribes to the same event and also receives the final status
            // from its own `toolchain_ensure` call, so a late subscriber loses nothing.
            let handle = app.handle().clone();
            std::thread::spawn(move || {
                let Ok(data_dir) = handle.path().app_data_dir() else {
                    eprintln!("[toolchain] no app data directory");
                    return;
                };
                let emitter = handle.clone();
                let status = bootstrap::ensure(&data_dir, false, &move |s| {
                    let _ = emitter.emit("toolchain://status", s.clone());
                });
                let _ = handle.emit("toolchain://status", status);
            });

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            music_search,
            music_collection,
            music_library,
            music_artist,
            music_home,
            music_video_for,
            music_radio,
            artist_logo,
            discord_presence,
            lastfm_status,
            lastfm_set_keys,
            lastfm_begin,
            lastfm_finish,
            lastfm_sign_out,
            lastfm_track,
            open_sound_settings,
            music_rate,
            music_rating,
            music_follow,
            playlist_create,
            playlist_edit,
            playlist_add,
            playlist_remove,
            playlist_delete,
            playlist_save,
            lyrics_for,
            lyrics_token_set,
            lyrics_token_status,
            video_stream,
            account_profile,
            account_status,
            account_sign_in,
            account_cancel_sign_in,
            account_sign_out,
            artwork_read,
            register_local_file,
            canonicalize_local_file,
            library_read,
            library_write,
            library_backup,
            toolchain_ensure,
            toolchain_status,
            resolve_track,
            stream_track,
            resolver_health,
            cache_stats,
            cache_evict
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

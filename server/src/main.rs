//! Malice's web server. The browser gets the same app as the desktop window; everything
//! the desktop app does in Rust happens here instead, behind `POST /api/<command>` with
//! the same names and arguments as the desktop app's commands.
//!
//! Sign-in is Google's device-code flow (google.com/device). The server only relays it:
//! the tokens live in the listener's browser and come back with each request as
//! `X-Malice-Token`, so nothing about an account is ever stored here.
//!
//! Settings come from the environment:
//!   MALICE_ADDR                 where to listen (default 127.0.0.1:8787)
//!   MALICE_WEB_DIR              the built app (default ./dist)
//!   MALICE_DATA_DIR             yt-dlp, the media cache and logos (default ./malice-data)
//!   MALICE_GOOGLE_CLIENT_ID     an OAuth client of type "TVs and Limited Input devices",
//!   MALICE_GOOGLE_CLIENT_SECRET for sign-in (without them the app works signed out)

#![allow(dead_code)]

#[path = "../../src-tauri/src/artwork.rs"] mod artwork;
#[path = "../../src-tauri/src/bootstrap.rs"] mod bootstrap;
#[path = "../../src-tauri/src/keylock.rs"] mod keylock;
#[path = "../../src-tauri/src/logos.rs"] mod logos;
#[path = "../../src-tauri/src/lyrics.rs"] mod lyrics;
#[path = "../../src-tauri/src/media_cache.rs"] mod media_cache;
#[path = "../../src-tauri/src/media_server.rs"] mod media_server;
#[path = "../../src-tauri/src/music.rs"] mod music;
#[path = "../../src-tauri/src/music_actions.rs"] mod music_actions;
#[path = "../../src-tauri/src/playback.rs"] mod playback;
#[path = "../../src-tauri/src/sidecar.rs"] mod sidecar;
#[path = "../../src-tauri/src/stream.rs"] mod stream;
mod google;

use std::io::Read;
use std::path::{Component, Path, PathBuf};
use std::sync::Arc;

use serde::Deserialize;
use serde_json::{json, Value};
use tiny_http::{Header, Method, Request, Response, Server, StatusCode};

/// Commands take small JSON bodies; the largest is a playlist edit.
const MAX_BODY: u64 = 1024 * 1024;

struct App {
    web_dir: PathBuf,
    data_dir: PathBuf,
    playback: playback::Playback,
    google: Option<google::Client>,
}

fn main() {
    let addr = std::env::var("MALICE_ADDR").unwrap_or_else(|_| "127.0.0.1:8787".into());
    let web_dir = PathBuf::from(std::env::var("MALICE_WEB_DIR").unwrap_or_else(|_| "dist".into()));
    let data_dir = PathBuf::from(std::env::var("MALICE_DATA_DIR").unwrap_or_else(|_| "malice-data".into()));
    let cache_dir = data_dir.join("cache").join("media");
    std::fs::create_dir_all(&cache_dir).expect("cannot create the media cache");
    let (data_dir, cache_dir) = (data_dir.canonicalize().expect("data dir"), cache_dir.canonicalize().expect("cache dir"));
    if !web_dir.join("index.html").is_file() {
        eprintln!("[web] no app at {} — run `npm run build:web` first (or set MALICE_WEB_DIR)", web_dir.display());
    }
    let google = google::Client::from_env();
    if google.is_none() {
        eprintln!("[sign-in] off: set MALICE_GOOGLE_CLIENT_ID and MALICE_GOOGLE_CLIENT_SECRET to turn it on");
    }
    let media = media_server::MediaServer::embedded("").expect("media server");
    let app = Arc::new(App { web_dir, playback: playback::Playback::new(media, cache_dir), data_dir, google });

    // Install or update yt-dlp in the background, as the desktop app does at launch.
    {
        let data_dir = app.data_dir.clone();
        std::thread::spawn(move || {
            let status = bootstrap::ensure(&data_dir, false, &|_| {});
            eprintln!("[toolchain] {} {}", status.phase, status.version.unwrap_or_default());
        });
    }

    let server = Server::http(&addr).unwrap_or_else(|e| panic!("cannot listen on {addr}: {e}"));
    eprintln!("[web] Malice is at http://{addr}");
    for request in server.incoming_requests() {
        // One thread per request: a media read can wait on a song that is still downloading.
        let app = app.clone();
        std::thread::spawn(move || handle(&app, request));
    }
}

fn handle(app: &App, request: Request) {
    let path = request.url().split('?').next().unwrap_or("").to_owned();
    if path.starts_with("/m/") {
        if let Err(error) = app.playback.media.handle(request) { eprintln!("[media] {error}"); }
        return;
    }
    if let Some(command) = path.strip_prefix("/api/") {
        let command = command.to_owned();
        api(app, request, &command);
        return;
    }
    if request.method() != &Method::Get && request.method() != &Method::Head {
        let _ = request.respond(Response::empty(405));
        return;
    }
    serve_file(app, request, &path);
}

/// The built app. Unknown paths get `index.html`, so a reload on any page still works.
fn serve_file(app: &App, request: Request, path: &str) {
    let relative = Path::new(path.trim_start_matches('/'));
    // Only plain names: no `..`, no absolute parts, nothing that leaves the web folder.
    let safe = relative.components().all(|c| matches!(c, Component::Normal(_)));
    let candidate = if safe && !path.ends_with('/') { app.web_dir.join(relative) } else { app.web_dir.join("index.html") };
    let file = if candidate.is_file() { candidate } else { app.web_dir.join("index.html") };
    let Ok(bytes) = std::fs::read(&file) else {
        let _ = request.respond(Response::from_string("Malice's web app is not built yet. Run `npm run build:web`.").with_status_code(404));
        return;
    };
    let kind = match file.extension().and_then(|e| e.to_str()).unwrap_or("") {
        "html" => "text/html; charset=utf-8",
        "js" | "mjs" => "text/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "ico" => "image/x-icon",
        "json" | "webmanifest" => "application/json",
        "woff2" => "font/woff2",
        "woff" => "font/woff",
        "ttf" => "font/ttf",
        "wasm" => "application/wasm",
        _ => "application/octet-stream",
    };
    // Built assets have hashed names and never change; index.html must always be fresh.
    let cache = if file.ends_with("index.html") { "no-cache" } else { "public, max-age=31536000, immutable" };
    let response = Response::from_data(bytes)
        .with_header(header("Content-Type", kind))
        .with_header(header("Cache-Control", cache))
        .with_header(header("X-Content-Type-Options", "nosniff"));
    let _ = request.respond(response);
}

enum Reply {
    Json(Value),
    Bytes(Vec<u8>),
}

fn api(app: &App, mut request: Request, command: &str) {
    if request.method() != &Method::Post {
        let _ = request.respond(Response::empty(405));
        return;
    }
    let mut body = String::new();
    let read = request.as_reader().take(MAX_BODY + 1).read_to_string(&mut body);
    if read.is_err() || body.len() as u64 > MAX_BODY {
        respond_error(request, 413, "Request too large");
        return;
    }
    let args: Value = if body.trim().is_empty() { json!({}) } else {
        match serde_json::from_str(&body) { Ok(value) => value, Err(_) => { respond_error(request, 400, "Invalid request"); return; } }
    };
    let token = bearer(&request);
    let listener = header_value(&request, "X-Malice-Listener").filter(|l| l.len() <= 64).unwrap_or_default();
    let auth = token.as_deref().map(music::Auth::Bearer);
    let result = run(app, command, args, auth, &listener);
    match result {
        Ok(Reply::Json(value)) => {
            let response = Response::from_string(value.to_string())
                .with_header(header("Content-Type", "application/json"))
                .with_header(header("Cache-Control", "no-store"));
            let _ = request.respond(response);
        }
        Ok(Reply::Bytes(bytes)) => {
            let response = Response::from_data(bytes)
                .with_header(header("Content-Type", "application/octet-stream"))
                .with_header(header("Cache-Control", "no-store"));
            let _ = request.respond(response);
        }
        Err(error) => {
            // The browser refreshes its token and tries again once on 401.
            let status = match error.as_str() {
                "Sign-in expired" => 401,
                "Not connected" => 403,
                "Unknown command" => 404,
                _ => 500,
            };
            respond_error(request, status, &error);
        }
    }
}

fn respond_error(request: Request, status: u16, message: &str) {
    let response = Response::from_string(json!({ "error": message }).to_string())
        .with_status_code(StatusCode(status))
        .with_header(header("Content-Type", "application/json"))
        .with_header(header("Cache-Control", "no-store"));
    let _ = request.respond(response);
}

fn header(name: &str, value: &str) -> Header {
    Header::from_bytes(name.as_bytes(), value.as_bytes()).expect("static header")
}

fn header_value(request: &Request, name: &'static str) -> Option<String> {
    request.headers().iter().find(|h| h.field.equiv(name)).map(|h| h.value.as_str().to_owned())
}

/// The listener's Google access token. Only its shape is checked here; Google checks the rest.
/// It comes in `X-Malice-Token`, leaving `Authorization` to any login in front of the server.
fn bearer(request: &Request) -> Option<String> {
    let value = header_value(request, "X-Malice-Token")?;
    let token = value.trim();
    let ok = !token.is_empty() && token.len() <= 4096 && token.bytes().all(|b| b.is_ascii_graphic());
    ok.then(|| token.to_owned())
}

fn args<T: for<'de> Deserialize<'de>>(value: Value) -> Result<T, String> {
    serde_json::from_value(value).map_err(|_| "Invalid request".to_string())
}

fn json_of<T: serde::Serialize>(value: T) -> Result<Reply, String> {
    serde_json::to_value(value).map(Reply::Json).map_err(|_| "Response unavailable".to_string())
}

fn signed_in<'a>(auth: Option<music::Auth<'a>>) -> Result<music::Auth<'a>, String> {
    auth.ok_or_else(|| "Not connected".to_string())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Page<K> { kind: K, continuation: Option<String> }

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Id { id: String }

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct VideoId { video_id: String }

fn run(app: &App, command: &str, value: Value, auth: Option<music::Auth<'_>>, listener: &str) -> Result<Reply, String> {
    match command {
        // Sign-in (Google's device-code flow). The server never keeps the tokens.
        "health" => json_of(json!({ "signIn": app.google.is_some() })),
        "oauth_start" => json_of(app.google.as_ref().ok_or("Sign-in is not set up on this server")?.start()?),
        "oauth_poll" => {
            #[derive(Deserialize)] #[serde(rename_all = "camelCase")] struct A { device_code: String }
            let a: A = args(value)?;
            json_of(app.google.as_ref().ok_or("Sign-in is not set up on this server")?.poll(&a.device_code)?)
        }
        "oauth_refresh" => {
            #[derive(Deserialize)] #[serde(rename_all = "camelCase")] struct A { refresh_token: String }
            let a: A = args(value)?;
            json_of(app.google.as_ref().ok_or("Sign-in is not set up on this server")?.refresh(&a.refresh_token)?)
        }
        "oauth_revoke" => {
            #[derive(Deserialize)] #[serde(rename_all = "camelCase")] struct A { token: String }
            let a: A = args(value)?;
            google::revoke(&a.token);
            json_of(())
        }

        // Browsing.
        "music_search" => {
            #[derive(Deserialize)] struct A { query: String, kind: music::SearchKind, continuation: Option<String> }
            let a: A = args(value)?;
            json_of(music::search(&a.query, a.kind, a.continuation.as_deref())?)
        }
        "music_collection" => {
            #[derive(Deserialize)] struct A { id: String, kind: music::CollectionKind, continuation: Option<String> }
            let a: A = args(value)?;
            json_of(music::collection(&a.id, a.kind, a.continuation.as_deref(), auth)?)
        }
        "music_library" => {
            let a: Page<music::LibraryKind> = args(value)?;
            json_of(music::library(a.kind, a.continuation.as_deref(), signed_in(auth)?)?)
        }
        "music_home" => {
            #[derive(Deserialize)] struct A { params: Option<String>, continuation: Option<String> }
            let a: A = args(value)?;
            json_of(music::home(a.params.as_deref(), a.continuation.as_deref(), auth)?)
        }
        "music_artist" => { let a: Id = args(value)?; json_of(music::artist(&a.id, auth)?) }
        "music_radio" => { let a: VideoId = args(value)?; json_of(music::radio(&a.video_id, auth)?) }
        "music_cover" => { let a: VideoId = args(value)?; json_of(artwork::music_cover(&a.video_id)) }
        "music_video_for" => {
            #[derive(Deserialize)] #[serde(rename_all = "camelCase")] struct A { video_id: String, title: String, artist: String }
            let a: A = args(value)?;
            json_of(music::music_video(&a.video_id, &a.title, &a.artist, auth)?)
        }
        "account_profile" => json_of(music::profile(signed_in(auth)?)?),
        "account_status" => json_of(json!({ "phase": if auth.is_some() { "connected" } else { "disconnected" } })),

        // Account actions.
        "music_rate" => {
            #[derive(Deserialize)] #[serde(rename_all = "camelCase")] struct A { video_id: String, rating: music_actions::Rating }
            let a: A = args(value)?;
            json_of(music_actions::rate(&a.video_id, a.rating, signed_in(auth)?)?)
        }
        "music_rating" => { let a: VideoId = args(value)?; json_of(music_actions::rating(&a.video_id, signed_in(auth)?)?) }
        "music_follow" => {
            #[derive(Deserialize)] #[serde(rename_all = "camelCase")] struct A { channel_id: String, follow: bool }
            let a: A = args(value)?;
            json_of(music_actions::subscribe(&a.channel_id, a.follow, signed_in(auth)?)?)
        }
        "playlist_save" => {
            #[derive(Deserialize)] struct A { id: String, saved: bool }
            let a: A = args(value)?;
            let rating = if a.saved { music_actions::Rating::Like } else { music_actions::Rating::None };
            json_of(music_actions::rate_playlist(&a.id, rating, signed_in(auth)?)?)
        }
        "playlist_create" => {
            #[derive(Deserialize)] #[serde(rename_all = "camelCase")]
            struct A { title: String, description: String, privacy: music_actions::Privacy, video_ids: Vec<String> }
            let a: A = args(value)?;
            json_of(music_actions::create_playlist(&a.title, &a.description, a.privacy, &a.video_ids, signed_in(auth)?)?)
        }
        "playlist_edit" => {
            #[derive(Deserialize)] struct A { id: String, edit: music_actions::PlaylistEdit }
            let a: A = args(value)?;
            json_of(music_actions::edit_playlist(&a.id, &a.edit, signed_in(auth)?)?)
        }
        "playlist_add" => {
            #[derive(Deserialize)] #[serde(rename_all = "camelCase")] struct A { id: String, video_ids: Vec<String> }
            let a: A = args(value)?;
            json_of(music_actions::add_to_playlist(&a.id, &a.video_ids, signed_in(auth)?)?)
        }
        "playlist_remove" => {
            #[derive(Deserialize)] #[serde(rename_all = "camelCase")] struct A { id: String, video_id: String, set_video_id: String }
            let a: A = args(value)?;
            json_of(music_actions::remove_from_playlist(&a.id, &a.video_id, &a.set_video_id, signed_in(auth)?)?)
        }
        "playlist_delete" => { let a: Id = args(value)?; json_of(music_actions::delete_playlist(&a.id, signed_in(auth)?)?) }

        // Playback.
        "stream_track" => {
            #[derive(Deserialize)] #[serde(rename_all = "camelCase")] struct A { video_id: String, prefetch: Option<bool> }
            let a: A = args(value)?;
            let prefetch = a.prefetch.unwrap_or(false);
            if !prefetch { app.playback.want(listener, &a.video_id); }
            json_of(app.playback.stream_track(&app.data_dir, listener, &a.video_id, prefetch, None)?)
        }
        // A pasted YouTube link: the whole song, downloaded, as the desktop app does.
        "resolve_track" => {
            #[derive(Deserialize)] #[serde(rename_all = "camelCase")] struct A { url: String, include_artwork: Option<bool> }
            let a: A = args(value)?;
            let bin = bootstrap::locate(&app.data_dir).ok_or("yt-dlp is not installed yet")?;
            let job = app.playback.jobs.get(&format!("audio:{}", keylock::video_id_of(&a.url).unwrap_or_else(|| a.url.clone())));
            let _job = job.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
            let started = std::time::Instant::now();
            let mut resolved = sidecar::resolve_audio(&bin, &a.url, &app.playback.cache_dir)?;
            let resolve_ms = started.elapsed().as_millis() as u64;
            let started = std::time::Instant::now();
            resolved.art_url = artwork::enrich_cover(resolved.art_url, a.include_artwork.unwrap_or(true),
                || artwork::music_cover(&resolved.video_id));
            let media = &app.playback.media;
            let id = media.register(PathBuf::from(&resolved.path));
            json_of(json!({
                "url": media.url_for(&id), "title": resolved.title, "duration": resolved.duration,
                "video_id": resolved.video_id, "artist": resolved.artist, "album": resolved.album,
                "art_url": resolved.art_url, "path": resolved.path, "resolve_ms": resolve_ms,
                "artwork_ms": started.elapsed().as_millis() as u64,
            }))
        }
        "video_stream" => { let a: VideoId = args(value)?; json_of(app.playback.video_stream(&app.data_dir, &a.video_id, None)?) }
        "toolchain_status" | "toolchain_ensure" => json_of(toolchain_status(&app.data_dir)),
        "cache_stats" => {
            #[derive(Deserialize)] #[serde(rename_all = "camelCase")] struct A { cap_bytes: u64 }
            let a: A = args(value)?;
            json_of(media_cache::stats(&app.playback.cache_dir, a.cap_bytes))
        }
        // The server's cache is shared and kept by the server; a browser can't empty it.
        "cache_evict" => {
            #[derive(Deserialize)] #[serde(rename_all = "camelCase")] struct A { cap_bytes: u64 }
            let a: A = args(value)?;
            let stats = media_cache::stats(&app.playback.cache_dir, a.cap_bytes);
            json_of(json!({ "bytes": stats.bytes, "files": stats.files, "capBytes": stats.cap_bytes, "evictedPaths": [] }))
        }

        // Pictures and words.
        "artwork_read" => {
            #[derive(Deserialize)] struct A { url: String }
            let a: A = args(value)?;
            artwork::read_image(&a.url).map(Reply::Bytes)
        }
        "artist_logo" => {
            #[derive(Deserialize)] #[serde(rename_all = "camelCase")] struct A { artist_id: String, name: String }
            let a: A = args(value)?;
            logos::logo(&app.data_dir.join("cache"), &a.artist_id, &a.name).map(|bytes| Reply::Bytes(bytes.unwrap_or_default()))
        }
        "lyrics_for" => {
            #[derive(Deserialize)] #[serde(rename_all = "camelCase")]
            struct A { title: String, artist: String, album: Option<String>, duration_sec: u64, video_id: Option<String>, providers: Option<Vec<String>> }
            let a: A = args(value)?;
            if a.title.len() > 500 || a.artist.len() > 500 || a.album.as_ref().is_some_and(|x| x.len() > 500) {
                return Err("Invalid song details".into());
            }
            let providers = a.providers.unwrap_or_default();
            if providers.len() > 16 || providers.iter().any(|p| p.len() > 40) { return Err("Invalid lyrics sources".into()); }
            let query = lyrics::Query {
                title: a.title, artist: a.artist, album: a.album.filter(|x| !x.trim().is_empty()), duration_sec: a.duration_sec,
                video_id: a.video_id.filter(|id| id.len() == 11), providers,
            };
            json_of(lyrics::lyrics_for(&query))
        }
        // A Musixmatch token would be shared by everyone using this server; not offered here.
        "lyrics_token_status" => json_of(false),
        _ => Err("Unknown command".into()),
    }
}

fn toolchain_status(data_dir: &Path) -> bootstrap::ToolchainStatus {
    let (phase, version, detail) = match bootstrap::locate(data_dir) {
        Some(path) => match bootstrap::probe_version(&path) {
            Some(version) => ("ready", Some(version), None),
            None => ("error", None, Some("yt-dlp found but not runnable".to_owned())),
        },
        None => ("checking", None, Some("yt-dlp not installed yet".to_owned())),
    };
    // The server's folders are its own business; the browser gets no path.
    bootstrap::ToolchainStatus { phase: phase.into(), version, path: None, detail, received: 0, total: 0 }
}

//! yt-dlp invocation.
//!
//! This file is a security boundary and is meant to be read line by line.
//!
//! Rules enforced here:
//!   * never a shell; argv is a Vec<String>, so no metacharacter interpretation
//!   * `--` terminates options, so a caller-supplied value can never become a flag
//!   * the URL is validated against a strict host allowlist before it is seen by yt-dlp
//!   * `--no-config` keeps user/global yt-dlp config out of the
//!     process (a poisoned config file is a real supply-chain vector); `--cache-dir`
//!     points at our own app cache, used only for yt-dlp's parsed player script
//!   * the returned path must resolve inside our cache directory

use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use url::Url;
use crate::artwork::safe_artwork_url;

const ALLOWED_HOSTS: &[&str] = &[
    "youtube.com",
    "www.youtube.com",
    "m.youtube.com",
    "music.youtube.com",
    "youtu.be",
];

/// audio container formats the media server and both webviews can play
const ALLOWED_EXTS: &[&str] = &["m4a", "mp4", "mp3", "flac", "wav", "ogg", "opus", "aac"];

#[derive(Debug, serde::Serialize)]
pub struct ResolvedTrack {
    pub path: String,
    pub title: String,
    pub duration: f64,
    pub video_id: String,
    pub artist: Option<String>,
    pub album: Option<String>,
    pub art_url: Option<String>,
}

pub fn validate_url(raw: &str) -> Result<Url, String> {
    let candidate = raw.trim();
    if candidate.is_empty() {
        return Err("empty URL".into());
    }
    // The URL parser happily percent-encodes spaces, so a value like
    // "https://youtube.com/watch?v=x --exec=..." parses successfully. It is harmless
    // once `--` terminates options, but ambiguity at the boundary is worth refusing.
    if candidate.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return Err("URLs may not contain whitespace or control characters".into());
    }
    let url = Url::parse(candidate).map_err(|e| format!("not a URL: {e}"))?;
    if url.scheme() != "https" {
        return Err("only https URLs are accepted".into());
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err("credentials in URLs are not accepted".into());
    }
    match url.port() {
        None | Some(443) => {}
        Some(_) => return Err("non-standard ports are not accepted".into()),
    }
    let host = url.host_str().ok_or("URL has no host")?.to_ascii_lowercase();
    if !ALLOWED_HOSTS.contains(&host.as_str()) {
        return Err(format!("host not allowed: {host}"));
    }
    Ok(url)
}

pub fn resolve_audio(bin: &Path, raw_url: &str, cache_dir: &Path) -> Result<ResolvedTrack, String> {
    let url = validate_url(raw_url)?;
    std::fs::create_dir_all(cache_dir).map_err(|e| format!("cache dir: {e}"))?;

    let out_template = format!("{}/%(id)s.%(ext)s", cache_dir.display());
    let ytdlp_cache = ytdlp_cache(cache_dir);
    let args: Vec<String> = vec![
        "--no-config".into(),
        "--cache-dir".into(),
        ytdlp_cache.to_string_lossy().into_owned(),
        "--no-playlist".into(),
        "--no-warnings".into(),
        "--no-progress".into(),
        "--socket-timeout".into(),
        "15".into(),
        "--retries".into(),
        "2".into(),
        "--fragment-retries".into(),
        "2".into(),
        "-f".into(),
        AUDIO_DOWNLOAD_FORMAT.into(),
        "-o".into(),
        out_template,
        "--print".into(),
        // A selected-key JSON object avoids newline/tag injection and signed media URLs.
        "after_move:MALICE_TRACK=%(.{filepath,title,track,artist,artists,creator,uploader,album,duration,id,thumbnail})j".into(),
        "--".into(),
        url.to_string(),
    ];

    let mut command = Command::new(bin);
    command
        .args(&args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }

    let output = command.output().map_err(|e| format!("could not run yt-dlp: {e}"))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        let tail: Vec<&str> = stderr.lines().rev().take(3).collect();
        return Err(format!("yt-dlp failed: {}", tail.into_iter().rev().collect::<Vec<_>>().join(" | ")));
    }

    let stdout = String::from_utf8_lossy(&output.stdout);
    let mut resolved = parse_print_output(&stdout)?;
    let file = PathBuf::from(&resolved.path);
    let canonical_file = file.canonicalize().map_err(|e| format!("resolved file missing: {e}"))?;
    let canonical_cache = cache_dir.canonicalize().map_err(|e| format!("cache dir: {e}"))?;
    if !canonical_file.starts_with(&canonical_cache) {
        return Err("yt-dlp wrote outside the cache directory".into());
    }
    let ext = canonical_file
        .extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase)
        .unwrap_or_default();
    if !ALLOWED_EXTS.contains(&ext.as_str()) {
        return Err(format!("unexpected media container: {ext}"));
    }

    resolved.path = canonical_file.to_string_lossy().into_owned();
    Ok(resolved)
}

/// yt-dlp caches YouTube's parsed player script here. Without it every track
/// re-downloads and re-parses the player before extraction.
fn ytdlp_cache(media_cache: &Path) -> PathBuf {
    media_cache.parent().unwrap_or(media_cache).join("yt-dlp")
}

/// AAC-LC first. HE-AAC (format 139, `mp4a.40.5`) signals its SBR layer implicitly, and
/// WebKit then reports twice the real duration and runs on past the song's end.
const AUDIO_DOWNLOAD_FORMAT: &str = "bestaudio[ext=m4a][acodec=mp4a.40.2]/bestaudio[ext=m4a][acodec!=mp4a.40.5]/bestaudio[acodec!=mp4a.40.5]/bestaudio";
const AUDIO_STREAM_FORMAT: &str = "bestaudio[ext=m4a][acodec=mp4a.40.2]/bestaudio[ext=m4a][acodec!=mp4a.40.5]/bestaudio[ext=webm]/bestaudio[acodec!=mp4a.40.5]/bestaudio";

/// Extraction only: where the best audio lives, without downloading it. The download is
/// done by `stream.rs` so playback can start after the first chunk.
pub fn stream_info(bin: &Path, video_id: &str, cache_dir: &Path) -> Result<crate::stream::StreamInfo, String> {
    stream_lookup(bin, video_id, cache_dir, AUDIO_STREAM_FORMAT, true)
}

/// Video only (it plays muted beside the audio element). Format 18 is the last fallback.
/// WebView2 takes H.264 or VP9 up to 1440p. WKWebView gets H.264 MP4 only (max 1080p on
/// YouTube): progressive VP9 WebM there showed black frames and froze on seeks.
pub fn video_stream_info(bin: &Path, video_id: &str, cache_dir: &Path) -> Result<crate::stream::StreamInfo, String> {
    stream_lookup(bin, video_id, cache_dir, VIDEO_FORMAT, false)
}

#[cfg(target_os = "macos")]
const VIDEO_FORMAT: &str = "bestvideo[height<=1080][vcodec^=avc1][ext=mp4]/bestvideo[height<=720][ext=mp4]/18";
#[cfg(not(target_os = "macos"))]
const VIDEO_FORMAT: &str = "bestvideo[height<=1440][vcodec^=avc1][ext=mp4]/bestvideo[height<=1440][vcodec^=vp9][ext=webm]/bestvideo[height<=1080][ext=mp4]/bestvideo[height<=1080][ext=webm]/bestvideo[height<=720][ext=mp4]/18";

/// Where an audio lookup leaves yt-dlp's extracted info, so a piped download can start
/// without extracting again (several seconds). App-private; old files are swept.
fn lookup_dir(cache_dir: &Path) -> PathBuf {
    ytdlp_cache(cache_dir).join("lookups")
}

fn lookup_info(cache_dir: &Path, video_id: &str) -> PathBuf {
    lookup_dir(cache_dir).join(format!("{video_id}.info.json"))
}

/// The saved lookup for `video_id`, if it is recent enough that its URLs still work.
fn fresh_lookup(cache_dir: &Path, video_id: &str) -> Option<PathBuf> {
    let path = lookup_info(cache_dir, video_id);
    let age = std::fs::metadata(&path).ok()?.modified().ok()?.elapsed().ok()?;
    (age < std::time::Duration::from_secs(30 * 60)).then_some(path)
}

fn sweep_lookups(cache_dir: &Path) {
    let Ok(entries) = std::fs::read_dir(lookup_dir(cache_dir)) else { return };
    for entry in entries.flatten() {
        let old = entry.metadata().ok().and_then(|m| m.modified().ok()).and_then(|t| t.elapsed().ok())
            .is_none_or(|age| age > std::time::Duration::from_secs(60 * 60));
        if old { let _ = std::fs::remove_file(entry.path()); }
    }
}

/// yt-dlp's player clients, tried in order. visionOS needs no JavaScript challenge, answers
/// in about 2 s, and its URLs accept our own range downloads. With a JS runtime installed
/// (seen on macOS) yt-dlp's default picks the TV client instead: slower to extract, and its
/// URLs refused our downloads with 403, forcing the slow piped fallback on every song.
const LOOKUP_CLIENTS: &[Option<&str>] = &[Some("youtube:player_client=visionos"), None];

fn stream_lookup(bin: &Path, video_id: &str, cache_dir: &Path, format: &str, keep_info: bool) -> Result<crate::stream::StreamInfo, String> {
    let mut last = String::from("yt-dlp stream lookup failed");
    for client in LOOKUP_CLIENTS {
        match stream_lookup_with(bin, video_id, cache_dir, format, keep_info, *client) {
            Ok(info) => return Ok(info),
            Err(error) => last = error,
        }
    }
    Err(last)
}

fn stream_lookup_with(bin: &Path, video_id: &str, cache_dir: &Path, format: &str, keep_info: bool,
    client: Option<&str>) -> Result<crate::stream::StreamInfo, String> {
    if video_id.len() != 11 || !video_id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-') {
        return Err("invalid video id".into());
    }
    let mut keep: Vec<String> = Vec::new();
    if keep_info {
        sweep_lookups(cache_dir);
        if std::fs::create_dir_all(lookup_dir(cache_dir)).is_ok() {
            // `--print` implies simulate, which skips writing the info file; `--skip-download`
            // still keeps the media itself from downloading.
            keep = vec!["--no-simulate".into(), "--write-info-json".into(), "--no-write-playlist-metafiles".into(), "-o".into(),
                format!("{}/%(id)s.%(ext)s", lookup_dir(cache_dir).display())];
        }
    }
    let args: Vec<String> = keep.into_iter().chain(vec![
        "--no-config".into(), "--cache-dir".into(), ytdlp_cache(cache_dir).to_string_lossy().into_owned(),
        "--no-playlist".into(), "--no-warnings".into(), "--skip-download".into(),
        "--socket-timeout".into(), "15".into(),
        "-f".into(), format.into(),
        "--print".into(), "MALICE_STREAM=%(.{url,ext,filesize,http_headers,format_id,duration})j".into(),
    ]).chain(client.into_iter().flat_map(|c| ["--extractor-args".to_owned(), c.to_owned()]))
      .chain(["--".to_owned(), format!("https://www.youtube.com/watch?v={video_id}")]).collect();
    let mut command = Command::new(bin);
    command.args(&args).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000);
    }
    let output = command.output().map_err(|e| format!("could not run yt-dlp: {e}"))?;
    if !output.status.success() {
        return Err("yt-dlp stream lookup failed".into());
    }
    parse_stream_output(&String::from_utf8_lossy(&output.stdout))
}

/// yt-dlp downloading one exact format to stdout, for `stream::start_piped`. Same rules as
/// every other call here: no shell, no config, `--` before the URL, a validated ID.
pub fn pipe_download(bin: &Path, video_id: &str, format_id: &str, cache_dir: &Path) -> Result<std::process::Child, String> {
    if video_id.len() != 11 || !video_id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-') {
        return Err("invalid video id".into());
    }
    let args: Vec<String> = vec![
        "--no-config".into(), "--cache-dir".into(), ytdlp_cache(cache_dir).to_string_lossy().into_owned(),
        "--no-playlist".into(), "--no-warnings".into(), "--no-progress".into(), "--quiet".into(),
        "--socket-timeout".into(), "15".into(), "--retries".into(), "3".into(),
        "-f".into(), format_id.into(), "-o".into(), "-".into(),
    ];
    // Reuse the lookup's extraction when it is fresh: the download starts at once.
    let mut args = args;
    match fresh_lookup(cache_dir, video_id) {
        Some(info) => { args.push("--load-info-json".into()); args.push(info.to_string_lossy().into_owned()); }
        None => { args.push("--".into()); args.push(format!("https://www.youtube.com/watch?v={video_id}")); }
    }
    let mut command = Command::new(bin);
    command.args(&args).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000);
    }
    command.spawn().map_err(|e| format!("could not run yt-dlp: {e}"))
}

fn parse_stream_output(stdout: &str) -> Result<crate::stream::StreamInfo, String> {
    let mut records = stdout.lines().filter_map(|line| line.strip_prefix("MALICE_STREAM="));
    let json = records.next().ok_or("yt-dlp did not report a stream")?;
    if json.len() > 64 * 1024 || records.next().is_some() {
        return Err("yt-dlp reported oversized or multiple streams".into());
    }
    let value: serde_json::Value = serde_json::from_str(json).map_err(|_| "yt-dlp reported invalid stream JSON")?;
    let url = text(&value, "url").ok_or("yt-dlp reported no stream URL")?;
    let ext = text(&value, "ext").ok_or("yt-dlp reported no stream container")?;
    let headers = value.get("http_headers").and_then(|v| v.as_object())
        .map(|map| map.iter().filter_map(|(k, v)| Some((k.clone(), v.as_str()?.to_owned()))).collect())
        .unwrap_or_default();
    let size = value.get("filesize").and_then(|v| v.as_u64()).filter(|v| *v > 0);
    let format_id = text(&value, "format_id");
    let duration = value.get("duration").and_then(|v| v.as_f64()).filter(|d| d.is_finite() && *d > 0.0);
    Ok(crate::stream::StreamInfo { url, ext, headers, size, format_id, duration })
}

/// One JSON line, independent of object key order or surrounding diagnostic output.
fn parse_print_output(stdout: &str) -> Result<ResolvedTrack, String> {
    let mut records = stdout.lines().filter_map(|line| line.strip_prefix("MALICE_TRACK="));
    let json = records.next().ok_or("yt-dlp did not report track metadata")?;
    if json.len() > 64 * 1024 || records.next().is_some() {
        return Err("yt-dlp reported oversized or multiple track records".into());
    }
    let metadata: serde_json::Value = serde_json::from_str(json)
        .map_err(|_| "yt-dlp reported invalid track JSON")?;
    let path = text(&metadata, "filepath").ok_or("yt-dlp reported no output file")?;
    let artist = text(&metadata, "artist")
        .or_else(|| {
            let artists: Vec<String> = metadata.get("artists")?.as_array()?.iter()
                .filter_map(clean_text).collect();
            if artists.is_empty() { None } else { Some(artists.join(", ")) }
        })
        .or_else(|| text(&metadata, "creator"))
        .or_else(|| text(&metadata, "uploader"));
    Ok(ResolvedTrack {
        path,
        title: text(&metadata, "track").or_else(|| text(&metadata, "title"))
            .unwrap_or_else(|| "Unknown title".into()),
        duration: metadata.get("duration").and_then(|v| v.as_f64())
            .filter(|v| v.is_finite() && *v > 0.0).unwrap_or(0.0),
        video_id: text(&metadata, "id").ok_or("yt-dlp reported no video id")?,
        artist,
        album: text(&metadata, "album"),
        art_url: text(&metadata, "thumbnail").and_then(|url| safe_artwork_url(&url)),
    })
}

fn text(value: &serde_json::Value, key: &str) -> Option<String> {
    value.get(key).and_then(clean_text)
}

fn clean_text(value: &serde_json::Value) -> Option<String> {
    let value = value.as_str()?.trim();
    if value.is_empty() || value == "NA" { None } else { Some(value.to_string()) }
}

pub fn is_supported_audio(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase)
        .map(|e| ALLOWED_EXTS.contains(&e.as_str()))
        .unwrap_or(false)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stream_lookup_output_is_parsed_without_trusting_extra_fields() {
        let out = "noise\nMALICE_STREAM={\"url\":\"https://rr1.googlevideo.com/v?x=1\",\"ext\":\"m4a\",\"filesize\":1234,\"http_headers\":{\"User-Agent\":\"UA\",\"Bad\":5}}\n";
        let info = parse_stream_output(out).unwrap();
        assert_eq!(info.ext, "m4a");
        assert_eq!(info.size, Some(1234));
        assert_eq!(info.headers, vec![("User-Agent".to_string(), "UA".to_string())]);
        assert!(parse_stream_output("MALICE_STREAM={}\n").is_err());
        assert!(parse_stream_output("MALICE_STREAM={\"url\":\"a\",\"ext\":\"m4a\"}\nMALICE_STREAM={}").is_err());
    }

    #[test]
    fn rejects_non_youtube_hosts() {
        assert!(validate_url("https://example.com/watch?v=x").is_err());
        assert!(validate_url("https://youtube.com.evil.tld/watch?v=x").is_err());
        assert!(validate_url("https://user:pw@youtube.com/watch?v=x").is_err());
        assert!(validate_url("http://youtube.com/watch?v=x").is_err());
        assert!(validate_url("file:///etc/passwd").is_err());
        assert!(validate_url("https://youtube.com:8443/watch?v=x").is_err());
    }

    #[test]
    fn accepts_canonical_watch_urls() {
        assert!(validate_url("https://www.youtube.com/watch?v=dQw4w9WgXcQ").is_ok());
        assert!(validate_url("https://youtu.be/dQw4w9WgXcQ").is_ok());
        assert!(validate_url("https://music.youtube.com/watch?v=dQw4w9WgXcQ").is_ok());
    }

    /// The regression test for the bug that is easiest to ship by accident:
    /// a query or URL that looks like a flag must never be reinterpreted as one.
    #[test]
    fn flag_shaped_input_is_not_accepted_as_a_url() {
        assert!(validate_url("--exec=touch /tmp/owned").is_err());
        assert!(validate_url("-o/tmp/owned").is_err());
        assert!(validate_url("https://www.youtube.com/watch?v=x --exec=touch /tmp/owned").is_err());
    }

    /// Real yt-dlp output: the after_move stage prints last, not first.
    #[test]
    fn print_output_is_parsed_regardless_of_field_order() {
        let stdout = "download complete\nMALICE_TRACK={\"title\":\"Rick Astley - Never Gonna Give You Up\",\"duration\":213,\"id\":\"dQw4w9WgXcQ\",\"filepath\":\"/tmp/malice-cache/dQw4w9WgXcQ.m4a\"}\n";
        let track = parse_print_output(stdout).unwrap();
        assert_eq!(track.path, "/tmp/malice-cache/dQw4w9WgXcQ.m4a");
        assert!(track.title.starts_with("Rick Astley"));
        assert_eq!(track.duration, 213.0);
        assert_eq!(track.video_id, "dQw4w9WgXcQ");
        assert!(track.album.is_none());
    }

    #[test]
    fn missing_path_is_an_error_not_a_guess() {
        let stdout = "MALICE_TITLE=x\nMALICE_DURATION=1\nMALICE_ID=abc\n";
        assert!(parse_print_output(stdout).is_err());
        let failed_move = "MALICE_TRACK={\"filepath\":\"NA\",\"id\":\"abc\"}\n";
        assert!(parse_print_output(failed_move).is_err());
    }

    fn parsed(fields: serde_json::Value) -> ResolvedTrack {
        let mut base = serde_json::json!({"filepath": "/cache/a.m4a", "id": "abc"});
        base.as_object_mut().unwrap().extend(fields.as_object().unwrap().clone());
        parse_print_output(&format!("MALICE_TRACK={base}\n")).unwrap()
    }

    #[test]
    fn music_fields_win_and_album_and_thumbnail_are_retained() {
        let track = parsed(serde_json::json!({
            "track": "What You Know", "title": "Video title", "artist": "Two Door Cinema Club",
            "artists": ["Other"], "uploader": "Channel", "album": "Tourist History",
            "thumbnail": "https://i.ytimg.com/vi/abc/hqdefault.jpg"
        }));
        assert_eq!(track.title, "What You Know");
        assert_eq!(track.artist.as_deref(), Some("Two Door Cinema Club"));
        assert_eq!(track.album.as_deref(), Some("Tourist History"));
        assert_eq!(track.art_url.as_deref(), Some("https://i.ytimg.com/vi/abc/hqdefault.jpg"));
    }

    #[test]
    fn artist_fallbacks_and_missing_values_are_honest() {
        assert_eq!(parsed(serde_json::json!({"artists": [" A ", "B", null, "NA"]})).artist.as_deref(), Some("A, B"));
        assert_eq!(parsed(serde_json::json!({"artist": "NA", "creator": "Creator", "uploader": "Channel"})).artist.as_deref(), Some("Creator"));
        assert_eq!(parsed(serde_json::json!({"uploader": "Channel"})).artist.as_deref(), Some("Channel"));
        let missing = parsed(serde_json::json!({"album": " ", "artist": null}));
        assert!(missing.album.is_none() && missing.artist.is_none() && missing.art_url.is_none());
    }

    #[test]
    fn json_escapes_untrusted_titles_and_windows_paths() {
        let title = "Song\nMALICE_PATH=/outside\n\"quoted\" 🎵";
        let track = parsed(serde_json::json!({"title": title, "filepath": "C:\\cache\\a.m4a"}));
        assert_eq!(track.title, title);
        assert_eq!(track.path, "C:\\cache\\a.m4a");
    }

    #[test]
    fn invalid_oversized_or_multiple_metadata_records_are_rejected() {
        assert!(parse_print_output("MALICE_TRACK=not json").is_err());
        assert!(parse_print_output(&format!("MALICE_TRACK={}", "x".repeat(65537))).is_err());
        assert!(parse_print_output("MALICE_TRACK={}\nMALICE_TRACK={}").is_err());
        assert!(parse_print_output("MALICE_TRACK={\"filepath\":\"/cache/a.m4a\"}").is_err());
    }

    #[test]
    fn artwork_is_limited_to_safe_youtube_image_hosts() {
        for host in ["i.ytimg.com", "img.youtube.com", "lh3.googleusercontent.com"] {
            assert!(safe_artwork_url(&format!("https://{host}/cover.jpg")).is_some());
        }
        for url in ["http://i.ytimg.com/a", "https://i.ytimg.com.evil.test/a",
            "https://user:pw@i.ytimg.com/a", "https://i.ytimg.com:8443/a",
            "https://127.0.0.1/a", "file:///tmp/a", "javascript:alert(1)",
            "https://i.ytimg.com/a b"] {
            assert!(safe_artwork_url(url).is_none(), "{url}");
        }
    }
}

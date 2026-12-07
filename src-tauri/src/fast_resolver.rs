//! Fast stream lookup without yt-dlp.
//!
//! A hidden window on https://www.youtube.com/robots.txt, with no IPC, runs `src/resolver/resolver.ts` (youtubei.js + bgutils-js). It passes YouTube's
//! BotGuard check once, then mints a token per track and asks the player endpoint for
//! a direct audio URL (~0.2–1 s instead of yt-dlp's 2–3 s).
//!
//! Rust talks to it with `eval`; it answers by navigating to
//! `https://malice-resolver.invalid/?d=<json>`, which `on_navigation` reads and cancels.
//! Every answer is untrusted: URL, container and size are validated here and again in
//! `stream.rs` before any download.

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, Instant};

use tauri::{AppHandle, Manager, Runtime, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use tauri::webview::{NewWindowResponse, PageLoadEvent};

use crate::stream::StreamInfo;

pub const WINDOW: &str = "yt-resolver";
const HOME: &str = "https://www.youtube.com/robots.txt";
const RESULT_HOST: &str = "malice-resolver.invalid";
const MAX_MESSAGE: usize = 16 * 1024;
/// The bundle built from `src/resolver/resolver.ts`; empty when it was not built, which
/// simply disables the fast path.
const BUNDLE: &str = include_str!(concat!(env!("OUT_DIR"), "/resolver.js"));
/// The hidden window is a whole renderer; close it after this long without a lookup.
const IDLE_CLOSE: Duration = Duration::from_secs(5 * 60);

#[derive(Default)]
struct Shared {
    results: Mutex<HashMap<u64, String>>,
    arrived: Condvar,
    injected: AtomicBool,
    /// Last warm-up report, so a page that re-reports "ready" does not flood the log.
    last_report: Mutex<String>,
}

#[derive(Default)]
pub struct FastResolver {
    shared: Arc<Shared>,
    next: AtomicU64,
    /// One lookup at a time keeps request/answer pairing trivial.
    busy: Mutex<()>,
    last_used: Mutex<Option<Instant>>,
    reaper: AtomicBool,
}

impl FastResolver {
    pub fn available() -> bool {
        !BUNDLE.trim().is_empty()
    }

    /// Open the hidden window early so BotGuard is ready before the first track.
    pub fn warm<R: Runtime>(&self, app: &AppHandle<R>) {
        if Self::available() {
            self.touch();
            self.start_reaper(app);
            let _guard = self.busy.lock();
            if let Err(error) = self.window(app) {
                eprintln!("[fast] warm-up failed: {error}");
            }
        }
    }

    /// Blocking. A direct audio stream for `video_id`, or an error meaning "use yt-dlp".
    pub fn resolve<R: Runtime>(&self, app: &AppHandle<R>, video_id: &str, timeout: Duration) -> Result<StreamInfo, String> {
        self.resolve_kind(app, video_id, "audio", timeout)
    }

    /// Blocking. A direct video stream for `video_id` and its height in pixels (0 when the
    /// page did not say), or an error meaning "use yt-dlp".
    pub fn resolve_video<R: Runtime>(&self, app: &AppHandle<R>, video_id: &str, timeout: Duration) -> Result<(StreamInfo, u32), String> {
        let (info, message) = self.resolve_raw(app, video_id, "video", timeout)?;
        let height = serde_json::from_str::<serde_json::Value>(&message).ok()
            .and_then(|v| v.get("height").and_then(|h| h.as_u64()))
            .map_or(0, |h| h.min(8640) as u32);
        Ok((info, height))
    }

    fn resolve_kind<R: Runtime>(&self, app: &AppHandle<R>, video_id: &str, mode: &'static str, timeout: Duration) -> Result<StreamInfo, String> {
        self.resolve_raw(app, video_id, mode, timeout).map(|(info, _)| info)
    }

    fn resolve_raw<R: Runtime>(&self, app: &AppHandle<R>, video_id: &str, mode: &'static str, timeout: Duration) -> Result<(StreamInfo, String), String> {
        if !Self::available() { return Err("fast path not built".into()); }
        if video_id.len() != 11 || !video_id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-') {
            return Err("invalid video id".into());
        }
        let deadline = Instant::now() + timeout;
        self.touch();
        self.start_reaper(app);
        let _guard = self.busy.lock().map_err(|_| "fast path unavailable")?;
        let window = self.window(app)?;
        // The script is injected when the page finishes loading.
        while !self.shared.injected.load(Ordering::SeqCst) {
            if Instant::now() >= deadline { return Err("fast path not ready".into()); }
            std::thread::sleep(Duration::from_millis(50));
        }
        let no = self.next.fetch_add(1, Ordering::SeqCst) + 1;
        window.eval(format!("window.__malice && window.__malice.resolve({no}, \"{video_id}\", \"{mode}\")"))
            .map_err(|_| "fast path unavailable")?;
        let message = self.wait(no, deadline)?;
        let info = parse_answer(&message, mode == "video")?;
        Ok((info, message))
    }

    fn wait(&self, no: u64, deadline: Instant) -> Result<String, String> {
        let mut results = self.shared.results.lock().map_err(|_| "fast path unavailable")?;
        loop {
            if let Some(message) = results.remove(&no) { return Ok(message); }
            let left = deadline.saturating_duration_since(Instant::now());
            if left.is_zero() { return Err("fast path timed out".into()); }
            results = self.shared.arrived.wait_timeout(results, left).map_err(|_| "fast path unavailable")?.0;
        }
    }

    fn touch(&self) {
        if let Ok(mut last) = self.last_used.lock() { *last = Some(Instant::now()); }
    }

    /// Closes the hidden window after `IDLE_CLOSE` without lookups, to give its memory
    /// back. The next lookup reopens it (and yt-dlp covers that first track meanwhile).
    fn start_reaper<R: Runtime>(&self, app: &AppHandle<R>) {
        if self.reaper.swap(true, Ordering::SeqCst) { return; }
        let app = app.clone();
        std::thread::spawn(move || loop {
            std::thread::sleep(Duration::from_secs(60));
            let resolver = app.state::<FastResolver>();
            let idle = resolver.last_used.lock().ok()
                .and_then(|last| *last).is_some_and(|last| last.elapsed() >= IDLE_CLOSE);
            if !idle { continue; }
            // Never close it in the middle of a lookup.
            let Ok(_guard) = resolver.busy.try_lock() else { continue };
            if let Some(window) = app.get_webview_window(WINDOW) {
                resolver.shared.injected.store(false, Ordering::SeqCst);
                let _ = window.destroy();
                eprintln!("[fast] closed idle resolver window");
            }
        });
    }

    fn window<R: Runtime>(&self, app: &AppHandle<R>) -> Result<WebviewWindow<R>, String> {
        if let Some(window) = app.get_webview_window(WINDOW) { return Ok(window); }
        self.shared.injected.store(false, Ordering::SeqCst);
        let home: Url = HOME.parse().map_err(|_| "fast path unavailable")?;
        let on_nav = Arc::clone(&self.shared);
        let on_load = Arc::clone(&self.shared);
        let builder = WebviewWindowBuilder::new(app, WINDOW, WebviewUrl::External(home))
            .title("Malice resolver")
            .visible(false)
            .skip_taskbar(true)
            .focused(false)
            .inner_size(400.0, 300.0)
            .on_new_window(|_, _| NewWindowResponse::Deny)
            .on_navigation(move |url| {
                if url.host_str() == Some(RESULT_HOST) {
                    receive(&on_nav, url);
                    return false;
                }
                // The page may only ever be the one robots.txt document.
                url.as_str() == HOME
            })
            .on_page_load(move |window, payload| {
                if payload.url().as_str() != HOME { return; }
                match payload.event() {
                    // A real (re)load of the page: it needs the script again.
                    PageLoadEvent::Started => on_load.injected.store(false, Ordering::SeqCst),
                    // WebView2 also reports "finished" after each answer, because every
                    // answer is a navigation we cancel. Injecting again on those restarted
                    // youtubei.js and BotGuard in the same page, which answered "ready",
                    // which injected again: a loop that grew this window by gigabytes.
                    PageLoadEvent::Finished => {
                        if on_load.injected.swap(true, Ordering::SeqCst) { return; }
                        // Belt and braces: the page itself also refuses a second copy.
                        let script = format!("if (!window.__maliceLoaded) {{ window.__maliceLoaded = true;\n{BUNDLE}\n}}");
                        if window.eval(script).is_err() {
                            on_load.injected.store(false, Ordering::SeqCst);
                            eprintln!("[fast] script injection failed");
                        }
                    }
                }
            });
        // No separate profile: a webview with its own data directory starts a whole extra
        // WebView2 browser process (well over 100 MB). Sharing the app's profile costs one
        // renderer. The page still gets no IPC, and only ever shows robots.txt.
        builder.build().map_err(|_| "fast path unavailable".into())
    }
}

/// Stores an answer from the page. Malformed or oversized messages are dropped.
fn receive(shared: &Shared, url: &Url) {
    let Some(data) = url.query_pairs().find(|(k, _)| k == "d").map(|(_, v)| v.into_owned()) else { return };
    if data.len() > MAX_MESSAGE { return; }
    let Ok(value) = serde_json::from_str::<serde_json::Value>(&data) else { return };
    let Some(no) = value.get("no").and_then(|n| n.as_u64()) else { return };
    if no == 0 {
        // Warm-up report from the page itself.
        let detail = value.get("error").and_then(|e| e.as_str()).unwrap_or("");
        if let Ok(mut last) = shared.last_report.lock() {
            if *last == detail { return; }
            detail.clone_into(&mut last);
        }
        eprintln!("[fast] {}", if detail == "ready" { "BotGuard ready".to_string() } else { format!("warm-up failed: {detail}") });
        return;
    }
    if let Ok(mut results) = shared.results.lock() {
        // Old answers nobody waited for must not pile up.
        if results.len() > 16 { results.clear(); }
        results.insert(no, data);
        shared.arrived.notify_all();
    }
}

fn parse_answer(message: &str, video: bool) -> Result<StreamInfo, String> {
    let value: serde_json::Value = serde_json::from_str(message).map_err(|_| "fast path answer invalid")?;
    if value.get("ok").and_then(|v| v.as_bool()) != Some(true) {
        let error = value.get("error").and_then(|e| e.as_str()).unwrap_or("failed");
        return Err(format!("fast path: {}", error.chars().filter(|c| !c.is_control()).take(120).collect::<String>()));
    }
    let url = value.get("url").and_then(|v| v.as_str()).ok_or("fast path answer invalid")?.to_owned();
    let mime = value.get("mime").and_then(|v| v.as_str()).unwrap_or("");
    let ext = match (video, mime.split(';').next().unwrap_or("").trim()) {
        (false, "audio/mp4") => "m4a",
        (false, "audio/webm") => "webm",
        (true, "video/mp4") => "mp4",
        (true, "video/webm") => "webm",
        _ => return Err("fast path: unexpected container".into()),
    };
    let mut headers = Vec::new();
    if let Some(ua) = value.get("ua").and_then(|v| v.as_str()).filter(|ua| !ua.is_empty()) {
        headers.push(("User-Agent".to_string(), ua.to_owned()));
    }
    let size = value.get("size").and_then(|v| v.as_u64()).filter(|v| *v > 0);
    let duration = value.get("duration").and_then(|v| v.as_f64()).filter(|d| d.is_finite() && *d > 0.0);
    Ok(StreamInfo { url, ext: ext.into(), headers, size, format_id: None, duration })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn answers_are_validated() {
        let ok = r#"{"no":1,"ok":true,"url":"https://rr1.googlevideo.com/v","mime":"audio/mp4; codecs=\"mp4a.40.2\"","size":123,"ua":"UA","client":"IOS"}"#;
        let info = parse_answer(ok, false).unwrap();
        assert_eq!(info.ext, "m4a");
        assert_eq!(info.size, Some(123));
        assert_eq!(info.headers, vec![("User-Agent".to_string(), "UA".to_string())]);
        assert!(parse_answer(r#"{"no":1,"ok":true,"url":"x","mime":"video/mp4"}"#, false).is_err());
        let ok_vid = r#"{"no":2,"ok":true,"url":"https://rr1.googlevideo.com/v","mime":"video/mp4; codecs=\"avc1.640028\"","size":999,"ua":"UA","client":"WEB"}"#;
        assert_eq!(parse_answer(ok_vid, true).unwrap().ext, "mp4");
        assert!(parse_answer(ok, true).is_err());
        assert!(parse_answer(r#"{"no":1,"ok":false,"error":"Streaming data not available"}"#, false)
            .unwrap_err().contains("Streaming data"));
        assert!(parse_answer("nope", false).is_err());
    }

    #[test]
    fn page_messages_are_routed_by_request_number() {
        let shared = Shared::default();
        let url: Url = "https://malice-resolver.invalid/?d=%7B%22no%22%3A3%2C%22ok%22%3Afalse%7D".parse().unwrap();
        receive(&shared, &url);
        assert!(shared.results.lock().unwrap().contains_key(&3));
        let junk: Url = "https://malice-resolver.invalid/?d=notjson".parse().unwrap();
        receive(&shared, &junk);
        assert_eq!(shared.results.lock().unwrap().len(), 1);
    }
}

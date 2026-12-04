//! Fast stream lookup without yt-dlp.
//!
//! A hidden window on https://www.youtube.com/robots.txt, with its own browser profile and
//! no IPC, runs `src/resolver/resolver.ts` (youtubei.js + bgutils-js). It passes YouTube's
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
#[cfg(target_os = "macos")]
const PROFILE_ID: [u8; 16] = *b"malice-yt-resolv";

#[derive(Default)]
struct Shared {
    results: Mutex<HashMap<u64, String>>,
    arrived: Condvar,
    injected: AtomicBool,
}

#[derive(Default)]
pub struct FastResolver {
    shared: Arc<Shared>,
    next: AtomicU64,
    /// One lookup at a time keeps request/answer pairing trivial.
    busy: Mutex<()>,
}

impl FastResolver {
    pub fn available() -> bool {
        !BUNDLE.trim().is_empty()
    }

    /// Open the hidden window early so BotGuard is ready before the first track.
    pub fn warm<R: Runtime>(&self, app: &AppHandle<R>) {
        if Self::available() {
            let _guard = self.busy.lock();
            if let Err(error) = self.window(app) {
                eprintln!("[fast] warm-up failed: {error}");
            }
        }
    }

    /// Blocking. A direct stream for `video_id`, or an error meaning "use yt-dlp".
    pub fn resolve<R: Runtime>(&self, app: &AppHandle<R>, video_id: &str, timeout: Duration) -> Result<StreamInfo, String> {
        if !Self::available() { return Err("fast path not built".into()); }
        if video_id.len() != 11 || !video_id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-') {
            return Err("invalid video id".into());
        }
        let deadline = Instant::now() + timeout;
        let _guard = self.busy.lock().map_err(|_| "fast path unavailable")?;
        let window = self.window(app)?;
        // The script is injected when the page finishes loading.
        while !self.shared.injected.load(Ordering::SeqCst) {
            if Instant::now() >= deadline { return Err("fast path not ready".into()); }
            std::thread::sleep(Duration::from_millis(50));
        }
        let no = self.next.fetch_add(1, Ordering::SeqCst) + 1;
        window.eval(format!("window.__malice && window.__malice.resolve({no}, \"{video_id}\")"))
            .map_err(|_| "fast path unavailable")?;
        let message = self.wait(no, deadline)?;
        parse_answer(&message)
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
                if payload.event() == PageLoadEvent::Finished && payload.url().as_str() == HOME {
                    match window.eval(BUNDLE) {
                        Ok(()) => on_load.injected.store(true, Ordering::SeqCst),
                        Err(_) => eprintln!("[fast] script injection failed"),
                    }
                }
            });
        #[cfg(not(target_os = "macos"))]
        let builder = builder.data_directory(
            app.path().app_local_data_dir().map_err(|_| "fast path unavailable")?.join("yt-resolver"));
        #[cfg(target_os = "macos")]
        let builder = builder.data_store_identifier(PROFILE_ID);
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

fn parse_answer(message: &str) -> Result<StreamInfo, String> {
    let value: serde_json::Value = serde_json::from_str(message).map_err(|_| "fast path answer invalid")?;
    if value.get("ok").and_then(|v| v.as_bool()) != Some(true) {
        let error = value.get("error").and_then(|e| e.as_str()).unwrap_or("failed");
        return Err(format!("fast path: {}", error.chars().filter(|c| !c.is_control()).take(120).collect::<String>()));
    }
    let url = value.get("url").and_then(|v| v.as_str()).ok_or("fast path answer invalid")?.to_owned();
    let mime = value.get("mime").and_then(|v| v.as_str()).unwrap_or("");
    let ext = match mime.split(';').next().unwrap_or("").trim() {
        "audio/mp4" => "m4a",
        "audio/webm" => "webm",
        _ => return Err("fast path: unexpected container".into()),
    };
    let mut headers = Vec::new();
    if let Some(ua) = value.get("ua").and_then(|v| v.as_str()).filter(|ua| !ua.is_empty()) {
        headers.push(("User-Agent".to_string(), ua.to_owned()));
    }
    let size = value.get("size").and_then(|v| v.as_u64()).filter(|v| *v > 0);
    Ok(StreamInfo { url, ext: ext.into(), headers, size })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn answers_are_validated() {
        let ok = r#"{"no":1,"ok":true,"url":"https://rr1.googlevideo.com/v","mime":"audio/mp4; codecs=\"mp4a.40.2\"","size":123,"ua":"UA","client":"IOS"}"#;
        let info = parse_answer(ok).unwrap();
        assert_eq!(info.ext, "m4a");
        assert_eq!(info.size, Some(123));
        assert_eq!(info.headers, vec![("User-Agent".to_string(), "UA".to_string())]);
        assert!(parse_answer(r#"{"no":1,"ok":true,"url":"x","mime":"video/mp4"}"#).is_err());
        assert!(parse_answer(r#"{"no":1,"ok":false,"error":"Streaming data not available"}"#)
            .unwrap_err().contains("Streaming data"));
        assert!(parse_answer("nope").is_err());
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

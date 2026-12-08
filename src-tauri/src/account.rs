//! YouTube Music sign-in.
//!
//! Google's own sign-in page runs in a separate window with its own browser profile.
//! When that window reaches music.youtube.com with a session cookie, Rust copies the
//! music.youtube.com cookies into memory and closes the window. The cookies never cross
//! IPC: React only ever sees `Status`.
//!
//! The session is saved encrypted (`session_store.rs`) and restored at launch. A hidden
//! window on the same profile renews it through Google when it expires (`refresh`).
//! See `docs/youtube-sign-in.md`.

use std::fmt;
use std::sync::{Condvar, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::webview::{NewWindowResponse, PageLoadEvent};
use tauri::{AppHandle, Emitter, Manager, Runtime, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

pub const SIGN_IN_WINDOW: &str = "youtube-sign-in";
pub const STATUS_EVENT: &str = "account://status";

const SIGN_IN_URL: &str =
    "https://accounts.google.com/ServiceLogin?service=youtube&continue=https%3A%2F%2Fmusic.youtube.com%2F";
const MUSIC_HOST: &str = "music.youtube.com";
const SIGN_IN_TIMEOUT: Duration = Duration::from_secs(300);
/// A silent renewal needs no user input; if Google has not landed on Music by then, it won't.
const REFRESH_TIMEOUT: Duration = Duration::from_secs(25);
const POLL_INTERVAL: Duration = Duration::from_secs(1);
/// Generous for a real Music cookie set (a few KB); anything larger is not one.
const MAX_HEADER_BYTES: usize = 16 * 1024;
/// Session cookies, in order of preference, that the SAPISIDHASH signature is built from.
const AUTH_COOKIES: [&str; 2] = ["SAPISID", "__Secure-3PAPISID"];

#[cfg(not(target_os = "macos"))]
const PROFILE_DIR: &str = "youtube-sign-in";
/// WKWebView has no per-webview data directory; macOS 14+ uses a named data store instead.
#[cfg(target_os = "macos")]
const PROFILE_ID: [u8; 16] = *b"malice-yt-signin";
/// Without a Safari user agent, Google may refuse or degrade sign-in in WKWebView.
#[cfg(target_os = "macos")]
const SAFARI_USER_AGENT: &str = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15";

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Phase {
    Disconnected,
    Connecting,
    Connected,
}

/// Everything React may know about the account. Add fields here deliberately.
#[derive(Clone, Debug, Serialize)]
pub struct Status {
    pub phase: Phase,
}

/// A captured Music session. Deliberately not `Clone`, `Serialize` or printable.
pub struct Session {
    header: String,
    sapisid: String,
}

impl fmt::Debug for Session {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("Session(<redacted>)")
    }
}

impl Session {
    pub(crate) fn cookie_header(&self) -> &str { &self.header }
    pub(crate) fn sapisid(&self) -> &str { &self.sapisid }
}

/// A short-lived copy for one Music request, so the account lock is not held across
/// network IO. Same rules as `Session`: Rust only, never printed.
pub(crate) struct SessionCopy {
    cookie: String,
    sapisid: String,
}

impl SessionCopy {
    pub(crate) fn auth(&self) -> crate::music::Auth<'_> {
        crate::music::Auth::Cookie { cookie: &self.cookie, sapisid: &self.sapisid }
    }
}

#[derive(Default)]
struct Inner {
    session: Option<Session>,
    connecting: bool,
    refreshing: bool,
    last_refresh_ok: bool,
    /// Bumped by sign-out/cancel so a sign-in that finishes late cannot store its result.
    generation: u64,
}

impl Inner {
    fn status(&self) -> Status {
        let phase = if self.connecting {
            Phase::Connecting
        } else if self.session.is_some() {
            Phase::Connected
        } else {
            Phase::Disconnected
        };
        Status { phase }
    }
}

#[derive(Default)]
pub struct AccountState {
    inner: Mutex<Inner>,
    refreshed: Condvar,
}

impl AccountState {
    fn lock(&self) -> Result<MutexGuard<'_, Inner>, String> {
        self.inner.lock().map_err(|_| "Account unavailable".to_string())
    }

    pub(crate) fn session(&self) -> Option<SessionCopy> {
        let inner = self.lock().ok()?;
        let session = inner.session.as_ref()?;
        Some(SessionCopy { cookie: session.cookie_header().to_owned(), sapisid: session.sapisid().to_owned() })
    }

    pub fn status(&self) -> Status {
        self.lock().map(|inner| inner.status()).unwrap_or(Status { phase: Phase::Disconnected })
    }
}

/// Blocking: run on a worker thread. Opens the sign-in window and waits for a session.
pub fn sign_in<R: Runtime>(app: &AppHandle<R>, state: &AccountState) -> Result<Status, String> {
    let generation = {
        let mut inner = state.lock()?;
        if inner.refreshing {
            return Err("Account busy".into());
        }
        if inner.connecting {
            if let Some(window) = app.get_webview_window(SIGN_IN_WINDOW) {
                let _ = window.set_focus();
            }
            return Err("Sign-in already open".into());
        }
        if inner.session.is_some() {
            return Err("Already connected".into());
        }
        inner.connecting = true;
        inner.generation += 1;
        inner.generation
    };
    publish(app, state);

    let outcome = run_sign_in(app, state, generation);

    let result = {
        let mut inner = state.lock()?;
        inner.connecting = false;
        match outcome {
            Ok(session) if inner.generation == generation => {
                persist(app, &session);
                inner.session = Some(session);
                Ok(inner.status())
            }
            Ok(_) => Err("Sign-in cancelled".into()),
            Err(error) => Err(error),
        }
    };
    publish(app, state);
    result
}

/// Close the sign-in window; the waiting `sign_in` reports a cancel.
pub fn cancel<R: Runtime>(app: &AppHandle<R>, state: &AccountState) {
    if let Ok(mut inner) = state.lock()
        && inner.connecting
    {
        inner.generation += 1;
    }
    if let Some(window) = app.get_webview_window(SIGN_IN_WINDOW) {
        let _ = window.destroy();
    }
}

/// Blocking. Forget the session and clear the sign-in profile. The in-memory session is
/// dropped first, so a cleanup failure can never leave the app signed in.
pub fn sign_out<R: Runtime>(app: &AppHandle<R>, state: &AccountState) -> Result<Status, String> {
    {
        let mut inner = state.lock()?;
        inner.session = None;
        // Makes an in-flight refresh discard its result.
        inner.generation += 1;
    }
    state.refreshed.notify_all();
    let saved = data_dir(app).and_then(|dir| crate::session_store::delete(&dir).map_err(String::from));
    cancel(app, state);
    // Let an interrupted sign-in notice the closed window before we reuse its label.
    let deadline = Instant::now() + Duration::from_secs(3);
    while state.lock()?.connecting && Instant::now() < deadline {
        std::thread::sleep(Duration::from_millis(100));
    }
    while state.lock()?.refreshing && Instant::now() < deadline {
        std::thread::sleep(Duration::from_millis(100));
    }
    publish(app, state);
    clear_profile(app)?;
    saved?;
    Ok(state.status())
}

/// Blocking. Launch-time restore: load the saved session, then renew it in the background.
pub fn restore<R: Runtime>(app: &AppHandle<R>, state: &AccountState) {
    let Ok(dir) = data_dir(app) else { return };
    match crate::session_store::load(&dir) {
        Ok(Some(saved)) => {
            if let Ok(mut inner) = state.lock()
                && inner.session.is_none()
                && !inner.connecting
            {
                inner.session = Some(Session { header: saved.cookie, sapisid: saved.sapisid });
            }
            publish(app, state);
            // Cookies rotate; a fresh set now saves an "expired" round trip later.
            let _ = refresh(app, state);
        }
        Ok(None) => {}
        Err(error) => eprintln!("[account] restore failed: {error}"),
    }
}

/// Blocking. Renew the session from the sign-in profile without any UI. `Ok(true)` when a
/// fresh session replaced the old one; `Ok(false)` when Google needs the user (password,
/// 2FA), in which case the current session is left as is. Concurrent callers wait on an
/// in-flight renewal instead of failing immediately.
pub fn refresh<R: Runtime>(app: &AppHandle<R>, state: &AccountState) -> Result<bool, String> {
    let generation = {
        let mut inner = state.lock()?;
        if inner.session.is_none() || inner.connecting {
            return Ok(false);
        }
        if inner.refreshing {
            let generation = inner.generation;
            let deadline = Instant::now() + REFRESH_TIMEOUT + Duration::from_secs(2);
            while inner.refreshing && inner.generation == generation {
                let left = deadline.saturating_duration_since(Instant::now());
                if left.is_zero() {
                    return Ok(false);
                }
                inner = state.refreshed.wait_timeout(inner, left).map_err(|_| "Account unavailable".to_string())?.0;
            }
            return Ok(inner.generation == generation && inner.last_refresh_ok && inner.session.is_some());
        }
        inner.refreshing = true;
        inner.last_refresh_ok = false;
        inner.generation
    };
    let outcome = (|| -> Result<Option<Session>, String> {
        let window = open_window(app, false)?;
        let result = (|| {
            let url: Url = SIGN_IN_URL.parse().map_err(|_| "Sign-in unavailable")?;
            window.navigate(url).map_err(|_| "Sign-in unavailable")?;
            let deadline = Instant::now() + REFRESH_TIMEOUT;
            while Instant::now() < deadline {
                std::thread::sleep(POLL_INTERVAL);
                if state.lock()?.generation != generation {
                    return Ok(None);
                }
                if let Some(session) = harvest(&window)? {
                    return Ok(Some(session));
                }
            }
            Ok(None)
        })();
        let _ = window.destroy();
        result
    })();
    let mut inner = state.lock()?;
    inner.refreshing = false;
    let result = match outcome {
        Ok(Some(session)) if inner.generation == generation && inner.session.is_some() => {
            persist(app, &session);
            inner.session = Some(session);
            inner.last_refresh_ok = true;
            Ok(true)
        }
        Ok(_) => Ok(false),
        Err(error) => Err(error),
    };
    state.refreshed.notify_all();
    result
}

fn persist<R: Runtime>(app: &AppHandle<R>, session: &Session) {
    let stored = crate::session_store::Stored { cookie: session.header.clone(), sapisid: session.sapisid.clone() };
    let result = data_dir(app).and_then(|dir| crate::session_store::save(&dir, &stored).map_err(String::from));
    if let Err(error) = result {
        // Still signed in for this run; only remembering it failed.
        eprintln!("[account] {error}");
    }
}

fn data_dir<R: Runtime>(app: &AppHandle<R>) -> Result<std::path::PathBuf, String> {
    app.path().app_local_data_dir().map_err(|_| "Account unavailable".into())
}

fn publish<R: Runtime>(app: &AppHandle<R>, state: &AccountState) {
    let _ = app.emit(STATUS_EVENT, state.status());
}

fn run_sign_in<R: Runtime>(app: &AppHandle<R>, state: &AccountState, generation: u64) -> Result<Session, String> {
    let window = open_window(app, true)?;
    let outcome = wait_for_session(app, state, generation, &window);
    if outcome.is_err() {
        // Do not leave a half-finished Google login behind in the profile.
        let _ = window.clear_all_browsing_data();
    }
    let _ = window.destroy();
    outcome
}

fn wait_for_session<R: Runtime>(
    app: &AppHandle<R>,
    state: &AccountState,
    generation: u64,
    window: &WebviewWindow<R>,
) -> Result<Session, String> {
    // Each interactive sign-in starts from an empty profile, so Google never silently
    // continues an older identity.
    window.clear_all_browsing_data().map_err(|_| "Sign-in unavailable")?;
    let url: Url = SIGN_IN_URL.parse().map_err(|_| "Sign-in unavailable")?;
    window.navigate(url).map_err(|_| "Sign-in unavailable")?;

    let deadline = Instant::now() + SIGN_IN_TIMEOUT;
    loop {
        let open = app.get_webview_window(SIGN_IN_WINDOW).is_some();
        let current = state.lock()?.generation == generation;
        if !open || !current {
            return Err("Sign-in cancelled".into());
        }
        match harvest(window) {
            Ok(Some(session)) => return Ok(session),
            Ok(None) => {}
            // Reading from a window the user just closed fails; that is a cancel.
            Err(_) if app.get_webview_window(SIGN_IN_WINDOW).is_none() => {
                return Err("Sign-in cancelled".into())
            }
            Err(error) => return Err(error),
        }
        if Instant::now() >= deadline {
            return Err("Sign-in timed out".into());
        }
        std::thread::sleep(POLL_INTERVAL);
    }
}

/// Only reads cookies once the window has landed on Music: Google redirects there after
/// a completed sign-in, and only then are the music.youtube.com cookies final.
fn harvest<R: Runtime>(window: &WebviewWindow<R>) -> Result<Option<Session>, String> {
    let on_music = window.url().ok().is_some_and(|url| url.scheme() == "https" && url.host_str() == Some(MUSIC_HOST));
    if !on_music {
        return Ok(None);
    }
    // `cookies()` must not run on the main thread or in a sync command (WebView2 deadlock).
    let cookies = window.cookies().map_err(|_| "Session unavailable")?;
    session_from_cookies(cookies.iter().map(|cookie| (cookie.name(), cookie.value(), cookie.domain())))
        .map_err(Into::into)
}

/// Builds the Cookie header a browser on music.youtube.com would send.
/// `Ok(None)` means "not signed in yet"; `Err` means the cookies are unusable.
fn session_from_cookies<'a>(
    cookies: impl IntoIterator<Item = (&'a str, &'a str, Option<&'a str>)>,
) -> Result<Option<Session>, &'static str> {
    let mut pairs: Vec<(&str, &str)> = Vec::new();
    for (name, value, domain) in cookies {
        let applies = domain.is_some_and(|domain| cookie_applies(MUSIC_HOST, domain));
        if applies && valid_name(name) && valid_value(value) && !pairs.iter().any(|(n, _)| *n == name) {
            pairs.push((name, value));
        }
    }
    let Some(sapisid) = AUTH_COOKIES
        .iter()
        .find_map(|wanted| pairs.iter().find(|(name, _)| name == wanted).map(|(_, value)| *value))
    else {
        return Ok(None);
    };
    let header = pairs.iter().map(|(name, value)| format!("{name}={value}")).collect::<Vec<_>>().join("; ");
    if header.len() > MAX_HEADER_BYTES {
        return Err("Session too large");
    }
    Ok(Some(Session { header, sapisid: sapisid.to_string() }))
}

/// RFC 6265 domain matching: exact host or a parent domain, never a mere suffix.
fn cookie_applies(host: &str, domain: &str) -> bool {
    let domain = domain.trim_start_matches('.').to_ascii_lowercase();
    !domain.is_empty()
        && (host == domain || host.strip_suffix(domain.as_str()).is_some_and(|rest| rest.ends_with('.')))
}

fn valid_name(name: &str) -> bool {
    !name.is_empty()
        && name.bytes().all(|b| b.is_ascii_graphic() && !b"()<>@,;:\\\"/[]?={}".contains(&b))
}

fn valid_value(value: &str) -> bool {
    !value.is_empty() && value.bytes().all(|b| b.is_ascii_graphic() && !b";,\\\"".contains(&b))
}

/// The sign-in page may only travel over HTTPS. `about:blank` is the starting page.
fn allowed_navigation(url: &Url) -> bool {
    url.scheme() == "https" || url.as_str() == "about:blank"
}

/// The window title is drawn by the OS, so the page cannot fake the host shown in it.
fn window_title(url: &Url) -> String {
    match (url.scheme(), url.host_str()) {
        ("https", Some(host)) => format!("Sign in — {host}"),
        _ => "Sign in".into(),
    }
}

fn open_window<R: Runtime>(app: &AppHandle<R>, visible: bool) -> Result<WebviewWindow<R>, String> {
    if let Some(existing) = app.get_webview_window(SIGN_IN_WINDOW) {
        let _ = existing.destroy();
    }
    let blank: Url = "about:blank".parse().map_err(|_| "Sign-in unavailable")?;
    let builder = WebviewWindowBuilder::new(app, SIGN_IN_WINDOW, WebviewUrl::External(blank))
        .title("Sign in")
        .inner_size(480.0, 720.0)
        .min_inner_size(380.0, 520.0)
        .visible(visible)
        .skip_taskbar(!visible)
        .focused(visible)
        .on_navigation(allowed_navigation)
        // Pop-ups would open outside this profile and window; Google sign-in does not need them.
        .on_new_window(|_, _| NewWindowResponse::Deny)
        .on_page_load(|window, payload| {
            if matches!(payload.event(), PageLoadEvent::Started | PageLoadEvent::Finished) {
                let _ = window.set_title(&window_title(payload.url()));
            }
        });
    #[cfg(not(target_os = "macos"))]
    let builder = builder.data_directory(profile_dir(app)?);
    #[cfg(target_os = "macos")]
    let builder = builder.data_store_identifier(PROFILE_ID).user_agent(SAFARI_USER_AGENT);
    builder.build().map_err(|_| "Sign-in unavailable".into())
}

#[cfg(not(target_os = "macos"))]
fn profile_dir<R: Runtime>(app: &AppHandle<R>) -> Result<std::path::PathBuf, String> {
    app.path()
        .app_local_data_dir()
        .map(|dir| dir.join(PROFILE_DIR))
        .map_err(|_| "Sign-in unavailable".into())
}

fn clear_profile<R: Runtime>(app: &AppHandle<R>) -> Result<(), String> {
    #[cfg(not(target_os = "macos"))]
    {
        let dir = profile_dir(app)?;
        if !dir.exists() {
            return Ok(());
        }
    }
    let window = open_window(app, false)?;
    let cleared = window.clear_all_browsing_data();
    // WebView2 and WebKit clear asynchronously; give them a moment before tearing down.
    std::thread::sleep(Duration::from_millis(500));
    let _ = window.destroy();
    cleared.map_err(|_| "Sign-out cleanup incomplete")?;

    #[cfg(not(target_os = "macos"))]
    return remove_profile_dir(&profile_dir(app)?);
    #[cfg(target_os = "macos")]
    Ok(())
}

/// The browser process releases its files shortly after the window goes away.
#[cfg(not(target_os = "macos"))]
fn remove_profile_dir(dir: &std::path::Path) -> Result<(), String> {
    for _ in 0..20 {
        match std::fs::remove_dir_all(dir) {
            Ok(()) => return Ok(()),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(()),
            Err(_) => std::thread::sleep(Duration::from_millis(200)),
        }
    }
    Err("Sign-out cleanup incomplete".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn session(cookies: &[(&str, &str, Option<&str>)]) -> Result<Option<Session>, &'static str> {
        session_from_cookies(cookies.iter().copied())
    }

    #[test]
    fn domain_matching_accepts_parents_and_rejects_lookalikes() {
        assert!(cookie_applies(MUSIC_HOST, ".youtube.com"));
        assert!(cookie_applies(MUSIC_HOST, "youtube.com"));
        assert!(cookie_applies(MUSIC_HOST, "music.youtube.com"));
        assert!(cookie_applies(MUSIC_HOST, ".YouTube.com"));
        assert!(!cookie_applies(MUSIC_HOST, "notyoutube.com"));
        assert!(!cookie_applies(MUSIC_HOST, ".google.com"));
        assert!(!cookie_applies(MUSIC_HOST, "www.youtube.com"));
        assert!(!cookie_applies(MUSIC_HOST, "."));
        assert!(!cookie_applies(MUSIC_HOST, ""));
    }

    #[test]
    fn signed_out_cookies_are_not_a_session() {
        let result = session(&[("VISITOR_INFO1_LIVE", "abc", Some(".youtube.com"))]).unwrap();
        assert!(result.is_none());
    }

    #[test]
    fn builds_header_from_music_cookies_only() {
        let s = session(&[
            ("SID", "one", Some(".youtube.com")),
            ("SAPISID", "secret/A", Some(".youtube.com")),
            ("SAPISID", "google", Some(".google.com")),
            ("NID", "x", Some(".google.com")),
            ("PREF", "f6=40", Some("music.youtube.com")),
            ("HOST", "y", None),
        ])
        .unwrap()
        .unwrap();
        assert_eq!(s.cookie_header(), "SID=one; SAPISID=secret/A; PREF=f6=40");
        assert_eq!(s.sapisid(), "secret/A");
    }

    #[test]
    fn falls_back_to_secure_papisid() {
        let s = session(&[("__Secure-3PAPISID", "p3", Some(".youtube.com"))]).unwrap().unwrap();
        assert_eq!(s.sapisid(), "p3");
    }

    #[test]
    fn rejects_header_injection_and_oversized_sessions() {
        let s = session(&[
            ("SAPISID", "ok", Some(".youtube.com")),
            ("EVIL", "a\r\nX: y", Some(".youtube.com")),
            ("A;B", "v", Some(".youtube.com")),
            ("C", "v;D=w", Some(".youtube.com")),
        ])
        .unwrap()
        .unwrap();
        assert_eq!(s.cookie_header(), "SAPISID=ok");

        let big = "x".repeat(MAX_HEADER_BYTES);
        assert!(session(&[("SAPISID", "ok", Some(".youtube.com")), ("BIG", &big, Some(".youtube.com"))]).is_err());
    }

    #[test]
    fn session_debug_never_prints_secrets() {
        let s = session(&[("SAPISID", "topsecret", Some(".youtube.com"))]).unwrap().unwrap();
        assert!(!format!("{s:?}").contains("topsecret"));
    }

    #[test]
    fn navigation_is_https_only_and_title_shows_host() {
        let ok: Url = "https://accounts.google.com/signin".parse().unwrap();
        let plain: Url = "http://accounts.google.com/".parse().unwrap();
        let file: Url = "file:///etc/passwd".parse().unwrap();
        let blank: Url = "about:blank".parse().unwrap();
        assert!(allowed_navigation(&ok) && allowed_navigation(&blank));
        assert!(!allowed_navigation(&plain) && !allowed_navigation(&file));
        assert_eq!(window_title(&ok), "Sign in — accounts.google.com");
        assert_eq!(window_title(&plain), "Sign in");
    }

    #[test]
    fn status_reflects_state_without_secrets() {
        let mut inner = Inner::default();
        assert_eq!(inner.status().phase, Phase::Disconnected);
        inner.connecting = true;
        assert_eq!(inner.status().phase, Phase::Connecting);
        inner.connecting = false;
        inner.session = session(&[("SAPISID", "s", Some(".youtube.com"))]).unwrap();
        let json = serde_json::to_string(&inner.status()).unwrap();
        assert_eq!(json, r#"{"phase":"connected"}"#);
    }
}

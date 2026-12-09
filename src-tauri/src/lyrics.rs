//! Synced lyrics, fetched at play time from public lyric services.
//!
//! Providers are tried in the user's order and the first one with lyrics wins. Nothing
//! is stored on disk: answers live in a small in-memory cache for the session only.

use serde::Serialize;
use std::collections::HashMap;
use std::io::Read;
use std::sync::{mpsc, Mutex, OnceLock};
use std::time::{Duration, Instant};
use url::Url;

const TIMEOUT: Duration = Duration::from_secs(5);
const MAX_BODY: u64 = 4 * 1024 * 1024;
const CACHE_TTL: Duration = Duration::from_secs(60 * 60);
const MAX_CACHE: usize = 96;
const USER_AGENT: &str = "Malice/0.1 (desktop music player)";
const MUSIXMATCH: &str = "https://apic-desktop.musixmatch.com/ws/1.1";
const MUSIXMATCH_APP: &str = "web-desktop-app-v1.0";
/// The desktop client's anonymous token lasts a while; refetch it after this.
const MUSIXMATCH_TOKEN_TTL: Duration = Duration::from_secs(10 * 60);

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Word {
    pub text: String,
    pub start_ms: u64,
    pub end_ms: u64,
    /// A space follows this word (false inside a word split into syllables).
    pub space: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Line {
    pub text: String,
    pub start_ms: u64,
    pub end_ms: u64,
    /// Word timing, when the source has it.
    pub words: Vec<Word>,
    /// Backing vocals sung over this line.
    pub background: Vec<Word>,
    /// Sung by the second voice in a duet: drawn on the other side.
    pub alternate: bool,
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Sync { Word, Line, None }

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Lyrics {
    /// Shown as "Lyrics from …".
    pub source: String,
    pub sync: Sync,
    pub lines: Vec<Line>,
    pub instrumental: bool,
    /// Songwriters, when the source lists them.
    pub writers: Vec<String>,
}

#[derive(Debug, Clone)]
pub struct Query {
    pub title: String,
    pub artist: String,
    pub album: Option<String>,
    pub duration_sec: u64,
    /// The YouTube video ID, for sources keyed to the exact recording.
    pub video_id: Option<String>,
    /// Sources to ask, in the listener's order. Empty means the default order.
    pub providers: Vec<String>,
}

impl Query {
    fn key(&self) -> String {
        format!("{}\u{1f}{}\u{1f}{}\u{1f}{}", self.title.to_lowercase(), self.artist.to_lowercase(), self.duration_sec,
            self.providers.join(","))
    }

    /// The song as given, then a plainer spelling ("Song (Remastered 2009)" by "A, B"
    /// becomes "Song" by "A"), since lyric sites usually file the original title.
    fn variants(&self) -> Vec<Query> {
        let first = Query { artist: self.artist.split(" \u{2022} ").next().unwrap_or("").trim().to_owned(), ..self.clone() };
        let plain = Query { title: clean_title(&self.title), artist: main_artist(&first.artist), album: None, ..self.clone() };
        let mut out = vec![first];
        if plain.title != out[0].title || plain.artist != out[0].artist { out.push(plain) }
        out
    }
}

/// Drops version notes that lyric sites leave out: remasters, features, "official video" …
pub(crate) fn clean_title(title: &str) -> String {
    const NOTES: [&str; 14] = ["feat", "ft.", "with ", "remaster", "version", "edit", "official", "video", "audio",
        "lyric", "explicit", "mono", "stereo", "visualizer"];
    let noted = |part: &str| { let lower = part.to_lowercase(); NOTES.iter().any(|note| lower.contains(note)) };
    let mut out = String::new();
    let mut rest = title;
    while let Some(open) = rest.find(['(', '[']) {
        let close_char = if rest.as_bytes()[open] == b'(' { ')' } else { ']' };
        let Some(close) = rest[open..].find(close_char) else { break };
        let inner = &rest[open + 1..open + close];
        out.push_str(&rest[..open]);
        if !noted(inner) { out.push_str(&rest[open..open + close + 1]) }
        rest = &rest[open + close + 1..];
    }
    out.push_str(rest);
    let mut out = out.split_whitespace().collect::<Vec<_>>().join(" ");
    if let Some(dash) = out.find(" - ") {
        if noted(&out[dash + 3..]) { out.truncate(dash) }
    }
    let out = out.trim().to_owned();
    if out.is_empty() { title.trim().to_owned() } else { out }
}

/// The lead artist of "A, B & C" or "A feat. B".
pub(crate) fn main_artist(artist: &str) -> String {
    let lower = artist.to_lowercase();
    let cut = [", ", " & ", " x ", " feat", " ft.", " with "].iter().filter_map(|sep| lower.find(sep)).min();
    let lead = cut.map_or(artist, |at| &artist[..at]).trim();
    if lead.is_empty() { artist.trim().to_owned() } else { lead.to_owned() }
}

type Provider = fn(&ureq::Agent, &Query) -> Option<Lyrics>;

/// The default order. Settings can reorder or switch off any of them. All chosen sources
/// are asked at once; the answer comes from the first one in this order that has the song.
pub const PROVIDERS: [(&str, Provider); 6] = [
    ("BiniLyrics", bini_lyrics),
    ("Musixmatch", musixmatch),
    ("Unison", unison),
    ("LRCLIB", lrclib),
    ("BetterLyrics", better_lyrics),
    ("SimpMusic", simp_music),
];
/// Longest wait for the slowest source before settling for what came back.
const OVERALL: Duration = Duration::from_secs(12);

type Cache = HashMap<String, (Instant, Option<Lyrics>)>;
static CACHE: OnceLock<Mutex<Cache>> = OnceLock::new();

pub fn lyrics_for(query: &Query) -> Option<Lyrics> {
    if query.title.trim().is_empty() { return None; }
    let key = query.key();
    let cache = CACHE.get_or_init(|| Mutex::new(HashMap::new()));
    if let Some((at, hit)) = cache.lock().ok()?.get(&key) {
        if at.elapsed() < CACHE_TTL { return hit.clone(); }
    }
    let agent = ureq::AgentBuilder::new().timeout(TIMEOUT).redirects(2).user_agent(USER_AGENT).build();
    let found = ask_all(&agent, query);
    if let Ok(mut entries) = cache.lock() {
        if entries.len() >= MAX_CACHE {
            let oldest = entries.iter().min_by_key(|(_, (at, _))| *at).map(|(k, _)| k.clone());
            if let Some(oldest) = oldest { entries.remove(&oldest); }
        }
        entries.insert(key, (Instant::now(), found.clone()));
    }
    found
}

/// The sources to ask, in order: the listener's choice (unknown names dropped), or all.
pub(crate) fn chosen(names: &[String]) -> Vec<(&'static str, Provider)> {
    if names.is_empty() { return PROVIDERS.to_vec(); }
    let mut out: Vec<(&'static str, Provider)> = Vec::new();
    for name in names {
        if let Some(found) = PROVIDERS.iter().find(|(known, _)| known.eq_ignore_ascii_case(name)) {
            if !out.iter().any(|(n, _)| *n == found.0) { out.push(*found); }
        }
    }
    out
}

/// Every source at once, each trying the plainer spelling if the first finds nothing.
fn ask_all(agent: &ureq::Agent, query: &Query) -> Option<Lyrics> {
    let providers = chosen(&query.providers);
    if providers.is_empty() { return None; }
    let (sender, answers) = mpsc::channel();
    for (index, (_, provider)) in providers.iter().enumerate() {
        let (sender, agent, query, provider) = (sender.clone(), agent.clone(), query.clone(), *provider);
        std::thread::spawn(move || {
            let found = query.variants().iter().find_map(|variant| provider(&agent, variant).filter(usable));
            let _ = sender.send((index, found));
        });
    }
    drop(sender);
    let deadline = Instant::now() + OVERALL;
    let mut results: Vec<Option<Option<Lyrics>>> = (0..providers.len()).map(|_| None).collect();
    loop {
        // Settle as soon as every source ahead of a found answer has come back empty.
        for (index, result) in results.iter().enumerate() {
            match result {
                None => break,
                Some(Some(found)) => return Some(found.clone()),
                Some(None) => if index + 1 == results.len() { return None },
            }
        }
        let wait = deadline.saturating_duration_since(Instant::now());
        match answers.recv_timeout(wait) {
            Ok((index, found)) => {
                if found.is_none() { eprintln!("[lyrics] {}: nothing", providers[index].0) }
                results[index] = Some(found);
            }
            // Out of time (or everyone answered): the best that did come back.
            Err(_) => return results.into_iter().flatten().flatten().next(),
        }
    }
}

fn usable(lyrics: &Lyrics) -> bool {
    lyrics.instrumental || lyrics.lines.iter().any(|line| !line.text.trim().is_empty())
}

// ---- Providers ------------------------------------------------------------------

/// BiniLyrics' catalogue: now at lrc.red, with the old address (which redirects there today)
/// kept as a fallback.
const BINI_ENDPOINTS: [&str; 2] = ["https://lrc.red/api/v1", "https://lyrics-api.binimum.org/"];

/// BiniLyrics: a match lookup that points at a TTML file (Apple Music's lyrics, word-timed
/// where it has them).
fn bini_lyrics(agent: &ureq::Agent, query: &Query) -> Option<Lyrics> {
    let found = BINI_ENDPOINTS.iter().find_map(|base| bini_lookup(agent, base, query))?;
    let target = query.duration_sec as f64;
    let off = |hit: &serde_json::Value| match hit.get("duration").and_then(|v| v.as_f64()) {
        Some(duration) if target > 0.0 => ((duration - target).abs() * 10.0) as u64,
        _ => 0,
    };
    // Closest length first; among equally close, word timing beats line timing.
    let best = found.get("results")?.as_array()?.iter()
        .filter(|hit| hit.get("lyricsUrl").and_then(|v| v.as_str()).is_some())
        .min_by_key(|hit| (off(hit), u8::from(hit.get("timing_type").and_then(|v| v.as_str()) != Some("word"))))?;
    if target > 0.0 && best.get("duration").and_then(|v| v.as_f64()).is_some_and(|d| (d - target).abs() > 6.0) { return None; }
    let ttml_url = best.get("lyricsUrl")?.as_str()?;
    let ttml_url = Url::parse(ttml_url).ok().filter(|u| u.scheme() == "https")?;
    Some(Lyrics { source: "BiniLyrics".into(), ..parse_ttml(&get(agent, ttml_url.as_str())?)? })
}

/// One catalogue search: the matches as JSON, or None if that address didn't answer.
fn bini_lookup(agent: &ureq::Agent, base: &str, query: &Query) -> Option<serde_json::Value> {
    let mut url = Url::parse(base).ok()?;
    {
        let mut pairs = url.query_pairs_mut();
        pairs.append_pair("track", &query.title).append_pair("artist", &query.artist);
        if let Some(album) = &query.album { pairs.append_pair("album", album); }
        if query.duration_sec > 0 { pairs.append_pair("duration", &query.duration_sec.to_string()); }
    }
    serde_json::from_str(&get(agent, url.as_str())?).ok()
}

/// Musixmatch, through its desktop client's API: word timing (richsync) when the song has
/// it, then line timing, then plain text. Anonymous clients now get a guest token that only
/// returns placeholder text, so this uses the listener's own token from Settings when set.
fn musixmatch(agent: &ureq::Agent, query: &Query) -> Option<Lyrics> {
    let token = musixmatch_token(agent)?;
    let mut url = Url::parse(&format!("{MUSIXMATCH}/macro.subtitles.get")).ok()?;
    {
        let mut pairs = url.query_pairs_mut();
        pairs.append_pair("format", "json").append_pair("namespace", "lyrics_richsynced")
            .append_pair("subtitle_format", "lrc").append_pair("app_id", MUSIXMATCH_APP)
            .append_pair("q_track", &query.title).append_pair("q_artist", &query.artist).append_pair("usertoken", &token);
        if let Some(album) = &query.album { pairs.append_pair("q_album", album); }
        if query.duration_sec > 0 { pairs.append_pair("q_duration", &query.duration_sec.to_string()); }
    }
    let payload: serde_json::Value = serde_json::from_str(&get(agent, url.as_str())?).ok()?;
    if payload.pointer("/message/header/status_code").and_then(|v| v.as_u64()) == Some(401) {
        forget_musixmatch_token();
        if user_token().is_some() { eprintln!("[lyrics] Musixmatch refused the saved token"); }
        return None;
    }
    let calls = payload.pointer("/message/body/macro_calls")?;
    let call = |name: &str, path: &str| calls.get(name).and_then(|c| c.pointer(&format!("/message/body{path}"))).cloned();
    let track = call("matcher.track.get", "/track")?;
    let flag = |key: &str| track.get(key).and_then(|v| v.as_u64()) == Some(1);
    let subtitle = call("track.subtitles.get", "/subtitle_list/0/subtitle");
    let writers = subtitle.as_ref().map(writer_names).unwrap_or_default();
    if flag("instrumental") {
        return Some(Lyrics { source: "Musixmatch".into(), sync: Sync::None, lines: Vec::new(), instrumental: true, writers });
    }
    let mut found = None;
    if flag("has_richsync") {
        if let Some(id) = track.get("commontrack_id").and_then(|v| v.as_u64()) {
            found = musixmatch_richsync(agent, &token, id);
        }
    }
    if found.is_none() {
        found = subtitle.as_ref().and_then(|s| s.get("subtitle_body")).and_then(|v| v.as_str())
            .filter(|body| !body.trim().is_empty()).map(parse_lrc);
    }
    if found.is_none() {
        found = call("track.lyrics.get", "/lyrics/lyrics_body").and_then(|v| v.as_str().map(str::to_owned))
            .filter(|body| !body.trim().is_empty()).map(|body| parse_lrc(&body));
    }
    Some(Lyrics { source: "Musixmatch".into(), writers, ..found? })
}

type Token = Option<(Instant, String)>;
static MUSIXMATCH_TOKEN: OnceLock<Mutex<Token>> = OnceLock::new();

fn musixmatch_token(agent: &ureq::Agent) -> Option<String> {
    if let Some(token) = user_token() { return Some(token); }
    let slot = MUSIXMATCH_TOKEN.get_or_init(|| Mutex::new(None));
    if let Some((at, token)) = slot.lock().ok()?.as_ref() {
        if at.elapsed() < MUSIXMATCH_TOKEN_TTL { return Some(token.clone()); }
    }
    let url = format!("{MUSIXMATCH}/token.get?app_id={MUSIXMATCH_APP}&user_language=en");
    let payload: serde_json::Value = serde_json::from_str(&get(agent, &url)?).ok()?;
    let token = payload.pointer("/message/body/user_token")?.as_str()?.to_owned();
    // A guest token (all zeros) gets placeholder text with made-up timing, not lyrics.
    if token.is_empty() || token.len() > 200 || token.contains("UpgradeOnly") || token.bytes().all(|b| b == b'0') { return None; }
    *slot.lock().ok()? = Some((Instant::now(), token.clone()));
    Some(token)
}

// ---- The listener's Musixmatch token ---------------------------------------------
// Kept in the OS credential store (Keychain / Credential Manager), never on disk in plain
// text or in the webview. Read once per session, then held in memory.

const KEYRING_SERVICE: &str = "com.malice.player";
const KEYRING_USER: &str = "musixmatch-user-token";
static USER_TOKEN: OnceLock<Mutex<Option<Option<String>>>> = OnceLock::new();

fn user_token() -> Option<String> {
    let slot = USER_TOKEN.get_or_init(|| Mutex::new(None));
    let mut slot = slot.lock().ok()?;
    if slot.is_none() {
        let stored = keyring::Entry::new(KEYRING_SERVICE, KEYRING_USER).ok().and_then(|e| e.get_password().ok());
        *slot = Some(stored.filter(|t| valid_token(t)));
    }
    slot.clone().flatten()
}

pub(crate) fn valid_token(token: &str) -> bool {
    (16..=200).contains(&token.len()) && token.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
        && !token.bytes().all(|b| b == b'0')
}

/// Saves (or with `None`, clears) the listener's token. Cached answers are dropped so the
/// next song asks again.
pub fn set_user_token(token: Option<&str>) -> Result<(), String> {
    let entry = keyring::Entry::new(KEYRING_SERVICE, KEYRING_USER).map_err(|_| "Credential store unavailable")?;
    match token.map(str::trim) {
        Some(token) => {
            if !valid_token(token) { return Err("That does not look like a Musixmatch token".into()); }
            entry.set_password(token).map_err(|_| "Could not save the token")?;
        }
        None => match entry.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => {}
            Err(_) => return Err("Could not remove the token".into()),
        },
    }
    if let Some(slot) = USER_TOKEN.get() { if let Ok(mut slot) = slot.lock() { *slot = None } }
    forget_musixmatch_token();
    if let Some(cache) = CACHE.get() { if let Ok(mut cache) = cache.lock() { cache.clear() } }
    Ok(())
}

pub fn has_user_token() -> bool { user_token().is_some() }

fn forget_musixmatch_token() {
    if let Some(slot) = MUSIXMATCH_TOKEN.get() { if let Ok(mut slot) = slot.lock() { *slot = None } }
}

fn musixmatch_richsync(agent: &ureq::Agent, token: &str, commontrack: u64) -> Option<Lyrics> {
    let mut url = Url::parse(&format!("{MUSIXMATCH}/track.richsync.get")).ok()?;
    url.query_pairs_mut().append_pair("format", "json").append_pair("app_id", MUSIXMATCH_APP)
        .append_pair("commontrack_id", &commontrack.to_string()).append_pair("usertoken", token);
    let payload: serde_json::Value = serde_json::from_str(&get(agent, url.as_str())?).ok()?;
    parse_richsync(payload.pointer("/message/body/richsync/richsync_body")?.as_str()?)
}

/// Musixmatch richsync: `[{ ts, te, x, l: [{ c, o }] }]`, seconds, `o` relative to `ts`.
pub(crate) fn parse_richsync(body: &str) -> Option<Lyrics> {
    let entries: Vec<serde_json::Value> = serde_json::from_str(body).ok()?;
    let seconds = |v: Option<&serde_json::Value>| v.and_then(|v| v.as_f64()).filter(|s| s.is_finite() && *s >= 0.0);
    let mut lines = Vec::new();
    for entry in &entries {
        let start = seconds(entry.get("ts"))?;
        let end = seconds(entry.get("te")).unwrap_or(start).max(start);
        let chunks: Vec<(f64, &str)> = entry.get("l").and_then(|v| v.as_array()).into_iter().flatten()
            .filter_map(|c| Some((start + seconds(c.get("o")).unwrap_or(0.0), c.get("c")?.as_str()?)))
            .collect();
        let mut words: Vec<Word> = Vec::new();
        for (index, (at, text)) in chunks.iter().enumerate() {
            if text.trim().is_empty() {
                if let Some(last) = words.last_mut() { last.space = true }
                continue;
            }
            let until = chunks[index + 1..].iter().find(|(_, c)| !c.trim().is_empty()).map(|(t, _)| *t).unwrap_or(end);
            words.push(Word { text: text.trim().to_owned(), start_ms: ms(*at), end_ms: ms(until.max(*at)), space: text.ends_with(char::is_whitespace) });
        }
        let text = entry.get("x").and_then(|v| v.as_str()).map(str::trim).filter(|x| !x.is_empty())
            .map(str::to_owned).unwrap_or_else(|| join(&words));
        lines.push(Line { text, start_ms: ms(start), end_ms: ms(end), words, background: Vec::new(), alternate: false });
    }
    (!lines.is_empty()).then(|| Lyrics { source: String::new(), sync: Sync::Word, lines, instrumental: false, writers: Vec::new() })
}

fn ms(seconds: f64) -> u64 { (seconds * 1000.0).round() as u64 }

/// Names under any `writer_name` key, in order, without repeats.
fn writer_names(value: &serde_json::Value) -> Vec<String> {
    fn walk(value: &serde_json::Value, out: &mut Vec<String>) {
        match value {
            serde_json::Value::Object(map) => for (key, item) in map {
                if key == "writer_name" {
                    if let Some(name) = item.as_str().map(str::trim).filter(|n| !n.is_empty() && n.len() < 120) {
                        if !out.iter().any(|known| known == name) { out.push(name.to_owned()) }
                    }
                } else { walk(item, out) }
            },
            serde_json::Value::Array(items) => for item in items { walk(item, out) },
            _ => {}
        }
    }
    let mut out = Vec::new();
    walk(value, &mut out);
    out.truncate(12);
    out
}

/// Unison: a community lyrics database (LRC or TTML).
fn unison(agent: &ureq::Agent, query: &Query) -> Option<Lyrics> {
    let mut url = Url::parse("https://unison.boidu.dev/lyrics").ok()?;
    {
        let mut pairs = url.query_pairs_mut();
        pairs.append_pair("song", &query.title).append_pair("artist", &query.artist);
        if let Some(album) = &query.album { pairs.append_pair("album", album); }
        if query.duration_sec > 0 { pairs.append_pair("duration", &query.duration_sec.to_string()); }
    }
    let payload: serde_json::Value = serde_json::from_str(&get(agent, url.as_str())?).ok()?;
    if payload.get("success").and_then(|v| v.as_bool()) != Some(true) { return None; }
    let data = payload.get("data")?;
    let text = data.get("lyrics")?.as_str()?;
    let parsed = match data.get("format").and_then(|v| v.as_str()).unwrap_or("lrc") {
        "ttml" => parse_ttml(text)?,
        _ => parse_lrc(text),
    };
    Some(Lyrics { source: "Unison".into(), ..parsed })
}

/// BetterLyrics: community TTML lyrics with line and often word timing.
fn better_lyrics(agent: &ureq::Agent, query: &Query) -> Option<Lyrics> {
    let mut url = Url::parse("https://lyrics-api.boidu.dev/getLyrics").ok()?;
    {
        let mut pairs = url.query_pairs_mut();
        pairs.append_pair("s", &query.title).append_pair("a", &query.artist);
        if let Some(album) = &query.album { pairs.append_pair("al", album); }
        if query.duration_sec > 0 { pairs.append_pair("d", &query.duration_sec.to_string()); }
    }
    let payload: serde_json::Value = serde_json::from_str(&get(agent, url.as_str())?).ok()?;
    let ttml = payload.get("ttml")?.as_str()?;
    Some(Lyrics { source: "BetterLyrics".into(), ..parse_ttml(ttml)? })
}

/// SimpMusic: community LRC keyed to the exact YouTube video, so never another recording.
fn simp_music(agent: &ureq::Agent, query: &Query) -> Option<Lyrics> {
    let id = query.video_id.as_deref().filter(|id| id.len() == 11 && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_'))?;
    let payload: serde_json::Value = serde_json::from_str(&get(agent, &format!("https://api-lyrics.simpmusic.org/v1/{id}"))?).ok()?;
    let best = payload.get("data")?.as_array()?.iter()
        .filter(|entry| entry.get("syncedLyrics").and_then(|v| v.as_str()).is_some_and(|s| !s.trim().is_empty()))
        .max_by_key(|entry| entry.get("vote").and_then(|v| v.as_i64()).unwrap_or(0))?;
    Some(Lyrics { source: "SimpMusic".into(), ..parse_lrc(best.get("syncedLyrics")?.as_str()?) })
}

/// LRCLIB: open database of LRC lyrics. Exact match first, then the closest search hit.
fn lrclib(agent: &ureq::Agent, query: &Query) -> Option<Lyrics> {
    let mut url = Url::parse("https://lrclib.net/api/get").ok()?;
    {
        let mut pairs = url.query_pairs_mut();
        pairs.append_pair("track_name", &query.title).append_pair("artist_name", &query.artist);
        if let Some(album) = &query.album { pairs.append_pair("album_name", album); }
        if query.duration_sec > 0 { pairs.append_pair("duration", &query.duration_sec.to_string()); }
    }
    let exact = get(agent, url.as_str()).and_then(|body| serde_json::from_str::<serde_json::Value>(&body).ok());
    let record = exact.or_else(|| {
        let mut url = Url::parse("https://lrclib.net/api/search").ok()?;
        url.query_pairs_mut().append_pair("track_name", &query.title).append_pair("artist_name", &query.artist);
        let hits: serde_json::Value = serde_json::from_str(&get(agent, url.as_str())?).ok()?;
        let target = query.duration_sec as f64;
        hits.as_array()?.iter()
            .filter(|hit| target <= 0.0 || hit.get("duration").and_then(|d| d.as_f64()).is_some_and(|d| (d - target).abs() <= 4.0))
            .max_by_key(|hit| hit.get("syncedLyrics").and_then(|v| v.as_str()).is_some())
            .cloned()
    })?;
    Some(Lyrics { source: "LRCLIB".into(), ..parse_lrclib(&record)? })
}

fn get(agent: &ureq::Agent, url: &str) -> Option<String> {
    let response = agent.get(url).call().ok()?;
    let mut body = String::new();
    response.into_reader().take(MAX_BODY + 1).read_to_string(&mut body).ok()?;
    (body.len() as u64 <= MAX_BODY).then_some(body)
}

// ---- Formats --------------------------------------------------------------------

fn parse_lrclib(record: &serde_json::Value) -> Option<Lyrics> {
    if record.get("instrumental").and_then(|v| v.as_bool()) == Some(true) {
        return Some(Lyrics { source: String::new(), sync: Sync::None, lines: Vec::new(), instrumental: true, writers: Vec::new() });
    }
    if let Some(synced) = record.get("syncedLyrics").and_then(|v| v.as_str()).filter(|s| !s.trim().is_empty()) {
        return Some(parse_lrc(synced));
    }
    record.get("plainLyrics").and_then(|v| v.as_str()).filter(|s| !s.trim().is_empty()).map(parse_lrc)
}

/// LRC with optional enhanced word tags (`<mm:ss.xx>`). Untimed text becomes plain lyrics.
pub(crate) fn parse_lrc(text: &str) -> Lyrics {
    let mut timed: Vec<(u64, String)> = Vec::new();
    let mut plain: Vec<String> = Vec::new();
    for raw in text.lines() {
        let mut rest = raw.trim();
        let mut stamps = Vec::new();
        while let Some(inner) = rest.strip_prefix('[') {
            let Some(close) = inner.find(']') else { break };
            match clock(&inner[..close]) {
                Some(ms) => stamps.push(ms),
                None if stamps.is_empty() => { rest = ""; break } // [ar:], [ti:] … metadata
                None => break,
            }
            rest = inner[close + 1..].trim_start();
        }
        if stamps.is_empty() {
            if !rest.is_empty() { plain.push(rest.to_owned()); }
            continue;
        }
        for ms in stamps { timed.push((ms, rest.to_owned())); }
    }
    if timed.is_empty() {
        let lines = plain.into_iter().map(|text| Line {
            text, start_ms: 0, end_ms: 0, words: Vec::new(), background: Vec::new(), alternate: false,
        }).collect();
        return Lyrics { source: String::new(), sync: Sync::None, lines, instrumental: false, writers: Vec::new() };
    }
    timed.sort_by_key(|(ms, _)| *ms);
    let mut lines = Vec::with_capacity(timed.len());
    let mut word_synced = false;
    for (index, (start, body)) in timed.iter().enumerate() {
        let end = timed.get(index + 1).map(|(next, _)| *next).unwrap_or(start + 5_000).max(*start);
        let words = enhanced_words(body, end);
        word_synced |= !words.is_empty();
        let text = if words.is_empty() { body.clone() } else { join(&words) };
        lines.push(Line { text, start_ms: *start, end_ms: end, words, background: Vec::new(), alternate: false });
    }
    Lyrics { source: String::new(), sync: if word_synced { Sync::Word } else { Sync::Line }, lines, instrumental: false, writers: Vec::new() }
}

/// `<00:01.20>Some <00:01.60>words` → timed words.
fn enhanced_words(body: &str, line_end: u64) -> Vec<Word> {
    if !body.contains('<') { return Vec::new(); }
    let mut marks: Vec<(u64, String)> = Vec::new();
    let mut rest = body;
    while let Some(open) = rest.find('<') {
        let Some(close) = rest[open..].find('>') else { break };
        let Some(ms) = clock(&rest[open + 1..open + close]) else { break };
        rest = &rest[open + close + 1..];
        let text_end = rest.find('<').unwrap_or(rest.len());
        marks.push((ms, rest[..text_end].to_owned()));
        rest = &rest[text_end..];
    }
    let mut words = Vec::new();
    for (index, (start, text)) in marks.iter().enumerate() {
        if text.trim().is_empty() { continue; }
        let end = marks.get(index + 1).map(|(next, _)| *next).unwrap_or(line_end).max(*start);
        words.push(Word { text: text.trim().to_owned(), start_ms: *start, end_ms: end, space: text.ends_with(char::is_whitespace) });
    }
    words
}

/// Apple-style TTML: `<p>` lines with `<span>` words, `x-bg` backing vocals, duet agents.
pub(crate) fn parse_ttml(text: &str) -> Option<Lyrics> {
    let doc = roxmltree::Document::parse(text).ok()?;
    let attr = |node: roxmltree::Node, name: &str| node.attributes().find(|a| a.name() == name).map(|a| a.value().to_owned());
    // The first agent named is the lead voice; anything else sings on the other side.
    let lead = doc.descendants().filter(|n| n.tag_name().name() == "p").find_map(|p| attr(p, "agent"));
    let mut lines = Vec::new();
    let mut word_synced = false;
    for p in doc.descendants().filter(|n| n.is_element() && n.tag_name().name() == "p") {
        let start = attr(p, "begin").and_then(|v| clock(&v));
        let end = attr(p, "end").and_then(|v| clock(&v));
        let mut words = Vec::new();
        let mut background = Vec::new();
        let mut loose = String::new();
        for child in p.children() {
            if child.is_text() {
                let value = child.text().unwrap_or("");
                if value.trim().is_empty() {
                    if let Some(last) = words.last_mut() { mark_space(last, value) }
                } else {
                    loose.push_str(value);
                }
                continue;
            }
            if !child.is_element() || child.tag_name().name() != "span" { continue; }
            match attr(child, "role").as_deref() {
                Some("x-bg") => collect_spans(child, &mut background, &attr),
                Some(role) if role.starts_with("x-") => {} // translations, romanization
                _ => {
                    if let Some(word) = span_word(child, &attr) { words.push(word) } else { loose.push_str(&inner_text(child)) }
                }
            }
        }
        let alternate = matches!((&lead, attr(p, "agent")), (Some(lead), Some(agent)) if *lead != agent);
        word_synced |= !words.is_empty();
        let text = if words.is_empty() { loose.split_whitespace().collect::<Vec<_>>().join(" ") } else { join(&words) };
        let start_ms = start.or_else(|| words.first().map(|w| w.start_ms)).unwrap_or(0);
        let end_ms = end.or_else(|| words.last().map(|w| w.end_ms)).unwrap_or(start_ms).max(start_ms);
        lines.push(Line { text, start_ms, end_ms, words, background, alternate });
    }
    if lines.is_empty() { return None; }
    let timed = lines.iter().any(|line| line.end_ms > 0);
    let sync = if word_synced { Sync::Word } else if timed { Sync::Line } else { Sync::None };
    Some(Lyrics { source: String::new(), sync, lines, instrumental: false, writers: Vec::new() })
}

fn collect_spans(node: roxmltree::Node, out: &mut Vec<Word>, attr: &dyn Fn(roxmltree::Node, &str) -> Option<String>) {
    for child in node.children() {
        if child.is_text() {
            if let Some(last) = out.last_mut() { mark_space(last, child.text().unwrap_or("")) }
        } else if child.is_element() && child.tag_name().name() == "span" {
            if let Some(word) = span_word(child, attr) { out.push(word) }
        }
    }
}

fn span_word(span: roxmltree::Node, attr: &dyn Fn(roxmltree::Node, &str) -> Option<String>) -> Option<Word> {
    let start = clock(&attr(span, "begin")?)?;
    let end = attr(span, "end").and_then(|v| clock(&v)).unwrap_or(start).max(start);
    let raw = inner_text(span);
    let text = raw.trim();
    if text.is_empty() { return None; }
    Some(Word { text: text.to_owned(), start_ms: start, end_ms: end, space: raw.ends_with(char::is_whitespace) })
}

fn mark_space(word: &mut Word, between: &str) {
    if between.chars().any(char::is_whitespace) { word.space = true }
}

fn inner_text(node: roxmltree::Node) -> String {
    node.descendants().filter(|n| n.is_text()).filter_map(|n| n.text()).collect()
}

fn join(words: &[Word]) -> String {
    let mut text = String::new();
    for (index, word) in words.iter().enumerate() {
        text.push_str(&word.text);
        if word.space && index + 1 < words.len() { text.push(' ') }
    }
    text
}

/// `1:02.5`, `01:02:03.250`, `62.5`, `62.5s` → milliseconds.
pub(crate) fn clock(value: &str) -> Option<u64> {
    let value = value.trim().trim_end_matches('s');
    if value.is_empty() || !value.bytes().all(|b| b.is_ascii_digit() || b == b':' || b == b'.') { return None; }
    let mut total = 0.0f64;
    for part in value.split(':') {
        total = total * 60.0 + part.parse::<f64>().ok()?;
    }
    (total.is_finite() && total >= 0.0).then(|| (total * 1000.0).round() as u64)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn provider_choice_keeps_order_and_drops_unknown_names() {
        let names: Vec<&str> = chosen(&[]).iter().map(|(n, _)| *n).collect();
        assert_eq!(names.len(), PROVIDERS.len());
        let picked: Vec<&str> = chosen(&["lrclib".into(), "Nope".into(), "Musixmatch".into(), "LRCLIB".into()])
            .iter().map(|(n, _)| *n).collect();
        assert_eq!(picked, ["LRCLIB", "Musixmatch"]);
    }

    #[test]
    fn musixmatch_tokens_are_checked() {
        assert!(valid_token("2203269256ff7abcb649269df00e14c833dbf4ddfb5b36a1aae8b0"));
        assert!(!valid_token("short"));
        assert!(!valid_token(&"0".repeat(54)));
        assert!(!valid_token("has spaces in it which is wrong"));
    }

    #[test]
    fn plainer_spellings() {
        assert_eq!(clean_title("Song (Remastered 2009)"), "Song");
        assert_eq!(clean_title("Song (feat. Someone) [Official Video]"), "Song");
        assert_eq!(clean_title("Song - 2011 Remaster"), "Song");
        assert_eq!(clean_title("Song (Part 2)"), "Song (Part 2)");
        assert_eq!(clean_title("Hold On - Part Two"), "Hold On - Part Two");
        assert_eq!(main_artist("A, B & C"), "A");
        assert_eq!(main_artist("A feat. B"), "A");
        assert_eq!(main_artist("Simon & Garfunkel"), "Simon");
        let query = Query { title: "Song (Live)".into(), artist: "Band \u{2022} 2.4B plays".into(), album: None, duration_sec: 1, video_id: None, providers: Vec::new() };
        let variants = query.variants();
        assert_eq!(variants[0].artist, "Band");
        assert_eq!(variants.len(), 1);
    }

    #[test]
    fn clocks() {
        assert_eq!(clock("1:02.5"), Some(62_500));
        assert_eq!(clock("01:00:01.250"), Some(3_601_250));
        assert_eq!(clock("4.2s"), Some(4_200));
        assert_eq!(clock("ar"), None);
    }

    #[test]
    fn lrc_lines_and_metadata() {
        let parsed = parse_lrc("[ar:someone]\n[00:01.00]line one\n[00:03.50][00:09.00]line two\n");
        assert_eq!(parsed.sync, Sync::Line);
        let starts: Vec<_> = parsed.lines.iter().map(|l| (l.start_ms, l.text.as_str())).collect();
        assert_eq!(starts, vec![(1_000, "line one"), (3_500, "line two"), (9_000, "line two")]);
        assert_eq!(parsed.lines[0].end_ms, 3_500);
    }

    #[test]
    fn enhanced_lrc_has_words() {
        let parsed = parse_lrc("[00:01.00]<00:01.00>alpha <00:01.40>beta\n[00:02.00]gamma");
        assert_eq!(parsed.sync, Sync::Word);
        let words = &parsed.lines[0].words;
        assert_eq!((words[0].text.as_str(), words[0].end_ms, words[0].space), ("alpha", 1_400, true));
        assert_eq!((words[1].text.as_str(), words[1].end_ms), ("beta", 2_000));
        assert_eq!(parsed.lines[0].text, "alpha beta");
    }

    #[test]
    fn plain_text_is_unsynced() {
        let parsed = parse_lrc("first\nsecond");
        assert_eq!(parsed.sync, Sync::None);
        assert_eq!(parsed.lines.len(), 2);
    }

    #[test]
    fn ttml_words_background_and_duets() {
        let ttml = r#"<tt xmlns="http://www.w3.org/ns/ttml" xmlns:ttm="http://www.w3.org/ns/ttml#metadata"><body><div>
          <p begin="1.0" end="3.0" ttm:agent="v1"><span begin="1.0" end="1.5">al</span><span begin="1.5" end="2.0">pha</span> <span begin="2.0" end="3.0">beta</span><span ttm:role="x-bg"><span begin="2.2" end="2.8">(echo)</span></span></p>
          <p begin="0:04.000" end="0:05.000" ttm:agent="v2">gamma delta</p>
        </div></body></tt>"#;
        let parsed = parse_ttml(ttml).unwrap();
        assert_eq!(parsed.sync, Sync::Word);
        assert_eq!(parsed.lines[0].text, "alpha beta");
        assert_eq!(parsed.lines[0].background[0].text, "(echo)");
        assert!(!parsed.lines[0].alternate);
        assert!(parsed.lines[1].alternate);
        assert_eq!((parsed.lines[1].text.as_str(), parsed.lines[1].start_ms), ("gamma delta", 4_000));
    }

    #[test]
    fn richsync_words() {
        let body = r#"[{"ts":1.0,"te":3.0,"x":"alpha beta","l":[{"c":"alpha","o":0},{"c":" ","o":0.4},{"c":"beta","o":0.5}]}]"#;
        let parsed = parse_richsync(body).unwrap();
        let words: Vec<_> = parsed.lines[0].words.iter().map(|w| (w.text.as_str(), w.start_ms, w.end_ms, w.space)).collect();
        assert_eq!(words, vec![("alpha", 1_000, 1_500, true), ("beta", 1_500, 3_000, false)]);
        assert_eq!(parsed.lines[0].text, "alpha beta");
    }

    #[test]
    fn writer_names_are_collected_once() {
        let value = json!({ "writer_list": [{ "writer": { "writer_name": "A" } }, { "writer": { "writer_name": "A" } }, { "writer": { "writer_name": "B" } }] });
        assert_eq!(writer_names(&value), vec!["A", "B"]);
    }

    #[test]
    fn lrclib_instrumental_and_fallbacks() {
        assert!(parse_lrclib(&json!({ "instrumental": true })).unwrap().instrumental);
        let synced = parse_lrclib(&json!({ "syncedLyrics": "[00:01.00]one", "plainLyrics": "one" })).unwrap();
        assert_eq!(synced.sync, Sync::Line);
        assert_eq!(parse_lrclib(&json!({ "plainLyrics": "one" })).unwrap().sync, Sync::None);
        assert!(parse_lrclib(&json!({})).is_none());
    }
}

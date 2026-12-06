//! Progressive YouTube audio: download a resolved googlevideo URL in parallel 1 MiB
//! ranges straight into the cache file, while the media server serves the part that has
//! already arrived. Playback starts after the first chunk instead of the whole song.
//!
//! The file is written under its final cache name (`<id>.<ext>`) next to a
//! `<id>.<ext>.partial` marker. The marker is removed when the download completes, so a
//! cache hit is "file exists and no marker". No rename is needed, which matters on
//! Windows where the webview may hold the file open.

use std::fs::{File, OpenOptions};
use std::io::{self, Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, Instant};

pub const CHUNK: u64 = 1 << 20;
const WORKERS: usize = 4;
const RETRIES: usize = 2;
const MAX_TOTAL: u64 = 512 * 1024 * 1024;
/// How long a reader waits for bytes that have not arrived yet.
const READ_WAIT: Duration = Duration::from_secs(30);
/// Request headers yt-dlp / the fast path may ask us to send. Anything else is dropped.
const ALLOWED_HEADERS: &[&str] = &["user-agent", "accept", "accept-language", "origin", "referer"];
pub const AUDIO_EXTS: &[&str] = &["m4a", "webm", "opus", "mp4"];

/// Where to fetch a track's audio. Built by the yt-dlp or fast resolvers.
#[derive(Clone)]
pub struct StreamInfo {
    pub url: String,
    pub ext: String,
    pub headers: Vec<(String, String)>,
    pub size: Option<u64>,
}

impl std::fmt::Debug for StreamInfo {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        // Signed URLs are bearer tokens for the stream; never print them.
        write!(f, "StreamInfo({}, {:?} bytes)", self.ext, self.size)
    }
}

/// A file being filled in by the download workers.
pub struct Growing {
    pub path: PathBuf,
    pub total: u64,
    state: Mutex<Progress>,
    changed: Condvar,
}

struct Progress {
    done: Vec<bool>,
    /// Chunks a worker has started (done or in flight), so no two fetch the same one.
    taken: Vec<bool>,
    /// The chunk a reader is waiting on. Workers fetch from here first, so a seek past
    /// the downloaded part plays as soon as that part arrives instead of after
    /// everything before it.
    wanted: usize,
    /// Bytes from 0 that are complete and readable.
    contiguous: u64,
    failed: bool,
}

impl Growing {
    fn new(path: PathBuf, total: u64) -> Self {
        let chunks = total.div_ceil(CHUNK) as usize;
        Self { path, total, state: Mutex::new(Progress {
            done: vec![false; chunks], taken: vec![false; chunks], wanted: 0, contiguous: 0, failed: false,
        }), changed: Condvar::new() }
    }

    /// The next chunk for a worker: the first untaken one at or after `wanted`, else the
    /// first untaken one overall. `None` when everything is taken or the download failed.
    fn next_chunk(&self) -> Option<usize> {
        let mut state = self.state.lock().ok()?;
        if state.failed { return None; }
        let from = state.wanted.min(state.taken.len());
        let index = (from..state.taken.len()).chain(0..from).find(|&i| !state.taken[i])?;
        state.taken[index] = true;
        Some(index)
    }

    fn mark_done(&self, index: usize) {
        let mut state = self.state.lock().expect("stream state");
        state.done[index] = true;
        let first_missing = state.done.iter().position(|done| !done).unwrap_or(state.done.len());
        state.contiguous = (first_missing as u64 * CHUNK).min(self.total);
        self.changed.notify_all();
    }

    fn fail(&self) {
        self.state.lock().expect("stream state").failed = true;
        self.changed.notify_all();
    }

    pub fn failed(&self) -> bool {
        self.state.lock().map(|s| s.failed).unwrap_or(true)
    }

    pub fn complete(&self) -> bool {
        self.state.lock().map(|s| s.contiguous >= self.total).unwrap_or(false)
    }

    /// Blocks until byte `pos` is readable. Returns the end of the downloaded run that
    /// contains `pos` (an absolute offset), so reads never cross into a missing chunk.
    fn wait_for(&self, pos: u64) -> io::Result<u64> {
        let deadline = Instant::now() + READ_WAIT;
        let index = (pos / CHUNK) as usize;
        let mut state = self.state.lock().expect("stream state");
        if index < state.done.len() && !state.done[index] { state.wanted = index; }
        loop {
            if state.contiguous > pos { return Ok(state.contiguous); }
            if index < state.done.len() && state.done[index] {
                let run_end = (index..state.done.len()).find(|&i| !state.done[i]).unwrap_or(state.done.len());
                return Ok((run_end as u64 * CHUNK).min(self.total));
            }
            if state.failed { return Err(io::Error::other("stream download failed")); }
            let left = deadline.saturating_duration_since(Instant::now());
            if left.is_zero() { return Err(io::Error::new(io::ErrorKind::TimedOut, "stream stalled")); }
            state = self.changed.wait_timeout(state, left).expect("stream state").0;
        }
    }

    /// A reader for `[start, start + len)` that waits for missing bytes.
    pub fn reader(self: &Arc<Self>, start: u64, len: u64) -> io::Result<GrowingReader> {
        let mut file = File::open(&self.path)?;
        file.seek(SeekFrom::Start(start))?;
        Ok(GrowingReader { growing: Arc::clone(self), file, pos: start, end: start + len })
    }
}

pub struct GrowingReader {
    growing: Arc<Growing>,
    file: File,
    pos: u64,
    end: u64,
}

impl Read for GrowingReader {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        if self.pos >= self.end || buf.is_empty() { return Ok(0); }
        let ready = self.growing.wait_for(self.pos)?;
        let max = (ready.min(self.end) - self.pos).min(buf.len() as u64) as usize;
        let read = self.file.read(&mut buf[..max])?;
        self.pos += read as u64;
        Ok(read)
    }
}

/// Finished downloads only: `<id>.<ext>` present and no `.partial` marker.
pub fn cached_file(cache_dir: &Path, video_id: &str) -> Option<PathBuf> {
    AUDIO_EXTS.iter().map(|ext| cache_dir.join(format!("{video_id}.{ext}")))
        .find(|path| path.is_file() && !marker(path).exists())
}

fn marker(path: &Path) -> PathBuf {
    let mut name = path.as_os_str().to_owned();
    name.push(".partial");
    PathBuf::from(name)
}

/// Fetch the first chunk (which also tells us the size), then hand the rest to background
/// workers. Returns once there is something to play. An `Err` here means nothing usable
/// was downloaded, so the caller can fall back to another resolver.
pub fn start(info: &StreamInfo, cache_dir: &Path, video_id: &str) -> Result<Arc<Growing>, String> {
    if !AUDIO_EXTS.contains(&info.ext.as_str()) { return Err("unexpected stream container".into()); }
    start_named(info, cache_dir, video_id)
}

/// Music videos: `<id>.video.<ext>`, so they never satisfy an audio cache lookup.
pub fn start_video(info: &StreamInfo, cache_dir: &Path, video_id: &str) -> Result<Arc<Growing>, String> {
    if !VIDEO_EXTS.contains(&info.ext.as_str()) { return Err("unexpected video container".into()); }
    start_named(info, cache_dir, &format!("{video_id}.{VIDEO_STEM}"))
}

pub const VIDEO_EXTS: &[&str] = &["mp4", "webm"];
/// Bumped when video quality rules change, so older low-resolution copies are not reused.
const VIDEO_STEM: &str = "video-hd";

pub fn cached_video(cache_dir: &Path, video_id: &str) -> Option<PathBuf> {
    VIDEO_EXTS.iter().map(|ext| cache_dir.join(format!("{video_id}.{VIDEO_STEM}.{ext}")))
        .find(|path| path.is_file() && !marker(path).exists())
}

fn start_named(info: &StreamInfo, cache_dir: &Path, stem: &str) -> Result<Arc<Growing>, String> {
    let video_id = stem;
    let url = validate_stream_url(&info.url)?;
    let headers: Vec<(String, String)> = info.headers.iter()
        .filter(|(name, value)| ALLOWED_HEADERS.contains(&name.to_ascii_lowercase().as_str())
            && !value.chars().any(char::is_control) && value.len() < 1024)
        .cloned().collect();
    let agent = ureq::AgentBuilder::new().timeout_connect(Duration::from_secs(8))
        .timeout_read(Duration::from_secs(15)).redirects(2).build();

    let (first, total) = fetch_range(&agent, &url, &headers, 0, CHUNK - 1, info.size)?;
    if total == 0 || total > MAX_TOTAL { return Err("unexpected stream size".into()); }
    // Some URLs serve the first range and then answer 403 to the rest. Check a byte past
    // the first chunk now, so the caller can fall back before playback starts and dies.
    if total > CHUNK {
        let probe = (total - 1).min(CHUNK * 2);
        fetch_range(&agent, &url, &headers, probe, probe, Some(total))
            .map_err(|error| format!("stream rejected after first chunk: {error}"))?;
    }

    let path = cache_dir.join(format!("{video_id}.{}", info.ext));
    let marker_path = marker(&path);
    File::create(&marker_path).map_err(|e| format!("stream marker: {e}"))?;
    let mut file = OpenOptions::new().create(true).write(true).truncate(true).open(&path)
        .map_err(|e| format!("stream file: {e}"))?;
    file.set_len(total).map_err(|e| format!("stream file: {e}"))?;
    file.write_all(&first).map_err(|e| format!("stream file: {e}"))?;
    drop(file);

    let growing = Arc::new(Growing::new(path, total));
    if let Ok(mut state) = growing.state.lock() { state.taken[0] = true; }
    growing.mark_done(0);
    let chunks = growing.state.lock().expect("stream state").done.len();
    if chunks == 1 {
        let _ = std::fs::remove_file(&marker_path);
        return Ok(growing);
    }

    // Workers take chunks from the front, unless a reader has asked for a later one (a seek).
    let remaining = Arc::new(AtomicUsize::new(WORKERS.min(chunks - 1)));
    for _ in 0..WORKERS.min(chunks - 1) {
        let (growing, remaining, agent, url, headers, marker_path) = (Arc::clone(&growing),
            Arc::clone(&remaining), agent.clone(), url.clone(), headers.clone(), marker_path.clone());
        std::thread::spawn(move || {
            let worker = || -> Result<(), String> {
                let mut file = OpenOptions::new().write(true).open(&growing.path).map_err(|e| e.to_string())?;
                while let Some(index) = growing.next_chunk() {
                    let start = index as u64 * CHUNK;
                    let end = (start + CHUNK).min(growing.total) - 1;
                    let (bytes, _) = fetch_range(&agent, &url, &headers, start, end, Some(growing.total))?;
                    file.seek(SeekFrom::Start(start)).and_then(|_| file.write_all(&bytes)).map_err(|e| e.to_string())?;
                    growing.mark_done(index);
                }
                Ok(())
            };
            if let Err(error) = worker() {
                eprintln!("[stream] chunk failed: {error}");
                growing.fail();
            }
            if remaining.fetch_sub(1, Ordering::SeqCst) == 1 {
                if growing.complete() {
                    let _ = std::fs::remove_file(&marker_path);
                } else {
                    // Leave no half file that a later cache check could mistake for complete.
                    let _ = std::fs::remove_file(&growing.path);
                    let _ = std::fs::remove_file(&marker_path);
                }
            }
        });
    }
    Ok(growing)
}

/// Returns the bytes and the total size of the resource.
fn fetch_range(agent: &ureq::Agent, url: &url::Url, headers: &[(String, String)], start: u64, end: u64,
    known_total: Option<u64>) -> Result<(Vec<u8>, u64), String> {
    let mut last = String::new();
    for _ in 0..=RETRIES {
        let mut request = agent.get(url.as_str()).set("Range", &format!("bytes={start}-{end}"));
        for (name, value) in headers { request = request.set(name, value); }
        match request.call() {
            Ok(response) => {
                let total = response.header("Content-Range")
                    .and_then(|v| v.rsplit('/').next()).and_then(|v| v.trim().parse::<u64>().ok())
                    .or(known_total)
                    .or_else(|| response.header("Content-Length").and_then(|v| v.parse().ok()))
                    .unwrap_or(0);
                let want = end - start + 1;
                let mut bytes = Vec::with_capacity(want as usize);
                response.into_reader().take(want).read_to_end(&mut bytes).map_err(|e| e.to_string())?;
                let expected = want.min(total.saturating_sub(start));
                if bytes.len() as u64 == expected { return Ok((bytes, total)); }
                last = "short read".into();
            }
            Err(ureq::Error::Status(code, _)) => {
                // 403/404 will not get better by retrying: the URL is dead.
                if code == 403 || code == 404 || code == 410 { return Err(format!("stream HTTP {code}")); }
                last = format!("stream HTTP {code}");
            }
            Err(_) => last = "stream network error".into(),
        }
    }
    Err(last)
}

fn validate_stream_url(raw: &str) -> Result<url::Url, String> {
    let url = url::Url::parse(raw).map_err(|_| "invalid stream URL")?;
    let host = url.host_str().unwrap_or("").to_ascii_lowercase();
    if url.scheme() != "https" || !url.username().is_empty() || url.port().is_some()
        || !(host.ends_with(".googlevideo.com") || host.ends_with(".youtube.com")) {
        return Err("stream host not allowed".into());
    }
    Ok(url)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("malice-stream-{name}-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn a_seek_moves_the_download_to_the_wanted_chunk() {
        let dir = temp("seek");
        let path = dir.join("s.mp4");
        std::fs::write(&path, vec![1u8; (CHUNK * 6) as usize]).unwrap();
        let growing = Arc::new(Growing::new(path, CHUNK * 6));
        growing.state.lock().unwrap().taken[0] = true;
        growing.mark_done(0);
        assert_eq!(growing.next_chunk(), Some(1));
        // A reader seeks into chunk 4 while chunks 2..5 are still missing.
        let waiting = Arc::clone(&growing);
        let reader = std::thread::spawn(move || waiting.wait_for(CHUNK * 4 + 10));
        std::thread::sleep(Duration::from_millis(30));
        assert_eq!(growing.next_chunk(), Some(4));
        growing.mark_done(4);
        // Readable up to the end of chunk 4, though chunks 1..3 are not done.
        assert_eq!(reader.join().unwrap().unwrap(), CHUNK * 5);
        assert_eq!(growing.next_chunk(), Some(5));
        assert_eq!(growing.next_chunk(), Some(2));
        assert_eq!(growing.next_chunk(), Some(3));
        assert_eq!(growing.next_chunk(), None);
    }

    #[test]
    fn readable_prefix_grows_only_through_contiguous_chunks() {
        let growing = Growing::new(PathBuf::from("x"), CHUNK * 3 + 10);
        growing.mark_done(2);
        assert_eq!(growing.state.lock().unwrap().contiguous, 0);
        growing.mark_done(0);
        assert_eq!(growing.state.lock().unwrap().contiguous, CHUNK);
        growing.mark_done(1);
        growing.mark_done(3);
        assert_eq!(growing.state.lock().unwrap().contiguous, CHUNK * 3 + 10);
        assert!(growing.complete());
    }

    #[test]
    fn reader_waits_for_bytes_and_stops_on_failure() {
        let dir = temp("reader");
        let path = dir.join("a.m4a");
        std::fs::write(&path, vec![7u8; (CHUNK * 2) as usize]).unwrap();
        let growing = Arc::new(Growing::new(path, CHUNK * 2));
        growing.mark_done(0);
        let background = Arc::clone(&growing);
        let writer = std::thread::spawn(move || { std::thread::sleep(Duration::from_millis(50)); background.mark_done(1); });
        let mut all = Vec::new();
        growing.reader(0, CHUNK * 2).unwrap().read_to_end(&mut all).unwrap();
        writer.join().unwrap();
        assert_eq!(all.len() as u64, CHUNK * 2);

        let stuck = Arc::new(Growing::new(dir.join("a.m4a"), CHUNK * 2));
        stuck.mark_done(0);
        stuck.fail();
        let mut reader = stuck.reader(CHUNK, CHUNK).unwrap();
        assert!(reader.read(&mut [0u8; 16]).is_err());
    }

    #[test]
    fn cache_hits_require_a_finished_file() {
        let dir = temp("cache");
        let file = dir.join("abcdefghijk.m4a");
        std::fs::write(&file, b"x").unwrap();
        std::fs::write(marker(&file), b"").unwrap();
        assert!(cached_file(&dir, "abcdefghijk").is_none());
        std::fs::remove_file(marker(&file)).unwrap();
        assert_eq!(cached_file(&dir, "abcdefghijk"), Some(file));
    }

    #[test]
    fn only_googlevideo_https_urls_are_fetched() {
        assert!(validate_stream_url("https://rr1---sn-abc.googlevideo.com/videoplayback?x=1").is_ok());
        assert!(validate_stream_url("http://rr1---sn-abc.googlevideo.com/videoplayback").is_err());
        assert!(validate_stream_url("https://googlevideo.com.evil.tld/x").is_err());
        assert!(validate_stream_url("https://evil.tld/x").is_err());
        assert!(validate_stream_url("https://u:p@rr1.googlevideo.com/x").is_err());
    }

    /// Live: `MALICE_STREAM_JSON=<resolver answer file> cargo test live_stream -- --ignored`
    #[test]
    #[ignore = "network: needs a fresh googlevideo URL"]
    fn live_stream_downloads_whole_file_progressively() {
        let path = std::env::var("MALICE_STREAM_JSON").expect("MALICE_STREAM_JSON");
        let answer: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
        let info = StreamInfo { url: answer["url"].as_str().unwrap().into(), ext: "m4a".into(),
            headers: vec![("User-Agent".into(), answer["ua"].as_str().unwrap().into())], size: answer["size"].as_u64() };
        let dir = temp("live");
        let started = Instant::now();
        let growing = start(&info, &dir, "dQw4w9WgXcQ").unwrap();
        eprintln!("playable after {:?}, total {}", started.elapsed(), growing.total);
        let mut all = Vec::new();
        growing.reader(0, growing.total).unwrap().read_to_end(&mut all).unwrap();
        eprintln!("complete after {:?}", started.elapsed());
        assert_eq!(all.len() as u64, growing.total);
        assert_eq!(&all[4..8], b"ftyp");
        std::thread::sleep(Duration::from_millis(300));
        assert!(cached_file(&dir, "dQw4w9WgXcQ").is_some());
    }

    #[test]
    fn signed_urls_are_not_printed() {
        let info = StreamInfo { url: "https://rr1.googlevideo.com/?sig=SECRET".into(), ext: "m4a".into(),
            headers: vec![], size: Some(5) };
        assert!(!format!("{info:?}").contains("SECRET"));
    }
}

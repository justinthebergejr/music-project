//! Best-effort YouTube Music cover metadata. Never used as an audio source.

use std::collections::HashMap;
use std::io::Read;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};
use url::Url;

const MAX_RESPONSE_BYTES: u64 = 1024 * 1024;
const MAX_CACHE_ENTRIES: usize = 128;
const MAX_IMAGE_BYTES: u64 = 2 * 1024 * 1024;
type Cache = HashMap<String, (Instant, Option<String>)>;
static CACHE: OnceLock<Mutex<Cache>> = OnceLock::new();

/// Keep artwork enrichment lazy: browse playback already has artwork and must not
/// spend up to the network timeout fetching a cover that its caller never reads.
pub(crate) fn enrich_cover(existing: Option<String>, enabled: bool,
    lookup: impl FnOnce() -> Option<String>) -> Option<String> {
    if enabled { lookup().or(existing) } else { existing }
}

/// Narrow binary IPC source for palette sampling without remote canvas/CORS access.
pub(crate) fn read_image(raw: &str) -> Result<Vec<u8>, String> {
    let url = safe_artwork_url(raw).ok_or("Unsupported artwork URL")?;
    let agent = ureq::AgentBuilder::new().timeout(Duration::from_secs(3)).redirects(0).build();
    let response = agent.get(&url).call().map_err(|_| "Artwork unavailable")?;
    read_image_bytes(response.into_reader())
}

fn read_image_bytes(reader: impl Read) -> Result<Vec<u8>, String> {
    let mut bytes = Vec::new();
    reader.take(MAX_IMAGE_BYTES + 1).read_to_end(&mut bytes)
        .map_err(|_| "Artwork read failed")?;
    if bytes.len() as u64 > MAX_IMAGE_BYTES { return Err("Artwork too large".into()); }
    let supported = bytes.starts_with(&[0xff, 0xd8, 0xff])
        || bytes.starts_with(b"\x89PNG\r\n\x1a\n")
        || (bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP"));
    if !supported { return Err("Unsupported artwork image".into()); }
    Ok(bytes)
}

/// Same exact-host image boundary as TypeScript and both CSPs.
pub(crate) fn safe_artwork_url(raw: &str) -> Option<String> {
    if raw.len() > 4096 || raw.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return None;
    }
    // Protocol-relative URLs are common in Music responses.
    let absolute;
    let raw = if let Some(rest) = raw.strip_prefix("//") { absolute = format!("https://{rest}"); absolute.as_str() } else { raw };
    let mut url = Url::parse(raw).ok()?;
    // Mixes and some playlists use mirror hosts of the same CDNs (i9.ytimg.com,
    // lh5.googleusercontent.com, yt3.ggpht.com). Map them onto the allowlisted names
    // instead of widening the image policy.
    if let Some(host) = url.host_str().map(|h| canonical_image_host(h).to_owned()) {
        url.set_host(Some(&host)).ok()?;
    }
    let allowed = ["i.ytimg.com", "img.youtube.com", "lh3.googleusercontent.com", "yt3.googleusercontent.com"];
    if url.scheme() != "https" || !url.username().is_empty() || url.password().is_some()
        || !matches!(url.port(), None | Some(443))
        || !allowed.contains(&url.host_str()?)
    {
        return None;
    }
    Some(url.to_string())
}

fn canonical_image_host(host: &str) -> &str {
    let numbered = |prefix: &str, suffix: &str| host.strip_prefix(prefix).and_then(|rest| rest.strip_suffix(suffix))
        .is_some_and(|digits| !digits.is_empty() && digits.len() <= 2 && digits.bytes().all(|b| b.is_ascii_digit()));
    if host == "yt3.ggpht.com" { "yt3.googleusercontent.com" }
    else if numbered("i", ".ytimg.com") { "i.ytimg.com" }
    else if numbered("lh", ".googleusercontent.com") { "lh3.googleusercontent.com" }
    else { host }
}

pub(crate) fn music_cover(video_id: &str) -> Option<String> {
    if video_id.len() != 11 || !video_id.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'_' || c == b'-') {
        return None;
    }
    let cache = CACHE.get_or_init(|| Mutex::new(HashMap::new()));
    {
        let entries = cache.lock().ok()?;
        if let Some((created, cover)) = entries.get(video_id) {
            let ttl = if cover.is_some() { 3600 } else { 60 };
            if created.elapsed() < Duration::from_secs(ttl) {
                return cover.clone();
            }
        }
    }
    // Do not hold the cache lock during network IO.
    let cover = fetch_music_cover(video_id);
    if let Ok(mut entries) = cache.lock() {
        if entries.len() >= MAX_CACHE_ENTRIES {
            let oldest = entries.iter().min_by_key(|(_, (time, _))| *time)
                .map(|(key, _)| key.clone());
            if let Some(key) = oldest { entries.remove(&key); }
        }
        entries.insert(video_id.to_string(), (Instant::now(), cover.clone()));
    }
    cover
}

fn fetch_music_cover(video_id: &str) -> Option<String> {
    let agent = ureq::AgentBuilder::new().timeout(Duration::from_secs(3)).redirects(0).build();
    // Public client metadata, not an API key or a signed-in session. This unofficial
    // response shape may change; failures must fall back to the extractor thumbnail.
    let body = serde_json::json!({
        "context": { "client": {
            "clientName": "WEB_REMIX", "clientVersion": "1.20261125.01.00",
            "hl": "en", "gl": "US"
        }},
        "videoId": video_id
    });
    let response = agent.post("https://music.youtube.com/youtubei/v1/player?prettyPrint=false")
        .set("Content-Type", "application/json")
        .set("Origin", "https://music.youtube.com")
        .send_string(&body.to_string()).ok()?;
    let mut bytes = Vec::new();
    response.into_reader().take(MAX_RESPONSE_BYTES + 1).read_to_end(&mut bytes).ok()?;
    if bytes.len() as u64 > MAX_RESPONSE_BYTES { return None; }
    let metadata: serde_json::Value = serde_json::from_slice(&bytes).ok()?;
    select_music_cover(&metadata, video_id)
}

fn select_music_cover(metadata: &serde_json::Value, video_id: &str) -> Option<String> {
    if metadata.pointer("/videoDetails/videoId")?.as_str()? != video_id { return None; }
    [
        "/videoDetails/thumbnail/thumbnails",
        "/microformat/microformatDataRenderer/thumbnail/thumbnails",
    ].into_iter()
        .filter_map(|path| metadata.pointer(path)?.as_array())
        .flatten()
        .filter_map(|thumbnail| {
            let width = thumbnail.get("width")?.as_u64()?;
            let height = thumbnail.get("height")?.as_u64()?;
            if width != height || !(128..=2048).contains(&width) { return None; }
            let url = safe_artwork_url(thumbnail.get("url")?.as_str()?)?;
            Some((width, url))
        })
        .max_by_key(|(width, _)| *width)
        .map(|(_, url)| url)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn mirror_image_hosts_map_onto_the_allowlist() {
        assert_eq!(safe_artwork_url("https://i9.ytimg.com/vi/a/mq.jpg?sqp=x").as_deref(), Some("https://i.ytimg.com/vi/a/mq.jpg?sqp=x"));
        assert_eq!(safe_artwork_url("https://lh5.googleusercontent.com/abc=w544").as_deref(), Some("https://lh3.googleusercontent.com/abc=w544"));
        assert_eq!(safe_artwork_url("https://yt3.ggpht.com/x=s120").as_deref(), Some("https://yt3.googleusercontent.com/x=s120"));
        assert_eq!(safe_artwork_url("//i.ytimg.com/vi/a/hq.jpg").as_deref(), Some("https://i.ytimg.com/vi/a/hq.jpg"));
        assert_eq!(safe_artwork_url("https://i999.ytimg.com/x"), None);
        assert_eq!(safe_artwork_url("https://ix.ytimg.com/x"), None);
        assert_eq!(safe_artwork_url("https://evil.test/i9.ytimg.com/x"), None);
        assert_eq!(safe_artwork_url("http://i9.ytimg.com/x"), None);
    }

    #[test]
    fn playback_can_skip_unused_cover_network_work() {
        let original = Some("https://i.ytimg.com/cover".to_owned());
        assert_eq!(enrich_cover(original.clone(), false, || panic!("must not fetch")), original);
        assert_eq!(enrich_cover(original.clone(), true, || None), original);
        assert_eq!(enrich_cover(original, true, || Some("music-cover".into())), Some("music-cover".into()));
    }

    #[test]
    fn palette_images_are_bounded_and_cannot_be_html_or_svg() {
        assert!(read_image_bytes(&b"\x89PNG\r\n\x1a\npixels"[..]).is_ok());
        assert!(read_image_bytes(&b"\xff\xd8\xffjpeg"[..]).is_ok());
        assert!(read_image_bytes(&b"RIFF\x00\x00\x00\x00WEBPpixels"[..]).is_ok());
        assert!(read_image_bytes(&b"<svg/>"[..]).is_err());
        assert!(read_image_bytes(&b"<html/>"[..]).is_err());
        assert!(read_image_bytes(&vec![0_u8; MAX_IMAGE_BYTES as usize + 1][..]).is_err());
        assert!(read_image("https://127.0.0.1/art.jpg").is_err());
    }

    #[test]
    fn prefers_largest_square_cover_over_wide_video_thumbnail() {
        let metadata = json!({
            "videoDetails": { "videoId": "noiy7ajORtA", "thumbnail": {"thumbnails": [
                {"url": "https://i.ytimg.com/vi/a/maxresdefault.jpg", "width": 1920, "height": 1080},
                {"url": "https://yt3.googleusercontent.com/cover=w544-h544", "width": 544, "height": 544}
            ]}},
            "microformat": {"microformatDataRenderer": {"thumbnail": {"thumbnails": [
                {"url": "https://yt3.googleusercontent.com/cover", "width": 1400, "height": 1400}
            ]}}}
        });
        assert_eq!(select_music_cover(&metadata, "noiy7ajORtA").as_deref(),
            Some("https://yt3.googleusercontent.com/cover"));
        assert!(select_music_cover(&metadata, "another1234").is_none());
    }

    #[test]
    fn rejects_missing_wide_unsafe_and_oversized_covers() {
        for (url, width, height) in [
            ("https://evil.test/cover", 544, 544),
            ("http://yt3.googleusercontent.com/cover", 544, 544),
            ("https://user:pw@yt3.googleusercontent.com/cover", 544, 544),
            ("https://yt3.googleusercontent.com.evil.test/cover", 544, 544),
            ("https://i.ytimg.com/cover", 1280, 720),
            ("https://yt3.googleusercontent.com/cover", 4096, 4096),
        ] {
            let metadata = json!({"videoDetails": {"videoId": "noiy7ajORtA",
                "thumbnail": {"thumbnails": [{"url": url, "width": width, "height": height}]}}});
            assert!(select_music_cover(&metadata, "noiy7ajORtA").is_none());
        }
        assert!(select_music_cover(&json!({}), "noiy7ajORtA").is_none());
        let no_dimensions = json!({"videoDetails": {"videoId": "noiy7ajORtA",
            "thumbnail": {"thumbnails": [{"url": "https://yt3.googleusercontent.com/cover"}]}}});
        assert!(select_music_cover(&no_dimensions, "noiy7ajORtA").is_none());
    }

    #[test]
    fn rejects_invalid_video_ids_without_requesting_any_url() {
        assert!(music_cover("../arbitrary").is_none());
        assert!(music_cover("https://evil.test").is_none());
    }

    #[test]
    #[ignore = "network: unofficial YouTube Music cover metadata"]
    fn live_music_cover_uses_the_square_image_service() {
        let cover = fetch_music_cover("noiy7ajORtA").expect("Music cover metadata");
        assert!(cover.starts_with("https://yt3.googleusercontent.com/")
            || cover.starts_with("https://lh3.googleusercontent.com/"));
        assert!(!read_image(&cover).expect("bounded palette image download").is_empty());
    }
}

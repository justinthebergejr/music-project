//! Artist logos for artist pages: transparent PNGs from Fanart.tv (by MusicBrainz ID),
//! with TheAudioDB as a fallback. Found logos and misses are cached on disk, so each
//! artist is looked up once (misses are retried after a week).

use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

/// Malice's shared Fanart.tv API key.
const FANART_KEY: &str = "4b1700ab99aa962b76275d4304761099";
/// TheAudioDB's public key.
const AUDIODB_KEY: &str = "123";
const MAX_BYTES: u64 = 4 * 1024 * 1024;
const RETRY_MISS: Duration = Duration::from_secs(7 * 24 * 3600);
const USER_AGENT: &str = concat!("Malice/", env!("CARGO_PKG_VERSION"), " ( https://github.com/justinthebergejr/music-project )");

fn read_json(response: ureq::Response) -> Option<serde_json::Value> {
    let mut text = String::new();
    response.into_reader().take(2 * 1024 * 1024).read_to_string(&mut text).ok()?;
    serde_json::from_str(&text).ok()
}

fn agent() -> ureq::Agent {
    ureq::AgentBuilder::new().timeout(Duration::from_secs(10)).user_agent(USER_AGENT).build()
}

/// Letters and digits only, lowercase: "AJR", "a.j.r" and "Ajr " compare equal.
fn normalized(name: &str) -> String {
    name.chars().filter(|c| c.is_alphanumeric()).flat_map(char::to_lowercase).collect()
}

fn valid_id(id: &str) -> bool {
    id.starts_with("UC") && id.len() <= 64 && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

/// The MusicBrainz artist whose name matches exactly (ignoring case and punctuation),
/// best score first. No match is better than another artist's logo.
fn musicbrainz_id(name: &str) -> Option<String> {
    let query = format!("artist:\"{}\"", name.replace('"', ""));
    let json: serde_json::Value = agent().get("https://musicbrainz.org/ws/2/artist/")
        .query("query", &query).query("fmt", "json").query("limit", "8")
        .call().ok().and_then(read_json)?;
    pick_musicbrainz(&json, name)
}

pub fn pick_musicbrainz(json: &serde_json::Value, name: &str) -> Option<String> {
    let wanted = normalized(name);
    if wanted.is_empty() { return None; }
    json.get("artists")?.as_array()?.iter()
        .filter(|a| a.get("score").and_then(|s| s.as_u64()).unwrap_or(0) >= 90)
        .find(|a| {
            let primary = a.get("name").and_then(|n| n.as_str()).map(normalized);
            let aliases = a.get("aliases").and_then(|v| v.as_array()).into_iter().flatten()
                .filter_map(|alias| alias.get("name").and_then(|n| n.as_str())).map(normalized);
            primary.as_deref() == Some(wanted.as_str()) || aliases.into_iter().any(|alias| alias == wanted)
        })
        .and_then(|a| a.get("id")).and_then(|id| id.as_str()).map(str::to_owned)
}

/// The most liked HD logo, else the most liked standard one.
pub fn pick_fanart(json: &serde_json::Value) -> Option<String> {
    for kind in ["hdmusiclogo", "musiclogo"] {
        let best = json.get(kind).and_then(|v| v.as_array()).into_iter().flatten()
            .filter(|logo| logo.get("lang").and_then(|l| l.as_str()).is_none_or(|l| l == "en" || l.is_empty() || l == "00"))
            .max_by_key(|logo| logo.get("likes").and_then(|l| l.as_str()).and_then(|l| l.parse::<u32>().ok()).unwrap_or(0))
            .and_then(|logo| logo.get("url")).and_then(|u| u.as_str());
        if let Some(url) = best { return Some(url.to_owned()); }
    }
    None
}

fn fanart_logo(mbid: &str) -> Option<String> {
    let json: serde_json::Value = agent().get(&format!("https://webservice.fanart.tv/v3/music/{mbid}"))
        .query("api_key", FANART_KEY).call().ok().and_then(read_json)?;
    pick_fanart(&json)
}

fn audiodb_logo(name: &str) -> Option<String> {
    let json: serde_json::Value = agent().get(&format!("https://www.theaudiodb.com/api/v1/json/{AUDIODB_KEY}/search.php"))
        .query("s", name).call().ok().and_then(read_json)?;
    let artist = json.get("artists")?.as_array()?.iter()
        .find(|a| a.get("strArtist").and_then(|n| n.as_str()).map(normalized) == Some(normalized(name)))?;
    artist.get("strArtistLogo").and_then(|u| u.as_str()).filter(|u| !u.is_empty()).map(str::to_owned)
}

/// Only image hosts these services use, over HTTPS, size-capped, and really a PNG.
fn download(url: &str) -> Option<Vec<u8>> {
    let parsed = url::Url::parse(url).ok()?;
    let host = parsed.host_str()?;
    let allowed = ["assets.fanart.tv", "r2.theaudiodb.com", "www.theaudiodb.com"];
    if parsed.scheme() != "https" || !allowed.contains(&host) { return None; }
    let response = agent().get(url).call().ok()?;
    let mut bytes = Vec::new();
    response.into_reader().take(MAX_BYTES + 1).read_to_end(&mut bytes).ok()?;
    let png = bytes.starts_with(&[0x89, b'P', b'N', b'G']);
    (png && (bytes.len() as u64) <= MAX_BYTES).then_some(bytes)
}

fn paths(dir: &Path, id: &str) -> (PathBuf, PathBuf) {
    // `.v2`: trimmed logos (earlier ones kept their transparent margins).
    (dir.join(format!("{id}.v2.png")), dir.join(format!("{id}.none")))
}

/// Cut the transparent margins off a logo. Fanart.tv logos sit centered on a fixed
/// 800×310 canvas, so a short name would otherwise start far right of the page's text
/// edge. Anything that isn't a PNG with an alpha channel comes back unchanged.
pub fn trim(bytes: &[u8]) -> Vec<u8> {
    trim_png(bytes).unwrap_or_else(|| bytes.to_vec())
}

fn trim_png(bytes: &[u8]) -> Option<Vec<u8>> {
    let mut decoder = png::Decoder::new(std::io::Cursor::new(bytes));
    decoder.set_transformations(png::Transformations::normalize_to_color8());
    let mut reader = decoder.read_info().ok()?;
    let mut buffer = vec![0; reader.output_buffer_size()?];
    let info = reader.next_frame(&mut buffer).ok()?;
    let (width, height) = (info.width as usize, info.height as usize);
    let channels = match info.color_type {
        png::ColorType::Rgba => 4,
        png::ColorType::GrayscaleAlpha => 2,
        _ => return None,
    };
    let stride = info.line_size;
    let opaque = |x: usize, y: usize| buffer[y * stride + x * channels + channels - 1] > 12;
    let (mut left, mut right, mut top, mut bottom) = (width, 0, height, 0);
    for y in 0..height {
        for x in 0..width {
            if opaque(x, y) {
                left = left.min(x); right = right.max(x);
                top = top.min(y); bottom = bottom.max(y);
            }
        }
    }
    if left > right || top > bottom { return None; }
    // Keep a hair of margin so anti-aliased edges and drop shadows aren't clipped.
    let pad = 2;
    let (left, top) = (left.saturating_sub(pad), top.saturating_sub(pad));
    let (right, bottom) = ((right + pad).min(width - 1), (bottom + pad).min(height - 1));
    let (w, h) = (right - left + 1, bottom - top + 1);
    if w == width && h == height { return None; }
    let mut cropped = Vec::with_capacity(w * h * channels);
    for y in top..=bottom {
        let start = y * stride + left * channels;
        cropped.extend_from_slice(&buffer[start..start + w * channels]);
    }
    let mut out = Vec::new();
    {
        let mut encoder = png::Encoder::new(&mut out, w as u32, h as u32);
        encoder.set_color(info.color_type);
        encoder.set_depth(png::BitDepth::Eight);
        let mut writer = encoder.write_header().ok()?;
        writer.write_image_data(&cropped).ok()?;
    }
    Some(out)
}

/// The artist's logo as PNG bytes, or `None` when there is none.
pub fn logo(cache_dir: &Path, artist_id: &str, name: &str) -> Result<Option<Vec<u8>>, String> {
    if !valid_id(artist_id) || name.trim().is_empty() || name.len() > 200 { return Err("Invalid artist".into()); }
    let dir = cache_dir.join("logos");
    let (found, missing) = paths(&dir, artist_id);
    if let Ok(bytes) = std::fs::read(&found) { return Ok(Some(bytes)); }
    if let Ok(meta) = std::fs::metadata(&missing) {
        let fresh = meta.modified().ok().and_then(|m| SystemTime::now().duration_since(m).ok()).is_some_and(|age| age < RETRY_MISS);
        if fresh { return Ok(None); }
    }
    let url = musicbrainz_id(name).and_then(|mbid| fanart_logo(&mbid)).or_else(|| audiodb_logo(name));
    let bytes = url.as_deref().and_then(download).map(|bytes| trim(&bytes));
    let _ = std::fs::create_dir_all(&dir);
    match &bytes {
        Some(bytes) => { let _ = std::fs::write(&found, bytes); let _ = std::fs::remove_file(&missing); }
        None => { let _ = std::fs::write(&missing, b""); }
    }
    Ok(bytes)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn musicbrainz_needs_the_same_name() {
        let json = serde_json::json!({"artists": [
            {"id": "wrong", "name": "AJR Brothers", "score": 100},
            {"id": "right", "name": "AJR", "score": 98},
        ]});
        assert_eq!(pick_musicbrainz(&json, "ajr").as_deref(), Some("right"));
        assert_eq!(pick_musicbrainz(&json, "Someone Else"), None);
    }

    #[test]
    fn fanart_prefers_the_most_liked_hd_logo() {
        let json = serde_json::json!({
            "musiclogo": [{"url": "https://assets.fanart.tv/sd.png", "likes": "9"}],
            "hdmusiclogo": [{"url": "https://assets.fanart.tv/a.png", "likes": "1", "lang": "en"},
                            {"url": "https://assets.fanart.tv/b.png", "likes": "4", "lang": "en"}],
        });
        assert_eq!(pick_fanart(&json).as_deref(), Some("https://assets.fanart.tv/b.png"));
    }

    #[test]
    fn trims_transparent_margins() {
        // 6×4, opaque 2×2 block at (3,1).
        let (w, h) = (6u32, 4u32);
        let mut pixels = vec![0u8; (w * h * 4) as usize];
        for (x, y) in [(3, 1), (4, 1), (3, 2), (4, 2)] {
            let i = ((y * w + x) * 4) as usize;
            pixels[i..i + 4].copy_from_slice(&[255, 255, 255, 255]);
        }
        let mut png_bytes = Vec::new();
        {
            let mut encoder = png::Encoder::new(&mut png_bytes, w, h);
            encoder.set_color(png::ColorType::Rgba);
            encoder.set_depth(png::BitDepth::Eight);
            encoder.write_header().unwrap().write_image_data(&pixels).unwrap();
        }
        let trimmed = trim(&png_bytes);
        let decoder = png::Decoder::new(std::io::Cursor::new(trimmed));
        let reader = decoder.read_info().unwrap();
        // 2×2 plus up to 2 px of margin on each side, clamped to the canvas.
        assert_eq!((reader.info().width, reader.info().height), (5, 4));
    }

    #[test]
    fn downloads_only_from_known_image_hosts() {
        assert!(download("https://evil.test/logo.png").is_none());
        assert!(download("http://assets.fanart.tv/logo.png").is_none());
    }
}

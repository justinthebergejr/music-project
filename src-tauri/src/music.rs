//! Music browse adapter. Fixed endpoints, bounded IO, no raw error bodies/headers in IPC.
//! Upstream supplies query builders/parsers, not our transport. Requests are anonymous
//! unless the caller passes the signed-in session (`Auth`), which never leaves Rust.
use std::io::Read;
use std::sync::Mutex;
use std::time::Duration;
use serde::{Deserialize, Serialize};
use ytmapi_rs::auth::noauth::NoAuthToken;
use ytmapi_rs::auth::{AuthToken, BrowserToken};
use ytmapi_rs::common::{AlbumID, PlaylistID, Thumbnail, YoutubeID};
use ytmapi_rs::continuations::ParseFromContinuable;
use ytmapi_rs::parse::SearchResultPlaylist;
use ytmapi_rs::query::search::{AlbumsFilter, PlaylistsFilter, SongsFilter};
use ytmapi_rs::query::{
    GetAlbumQuery, GetContinuationsQuery, GetLibraryArtistSubscriptionsQuery,
    GetLibraryPlaylistsQuery, GetPlaylistTracksQuery, PostQuery, Query, SearchQuery,
};
use ytmapi_rs::query::library::GetLibrarySortOrder;

const ORIGIN: &str = "https://music.youtube.com";

/// The signed-in session, borrowed for one request. Built only by `account.rs`.
#[derive(Clone, Copy)]
pub(crate) struct Auth<'a> {
    pub cookie: &'a str,
    pub sapisid: &'a str,
}

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum LibraryKind { Playlists, Artists }

const MAX_BYTES: u64 = 4 * 1024 * 1024;
const MAX_ITEMS: usize = 200;
static REQUEST: Mutex<()> = Mutex::new(());

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum SearchKind { Songs, Albums, Playlists }

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum CollectionKind { Album, Playlist }

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Item {
    pub id: String,
    pub kind: &'static str,
    pub title: String,
    pub artist: String,
    pub album: Option<String>,
    pub duration_sec: u32,
    pub art_url: Option<String>,
    pub available: bool,
}

#[derive(Serialize)]
pub(crate) struct Page {
    pub items: Vec<Item>,
    pub continuation: Option<String>,
}

pub(crate) fn search(query: &str, kind: SearchKind, continuation: Option<&str>) -> Result<Page, String> {
    let query = validate_search(query)?;
    validate_cursor(continuation)?;
    let _guard = REQUEST.try_lock().map_err(|_| "Music request busy")?;
    match kind {
        SearchKind::Songs => {
            let q = SearchQuery::new_filtered(query, SongsFilter);
            let (songs, cursor) = page::<_, NoAuthToken>(&q, continuation, None)?;
            finish(songs.into_iter().map(|s| Item {
                id: s.video_id.get_raw().into(), kind: "song", title: s.title, artist: s.artist,
                album: s.album.map(|a| a.name), duration_sec: duration(&s.duration),
                art_url: artwork(&s.thumbnails), available: true,
            }).collect(), cursor)
        }
        SearchKind::Albums => {
            let q = SearchQuery::new_filtered(query, AlbumsFilter);
            album_search_page(&request(&q, continuation, None)?)
        }
        SearchKind::Playlists => {
            let q = SearchQuery::new_filtered(query, PlaylistsFilter);
            let (playlists, cursor) = page::<_, NoAuthToken>(&q, continuation, None)?;
            let items = playlists.into_iter().filter_map(|p| {
                let (id, title, artist, thumbnails) = match p {
                    SearchResultPlaylist::Featured(p) => (p.playlist_id, p.title, p.author, p.thumbnails),
                    SearchResultPlaylist::Community(p) => (p.playlist_id, p.title, p.author, p.thumbnails),
                    _ => return None, // Podcasts are not ordinary music collections.
                };
                Some(Item { id: id.get_raw().into(), kind: "playlist", title, artist, album: None,
                    duration_sec: 0, art_url: artwork(&thumbnails), available: true })
            }).collect();
            finish(items, cursor)
        }
    }
}

/// `auth` lets private library playlists (and Liked songs, `LM`) open when signed in.
pub(crate) fn collection(id: &str, kind: CollectionKind, continuation: Option<&str>, auth: Option<Auth<'_>>) -> Result<Page, String> {
    validate_collection(id, kind)?;
    validate_cursor(continuation)?;
    let _guard = REQUEST.try_lock().map_err(|_| "Music request busy")?;
    match kind {
        CollectionKind::Album => {
            if continuation.is_some() { return Err("Album continuation unsupported".into()); }
            let q = GetAlbumQuery::new(AlbumID::from_raw(id));
            let raw = request(&q, None, auth)?;
            let album = ytmapi_rs::process_json::<GetAlbumQuery<'_>, NoAuthToken>(raw, &q)
                .map_err(response_changed)?;
            let artist = album.artists.iter().map(|a| a.name.as_str()).collect::<Vec<_>>().join(", ");
            let art = artwork(&album.thumbnails);
            finish(album.tracks.into_iter().map(|s| Item {
                id: s.video_id.get_raw().into(), kind: "song", title: s.title, artist: artist.clone(),
                album: Some(album.title.clone()), duration_sec: duration(&s.duration),
                art_url: art.clone(), available: true,
            }).collect(), None)
        }
        CollectionKind::Playlist => {
            let browse_id = if id.starts_with("VL") { id.to_owned() } else { format!("VL{id}") };
            let q = GetPlaylistTracksQuery::new(PlaylistID::from_raw(browse_id));
            playlist_page(&request(&q, continuation, auth)?)
        }
    }
}

/// The signed-in account's saved playlists or subscribed artists.
pub(crate) fn library(kind: LibraryKind, continuation: Option<&str>, auth: Auth<'_>) -> Result<Page, String> {
    validate_cursor(continuation)?;
    let _guard = REQUEST.try_lock().map_err(|_| "Music request busy")?;
    match kind {
        LibraryKind::Playlists => {
            let (playlists, cursor) = library_page::<_, Vec<_>>(&GetLibraryPlaylistsQuery, continuation, auth)?;
            finish(playlists.into_iter().filter_map(|p| {
                let id = p.playlist_id.get_raw().to_owned();
                // "New playlist" tiles and Episodes for Later are not playable collections.
                validate_collection(&id, CollectionKind::Playlist).ok()?;
                Some(Item { id, kind: "playlist", title: p.title, artist: p.author, album: None,
                    duration_sec: 0, art_url: artwork(&p.thumbnails), available: true })
            }).collect(), cursor)
        }
        LibraryKind::Artists => {
            let q = GetLibraryArtistSubscriptionsQuery::new(GetLibrarySortOrder::NameAsc);
            let (artists, cursor) = library_page::<_, Vec<_>>(&q, continuation, auth)?;
            finish(artists.into_iter().map(|a| Item {
                id: a.channel_id.get_raw().to_owned(), kind: "artist", title: a.name,
                artist: a.subscribers, album: None, duration_sec: 0,
                art_url: artwork(&a.thumbnails), available: true,
            }).collect(), cursor)
        }
    }
}

fn library_page<Q, O>(q: &Q, cursor: Option<&str>, auth: Auth<'_>) -> Result<(Q::Output, Option<String>), String>
where Q: Query<BrowserToken, Output = O> + PostQuery, O: ParseFromContinuable<Q> {
    let raw = request(q, cursor, Some(auth))?;
    let json: serde_json::Value = serde_json::from_str(&raw).map_err(|_| "Invalid Music response")?;
    if signed_out(&json) { return Err("Sign-in expired".into()); }
    let next = library_continuation(&json);
    let output = if cursor.is_some() {
        let continuation_query = GetContinuationsQuery::new_mock_unchecked(q);
        ytmapi_rs::process_json::<GetContinuationsQuery<'_, Q>, BrowserToken>(raw, &continuation_query)
    } else {
        ytmapi_rs::process_json::<Q, BrowserToken>(raw, q)
    }.map_err(|_| "Library unavailable")?;
    Ok((output, next))
}

/// A stale cookie still gets HTTP 200, with a signed-out page. Never show that as an
/// empty library.
fn signed_out(json: &serde_json::Value) -> bool {
    json.pointer("/responseContext/serviceTrackingParams").and_then(|v| v.as_array())
        .is_some_and(|services| services.iter().flat_map(|s| s.get("params").and_then(|p| p.as_array()).into_iter().flatten())
            .any(|param| param.get("key").and_then(|k| k.as_str()) == Some("logged_in")
                && param.get("value").and_then(|v| v.as_str()) == Some("0")))
}

fn library_continuation(json: &serde_json::Value) -> Option<String> {
    ["gridRenderer", "musicShelfRenderer", "gridContinuation", "musicShelfContinuation"].iter()
        .find_map(|key| find_key(json, key))
        .or_else(|| json.get("onResponseReceivedActions"))
        .and_then(continuation)
}

/// `SAPISIDHASH <ts>_<sha1("<ts> <SAPISID> <origin>")>`: what music.youtube.com itself
/// sends with the session cookie.
fn sapisid_hash(sapisid: &str, timestamp: u64) -> String {
    let digest = sha1_smol::Sha1::from(format!("{timestamp} {sapisid} {ORIGIN}")).digest();
    format!("SAPISIDHASH {timestamp}_{digest}")
}

fn page<Q, A>(q: &Q, cursor: Option<&str>, auth: Option<Auth<'_>>) -> Result<(Q::Output, Option<String>), String>
where Q: Query<A> + PostQuery, Q::Output: ParseFromContinuable<Q>, A: AuthToken {
    let raw = request(q, cursor, auth)?;
    let json: serde_json::Value = serde_json::from_str(&raw).map_err(|_| "Invalid Music response")?;
    // A page can also contain section/recommendation continuations. Only advance the
    // requested result shelf, never the first token found anywhere in the document.
    let next = result_continuation(&json, q.path());
    let output = if cursor.is_some() {
        // The cursor is used by our transport; this query selects upstream's continuation parser.
        let continuation_query = GetContinuationsQuery::new_mock_unchecked(q);
        ytmapi_rs::process_json::<GetContinuationsQuery<'_, Q>, A>(raw, &continuation_query)
    } else {
        ytmapi_rs::process_json::<Q, A>(raw, q)
    }.map_err(response_changed)?;
    Ok((output, next))
}

fn request(q: &impl PostQuery, cursor: Option<&str>, auth: Option<Auth<'_>>) -> Result<String, String> {
    let endpoint = match q.path() {
        "search" => "https://music.youtube.com/youtubei/v1/search?prettyPrint=false",
        "browse" => "https://music.youtube.com/youtubei/v1/browse?prettyPrint=false",
        _ => return Err("Unsupported Music operation".into()),
    };
    let mut body = q.header();
    body.insert("context".into(), serde_json::json!({"client": {
        "clientName": "WEB_REMIX", "clientVersion": "1.20261125.01.00", "hl": "en", "gl": "US"
    }}));
    let agent = ureq::AgentBuilder::new().timeout(Duration::from_secs(12)).redirects(0).build();
    let mut request = agent.post(endpoint).set("Content-Type", "application/json")
        .set("Origin", ORIGIN);
    if let Some(auth) = auth {
        let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH)
            .map_err(|_| "Music unavailable")?.as_secs();
        request = request.set("Cookie", auth.cookie).set("Authorization", &sapisid_hash(auth.sapisid, now))
            .set("X-Origin", ORIGIN).set("X-Goog-AuthUser", "0");
    }
    if let Some(cursor) = cursor {
        request = request.query("continuation", cursor).query("ctoken", cursor);
    }
    let response = request.send_string(&serde_json::Value::Object(body).to_string())
        .map_err(|error| match error {
            ureq::Error::Status(429, _) => "Music rate limited",
            ureq::Error::Status(401 | 403, _) => "Music access unavailable",
            _ => "Music unavailable",
        })?;
    read_response(response.into_reader())
}

fn response_changed(error: ytmapi_rs::Error) -> String {
    // Never format upstream errors: they may contain the full response.
    #[cfg(test)]
    if let ytmapi_rs::error::ErrorKind::JsonParsing(error) = error.into_kind() {
        eprintln!("Music parser path: {}", error.get_json_and_key().1);
    }
    #[cfg(not(test))]
    let _ = error;
    "Music response changed".into()
}

fn read_response(reader: impl Read) -> Result<String, String> {
    let mut bytes = Vec::new();
    reader.take(MAX_BYTES + 1).read_to_end(&mut bytes).map_err(|_| "Music read failed")?;
    if bytes.len() as u64 > MAX_BYTES { return Err("Music response too large".into()); }
    String::from_utf8(bytes).map_err(|_| "Invalid Music response".into())
}

fn validate_search(query: &str) -> Result<&str, String> {
    let query = query.trim();
    if query.is_empty() || query.len() > 200 || query.chars().any(char::is_control) {
        return Err("Search must be 1–200 bytes".into());
    }
    Ok(query)
}

fn validate_cursor(cursor: Option<&str>) -> Result<(), String> {
    if let Some(cursor) = cursor {
        if cursor.is_empty() || cursor.len() > 8192 || cursor.chars().any(char::is_control) {
            return Err("Invalid Music continuation".into());
        }
    }
    Ok(())
}

fn validate_collection(id: &str, kind: CollectionKind) -> Result<(), String> {
    let valid = id.len() <= 160 && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-');
    let prefix = match kind {
        CollectionKind::Album => id.starts_with("MPREb_"),
        // `LM` is the signed-in account's Liked songs.
        CollectionKind::Playlist => id == "LM" || id == "VLLM"
            || ["PL", "OLAK5uy_", "RD", "VL"].iter().any(|prefix| id.starts_with(prefix)),
    };
    if !valid || !prefix { return Err("Invalid Music collection".into()); }
    Ok(())
}

fn finish(items: Vec<Item>, continuation: Option<String>) -> Result<Page, String> {
    if items.len() > MAX_ITEMS { return Err("Music page too large".into()); }
    // Reject malformed IDs before they can enter the player/collection command.
    for item in &items {
        let valid = match item.kind {
            "song" => (!item.available && item.id.is_empty()) || (item.id.len() == 11
                && item.id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')),
            "album" => validate_collection(&item.id, CollectionKind::Album).is_ok(),
            "playlist" => validate_collection(&item.id, CollectionKind::Playlist).is_ok(),
            "artist" => item.id.starts_with("UC") && item.id.len() <= 64
                && item.id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-'),
            _ => false,
        };
        if !valid { return Err("Invalid Music item".into()); }
    }
    validate_cursor(continuation.as_deref())?;
    Ok(Page { items, continuation })
}

fn artwork(images: &[Thumbnail]) -> Option<String> {
    images.iter().filter_map(|image| crate::artwork::safe_artwork_url(&image.url)
        .map(|url| (image.width.saturating_mul(image.height), url)))
        .max_by_key(|(area, _)| *area).map(|(_, url)| url)
}

fn json_artwork(images: &serde_json::Value) -> Option<String> {
    images.as_array()?.iter().filter_map(|image| {
        let url = crate::artwork::safe_artwork_url(image.get("url")?.as_str()?)?;
        let area = image.get("width").and_then(|v| v.as_u64()).unwrap_or(0)
            .saturating_mul(image.get("height").and_then(|v| v.as_u64()).unwrap_or(0));
        Some((area, url))
    }).max_by_key(|(area, _)| *area).map(|(_, url)| url)
}

/// Search rows sometimes omit artist/year/type subtitles. Those are presentation
/// metadata, not a reason to reject an otherwise addressable album or the whole page.
fn album_search_page(raw: &str) -> Result<Page, String> {
    let json: serde_json::Value = serde_json::from_str(raw).map_err(|_| "Invalid Music response")?;
    let shelf = find_key(&json, "musicShelfRenderer")
        .or_else(|| find_key(&json, "musicShelfContinuation")).ok_or("Music response changed")?;
    let rows = shelf.get("contents").and_then(|v| v.as_array()).ok_or("Music response changed")?;
    if rows.len() > MAX_ITEMS + 1 { return Err("Music page too large".into()); }
    let mut items = Vec::new();
    for row in rows {
        let (row, title_path, subtitle_path) = if let Some(row) = row.get("musicResponsiveListItemRenderer") {
            (row, "/flexColumns/0/musicResponsiveListItemFlexColumnRenderer/text",
                "/flexColumns/1/musicResponsiveListItemFlexColumnRenderer/text")
        } else if let Some(row) = row.get("musicTwoRowItemRenderer") {
            (row, "/title", "/subtitle")
        } else { continue; };
        let title = text(row.pointer(title_path));
        let id = row.pointer("/navigationEndpoint/browseEndpoint/browseId")
            .or_else(|| row.pointer(&format!("{title_path}/runs/0/navigationEndpoint/browseEndpoint/browseId")))
            .and_then(|v| v.as_str()).ok_or("Music album has no ID")?;
        validate_collection(id, CollectionKind::Album)?;
        if title.is_empty() { return Err("Music album has no title".into()); }
        items.push(Item {
            id: id.into(), kind: "album", title, artist: album_artist(row.pointer(subtitle_path)),
            album: None, duration_sec: 0,
            art_url: row.pointer("/thumbnail/musicThumbnailRenderer/thumbnail/thumbnails")
                .or_else(|| row.pointer("/thumbnailRenderer/musicThumbnailRenderer/thumbnail/thumbnails"))
                .and_then(json_artwork),
            available: row.get("musicItemRendererDisplayPolicy").and_then(|v| v.as_str())
                != Some("MUSIC_ITEM_RENDERER_DISPLAY_POLICY_GREY_OUT"),
        });
    }
    finish(items, result_continuation(&json, "search"))
}

fn album_artist(subtitle: Option<&serde_json::Value>) -> String {
    let linked = subtitle.and_then(|v| v.get("runs")).and_then(|v| v.as_array()).map(|runs| {
        runs.iter().filter(|run| run.pointer("/navigationEndpoint/browseEndpoint/browseId")
            .and_then(|v| v.as_str()).is_some_and(|id| id.starts_with("UC")))
            .filter_map(|run| run.get("text").and_then(|v| v.as_str())).collect::<Vec<_>>().join(", ")
    }).unwrap_or_default();
    if !linked.is_empty() { return linked; }
    let subtitle = text(subtitle);
    let mut parts: Vec<_> = subtitle.split(" • ").filter(|part| !part.trim().is_empty()).collect();
    if parts.first().is_some_and(|part| matches!(*part, "Album" | "Single" | "EP" | "Compilation")) {
        parts.remove(0);
    }
    if parts.last().is_some_and(|part| part.len() == 4 && part.bytes().all(|b| b.is_ascii_digit())) {
        parts.pop();
    }
    parts.join(" • ")
}

/// A playlist can contain plain-text channel names with no channel ID. The upstream
/// rich PlaylistVideo model requires that ID and rejects the whole page. Our player
/// does not need it: normalize just the fields we use, preserving unavailable rows.
fn playlist_page(raw: &str) -> Result<Page, String> {
    let json: serde_json::Value = serde_json::from_str(raw).map_err(|_| "Invalid Music response")?;
    let rows = find_key(&json, "musicPlaylistShelfRenderer").and_then(|v| v.get("contents"))
        .or_else(|| find_key(&json, "appendContinuationItemsAction").and_then(|v| v.get("continuationItems")))
        .and_then(|v| v.as_array()).ok_or("Music response changed")?;
    if rows.len() > MAX_ITEMS + 1 { return Err("Music page too large".into()); }
    let mut items = Vec::new();
    for row in rows {
        let Some(row) = row.get("musicResponsiveListItemRenderer") else { continue; };
        let column = |n| text(row.pointer(&format!("/flexColumns/{n}/musicResponsiveListItemFlexColumnRenderer/text")));
        let watch = row.pointer("/overlay/musicItemThumbnailOverlayRenderer/content/musicPlayButtonRenderer/playNavigationEndpoint/watchEndpoint");
        let id = row.pointer("/playlistItemData/videoId").or_else(|| watch.and_then(|w| w.get("videoId")))
            .and_then(|v| v.as_str()).unwrap_or("").to_owned();
        let video_type = watch.and_then(|w| w.pointer("/watchEndpointMusicSupportedConfigs/watchEndpointMusicConfig/musicVideoType"))
            .and_then(|v| v.as_str()).unwrap_or("");
        let available = !id.is_empty()
            && row.get("musicItemRendererDisplayPolicy").and_then(|v| v.as_str()) != Some("MUSIC_ITEM_RENDERER_DISPLAY_POLICY_GREY_OUT")
            && !matches!(video_type, "MUSIC_VIDEO_TYPE_PRIVATELY_OWNED_TRACK" | "MUSIC_VIDEO_TYPE_PODCAST_EPISODE");
        let album = column(2);
        let art_url = row.pointer("/thumbnail/musicThumbnailRenderer/thumbnail/thumbnails")
            .and_then(json_artwork);
        items.push(Item { id, kind: "song", title: column(0), artist: column(1),
            album: if album.is_empty() { None } else { Some(album) },
            duration_sec: duration(&text(row.pointer("/fixedColumns/0/musicResponsiveListItemFixedColumnRenderer/text"))),
            art_url, available });
    }
    finish(items, result_continuation(&json, "browse"))
}

fn text(value: Option<&serde_json::Value>) -> String {
    let Some(value) = value else { return String::new(); };
    if let Some(text) = value.get("simpleText").and_then(|v| v.as_str()) { return text.into(); }
    value.get("runs").and_then(|v| v.as_array()).map(|runs| runs.iter()
        .filter_map(|v| v.get("text").and_then(|v| v.as_str())).collect()).unwrap_or_default()
}

fn duration(text: &str) -> u32 {
    let parts: Vec<_> = text.split(':').collect();
    if !(2..=3).contains(&parts.len()) { return 0; }
    let mut value = 0_u32;
    for (i, part) in parts.iter().enumerate() {
        if part.is_empty() || !part.bytes().all(|b| b.is_ascii_digit()) { return 0; }
        let Ok(n) = part.parse::<u32>() else { return 0; };
        if i > 0 && n >= 60 { return 0; }
        let Some(next) = value.checked_mul(60).and_then(|v| v.checked_add(n)) else { return 0; };
        value = next;
    }
    value
}

fn result_continuation(json: &serde_json::Value, path: &str) -> Option<String> {
    let shelf = if path == "search" {
        find_key(json, "musicShelfRenderer").or_else(|| find_key(json, "musicShelfContinuation"))
    } else {
        find_key(json, "musicPlaylistShelfRenderer")
            .or_else(|| json.get("onResponseReceivedActions"))
    };
    shelf.and_then(continuation)
}

fn find_key<'a>(json: &'a serde_json::Value, key: &str) -> Option<&'a serde_json::Value> {
    match json {
        serde_json::Value::Object(map) => map.get(key).or_else(|| map.values().find_map(|v| find_key(v, key))),
        serde_json::Value::Array(items) => items.iter().find_map(|v| find_key(v, key)),
        _ => None,
    }
}

fn continuation(json: &serde_json::Value) -> Option<String> {
    if let Some(value) = json.pointer("/nextContinuationData/continuation")
        .or_else(|| json.pointer("/continuationItemRenderer/continuationEndpoint/continuationCommand/token"))
        .and_then(|v| v.as_str()) {
        return Some(value.into());
    }
    match json {
        serde_json::Value::Object(map) => map.values().find_map(continuation),
        serde_json::Value::Array(items) => items.iter().find_map(continuation),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    static LIVE_TEST: Mutex<()> = Mutex::new(());
    #[test]
    fn sapisid_hash_matches_the_web_client_format() {
        assert_eq!(sapisid_hash("abc/DEF", 1_700_000_000), "SAPISIDHASH 1700000000_e01d02cf367d3d97a8bb84d4164d4f89ec596c0a");
    }

    #[test]
    fn signed_out_pages_are_not_empty_libraries() {
        let page = |value: &str| serde_json::json!({"responseContext": {"serviceTrackingParams": [
            {"service": "GFEEDBACK", "params": [{"key": "logged_in", "value": value}]}]}});
        assert!(signed_out(&page("0")));
        assert!(!signed_out(&page("1")));
        assert!(!signed_out(&serde_json::json!({})));
    }

    #[test]
    fn liked_songs_and_artist_items_are_validated() {
        assert!(validate_collection("LM", CollectionKind::Playlist).is_ok());
        assert!(validate_collection("SE", CollectionKind::Playlist).is_err());
        let artist = |id: &str| finish(vec![Item { id: id.into(), kind: "artist", title: "A".into(),
            artist: String::new(), album: None, duration_sec: 0, art_url: None, available: true }], None);
        assert!(artist("UCabc_DEF-123").is_ok());
        assert!(artist("PLnotanartist").is_err());
        assert!(artist("UC../../x").is_err());
    }

    #[test]
    fn artwork_uses_dimensions_not_provider_array_order() {
        let images = [
            Thumbnail { width: 544, height: 544, url: "https://lh3.googleusercontent.com/large".into() },
            Thumbnail { width: 60, height: 60, url: "https://lh3.googleusercontent.com/tiny".into() },
            Thumbnail { width: 4096, height: 4096, url: "https://evil.test/unsafe".into() },
        ];
        assert_eq!(artwork(&images).as_deref(), Some("https://lh3.googleusercontent.com/large"));
        let json = serde_json::to_value(images).unwrap();
        assert_eq!(json_artwork(&json).as_deref(), Some("https://lh3.googleusercontent.com/large"));
    }
    #[test]
    fn rejects_urls_controls_and_oversized_inputs() {
        for q in ["", "  ", "a\nb", &"x".repeat(201)] { assert!(validate_search(q).is_err()); }
        assert_eq!(validate_search(" music ").unwrap(), "music");
        for id in ["https://evil.test/a", "../PL123", "PL1?x=y", ""] {
            assert!(validate_collection(id, CollectionKind::Playlist).is_err());
        }
        assert!(validate_collection("MPREb_album", CollectionKind::Album).is_ok());
        assert!(validate_collection("PL_playlist", CollectionKind::Playlist).is_ok());
        assert!(validate_cursor(Some(&"x".repeat(8193))).is_err());
        assert!(validate_cursor(Some("a\nb")).is_err());
    }
    #[test]
    fn response_and_durations_are_bounded() {
        assert!(read_response(&vec![b'x'; MAX_BYTES as usize + 1][..]).is_err());
        assert!(read_response(&[255_u8][..]).is_err());
        for (text, expected) in [("3:25", 205), ("1:02:03", 3723), ("1:99", 0), ("live", 0),
            ("999999999999:00", 0), ("-1:05", 0)] { assert_eq!(duration(text), expected); }
    }
    #[test]
    fn extracts_supported_continuations_without_guessing_other_tokens() {
        assert_eq!(continuation(&serde_json::json!({"contents": [
            {"nextContinuationData": {"continuation": "next"}}]})), Some("next".into()));
        assert!(continuation(&serde_json::json!({"trackingParams": "not-a-cursor"})).is_none());
        let response = serde_json::json!({
            "sectionListRenderer": {"continuations": [{"nextContinuationData": {"continuation": "wrong"}}]},
            "musicPlaylistShelfRenderer": {"contents": [{"continuationItemRenderer": {
                "continuationEndpoint": {"continuationCommand": {"token": "tracks"}}}}]}
        });
        assert_eq!(result_continuation(&response, "browse").as_deref(), Some("tracks"));
        assert!(result_continuation(&serde_json::json!({
            "sectionListRenderer": {"continuations": [{"nextContinuationData": {"continuation": "wrong"}}]}
        }), "browse").is_none());
    }
    #[test]
    fn playlist_rows_allow_plain_text_artists_and_preserve_unavailable_occurrences() {
        let row = serde_json::json!({"musicResponsiveListItemRenderer": {
            "playlistItemData": {"videoId": "abcdefghijk"},
            "flexColumns": [
                {"musicResponsiveListItemFlexColumnRenderer": {"text": {"runs": [{"text": "Track"}]}}},
                {"musicResponsiveListItemFlexColumnRenderer": {"text": {"runs": [{"text": "Artist without channel link"}]}}}
            ],
            "fixedColumns": [{"musicResponsiveListItemFixedColumnRenderer": {"text": {"simpleText": "3:25"}}}],
            "thumbnail": {"musicThumbnailRenderer": {"thumbnail": {"thumbnails": [
                {"url": "https://evil.test/image"}]}}}
        }});
        let mut unavailable = row.clone();
        unavailable["musicResponsiveListItemRenderer"]["musicItemRendererDisplayPolicy"] =
            serde_json::json!("MUSIC_ITEM_RENDERER_DISPLAY_POLICY_GREY_OUT");
        let deleted = serde_json::json!({"musicResponsiveListItemRenderer": {
            "flexColumns": [{"musicResponsiveListItemFlexColumnRenderer": {"text": {"simpleText": "Deleted video"}}}]
        }});
        let response = serde_json::json!({"musicPlaylistShelfRenderer": {"contents": [
            row.clone(), row, unavailable, deleted,
            {"continuationItemRenderer": {"continuationEndpoint": {"continuationCommand": {"token": "next"}}}}
        ]}});
        let page = playlist_page(&response.to_string()).unwrap();
        assert_eq!(page.items.len(), 4);
        assert_eq!(page.items[0].artist, "Artist without channel link");
        assert_eq!(page.items[0].duration_sec, 205);
        assert_eq!(page.items[0].id, page.items[1].id);
        assert!(page.items[0].art_url.is_none());
        assert!(!page.items[2].available);
        assert!(!page.items[3].available);
        assert!(page.items[3].id.is_empty());
        assert_eq!(page.continuation.as_deref(), Some("next"));
        assert!(playlist_page(r#"{"unexpected": []}"#).is_err());
    }
    #[test]
    fn album_search_does_not_require_subtitle_year_or_category() {
        let make_row = |id: &str| serde_json::json!({"musicResponsiveListItemRenderer": {
            "navigationEndpoint": {"browseEndpoint": {"browseId": id}},
            "flexColumns": [{"musicResponsiveListItemFlexColumnRenderer": {"text": {"runs": [{"text": "An album"}]}}}]
        }});
        let mut complete = make_row("MPREb_complete");
        complete["musicResponsiveListItemRenderer"]["flexColumns"].as_array_mut().unwrap()
            .push(serde_json::json!({"musicResponsiveListItemFlexColumnRenderer": {"text": {"runs": [
                {"text": "Album"}, {"text": " • "}, {"text": "Artist"}, {"text": " • "}, {"text": "2026"}
            ]}}}));
        let json = serde_json::json!({"musicShelfRenderer": {"contents": [complete, make_row("MPREb_no_subtitle")]}});
        let page = album_search_page(&json.to_string()).unwrap();
        assert_eq!(page.items.len(), 2);
        assert_eq!(page.items[0].artist, "Artist");
        assert!(page.items[1].artist.is_empty());
        assert!(page.items[1].available);
        assert!(page.items[1].art_url.is_none());
        assert!(album_search_page(r#"{"unexpected": []}"#).is_err());
        assert!(album_search_page(&serde_json::json!({"musicShelfRenderer": {"contents": [
            make_row("https://evil.test")
        ]}}).to_string()).is_err());
    }
    #[test]
    #[ignore = "network: unofficial Music search and collection responses"]
    fn live_search_and_album() {
        let _serial = LIVE_TEST.lock().unwrap();
        let songs = search("Daft Punk Get Lucky", SearchKind::Songs, None).unwrap();
        assert!(!songs.items.is_empty());
        let albums = search("Daft Punk Random Access Memories", SearchKind::Albums, None).unwrap();
        let album = albums.items.first().expect("album result");
        assert!(!collection(&album.id, CollectionKind::Album, None, None).unwrap().items.is_empty());
        let playlists = search("Daft Punk", SearchKind::Playlists, None).unwrap();
        let playlist = playlists.items.first().expect("playlist result");
        let tracks = collection(&playlist.id, CollectionKind::Playlist, None, None).unwrap();
        assert!(!tracks.items.is_empty());
        eprintln!("Live public reads: {} songs, {} albums, {} playlists, {} playlist tracks",
            songs.items.len(), albums.items.len(), playlists.items.len(), tracks.items.len());
        if let Some(cursor) = tracks.continuation {
            collection(&playlist.id, CollectionKind::Playlist, Some(&cursor), None).expect("playlist continuation");
        }
        if let Some(cursor) = songs.continuation {
            let more = search("Daft Punk Get Lucky", SearchKind::Songs, Some(&cursor)).expect("song continuation");
            assert!(!more.items.is_empty());
            eprintln!("Live song continuation: {} items", more.items.len());
        }
    }

    #[test]
    #[ignore = "network: public Music playlist continuation"]
    fn live_playlist_pagination() {
        let _serial = LIVE_TEST.lock().unwrap();
        // Public multi-page playlist, never account data or credentials.
        let id = "PLMC9KNkIncKtPzgY-5rmhvj7fax8fdxoj";
        let first = collection(id, CollectionKind::Playlist, None, None).unwrap();
        let cursor = first.continuation.expect("public playlist must exercise a real continuation");
        let next = collection(id, CollectionKind::Playlist, Some(&cursor), None).unwrap();
        assert!(!first.items.is_empty());
        assert!(!next.items.is_empty());
        eprintln!("Live playlist pages: {} + {} tracks", first.items.len(), next.items.len());
    }

    #[test]
    #[ignore = "network: album search and detail variants"]
    fn live_album_variants() {
        let _serial = LIVE_TEST.lock().unwrap();
        let mut failures = Vec::new();
        let mut opened = 0;
        for query in ["Frank Ocean Blonde", "Charli xcx brat", "Nirvana Nevermind",
            "Two Door Cinema Club Tourist History", "The Strokes The New Abnormal",
            "Daft Punk Random Access Memories"] {
            match search(query, SearchKind::Albums, None) {
                Ok(page) => {
                    if page.items.is_empty() { failures.push(format!("{query}: no search results")); }
                    for album in page.items.iter().take(2) {
                        match collection(&album.id, CollectionKind::Album, None, None) {
                            Ok(page) if !page.items.is_empty() => opened += 1,
                            Ok(_) => failures.push(format!("{query}: empty album {}", album.id)),
                            Err(error) => failures.push(format!("{query}: open {}: {error}", album.id)),
                        }
                    }
                }
                Err(error) => failures.push(format!("{query}: search: {error}")),
            }
        }
        assert!(failures.is_empty(), "{}", failures.join("\n"));
        eprintln!("Live album coverage: 6 queries, {opened} album detail reads");
    }
}

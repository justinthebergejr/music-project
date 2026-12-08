//! Music browse adapter. Fixed endpoints, bounded IO, no raw error bodies/headers in IPC.
//! Upstream supplies query builders/parsers, not our transport. Requests are anonymous
//! unless the caller passes the signed-in session (`Auth`), which never leaves Rust.
use std::io::Read;
use std::sync::Mutex;
use std::time::Duration;
use serde::{Deserialize, Serialize};
use ytmapi_rs::auth::noauth::NoAuthToken;
use ytmapi_rs::auth::AuthToken;
use ytmapi_rs::common::{AlbumID, ArtistChannelID, PlaylistID, Thumbnail, YoutubeID};
use ytmapi_rs::continuations::ParseFromContinuable;
use ytmapi_rs::parse::SearchResultPlaylist;
use ytmapi_rs::query::search::{AlbumsFilter, ArtistsFilter, PlaylistsFilter, SongsFilter};
use ytmapi_rs::query::{
    GetAlbumQuery, GetArtistQuery, GetContinuationsQuery, GetPlaylistTracksQuery, PostQuery, Query, SearchQuery,
};

const ORIGIN: &str = "https://music.youtube.com";

/// The signed-in session, borrowed for one request: the desktop app's Google cookies
/// (built only by `account.rs`), or a Google OAuth access token (the web server, whose
/// listener signs in with a device code).
#[derive(Clone, Copy)]
pub(crate) enum Auth<'a> {
    Cookie { cookie: &'a str, sapisid: &'a str },
    #[allow(dead_code)]
    Bearer(&'a str),
}

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum LibraryKind { Playlists, Artists, Albums }

const MAX_BYTES: u64 = 4 * 1024 * 1024;
const MAX_ITEMS: usize = 200;
/// One Music request at a time. Callers wait their turn (each request is bounded by a
/// 12s timeout) instead of failing: the profile and library reads start together.
pub(crate) static REQUEST: Mutex<()> = Mutex::new(());

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum SearchKind { Songs, Artists, Albums, Playlists }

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
    /// Linked artists, in display order. Plain-text artists stay only in `artist`.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub artists: Vec<Link>,
    /// The song's album, when the response links it.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub album_id: Option<String>,
    /// Short secondary metadata: an album's year or a song's play count.
    pub detail: Option<String>,
    pub available: bool,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub(crate) struct Link {
    pub name: String,
    pub id: String,
}

fn artist_link(name: &str, id: Option<&str>) -> Option<Link> {
    let id = id?;
    let valid = id.starts_with("UC") && id.len() <= 64
        && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-');
    (valid && !name.trim().is_empty()).then(|| Link { name: name.chars().take(200).collect(), id: id.to_owned() })
}

fn album_link(id: &str) -> Option<String> {
    validate_collection(id, CollectionKind::Album).ok().map(|_| id.to_owned())
}

/// Artist and album links from a list row's text runs (search, playlist, liked songs).
fn row_links(row: &serde_json::Value) -> (Vec<Link>, Option<String>) {
    let mut artists = Vec::new();
    let mut album = None;
    let columns = row.get("flexColumns").and_then(|v| v.as_array()).map(Vec::as_slice).unwrap_or(&[]);
    for column in columns {
        let runs = column.pointer("/musicResponsiveListItemFlexColumnRenderer/text/runs")
            .and_then(|v| v.as_array()).map(Vec::as_slice).unwrap_or(&[]);
        for run in runs {
            let Some(id) = run.pointer("/navigationEndpoint/browseEndpoint/browseId").and_then(|v| v.as_str()) else { continue };
            let name = run.get("text").and_then(|v| v.as_str()).unwrap_or("");
            if let Some(link) = artist_link(name, Some(id)) {
                if !artists.iter().any(|a: &Link| a.id == link.id) { artists.push(link); }
            } else if album.is_none() {
                album = album_link(id);
            }
        }
    }
    (artists, album)
}

/// Links per video ID across every list row in a response.
fn links_by_video(json: &serde_json::Value) -> std::collections::HashMap<String, (Vec<Link>, Option<String>)> {
    let mut found = std::collections::HashMap::new();
    collect_rows(json, &mut |row| {
        let id = row.pointer("/playlistItemData/videoId")
            .or_else(|| row.pointer("/overlay/musicItemThumbnailOverlayRenderer/content/musicPlayButtonRenderer/playNavigationEndpoint/watchEndpoint/videoId"))
            .and_then(|v| v.as_str());
        if let Some(id) = id { found.entry(id.to_owned()).or_insert_with(|| row_links(row)); }
    });
    found
}

fn collect_rows(json: &serde_json::Value, visit: &mut impl FnMut(&serde_json::Value)) {
    match json {
        serde_json::Value::Object(map) => {
            if let Some(row) = map.get("musicResponsiveListItemRenderer") { visit(row); }
            for value in map.values() { collect_rows(value, visit); }
        }
        serde_json::Value::Array(items) => for value in items { collect_rows(value, visit); },
        _ => {}
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Page {
    pub items: Vec<Item>,
    pub continuation: Option<String>,
    /// A playlist's own details (first page only).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub header: Option<PlaylistHeader>,
    /// Per-row IDs for removing songs from the account's own playlist, aligned with `items`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub set_video_ids: Option<Vec<String>>,
}

impl Page {
    pub(crate) fn new(items: Vec<Item>, continuation: Option<String>) -> Self {
        Page { items, continuation, header: None, set_video_ids: None }
    }
}

/// What a playlist page says about the playlist itself. `owned` is true only when the
/// signed-in account can edit it.
#[derive(Serialize, Default, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PlaylistHeader {
    pub title: Option<String>,
    pub description: Option<String>,
    /// `PUBLIC`, `UNLISTED` or `PRIVATE`, when the account owns the playlist.
    pub privacy: Option<&'static str>,
    pub owned: bool,
}

pub(crate) fn search(query: &str, kind: SearchKind, continuation: Option<&str>) -> Result<Page, String> {
    let query = validate_search(query)?;
    validate_cursor(continuation)?;
    let _guard = REQUEST.lock().map_err(|_| "Music unavailable")?;
    match kind {
        SearchKind::Songs => {
            let q = SearchQuery::new_filtered(query, SongsFilter);
            let (songs, cursor, mut links) = page_with_links::<_, NoAuthToken>(&q, continuation, None)?;
            finish(songs.into_iter().map(|s| {
                let id: String = s.video_id.get_raw().into();
                let (artists, linked_album) = links.remove(&id).unwrap_or_default();
                let album_id = s.album.as_ref().and_then(|a| album_link(a.id.get_raw())).or(linked_album);
                Item { id, kind: "song", title: s.title, artist: s.artist,
                    album: s.album.map(|a| a.name), duration_sec: duration(&s.duration),
                    art_url: artwork(&s.thumbnails), artists, album_id, detail: None, available: true }
            }).collect(), cursor)
        }
        SearchKind::Artists => {
            let q = SearchQuery::new_filtered(query, ArtistsFilter);
            artist_search_page(&request(&q, continuation, None)?)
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
                    duration_sec: 0, art_url: artwork(&thumbnails), artists: Vec::new(), album_id: None, detail: None, available: true })
            }).collect();
            finish(items, cursor)
        }
    }
}

/// `auth` lets private library playlists (and Liked songs, `LM`) open when signed in.
pub(crate) fn collection(id: &str, kind: CollectionKind, continuation: Option<&str>, auth: Option<Auth<'_>>) -> Result<Page, String> {
    validate_collection(id, kind)?;
    validate_cursor(continuation)?;
    let _guard = REQUEST.lock().map_err(|_| "Music unavailable")?;
    match kind {
        CollectionKind::Album => {
            if continuation.is_some() { return Err("Album continuation unsupported".into()); }
            let q = GetAlbumQuery::new(AlbumID::from_raw(id));
            let raw = request(&q, None, auth)?;
            let album = ytmapi_rs::process_json::<GetAlbumQuery<'_>, NoAuthToken>(raw, &q)
                .map_err(response_changed)?;
            let artist = album.artists.iter().map(|a| a.name.as_str()).collect::<Vec<_>>().join(", ");
            let links: Vec<Link> = album.artists.iter()
                .filter_map(|a| artist_link(&a.name, a.id.as_ref().map(|id| id.get_raw()))).collect();
            let album_id = album_link(id);
            let art = artwork(&album.thumbnails);
            finish(album.tracks.into_iter().map(|s| Item {
                id: s.video_id.get_raw().into(), kind: "song", title: s.title, artist: artist.clone(),
                album: Some(album.title.clone()), duration_sec: duration(&s.duration),
                art_url: art.clone(), artists: links.clone(), album_id: album_id.clone(), detail: None, available: true,
            }).collect(), None)
        }
        // YouTube Music returns channel uploads ("UU") as an empty page; youtube.com has them.
        CollectionKind::Playlist if id.starts_with("UU") || id.starts_with("VLUU") => uploads_page(id, continuation),
        CollectionKind::Playlist => {
            let browse_id = if id.starts_with("VL") { id.to_owned() } else { format!("VL{id}") };
            let q = GetPlaylistTracksQuery::new(PlaylistID::from_raw(browse_id));
            playlist_page_with_auth(&request(&q, continuation, auth)?, auth.is_some())
        }
    }
}

/// The signed-in account's saved playlists, artists, or albums.
/// Parsed directly from YouTube Music's browse JSON so empty shelves, `itemSectionRenderer`
/// wrappers, optional years/subtitles, and exhausted continuations never fail with a false
/// "Library unavailable" error.
pub(crate) fn library(kind: LibraryKind, continuation: Option<&str>, auth: Auth<'_>) -> Result<Page, String> {
    validate_cursor(continuation)?;
    let _guard = REQUEST.lock().map_err(|_| "Music unavailable")?;
    match kind {
        LibraryKind::Playlists => {
            let json = library_browse("FEmusic_liked_playlists", None, continuation, auth)?;
            parse_library_playlists(&json, continuation.is_some())
        }
        LibraryKind::Artists => {
            let json = library_browse("FEmusic_library_corpus_artists", Some("ggMGKgQIARAA"), continuation, auth)?;
            let page = parse_library_artists(&json, continuation.is_some())?;
            if continuation.is_none() && page.items.is_empty() {
                let fallback = library_browse("FEmusic_library_corpus_track_artists", Some("ggMGKgQIARAA"), None, auth)?;
                return parse_library_artists(&fallback, false);
            }
            Ok(page)
        }
        LibraryKind::Albums => {
            let json = library_browse("FEmusic_liked_albums", Some("ggMGKgQIABAB"), continuation, auth)?;
            parse_library_albums(&json, continuation.is_some())
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Artist {
    pub id: String,
    pub name: String,
    pub description: Option<String>,
    pub subscribers: Option<String>,
    pub art_url: Option<String>,
    /// The artist's full song list, openable as a playlist.
    pub songs_playlist: Option<String>,
    pub songs: Vec<Item>,
    pub albums: Vec<Item>,
    pub singles: Vec<Item>,
    /// A channel's own playlists.
    pub playlists: Vec<Item>,
    /// `artist` for a YouTube Music artist page, `channel` for an ordinary channel.
    pub kind: &'static str,
    /// YouTube's badge: `artist` (official artist channel) or `verified`.
    pub verified: Option<&'static str>,
    /// Whether the signed-in account follows this artist. Absent when signed out.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub subscribed: Option<bool>,
}

/// An artist page: header, popular songs, and releases. Metadata only.
pub(crate) fn artist(id: &str, auth: Option<Auth<'_>>) -> Result<Artist, String> {
    if !id.starts_with("UC") || id.len() > 64
        || !id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-') {
        return Err("Invalid Music artist".into());
    }
    let _guard = REQUEST.lock().map_err(|_| "Music unavailable")?;
    let mut page = artist_page(id, auth)?;

    // Song lengths (and covers) come from the full song list: the artist's songs
    // playlist, or a channel's uploads. Best effort: the page is useful without them.
    if let Some(list) = page.songs_playlist.clone() {
        let full = if page.kind == "channel" { uploads_page(&list, None).ok() } else { playlist_first_page(&list, auth) };
        if let Some(full) = full {
            if page.kind == "channel" {
                let songs: Vec<Item> = full.items.into_iter().filter(|s| s.available).take(100).collect();
                if !songs.is_empty() { page.songs = songs; }
            } else {
                for song in &mut page.songs {
                    if let Some(found) = full.items.iter().find(|f| f.id == song.id) {
                        song.duration_sec = found.duration_sec;
                        if song.art_url.is_none() { song.art_url = found.art_url.clone(); }
                    }
                }
            }
        }
    }
    // Bio and badge live on the regular YouTube channel page.
    if let Some(about) = channel_about(id) {
        if page.description.is_none() { page.description = about.description; }
        page.verified = about.verified;
    }
    Ok(page)
}

fn playlist_first_page(id: &str, auth: Option<Auth<'_>>) -> Option<Page> {
    validate_collection(id, CollectionKind::Playlist).ok()?;
    let browse_id = if id.starts_with("VL") { id.to_owned() } else { format!("VL{id}") };
    let q = GetPlaylistTracksQuery::new(PlaylistID::from_raw(browse_id));
    playlist_page(&request(&q, None, auth).ok()?).ok()
}

struct About { description: Option<String>, verified: Option<&'static str> }

/// The channel's description and verification badge from youtube.com. Anonymous, fixed
/// endpoint, bounded like every other Music read.
fn channel_about(id: &str) -> Option<About> {
    let json = web_browse(serde_json::json!({"browseId": id})).ok()?;
    Some(parse_about(&json))
}

/// Anonymous youtube.com browse: one fixed endpoint, same bounds as Music reads.
fn web_browse(mut body: serde_json::Value) -> Result<serde_json::Value, String> {
    body["context"] = serde_json::json!({"client": {"clientName": "WEB", "clientVersion": "2.20261201.00.00", "hl": "en", "gl": "US"}});
    let agent = ureq::AgentBuilder::new().timeout(Duration::from_secs(12)).redirects(0).build();
    let response = agent.post("https://www.youtube.com/youtubei/v1/browse?prettyPrint=false")
        .set("Content-Type", "application/json").set("Origin", "https://www.youtube.com")
        .send_string(&body.to_string())
        .map_err(|error| match error {
            ureq::Error::Status(429, _) => "Music rate limited",
            _ => "Music unavailable",
        })?;
    serde_json::from_str(&read_response(response.into_reader())?).map_err(|_| "Invalid Music response".into())
}

/// A channel's uploads playlist, read from youtube.com.
fn uploads_page(id: &str, continuation: Option<&str>) -> Result<Page, String> {
    let id = id.strip_prefix("VL").unwrap_or(id);
    let body = match continuation {
        Some(token) => serde_json::json!({"continuation": token}),
        None => serde_json::json!({"browseId": format!("VL{id}")}),
    };
    let json = web_browse(body)?;
    let page = parse_uploads(&json);
    if page.items.is_empty() && continuation.is_none() && json.get("contents").is_none() {
        return Err("Music response changed".into());
    }
    finish(page.items, page.continuation)
}

fn parse_uploads(json: &serde_json::Value) -> Page {
    let mut items = Vec::new();
    collect_key(json, "lockupViewModel", &mut |lockup| {
        if items.len() >= MAX_ITEMS { return; }
        if lockup.get("contentType").and_then(|v| v.as_str()) != Some("LOCKUP_CONTENT_TYPE_VIDEO") { return; }
        let Some(id) = lockup.get("contentId").and_then(|v| v.as_str()) else { return };
        if id.len() != 11 || !id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-') { return; }
        let meta = lockup.pointer("/metadata/lockupMetadataViewModel");
        let title = meta.and_then(|m| m.pointer("/title/content")).and_then(|v| v.as_str()).unwrap_or("").to_owned();
        let byline = meta.and_then(|m| m.pointer("/metadata/contentMetadataViewModel/metadataRows/0/metadataParts/0/text"));
        let artist = byline.and_then(|b| b.get("content")).and_then(|v| v.as_str()).unwrap_or("").to_owned();
        let channel = byline.and_then(|b| b.pointer("/commandRuns/0/onTap/innertubeCommand/browseEndpoint/browseId")).and_then(|v| v.as_str());
        let artists = artist_link(&artist, channel).into_iter().collect();
        let mut length = 0;
        collect_key(lockup, "thumbnailBadgeViewModel", &mut |badge| {
            if length == 0 { length = duration(badge.get("text").and_then(|v| v.as_str()).unwrap_or("")); }
        });
        let art_url = lockup.pointer("/contentImage/thumbnailViewModel/image/sources").and_then(json_artwork);
        items.push(Item { id: id.to_owned(), kind: "song", title, artist, album: None, duration_sec: length,
            art_url, artists, album_id: None, detail: None, available: true });
    });
    let mut next = None;
    for key in ["continuationItemViewModel", "continuationItemRenderer"] {
        collect_key(json, key, &mut |item| {
            if next.is_none() {
                next = item.pointer("/continuationEndpoint/continuationCommand/token")
                    .or_else(|| item.pointer("/continuationCommand/innertubeCommand/continuationCommand/token"))
                    .or_else(|| item.pointer("/continuationCommand/token"))
                    .and_then(|v| v.as_str()).map(str::to_owned);
            }
        });
    }
    Page::new(items, next)
}

fn parse_about(json: &serde_json::Value) -> About {
    let description = json.pointer("/metadata/channelMetadataRenderer/description").and_then(|v| v.as_str())
        .map(str::trim).filter(|d| !d.is_empty()).map(|d| d.chars().take(2000).collect());
    let header = json.get("header").map(|h| h.to_string()).unwrap_or_default();
    let verified = if header.contains("AUDIO_BADGE") || header.contains("BADGE_STYLE_TYPE_VERIFIED_ARTIST") {
        Some("artist")
    } else if header.contains("CHECK_CIRCLE_FILLED") || header.contains("BADGE_STYLE_TYPE_VERIFIED") {
        Some("verified")
    } else { None };
    About { description, verified }
}

fn artist_page(id: &str, auth: Option<Auth<'_>>) -> Result<Artist, String> {
    let q = GetArtistQuery::new(ArtistChannelID::from_raw(id));
    let raw = request(&q, None, auth)?;
    let artist = match ytmapi_rs::process_json::<GetArtistQuery<'_>, NoAuthToken>(raw.clone(), &q) {
        Ok(artist) => artist,
        // Ordinary YouTube channels (uploaders, not Music artists) use a different page.
        Err(error) => return channel_page(id, &raw).map(|mut channel| {
            if auth.is_some() { channel.subscribed = serde_json::from_str(&raw).ok().as_ref().and_then(artist_subscribed); }
            channel
        }).map_err(|_| response_changed(error)),
    };
    let releases = |list: Option<ytmapi_rs::parse::GetArtistAlbums>| -> Vec<Item> {
        list.map(|list| list.results).unwrap_or_default().into_iter().filter_map(|a| {
            let id = a.album_id.get_raw().to_owned();
            validate_collection(&id, CollectionKind::Album).ok()?;
            Some(Item { id, kind: "album", title: a.title, artist: artist.name.clone(), album: None,
                duration_sec: 0, art_url: artwork(&a.thumbnails), artists: Vec::new(), album_id: None, detail: year(&a.year), available: true })
        }).take(MAX_ITEMS).collect()
    };
    let top = artist.top_releases;
    let albums = releases(top.albums);
    // ytmapi-rs 0.3.4 only reads the Albums shelf (its Singles branch is a stub), so
    // read "Singles" / "Singles & EPs" from the page ourselves.
    let singles = match releases(top.singles) {
        found if !found.is_empty() => found,
        _ => singles_shelf(&raw, &artist.name),
    };
    let songs_playlist = top.songs.as_ref().map(|s| s.browse_id.get_raw().to_owned())
        .filter(|id| validate_collection(id, CollectionKind::Playlist).is_ok());
    let songs = top.songs.map(|s| s.results).unwrap_or_default().into_iter().map(|s| {
        let album_id = s.album.id.get_raw().to_owned();
        // Songs carry no artwork of their own here; use their release's cover when listed.
        let art_url = albums.iter().chain(singles.iter()).find(|a| a.id == album_id)
            .and_then(|a| a.art_url.clone());
        let links = s.artists.iter().filter_map(|a| artist_link(&a.name, a.id.as_ref().map(|id| id.get_raw()))).collect();
        Item { id: s.video_id.get_raw().into(), kind: "song", title: s.title,
            artist: s.artists.iter().map(|a| a.name.as_str()).collect::<Vec<_>>().join(", "),
            album: Some(s.album.name), duration_sec: 0, art_url,
            artists: links, album_id: album_link(&album_id),
            detail: Some(s.plays).filter(|p| !p.is_empty() && p.len() <= 32), available: true }
    }).take(MAX_ITEMS).collect::<Vec<_>>();
    for list in [&songs, &albums, &singles] {
        // Same ID checks as every other page.
        if let Err(error) = finish_check(list) { return Err(error); }
    }
    Ok(Artist {
        id: artist.channel_id.get_raw().to_owned(), name: artist.name,
        description: artist.description.map(|d| d.chars().take(2000).collect()),
        subscribers: artist.subscribers, art_url: artwork(&artist.thumbnails),
        songs_playlist, songs, albums, singles, playlists: Vec::new(), kind: "artist", verified: None,
        subscribed: if auth.is_some() { serde_json::from_str(&raw).ok().as_ref().and_then(artist_subscribed) } else { None },
    })
}

/// Album cards from the artist page's singles/EPs carousel.
fn singles_shelf(raw: &str, artist: &str) -> Vec<Item> {
    let Ok(json) = serde_json::from_str::<serde_json::Value>(raw) else { return Vec::new() };
    let mut shelves = Vec::new();
    collect_key(&json, "musicCarouselShelfRenderer", &mut |shelf| shelves.push(shelf.clone()));
    for shelf in &shelves {
        let title = shelf.pointer("/header/musicCarouselShelfBasicHeaderRenderer/title")
            .map(|t| text(Some(t))).unwrap_or_default().to_ascii_lowercase();
        if !matches!(title.as_str(), "singles" | "singles & eps" | "singles and eps" | "eps") { continue; }
        let cards = shelf.get("contents").and_then(|c| c.as_array()).map(Vec::as_slice).unwrap_or(&[]);
        return cards.iter().filter_map(|card| card.get("musicTwoRowItemRenderer"))
            .filter_map(card_item)
            .filter(|item| item.kind == "album")
            .map(|mut item| { if item.artist.is_empty() { item.artist = artist.to_owned(); } item })
            .take(MAX_ITEMS).collect();
    }
    Vec::new()
}

/// A plain channel page read directly: header, uploads, and any linked albums.
fn channel_page(id: &str, raw: &str) -> Result<Artist, String> {
    let json: serde_json::Value = serde_json::from_str(raw).map_err(|_| "Invalid Music response")?;
    let header = json.get("header").and_then(|h| h.as_object()).and_then(|h| h.values().next())
        .ok_or("Music response changed")?;
    let name = text(header.get("title"));
    if name.is_empty() { return Err("Music response changed".into()); }
    let art_url = header.pointer("/thumbnail/musicThumbnailRenderer/thumbnail/thumbnails")
        .or_else(|| header.pointer("/foregroundThumbnail/musicThumbnailRenderer/thumbnail/thumbnails"))
        .or_else(|| find_key(header, "thumbnails")).and_then(json_artwork);
    let subscribers = Some(text(header.pointer("/subscriptionButton/subscribeButtonRenderer/subscriberCountText")))
        .filter(|s| !s.is_empty() && s.len() <= 64);
    let description = Some(text(header.get("description"))).filter(|d| !d.is_empty())
        .map(|d| d.chars().take(2000).collect());

    let mut songs: Vec<Item> = Vec::new();
    let mut albums: Vec<Item> = Vec::new();
    let mut playlists: Vec<Item> = Vec::new();
    collect_rows(&json, &mut |row| {
        let item = song_row(row);
        if item.available && songs.len() < 100 && !songs.iter().any(|s| s.id == item.id) { songs.push(item); }
    });
    collect_key(&json, "musicTwoRowItemRenderer", &mut |card| {
        let title = text(card.get("title"));
        let art = card.pointer("/thumbnailRenderer/musicThumbnailRenderer/thumbnail/thumbnails").and_then(json_artwork);
        if let Some(video) = card.pointer("/navigationEndpoint/watchEndpoint/videoId").and_then(|v| v.as_str()) {
            if songs.len() < 100 && !songs.iter().any(|s| s.id == video) {
                songs.push(Item { id: video.to_owned(), kind: "song", title, artist: name.clone(), album: None,
                    duration_sec: 0, art_url: art, artists: Vec::new(), album_id: None,
                    detail: view_count(&text(card.get("subtitle"))), available: true });
            }
        } else if let Some(album) = card.pointer("/navigationEndpoint/browseEndpoint/browseId").and_then(|v| v.as_str()).and_then(album_link) {
            if albums.len() < MAX_ITEMS && !albums.iter().any(|a| a.id == album) {
                let subtitle = text(card.get("subtitle"));
                albums.push(Item { id: album, kind: "album", title, artist: name.clone(), album: None, duration_sec: 0,
                    art_url: art, artists: Vec::new(), album_id: None,
                    detail: subtitle.rsplit(" • ").next().and_then(year), available: true });
            }
        } else if let Some(list) = card.pointer("/navigationEndpoint/browseEndpoint/browseId").and_then(|v| v.as_str())
            .filter(|id| (id.starts_with("VLPL") || id.starts_with("PL") || id.starts_with("VLOLAK5uy_"))
                && validate_collection(id, CollectionKind::Playlist).is_ok()) {
            let list = list.strip_prefix("VL").unwrap_or(list).to_owned();
            if playlists.len() < MAX_ITEMS && !playlists.iter().any(|p| p.id == list) {
                playlists.push(Item { id: list, kind: "playlist", title, artist: name.clone(), album: None, duration_sec: 0,
                    art_url: art, artists: Vec::new(), album_id: None, detail: None, available: true });
            }
        }
    });
    // Rows without a valid video ID would fail the shared checks; drop them instead.
    songs.retain(|s| s.id.len() == 11 && s.id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-'));
    finish_check(&songs)?;
    finish_check(&albums)?;
    finish_check(&playlists)?;
    // Every channel's uploads are the "UU" playlist: same ID after the "UC" prefix.
    let uploads = id.strip_prefix("UC").map(|rest| format!("UU{rest}"));
    Ok(Artist { id: id.to_owned(), name: name.chars().take(200).collect(), description, subscribers, art_url,
        songs_playlist: uploads, songs, albums, singles: Vec::new(), playlists, kind: "channel", verified: None, subscribed: None })
}

/// "Channel • 12K views" -> "12K". Anything else is not shown as a play count.
fn view_count(subtitle: &str) -> Option<String> {
    subtitle.split(" • ").find_map(play_count)
}

/// "2.4B plays" or "1.2M views" → the count. Cards say either, depending on the shelf.
fn play_count(part: &str) -> Option<String> {
    let part = part.trim();
    ["views", "view", "plays", "play"].iter().find_map(|unit| part.strip_suffix(unit).and_then(|rest| rest.strip_suffix(' ')))
        .filter(|count| !count.is_empty() && count.len() <= 16 && count.starts_with(|c: char| c.is_ascii_digit()))
        .map(str::to_owned)
}

fn collect_key(json: &serde_json::Value, key: &str, visit: &mut impl FnMut(&serde_json::Value)) {
    match json {
        serde_json::Value::Object(map) => {
            if let Some(found) = map.get(key) { visit(found); }
            for value in map.values() { collect_key(value, key, visit); }
        }
        serde_json::Value::Array(items) => for value in items { collect_key(value, key, visit); },
        _ => {}
    }
}

/// Songs to continue with after `video_id` when the queue runs out: YouTube Music's radio
/// for it (what it would autoplay), without the song itself.
pub(crate) fn radio(video_id: &str, auth: Option<Auth<'_>>) -> Result<Vec<Item>, String> {
    if video_id.len() != 11 || !video_id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-') {
        return Err("Invalid Music item".into());
    }
    let _guard = REQUEST.lock().map_err(|_| "Music unavailable")?;
    let mut body = serde_json::Map::new();
    body.insert("videoId".into(), video_id.into());
    body.insert("playlistId".into(), format!("RDAMVM{video_id}").into());
    body.insert("isAudioOnly".into(), true.into());
    body.insert("enablePersistentPlaylistPanel".into(), true.into());
    let raw = post("https://music.youtube.com/youtubei/v1/next?prettyPrint=false", body, None, auth)?;
    let json: serde_json::Value = serde_json::from_str(&raw).map_err(|_| "Invalid Music response")?;
    Ok(radio_items(&json, video_id))
}

fn radio_items(json: &serde_json::Value, seed: &str) -> Vec<Item> {
    let Some(contents) = find_key(json, "playlistPanelRenderer").and_then(|p| p.get("contents")).and_then(|c| c.as_array()) else {
        return Vec::new();
    };
    let mut seen = std::collections::HashSet::new();
    contents.iter().filter_map(|entry| {
        let row = entry.get("playlistPanelVideoRenderer")
            .or_else(|| entry.pointer("/playlistPanelVideoWrapperRenderer/primaryRenderer/playlistPanelVideoRenderer"))?;
        let id = row.get("videoId").and_then(|v| v.as_str())?;
        if id == seed || id.len() != 11 || !seen.insert(id.to_owned()) { return None; }
        let runs = row.pointer("/longBylineText/runs").and_then(|v| v.as_array());
        let mut artists = Vec::new();
        let mut album_id = None;
        let mut album = None;
        for run in runs.into_iter().flatten() {
            let name = run.get("text").and_then(|v| v.as_str()).unwrap_or("");
            let browse = run.pointer("/navigationEndpoint/browseEndpoint/browseId").and_then(|v| v.as_str());
            if let Some(link) = artist_link(name, browse) { artists.push(link); }
            else if let Some(b) = browse.filter(|b| b.starts_with("MPRE")) { album_id = Some(b.to_owned()); album = Some(name.to_owned()); }
        }
        let artist = text(row.get("shortBylineText"));
        Some(Item {
            id: id.to_owned(), kind: "song", title: text(row.get("title")),
            artist: if artist.is_empty() { artists.iter().map(|a| a.name.clone()).collect::<Vec<_>>().join(", ") } else { artist },
            album, duration_sec: duration(&text(row.get("lengthText"))),
            art_url: row.pointer("/thumbnail/thumbnails").and_then(json_artwork),
            artists, album_id, detail: None, available: true,
        })
    }).collect()
}

/// The music video to show for a track: the track itself when it is already a video,
/// the signed-in counterpart for audio tracks, else an official video found by search.
/// `None` means no video worth showing.
pub(crate) fn music_video(video_id: &str, title: &str, artist: &str, auth: Option<Auth<'_>>) -> Result<Option<String>, String> {
    if video_id.len() != 11 || !video_id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-') {
        return Err("Invalid Music item".into());
    }
    let _guard = REQUEST.lock().map_err(|_| "Music unavailable")?;
    let mut body = serde_json::Map::new();
    body.insert("videoId".into(), video_id.into());
    body.insert("isAudioOnly".into(), true.into());
    body.insert("enablePersistentPlaylistPanel".into(), true.into());
    let raw = post("https://music.youtube.com/youtubei/v1/next?prettyPrint=false", body, None, auth)?;
    let json: serde_json::Value = serde_json::from_str(&raw).map_err(|_| "Invalid Music response")?;
    match watch_video(&json) {
        WatchVideo::IsVideo => return Ok(Some(video_id.to_owned())),
        WatchVideo::Counterpart(id) => return Ok(Some(id)),
        WatchVideo::AudioOnly => {}
    }
    let query = format!("{title} {artist}");
    let query = validate_search(&query).or_else(|_| validate_search(title))?;
    let mut body = serde_json::Map::new();
    body.insert("query".into(), query.into());
    body.insert("params".into(), "EgWKAQIQAWoKEAkQChAFEAMQBA%3D%3D".into()); // Videos filter
    let raw = post("https://music.youtube.com/youtubei/v1/search?prettyPrint=false", body, None, None)?;
    let json: serde_json::Value = serde_json::from_str(&raw).map_err(|_| "Invalid Music response")?;
    Ok(official_video(&json, title, artist))
}

enum WatchVideo { IsVideo, Counterpart(String), AudioOnly }

fn video_type(renderer: &serde_json::Value) -> &str {
    renderer.pointer("/navigationEndpoint/watchEndpoint/watchEndpointMusicSupportedConfigs/watchEndpointMusicConfig/musicVideoType")
        .and_then(|v| v.as_str()).unwrap_or("")
}

fn watch_video(json: &serde_json::Value) -> WatchVideo {
    if let Some(wrapper) = find_key(json, "playlistPanelVideoWrapperRenderer") {
        let counterpart = wrapper.pointer("/counterpart/0/counterpartRenderer/playlistPanelVideoRenderer");
        if let Some(id) = counterpart.and_then(|c| c.get("videoId")).and_then(|v| v.as_str()) {
            let primary = wrapper.pointer("/primaryRenderer/playlistPanelVideoRenderer").map(video_type).unwrap_or("");
            if primary == "MUSIC_VIDEO_TYPE_ATV" && id.len() == 11 { return WatchVideo::Counterpart(id.to_owned()); }
            if primary != "MUSIC_VIDEO_TYPE_ATV" { return WatchVideo::IsVideo; }
        }
    }
    match find_key(json, "playlistPanelVideoRenderer").map(video_type) {
        Some("MUSIC_VIDEO_TYPE_OMV" | "MUSIC_VIDEO_TYPE_UGC" | "MUSIC_VIDEO_TYPE_OFFICIAL_SOURCE_MUSIC") => WatchVideo::IsVideo,
        _ => WatchVideo::AudioOnly,
    }
}

fn loose(text: &str) -> String {
    text.to_lowercase().chars().filter(|c| c.is_alphanumeric()).collect()
}

/// First official music video whose title contains the song title and whose channel
/// column names the (first) artist.
fn official_video(json: &serde_json::Value, title: &str, artist: &str) -> Option<String> {
    let want_title = loose(title);
    let want_artist = loose(artist.split([',', '&']).next().unwrap_or(artist));
    if want_title.is_empty() { return None; }
    let mut found = None;
    collect_rows(json, &mut |row| {
        if found.is_some() { return; }
        let watch = row.pointer("/overlay/musicItemThumbnailOverlayRenderer/content/musicPlayButtonRenderer/playNavigationEndpoint/watchEndpoint");
        let kind = watch.and_then(|w| w.pointer("/watchEndpointMusicSupportedConfigs/watchEndpointMusicConfig/musicVideoType")).and_then(|v| v.as_str());
        let Some(id) = watch.and_then(|w| w.get("videoId")).and_then(|v| v.as_str()) else { return };
        if kind != Some("MUSIC_VIDEO_TYPE_OMV") || id.len() != 11 { return; }
        let column = |n| text(row.pointer(&format!("/flexColumns/{n}/musicResponsiveListItemFlexColumnRenderer/text")));
        if loose(&column(0)).contains(&want_title) && (want_artist.is_empty() || loose(&column(1)).contains(&want_artist)) {
            found = Some(id.to_owned());
        }
    });
    found
}

#[derive(Serialize)]
pub(crate) struct Chip { pub title: String, pub params: String }

#[derive(Serialize)]
pub(crate) struct Shelf {
    pub title: String,
    pub strapline: Option<String>,
    /// `list` for song rows (Quick picks, Song mixes), `cards` for everything else.
    pub layout: &'static str,
    pub items: Vec<Item>,
}

#[derive(Serialize)]
pub(crate) struct Home {
    pub chips: Vec<Chip>,
    pub shelves: Vec<Shelf>,
    pub continuation: Option<String>,
}

const MAX_SHELVES: usize = 30;
const MAX_SHELF_ITEMS: usize = 50;

/// The account's YouTube Music home (anonymous when signed out). `params` is a mood
/// chip's filter, exactly as the home page supplied it.
pub(crate) fn home(params: Option<&str>, continuation: Option<&str>, auth: Option<Auth<'_>>) -> Result<Home, String> {
    validate_cursor(continuation)?;
    if let Some(params) = params {
        if params.is_empty() || params.len() > 512 || !params.bytes().all(|b| b.is_ascii_alphanumeric() || b"%_-=".contains(&b)) {
            return Err("Invalid Music continuation".into());
        }
    }
    let _guard = REQUEST.lock().map_err(|_| "Music unavailable")?;
    let mut body = serde_json::Map::new();
    body.insert("browseId".into(), "FEmusic_home".into());
    if let Some(params) = params { body.insert("params".into(), params.into()); }
    let raw = post("https://music.youtube.com/youtubei/v1/browse?prettyPrint=false", body, continuation, auth)?;
    let json: serde_json::Value = serde_json::from_str(&raw).map_err(|_| "Invalid Music response")?;
    if auth.is_some() && signed_out(&json) { return Err("Sign-in expired".into()); }
    parse_home(&json)
}

fn parse_home(json: &serde_json::Value) -> Result<Home, String> {
    let mut chips = Vec::new();
    collect_key(json, "chipCloudChipRenderer", &mut |chip| {
        let title = text(chip.get("text"));
        let params = chip.pointer("/navigationEndpoint/browseEndpoint/params").and_then(|v| v.as_str());
        let home = chip.pointer("/navigationEndpoint/browseEndpoint/browseId").and_then(|v| v.as_str()) == Some("FEmusic_home");
        if let (Some(params), true) = (params, home) {
            if !title.is_empty() && params.len() <= 512 && chips.len() < 30 {
                chips.push(Chip { title: title.chars().take(40).collect(), params: params.to_owned() });
            }
        }
    });
    let mut shelves = Vec::new();
    for key in ["musicCarouselShelfRenderer", "musicImmersiveCarouselShelfRenderer"] {
        collect_key(json, key, &mut |shelf| {
            if shelves.len() >= MAX_SHELVES { return; }
            let header = shelf.get("header").and_then(|h| h.as_object()).and_then(|h| h.values().next());
            let title = text(header.and_then(|h| h.get("title")));
            if title.is_empty() { return; }
            let strapline = Some(text(header.and_then(|h| h.get("strapline")))).filter(|s| !s.is_empty());
            let contents = shelf.get("contents").and_then(|v| v.as_array()).map(Vec::as_slice).unwrap_or(&[]);
            let mut items = Vec::new();
            let mut rows = 0;
            for entry in contents.iter().take(MAX_SHELF_ITEMS) {
                if let Some(row) = entry.get("musicResponsiveListItemRenderer") {
                    rows += 1;
                    let item = song_row(row);
                    if item.available { items.push(item); }
                } else if let Some(card) = entry.get("musicTwoRowItemRenderer") {
                    if let Some(item) = card_item(card) { items.push(item); }
                }
            }
            if items.is_empty() || finish_check(&items).is_err() { return; }
            shelves.push(Shelf { title: title.chars().take(120).collect(),
                strapline: strapline.map(|s| s.chars().take(80).collect()),
                layout: if rows > 0 && rows * 2 >= contents.len() { "list" } else { "cards" }, items });
        });
    }
    let mut continuation = None;
    for key in ["sectionListRenderer", "sectionListContinuation"] {
        if continuation.is_none() {
            continuation = find_key(json, key).and_then(|list| list.pointer("/continuations/0/nextContinuationData/continuation"))
                .and_then(|v| v.as_str()).filter(|t| t.len() <= 8192).map(str::to_owned);
        }
    }
    Ok(Home { chips, shelves, continuation })
}

/// A home/explore card: song, album, playlist (including mixes), or artist.
fn card_item(card: &serde_json::Value) -> Option<Item> {
    let title = text(card.get("title"));
    if title.is_empty() { return None; }
    let subtitle = text(card.get("subtitle"));
    let art_url = card.pointer("/thumbnailRenderer/musicThumbnailRenderer/thumbnail/thumbnails").and_then(json_artwork);
    let (artists, _) = subtitle_links(card.get("subtitle"));
    let plain = |kind: &'static str, id: String, artist: String, detail: Option<String>| Item {
        id, kind, title: title.chars().take(300).collect(), artist, album: None, duration_sec: 0,
        art_url: art_url.clone(), artists: artists.clone(), album_id: None, detail, available: true,
    };
    let nav = card.get("navigationEndpoint")?;
    if let Some(video) = nav.pointer("/watchEndpoint/videoId").and_then(|v| v.as_str()) {
        let parts: Vec<&str> = subtitle.split(" • ").filter(|p| !matches!(*p, "Song" | "Video") && play_count(p).is_none()).collect();
        return Some(plain("song", video.to_owned(), parts.join(" • "), view_count(&subtitle)));
    }
    if let Some(list) = nav.pointer("/watchPlaylistEndpoint/playlistId").and_then(|v| v.as_str()) {
        validate_collection(list, CollectionKind::Playlist).ok()?;
        return Some(plain("playlist", list.to_owned(), subtitle, None));
    }
    let id = nav.pointer("/browseEndpoint/browseId").and_then(|v| v.as_str())?;
    if let Some(album) = album_link(id) {
        return Some(plain("album", album, album_artist(card.get("subtitle")), subtitle.rsplit(" • ").next().and_then(year)));
    }
    if artist_link(&title, Some(id)).is_some() {
        return Some(plain("artist", id.to_owned(), String::new(), Some(subtitle).filter(|s| s.len() <= 64)));
    }
    let list = id.strip_prefix("VL").unwrap_or(id);
    if validate_collection(list, CollectionKind::Playlist).is_ok() && list != "LM" {
        return Some(plain("playlist", list.to_owned(), subtitle, None));
    }
    None // podcasts, moods, and other pages Malice does not open
}

fn subtitle_links(subtitle: Option<&serde_json::Value>) -> (Vec<Link>, Option<String>) {
    let mut artists = Vec::new();
    let runs = subtitle.and_then(|s| s.get("runs")).and_then(|v| v.as_array()).map(Vec::as_slice).unwrap_or(&[]);
    for run in runs {
        let id = run.pointer("/navigationEndpoint/browseEndpoint/browseId").and_then(|v| v.as_str());
        if let Some(link) = artist_link(run.get("text").and_then(|v| v.as_str()).unwrap_or(""), id) {
            if !artists.iter().any(|a: &Link| a.id == link.id) { artists.push(link); }
        }
    }
    (artists, None)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Profile {
    pub name: Option<String>,
    pub photo_url: Option<String>,
}

/// The signed-in account's display name and avatar, from the web client's account menu.
pub(crate) fn profile(auth: Auth<'_>) -> Result<Profile, String> {
    let _guard = REQUEST.lock().map_err(|_| "Music unavailable")?;
    let raw = post("https://music.youtube.com/youtubei/v1/account/account_menu?prettyPrint=false",
        serde_json::Map::new(), None, Some(auth))?;
    let json: serde_json::Value = serde_json::from_str(&raw).map_err(|_| "Invalid Music response")?;
    if signed_out(&json) { return Err("Sign-in expired".into()); }
    let header = find_key(&json, "activeAccountHeaderRenderer").ok_or("Account unavailable")?;
    let name = Some(text(header.get("accountName"))).filter(|n| !n.is_empty())
        .map(|n| n.chars().take(80).collect());
    let photo_url = header.pointer("/accountPhoto/thumbnails").and_then(|images| {
        let images = images.as_array()?;
        let best = images.iter().max_by_key(|i| i.get("width").and_then(|v| v.as_u64()).unwrap_or(0))?;
        avatar_url(best.get("url")?.as_str()?)
    });
    Ok(Profile { name, photo_url })
}

/// Avatars are served from `yt3.ggpht.com`, an alias of the allowlisted
/// `yt3.googleusercontent.com`. Rewrite the host instead of widening the image policy.
fn avatar_url(raw: &str) -> Option<String> {
    let raw = if raw.starts_with("//") { format!("https:{raw}") } else { raw.to_owned() };
    let raw = raw.replacen("https://yt3.ggpht.com/", "https://yt3.googleusercontent.com/", 1);
    crate::artwork::safe_artwork_url(&raw)
}

fn year(value: &str) -> Option<String> {
    let value = value.trim();
    (value.len() == 4 && value.bytes().all(|b| b.is_ascii_digit())).then(|| value.to_owned())
}

fn library_browse(browse_id: &str, params: Option<&str>, cursor: Option<&str>, auth: Auth<'_>) -> Result<serde_json::Value, String> {
    let mut body = serde_json::Map::new();
    body.insert("browseId".into(), browse_id.into());
    if let Some(params) = params {
        body.insert("params".into(), params.into());
    }
    let raw = post("https://music.youtube.com/youtubei/v1/browse?prettyPrint=false", body, cursor, Some(auth))?;
    let json: serde_json::Value = serde_json::from_str(&raw).map_err(|_| "Invalid Music response")?;
    if signed_out(&json) { return Err("Sign-in expired".into()); }
    Ok(json)
}

fn library_shelf(json: &serde_json::Value) -> Option<&serde_json::Value> {
    ["gridRenderer", "gridContinuation", "musicShelfRenderer", "musicShelfContinuation", "appendContinuationItemsAction"]
        .iter().find_map(|key| find_key(json, key))
}

fn shelf_entries(shelf: &serde_json::Value) -> &[serde_json::Value] {
    for key in ["items", "contents", "continuationItems"] {
        if let Some(arr) = shelf.get(key).and_then(|v| v.as_array()) {
            return arr.as_slice();
        }
    }
    &[]
}

fn parse_library_playlists(json: &serde_json::Value, is_continuation: bool) -> Result<Page, String> {
    let Some(shelf) = library_shelf(json) else {
        return if json.get("contents").is_some() || is_continuation {
            finish(Vec::new(), None)
        } else {
            Err("Library unavailable".into())
        };
    };
    let entries = shelf_entries(shelf);
    let mut items = Vec::new();
    for entry in entries.iter().take(MAX_ITEMS + 8) {
        if items.len() >= MAX_ITEMS { break; }
        let (node, title_path, subtitle_path) = if let Some(card) = entry.get("musicTwoRowItemRenderer") {
            (card, "/title", "/subtitle")
        } else if let Some(row) = entry.get("musicResponsiveListItemRenderer") {
            (row, "/flexColumns/0/musicResponsiveListItemFlexColumnRenderer/text",
                "/flexColumns/1/musicResponsiveListItemFlexColumnRenderer/text")
        } else { continue; };
        let title = text(node.pointer(title_path));
        if title.is_empty() || title.eq_ignore_ascii_case("liked music") || title.eq_ignore_ascii_case("episodes for later") {
            continue;
        }
        let Some(raw_id) = node.pointer("/navigationEndpoint/browseEndpoint/browseId")
            .or_else(|| node.pointer(&format!("{title_path}/runs/0/navigationEndpoint/browseEndpoint/browseId")))
            .or_else(|| node.pointer("/navigationEndpoint/watchPlaylistEndpoint/playlistId"))
            .and_then(|v| v.as_str()) else { continue; };
        let id = raw_id.strip_prefix("VL").unwrap_or(raw_id);
        if id == "LM" || validate_collection(id, CollectionKind::Playlist).is_err() { continue; }
        let subtitle = text(node.pointer(subtitle_path));
        let artist = subtitle.split(" • ")
            .filter(|part| !part.trim().is_empty() && !matches!(*part, "Playlist" | "Auto playlist"))
            .collect::<Vec<_>>().join(" · ");
        let art_url = node.pointer("/thumbnailRenderer/musicThumbnailRenderer/thumbnail/thumbnails")
            .or_else(|| node.pointer("/thumbnail/musicThumbnailRenderer/thumbnail/thumbnails"))
            .and_then(json_artwork);
        items.push(Item {
            id: id.to_owned(), kind: "playlist", title: title.chars().take(300).collect(),
            artist, album: None, duration_sec: 0, art_url, artists: Vec::new(),
            album_id: None, detail: None, available: true,
        });
    }
    finish(items, library_continuation(json))
}

fn parse_library_artists(json: &serde_json::Value, is_continuation: bool) -> Result<Page, String> {
    let Some(shelf) = library_shelf(json) else {
        return if json.get("contents").is_some() || is_continuation {
            finish(Vec::new(), None)
        } else {
            Err("Library unavailable".into())
        };
    };
    let entries = shelf_entries(shelf);
    let mut items = Vec::new();
    for entry in entries.iter().take(MAX_ITEMS + 4) {
        if items.len() >= MAX_ITEMS { break; }
        let (node, title_path, subtitle_path) = if let Some(row) = entry.get("musicResponsiveListItemRenderer") {
            (row, "/flexColumns/0/musicResponsiveListItemFlexColumnRenderer/text",
                "/flexColumns/1/musicResponsiveListItemFlexColumnRenderer/text")
        } else if let Some(card) = entry.get("musicTwoRowItemRenderer") {
            (card, "/title", "/subtitle")
        } else { continue; };
        let title = text(node.pointer(title_path));
        let id = node.pointer("/navigationEndpoint/browseEndpoint/browseId")
            .or_else(|| node.pointer(&format!("{title_path}/runs/0/navigationEndpoint/browseEndpoint/browseId")))
            .and_then(|v| v.as_str());
        let Some(link) = artist_link(&title, id) else { continue; };
        let subtitle = artist_byline(&text(node.pointer(subtitle_path)));
        let detail = (!subtitle.is_empty() && subtitle.len() <= 64).then(|| subtitle.clone());
        let art_url = node.pointer("/thumbnail/musicThumbnailRenderer/thumbnail/thumbnails")
            .or_else(|| node.pointer("/thumbnailRenderer/musicThumbnailRenderer/thumbnail/thumbnails"))
            .and_then(json_artwork);
        items.push(Item {
            id: link.id, kind: "artist", title: link.name, artist: subtitle,
            album: None, duration_sec: 0, art_url, artists: Vec::new(),
            album_id: None, detail, available: true,
        });
    }
    finish(items, library_continuation(json))
}

fn parse_library_albums(json: &serde_json::Value, is_continuation: bool) -> Result<Page, String> {
    let Some(shelf) = library_shelf(json) else {
        return if json.get("contents").is_some() || is_continuation {
            finish(Vec::new(), None)
        } else {
            Err("Library unavailable".into())
        };
    };
    let entries = shelf_entries(shelf);
    let mut items = Vec::new();
    for entry in entries.iter().take(MAX_ITEMS + 4) {
        if items.len() >= MAX_ITEMS { break; }
        let (node, title_path, subtitle_path) = if let Some(card) = entry.get("musicTwoRowItemRenderer") {
            (card, "/title", "/subtitle")
        } else if let Some(row) = entry.get("musicResponsiveListItemRenderer") {
            (row, "/flexColumns/0/musicResponsiveListItemFlexColumnRenderer/text",
                "/flexColumns/1/musicResponsiveListItemFlexColumnRenderer/text")
        } else { continue; };
        let title = text(node.pointer(title_path));
        if title.is_empty() { continue; }
        let Some(id) = node.pointer("/navigationEndpoint/browseEndpoint/browseId")
            .or_else(|| node.pointer(&format!("{title_path}/runs/0/navigationEndpoint/browseEndpoint/browseId")))
            .and_then(|v| v.as_str()) else { continue; };
        if validate_collection(id, CollectionKind::Album).is_err() { continue; }
        let subtitle_val = node.pointer(subtitle_path);
        let subtitle_str = text(subtitle_val);
        let (artists, _) = subtitle_links(subtitle_val);
        let art_url = node.pointer("/thumbnailRenderer/musicThumbnailRenderer/thumbnail/thumbnails")
            .or_else(|| node.pointer("/thumbnail/musicThumbnailRenderer/thumbnail/thumbnails"))
            .and_then(json_artwork);
        items.push(Item {
            id: id.to_owned(), kind: "album", title: title.chars().take(300).collect(),
            artist: album_artist(subtitle_val), album: None, duration_sec: 0, art_url,
            artists, album_id: None, detail: subtitle_str.rsplit(" • ").next().and_then(year),
            available: node.get("musicItemRendererDisplayPolicy").and_then(|v| v.as_str())
                != Some("MUSIC_ITEM_RENDERER_DISPLAY_POLICY_GREY_OUT"),
        });
    }
    finish(items, library_continuation(json))
}

fn artist_byline(raw: &str) -> String {
    raw.split(" • ")
        .map(str::trim)
        .filter(|part| !part.is_empty() && *part != "Artist")
        .collect::<Vec<_>>()
        .join(" · ")
}

/// A stale cookie still gets HTTP 200, with a signed-out page. Never show that as an
/// empty library.
pub(crate) fn signed_out(json: &serde_json::Value) -> bool {
    json.pointer("/responseContext/serviceTrackingParams").and_then(|v| v.as_array())
        .is_some_and(|services| services.iter().flat_map(|s| s.get("params").and_then(|p| p.as_array()).into_iter().flatten())
            .any(|param| param.get("key").and_then(|k| k.as_str()) == Some("logged_in")
                && param.get("value").and_then(|v| v.as_str()) == Some("0")))
}

fn library_continuation(json: &serde_json::Value) -> Option<String> {
    library_shelf(json).and_then(shelf_continuation)
}

/// `SAPISIDHASH <ts>_<sha1("<ts> <SAPISID> <origin>")>`: what music.youtube.com itself
/// sends with the session cookie.
fn sapisid_hash(sapisid: &str, timestamp: u64) -> String {
    let digest = sha1_smol::Sha1::from(format!("{timestamp} {sapisid} {ORIGIN}")).digest();
    format!("SAPISIDHASH {timestamp}_{digest}")
}

type LinkMap = std::collections::HashMap<String, (Vec<Link>, Option<String>)>;

/// `page`, plus the artist/album links its rows carry (upstream drops the artist IDs).
fn page_with_links<Q, A>(q: &Q, cursor: Option<&str>, auth: Option<Auth<'_>>) -> Result<(Q::Output, Option<String>, LinkMap), String>
where Q: Query<A> + PostQuery, Q::Output: ParseFromContinuable<Q>, A: AuthToken {
    let raw = request(q, cursor, auth)?;
    let json: serde_json::Value = serde_json::from_str(&raw).map_err(|_| "Invalid Music response")?;
    let links = links_by_video(&json);
    let (output, next) = parse_page::<Q, A>(q, cursor, raw, &json)?;
    Ok((output, next, links))
}

fn page<Q, A>(q: &Q, cursor: Option<&str>, auth: Option<Auth<'_>>) -> Result<(Q::Output, Option<String>), String>
where Q: Query<A> + PostQuery, Q::Output: ParseFromContinuable<Q>, A: AuthToken {
    let raw = request(q, cursor, auth)?;
    let json: serde_json::Value = serde_json::from_str(&raw).map_err(|_| "Invalid Music response")?;
    parse_page::<Q, A>(q, cursor, raw, &json)
}

fn parse_page<Q, A>(q: &Q, cursor: Option<&str>, raw: String, json: &serde_json::Value) -> Result<(Q::Output, Option<String>), String>
where Q: Query<A> + PostQuery, Q::Output: ParseFromContinuable<Q>, A: AuthToken {
    // A page can also contain section/recommendation continuations. Only advance the
    // requested result shelf, never the first token found anywhere in the document.
    let next = result_continuation(json, q.path());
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
    post(endpoint, q.header(), cursor, auth)
}

/// Fixed music.youtube.com endpoints only; callers pass a constant URL.
pub(crate) fn post(endpoint: &str, mut body: serde_json::Map<String, serde_json::Value>, cursor: Option<&str>, auth: Option<Auth<'_>>) -> Result<String, String> {
    body.insert("context".into(), serde_json::json!({"client": {
        "clientName": "WEB_REMIX", "clientVersion": "1.20261125.01.00", "hl": "en", "gl": "US"
    }}));
    let agent = ureq::AgentBuilder::new().timeout(Duration::from_secs(12)).redirects(0).build();
    let mut request = agent.post(endpoint).set("Content-Type", "application/json")
        .set("Origin", ORIGIN);
    if let Some(auth) = auth {
        let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH)
            .map_err(|_| "Music unavailable")?.as_secs();
        request = match auth {
            Auth::Cookie { cookie, sapisid } => request.set("Cookie", cookie)
                .set("Authorization", &sapisid_hash(sapisid, now)).set("X-Goog-AuthUser", "0"),
            Auth::Bearer(token) => request.set("Authorization", &format!("Bearer {token}"))
                .set("X-Goog-Request-Time", &now.to_string()),
        }.set("X-Origin", ORIGIN);
    }
    if let Some(cursor) = cursor {
        request = request.query("continuation", cursor).query("ctoken", cursor);
    }
    let response = request.send_string(&serde_json::Value::Object(body).to_string())
        .map_err(|error| match error {
            // An expired OAuth token is refused outright (cookies get a signed-out page).
            ureq::Error::Status(401, _) if matches!(auth, Some(Auth::Bearer(_))) => "Sign-in expired",
            // An expired OAuth token is refused outright (cookies get a signed-out page).
            ureq::Error::Status(401, _) if matches!(auth, Some(Auth::Bearer(_))) => "Sign-in expired",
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
            || ["PL", "OLAK5uy_", "RD", "VL", "UU"].iter().any(|prefix| id.starts_with(prefix)),
    };
    if !valid || !prefix { return Err("Invalid Music collection".into()); }
    Ok(())
}

fn finish(items: Vec<Item>, continuation: Option<String>) -> Result<Page, String> {
    finish_check(&items)?;
    let continuation = if items.is_empty() { None } else { continuation };
    validate_cursor(continuation.as_deref())?;
    Ok(Page::new(items, continuation))
}

fn finish_check(items: &[Item]) -> Result<(), String> {
    if items.len() > MAX_ITEMS { return Err("Music page too large".into()); }
    // Reject malformed IDs before they can enter the player/collection command.
    for item in items {
        let valid = match item.kind {
            "song" => (!item.available && item.id.is_empty()) || (item.id.len() == 11
                && item.id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')),
            "album" => validate_collection(&item.id, CollectionKind::Album).is_ok(),
            "playlist" => validate_collection(&item.id, CollectionKind::Playlist).is_ok(),
            "artist" => item.id.starts_with("UC") && item.id.len() <= 64
                && item.id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-'),
            _ => false,
        };
        let links_valid = item.artists.len() <= 20
            && item.artists.iter().all(|a| artist_link(&a.name, Some(&a.id)).is_some())
            && item.album_id.as_deref().is_none_or(|id| album_link(id).is_some());
        if !valid || !links_valid { return Err("Invalid Music item".into()); }
    }
    Ok(())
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

fn artist_search_page(raw: &str) -> Result<Page, String> {
    let json: serde_json::Value = serde_json::from_str(raw).map_err(|_| "Invalid Music response")?;
    let Some(shelf) = find_key(&json, "musicShelfRenderer")
        .or_else(|| find_key(&json, "musicShelfContinuation")) else {
        return if json.get("contents").is_some() {
            finish(Vec::new(), None)
        } else {
            Err("Music response changed".into())
        };
    };
    let rows = shelf.get("contents").and_then(|v| v.as_array()).map(Vec::as_slice).unwrap_or(&[]);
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
            .and_then(|v| v.as_str());
        let Some(link) = artist_link(&title, id) else { continue; };
        let subtitle = artist_byline(&text(row.pointer(subtitle_path)));
        let detail = (!subtitle.is_empty() && subtitle.len() <= 64).then(|| subtitle.clone());
        let art_url = row.pointer("/thumbnail/musicThumbnailRenderer/thumbnail/thumbnails")
            .or_else(|| row.pointer("/thumbnailRenderer/musicThumbnailRenderer/thumbnail/thumbnails"))
            .and_then(json_artwork);
        items.push(Item {
            id: link.id, kind: "artist", title: link.name, artist: subtitle,
            album: None, duration_sec: 0, art_url, artists: Vec::new(),
            album_id: None, detail, available: true,
        });
    }
    finish(items, result_continuation(&json, "search"))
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
            artists: Vec::new(), album_id: None, detail: None, available: row.get("musicItemRendererDisplayPolicy").and_then(|v| v.as_str())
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
    playlist_page_with_auth(raw, false)
}

fn playlist_page_with_auth(raw: &str, authenticated: bool) -> Result<Page, String> {
    let json: serde_json::Value = serde_json::from_str(raw).map_err(|_| "Invalid Music response")?;
    if authenticated && signed_out(&json) { return Err("Sign-in expired".into()); }
    let header = if authenticated { playlist_header(&json) } else { None };
    let owned = header.as_ref().is_some_and(|h| h.owned);
    let rows = if let Some(shelf) = find_key(&json, "musicPlaylistShelfRenderer") {
        shelf.get("contents")
    } else if let Some(action) = find_key(&json, "appendContinuationItemsAction") {
        action.get("continuationItems")
    } else {
        None
    };
    if let Some(rows) = rows {
        let rows: Vec<&serde_json::Value> = rows.as_array().map(|r| r.iter().filter_map(|r| r.get("musicResponsiveListItemRenderer")).collect())
            .unwrap_or_default();
        if rows.len() > MAX_ITEMS + 1 { return Err("Music page too large".into()); }
        let items = rows.iter().copied().map(song_row).collect();
        let mut page = finish(items, result_continuation(&json, "browse"))?;
        // Continuation pages carry no header; the caller already knows ownership then.
        if authenticated && (owned || header.is_none()) {
            let ids: Vec<String> = rows.iter().map(|row| row.pointer("/playlistItemData/playlistSetVideoId")
                .and_then(|v| v.as_str()).filter(|id| valid_set_id(id)).unwrap_or("").to_owned()).collect();
            if ids.iter().any(|id| !id.is_empty()) { page.set_video_ids = Some(ids); }
        }
        page.header = header;
        return Ok(page);
    }
    if json.get("onResponseReceivedActions").is_some() {
        return finish(Vec::new(), None);
    }
    // A playlist with no songs yet (a new one) has a header and no song shelf at all.
    if header.is_some() || find_key(&json, "musicPlaylistShelfRenderer").is_none() && json.get("contents").is_some()
        && (find_key(&json, "musicResponsiveHeaderRenderer").is_some() || find_key(&json, "musicDetailHeaderRenderer").is_some()) {
        let mut page = finish(Vec::new(), None)?;
        page.header = header;
        return Ok(page);
    }
    Err("Music response changed".into())
}

fn valid_set_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 64 && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

/// Title, description and (for the account's own playlists) privacy, from a playlist page.
pub(crate) fn playlist_header(json: &serde_json::Value) -> Option<PlaylistHeader> {
    let editable = find_key(json, "musicEditablePlaylistDetailHeaderRenderer");
    let header = find_key(json, "musicResponsiveHeaderRenderer").or_else(|| find_key(json, "musicDetailHeaderRenderer"))?;
    let title = Some(text(header.get("title"))).filter(|t| !t.is_empty()).map(|t| t.chars().take(150).collect());
    let description = header.get("description")
        .map(|d| d.pointer("/musicDescriptionShelfRenderer/description").unwrap_or(d))
        .map(|d| text(Some(d))).filter(|d| !d.trim().is_empty()).map(|d| d.chars().take(5000).collect());
    let privacy = editable.and_then(|e| find_key(e, "musicPlaylistEditHeaderRenderer"))
        .and_then(|e| e.get("privacy")).and_then(|v| v.as_str())
        .and_then(|p| match p { "PUBLIC" => Some("PUBLIC"), "UNLISTED" => Some("UNLISTED"), "PRIVATE" => Some("PRIVATE"), _ => None });
    Some(PlaylistHeader { title, description, privacy, owned: editable.is_some() })
}

/// The follow button on an artist header, when the page was read signed in.
pub(crate) fn artist_subscribed(json: &serde_json::Value) -> Option<bool> {
    find_key(json, "subscribeButtonRenderer").and_then(|b| b.get("subscribed")).and_then(|v| v.as_bool())
}

/// One song list row (playlist, liked songs, channel uploads). Keeps unavailable rows.
fn song_row(row: &serde_json::Value) -> Item {
        let column = |n| text(row.pointer(&format!("/flexColumns/{n}/musicResponsiveListItemFlexColumnRenderer/text")));
        let watch = row.pointer("/overlay/musicItemThumbnailOverlayRenderer/content/musicPlayButtonRenderer/playNavigationEndpoint/watchEndpoint");
        let id = row.pointer("/playlistItemData/videoId").or_else(|| watch.and_then(|w| w.get("videoId")))
            .and_then(|v| v.as_str()).unwrap_or("").to_owned();
        let video_type = watch.and_then(|w| w.pointer("/watchEndpointMusicSupportedConfigs/watchEndpointMusicConfig/musicVideoType"))
            .and_then(|v| v.as_str()).unwrap_or("");
        let available = !id.is_empty()
            && row.get("musicItemRendererDisplayPolicy").and_then(|v| v.as_str()) != Some("MUSIC_ITEM_RENDERER_DISPLAY_POLICY_GREY_OUT")
            && !matches!(video_type, "MUSIC_VIDEO_TYPE_PRIVATELY_OWNED_TRACK" | "MUSIC_VIDEO_TYPE_PODCAST_EPISODE");
        // Columns after artist vary by playlist: album, and in some layouts the duration
        // (with no fixed column). Never show a duration as an album.
        let extra: Vec<String> = (2..5).map(column).filter(|c| !c.is_empty()).collect();
        let fixed = duration(&text(row.pointer("/fixedColumns/0/musicResponsiveListItemFixedColumnRenderer/text")));
        let duration_sec = if fixed > 0 { fixed } else { extra.iter().map(|c| duration(c)).find(|d| *d > 0).unwrap_or(0) };
        let album = extra.into_iter().find(|c| duration(c) == 0);
        let art_url = row.pointer("/thumbnail/musicThumbnailRenderer/thumbnail/thumbnails")
            .and_then(json_artwork);
        let (artists, album_id) = row_links(row);
        Item { id, kind: "song", title: column(0), artist: column(1), album, duration_sec,
            art_url, artists, album_id, detail: None, available }
}

pub(crate) fn text(value: Option<&serde_json::Value>) -> String {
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
            .or_else(|| find_key(json, "appendContinuationItemsAction"))
    };
    shelf.and_then(shelf_continuation)
}

pub(crate) fn find_key<'a>(json: &'a serde_json::Value, key: &str) -> Option<&'a serde_json::Value> {
    match json {
        serde_json::Value::Object(map) => map.get(key).or_else(|| map.values().find_map(|v| find_key(v, key))),
        serde_json::Value::Array(items) => items.iter().find_map(|v| find_key(v, key)),
        _ => None,
    }
}

/// Only extract pagination belonging to the shelf itself (its `continuations` list or a
/// trailing `continuationItemRenderer`), never sort/filter menu `continuationCommand`s.
fn shelf_continuation(shelf: &serde_json::Value) -> Option<String> {
    if let Some(value) = shelf.pointer("/continuations/0/nextContinuationData/continuation").and_then(|v| v.as_str()) {
        return Some(value.into());
    }
    for key in ["contents", "items", "continuationItems"] {
        if let Some(items) = shelf.get(key).and_then(|v| v.as_array()) {
            if let Some(token) = items.iter().rev().find_map(|entry| {
                entry.pointer("/continuationItemRenderer/continuationEndpoint/continuationCommand/token")
                    .or_else(|| entry.pointer("/nextContinuationData/continuation"))
                    .and_then(|v| v.as_str())
            }) {
                return Some(token.into());
            }
        }
    }
    None
}

#[cfg(test)]
mod tests {
    #[test]
    fn owned_playlist_header_and_row_ids() {
        let raw = serde_json::json!({
            "contents": {"twoColumnBrowseResultsRenderer": {
                "tabs": [{"tabRenderer": {"content": {"sectionListRenderer": {"contents": [
                    {"musicEditablePlaylistDetailHeaderRenderer": {
                        "header": {"musicResponsiveHeaderRenderer": {
                            "title": {"runs": [{"text": "Road trip"}]},
                            "description": {"musicDescriptionShelfRenderer": {"description": {"runs": [{"text": "Long drives"}]}}}
                        }},
                        "editHeader": {"musicPlaylistEditHeaderRenderer": {"privacy": "UNLISTED"}}
                    }}
                ]}}}}]
            ,
                "secondaryContents": {"sectionListRenderer": {"contents": [{"musicPlaylistShelfRenderer": {"contents": [
                    {"musicResponsiveListItemRenderer": {
                        "flexColumns": [
                            {"musicResponsiveListItemFlexColumnRenderer": {"text": {"runs": [{"text": "Song"}]}}},
                            {"musicResponsiveListItemFlexColumnRenderer": {"text": {"runs": [{"text": "Band"}]}}}
                        ],
                        "fixedColumns": [{"musicResponsiveListItemFixedColumnRenderer": {"text": {"runs": [{"text": "3:05"}]}}}],
                        "playlistItemData": {"videoId": "dQw4w9WgXcQ", "playlistSetVideoId": "56B44F6D10557CC6"}
                    }}
                ]}}]}}
            }}
        });
        let page = playlist_page_with_auth(&raw.to_string(), true).unwrap();
        let header = page.header.unwrap();
        assert_eq!(header.title.as_deref(), Some("Road trip"));
        assert_eq!(header.description.as_deref(), Some("Long drives"));
        assert_eq!(header.privacy, Some("UNLISTED"));
        assert!(header.owned);
        assert_eq!(page.set_video_ids, Some(vec!["56B44F6D10557CC6".to_owned()]));
        assert_eq!(page.items[0].duration_sec, 185);
        // Anonymous reads never claim ownership or expose row IDs.
        let anonymous = playlist_page_with_auth(&raw.to_string(), false).unwrap();
        assert!(anonymous.header.is_none() && anonymous.set_video_ids.is_none());
    }

    #[test]
    fn a_new_empty_playlist_opens_with_its_header() {
        let raw = serde_json::json!({"contents": {"twoColumnBrowseResultsRenderer": {"tabs": [{"tabRenderer": {"content":
            {"sectionListRenderer": {"contents": [{"musicEditablePlaylistDetailHeaderRenderer": {
                "header": {"musicResponsiveHeaderRenderer": {"title": {"runs": [{"text": "New mix"}]}}},
                "editHeader": {"musicPlaylistEditHeaderRenderer": {"privacy": "PRIVATE"}}}}]}}}}]}}});
        let page = playlist_page_with_auth(&raw.to_string(), true).unwrap();
        assert!(page.items.is_empty());
        assert!(page.header.unwrap().owned);
        // Signed out, an empty public playlist still opens rather than erroring.
        assert!(playlist_page_with_auth(&raw.to_string(), false).unwrap().items.is_empty());
    }

    #[test]
    fn someone_elses_playlist_is_not_owned() {
        let raw = serde_json::json!({"header": {"musicDetailHeaderRenderer": {"title": {"runs": [{"text": "Hits"}]}}},
            "contents": {"musicPlaylistShelfRenderer": {"contents": [{"musicResponsiveListItemRenderer": {
                "flexColumns": [], "playlistItemData": {"videoId": "dQw4w9WgXcQ", "playlistSetVideoId": "AAA"}}}]}}});
        let page = playlist_page_with_auth(&raw.to_string(), true).unwrap();
        let header = page.header.unwrap();
        assert!(!header.owned);
        assert_eq!(header.privacy, None);
        assert!(page.set_video_ids.is_none());
    }

    #[test]
    fn artist_follow_state() {
        let page = serde_json::json!({"header": {"musicImmersiveHeaderRenderer": {"subscriptionButton": {
            "subscribeButtonRenderer": {"subscribed": true, "channelId": "UCabc"}}}}});
        assert_eq!(artist_subscribed(&page), Some(true));
        assert_eq!(artist_subscribed(&serde_json::json!({})), None);
    }

    use super::*;
    static LIVE_TEST: Mutex<()> = Mutex::new(());
    #[test]
    fn avatars_stay_on_allowlisted_hosts() {
        assert_eq!(avatar_url("https://yt3.ggpht.com/abc=s88-c-k").as_deref(),
            Some("https://yt3.googleusercontent.com/abc=s88-c-k"));
        assert_eq!(avatar_url("//yt3.ggpht.com/abc").as_deref(), Some("https://yt3.googleusercontent.com/abc"));
        assert_eq!(avatar_url("https://lh3.googleusercontent.com/a/x=s96").as_deref(), Some("https://lh3.googleusercontent.com/a/x=s96"));
        assert_eq!(avatar_url("https://evil.example/yt3.ggpht.com/x"), None);
        assert_eq!(avatar_url("http://yt3.ggpht.com/x"), None);
    }

    #[test]
    fn singles_are_read_from_the_singles_carousel() {
        let card = |id: &str, title: &str| serde_json::json!({"musicTwoRowItemRenderer": {
            "title": {"runs": [{"text": title}]},
            "subtitle": {"runs": [{"text": "Single"}, {"text": " • "}, {"text": "2024"}]},
            "thumbnailRenderer": {"musicThumbnailRenderer": {"thumbnail": {"thumbnails": [
                {"url": "https://lh3.googleusercontent.com/s=w544-h544", "width": 544, "height": 544}]}}},
            "navigationEndpoint": {"browseEndpoint": {"browseId": id}}}});
        let shelf = |title: &str, cards: Vec<serde_json::Value>| serde_json::json!({"musicCarouselShelfRenderer": {
            "header": {"musicCarouselShelfBasicHeaderRenderer": {"title": {"runs": [{"text": title}]}}},
            "contents": cards}});
        let page = serde_json::json!({"contents": [
            shelf("Albums", vec![card("MPREb_album00001", "Long one")]),
            shelf("Singles & EPs", vec![card("MPREb_single0001", "Short one"), card("MPREb_single0002", "Another")]),
        ]}).to_string();
        let singles = singles_shelf(&page, "Some Artist");
        assert_eq!(singles.iter().map(|s| s.title.as_str()).collect::<Vec<_>>(), ["Short one", "Another"]);
        assert!(singles.iter().all(|s| s.kind == "album" && s.art_url.is_some()));
        assert!(singles_shelf("{}", "x").is_empty());
    }

    #[test]
    fn years_are_four_digits_only() {
        assert_eq!(year(" 2024 ").as_deref(), Some("2024"));
        assert_eq!(year("Album"), None);
        assert_eq!(year("20245"), None);
    }

    #[test]
    fn invalid_artist_ids_are_rejected_before_network() {
        assert_eq!(artist("PL123", None).err().as_deref(), Some("Invalid Music artist"));
        assert_eq!(artist("UC../x", None).err().as_deref(), Some("Invalid Music artist"));
    }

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
            artist: String::new(), album: None, duration_sec: 0, art_url: None, artists: Vec::new(), album_id: None, detail: None, available: true }], None);
        assert!(artist("UCabc_DEF-123").is_ok());
        assert!(artist("PLnotanartist").is_err());
        assert!(artist("UC../../x").is_err());
    }

    #[test]
    fn radio_skips_the_seed_and_reads_rows() {
        let json = serde_json::json!({"contents": {"playlistPanelRenderer": {"contents": [
            {"playlistPanelVideoRenderer": {"videoId": "seedseedsee", "title": {"runs": [{"text": "Seed"}]}}},
            {"playlistPanelVideoRenderer": {"videoId": "nextnextnex", "title": {"runs": [{"text": "Next"}]},
                "shortBylineText": {"runs": [{"text": "Band"}]}, "lengthText": {"runs": [{"text": "3:05"}]},
                "longBylineText": {"runs": [{"text": "Band", "navigationEndpoint": {"browseEndpoint": {"browseId": "UCabcdefghij"}}},
                    {"text": " • "}, {"text": "Record", "navigationEndpoint": {"browseEndpoint": {"browseId": "MPREb_abc"}}}]}}}
        ]}}});
        let items = radio_items(&json, "seedseedsee");
        assert_eq!(items.len(), 1);
        assert_eq!(items[0].id, "nextnextnex");
        assert_eq!(items[0].duration_sec, 185);
        assert_eq!(items[0].artists[0].id, "UCabcdefghij");
        assert_eq!(items[0].album.as_deref(), Some("Record"));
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
        assert_eq!(shelf_continuation(&serde_json::json!({"contents": [
            {"nextContinuationData": {"continuation": "next"}}]})), Some("next".into()));
        assert!(shelf_continuation(&serde_json::json!({"trackingParams": "not-a-cursor"})).is_none());
        // Sort/filter menus inside a shelf header carry continuationCommand tokens; never treat them as pagination.
        assert!(shelf_continuation(&serde_json::json!({
            "subheaders": [{"musicSideAlignedItemRenderer": {"endItems": [{"continuationCommand": {"token": "sort-chip"}}]}}]
        })).is_none());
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
    fn library_pages_handle_empty_shelves_missing_years_and_single_run_subtitles() {
        let empty = serde_json::json!({"contents": {"singleColumnBrowseResultsRenderer": {"tabs": []}}});
        assert!(parse_library_playlists(&empty, false).unwrap().items.is_empty());
        assert!(parse_library_artists(&empty, false).unwrap().items.is_empty());
        assert!(parse_library_albums(&empty, false).unwrap().items.is_empty());
        // Exhausted continuation with no shelf returns empty items and no cursor, not an error.
        assert_eq!(parse_library_playlists(&serde_json::json!({}), true).unwrap().continuation, None);

        let playlists = serde_json::json!({"contents": {"itemSectionRenderer": {"contents": [{"gridRenderer": {
            "items": [
                {"musicTwoRowItemRenderer": {"title": {"runs": [{"text": "New playlist"}]},
                    "navigationEndpoint": {"browseEndpoint": {"browseId": "FEmusic_new"}}}},
                {"musicTwoRowItemRenderer": {"title": {"runs": [{"text": "Liked Music"}]},
                    "navigationEndpoint": {"browseEndpoint": {"browseId": "VLLM"}}}},
                {"musicTwoRowItemRenderer": {"title": {"runs": [{"text": "Night Drive"}]},
                    "subtitle": {"runs": [{"text": "Auto playlist"}]},
                    "navigationEndpoint": {"browseEndpoint": {"browseId": "VLPLdrive123"}}}}
            ],
            "continuations": [{"nextContinuationData": {"continuation": "more-pl"}}]
        }}]}}});
        let pl_page = parse_library_playlists(&playlists, false).unwrap();
        assert_eq!(pl_page.items.len(), 1);
        assert_eq!(pl_page.items[0].id, "PLdrive123");
        assert_eq!(pl_page.continuation.as_deref(), Some("more-pl"));

        let albums = serde_json::json!({"gridRenderer": {"items": [
            {"musicTwoRowItemRenderer": {"title": {"runs": [{"text": "No Year LP"}]},
                "subtitle": {"runs": [{"text": "Album"}, {"text": " • "}, {"text": "Someone"}]},
                "navigationEndpoint": {"browseEndpoint": {"browseId": "MPREb_noyear"}}}}
        ]}});
        let al_page = parse_library_albums(&albums, false).unwrap();
        assert_eq!(al_page.items.len(), 1);
        assert_eq!(al_page.items[0].artist, "Someone");
        assert_eq!(al_page.items[0].detail, None);

        let artists = serde_json::json!({"musicShelfRenderer": {"contents": [
            {"musicResponsiveListItemRenderer": {
                "navigationEndpoint": {"browseEndpoint": {"browseId": "UCband1"}},
                "flexColumns": [{"musicResponsiveListItemFlexColumnRenderer": {"text": {"runs": [{"text": "Quiet Band"}]}}}]
            }}
        ]}});
        let ar_page = parse_library_artists(&artists, false).unwrap();
        assert_eq!(ar_page.items.len(), 1);
        assert_eq!(ar_page.items[0].id, "UCband1");
        assert!(ar_page.items[0].artist.is_empty());
    }

    #[test]
    fn artist_search_parses_channels_and_skips_non_channel_profiles() {
        let row = |name: &str, id: &str, sub: &str| serde_json::json!({"musicResponsiveListItemRenderer": {
            "navigationEndpoint": {"browseEndpoint": {"browseId": id}},
            "flexColumns": [
                {"musicResponsiveListItemFlexColumnRenderer": {"text": {"runs": [{"text": name}]}}},
                {"musicResponsiveListItemFlexColumnRenderer": {"text": {"runs": [{"text": sub}]}}}
            ]
        }});
        let json = serde_json::json!({"musicShelfRenderer": {"contents": [
            row("Daft Punk", "UCdaft", "Artist • 11.2M subscribers"),
            row("Random User", "FEmusic_profile", "Profile • @user")
        ]}});
        let page = artist_search_page(&json.to_string()).unwrap();
        assert_eq!(page.items.len(), 1);
        assert_eq!(page.items[0].id, "UCdaft");
        assert_eq!(page.items[0].detail.as_deref(), Some("11.2M subscribers"));
        assert_eq!(page.continuation, None);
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
    fn rows_link_each_artist_and_the_album_but_never_bad_ids() {
        let run = |t: &str, id: Option<&str>| match id {
            Some(id) => serde_json::json!({"text": t, "navigationEndpoint": {"browseEndpoint": {"browseId": id}}}),
            None => serde_json::json!({"text": t}),
        };
        let column = |runs: Vec<serde_json::Value>| serde_json::json!({"musicResponsiveListItemFlexColumnRenderer": {"text": {"runs": runs}}});
        let row = serde_json::json!({"musicResponsiveListItemRenderer": {
            "playlistItemData": {"videoId": "abcdefghijk"},
            "flexColumns": [
                column(vec![run("larping", None)]),
                column(vec![run("souul", Some("UCa")), run(", ", None), run("loveiswar", Some("UCb")),
                    run(" & ", None), run("sudoveil", None), run("!", Some("UC../evil"))]),
                column(vec![run("Album", Some("MPREb_abc"))]),
            ]}});
        let response = serde_json::json!({"musicPlaylistShelfRenderer": {"contents": [row]}});
        let page = playlist_page(&response.to_string()).unwrap();
        let item = &page.items[0];
        assert_eq!(item.artist, "souul, loveiswar & sudoveil!");
        assert_eq!(item.artists.iter().map(|a| a.id.as_str()).collect::<Vec<_>>(), ["UCa", "UCb"]);
        assert_eq!(item.album_id.as_deref(), Some("MPREb_abc"));
    }

    #[test]
    fn plain_channels_read_as_artist_pages() {
        let raw = serde_json::json!({
            "header": {"musicVisualHeaderRenderer": {
                "title": {"runs": [{"text": "an otter-ton of music taste"}]},
                "thumbnail": {"musicThumbnailRenderer": {"thumbnail": {"thumbnails": [
                    {"url": "https://yt3.googleusercontent.com/a=s88", "width": 88, "height": 88}]}}}}},
            "contents": {"sectionListRenderer": {"contents": [{"musicCarouselShelfRenderer": {"contents": [
                {"musicTwoRowItemRenderer": {"title": {"runs": [{"text": "demo compilation"}]},
                    "subtitle": {"runs": [{"text": "12K views"}]},
                    "navigationEndpoint": {"watchEndpoint": {"videoId": "abcdefghijk"}}}},
                {"musicTwoRowItemRenderer": {"title": {"runs": [{"text": "LP"}]},
                    "subtitle": {"runs": [{"text": "Album • 2019"}]},
                    "navigationEndpoint": {"browseEndpoint": {"browseId": "MPREb_lp"}}}},
                {"musicTwoRowItemRenderer": {"title": {"runs": [{"text": "bad"}]},
                    "navigationEndpoint": {"watchEndpoint": {"videoId": "../x"}}}}
            ]}}]}}
        }).to_string();
        let page = channel_page("UCotter", &raw).unwrap();
        assert_eq!(page.kind, "channel");
        assert_eq!(page.songs_playlist.as_deref(), Some("UUotter"));
        assert_eq!(page.name, "an otter-ton of music taste");
        assert_eq!(page.songs.len(), 1);
        assert_eq!(page.songs[0].artist, "an otter-ton of music taste");
        assert_eq!(page.albums[0].detail.as_deref(), Some("2019"));
        assert_eq!(page.songs[0].detail.as_deref(), Some("12K"));
        assert_eq!(view_count("an otter-ton of music taste • 1.2M views").as_deref(), Some("1.2M"));
        assert_eq!(view_count("an otter-ton of music taste"), None);
        assert!(page.art_url.is_some());
        assert!(channel_page("UCx", "{}").is_err());
    }

    #[test]
    #[ignore = "network: youtube.com channel uploads and about page"]
    fn live_channel_uploads_and_about() {
        let first = uploads_page("UUuAXFkgsw1L7xaCfnd5JJOw", None).expect("uploads page");
        assert!(first.items.len() >= 20, "only {} uploads", first.items.len());
        assert!(first.items.iter().filter(|i| i.duration_sec > 0).count() >= first.items.len() / 2);
        let cursor = first.continuation.expect("continuation");
        let second = uploads_page("UUuAXFkgsw1L7xaCfnd5JJOw", Some(&cursor)).expect("second page");
        assert!(!second.items.is_empty());
        let about = channel_about("UCuAXFkgsw1L7xaCfnd5JJOw").expect("about");
        eprintln!("about: {} chars, badge {:?}", about.description.map_or(0, |d| d.len()), about.verified);
    }

    #[test]
    fn uploads_read_title_channel_length_and_continuation() {
        let lockup = |id: &str, kind: &str| serde_json::json!({"lockupViewModel": {
            "contentId": id, "contentType": kind,
            "contentImage": {"thumbnailViewModel": {"image": {"sources": [
                {"url": "https://i.ytimg.com/vi/x/hqdefault.jpg", "width": 336, "height": 188}]},
                "overlays": [{"thumbnailBottomOverlayViewModel": {"badges": [{"thumbnailBadgeViewModel": {"text": "1:07:51"}}]}}]}},
            "metadata": {"lockupMetadataViewModel": {"title": {"content": "demo compilation"},
                "metadata": {"contentMetadataViewModel": {"metadataRows": [{"metadataParts": [{"text": {
                    "content": "otter", "commandRuns": [{"onTap": {"innertubeCommand": {"browseEndpoint": {"browseId": "UCotter"}}}}]}}]}]}}}}}});
        let json = serde_json::json!({"contents": [lockup("abcdefghijk", "LOCKUP_CONTENT_TYPE_VIDEO"),
            lockup("PLnotavideo", "LOCKUP_CONTENT_TYPE_PLAYLIST"), lockup("../bad", "LOCKUP_CONTENT_TYPE_VIDEO"),
            {"continuationItemViewModel": {"continuationCommand": {"innertubeCommand": {"continuationCommand": {"token": "next"}}}}}]});
        let page = parse_uploads(&json);
        assert_eq!(page.items.len(), 1);
        let item = &page.items[0];
        assert_eq!((item.title.as_str(), item.artist.as_str(), item.duration_sec), ("demo compilation", "otter", 4071));
        assert_eq!(item.artists[0].id, "UCotter");
        assert!(item.art_url.is_some());
        assert_eq!(page.continuation.as_deref(), Some("next"));
    }

    #[test]
    fn music_videos_use_the_track_counterpart_or_an_official_match() {
        let panel = |kind: &str| serde_json::json!({"playlistPanelVideoRenderer": {"videoId": "abcdefghijk",
            "navigationEndpoint": {"watchEndpoint": {"watchEndpointMusicSupportedConfigs": {"watchEndpointMusicConfig": {"musicVideoType": kind}}}}}});
        assert!(matches!(watch_video(&panel("MUSIC_VIDEO_TYPE_OMV")), WatchVideo::IsVideo));
        assert!(matches!(watch_video(&panel("MUSIC_VIDEO_TYPE_ATV")), WatchVideo::AudioOnly));
        let wrapped = serde_json::json!({"playlistPanelVideoWrapperRenderer": {
            "primaryRenderer": panel("MUSIC_VIDEO_TYPE_ATV"),
            "counterpart": [{"counterpartRenderer": {"playlistPanelVideoRenderer": {"videoId": "YXwYJyrKK5A"}}}]}});
        assert!(matches!(watch_video(&wrapped), WatchVideo::Counterpart(id) if id == "YXwYJyrKK5A"));

        let result = |id: &str, kind: &str, title: &str, by: &str| serde_json::json!({"musicResponsiveListItemRenderer": {
            "overlay": {"musicItemThumbnailOverlayRenderer": {"content": {"musicPlayButtonRenderer": {"playNavigationEndpoint": {"watchEndpoint": {
                "videoId": id, "watchEndpointMusicSupportedConfigs": {"watchEndpointMusicConfig": {"musicVideoType": kind}}}}}}}},
            "flexColumns": [{"musicResponsiveListItemFlexColumnRenderer": {"text": {"runs": [{"text": title}]}}},
                {"musicResponsiveListItemFlexColumnRenderer": {"text": {"runs": [{"text": by}]}}}]}});
        let search = serde_json::json!({"contents": [
            result("JFsNVEiB4Os", "MUSIC_VIDEO_TYPE_UGC", "Two Door Cinema Club - What You Know LIVE", "In:Demand • 30K views"),
            result("kx0ZjLpTzi4", "MUSIC_VIDEO_TYPE_OMV", "What You Know (Cover)", "Feed Me • 1M views"),
            result("YXwYJyrKK5A", "MUSIC_VIDEO_TYPE_OMV", "What You Know", "Two Door Cinema Club • 173M views"),
        ]});
        assert_eq!(official_video(&search, "What You Know", "Two Door Cinema Club").as_deref(), Some("YXwYJyrKK5A"));
        assert_eq!(official_video(&search, "Something Else", "Two Door Cinema Club"), None);
    }

    #[test]
    #[ignore = "network: music video lookup for a public song"]
    fn live_music_video() {
        let found = music_video("noiy7ajORtA", "What You Know", "Two Door Cinema Club", None).expect("lookup");
        eprintln!("video: {found:?}");
        assert!(found.is_some());
    }

    #[test]
    fn home_reads_chips_shelves_and_continuation() {
        let card = |title: &str, nav: serde_json::Value, subtitle: &str| serde_json::json!({"musicTwoRowItemRenderer": {
            "title": {"runs": [{"text": title}]}, "subtitle": {"runs": [{"text": subtitle}]}, "navigationEndpoint": nav}});
        let row = serde_json::json!({"musicResponsiveListItemRenderer": {"playlistItemData": {"videoId": "abcdefghijk"},
            "flexColumns": [{"musicResponsiveListItemFlexColumnRenderer": {"text": {"runs": [{"text": "Creator"}]}}},
                {"musicResponsiveListItemFlexColumnRenderer": {"text": {"runs": [{"text": "Lena Raine"}]}}}]}});
        let shelf = |title: &str, contents: Vec<serde_json::Value>| serde_json::json!({"musicCarouselShelfRenderer": {
            "header": {"musicCarouselShelfBasicHeaderRenderer": {"title": {"runs": [{"text": title}]}}}, "contents": contents}});
        let json = serde_json::json!({
            "header": {"chipCloudRenderer": {"chips": [{"chipCloudChipRenderer": {"text": {"runs": [{"text": "Relax"}]},
                "navigationEndpoint": {"browseEndpoint": {"browseId": "FEmusic_home", "params": "ggMPOg1"}}}}]}},
            "contents": {"sectionListRenderer": {"contents": [
                shelf("Song mixes", vec![row.clone(), row]),
                shelf("Albums for you", vec![
                    card("IGOR", serde_json::json!({"browseEndpoint": {"browseId": "MPREb_igor"}}), "Album • Tyler, The Creator"),
                    card("Mix", serde_json::json!({"watchPlaylistEndpoint": {"playlistId": "RDTMAKmix"}}), "Mix"),
                    card("Podcast", serde_json::json!({"browseEndpoint": {"browseId": "MPSPx"}}), "Podcast"),
                    card("Song", serde_json::json!({"watchEndpoint": {"videoId": "zyxwvutsrqp"}}), "Song • Wallows • 2M views"),
                ]),
                shelf("Empty", vec![]),
            ], "continuations": [{"nextContinuationData": {"continuation": "more"}}]}}});
        let home = parse_home(&json).unwrap();
        assert_eq!(home.chips[0].title, "Relax");
        assert_eq!(home.shelves.len(), 2);
        assert_eq!(home.shelves[0].layout, "list");
        let cards = &home.shelves[1];
        assert_eq!(cards.layout, "cards");
        assert_eq!(cards.items.iter().map(|i| i.kind).collect::<Vec<_>>(), ["album", "playlist", "song"]);
        assert_eq!(cards.items[0].artist, "Tyler, The Creator");
        assert_eq!(cards.items[2].artist, "Wallows");
        assert_eq!(home.continuation.as_deref(), Some("more"));
    }

    #[test]
    #[ignore = "network: anonymous YouTube Music home"]
    fn live_home() {
        let home = home(None, None, None).expect("home");
        assert!(!home.shelves.is_empty());
        eprintln!("home: {} chips, shelves {:?}", home.chips.len(), home.shelves.iter().map(|s| (&s.title, s.layout, s.items.len())).collect::<Vec<_>>());
    }

    #[test]
    fn channel_about_reads_description_and_badges() {
        let page = |badge: &str| serde_json::json!({
            "metadata": {"channelMetadataRenderer": {"description": "  uploads of music I like  "}},
            "header": {"pageHeaderRenderer": {"content": {"icon": badge}}}});
        let about = parse_about(&page("CHECK_CIRCLE_FILLED"));
        assert_eq!(about.description.as_deref(), Some("uploads of music I like"));
        assert_eq!(about.verified, Some("verified"));
        assert_eq!(parse_about(&page("AUDIO_BADGE")).verified, Some("artist"));
        assert_eq!(parse_about(&page("NONE")).verified, None);
        assert!(validate_collection("UUabc", CollectionKind::Playlist).is_ok());
    }

    #[test]
    fn playlist_duration_in_a_flex_column_is_not_an_album() {
        let flex = |t: &str| serde_json::json!({"musicResponsiveListItemFlexColumnRenderer": {"text": {"runs": [{"text": t}]}}});
        let row = |columns: Vec<serde_json::Value>| serde_json::json!({"musicResponsiveListItemRenderer": {
            "playlistItemData": {"videoId": "abcdefghijk"}, "flexColumns": columns }});
        let response = serde_json::json!({"musicPlaylistShelfRenderer": {"contents": [
            row(vec![flex("Wonderwall"), flex("Oasis"), flex("4:19")]),
            row(vec![flex("Wonderwall"), flex("Oasis"), flex("Morning Glory"), flex("4:19")]),
        ]}});
        let page = playlist_page(&response.to_string()).unwrap();
        assert_eq!(page.items[0].album, None);
        assert_eq!(page.items[0].duration_sec, 259);
        assert_eq!(page.items[1].album.as_deref(), Some("Morning Glory"));
        assert_eq!(page.items[1].duration_sec, 259);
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
    fn song_cards_keep_play_counts_out_of_the_artist() {
        assert_eq!(play_count("2.4B plays").as_deref(), Some("2.4B"));
        assert_eq!(play_count("1.2M views").as_deref(), Some("1.2M"));
        assert_eq!(play_count("Radiohead"), None);
        assert_eq!(play_count("Cold Play"), None);
        assert_eq!(view_count("Song \u{2022} Radiohead \u{2022} 2.4B plays").as_deref(), Some("2.4B"));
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

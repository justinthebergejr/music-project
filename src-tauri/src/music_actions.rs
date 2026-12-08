//! Account actions on YouTube Music: likes, follows, and the account's own playlists.
//!
//! Every call is signed in (`Auth` never leaves Rust), goes to a fixed music.youtube.com
//! endpoint, and returns only what the UI needs. Inputs are checked here as well as in TS.
use crate::music::{find_key, post, signed_out, Auth, REQUEST};

const LIKE: &str = "https://music.youtube.com/youtubei/v1/like/like?prettyPrint=false";
const DISLIKE: &str = "https://music.youtube.com/youtubei/v1/like/dislike?prettyPrint=false";
const REMOVE_LIKE: &str = "https://music.youtube.com/youtubei/v1/like/removelike?prettyPrint=false";
const NEXT: &str = "https://music.youtube.com/youtubei/v1/next?prettyPrint=false";
const SUBSCRIBE: &str = "https://music.youtube.com/youtubei/v1/subscription/subscribe?prettyPrint=false";
const UNSUBSCRIBE: &str = "https://music.youtube.com/youtubei/v1/subscription/unsubscribe?prettyPrint=false";
const PLAYLIST_CREATE: &str = "https://music.youtube.com/youtubei/v1/playlist/create?prettyPrint=false";
const PLAYLIST_DELETE: &str = "https://music.youtube.com/youtubei/v1/playlist/delete?prettyPrint=false";
const PLAYLIST_EDIT: &str = "https://music.youtube.com/youtubei/v1/browse/edit_playlist?prettyPrint=false";

pub(crate) const MAX_TITLE: usize = 150;
pub(crate) const MAX_DESCRIPTION: usize = 5000;
const MAX_ADD: usize = 200;

#[derive(Clone, Copy, PartialEq, Eq, Debug, serde::Deserialize, serde::Serialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Rating { Like, Dislike, None }

#[derive(Clone, Copy, PartialEq, Eq, Debug, serde::Deserialize)]
#[serde(rename_all = "UPPERCASE")]
pub(crate) enum Privacy { Public, Unlisted, Private }

impl Privacy {
    fn as_str(self) -> &'static str {
        match self { Privacy::Public => "PUBLIC", Privacy::Unlisted => "UNLISTED", Privacy::Private => "PRIVATE" }
    }
}

/// Optional changes to a playlist's details. `None` leaves a field as it is.
#[derive(Default, Debug, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PlaylistEdit {
    pub title: Option<String>,
    pub description: Option<String>,
    pub privacy: Option<Privacy>,
}

pub(crate) fn valid_video(id: &str) -> bool {
    id.len() == 11 && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

fn valid_channel(id: &str) -> bool {
    id.starts_with("UC") && id.len() <= 64 && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

/// A playlist ID without YouTube Music's `VL` browse prefix. Liked Songs (`LM`) and
/// generated mixes are not editable.
pub(crate) fn plain_playlist(id: &str) -> Result<&str, String> {
    let id = id.strip_prefix("VL").unwrap_or(id);
    let ok = (2..=160).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
        && !matches!(id, "LM" | "SE") && !id.starts_with("RD");
    if ok { Ok(id) } else { Err("Invalid playlist".into()) }
}

fn clean_title(title: &str) -> Result<String, String> {
    let title = title.trim();
    if title.is_empty() { return Err("Playlist needs a name".into()); }
    if title.chars().count() > MAX_TITLE || title.chars().any(char::is_control) { return Err("Invalid playlist name".into()); }
    Ok(title.to_owned())
}

fn clean_description(text: &str) -> Result<String, String> {
    let text = text.trim();
    if text.chars().count() > MAX_DESCRIPTION || text.chars().any(|c| c.is_control() && c != '\n') {
        return Err("Invalid description".into());
    }
    Ok(text.to_owned())
}

/// Posts with the session and turns a signed-out answer into "Sign-in expired" so the
/// command layer can refresh the cookies once and retry.
fn send(endpoint: &str, body: serde_json::Value, auth: Auth<'_>) -> Result<serde_json::Value, String> {
    let serde_json::Value::Object(body) = body else { return Err("Music unavailable".into()) };
    let _guard = REQUEST.lock().map_err(|_| "Music unavailable")?;
    let raw = post(endpoint, body, None, Some(auth))?;
    let json: serde_json::Value = serde_json::from_str(&raw).map_err(|_| "Invalid Music response")?;
    if signed_out(&json) { return Err("Sign-in expired".into()); }
    Ok(json)
}

/// Like, dislike, or clear the rating on a song.
pub(crate) fn rate(video_id: &str, rating: Rating, auth: Auth<'_>) -> Result<(), String> {
    if !valid_video(video_id) { return Err("Invalid Music item".into()); }
    let endpoint = match rating { Rating::Like => LIKE, Rating::Dislike => DISLIKE, Rating::None => REMOVE_LIKE };
    send(endpoint, serde_json::json!({ "target": { "videoId": video_id } }), auth).map(|_| ())
}

/// Save someone's playlist to the library (`Like`) or remove it (`None`).
pub(crate) fn rate_playlist(id: &str, rating: Rating, auth: Auth<'_>) -> Result<(), String> {
    let id = plain_playlist(id)?;
    let endpoint = match rating { Rating::Like => LIKE, Rating::Dislike => DISLIKE, Rating::None => REMOVE_LIKE };
    send(endpoint, serde_json::json!({ "target": { "playlistId": id } }), auth).map(|_| ())
}

/// The account's rating of a song, from the watch page's like button.
pub(crate) fn rating(video_id: &str, auth: Auth<'_>) -> Result<Rating, String> {
    if !valid_video(video_id) { return Err("Invalid Music item".into()); }
    let json = send(NEXT, serde_json::json!({ "videoId": video_id, "isAudioOnly": true }), auth)?;
    Ok(parse_rating(&json))
}

pub(crate) fn parse_rating(json: &serde_json::Value) -> Rating {
    match find_key(json, "likeButtonRenderer").and_then(|b| b.get("likeStatus")).and_then(|v| v.as_str()) {
        Some("LIKE") => Rating::Like,
        Some("DISLIKE") => Rating::Dislike,
        _ => Rating::None,
    }
}

/// Follow or unfollow an artist.
pub(crate) fn subscribe(channel_id: &str, follow: bool, auth: Auth<'_>) -> Result<(), String> {
    if !valid_channel(channel_id) { return Err("Invalid Music artist".into()); }
    send(if follow { SUBSCRIBE } else { UNSUBSCRIBE }, serde_json::json!({ "channelIds": [channel_id] }), auth).map(|_| ())
}

/// A new playlist, optionally with songs. Returns its ID.
pub(crate) fn create_playlist(title: &str, description: &str, privacy: Privacy, video_ids: &[String], auth: Auth<'_>) -> Result<String, String> {
    let title = clean_title(title)?;
    let description = clean_description(description)?;
    if video_ids.len() > MAX_ADD || !video_ids.iter().all(|id| valid_video(id)) { return Err("Invalid Music item".into()); }
    let mut body = serde_json::json!({ "title": title, "description": description, "privacyStatus": privacy.as_str() });
    if !video_ids.is_empty() { body["videoIds"] = serde_json::json!(video_ids); }
    let json = send(PLAYLIST_CREATE, body, auth)?;
    json.get("playlistId").and_then(|v| v.as_str()).and_then(|id| plain_playlist(id).ok()).map(str::to_owned)
        .ok_or_else(|| "Playlist not created".into())
}

pub(crate) fn delete_playlist(id: &str, auth: Auth<'_>) -> Result<(), String> {
    let id = plain_playlist(id)?;
    send(PLAYLIST_DELETE, serde_json::json!({ "playlistId": id }), auth).map(|_| ())
}

/// Rename, describe, or change who can see a playlist.
pub(crate) fn edit_playlist(id: &str, edit: &PlaylistEdit, auth: Auth<'_>) -> Result<(), String> {
    let id = plain_playlist(id)?;
    let mut actions = Vec::new();
    if let Some(title) = &edit.title {
        actions.push(serde_json::json!({ "action": "ACTION_SET_PLAYLIST_NAME", "playlistName": clean_title(title)? }));
    }
    if let Some(description) = &edit.description {
        actions.push(serde_json::json!({ "action": "ACTION_SET_PLAYLIST_DESCRIPTION", "playlistDescription": clean_description(description)? }));
    }
    if let Some(privacy) = edit.privacy {
        actions.push(serde_json::json!({ "action": "ACTION_SET_PLAYLIST_PRIVACY", "playlistPrivacy": privacy.as_str() }));
    }
    if actions.is_empty() { return Ok(()); }
    edit_actions(id, actions, auth).map(|_| ())
}

/// Add songs to a playlist. Songs already in it are skipped. Returns how many were added.
pub(crate) fn add_to_playlist(id: &str, video_ids: &[String], auth: Auth<'_>) -> Result<usize, String> {
    let id = plain_playlist(id)?;
    if video_ids.is_empty() || video_ids.len() > MAX_ADD || !video_ids.iter().all(|v| valid_video(v)) {
        return Err("Invalid Music item".into());
    }
    let actions = video_ids.iter().map(|video| serde_json::json!({
        "action": "ACTION_ADD_VIDEO", "addedVideoId": video, "dedupeOption": "DEDUPE_OPTION_SKIP",
    })).collect();
    let json = edit_actions(id, actions, auth)?;
    Ok(added_count(&json).unwrap_or(video_ids.len()))
}

/// Remove one row (`set_video_id` tells repeated songs apart).
pub(crate) fn remove_from_playlist(id: &str, video_id: &str, set_video_id: &str, auth: Auth<'_>) -> Result<(), String> {
    let id = plain_playlist(id)?;
    if !valid_video(video_id) || set_video_id.is_empty() || set_video_id.len() > 64
        || !set_video_id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-') {
        return Err("Invalid Music item".into());
    }
    edit_actions(id, vec![serde_json::json!({
        "action": "ACTION_REMOVE_VIDEO", "removedVideoId": video_id, "setVideoId": set_video_id,
    })], auth).map(|_| ())
}

fn edit_actions(id: &str, actions: Vec<serde_json::Value>, auth: Auth<'_>) -> Result<serde_json::Value, String> {
    let json = send(PLAYLIST_EDIT, serde_json::json!({ "playlistId": id, "actions": actions }), auth)?;
    edit_succeeded(&json)?;
    Ok(json)
}

pub(crate) fn edit_succeeded(json: &serde_json::Value) -> Result<(), String> {
    match json.get("status").and_then(|v| v.as_str()) {
        Some("STATUS_SUCCEEDED") | None if json.get("error").is_none() => Ok(()),
        _ => Err("Playlist not updated".into()),
    }
}

/// Rows actually added (duplicates skipped come back without a set ID).
pub(crate) fn added_count(json: &serde_json::Value) -> Option<usize> {
    let results = json.get("playlistEditResults")?.as_array()?;
    Some(results.iter().filter(|r| r.pointer("/playlistEditVideoAddedResultData/setVideoId").is_some()).count())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn playlist_ids_strip_browse_prefix_and_refuse_special_lists() {
        assert_eq!(plain_playlist("VLPLabc_DEF-1"), Ok("PLabc_DEF-1"));
        assert_eq!(plain_playlist("PLabc"), Ok("PLabc"));
        for bad in ["LM", "VLLM", "RDCLAK5uy_x", "", "P", "PL abc", "PL/../x"] {
            assert!(plain_playlist(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn titles_and_descriptions_are_checked() {
        assert_eq!(clean_title("  Road trip  "), Ok("Road trip".into()));
        assert!(clean_title("   ").is_err());
        assert!(clean_title(&"x".repeat(MAX_TITLE + 1)).is_err());
        assert!(clean_title("bad\u{7}").is_err());
        assert_eq!(clean_description("two\nlines"), Ok("two\nlines".into()));
        assert!(clean_description("tab\there").is_err());
    }

    #[test]
    fn like_status_comes_from_the_like_button() {
        let liked = serde_json::json!({"playerOverlays": {"playerOverlayRenderer": {"actions": [
            {"likeButtonRenderer": {"likeStatus": "LIKE"}}]}}});
        assert_eq!(parse_rating(&liked), Rating::Like);
        let disliked = serde_json::json!({"x": [{"likeButtonRenderer": {"likeStatus": "DISLIKE"}}]});
        assert_eq!(parse_rating(&disliked), Rating::Dislike);
        assert_eq!(parse_rating(&serde_json::json!({"likeButtonRenderer": {"likeStatus": "INDIFFERENT"}})), Rating::None);
        assert_eq!(parse_rating(&serde_json::json!({})), Rating::None);
    }

    #[test]
    fn edit_results() {
        assert!(edit_succeeded(&serde_json::json!({"status": "STATUS_SUCCEEDED"})).is_ok());
        assert!(edit_succeeded(&serde_json::json!({"status": "STATUS_FAILED"})).is_err());
        assert!(edit_succeeded(&serde_json::json!({"error": {"code": 400}})).is_err());
        let added = serde_json::json!({"status": "STATUS_SUCCEEDED", "playlistEditResults": [
            {"playlistEditVideoAddedResultData": {"videoId": "aaaaaaaaaaa", "setVideoId": "56B44F6D10557CC6"}},
            {"playlistEditVideoAddedResultData": {"videoId": "bbbbbbbbbbb"}}]});
        assert_eq!(added_count(&added), Some(1));
    }

    #[test]
    fn ids_are_checked_before_any_request() {
        assert!(!valid_video("short"));
        assert!(!valid_video("aaaaaaaaaa/"));
        assert!(valid_video("dQw4w9WgXcQ"));
        assert!(!valid_channel("xx123"));
        assert!(valid_channel("UCabc_-1"));
    }
}

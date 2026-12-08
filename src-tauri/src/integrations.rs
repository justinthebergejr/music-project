//! Discord Rich Presence and Last.fm.
//!
//! Discord: the local IPC socket of a running Discord client, under a Discord application
//! ID the listener supplies (its name is what Discord shows as "Listening to …").
//! Last.fm: the desktop auth flow (token → the listener approves on last.fm → session),
//! "now playing" and scrobbles. The API key, shared secret and session key live in the
//! OS credential store, never in settings files.

use discord_rich_presence::{activity, DiscordIpc, DiscordIpcClient};
use serde::{Deserialize, Serialize};
use std::sync::Mutex;

const KEYRING_SERVICE: &str = "com.malice.player";
const LASTFM_API: &str = "https://ws.audioscrobbler.com/2.0/";

#[derive(Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Presence {
    pub title: String,
    pub artist: String,
    pub album: Option<String>,
    pub art_url: Option<String>,
    pub position_sec: f64,
    pub duration_sec: f64,
    pub playing: bool,
}

#[derive(Default)]
pub struct Discord {
    client: Mutex<Option<(String, DiscordIpcClient)>>,
}

fn clip(text: &str, max: usize) -> String {
    let trimmed = text.trim();
    // Discord rejects fields under 2 or over 128 characters.
    let mut out: String = trimmed.chars().take(max).collect();
    while out.chars().count() < 2 { out.push(' '); }
    out
}

impl Discord {
    /// Show the song (or clear it with `None`). Connects on first use and after Discord
    /// restarts; any failure just leaves presence off until the next update.
    pub fn update(&self, app_id: &str, presence: Option<Presence>) -> Result<(), String> {
        let valid_id = !app_id.is_empty() && app_id.len() <= 24 && app_id.bytes().all(|b| b.is_ascii_digit());
        let mut slot = self.client.lock().map_err(|_| "Discord unavailable")?;
        if !valid_id || presence.is_none() {
            if let Some((_, client)) = slot.as_mut() { let _ = client.clear_activity(); }
            if !valid_id { if let Some((_, mut client)) = slot.take() { let _ = client.close(); } }
            return Ok(());
        }
        if slot.as_ref().is_some_and(|(id, _)| id != app_id) {
            if let Some((_, mut client)) = slot.take() { let _ = client.close(); }
        }
        if slot.is_none() {
            let mut client = DiscordIpcClient::new(app_id);
            client.connect().map_err(|e| format!("Discord is not running ({e})"))?;
            *slot = Some((app_id.to_owned(), client));
        }
        let presence = presence.expect("checked above");
        let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0);
        let title = clip(&presence.title, 128);
        let artist = clip(&presence.artist, 128);
        let album = presence.album.as_deref().filter(|a| !a.trim().is_empty()).map(|a| clip(a, 128));
        let mut assets = activity::Assets::new();
        if let Some(art) = presence.art_url.as_deref().filter(|u| u.starts_with("https://") && u.len() <= 256) {
            assets = assets.large_image(art);
            if let Some(album) = album.as_deref() { assets = assets.large_text(album); }
        }
        let mut payload = activity::Activity::new()
            .activity_type(activity::ActivityType::Listening)
            .status_display_type(activity::StatusDisplayType::State)
            .details(title.as_str())
            .state(artist.as_str())
            .assets(assets);
        if presence.playing && presence.duration_sec > 0.0 {
            let start = now - (presence.position_sec.max(0.0) * 1000.0) as i64;
            let end = start + (presence.duration_sec * 1000.0) as i64;
            payload = payload.timestamps(activity::Timestamps::new().start(start).end(end));
        }
        let client = &mut slot.as_mut().expect("connected above").1;
        if client.set_activity(payload.clone()).is_err() {
            // Discord restarted: reconnect once.
            client.reconnect().map_err(|e| format!("Discord connection lost ({e})"))?;
            client.set_activity(payload).map_err(|e| format!("Discord rejected the update ({e})"))?;
        }
        Ok(())
    }
}

// ---- Last.fm ---------------------------------------------------------------------------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LastfmStatus {
    pub has_keys: bool,
    pub user: Option<String>,
}

fn secret_get(name: &str) -> Option<String> {
    keyring::Entry::new(KEYRING_SERVICE, name).ok()?.get_password().ok().filter(|v| !v.is_empty())
}

fn secret_set(name: &str, value: Option<&str>) -> Result<(), String> {
    let entry = keyring::Entry::new(KEYRING_SERVICE, name).map_err(|_| "Credential store unavailable")?;
    match value {
        Some(value) => entry.set_password(value).map_err(|_| "Could not save to the credential store".to_string()),
        None => { let _ = entry.delete_credential(); Ok(()) }
    }
}

fn keys() -> Result<(String, String), String> {
    match (secret_get("lastfm-api-key"), secret_get("lastfm-secret")) {
        (Some(key), Some(secret)) => Ok((key, secret)),
        _ => Err("Add your Last.fm API key and secret first".into()),
    }
}

/// Last.fm's signature: md5 of the sorted name+value pairs, then the shared secret.
pub fn signature(params: &[(&str, String)], secret: &str) -> String {
    let mut sorted: Vec<_> = params.iter().filter(|(k, _)| *k != "format" && *k != "callback").collect();
    sorted.sort_by(|a, b| a.0.cmp(b.0));
    let mut text = String::new();
    for (k, v) in sorted { text.push_str(k); text.push_str(v); }
    text.push_str(secret);
    format!("{:x}", md5::compute(text.as_bytes()))
}

fn call(method: &str, mut params: Vec<(&str, String)>, post: bool) -> Result<serde_json::Value, String> {
    let (key, secret) = keys()?;
    params.push(("method", method.to_owned()));
    params.push(("api_key", key));
    let sig = signature(&params, &secret);
    params.push(("api_sig", sig));
    params.push(("format", "json".into()));
    let agent = ureq::AgentBuilder::new().timeout(std::time::Duration::from_secs(12)).build();
    let pairs: Vec<(&str, &str)> = params.iter().map(|(k, v)| (*k, v.as_str())).collect();
    let response = if post {
        agent.post(LASTFM_API).send_form(&pairs)
    } else {
        let mut request = agent.get(LASTFM_API);
        for (k, v) in &pairs { request = request.query(k, v); }
        request.call()
    };
    let body = match response {
        Ok(r) => r.into_string().map_err(|_| "Last.fm response unreadable")?,
        Err(ureq::Error::Status(_, r)) => r.into_string().unwrap_or_default(),
        Err(e) => return Err(format!("Last.fm unreachable ({e})")),
    };
    let json: serde_json::Value = serde_json::from_str(&body).map_err(|_| "Last.fm response unreadable")?;
    if let Some(message) = json.get("message").and_then(|m| m.as_str()).filter(|_| json.get("error").is_some()) {
        return Err(format!("Last.fm: {message}"));
    }
    Ok(json)
}

pub fn lastfm_status() -> LastfmStatus {
    LastfmStatus { has_keys: keys().is_ok(), user: secret_get("lastfm-user").filter(|_| secret_get("lastfm-session").is_some()) }
}

pub fn lastfm_set_keys(api_key: Option<String>, secret: Option<String>) -> Result<LastfmStatus, String> {
    let clean = |v: Option<String>| v.map(|v| v.trim().to_owned()).filter(|v| v.len() == 32 && v.bytes().all(|b| b.is_ascii_hexdigit()));
    match (clean(api_key), clean(secret)) {
        (Some(key), Some(secret)) => { secret_set("lastfm-api-key", Some(&key))?; secret_set("lastfm-secret", Some(&secret))?; }
        (None, None) => {
            for name in ["lastfm-api-key", "lastfm-secret", "lastfm-session", "lastfm-user"] { secret_set(name, None)?; }
        }
        _ => return Err("A Last.fm API key and shared secret are each 32 hexadecimal characters".into()),
    }
    Ok(lastfm_status())
}

/// Step 1: a request token, and the page where the listener approves it.
pub fn lastfm_begin() -> Result<(String, String), String> {
    let json = call("auth.getToken", Vec::new(), false)?;
    let token = json.get("token").and_then(|t| t.as_str()).ok_or("Last.fm gave no token")?.to_owned();
    let (key, _) = keys()?;
    Ok((format!("https://www.last.fm/api/auth/?api_key={key}&token={token}"), token))
}

/// Step 2, after approval: trade the token for a session and keep it.
pub fn lastfm_finish(token: &str) -> Result<LastfmStatus, String> {
    if token.is_empty() || token.len() > 64 || !token.bytes().all(|b| b.is_ascii_alphanumeric()) { return Err("Invalid token".into()); }
    let json = call("auth.getSession", vec![("token", token.to_owned())], false)?;
    let session = json.pointer("/session/key").and_then(|k| k.as_str()).ok_or("Not approved on Last.fm yet")?;
    let user = json.pointer("/session/name").and_then(|k| k.as_str()).unwrap_or("");
    secret_set("lastfm-session", Some(session))?;
    secret_set("lastfm-user", Some(user))?;
    Ok(lastfm_status())
}

pub fn lastfm_sign_out() -> Result<LastfmStatus, String> {
    secret_set("lastfm-session", None)?;
    secret_set("lastfm-user", None)?;
    Ok(lastfm_status())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Scrobble {
    pub title: String,
    pub artist: String,
    pub album: Option<String>,
    pub duration_sec: u32,
    /// Unix seconds when the song started; only for a scrobble.
    pub started_at: Option<u64>,
}

pub fn lastfm_track(scrobble: Scrobble) -> Result<(), String> {
    let session = secret_get("lastfm-session").ok_or("Not signed in to Last.fm")?;
    let mut params = vec![("sk", session), ("track", scrobble.title.chars().take(300).collect()), ("artist", scrobble.artist.chars().take(300).collect())];
    if let Some(album) = scrobble.album.filter(|a| !a.trim().is_empty()) { params.push(("album", album.chars().take(300).collect())); }
    if scrobble.duration_sec > 0 { params.push(("duration", scrobble.duration_sec.to_string())); }
    match scrobble.started_at {
        Some(at) => { params.push(("timestamp", at.to_string())); call("track.scrobble", params, true)?; }
        None => { call("track.updateNowPlaying", params, true)?; }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn signature_sorts_params_and_skips_format() {
        // md5("api_keyxxxmethodauth.getTokensecret")
        let params = vec![("method", "auth.getToken".to_string()), ("api_key", "xxx".to_string()), ("format", "json".to_string())];
        assert_eq!(signature(&params, "secret"), format!("{:x}", md5::compute(b"api_keyxxxmethodauth.getTokensecret")));
    }

    #[test]
    fn clip_pads_short_fields_for_discord() {
        assert_eq!(clip("A", 128), "A ");
        assert_eq!(clip(&"x".repeat(200), 128).len(), 128);
    }
}

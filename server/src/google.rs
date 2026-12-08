//! Google's device-code sign-in ("OAuth 2.0 for TV and Limited-Input Device Applications").
//!
//! The listener opens google.com/device, types the code the app shows, and approves. The
//! server only relays: it holds the OAuth client's secret (which must not reach a browser)
//! and hands the resulting tokens straight back. It keeps none of them.

use std::io::Read;
use std::time::Duration;

use serde::Serialize;
use serde_json::Value;

const DEVICE: &str = "https://oauth2.googleapis.com/device/code";
const TOKEN: &str = "https://oauth2.googleapis.com/token";
const REVOKE: &str = "https://oauth2.googleapis.com/revoke";
const SCOPE: &str = "https://www.googleapis.com/auth/youtube";
const MAX_BYTES: u64 = 64 * 1024;

pub struct Client {
    id: String,
    secret: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Device {
    pub device_code: String,
    pub user_code: String,
    pub verification_url: String,
    pub expires_in: u64,
    pub interval: u64,
}

/// One poll's outcome. `done` carries the tokens; the browser keeps them.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Tokens {
    /// pending | slow_down | denied | expired | done
    pub status: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub access_token: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub refresh_token: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub expires_in: Option<u64>,
}

impl Client {
    pub fn from_env() -> Option<Self> {
        let id = std::env::var("MALICE_GOOGLE_CLIENT_ID").ok().filter(|v| !v.trim().is_empty())?;
        let secret = std::env::var("MALICE_GOOGLE_CLIENT_SECRET").ok().filter(|v| !v.trim().is_empty())?;
        Some(Self { id: id.trim().to_owned(), secret: secret.trim().to_owned() })
    }

    pub fn start(&self) -> Result<Device, String> {
        let json = post(DEVICE, &[("client_id", &self.id), ("scope", SCOPE)])?;
        let text = |key: &str| json.get(key).and_then(Value::as_str).map(str::to_owned).ok_or("Sign-in unavailable");
        let number = |key: &str, default: u64| json.get(key).and_then(Value::as_u64).unwrap_or(default);
        Ok(Device {
            device_code: text("device_code")?,
            user_code: text("user_code")?,
            verification_url: text("verification_url").or_else(|_| text("verification_uri"))?,
            expires_in: number("expires_in", 1800),
            interval: number("interval", 5),
        })
    }

    pub fn poll(&self, device_code: &str) -> Result<Tokens, String> {
        check(device_code)?;
        let json = post(TOKEN, &[
            ("client_id", &self.id), ("client_secret", &self.secret), ("device_code", device_code),
            ("grant_type", "urn:ietf:params:oauth:grant-type:device_code"),
        ])?;
        let status = match json.get("error").and_then(Value::as_str) {
            None => "done",
            Some("authorization_pending") => "pending",
            Some("slow_down") => "slow_down",
            Some("access_denied") => "denied",
            Some("expired_token") => "expired",
            Some(_) => return Err("Sign-in unavailable".into()),
        };
        Ok(tokens(status, &json))
    }

    pub fn refresh(&self, refresh_token: &str) -> Result<Tokens, String> {
        check(refresh_token)?;
        let json = post(TOKEN, &[
            ("client_id", &self.id), ("client_secret", &self.secret), ("refresh_token", refresh_token),
            ("grant_type", "refresh_token"),
        ])?;
        if json.get("error").is_some() { return Err("Sign-in expired".into()); }
        Ok(tokens("done", &json))
    }
}

/// Best effort: signing out in the browser works whether or not Google hears about it.
pub fn revoke(token: &str) {
    if check(token).is_ok() { let _ = post(REVOKE, &[("token", token)]); }
}

fn tokens(status: &'static str, json: &Value) -> Tokens {
    let text = |key: &str| json.get(key).and_then(Value::as_str).map(str::to_owned);
    Tokens { status, access_token: text("access_token"), refresh_token: text("refresh_token"),
        expires_in: json.get("expires_in").and_then(Value::as_u64) }
}

fn check(value: &str) -> Result<(), String> {
    let ok = !value.is_empty() && value.len() <= 4096 && value.bytes().all(|b| b.is_ascii_graphic());
    if ok { Ok(()) } else { Err("Invalid request".into()) }
}

/// Google answers errors with 4xx and a JSON body that says which; read it either way.
fn post(url: &str, form: &[(&str, &str)]) -> Result<Value, String> {
    let agent = ureq::AgentBuilder::new().timeout(Duration::from_secs(12)).redirects(0).build();
    let response = match agent.post(url).send_form(form) {
        Ok(response) => response,
        Err(ureq::Error::Status(_, response)) => response,
        Err(_) => return Err("Sign-in unavailable".into()),
    };
    let mut body = String::new();
    response.into_reader().take(MAX_BYTES).read_to_string(&mut body).map_err(|_| "Sign-in unavailable")?;
    if body.trim().is_empty() { return Ok(Value::Object(Default::default())); }
    serde_json::from_str(&body).map_err(|_| "Sign-in unavailable".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn poll_outcomes_map_to_statuses() {
        let json: Value = serde_json::from_str(r#"{"access_token":"a","refresh_token":"r","expires_in":3599}"#).unwrap();
        let t = tokens("done", &json);
        assert_eq!((t.access_token.as_deref(), t.refresh_token.as_deref(), t.expires_in), (Some("a"), Some("r"), Some(3599)));
        let out = serde_json::to_value(tokens("pending", &Value::Null)).unwrap();
        assert_eq!(out, serde_json::json!({ "status": "pending" }));
    }

    #[test]
    fn rejects_odd_tokens() {
        assert!(check("ya29.abc-_/").is_ok());
        assert!(check("").is_err());
        assert!(check("a b").is_err());
        assert!(check(&"x".repeat(5000)).is_err());
    }
}

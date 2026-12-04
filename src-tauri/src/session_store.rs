//! Saved YouTube session: an AES-256-GCM encrypted file in the app's local data folder,
//! with the 32-byte key in the OS credential store (Windows Credential Manager / macOS
//! Keychain). One small key per platform avoids the Windows credential size limit
//! and repeated Keychain prompts.
//!
//! Nothing here is exposed over IPC. Errors are short fixed strings.

use std::path::Path;

use aes_gcm::aead::{Aead, KeyInit};
use aes_gcm::{Aes256Gcm, Key, Nonce};
use serde::{Deserialize, Serialize};

const KEYRING_SERVICE: &str = "com.malice.player";
const KEYRING_USER: &str = "youtube-session-key";
const FILE_NAME: &str = "youtube-session.bin";
const FORMAT: u8 = 1;
const NONCE_LEN: usize = 12;
const MAX_FILE: u64 = 64 * 1024;

#[derive(Serialize, Deserialize)]
pub(crate) struct Stored {
    pub cookie: String,
    pub sapisid: String,
}

impl std::fmt::Debug for Stored {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("Stored(<redacted>)")
    }
}

pub(crate) fn path(dir: &Path) -> std::path::PathBuf {
    dir.join(FILE_NAME)
}

pub(crate) fn save(dir: &Path, session: &Stored) -> Result<(), &'static str> {
    let key = load_or_create_key()?;
    let bytes = seal(&key, session)?;
    crate::library_fs::atomic_write(&path(dir), &bytes).map_err(|_| "Session not saved")
}

/// `Ok(None)` when nothing is saved. A damaged or undecryptable file is deleted.
pub(crate) fn load(dir: &Path) -> Result<Option<Stored>, &'static str> {
    let file = path(dir);
    let Ok(meta) = std::fs::metadata(&file) else { return Ok(None) };
    if meta.len() > MAX_FILE {
        let _ = std::fs::remove_file(&file);
        return Ok(None);
    }
    let bytes = std::fs::read(&file).map_err(|_| "Session unavailable")?;
    let Some(key) = read_key()? else {
        // The key is gone (credential store reset); the file can never be opened again.
        let _ = std::fs::remove_file(&file);
        return Ok(None);
    };
    match open(&key, &bytes) {
        Some(stored) => Ok(Some(stored)),
        None => {
            let _ = std::fs::remove_file(&file);
            Ok(None)
        }
    }
}

/// Deletes both the file and the key. Reports failure only if something may remain.
pub(crate) fn delete(dir: &Path) -> Result<(), &'static str> {
    let file_gone = match std::fs::remove_file(path(dir)) {
        Ok(()) => true,
        Err(error) => error.kind() == std::io::ErrorKind::NotFound,
    };
    let key_gone = match entry() {
        Ok(entry) => matches!(entry.delete_credential(), Ok(()) | Err(keyring::Error::NoEntry)),
        Err(()) => false,
    };
    if file_gone && key_gone { Ok(()) } else { Err("Sign-out cleanup incomplete") }
}

fn seal(key: &[u8; 32], session: &Stored) -> Result<Vec<u8>, &'static str> {
    let plain = serde_json::to_vec(session).map_err(|_| "Session not saved")?;
    let mut nonce = [0u8; NONCE_LEN];
    getrandom::fill(&mut nonce).map_err(|_| "Session not saved")?;
    let cipher = Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(key));
    let sealed = cipher.encrypt(Nonce::from_slice(&nonce), plain.as_slice()).map_err(|_| "Session not saved")?;
    let mut out = Vec::with_capacity(1 + NONCE_LEN + sealed.len());
    out.push(FORMAT);
    out.extend_from_slice(&nonce);
    out.extend_from_slice(&sealed);
    Ok(out)
}

fn open(key: &[u8; 32], bytes: &[u8]) -> Option<Stored> {
    if bytes.len() <= 1 + NONCE_LEN || bytes[0] != FORMAT {
        return None;
    }
    let (nonce, sealed) = bytes[1..].split_at(NONCE_LEN);
    let cipher = Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(key));
    let plain = cipher.decrypt(Nonce::from_slice(nonce), sealed).ok()?;
    serde_json::from_slice(&plain).ok()
}

fn entry() -> Result<keyring::Entry, ()> {
    keyring::Entry::new(KEYRING_SERVICE, KEYRING_USER).map_err(|_| ())
}

fn read_key() -> Result<Option<[u8; 32]>, &'static str> {
    let entry = entry().map_err(|_| "Credential store unavailable")?;
    match entry.get_secret() {
        Ok(secret) => Ok(<[u8; 32]>::try_from(secret.as_slice()).ok()),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(_) => Err("Credential store unavailable"),
    }
}

fn load_or_create_key() -> Result<[u8; 32], &'static str> {
    if let Some(key) = read_key()? {
        return Ok(key);
    }
    let mut key = [0u8; 32];
    getrandom::fill(&mut key).map_err(|_| "Session not saved")?;
    let entry = entry().map_err(|_| "Credential store unavailable")?;
    entry.set_secret(&key).map_err(|_| "Credential store unavailable")?;
    Ok(key)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample() -> Stored {
        Stored { cookie: "SAPISID=abc; SID=def".into(), sapisid: "abc".into() }
    }

    #[test]
    fn sealed_session_round_trips_and_hides_plaintext() {
        let key = [7u8; 32];
        let bytes = seal(&key, &sample()).unwrap();
        assert!(!bytes.windows(3).any(|w| w == b"SID"));
        let back = open(&key, &bytes).unwrap();
        assert_eq!(back.cookie, "SAPISID=abc; SID=def");
        assert_eq!(back.sapisid, "abc");
    }

    #[test]
    fn wrong_key_tampering_and_garbage_are_rejected() {
        let key = [7u8; 32];
        let mut bytes = seal(&key, &sample()).unwrap();
        assert!(open(&[8u8; 32], &bytes).is_none());
        let last = bytes.len() - 1;
        bytes[last] ^= 1;
        assert!(open(&key, &bytes).is_none());
        assert!(open(&key, b"").is_none());
        assert!(open(&key, &[2u8; 40]).is_none());
    }

    #[test]
    fn nonces_differ_between_saves() {
        let key = [7u8; 32];
        assert_ne!(seal(&key, &sample()).unwrap(), seal(&key, &sample()).unwrap());
    }

    #[test]
    fn debug_is_redacted() {
        assert!(!format!("{:?}", sample()).contains("abc"));
    }
}

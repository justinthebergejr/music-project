//! One worker per media key at a time.
//!
//! Two requests for the same song (a quick skip back, a retry, the music-video audio swap,
//! the next-song prefetch) used to run side by side. Both downloaded into the same cache
//! file: the second truncated the file the first was still serving, a failing one deleted
//! the other's file, and two yt-dlp fallbacks raced to rename the same `.part` file
//! ("Unable to rename file … No such file or directory"). Holding a per-key lock makes the
//! second request wait and then reuse what the first produced (cache hit or live stream).

use std::collections::HashMap;
use std::sync::{Arc, Mutex, Weak};

#[derive(Default)]
pub struct KeyLocks {
    locks: Mutex<HashMap<String, Weak<Mutex<()>>>>,
}

impl KeyLocks {
    /// The lock for `key`. Hold the returned `Arc` and lock it for the whole job.
    pub fn get(&self, key: &str) -> Arc<Mutex<()>> {
        let mut locks = self.locks.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        // Forget keys nobody holds any more, so the map stays small.
        locks.retain(|_, lock| lock.strong_count() > 0);
        if let Some(lock) = locks.get(key).and_then(Weak::upgrade) { return lock; }
        let lock = Arc::new(Mutex::new(()));
        locks.insert(key.to_owned(), Arc::downgrade(&lock));
        lock
    }
}

/// The YouTube video ID in a watch / youtu.be / music URL, for locking `resolve_track`.
pub fn video_id_of(url: &str) -> Option<String> {
    let parsed = url::Url::parse(url.trim()).ok()?;
    let id = if parsed.host_str()?.ends_with("youtu.be") {
        parsed.path().trim_start_matches('/').to_owned()
    } else {
        parsed.query_pairs().find(|(key, _)| key == "v").map(|(_, value)| value.into_owned())?
    };
    (id.len() == 11 && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')).then_some(id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    #[test]
    fn the_same_key_waits_and_other_keys_do_not() {
        let locks = Arc::new(KeyLocks::default());
        let first = locks.get("audio:a");
        let held = first.lock().unwrap();
        // A different key is free.
        assert!(locks.get("audio:b").try_lock().is_ok());
        // The same key is busy until the first job is done.
        let (sender, receiver) = std::sync::mpsc::channel();
        let shared = Arc::clone(&locks);
        let waiter = std::thread::spawn(move || {
            let lock = shared.get("audio:a");
            let _guard = lock.lock().unwrap();
            sender.send(()).unwrap();
        });
        assert!(receiver.recv_timeout(Duration::from_millis(80)).is_err());
        drop(held);
        receiver.recv_timeout(Duration::from_secs(2)).unwrap();
        waiter.join().unwrap();
    }

    #[test]
    fn video_ids_from_links() {
        assert_eq!(video_id_of("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1").as_deref(), Some("dQw4w9WgXcQ"));
        assert_eq!(video_id_of("https://youtu.be/dQw4w9WgXcQ").as_deref(), Some("dQw4w9WgXcQ"));
        assert_eq!(video_id_of("https://music.youtube.com/watch?v=dQw4w9WgXcQ").as_deref(), Some("dQw4w9WgXcQ"));
        assert_eq!(video_id_of("https://www.youtube.com/watch?v=short"), None);
    }
}

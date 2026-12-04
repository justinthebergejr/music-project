# YouTube Music sign-in

**Branch:** `phase/youtube-sign-in` (stacked on `phase/music-browse-prototype`)
**Updated:** 2026-12-03 · **Status:** step 1 implemented. Native runtime is **untested** on Windows and macOS.

## Owner decision (2026-12-03)

The owner accepted a browser-session sign-in like the one in the
[Zuno review](zuno-signin-review.md). This replaces the earlier "external browser + Desktop
PKCE only" boundary. Two guardrails are deliberately relaxed:

- Google's sign-in page runs in an **embedded, isolated** Tauri window.
- On macOS that window uses a **Safari user agent**.

Malice's implementation was written independently. Zuno informed the approach, and no
Zuno code was copied.

Guardrails that still apply: cookies never cross IPC to React; the sign-in page gets no
IPC capabilities; no cookie-paste onboarding; account cookies are never passed to yt-dlp
or the stream resolver; no persistent plaintext credentials.

## Plan

| Step | Scope | Status |
|---|---|---|
| 1 | Sign-in window, isolated profile, Rust cookie capture, in-memory session, Connect/Disconnect UI | **Done (this commit)** |
| 2 | Saved session: AES-256-GCM file + 32-byte key in Credential Manager / Keychain; restore on launch | **Done, untested on a real account** |
| 3 | Signed `music.rs` transport (Cookie + SAPISIDHASH); library: your playlists, subscribed artists, Liked songs (`LM`) | **Done, untested on a real account** |
| 4 | Silent refresh via a hidden window on the same profile (at launch and on `Sign-in expired`) | **Done, untested** |
| 5 | Channel / Brand Account selection, remaining library queries | Not started |

## How step 1 works (`src-tauri/src/account.rs`)

1. `account_sign_in` opens window `youtube-sign-in` at `about:blank` with its own profile:
   `app_local_data_dir/youtube-sign-in` (WebView2/WebKitGTK `data_directory`). On macOS 14+
   it uses the `malice-yt-signin` data store identifier.
2. Its browsing data is cleared, then it navigates to Google ServiceLogin with
   `continue=https://music.youtube.com/`.
3. Every second (5-minute limit), once the window is on `https://music.youtube.com`,
   Rust reads the window's cookies and keeps only those that domain-match
   `music.youtube.com`. A session needs `SAPISID` (or `__Secure-3PAPISID`). Cookies with
   control characters or separators are dropped, and the header is capped at 16 KB.
4. The header is kept in `AccountState` (redacted `Debug`, no `Clone` or `Serialize`), and
   the window is destroyed. React receives `{ phase }` only, through the return value and
   the `account://status` event.
5. Cancel = close the window (or the **Cancel** button). Failures clear the profile, so a
   half-finished Google login is not left behind.
6. `account_sign_out` drops the in-memory session first. It then clears the profile's
   browsing data and deletes its directory (Windows/Linux), retrying while WebView2
   releases files. If cleanup fails, it reports `Sign-out cleanup incomplete`. The app is
   still signed out.

Window hardening: HTTPS-only navigation, pop-ups denied, and the OS window title shows the
current host (`Sign in — accounts.google.com`). The page cannot change it. The window is not
in any capability, so remote content gets no IPC. Closing the main window also closes it.

Step 1 limits: restarting the app signs out (the profile stays on disk until the next
sign-in or sign-out). No account name is shown yet. Nothing uses the session yet, so
"Connected" means only that Google issued a Music session.

## Checks run (Linux container)

- `cargo test --lib`: 47 passed, 5 ignored (8 new account tests).
- `cargo clippy --all-targets`: no new warnings (9 pre-existing).
- `npm test`: 90 passed. `npm run lint` and `npm run build` passed.
- **Not run:** Windows or macOS builds, and any real sign-in. A Windows cross-check from Linux
  failed only on the `ring`/`aws-lc` C toolchain, not on Malice code.

## Manual checklist (both OSes)

- [ ] Connect opens a "Sign in — accounts.google.com" window; main window stays usable.
- [ ] Google accepts the sign-in (no "browser or app may not be secure" block).
- [ ] Completing sign-in closes the window and shows **Connected**.
- [ ] Closing the window mid-sign-in returns to **Connect** with no error shown.
- [ ] **Cancel** in the main window closes the sign-in window.
- [ ] Clicking Connect twice focuses the existing window.
- [ ] Disconnect returns to **Connect**; the `youtube-sign-in` folder is removed (Windows).
- [ ] Connect after Disconnect shows a clean Google sign-in, not the previous account.
- [ ] Closing the main window during sign-in exits the app.
- [ ] Diagnostics/logs contain no cookie values.

## Library view (step 3)

- `music.rs` signs requests with `Cookie`, `Authorization: SAPISIDHASH`, `X-Origin` and
  `X-Goog-AuthUser: 0` only when given an `Auth`. Search stays anonymous. Collections send
  auth when connected, so private playlists and `LM` open.
- `music_library` (`playlists` | `artists`) parses with ytmapi-rs `LoggedIn` queries
  (`BrowserToken` used as a type parameter only). A response marked `logged_in=0` returns
  **Sign-in expired**, so it is never shown as an empty library.
- The account lock is not held across network IO. Each request takes a short-lived Rust
  copy of the session.
- UI: while connected, **Your playlists · Artists · Liked songs** appear under the search
  filters. Opening an artist runs a Songs search for their name (basic view, not an artist page).
- A dev rebuild restarts the app, and the session is still in memory only (step 2), so
  reconnect after each rebuild.

## Saved session (steps 2 and 4)

- `session_store.rs`: `app_local_data_dir/youtube-session.bin` = version byte + 12-byte
  nonce + AES-256-GCM(JSON cookie/SAPISID). The key is a random 32 bytes in the OS
  credential store (`com.malice.player` / `youtube-session-key`). A file that fails to
  decrypt, or whose key is gone, is deleted.
- Launch: restore → **Connected**, then a hidden window on the sign-in profile runs the
  Google round trip and saves fresh cookies. If Google wants a password, the old session
  is kept, and a later library call reports **Sign-in expired**.
- A library call that gets `logged_in=0` tries one silent refresh and retries.
- Disconnect deletes the file, the key and the sign-in profile.

## Playback speed

See [fast-playback.md](fast-playback.md).

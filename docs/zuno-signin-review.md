# Zuno sign-in review

**Reviewed:** 2026-12-03 · **Source:** [noFAYZ/zuno](https://github.com/noFAYZ/zuno) @ `e4ec9ff` (Apache-2.0)

**Status:** source inspection only. Nothing has been implemented or run in Malice.

## Why Zuno matters

Zuno uses the same stack as Malice (Tauri 2 + Rust + React). It ships a working YouTube Music
sign-in on Windows, macOS and Linux, with multiple accounts and channel switching. It is the
closest available precedent, and much closer than Metrolist (Kotlin) or Pear (Electron).

## What Zuno actually does

Zuno doesn't use OAuth. It signs in with a **browser session in an isolated webview, and the cookies are read out in Rust**.

1. **Login window** (`build_login_window`, `src-tauri/src/lib.rs`)
   - A separate Tauri window with two child webviews. One is a read-only address bar
     (`login-bar.html`, no IPC) so the user can see they're on `accounts.google.com`. The other
     is the Google page, starting at `about:blank`.
   - Each account gets its **own webview data partition**. On Windows and Linux this uses
     `data_directory(app_local_data_dir/<slot>)`. On macOS 14+ it uses
     `data_store_identifier(<slot>)`. A new sign-in always starts with a clean profile, so
     adding a second account can't overwrite the first, and clearing login data doesn't wipe
     the main window's storage.
   - On macOS it sets a Safari user agent so Google serves the normal desktop sign-in.
2. **Navigate** to
   `https://accounts.google.com/ServiceLogin?service=youtube&continue=https://music.youtube.com/`.
3. **Poll once a second, for up to 5 minutes** (`poll_for_sign_in` → `harvest_session_cookie`).
   - Reads `webview.cookies()` and filters it to cookies that match `music.youtube.com`. It
     avoids `cookies_for_url`, which deadlocked on WebView2.
   - Sign-in counts as successful only when **both** of these hold: an auth cookie
     (`SAPISID`, `__Secure-1PAPISID` or `__Secure-3PAPISID`) is present, **and** the page has
     landed on `music.youtube.com`.
   - Joins the cookies into a `Cookie:` header and closes the window. If the user closes the
     window, that counts as a cancel. On failure the window and the partition are removed.
4. **Signing requests.** Every InnerTube call sends `Cookie` plus
   `Authorization: SAPISIDHASH <ts>_<sha1("<ts> <SAPISID> <origin>")>`, along with matching
   `Origin`, `X-Origin` and `Referer`. The origin has to match the host
   (`music.youtube.com` for WEB_REMIX). Zuno computes this in **TypeScript**
   (`src/datasource/youtube/tauriFetch.ts`).
5. **Keeping the session alive**
   - **Cookie jar:** every `Set-Cookie` from a YouTube host (checked by exact or parent
     domain, so `notyoutube.com` is rejected) is merged into an in-memory jar. Credential
     rotations (`__Secure-*PSIDTS`, `SAPISID`) are written to storage immediately. Only the
     noisy `SIDCC` family is batched, every 5 minutes.
   - **Silent refresh** (`refresh_youtube_music_cookie`): a *hidden* login window, using the
     account's own partition, goes back through `accounts.google.com`. Loading
     music.youtube.com directly does **not** re-issue an expired PSIDTS. If Google wants a
     password or a second factor, the refresh returns `None` and the user has to sign in again.
6. **Storage**
   - Windows/Linux: `keyring` 3.6, with the header split into ≤900-byte chunks over at most
     16 entries plus a manifest. A full cookie header is much larger than one credential blob.
   - macOS: the header is encrypted with AES-256-GCM into
     `app_data_dir/youtube-music-session-v1.bin`, and only the 32-byte key is kept in the
     Keychain. This avoids repeated Keychain prompts.
7. **Accounts and channels.** `account_identity` is the SAPISID value. Signing in again
   to the same account keeps the cache. A different account drops it. Brand channels are
   discovered via `youtubei/v1/account/accounts_list` and selected with
   `onBehalfOfUser` (the pageId taken from `datasyncIdToken`).
8. **Playback stays anonymous.** "Resolve streams as your account" was *removed*, so the
   session is used for library data and optional history pings only.

## Fit against Malice

| Zuno does | Malice today | Verdict |
|---|---|---|
| Isolated per-account webview partition, address bar without IPC | Threat model: "no embedded login/cookie interception" | **Conflicts with the current guardrail.** The owner has to decide (see below) |
| Cookie harvest happens in Rust | Rust-only secrets rule | Fits |
| Cookie header **returned to React**, SAPISIDHASH signed in JS | "Never place tokens in React state" | **Don't copy.** Keep the cookie in Rust and sign in `music.rs` |
| macOS Safari UA spoof | Feasibility doc: "no user-agent/client impersonation" | Conflict. Needs a decision, or a test of whether WKWebView works without it |
| Chunked keyring / AES file + keychain key | Proposed storage needed a "bounded secure representation" | Fits, and solves the 2,560-byte Windows blob limit we flagged |
| Separate playback, no account cookies | yt-dlp must never get account secrets | Fits exactly |
| Silent refresh via hidden window | Not designed | Worth adopting. Without it sessions go stale within days |

### Fitting it onto the existing `music.rs`

`ytmapi-rs` 0.3.4 (already pinned) has `BrowserToken`, which marks `LoggedIn` queries
(library playlists, songs, albums, artists, history). Its fields are private and its constructor needs
reqwest, but Malice doesn't need an instance. Our transport already builds requests, so:

- In `request()`, add `Cookie`, `Authorization: SAPISIDHASH …` and `X-Origin` when
  signed in (needs a `sha1` dependency, because only `sha2` is present).
- Parse with `process_json::<Q, BrowserToken>` for library queries, because the type
  parameter is all the parser needs.
- Keep the existing no-redirect, 4 MB bound, and errors that never include the response body.

## Risks Zuno doesn't remove

- **Google may block embedded sign-in.** Google officially blocks OAuth in embedded webviews and
  may show "This browser or app may not be secure". Zuno works today, partly because of the UA
  change on macOS. That can change without notice.
- **Account risk.** This is the same session-cookie class that yt-dlp warns about. Keep it out of
  the stream resolver.
- **It's a full Google session**, not a narrow scope. If the stored cookie leaks, it's
  roughly a full account takeover until the user signs out everywhere.
- **Undocumented protocol.** SAPISIDHASH format, cookie names and `accounts_list` can
  change.

## Decision needed

Zuno's method is the only route seen working end-to-end in a Tauri app. Adopting it means
**relaxing two current guardrails**: embedded Google login, and (on macOS) a UA override. If
the owner accepts that, the proposed slice is:

1. Login window + per-account partition + Rust cookie harvest (no IPC on the Google page,
   cookie never crosses to React).
2. Chunked keyring (Windows) / AES file + Keychain key (macOS) storage, and a
   disconnect that deletes the storage *and* the partition directory.
3. Signed `music.rs` transport + one `LoggedIn` query (library playlists) as the
   proof.
4. Set-Cookie jar + silent refresh.
5. Channel selection, then the remaining library queries.

If the guardrails stand, account integration remains blocked as before.

**Owner decision (2026-12-03):** proceed with this approach, implemented independently.
Zuno is a reference for ideas only, and no Zuno code is copied. See [youtube-sign-in.md](youtube-sign-in.md).

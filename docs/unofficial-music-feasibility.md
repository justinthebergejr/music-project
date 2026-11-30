# Unofficial YouTube Music feasibility

**Reviewed:** 2026-11-29

**Scope:** source inspection only, extending the unmerged account-research phase.
The owner selected further unofficial-client investigation instead of the proposed
official metadata-only proof. No authentication code, dependencies, credentials,
third-party executable, or authenticated runtime test was introduced.

## Finding

Existing projects provide concrete engineering precedents for a custom Music library
and playback experience. **Lack of an official Music API does not mean the feature is
technically impossible.** The previous research describes official support/policy
limits; those should not be mistaken for a feasibility verdict on unofficial clients.

Two different architectures matter:

1. **Extend the provider's web application.** Reuse its signed-in browser session,
   library UI and player, and inject audio/UI extensions.
2. **Build a custom client.** Use undocumented InnerTube requests for account/library
   data, with a separate stream resolver and our own player.

The second fits Malice's existing React/Rust shell and single Web Audio graph better.
The first is a real reference, not a drop-in equivalent to a custom Tauri application.
Neither establishes provider approval or guarantees account safety.

## Source-backed comparisons

Pinned revisions below make this inspection reproducible. “Implemented in source”
does not mean “successfully tested here.”

| Project | Source evidence | Implication for Malice |
|---|---|---|
| **Pear Desktop**, formerly th-ch/youtube-music; MIT | Electron loads the remote application. `src/renderer.ts` selects its `video`, creates an `AudioContext` and `createMediaElementSource(video)`, and publishes that source to plugins. The equalizer creates `BiquadFilterNode`s. [P1–P3] | Clear precedent for Web Audio DSP on the actual Music page. This is not the official cross-origin IFrame API, and does not prove our separate local renderer can access the same element. |
| **Youtui / ytmapi-rs**; MIT | Rust library has browser-session and device-code OAuth implementations. Generic authenticated library queries include playlists, songs, albums and artists; separate native and yt-dlp downloaders consume video IDs. [Y1–Y6] | Strongest inspected Rust starting point for a custom UI. API account auth and media resolution are separate in the code, so authenticated browsing plus ordinary playable catalog tracks is a concrete architecture—not evidence of authenticated private/Premium playback. |
| **Metrolist / InnerTubeX**; GPL-3.0 license files | Current desktop login code has a Windows helper branch and a non-Windows webview branch, extracts session/account information, discovers/selects accounts and validates credentials. Its session code clears credentials and account-scoped state. InnerTubeX is a separately pinned streaming dependency. [M1–M5] | Useful cross-platform login/session reference beyond an Android-only example. It is not Desktop PKCE: it obtains a browser session. Requires a fresh security/platform investigation rather than copying an embedded Google login into Malice. |
| **RustyPipe**; GPL-3.0 per README | Documents Music saved items, cookie-authenticated Music collection access, pluggable cache storage, stream resolution and an additional BotGuard helper. Its README explicitly limits its TV OAuth route to video retrieval, not user data. [R1] | Useful alternate Rust reference. Do not assume all libraries' “OAuth” modes have identical capabilities. Its default JSON cache includes secrets and reports can contain private response data; defaults are unsuitable without review. |

Pear's inspected `src/index.ts` also disables the renderer sandbox outside tests and
removes response CSP headers, with CORS-related modifications nearby. Those are facts
about that revision, **not patterns to transplant**. Its ability to run plugins does
not justify relaxing Malice's local shell or exposing native commands to remote pages.
The inspected equalizer implementation is an audio-processing precedent, not a
verified replacement for Malice's serial 10-band graph.

## Authentication: what the code actually does

### Ytmapi-rs

- `BrowserToken` stores the cookie string and SAPISID-derived material; requests send
  the cookie plus a computed `SAPISIDHASH` Authorization value. This is browser-session
  authentication, not a narrow read-only OAuth grant.
- `OAuthTokenGenerator` requests a device code; `OAuthToken` exchanges it and refreshes
  access tokens using supplied client credentials. It adds bearer authorization to
  Music requests. The README calls for the user's own TV/limited-input client.
- Library queries are generic over `LoggedIn`, rather than explicitly restricted to
  browser tokens in the inspected library-query file. This is source evidence for
  intended compatibility, **not proof Google currently accepts each endpoint with
  that token**, or that this client registration is suitable for our desktop product.
- The README marks a dedicated `GetLikedSongs` operation unimplemented while library
  songs are implemented. Do not infer exact liked-versus-saved parity from a method
  name or a browse ID; compare results with a real owner's Music library later.
- Token response parsing includes paths that incorporate response text into errors.
  Audit error handling before connecting this library to Diagnostics or logging;
  a custom redacted `Debug` implementation alone is not sufficient.

### Metrolist

- The desktop login callback passes cookie, visitor data, data-sync ID and auth-user
  selection. Windows uses a helper process; the inspected helper reader bounds stdout,
  discards stderr and terminates on cancellation.
- Source includes account selection and validation before saving. That addresses an
  important distinction: Google identity, Music session and selected YouTube channel
  are not interchangeable.
- Its session-invalidating code clears stored settings and session/account-derived
  state, and has a conditional session-clearing path. These are useful precedents for
  preventing stale in-flight work from affecting a newer account.
- This review did **not** establish encryption at rest, native-store protection,
  persistent browser-profile protection, or working Windows/macOS login. Session
  strings being written through a settings abstraction does not establish any of those.

The original proposal's external-browser Desktop PKCE flow cannot simply be renamed
to implement these session-based approaches. Conversely, embedded-session login is
not categorically technically impossible just because it is unsuitable for an official
OAuth flow. Its support, security implications and acceptance by Google need separate
evidence. No user-agent/client impersonation or browser-security bypass is proposed.

## Recommended investigation for Malice

**Investigate a Rust InnerTube adapter first, with ytmapi-rs as the lead candidate.**
Keep the current shell/player; do not switch to an Electron wrapper or replace the
audio engine just to obtain account data.

This supersedes the *next-step recommendation* for official metadata-only work, which
the owner did not select. It does not erase the prior document's policy findings.

### Gate 1: dependency and unauthenticated protocol proof

On a new implementation branch after this research phase is reviewed/merged:

- Pin the candidate version/revision and audit dependencies, license notices, Rust
  compatibility, TLS configuration and supported public operations.
- Prove bounded public playlist/album reads, continuation parsing and unavailable-item
  handling with public fixtures/live tests where appropriate.
- Use sanitized synthetic fixtures for private-library response shapes and stale-session
  tests. Do not commit real private responses as fixtures or download dependencies
  merely by executing an unreviewed project's setup instructions.
- Keep the adapter behind narrow Rust commands returning normalized metadata.
  No generic authenticated request, cookie setter or token getter exposed to React.

This is useful implementation work before collecting any account session.

### Gate 2: choose and prove usable account onboarding

Evaluate the candidate's device-code OAuth route against the actual required library
endpoints and appropriate client-registration rules; do not assume the code's existence
makes that registration supported for us. Use only an owner-controlled client project.

If that does not provide the required capabilities, investigate an isolated,
user-visible browser-session approach, informed by Metrolist. Before implementing it:

- Prove supported session access and cleanup APIs on **both WebView2 and WKWebView**.
  No existing personal-browser profile import or silent extraction.
- No cookie/header-paste product onboarding, password interception, modified sign-in
  scripts, credential export files or security-policy weakening.
- Keep remote content isolated from Malice's privileged local shell; no native IPC
  capabilities for the provider page. Explicitly review navigation/popup permissions.
- Define where browser cookies persist as well as where any Rust-held session secret
  persists. Putting a copy in Keychain does not secure an unreviewed browser profile.
- Revisit the storage design: a full session-cookie bundle is not a 512-byte Google
  refresh token and may exceed Windows' 2,560-byte credential-blob limit. Establish a
  bounded secure representation and atomic cleanup; never truncate or use plaintext.
- Demonstrate cancellation, denied login, channel selection, expired session, restart,
  disconnect, profile cleanup and old-request rejection on both platforms.

**No suitable onboarding means account integration remains blocked**, not that users
should be asked to paste broad session credentials. This is a feasibility gate, not
authorization to gather secrets during this research.

### Gate 3: account library plus existing playback

With explicit approval for a controlled authenticated proof:

- Compare saved playlists (owned and saved from others), songs, albums and likes to the
  same account/channel on Music. Verify pagination and duplicates, not just a first page.
- Test signed-out HTTP 200 responses separately from genuinely empty libraries.
  Metrolist documents this failure mode in its InnerTube integration notes.
- First exercise ordinary available catalog video IDs through Malice's existing resolver,
  without forwarding session credentials. Successful account browsing need not imply
  credentials are necessary for every track's playback.
- Record resolution success/failure separately from account metadata success. Private,
  uploaded, Premium-only and restricted items remain unproven; do not silently substitute
  another recording or attempt to defeat access restrictions.
- Preserve the single audio graph and independent animation loop. Test play/pause,
  seeking, queue transitions, EQ and visualizer on Windows and macOS.
- Treat stream expiry, 403s, client/signature changes and attestation requirements as
  ongoing maintenance risks, not automatic reasons to collect more credentials.

## Current decision and evidence limits

- **Chosen:** investigate unofficial Music feasibility; do not implement the rejected
  official-metadata-only fallback or deprioritize accounts in favor of local files.
- **Leading architecture:** Rust Music metadata adapter plus the existing player.
- **Still undecided:** usable authentication, secure session lifecycle, dependency
  selection, distribution/policy acceptance and authenticated playback capabilities.
- **Not demonstrated:** any working sign-in or authenticated API call in Malice;
  Windows/macOS runtime compatibility; current upstream app reliability.
- Source inspection is not a security audit, runtime test or provider endorsement.
  GPL components require license compatibility review before incorporation; public
  source availability alone is not permission to copy code under any license.
- No application tests/builds were rerun for this documentation-only follow-up.

## Pinned sources

- **P1:** [Pear main process](https://github.com/pear-devs/pear-desktop/blob/37c3cb35519074a32822d79bba8ea2897c712afe/src/index.ts)
- **P2:** [Pear renderer](https://github.com/pear-devs/pear-desktop/blob/37c3cb35519074a32822d79bba8ea2897c712afe/src/renderer.ts)
- **P3:** [Pear equalizer](https://github.com/pear-devs/pear-desktop/blob/37c3cb35519074a32822d79bba8ea2897c712afe/src/plugins/equalizer/index.ts), [license](https://github.com/pear-devs/pear-desktop/blob/37c3cb35519074a32822d79bba8ea2897c712afe/license)
- **Y1:** [Youtui setup and capability matrix](https://github.com/nick42d/youtui/blob/d381ea4ce9ec4eb667c7bf8b484bc2db94931c76/README.md)
- **Y2:** [Browser authentication](https://github.com/nick42d/youtui/blob/d381ea4ce9ec4eb667c7bf8b484bc2db94931c76/ytmapi-rs/src/auth/browser.rs)
- **Y3:** [Device OAuth and refresh](https://github.com/nick42d/youtui/blob/d381ea4ce9ec4eb667c7bf8b484bc2db94931c76/ytmapi-rs/src/auth/oauth.rs)
- **Y4:** [Library queries](https://github.com/nick42d/youtui/blob/d381ea4ce9ec4eb667c7bf8b484bc2db94931c76/ytmapi-rs/src/query/library.rs)
- **Y5:** [yt-dlp downloader](https://github.com/nick42d/youtui/blob/d381ea4ce9ec4eb667c7bf8b484bc2db94931c76/youtui/src/youtube_downloader/yt_dlp.rs), [native downloader](https://github.com/nick42d/youtui/blob/d381ea4ce9ec4eb667c7bf8b484bc2db94931c76/youtui/src/youtube_downloader/native.rs)
- **Y6:** [Crate version, dependencies and license declaration](https://github.com/nick42d/youtui/blob/d381ea4ce9ec4eb667c7bf8b484bc2db94931c76/ytmapi-rs/Cargo.toml)
- **M1:** [Metrolist desktop login](https://github.com/MetrolistGroup/Metrolist/blob/c0c2afcded560f8601e1ad361cc327ff9c52eb14/desktopApp/src/jvmMain/kotlin/com/metrolist/desktop/ui/screens/LoginDialog.kt)
- **M2:** [Windows helper reader](https://github.com/MetrolistGroup/Metrolist/blob/c0c2afcded560f8601e1ad361cc327ff9c52eb14/desktopApp/src/jvmMain/kotlin/com/metrolist/desktop/auth/WindowsLoginHelper.kt)
- **M3:** [Session invalidation](https://github.com/MetrolistGroup/Metrolist/blob/c0c2afcded560f8601e1ad361cc327ff9c52eb14/shared/src/commonMain/kotlin/com/metrolist/shared/auth/YouTubeSession.kt)
- **M4:** [InnerTube integration notes](https://github.com/MetrolistGroup/Metrolist/blob/c0c2afcded560f8601e1ad361cc327ff9c52eb14/docs/innertube.md)
- **M5:** [Metrolist license](https://github.com/MetrolistGroup/Metrolist/blob/c0c2afcded560f8601e1ad361cc327ff9c52eb14/LICENSE), [InnerTubeX license](https://github.com/MetrolistGroup/innertubex/blob/d5d711503af55c85b52081f2978f9cfaa1466077/LICENSE)
- **R1:** [RustyPipe README](https://github.com/TeamPiped/rustypipe#readme), accessed 2026-11-29; documentation-only comparison, not a pinned source audit.

# Music browse prototype review

**Branch:** `phase/music-browse-prototype`

**Base:** `e36a9f9` on the accepted research branch. The owner explicitly approved
starting a separate prototype branch without merging either branch. This is a stacked
phase; the research PR remains separate and neither branch may be auto-merged.

## Acceptance feedback follow-up

The owner reported roughly three seconds before playback and **Music response
changed** on album lookup. Corrections remain on this phase branch.

- Reproduced the album-search failure with **Frank Ocean Blonde**: a later result
  omitted subtitle metadata expected by the upstream album-search parser. Album search
  now normalizes the fields we actually need; absent artist/year/category does not
  reject an addressable album or the entire result set. Missing IDs/unknown response
  shapes still fail explicitly. A synthetic regression covers the missing subtitle.
- Browse playback now passes `includeArtwork: false` to `resolve_track`. It already has
  metadata/artwork and never used the resolved cover, but previously waited for the
  extra Music-cover request anyway. URL-paste resolution retains cover enrichment.
- Cache eviction now returns **the exact successfully deleted paths**. The frontend
  invalidates those sources only, instead of discarding all non-playing sources even
  when the cache was below its limit. Replaying an unevicted source can reuse its
  existing loopback URL without another yt-dlp invocation.
- Native response/console timings separate media resolution from cover lookup. No
  measured end-to-end speedup or instant first-play claim is made. **Cold tracks still
  wait for yt-dlp startup/extraction and a complete download** under the current
  cross-platform audio architecture. Streaming/prefetch is not implemented by this fix.
- Follow-up checks: **83 frontend tests**, **38 Rust tests** (5 network tests ignored
  by default), frontend build and lint passed. All **3 Music live-network tests passed**:
  six album queries / 11 album-detail reads, song/search continuation, and a two-page
  playlist with 100 + 100 rows. No credentials were used.
- The initial Windows rebuild was blocked by **Access is denied** while the previous
  executable was running. After the owner closed Malice, the updated release build
  **passed** (`npm run tauri build -- --no-bundle`).
  Output: `src-tauri/target/release/malice.exe`. No app process was terminated
  automatically. Real native listening timings and macOS verification remain outstanding.

## Artwork and rapid-switch acceptance fixes

The owner reported blurry covers and “superseded by a newer play request” while
switching tracks quickly.

- The large player now requests **1200 × 1200** from recognized square
  `lh3.googleusercontent.com` / `yt3.googleusercontent.com` resize URLs, keeping the
  same image identity and existing format/crop flags. Search-list thumbnails remain
  small. Unknown URLs, non-square images and query-signed URLs are not rewritten.
  Failed large requests fall back to the original image, then the existing placeholder.
- Native Music thumbnail selection uses declared pixel area, not array order. Unsafe
  image hosts remain excluded; no CSP, app palette or audio-path changes were made.
- A public Music-cover check returned an actual **1200 × 1200 JPEG** from a resize URL
  originally declared as 544 × 544. The temporary image was removed. This checks
  provider resize behavior, not every source cover's original detail or visual acceptance.
- Superseded resolver/preparation completions now return without publishing any error
  or mutating the newest snapshot—even while the newest track is still loading or has
  genuinely failed. The old regression test wrongly required an abort error; it now
  verifies that the newer snapshot stays untouched.
- Repeat-one resume/play work now uses the same request-token guard. Late media events
  from an old source are ignored while the new source is not ready. Genuine current
  resolver/media failures remain errors, rather than hiding all aborted/error states.
- Frontend build/lint and **87 frontend tests** passed. Default Rust suite:
  **39 passed, 5 ignored**. All **3 explicit Music live checks passed** (six album
  queries / 11 detail reads, song continuation and 100 + 100 playlist rows).
  The updated Windows release rebuild **passed** after the owner closed Malice.
  Output: `src-tauri/target/release/malice.exe`.
- Manual rapid-switch listening, image quality at desktop display scaling, and macOS
  verification remain outstanding. Visual design remains **in progress**.

## Execution choice

Keep Tauri/React, use a Rust Music metadata adapter, and retain the existing yt-dlp
resolver, loopback media transport, single audio element, serial EQ and independent
canvas animation loop.

| Candidate | Feature advantage | Cost / decision |
|---|---|---|
| Python `ytmusicapi` | Broad Music-specific library, playlist mutation, uploads, history, lyrics and discovery surface | Best documented Music feature reference of these options; not a raw-audio engine. Packaging/updating Python on both OSes adds another runtime. Keep as a reference/fallback candidate, not an added sidecar. |
| `ytmapi-rs` | Typed Rust Music queries/parsers; library/playlists/albums/artists/history/upload operations; browser and device OAuth implementations | Selected **0.3.4**, exact version + lockfile, MIT. Strong fit for our native boundary and no additional interpreter. Some operations are incomplete, parsing is strict, and auth compatibility still needs separate proof. |
| YouTube.js (`youtubei.js`) | Broad InnerTube client, JavaScript ecosystem, Music API and player work | MIT alternative. Running privileged account handling outside the untrusted renderer would require evaluating a sidecar/runtime or another isolation design. Not rejected for lack of features; not selected for this Rust-first slice. README reviewed, not source-audited or executed here. |
| Pear Desktop | Signed-in provider application plus extensions, with direct media-element Web Audio | Good demonstration of DSP, but a remote-page Electron extension architecture rather than our custom local renderer. No Electron migration or transplant of upstream CSP/sandbox relaxations. |
| Metrolist / InnerTubeX | Broad custom Music client, account/channel flows and streaming engine | Valuable feature/auth reference; Kotlin runtime/engine rewrite and GPL compatibility need review before adoption. No claim that equivalent Windows/macOS sign-in works in our Tauri build. |
| RustyPipe | Rust Music saved items and stream extraction | Alternate candidate, but secret-cache/report defaults and GPL obligations need work. Its documented TV OAuth limitations differ from other candidates. |

This is a fit/feature comparison, **not a measured “fastest” or “most reliable” ranking**.
No candidate has demonstrated full account parity in Malice. Primary evidence and
pinned source references are in `unofficial-music-feasibility.md`. Additional references:

- [ytmusicapi feature list](https://github.com/sigma67/ytmusicapi#features)
- [YouTube.js runtime requirements and license](https://github.com/LuanRT/YouTube.js)
- [ytmapi-rs 0.3.4](https://crates.io/crates/ytmapi-rs/0.3.4)

## Implemented slice

- Real, credential-free Music **song, album and playlist search**.
- Album track reads and playlist track reads; song search and playlist continuations.
  Load more appends occurrences; Back restores the prior search.
- Play a track or **Play loaded**: snapshot the loaded, available tracks into the
  existing controller queue. Next/previous/shuffle/repeat continue to use that queue.
- Queue occurrence selection now preserves duplicate tracks at their actual positions,
  rather than always selecting the first matching video ID.
- Provider artwork is filtered by the existing exact-host image policy. No theme
  extraction, CSP changes, generic proxy, injected provider page or alternate player.
- Loading, empty, error/retry, cancellation, unavailable rows and result-limit states.
  Browser preview says **Desktop app required**, not simulated search/account results.

This is **not account integration**: no Connect button, user identity, saved-account
library, native secret storage, cookies, OAuth client or private endpoint request.
Public browsing is the first useful vertical slice, not a replacement for the requested
Music account path. Search/history are memory-only and not written to `library.json`.
Remote mutations, personal uploads, recommendations and authentication remain future
reviewed work; no Premium/restricted-content access is promised.

## Adapter and dependency boundaries

`src-tauri/src/music.rs` uses upstream request builders, song/playlist search parsers
and the album-detail parser. Album-search and playlist-row normalization are narrow
app-owned adapters to tolerate optional metadata absent from real provider responses.
HTTP stays in our own fixed-endpoint `ureq` transport:

- Only `https://music.youtube.com/youtubei/v1/search` and `/browse`.
- No caller-supplied URL, headers, cookie input, token getter or authenticated fetch.
- No redirects; 12-second request timeout; at most one active request; 4 MiB body cap.
- Search input: 1–200 UTF-8 bytes, no controls. Collection IDs have constrained
  alphabet/prefixes. Continuation tokens are bounded to 8 KiB and URL encoded.
- Maximum 200 normalized items/page; frontend limits a loaded result set to at most
  1,000 items. **Play loaded** never claims to play an entire multi-page collection.
- Raw upstream parser/network errors are not formatted into IPC/logs, because upstream
  errors may contain complete response bodies.
- The Music client version is currently pinned to the same public WEB_REMIX version
  used by artwork lookup. Provider/schema/version changes remain a maintenance risk.
- `ytmapi-rs` still brings transitive HTTP/TLS dependencies even though this phase does
  not use its network client. No Python/Node runtime is bundled by this choice.
- The MIT notice is included in the frontend bundle under **Diagnostics → Licenses**,
  with its source in `docs/third-party-notices.md`.

Two failures found by live testing shaped the implementation:

1. A playlist page also contains a section/recommendation continuation. Taking the
   first token anywhere in the response follows the wrong resource. Cursor selection
   is scoped to the result shelf, with a synthetic regression test.
2. Upstream's richer playlist model requires channel IDs even when the provider returns
   a plain-text artist/channel name. One such row rejected a 100-track page. Our narrow
   playlist normalizer reads only fields the player needs; it does not invent missing
   channel IDs. It preserves duplicates and unavailable/deleted rows. Synthetic tests
   cover missing links, missing video IDs, unsafe artwork and display-policy rejection.

Unknown playlist/album schema remains an explicit error, not a silent empty library.
The upstream album parser omits greyed-out tracks; full unavailable-item parity and
uploaded/podcast playback are not established by this slice.

Cancel invalidates the UI request sequence; it does not immediately interrupt the
blocking native HTTP request. That request remains bounded by its timeout. A new
request can briefly report **Music request busy**; Retry is explicit and there is no
unbounded retry loop. Pagination failure retains loaded rows and retries the failed
page. Queue playback is independent of browsing/cancellation.

## Initial prototype verification

Recorded on Windows; see the commit/PR handoff for final command results.

- Frontend production build and lint passed during development.
- Frontend tests: **81 passed**.
- Default Rust run: **35 passed, 4 ignored**. The two new public-network tests were
  also run explicitly with `cargo test music::tests::live -- --ignored --nocapture --test-threads=1`:
  **2 passed**. The existing cover/bootstrap network tests were not rerun in this phase.
- Live credential-free test: **passed**, returning 20 songs, 8 albums, 20 playlists,
  an album's tracks, 19 tracks from a search-result playlist, and 20 more song-search
  results via continuation.
- Live public multi-page playlist test: **passed**, **100 + 100 tracks**. The earlier
  failure on a missing channel ID was fixed rather than removing the test.
- Rust commands require this machine's already installed Windows SDK resource compiler
  via process-local `RC`, as in earlier phases. No system-wide setting changed.
- Windows release executable build (`npm run tauri build -- --no-bundle`) passed.
  Output: `src-tauri/target/release/malice.exe`. This is a binary build, not an installer
  build or evidence that the executable has been manually exercised.
- Browser accessibility/DOM inspection at 884 × 958: greeting, Music module, player,
  EQ/visualizer and Diagnostics present; no document horizontal overflow. Screenshot
  capture was unavailable because the embedded browser tab was not visibly rendered.
- Browser inspection is **not Tauri playback evidence**. No real audio, seek, EQ,
  installed application, account, or macOS hands-on check is claimed here.
- Visual design remains **in progress**.

## Manual acceptance

On Windows **and** macOS:

- [ ] Launch the native build and verify public song/album/playlist search.
- [ ] Open an album and a multi-page playlist; Load more; Back; retry after disconnecting
      the network; cancel a slow request without stale data replacing a newer result.
- [ ] Play a result; play loaded collection tracks; next/previous/shuffle/repeat; select
      a repeated track occurrence and confirm queue position.
- [ ] Verify actual audio, seek, volume, EQ and live analyser; browse while audio plays.
- [ ] Check keyboard access, missing images, long titles and compact desktop sizes.
- [ ] Confirm no account credential prompts/files, fake connection state or remote writes.

After review, the next account milestone is choosing/proving a usable authenticated
flow and OS-backed session lifecycle. Do not expose a cookie-paste UI or claim that
these public-network results prove private-library or subscription playback.

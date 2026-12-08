# LLM bug log

Every entry is a defect that was generated, accepted or nearly accepted, how it surfaced,
and what now prevents it. This is evidence for the "review and debug LLM output" part of
the grade, not a highlight reel.

Format: **context → what the code did → how it was found → fix → regression test.**

---

## 1. URL validation assumed the parser would reject flag-shaped input

**Context:** `sidecar.rs::validate_url`, first draft.

**What the code did:** rejected anything the `url` crate refused to parse. I wrote a test
asserting that `https://www.youtube.com/watch?v=x --exec=touch /tmp/owned` would be
rejected. It was not: `Url::parse` percent-encodes the spaces and returns `Ok`.

**How it was found:** the test failed on first run. The *code* was still safe — the value
is passed as a single argv entry after `--`, so nothing could reinterpret it as a flag —
but the stated intent ("this cannot be a flag") was not enforced anywhere.

**Fix:** explicit rejection of whitespace and control characters before parsing, so the
invariant is enforced by the code and not by a comment.

**Regression test:** `sidecar::tests::flag_shaped_input_is_not_accepted_as_a_url`.

**Why it matters:** this is the difference between "it happens to be safe" and "it is
safe for a reason someone can check."

---

## 2. Binary lookup trusted `PATH` (worked in dev, failed in the real app)

**Context:** `lib.rs::yt_dlp_path`, first draft.

**What the code did:** checked next to the executable, then fell back to
`PathBuf::from("yt-dlp")`. In `tauri dev` this works, because the app inherits the
developer's shell environment.

**How it was found:** the first bundled launch showed
`could not run yt-dlp: No such file or directory (os error 2)`. A GUI app launched from
Finder gets a minimal `PATH` (`/usr/bin:/bin:/usr/sbin:/sbin`) and does not see
`/usr/local/bin`, so the fallback silently resolves to nothing.

**Fix:** the toolchain is now installed and verified by the app (`bootstrap.rs`), with
explicit search of known locations and an expanded `PATH` as a last resort.

**Regression test:** `bootstrap::tests::installs_and_verifies_a_runnable_binary`
(`--ignored`, network) proves a clean directory ends up with a runnable binary.

**Why it matters:** the bug only exists in the deployment shape, not the development
shape. This is why Day 1 requires a built bundle, not `tauri dev`.

---

## 3. Preferring any `yt-dlp` on `PATH` was a code-execution vector

**Context:** my own follow-up to #2. The first fixed version used a system binary when
one existed.

**What the code did:** ran whatever `yt-dlp` it found first, including a user-writable
directory on `PATH`, without verifying anything.

**How it was found:** security review of my own change, not a test failure. Any process
that can write to a `PATH` entry — a malicious installer, a wrongly-permissioned
`~/.local/bin` — gets code execution inside the app with the user's privileges.

**Fix:** the managed, checksum-pinned copy is always preferred; `PATH` is only consulted
after a failed bootstrap. Update path keeps the old binary as `.bak` and probes the
candidate before promotion.

**Regression test:** checksum mismatch must delete the download
(`bootstrap::tests::checksums_are_rejected_on_mismatch`).

**Why it matters:** the fix for #2 introduced a worse problem than the one it solved.
Reviewing my own patch found it; the compiler and the demo would not have.

---

## 4. Bootstrap was untestable because it depended on `AppHandle`

**Context:** first version of `bootstrap.rs`.

**What the code did:** took a `tauri::AppHandle` to resolve the app data directory and to
emit progress. Correct, but impossible to exercise without a running webview.

**How it was found:** attempting to verify the download path headlessly produced no
output at all, and the only way to test it was through the GUI.

**Fix:** `ensure(data_dir, force, report)` takes a directory and a callback. Tauri is now
the caller, not a dependency. The download path is covered by a real (ignored) test.

**Regression test:** the `--ignored` install test above.

**Why it matters:** the security-critical code became testable *because* it stopped
depending on the framework. Testability and reviewability were the same change.

---

## 5. Frontend install depended on an event subscription succeeding

**Context:** `App.tsx`, launch effect.

**What the code did:** `unlisten = await onToolchainStatus(handle)` before calling
`ensureToolchain()`, with no `try` around the first call.

**How it was found:** reading my own code while writing the failure modes down. If event
registration throws (capability mistake, CSP mistake), the promise rejects inside a
`void async` IIFE, the error is swallowed, and the install never runs — with a spinner
that never resolves.

**Fix:** subscription is best-effort inside its own `try`; the returned status is
authoritative.

**Regression test:** manual — disable the event capability and confirm the install still
completes.

**Why it matters:** unhandled rejections in `void (async () => …)()` are invisible in
production. Two independent mechanisms now carry the same information.

---

## 6. Parsed yt-dlp output by position — `after_move` prints last

**Context:** `sidecar.rs::resolve_audio`.

**What the code did:** assumed a fixed field order and read
`lines[n-4] → path`, `lines[n-3] → title`, and so on.

**How it was found:** running the exact production argv by hand. The real order is
`title, duration, id, filepath` — the `after_move` stage is evaluated after the metadata
prints, so the file path is always the *last* line. My parse would have taken the title
as the path and failed with "resolved file missing".

**Fix:** each field is printed with a `MALICE_*=` tag and parsed by prefix, so field
order cannot matter. A missing path or `NA` is an explicit error rather than a guess.

**Regression test:** `sidecar::tests::print_output_is_parsed_regardless_of_field_order`,
`sidecar::tests::missing_path_is_an_error_not_a_guess`.

**Why it matters:** this path had never executed in the app, because resolution failed
earlier for an unrelated reason. A single hand-run of the real command found it in
30 seconds; the UI would never have surfaced it as clearly.

---

## 7. Trusted `HTMLMediaElement.duration`, and assumed yt-dlp wrote a normal M4A

**Context:** a 3:11 track displayed as 6:22 — exactly double.

**What the code did:** `loadedmetadata` copied `audio.duration` into the UI and treated it
as the truth, overriding the duration the resolver already knew.

**How it was found:** the user reported 6:22 for a 3:11 song. The cached file measured
191.4 s with both `ffprobe` and `afinfo`, and the loopback responses had a single correct
`Content-Length` with no chunking — so neither the bytes nor the transport were at fault.
Dumping the MP4 box layout showed the cause: yt-dlp had saved YouTube's DASH audio as a
**fragmented MP4** (`moov` + `sidx` + 19 `moof`/`mdat` pairs). WebKit's incremental fMP4
path miscomputes duration for that layout; the complete file parses correctly.

**Fix:** two independent layers.

1. The element is fed a complete `Blob` instead of a byte stream, so it never needs the
   incremental fMP4 path (cached tracks are already fully downloaded, so this costs
   nothing; files over 64 MB stay on HTTP to bound memory).
2. Metadata duration wins whenever the element disagrees by more than 5%, and the
   mismatch is logged and shown in the UI. The display cannot be wrong even if the
   engine's parse is.

**Regression test:** none automated yet — this needs an engine-level test harness
(WebDriver). Recorded as a gap in `security-tests.md`; the manual step is the duration
check in the Day 1 matrix.

**Why it matters:** the file, the server, and the client were each individually correct.
The bug lived in the *combination* — which is exactly the class of defect that only a
real playback test catches.

---

## 8. A literal ESLint boundary banned the only sanctioned native seam

**Context:** Step 4, `eslint.config.js`, first draft.

**What the code did:** applied `no-restricted-imports` for `@tauri-apps/*` to all of
`src/core/**`. That is the rule as written in the task, but `src/core/platform` exists
precisely to import `invoke()` and the Tauri path API.

**How it was found:** applying the rule literally to the existing tree flags
`src/core/platform/toolchain.ts`, plus the new `media.ts`, `cache.ts`, and
`libraryStorage.ts`. A rule that fails the documented boundary is not enforcing the
boundary; it is banning it.

**Fix:** two configs. React is banned in all of `core/**`; `@tauri-apps/*` is banned in
`core/**` except `core/platform/**`. The single exception is recorded in
`docs/architecture.md` and in the spec, rather than left implicit in the config.

**Regression test:** a temporary `src/core/library/__probe.ts` importing both `react` and
`@tauri-apps/api/core` produces two errors and exits 1; `npm run lint` passes after it is
removed. Recorded as S17 in `security-tests.md`.

**Why it matters:** a lint rule that fails correct code gets disabled or ignored, and the
next real violation gets ignored with it.

---

## 9. Cache eviction could delete the file currently playing

**Context:** Step 3, wiring `keepPaths` to the player.

**What the code did:** the obvious `keepPaths` source was `track.filePath`, which is
`null` for every YouTube track. The resolved cache path existed only inside Rust and was
never returned to the frontend, so the LRU saw the currently playing file as an ordinary
old entry. Serving a Range request does not update mtime, so it would also look like the
oldest entry.

**How it was found:** tracing a YouTube track through resolve → play → `cache_evict`
while writing the Step 3 spec. The requirement says eviction needs Step 2's notion of
"currently playing", and `track.filePath` cannot express that for a cached YouTube track.

**Fix:** `resolve_track` now returns the canonical cache path. `core/platform/media.ts`
records it per track id, and `keepPathsForTrack()` returns the local path and/or the cache
path. `media_cache::evict` skips `keepPaths`; `MediaServer::forget_paths` removes ids for
files it did delete. After eviction, unprotected resolved URLs are dropped so a deleted
file is not handed to the element again.

**Regression test:** `media_cache::tests::protected_paths_survive_even_when_the_cap_is_exceeded`,
`media_server::tests::forget_paths_makes_an_existing_url_404`, and
`src/core/platform/media.test.ts` (one resolve reused, path protected, dropped after
eviction).

**Why it matters:** "currently playing" is not the same as `track.filePath`; the cache path
is an implementation detail that had to cross the boundary deliberately.

---

## 10. Awaiting the resolver before `engine.resume()` loses the user gesture

**Context:** `PlayerController.playTrack`, first sketch.

**What the code did:** followed the old `App.tsx` shape — `await resolveSource()`, prepare
the Blob, then `await engine.resume()` and `element.play()`. A YouTube resolve takes 1–2
seconds, so the click's transient activation is gone by the time the context is resumed.

**How it was found:** reviewing the click handler → async gap against the audio-engine
contract ("`AudioContext.resume()` happens inside a real user gesture"). The Day 1 code
happened to work, but moving the logic into a class made the ordering easy to lose.

**Fix:** call `engine.resume()` synchronously at the top of `playTrack`, before the first
`await`, and await the same promise after preparation. A no-op catch is attached so an
early resolver error does not leave an unhandled rejection.

**Regression test:** `PlayerController.test.ts` — "starts engine.resume before the
resolver can await" asserts the resolver observes `resumed === true`.

**Why it matters:** this is a timing contract that the type system cannot express and the
old component shape did not document.

---

## 11. `fs::write` would truncate the library in place

**Context:** `library_fs.rs`, first design.

**What the code did:** the obvious implementation is `fs::write(path, json)`. It opens the
target with truncate, so a crash or `ENOSPC` after truncation leaves a zero-length or
partial `library.json` — exactly the failure the spec forbids.

**How it was found:** writing the crash requirement into the spec, then asking what test
distinguishes the two implementations. A test that fails *before* the write starts would
pass for `fs::write` too. The test has to fail **inside** the write.

**Fix:** `atomic_write_with` creates/truncates `<file>.tmp`, writes, calls `sync_all`,
renames over the target, and fsyncs the parent on Unix. Any error removes the temp file.
The target path is only ever produced by the rename.

**Regression test:** `library_fs::tests::a_failed_write_never_truncates_the_previous_target`
injects a writer that writes 18 bytes and then returns an error; the old bytes survive and
no `.tmp` remains. `atomic_write_leaves_a_complete_file_and_no_temp` covers the success
path.

**Why it matters:** atomicity is a property of the syscall sequence, not of a function
name; the test has to be able to fail mid-write.

---

## 12. The concurrency token did not bound Blob memory

**Context:** `PlayerController.playTrack`, first concurrency sketch.

**What the code did:** gave every call a sequence token, resolved both, then checked the
token before attaching. That prevents stale *playback*, but two quick clicks could still
both `fetch` and both call `URL.createObjectURL`; the second assignment overwrote
`objectUrl` and leaked the first blob.

**How it was found:** reviewing the "never hold more than one Blob at a time" requirement
against the token sketch. A token answers "who may play?", not "how many blobs exist?".

**Fix:** each preparation gets an `AbortController`; starting a newer `playTrack` aborts
the previous fetch. A stale result revokes its own object URL. `attachSource` revokes the
previous object URL only after assigning and loading the new `src`, so it cannot abort the
load that is still current.

**Regression test:** the concurrent `playTrack` test asserts exactly one `play()` call and
exactly one `createObjectURL` call; the dispose test asserts the active URL is revoked;
`media.test.ts` covers the one-resolve cache path.

**Why it matters:** cancellation, playback ordering, and memory lifetime are three
separate obligations; a single sequence token only covers the middle one.

---

## 13. Pausing during preparation did not cancel eventual playback

**Context:** Priority 1 edge-case review before exposing the product player controls.

**What the code did:** `pause()` changed state but left the resolver/preparation token
valid. A delayed resolve could still attach and play. Resuming a cancelled replacement
also risked playing the old element source under the new track's title.

**Fix:** pause invalidates pending playback and aborts preparation; the controller tracks
whether the current source is ready and re-resolves when necessary. A pending `play()`
also checks its token after waiting for the audio context.

**Regression tests:** cancellation during loading and pause during context resume in
`PlayerController.test.ts`.

## 14. End-of-queue navigation marked ended without stopping audio

**Context:** Priority 1 next/repeat control review.

**What the code did:** `next()` at the end of a multi-track queue changed the snapshot
but did not pause the element; a single-track queue always returned itself.

**Fix:** end-of-queue navigation pauses/cancels playback; a one-track queue only wraps
for repeat-all. Repeat-one's natural-ended handler still replays the track.

**Regression tests:** end-of-queue stopping and repeat-all wrap tests.

## 15. Audio-context failure leaked a prepared Blob URL

**Context:** Priority 1 failure-path review.

**What the code did:** when preparation succeeded but context resume failed, the current
request returned without revoking its unattached object URL.

**Fix:** revoke the prepared URL before reporting the context error.

**Regression test:** `revokes a prepared audio blob when the context cannot resume`.

## 16. UI tests were initially excluded by the test-file glob

**Context:** adding static-render TSX tests for the concept-aligned smoke-test shell.

**What the code did:** the existing Vitest include pattern matched only `.test.ts`,
so a successful test command silently skipped the new `.test.tsx` file.

**Fix:** include both extensions and verify that five files run, including the UI tests.
These rendering tests do not claim browser interactions or native playback coverage.

## 17. Extending raw tagged output would make metadata ambiguous

**Context:** adding artist, album, and artwork to the resolver.

**Review finding:** the earlier parser printed raw strings between newline-delimited
tags. Adding more untrusted fields this way leaves newline/tag-shaped content ambiguous.
Filesystem containment would still apply, but field parsing should not depend on text
never containing a delimiter.

**Fix:** print one selected-key JSON record at `after_move`; JSON-escape all strings,
reject oversized/multiple records, and keep cache containment unchanged. This also
avoids emitting the full yt-dlp infodict with its signed media URLs.

**Regression tests:** escaped newlines/quotes/Windows paths, malformed and oversized
records, required path/id, and key-order-independent parsing in `sidecar::tests`.

## 18. Video thumbnail was mistaken for Music cover art

**Context:** the artist/album/artwork follow-up.

**What happened:** the extractor's `thumbnail` is a valid image but can contain a
square album cover embedded in a wide video frame. The user showed baked-in bars
and the clean square Music artwork side by side; the portrait UI frame added more padding.

**Fix:** best-effort Music metadata lookup for the same video id, largest safe square
cover selection, and a square image frame. Keep the thumbnail only as fallback;
do not pretend a center crop is authentic cover retrieval. Bound and cache requests.

**Regression tests:** largest square over wide thumbnail; reject mismatched video ids,
unsafe URLs, missing dimensions, and oversized images. The explicit live Rust test
verifies the Music image service is reachable independently of yt-dlp audio resolution.

## 19. Material utilities worked in Vite but failed in the test runner

**Context:** actual Material 3 artwork extraction, not a hand-picked “adaptive” color.

**Failure:** MCU 0.4 ships an extensionless internal import in `color_spec_2025.js`.
The production Vite build passed, but Vitest's externalized Node import failed before
four suites could run.

**Fix:** inline only this dependency through Vitest/Vite, matching production module
resolution. Do not patch installed package files or suppress the affected suites.

**Regression evidence:** all palette, UI, and hook suites run; source-color tone and
primary/on-primary contrast assertions exercise the real Material implementation.

## 20. Paused spectrum retained a stale peak and dotted minimum-height bars

**Context:** quiet desktop refactor requested by the owner.

**Failure:** the renderer had no playback-state input and always drew a minimum-height
bar for every bin, leaving a dashed-looking line. The probe's last peak remained visible
after pause.

**Fix:** pass playing state and accent at state changes, draw one continuous resting
baseline without reading paused audio, and show a zero reading when not playing.
Keep the actual animation loop outside React.

**Regression test:** paused renderer makes one continuous `fillRect`, never samples
the analyser, uses the supplied accent, and tears down its animation loop.

## 21. “Add OAuth” would not authenticate the existing player

**Context:** researching the next account-integration phase before implementation.

**Design error avoided:** treating Google sign-in, Music library access, and yt-dlp
playback authorization as one feature. The official API exposes a narrower account
data surface; the unofficial library's documented auth flow is different, and yt-dlp
explicitly documents that YouTube OAuth login no longer works.

**How found:** reviewed the official OAuth/Data API/player policies and the current
ytmusicapi/yt-dlp maintainer documentation, rather than assuming an access token could
be forwarded to the sidecar.

**Response:** documented a capability matrix, policy/playback blocker, native-secret
storage/state proposal, and owner decision gate in `youtube-account-research.md`.
No credentials were collected and no authentication code was added.

**Verification:** source-based research only. No authenticated or credential-store test
is claimed; actual token handling and both-platform acceptance remain future work.

## 22. Official API limitations are not an unofficial feasibility verdict

**Context:** the owner chose further unofficial Music research and pointed to existing
GitHub clients rather than accepting reduced official playlist functionality.

**Correction:** inspected pinned Pear, Youtui/ytmapi-rs and Metrolist source. Pear
attaches Web Audio to the provider page's media element; Youtui implements Rust Music
library queries independently of its media downloaders. These are concrete technical
precedents, despite the lack of an official full-feature Music API.

**Response:** documented the custom-client versus remote-page-extension architectures,
selected the Rust adapter/current-player combination as the leading investigation,
and separated usable onboarding from library and playback verification. Recorded
license, browser isolation, error-redaction and session-storage concerns rather than
copying upstream security defaults.

**Verification:** source inspection only, with pinned citations in
`unofficial-music-feasibility.md`. No upstream app was executed, no secrets were
collected, and no authenticated functionality or native acceptance is claimed.

## 23. Real Music pages broke optimistic parser assumptions

**Context:** implementing the approved public-browse vertical slice before handling
account credentials.

**Failures found:** global continuation-token discovery followed a playlist's unrelated
section cursor. After fixing that, a large public playlist still failed because the
upstream rich model required an artist/channel browse ID absent from one row.

**Response:** scope cursors to result shelves. Normalize playlist rows using only the
fields Malice needs, without inventing IDs or dropping duplicate/unavailable entries.
Preserve queue occurrence indices rather than searching only by video ID.

**Verification:** synthetic boundary/normalization tests, frontend sequence/retry tests,
duplicate queue regression and live public search/album/playlist checks, including a
100 + 100-track playlist. No authenticated, real-audio or macOS evidence is implied.

## 24. Album search and cache invalidation failed real acceptance

**Context:** the owner reported album lookup errors and roughly three-second playback
startup after trying the native prototype.

**How found:** expanded live coverage beyond the original album. “Frank Ocean Blonde”
reproduced a whole-page parse failure from a result missing subtitle metadata. A trace
through playback also found unused cover enrichment on the critical path and cache
maintenance invalidating URLs for files it had not actually evicted.

**Response:** normalize optional album-search fields; keep addressability validation.
Skip cover enrichment for browse playback, preserve still-cached loopback sources and
report exact native deletions. Add media/cover phase timings without exposing raw
provider responses. Do not claim the complete-download architecture now streams.

**Verification:** regression tests plus public live tests covering six album queries,
11 album opens and existing search/playlist pagination. No measured real-audio startup
improvement or macOS acceptance is claimed; cold downloads remain a known delay.

## 25. A concurrency test codified the wrong visible behavior

**Context:** the owner reported blurry covers and a superseded-request warning during
rapid track switching.

**Failure:** stale requests could write an aborted error while the latest request was
loading; an existing test actually required that warning. Repeat-one's separate resume
path also lacked a current-request guard. Meanwhile the player enlarged list-sized
artwork and native code assumed the last thumbnail was the largest.

**Response:** stale completion paths now return silently, and repeat work checks its
request token before playing or reporting errors. Tests assert that old success/failure
cannot replace a newer loading/error snapshot. Artwork is ranked by declared dimensions;
only the large player's recognized square Google resize URLs request 1200-pixel covers,
with original-image fallback and unchanged host restrictions.

**Verification:** frontend/Rust regression tests and a public provider image decoded at
1200 × 1200. No measured visual acceptance, native rapid-switch listening or macOS
result is implied by those checks.

## 26. The first Phase 4 merge turned cover-art theming on for everyone

**Context:** PR #11 (`phase/4-setup-settings`), merged into `main` before review.

**What the code did:** `App.tsx` ran three separate effects that all wrote `--accent` on
`document.documentElement`: the setup choice, a Material 3 extraction, and an always-on
"comprehensive artwork theme". The last one ran whatever the listener picked, so the
Malice Default and Custom choices were overwritten by the cover a moment later. It also
set light/dark text colors from the accent's luminance, which turned body text near-black
on bright covers. AGENTS.md says artwork must never replace the app colors automatically.
The PR also added an unused 685-line `Settings.tsx` and eight summary documents at the root.

**How it was found:** reading the diff against the phase 3 tag before building Phase 4.

**Fix:** reverted the frontend to phase 3 and rebuilt Phase 4. One hook,
`useAppPalette`, owns the accent: coral, the listener's color (`customPalette`, text color
chosen by WCAG contrast), or the cover's palette only when **Cover Art Inspired** is chosen
(white while nothing plays or while the new cover is being read). The palette reaches the
UI only through `AppShell`'s CSS variables, as before.

**Regression test:** `tokens.test.ts` (custom accents keep ≥ 4.5:1 text contrast and dark
picks are lifted); `settings.test.ts` (the scheme defaults to `default`).

## 27. Input checks threw instead of rejecting

**Context:** `core/platform/accountActions.ts`.

**What the code did:** `rateSong`, `editPlaylist` and `deletePlaylist` were arrow functions
that validated IDs while building the `invoke` arguments, so a bad ID threw synchronously.
Callers use `.then(…, onError)`, which never sees a synchronous throw: the heart would
have stayed flipped with no "could not update" message.

**How it was found:** `accountActions.test.ts › refuses bad IDs before calling Rust` failed
on first run.

**Fix:** every action is an `async` function, so validation failures are rejections.

**Regression test:** the same test.

## 28. Hover colors were hard-coded coral

**Context:** `App.css`, accent buttons and the video progress shimmer.

**What the code did:** `.button-accent:hover` and three other rules used `#ff7a64` /
`#ff664d` literally. With a custom or cover-art accent, buttons flashed coral on hover.

**How it was found:** grepping for literal accent colors after adding color schemes.

**Fix:** hover uses `var(--accent)` with `filter: brightness(1.1)`; tints use
`color-mix()` with `var(--accent)`; `--accent-row` is derived from the accent on the shell.

**Regression test:** none automated (visual); checked in browser preview screenshots with
coral, teal and white accents.

## 29. Two requests for one song shared a cache file

**Context:** `lib.rs::stream_track`, `video_stream`, `resolve_track` (all phases up to 4).

**What the code did:** nothing stopped two lookups for the same video running at once (a
quick skip back, a retry, the music-video audio swap). Each called `stream::start`, which
truncates and re-sizes `<id>.m4a` — the file the first stream was still serving — and a
failing stream deleted the file the other was using. Two full-download fallbacks raced on
yt-dlp's `.part` file.

**How it was found:** the owner's macOS run: `yt-dlp failed: ERROR: Unable to rename file:
… Txn5-dKLFHg.m4a.part -> … .m4a`, plus stalls, black videos and drifting lyrics.

**Fix:** `keylock.rs`: one job per `audio:<id>` / `video:<id>`. A second request waits, then
reuses the cache file or live stream the first produced. The frontend also shares one
in-flight request per track (`media.ts::pending`).

**Regression test:** `keylock::tests::the_same_key_waits_and_other_keys_do_not`.

## 30. The fallback resolver waited for the fast one to give up

**Context:** `stream_track` / `video_stream`.

**What the code did:** yt-dlp's lookup started in parallel, but its answer was only read
after the fast resolver returned or hit its 6 s timeout. Where the fast path fails (WKWebView
on macOS appears to be one), every song paid that wait.

**Fix:** both answer into one channel; the first usable answer wins (video: the first HD
one, or the best within 4 s of the first answer).

**Regression test:** none automated (needs both resolvers); timings print as
`[stream] <id> via fast|stream, playable after …ms`.

## 31. Lyrics stepped on macOS

**Context:** `PlayerController.currentTime`.

**What the code did:** returned `audio.currentTime` directly. WebKit refreshes it only every
~100 ms (WebKit bug 307515), so word fills, the lyric scroll and the music video advanced in
steps.

**Fix:** between refreshes the clock runs forward from the last reported value (at the
playback rate, at most 250 ms ahead) and never steps back by less than 300 ms.

**Regression test:** existing player tests; visual check on macOS still required.

## 32. On macOS googlevideo refused every range request

**Context:** `stream.rs` progressive download, owner's macOS run after round 2.

**What the code did:** both resolvers' URLs were refused: the fast path's after the first
1 MiB (`stream rejected after first chunk: stream HTTP 403`), yt-dlp's on the first request.
Every song then waited for the full yt-dlp download before playing.

**How it was found:** the owner's `dev` log, three lines per song, every song.

**Fix:** `stream::start_piped`: when our own requests are refused, yt-dlp downloads the
exact format it just looked up (`format_id`, known size) to stdout and the bytes fill the
cache file as it plays, so playback starts after the first chunk. Size is checked; a short
or failed pipe never stays as a cache hit. Refusals now log the URL's IP family, whether it
carries a `pot` token, and the client (no secrets), to find why the direct path is refused.

**Regression test:** `stream::tests::piped_download_plays_while_it_fills_and_checks_its_size`.

## 33. The direct download used the wrong IP family

**Context:** `stream.rs`, after #32's logging.

**What the code did:** googlevideo URLs are signed for the address that requested them
(`ip=`). On the owner's Mac both resolvers ran over IPv6 (`(ipv6, pot yes, client IOS)` and
`(ipv6, pot no, client TVHTML5)`), but ureq connects to the first address the system resolver
returns, which can be IPv4. The server saw a different address and answered 403, and the pipe
fallback then took ~21 s because yt-dlp extracted the song a second time.

**Fix:** the download agent resolves googlevideo hosts to the URL's own family
(`SameFamily`, all addresses if none match). The audio lookup saves yt-dlp's info file
(app-private, swept after an hour) and the pipe loads it with `--load-info-json`, so a
fallback starts downloading at once. `--print` implies simulate, which skips writing that
file, so the lookup adds `--no-simulate` with `--skip-download`.

**Regression test:** `stream::tests::connects_over_the_family_the_url_is_signed_for`.

## 34. Fast-path URLs were fetched with the wrong client's user agent

**Context:** `src/resolver/resolver.ts` (hidden fast-path webview).

**What the code did:** whichever InnerTube client produced the stream URL (IOS first in
`CLIENTS`), the answer carried `navigator.userAgent`, the webview's own UA. googlevideo checks
that a URL is fetched by the client it was issued to: the owner's macOS log showed
`stream rejected after first chunk: stream HTTP 403 (ipv4, pot yes, client IOS)`.

**Fix:** `userAgentFor(client)`: the client's own UA from youtubei.js `Constants.CLIENTS`
for app/TV clients; the webview UA only for web clients.

**Regression test:** none automated (needs live URLs); the 403 log line names the client.

## 35. yt-dlp picked the TV client on macOS, whose URLs refuse direct downloads

**Context:** `sidecar.rs::stream_lookup`, after #32–#34 did not stop the 403s.

**What the code did:** left the player client to yt-dlp. With a JavaScript runtime installed
(the owner's Mac), yt-dlp's default is the TV client: its lookups solve a JS challenge
(slower) and its URLs answered our range requests with 403 (`client TVHTML5`). Without a
runtime (the Linux container) yt-dlp picks visionOS, whose URLs work.

**How it was found:** reproduced in the container: forced clients compared for lookup time
and direct range downloads (visionOS: ~2 s lookup, 206 on both ranges; with Malice's own
`stream_info` + `stream::start`, playable after 3.4 s).

**Fix:** lookups ask for `player_client=visionos` first and fall back to yt-dlp's default.
#33 (IP family) and #34 (client UA) are kept as correct but were not the cause.

**Regression test:** `stream::tests::live_lookup_then_direct_stream` (ignored; needs yt-dlp
at `MALICE_YTDLP` and network).

## 36. The fast path stamped a web PO token onto app-client URLs

**Context:** `src/resolver/resolver.ts`.

**What the code did:** minted one BotGuard (web) PO token per video and set it on the player
for every client, so iOS URLs carried `pot`. On macOS they answered 403 after the first MiB
(`pot yes, client IOS`). In the container, iOS and visionOS URLs *without* `pot` streamed
fully (youtubei.js in Node, curl ranges: 206/206).

**Fix:** app clients get no web token; it is minted lazily, only when a web client is tried.
visionOS is tried first (plain URLs, no JS challenge). Every song no longer pays for a mint.

**Regression test:** none automated (needs BotGuard in a webview); the 403 log names client and `pot`.

## 37. Grey covers got a vivid blue accent

The Cover Art Inspired accent forced chroma to at least 52. Material's Score ranks by hue
share and chroma, so on a mostly grey or brown cover the winner could be the faint cool
cast in JPEG shadows; inflating it produced a saturated blue or purple. The source color now
has to have chroma ≥ 18, cover ≥ 4% of the pixels and sit between tone 18 and 92, and its
chroma is lifted by at most 1.6× (capped at 52) rather than forced. Tests cover a grey cover
with blue-cast shadows and a blue speck (stays silver) and a muted brown cover (stays brown).

## 38. Some songs showed twice their length and played on past the end

Seen on macOS: an 5:56 song showed 11:53. HE-AAC (itag 139, `mp4a.40.5`) signals its SBR
layer implicitly, and WebKit then reports double the duration. Both lookups now prefer
AAC-LC (`mp4a.40.2`) and skip HE-AAC when anything else exists. Stream lookups also return
the source's own length (`durationSec`); the player uses it when the track's metadata has
none, so a wrong element duration can't stretch the scrubber or keep the end watchdog from
advancing.

## 39. Queue prefetch in video mode warms the music video, not the album track

With video mode on, the next song plays from its music video (picture plus that
recording's audio), so the 4 s prefetch now looks up the next song's video, starts its
stream and warms the video's audio; a song without a video gets its own audio as before.
Lookups and started streams are shared module caches in `useMusicVideo` (streams reused for
10 min). When a warmed song starts, App goes straight to the video's audio instead of
starting the album track and swapping after the first frame; if the video then fails the
existing swap effect falls back to the track's own audio.

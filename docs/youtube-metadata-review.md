# YouTube metadata follow-up

Branch: `phase/youtube-track-metadata`

This branch builds on `phase/priority-1-smoke-baseline`, which is not yet merged.
Keep it separate; target its PR at `main` after the baseline is accepted/merged.
Do not merge either branch automatically.

## Behavior

- yt-dlp now emits selected metadata as JSON at `after_move`, avoiding raw
  newline-delimited title/artist values and omitting signed media URLs.
- Music track title and artist are preferred; creator/uploader are best-effort
  artist fallbacks when music fields are absent.
- Artist, album, and thumbnail reach `Track.artist`, `Track.album`, and `Track.artUrl`.
  Album is retained but intentionally not displayed. The library schema already
  supports all three; no migration is needed. App-wide persistence is still deferred.
- Now Playing prefers square cover art from a best-effort YouTube Music metadata
  request for the exact video id, then falls back to the extractor's video thumbnail.
  Failed/missing/unsafe images fall back to the original design. Missing albums remain null.
- Only four exact HTTPS image hosts are allowed, checked in Rust and TypeScript
  and permitted by both CSPs. Image requests send no referrer.
- Local-file metadata extraction and YouTube Music sign-in are not part of this change.

## Evidence

- `npm test`: 43 tests across 7 files pass, including actual DOM image-error fallback
  and retry after changing artwork, IPC mapping, CSP alignment, and album storage.
- `npm run build` and `npm run lint`: pass.
- Windows Rust tests: 30 passed, 2 ignored network tests, using the previously
  documented process-local SDK `RC` override.
- The cover-metadata network test was run explicitly and passes with the actual Rust
  HTTP client. The bootstrap-install network test was not rerun.
- Live metadata-only extraction for `https://music.youtube.com/watch?v=noiy7ajORtA`
  returns title **What You Know**, artist **Two Door Cinema Club**, album
  **Tourist History**, duration **191**, and an `i.ytimg.com` WebP thumbnail.
- A live `after_move` check against the same already-cached track, with overwrites
  disabled, also returned the correct Windows filepath and all metadata in one JSON
  record. No simulated filepath was used for that check.
- A second live check on the default Rick Astley video returns its uploader and
  thumbnail but no album: the missing-album fallback is intentional.
- Windows release build and MSI/NSIS installer builds pass with the same process-local
  SDK `RC` override. Updated executable: `src-tauri/target/release/malice.exe`;
  updated installer: `src-tauri/target/release/bundle/nsis/Malice_0.1.0_x64-setup.exe`.
- The user's Windows screenshot confirms thumbnail display but exposed the wrong
  artwork source. Corrected square-cover display still needs native verification on
  Windows and macOS. The corrected Windows release executable and both installer
  formats have rebuilt successfully.

## Square-cover correction

The extractor's high-resolution image is often a 16:9 video thumbnail containing
an album cover plus baked-in bars. Cropping that thumbnail is not reliable cover
retrieval. `artwork.rs` now asks the fixed YouTube Music player metadata endpoint
for the exact resolved video id and selects the largest square entry in known
thumbnail fields. The live test returns a 1400×1400 `yt3.googleusercontent.com`
cover for **What You Know**.

This endpoint is unofficial and may change. Requests contain no credentials or API
keys, use a 3-second timeout, disallow redirects, and cap responses at 1 MiB.
A 128-entry process-local cache retains successful lookups for an hour and misses
for a minute. Errors or absent square art retain the existing video thumbnail.
The image frame is now square rather than portrait and still uses `object-fit: contain`.

## Manual acceptance

On both Windows and macOS, resolve the example above in the new build:

1. Verify **Two Door Cinema Club** appears below the title.
2. Verify the square Music cover replaces the placeholder without video-thumbnail
   bars or cropping. If the metadata service fails, a video thumbnail is an intentional fallback.
3. Inspect the player snapshot in the debugger to confirm `track.album` is
   **Tourist History**, although no album label is rendered.
4. Switch tracks and verify the artist/artwork change with the selected track.
5. Block the image request and verify the placeholder returns without interrupting audio.
6. Verify no production CSP violation blocks permitted thumbnails.

The user's “working” report and screenshot establish playback/analyser activity in the
earlier Windows baseline, not completion of every native check or macOS verification.

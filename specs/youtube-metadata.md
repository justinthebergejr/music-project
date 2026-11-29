# YouTube track metadata

Branch: `phase/youtube-track-metadata` (depends on the unmerged smoke-test baseline).

- Capture a bounded, tagged JSON record from yt-dlp's `after_move` stage, including
  `filepath`, `title`, `track`, `artist`, `artists`, `creator`, `uploader`, `album`,
  `duration`, `id`, and `thumbnail`. JSON escaping prevents titles/newlines from
  impersonating output fields. Do not dump signed media URLs or the entire infodict.
- Keep existing argv-only invocation, URL allowlist, cache containment, and media
  extension validation. A missing path or malformed metadata is an explicit error.
- Prefer `track` over video `title`; prefer `artist`, then joined `artists`, then
  `creator`, then `uploader` as a best-effort artist label. Do not guess from titles.
- Retain album in `Track.album`, even though Now Playing does not display it.
  Missing/blank/`NA` metadata becomes null rather than fabricated album/artist data.
- Prefer Music cover art as described below, with extractor thumbnails as a fallback,
  not a guarantee of an album cover. Accept only credential-free HTTPS URLs on the exact
  hosts `i.ytimg.com`, `img.youtube.com`, `lh3.googleusercontent.com`, and
  `yt3.googleusercontent.com`, with standard port and no
  whitespace/control characters. Limit URL length to 4096 characters.
- Propagate artist, album, and artwork through the Rust command and frontend Track.
  The existing library format already supports them; no schema version change is
  needed. This does not connect library persistence or add local metadata extraction.
- Display artwork and artist in Now Playing. Missing, rejected, or failed images use
  the existing placeholder; reset failure state for a different artwork URL.
  Send no referrer with image requests. Permit only these image hosts in both CSPs,
  not arbitrary HTTPS or additional script/connect sources.
- Test parsing/escaping, fallback precedence, missing fields, URL rejection, IPC
  mapping, album retention through storage, and artwork UI/failure behavior.
- Verify native artwork rendering on Windows and macOS before calling it accepted.

## Correction: prefer Music cover art over video thumbnails

- Ask the fixed, unauthenticated YouTube Music player metadata endpoint for the exact
  resolved video id. This is unofficial metadata lookup, not account integration or
  a new audio transport. Ignore streaming URLs and do not log response bodies.
- Check the returned video id and select the largest square artwork entry (128–2048
  pixels) from the known videoDetails/microformat thumbnail fields, never related songs.
- Keep a 3-second request timeout, no redirects, a 1 MiB response limit, and a bounded
  process-local cache. Cache successes for one hour and misses for one minute.
- Permit the additional exact image host `yt3.googleusercontent.com` in Rust,
  TypeScript, and both image CSPs. Keep network calls in Rust, with no generic fetch
  command, credentials, cookies, or API keys.
- If lookup fails, returns another video, or has no square cover, retain yt-dlp's
  thumbnail. Display actual artwork in a square frame without cropping.

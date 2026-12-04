# Fast playback

**Updated:** 2026-12-03 · Branch `phase/youtube-sign-in`. Native runtime is untested.

Before this change, every track waited for yt-dlp to extract the stream **and** download
the whole file (about 2.8–3.5 s in Diagnostics). Browse/queue playback now goes through
`stream_track(videoId)`, in this order:

1. **Cache:** a finished `<id>.<ext>` in the media cache (no `.partial` marker) plays immediately.
2. **Fast lookup** (`fast_resolver.rs` + `src/resolver/resolver.ts`): a hidden window on
   `https://www.youtube.com/robots.txt` runs youtubei.js and bgutils-js. BotGuard is
   initialised once at launch. Each track mints a video-bound PO token and asks the
   player endpoint for a direct audio URL. Clients are tried in order
   `IOS, ANDROID_VR, TV, WEB_EMBEDDED, MWEB, YTMUSIC, WEB`.
3. **yt-dlp lookup:** `--skip-download --print` of the stream URL. It is started **at the
   same time** as the fast lookup, so falling back adds no wait.
4. **Full yt-dlp download:** the original path, used if streaming cannot start at all.

Steps 2 and 3 feed `stream.rs`. It fetches the first 1 MiB (which proves the URL works,
or triggers the fallback), then four workers download the remaining 1 MiB ranges into the
cache file. `media_server.rs` serves the file while it grows, and reads wait for missing
bytes. The media server now uses one thread per request, so a waiting read cannot block
a seek. yt-dlp also keeps its player-script cache (`--cache-dir`) instead of `--no-cache-dir`.

## Isolation of the fast path

- Separate window, profile and origin (`www.youtube.com`). It is not in any Tauri
  capability, so it gets no IPC. The main window CSP is unchanged.
- Navigation is limited to the one robots.txt URL. Pop-ups are denied.
- Results come back as a cancelled navigation to `malice-resolver.invalid`. Rust
  validates size, JSON, container and the URL host (`*.googlevideo.com`), and redacts
  signed URLs in `Debug`.
- The bundle is built by `npm run build:resolver` (part of `dev`/`build`) and embedded by
  `build.rs`. If it is missing, the fast path is simply off.

## Measured in the cloud workspace (data-centre IP, headless Chrome)

- BotGuard init: about 2 s. Lookups: 0.2–1.4 s. The first 1 MiB downloaded in 0.5–0.9 s.
- Only some test videos got a working URL from a data-centre IP. yt-dlp was blocked
  outright there ("Sign in to confirm you're not a bot"), so these numbers say little
  about a home connection. That is why yt-dlp still runs in parallel.
- The Rust downloader could not be exercised there (proxy). It has unit tests, plus an
  ignored live test: `MALICE_STREAM_JSON=<answer.json> cargo test live_stream -- --ignored`.

## Diagnostics

Each play logs `[player] <via> ready in <ms>` (via = cache, fast, stream or download).
Rust logs `[stream] … via …` and `[fast] BotGuard ready` / `warm-up failed: …`.

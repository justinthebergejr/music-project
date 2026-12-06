# Current handoff

**Updated:** 2026-12-06 · **For:** whoever picks this project up next (human or LLM).
Read this first, then `AGENTS.md`, `docs/contributing.md`, `docs/design-system.md` and
`docs/ui-direction.md` before touching UI.

Malice is a class project by Justin: a Tauri 2 (Rust) + React/TypeScript/Vite desktop
music player for **YouTube Music**. Windows and macOS are equal-priority targets
(Windows WebView2 is what the owner tests on day to day).

---

## 1. Where things stand

| Branch | Contents | State |
|---|---|---|
| `main` | Accepted history up to the Library UI phase | — |
| `phase/ui-playback-overall` @ `ca4a991` | Phase 1: sign-in, library, fast playback, concept UI, theater/fullscreen video | Pushed by owner |
| `phase/2-video-polish` | Phase 2 (one commit on top of `ca4a991`) | Committed locally, **not pushed** |
| `phase/3-lyrics-and-info` | Phase 3 (one commit on top of Phase 2) | Committed locally, **not pushed**; current checkout |

Nothing has been merged into `main` for phases 1–3. Do not auto-merge (see
`contributing.md`). The owner pushes and opens PRs himself; the agent has no GitHub push
access.

Last checks run (Linux CI-like container, not native): **112 frontend tests pass**,
`tsc --noEmit` and `eslint --max-warnings=0` clean, **Rust: 87 passed / 9 ignored**. The
owner builds and tests on Windows with `malice.bat`. macOS has **not** been hands-on tested
for phases 1–3. Visual design is still **in progress**: passing tests ≠ design done.

### Phase 2 — video polish (`phase/2-video-polish`)
Also carries the fixes from the owner's issue list that came before it.
- Memory leak fixed: the hidden resolver window (`fast_resolver.rs`) re-injected its
  bundle on every page load (GBs of RAM). Now injected once per load, guarded by
  `window.__maliceLoaded`; the window shares the app's WebView2 profile and closes after
  5 min idle.
- Artist page singles: `music.rs::singles_shelf` (ytmapi-rs only parses albums).
- Music-video "audio over black screen": the player only switches to the video's own audio
  after the first frame decodes; reverts on failure (`App.tsx` swap logic).
- Animations (`views/videoMorph.ts`): registered `--nav-col/--player-col` so the sidebar
  slides smoothly; cover ↔ 16:9 size morph in the panel; panel ↔ theater FLIP flight
  (frame handed over as a canvas so there is no black flash).
- Theater/fullscreen stay open across songs; live app blur behind the video
  (`backdrop-filter`), slim loading bar instead of the spinner overlay.
- Queue redesign: Now playing / Up next / Played, with cover art.
- Mix covers: numbered CDN mirrors (`i1–i9.ytimg.com`, `lh3–lh6.googleusercontent.com`,
  `yt3.ggpht.com`) are allowed **as-is** (signed URLs break if rewritten) — listed
  explicitly in Rust, TS and both CSPs, no wildcards; playlists fall back to a 2×2 collage.

### Phase 3 — lyrics, song view, info (`phase/3-lyrics-and-info`)
- **Per-song music-video check** (`features/player/useMusicVideo.ts`): every song is looked
  up; the video button is disabled when there is none. In video mode, a song with no video
  switches to song-only automatically and video resumes on the next song that has one.
- **Theater works for every song**: no video → "song view": cover left, lyrics right
  (cover centered if none) over a moving gradient sampled from the cover
  (`core/theme/palette.ts::gradientFromPixels`, `features/theme/useArtworkGradient.ts`).
  Music-video button sits left of the theater button in theater.
- **Lyrics** (Rust `src-tauri/src/lyrics.rs`, command `lyrics_for`; TS
  `core/platform/lyrics.ts`, `features/lyrics/useLyrics.ts`, `views/Lyrics.tsx`):
  Apple Music style, word fill via CSS `--p` written per frame (React re-renders only when
  the line changes), breathing dots for pauses ≥ 4.5 s, click-to-seek, manual scroll pauses
  auto-scroll 3 s, blur by distance, duet lines right-aligned, backing vocals smaller.
  Lyrics are disabled while a music video plays (its audio is a different edit).
- **Provider chain** (owner's order, then two extras). All asked **in parallel**; the
  answer is the first in this order that has the song; settles early, 12 s cap:
  1. Spicy Lyrics — **stub, returns nothing**: its API takes Spotify track IDs + a Spotify
     session token and its own terms gate. Needs a Spotify sign-in (Phase 4 setting).
  2. BiniLyrics — `lyrics-api.binimum.org` → TTML (word sync). Works.
  3. Musixmatch — desktop API (`apic-desktop.musixmatch.com`). Anonymous "guest" tokens
     (all zeros) return **decoy placeholder lyrics**, so guest tokens are rejected; works
     only if `token.get` hands out a real token (or once a user token setting exists).
  4. Unison — `unison.boidu.dev/lyrics` (LRC/TTML). Works when it has the song.
  5. LRCLIB — `lrclib.net/api/get`, then `/api/search` within ±4 s. Works (line sync).
  6. BetterLyrics — `lyrics-api.boidu.dev/getLyrics` → TTML. Works.
  7. SimpMusic — `api-lyrics.simpmusic.org/v1/<videoId>` (keyed to the exact video).
  Each provider also retries a plainer query (`clean_title` drops "(Remastered…)",
  "(feat…)", "[Official Video]"; `main_artist` keeps the lead artist). Lyrics are fetched at
  runtime and cached in memory only — **never write lyrics into code, tests or docs**.
- **Root-cause fix**: home cards put "Artist • 2.4B plays" in the artist field (YouTube
  switched "views"→"plays"), which broke every lookup. Fixed in `music.rs::play_count`;
  the TS side also prefers linked artist names.
- **Panel modes** (`views/NowPlaying.tsx`): Lyrics turns the panel into the concept layout
  (small cover header with theater/fullscreen buttons, lyrics fill, controls below).
  Queue and About can open *under* the lyrics (lyrics keep their height, panel scrolls).
- **About this song** (`views/SongAbout.tsx`): facts card (album link, artist, plays,
  length, writers), Up next card, artist card (banner, avatar, subscribers, bio, "View").
- Song title → its single/album page (panel, lyrics header, theater).
- **End-of-song bug fixed** (`core/player/PlayerController.ts`): media elements fire
  `pause` just before `ended`; the controller used to treat that as a user pause and then
  ignore `ended`, so the queue often did not advance. Covered by a test.
- Theater video is sized to its own shape (`--ar` set from `videoWidth/Height`) with
  rounded corners and side margins; the margins are solid window color (scrim box-shadow);
  fullscreen stays edge to edge. Video errors during a panel↔theater hand-off retry twice
  before "Video unavailable".

---

## 2. Next phases, in order

### Phase 4 — setup, settings, layout (start on a new branch `phase/4-setup-settings`)
1. **First-run setup screen**: color scheme (Malice Default / Custom Color / Cover Art
   Inspired — white when nothing plays), YouTube Music sign-in, anything else useful.
   Note `AGENTS.md`: artwork must not *automatically* replace app colors — Cover Art
   Inspired must be an explicit user choice. Material extraction lives in `core/theme/`.
2. **Full Settings page**: lyrics provider order/toggles, Musixmatch user token and/or a
   Spotify sign-in (unlocks Spicy Lyrics + Spotify Canvas), **per-track lyrics offset**
   (music videos have longer intros — Liner/Zuno both offer this), playback, cache size,
   appearance, reduce-motion.
3. **Mobile layout** when the window is taller than wide.
4. **Artist logos** like Apple Music, using the method in
   https://github.com/justinthebergejr/refractify (owner's own project).
5. **Spotify Canvas** (reference: https://github.com/qbnu/yt-dlp-SpotifyCanvas) in the
   panel and theater song view.
6. **Follow / unfollow artist** (replace the "View" pill): InnerTube
   `subscription/subscribe` / `unsubscribe` with `channelIds`, signed-in only; read the
   current state from the artist header's subscribe button.

### Smaller open items
- Owner to confirm mix covers now look right.
- Windows taskbar icon looks like a large "m": lighter tile, or orange tile with dark m?
  (unanswered).
- YouTube Music's own lyrics as a last fallback (official text for the exact video, no
  timing) and its timed lyrics via the Android Music client — not built.
- Lyrics translation/romanization (Zuno and Liner both have it) — not built.

---

## 3. How to work on this repo

- **Owner preferences**: natural, concise, copy-pasteable replies. Do **not** take over his
  PC with computer use to build; tell him when a change is ready and he runs
  `malice.bat` (release build + launch) or `malice.bat dev`. Other projects (Zuno, Liner,
  am-lyrics, spicy-lyrics) are **inspiration only — never copy their code**.
- **Checks**: `node node_modules/typescript/bin/tsc --noEmit -p .`,
  `node node_modules/eslint/bin/eslint.js src --max-warnings=0`, `npx vitest run`
  (jsdom tests need `// @vitest-environment jsdom` on line 1), `cargo test` in `src-tauri`.
- **Line endings**: many files are CRLF; edit preserving endings. Run git with
  `-c core.autocrlf=true`.
- **Architecture notes**: single audio graph (`core/player`, `core/audio`) — the video
  layer is muted and follows the audio clock; the visualizer has its own animation loop;
  lyric/word animation uses a separate rAF loop. Native network calls live in Rust
  (`ureq`), never arbitrary remote fetches from the webview; image hosts are allowlisted in
  `artwork.rs`, `core/library/artwork.ts` and both CSPs in `tauri.conf.json`.
- **Playback path**: cache → fast resolver (hidden WebView, youtubei.js + BotGuard) raced
  with yt-dlp → local media server (`media_server.rs`, `stream.rs` growing files with
  seek priority). Session: AES-GCM file with the key in the OS credential store.

## 4. Read next
`docs/fast-playback.md`, `docs/youtube-sign-in.md`, `docs/architecture.md`,
`docs/llm-log.md` (history), `docs/threat-model.md`.

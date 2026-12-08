# Phase 4: setup, settings, account actions, compact layout

Branch `phase/4-settings-library`, based on `main` @ `425230a` (which already holds the
first Phase 4 attempt, PR #11). That attempt's frontend was replaced: see `llm-log.md` §26.
The eight summary documents it added at the root and `docs/phase-4-*.md` were removed.

## Scope

| Owner's list | State | Where |
|---|---|---|
| First-run setup: color scheme + YouTube Music sign-in | Done | `views/Setup.tsx`, `views/ColorSchemePicker.tsx` |
| Malice Default / Custom Color / Cover Art Inspired (white when idle) | Done | `features/theme/useAppPalette.ts`, `core/theme/tokens.ts` |
| Settings page: appearance, motion, playback, cache, lyrics, account | Done | `views/pages/SettingsPage.tsx`, `core/settings/settings.ts` |
| Lyrics provider order and on/off | Done | Settings → Lyrics; Rust `lyrics::chosen` |
| Musixmatch user token | Done, kept in the OS credential store | `lyrics.rs::set_user_token` |
| Per-song lyrics timing offset | Done, remembered per track | `views/LyricsOffset.tsx` (hover the lyrics) |
| Mobile layout when taller than wide | Done | `useCompactLayout`, `MiniPlayer`, `.product-shell[data-layout='compact']` |
| Like songs | Done: player heart, mini player, every song menu | `features/account/likes.ts`, `music_actions::rate` |
| Follow / unfollow artist | Done: artist page and About card | `features/account/follows.ts`, `music_actions::subscribe` |
| Save playlists (someone else's) to the library | Done | Collection page **Save** |
| Create playlists | Done: Library, sidebar, Add to playlist → New | `PlaylistForm`, `music_actions::create_playlist` |
| Edit playlist title, description, visibility | Done | Collection page **Edit details** (own playlists only) |
| Edit playlist cover art | Partial: opens the playlist on YouTube Music | See gaps |
| Add songs (or whole albums/playlists) to a playlist | Done | Song and collection menus |
| Remove a song from your playlist | Done | Row menu on your own playlists |
| Delete playlist | Done, with confirmation | Collection page |
| Volume bar missing with lyrics open | Fixed | `App.css` |
| Speed up songs and music videos | Done: 0.5×–2×, pitch kept, video follows | `PlayerController.setPlaybackRate`, `MusicVideo` `rate` |
| Artist logos (Refractify method) | **Not done** | See gaps |
| Spotify Canvas / Spotify sign-in / Spicy Lyrics | **Not done** | See gaps |

## Design notes

- All account writes go through `music_actions.rs`: fixed music.youtube.com endpoints,
  the existing session (`Auth`, never sent to the webview), IDs checked in Rust and TS,
  one automatic session refresh on "Sign-in expired" (`lib.rs::signed_in`).
- A playlist is editable only when YouTube Music says so (`musicEditablePlaylistDetailHeaderRenderer`).
  Row removal uses `playlistSetVideoId`, so repeated songs remove only the chosen row.
- Settings live in one validated local-storage document (`malice.settings`). Secrets never
  do. Unknown values fall back to defaults; new lyric sources are appended switched on.
- Existing installs see setup once after updating (it is skippable, and Settings →
  Appearance → **Run again** reopens it).

## Checks run (Linux container, not native)

- `tsc --noEmit`, `eslint --max-warnings=0`: clean.
- `vitest`: **123 passed** (was 112).
- `cargo test`: **97 passed / 9 ignored** (was 87). New: playlist header/ownership/row IDs,
  follow state, like status, playlist edit results, ID and token validation, provider order.
- Browser preview screenshots (no Tauri): setup, settings, compact layout, player panel
  with heart/speed/lyrics volume, playlist dialogs, coral/teal/white accents.
- **Not run:** any live YouTube Music write (no account in the container), Windows or
  macOS native builds. The endpoints and payloads follow YouTube Music's web client and
  ytmusicapi; they are unverified against a real account until the checklist below passes.

## Manual checklist (both Windows and macOS)

- [ ] First launch shows setup; each scheme recolors setup live; Skip and Sign in both finish.
- [ ] Custom Color: presets and the picker; hover on accent buttons stays in the custom hue.
- [ ] Cover Art Inspired: white with nothing playing; follows each new cover; never shows the last song's color.
- [ ] Heart a song in the player, unheart it; it appears in / leaves Liked Songs.
- [ ] Follow and unfollow an artist from the artist page and from About; reload the page.
- [ ] New playlist (empty) from Library and from the sidebar.
- [ ] Add a song, then a whole album, to a playlist; adding again says "Already in".
- [ ] Edit details: rename, description, visibility; reload shows the changes on YouTube Music.
- [ ] Remove one copy of a repeated song from your playlist.
- [ ] Delete a playlist; it leaves the sidebar.
- [ ] Save someone else's playlist; it appears in Library; unsave it.
- [ ] Lyrics: reorder sources, switch one off; the next song uses the new order.
- [ ] Musixmatch token: save, then remove; the token never shows again after saving.
- [ ] Lyrics timing: nudge a music video's lyrics; the value is remembered next time.
- [ ] Speed 1.5× on a song and on a music video: pitch kept, video stays in sync.
- [ ] Volume slider visible with lyrics open.
- [ ] Resize the window taller than wide: tabs at the bottom, mini player, player opens as a sheet.
- [ ] Settings → Motion → Reduced: no slide/morph animations.

## Known gaps

- **Playlist cover upload.** YouTube Music's upload flow is internal to its web client;
  the documented API (`playlistImages.insert`) needs Google OAuth, which Malice does not use.
  Edit details links to the playlist on music.youtube.com, where the pencil on the cover
  uploads one.
- **Artist logos.** The Refractify method reads the Apple Music web player's embedded token
  and calls Apple's private catalog API. Getting that token was blocked as unauthorized
  access in this session, so it was not built. Needs an explicit owner decision (an Apple
  developer token of his own would be the supported route).
- **Spotify Canvas, Spotify sign-in and Spicy Lyrics** need a Spotify session token used
  against private endpoints; the same concern applies. Spicy Lyrics was removed from the
  provider list rather than kept as a stub that always returns nothing.
- "Add to playlist" lists every library playlist. Saved playlists owned by others reject
  the add, and the dialog says so; YouTube Music's library list does not mark ownership.
- Follow is offered on YouTube Music artist pages, not plain YouTube channels.
- Visual design remains in progress.

## Round 2 (owner's macOS feedback)

| Report | Change |
|---|---|
| `yt-dlp failed: Unable to rename … .part` | Per-song job lock (`keylock.rs`); frontend shares in-flight requests. See llm-log #29. |
| Very long load times | Fast and yt-dlp lookups race, first usable answer wins (#30); the next queued song is prefetched 4 s into the current one. |
| Videos black / no audio / freezing on seek | Same lock and race; macOS now asks for H.264 MP4 only (≤ 1080p) instead of VP9 WebM, in both resolvers. |
| Lyrics jumpy, out of sync | Smoothed playback clock (#31); Apple Music-style glide: the view jumps, lines spring back in a cascade (`Lyrics.tsx::glideTo`, `SPRING`). |
| No animation opening lyrics | Cover flies between the big picture and the header thumbnail; controls slide; lyrics rise in. |
| Theater bar messy | Title + like left, transport centered, volume / video / views / "…" right. |
| "…" menu | Speed and this song's lyrics timing, in the panel and the theater. |
| Breathing dots | Three round dots light in turn, the group breathes, then swells and fades. |
| Theater / full screen buttons | Top left of the player column, opposite Collapse, shown on hover. |
| Cover Art Inspired too light | Accent keeps the cover's hue and chroma at a mid tone; accent colors fade between covers (registered `@property`). |
| Subscribe on YouTube channels | Channels get Subscribe/Subscribed; state from the page, else the library's artist list. |
| "Plays" next to every count | Popular songs show just the number; the player drops "• 1.6B plays" from the artist line. |
| "Music response changed" on new playlists | Empty playlists open with their header. |
| Settings mockups | Four sections with sub-navigation. Only working controls were kept: speed, normalize volume (new compressor stage), EQ, visualizer, lyric sources/token/word highlight/text size, album-art color, accent swatches + custom, motion, sidebar, UI scale (webview zoom), cache use/clear/limit, versions, yt-dlp update. Not built: crossfade, gapless, autoplay, streaming quality, output device (no `setSinkId` in WKWebView), light mode, translation, offline lyrics, recommendations toggle, ffmpeg row. |

Checks: `tsc`, `eslint` clean; vitest 124 passed; cargo test 100 passed / 9 ignored.
Still not run natively. The macOS video and sync fixes are reasoned from logs and WebKit
bugs, so they need the owner's hands-on check. If a video still fails, run
`~/Documents/malice-mac.command dev` and send the `[stream]` / `[video]` lines.

## Round 3: macOS stream refusals (resolved)

Every song had fallen back to a full yt-dlp download (10–21 s). Root causes, in
`llm-log.md` #32–#36: yt-dlp picked the TV client when a JS runtime is installed (URLs
refused our range downloads), and the fast path stamped a web PO token onto app-client URLs.
Lookups now prefer visionOS, and app clients carry no web token. Owner's macOS log after the
fix: songs `via fast, playable after` 300–600 ms; music videos 1080p in ~0.5 s. The yt-dlp
pipe (`stream::start_piped`) stays as the fallback. Videos at least 1000 px tall (cinematic
1920×1038 crops) count as HD, so they no longer wait for yt-dlp.

## Round 4: playback and polish

| Feedback | Change |
| --- | --- |
| Lyrics lag or jump back after a seek | The player reports the seek target at once and ignores the element's stale `timeupdate`s until `seeked`, then re-anchors the smoothed clock. |
| Songs play past their length | A 1 s watchdog ends the track once the position passes the known duration by 2 s, or stalls within 2 s of the end for 3 s (WebKit sometimes never fires `ended` on growing files). |
| Queued songs fail to load | Prefetch no longer falls back to a full yt-dlp download; it only warms a stream. A song that still won't load is skipped with "Song unavailable, skipping" (at most 5 in a row). |
| "…" menu placement | Sits next to Like (side panel, lyrics header, theater) and leads with Add to playlist. |
| Artist banner under the cover theme | The picture itself is masked out instead of fading into solid colors. |
| UI scales | Nav and player widths follow the viewport with `clamp()`, so 110–125% keep a usable middle; tighter page padding below 1000 px. |
| macOS traffic lights | `trafficLightPosition` (13, 36) centers them in the rail; the logo clears them at any UI scale. |
| Theater borders | The blurred scrim fills the gutters too, so there's no band of solid color around the stage. |
| Blue/purple accents on covers without blue | The vivid accent only comes from a color with real chroma (≥ 18) that covers ≥ 4% of the cover and isn't near black/white; chroma is lifted in proportion instead of forced to 52. Grey covers stay silver. |

Checks: `tsc`, `eslint` clean; vitest 128 passed; cargo test 103 passed / 10 ignored.

## Round 5: two-card player column

The right column is now two cards in the bento style. The **player card** holds the
cover, title, Like and "…", scrubber, transport and volume; the artwork/music-video toggle
moved next to the volume. The **context card** under it has a segmented tab bar (Queue,
Lyrics, Info, with labels) and the open view in its own scroll container with a 14px fade
under the tabs. Opening a tab folds the player card to a header (the cover morphs into the
thumbnail) so the context card gets the room; the open tab or the chevron folds it back.
While a music video plays the player card keeps its picture. Queue starts at Up next, with
a count and Clear (`PlayerController.clearUpcoming`). Info drops title, artist, length and
the up-next preview; it shows album, release year (from the artist's releases), plays,
writers, audio and lyrics source, and About the artist. Lyrics no longer stack over Queue or
Info: the tabs are one view at a time.

## Round 6: settings overhaul and Immersive mode

Settings has seven sections: Playback (crossfade 0–12 s, gapless, autoplay similar songs,
speed), Sound (output device → system Sound settings, normalize, equalizer on/off and a
ten-band Equalizer dialog with presets, saved in settings), Lyrics, Appearance (Dark /
Light / System, accent from cover art or a color, motion, layout), Immersive (visualizer:
off, bars, waveform, radial, particles), Integrations (Discord Rich Presence under the
listener's Discord application ID; Last.fm with the listener's API key and secret, desktop
auth, now playing and scrobbles), Account & about.

- Crossfade and gapless: PlayerController preloads the next song on a second audio
  element near the end; AudioEngine gives each element its own lane gain into the same EQ,
  so one fades out while the other fades in. Gapless swaps at `ended` with no gap.
- Autoplay: on the last song (repeat off) App adds YouTube Music's radio for it
  (`music_radio`, the `next` endpoint with `RDAMVM<id>`), once per song.
- Light theme: tokens under `:root[data-theme='light']`; translucent fills use
  `rgb(var(--ink) / a)`; pictures, video and theater keep their dark treatment.
- Output device: WKWebView can't pick an audio output (no `setSinkId`), so the row opens
  the system Sound settings.
- Immersive mode is theater for a song without a video picture: the visualizer draws
  behind the cover (radial rings it), a caption under the cover, a floating glass control
  bar, and a button to switch visualizers.

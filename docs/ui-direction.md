# Malice UI direction

This is the product UI brief for contributors and LLM coding agents. Follow it when
replacing the diagnostic harness. It describes intended behavior, not features already
implemented. Read `docs/architecture.md` before changing playback or native boundaries.

**Current visual authority:** [`design-system.md`](design-system.md). The owner has
refined the direction to warm grays, coral/orange-red accents, and the local-time
greeting, with the quieter toolbar, compact modules, and bottom Diagnostics retained.
Remove extra narration and badges, not warmth or personality. Design remains in progress.

## Platform priority

**Windows and macOS are equal-priority targets.** Neither is a secondary port.
Feature acceptance includes testing on both platforms; record any unverified platform
explicitly rather than calling the feature fully verified. The current macOS scope is
Apple Silicon; this does not add Intel macOS support.

## Source and account priority

The intended product supports two user paths: a local library with playlists, **or**
signing into YouTube Music. Users should not need local files to use the app.
YouTube Music account integration is a product priority; local-file support remains
supported but is lower priority. Windows and macOS remain equally important regardless
of source.

YouTube Music sign-in is **planned, not implemented**. The existing yt-dlp URL resolver
does not authenticate a user or provide access to their account library or playlists.
The [account research](youtube-account-research.md) records supported versus unofficial
options, capability limits, proposed states, and secure native-storage requirements.
It found that official OAuth/data access does not solve full Music library parity or
authenticate the current extraction pipeline. Route/scope approval is required before
implementation; provider claims are not verified account integration in Malice.
Confirm the intended account capabilities with the owners rather than assuming full
YouTube Music parity. Do not promise an official integration or guaranteed feasibility.

Design a signed-out state, sign-in entry point, account connection/error state, and
sign-out flow once the integration approach is agreed. Review credential handling,
least privilege, secure OS-backed storage on both platforms, expiry/revocation, and
log redaction before accepting account support. Do not ask users to paste credentials
or cookies into an ad hoc UI or store secrets in the ordinary library JSON.

Prioritize investigating the account path and building the shared playback/UI experience
before expanding local import or local metadata features. Account integration does not
authorize a separate Malice account service or general cloud sync.

## Visual reference

The user supplied a dashboard mockup in the project discussion: a dark music player
with a narrow left rail, a broad home dashboard, and a persistent right-hand player.
That mockup establishes composition; the newer design system defines its visual treatment.

The image is not currently stored in the repository. This written brief is the
repository reference until the original image is added and linked here. Do not
claim that an image asset has been saved or substitute an invented screenshot.

## Layout

### Left navigation rail

- **Future reference:** the owner likes Liner Music Client's left sidebar. Review it
  with the owner when refining navigation; this is inspiration, not approval to
  redesign the sidebar now. No screenshot or specific interaction details have been
  captured yet. Preserve Malice's shared warm-gray/coral styling.
- Malice "M" logo at the top.
- Home and Library navigation with a clear active state.
- A bottom profile/settings entry that can expose the planned YouTube Music connection.
- Accessible names and keyboard focus for icon-only buttons.

### Main dashboard

- Compact source toolbar: "Paste YouTube URL…", inline Resolve, and Open file icon.
  The separate Music module now provides text search in the browse prototype; do not
  relabel the URL resolver as search. Account access remains unimplemented.
- Keep the local-time “Good morning / afternoon / evening” greeting.
  No hero tagline or development-status badge.
- Source filters: **All**, **YT Music**, and **Local**.
- Continue Listening card with artwork, playlist/track context, progress, and play action.
- Playlist/mix card row, labeled "Mixes for you" in the reference.
- Recently Played section with artwork-led cards.
- The reference also shows weekly listening time and a top artist. These are
  optional, separately scoped features, not permission to invent statistics.

### Persistent right-side Now Playing panel

- Large artwork, track title, artist, and like/unlike control.
- Seek bar, elapsed time, and total duration.
- Shuffle, previous, play/pause, next, and repeat controls.
- Lyrics and queue entry points.
- Maintain playback and panel state while navigating between views.

**This supersedes the earlier bottom-player-bar layout assumption.** The right-side
panel is the primary desktop direction. Any compact layout must preserve access to
playback controls; decide its behavior deliberately rather than silently omitting them.

## Visual language

- Warm charcoal `#1B1B1F` background, `#28272E` elevated surfaces, white/7% hairline borders.
- White primary text with muted secondary text.
- Coral/orange-red `#FF664D` primary accent, independent of album art; warm gray surfaces.
  Automatic Material 3 theming is not active in the current design.
- Restrained spacing, native system typography, one small functional label per module.
- Square artwork with crisp 8px corners in Now Playing; no playback-state badge or footer notes.
- Runtime/toolchain status stays at the bottom edge; testing tools live in Diagnostics.
- Paused/silent visualizer uses a dim continuous baseline, not dotted minimum-height bars.
- YouTube URL resolution now prefers square YouTube Music cover art and supplies artist when available;
  album is retained in track data for future features, without a displayed album label.
  Video thumbnails remain a fallback if the best-effort Music cover lookup fails.
  Use a square frame for actual artwork. Local-file tag extraction remains deferred.
- Preserve contrast, keyboard navigation, visible focus, and usable resizing on both
  platforms. Do not copy the reference's clipped bottom content as fixed behavior.

## Functional interpretation and scope

- Home, Library, playlists, search, source filters, history, likes, and queue require
  real state and deliberate persistence decisions; visual placeholders are not completion.
- Names, track titles, artwork, listening times, and artists in the mockup are examples.
  Do not ship hard-coded demo data as if it were the user's library or history.
- "Mixes", "Discover", and "For you" do **not** authorize a recommendation engine.
  Use real user playlists for the MVP, or defer these sections until behavior is agreed.
- Weekly listening statistics and top artists need separate scope approval and an
  explicit local data model. They must not introduce telemetry.
- YouTube Music sign-in is explicitly planned; a separate Malice account system and
  general cloud sync are not. Do not infer account capabilities from the mockup alone.
- "YT Music" currently labels the existing YouTube-based source. Until the account
  integration is implemented and verified, it must not imply working account access,
  subscription support, or an official YouTube Music integration.
- Lyrics are planned: LRCLIB line synchronization first, word-level TTML later.
  Unavailable lyrics must have an honest fallback state.
- Library persistence exists as a module but is not yet connected to the app.
  Queue navigation/shuffle/repeat are now exposed in the smoke-test player; a queue
  editing view is still future work.

## Implementation guardrails

- Preserve the single `PlayerController`, audio element, and audio graph.
- React renders controller snapshots; it must not create a second playback system.
- Keep native invocation behind `core/platform` and respect existing import boundaries.
- Keep the canvas visualizer on its independent animation loop, not React frame state.
- Preserve diagnostics in a separate development/debug view during the UI transition.
- During Priority 1, use the smoke test itself as the product UI foundation: shared
  left rail, main content, and right-side player. Keep diagnostics available in that
  frame and build later views incrementally rather than replacing the shell again.
- Cover empty, loading, error, missing-artwork, and unavailable-track states.
- Do not silently broaden scope beyond the planned YouTube Music account connection
  to separate Malice accounts, general sync, recommendations, or plugins.

## Acceptance

- The shell visibly follows the left rail / main dashboard / right player composition.
- Visible controls perform their labeled actions; deferred functionality is clearly
  identified instead of represented by fabricated data.
- Playback continues while navigating and uses the existing single graph.
- Library and settings persistence work across restart once connected.
- Layout, keyboard interaction, installation, and playback are verified on both
  Windows and macOS, with results recorded in `docs/day1-smoke-test.md`.

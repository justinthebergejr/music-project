# Quiet desktop theme

Branch: `phase/quiet-desktop-ui`. This is a visual refinement, not a new playback owner.

- Obsidian `#0F0F12`, elevated `#16161A`, 1px white/7% borders, system typography.
  Single functional module labels; no taglines, greetings, milestone badges, roadmap
  prose, or explanatory sentences inside panels. Artwork corners: 8px.
- Source URL, Resolve, and Open File share a compact top toolbar. Runtime/toolchain
  status lives at the bottom edge; checklist, logs, and test actions live in a
  keyboard-accessible Diagnostics disclosure with Escape/close support.
- Derive accent/on-accent from album pixels using Google's Material Color Utilities:
  Celebi quantization, Score source selection, and dark Material 3 Tonal Spot roles.
  No hand-picked orange or title/URL hashing. Empty, grayscale, failed, and pending
  artwork use a muted silver/ice fallback. Stale image loads cannot recolor a new track.
- Sample at most 64×64 pixels once per artwork change, never on the audio/render
  animation loop. Reject oversized dimensions and release bitmap/object URL resources.
- Native artwork sampling uses a dedicated, exact-host HTTPS image command, no generic
  fetch proxy: no redirects, 3-second timeout, 2 MiB cap, JPEG/PNG/WebP signatures only.
  Return binary IPC bytes; do not weaken CORS/CSP or sample a tainted remote canvas.
  Browser preview may use CORS fetch; failed extraction must not break artwork/audio.
- Share accent tokens across play/Resolve, range progress, active navigation, EQ,
  focus, and canvas peaks. Keep base surfaces neutral, not album-colored.
- Paused/idle/silent visualizer: one dim continuous baseline, not dotted minimum bars.
  Rendering stays on its own rAF loop; React supplies playback state and accent only.
- Tight Now Playing hierarchy: one label, square artwork, title/artist/source, scrubber,
  tabular times, transport, volume. No redundant playback badge or footer narration.
- Verify metadata/image fallback and existing playback controls remain intact; test
  palette contrast, failed/stale loads, disclosure keyboard behavior, and paused canvas.
- This rule applies to future lyrics, library, DSP, and settings views. Design remains
  in progress; passing this phase does not claim the product's visual work is finished.

# Desktop design system

This is the standing visual rule for every new view: library, queue, lyrics, DSP,
settings, and diagnostics. It supersedes the original concept's coral palette,
oversized rounded cards, greetings, hero headings, and prototype narration.

## Surfaces and type

| Token / rule | Value |
|---|---|
| Window | `#0F0F12` |
| Elevated surface | `#16161A` |
| Hairline | `1px solid rgba(255,255,255,0.07)` |
| Primary text | `#E8E8ED` |
| Secondary text | `#92929E` |
| Typography | native system stack: Apple system / Segoe UI |
| Body | 12–13px, normal weight |
| Module label | 12px, medium weight; sentence case |
| Track title | 18px, semibold |
| Artwork | square; 8px corners; subtle inner hairline and shadow |
| Module surface | 10px corners |
| Buttons | 6px corners |
| Times, levels, readings | `font-variant-numeric: tabular-nums` |

Use quiet smoked-glass chrome: neutral surfaces, very restrained gradients, and blur
only where useful for chrome/disclosures. Never blur a live canvas underneath a card.
Avoid colored panels, glowing dots, high-contrast outlines, giant pills, or poster-like
headings. Keep padding and hierarchy consistent rather than inventing per-view styles.

## Album-adaptive accent

Primary control tokens live on the shared shell:

- `--accent`: Material 3 dark primary; play, active navigation, ranges, EQ, visualizer.
- `--on-accent`: Material 3 dark on-primary for text/icons on filled accent controls.
- `--accent-soft`: Material 3 primary-container for restrained selection treatment.
- Default: silver/ice `#BDC7D3`, on-accent `#18212A`, soft `#2A323C`.

Use Google's `@material/material-color-utilities`, not a hard-coded color chosen from
a title or a URL. The pipeline samples 64×64 artwork pixels, quantizes with Celebi,
selects a source with Score, and derives dark Tonal Spot roles. Empty, pending, failed,
transparent, or near-monochrome artwork stays silver. Source changes cannot apply
stale colors from a prior track. The contrast between primary and on-primary is tested.

Palette extraction is separate from display: Tauri supplies bounded, allowlisted
JPEG/PNG/WebP bytes so pixel sampling does not rely on remote image CORS headers.
Do not weaken CSP or introduce a generic URL proxy. Browser preview uses normal CORS
and may fall back to silver if a provider does not permit sampling. This is not a
failure of audio playback or artwork display.

## Copy and hierarchy

- One functional label per module: **Visualizer**, **Equalizer**, **Queue**,
  **Audio Engine**, **Settings**, **Lyrics**.
- No greetings, slogans, conversational filler, development milestones, or full-sentence
  explanations inside cards/panels. Keep limitations and roadmap details in documentation.
- No “Foundation”, “Smoke Test”, “Live Audio”, “One audio graph” badges in the listening UI.
- Empty states are terse: **No track**, **Unknown artist**, **Artwork unavailable**.
- State should be evident in controls. Do not duplicate play/pause state in a badge.
- Operational errors and raw diagnostic logs are allowed; they are not promotional or
  roadmap copy. Keep visible error labels brief and put technical detail in Diagnostics.
- Icon-only actions require accessible labels/tooltips. Do not remove accessibility
  instructions or focus indicators merely to reduce visible copy.

## Layout and behavior

- Keep the source actions in one compact top toolbar: **Paste YouTube URL…**,
  **Resolve**, and an **Open file** icon. No boxed source hero.
- Left rail for navigation; main area for listening modules; persistent right player.
- The player contains artwork, title/artist/source, seek/times, transport, and volume.
  No explanatory footer beneath volume. Source labels are simply **YouTube** / **Local**.
- Runtime / yt-dlp status belongs to the bottom edge. Checklist, logs, recheck, and
  smoke-test actions belong in the Diagnostics disclosure, not the main header.
- Diagnostics must support keyboard toggle, close, Escape, outside-click dismissal,
  and focus return on explicit close.
- The visualizer has one label and one quiet peak reading. Idle/paused/silent state is
  a dim continuous baseline; active bars and peaks share the accent. No React updates
  per animation frame.
- At smaller supported desktop sizes, retain usable controls without horizontal
  clipping. Compact browser layouts may stack the player but must not hide it.
- Respect reduced-motion preferences and maintain visible focus and readable contrast.

## Review checklist

- [ ] Uses shared tokens; no independent fixed accent palette.
- [ ] One label per module; no explanatory paragraphs or roadmap narration.
- [ ] Idle/loading/error/empty states are quiet and functional.
- [ ] Artwork changes recolor controls; missing/failed artwork resets to silver.
- [ ] Metadata, playback, seeking, EQ, and diagnostics still function.
- [ ] Keyboard navigation, resize behavior, and contrast checked.
- [ ] Windows and macOS results recorded honestly.

Visual work remains **in progress**. This is a consistent foundation to refine, not a
claim that the design or all future views are finished.

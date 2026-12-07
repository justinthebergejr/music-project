# Desktop design system

This is the standing visual rule for every new view: library, queue, lyrics, DSP,
settings, and diagnostics. The latest owner revision restores warm grays, coral/
orange-red controls, and the local-time greeting. Keep the quieter structure and
remove prototype narration, not the app's warmth or personality.

## Surfaces and type

| Token / rule | Value |
|---|---|
| Window | warm charcoal `#1B1B1F` |
| Elevated surface | warm gray `#28272E` |
| Hairline | `1px solid rgba(255,255,255,0.07)` |
| Primary text | `#E8E8ED` |
| Secondary text | `#AAA5B0` |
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

## Default accent

Primary control tokens live on the shared shell:

- `--accent`: coral/orange-red `#FF664D`; play, Resolve, logo, navigation, ranges, EQ, visualizer.
- `--on-accent`: dark `#20120E` text/icons on filled accent controls.
- `--accent-soft`: warm `#49302F` for restrained selection treatment.
- These are shared app colors, independent of which album is playing. Missing artwork
  must not turn the app silver; do not automatically replace coral with cover colors.

## Color schemes (Settings → Appearance, and first-run setup)

- **Malice Default**: the coral tokens above. The default for new installs.
- **Custom Color**: one listener-picked accent. `customPalette()` lifts picks too dark to
  see on the window and chooses dark or white text on the accent by WCAG contrast.
- **Cover Art Inspired**: an explicit opt-in. The accent follows the playing cover
  (Material 3 Fidelity, so the cover's own hue survives); **white** while nothing plays or
  while a new cover is still being read, never the previous song's colors.

Only `features/theme/useAppPalette.ts` picks the accent, and only `AppShell` (and the
setup screen) write it as CSS variables. Surfaces, text and hairlines never change with
the scheme. Hover states use `var(--accent)` with a brightness filter, never a literal coral.

## Artwork palette pipeline

The pipeline uses Google's `@material/material-color-utilities`, samples 64×64 artwork pixels, quantizes with Celebi,
selects a source with Score, and derives dark roles (Tonal Spot for `paletteFromPixels`,
Fidelity for the Cover Art Inspired scheme). Near-monochrome artwork gives silver;
missing, pending or unreadable artwork gives white under Cover Art Inspired. Source changes cannot apply
stale colors from a prior track. The contrast between primary and on-primary is tested.

Palette extraction is separate from display: Tauri supplies bounded, allowlisted
JPEG/PNG/WebP bytes so pixel sampling does not rely on remote image CORS headers.
Do not weaken CSP or introduce a generic URL proxy. Browser preview uses normal CORS
and may fall back to silver if a provider does not permit sampling. This is not a
failure of audio playback or artwork display.

## Copy and hierarchy

- One functional label per module: **Visualizer**, **Equalizer**, **Queue**,
  **Audio Engine**, **Settings**, **Lyrics**.
- Keep **Good morning / Good afternoon / Good evening** as the single local-time page
  greeting. It updates when the app stays open. Do not append a tagline or development badge.
- No slogans, conversational filler, development milestones, or full-sentence explanations
  inside cards/panels. Keep limitations and roadmap details in documentation.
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

- [ ] Uses the shared warm-gray/coral tokens; no independent per-feature palette.
- [ ] One label per module; no explanatory paragraphs or roadmap narration.
- [ ] Idle/loading/error/empty states are quiet and functional.
- [ ] Greeting matches local time; artwork changes the accent only under Cover Art Inspired.
- [ ] Metadata, playback, seeking, EQ, and diagnostics still function.
- [ ] Keyboard navigation, resize behavior, and contrast checked.
- [ ] Windows and macOS results recorded honestly.

Visual work remains **in progress**. This is a consistent foundation to refine, not a
claim that the design or all future views are finished.

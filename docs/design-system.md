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
  using population- and vibrancy-scored dominant colors in OKLCH. Keep the displayed colors while
  the next cover is sampled, then fade directly to its palette. Use **white** at startup
  before any cover is ready, when there is no artwork, or when sampling fails.

Only `features/theme/useAppPalette.ts` picks the accent, and only `AppShell` (and the
setup screen) write it as CSS variables. Text and hairlines stay neutral across schemes. Hover states use `var(--accent)` with a brightness filter, never a literal coral.

Default and Custom Color retain their solid charcoal surfaces. **Cover Art Inspired**
uses a near-black `--window` (`#060708`) and four heavily blurred radial blobs, using at
most three characteristic artwork hues. Blobs use OKLCH L 0.35–0.48 and keep each
color's saturation (chroma relative to lightness) with a modest lift (×1.35, less for pale
colors), capped at C 0.18. Never a chroma floor: beige, skin and khaki covers stay muted
browns instead of turning saturated orange or olive. On single-hue covers with prominent
dark ink, one blob keeps that dark tone. Each blob spans 84% of the width and
85% of the height, with a broad center and 82% opacity. A static
2.5% monochrome grain layer prevents banding. The shared `AmbientBackground` fills the
client, compact player sheet, theater and fullscreen. In theater, fade the covered
panels so the same animated background continues uninterrupted from the toolbar
and rail to the window edges. Main feed, rail and player cards
use rgba(18,18,22,0.32), backdrop blur(40px) saturate(180%), a white/12% hairline and
a white/9% inset top highlight. Headings use white and secondary text uses 72% white.
The top player card also clips a 30% opacity, 56px blurred copy of the same 64px sample
behind its content, fading toward the controls. Only the background is filtered.
Menus retain dark, readable surfaces.
Only `useAppPalette` → AppShell publishes the palette's CSS variables. Missing or unreadable
art resets to neutral; pending art holds the current colors. Controls and ambient colors
share a 1.2-second transition. Motion follows the listener's setting and the OS reduced-motion
preference, independently of the audio/canvas loop. Play/pause and seek/volume use the
shared accent in every view. Secondary buttons, dropdowns, speaker icons, and transport
utilities use 70% white with neutral hover and pressed states. The Malice logo, active navigation
icon, selected filter, play/pause buttons and filled progress bars carry the artwork
color. Dropdown portals stay inside the themed shell. Preserve focus indicators, danger
colors and readable text. Inactive lyrics stay sharp, with text opacity for emphasis.

Seek/volume rails are 6px with neutral 16px thumbs and a dark separating ring. Primary fills
use the extracted accent hue with dark icons/text. Lift darker colors to OKLCH L 0.82
and keep brighter colors at their original lightness and chroma. Scrubbers use the
same hue at L 0.69 via `--scrubber-accent` and brighten with light covers. Gamut mapping reduces chroma at fixed hue
and lightness instead of clipping channels. Default and Custom
Color retain their existing control treatment.

## Artwork palette pipeline

The pipeline samples artwork once at 64×64 and uses Celebi quantization to find up to
sixteen dominant colors (fewer clusters averaged neighbours into hues the cover lacks). Cover Art Inspired ranks them by chroma × square-root population
share, capping the scoring chroma at 0.16 so a saturated logo cannot dominate by
vibrancy alone. Background hues need at least one-sixth the area of the largest
eligible color. Gray/muddy clusters, tiny specks (under 2.5%), near-black pixels and white
highlights do not set the accent. Pale colors with meaningful chroma remain eligible. Ambient roles favor the deepest rich hues with hue separation;
primary and scrubber roles derive from the most characteristic vibrant hue. Within a
chosen hue (±18°) the purest cluster holding at least a quarter of its share is used, not
the one mixed with shadow. The primary keeps the cover's chroma (×1.25 at most, no floor). Monochrome
artwork gets truly neutral gray, never a generic cool-blue fallback. The older Tonal
Spot helper remains independent. Missing or unreadable artwork gives white. Pending covers keep
the last displayed palette; cancelled requests cannot apply late colors. Clearing artwork
or leaving the scheme clears that held palette. The contrast between primary and on-primary is tested.

Palette extraction is separate from display: Tauri supplies bounded, allowlisted
JPEG/PNG/WebP bytes so pixel sampling does not rely on remote image CORS headers.
Do not weaken CSP or introduce a generic URL proxy. Browser preview uses normal CORS
and falls back to white if a provider does not permit sampling. This is not a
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

# Quiet desktop UI review

Branch: `phase/quiet-desktop-ui`, from main. No merge without review.

## Owner revision — warm palette and greeting

The owner preferred the original grays/coral and missed the greeting. The current
revision restores warm charcoal/gray surfaces, the shared coral/orange-red app accent,
the colored logo/Resolve control, and a local-time greeting that updates each minute.
The compact toolbar, bottom Diagnostics, restrained headings, 8px artwork, and resting
visualizer remain. No slogans, badges, or roadmap footers return.

Automatic album palette extraction is no longer active in App; existing Material 3
utilities and their tests are retained for possible future opt-in use. Current theme
defaults live in `core/theme/tokens.ts`.

## Changes

- Replaced the layered legacy stylesheet with one token-based warm-gray/coral design system.
- Restored the local-time greeting without a tagline or development badge.
- Removed taglines, development badges, roadmap prose, redundant headings,
  playback-state badge, and all artwork/roadmap footer notes.
- Replaced the source hero with a URL/Resolve/Open file toolbar.
- Moved environment, yt-dlp state, recheck, checklist, logs, seek test, and restart into
  bottom chrome / Diagnostics. Close, Escape, outside click, and focus restoration work.
- Kept a tight right-hand player with 8px square artwork, compact metadata, and
  tabular timestamps. Empty artwork is a neutral record outline, not branded poster art.
- Shared coral tokens color slider progress, play, Resolve, logo, navigation, EQ,
  focus, and the canvas. Cover changes do not replace the app's identity.
- Retained Material 3 extraction and its bounded native image command as inactive
  infrastructure, with tests intact. It is not invoked by the current App.
- Paused/idle/silent visualizer draws a dim continuous baseline. Active rendering stays
  outside React and uses the shared accent; paused peak readout is zero.
- Added `AGENTS.md` and `design-system.md` as the standing rule for future components.
  The visual-design Trello card remains in progress.

## Automated / preview evidence

- Frontend build/lint pass.
- 64 frontend tests pass across 14 files: coral control contrast, local-time greeting
  boundaries/timer cleanup, retained palette source/contrast, transparent/gray
  fallback, stale loads, decoder resource cleanup, narrow IPC/browser fetch bounds,
  source controls, disclosure keyboard/dismiss behavior, and resting visualizer.
- Rust: 31 pass, 2 network tests ignored by default.
- Explicit cover-metadata + bounded image-download network test passes on Windows.
- Rust commands use the previously documented process-local SDK `RC` setting.
- Browser preview previously verified the compact shell and Diagnostics. Layout probes at 1280×860
  and 900×640 show no document overflow; source, EQ, and transport controls fit.
  These probes preceded the warm-palette/greeting revision. The revised frontend
  build/tests pass; its native visual review is pending.
- Node 25.7.0 still produces Vitest's supported-engine warning; use supported Node
  22.12+ (22.x) or 24.x for reproducibility.
- Windows release executable and both MSI/NSIS installers build successfully with
  the restored warm palette and greeting. An initial rebuild was blocked by the
  running release executable; closing Malice and rerunning the build resolved it.
  Executable: `src-tauri/target/release/malice.exe`.
  Installer: `src-tauri/target/release/bundle/nsis/Malice_0.1.0_x64-setup.exe`.

## Native acceptance — both platforms pending

- [ ] Play the known Music example; verify image, artist, album data, duration, EQ,
  analyser signal, seek, and single-context invariants remain intact.
- [ ] Compare two distinctly colored covers; primary controls/spectrum remain coral.
- [ ] Switch rapidly; cover and artist follow the selected track without stale metadata.
- [ ] Missing artwork retains the coral app palette and does not block audio.
- [ ] Greeting follows local morning/afternoon/evening, including while the app stays open.
- [ ] Pause/resume: continuous resting baseline / active spectrum, no stale peak.
- [ ] Keyboard-submit URL; Open file still opens the native picker.
- [ ] Recheck and smoke-test actions remain available in bottom Diagnostics.
- [ ] Minimum window size and keyboard focus remain usable.
- [ ] Confirm no taglines, roadmap notes, or development badges have returned.

Any future opt-in artwork-theme mode still needs native binary transport / image
decode verification before activation; that mode is not part of the current UI.

Design remains in progress. No macOS runtime verification or native acceptance is
claimed from automated tests, browser screenshots, or successful packaging.

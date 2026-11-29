# Quiet desktop UI review

Branch: `phase/quiet-desktop-ui`, from main. No merge without review.

## Changes

- Replaced the layered legacy stylesheet with one token-based obsidian design system.
- Removed greeting, taglines, development badges, roadmap prose, redundant headings,
  playback-state badge, and all artwork/roadmap footer notes.
- Replaced the source hero with a URL/Resolve/Open file toolbar.
- Moved environment, yt-dlp state, recheck, checklist, logs, seek test, and restart into
  bottom chrome / Diagnostics. Close, Escape, outside click, and focus restoration work.
- Kept a tight right-hand player with 8px square artwork, compact metadata, and
  tabular timestamps. Empty artwork is a neutral record outline, not branded poster art.
- Added real Material 3 artwork color extraction (Celebi → Score → dark Tonal Spot).
  Shared CSS tokens and canvas color replace fixed coral, including slider progress,
  play, Resolve, active navigation, EQ, and focus.
- Added a narrowly allowlisted, bounded binary artwork command for native palette
  sampling without remote image CORS dependencies. No CSP relaxation.
- Paused/idle/silent visualizer draws a dim continuous baseline. Active rendering stays
  outside React and uses the shared accent; paused peak readout is zero.
- Added `AGENTS.md` and `design-system.md` as the standing rule for future components.
  The visual-design Trello card remains in progress.

## Automated / preview evidence

- Frontend build/lint pass.
- 56 frontend tests pass across 13 files: palette source/contrast, transparent/gray
  fallback, stale loads, decoder resource cleanup, narrow IPC/browser fetch bounds,
  source controls, disclosure keyboard/dismiss behavior, and resting visualizer.
- Rust: 31 pass, 2 network tests ignored by default.
- Explicit cover-metadata + bounded image-download network test passes on Windows.
- Rust commands use the previously documented process-local SDK `RC` setting.
- Browser preview renders the new shell and Diagnostics. Layout probes at 1280×860
  and 900×640 show no document overflow; source, EQ, and transport controls fit.
  Browser preview is not a native playback or binary IPC acceptance test.
- Node 25.7.0 still produces Vitest's supported-engine warning; use supported Node
  22.12+ (22.x) or 24.x for reproducibility.
- Windows release executable and both MSI/NSIS installers build successfully.
  Executable: `src-tauri/target/release/malice.exe`.
  Installer: `src-tauri/target/release/bundle/nsis/Malice_0.1.0_x64-setup.exe`.

## Native acceptance — both platforms pending

- [ ] Play the known Music example; verify image, artist, album data, duration, EQ,
  analyser signal, seek, and single-context invariants remain intact.
- [ ] Compare two distinctly colored covers; primary controls and spectrum follow
  each image using a muted tonal accent, not fixed orange.
- [ ] Switch rapidly; an earlier image cannot recolor the selected track.
- [ ] Missing/failed sampling and gray artwork use silver without blocking audio.
- [ ] Pause/resume: continuous resting baseline / active spectrum, no stale peak.
- [ ] Keyboard-submit URL; Open file still opens the native picker.
- [ ] Recheck and smoke-test actions remain available in bottom Diagnostics.
- [ ] Minimum window size and keyboard focus remain usable.
- [ ] Verify native palette binary transport and WebKit/Chromium image decoding.

Design remains in progress. No macOS runtime verification or native acceptance is
claimed from automated tests, browser screenshots, or successful packaging.

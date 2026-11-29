# Priority 1 review

Branch: `phase/priority-1-smoke-baseline`

## Scope

- Make the smoke-test UI the incremental product foundation, following the concept's
  left rail, dark rounded cards, coral accent, and right-side Now Playing panel.
- Preserve URL playback, local fallback, EQ, analyser, checklist, seek test, and logs.
- Expose controller-backed transport, shuffle, repeat, and volume without inventing
  account integration, artwork metadata, history, or listening statistics.
- Add frontend lint/tests to both platform CI jobs, cover TSX test files, and run
  CI on phase-branch pushes as well as PRs and main.
- Harden pause/loading/resume, queue-end behavior, user activation at source entry,
  Blob cleanup on context failure, and toolchain subscription/retry handling.
- Document equal platform priority, source priority, and separate branch/PR workflow.

## Validation

- Frontend build and lint pass.
- Frontend tests: **35 passed** across 5 files, including UI static-render checks and
  three-track switching with one audio element/engine attachment.
- Browser preview: compact layout renders; native actions correctly unavailable.
  Browser iframe layout probes at 1280×860 and 900×640 found no document horizontal
  overflow; source, EQ, and player controls fit. This does not prove native layout/audio.
- Rust tests on Windows: **22 passed, 1 network test ignored**. The first attempt could
  not discover `RC.EXE`; rerunning with the installed SDK compiler via process-local
  `RC` succeeded without changing system settings.
- Windows release build and both installer formats **pass** with the same process-local
  `RC` override. Outputs (build artifacts, not committed):
  - `src-tauri/target/release/bundle/msi/Malice_0.1.0_x64_en-US.msi`
  - `src-tauri/target/release/bundle/nsis/Malice_0.1.0_x64-setup.exe`
- Installer execution, first-launch installation of yt-dlp, and native playback are
  **not verified**. A successful build does not satisfy those manual checks.
- macOS execution: **not run** on this Windows development machine.
- npm install reports zero vulnerabilities; Node 25.7.0 emits an engine warning for
  Vitest. Use supported Node 22.12+ (22.x) or 24.x for reproducible verification.

## Acceptance gate

The native checklist in `day1-smoke-test.md` is pending on **both** operating systems.
Keep this phase unmerged until automated CI results and actual native checks have been
reviewed and the user or reviewing agent confirms acceptance. Do not begin the next
phase on this branch.

## PR outline

Title: `Priority 1: concept-aligned smoke-test foundation`

Base: `main`

Include the scope and validation above, the native checklist, and a screenshot of
the installed application when available. A browser screenshot must be labeled as
browser-only evidence. Do not label this phase fully verified while native checks
are pending.

Publishing note: GitHub CLI is not installed and the in-app browser's GitHub session is
signed out. Do not claim a PR was opened without a returned PR URL. The intended compare
URL is https://github.com/justinthebergejr/music-project/compare/main...phase/priority-1-smoke-baseline

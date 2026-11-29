# Phase branches and review

Each implementation phase gets a separate branch based on the latest accepted `main`.
Do not implement a phase directly on `main`, and do not combine later phases into the
current phase's PR.

1. Check for existing changes; do not discard somebody else's work.
2. Create a descriptive branch, e.g. `phase/priority-1-smoke-baseline`.
3. Implement that phase with tests, documentation, and explicit platform evidence.
4. Run frontend build, lint, tests, and Rust tests; verify both platform CI jobs.
5. Open a PR against `main` with the scope, results, known gaps, and manual checklist.
6. Merge only after the user or reviewing agent confirms the phase is good. An agent
   must not treat tests it could not run as passing or equate browser preview with
   real Tauri playback. The current phase requires hands-on acceptance on both OSes.
7. Start the next phase on a new branch after the previous phase is accepted/merged.

Do not auto-merge merely because a PR exists. If publishing/PR tooling is unavailable,
report the blocker and provide the branch and compare link instead of claiming a PR.

Windows and macOS are equal-priority targets. Local-file enhancements are lower
priority than the planned YouTube Music account path. Read `ui-direction.md` before
UI work and preserve the smoke-test shell as the incremental product foundation.

# Project instructions

- For any UI work, read `docs/design-system.md` and `docs/ui-direction.md`.
  The current direction combines warm grays, coral/orange-red accents, and a local-time
  greeting with the quieter toolbar, compact modules, and bottom Diagnostics.
- Keep visible UI copy functional: short labels, one heading per module, no taglines,
  roadmap narration, explanatory card paragraphs, or fabricated data. The requested
  “Good morning / afternoon / evening” greeting is intentional, not filler to remove.
- Reuse `src/App.css` tokens and the shared shell. Primary accents come from the
  shared coral palette; artwork must not replace the app's colors automatically.
  Material 3 extraction remains available as inactive infrastructure, not the current
  default. Do not invent independently themed feature panels.
- Preserve the single player/audio graph and independent canvas animation loop.
  Any future optional theme extraction belongs outside the audio animation loop.
- Windows and macOS have equal priority. Local-file enhancements are lower priority
  than the planned YouTube Music account path; do not claim sign-in already works.
- Each phase belongs on a separate branch, with a PR/review gate before merging to
  main. See `docs/contributing.md`. Do not auto-merge or claim unrun native checks pass.
- Visual design remains **in progress**; tests passing do not make it design-complete.

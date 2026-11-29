# Project instructions

- For any UI work, read `docs/design-system.md` and `docs/ui-direction.md`.
  The quiet desktop design system supersedes the original mockup's colors, oversized
  rounding, greeting, and promotional headings.
- Keep visible UI copy functional: short labels, one heading per module, no taglines,
  roadmap narration, explanatory card paragraphs, or fabricated data.
- Reuse `src/App.css` tokens and the shared shell. Primary accents come from the
  Material 3 artwork palette, with silver fallback; do not introduce fixed orange,
  pink, purple, or independently themed feature panels.
- Preserve the single player/audio graph and independent canvas animation loop.
  Theme extraction happens once per artwork change, not per audio frame.
- Windows and macOS have equal priority. Local-file enhancements are lower priority
  than the planned YouTube Music account path; do not claim sign-in already works.
- Each phase belongs on a separate branch, with a PR/review gate before merging to
  main. See `docs/contributing.md`. Do not auto-merge or claim unrun native checks pass.
- Visual design remains **in progress**; tests passing do not make it design-complete.

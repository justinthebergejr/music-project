# Current handoff

**Updated:** 2026-12-03

> **Latest:** `phase/youtube-sign-in` (stacked on the browse prototype) implements sign-in
> step 1: an isolated Google sign-in window and an in-memory Music session in Rust. The owner
> accepted the embedded-window approach. See [youtube-sign-in.md](youtube-sign-in.md) for the
> plan, what was run, and the manual checklist. No native run has been done yet. The sections
> below describe the earlier stopping point.

## Stopping point

- Paused at the owner's request after testing the Music browse prototype.
- Branch: `phase/music-browse-prototype`; latest runtime commit: `583373b`.
- This branch is stacked on `phase/youtube-account-research`, which the owner explicitly
  accepted as the prototype base without asking the agent to merge either branch.
- No merge has been performed or confirmed in this session. Fetch/check current remote
  state and PRs before continuing. Do not auto-merge.
- Windows executable: `src-tauri/target/release/malice.exe`; latest rebuild passed.
  This is a local build artifact, not a committed binary or newly built installer.
- The owner reported that the added features now appear to work fully on Windows.
  This is user-reported smoke acceptance, not a recorded case-by-case checklist.
  macOS hands-on acceptance is still unverified; visual design remains **in progress**.

## What works / what does not exist

Implemented: public song/album/playlist search, album/playlist browsing, continuation
pages, loaded-result queues, duplicate queue occurrence handling, and playback through
the existing player/EQ/visualizer.

Recent acceptance fixes: optional album-search metadata, skipping unused cover
enrichment on browse playback, retaining unevicted playback URLs, display-sized cover
requests with fallback, and silent cancellation of superseded play requests.

Latest checks: **87 frontend tests**, **39 default Rust tests passed / 5 ignored**,
**3 explicit Music live tests passed**, frontend build/lint and Windows executable build
passed. See `music-browse-review.md` for evidence, earlier failures and limitations.

**Not implemented:** Google/Music sign-in, saved-account library sync, native credential
storage, authenticated playback, remote playlist writes or a Malice cloud account.
Public browsing is not proof of any of these capabilities. Cold tracks still wait for
yt-dlp extraction and the complete download; no streaming/prefetch rewrite was made.

## Owner decisions to preserve

- Account integration remains higher priority than local-file enhancements. The owner
  selected unofficial Music feasibility work, **not** the reduced official-metadata-only
  fallback. Rust metadata adapter plus the existing player is the current architecture.
- Keep the single player/audio graph, independent animation loop, warm-gray/coral
  palette, time-of-day greeting, short functional UI copy and shared shell.
- **Liner Music Client's left sidebar** is a future design reference only. No sidebar
  redesign, screenshots or detailed interaction specification has been approved.
- The owner is reconsidering **Malice** as a name and mentioned Cider as inspiration.
  No proposed alternative was selected; do not rename the application yet.
- The owner mentioned Liner offering Discord login. We have **not inspected that
  implementation**. Discord identity does not itself authorize YouTube Music access.
  No Discord login, separate app account or cloud service has been approved.

## Next actions

1. Review current git/PR state. Finish this prototype's review gate and outstanding
   macOS acceptance before treating the phase as fully accepted across platforms.
2. Discuss/prove usable Music authentication and OS-backed session handling before
   presenting account connection as working. Read the security and feasibility notes;
   do not introduce cookie-paste onboarding or pass account tokens to yt-dlp by assumption.
3. Start the next implementation phase on its own branch after the required acceptance
   gate. Keep unrelated UI redesign/naming changes out of that phase unless requested.

Suggested Trello state, communicated to the owner but **not changed through Trello**:

- Authentication/service-restrictions research: **Done**.
- Music browse/playback prototype: **Review**, Windows user-tested; macOS/PR gate pending.
- Account feature definition: **In Progress**.
- Sign-in states, secure credential storage and account integration: **Not Started /
  Blocked**; proposed states in documentation are not implemented UI.
- Visual design: **In Progress**.

## Read next

- `AGENTS.md`, `docs/contributing.md`
- `docs/music-browse-review.md` — implementation, evidence and manual checklist
- `docs/unofficial-music-feasibility.md` — source-inspected clients and auth gates
- `docs/youtube-account-research.md` — capability/policy/storage distinctions
- `docs/architecture.md`, `docs/threat-model.md`, `docs/security-tests.md`
- `docs/design-system.md`, `docs/ui-direction.md` — mandatory for UI work
- `docs/llm-log.md` — failure/correction history

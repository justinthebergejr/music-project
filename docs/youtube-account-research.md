# YouTube account integration research

**Reviewed:** 2026-11-29

**Branch:** `phase/youtube-account-research`, based on merged `main` (`f015d31`)

**Status:** research complete; route and implementation scope need owner approval.

**Owner follow-up:** selected further unofficial Music feasibility research, not the
official metadata-only proof below. See
[unofficial Music feasibility](unofficial-music-feasibility.md) for source-inspected
clients and the revised next-step recommendation. Implementation is still gated.

This phase changes documentation only. No sign-in, credential storage, account API,
dependency, browser session, or playback behavior has been added or tested.

## Summary and recommendation

The desired product is still **a local library/playlists OR a connected YouTube Music
account**, with account integration prioritized over local-file enhancements. Research
does not establish a supported way to deliver that entire experience through Malice's
existing cached-audio/Web Audio pipeline.

Keep these separate:

1. **Google authorization:** obtaining scoped permission with the right OAuth flow.
2. **Account data:** what a particular API can read/write with that permission.
3. **Playback:** how audio can be played, and whether extraction/caching/DSP are permitted.

**Recommended next step, subject to approval:** a small, read-only **YouTube account
metadata** spike, using Desktop OAuth with PKCE and native credential stores. Prove
owned-playlist retrieval on both OSes, without sending tokens or API-returned items
to yt-dlp. This is *not* a full YouTube Music client and must not be labeled one.

Before integrating that spike into the app, decide how official-API policy requirements
will coexist with the existing research-prototype extractor. A separate adapter is a
security boundary, **not a policy exemption**. Do not silently combine official account
authorization with the current download/cache path or call the combination compliant.

If full Music library parity and account-backed audio through EQ are mandatory,
approve a separate unofficial feasibility investigation or investigate a licensed/
permitted playback source first. Do not implement a fake “connected” state while
these requirements remain unresolved.

## Options

| Route | What it provides | Limitations / decision |
|---|---|---|
| Official Google Desktop OAuth + YouTube Data API | Scoped account authorization; owned playlists and playlist items; video likes; documented APIs | Not the full Music library. No direct audio stream SDK. Recommended **metadata-only** proof after scope/policy approval. [G1–G6] |
| Official YouTube player or external YouTube/Music application | Official video player controls, or user playback on the provider's site/app | Embedded player must remain visible and satisfy provider rules. No supported raw PCM/audio-element access for Malice's EQ/analyser. Separate playback architecture decision. [G7–G8] |
| Unofficial `ytmusicapi` OAuth | Maintainer-documented Music library/playlist operations through emulated web requests | Not endorsed by Google; requires own client credentials and documents a **TV/limited-input** client flow, not the Desktop PKCE flow. Its compatibility and suitability for this desktop product are **not established**. Does not authenticate yt-dlp playback. [U1–U5] |
| Unofficial browser-session/header reuse | Can expose Music-specific library endpoints using a signed-in browser session | Broad session secrets, session rotation, account risk, and poor onboarding. Conflicts with the project's no-cookie-paste/no-credential-capture guardrails. **Not recommended** as the product sign-in flow. [U2, U6] |
| Defer account connection | Preserve current URL prototype and prioritize other agreed features while seeking permission/another provider | Does not satisfy the account goal; requires explicit owner reprioritization, not a silent switch to local-file-first development. |

No supported general-purpose public **YouTube Music account + raw-audio playback SDK**
was identified in the reviewed official documentation. This is a research finding,
not a claim that private partner arrangements cannot exist.

## Capability matrix

**Documented** means supported in the cited reference, not verified with our account.
Every authenticated feature below is **unimplemented in Malice**.

| Capability | Official YouTube Data API | Unofficial Music library client | Proposed first slice |
|---|---|---|---|
| Connect an account | Desktop OAuth; only granted scopes authorize API calls [G1–G2] | OAuth or session headers, subject to library/provider constraints [U1–U2] | Desktop OAuth only, if approved |
| Owned playlists | `playlists.list(mine=true)`; owned, not every saved playlist [G3] | `get_library_playlists()` documents library playlists [U3] | Read-only, paginated |
| Private playlist items | Properly authorized `playlistItems.list`; authorization/availability may still fail [G4] | Library/playlist methods are documented; auth-mode compatibility needs tests | Read-only within actual grant |
| Saved playlists owned by others | No full saved-Music-library enumeration established by `mine=true` | Documented Music library playlist method | Not promised |
| Liked content | `videos.list(myRating=like)`: video likes, not necessarily Music's library; documented maximum 1,000 returned videos [G5] | `get_liked_songs()` [U3] | Deferred until initial playlist proof |
| Saved songs and albums | No equivalent Music saved-song/album resources identified | `get_library_songs()` / `get_library_albums()`; library songs and likes are distinct [U3–U4] | Not promised |
| Music artists / subscriptions | YouTube channel subscriptions are not full Music artist-library semantics | Music-specific methods documented [U3] | Deferred |
| Listening history / recommendations | Watch history is not retrievable through `playlistItems.list` [G4]; no Music recommendation parity established | Library documents history methods; not verified here [U3] | Deferred; never fabricate history |
| Playlist writes / likes | Available through separate API write operations/scopes; read-only grant is insufficient | Maintainer documents write methods; still unofficial | No remote mutations |
| Personal uploaded music | YouTube video uploads are not Music uploaded-audio library parity | Upload-library methods documented [U5]; auth-mode support needs separate proof | Out of first scope |
| Premium/private/restricted playback | OAuth/Data API does not supply an arbitrary audio stream or grant new content rights | Metadata access does not prove playback access | No promise; no token forwarding |
| EQ, analyser, offline YouTube cache | No official raw-audio API identified; policy restrictions conflict with current path [G7–G8] | Library functionality is not permission to extract/cache media | Existing prototype unchanged, no account linkage |

Do not infer that “I can list the track” means “this resolver can play it.” Deleted,
private, regional, subscription-dependent, or non-embeddable items need explicit
unavailable states, not fallback credential harvesting.

## Why official sign-in does not solve playback

- YouTube API policies prohibit downloading/caching audiovisual content without prior
  written approval (III.E.1), and restrict separating/modifying audio/video, background
  players, and undocumented access (III.D.7 and III.I). These are concrete conflicts,
  not merely a generic “gray area,” when evaluating an official-API client. [G7]
- The IFrame API exposes player operations and state, not a supported handle to raw
  audio for `createMediaElementSource()`. Same-origin boundaries also prevent reaching
  into the provider's iframe. Do not proxy it or weaken CORS to recreate that access.
  The documented player has minimum visible dimensions and identity requirements;
  error 153 concerns missing Referer/equivalent client identification. [G8]
- yt-dlp's own wiki says YouTube OAuth login no longer works, and warns that using
  account cookies with extraction risks temporary or permanent account bans. Do not
  hand an API refresh/access token to the sidecar and assume it becomes a browser
  session. Do not implement cookie export as an automatic fallback. [U6]
- A Premium subscription, a successful consent screen, or permission to read a
  playlist is not permission to redistribute, download, or process its media.
- Existing `artwork.rs` uses an unauthenticated, unofficial Music metadata endpoint.
  That successful cover-art lookup does not establish a supported account API.
  Existing extractor/artwork behavior also belongs in any product-wide policy review.

This document identifies engineering/product risks, not a legal opinion or a
certification that any proposed combination is approved.

## Proposed initial account scope — not approved or implemented

If the owners accept the narrower official metadata proof:

- One connected account/channel at a time; no Malice cloud account or backend service.
- External system-browser authorization; no Google login page embedded in Tauri.
- Request `https://www.googleapis.com/auth/youtube.readonly` only when the implemented
  read-only feature needs it. No uploads, write scopes, contacts, Drive, or email/profile
  access merely to decorate the UI. Add identity scopes only with a documented need.
- Show owned playlists and their items with explicit provider identity and paging.
  Keep initial account metadata in memory rather than immediately persisting private
  library data. Do not quietly merge it into the ordinary local `library.json`.
- No playlist edits, likes mutation, full Music library sync, uploaded music,
  recommendations, or account-authenticated extraction.
- No “Play through yt-dlp” wiring from this proof. Playback remains a separate gate.
- No “fully connected to YouTube Music” label; use **YouTube** and capability-specific
  language. The actual labels depend on the route the owners choose.

For an approved unofficial experiment instead, separately prove auth-mode compatibility,
saved albums/songs, owned vs saved playlists, and account/channel selection. Packaging
Python/`ytmusicapi` would add a runtime/sidecar supply-chain obligation; a Rust port
would add maintenance of undocumented request/response formats. Neither is free
because the current app already bundles a different sidecar.

## Proposed auth and connection states

Design only. Use the current warm gray/coral shell and short labels; security consent,
privacy terms, and revocation consequences still require clear disclosure. Do not
hide required disclosures under the “no filler” visual rule.

| Internal state | Visible label / action | Required behavior |
|---|---|---|
| `disconnected` | **YouTube** / **Connect** | No authenticated calls; local playback remains available |
| `authorizing` | **Connecting…** / **Cancel** | Open system browser; keep pending flow in Rust, not JS storage |
| `restoring` | **Connecting…** | Read native store, refresh if needed, verify API capability before success |
| `connected` | verified channel/account label / **Disconnect** | Only declare supported data capabilities after a successful scoped API read |
| `refreshing` | existing identity, quiet progress | One refresh in flight; do not start parallel refresh storms |
| `offline` | **Offline** / **Retry** | Network failure alone does not mean consent was revoked |
| `reauth_required` | **Reconnect** | Refresh token invalid/revoked, grant insufficient, or session expired |
| `denied_or_cancelled` | **Connect** | Stop callback flow, clear pending secrets; never persist a late browser response |
| `provider_unavailable` | **Unavailable** / **Retry** | Distinguish quota/403/429/5xx from invalid credentials; bounded backoff |
| `storage_unavailable` | **Storage locked** / **Retry** | Fail closed; no plaintext fallback or false “remembered” connection |
| `disconnecting` | **Disconnecting…** | Cancel account work, prevent late refresh/data writes, attempt provider revocation |
| `cleanup_required` | **Cleanup required** | Native deletion/revocation failed; do not claim credentials or grant were removed |

Google account, YouTube channel, and Brand Account selection must not be conflated.
Do not treat an empty response as proof of an empty Music library. Official metadata
should identify the returned channel; avoid displaying an email we never requested.
The unofficial library FAQ specifically warns about wrong account/channel selection. [U4]

## Native credential-storage proposal

**Not implemented or tested on either OS.**

| Platform | Intended backend | Important checks |
|---|---|---|
| Windows x64 | Credential Manager, generic credential, current-user/local-machine persistence | Read/write/delete/restart, locked/unavailable store, account isolation, Unicode identifiers, cleanup failure; blob limit is 2,560 bytes [S1] |
| macOS arm64 | Native Keychain Services, app-scoped generic secret, no intentional cross-device sync | Permission denial/locked keychain, restart, unsigned dev vs installed bundle/update identity, deletion and access-control behavior [S2] |

- Keep refresh tokens in the native store; access tokens and pending PKCE secrets in
  Rust memory. Persist minimal nonsecret connection metadata separately. Never place
  tokens in React state, JS storage, `library.json`, logs, CLI args, or repository files.
- Google currently documents refresh tokens up to 512 bytes and access tokens up to
  2,048 bytes. Store the refresh token separately instead of assuming a combined JSON
  token bundle plus metadata will fit Windows' 2,560-byte blob. Check encoded byte
  length and fail closed if platform/provider limits change. [G9, S1]
- Native stores are not a defense against a compromised OS or malicious processes
  already operating with the user's privileges. Do not promise hardware-bound or
  non-extractable OAuth bearer tokens just because they are in a keychain.
- Select and pin a Rust implementation after a native spike. The current keyring
  ecosystem documentation distinguishes `keyring-core` + selected stores from the
  `keyring` 4.x wrapper; do not copy an old 3.x feature configuration blindly. No
  dependency is selected/added by this research. [S3]
- Public Desktop client IDs identify the app; they are not user secrets. A distributed
  desktop app cannot keep a bundled client secret confidential. Use PKCE; do not
  invent secrecy by encrypting a secret with a key shipped in the same binary.
  Keep downloaded client configurations and user credentials out of this public repo.
- This workspace lives under OneDrive. `.gitignore` is not protection from cloud
  synchronization, clipboard history, screenshots, or backups. Do not create auth JSON
  or cookie exports inside the workspace as a convenience.
- Only Rust account code may read the secret store. Never expose `get_token`,
  arbitrary credential read/write, raw authorization-header input, or generic
  authenticated-fetch commands to React or the sidecar.

## Operational requirements before a real connection

- Own Google Cloud project, enabled Data API, correctly registered Desktop client,
  consent configuration/test users, minimal scope, and reviewed privacy/terms pages.
  No borrowed project credentials or client impersonation. Verification requirements
  must be assessed before wider distribution. [G1–G2]
- External browser + random loopback listener + PKCE S256 + unguessable `state`;
  exact callback path/host/port, short expiry, bounded parsing, single use, cancellation,
  duplicate/mismatched callback rejection, listener teardown. Keep this separate from
  the existing media server. Do not use deprecated copy/paste OAuth callbacks. [G1]
- Google's external **Testing** consent mode normally gives a seven-day refresh-token
  lifetime for scopes beyond basic profile; do not promise a permanent login. [G9]
- Check actually granted scopes; access tokens can be opaque, not necessarily JWTs.
  Never infer privileges from a locally decoded token or a signed-in avatar.
- Single-flight refresh; bounded retry/backoff; no credential retry loops for quota
  failures. Never forward bearer headers across redirects or to image/media hosts.
- Paginate with finite limits and validate IDs/text/URLs. The read methods reviewed
  cost one quota unit per call; check current project quotas rather than hard-coding
  old search-cost assumptions. [G3–G6]
- Disconnect must immediately stop local account calls and invalidate pending work,
  attempt revocation, delete stored credentials, and purge account-scoped cached data.
  Preserve user-owned local files/playlists. If offline revocation fails, clearly say
  local disconnection does not prove the Google grant is revoked; provide Google's
  permissions page. If native deletion fails, block restoration until cleanup is
  resolved. Do not retain tokens indefinitely just to retry revocation. [G7, G9]
- Official API data has retention/refresh and deletion obligations, including
  applicable 30-day refresh/delete rules and revocation-specific deadlines. Define
  those before adding persistent account caches, not after a sync feature ships. [G7]

## Trello handoff

Under **Priority 2 — YouTube Music Account Integration**:

| Original card | Status after this phase |
|---|---|
| **Research feasible YouTube Music authentication and service restrictions.** | Research documented; owner review needed before Done |
| **Define account features: library, playlists, likes, and playback capabilities.** | In Progress: matrix/proposed first slice written; full Music vs official metadata choice pending |
| **Design sign-in, connected, expired-session, and sign-out states.** | In Progress: state/label design written; not implemented or visually verified |
| **Implement secure credential storage on both operating systems.** | Not started; this document is a proposal, not implementation |
| **Implement and test the approved account integration.** | Blocked on route/scope approval; not started |

Add these prerequisite cards:

1. **Choose account scope and playback route.** Accept reduced official metadata scope,
   commission a separate unofficial feasibility proof, or defer while seeking a
   permitted full-feature playback source. Record the decision explicitly.
2. **Prove native token storage on Windows and macOS.** Use synthetic secrets first;
   verify failure/cleanup paths and real bundle identity before handling an account.
3. **Create and review our Google OAuth project.** Owner-controlled configuration,
   correct client type, consent/test users, privacy requirements; no credentials in git.
4. **Run an isolated read-only account proof.** Only after approval: system browser,
   Desktop PKCE, owned-playlist pagination, restart/refresh, denial/cancel, disconnect.
   Verify both OSes; do not connect it to the extraction pipeline.

The first four tasks are design/research or proposed next work, not proof of a working
login. macOS hands-on smoke verification and visual design remain outstanding.

## Evidence and limits

Reviewed public vendor and maintainer documentation, plus the current code boundaries.
No Google Cloud project was created, no credentials collected, no authentication or
authenticated endpoints exercised, and no OS credential store inspected. No application
tests/builds were rerun for this docs-only phase; previous pass counts are historical,
not new account-feature test evidence. API/library documentation can change; repeat
the relevant checks before implementation. Quoted compatibility is not our validation.

## Sources

Sources accessed 2026-11-29. Google/OS vendor sources define supported behavior/policy;
unofficial maintainers describe their implementations, not Google approval.

- **G1:** [Google OAuth for desktop apps](https://developers.google.com/youtube/v3/guides/auth/installed-apps) — Desktop client, external browser, PKCE, loopback callback.
- **G2:** [Google OAuth policies](https://developers.google.com/identity/protocols/oauth2/policies) — appropriate client type, secure browsers/tokens, minimum scopes, verification.
- **G3:** [YouTube playlists.list](https://developers.google.com/youtube/v3/docs/playlists/list) — `mine` means owned; paging and quota.
- **G4:** [YouTube playlistItems.list](https://developers.google.com/youtube/v3/docs/playlistItems/list) — authorized items; history/Watch Later unavailable.
- **G5:** [YouTube videos.list](https://developers.google.com/youtube/v3/docs/videos/list) — `myRating`, paging, documented 1,000-item rating result cap.
- **G6:** [YouTube quota/compliance audits](https://developers.google.com/youtube/v3/guides/quota_and_compliance_audits) — quota configuration and audit requirements.
- **G7:** [YouTube API developer policies](https://developers.google.com/youtube/terms/developer-policies) — III.D.7, III.E.1/4, III.I; data handling, undocumented services, media restrictions.
- **G8:** [YouTube IFrame API](https://developers.google.com/youtube/iframe_api_reference) — supported controls, player visibility/size, error 153.
- **G9:** [Google OAuth overview](https://developers.google.com/identity/protocols/oauth2) — token sizes, expiry, Testing-mode seven-day refresh tokens.
- **G10:** [Google limited-input device flow](https://developers.google.com/identity/protocols/oauth2/limited-input-device) — TV/device purpose, client registration, allowed scopes; not evidence that Malice should register as a TV.
- **U1:** [ytmusicapi OAuth setup](https://ytmusicapi.readthedocs.io/en/stable/setup/oauth.html) — own client ID/secret and documented TV/limited-input flow.
- **U2:** [ytmusicapi browser authentication](https://ytmusicapi.readthedocs.io/en/stable/setup/browser.html) — session/header reuse, not a scoped desktop sign-in UX.
- **U3:** [ytmusicapi library reference](https://ytmusicapi.readthedocs.io/en/stable/reference/library.html) — Music library, likes, history, account methods.
- **U4:** [ytmusicapi FAQ](https://ytmusicapi.readthedocs.io/en/stable/faq.html) — wrong account/channel and likes versus saved-song semantics.
- **U5:** [ytmusicapi uploads reference](https://ytmusicapi.readthedocs.io/en/stable/reference/uploads.html) — documented personal upload-library surface, not proof of auth-mode compatibility.
- **U6:** [yt-dlp YouTube extractor notes](https://github.com/yt-dlp/yt-dlp/wiki/Extractors#logging-in-with-oauth) — OAuth no longer works; cookie/account-risk warnings.
- **S1:** [Microsoft CREDENTIALW](https://learn.microsoft.com/en-us/windows/win32/api/wincred/ns-wincred-credentialw) and [CredWriteW](https://learn.microsoft.com/en-us/windows/win32/api/wincred/nf-wincred-credwritew) — generic store, persistence and 2,560-byte blob limit.
- **S2:** [Apple Keychain data protection](https://support.apple.com/guide/security/keychain-data-protection-secb0694df1a/web) — tokens, access control and macOS distinctions; do not blindly apply iOS protection-class assumptions to macOS.
- **S3:** [Rust keyring ecosystem README](https://github.com/open-source-cooperative/keyring-rs) and [keyring 4.2 docs](https://docs.rs/keyring/4.2.0/keyring/) — wrapper versus core + selected native stores.

# Malice on the web

The web version is the same app in a browser. Everything the desktop app does in Rust
(search, home, library, streaming, music videos, lyrics, logos) runs in `malice-server`,
which compiles in the desktop app's own code from `src-tauri/src`. The browser calls it
with the same command names as the desktop app, as `POST /api/<command>`.

## Run it on your Mac

```sh
cd ~/Documents/music-project
npm ci
npm run build:web        # the app, built for the browser, into dist/
npm run server           # first run compiles the server (a few minutes)
```

Open http://127.0.0.1:8787. On first start the server downloads yt-dlp into
`malice-data/`, so playback is ready a few seconds later.

For working on the app itself, run `npm run server` in one terminal and
`npm run dev:web` in another, then open http://localhost:1420.

## Sign-in (google.com/device)

Signing in uses Google's device code: the app shows a code, you enter it at
google.com/device, and approve. It needs a Google OAuth client, made once:

1. Go to https://console.cloud.google.com, make a project, and enable the
   **YouTube Data API v3** (APIs & Services → Library).
2. APIs & Services → OAuth consent screen: External, fill in the app name and your
   email, and add yourself (and anyone else who will sign in) as a test user.
3. APIs & Services → Credentials → Create credentials → OAuth client ID → type
   **TVs and Limited Input devices**. Copy the client ID and secret.
4. Start the server with them:

```sh
MALICE_GOOGLE_CLIENT_ID=… MALICE_GOOGLE_CLIENT_SECRET=… npm run server
```

Without them the app works signed out (search, home, playing) and Sign in says it is
not set up.

The tokens stay in your browser (`localStorage`) and go with each request; the server
never saves them. Signing out deletes them and asks Google to revoke them. Your
library (pins, recently played) is kept in the browser too.

## Settings

| Variable | Default | |
|---|---|---|
| `MALICE_ADDR` | `127.0.0.1:8787` | Where to listen. `0.0.0.0:8787` for other devices. |
| `MALICE_WEB_DIR` | `dist` | The built app. |
| `MALICE_DATA_DIR` | `malice-data` | yt-dlp, the media cache and logos. |
| `MALICE_GOOGLE_CLIENT_ID`, `MALICE_GOOGLE_CLIENT_SECRET` | — | Sign-in. |

## Not on the web

Opening files from disk, Discord status, Last.fm, the Musixmatch token and choosing the
sound output need the desktop app, so the web version hides them. The media cache is
the server's; the browser can't clear it.

## Before putting it on Netcup

- Anyone who can reach the server can use it to play music through it. Keep it on
  `127.0.0.1` behind a reverse proxy with HTTPS and a login (or a VPN) until it has
  its own access control.
- Google sign-in needs HTTPS for anything but your own computer.
- YouTube is stricter with datacenter addresses than home ones; expect more
  "Sign in to confirm you're not a bot" failures from a VPS.

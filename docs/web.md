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

## Run it on a Linux VPS

This is how https://malice.justi.zone runs: `malice-server` as a systemd user service on
`127.0.0.1`, with Caddy in front for HTTPS and a login. The config to copy is in
[`deploy/`](../deploy).

### 1. Build

```sh
git clone https://github.com/justinthebergejr/music-project ~/music-project
cd ~/music-project
npm ci
npm run build:web
cargo build --release --manifest-path server/Cargo.toml
```

No Rust? Install it for your user only:
`curl -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal`.

If the build stops with ``linker `cc` not found``, the box has no C toolchain. Install
`gcc` (`apt install build-essential`, `pacman -S base-devel`). Without root, unpack a
[Zig](https://ziglang.org/download/) release into your home directory and use it as the
C compiler and linker:

```sh
mkdir -p ~/.local/zigcc
printf '#!/bin/sh\nexec ~/zig/zig cc -target x86_64-linux-gnu "$@"\n' > ~/.local/zigcc/cc
printf '#!/bin/sh\nexec ~/zig/zig c++ -target x86_64-linux-gnu "$@"\n' > ~/.local/zigcc/c++
printf '#!/bin/sh\nexec ~/zig/zig ar "$@"\n' > ~/.local/zigcc/ar
chmod +x ~/.local/zigcc/*
PATH=~/.local/zigcc:$PATH CC=cc CXX=c++ AR=ar \
  CARGO_TARGET_X86_64_UNKNOWN_LINUX_GNU_LINKER=~/.local/zigcc/cc \
  cargo build --release --manifest-path server/Cargo.toml
```

### 2. Run it as a service

```sh
mkdir -p ~/.config/systemd/user
cp deploy/malice.service ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now malice.service
journalctl --user -u malice -f     # expect "[web] Malice is at http://127.0.0.1:8787"
```

A user service stops when you log out unless lingering is on. An admin turns it on
once with `loginctl enable-linger <user>`.

### 3. HTTPS and a login

Point an A record at the server. Then add the block from
[`deploy/Caddyfile.example`](../deploy/Caddyfile.example) to `/etc/caddy/Caddyfile`, with
your hostname and a hash from `caddy hash-password`, and reload Caddy. Caddy gets the
certificate by itself. The login covers the app and `/api/*` alike.

If the DNS record goes through Cloudflare's proxy (orange cloud), set Cloudflare's SSL
mode to **Full (strict)**. **DNS only** also works.

### 4. Check it

```sh
curl -s -o /dev/null -w '%{http_code}\n' https://malice.example.com/            # 401
curl -s -o /dev/null -w '%{http_code}\n' -X POST https://malice.example.com/api/health  # 401
curl -s -u listener:PASSWORD https://malice.example.com/api/health -X POST -d '{}'     # {"signIn":false}
```

### YouTube and datacenter IPs

From a VPS, search, home and artist pages usually work, but playback can fail with
`yt-dlp failed: Sign in to confirm you're not a bot`. YouTube blocks many datacenter IP
ranges. This is not a bug in Malice. The fix is to send that traffic through a
residential connection, for example a SOCKS proxy on a home machine reached over SSH or
a VPN. Set `HTTPS_PROXY` (or `ALL_PROXY`) in the service, as commented in
`deploy/malice.service`. The media fetcher uses it (`stream.rs`), and yt-dlp reads the
same variables.

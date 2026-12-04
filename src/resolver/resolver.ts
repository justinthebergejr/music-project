/**
 * Fast stream resolver. This file is NOT part of the app UI bundle.
 *
 * It is built to `dist-resolver/resolver.js` (see `vite.resolver.config.ts`), embedded in
 * the Rust binary, and injected by `src-tauri/src/fast_resolver.rs` into a hidden window
 * sitting on https://www.youtube.com/robots.txt. That window has its own browser profile
 * and no Tauri IPC, so YouTube's BotGuard VM and player script never run next to the
 * app's privileged code.
 *
 * Rust → page: `window.__malice.resolve(requestNo, videoId)` via eval.
 * Page → Rust: one navigation to `https://malice-resolver.invalid/?d=<json>`, which Rust
 * intercepts and cancels. Rust validates everything it receives.
 */
import { Innertube, Platform, type Types } from 'youtubei.js/web';
import { BotGuardClient } from 'bgutils-js/botguard';
import { WebPoMinter } from 'bgutils-js/webpo';
import { buildURL, getHeaders } from 'bgutils-js/utils';
import type { WebPoSignalOutput } from 'bgutils-js/shared-types';

const REQUEST_KEY = 'O43z0dpjhgX20SCx4KAo';
const CLIENTS = ['IOS', 'ANDROID_VR', 'TV', 'WEB_EMBEDDED', 'MWEB', 'YTMUSIC', 'WEB'] as const;
const RESULT_URL = 'https://malice-resolver.invalid/';
/** Re-run BotGuard a bit before the integrity token's stated lifetime runs out. */
const SAFETY_MS = 5 * 60 * 1000;

type Result =
  | { no: number; ok: true; url: string; mime: string; size: number | null; ua: string; client: string }
  | { no: number; ok: false; error: string };

interface Ready {
  yt: Innertube;
  minter: WebPoMinter;
  expiresAt: number;
}

// The player's signature/n-parameter code has to run somewhere; this window is that place.
Platform.shim.eval = async (data: Types.BuildScriptResult) => new Function(data.output)();

let ready: Promise<Ready> | null = null;

async function init(): Promise<Ready> {
  // Bound, so library code calling the shim's fetch detached from window still works.
  const yt = await Innertube.create({ retrieve_player: true, fetch: (input, init) => fetch(input, init) });

  const challenge = await yt.getAttestationChallenge('ENGAGEMENT_TYPE_UNBOUND');
  const bg = challenge.bg_challenge;
  if (!bg) throw new Error('no BotGuard challenge');
  const interpreterUrl = bg.interpreter_url.private_do_not_access_or_else_trusted_resource_url_wrapped_value;
  // Served from www.google.com without CORS headers, so load it as a script, the way
  // YouTube's own page does, instead of fetching its text.
  await new Promise<void>((done, fail) => {
    const tag = document.createElement('script');
    tag.src = `https:${interpreterUrl}`;
    tag.onload = () => done();
    tag.onerror = () => fail(new Error('BotGuard interpreter failed to load'));
    document.head.appendChild(tag);
  });

  const client = await BotGuardClient.create({
    program: bg.program, globalName: bg.global_name, globalObject: globalThis,
  });
  const webPoSignalOutput: WebPoSignalOutput = [];
  const botguardResponse = await client.snapshot({ webPoSignalOutput });

  const response = await fetch(buildURL('GenerateIT', true), {
    method: 'POST', headers: getHeaders(), body: JSON.stringify([REQUEST_KEY, botguardResponse]),
  });
  const [integrityToken, estimatedTtlSecs, mintRefreshThreshold, websafeFallbackToken] =
    await response.json() as [string, number, number, string];
  if (!integrityToken) throw new Error('no integrity token');
  const minter = await WebPoMinter.create(
    { integrityToken, estimatedTtlSecs, mintRefreshThreshold, websafeFallbackToken }, webPoSignalOutput);

  const ttlMs = Math.max(60_000, (estimatedTtlSecs || 3600) * 1000 - SAFETY_MS);
  return { yt, minter, expiresAt: Date.now() + ttlMs };
}

async function session(): Promise<Ready> {
  if (ready) {
    const current = await ready.catch(() => null);
    if (current && current.expiresAt > Date.now()) return current;
  }
  ready = init();
  return ready;
}

/** Diagnostics: every client's answer for one video (used to tune CLIENTS). */
async function probe(videoId: string): Promise<{ client: string; url?: string; error?: string }[]> {
  const { yt, minter } = await session();
  const poToken = await minter.mintAsWebsafeString(videoId);
  const player = yt.session.player;
  if (!player) throw new Error('player unavailable');
  player.po_token = poToken;
  const out = [];
  for (const client of CLIENTS) {
    try {
      const info = await yt.getBasicInfo(videoId, { client, po_token: poToken });
      const format = info.chooseFormat({ type: 'audio', quality: 'best', format: 'any' });
      out.push({ client, url: await format.decipher(player) });
    } catch (error) {
      out.push({ client, error: error instanceof Error ? error.message.slice(0, 120) : 'failed' });
    }
  }
  return out;
}

async function resolve(no: number, videoId: string): Promise<Result> {
  if (!/^[\w-]{11}$/u.test(videoId)) return { no, ok: false, error: 'invalid video id' };
  const { yt, minter } = await session();
  // On the web, YouTube binds a fresh token to each video it plays.
  const poToken = await minter.mintAsWebsafeString(videoId);
  const player = yt.session.player;
  if (!player) throw new Error('player unavailable');
  // Stamped onto the URL as `pot` by the decipher step.
  player.po_token = poToken;
  // Clients differ in which still answer with plain (non-SABR) URLs; take the first that does.
  let lastError: unknown = null;
  for (const client of CLIENTS) {
    try {
      const info = await yt.getBasicInfo(videoId, { client, po_token: poToken });
      let format;
      try {
        format = info.chooseFormat({ type: 'audio', quality: 'best', format: 'mp4' });
      } catch {
        format = info.chooseFormat({ type: 'audio', quality: 'best', format: 'any' });
      }
      const url = await format.decipher(player);
      if (!url) throw new Error('empty URL');
      return {
        no, ok: true, url, mime: format.mime_type, client,
        size: format.content_length ? Number(format.content_length) : null,
        ua: navigator.userAgent,
      };
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error('no client returned a stream');
}

function send(result: Result): void {
  location.href = `${RESULT_URL}?d=${encodeURIComponent(JSON.stringify(result))}`;
}

declare global {
  interface Window { __malice?: { resolve: (no: number, videoId: string) => void; probe: typeof probe } }
}

window.__malice = {
  probe,
  resolve(no, videoId) {
    resolve(no, videoId).then(send, (error: unknown) => {
      // A failure may mean the token or player went stale; start over next time.
      ready = null;
      send({ no, ok: false, error: error instanceof Error ? error.message.slice(0, 200) : 'resolve failed' });
    });
  },
};

// Warm up BotGuard now, so the first track does not pay for it.
void session().then(
  () => send({ no: 0, ok: false, error: 'ready' }),
  (error: unknown) => {
    ready = null;
    send({ no: 0, ok: false, error: error instanceof Error ? error.message.slice(0, 200) : 'init failed' });
  },
);

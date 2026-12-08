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
import { Constants, Innertube, Platform, type Types } from 'youtubei.js/web';
import { BotGuardClient } from 'bgutils-js/botguard';
import { WebPoMinter } from 'bgutils-js/webpo';
import { buildURL, getHeaders } from 'bgutils-js/utils';
import type { WebPoSignalOutput } from 'bgutils-js/shared-types';

const REQUEST_KEY = 'O43z0dpjhgX20SCx4KAo';
// visionOS first: plain URLs, no JS challenge, and they stream with our range downloads.
const CLIENTS = ['VISIONOS', 'IOS', 'ANDROID_VR', 'TV', 'WEB_EMBEDDED', 'MWEB', 'YTMUSIC', 'WEB'] as const;

/**
 * The PO token minted here is a web (BotGuard) token. App clients must not carry it: an iOS
 * URL stamped with it answered 403 after the first megabyte on macOS. Web clients need it.
 */
function usesWebToken(client: string): boolean {
  return client.startsWith('WEB') || client === 'MWEB' || client === 'YTMUSIC';
}
const RESULT_URL = 'https://malice-resolver.invalid/';
/** Re-run BotGuard a bit before the integrity token's stated lifetime runs out. */
const SAFETY_MS = 5 * 60 * 1000;

type Result =
  | { no: number; ok: true; url: string; mime: string; size: number | null; ua: string; client: string; height?: number; duration?: number }
  | { no: number; ok: false; error: string };

interface Ready {
  yt: Innertube;
  minter: WebPoMinter;
  expiresAt: number;
}

// The player's signature/n-parameter code has to run somewhere; this window is that place.
// youtubei.js appends `return process("<n>", "<sp>", "<sig>");` to the whole player
// script, so every decipher would be a brand-new multi-megabyte script for V8 to compile
// and keep. That grew this window by hundreds of MB. Compile each player once and call
// its `process` with the values instead.
const PROCESS_CALL = /\nreturn process\("([^"\\]*)", "([^"\\]*)", "([^"\\]*)"\);?\s*$/u;
type Processor = (n: string, sp: string, s: string) => unknown;
const compiled = new Map<string, Processor>();
Platform.shim.eval = async (data: Types.BuildScriptResult) => {
  const call = PROCESS_CALL.exec(data.output);
  if (!call) return new Function(data.output)();
  const script = data.output.slice(0, call.index);
  let run = compiled.get(script);
  if (!run) {
    // Only the current player matters; an older one is dropped with its compiled code.
    compiled.clear();
    run = new Function(`${script}\nreturn process;`)() as Processor;
    compiled.set(script, run);
  }
  return run(call[1], call[2], call[3]);
};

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
      const token = usesWebToken(client) ? poToken : undefined;
      player.po_token = token;
      const info = await yt.getBasicInfo(videoId, token ? { client, po_token: token } : { client });
      const format = info.chooseFormat({ type: 'audio', quality: 'best', format: 'any' });
      out.push({ client, url: await format.decipher(player) });
    } catch (error) {
      out.push({ client, error: error instanceof Error ? error.message.slice(0, 120) : 'failed' });
    }
  }
  return out;
}

/**
 * googlevideo checks that a URL is fetched by the client it was issued to. The webview's
 * own user agent made iOS-client URLs answer 403 after the first chunk (seen on macOS).
 */
function userAgentFor(client: string): string {
  const known = (Constants.CLIENTS as Record<string, { USER_AGENT?: string } | undefined>)[client]?.USER_AGENT;
  return client.startsWith('WEB') || client === 'MWEB' || client === 'YTMUSIC' || !known ? navigator.userAgent : known;
}

const MAC = typeof navigator !== 'undefined' && /Mac/u.test(navigator.userAgent);

function pickVideoFormat(info: Awaited<ReturnType<Innertube['getBasicInfo']>>) {
  const all = [
    ...(info.streaming_data?.adaptive_formats ?? []),
    ...(info.streaming_data?.formats ?? []),
  ];
  const compatible = all.filter((f) => {
    if (!f.has_video || f.is_type_otf || (f.drm_families && f.drm_families.length > 0)) return false;
    const h = f.height ?? 0;
    if (h <= 0 || h > 1440) return false;
    const mime = f.mime_type ?? '';
    // WKWebView: H.264 MP4 only (YouTube's tops out at 1080p). Progressive VP9 WebM there
    // showed black frames and froze on seeks. WebView2 takes VP9 for 1440p.
    if (MAC) return h <= 1080 && mime.startsWith('video/mp4') && mime.includes('avc1');
    return (mime.startsWith('video/mp4') && mime.includes('avc1'))
      || (mime.startsWith('video/webm') && /vp0?9/u.test(mime));
  });
  compatible.sort((a, b) => {
    const hDiff = (b.height ?? 0) - (a.height ?? 0);
    if (hDiff !== 0) return hDiff;
    const aMp4 = a.mime_type.startsWith('video/mp4') ? 1 : 0;
    const bMp4 = b.mime_type.startsWith('video/mp4') ? 1 : 0;
    if (bMp4 !== aMp4) return bMp4 - aMp4;
    const aVideoOnly = a.has_audio ? 0 : 1;
    const bVideoOnly = b.has_audio ? 0 : 1;
    if (bVideoOnly !== aVideoOnly) return bVideoOnly - aVideoOnly;
    return (b.bitrate ?? 0) - (a.bitrate ?? 0);
  });
  return compatible[0] ?? null;
}

/**
 * AAC-LC (`mp4a.40.2`) first. HE-AAC (itag 139, `mp4a.40.5`) signals SBR implicitly, and
 * WebKit then reports twice the real duration and plays on past the end.
 */
function pickAudioFormat(info: Awaited<ReturnType<Innertube['getBasicInfo']>>) {
  const audio = (info.streaming_data?.adaptive_formats ?? []).filter((f) => f.has_audio && !f.has_video
    && !f.is_type_otf && !(f.drm_families && f.drm_families.length > 0));
  const lc = audio.filter((f) => (f.mime_type ?? '').startsWith('audio/mp4') && (f.mime_type ?? '').includes('mp4a.40.2'))
    .sort((a, b) => (b.bitrate ?? 0) - (a.bitrate ?? 0));
  if (lc[0]) return lc[0];
  const notHe = audio.filter((f) => !(f.mime_type ?? '').includes('mp4a.40.5'))
    .sort((a, b) => (b.bitrate ?? 0) - (a.bitrate ?? 0));
  if (notHe[0]) return notHe[0];
  return info.chooseFormat({ type: 'audio', quality: 'best', format: 'any' });
}

async function resolve(no: number, videoId: string, mode: 'audio' | 'video' = 'audio'): Promise<Result> {
  if (!/^[\w-]{11}$/u.test(videoId)) return { no, ok: false, error: 'invalid video id' };
  const { yt, minter } = await session();
  const player = yt.session.player;
  if (!player) throw new Error('player unavailable');
  // On the web, YouTube binds a fresh token to each video it plays. Only web clients use
  // it, so it is minted when the first one is reached (it is stamped onto URLs as `pot`).
  let poToken: string | null = null;
  const webToken = async () => (poToken ??= await minter.mintAsWebsafeString(videoId));
  // Clients differ in which still answer with plain (non-SABR) URLs; take the first that does.
  let lastError: unknown = null;
  let fallbackVideo: Result | null = null;
  let fallbackHeight = 0;
  for (const client of CLIENTS) {
    try {
      const token = usesWebToken(client) ? await webToken() : undefined;
      player.po_token = token;
      const info = await yt.getBasicInfo(videoId, token ? { client, po_token: token } : { client });
      if (mode === 'video') {
        const format = pickVideoFormat(info);
        if (!format) throw new Error('no compatible video format');
        const url = await format.decipher(player);
        if (!url) throw new Error('empty URL');
        const candidate: Result = {
          no, ok: true, url, mime: format.mime_type, client, height: format.height ?? 0,
          size: format.content_length ? Number(format.content_length) : null,
          ua: userAgentFor(client),
        };
        const height = format.height ?? 0;
        if (height >= 1000) return candidate; // 1920×1038 crops are full HD
        if (height > fallbackHeight) {
          fallbackVideo = candidate;
          fallbackHeight = height;
        }
        continue;
      }
      const format = pickAudioFormat(info);
      const url = await format.decipher(player);
      if (!url) throw new Error('empty URL');
      const duration = info.basic_info.duration;
      return {
        no, ok: true, url, mime: format.mime_type, client,
        duration: typeof duration === 'number' && duration > 0 ? duration : undefined,
        size: format.content_length ? Number(format.content_length) : null,
        ua: userAgentFor(client),
      };
    } catch (error) {
      lastError = error;
    }
  }
  if (fallbackVideo) return fallbackVideo;
  throw lastError instanceof Error ? lastError : new Error('no client returned a stream');
}

function send(result: Result): void {
  location.href = `${RESULT_URL}?d=${encodeURIComponent(JSON.stringify(result))}`;
}

declare global {
  interface Window { __malice?: { resolve: (no: number, videoId: string, mode?: 'audio' | 'video') => void; probe: typeof probe } }
}

window.__malice = {
  probe,
  resolve(no, videoId, mode = 'audio') {
    resolve(no, videoId, mode).then(send, (error: unknown) => {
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

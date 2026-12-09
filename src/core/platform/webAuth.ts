/**
 * Web sign-in: Google's device code (google.com/device). The server only relays the
 * exchange, because the OAuth client secret can't be in a browser; the tokens it hands
 * back are kept here, in this browser, and sent with each request. The server keeps none.
 */

const KEY = 'malice.google';
/** Renew this long before Google's expiry so a request never goes out with a dead token. */
const EARLY_MS = 60_000;

interface Saved { refreshToken: string; accessToken: string; expiresAt: number }
export interface DeviceCode { code: string; url: string }
type Listener = (state: { signedIn: boolean; device: DeviceCode | null }) => void;

const listeners = new Set<Listener>();
let device: DeviceCode | null = null;
let cancelled: (() => void) | null = null;
let refreshing: Promise<string | null> | null = null;

function read(): Saved | null {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Saved> | null;
    if (!value || typeof value.refreshToken !== 'string' || typeof value.accessToken !== 'string'
      || typeof value.expiresAt !== 'number') return null;
    return value as Saved;
  } catch { return null; }
}

function write(saved: Saved | null) {
  try {
    if (saved) localStorage.setItem(KEY, JSON.stringify(saved)); else localStorage.removeItem(KEY);
  } catch { /* private mode: signed in for this tab only */ }
  emit();
}

function emit() {
  const state = { signedIn: read() !== null, device };
  for (const listener of listeners) listener(state);
}

export function onWebAuth(listener: Listener): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export const webSignedIn = (): boolean => read() !== null;
export const webDeviceCode = (): DeviceCode | null => device;

/** Sign-in relay calls go straight to the server, never through `invoke` (no token yet). */
async function relay<T>(command: string, args: Record<string, unknown> = {}): Promise<T> {
  const response = await fetch(`/api/${command}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(args), credentials: 'same-origin',
  });
  const body = await response.json().catch(() => null) as (T & { error?: string }) | null;
  if (!response.ok || !body) throw new Error(body?.error ?? 'Sign-in unavailable');
  return body;
}

interface Tokens { status: string; accessToken?: string; refreshToken?: string; expiresIn?: number }

function keep(tokens: Tokens, refreshToken: string) {
  if (!tokens.accessToken) throw new Error('Sign-in unavailable');
  write({ refreshToken, accessToken: tokens.accessToken, expiresAt: Date.now() + (tokens.expiresIn ?? 3600) * 1000 });
}

/** A current access token, renewed first when it is about to run out; null when signed out. */
export async function accessToken(force = false): Promise<string | null> {
  const saved = read();
  if (!saved) return null;
  if (!force && saved.expiresAt - EARLY_MS > Date.now()) return saved.accessToken;
  refreshing ??= relay<Tokens>('oauth_refresh', { refreshToken: saved.refreshToken })
    .then((tokens) => { keep(tokens, tokens.refreshToken ?? saved.refreshToken); return read()?.accessToken ?? null; })
    .catch((error: unknown) => {
      // Google said no (revoked or expired): signed out. A network blip keeps the session.
      if (error instanceof Error && error.message === 'Sign-in expired') write(null);
      return null;
    })
    .finally(() => { refreshing = null; });
  return refreshing;
}

/**
 * Shows a code (through `onWebAuth`) for the listener to enter at google.com/device, then
 * waits until they approve, decline, or let it run out.
 */
export async function webSignIn(): Promise<void> {
  if (read()) throw new Error('Already connected');
  if (device) throw new Error('Sign-in already open');
  const start = await relay<{ deviceCode: string; userCode: string; verificationUrl: string; expiresIn: number; interval: number }>('oauth_start');
  device = { code: start.userCode, url: start.verificationUrl };
  emit();
  let stop = false;
  cancelled = () => { stop = true; };
  const deadline = Date.now() + start.expiresIn * 1000;
  let interval = Math.max(start.interval, 2) * 1000;
  try {
    while (!stop && Date.now() < deadline) {
      await new Promise((resolve) => window.setTimeout(resolve, interval));
      if (stop) break;
      const tokens = await relay<Tokens>('oauth_poll', { deviceCode: start.deviceCode }).catch(() => ({ status: 'pending' }) as Tokens);
      if (tokens.status === 'done') {
        if (!tokens.refreshToken) throw new Error('Sign-in unavailable');
        keep(tokens, tokens.refreshToken);
        return;
      }
      if (tokens.status === 'slow_down') interval += 5000;
      if (tokens.status === 'denied') throw new Error('Sign-in cancelled');
      if (tokens.status === 'expired') throw new Error('Sign-in timed out');
    }
    throw new Error(stop ? 'Sign-in cancelled' : 'Sign-in timed out');
  } finally {
    device = null;
    cancelled = null;
    emit();
  }
}

export function cancelWebSignIn() { cancelled?.(); }

export async function webSignOut(): Promise<void> {
  const saved = read();
  write(null);
  if (saved) await relay('oauth_revoke', { token: saved.refreshToken }).catch(() => undefined);
}

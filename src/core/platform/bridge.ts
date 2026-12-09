import { invoke as tauriInvoke, isTauri } from '@tauri-apps/api/core';
import { listen as tauriListen, type EventCallback, type UnlistenFn } from '@tauri-apps/api/event';
import { accessToken } from './webAuth';

/**
 * The one way to reach the backend. In the desktop app that is Tauri's `invoke`; in the
 * web build it is the same command, by name, as `POST /api/<command>` on malice-server,
 * with the listener's Google token. Errors reject with the message string either way.
 */
export async function invoke<T>(command: string, args: Record<string, unknown> = {}): Promise<T> {
  if (isTauri()) return tauriInvoke<T>(command, args);
  let response = await post(command, args, await accessToken());
  if (response.status === 401) {
    // The token ran out between our check and Google's: renew once and try again.
    const renewed = await accessToken(true);
    if (renewed) response = await post(command, args, renewed);
  }
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { error?: unknown } | null;
    throw typeof body?.error === 'string' ? body.error : 'Server unavailable';
  }
  if (response.headers.get('content-type')?.startsWith('application/octet-stream')) {
    return await response.arrayBuffer() as T;
  }
  return await response.json() as T;
}

/** Tauri events; the web server has none (its answers come back from each request). */
export function listen<T>(event: string, handler: EventCallback<T>): Promise<UnlistenFn> {
  if (isTauri()) return tauriListen<T>(event, handler);
  return Promise.resolve(() => undefined);
}

/** One id per tab, so a skip in one tab never stops another tab's song. */
const listener = (() => {
  try { return crypto.randomUUID(); } catch { return Math.random().toString(36).slice(2); }
})();

function post(command: string, args: Record<string, unknown>, token: string | null): Promise<Response> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json', 'X-Malice-Listener': listener };
  // Not `Authorization`: a login in front of the server (basic auth) needs that header.
  if (token) headers['X-Malice-Token'] = token;
  // `same-origin`, so the browser still sends that login, or its cookie, with each call.
  return fetch(`/api/${encodeURIComponent(command)}`, { method: 'POST', headers, body: JSON.stringify(args), credentials: 'same-origin' })
    .catch(() => { throw 'Server unavailable'; });
}

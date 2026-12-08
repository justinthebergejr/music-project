import { invoke } from './bridge';
import { listen } from './bridge';
import { safeArtworkUrl } from '../library/artwork';
import { isWeb } from './runtime';
import {
  cancelWebSignIn, onWebAuth, webDeviceCode, webSignedIn, webSignIn, webSignOut, type DeviceCode,
} from './webAuth';

/** All React knows about the account. Session material stays in Rust. */
export type AccountPhase = 'disconnected' | 'connecting' | 'connected';
/** `device`: on the web, the code to enter at google.com/device while signing in. */
export interface AccountStatus { phase: AccountPhase; device?: DeviceCode | null }
export type { DeviceCode };

const PHASES = new Set<AccountPhase>(['disconnected', 'connecting', 'connected']);
const SAFE_ERRORS = new Set([
  'Sign-in already open', 'Already connected', 'Sign-in cancelled', 'Sign-in timed out',
  'Sign-in unavailable', 'Session unavailable', 'Session too large',
  'Sign-out cleanup incomplete', 'Account unavailable', 'Account task failed', 'Account busy',
  'Sign-in is not set up on this server', 'Server unavailable',
]);

export function parseAccountStatus(raw: unknown): AccountStatus {
  if (!raw || typeof raw !== 'object' || !('phase' in raw) || !PHASES.has(raw.phase as AccountPhase)) {
    throw new Error('Account unavailable');
  }
  return { phase: raw.phase as AccountPhase };
}

export function accountError(error: unknown): string {
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  return SAFE_ERRORS.has(message) ? message : 'Account unavailable';
}

async function call(command: string): Promise<AccountStatus> {
  try {
    return parseAccountStatus(await invoke(command));
  } catch (error) {
    throw new Error(accountError(error));
  }
}

function webStatus(): AccountStatus {
  const device = webDeviceCode();
  return { phase: webSignedIn() ? 'connected' : device ? 'connecting' : 'disconnected', device };
}

async function web(work: () => Promise<void>): Promise<AccountStatus> {
  try { await work(); } catch (error) { throw new Error(accountError(error)); }
  return webStatus();
}

export const accountStatus = () => (isWeb() ? Promise.resolve(webStatus()) : call('account_status'));
export const signIn = () => (isWeb() ? web(webSignIn) : call('account_sign_in'));
export const signOut = () => (isWeb() ? web(webSignOut) : call('account_sign_out'));
export async function cancelSignIn(): Promise<void> {
  if (isWeb()) { cancelWebSignIn(); return; }
  await invoke('account_cancel_sign_in');
}

/** Display name and avatar for the profile button. Never session material. */
export interface AccountProfile { name: string | null; photoUrl: string | null }

export async function accountProfile(): Promise<AccountProfile> {
  const raw = await invoke('account_profile');
  if (!raw || typeof raw !== 'object') throw new Error('Account unavailable');
  const value = raw as Record<string, unknown>;
  return {
    name: typeof value.name === 'string' && value.name.length <= 80 ? value.name : null,
    photoUrl: safeArtworkUrl(value.photoUrl),
  };
}

export function onAccountStatus(handler: (status: AccountStatus) => void): Promise<() => void> {
  if (isWeb()) return Promise.resolve(onWebAuth(() => handler(webStatus())));
  return listen<unknown>('account://status', (event) => {
    try { handler(parseAccountStatus(event.payload)); } catch { /* ignore malformed events */ }
  });
}

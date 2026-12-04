import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';

/** All React knows about the account. Session material stays in Rust. */
export type AccountPhase = 'disconnected' | 'connecting' | 'connected';
export interface AccountStatus { phase: AccountPhase }

const PHASES = new Set<AccountPhase>(['disconnected', 'connecting', 'connected']);
const SAFE_ERRORS = new Set([
  'Sign-in already open', 'Already connected', 'Sign-in cancelled', 'Sign-in timed out',
  'Sign-in unavailable', 'Session unavailable', 'Session too large',
  'Sign-out cleanup incomplete', 'Account unavailable', 'Account task failed', 'Account busy',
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

export const accountStatus = () => call('account_status');
export const signIn = () => call('account_sign_in');
export const signOut = () => call('account_sign_out');
export async function cancelSignIn(): Promise<void> {
  await invoke('account_cancel_sign_in');
}

export function onAccountStatus(handler: (status: AccountStatus) => void): Promise<() => void> {
  return listen<unknown>('account://status', (event) => {
    try { handler(parseAccountStatus(event.payload)); } catch { /* ignore malformed events */ }
  });
}

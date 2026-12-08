import { expect, it, vi } from 'vitest';
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(), isTauri: () => true }));
import { accountError, accountProfile, parseAccountStatus } from './account';

it('accepts only the sanitized status shape', () => {
  expect(parseAccountStatus({ phase: 'connected' })).toEqual({ phase: 'connected' });
  // Extra fields are dropped, so nothing unexpected reaches React state.
  expect(parseAccountStatus({ phase: 'connected', cookie: 'SAPISID=x' })).toEqual({ phase: 'connected' });
  expect(() => parseAccountStatus({ phase: 'admin' })).toThrow('Account unavailable');
  expect(() => parseAccountStatus(null)).toThrow('Account unavailable');
});

it('passes through known errors and hides anything else', () => {
  expect(accountError('Sign-in timed out')).toBe('Sign-in timed out');
  expect(accountError(new Error('Sign-in cancelled'))).toBe('Sign-in cancelled');
  expect(accountError('cookie SAPISID=abc rejected')).toBe('Account unavailable');
  expect(accountError(42)).toBe('Account unavailable');
});

it('reads only a display name and an allowlisted avatar URL', async () => {
  const { invoke } = await import('@tauri-apps/api/core');
  vi.mocked(invoke).mockResolvedValueOnce({ name: 'Sam', photoUrl: 'https://yt3.googleusercontent.com/a', cookie: 'x' });
  expect(await accountProfile()).toEqual({ name: 'Sam', photoUrl: 'https://yt3.googleusercontent.com/a' });
  vi.mocked(invoke).mockResolvedValueOnce({ name: 7, photoUrl: 'https://evil.test/a' });
  expect(await accountProfile()).toEqual({ name: null, photoUrl: null });
});

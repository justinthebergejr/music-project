// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AccountButton } from './AccountButton';
import type { AccountPhase, AccountProfile } from '../core/platform/account';

beforeEach(() => vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true));
afterEach(() => vi.unstubAllGlobals());

async function render(phase: AccountPhase, extra: { error?: string; nativeAvailable?: boolean; profile?: AccountProfile } = {}) {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const handlers = { onConnect: vi.fn(), onCancel: vi.fn(), onDisconnect: vi.fn() };
  await act(async () => root.render(<AccountButton phase={phase} busy={false} error={extra.error ?? null}
    profile={extra.profile ?? null} nativeAvailable={extra.nativeAvailable ?? true} {...handlers} />));
  const button = container.querySelector<HTMLButtonElement>('.avatar-button')!;
  const done = async () => { await act(async () => root.unmount()); container.remove(); };
  return { container, button, handlers, done };
}

it('starts sign-in straight from the profile button when signed out', async () => {
  const view = await render('disconnected');
  expect(view.button.getAttribute('aria-label')).toBe('Sign in to YouTube Music');
  await act(async () => view.button.click());
  expect(view.handlers.onConnect).toHaveBeenCalledTimes(1);
  expect(view.container.querySelector('[role="dialog"]')).toBeNull();
  await view.done();
});

it('offers cancel while connecting', async () => {
  const view = await render('connecting');
  await act(async () => view.button.click());
  expect(view.container.textContent).toContain('Signing in…');
  await act(async () => [...view.container.querySelectorAll('button')].find((b) => b.textContent === 'Cancel')!.click());
  expect(view.handlers.onCancel).toHaveBeenCalled();
  await view.done();
});

it('shows the account photo when connected and signs out from the menu', async () => {
  const view = await render('connected', {
    profile: { name: 'Sam', photoUrl: 'https://yt3.googleusercontent.com/abc=s88' },
  });
  expect(view.button.querySelector('img')?.getAttribute('src')).toBe('https://yt3.googleusercontent.com/abc=s88');
  expect(view.button.querySelector('img')?.getAttribute('referrerpolicy')).toBe('no-referrer');
  await act(async () => view.button.click());
  expect(view.container.textContent).toContain('Sam');
  await act(async () => [...view.container.querySelectorAll('button')].find((b) => b.textContent === 'Sign out')!.click());
  expect(view.handlers.onDisconnect).toHaveBeenCalled();
  await view.done();
});

it('never renders an avatar from an unapproved host', async () => {
  const view = await render('connected', { profile: { name: 'Sam', photoUrl: 'https://evil.test/a.png' } });
  expect(view.button.querySelector('img')).toBeNull();
  expect(view.button.textContent).toBe('S');
  await view.done();
});

it('surfaces a sign-in error and is disabled outside the desktop app', async () => {
  const failed = await render('disconnected', { error: 'Sign-in timed out' });
  expect(failed.container.querySelector('[role="dialog"]')?.textContent).toContain('Sign-in timed out');
  await failed.done();
  const preview = await render('disconnected', { nativeAvailable: false });
  expect(preview.button.disabled).toBe(true);
  await preview.done();
});

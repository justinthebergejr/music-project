// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { AccountControl } from './AccountControl';
import type { AccountPhase } from '../core/platform/account';

async function render(phase: AccountPhase, extra: { error?: string; nativeAvailable?: boolean } = {}) {
  const container = document.createElement('div');
  const root = createRoot(container);
  const handlers = { onConnect: vi.fn(), onCancel: vi.fn(), onDisconnect: vi.fn() };
  await act(async () => root.render(<AccountControl phase={phase} busy={false} error={extra.error ?? null}
    nativeAvailable={extra.nativeAvailable ?? true} {...handlers} />));
  return { container, root, handlers };
}

it('shows one action per account state', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  try {
    const off = await render('disconnected');
    expect(off.container.textContent).toBe('Connect');
    await act(async () => off.container.querySelector('button')!.click());
    expect(off.handlers.onConnect).toHaveBeenCalled();

    const pending = await render('connecting');
    expect(pending.container.textContent).toBe('Connecting…Cancel');
    await act(async () => pending.container.querySelector('button')!.click());
    expect(pending.handlers.onCancel).toHaveBeenCalled();

    const on = await render('connected');
    expect(on.container.textContent).toBe('ConnectedDisconnect');
    await act(async () => on.container.querySelector('button')!.click());
    expect(on.handlers.onDisconnect).toHaveBeenCalled();

    const failed = await render('disconnected', { error: 'Sign-in timed out' });
    expect(failed.container.textContent).toContain('Sign-in timed out');

    const preview = await render('disconnected', { nativeAvailable: false });
    expect(preview.container.textContent).toBe('');
    for (const view of [off, pending, on, failed, preview]) await act(async () => view.root.unmount());
  } finally {
    vi.unstubAllGlobals();
  }
});

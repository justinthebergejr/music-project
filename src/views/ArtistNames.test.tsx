// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { ArtistNames } from './media';
import { MusicContext, type MusicActions } from './MusicContext';

it('keeps the original artist text and links only the linked names', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const open = vi.fn();
  const actions = { open } as unknown as MusicActions;
  const container = document.createElement('div');
  const root = createRoot(container);
  await act(async () => root.render(
    <MusicContext.Provider value={actions}>
      <ArtistNames text="souul, loveiswar & sudoveil" links={[{ name: 'souul', id: 'UCa' }, { name: 'loveiswar', id: 'UCb' }]} />
    </MusicContext.Provider>,
  ));
  expect(container.textContent).toBe('souul, loveiswar & sudoveil');
  const buttons = container.querySelectorAll('button');
  expect([...buttons].map((b) => b.textContent)).toEqual(['souul', 'loveiswar']);
  await act(async () => buttons[1].click());
  expect(open).toHaveBeenCalledWith(expect.objectContaining({ id: 'UCb', kind: 'artist', title: 'loveiswar' }));
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

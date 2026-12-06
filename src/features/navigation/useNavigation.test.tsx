// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { useNavigation } from './useNavigation';

it('moves back and forward and drops forward history on a new route', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  let nav!: ReturnType<typeof useNavigation>;
  function Probe() { nav = useNavigation(); return null; }
  const root = createRoot(document.createElement('div'));
  await act(async () => root.render(<Probe />));
  await act(async () => nav.go({ name: 'library', tab: 'songs' }));
  await act(async () => nav.go({ name: 'library', tab: 'songs' }));
  await act(async () => nav.go({ name: 'settings' }));
  expect(nav.route.name).toBe('settings');
  await act(async () => nav.back());
  expect(nav.route).toEqual({ name: 'library', tab: 'songs' });
  await act(async () => nav.back());
  expect(nav.canBack).toBe(false);
  await act(async () => nav.forward());
  await act(async () => nav.go({ name: 'home' }));
  expect(nav.route.name).toBe('home');
  expect(nav.canForward).toBe(false);
  await act(async () => nav.back());
  expect(nav.route).toEqual({ name: 'library', tab: 'songs' });
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

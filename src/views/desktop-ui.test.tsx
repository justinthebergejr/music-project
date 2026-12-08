// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Diagnostics } from './Diagnostics';
import { SourcePanel } from './SmokePanels';
import { SelectMenu, Status } from './media';
import { AppShell } from './AppShell';

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

it('keeps source actions in one form with URL submission and an accessible Open File icon', async () => {
  const resolve = vi.fn();
  const open = vi.fn();
  await act(async () => root.render(<SourcePanel url="https://youtube.com/watch?v=test" onUrlChange={vi.fn()}
    onResolve={resolve} onOpenLocal={open} busy={null} toolchainReady nativeAvailable />));
  expect(container.querySelector('h2')).toBeNull();
  expect(container.querySelector('input')?.placeholder).toBe('Paste YouTube URL…');
  await act(async () => { container.querySelector('form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
  await act(async () => { container.querySelector<HTMLButtonElement>('[aria-label="Open file"]')?.click(); });
  expect(resolve).toHaveBeenCalledTimes(1);
  expect(open).toHaveBeenCalledTimes(1);
});

it('keeps diagnostics out of the listening surface and closes on Escape with focus restored', async () => {
  await act(async () => root.render(<Diagnostics environment="WebView2" toolchain={null} activity={null}
    nativeAvailable onRecheck={vi.fn()}><button>Seek 80%</button></Diagnostics>));
  const details = container.querySelector('details')!;
  expect(details.open).toBe(false);
  details.open = true;
  const button = container.querySelector<HTMLButtonElement>('[aria-label="Close diagnostics"]')!;
  button.focus();
  await act(async () => { button.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
  expect(details.open).toBe(false);
  expect(document.activeElement).toBe(container.querySelector('summary'));
  details.open = true;
  await act(async () => { document.body.dispatchEvent(new Event('pointerdown', { bubbles: true })); });
  expect(details.open).toBe(false);
});

it('renders custom dropdown menus and layout-matched loading skeletons', async () => {
  const onChange = vi.fn();
  await act(async () => root.render(
    <AppShell player={null}>
      <SelectMenu label="Sort" value="recent" onChange={onChange}
        options={[{ value: 'recent', label: 'Recently added' }, { value: 'name', label: 'Name' }]} />
      <Status busy skeleton="cards" />
    </AppShell>,
  ));
  expect(container.querySelector('select')).toBeNull();
  expect(container.querySelector('[role="status"]')?.textContent).toContain('Loading…');
  expect(container.querySelectorAll('.skeleton-card').length).toBeGreaterThan(0);

  const trigger = container.querySelector<HTMLButtonElement>('.select-trigger')!;
  await act(async () => { trigger.click(); });
  expect(container.querySelector('.product-shell .dropdown-menu')).not.toBeNull();
  const options = document.body.querySelectorAll<HTMLButtonElement>('[role="option"]');
  expect(options.length).toBe(2);
  await act(async () => { options[1].click(); });
  expect(onChange).toHaveBeenCalledWith('name');
  expect(document.body.querySelector('[role="listbox"]')).toBeNull();
});

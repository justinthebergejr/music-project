// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ColorScheme } from '../../core/settings/settings';
import { CORAL_PALETTE, WHITE_PALETTE, type ArtworkPalette } from '../../core/theme/tokens';
import { AppShell } from '../../views/AppShell';
import { useAppPalette } from './useAppPalette';

const mocks = vi.hoisted(() => ({ extract: vi.fn() }));
vi.mock('../../core/theme/artwork', () => ({ extractVividPalette: mocks.extract }));
let container: HTMLDivElement;
let root: Root;

function Probe({ scheme = 'artwork', url }: { scheme?: ColorScheme; url: string | null }) {
  const palette = useAppPalette(scheme, '#b46cff', url);
  return <AppShell palette={palette} artworkInspired={scheme === 'artwork'} player={null}>{null}</AppShell>;
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  mocks.extract.mockReset();
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

it('holds the displayed accent and background until the next cover is ready, ignoring skipped covers', async () => {
  let first!: (palette: ArtworkPalette) => void;
  let second!: (palette: ArtworkPalette) => void;
  let third!: (palette: ArtworkPalette) => void;
  mocks.extract.mockImplementationOnce(() => new Promise((resolve) => { first = resolve; }))
    .mockImplementationOnce(() => new Promise((resolve) => { second = resolve; }))
    .mockImplementationOnce(() => new Promise((resolve) => { third = resolve; }));
  await act(async () => root.render(<Probe url="https://yt3.googleusercontent.com/first" />));
  const shell = container.querySelector<HTMLElement>('.product-shell')!;
  expect(shell.hasAttribute('data-ambient')).toBe(false);
  expect(shell.style.getPropertyValue('--accent')).toBe(WHITE_PALETTE.accent);
  const red = { ...WHITE_PALETTE, accent: '#ff5261', glow: 'data:image/png;base64,AA==', scrubber: '#b53c45', gradient: ['#702231', '#542531', '#863240', '#342429'] };
  await act(async () => first(red));
  const background = shell.querySelector('.shell-ambient');
  const player = shell.querySelector<HTMLElement>('.player-panel')!;
  expect(player.style.getPropertyValue('--player-glow')).toContain(red.glow);
  await act(async () => root.render(<Probe url="https://yt3.googleusercontent.com/second" />));
  const secondSignal = mocks.extract.mock.calls[1][1] as AbortSignal;
  expect(shell.hasAttribute('data-ambient')).toBe(true);
  expect(shell.style.getPropertyValue('--accent')).toBe(red.accent);
  expect(shell.style.getPropertyValue('--scrubber-accent')).toBe(red.scrubber);
  expect(shell.style.getPropertyValue('--ambient-1')).toBe(red.gradient[0]);
  await act(async () => root.render(<Probe url="https://yt3.googleusercontent.com/third" />));
  expect(secondSignal.aborted).toBe(true);
  expect(player.style.getPropertyValue('--player-glow')).toContain(red.glow);
  expect(shell.style.getPropertyValue('--accent')).toBe(red.accent);
  expect(shell.style.getPropertyValue('--ambient-1')).toBe(red.gradient[0]);
  expect(shell.querySelector('.shell-ambient')).toBe(background);
  await act(async () => third({ ...WHITE_PALETTE, accent: '#e1c64d', glow: 'data:image/png;base64,AQ==', scrubber: '#b58a34', gradient: ['#706322', '#544b25', '#867032', '#343024'] }));
  expect(shell.hasAttribute('data-ambient')).toBe(true);
  expect(shell.style.getPropertyValue('--ambient-1')).toBe('#706322');
  await act(async () => second({ ...WHITE_PALETTE, accent: '#0000ff', gradient: ['#0000ff', '#0000ff', '#0000ff', '#0000ff'] }));
  expect(shell.style.getPropertyValue('--accent')).toBe('#e1c64d');
  expect(shell.style.getPropertyValue('--scrubber-accent')).toBe('#b58a34');
  expect(player.style.getPropertyValue('--player-glow')).toContain('data:image/png;base64,AQ==');
  expect(shell.style.getPropertyValue('--ambient-1')).toBe('#706322');
  await act(async () => root.render(<Probe url={null} />));
  expect(player.style.getPropertyValue('--player-glow')).toBe('');
  expect(shell.hasAttribute('data-ambient')).toBe(false);
  expect(shell.style.getPropertyValue('--accent')).toBe(WHITE_PALETTE.accent);
  expect(shell.style.getPropertyValue('--ambient-1')).not.toBe('#706322');
  mocks.extract.mockReturnValueOnce(new Promise(() => {}));
  await act(async () => root.render(<Probe url="https://yt3.googleusercontent.com/fourth" />));
  expect(shell.style.getPropertyValue('--accent')).toBe(WHITE_PALETTE.accent);
  expect(shell.hasAttribute('data-ambient')).toBe(false);
});

it('keeps Default and Custom solid and returns to neutral if cover sampling fails', async () => {
  mocks.extract.mockRejectedValue(new Error('Artwork unavailable'));
  const url = 'https://yt3.googleusercontent.com/cover';
  await act(async () => root.render(<Probe scheme="default" url={url} />));
  const shell = container.querySelector<HTMLElement>('.product-shell')!;
  expect(shell.style.getPropertyValue('--accent')).toBe(CORAL_PALETTE.accent);
  await act(async () => root.render(<Probe scheme="custom" url={url} />));
  expect(shell.style.getPropertyValue('--accent')).toBe('#b46cff');
  expect(mocks.extract).not.toHaveBeenCalled();
  expect(shell.hasAttribute('data-ambient')).toBe(false);
  await act(async () => root.render(<Probe url={url} />));
  expect(mocks.extract).toHaveBeenCalledTimes(1);
  expect(shell.hasAttribute('data-ambient')).toBe(false);
  expect(shell.style.getPropertyValue('--accent')).toBe(WHITE_PALETTE.accent);
});

it('clears held artwork colors when leaving the scheme and after a failed replacement cover', async () => {
  const red = { ...WHITE_PALETTE, accent: '#ff5261', gradient: ['#702231', '#542531', '#863240', '#342429'] };
  mocks.extract.mockResolvedValueOnce(red);
  await act(async () => root.render(<Probe url="https://yt3.googleusercontent.com/first" />));
  const shell = container.querySelector<HTMLElement>('.product-shell')!;
  expect(shell.hasAttribute('data-ambient')).toBe(true);
  await act(async () => root.render(<Probe scheme="default" url="https://yt3.googleusercontent.com/first" />));
  expect(shell.style.getPropertyValue('--accent')).toBe(CORAL_PALETTE.accent);
  expect(shell.hasAttribute('data-ambient')).toBe(false);
  let ready!: (palette: ArtworkPalette) => void;
  mocks.extract.mockReturnValueOnce(new Promise((resolve) => { ready = resolve; }));
  await act(async () => root.render(<Probe url="https://yt3.googleusercontent.com/first" />));
  expect(shell.style.getPropertyValue('--accent')).toBe(WHITE_PALETTE.accent);
  expect(shell.hasAttribute('data-ambient')).toBe(false);
  await act(async () => ready(red));
  mocks.extract.mockRejectedValueOnce(new Error('Artwork unavailable'));
  await act(async () => root.render(<Probe url="https://yt3.googleusercontent.com/failure" />));
  expect(shell.style.getPropertyValue('--accent')).toBe(WHITE_PALETTE.accent);
  expect(shell.hasAttribute('data-ambient')).toBe(false);
});

// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SILVER_PALETTE } from '../../core/theme/palette';
import { useArtworkPalette } from './useArtworkPalette';

const mocks = vi.hoisted(() => ({ extract: vi.fn() }));
vi.mock('../../core/theme/artwork', () => ({ extractArtworkPalette: mocks.extract }));
let container: HTMLDivElement;
let root: Root;
function Probe({ url }: { url: string | null }) {
  const palette = useArtworkPalette(url);
  return <output>{palette.accent}</output>;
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

it('ignores stale extraction and resets to silver on an empty track', async () => {
  let first!: (value: typeof SILVER_PALETTE) => void;
  let second!: (value: typeof SILVER_PALETTE) => void;
  mocks.extract.mockImplementationOnce(() => new Promise((resolve) => { first = resolve; }))
    .mockImplementationOnce(() => new Promise((resolve) => { second = resolve; }));
  await act(async () => root.render(<Probe url="https://yt3.googleusercontent.com/first" />));
  const firstSignal = mocks.extract.mock.calls[0][1] as AbortSignal;
  await act(async () => root.render(<Probe url="https://yt3.googleusercontent.com/second" />));
  expect(firstSignal.aborted).toBe(true);
  await act(async () => second({ ...SILVER_PALETTE, accent: '#aabbcc' }));
  expect(container.textContent).toBe('#aabbcc');
  await act(async () => first({ ...SILVER_PALETTE, accent: '#ff0000' }));
  expect(container.textContent).toBe('#aabbcc');
  await act(async () => root.render(<Probe url={null} />));
  expect(container.textContent).toBe(SILVER_PALETTE.accent);
});

it('uses silver after extraction failure and never samples unsafe artwork', async () => {
  mocks.extract.mockRejectedValue(new Error('Decode failed'));
  await act(async () => root.render(<Probe url="https://yt3.googleusercontent.com/failure" />));
  expect(container.textContent).toBe(SILVER_PALETTE.accent);
  await act(async () => root.render(<Probe url="https://example.com/track.jpg" />));
  expect(mocks.extract).toHaveBeenCalledTimes(1);
});

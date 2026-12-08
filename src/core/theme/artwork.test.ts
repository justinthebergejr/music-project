import { afterEach, expect, it, vi } from 'vitest';
import { extractArtworkPalette, extractVividPalette } from './artwork';
import { SILVER_PALETTE } from './palette';
import { MONOCHROME_PALETTE } from './tokens';

const mocks = vi.hoisted(() => ({ read: vi.fn() }));
vi.mock('../platform/artwork', () => ({ readArtwork: mocks.read }));
afterEach(() => { vi.unstubAllGlobals(); mocks.read.mockReset(); });

function setup(width = 544) {
  const close = vi.fn();
  const bitmap = { width, height: width, close };
  const context = { drawImage: vi.fn(), getImageData: vi.fn(() => ({ data: new Uint8ClampedArray([90, 90, 90, 255]) })) };
  const canvas = { width: 0, height: 0, getContext: () => context, toDataURL: vi.fn(() => 'data:image/png;base64,AA==') };
  mocks.read.mockResolvedValue(new Uint8Array([1, 2, 3]));
  vi.stubGlobal('createImageBitmap', vi.fn(async () => bitmap));
  vi.stubGlobal('HTMLImageElement', class {});
  vi.stubGlobal('document', { createElement: vi.fn(() => canvas) });
  return { close, context, canvas };
}

it('samples a 64px canvas once and releases the decoded bitmap', async () => {
  const { close, context, canvas } = setup();
  expect(await extractArtworkPalette('https://yt3.googleusercontent.com/cover', new AbortController().signal)).toEqual(SILVER_PALETTE);
  expect(canvas.width).toBe(64);
  expect(canvas.height).toBe(64);
  expect(context.getImageData).toHaveBeenCalledExactlyOnceWith(0, 0, 64, 64);
  expect(close).toHaveBeenCalledTimes(1);
});

it('derives the cover accent and ambient colors from a single read and canvas sample', async () => {
  const { close, context, canvas } = setup();
  const palette = await extractVividPalette('https://yt3.googleusercontent.com/cover', new AbortController().signal);
  expect(palette.accent).toBe(MONOCHROME_PALETTE.accent);
  expect(palette.gradient).toHaveLength(4);
  expect(palette.glow).toBe('data:image/png;base64,AA==');
  expect(canvas.toDataURL).toHaveBeenCalledTimes(1);
  expect(mocks.read).toHaveBeenCalledTimes(1);
  expect(context.getImageData).toHaveBeenCalledTimes(1);
  expect(close).toHaveBeenCalledTimes(1);
});

it('releases a stale or oversized decoded bitmap without sampling it', async () => {
  const { close, context } = setup(5000);
  await expect(extractArtworkPalette('https://yt3.googleusercontent.com/cover', new AbortController().signal)).rejects.toThrow('dimensions');
  expect(close).toHaveBeenCalledTimes(1);
  expect(context.drawImage).not.toHaveBeenCalled();
  const cancelled = new AbortController();
  cancelled.abort();
  await expect(extractArtworkPalette('https://yt3.googleusercontent.com/cover', cancelled.signal)).rejects.toThrow('cancelled');
  expect(close).toHaveBeenCalledTimes(2);
});

import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { readArtwork } from './artwork';

const mocks = vi.hoisted(() => ({ invoke: vi.fn(), isTauri: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => mocks);
beforeEach(() => { mocks.invoke.mockReset(); mocks.isTauri.mockReturnValue(true); });
afterEach(() => vi.unstubAllGlobals());

it('uses the narrow binary artwork command and rejects unsafe URLs before IPC', async () => {
  mocks.invoke.mockResolvedValue(new Uint8Array([1, 2, 3]).buffer);
  const result = await readArtwork('https://yt3.googleusercontent.com/cover', new AbortController().signal);
  expect([...result]).toEqual([1, 2, 3]);
  expect(mocks.invoke).toHaveBeenCalledWith('artwork_read', { url: 'https://yt3.googleusercontent.com/cover' });
  await expect(readArtwork('https://localhost/private', new AbortController().signal)).rejects.toThrow('Unsupported');
  expect(mocks.invoke).toHaveBeenCalledTimes(1);
});

it('rejects oversized native responses and cancelled sampling', async () => {
  mocks.invoke.mockResolvedValue(new ArrayBuffer(2 * 1024 * 1024 + 1));
  await expect(readArtwork('https://i.ytimg.com/cover', new AbortController().signal)).rejects.toThrow('too large');
  mocks.invoke.mockResolvedValue(new ArrayBuffer(4));
  const request = new AbortController();
  request.abort();
  await expect(readArtwork('https://i.ytimg.com/cover', request.signal)).rejects.toThrow('cancelled');
});

it('uses credential-free CORS fetch in browser preview and bounds chunked bodies', async () => {
  mocks.isTauri.mockReturnValue(false);
  const fetcher = vi.fn(async () => new Response(new Uint8Array([1, 2, 3])));
  vi.stubGlobal('fetch', fetcher);
  expect((await readArtwork('https://i.ytimg.com/cover', new AbortController().signal)).length).toBe(3);
  expect(fetcher.mock.calls[0]).toEqual(['https://i.ytimg.com/cover', expect.objectContaining({ credentials: 'omit', referrerPolicy: 'no-referrer' })]);
  fetcher.mockImplementation(async () => new Response(new Uint8Array(2 * 1024 * 1024 + 1)));
  await expect(readArtwork('https://i.ytimg.com/cover', new AbortController().signal)).rejects.toThrow('too large');
});

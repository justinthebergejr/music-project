import { invoke } from './bridge';
import { hasBackend } from './runtime';
import { safeArtworkUrl } from '../library/artwork';

const MAX_BYTES = 2 * 1024 * 1024;

/** Dedicated image boundary; never a generic remote fetch command. */
export async function readArtwork(url: string, signal: AbortSignal): Promise<Uint8Array<ArrayBuffer>> {
  const safe = safeArtworkUrl(url);
  if (!safe) throw new Error('Unsupported artwork');
  let bytes: ArrayBuffer;
  if (hasBackend()) {
    bytes = await invoke<ArrayBuffer>('artwork_read', { url: safe });
  } else {
    const response = await fetch(safe, { signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (!response.ok || Number(response.headers.get('content-length')) > MAX_BYTES) throw new Error('Artwork unavailable');
    // Preview only; native transport enforces its limit while streaming.
    const reader = response.body?.getReader();
    if (!reader) throw new Error('Artwork unavailable');
    const chunks: Uint8Array[] = [];
    let length = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        length += value.byteLength;
        if (length > MAX_BYTES) throw new Error('Artwork too large');
        chunks.push(value);
      }
    } finally {
      await reader.cancel();
    }
    const joined = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) { joined.set(chunk, offset); offset += chunk.length; }
    bytes = joined.buffer;
  }
  if (signal.aborted) throw new Error('Artwork cancelled');
  if (bytes.byteLength > MAX_BYTES) throw new Error('Artwork too large');
  return new Uint8Array(bytes);
}

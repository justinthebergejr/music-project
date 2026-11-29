/** Keep aligned with sidecar.rs and both img-src policies. No arbitrary remote images. */
export const YOUTUBE_ARTWORK_HOSTS = ['i.ytimg.com', 'img.youtube.com', 'lh3.googleusercontent.com', 'yt3.googleusercontent.com'] as const;

export function safeArtworkUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 4096 || /[\s\u0000-\u001f\u007f]/u.test(value)) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443')) return null;
    return YOUTUBE_ARTWORK_HOSTS.some((host) => host === url.hostname) ? url.href : null;
  } catch {
    return null;
  }
}

/** Keep aligned with sidecar.rs and both img-src policies. No arbitrary remote images. */
export const YOUTUBE_ARTWORK_HOSTS = ['i.ytimg.com', 'img.youtube.com', 'lh3.googleusercontent.com', 'yt3.googleusercontent.com'] as const;

export function safeArtworkUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 4096 || /[\s\u0000-\u001f\u007f]/u.test(value)) return null;
  try {
    const url = new URL(value.startsWith('//') ? `https:${value}` : value);
    if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443')) return null;
    // Mirror hosts of the same CDNs (see artwork.rs): map, never widen.
    if (url.hostname === 'yt3.ggpht.com') url.hostname = 'yt3.googleusercontent.com';
    else if (/^i\d{1,2}\.ytimg\.com$/u.test(url.hostname)) url.hostname = 'i.ytimg.com';
    else if (/^lh\d{1,2}\.googleusercontent\.com$/u.test(url.hostname)) url.hostname = 'lh3.googleusercontent.com';
    return YOUTUBE_ARTWORK_HOSTS.some((host) => host === url.hostname) ? url.href : null;
  } catch {
    return null;
  }
}

/** Display-sized cover, not a search-list thumbnail. Unknown/signed URLs stay intact. */
export function highResolutionArtworkUrl(value: unknown): string | null {
  const safe = safeArtworkUrl(value);
  if (!safe) return null;
  const url = new URL(safe);
  if (!['lh3.googleusercontent.com', 'yt3.googleusercontent.com'].includes(url.hostname)
    || url.search || url.hash) return safe;
  // Channel avatars use "=s88-c-k..." sizing.
  const square = /=s(\d+)(?=-|$)/u.exec(url.pathname);
  if (square && Number(square[1]) > 0 && Number(square[1]) < 1200) {
    url.pathname = url.pathname.replace(/=s\d+(?=-|$)/u, '=s1200');
    return safeArtworkUrl(url.href);
  }
  const size = /=w(\d+)-h(\d+)(?=-|$)/u.exec(url.pathname);
  if (!size || Number(size[1]) !== Number(size[2]) || Number(size[1]) <= 0 || Number(size[1]) >= 1200) return safe;
  url.pathname = url.pathname.replace(/=w\d+-h\d+(?=-|$)/u, '=w1200-h1200');
  return safeArtworkUrl(url.href);
}

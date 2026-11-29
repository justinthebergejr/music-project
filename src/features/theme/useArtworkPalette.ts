import { useEffect, useState } from 'react';
import { safeArtworkUrl } from '../../core/library/artwork';
import { extractArtworkPalette } from '../../core/theme/artwork';
import { SILVER_PALETTE, type ArtworkPalette } from '../../core/theme/palette';

export function useArtworkPalette(artUrl: string | null): ArtworkPalette {
  const url = safeArtworkUrl(artUrl);
  const [result, setResult] = useState<{ url: string; palette: ArtworkPalette } | null>(null);
  useEffect(() => {
    if (!url) return;
    const request = new AbortController();
    void extractArtworkPalette(url, request.signal).then((palette) => {
      if (!request.signal.aborted) setResult({ url, palette });
    }).catch(() => {
      if (!request.signal.aborted) setResult({ url, palette: SILVER_PALETTE });
    });
    return () => request.abort();
  }, [url]);
  // Never render the preceding track's palette while a new image is pending.
  return url && result?.url === url ? result.palette : SILVER_PALETTE;
}

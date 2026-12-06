import { useEffect, useState } from 'react';
import { safeArtworkUrl } from '../../core/library/artwork';
import { extractArtworkGradient } from '../../core/theme/artwork';
import { NEUTRAL_GRADIENT } from '../../core/theme/palette';

/** Background colors from the cover. Neutral until sampled, and with nothing playing. */
export function useArtworkGradient(artUrl: string | null, enabled = true): readonly string[] {
  const url = enabled ? safeArtworkUrl(artUrl) : null;
  const [result, setResult] = useState<{ url: string; colors: string[] } | null>(null);
  useEffect(() => {
    if (!url) return;
    const request = new AbortController();
    void extractArtworkGradient(url, request.signal).then((colors) => {
      if (!request.signal.aborted) setResult({ url, colors });
    }).catch(() => {
      if (!request.signal.aborted) setResult({ url, colors: [...NEUTRAL_GRADIENT] });
    });
    return () => request.abort();
  }, [url]);
  return url && result?.url === url ? result.colors : NEUTRAL_GRADIENT;
}

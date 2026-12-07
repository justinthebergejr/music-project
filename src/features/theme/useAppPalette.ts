import { useEffect, useMemo, useState } from 'react';
import { safeArtworkUrl } from '../../core/library/artwork';
import type { ColorScheme } from '../../core/settings/settings';
import { extractVividPalette } from '../../core/theme/artwork';
import { CORAL_PALETTE, WHITE_PALETTE, customPalette, type ArtworkPalette } from '../../core/theme/tokens';

/**
 * The app's accent for the listener's chosen scheme. Only the explicit Cover Art Inspired
 * choice samples artwork (off the audio animation loop); it shows white while nothing plays
 * or while the new cover is still being read, never the previous song's colors.
 */
export function useAppPalette(scheme: ColorScheme, customAccent: string, artUrl: string | null): ArtworkPalette {
  const url = scheme === 'artwork' ? safeArtworkUrl(artUrl) : null;
  const [sampled, setSampled] = useState<{ url: string; palette: ArtworkPalette } | null>(null);

  useEffect(() => {
    if (!url) return;
    const request = new AbortController();
    extractVividPalette(url, request.signal).then((palette) => {
      if (!request.signal.aborted) setSampled({ url, palette });
    }, () => {
      if (!request.signal.aborted) setSampled({ url, palette: WHITE_PALETTE });
    });
    return () => request.abort();
  }, [url]);

  const custom = useMemo(() => customPalette(customAccent), [customAccent]);
  if (scheme === 'custom') return custom;
  if (scheme === 'artwork') return url && sampled?.url === url ? sampled.palette : WHITE_PALETTE;
  return CORAL_PALETTE;
}

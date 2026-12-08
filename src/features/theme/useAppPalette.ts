import { useEffect, useMemo, useState } from 'react';
import { safeArtworkUrl } from '../../core/library/artwork';
import type { ColorScheme } from '../../core/settings/settings';
import { extractVividPalette } from '../../core/theme/artwork';
import { CORAL_PALETTE, WHITE_PALETTE, customPalette, type ArtworkPalette } from '../../core/theme/tokens';

/**
 * The app's accent for the listener's chosen scheme. Only the explicit Cover Art Inspired
 * choice samples artwork (off the audio animation loop). Keep the displayed palette while
 * the next cover loads so AppShell can fade directly to its colors, without a neutral flash.
 */
export function useAppPalette(scheme: ColorScheme, customAccent: string, artUrl: string | null): ArtworkPalette {
  const url = scheme === 'artwork' ? safeArtworkUrl(artUrl) : null;
  const [sampled, setSampled] = useState<ArtworkPalette | null>(null);

  useEffect(() => {
    if (!url) {
      setSampled(null);
      return;
    }
    const request = new AbortController();
    extractVividPalette(url, request.signal).then((palette) => {
      if (!request.signal.aborted) setSampled(palette);
    }, () => {
      if (!request.signal.aborted) setSampled(WHITE_PALETTE);
    });
    return () => request.abort();
  }, [url]);

  const custom = useMemo(() => customPalette(customAccent), [customAccent]);
  if (scheme === 'custom') return custom;
  if (scheme === 'artwork') return url ? sampled ?? WHITE_PALETTE : WHITE_PALETTE;
  return CORAL_PALETTE;
}

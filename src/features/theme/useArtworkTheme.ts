import { useEffect, useState } from 'react';
import { safeArtworkUrl } from '../../core/library/artwork';
import { extractArtworkPalette, extractArtworkGradient } from '../../core/theme/artwork';
import { SILVER_PALETTE } from '../../core/theme/palette';

export interface ArtworkTheme {
  /** Primary accent color from artwork */
  accent: string;
  /** Text color to use on the accent */
  onAccent: string;
  /** Soft/muted accent for containers */
  accentSoft: string;
  /** Gradient colors for backgrounds (4 colors) */
  gradient: readonly string[];
}

/**
 * Extract a complete theme from artwork including palette and gradient
 * Updates whenever the artwork URL changes
 */
export function useArtworkTheme(artUrl: string | null, enabled = true): ArtworkTheme {
  const url = enabled ? safeArtworkUrl(artUrl) : null;
  
  const [theme, setTheme] = useState<ArtworkTheme>(() => ({
    accent: SILVER_PALETTE.accent,
    onAccent: SILVER_PALETTE.onAccent,
    accentSoft: SILVER_PALETTE.accentSoft,
    gradient: ['#3a3230', '#2a2423', '#4a3a36', '#211c1b'],
  }));

  useEffect(() => {
    if (!url) {
      // Reset to defaults when no artwork
      setTheme({
        accent: SILVER_PALETTE.accent,
        onAccent: SILVER_PALETTE.onAccent,
        accentSoft: SILVER_PALETTE.accentSoft,
        gradient: ['#3a3230', '#2a2423', '#4a3a36', '#211c1b'],
      });
      return;
    }

    const signal = new AbortController();
    let cancelled = false;

    // Extract both palette and gradient in parallel for performance
    Promise.all([
      extractArtworkPalette(url, signal.signal),
      extractArtworkGradient(url, signal.signal),
    ])
      .then(([palette, gradient]) => {
        if (!cancelled && !signal.signal.aborted) {
          setTheme({
            accent: palette.accent,
            onAccent: palette.onAccent,
            accentSoft: palette.accentSoft,
            gradient,
          });
        }
      })
      .catch(() => {
        // On error, fall back to neutral palette
        if (!cancelled && !signal.signal.aborted) {
          setTheme({
            accent: SILVER_PALETTE.accent,
            onAccent: SILVER_PALETTE.onAccent,
            accentSoft: SILVER_PALETTE.accentSoft,
            gradient: ['#3a3230', '#2a2423', '#4a3a36', '#211c1b'],
          });
        }
      });

    return () => {
      cancelled = true;
      signal.abort();
    };
  }, [url]);

  return theme;
}

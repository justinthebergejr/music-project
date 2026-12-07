import { useEffect, useState } from 'react';
import { safeArtworkUrl } from '../../core/library/artwork';
import { extractVibrantArtworkPalette, extractArtworkGradient } from '../../core/theme/artwork';
import { CORAL_PALETTE } from '../../core/theme/tokens';

/**
 * Comprehensive color theme extracted from artwork, with variations
 * for different UI elements and proper contrast ratios
 */
export interface ComprehensiveTheme {
  // Primary accent color from artwork
  accent: string;
  // Text/icon color on accent backgrounds (high contrast)
  onAccent: string;
  // Soft/muted variant for secondary elements
  accentSoft: string;
  // Darker variant for active/pressed states
  accentDark: string;
  // Lighter variant for hover states
  accentLight: string;
  // 4-color gradient for backgrounds
  gradient: readonly string[];
  // Whether artwork was available/valid
  hasArtwork: boolean;
}

/**
 * Extract comprehensive theme from artwork with multiple color variations
 * for different UI elements. Updates in real-time as track changes.
 */
export function useComprehensiveArtworkTheme(artUrl: string | null, enabled = true): ComprehensiveTheme {
  const url = enabled ? safeArtworkUrl(artUrl) : null;
  
  const [theme, setTheme] = useState<ComprehensiveTheme>(getDefaultTheme(false));

  useEffect(() => {
    if (!url) {
      setTheme(getDefaultTheme(false));
      return;
    }

    const signal = new AbortController();
    let cancelled = false;

    // Extract vibrant palette and gradient in parallel
    Promise.all([
      extractVibrantArtworkPalette(url, signal.signal),
      extractArtworkGradient(url, signal.signal),
    ])
      .then(([palette, gradient]) => {
        if (!cancelled && !signal.signal.aborted) {
          setTheme({
            accent: palette.accent,
            onAccent: palette.onAccent,
            accentSoft: palette.accentSoft,
            accentDark: palette.accentDark || darkenColor(palette.accent, 0.3),
            accentLight: palette.accentLight || lightenColor(palette.accent, 0.2),
            gradient,
            hasArtwork: true,
          });
        }
      })
      .catch(() => {
        if (!cancelled && !signal.signal.aborted) {
          setTheme(getDefaultTheme(false));
        }
      });

    return () => {
      cancelled = true;
      signal.abort();
    };
  }, [url]);

  return theme;
}

function getDefaultTheme(hasArtwork: boolean): ComprehensiveTheme {
  return {
    accent: CORAL_PALETTE.accent,
    onAccent: CORAL_PALETTE.onAccent,
    accentSoft: CORAL_PALETTE.accentSoft,
    accentDark: darkenColor(CORAL_PALETTE.accent, 0.3),
    accentLight: lightenColor(CORAL_PALETTE.accent, 0.2),
    gradient: ['#3a3230', '#2a2423', '#4a3a36', '#211c1b'],
    hasArtwork,
  };
}

/**
 * Darken a hex color by a percentage (0-1)
 */
function darkenColor(hex: string, percent: number): string {
  const num = parseInt(hex.slice(1), 16);
  const r = Math.max(0, (num >> 16) - Math.round(255 * percent));
  const g = Math.max(0, ((num >> 8) & 0x00FF) - Math.round(255 * percent));
  const b = Math.max(0, (num & 0x0000FF) - Math.round(255 * percent));
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`;
}

/**
 * Lighten a hex color by a percentage (0-1)
 */
function lightenColor(hex: string, percent: number): string {
  const num = parseInt(hex.slice(1), 16);
  const r = Math.min(255, (num >> 16) + Math.round(255 * percent));
  const g = Math.min(255, ((num >> 8) & 0x00FF) + Math.round(255 * percent));
  const b = Math.min(255, (num & 0x0000FF) + Math.round(255 * percent));
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`;
}

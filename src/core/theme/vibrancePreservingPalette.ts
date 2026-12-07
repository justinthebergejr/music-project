import { argbFromRgb, Hct, hexFromArgb } from '@material/material-color-utilities';
import { SILVER_PALETTE, type ArtworkPalette } from './tokens';

/**
 * Calculate relative luminance per WCAG
 * Returns value between 0 (darkest) and 1 (lightest)
 */
function getRelativeLuminance(hex: string): number {
  const rgb = parseInt(hex.slice(1), 16);
  const r = ((rgb >> 16) & 0xFF) / 255;
  const g = ((rgb >> 8) & 0xFF) / 255;
  const b = (rgb & 0xFF) / 255;

  const [rs, gs, bs] = [r, g, b].map(c =>
    c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
  );

  return 0.2126 * rs + 0.7152 * gs + 0.0722 * bs;
}

/**
 * Calculate contrast ratio between two colors per WCAG
 */
function getContrastRatio(hex1: string, hex2: string): number {
  const l1 = getRelativeLuminance(hex1);
  const l2 = getRelativeLuminance(hex2);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Choose best contrasting foreground color (white or near-black)
 * for a given background, following WCAG AAA standards when possible
 */
export function getBestForeground(backgroundColor: string): string {
  const whiteContrast = getContrastRatio(backgroundColor, '#FFFFFF');
  const darkContrast = getContrastRatio(backgroundColor, '#1a1a1a');

  // If white provides better contrast, use white. Otherwise use dark.
  if (whiteContrast >= darkContrast) {
    return '#FFFFFF';
  }
  return '#1a1a1a';
}

/**
 * Calculate luminance to determine if background is light or dark
 */
export function isLightBackground(hex: string): boolean {
  return getRelativeLuminance(hex) > 0.5;
}

/**
 * Extract VIBRANT color directly from artwork without excessive desaturation.
 * Preserves the original hue and saturation of the dominant colors.
 */
export function extractVibrantPalette(pixels: ArrayLike<number>): ArtworkPalette {
  const colors: { argb: number; rgb: { r: number; g: number; b: number } }[] = [];

  // Sample pixels, excluding near-black and near-white
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    const a = pixels[i + 3];
    if (a < 128) continue;

    const r = pixels[i];
    const g = pixels[i + 1];
    const b = pixels[i + 2];

    // Skip near-black and near-white
    const brightness = (r + g + b) / 3;
    if (brightness < 20 || brightness > 235) continue;

    // Convert to HCT to check saturation
    const argb = argbFromRgb(r, g, b);
    const hct = Hct.fromInt(argb);

    // Prioritize saturated colors (chroma > 20)
    if (hct.chroma > 20) {
      colors.push({ argb, rgb: { r, g, b } });
    }
  }

  if (colors.length === 0) return SILVER_PALETTE;

  // Sort by saturation (chroma) in descending order
  colors.sort((a, b) => {
    const hctA = Hct.fromInt(a.argb);
    const hctB = Hct.fromInt(b.argb);
    return hctB.chroma - hctA.chroma;
  });

  // Take the most saturated color
  const sourceHct = Hct.fromInt(colors[0].argb);
  const sourceHex = hexFromArgb(colors[0].argb);

  // Create vibrant palette while preserving saturation
  // Keep original hue and high saturation instead of using Material 3 desaturation
  const vibrantAccent = sourceHex;

  // Create a slightly lighter variant for hover (don't oversaturate)
  const lighterHct = Hct.from(
    sourceHct.hue,
    Math.min(sourceHct.chroma, 95), // Keep saturation high
    Math.min(sourceHct.tone + 15, 95) // Slightly lighter
  );
  const accentLight = hexFromArgb(lighterHct.toInt());

  // Create a slightly darker variant for pressed
  const darkerHct = Hct.from(
    sourceHct.hue,
    Math.min(sourceHct.chroma, 95), // Keep saturation high
    Math.max(sourceHct.tone - 20, 20) // Slightly darker
  );
  const accentDark = hexFromArgb(darkerHct.toInt());

  // Create soft variant with same hue but lower saturation
  const softHct = Hct.from(
    sourceHct.hue,
    Math.max(sourceHct.chroma * 0.4, 15), // Reduce saturation for soft variant
    Math.min(sourceHct.tone + 20, 90) // Lighten for soft backgrounds
  );
  const accentSoft = hexFromArgb(softHct.toInt());

  // Determine best text color based on the vibrant accent
  const onAccent = getBestForeground(vibrantAccent);

  return {
    accent: vibrantAccent,
    onAccent,
    accentSoft,
    accentDark,
    accentLight,
  };
}

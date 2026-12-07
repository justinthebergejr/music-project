import {
  argbFromHex, argbFromRgb, Hct, hexFromArgb, MaterialDynamicColors,
  QuantizerCelebi, SchemeFidelity, SchemeTonalSpot, Score,
} from '@material/material-color-utilities';

import { SILVER_PALETTE, type ArtworkPalette } from './tokens';
export { SILVER_PALETTE, type ArtworkPalette } from './tokens';

/** Fallback gradient when artwork has no usable color. */
export const NEUTRAL_GRADIENT = ['#3a3230', '#2a2423', '#4a3a36', '#211c1b'] as const;

/**
 * Four colors from the artwork for a moving background: the most prominent hues,
 * kept dark enough for white text on top.
 */
export function gradientFromPixels(pixels: ArrayLike<number>): string[] {
  const colors: number[] = [];
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    if (pixels[i + 3] >= 128) colors.push(argbFromRgb(pixels[i], pixels[i + 1], pixels[i + 2]));
  }
  if (!colors.length) return [...NEUTRAL_GRADIENT];
  const ranked = Score.score(QuantizerCelebi.quantize(colors, 64), { desired: 4, filter: false });
  const picked = ranked.map((argb, index) => {
    const hct = Hct.fromInt(argb);
    return hexFromArgb(Hct.from(hct.hue, Math.min(hct.chroma, 60), [34, 26, 40, 22][index % 4]).toInt());
  });
  while (picked.length < 4) picked.push(picked[picked.length - 1] ?? NEUTRAL_GRADIENT[picked.length]);
  return picked.slice(0, 4);
}

/** Material 3 dark Tonal Spot roles from sampled artwork, never the track title. */
export function paletteFromPixels(pixels: ArrayLike<number>): ArtworkPalette {
  const colors: number[] = [];
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    if (pixels[i + 3] >= 128) colors.push(argbFromRgb(pixels[i], pixels[i + 1], pixels[i + 2]));
  }
  if (!colors.length) return SILVER_PALETTE;
  const fallback = argbFromHex(SILVER_PALETTE.accent);
  const [source] = Score.score(QuantizerCelebi.quantize(colors, 64), {
    desired: 1, fallbackColorARGB: fallback,
  });
  if (source === fallback) return SILVER_PALETTE;
  const hct = Hct.fromInt(source);
  if (hct.chroma < 8) return SILVER_PALETTE;
  const scheme = new SchemeTonalSpot(hct, true, 0);
  return {
    accent: hexFromArgb(MaterialDynamicColors.primary.getArgb(scheme)),
    onAccent: hexFromArgb(MaterialDynamicColors.onPrimary.getArgb(scheme)),
    accentSoft: hexFromArgb(MaterialDynamicColors.primaryContainer.getArgb(scheme)),
  };
}

/**
 * Cover Art Inspired: like `paletteFromPixels`, but Fidelity keeps the cover's own hue and
 * much of its saturation, so a red cover gives a red accent rather than a pastel.
 */
export function vividPaletteFromPixels(pixels: ArrayLike<number>): ArtworkPalette {
  const colors: number[] = [];
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    if (pixels[i + 3] >= 128) colors.push(argbFromRgb(pixels[i], pixels[i + 1], pixels[i + 2]));
  }
  if (!colors.length) return SILVER_PALETTE;
  const fallback = argbFromHex(SILVER_PALETTE.accent);
  const [source] = Score.score(QuantizerCelebi.quantize(colors, 128), { desired: 1, fallbackColorARGB: fallback });
  if (source === fallback) return SILVER_PALETTE;
  const hct = Hct.fromInt(source);
  if (hct.chroma < 8) return SILVER_PALETTE;
  const scheme = new SchemeFidelity(hct, true, 0);
  return {
    accent: hexFromArgb(MaterialDynamicColors.primary.getArgb(scheme)),
    onAccent: hexFromArgb(MaterialDynamicColors.onPrimary.getArgb(scheme)),
    accentSoft: hexFromArgb(MaterialDynamicColors.primaryContainer.getArgb(scheme)),
  };
}

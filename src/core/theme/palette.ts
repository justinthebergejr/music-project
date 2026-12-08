import {
  argbFromHex, argbFromRgb, Hct, hexFromArgb, MaterialDynamicColors,
  QuantizerCelebi, SchemeTonalSpot, Score,
} from '@material/material-color-utilities';

import { SILVER_PALETTE, type ArtworkPalette } from './tokens';
export { SILVER_PALETTE, type ArtworkPalette } from './tokens';

import { artworkRolesFromPixels, NEUTRAL_GRADIENT } from './artworkRoles';
export { NEUTRAL_GRADIENT } from './artworkRoles';

/** Shared ambient roles; callers needing controls too should use vividPaletteFromPixels. */
export function gradientFromPixels(pixels: ArrayLike<number>): string[] {
  return [...(artworkRolesFromPixels(pixels).gradient ?? NEUTRAL_GRADIENT)];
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

/** Population- and vibrancy-scored artwork roles in OKLCH. */
export function vividPaletteFromPixels(pixels: ArrayLike<number>): ArtworkPalette {
  return artworkRolesFromPixels(pixels);
}

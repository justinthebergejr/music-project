import {
  argbFromHex, argbFromRgb, Hct, hexFromArgb, MaterialDynamicColors,
  QuantizerCelebi, SchemeTonalSpot, Score,
} from '@material/material-color-utilities';

export interface ArtworkPalette {
  accent: string;
  onAccent: string;
  accentSoft: string;
}

export const SILVER_PALETTE: ArtworkPalette = {
  accent: '#bdc7d3',
  onAccent: '#18212a',
  accentSoft: '#2a323c',
};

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

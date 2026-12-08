import { argbFromRgb, hexFromArgb, QuantizerCelebi } from '@material/material-color-utilities';
import { cssFromOklch, gamutMapOklch, hexFromOklch, oklchFromHex, type Oklch } from './oklch';
import { MONOCHROME_PALETTE, WHITE_PALETTE, type ArtworkPalette } from './tokens';

export const NEUTRAL_GRADIENT = ['#111111', '#090909', '#161616', '#060708'] as const;
interface DominantColor extends Oklch { share: number; score: number }
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const hueDistance = (a: number, b: number) => { const d = Math.abs(a - b) % 360; return Math.min(d, 360 - d); };

/**
 * Population-weighted clusters, not an image average or a synthetic fallback hue. Sixteen,
 * so neighbouring colors (purple stripes on black, red type on orange) are not averaged
 * into a muddy hue the cover doesn't have.
 */
export function artworkRolesFromPixels(pixels: ArrayLike<number>): ArtworkPalette {
  const opaque: number[] = [];
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    if (pixels[i + 3] >= 128) opaque.push(argbFromRgb(pixels[i], pixels[i + 1], pixels[i + 2]));
  }
  if (!opaque.length) return WHITE_PALETTE;
  const dominant: DominantColor[] = [...QuantizerCelebi.quantize(opaque, 16)].map(([argb, population]) => {
    const color = oklchFromHex(hexFromArgb(argb));
    const share = population / opaque.length;
    // Beyond vivid, extra chroma should not let a small logo outrank a broad, rich hue.
    return { ...color, share, score: Math.sqrt(share) * Math.min(color.c, 0.16) };
  });
  // Filter highlights by chroma, not a lightness ceiling: bright yellow can be lighter than 0.94.
  // Low-chroma artwork stays neutral; it never inherits Material's cool silver fallback.
  const colorful = dominant.filter(({ l, c, share }) =>
    l >= 0.18 && c >= 0.035 && share >= 0.025 && (c / l >= 0.085 || (l > 0.8 && c >= 0.055 && share >= 0.2)));
  if (!colorful.length) return { ...MONOCHROME_PALETTE, gradient: [...NEUTRAL_GRADIENT] };

  colorful.sort((a, b) => b.score - a.score);
  // Score finds the cover's main hue; within that hue the purest well-represented cluster
  // is its real color. The top cluster alone is often that hue mixed with shadow (purple
  // stripes on black read as dull mauve).
  const purest = (color: DominantColor) => colorful
    .filter((other) => hueDistance(other.h, color.h) <= 18 && other.share >= color.share * 0.25)
    .reduce((best, other) => (other.c > best.c ? other : best), color);
  const accent = purest(colorful[0]);
  // Lift dark artwork for contrast, but keep already-bright colors true to the cover.
  const primaryL = Math.max(0.82, accent.l);
  // Chroma follows the cover: a modest lift, never a floor. A floor turned beige, skin and
  // khaki covers into saturated orange and olive.
  const chroma = accent.l >= 0.82 ? accent.c : clamp(accent.c * 1.25, accent.c, 0.20);
  const primary = hexFromOklch({ l: primaryL, c: chroma, h: accent.h });
  const scrubberL = 0.69 + (primaryL - 0.82) * 1.5;
  const scrubber = hexFromOklch({ l: scrubberL, c: chroma, h: accent.h });

  const ambient: DominantColor[] = [];
  // A detail can be a useful accent without deserving a window-sized blob.
  const largestShare = Math.max(...colorful.map((color) => color.share));
  const richest = colorful
    .filter((color) => color.share >= largestShare / 6)
    .sort((a, b) => b.score * (1.75 - b.l) - a.score * (1.75 - a.l));
  for (const color of richest) {
    if (ambient.every((chosen) => hueDistance(color.h, chosen.h) >= 24)) ambient.push(purest(color));
    if (ambient.length === 3) break;
  }
  // With one hue, let the cover's dark ink break up the wash of repeated color.
  const ink = ambient.length === 1 && dominant
    .filter(({ l, c, share }) => l < 0.4 && c < 0.035 && share >= 0.05)
    .sort((a, b) => b.share - a.share)[0];
  const gradient = [0.48, 0.45, 0.35, 0.40].map((base, index) => {
    if (ink && index === 2) return cssFromOklch(ink);
    const color = ambient[index % ambient.length];
    // A dark, fully saturated version of pastel yellow reads as olive. Retain the
    // cover's relative chroma, allowing for the glass's extra saturation.
    const light = clamp((color.l - 0.68) / 0.22, 0, 1);
    const l = base + light * (base - 0.32) * 0.7;
    // Keep the cover's saturation (chroma relative to lightness), not its raw chroma: the
    // same chroma looks far stronger at the wash's low lightness, which turned beige and
    // skin tones into rust. Darker colors get a modest lift for the glass on top; pale
    // ones (shown lighter) keep less, or pastel yellow turns into mustard.
    const c = clamp((color.c / color.l) * l * (1.35 - light * 0.63), 0, 0.18);
    return cssFromOklch(gamutMapOklch({ l, c, h: color.h }));
  });
  return {
    accent: primary,
    onAccent: '#0b0c0d',
    accentSoft: hexFromOklch({ l: 0.25, c: 0.065, h: accent.h }),
    scrubber,
    gradient,
  };
}

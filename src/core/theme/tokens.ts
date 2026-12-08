export interface ArtworkPalette {
  accent: string;
  onAccent: string;
  accentSoft: string;
  /** Same extracted hue at a lower lightness for seek/volume fills. */
  scrubber?: string;
  /** Optional cover colors for the shared ambient background, published by AppShell. */
  gradient?: readonly string[];
  /** Small local copy of the sampled cover for the player glow. */
  glow?: string;
}

/** Default app identity, independent of the current album cover. */
export const CORAL_PALETTE: ArtworkPalette = {
  accent: '#ff664d',
  onAccent: '#20120e',
  accentSoft: '#49302f',
};

export const SILVER_PALETTE: ArtworkPalette = {
  accent: '#bdc7d3',
  onAccent: '#18212a',
  accentSoft: '#2a323c',
};

/** An actually neutral fallback for monochrome artwork; no cool-blue cast. */
export const MONOCHROME_PALETTE: ArtworkPalette = {
  accent: '#c4c4c4', onAccent: '#0b0c0d', accentSoft: '#222222', scrubber: '#9b9b9b',
};

/** Cover Art Inspired with nothing playing: plain white controls. */
export const WHITE_PALETTE: ArtworkPalette = {
  accent: '#f3eeeb',
  onAccent: '#171313',
  accentSoft: '#3a3534',
};

function channels(hex: string): [number, number, number] {
  const value = parseInt(hex.slice(1), 16);
  return [(value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff];
}

function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map((c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio between two `#rrggbb` colors. */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

function mix(a: string, b: string, amount: number): string {
  const x = channels(a);
  const y = channels(b);
  return `#${x.map((c, i) => Math.round(c + (y[i] - c) * amount).toString(16).padStart(2, '0')).join('')}`;
}

const DARK_TEXT = '#171313';
const LIGHT_TEXT = '#ffffff';
const SURFACE = '#28272e';

/**
 * A palette from one color the listener picked. Text on the accent is whichever of dark
 * or white reads better; a very dark pick is lifted so it still shows on the window.
 */
export function customPalette(hex: string): ArtworkPalette {
  let accent = /^#[0-9a-f]{6}$/iu.test(hex) ? hex.toLowerCase() : CORAL_PALETTE.accent;
  for (let step = 0; step < 10 && contrast(accent, SURFACE) < 3; step += 1) accent = mix(accent, '#ffffff', 0.15);
  const onAccent = contrast(accent, DARK_TEXT) >= contrast(accent, LIGHT_TEXT) ? DARK_TEXT : LIGHT_TEXT;
  return { accent, onAccent, accentSoft: mix(SURFACE, accent, 0.28) };
}

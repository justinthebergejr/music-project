export interface Oklch { l: number; c: number; h: number }

/** Oklab matrices: https://bottosson.github.io/posts/oklab/ (public-domain reference). */
export function oklchFromHex(hex: string): Oklch {
  const value = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(value >> 16) & 255, (value >> 8) & 255, value & 255].map((channel) => {
    const v = channel / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  const x = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const y = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const z = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const a = 1.9779984951 * x - 2.4285922050 * y + 0.4505937099 * z;
  const labB = 0.0259040371 * x + 0.7827717662 * y - 0.8086757660 * z;
  const c = Math.hypot(a, labB);
  return {
    l: 0.2104542553 * x + 0.7936177850 * y - 0.0040720468 * z,
    c,
    h: c < 0.00001 ? 0 : (Math.atan2(labB, a) * 180 / Math.PI + 360) % 360,
  };
}

function linearRgb({ l, c, h }: Oklch): number[] {
  const a = c * Math.cos(h * Math.PI / 180);
  const b = c * Math.sin(h * Math.PI / 180);
  const x = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const y = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const z = (l - 0.0894841775 * a - 1.2914855480 * b) ** 3;
  return [
    4.0767416621 * x - 3.3077115913 * y + 0.2309699292 * z,
    -1.2684380046 * x + 2.6097574011 * y - 0.3413193965 * z,
    -0.0041960863 * x - 0.7034186147 * y + 1.7076147010 * z,
  ];
}

/** Reduce chroma at fixed hue/lightness to fit sRGB, instead of clipping RGB channels. */
export function gamutMapOklch(color: Oklch): Oklch {
  const inGamut = (rgb: number[]) => rgb.every((v) => v >= -0.000001 && v <= 1.000001);
  if (inGamut(linearRgb(color))) return color;
  let low = 0;
  let high = color.c;
  for (let i = 0; i < 20; i += 1) {
    const c = (low + high) / 2;
    if (inGamut(linearRgb({ ...color, c }))) low = c;
    else high = c;
  }
  return { ...color, c: low };
}

export function hexFromOklch(color: Oklch): string {
  const rgb = linearRgb(gamutMapOklch(color));
  return `#${rgb.map((v) => {
    const encoded = v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055;
    return Math.round(Math.max(0, Math.min(1, encoded)) * 255).toString(16).padStart(2, '0');
  }).join('')}`;
}

export function cssFromOklch({ l, c, h }: Oklch): string {
  return `oklch(${l.toFixed(3)} ${c.toFixed(5)} ${h.toFixed(1)})`;
}

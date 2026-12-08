import { describe, expect, it } from 'vitest';
import { argbFromHex, Contrast, Hct } from '@material/material-color-utilities';
import { gradientFromPixels, NEUTRAL_GRADIENT, paletteFromPixels, SILVER_PALETTE } from './palette';
import { CORAL_PALETTE, MONOCHROME_PALETTE, contrast } from './tokens';
import { oklchFromHex } from './oklch';

function pixels(r: number, g: number, b: number, alpha = 255) {
  return new Uint8ClampedArray(Array.from({ length: 64 }, () => [r, g, b, alpha]).flat());
}

describe('Material 3 artwork palette', () => {
  it('keeps the restored coral app controls readable', () => {
    expect(Contrast.ratioOfTones(
      Hct.fromInt(argbFromHex(CORAL_PALETTE.onAccent)).tone,
      Hct.fromInt(argbFromHex(CORAL_PALETTE.accent)).tone,
    )).toBeGreaterThan(4.5);
  });
  it('uses silver for empty, transparent, and monochrome artwork', () => {
    expect(paletteFromPixels([])).toEqual(SILVER_PALETTE);
    expect(paletteFromPixels(pixels(255, 0, 0, 0))).toEqual(SILVER_PALETTE);
    expect(paletteFromPixels(pixels(95, 95, 95))).toEqual(SILVER_PALETTE);
  });

  it('derives distinct tonal accents from actual artwork pixels', () => {
    const red = paletteFromPixels(pixels(200, 40, 30));
    const blue = paletteFromPixels(pixels(25, 70, 210));
    expect(red).not.toEqual(blue);
    expect(red).not.toEqual(SILVER_PALETTE);
    expect(Hct.fromInt(argbFromHex(red.accent)).tone).toBeCloseTo(80, 0);
    expect(Hct.fromInt(argbFromHex(blue.accent)).tone).toBeCloseTo(80, 0);
  });

  it('keeps active control text legible against the accent', () => {
    for (const palette of [SILVER_PALETTE, paletteFromPixels(pixels(30, 150, 75)), paletteFromPixels(pixels(210, 80, 130))]) {
      const foreground = Hct.fromInt(argbFromHex(palette.onAccent)).tone;
      const background = Hct.fromInt(argbFromHex(palette.accent)).tone;
      expect(Contrast.ratioOfTones(foreground, background)).toBeGreaterThan(7);
    }
  });
});

function cover(parts: { rgb: [number, number, number]; count: number }[]) {
  return new Uint8ClampedArray(parts.flatMap(({rgb, count}) => Array.from({length: count}, () => [...rgb, 255]).flat()));
}

it('keeps earthy green/gold artwork warm despite gray areas and a blue speck', async () => {
  const { vividPaletteFromPixels } = await import('./palette');
  const palette = vividPaletteFromPixels(cover([
    {rgb:[40,70,35],count:350}, {rgb:[71,86,36],count:200},
    {rgb:[168,127,42],count:180}, {rgb:[100,97,91],count:150},
    {rgb:[15,19,14],count:100}, {rgb:[38,66,120],count:20},
  ]));
  const primary = oklchFromHex(palette.accent);
  const scrubber = oklchFromHex(palette.scrubber!);
  expect(primary.h).toBeGreaterThan(60);
  expect(primary.h).toBeLessThan(160);
  expect(primary.c).toBeGreaterThan(0.08);
  expect(primary.l).toBeCloseTo(0.82, 2);
  expect(scrubber.l).toBeCloseTo(0.69, 2);
  expect(scrubber.h).toBeCloseTo(primary.h, 0);
  expect(contrast(palette.accent, palette.onAccent)).toBeGreaterThan(7);
  const ambient = palette.gradient!.map((color) => color.match(/oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)/)!.slice(1).map(Number));
  expect(ambient).toHaveLength(4);
  expect(new Set(ambient.map((color) => color[2])).size).toBeGreaterThanOrEqual(2);
  expect(Math.max(...ambient.map(([l]) => l))).toBeCloseTo(0.48, 2);
  for (const [l,c,h] of ambient) {
    expect(l).toBeGreaterThanOrEqual(0.35);
    expect(l).toBeLessThanOrEqual(0.48);
    // Deep amber/green need lower absolute chroma to stay in gamut at these lightnesses.
    expect(c / l).toBeGreaterThan(0.13);
    expect(c).toBeLessThanOrEqual(0.20);
    expect(h).toBeGreaterThan(60);
    expect(h).toBeLessThan(160);
  }
});

it('keeps a small saturated blue logo from taking over a forest and gold cover', async () => {
  const { vividPaletteFromPixels } = await import('./palette');
  const palette = vividPaletteFromPixels(cover([
    { rgb: [40, 70, 35], count: 420 }, { rgb: [168, 127, 42], count: 200 },
    { rgb: [100, 97, 91], count: 330 }, { rgb: [0, 0, 255], count: 50 },
  ]));
  for (const fill of [palette.accent, palette.scrubber!]) {
    const { h } = oklchFromHex(fill);
    expect(h).toBeGreaterThan(60);
    expect(h).toBeLessThan(160);
  }
  for (const blob of palette.gradient!) {
    const hue = Number(blob.split(' ')[2].replace(')', ''));
    expect(hue).toBeGreaterThan(60);
    expect(hue).toBeLessThan(160);
  }
});

it('scores a prominent vibrant gold over a much larger dull gray area', async () => {
  const { vividPaletteFromPixels } = await import('./palette');
  const palette = vividPaletteFromPixels(cover([
    {rgb:[90,90,90],count:800}, {rgb:[180,128,35],count:120}, {rgb:[30,74,34],count:80},
  ]));
  const source = oklchFromHex('#b48023');
  expect(oklchFromHex(palette.accent).h).toBeCloseTo(source.h, 0);
  expect(palette.accent).not.toBe(MONOCHROME_PALETTE.accent);
});

it('keeps monochrome artwork neutral instead of turning cool shadows or tiny blue specks into the theme', async () => {
  const { vividPaletteFromPixels } = await import('./palette');
  const palette = vividPaletteFromPixels(cover([
    {rgb:[128,122,118],count:700}, {rgb:[18,20,30],count:280}, {rgb:[30,60,220],count:20},
  ]));
  expect(palette).toEqual({...MONOCHROME_PALETTE, gradient:[...NEUTRAL_GRADIENT]});
  expect(oklchFromHex(palette.accent).c).toBeLessThan(0.001);
  expect(gradientFromPixels(pixels(255,0,0,0))).toEqual(NEUTRAL_GRADIENT);
});

it('preserves actual blue and brown hues and separates primary and scrubber lightness', async () => {
  const { vividPaletteFromPixels } = await import('./palette');
  for (const rgb of [[35,90,210], [150,105,70], [30,150,75], [210,30,40]] as const) {
    const sourceHex = '#' + rgb.map((channel) => channel.toString(16).padStart(2,'0')).join('');
    const palette = vividPaletteFromPixels(pixels(rgb[0], rgb[1], rgb[2]));
    const primary = oklchFromHex(palette.accent);
    const source = oklchFromHex(sourceHex);
    // Quantization and 8-bit output can round the hue by roughly one degree.
    expect(Math.abs(primary.h - source.h)).toBeLessThan(2);
    expect(primary.l).toBeCloseTo(0.82, 2);
    expect(oklchFromHex(palette.scrubber!).l).toBeCloseTo(0.69, 2);
    expect(contrast(palette.accent, palette.onAccent)).toBeGreaterThan(7);
    expect(new Set(palette.gradient).size).toBe(4);
  }
});

it('keeps the pale yellow paper and dark ink of a two-tone cover distinct', async () => {
  const { vividPaletteFromPixels } = await import('./palette');
  const palette = vividPaletteFromPixels(cover([
    { rgb: [255, 237, 140], count: 740 }, { rgb: [33, 29, 26], count: 160 },
    { rgb: [252, 218, 26], count: 100 },
  ]));
  const paper = oklchFromHex('#ffed8c');
  const primary = oklchFromHex(palette.accent);
  const slider = oklchFromHex(palette.scrubber!);
  expect(primary.l).toBeCloseTo(paper.l, 2);
  expect(primary.c).toBeCloseTo(paper.c, 2);
  expect(Math.abs(primary.h - paper.h)).toBeLessThan(2);
  expect(Math.abs(slider.h - paper.h)).toBeLessThan(2);
  expect(slider.l).toBeGreaterThan(0.82);
  expect(slider.l).toBeLessThan(primary.l);
  const blobs = palette.gradient!.map((blob) => blob.slice(6, -1).split(' ').map(Number));
  expect(blobs.some(([l, c]) => l < 0.4 && c < 0.035)).toBe(true);
  expect(blobs.some(([l, c]) => l > 0.55 && c > 0.04 && c < 0.09)).toBe(true);
});

it('retains bright pastels above the old white-highlight cutoff', async () => {
  const { vividPaletteFromPixels } = await import('./palette');
  for (const [r, g, b] of [[255, 250, 155], [202, 255, 224]]) {
    const palette = vividPaletteFromPixels(pixels(r, g, b));
    expect(oklchFromHex(palette.accent).l).toBeGreaterThan(0.94);
    expect(oklchFromHex(palette.accent).c).toBeGreaterThan(0.05);
  }
});

it('keeps a muted beige cover muted instead of turning it saturated orange', async () => {
  const { vividPaletteFromPixels } = await import('./palette');
  const palette = vividPaletteFromPixels(cover([
    { rgb: [214, 184, 150], count: 700 }, { rgb: [120, 96, 74], count: 300 },
  ]));
  const beige = oklchFromHex('#d6b896');
  const brown = oklchFromHex('#78604a');
  expect(oklchFromHex(palette.accent).c).toBeLessThanOrEqual(beige.c * 1.26);
  // Every wash keeps roughly the cover's own saturation (chroma relative to lightness).
  const coverSaturation = Math.max(beige.c / beige.l, brown.c / brown.l);
  const blobs = palette.gradient!.map((blob) => blob.slice(6, -1).split(' ').map(Number));
  for (const [l, c] of blobs) expect(c / l).toBeLessThanOrEqual(coverSaturation * 1.36);
});

it('takes the purest cluster of the main hue, not the one mixed with shadow', async () => {
  const { vividPaletteFromPixels } = await import('./palette');
  const palette = vividPaletteFromPixels(cover([
    { rgb: [70, 40, 95], count: 600 }, { rgb: [110, 40, 170], count: 250 }, { rgb: [10, 8, 12], count: 150 },
  ]));
  const pure = oklchFromHex('#6e28aa');
  const muddy = oklchFromHex('#46285f');
  const accent = oklchFromHex(palette.accent);
  expect(Math.abs(accent.h - pure.h)).toBeLessThan(6);
  const blobs = palette.gradient!.map((blob) => blob.slice(6, -1).split(' ').map(Number));
  expect(Math.max(...blobs.map(([l, c]) => c / l))).toBeGreaterThan((muddy.c / muddy.l) * 1.15);
});

import { describe, expect, it } from 'vitest';
import { argbFromHex, Contrast, Hct } from '@material/material-color-utilities';
import { paletteFromPixels, SILVER_PALETTE } from './palette';
import { CORAL_PALETTE } from './tokens';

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

it('Cover Art Inspired keeps a bold, readable accent instead of a near-white pastel', async () => {
  const { vividPaletteFromPixels } = await import('./palette');
  const { contrast } = await import('./tokens');
  const red = new Uint8ClampedArray(64 * 64 * 4);
  for (let i = 0; i < red.length; i += 4) { red[i] = 210; red[i + 1] = 30; red[i + 2] = 40; red[i + 3] = 255; }
  const palette = vividPaletteFromPixels(red);
  const value = parseInt(palette.accent.slice(1), 16);
  const [r, g, b] = [(value >> 16) & 255, (value >> 8) & 255, value & 255];
  expect(r).toBeGreaterThan(g + 60);
  expect(r).toBeGreaterThan(b + 60);
  expect(contrast(palette.accent, '#ffffff')).toBeGreaterThan(1.6);
  expect(contrast(palette.accent, palette.onAccent)).toBeGreaterThanOrEqual(3);
});

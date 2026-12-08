import { expect, it } from 'vitest';
import { gamutMapOklch, hexFromOklch, oklchFromHex } from './oklch';

it('matches reference sRGB red in OKLCH and round-trips primary/neutral colors', () => {
  const red = oklchFromHex('#ff0000');
  expect(red.l).toBeCloseTo(0.627955, 5);
  expect(red.c).toBeCloseTo(0.257683, 5);
  expect(red.h).toBeCloseTo(29.2339, 3);
  for (const hex of ['#000000', '#ffffff', '#ff0000', '#00ff00', '#0000ff', '#2a4623', '#a87f2a', '#888888']) {
    expect(hexFromOklch(oklchFromHex(hex))).toBe(hex);
  }
});

it('gamut-maps bright accents without clipping them to a different hue', () => {
  for (const h of [30, 85, 140, 265]) {
    const mapped = oklchFromHex(hexFromOklch({l:0.82, c:0.35, h}));
    expect(mapped.l).toBeCloseTo(0.82, 2);
    expect(mapped.h).toBeCloseTo(h, 0);
    expect(mapped.c).toBeLessThan(0.35);
  }
});

it('keeps dark amber amber instead of clipping it into red', () => {
  const mapped = gamutMapOklch({ l: 0.22, c: 0.18, h: 82 });
  expect(mapped.h).toBe(82);
  expect(mapped.l).toBe(0.22);
  expect(mapped.c).toBeLessThan(0.18);
  expect(mapped.c / mapped.l).toBeGreaterThan(0.13);
  expect(oklchFromHex(hexFromOklch(mapped)).h).toBeGreaterThan(75);
});

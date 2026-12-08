import { expect, it } from 'vitest';
import { contrast, customPalette } from './tokens';

it('picks readable text on a custom accent and lifts colors too dark for the window', () => {
  for (const hex of ['#ff664d', '#2ec4b6', '#f3eeeb', '#5b8cff', '#ffc145']) {
    const palette = customPalette(hex);
    expect(contrast(palette.accent, palette.onAccent)).toBeGreaterThanOrEqual(4.5);
  }
  const dark = customPalette('#101010');
  expect(contrast(dark.accent, '#1f1a19')).toBeGreaterThanOrEqual(3);
  expect(customPalette('not a color').accent).toBe('#ff664d');
});

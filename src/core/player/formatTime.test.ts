import { describe, expect, it } from 'vitest';
import { formatTime } from './formatTime';

describe('formatTime', () => {
  it('formats zero, negative, and non-finite input as 0:00', () => {
    expect(formatTime(0)).toBe('0:00');
    expect(formatTime(-5)).toBe('0:00');
    expect(formatTime(Number.NaN)).toBe('0:00');
    expect(formatTime(Number.POSITIVE_INFINITY)).toBe('0:00');
    expect(formatTime(Number.NEGATIVE_INFINITY)).toBe('0:00');
  });

  it('formats sub-hour durations as m:ss', () => {
    expect(formatTime(1)).toBe('0:01');
    expect(formatTime(59.9)).toBe('0:59');
    expect(formatTime(60)).toBe('1:00');
    expect(formatTime(61)).toBe('1:01');
    expect(formatTime(599)).toBe('9:59');
    expect(formatTime(3599)).toBe('59:59');
  });

  it('formats one hour and longer as h:mm:ss', () => {
    expect(formatTime(3600)).toBe('1:00:00');
    expect(formatTime(3601)).toBe('1:00:01');
    expect(formatTime(3661)).toBe('1:01:01');
    expect(formatTime(3907)).toBe('1:05:07');
    expect(formatTime(7200)).toBe('2:00:00');
    expect(formatTime(86399)).toBe('23:59:59');
    expect(formatTime(36000)).toBe('10:00:00');
  });

  it('floors fractional seconds instead of rounding up', () => {
    expect(formatTime(59.999)).toBe('0:59');
    expect(formatTime(3599.999)).toBe('59:59');
    expect(formatTime(3600.999)).toBe('1:00:00');
  });
});

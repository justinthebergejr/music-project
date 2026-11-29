// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { Greeting, greetingForHour } from './Greeting';

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it.each([
  [0, 'Good morning'], [11, 'Good morning'],
  [12, 'Good afternoon'], [17, 'Good afternoon'],
  [18, 'Good evening'], [23, 'Good evening'],
])('uses the local-time greeting at hour %i', (hour, text) => {
  expect(greetingForHour(Number(hour))).toBe(text);
});

it('updates the greeting when the app stays open into the evening', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.setSystemTime(new Date(2026, 10, 29, 17, 59));
  const container = document.createElement('div');
  const root = createRoot(container);
  try {
    await act(async () => root.render(<Greeting />));
    expect(container.textContent).toBe('Good afternoon');
    await act(async () => { vi.advanceTimersByTime(60_000); });
    expect(container.textContent).toBe('Good evening');
  } finally {
    await act(async () => root.unmount());
  }
  expect(vi.getTimerCount()).toBe(0);
});

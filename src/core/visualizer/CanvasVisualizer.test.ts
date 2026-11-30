import { afterEach, expect, it, vi } from 'vitest';
import { CanvasVisualizer } from './CanvasVisualizer';

afterEach(() => vi.unstubAllGlobals());

it('draws one continuous idle baseline without sampling paused audio', () => {
  let frame!: FrameRequestCallback;
  vi.stubGlobal('window', { devicePixelRatio: 1 });
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.stubGlobal('requestAnimationFrame', vi.fn((callback) => { frame = callback; return 1; }));
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  const context = { setTransform: vi.fn(), clearRect: vi.fn(), fillRect: vi.fn(), fillStyle: '', globalAlpha: 1 };
  const canvas = { getContext: () => context, getBoundingClientRect: () => ({ width: 500, height: 180 }) };
  const analyser = { frequencyBinCount: 512, getByteFrequencyData: vi.fn() };
  const visualizer = new CanvasVisualizer(canvas as unknown as HTMLCanvasElement,
    analyser as unknown as AnalyserNode, { sampleRate: 48000 } as AudioContext);
  visualizer.setAccent('#b0c0d0');
  visualizer.start();
  frame(0);
  expect(analyser.getByteFrequencyData).not.toHaveBeenCalled();
  expect(context.fillRect).toHaveBeenCalledExactlyOnceWith(0, 168, 500, 1);
  expect(context.fillStyle).toBe('#b0c0d0');
  visualizer.dispose();
});

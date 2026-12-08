import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import type { AudioEngine } from '../audio/AudioEngine';
import type { Track } from '../library/types';
import { PlayerController } from './PlayerController';

let lastAudio: FakeAudio | undefined;
let objectUrlCounter = 0;

class FakeAudio extends EventTarget {
  src = '';
  currentTime = 0;
  duration = Number.NaN;
  paused = true;
  ended = false;
  crossOrigin = '';
  preload = '';
  error: { code: number; message: string } | null = null;
  playCalls = 0;

  constructor() {
    super();
    lastAudio = this;
  }

  load(): void {}

  removeAttribute(name: string): void {
    if (name === 'src') this.src = '';
  }

  play(): Promise<void> {
    this.playCalls += 1;
    this.paused = false;
    this.ended = false;
    this.dispatchEvent(new Event('play'));
    return Promise.resolve();
  }

  pause(): void {
    this.paused = true;
    this.dispatchEvent(new Event('pause'));
  }
}

interface FakeEngine {
  attach: Mock;
  resume: Mock;
  setVolume: Mock;
}

function fakeEngine(): FakeEngine {
  return {
    attach: vi.fn(),
    resume: vi.fn(async () => undefined),
    setVolume: vi.fn(),
  };
}

function engineArg(engine: FakeEngine): AudioEngine {
  return engine as unknown as AudioEngine;
}

function audio(): FakeAudio {
  if (!lastAudio) throw new Error('the controller did not create an audio element');
  return lastAudio;
}

function makeTrack(id: string, durationSec = 100): Track {
  const youtube = id.startsWith('yt:');
  return {
    id,
    title: id,
    artist: null,
    album: null,
    durationSec,
    source: youtube ? 'youtube' : 'local',
    artUrl: null,
    filePath: youtube ? null : `/music/${id}.flac`,
    addedAt: 0,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  lastAudio = undefined;
  objectUrlCounter = 0;

  vi.stubGlobal('Audio', FakeAudio as unknown as typeof Audio);
  vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:test-${++objectUrlCounter}`);
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: new Headers({ 'content-length': '4' }),
      blob: async () => new Blob(['abcd']),
    })),
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('PlayerController', () => {
  it('queues tracks next or last without interrupting the current track', async () => {
    const controller = new PlayerController({
      engine: engineArg(fakeEngine()), resolveSource: async () => 'http://127.0.0.1/m/a',
    });
    await controller.enqueue([makeTrack('yt:a')], 'end');
    expect(controller.getSnapshot().track?.id).toBe('yt:a');
    const plays = audio().playCalls;
    await controller.enqueue([makeTrack('yt:c')], 'end');
    await controller.enqueue([makeTrack('yt:b')], 'next');
    const snapshot = controller.getSnapshot();
    expect(snapshot.queue.map((track) => track.id)).toEqual(['yt:a', 'yt:b', 'yt:c']);
    expect(snapshot.track?.id).toBe('yt:a');
    expect(audio().playCalls).toBe(plays);
    await controller.next();
    expect(controller.getSnapshot().track?.id).toBe('yt:b');
    controller.dispose();
  });

  it('plays repeated collection occurrences at the selected queue index', async () => {
    const engine = fakeEngine();
    const controller = new PlayerController({
      engine: engineArg(engine), resolveSource: async () => 'http://127.0.0.1/m/a',
    });
    const first = makeTrack('yt:a');
    const second = makeTrack('yt:b');
    const queue = [first, second, first];
    await controller.playQueue(queue, 2);
    expect(controller.getSnapshot().index).toBe(2);
    await controller.previous();
    expect(controller.getSnapshot().index).toBe(1);
    await controller.next();
    expect(controller.getSnapshot().index).toBe(2);
    controller.setRepeat('all');
    await controller.next();
    expect(controller.getSnapshot().index).toBe(0);
    expect(engine.attach).toHaveBeenCalledTimes(1);
    const calls = audio().playCalls;
    await controller.playQueue(queue, -1);
    await controller.playQueue(queue, 10);
    await controller.playQueue(queue, 0.5);
    expect(audio().playCalls).toBe(calls);
    controller.dispose();
  });
  it('swaps the current entry to another source of the song and continues from the same point', async () => {
    const engine = fakeEngine();
    const controller = new PlayerController({ engine: engineArg(engine), resolveSource: async () => 'http://127.0.0.1/m/a' });
    await controller.playQueue([makeTrack('yt:a'), makeTrack('yt:b')], 0);
    await controller.replaceCurrent({ ...makeTrack('yt:video'), title: 'yt:a' }, 42);
    const snapshot = controller.getSnapshot();
    expect(snapshot.queue.map((t) => t.id)).toEqual(['yt:video', 'yt:b']);
    expect(snapshot.index).toBe(0);
    expect(audio().currentTime).toBe(42);
    expect(snapshot.state).toBe('playing');
    expect(engine.attach).toHaveBeenCalledTimes(1);
    controller.dispose();
  });

  it('reuses one element and one engine attachment across three track switches', async () => {
    const engine = fakeEngine();
    const controller = new PlayerController({
      engine: engineArg(engine), resolveSource: async (track) => `http://127.0.0.1/m/${track.id}`,
    });
    const element = audio();
    for (const id of ['yt:a', 'yt:b', 'yt:c']) await controller.playTrack(makeTrack(id));
    expect(audio()).toBe(element);
    expect(engine.attach).toHaveBeenCalledTimes(1);
    expect(audio().playCalls).toBe(3);
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(2);
  });

  it('does not resume if paused again while waiting for the audio context', async () => {
    const engine = fakeEngine();
    const controller = new PlayerController({
      engine: engineArg(engine), resolveSource: async () => 'http://127.0.0.1/m/a',
    });
    await controller.playTrack(makeTrack('yt:a'));
    controller.pause();
    const pending = deferred<void>();
    engine.resume.mockImplementationOnce(() => pending.promise);
    const resume = controller.play();
    controller.pause();
    pending.resolve();
    await resume;
    expect(audio().playCalls).toBe(1);
    expect(controller.getSnapshot().state).toBe('paused');
  });

  it('cancels a loading track when paused and resolves it again on resume', async () => {
    const pending = deferred<string>();
    const resolver = vi.fn().mockImplementationOnce(() => pending.promise)
      .mockResolvedValue('http://127.0.0.1/m/new');
    const controller = new PlayerController({ engine: engineArg(fakeEngine()), resolveSource: resolver });
    const playback = controller.playTrack(makeTrack('yt:a'));
    controller.pause();
    expect(controller.getSnapshot().state).toBe('paused');
    pending.resolve('http://127.0.0.1/m/old');
    await playback;
    expect(audio().playCalls).toBe(0);
    expect(controller.getSnapshot().state).toBe('paused');
    await controller.play();
    expect(resolver).toHaveBeenCalledTimes(2);
    expect(audio().playCalls).toBe(1);
  });

  it('stops at the end of the queue without silently repeating', async () => {
    const controller = new PlayerController({
      engine: engineArg(fakeEngine()), resolveSource: async () => 'http://127.0.0.1/m/a',
    });
    await controller.playTrack(makeTrack('yt:a'));
    audio().dispatchEvent(new Event('ended'));
    expect(controller.getSnapshot().state).toBe('ended');
    expect(audio().playCalls).toBe(1);
    await controller.next();
    expect(audio().playCalls).toBe(1);
    expect(audio().paused).toBe(true);
  });

  it('wraps the queue only with repeat-all enabled', async () => {
    const controller = new PlayerController({
      engine: engineArg(fakeEngine()), resolveSource: async () => 'http://127.0.0.1/m/a',
    });
    const first = makeTrack('yt:a');
    const second = makeTrack('yt:b');
    await controller.playTrack(second, [first, second]);
    controller.setRepeat('all');
    await controller.next();
    expect(controller.getSnapshot().track?.id).toBe(first.id);
    expect(controller.getSnapshot().state).toBe('playing');
  });

  it('keeps the old source paused if a replacement resolve fails', async () => {
    const resolver = vi.fn().mockResolvedValueOnce('http://127.0.0.1/m/a')
      .mockRejectedValueOnce(new Error('unavailable'));
    const controller = new PlayerController({ engine: engineArg(fakeEngine()), resolveSource: resolver });
    await controller.playTrack(makeTrack('yt:a'));
    await controller.playTrack(makeTrack('yt:b'));
    expect(audio().paused).toBe(true);
    expect(audio().playCalls).toBe(1);
    expect(controller.getSnapshot().error?.code).toBe('resolve');
  });

  it('revokes a prepared audio blob when the context cannot resume', async () => {
    const engine = fakeEngine();
    engine.resume.mockRejectedValue(new Error('context blocked'));
    const controller = new PlayerController({
      engine: engineArg(engine), resolveSource: async () => 'http://127.0.0.1/m/a',
    });
    await controller.playTrack(makeTrack('yt:a'));
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:test-1');
    expect(audio().playCalls).toBe(0);
    expect(controller.getSnapshot().state).toBe('error');
  });

  it('creates the element once and moves idle -> loading -> playing', async () => {
    const engine = fakeEngine();
    const resolver = deferred<string>();
    const controller = new PlayerController({
      engine: engineArg(engine),
      resolveSource: () => resolver.promise,
    });

    expect(controller.getSnapshot().state).toBe('idle');
    expect(engine.attach).toHaveBeenCalledTimes(1);
    expect(engine.attach).toHaveBeenCalledWith(audio());

    const playback = controller.playTrack(makeTrack('yt:a'));
    expect(controller.getSnapshot().state).toBe('loading');

    resolver.resolve('http://127.0.0.1/m/token/a');
    await playback;

    expect(controller.getSnapshot().state).toBe('playing');
    expect(controller.getSnapshot().track?.id).toBe('yt:a');
    expect(audio().playCalls).toBe(1);
  });

  it('pauses and resumes without creating another element', async () => {
    const engine = fakeEngine();
    const controller = new PlayerController({
      engine: engineArg(engine),
      resolveSource: async (track) => `http://127.0.0.1/m/${track.id}`,
    });

    await controller.playTrack(makeTrack('yt:a'));
    controller.pause();
    expect(controller.getSnapshot().state).toBe('paused');

    await controller.play();
    expect(controller.getSnapshot().state).toBe('playing');
    expect(engine.attach).toHaveBeenCalledTimes(1);
    expect(audio().playCalls).toBe(2);
  });

  it('advances the queue when the current track ends', async () => {
    const engine = fakeEngine();
    const controller = new PlayerController({
      engine: engineArg(engine),
      resolveSource: async (track) => `http://127.0.0.1/m/${track.id}`,
    });
    const first = makeTrack('yt:a');
    const second = makeTrack('yt:b');

    await controller.playTrack(first, [first, second]);
    audio().dispatchEvent(new Event('ended'));

    await vi.waitFor(() => {
      expect(controller.getSnapshot().track?.id).toBe('yt:b');
      expect(controller.getSnapshot().state).toBe('playing');
    });
    expect(audio().playCalls).toBe(2);
  });

  it('shuffles once: back and forward walk the same order, and off restores it', async () => {
    const controller = new PlayerController({
      engine: engineArg(fakeEngine()),
      resolveSource: async (track) => `http://127.0.0.1/m/${track.id}`,
    });
    const tracks = ['yt:a', 'yt:b', 'yt:c', 'yt:d', 'yt:e', 'yt:f'].map((id) => makeTrack(id));
    controller.setShuffle(true);
    await controller.playQueue(tracks, 2);
    const order = controller.getSnapshot().queue.map((track) => track.id);
    expect(order[0]).toBe('yt:c');
    expect([...order].sort()).toEqual(tracks.map((track) => track.id));
    await controller.next();
    await controller.next();
    const third = controller.getSnapshot().track?.id;
    await controller.previous();
    await controller.next();
    expect(controller.getSnapshot().track?.id).toBe(third);
    expect(controller.getSnapshot().queue.map((track) => track.id)).toEqual(order);
    controller.setShuffle(false);
    expect(controller.getSnapshot().queue.map((track) => track.id)).toEqual(tracks.map((track) => track.id));
    expect(controller.getSnapshot().track?.id).toBe(third);
  });

  it('Previous restarts after 2 s, goes back on a second press, and restarts at the start', async () => {
    const controller = new PlayerController({
      engine: engineArg(fakeEngine()),
      resolveSource: async (track) => `http://127.0.0.1/m/${track.id}`,
    });
    const tracks = ['yt:a', 'yt:b'].map((id) => makeTrack(id));
    await controller.playQueue(tracks, 1);
    controller.seek(30);
    await controller.previous();
    expect(controller.getSnapshot().track?.id).toBe('yt:b');
    expect(controller.getSnapshot().positionSec).toBe(0);
    await controller.previous();
    expect(controller.getSnapshot().track?.id).toBe('yt:a');
    await controller.previous();
    expect(controller.getSnapshot().track?.id).toBe('yt:a');
    expect(controller.getSnapshot().positionSec).toBe(0);
  });

  it('clears what is up next without touching the current song', async () => {
    const controller = new PlayerController({
      engine: engineArg(fakeEngine()),
      resolveSource: async (track) => `http://127.0.0.1/m/${track.id}`,
    });
    const tracks = ['yt:a', 'yt:b', 'yt:c'].map((id) => makeTrack(id));
    await controller.playQueue(tracks, 1);
    controller.clearUpcoming();
    const snapshot = controller.getSnapshot();
    expect(snapshot.queue.map((track) => track.id)).toEqual(['yt:a', 'yt:b']);
    expect(snapshot.track?.id).toBe('yt:b');
  });

  it('advances when the element plays past the song without firing ended', async () => {
    const controller = new PlayerController({
      engine: engineArg(fakeEngine()),
      resolveSource: async (track) => `http://127.0.0.1/m/${track.id}`,
    });
    const first = makeTrack('yt:a', 100);
    const second = makeTrack('yt:b');
    await controller.playTrack(first, [first, second]);
    audio().currentTime = 102.5;
    audio().dispatchEvent(new Event('timeupdate'));
    await vi.waitFor(() => expect(controller.getSnapshot().track?.id).toBe('yt:b'));
  });

  it('uses the stream lookup length over a doubled element duration when metadata has none', async () => {
    const controller = new PlayerController({
      engine: engineArg(fakeEngine()),
      resolveSource: async (track) => `http://127.0.0.1/m/${track.id}`,
      durationHint: () => 356,
    });
    const first = makeTrack('yt:a', 0);
    const second = makeTrack('yt:b');
    await controller.playTrack(first, [first, second]);
    Object.defineProperty(audio(), 'duration', { configurable: true, value: 712 });
    audio().dispatchEvent(new Event('durationchange'));
    expect(controller.getSnapshot().durationSec).toBe(356);
    audio().currentTime = 358.5;
    audio().dispatchEvent(new Event('timeupdate'));
    await vi.waitFor(() => expect(controller.getSnapshot().track?.id).toBe('yt:b'));
  });

  it('shows the seek target at once and keeps it until the element confirms', async () => {
    const controller = new PlayerController({
      engine: engineArg(fakeEngine()),
      resolveSource: async (track) => `http://127.0.0.1/m/${track.id}`,
    });
    await controller.playTrack(makeTrack('yt:a', 200), [makeTrack('yt:a', 200)]);
    audio().currentTime = 10;
    audio().dispatchEvent(new Event('timeupdate'));
    controller.seek(80);
    expect(controller.getSnapshot().positionSec).toBe(80);
    // WebKit can still report a stale position mid-seek; the clock does not jump back.
    (audio() as unknown as { seeking: boolean }).seeking = true;
    audio().currentTime = 9;
    audio().dispatchEvent(new Event('timeupdate'));
    expect(controller.currentTime()).toBe(80);
    (audio() as unknown as { seeking: boolean }).seeking = false;
    audio().currentTime = 80.02;
    audio().dispatchEvent(new Event('seeked'));
    expect(controller.getSnapshot().positionSec).toBeCloseTo(80.02);
  });

  it('advances when the browser reports pause just before ended', async () => {
    const engine = fakeEngine();
    const controller = new PlayerController({
      engine: engineArg(engine),
      resolveSource: async (track) => `http://127.0.0.1/m/${track.id}`,
    });
    const first = makeTrack('yt:a');
    const second = makeTrack('yt:b');

    await controller.playTrack(first, [first, second]);
    // What a real media element does at the end: paused and ended flip, 'pause' fires, then 'ended'.
    audio().paused = true;
    audio().ended = true;
    audio().dispatchEvent(new Event('pause'));
    expect(controller.getSnapshot().state).toBe('playing');
    audio().dispatchEvent(new Event('ended'));

    await vi.waitFor(() => {
      expect(controller.getSnapshot().track?.id).toBe('yt:b');
      expect(controller.getSnapshot().state).toBe('playing');
    });
  });

  it("replays the current track when repeat is 'one'", async () => {
    const engine = fakeEngine();
    const controller = new PlayerController({
      engine: engineArg(engine),
      resolveSource: async (track) => `http://127.0.0.1/m/${track.id}`,
    });
    const first = makeTrack('yt:a');
    const second = makeTrack('yt:b');

    controller.setRepeat('one');
    await controller.playTrack(first, [first, second]);
    audio().dispatchEvent(new Event('ended'));

    await vi.waitFor(() => expect(audio().playCalls).toBe(2));
    expect(controller.getSnapshot().track?.id).toBe('yt:a');
    expect(audio().currentTime).toBe(0);
  });

  it('reports a resolver failure and never plays', async () => {
    const engine = fakeEngine();
    const controller = new PlayerController({
      engine: engineArg(engine),
      resolveSource: async () => {
        throw new Error('network unavailable');
      },
    });

    await controller.playTrack(makeTrack('yt:a'));

    const snapshot = controller.getSnapshot();
    expect(snapshot.state).toBe('error');
    expect(snapshot.error).toEqual({ code: 'resolve', message: 'network unavailable' });
    expect(audio().playCalls).toBe(0);
  });

  it('lets only the newest of two concurrent playTrack calls play', async () => {
    const engine = fakeEngine();
    const first = deferred<string>();
    const second = deferred<string>();
    let call = 0;

    const controller = new PlayerController({
      engine: engineArg(engine),
      resolveSource: () => {
        call += 1;
        return call === 1 ? first.promise : second.promise;
      },
    });

    const firstPlayback = controller.playTrack(makeTrack('yt:a'));
    const secondPlayback = controller.playTrack(makeTrack('yt:b'));
    const newestLoading = controller.getSnapshot();

    first.resolve('http://127.0.0.1/m/a');
    await firstPlayback;
    expect(controller.getSnapshot()).toBe(newestLoading);
    expect(controller.getSnapshot().error).toBeNull();
    expect(audio().playCalls).toBe(0);

    second.resolve('http://127.0.0.1/m/b');
    await Promise.all([firstPlayback, secondPlayback]);

    expect(audio().playCalls).toBe(1);
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
    expect(controller.getSnapshot().track?.id).toBe('yt:b');
    expect(controller.getSnapshot().state).toBe('playing');
  });

  it('ignores old failures during a newer load and after a genuine newer failure', async () => {
    const old = deferred<string>();
    const middle = deferred<string>();
    const latest = deferred<string>();
    const resolver = vi.fn().mockReturnValueOnce(old.promise).mockReturnValueOnce(middle.promise)
      .mockReturnValueOnce(latest.promise);
    const controller = new PlayerController({ engine: engineArg(fakeEngine()), resolveSource: resolver });
    const first = controller.playTrack(makeTrack('yt:first'));
    const second = controller.playTrack(makeTrack('yt:middle'));
    const third = controller.playTrack(makeTrack('yt:latest'));
    const loading = controller.getSnapshot();
    middle.reject(new Error('old resolver failed'));
    await second;
    expect(controller.getSnapshot()).toBe(loading);
    latest.reject(new Error('current resolver failed'));
    await third;
    const failure = controller.getSnapshot();
    old.reject(new Error('even older resolver failed'));
    await first;
    expect(controller.getSnapshot()).toBe(failure);
    expect(failure.error).toEqual({ code: 'resolve', message: 'current resolver failed' });
    expect(audio().playCalls).toBe(0);
  });

  it('ignores a repeat-one resume failure after switching to another track', async () => {
    const engine = fakeEngine();
    const nextSource = deferred<string>();
    const resolver = vi.fn().mockResolvedValueOnce('http://127.0.0.1/m/first')
      .mockReturnValueOnce(nextSource.promise);
    const controller = new PlayerController({ engine: engineArg(engine), resolveSource: resolver });
    await controller.playTrack(makeTrack('yt:first'));
    controller.setRepeat('one');
    const repeatResume = deferred<void>();
    engine.resume.mockReturnValueOnce(repeatResume.promise);
    audio().dispatchEvent(new Event('ended'));
    const playback = controller.playTrack(makeTrack('yt:next'));
    const loading = controller.getSnapshot();
    repeatResume.reject(new Error('stale resume failed'));
    await Promise.resolve();
    await Promise.resolve();
    expect(controller.getSnapshot()).toBe(loading);
    expect(audio().playCalls).toBe(1);
    nextSource.resolve('http://127.0.0.1/m/next');
    await playback;
    expect(controller.getSnapshot().state).toBe('playing');
    expect(controller.getSnapshot().error).toBeNull();
  });

  it('uses metadata duration when the element reports exactly double', async () => {
    const engine = fakeEngine();
    const controller = new PlayerController({
      engine: engineArg(engine),
      resolveSource: async () => 'http://127.0.0.1/m/track',
    });
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);

    await controller.playTrack(makeTrack('yt:a', 191.4));
    audio().duration = 382.8;
    audio().dispatchEvent(new Event('loadedmetadata'));

    expect(controller.getSnapshot().durationSec).toBeCloseTo(191.4);
    expect(info).toHaveBeenCalledWith(expect.stringContaining('382.8'));
  });

  it('starts engine.resume before the resolver can await', async () => {
    const engine = fakeEngine();
    let resumed = false;
    engine.resume.mockImplementation(async () => {
      resumed = true;
    });

    const controller = new PlayerController({
      engine: engineArg(engine),
      resolveSource: async () => {
        expect(resumed).toBe(true);
        return 'http://127.0.0.1/m/track';
      },
    });

    await controller.playTrack(makeTrack('yt:a'));
  });

  it('revokes the active object URL on dispose', async () => {
    const engine = fakeEngine();
    const controller = new PlayerController({
      engine: engineArg(engine),
      resolveSource: async () => 'http://127.0.0.1/m/track',
    });

    await controller.playTrack(makeTrack('yt:a'));
    const objectUrl = audio().src;
    controller.dispose();

    expect(URL.revokeObjectURL).toHaveBeenCalledWith(objectUrl);
    expect(controller.getSnapshot().state).toBe('idle');
    expect(controller.getSnapshot().queue).toEqual([]);
  });

  it('ignores a resolve that finishes after dispose', async () => {
    const engine = fakeEngine();
    const resolver = deferred<string>();
    const controller = new PlayerController({
      engine: engineArg(engine),
      resolveSource: () => resolver.promise,
    });

    const playback = controller.playTrack(makeTrack('yt:a'));
    controller.dispose();
    resolver.resolve('http://127.0.0.1/m/a');
    await playback;

    expect(audio().playCalls).toBe(0);
    expect(controller.getSnapshot().state).toBe('idle');
  });
});

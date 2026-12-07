/**
 * The single audio graph for the whole app.
 *
 * One AudioContext, one MediaElementAudioSourceNode per element, built once and
 * never rebuilt. Calling createMediaElementSource twice on the same element throws,
 * and a cross-origin media element that is connected here silently yields zeroes —
 * which is why every byte is served by the Rust loopback server with CORS headers.
 *
 * chain: <audio> -> source -> 10x biquad -> gain -> analyser -> destination
 */

export const EQ_BANDS = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000] as const;

export const EQ_Q = 1.1;

export class AudioEngine {
  readonly ctx: AudioContext;
  readonly analyser: AnalyserNode;

  private readonly filters: BiquadFilterNode[];
  private readonly gain: GainNode;
  private readonly leveler: DynamicsCompressorNode;
  private readonly makeup: GainNode;
  private leveling = false;
  private source: MediaElementAudioSourceNode | null = null;
  private readonly timeData: Uint8Array<ArrayBuffer>;

  constructor() {
    this.ctx = new AudioContext({ latencyHint: 'playback' });
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 2048;
    this.analyser.smoothingTimeConstant = 0.8;
    this.timeData = new Uint8Array(this.analyser.fftSize);

    this.filters = EQ_BANDS.map((frequency) => {
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'peaking';
      filter.frequency.value = frequency;
      filter.Q.value = EQ_Q;
      filter.gain.value = 0;
      return filter;
    });

    this.gain = this.ctx.createGain();
    this.gain.gain.value = 1;

    for (let i = 0; i < this.filters.length - 1; i += 1) {
      this.filters[i].connect(this.filters[i + 1]);
    }
    this.filters[this.filters.length - 1].connect(this.gain);
    this.gain.connect(this.analyser);
    this.analyser.connect(this.ctx.destination);
    // Volume leveling: a slow, gentle compressor plus make-up gain, switched in or out of
    // the one chain (never a second graph).
    this.leveler = this.ctx.createDynamicsCompressor();
    this.leveler.threshold.value = -24;
    this.leveler.knee.value = 18;
    this.leveler.ratio.value = 3;
    this.leveler.attack.value = 0.02;
    this.leveler.release.value = 0.4;
    this.makeup = this.ctx.createGain();
    this.makeup.gain.value = 1.6;
    this.leveler.connect(this.makeup);
  }

  /** Even out loudness between songs. Rewires gain → (leveler →) analyser in place. */
  setNormalize(on: boolean) {
    if (on === this.leveling) return;
    this.leveling = on;
    this.gain.disconnect();
    this.makeup.disconnect();
    if (on) {
      this.gain.connect(this.leveler);
      this.makeup.connect(this.analyser);
    } else {
      this.gain.connect(this.analyser);
    }
  }

  /** Idempotent: the source is created exactly once per element. */
  attach(el: HTMLAudioElement) {
    if (this.source) return;
    el.crossOrigin = 'anonymous';
    this.source = this.ctx.createMediaElementSource(el);
    this.source.connect(this.filters[0]);
  }

  async resume() {
    if (this.ctx.state !== 'running') {
      await this.ctx.resume();
    }
  }

  setBandGain(index: number, db: number) {
    const filter = this.filters[index];
    if (filter) filter.gain.value = db;
  }

  setVolume(value: number) {
    this.gain.gain.value = Math.min(1, Math.max(0, value));
  }

  readFrequency(target: Uint8Array<ArrayBuffer>) {
    this.analyser.getByteFrequencyData(target);
  }

  /** Peak deviation from silence, 0..1. Zero means the analyser is seeing nothing. */
  peak(): number {
    this.analyser.getByteTimeDomainData(this.timeData);
    let max = 0;
    for (let i = 0; i < this.timeData.length; i += 1) {
      const deviation = Math.abs(this.timeData[i] - 128);
      if (deviation > max) max = deviation;
    }
    return max / 128;
  }
}

let singleton: AudioEngine | null = null;

/** Audio hardware and the graph outlive any one component tree. */
export function getAudioEngine(): AudioEngine {
  if (!singleton) singleton = new AudioEngine();
  return singleton;
}

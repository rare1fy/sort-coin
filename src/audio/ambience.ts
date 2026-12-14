import { landscape } from './landscape';
import type { AmbienceScene } from './scenes';
export type { AmbienceScene } from './scenes';

// Two unequal loops keep individual drops / embers independent of the room.
// At 16 kHz both stereo layers together occupy less than 3 MiB per scene.
const hz = 16000;
const roomFrames = 161441, detailFrames = 210083;
export const crossfade = 0.35;
const rise = crossfade, fall = 0.065;

function noise(seed: number) {
  return () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return (seed >>> 0) / 4294967296;
  };
}

function* room(ctx: AudioContext, rain: boolean) {
  const b = ctx.createBuffer(2, roomFrames, hz);
  const l = b.getChannelData(0), r = b.getChannelData(1);
  const rand = noise(rain ? 873 : 5441);
  // Air through the window is diffuse. The fire is darker and more central.
  const cross = rain ? 0.28 : 0.53;
  const mid = rain ? 0.43 : 0.16;
  const low = rain ? 0.092 : 0.058;
  const volume = rain ? 0.172 : 0.238;
  const overlap = 2400;
  let a = 0, c = 0, d = 0, e = 0, f = 0, g = 0, dcL = 0, dcR = 0;
  let level = 1, target = 1;
  for (let i = 0; i < roomFrames + overlap; i++) {
    if (!(i % 1536)) yield;
    if (!(i % (rain ? 4096 : 1536))) target = 1 + (rand() - 0.5) * (rain ? 0.42 : 0.62);
    level += (target - level) * (rain ? 0.00023 : 0.001);
    // A cascade of leaky integrators rolls off high hiss and sub-bass.
    a += mid * (rand() * 2 - 1 - a);
    c += low * (a - c);
    d += 0.027 * (c - d);
    e += mid * (rand() * 2 - 1 - e);
    f += low * (e - f);
    g += 0.027 * (f - g);
    const x = a * 0.16 + c * 0.61 + d * 0.88;
    const y = e * 0.16 + f * 0.61 + g * 0.88;
    dcL += 0.021 * (x - dcL);
    dcR += 0.021 * (y - dcR);
    const left = level * volume * (x - dcL + cross * (y - dcR));
    const right = level * volume * (y - dcR + cross * (x - dcL));
    if (i < roomFrames) {
      l[i] = left;
      r[i] = right;
    } else {
      // Equal-power lap across the wrap keeps the floor continuous.
      const j = i - roomFrames;
      const t = j * Math.PI * 0.5 / (overlap - 1);
      l[j] = left * Math.cos(t) + l[j] * Math.sin(t);
      r[j] = right * Math.cos(t) + r[j] * Math.sin(t);
    }
  }
  return b;
}

function* detail(ctx: AudioContext, rain: boolean) {
  const b = ctx.createBuffer(2, detailFrames, hz);
  const l = b.getChannelData(0), r = b.getChannelData(1);
  const rand = noise(rain ? 16536 : 8153);
  let start = 360, pan = 0;
  // Impacts in short groups at the same position, with longer pauses between
  // bursts of crackling. Vary contact size, damping and the first reflection.
  for (let event = 0; start < detailFrames; event++) {
    if (!(event % 2)) yield;
    const close = rand() < 0.12;
    const pitch = (rain ? 740 : 660) + rand() * (close ? 670 : rain ? 2050 : 4110);
    const omega = Math.PI * 2 * pitch / hz;
    const damping = rain ? 0.87 : 0.68;
    const pole = 2 * damping * Math.cos(omega);
    const gain = (rain ? 0.033 : 0.06) * (close ? (rain ? 1.8 : 1.42) : 0.35 + rand() * 0.68);
    const response = gain * Math.sin(omega);
    const decay = 1 - 1 / ((rain ? 110 : 41) * (0.48 + rand() + Number(close)));
    const delay = 224 + Math.floor(370 * rand());
    const left = 1 - pan, right = 1 + pan;
    let a = 0, c = 0, body = 0, level = 1, attack = 0;
    for (let i = 0; level > 0.001; i++) {
      const raw = rand() * 2 - 1;
      const sample = raw * response + pole * a - damping * damping * c;
      c = a;
      a = sample;
      body += (sample - body) * 0.24;
      attack += (1 - attack) * (rain ? 0.052 : 0.75);
      const dry = rain ? 0 : raw * gain * 0.53 * level;
      const hit = (sample * 0.56 + body * 0.44 + dry) * attack * level;
      const j = (start + i) % detailFrames;
      l[j] += left * hit;
      r[j] += right * hit;
      l[(j + delay) % detailFrames] += right * hit * 0.13;
      r[(j + delay + 19) % detailFrames] += left * hit * 0.13;
      level *= decay;
    }
    if (rand() < (rain ? 0.33 : 0.75)) start += 62 + Math.floor(540 * rand());
    else {
      start += 85 + Math.floor(rand() ** 2 * (rain ? 1820 : 6750));
      pan = (rand() - 0.5) * (rain ? 1.2 : 0.93);
    }
  }
  return b;
}

function* compose(ctx: AudioContext, scene: AmbienceScene) {
  if (scene === 'rain' || scene === 'fire')
    return [yield* room(ctx, scene === 'rain'), yield* detail(ctx, scene === 'rain')];
  let seed = 977;
  for (const ch of scene) seed = Math.imul(seed, 31) + ch.charCodeAt(0);
  return [
    yield* landscape(ctx, scene, false, hz, roomFrames, noise(seed)),
    yield* landscape(ctx, scene, true, hz, detailFrames, noise(seed ^ 0x67129)),
  ];
}

type Layers = { gain: GainNode; sources: AudioBufferSourceNode[]; start: number };

// Yield between short render jobs. Browsers run them after the frame, while
// mini-game hosts without idle callbacks can still cancel on hide / camera moves.
export function whenAudioIdle(job: () => void, fallbackMs = 8) {
  if (typeof requestIdleCallback === 'function' && typeof cancelIdleCallback === 'function') {
    const id = requestIdleCallback(job, { timeout: 45 });
    return () => cancelIdleCallback(id);
  }
  const id = setTimeout(job, fallbackMs);
  return () => clearTimeout(id);
}

export class Ambience {
  private active = false;
  private readonly build: ReturnType<typeof compose>;
  private cancelJob?: () => void;
  private paused = false;
  private loops?: AudioBuffer[];
  private playing?: Layers;
  private stopAt = 0;

  constructor(private ctx: AudioContext, private output: AudioNode, scene: AmbienceScene = 'rain',
    private onReady?: (ok: boolean) => void) {
    this.build = compose(ctx, scene);
  }

  setPreparingPaused(pause: boolean) {
    if (pause === this.paused) return;
    this.paused = pause;
    if (pause) {
      this.cancelJob?.();
      this.cancelJob = undefined;
    } else if (this.active && !this.loops && typeof this.ctx.createBuffer === 'function') {
      this.cancelJob = whenAudioIdle(this.prepare);
    }
  }

  setActive(on: boolean, fade = fall) {
    if (on === this.active) return;
    this.active = on;
    if (on) {
      if (this.loops) this.play(this.loops);
      else if (!this.paused && typeof this.ctx.createBuffer === 'function') this.cancelJob = whenAudioIdle(this.prepare);
      return;
    }
    this.cancelJob?.();
    this.cancelJob = undefined;
    const layers = this.playing;
    this.playing = undefined;
    if (!layers) return;
    const now = this.ctx.currentTime;
    const g = layers.gain.gain;
    const end = now + (this.ctx.state === 'suspended' || now <= layers.start ? 0 : fade);
    this.stopAt = Math.max(this.stopAt, end);
    try {
      g.cancelScheduledValues(now);
      g.setValueAtTime(Math.max(0, Math.min(1, (now - layers.start) / rise)), now);
      g.linearRampToValueAtTime(0, end);
    } catch { g.value = 0; }
    for (const s of layers.sources) {
      try { s.stop(end); } catch { /* Already stopped by the host. */ }
    }
  }

  // Spend a small, bounded slice of work between frames on the first visit.
  // Once built, looping is entirely on the audio thread.
  private prepare = () => {
    this.cancelJob = undefined;
    if (!this.active || this.paused) return;
    try {
      const now = typeof performance !== 'undefined' && performance.now ? () => performance.now() : Date.now;
      // Keep a short time budget even on a slow phone. The iteration cap
      // also bounds work on hosts whose timer has coarse granularity.
      const until = now() + 2.5;
      for (let i = 0; i < 96; i++) {
        const result = this.build.next();
        if (result.done) {
          this.play(this.loops = result.value);
          return;
        }
        if (now() >= until) break;
      }
      this.cancelJob = whenAudioIdle(this.prepare, 4);
    } catch {
      this.setActive(false);
      this.onReady?.(false);
    }
  };

  private play(buffers: AudioBuffer[]) {
    try {
      const start = Math.max(this.stopAt, this.ctx.currentTime);
      const gain = this.ctx.createGain();
      gain.connect(this.output);
      const sources = buffers.map(buffer => {
        const s = this.ctx.createBufferSource();
        s.buffer = buffer;
        s.loop = true;
        s.connect(gain);
        return s;
      });
      this.playing = { sources, gain, start };
      try {
        gain.gain.setValueAtTime(0, start);
        gain.gain.linearRampToValueAtTime(1, start + rise);
      } catch { gain.gain.value = 1; }
      for (const s of sources) s.start(start);
    } catch {
      this.setActive(false);
      this.onReady?.(false);
      return;
    }
    this.onReady?.(true);
  }
}

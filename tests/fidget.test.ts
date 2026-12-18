import { afterEach, describe, expect, it, vi } from 'vitest';
import { MintAudio } from '../src/audio/sfx';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Lobby sounds', () => {
  it('meters a fast stack stroke, follows spin speed and lets a single impact ring down', () => {
    vi.useFakeTimers();
    const hits: { time: number; rate: number; gain: number; length: number }[] = [];
    const ctx = {
      currentTime: 0, sampleRate: 48000, destination: {},
      createBuffer: vi.fn((_channels: number, length: number) => {
        const pcm = new Float32Array(length);
        return { length, getChannelData: () => pcm };
      }),
      createGain: () => ({ connect() {}, gain: { value: 1 } }),
      createBufferSource: () => ({
        buffer: { length: 0 }, playbackRate: { value: 1 }, gain: 0,
        connect(node: GainNode) { this.gain = node.gain.value; },
        start(at: number) {
          hits.push({ time: Math.round((at - ctx.currentTime) * 1000), rate: this.playbackRate.value,
            gain: this.gain, length: this.buffer.length });
        },
        stop() {},
      }),
    };
    vi.stubGlobal('wx', { createWebAudioContext: () => ctx });
    const audio = new MintAudio();
    audio.chooseScene('off');
    audio.unlock();
    vi.runAllTimers();
    ctx.createBuffer.mockClear();

    // Continuous brushing used to retrigger a hard edge and a bed of
    // noise. No extra hit should be queued when the finger stops.
    for (let i = 0; i < 50; i++) {
      ctx.currentTime = i * 0.02;
      audio.playRail('brush', 2);
    }
    expect(hits.length).toBeGreaterThanOrEqual(7);
    expect(hits.length).toBeLessThanOrEqual(9);
    expect(hits.every(h => h.time === 0 && h.length === 81 * 48)).toBe(true);
    hits.length = 0;
    ctx.currentTime = 1;
    audio.playRail('target', 2);
    ctx.currentTime += 0.02;
    audio.playRail('brush', 2);
    audio.playRail('target', 2);
    expect(hits.map(h => h.length)).toEqual([150 * 48]);
    hits.length = 0;
    for (let i = 0; i < 5; i++) {
      ctx.currentTime = 1.2 + i * 0.017;
      audio.playFidget('rim', 2, 0.8);
    }
    expect(hits.map(h => h.length)).toEqual(Array(5).fill(40 * 48));
    ctx.currentTime = 2;
    hits.length = 0;
    for (let i = 0; i < 10; i++) audio.playFidget('tooth', 2, 0.8);
    expect(hits.map(h => h.time)).toEqual([0, 9, 18, 27, 36, 45]);
    expect(hits[5].gain).toBeLessThan(hits[0].gain);
    hits.length = 0;
    for (let i = 0; i < 4; i++) audio.playFidget('whirr', 4, 0.55);
    ctx.currentTime += 0.03;
    audio.playFidget('whirr', 4, 0.1);
    expect(hits).toHaveLength(2);
    expect(hits[0].rate).toBeGreaterThan(hits[1].rate * 1.2);
    expect(hits[0].gain).toBeGreaterThan(hits[1].gain * 2);

    for (const strength of [0.4, 1]) {
      hits.length = 0;
      ctx.currentTime += 0.3;
      audio.playFidget('impact', 2, strength);
      audio.playFidget('impact', 2, strength);
      expect(hits.map(h => h.time)).toEqual(strength === 1 ? [0, 10, 26, 46] : [0, 10, 26]);
      for (let i = 1; i < hits.length; i++) expect(hits[i].gain).toBeLessThan(hits[i - 1].gain);
    }
    hits.length = 0;
    for (const material of ['wood', 'groove', 'brass', 'latch'] as const) {
      ctx.currentTime += 0.2;
      audio.playFidget(material, 2, 1);
    }
    expect(new Set(hits.map(h => h.length)).size).toBe(4);
    expect(ctx.createBuffer).not.toHaveBeenCalled();
    audio.toggleEffects();
    audio.playFidget('impact', 2, 1);
    expect(hits).toHaveLength(4);
  });

  it('keeps five coalesced rims audible in order and plays a separate hit per landing', () => {
    vi.useFakeTimers();
    const times: number[] = [], pans: { value: number }[] = [];
    const ctx = {
      currentTime: 0, sampleRate: 24000, destination: {},
      createBuffer: (_channels: number, n: number) => ({ getChannelData: () => new Float32Array(n) }),
      createGain: () => ({ connect() {}, gain: { value: 1 } }),
      createStereoPanner() { const pan = { value: 0 }; pans.push(pan); return { connect() {}, pan }; },
      createBufferSource: () => ({ start(at: number) { times.push(at); }, stop() {}, connect() {} }),
    };
    vi.stubGlobal('wx', { createWebAudioContext: () => ctx });
    const audio = new MintAudio();
    audio.chooseScene('off');
    audio.unlock();
    for (const x of [-0.8, -0.45, 0.01, 0.41, 0.82]) audio.playFidget('rim', 2, 0.9, x);
    expect(times.map(t => Math.round(t * 1000))).toEqual([0, 11, 22, 33, 44]);
    const order = pans.map(p => p.value);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(order[0]).toBeLessThan(0);
    expect(order[4]).toBeGreaterThan(0);
    for (let i = 0; i < 20; i++) audio.playFidget('rim', 3, 0.8, 0.8);
    expect(times).toHaveLength(5);
    ctx.currentTime = 1;
    audio.playMove(1, 1, 0, 'move', 0.003);
    audio.playMove(1, 1, 1, 'move', 0.036);
    expect(times.slice(-3).map(t => Math.round(t * 1000))).toEqual([1003, 1036, 1045]);
  });

  it('limits rapid contact sounds per material and keeps the victory accent aligned to the medal', () => {
    vi.useFakeTimers();
    const starts: number[] = [];
    const context = {
      currentTime: 0,
      destination: {},
      createGain: () => ({ connect() {}, gain: { value: 1 } }),
      decodeAudioData: (_data: ArrayBuffer, done: (buf: object) => void) => done({}),
      createBufferSource: () => ({
        start(at: number) { starts.push(at); },
        stop() {},
        connect() {},
      }),
    };
    vi.stubGlobal('wx', {
      createWebAudioContext: () => context,
      base64ToArrayBuffer: () => new ArrayBuffer(1),
    });
    const audio = new MintAudio();
    audio.unlock();
    vi.runAllTimers();
    audio.playFidget('coin', 5, 0);
    audio.playFidget('wood', 4, Number.NaN);
    for (let i = 0; i < 60; i++) audio.playFidget('coin', i, 1);
    context.currentTime = 0.04;
    audio.playFidget('coin', 2, 1);
    audio.playFidget('wood', 3, 1);
    context.currentTime = 0.09;
    audio.playFidget('lid', 3, 1);
    context.currentTime = 0.15;
    audio.playFidget('lid', 3, 1);
    audio.playFidget('felt', 2, 1);
    expect(starts).toEqual([0, 0.04, 0.09, 0.15]);
    audio.muted = true;
    context.currentTime = 1;
    audio.playFidget('coin', 2, 1);
    audio.playVictory();
    expect(starts).toHaveLength(4);
    audio.muted = false;
    audio.playVictory();
    expect(starts.slice(-2)).toEqual([1.03, 1.29]);
  });
});

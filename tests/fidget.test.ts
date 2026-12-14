import { afterEach, describe, expect, it, vi } from 'vitest';
import { MintAudio } from '../src/audio/sfx';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Lobby sounds', () => {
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

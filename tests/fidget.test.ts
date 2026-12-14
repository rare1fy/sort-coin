import { afterEach, describe, expect, it, vi } from 'vitest';
import { MintAudio } from '../src/audio/sfx';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Lobby sounds', () => {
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

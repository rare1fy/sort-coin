import { afterEach, describe, expect, it, vi } from 'vitest';
import { MintAudio } from '../src/audio/sfx';
import { SFX_BASE64 } from '../src/assets/sfxData';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Sound feedback on mini-game hosts', () => {
  it('decodes incrementally, supports callbacks and caps pending merge sounds', () => {
    vi.useFakeTimers();
    const callbacks: Record<string, () => void> = {};
    let active = 0, peak = 0;
    const decode = vi.fn((_data: ArrayBuffer, done: (buf: object) => void) => done({}));
    const context = {
      currentTime: 0,
      state: 'suspended',
      destination: {},
      resume() { this.state = 'running'; },
      createGain: () => ({ connect() {}, gain: { value: 1 } }),
      decodeAudioData: decode,
      createBufferSource: () => ({
        start() { peak = Math.max(peak, ++active); },
        stop() { active--; },
        connect() {},
      }),
    };
    vi.stubGlobal('wx', {
      createWebAudioContext: () => context,
      base64ToArrayBuffer: () => new ArrayBuffer(1),
      onAudioInterruptionBegin: (f: () => void) => { callbacks.pause = f; },
      onAudioInterruptionEnd: (f: () => void) => { callbacks.resume = f; },
    });
    const audio = new MintAudio();
    audio.unlock();
    audio.playButton();
    expect(decode).not.toHaveBeenCalled();
    vi.advanceTimersByTime(0);
    expect(decode).toHaveBeenCalledTimes(3);
    vi.runAllTimers();
    expect(decode).toHaveBeenCalledTimes(Object.keys(SFX_BASE64).length);
    for (let i = 0; i < 8; i++) audio.playMerge(i + 1, true);
    expect(peak).toBe(24);
    callbacks.pause();
    audio.playButton();
    expect(active).toBe(0);
    callbacks.resume();
    audio.playButton();
    expect(active).toBe(1);
    audio.setVisible(false);
    audio.playVictory();
    expect(active).toBe(0);
    audio.setVisible(true);
    audio.playSelect(2);
    expect(active).toBe(2);
    audio.muted = true;
    audio.playDeal(8);
    expect(active).toBe(0);
  });

  it('does not throw on unavailable audio or decode while muted', () => {
    const create = vi.fn(() => { throw new Error('unavailable'); });
    vi.stubGlobal('wx', { createWebAudioContext: create });
    const audio = new MintAudio();
    audio.muted = true;
    audio.unlock();
    expect(create).not.toHaveBeenCalled();
    audio.muted = false;
    expect(() => audio.playMove(4)).not.toThrow();
  });
});

import { afterEach, describe, expect, it, vi } from 'vitest';
import { MintAudio } from '../src/audio/sfx';
import { SFX_BASE64 } from '../src/assets/sfxData';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Sound feedback on mini-game hosts', () => {
  it('keeps the master, effects and environment independent across saves and legacy mute flags', () => {
    const a = new MintAudio();
    a.restore({ muted: true });
    expect([a.muted, a.effects, a.scene]).toEqual([true, false, 'off']);
    a.muted = false;
    expect([a.effects, a.scene]).toEqual([true, 'rain']);
    a.chooseScene('fire');
    a.toggleEffects();
    a.muted = true;
    const b = new MintAudio();
    b.restore(a.preferences);
    expect([b.muted, b.effects, b.scene]).toEqual([true, false, 'off']);
    b.muted = false;
    expect([b.effects, b.scene]).toEqual([false, 'fire']);
    b.chooseScene('off');
    expect(b.muted).toBe(true);
    b.toggleEffects();
    expect([b.muted, b.effects, b.scene]).toEqual([false, true, 'off']);
    b.toggleEffects();
    b.chooseScene('rain');
    expect([b.muted, b.effects, b.scene]).toEqual([false, false, 'rain']);
  });

  it('starts only on interaction, loops independently of effects, and handles hide during an interruption', () => {
    vi.useFakeTimers();
    const callbacks: Record<string, () => void> = {};
    const playing = new Set<{ loop: boolean }>();
    const loops = () => [...playing].filter(s => s.loop).length;
    const context = {
      currentTime: 1, sampleRate: 24000, destination: {},
      createGain: () => ({ connect() {}, gain: { value: 1 } }),
      createBuffer: (n: number, length: number) => {
        const samples = Array.from({length: n}, () => new Float32Array(length));
        return { getChannelData: (c: number) => samples[c] };
      },
      createBufferSource: () => ({
        loop: false, connect() {}, start() { playing.add(this); }, stop() { playing.delete(this); },
      }),
    };
    const factory = vi.fn(() => context);
    vi.stubGlobal('wx', {
      createWebAudioContext: factory,
      base64ToArrayBuffer: () => new ArrayBuffer(1),
      onAudioInterruptionBegin: (cb: () => void) => { callbacks.interrupt = cb; },
      onAudioInterruptionEnd: (cb: () => void) => { callbacks.back = cb; },
    });
    const audio = new MintAudio();
    audio.restore({ muted: false, scene: 'fire' });
    audio.setVisible(true);
    expect(factory).not.toHaveBeenCalled();
    audio.unlock();
    audio.unlock();
    vi.runAllTimers();
    expect(loops()).toBe(2);
    audio.playSelect(5);
    expect(playing.size).toBeGreaterThan(2);
    audio.toggleEffects();
    audio.playFidget('coin', 2, 1);
    expect(playing.size).toBe(2);
    callbacks.interrupt();
    audio.setVisible(false);
    callbacks.back();
    expect(playing.size).toBe(0);
    audio.setVisible(true);
    expect(loops()).toBe(2);
    audio.chooseScene('rain');
    vi.runAllTimers();
    expect(loops()).toBe(2);
    audio.muted = true;
    expect(playing.size).toBe(0);
    expect(factory).toHaveBeenCalledOnce();
  });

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

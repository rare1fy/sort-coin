import { afterEach, describe, expect, it, vi } from 'vitest';
import { MintAudio } from '../src/audio/sfx';
import { SFX_BASE64 } from '../src/assets/sfxData';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Sound feedback on mini-game hosts', () => {
  it('keeps cold sounds audible without synthesizing complete takes on a touch or during the camera move', () => {
    vi.useFakeTimers();
    const takes: number[] = [];
    const voices: { start: ReturnType<typeof vi.fn>; onended?: () => void; loop?: boolean }[] = [];
    const ctx = {
      sampleRate: 48000, currentTime: 0, destination: {},
      createGain: vi.fn(() => ({ gain: { value: 0 }, connect() {} })),
      createStereoPanner: vi.fn(() => ({ pan: { value: 0 }, connect() {} })),
      createBuffer: (channels: number, count: number, sampleRate: number) => {
        takes.push(count);
        const data = Array.from({ length: channels }, () => new Float32Array(count));
        return { sampleRate, length: count, getChannelData: (i: number) => data[i] };
      },
      createBufferSource: () => {
        const src = { start: vi.fn(), stop() {}, connect() {}, disconnect() {} };
        voices.push(src);
        return src;
      },
    };
    vi.stubGlobal('wx', { createWebAudioContext: () => ctx });
    const audio = new MintAudio();
    audio.unlock();
    audio.playSelect(10, 0);
    expect(voices.length).toBeGreaterThanOrEqual(10);
    expect(voices.every(s => s.start.mock.calls.length === 1)).toBe(true);
    expect(takes.filter(n => n > 1200)).toEqual([]);
    audio.setTransitioning(true);
    vi.runAllTimers();
    const budget = takes.length;
    for (let i = 0; i < 15; i++) {
      ctx.currentTime += 0.03;
      audio.playFidget('rim', 3, 0.5, -0.4);
      audio.playFidget('drop', 2, 0.5, 0.7);
    }
    expect(takes.length).toBe(budget);
    expect(voices.length).toBeGreaterThan(30);
    audio.setTransitioning(false);
    vi.runAllTimers();
    expect(takes.some(n => n > 1200 && n < 10000)).toBe(true);
    expect(voices.filter(s => s.loop)).toHaveLength(2);
    expect(vi.getTimerCount()).toBe(0);
    const warm = takes.length;
    const finish = () => voices.splice(0).forEach(src => { if (!src.loop) src.onended?.(); });
    finish();
    const routes = ctx.createGain.mock.calls.length + ctx.createStereoPanner.mock.calls.length;
    for (let i = 0; i < 40; i++) {
      ctx.currentTime += 0.16;
      audio.playFidget('rub', 4, 0.52, i % 2 ? -0.4 : 0.3);
      finish();
    }
    expect(ctx.createGain.mock.calls.length + ctx.createStereoPanner.mock.calls.length - routes).toBeLessThanOrEqual(4);
    expect(takes).toHaveLength(warm);
  });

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
